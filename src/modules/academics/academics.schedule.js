'use strict';

const { code, limit, text } = require('./academics.dto');

const weekday = new Map(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
  .map((value, index) => [value, index + 1]));
const dayMs = 86400000;

function sectionMeetings(section, semester) {
  const { startsOn, endsOn } = semester;
  const first = Date.parse(startsOn);
  const last = Date.parse(endsOn);
  if (!section.meetings.length || section.time_zone !== 'Asia/Beirut' || last - first > 366 * dayMs) {
    return null;
  }

  const firstWeekday = new Date(first).getUTCDay() || 7;
  const precedingMonday = first - (firstWeekday - 1) * dayMs;
  const anchor = precedingMonday < Date.UTC(2000, 0, 1) ? precedingMonday + 7 * dayMs : precedingMonday;
  const weekAnchor = new Date(anchor).toISOString().slice(0, 10);
  limit(section.meetings.length, 210);
  const intervals = new Map();
  const byDay = new Map();

  for (const row of section.meetings) {
    const day = weekday.get(row.weekday);
    const startMinute = row.start_minute;
    const endMinute = row.end_minute;
    if (!Number.isInteger(startMinute) || !Number.isInteger(endMinute) ||
        startMinute < 0 || endMinute > 1440 || startMinute >= endMinute ||
        first + ((day - firstWeekday + 7) % 7) * dayMs > last) return null;

    const slots = byDay.get(day) ?? [];
    if (slots.some((slot) => startMinute < slot.endMinute && endMinute > slot.startMinute)) return null;
    slots.push({ startMinute, endMinute });
    byDay.set(day, slots);
    const location = row.room?.trim() ? text(section.campus_code + ' / ' + row.room, 200, false) : null;
    const key = JSON.stringify([startMinute, endMinute, location]);
    if (!intervals.has(key)) {
      intervals.set(key, {
        days: [], startMinute, endMinute, startDate: startsOn, endDate: endsOn,
        weekInterval: 1, weekAnchor, location,
      });
    }
    intervals.get(key).days.push(day);
  }

  limit(intervals.size, 30);
  return [...intervals.values()].map((meeting) => ({
    ...meeting, days: meeting.days.sort((a, b) => a - b),
  })).sort((a, b) => a.days[0] - b.days[0] || a.startMinute - b.startMinute);
}

function mapSchedule(semester, catalog, requirements, sections) {
  const courses = new Map(catalog.map((row) => [row.course_code, {
    id: code(row.course_code), title: text(row.name, 200), credits: row.credits,
    prerequisites: [], corequisites: [], requiredComponents: ['section'], bundles: [],
  }]));
  for (const requirement of requirements) {
    const course = courses.get(requirement.course_code);
    const list = requirement.requirement_kind === 'prerequisite' ? course.prerequisites : course.corequisites;
    list.push(code(requirement.required_course_code));
    limit(list.length, 1000);
  }

  const unknownAvailability = new Set();
  const actual = new Map();
  for (const section of sections) {
    const course = courses.get(section.course_code);
    const id = 'section:' + section.section_id;
    // The section is the SIS registration unit. All its meetings travel together.
    const component = {
      id, kind: 'section', label: text('Section ' + section.section_number, 160),
      meetings: sectionMeetings(section, semester),
    };
    if (section.available) {
      if (component.meetings === null) unknownAvailability.add(course.id);
      else {
        course.bundles.push({ id, components: [component] });
        limit(course.bundles.length, 200);
      }
    }
    if (section.actual) {
      if (!actual.has(course.id)) {
        actual.set(course.id, {
          courseId: course.id, title: text(course.title, 160), credits: course.credits, components: [],
        });
      }
      const { components } = actual.get(course.id);
      components.push(component);
      limit(components.length, 20);
    }
  }

  limit(actual.size, 40);
  return {
    offerings: { complete: courses.size > 0 && unknownAvailability.size === 0, courses: [...courses.values()] },
    actual: [...actual.values()],
    unknownAvailability,
  };
}

const allowed = { status: 'eligible', reason: null };
const blocked = (reason) => ({ status: 'ineligible', reason });
const unknown = (reason) => ({ status: 'unknown', reason });

function eligibilityFor(courses, { member, semester, plans, held, history, unknownAvailability, complete }) {
  const completed = new Set(history.filter((row) => row.completed).map((row) => row.course_code));
  const inProgress = new Set(history.filter((row) => row.in_progress && !row.completed).map((row) => row.course_code));
  const pending = new Set(history.filter((row) => row.in_progress || row.uncertain).map((row) => row.course_code));
  const planCourses = new Set(plans.flatMap((plan) => plan.courses));
  const completePlans = plans.length > 0 && plans.every((plan) => plan.mapped);

  function assess(course) {
    if (member.academic_status !== 'active' || semester.academicYear < member.admission_year) {
      return blocked('Academic status does not allow registration for this semester.');
    }
    if (held) return blocked('An active registration hold applies.');
    if (completed.has(course.id) || inProgress.has(course.id)) {
      return blocked('The course is completed or in progress.');
    }
    if (pending.has(course.id)) return unknown('The existing course result is unresolved.');
    if (!course.bundles.length && !unknownAvailability.has(course.id)) {
      return blocked('No section has available seats.');
    }
    if (!planCourses.has(course.id)) {
      return completePlans ? blocked('The course is outside the recorded active study plan.') :
        unknown('The active study plan is unavailable.');
    }
    const missing = course.prerequisites.filter((id) => !completed.has(id));
    if (missing.some((id) => !pending.has(id))) return blocked('A prerequisite is not completed.');
    if (missing.length) return unknown('A prerequisite has an unresolved academic result.');
    if (!course.bundles.length) return unknown('Available sections have no verified timetable.');
    return allowed;
  }

  const eligibility = new Map(courses.map((course) => [course.id, assess(course)]));
  const dependents = new Map();
  for (const course of courses) {
    if (eligibility.get(course.id).status === 'ineligible') continue;
    for (const id of course.corequisites) {
      if (completed.has(id)) continue;
      if (!dependents.has(id)) dependents.set(id, []);
      dependents.get(id).push(course.id);
    }
  }

  // Propagate unavailable corequisites. A reciprocal pair can remain eligible if both can be taken.
  const pendingChecks = [...dependents.keys()];
  for (let index = 0; index < pendingChecks.length; index += 1) {
    const id = pendingChecks[index];
    const corequisite = eligibility.get(id);
    const status = pending.has(id) ? 'unknown' :
      corequisite?.status ?? (complete ? 'ineligible' : 'unknown');
    if (status === 'eligible') continue;
    for (const dependent of dependents.get(id) ?? []) {
      const prior = eligibility.get(dependent).status;
      if (prior === 'ineligible' || prior === status) continue;
      eligibility.set(dependent, status === 'ineligible' ? blocked('A corequisite cannot be taken.') :
        unknown('Corequisite eligibility is unverified.'));
      pendingChecks.push(dependent);
    }
  }

  limit(completed.size, 1000);
  limit(inProgress.size, 1000);
  return {
    completed: [...completed].map(code), inProgress: [...inProgress].map(code),
    eligibility: Object.fromEntries(eligibility),
  };
}

module.exports = { eligibilityFor, mapSchedule };

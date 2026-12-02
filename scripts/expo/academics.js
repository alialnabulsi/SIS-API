'use strict';

const { currentPeriod, programs, tracks } = require('./data');
const { assertSeed } = require('./database');

function dateKey(date, days) {
  const value = new Date(date + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function clock(minutes) {
  const twoDigits = (value) => String(value).padStart(2, '0');
  return twoDigits(Math.floor(minutes / 60)) + ':' + twoDigits(minutes % 60) + ':00';
}

function studentAssignments(accounts) {
  return accounts.filter((account) => account.roles[0] === 'student').map((account, index) => ({
    account,
    index,
    track: index % tracks.length,
    admission: [2, 0, 4][Math.floor(index / tracks.length) % 3],
    alternate: Math.floor(index / (tracks.length * 3)) % 2,
  }));
}

async function seedAcademics(client, writer, refs, accounts) {
  const { ensure } = writer;
  const { campuses, courses, reference, semesters } = refs;
  const studyTracks = tracks.map((track) => ({
    ...track,
    campusRecord: campuses[track.campus],
    organization: reference[track.program],
    levels: programs.find((program) => program.key === track.program).levels,
  }));
  const instructors = studyTracks.map(() => []);
  const advisors = studyTracks.map(() => []);
  const students = studentAssignments(accounts);
  const instructorRows = [];
  const advisorRows = [];
  for (const role of ['instructor', 'advisor']) {
    accounts.filter((account) => account.roles[0] === role).forEach((account, index) => {
      const trackIndex = index % studyTracks.length;
      const { organization, campusRecord } = studyTracks[trackIndex];
      account.academic = academicIds(organization, campusRecord);
      const profile = { user_id: account.sisId, department_id: organization.department.department_id };
      if (role === 'instructor') {
        instructors[trackIndex].push(account.sisId);
        instructorRows.push({ ...profile, hire_date: (2012 + index % 11) + '-08-01' });
      } else {
        advisors[trackIndex].push(account.sisId);
        advisorRows.push(profile);
      }
    });
  }
  await ensure('instructor', ['user_id'], instructorRows);
  await ensure('advisor', ['user_id'], advisorRows);

  const studentRows = [];
  const studentPrograms = [];
  for (const { account, index, track, admission } of students) {
    const { organization, campusRecord } = studyTracks[track];
    const advisorSisId = advisors[track][Math.floor(index / tracks.length) % advisors[track].length];
    const semester = semesters[admission];
    account.academic = {
      ...academicIds(organization, campusRecord),
      programId: organization.degree.program_id,
      programCode: organization.degree.program_code,
      admissionYear: semester.year,
      advisorSisId,
    };
    studentRows.push({
      user_id: account.sisId, campus_id: campusRecord.campus_id, advisor_user_id: advisorSisId,
      admission_year: semester.year, academic_status: 'active',
    });
    studentPrograms.push({
      student_user_id: account.sisId, program_id: organization.degree.program_id,
      program_status: 'active', declared_on: semester.starts,
    });
  }
  await ensure('student', ['user_id'], studentRows);
  await ensure('student_program', ['student_user_id', 'program_id'], studentPrograms);

  const rooms = studyTracks.flatMap(({ key, campusRecord }) => [1, 2, 3].map((lane) => ({
    campus_id: campusRecord.campus_id, room_code: 'EXPO-' + key + '-' + lane,
    display_name: 'Expo ' + key + ' Classroom ' + lane,
  })));
  await ensure('room_label', ['campus_id', 'room_code'], rooms);

  const offerings = [];
  const enrollmentPlan = new Map();
  semesters.forEach((semester, periodIndex) => studyTracks.forEach((track, trackIndex) => {
    const admissions = [0, 2, 4].filter((admission) => admission <= periodIndex);
    admissions.forEach((admission, lane) => {
      const level = periodIndex - admission;
      const alternatives = periodIndex >= currentPeriod ? 2 : 1;
      const roomCode = 'EXPO-' + track.key + '-' + (lane + 1);
      track.levels[level].forEach(([code], slot) => {
        for (let alternate = 0; alternate < alternatives; alternate += 1) {
          const instructorId = instructors[trackIndex][(slot + lane + periodIndex) % instructors[trackIndex].length];
          const sectionNumber = 'X' + track.key + (lane + 1) + (alternate ? 'B' : 'A');
          const index = offerings.length;
          offerings.push({
            section: {
              course_code: courses[code], semester_id: semester.id, campus_id: track.campusRecord.campus_id,
              section_number: sectionNumber, instructor_user_id: instructorId, capacity: 24, language: 'english',
            },
            semester, slot, alternate, roomCode,
            meetingType: ['CSIS 285', 'CSIS 286', 'CSIS 287'].includes(code) ? 'lab' :
              code === 'CSIS 290' ? 'seminar' : 'lecture',
          });
          enrollmentPlan.set([periodIndex, trackIndex, admission, code, alternate].join('/'), index);
        }
      });
    });
  }));
  const sections = await ensure('section', ['course_code', 'semester_id', 'campus_id', 'section_number'],
    offerings.map(({ section }) => section));
  const meetings = [];
  const exams = [];
  offerings.forEach(({ roomCode, slot, alternate, semester, meetingType }, index) => {
    const { section_id, campus_id } = sections[index];
    const weekdays = alternate ? ['tuesday', 'thursday'] : ['monday', 'wednesday'];
    const startsAt = 8 * 60 + 80 * slot;
    const lab = meetingType === 'lab';
    for (const weekday of lab ? weekdays.slice(0, 1) : weekdays) {
      meetings.push({
        section_id, campus_id, room_code: roomCode, weekday, starts_at: clock(startsAt),
        ends_at: clock(startsAt + 75), meeting_type: meetingType,
      });
    }
    if (!lab && meetingType !== 'seminar') {
      const finalStart = semester.finals >= semester.starts && dateKey(semester.finals, 6) <= semester.ends
        ? semester.finals : dateKey(semester.ends, -6);
      assertSeed(finalStart >= semester.starts, 'Semester is too short for Expo exams.');
      const date = dateKey(finalStart, Math.floor(slot / 2) + alternate * 3);
      const hour = slot % 2 ? 13 : 9;
      exams.push({ section_id, campus_id, room_code: roomCode, exam_type: 'final',
        starts_at: date + ' ' + clock(hour * 60) + ' Asia/Beirut',
        ends_at: date + ' ' + clock(hour * 60 + 120) + ' Asia/Beirut' });
    }
  });
  await ensure('section_meeting', ['section_id', 'weekday', 'starts_at', 'meeting_type'], meetings);
  await ensure('exam', ['section_id', 'exam_type'], exams);

  const enrollments = [];
  for (const { account, index, admission, track, alternate } of students) {
    for (let period = admission; period <= currentPeriod; period += 1) {
      const historical = period < currentPeriod;
      const semester = semesters[period];
      studyTracks[track].levels[period - admission].forEach(([code], slot) => {
        const offering = enrollmentPlan.get([period, track, admission, code, historical ? 0 : alternate].join('/'));
        const failed = historical && account.classification === 'background' && index % 5 === 0 &&
          ['CSIS 221', 'MATH 220', 'ECON 201'].includes(code);
        enrollments.push({
          student_user_id: account.sisId, section_id: sections[offering].section_id,
          enrolled_at: semester.starts + ' 08:00:00 Asia/Beirut',
          enrollment_status: historical ? (failed ? 'failed' : 'completed') : 'enrolled',
          final_grade: historical ? String(failed ? 49 + index % 9 : 68 + (index * 13 + period * 7 + slot * 11) % 31) : null,
        });
      });
    }
  }
  await ensure('enrollment', ['student_user_id', 'section_id'], enrollments);

  const [{ hold_type_id }] = await ensure('hold_type', ['name'], [{
    name: 'Expo registration advising review',
    description: 'Synthetic advising clearance for the Expo demonstration.',
  }]);
  await ensure('student_hold', ['student_user_id', 'hold_type_id'],
    students.filter(({ index }) => [152, 163, 174, 185].includes(index)).map(({ account, index }) => ({
      student_user_id: account.sisId, hold_type_id, reason: 'Schedule an advising review before registration.',
      placed_at: dateKey(semesters[currentPeriod].ends, -22) + ' 09:00:00 Asia/Beirut',
      released_at: index < 170 ? null : dateKey(semesters[currentPeriod].ends, -19) + ' 09:00:00 Asia/Beirut',
    }))
  );

  const sectionIds = sections.map((section) => section.section_id);
  await verifyAcademics(client, sectionIds, students.map(({ account }) => account.sisId));
  return {
    campuses: Object.keys(campuses).length, faculties: new Set(Object.values(reference).map((item) => item.faculty.faculty_id)).size,
    departments: Object.keys(reference).length, programs: Object.keys(reference).length,
    courses: Object.keys(courses).length, semesters: semesters.length, rooms: rooms.length,
    sections: sections.length, meetings: meetings.length, exams: exams.length,
    enrollments: enrollments.length, graded: enrollments.filter((entry) => entry.final_grade !== null).length,
    failed: enrollments.filter((entry) => entry.enrollment_status === 'failed').length,
    currentEnrollments: enrollments.filter((entry) => entry.enrollment_status === 'enrolled').length,
    holds: 4,
  };
}

function academicIds({ faculty, department }, campus) {
  return {
    campusId: campus.campus_id, campusCode: campus.campus_code,
    facultyId: faculty.faculty_id, facultyCode: faculty.faculty_code,
    departmentId: department.department_id, departmentCode: department.department_code,
  };
}

async function verifyAcademics(client, sectionIds, studentIds) {
  const { rows: [checks] } = await client.query(
    [
      'WITH offering AS (SELECT * FROM section WHERE section_id = ANY($1::bigint[])),',
      'registrations AS (SELECT e.*, s.course_code, s.semester_id, t.starts_on, t.ends_on',
      '  FROM enrollment e JOIN section s USING (section_id) JOIN semester t USING (semester_id)',
      '  WHERE e.student_user_id = ANY($2::varchar[]) AND e.enrollment_status NOT IN ($3, $4)),',
      'meetings AS (SELECT m.*, s.semester_id, s.instructor_user_id FROM section_meeting m JOIN section s USING (section_id)),',
      'exams AS (SELECT x.*, s.semester_id, s.instructor_user_id FROM exam x JOIN section s USING (section_id))',
      'SELECT',
      ' EXISTS (SELECT 1 FROM offering o JOIN enrollment e USING (section_id)',
      '   WHERE e.enrollment_status NOT IN ($3, $4) GROUP BY o.section_id, o.capacity HAVING count(*) > o.capacity) AS capacity,',
      ' EXISTS (SELECT 1 FROM registrations GROUP BY student_user_id, semester_id, course_code',
      '   HAVING count(*) > 1) AS duplicate_course,',
      ' EXISTS (SELECT 1 FROM registrations r JOIN student s ON r.student_user_id = s.user_id',
      '   JOIN section o USING (section_id)',
      '   WHERE extract(year FROM r.starts_on) < s.admission_year OR o.campus_id <> s.campus_id',
      '   OR (r.enrolled_at AT TIME ZONE $5)::date NOT BETWEEN r.starts_on AND r.ends_on',
      "   OR (r.enrollment_status = 'enrolled' AND r.final_grade IS NOT NULL)",
      "   OR (r.enrollment_status = 'completed' AND (r.final_grade IS NULL OR r.final_grade !~ '^(6[0-9]|[789][0-9]|100)$'))",
      "   OR (r.enrollment_status = 'failed' AND (r.final_grade IS NULL OR r.final_grade !~ '^[0-5]?[0-9]$'))",
      '   OR NOT EXISTS (SELECT 1 FROM student_program sp JOIN program_course pc USING (program_id)',
      "     WHERE sp.student_user_id = r.student_user_id AND sp.program_status = 'active' AND pc.course_code = r.course_code)) AS registration,",
      ' EXISTS (SELECT 1 FROM registrations r JOIN course_prerequisite p USING (course_code)',
      '   WHERE NOT EXISTS (SELECT 1 FROM registrations prior WHERE prior.student_user_id = r.student_user_id',
      '     AND prior.course_code = p.required_course_code',
      "     AND ((prior.ends_on < r.starts_on AND prior.enrollment_status = 'completed')",
      "       OR (p.requirement_kind = 'corequisite' AND prior.semester_id = r.semester_id)))) AS requirements,",
      ' EXISTS (SELECT 1 FROM offering s LEFT JOIN meetings m USING (section_id) WHERE m.meeting_id IS NULL) AS missing_meeting,',
      ' EXISTS (SELECT 1 FROM meetings a JOIN meetings b',
      '   ON a.section_id <> b.section_id AND a.semester_id = b.semester_id AND a.weekday = b.weekday',
      '   AND a.starts_at < b.ends_at AND b.starts_at < a.ends_at',
      '   WHERE a.section_id = ANY($1::bigint[]) AND (a.instructor_user_id = b.instructor_user_id',
      '     OR (a.campus_id, a.room_code) = (b.campus_id, b.room_code)',
      '     OR EXISTS (SELECT 1 FROM registrations r JOIN registrations q USING (student_user_id)',
      '       WHERE r.section_id = a.section_id AND q.section_id = b.section_id))) AS meeting_overlap,',
      ' EXISTS (SELECT 1 FROM exams a JOIN exams b',
      '   ON a.section_id <> b.section_id AND a.starts_at < b.ends_at AND b.starts_at < a.ends_at',
      '   WHERE a.section_id = ANY($1::bigint[]) AND (a.instructor_user_id = b.instructor_user_id',
      '     OR (a.campus_id, a.room_code) = (b.campus_id, b.room_code)',
      '     OR EXISTS (SELECT 1 FROM registrations r JOIN registrations q USING (student_user_id)',
      '       WHERE r.section_id = a.section_id AND q.section_id = b.section_id))) AS exam_overlap',
    ].join('\n'), [sectionIds, studentIds, 'dropped', 'withdrawn', 'Asia/Beirut']
  );
  const failures = Object.keys(checks).filter((key) => checks[key]);
  assertSeed(!failures.length, 'Academic consistency checks failed: ' + failures.join(', ') + '.');
}

module.exports = { seedAcademics };

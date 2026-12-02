'use strict';

const AppError = require('../../shared/errors/AppError');
const { gradeDto, limit, semesterDto } = require('./academics.dto');
const { eligibilityFor, mapSchedule } = require('./academics.schedule');
const { readAcademicSnapshot } = require('./academics.repository');

async function requireActiveMember(repository, userId) {
  const member = await repository.findActiveMember(userId);
  if (!member) throw new AppError(404, 'MEMBER_NOT_FOUND', 'University member not found.');
  return member;
}

function semesters() {
  return readAcademicSnapshot(async (repository) => ({
    items: (await repository.listSemesters()).map(semesterDto),
  }));
}

function results(userId) {
  return readAcademicSnapshot(async (repository) => {
    const member = await requireActiveMember(repository, userId);
    const rows = member.student_record ? await repository.listGrades(userId) : [];
    limit(rows.length, 10000);
    return { userId, studentRecord: member.student_record, grades: rows.map(gradeDto) };
  });
}

function snapshot(userId, semesterId) {
  return readAcademicSnapshot(async (repository) => {
    const member = await requireActiveMember(repository, userId);
    const row = await repository.findSemester(semesterId);
    if (!row) throw new AppError(404, 'RECORD_NOT_FOUND', 'This SIS semester is unavailable.');
    const semester = semesterDto(row);
    const catalog = await repository.listOfferedCourses(semesterId);
    limit(catalog.length, 1000);
    const courseCodes = catalog.map((course) => course.course_code);
    const requirements = await repository.listRequirements(courseCodes);
    const sections = await repository.listSections(semesterId, member.student_record ? userId : null);
    const { offerings, actual, unknownAvailability } = mapSchedule(semester, catalog, requirements, sections);
    const academic = {
      studentRecord: member.student_record,
      registration: 'unknown',
      completed: [],
      inProgress: [],
      eligibility: {},
      progress: null,
      actual: null,
    };
    if (member.student_record) {
      const plans = await repository.listActivePlans(userId, courseCodes);
      const history = await repository.listCourseHistory(userId, semesterId);
      const held = await repository.hasActiveHold(userId, semester.endsOn);
      Object.assign(academic, eligibilityFor(offerings.courses, {
        member, semester, plans, held, history, unknownAvailability, complete: offerings.complete,
      }), { registration: actual.length ? 'registered' : 'not_registered', actual });
    }
    return { userId, semesterId, semester, member: academic, offerings };
  });
}

module.exports = { semesters, results, snapshot };

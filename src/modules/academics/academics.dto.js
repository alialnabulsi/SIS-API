'use strict';

const AppError = require('../../shared/errors/AppError');

function unavailable() {
  throw new AppError(503, 'ACADEMICS_UNAVAILABLE', 'University academic data is currently unavailable.');
}

function limit(length, max) {
  if (length > max) unavailable();
}

function date(value, nullable = false) {
  if (nullable && value === null) return null;
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value) unavailable();
  return value;
}

function term(row, nullableDates = false) {
  const startsOn = date(row.starts_on, nullableDates);
  const endsOn = date(row.ends_on, nullableDates);
  if (row.academic_year < 2000 || row.academic_year > 2099 || (startsOn && endsOn && endsOn < startsOn)) {
    unavailable();
  }
  return { term: row.term, academicYear: row.academic_year, startsOn, endsOn };
}

function semesterDto(row) {
  return {
    id: row.semester_id,
    ...term(row),
    registrationOpensAt: null,
    registrationClosesAt: null,
  };
}

function text(value, max, required = true) {
  if (value === null && !required) return null;
  if (typeof value !== 'string' || !value.isWellFormed() || [...value].length > max ||
      /[\p{Cc}&&[^\n]]/v.test(value) ||
      (required && (!value.trim() || /[\p{Cc}\u2028\u2029]/u.test(value)))) unavailable();
  return value;
}

function code(value) {
  if (!/^[a-zA-Z0-9._:/ -]{1,64}$/.test(value) || value !== value.trim() || value === '__proto__') {
    unavailable();
  }
  return value;
}

function gradeDto(row) {
  return {
    semesterId: row.semester_id,
    ...term(row, true),
    courseCode: text(row.course_code, 20),
    credits: row.credits,
    enrollmentStatus: row.enrollment_status,
    finalGrade: text(row.final_grade, 40, false),
  };
}

module.exports = { code, gradeDto, limit, semesterDto, text, unavailable };

'use strict';

const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { periods, programs } = require('./data');

class SeedError extends Error {}

function assertSeed(condition, message) {
  if (!condition) throw new SeedError(message);
}

function createWriter(client) {
  const counts = {};
  async function ensure(table, keys, input, { retain = [] } = {}) {
    if (!input.length) return [];
    // Table/column names come from this seeder. The record values are bound JSON.
    const columns = Object.keys(input[0]);
    const equality = (names) => names.map((name) =>
      'actual.' + name + ' IS NOT DISTINCT FROM wanted.' + name
    ).join(' AND ');
    const matches = equality(keys);
    const check = equality(columns.filter((column) => !retain.includes(column))) || 'true';
    const source = 'jsonb_array_elements($1::jsonb) WITH ORDINALITY AS entry(value, position) ' +
      'CROSS JOIN LATERAL jsonb_populate_record(NULL::' + table + ', entry.value) AS wanted';
    const inputJson = [JSON.stringify(input)];
    const select =
      'SELECT entry.position::int, actual.*, (' + check + ') AS matches FROM ' + source +
      ' LEFT JOIN ' + table + ' AS actual ON ' + matches + ' ORDER BY entry.position';
    let { rows } = await client.query(select, inputJson);
    assertSeed(rows.length === input.length, 'Ambiguous seed key in ' + table + '.');
    const missing = [];
    rows.forEach((row, index) => {
      if (row[keys[0]] === null) missing.push(index);
      else assertSeed(row.matches, 'Existing ' + table + ' conflicts at seed row ' + (index + 1) + '.');
    });
    if (missing.length) {
      const values = missing.map((index) => input[index]);
      await client.query(
        'INSERT INTO ' + table + ' (' + columns.join(', ') + ') SELECT ' + columns.join(', ') +
        ' FROM jsonb_populate_recordset(NULL::' + table + ', $1::jsonb)',
        [JSON.stringify(values)]
      );
      ({ rows } = await client.query(select, inputJson));
    }
    counts[table] = (counts[table] ?? 0) + missing.length;
    return rows;
  }
  return { ensure, counts };
}

const normalizeCourse = (code) => code.replace(/\s/g, '').toUpperCase();

async function readReference(client, writer) {
  // Apply the existing idempotent catalog seed as part of the encompassing transaction.
  const catalog = await readFile(join(__dirname, '../../database/seeds/uob-academic-catalog.sql'), 'utf8');
  const body = catalog.match(/^BEGIN;([\s\S]+)^COMMIT;\s*$/m);
  assertSeed(body, 'The SIS starter catalog must use one BEGIN/COMMIT wrapper.');
  const catalogCounts = 'SELECT (SELECT count(*)::int FROM faculty) AS faculty, ' +
    '(SELECT count(*)::int FROM department) AS department, (SELECT count(*)::int FROM program) AS program, ' +
    '(SELECT count(*)::int FROM course) AS course, (SELECT count(*)::int FROM program_course) AS program_course';
  const { rows: [before] } = await client.query(catalogCounts);
  await client.query(body[1]);
  const { rows: [after] } = await client.query(catalogCounts);
  for (const table of Object.keys(before)) writer.counts[table] = after[table] - before[table];

  const { ensure } = writer;
  async function named(table, key, values, aliases, identity) {
    const { rows } = await client.query('SELECT * FROM ' + table);
    const candidates = rows.filter((row) => identity(row) &&
      (row[key] === values[key] || aliases.includes(row.name.toLowerCase())));
    assertSeed(candidates.length <= 1, 'Ambiguous reference in ' + table + ': ' + values[key] + '.');
    const [record] = candidates.length ? candidates : await ensure(table, [key], [values]);
    assertSeed(aliases.includes(record.name.toLowerCase()), 'Reference key collision in ' + table + '.');
    return record;
  }

  const campuses = {};
  for (const [key, name, city, aliases] of [
    ['KOURA', 'Al Koura Campus', 'Al Koura', [
      'al koura campus', 'al kurah campus', 'main campus', 'koura campus', 'koura', 'al koura',
    ]],
    ['SEG', 'Souk El Gharb Campus', 'Aley', [
      'souk el gharb campus', 'souk el gharb-aley campus', 'souk el gharb',
    ]],
  ]) {
    const campus = await named('campus', 'campus_code', {
      campus_code: key, name, city, country_code: 'LB', time_zone: 'Asia/Beirut',
    }, aliases, () => true);
    assertSeed(campus.time_zone === 'Asia/Beirut' && campus.country_code === 'LB',
      'Invalid country or timezone for ' + key + '.');
    campuses[key] = campus;
  }

  const { rows: [fas] } = await client.query(
    "SELECT * FROM faculty WHERE lower(name) IN ('faculty of arts and sciences', 'faculty of arts & sciences')"
  );
  const business = await named('faculty', 'faculty_code',
    { faculty_code: 'FOBM', name: 'Faculty of Business and Management' },
    ['faculty of business and management', 'faculty of business & management'], () => true);
  const { rows: departments } = await client.query(
    "SELECT * FROM department WHERE faculty_id = $1 AND name IN ('Computer Science', 'Mathematics')",
    [fas.faculty_id]
  );
  const businessDepartment = await named('department', 'department_code', {
    faculty_id: business.faculty_id, department_code: 'BUS', name: 'Business Administration',
  }, ['business administration', 'business administration department', 'department of business administration'],
  (row) => row.faculty_id === business.faculty_id);
  const businessProgram = await named('program', 'program_code', {
    program_code: 'BBA', department_id: businessDepartment.department_id,
    name: 'Bachelor of Business Administration', degree_level: 'bachelor',
  }, ['bachelor of business administration', 'business administration', 'bba in business administration', 'bba'],
  (row) => row.program_code === 'BBA' ||
    (row.department_id === businessDepartment.department_id && row.degree_level === 'bachelor'));
  assertSeed(businessProgram.degree_level === 'bachelor' &&
    businessProgram.department_id === businessDepartment.department_id, 'BBA reference key collision.');

  const { rows: degrees } = await client.query(
    "SELECT * FROM program WHERE department_id = ANY($1::int[]) AND degree_level = 'bachelor'",
    [departments.map((department) => department.department_id)]
  );
  const reference = { BUS: { degree: businessProgram, department: businessDepartment, faculty: business } };
  for (const [key, name] of [['CS', 'Computer Science'], ['MATH', 'Mathematics']]) {
    const department = departments.find((item) => item.name === name);
    const degree = degrees.find((item) => item.department_id === department.department_id &&
      [name, 'BS in ' + name, 'Bachelor of Science in ' + name].includes(item.name));
    reference[key] = { degree, department, faculty: fas };
  }

  const { rows: existingCourses } = await client.query('SELECT * FROM course');
  const courseDefinitions = new Map(programs.flatMap(({ levels }) => levels.flat())
    .map((definition) => [definition[0], definition]));
  const courses = {};
  const newCourses = [];
  for (const [code, title, credits] of courseDefinitions.values()) {
    const matched = existingCourses.filter((row) => normalizeCourse(row.course_code) === normalizeCourse(code));
    assertSeed(matched.length <= 1, 'Ambiguous course code ' + code + '.');
    if (matched.length) {
      assertSeed(Number(matched[0].credits) === credits && matched[0].name.trim(),
        'Course reference has incompatible credits or title for ' + code + '.');
      courses[code] = matched[0].course_code;
    } else {
      newCourses.push({ course_code: code, name: title, credits });
      courses[code] = code;
    }
  }
  await ensure('course', ['course_code'], newCourses);
  const programCourses = programs.flatMap(({ key, levels }) => levels.flat().map(([code]) => ({
    program_id: reference[key].degree.program_id, course_code: courses[code],
    requirement_type: (key === 'BUS' && !['ACCT 210', 'ECON 201', 'MGMT 220', 'MRKT 220'].includes(code)) ||
      (key === 'MATH' && ['MATH 220', 'MATH 221', 'MATH 243', 'MATH 244', 'MATH 245', 'MATH 264'].includes(code))
      ? 'elective' : 'required',
  })));
  await ensure('program_course', ['program_id', 'course_code'], programCourses, { retain: ['requirement_type'] });

  const requirements = [...courseDefinitions.values()].flatMap(([code, , , previous = [], together]) => [
    ...previous.map((required) => [required, 'prerequisite']),
    ...(together ? [[together, 'corequisite']] : []),
  ].map(([required, kind]) => ({
    course_code: courses[code], required_course_code: courses[required], requirement_kind: kind,
  })));
  await ensure('course_prerequisite', ['course_code', 'required_course_code'], requirements);

  const terms = await ensure('semester', ['term', 'academic_year'], periods.map((period) => ({
    term: period.term, academic_year: period.year, starts_on: period.starts, ends_on: period.ends,
  })), { retain: ['starts_on', 'ends_on'] });
  const { rows: dates } = await client.query(
    'SELECT semester_id, starts_on::text, ends_on::text FROM semester WHERE semester_id = ANY($1::int[])',
    [terms.map((row) => row.semester_id)]
  );
  const semesters = terms.map((term, index) => {
    const date = dates.find((item) => item.semester_id === term.semester_id);
    const period = periods[index];
    assertSeed(date.starts_on && date.ends_on && date.starts_on < date.ends_on &&
      date.starts_on.slice(0, 4) === String(period.year) && date.ends_on.slice(0, 4) === String(period.year),
    'Semester needs a valid date range: ' + period.term + ' ' + period.year + '.');
    return { ...period, id: term.semester_id, starts: date.starts_on, ends: date.ends_on };
  });
  assertSeed(semesters.every((semester, index) => !index || semesters[index - 1].ends < semester.starts),
    'Existing Expo semesters overlap.');
  return { campuses, courses, reference, semesters };
}

module.exports = { SeedError, assertSeed, createWriter, readReference };

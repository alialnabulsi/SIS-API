'use strict';

const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');
const { mapSchedule, eligibilityFor } = require('../src/modules/academics/academics.schedule');

test('schedule retains actual full sections and refuses incomplete or conflicting choices', () => {
  const semester = { startsOn: '2000-01-01', endsOn: '2000-03-31' };
  const course = { course_code: 'TEST 100', name: 'Test Course', credits: 0 };
  const meeting = { weekday: 'monday', start_minute: 480, end_minute: 540, room: null };
  const section = {
    course_code: course.course_code, section_number: '01', time_zone: 'Asia/Beirut', campus_code: 'MAIN',
  };
  const schedule = mapSchedule(semester, [course], [], [
    { ...section, section_id: '1', actual: true, available: false, meetings: [] },
    { ...section, section_id: '2', actual: false, available: true, meetings: [meeting, { ...meeting, start_minute: 500 }] },
    { ...section, section_id: '3', actual: false, available: true, meetings: [meeting, { ...meeting, weekday: 'wednesday' }] },
    { ...section, section_id: '4', actual: false, available: true, meetings: [{ ...meeting, start_minute: 480.5 }] },
  ]);
  assert.equal(schedule.offerings.complete, false);
  assert.equal(schedule.actual[0].components[0].meetings, null);
  const [bundle] = schedule.offerings.courses[0].bundles;
  assert.equal(schedule.offerings.courses[0].bundles.length, 1);
  assert.equal(bundle.id, 'section:3');
  assert.deepEqual(bundle.components[0].meetings, [{
    days: [1, 3], startMinute: 480, endMinute: 540, startDate: '2000-01-01',
    endDate: '2000-03-31', weekAnchor: '2000-01-03', weekInterval: 1, location: null,
  }]);
});

test('eligibility keeps reciprocal corequisites viable and propagates unavailable ones', () => {
  const courses = [
    { id: 'A', prerequisites: [], corequisites: ['B'], bundles: [{}] },
    { id: 'B', prerequisites: [], corequisites: ['A'], bundles: [{}] },
    { id: 'C', prerequisites: ['D'], corequisites: [], bundles: [{}] },
    { id: 'E', prerequisites: [], corequisites: ['C'], bundles: [{}] },
  ];
  const context = {
    member: { academic_status: 'active', admission_year: 2024 }, semester: { academicYear: 2026 },
    plans: [{ mapped: true, courses: ['A', 'B', 'C', 'E'] }], held: false, complete: true,
    history: [{ course_code: 'D', in_progress: true }], unknownAvailability: new Set(),
  };
  const result = eligibilityFor(courses, context);
  assert.equal(result.eligibility.A.status, 'eligible');
  assert.equal(result.eligibility.B.status, 'eligible');
  assert.equal(result.eligibility.C.status, 'unknown');
  assert.equal(result.eligibility.E.status, 'unknown');

  const full = courses.map((course) => course.id === 'B' ? { ...course, bundles: [] } : course);
  const fullResult = eligibilityFor(full, context);
  assert.equal(fullResult.eligibility.A.status, 'ineligible');
  assert.equal(fullResult.eligibility.B.status, 'ineligible');
  const noPlan = eligibilityFor(courses, { ...context, plans: [] });
  assert.equal(noPlan.eligibility.A.status, 'unknown');
});

const fixtureUrl = process.env.SIS_ACADEMICS_TEST_URL;

test('academic routes serve the isolated Expo data with correct ownership and client compatibility', {
  skip: !fixtureUrl && 'Set SIS_ACADEMICS_TEST_URL to a local Expo fixture.',
}, async (t) => {
  const url = new URL(fixtureUrl);
  assert(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Use a local fixture.');
  process.env.DATABASE_URL = fixtureUrl;
  process.env.DB_SSL = 'false';
  const serviceKey = randomBytes(32).toString('base64url');
  process.env.SIS_SERVICE_API_KEY = serviceKey;
  const app = require('../src/app');
  const { closePool } = require('../src/config/database');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((done) => server.close(done));
    await closePool();
  });

  const origin = 'http://127.0.0.1:' + server.address().port;
  const termPath = '/academics/semesters';
  const resultPath = (user) => '/members/' + user + '/academics/results';
  const snapshotPath = (user, id) => '/members/' + user + '/academics/semesters/' + id + '/snapshot';
  async function request(path, status = 200, method = 'GET', authorization = 'Bearer ' + serviceKey) {
    const response = await fetch(origin + '/api/v1' + path, { method, headers: { authorization } });
    assert.equal(response.status, status);
    const envelope = await response.json();
    if (status === 200) {
      assert.deepEqual(Object.keys(envelope), ['data']);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return envelope.data;
    }
    assert.deepEqual(Object.keys(envelope), ['error']);
    assert.equal(typeof envelope.error.message, 'string');
    return envelope.error.code;
  }

  const { items: terms } = await request(termPath);
  assert(terms.length >= 6);
  const current = terms.find((term) => term.academicYear === 2026 && term.term === 'fall');
  const upcoming = terms.find((term) => term.academicYear === 2027 && term.term === 'spring');
  assert(current && upcoming);
  assert(terms.every((term) => term.registrationOpensAt === null && term.registrationClosesAt === null));

  for (const path of [termPath, resultPath('EXPOS001'), snapshotPath('EXPOS001', current.id)]) {
    assert.equal(await request(path, 401, 'GET', ''), 'SERVICE_UNAUTHORIZED');
    assert.equal(await request(path, 404, 'POST'), 'ROUTE_NOT_FOUND');
  }
  assert.equal(await request(resultPath('invalid!'), 400), 'VALIDATION_ERROR');
  assert.equal(await request(resultPath('MISSING'), 404), 'MEMBER_NOT_FOUND');
  assert.equal(await request(snapshotPath('EXPOS001', '01'), 400), 'VALIDATION_ERROR');
  assert.equal(await request(snapshotPath('EXPOS001', '2147483647'), 404), 'RECORD_NOT_FOUND');

  const grades = await request(resultPath('EXPOS001'));
  assert.equal(grades.userId, 'EXPOS001');
  assert.equal(grades.studentRecord, true);
  assert(grades.grades.length && grades.grades.every((grade) =>
    typeof grade.credits === 'number' && ['completed', 'failed'].includes(grade.enrollmentStatus)));
  assert.notDeepEqual((await request(resultPath('EXPOS002'))).grades, grades.grades);
  assert.deepEqual(await request(resultPath('EXPOS009')), { userId: 'EXPOS009', studentRecord: true, grades: [] });
  assert.deepEqual(await request(resultPath('EXPOV001')), { userId: 'EXPOV001', studentRecord: false, grades: [] });

  const student = await request(snapshotPath('EXPOS001', current.id));
  const peer = await request(snapshotPath('EXPOS002', current.id));
  const advisor = await request(snapshotPath('EXPOV001', current.id));
  const planner = await request(snapshotPath('EXPOS003', upcoming.id));
  assert.equal(student.userId, 'EXPOS001');
  assert.equal(student.semesterId, current.id);
  assert.equal(student.member.registration, 'registered');
  assert.equal(student.member.progress, null);
  assert(student.member.actual.length > 0);
  assert.notDeepEqual(student.member.actual, peer.member.actual);
  assert.deepEqual(advisor.member, {
    studentRecord: false, registration: 'unknown', completed: [], inProgress: [],
    eligibility: {}, progress: null, actual: null,
  });
  assert.deepEqual(student.offerings, peer.offerings);
  assert.deepEqual(student.offerings, advisor.offerings);
  const structures = student.offerings.courses.find((course) => course.id === 'CSIS 216');
  assert.deepEqual(structures.prerequisites, ['CSIS 215']);
  assert.deepEqual(structures.corequisites, ['CSIS 287']);
  assert.equal(planner.member.registration, 'not_registered');
  assert.deepEqual(planner.member.actual, []);
  assert.equal(planner.member.eligibility['MGMT 250'].status, 'eligible');

  await t.test('existing Balamandian-API adapter and Scheduler generator consume the HTTP responses', {
    skip: !process.env.BALAMANDIAN_API_DIST && 'Set BALAMANDIAN_API_DIST to the existing app API build.',
  }, async () => {
    const dist = process.env.BALAMANDIAN_API_DIST;
    const load = (path) => import(pathToFileURL(resolve(dist, path)).href);
    const [{ SisAdapter }, { SisAcademicsAdapter }, { generateSchedules }, { planning }] = await Promise.all([
      load('integrations/sis/sis.adapter.js'), load('integrations/sis/sis.academics.js'),
      load('modules/scheduler/scheduler.generator.js'), load('modules/scheduler/scheduler.service.js'),
    ]);
    const adapter = new SisAcademicsAdapter(new SisAdapter({
      sisBaseUrl: origin, sisServiceKey: serviceKey, sisTimeoutMs: 5000,
    }));
    const normalized = await adapter.semesters();
    assert(normalized.some((term) => term.id === String(current.id)));
    const results = await adapter.results('EXPOS001');
    assert.equal(results.calculation, 'numeric_enrollments');
    assert.equal((await adapter.results('EXPOV001')).reason, 'NO_STUDENT_RECORD');
    const [registered, forPlanning] = await Promise.all([
      adapter.snapshot('EXPOS001', String(current.id)), adapter.snapshot('EXPOS003', String(upcoming.id)),
    ]);
    assert.equal(registered.member.data.registration, 'registered');
    assert.equal(forPlanning.member.data.registration, 'not_registered');
    assert.equal(planning(forPlanning.semester, forPlanning.member).enabled, false);
    const configured = {
      ...forPlanning.semester, phase: 'upcoming',
      registrationOpensAt: new Date(Date.now() - 60000), registrationClosesAt: new Date(Date.now() + 60000),
    };
    assert.equal(planning(configured, forPlanning.member).enabled, true);
    assert.equal(planning(configured, registered.member).enabled, false);
    const options = generateSchedules(forPlanning.offerings.data, forPlanning.member.data, ['MGMT 250'], 3);
    assert(options.options.length > 0);
  });
});

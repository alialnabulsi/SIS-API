'use strict';

const { getPool, query } = require('../../config/database');

const termColumns = "t.semester_id, t.term, t.academic_year, " +
  "to_char(t.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(t.ends_on, 'YYYY-MM-DD') AS ends_on";
const registered = "('enrolled', 'completed', 'failed', 'incomplete')";
const termRank = (alias) => "CASE " + alias + ".term WHEN 'fall' THEN 3 WHEN 'summer' THEN 2 ELSE 1 END";

function createAcademicsRepository(read = query) {
  async function rows(sql, params = []) {
    return (await read(sql, params)).rows;
  }

  return {
    listSemesters() {
      return rows(
        `SELECT ${termColumns} FROM semester t
         WHERE t.academic_year BETWEEN 2000 AND 2099 AND t.starts_on >= DATE '2000-01-01'
           AND t.ends_on <= DATE '2099-12-31'
         ORDER BY t.starts_on DESC, t.ends_on DESC, t.semester_id DESC LIMIT 100`
      );
    },

    async findSemester(semesterId) {
      const [semester] = await rows(
        `SELECT ${termColumns} FROM semester t WHERE t.semester_id = $1`, [semesterId]
      );
      return semester;
    },

    async findActiveMember(userId) {
      const [member] = await rows(
        `SELECT u.user_id, s.user_id IS NOT NULL AS student_record,
                s.academic_status, s.admission_year
         FROM sis_user u LEFT JOIN student s ON s.user_id = u.user_id
         WHERE u.user_id = $1 AND u.account_status = 'active'`, [userId]
      );
      return member;
    },

    listGrades(userId) {
      return rows(
        `SELECT ${termColumns}, s.course_code, c.credits::float8 AS credits,
                e.enrollment_status, e.final_grade
         FROM enrollment e JOIN section s USING (section_id) JOIN semester t USING (semester_id)
         JOIN course c USING (course_code)
         WHERE e.student_user_id = $1 AND e.enrollment_status IN ('completed', 'failed')
         ORDER BY t.academic_year DESC, ${termRank('t')} DESC, c.course_code, e.enrollment_id LIMIT 10001`,
        [userId]
      );
    },

    listOfferedCourses(semesterId) {
      return rows(
        `SELECT c.course_code, c.name, c.credits::float8 AS credits FROM course c
         WHERE EXISTS (
           SELECT 1 FROM section s WHERE s.semester_id = $1 AND s.course_code = c.course_code
         )
         ORDER BY c.course_code LIMIT 1001`, [semesterId]
      );
    },

    listRequirements(courseCodes) {
      return rows(
        `SELECT course_code, required_course_code, requirement_kind
         FROM course_prerequisite WHERE course_code = ANY($1::varchar[])
         ORDER BY course_code, required_course_code`, [courseCodes]
      );
    },

    listSections(semesterId, userId) {
      return rows(
        `WITH term_sections AS (
           SELECT s.section_id, s.course_code, s.section_number, s.campus_id,
                  count(e.enrollment_id) < s.capacity AS available,
                  coalesce(bool_or(e.student_user_id = $2), false) AS actual
           FROM section s LEFT JOIN enrollment e
             ON e.section_id = s.section_id AND e.enrollment_status IN ${registered}
           WHERE s.semester_id = $1
           GROUP BY s.section_id
         )
         SELECT s.*, c.campus_code, c.time_zone,
                coalesce(meetings.items, '[]'::jsonb) AS meetings
         FROM term_sections s JOIN campus c USING (campus_id)
         CROSS JOIN LATERAL (
           SELECT jsonb_agg(to_jsonb(m) ORDER BY m.weekday, m.start_minute, m.end_minute, m.meeting_id) AS items
           FROM (
             SELECT sm.meeting_id, sm.weekday,
                    extract(epoch FROM sm.starts_at) / 60 AS start_minute,
                    extract(epoch FROM sm.ends_at) / 60 AS end_minute,
                    coalesce(nullif(btrim(r.display_name), ''), sm.room_code) AS room
             FROM section_meeting sm
             LEFT JOIN room_label r ON (r.campus_id, r.room_code) = (sm.campus_id, sm.room_code)
             WHERE sm.section_id = s.section_id
             ORDER BY sm.meeting_id LIMIT 211
           ) m
         ) meetings
         WHERE s.available OR s.actual
         ORDER BY s.course_code, s.section_id`,
        [semesterId, userId]
      );
    },

    listCourseHistory(userId, semesterId) {
      return rows(
        `WITH attempts AS (
           SELECT s.course_code, s.semester_id,
                  bool_and(e.enrollment_status = 'completed') AS completed,
                  bool_or(e.enrollment_status = 'completed') AS has_completion,
                  bool_or(e.enrollment_status IN ('enrolled', 'incomplete')) AS has_unresolved,
                  bool_or(e.enrollment_status = 'incomplete' OR (
                    e.enrollment_status = 'enrolled' AND (t.semester_id = target.semester_id OR
                    t.ends_on >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Beirut')::date)
                  )) AS in_progress
           FROM enrollment e JOIN section s USING (section_id)
           JOIN semester t USING (semester_id) JOIN semester target ON target.semester_id = $2
           WHERE e.student_user_id = $1 AND e.enrollment_status IN ${registered}
             AND (t.academic_year, ${termRank('t')}) <= (target.academic_year, ${termRank('target')})
           GROUP BY s.course_code, s.semester_id
         )
         SELECT course_code, bool_or(completed) AS completed, bool_or(in_progress) AS in_progress,
                bool_or((has_completion AND NOT completed) OR has_unresolved) AS uncertain
         FROM attempts GROUP BY course_code ORDER BY course_code`,
        [userId, semesterId]
      );
    },

    listActivePlans(userId, courseCodes) {
      return rows(
        `SELECT EXISTS (SELECT 1 FROM program_course pc WHERE pc.program_id = sp.program_id) AS mapped,
                ARRAY(SELECT pc.course_code FROM program_course pc
                      WHERE pc.program_id = sp.program_id AND pc.course_code = ANY($2::varchar[])
                      ORDER BY pc.course_code) AS courses
         FROM student_program sp
         WHERE sp.student_user_id = $1 AND sp.program_status = 'active'
         ORDER BY sp.program_id`, [userId, courseCodes]
      );
    },

    async hasActiveHold(userId, endsOn) {
      const [{ held }] = await rows(
        `SELECT EXISTS (
           SELECT 1 FROM student_hold h
           CROSS JOIN (SELECT least(CURRENT_TIMESTAMP,
             (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Beirut') - interval '1 microsecond') AS at) cutoff
           WHERE h.student_user_id = $1 AND h.placed_at <= cutoff.at
             AND (h.released_at IS NULL OR h.released_at > cutoff.at)
         ) AS held`,
        [userId, endsOn]
      );
      return held;
    },
  };
}

async function readAcademicSnapshot(operation) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '3s'");
    const result = await operation(createAcademicsRepository(client.query.bind(client)));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { createAcademicsRepository, readAcademicSnapshot };

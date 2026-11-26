'use strict';

const { Router } = require('express');
const { query } = require('../../config/database');
const serviceAuth = require('../../shared/middleware/serviceAuth');
const AppError = require('../../shared/errors/AppError');

const pageSize = 80;
const statements = {
  departments: `SELECT d.department_id AS id, d.department_code AS code, d.name,
      f.faculty_code AS faculty FROM department d JOIN faculty f USING (faculty_id)
    WHERE d.department_id > $1 ORDER BY d.department_id LIMIT 81`,
  courses: `SELECT c.course_code AS code,c.name,
      COALESCE((SELECT array_agg(DISTINCT p.department_id ORDER BY p.department_id)
        FROM program_course pc JOIN program p USING (program_id) WHERE pc.course_code=c.course_code),'{}') AS "departmentIds"
    FROM course c WHERE c.course_code > $1 ORDER BY c.course_code LIMIT 81`,
};

function createCatalogRouter({ read = query, authenticate = serviceAuth } = {}) {
  const router = Router();
  router.get('/:catalog', authenticate, async (req, res, next) => {
    try {
      const kind = req.params.catalog;
      if (!Object.hasOwn(statements, kind)) {
        throw new AppError(404, 'NOT_FOUND', 'Catalog not found.');
      }
      const cursor = req.query.after ?? (kind === 'departments' ? '0' : '');
      if (typeof cursor !== 'string' || (kind === 'departments'
        ? !/^\d{1,10}$/.test(cursor) || Number(cursor) > 2147483647
        : cursor.length > 20)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid catalog cursor.');
      }
      const { rows } = await read(statements[kind], [cursor]);
      const items = rows.slice(0, pageSize);
      const last = items.at(-1);
      res.set('Cache-Control', 'no-store').json({ data: {
        items, next: rows.length > pageSize ? String(last.id ?? last.code) : null,
      } });
    } catch (error) {
      next(error);
    }
  });
  return router;
}

module.exports = createCatalogRouter();
module.exports.createCatalogRouter = createCatalogRouter;

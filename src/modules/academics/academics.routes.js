'use strict';

const { Router } = require('express');
const serviceAuth = require('../../shared/middleware/serviceAuth');
const AppError = require('../../shared/errors/AppError');
const { validateUserId } = require('../members/members.validator');
const { limit } = require('./academics.dto');
const academics = require('./academics.service');

const router = Router();

function send(response, data) {
  const payload = JSON.stringify({ data });
  limit(Buffer.byteLength(payload), 4 * 1024 * 1024);
  response.set('Cache-Control', 'no-store').type('json').send(payload);
}

router.get('/academics/semesters', serviceAuth, async (request, response) => {
  send(response, await academics.semesters());
});

router.get('/members/:userId/academics/results', serviceAuth, validateUserId, async (request, response) => {
  send(response, await academics.results(request.params.userId));
});

router.get('/members/:userId/academics/semesters/:semesterId/snapshot',
  serviceAuth, validateUserId, async (request, response) => {
    const { userId, semesterId } = request.params;
    if (!/^[1-9]\d{0,9}$/.test(semesterId) || Number(semesterId) > 2147483647) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid SIS semester ID.');
    }
    send(response, await academics.snapshot(userId, Number(semesterId)));
  }
);

module.exports = router;

'use strict';

const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const { createCatalogRouter } = require('../src/modules/catalog/catalog.routes');
const { errorHandler } = require('../src/shared/middleware/errorHandler');

test('catalog uses service authentication and returns bounded metadata pages', async (t) => {
  const key = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFG';
  process.env.SIS_SERVICE_API_KEY = key;
  const calls = [];
  const app = express();
  app.use('/api/v1/catalog', createCatalogRouter({read: async (sql, values) => {
    calls.push({sql, values});
    return {rows: Array.from({length:81}, (_,i) => ({id:i+1,code:`D${i+1}`,name:'Department',faculty:'SCI'}))};
  }}));
  app.use(errorHandler);
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); });
  const url = `http://127.0.0.1:${server.address().port}/api/v1/catalog/`;
  const headers = {Authorization:`Bearer ${key}`};
  assert.equal((await fetch(`${url}departments`)).status,401);
  assert.equal((await fetch(`${url}departments?after=invalid`,{headers})).status,400);
  assert.equal((await fetch(`${url}people`,{headers})).status,404);
  const response = await fetch(`${url}departments?after=17`,{headers});
  const {data} = await response.json();
  assert.equal(data.next,'80');
  assert.equal(data.items.length,80);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(calls[0].values,['17']);
  await fetch(`${url}courses`,{headers});
  assert.match(calls[1].sql,/program_course/);
});

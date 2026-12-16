'use strict';
const fake = require('./support/fake-firebase');
const { test } = require('node:test');
const assert = require('node:assert');
const { handle } = require('../src/router');
const { clientIp, edgeOk } = require('../src/lib/clientip');

async function call(method, path, { token, body, query, headers } = {}) {
  let status = 0, out = '';
  const res = { set() { return res; }, status(s) { status = s; return res; }, send(b) { out = b; }, end() { } };
  await handle({ method, path, query: query || {}, body: body || {}, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers } }, res);
  return { status, body: out ? JSON.parse(out) : null };
}

test('spoofed client addresses are ignored without the edge key', () => {
  const req = { headers: { 'cf-connecting-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2, 9.9.9.9' } };
  assert.equal(clientIp(req, false), '9.9.9.9');
  assert.equal(clientIp(req, true), '1.1.1.1');
  assert.equal(clientIp({ headers: { 'x-forwarded-for': 'a'.repeat(900) + '/x' } }, false), 'unknown');
  assert.equal(edgeOk({ headers: { 'x-edge-key': 'bad' } }, 'good'), false);
  assert.equal(edgeOk({ headers: {} }, ''), false);
});

test('expected refusals never write Firestore', async () => {
  fake.reset(); const before = fake.fs.size;
  for (let i = 0; i < 20; i++) assert.equal((await call('GET', '/editor')).status, 501);
  assert.equal(fake.fs.size, before);
});

test('a non-agent cannot consume the result submission ceiling', async () => {
  fake.reset(); fake.user('m', 'um', 'm@x.org');
  fake.write('adm/cfg/loadCap', 20);
  require('../src/lib/governor').reset();
  for (let i = 0; i < 30; i++) assert.equal((await call('POST', '/results/stage', { token: 'm' })).status, 403);
  await require('../src/lib/governor').govern();   // ceiling untouched
});

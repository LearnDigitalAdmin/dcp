'use strict';
/* Remote-controlled big screen: importance order, lower-race strip, standby, root-wide position switches. */
const fake = require('./support/fake-firebase');
process.env.ID_PEPPER = 'test-pepper'; process.env.DATA_KEYS = JSON.stringify({ current: 'k1', keys: { k1: Buffer.alloc(32, 7).toString('base64') } });
const test = require('node:test'), assert = require('node:assert/strict');
const { handle } = require('../src/router');
console.log = () => { }; console.warn = () => { }; console.error = () => { };
async function call(token, path, body, method = 'POST') {
  const [p, qs] = path.split('?'), out = { status: 0, body: null }, res = { set() { return res; }, status(s) { out.status = s; return res; }, send(b) { out.body = typeof b === 'string' ? JSON.parse(b) : b; return res; }, end() { return res; } };
  await handle({ method, path: '/api' + p, query: Object.fromEntries(new URLSearchParams(qs || '')), headers: token ? { authorization: 'Bearer ' + token } : {}, body, ip: '1.1.1.1' }, res); return out;
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[1]} ${JSON.stringify(a[2])} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const poll = (k, s, x = {}) => call(null, '/screen/poll', { k, s, ...x });
let G, T, id;
test.before(async () => {
  fake.user('root', 'r1', 'root@x.org', 'root'); fake.user('special', 's1', 'sp@x.org', 'special');
  const s = await ok('root', '/root/demo', { action: 'start', type: 'general', scope: 'county', c: '168', centres: 24, streams: 1, seed: 21 }); G = s.e;
  for (let i = 0; i < 80; i++) { const r = await ok('root', '/root/demo', { action: 'step', e: G, n: 25 }); if (r.run !== 'run') break; }
  const c = await ok('root', '/root/screen', { action: 'create', nm: 'Main hall', e: G }); T = c.token; id = c.id;
});

test('auto mode rotates through positions in importance order; Governor leads, MPs run underneath', async () => {
  const seen = []; const real = Date.now; let t = real();
  try { for (let i = 0; i < 14; i++) { Date.now = () => t + i * 15000; const r = await poll(T, 'tvAAAAAAA1'); assert.equal(r.status, 200); seen.push(r.body.r); } } finally { Date.now = real; }
  const order = [...new Set(seen)], gi = order.indexOf('gov'); assert.ok(gi >= 0 && order.filter(r => r.startsWith('mp')).length >= 2, 'both positions come round'); assert.ok(order.slice(gi + 1).concat(order.slice(0, gi)).every(r => r.startsWith('mp')), 'Governor is the most important, MPs follow');
  const gov = await ok('root', '/root/screen', { action: 'set', id, r: 'gov' }); assert.ok(gov);
  const p = await poll(T, 'tvAAAAAAA1'); assert.equal(p.body.r, 'gov'); assert.equal(p.body.pinned, true); assert.ok(p.body.under.length >= 1 && p.body.under.every(u => u.r.startsWith('mp')), 'governor is followed by the MPs of the county');
  assert.ok(p.body.under[0].top.length >= 2 && p.body.under[0].top[0].n && typeof p.body.under[0].N === 'number'); assert.equal(p.body.names.c['168'], 'Naivasha');
  const wins = p.body.live.nodes.k['032']; assert.equal(typeof wins.final, 'boolean'); assert.ok('win' in wins);
});

test('remote control: scene changes are seen on the next poll; lower strip and standby switches', async () => {
  const a = await poll(T, 'tvAAAAAAA1'); const same = await poll(T, 'tvAAAAAAA1', { seq: a.body.seq, r: a.body.r, e: G, st: a.body.state, cv: a.body.cv }); assert.equal(same.body.same, true);
  await ok('root', '/root/screen', { action: 'set', id, u: false }); const b = await poll(T, 'tvAAAAAAA1', { seq: a.body.seq, r: a.body.r, e: G, st: a.body.state, cv: a.body.cv });
  assert.equal(b.body.same, undefined); assert.deepEqual(b.body.under, []);
  await ok('root', '/root/screen', { action: 'set', id, hold: true }); assert.equal((await poll(T, 'tvAAAAAAA1')).body.hold, true);
  await ok('root', '/root/screen', { action: 'set', id, hold: false, u: true, sec: 30, r: 'gov' }); const c = await poll(T, 'tvAAAAAAA1'); assert.equal(c.body.sec, 30); assert.ok(c.body.under.length);
  await ok('root', '/root/screen', { action: 'set', id, r: 'mp168' }); const d = await poll(T, 'tvAAAAAAA1'); assert.equal(d.body.r, 'mp168'); assert.deepEqual(d.body.under, [], 'this county demo has no ward races');
  const l = await ok('root', '/root/screen', { action: 'list' }); assert.equal(l.rows[0].r, 'mp168'); assert.equal(l.rows[0].u, true); assert.equal(l.races[G][0].k, 'gov'); assert.ok(l.positions.some(p => p.k === 'mca'));
  const bad = await call('special', '/root/screen', { action: 'posOff', off: ['gov'] }); assert.equal(bad.status, 403);
});

test('root-wide switches: an off position is not built for screens and not served on public pages; pinned-but-off says why', async () => {
  const pub0 = await call('root', `/public/results/live?e=${G}&r=gov`, null, 'GET'); assert.equal(pub0.status, 200);
  await ok('root', '/root/screen', { action: 'posOff', off: ['gov'] });
  const pub = await call('root', `/public/results/live?e=${G}&r=gov`, null, 'GET'); assert.equal(pub.status, 409); assert.match(pub.body.error.message, /switched off/);
  assert.equal((await call('root', `/public/results/live?e=${G}&r=mp168`, null, 'GET')).status, 200, 'other positions keep streaming');
  await ok('root', '/root/screen', { action: 'set', id, r: 'gov' }); const pin = await poll(T, 'tvAAAAAAA1'); assert.match(pin.body.blocked, /switched off/); assert.equal(pin.body.live, undefined);
  await ok('root', '/root/screen', { action: 'set', id, r: '' }); const auto = await poll(T, 'tvAAAAAAA1'); assert.ok(auto.body.r.startsWith('mp'), 'auto skips the switched-off position');
  const l = await ok('root', '/root/screen', { action: 'list' }); assert.equal(l.off.gov, 1); assert.equal(l.races[G].find(x => x.k === 'gov').off, true);
  await ok('root', '/root/screen', { action: 'posOff', off: [] }); assert.equal((await call('root', `/public/results/live?e=${G}&r=gov`, null, 'GET')).status, 200);
  await ok('root', '/root/demo', { action: 'reset', all: true });
});

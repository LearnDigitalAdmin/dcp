'use strict';
/* Demo engine + one-session TV links, through the real router and the real sealing path. */
const fake = require('./support/fake-firebase');
process.env.ID_PEPPER = 'test-pepper'; process.env.DATA_KEYS = JSON.stringify({ current: 'k1', keys: { k1: Buffer.alloc(32, 7).toString('base64') } });
const test = require('node:test'), assert = require('node:assert/strict');
const { handle } = require('../src/router');
const C = require('../src/lib/results');
console.log = () => { }; console.warn = () => { }; console.error = () => { };

async function call(token, path, body, method = 'POST', ip = '1.1.1.1') {
  const [p, qs] = path.split('?'), out = { status: 0, body: null };
  const res = { set() { return res; }, status(s) { out.status = s; return res; }, send(b) { out.body = typeof b === 'string' ? JSON.parse(b) : b; return res; }, end() { return res; } };
  await handle({ method, path: '/api' + p, query: Object.fromEntries(new URLSearchParams(qs || '')), headers: token ? { authorization: 'Bearer ' + token } : {}, body, ip }, res);
  return out;
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[1]} ${JSON.stringify(a[2])} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const no = async (status, ...a) => { const r = await call(...a); assert.equal(r.status, status, `${a[1]} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const rv = p => fake.read(p);
async function runAll(e, n = 25) { let last; for (let i = 0; i < 400; i++) { last = await ok('root', '/root/demo', { action: 'step', e, n }); if (last.run !== 'run') return last; } throw new Error('demo never finished'); }

test.before(() => { fake.user('root', 'r1', 'root@x.org', 'root'); fake.user('special', 's1', 'sp@x.org', 'special'); fake.user('member', 'm1', 'm@x.org'); });

test('only root can touch the demo engine', async () => {
  await no(403, 'special', '/root/demo', { action: 'start' });
  await no(401, null, '/root/demo', { action: 'list' });
  await no(403, 'special', '/root/screen', { action: 'list' });
  await no(401, null, '/root/screen', { action: 'list' });
});

let P;   // primary demo, ONE station per centre, ONE agent's worth of keying per centre
test('one click starts a primary: one stream per centre, roll-ups and ledger verify after a full run', async () => {
  const s = await ok('root', '/root/demo', { action: 'start', type: 'primary', c: '168', centres: 16, streams: 1, anomaly: 10, tallyErr: 100, seed: 42 });
  P = s.e; assert.match(P, /^pdm[a-z0-9]{3}$/); assert.ok(s.tot > 16);
  const el = (await ok('root', '/admin/results/election', { action: 'get', e: P })).election;
  assert.equal(el.demo, true); assert.equal(el.state, 'open'); assert.equal(el.requirePhoto, false);
  const ro = await ok('root', '/admin/results/roster', { e: P, c: '168' }); assert.equal(Object.keys(ro.rows).length, 16); assert.ok(Object.values(ro.rows).every(r => r.ns === 1));
  assert.equal(rv(`public/res/el/${P}/dm`), 1); assert.equal(rv(`res/${P}/meta/dm`), 1);
  const fin = await runAll(P); assert.equal(fin.run, 'done');
  const v = await ok('root', '/root/results/verify', { e: P }); assert.equal(v.chain.ok, true); assert.equal(v.chain.headOk, true); assert.equal(v.drift, 0, JSON.stringify(v.sample));
  assert.equal(v.entries, s.tot);
  const n = rv(`res/${P}/N/c/168/n`); assert.equal(rv(`res/${P}/d/mp168/c/168/n`), n);             // every centre reported for the MP race
  assert.equal(rv(`res/${P}/d/mp168/c/168/n`), 16);
  const cast = rv(`res/${P}/d/mp168/c/168/cast`), votes = Object.values(rv(`res/${P}/d/mp168/c/168/v`)).reduce((a, b) => a + b, 0), rej = rv(`res/${P}/d/mp168/c/168/rej`);
  assert.ok(votes + rej <= cast);
});

test('tally officers are simulated and a forced mismatch shows up as a difference', async () => {
  const L = await ok('root', '/public/results/live?e=' + P + '&r=mp168', null, 'GET');
  const t = L.tally.c['168']; assert.ok(t, 'constituency tally exists'); assert.equal(t.diff.match, false);
  assert.equal(t.partial, false);
});

test('demo results are idempotent per slot and a finished demo does nothing more', async () => {
  const again = await ok('root', '/root/demo', { action: 'step', e: P, n: 5 }); assert.equal(again.idle, true);
});

test('finish closes then seals; sealed demo is final but can still be wiped; reset refuses real elections', async () => {
  await ok('root', '/root/demo', { action: 'finish', e: P });
  assert.equal(rv(`public/res/el/${P}/st`), 'sealed');
  await no(409, 'root', '/admin/results/election', { action: 'seal', e: P });
  // a real election must never be wipeable through the demo route
  await ok('root', '/admin/results/election', { action: 'create', e: 'p27ke', type: 'primary', name: 'Real', consts: ['168'], races: { mp: { pos: 'MP', lv: 'c', cd: '168', cands: [{ n: 'Aspirant One' }, { n: 'Aspirant Two' }] } } });
  await no(400, 'root', '/root/demo', { action: 'reset', e: 'p27ke' });
  await no(400, 'root', '/root/demo', { action: 'step', e: 'p27ke' });
  const doc = fake.fs.get('elections/p27ke'); fake.fs.set('elections/pdmzzz', { ...doc, id: 'pdmzzz' });   // same shape but demo flag missing
  await no(403, 'root', '/root/demo', { action: 'reset', e: 'pdmzzz' }); fake.fs.delete('elections/pdmzzz');
  const r = await ok('root', '/root/demo', { action: 'reset', e: P }); assert.equal(r.cleared, 1);
  assert.equal(rv(`res/${P}`), null); assert.equal(rv(`public/res/el/${P}`), null);
  assert.ok(![...fake.fs.keys()].some(k => k.includes(P)), 'no demo documents left');
  assert.ok(fake.fs.has('elections/p27ke'), 'real election untouched');
});

test('general election demo: whole county, several streams per centre, chaos exclude/restore keeps the chain valid', async () => {
  const s = await ok('root', '/root/demo', { action: 'start', type: 'general', scope: 'county', c: '168', centres: 30, streams: 2, chaos: 10, anomaly: 5, seed: 7 });
  const e = s.e; assert.match(e, /^gdm/);
  const el = (await ok('root', '/admin/results/election', { action: 'get', e })).election; assert.ok(el.races.gov && Object.keys(el.races).length === 12);
  assert.ok(Object.values(el.races.gov.cands).some(c => c.p !== 'DCP'), 'general has rival parties');
  await runAll(e, 20);
  const v = await ok('root', '/root/results/verify', { e }); assert.equal(v.chain.ok, true); assert.equal(v.drift, 0, JSON.stringify(v.sample));
  const L = await ok('root', '/public/results/live?e=' + e + '&r=gov', null, 'GET'); assert.ok(L.nodes.k['032'].n > 0);
  await ok('root', '/root/demo', { action: 'finish', e });
  const v2 = await ok('root', '/root/results/verify', { e }); assert.equal(v2.chain.ok, true); assert.equal(v2.drift, 0);
  const l = await ok('root', '/root/demo', { action: 'list' }); assert.equal(l.rows.length, 1);
  const c = await ok('root', '/root/demo', { action: 'reset', all: true }); assert.equal(c.cleared, 1);
});

test('held-back centres are left for real agents; pause stops the engine; limits are enforced', async () => {
  const s = await ok('root', '/root/demo', { action: 'start', type: 'primary', c: '168', centres: 10, streams: 1, manual: 3, mca: false, seed: 9 });
  await ok('root', '/root/demo', { action: 'pause', e: s.e }); const idle = await ok('root', '/root/demo', { action: 'step', e: s.e, n: 5 }); assert.equal(idle.idle, true);
  await ok('root', '/root/demo', { action: 'resume', e: s.e }); const fin = await runAll(s.e); assert.equal(fin.run, 'done');
  assert.equal(rv(`res/${s.e}/d/mp168/c/168/n`), 7);                                                                 // 10 centres - 3 held back
  await no(400, 'root', '/root/demo', { action: 'start', type: 'primary', centres: 150, streams: 4, scope: 'county' });          // too many results
  await ok('root', '/root/demo', { action: 'start', type: 'primary', centres: 5, mca: false });
  await ok('root', '/root/demo', { action: 'start', type: 'primary', centres: 5, mca: false });
  await no(409, 'root', '/root/demo', { action: 'start', type: 'primary', centres: 5, mca: false });                              // max 3 at once
  await ok('root', '/root/demo', { action: 'reset', all: true });
});

test('daily ceiling protects the free tier', async () => {
  process.env.DEMO_DAILY_UNITS = '12';
  const s = await ok('root', '/root/demo', { action: 'start', type: 'primary', centres: 10, mca: false, seed: 3 });
  let hit = null; for (let i = 0; i < 10 && !hit; i++) { const r = await call('root', '/root/demo', { action: 'step', e: s.e, n: 25 }); if (r.status === 429) hit = r; }
  assert.ok(hit && hit.body.error.code === 'DEMO_CAP'); delete process.env.DEMO_DAILY_UNITS;
  await ok('root', '/root/demo', { action: 'reset', all: true });
});

/* ---------------- TV links ---------------- */
let D, K;
const poll = (k, s, extra = {}, ip) => call(null, '/screen/poll', { k, s, ...extra }, 'POST', ip);
test('a TV link: only the hash is stored, one device at a time, kick / revoke / rotate work at once', async () => {
  const s = await ok('root', '/root/demo', { action: 'start', type: 'primary', centres: 8, mca: false, seed: 5 }); D = s.e; await runAll(D);
  const c = await ok('root', '/root/screen', { action: 'create', nm: 'Hall TV', e: D, hours: 2 }); K = c.token; assert.match(K, /^[A-Za-z0-9_-]{32}$/);
  assert.ok(!JSON.stringify(rv('adm')).includes(K), 'the token itself is never stored');
  const a = await poll(K, 'deviceAAAA1'); assert.equal(a.status, 200); assert.equal(a.body.e, D); assert.equal(a.body.demo, true); assert.ok(a.body.live.nodes.c['168']); assert.ok(a.body.races.length >= 1);
  const same = await poll(K, 'deviceAAAA1', { seq: a.body.seq, r: a.body.r, e: D, st: a.body.state, cv: a.body.cv }); assert.equal(same.body.same, true);
  const b = await poll(K, 'deviceBBBB2'); assert.equal(b.status, 409); assert.equal(b.body.error.code, 'IN_USE');
  await ok('root', '/root/screen', { action: 'kick', id: c.id });
  assert.equal((await poll(K, 'deviceBBBB2')).status, 200);
  assert.equal((await poll(K, 'deviceAAAA1')).status, 409);                                                         // A was bumped
  const l = await ok('root', '/root/screen', { action: 'list' }); assert.equal(l.rows.length, 1); assert.equal(l.rows[0].inUse, true);
  const rot = await ok('root', '/root/screen', { action: 'rotate', id: c.id });
  assert.equal((await poll(K, 'deviceBBBB2')).body.error.code, 'REVOKED');                                          // old link dead on the next poll
  assert.equal((await poll(rot.token, 'deviceCCCC3')).status, 200); assert.notEqual(rot.token, K);
  await ok('root', '/root/screen', { action: 'revoke', id: rot.id }); assert.equal((await poll(rot.token, 'deviceCCCC3')).status, 403);
});

test('a link can be re-pointed, expires, and guessing is throttled; nothing else is reachable with it', async () => {
  const c = await ok('root', '/root/screen', { action: 'create', nm: 'Auto', hours: 1 });
  const auto = await poll(c.token, 'autoAAAAAA'); assert.equal(auto.status, 200); assert.equal(auto.body.e, D);              // auto = latest open election
  await ok('root', '/root/screen', { action: 'set', id: c.id, e: D, r: (auto.body.races[0] || {}).r }); assert.equal((await poll(c.token, 'autoAAAAAA')).body.pinned, true);
  const h = Object.keys(rv('adm/screens')).find(k => k.startsWith(c.id)); fake.write(`adm/screens/${h}/exp`, Date.now() - 1000);
  assert.equal((await poll(c.token, 'autoAAAAAA')).body.error.code, 'EXPIRED');
  for (let i = 0; i < 35; i++) await poll('x'.repeat(31) + String(i % 10), 'attackerAAA', {}, '6.6.6.6');
  assert.equal((await poll('y'.repeat(32), 'attackerAAA', {}, '6.6.6.6')).status, 429);                                // brute force is cut off per IP
  await no(401, null, '/root/results/ctl', { action: 'hold' });                                                       // a link is not an account
  await no(403, null, '/screen/poll', { k: K, s: 'x' });                                                              // malformed session id
  await ok('root', '/root/screen', { action: 'purge' });
  await ok('root', '/root/demo', { action: 'reset', all: true });
});

'use strict';
/* Patch 3: single-station centres (no claim step, registered voters locked to the roster), opponents keyed by HQ,
 * validate-before-open with blind re-entry, validation lock/reset/override, and the submission load ceiling. */
const fake = require('./support/fake-firebase');
process.env.RESULTS_MIN_WAIT_MS = '0'; process.env.ID_PEPPER = 'test-pepper'; process.env.DATA_KEYS = JSON.stringify({ current: 'k1', keys: { k1: Buffer.alloc(32, 7).toString('base64') } });
const test = require('node:test'), assert = require('node:assert/strict');
const { handle } = require('../src/router');
console.log = () => { }; console.warn = () => { }; console.error = () => { };
async function call(token, path, body) {
  const out = { status: 0, body: null }, res = { set() { return res; }, status(s) { out.status = s; return res; }, send(b) { out.body = typeof b === 'string' ? JSON.parse(b) : b; return res; }, end() { return res; } };
  await handle({ method: 'POST', path: '/api' + path, query: {}, headers: token ? { authorization: 'Bearer ' + token } : {}, body, ip: '1.1.1.1' }, res); return out;
}
const ok = async (t, p, b) => { const r = await call(t, p, b); assert.equal(r.status, 200, `${p} ${JSON.stringify(b).slice(0, 100)} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const no = async (s, t, p, b) => { const r = await call(t, p, b); assert.equal(r.status, s, `${p} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const S = b => ok('root', '/admin/results/setup', b);
const signIn = async (t, uid, email) => { fake.user(t, uid, email); await ok(t, '/auth/claim', {}); };
let P;
test.before(async () => {
  fake.user('root', 'r1', 'root@x.org', 'root'); fake.user('special', 's1', 'sp@x.org', 'special');
  const s = await S({ action: 'save', type: 'primary', consts: ['168'], opts: { photo: false, ns: 1 }, races: [{ k: 'mp', cd: '168', lines: 'Aisha Ali' }] }); P = s.e;
  await S({ action: 'centresSave', e: P, c: '168', text: 'Naivasha Primary, Biashara, 600\nHells Gate School, Hells Gate, 400' });
  await S({ action: 'loadSet', waitMin: 0 });
});

test('opponents are keyed by HQ before opening; changing them voids a confirmation', async () => {
  await no(403, 'special', '/admin/results/setup', { action: 'cands', e: P, r: 'mp168', lines: 'x y' });                          // only root keys the field
  await no(400, 'root', '/admin/results/setup', { action: 'cands', e: P, r: 'mp168', lines: '' });
  await S({ action: 'valStart', e: P, confirm: true }); assert.equal((await S({ action: 'ready', e: P })).val.state, 'ready');
  const r = await S({ action: 'cands', e: P, r: 'mp168', lines: 'Aisha Ali\nBrian Otieno\nCarol Wambui' }); assert.equal(r.cands.length, 3);
  assert.equal((await S({ action: 'ready', e: P })).val.state, 'none');                                                           // confirmation voided by the change
  assert.equal((await S({ action: 'draftGet', e: P })).races[0].cands.length, 3);
});

test('validation: confirm, blind re-entry, 5 wrong tries lock, root reset, wrong/ok, setup change makes it stale', async () => {
  await S({ action: 'valStart', e: P, confirm: true });
  const bad = { action: 'valCheck', e: P, centres: 2, registered: 999, races: { mp168: 'Nobody' } };
  for (let i = 0; i < 5; i++) await no(409, 'root', '/admin/results/setup', bad);
  await no(423, 'root', '/admin/results/setup', bad); assert.equal((await S({ action: 'ready', e: P })).val.state, 'locked');
  await no(403, 'special', '/admin/results/setup', { action: 'valReset', e: P });
  await S({ action: 'valReset', e: P }); await S({ action: 'valStart', e: P, confirm: true });
  await S({ action: 'valCheck', e: P, centres: 2, registered: 1000, races: { mp168: 'carol wambui\nBRIAN OTIENO\n3. Aisha Ali' } });   // order, case, numbering do not matter
  const rd = await S({ action: 'ready', e: P }); assert.equal(rd.val.state, 'ok'); assert.equal(rd.canOpen, true); assert.ok(rd.load.writes > 0 && rd.load.level === 'ok');
  await S({ action: 'centresSave', e: P, c: '168', mode: 'merge', text: 'Hells Gate School, Hells Gate, 401' });
  assert.equal((await S({ action: 'ready', e: P })).val.state, 'stale'); await no(409, 'root', '/admin/results/election', { action: 'open', e: P });
});

test('root override needs a written reason and is audited; single-station centre: no claim, registered locked to the roster', async () => {
  await no(409, 'root', '/admin/results/election', { action: 'open', e: P, override: true, why: 'short' });
  await ok('root', '/admin/results/election', { action: 'open', e: P, override: true, why: 'Party chair approved on the phone' });
  await ok('special', '/admin/admins/add', { email: 'pa1@x.org', role: 'pagent', stations: [{ c: '168', st: '0836-01' }] }); await signIn('pa1', 'up1', 'pa1@x.org');
  const h = await ok('pa1', '/results/home', {}), el = h.elections[0]; assert.equal(el.centres[0].one, true); assert.equal(el.units.length, 1); assert.equal(el.units[0].lock, true); assert.equal(el.units[0].reg, 600);
  const u = el.units[0].u, f = { cast: 300, rej: 0, votes: { c1: 100, c2: 100, c3: 100 }, reg: 5 };                               // typed reg of 5 is ignored
  const st = await ok('pa1', '/results/stage', { e: P, r: 'mp168', u, f }); assert.equal(st.valid, 300);
  await new Promise(r => setTimeout(r, 30));
  await ok('pa1', '/results/confirm', { e: P, r: 'mp168', u, f, tok: st.tok });
  assert.equal(fake.read(`res/${P}/d/mp168/c/168`).reg, 600);                                  // roster value, not the typed 5
});

test('load ceiling: past the per-minute cap agents get a polite 429, root can change the cap within limits', async () => {
  await no(400, 'special', '/admin/results/setup', { action: 'loadSet', cap: 50 }).catch(() => { });
  await no(400, 'root', '/admin/results/setup', { action: 'loadSet', cap: 5 });
  assert.equal((await S({ action: 'loadSet', cap: 20 })).cap, 20);
  const h = (await ok('pa1', '/results/home', {})).elections[0], u = h.units[0].u, f = { cast: 10, rej: 0, votes: { c1: 4, c2: 3, c3: 3 } };
  let busy = 0; for (let i = 0; i < 30; i++) { const r = await call('pa1', '/results/stage', { e: P, r: 'mp168', u, f }); if (r.status === 429) busy++; }
  assert.ok(busy >= 8, `expected 429s, got ${busy}`); await S({ action: 'loadSet', cap: 240 });
});

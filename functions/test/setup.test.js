'use strict';
/* Simple setup (no JSON, no codes), centre import, primary winners carried into the general, and the "mathematically decided" rule. */
const fake = require('./support/fake-firebase');
process.env.ID_PEPPER = 'test-pepper'; process.env.DATA_KEYS = JSON.stringify({ current: 'k1', keys: { k1: Buffer.alloc(32, 7).toString('base64') } });
const test = require('node:test'), assert = require('node:assert/strict');
const { handle } = require('../src/router');
const Setup = require('../src/handlers/setup');
const R = require('../src/shared/results');
console.log = () => { }; console.warn = () => { }; console.error = () => { };
async function call(token, path, body) {
  const out = { status: 0, body: null }, res = { set() { return res; }, status(s) { out.status = s; return res; }, send(b) { out.body = typeof b === 'string' ? JSON.parse(b) : b; return res; }, end() { return res; } };
  await handle({ method: 'POST', path: '/api' + path, query: {}, headers: token ? { authorization: 'Bearer ' + token } : {}, body, ip: '1.1.1.1' }, res); return out;
}
const ok = async (t, p, b) => { const r = await call(t, p, b); assert.equal(r.status, 200, `${p} ${JSON.stringify(b).slice(0, 120)} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const no = async (s, t, p, b) => { const r = await call(t, p, b); assert.equal(r.status, s, `${p} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const S = (b) => ok('root', '/admin/results/setup', b);
test.before(() => { fake.user('root', 'r1', 'root@x.org', 'root'); fake.user('special', 's1', 'sp@x.org', 'special'); fake.user('member', 'm1', 'm@x.org'); });

test('centre paste: any column order, ward by name or code, thousands separators, auto ids, clear line errors', () => {
  const txt = 'Name,Ward,Registered\nNaivasha Primary,Biashara,"1,204"\nHells Gate Social Hall\tHells Gate\t655\nLake View Dispensary, Lake View ward, 410, 2\nBad Row, 12\nWho Knows,Atlantis,100';
  const p = Setup.parseCentres('168', { text: txt.replace('Hells Gate Social Hall\tHells Gate\t655', 'Hells Gate Social Hall,Hells Gate,655') }, {}, 1);
  assert.equal(p.centres, 3); assert.equal(p.registered, 1204 + 655 + 410); assert.ok(p.rows['0836-01'] && p.rows['0837-01'] && p.rows['0838-01']);
  assert.equal(p.rows['0838-01'].ns, 2); assert.equal(p.rows['0836-01'].ns, 1);
  assert.equal(p.errors.length, 2); assert.match(p.errors[1].msg, /ward not recognised/);
  const tab = Setup.parseCentres('168', { text: 'A School\tBiashara\t300\nB School\tBiashara\t200' }, {}, 1); assert.deepEqual(Object.keys(tab.rows), ['0836-01', '0836-02']);
  const merge = Setup.parseCentres('168', { text: 'A School,Biashara,350\nC School,Biashara,100' }, tab.rows, 1);
  assert.equal(merge.rows['0836-01'].reg, 350); assert.ok(merge.rows['0836-03'], 'new centre continues the numbering'); assert.equal(Setup.parseCentres('168', { text: 'A School,Biashara,300\nA School,Biashara,200' }, {}, 1).errors.length, 1);
});

let P, G;
test('wizard: plain choices become a draft primary (no JSON); special can check but only root can save', async () => {
  const meta = await S({ action: 'meta' }); assert.ok(meta.consts.find(c => c.c === '168').wards.length === 8); assert.equal(meta.positions[0].k, 'pres');
  const body = { type: 'primary', consts: ['168'], opts: { photo: false, ns: 1 }, races: [{ k: 'mp', cd: '168', lines: '1. Jane Wanjiku\n- John Kamau\nMary Njeri' }, { k: 'mca', cd: '0836', lines: 'Peter One\nPaul Two' }, { k: 'gov', cd: '032', lines: 'Gov One\nGov Two' }] };
  const dry = await ok('special', '/admin/results/setup', { action: 'check', ...body }); assert.equal(dry.races, 3); assert.equal(dry.candidates, 7); assert.match(dry.name, /DCP Primaries/);
  await no(403, 'special', '/admin/results/setup', { action: 'save', ...body }); await no(403, 'member', '/admin/results/setup', { action: 'meta' }); await no(401, null, '/admin/results/setup', { action: 'meta' });
  const s = await S({ action: 'save', ...body }); P = s.e; assert.match(P, /^p\d\d[a-z0-9]{3}$/);
  const el = (await ok('root', '/admin/results/election', { action: 'get', e: P })).election;
  assert.deepEqual(Object.keys(el.races).sort(), ['gov032', 'mca0836', 'mp168']); assert.equal(el.races.mp168.lv, 'c'); assert.equal(el.races.gov032.lv, 'k'); assert.equal(el.races.mp168.cands[0].n, 'Jane Wanjiku'); assert.ok(el.races.mp168.cands.every(c => c.o && c.p === 'DCP')); assert.equal(el.requirePhoto, false);
  await no(400, 'root', '/admin/results/setup', { action: 'check', type: 'primary', consts: [], races: [] });
  await no(400, 'root', '/admin/results/setup', { action: 'check', type: 'primary', consts: ['168'], races: [{ k: 'mp', cd: '999', lines: 'A B' }] });
});

test('centres: check then save, merge, grid edit, readiness, then open', async () => {
  const text = 'Naivasha Primary, Biashara, 612\nBiashara Hall, Biashara, 455\nHells Gate School, Hells Gate, 300';
  const c = await S({ action: 'centresCheck', e: P, c: '168', text }); assert.equal(c.ok, true); assert.equal(c.registered, 1367); assert.equal(c.wards['0836'].n, 2);
  assert.equal((await ok('root', '/admin/results/roster', { e: P, c: '168' })).rows['0836-01'], undefined, 'check saved nothing');
  assert.equal((await ok('root', '/admin/results/setup', { action: 'ready', e: P })).ok, false);
  await S({ action: 'centresSave', e: P, c: '168', text });
  const ro = (await ok('root', '/admin/results/roster', { e: P, c: '168' })).rows; assert.equal(Object.keys(ro).length, 3); assert.ok(Object.values(ro).every(r => r.ns === 1));
  const m = await S({ action: 'centresSave', e: P, c: '168', mode: 'merge', text: 'Naivasha Primary, Biashara, 700\nOlkaria Dispensary, Olkaria, 250' }); assert.equal(m.centres, 4);
  const ro2 = (await ok('root', '/admin/results/roster', { e: P, c: '168' })).rows; assert.equal(ro2['0836-01'].reg, 700); assert.equal(ro2['0836-02'].reg, 455);
  const grid = Object.entries(ro2).map(([st, r]) => ({ st, ...r })); grid.find(r => r.st === '0837-01').reg = 333;
  await S({ action: 'centresSave', e: P, c: '168', rows: grid }); assert.equal((await ok('root', '/admin/results/roster', { e: P, c: '168' })).rows['0837-01'].reg, 333);
  await no(400, 'root', '/admin/results/setup', { action: 'centresSave', e: P, c: '168', text: 'x, Atlantis, 5' });
  const rd = await S({ action: 'ready', e: P }); assert.equal(rd.ok, true); assert.equal(rd.consts[0].registered, 700 + 455 + 333 + 250); assert.ok(rd.consts[0].emptyWards.includes('Maiella'));
  await no(409, 'root', '/admin/results/election', { action: 'open', e: P });                                                     // wizard elections must be validated first
  await S({ action: 'loadSet', waitMin: 0 }); await S({ action: 'valStart', e: P, confirm: true });
  await no(409, 'root', '/admin/results/setup', { action: 'valCheck', e: P, centres: 4, registered: 1, races: {} });             // wrong blind entry refused
  const nm = (await S({ action: 'draftGet', e: P })).races; const races = {}; for (const r of nm) races[r.r] = r.cands.map(c => c.n).reverse().join('\n');
  await S({ action: 'valCheck', e: P, centres: 4, registered: 1738, races });
  await ok('root', '/admin/results/election', { action: 'open', e: P });
  await no(409, 'root', '/admin/results/setup', { action: 'centresSave', e: P, c: '168', text });                                // locked once open
});

test('primary winners are recorded on close, can be confirmed or overridden, and fill the general automatically', async () => {
  const d = await ok('root', '/root/demo', { action: 'start', type: 'primary', c: '168', centres: 12, streams: 1, anomaly: 0, seed: 11 });
  for (let i = 0; i < 60; i++) { const r = await ok('root', '/root/demo', { action: 'step', e: d.e, n: 25 }); if (r.run !== 'run') break; }
  await ok('root', '/root/demo', { action: 'finish', e: d.e });
  const w = (await S({ action: 'winners', e: d.e })).rows; assert.ok(w.length >= 9, 'one winner row per race'); const mp = w.find(x => x.r === 'mp168'); assert.ok(mp.n && mp.st === 'auto' && mp.pct > 0 && !mp.tie);
  const el = (await ok('root', '/admin/results/election', { action: 'get', e: d.e })).election, other = el.races.mp168.cands.find(c => c.n !== mp.n);
  await S({ action: 'winnerSet', e: d.e, r: 'mp168', cid: other.id }); await S({ action: 'winnersCompute', e: d.e });
  const mp2 = (await S({ action: 'winners', e: d.e })).rows.find(x => x.r === 'mp168'); assert.equal(mp2.n, other.n); assert.equal(mp2.st, 'confirmed', 'a recompute never overwrites a confirmed winner');
  await no(403, 'special', '/admin/results/setup', { action: 'winnerSet', e: d.e, r: 'mp168' });
  const g = await S({ action: 'check', type: 'general', consts: ['168'], fromPrimary: d.e, races: [{ k: 'mp', cd: '168', lines: 'Rival One, UDA\nRival Two, ODM' }, { k: 'gov', cd: '032', lines: 'Gov Rival, UDA' }] });
  assert.equal(g.filled.find(f => f.r === 'mp168').n, other.n); assert.equal(g.races, 1); assert.match(g.warnings[0], /Governor.*no DCP candidate/);   // this demo had no governor race, so there is no winner to bring across
  const save = await S({ action: 'save', type: 'general', consts: ['168'], fromPrimary: d.e, races: [{ k: 'mp', cd: '168', lines: 'Rival One, UDA' }] }); G = save.e; assert.match(G, /^g/);
  const ge = (await ok('root', '/admin/results/election', { action: 'get', e: G })).election; assert.equal(ge.races.mp168.cands[0].n, other.n); assert.equal(ge.races.mp168.cands[0].o, true); assert.equal(ge.races.mp168.cands[1].o, false);
  const none = await S({ action: 'check', type: 'general', consts: ['168'], races: [{ k: 'mp', cd: '168', lines: 'Rival One, UDA' }] });                         // no primary chosen: no own candidate
  assert.equal(none.races, 0); assert.match(none.warnings[0], /no DCP candidate/);
  await ok('root', '/root/demo', { action: 'reset', all: true });
});

test('screen rule: a candidate who cannot be caught is called, not before', () => {
  const c = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }], st = (node, N) => R.stats(node, N, c);
  const ward = st({ n: 1, reg: 100, cast: 80, valid: 80, v: { c1: 51, c2: 20, c3: 9 } }, { n: 3, reg: 100 });
  assert.equal(ward.win, 'c1', '51 of 100 registered with nobody else left to count'); assert.equal(ward.final, false);
  assert.equal(st({ n: 1, reg: 100, cast: 90, v: { c1: 80, c2: 5 } }, { n: 3, reg: 300 }).win, null, 'two more stations (200 voters) could still flip it');
  assert.equal(st({ n: 1, reg: 100, cast: 90, v: { c1: 80, c2: 5 } }, { n: 3, reg: 170 }).win, 'c1', 'only 70 voters left, lead is 75: decided');
  assert.equal(st({ n: 1, reg: 100, cast: 90, v: { c1: 80, c2: 5 } }, { n: 3, reg: 190 }).win, null, '90 left could close a 75 lead: not decided');
});

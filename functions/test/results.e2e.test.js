'use strict';
/* Results through the real router: roles, blind double entry, immutability, roll-ups, freeze/deduct, tally diff, ledger verify, public gating. */
const fake = require('./support/fake-firebase');
process.env.ID_PEPPER = 'test-pepper'; process.env.DATA_KEYS = JSON.stringify({ current: 'k1', keys: { k1: Buffer.alloc(32, 7).toString('base64') } });
process.env.RESULTS_MIN_WAIT_MS = '0';
const test = require('node:test'), assert = require('node:assert/strict');
const { handle } = require('../src/router'); const { invalidate } = require('../src/lib/flags');
console.log = () => { }; console.warn = () => { }; console.error = () => { };

async function call(token, path, body, method = 'POST', headers = {}) {
  const [p, qs] = path.split('?'), out = { status: 0, body: null, h: {} };
  const res = { set(h) { Object.assign(out.h, h); return res; }, status(s) { out.status = s; return res; }, send(b) { out.body = typeof b === 'string' ? JSON.parse(b) : b; return res; }, end() { return res; } };
  await handle({ method, path: '/api' + p, query: Object.fromEntries(new URLSearchParams(qs || '')), headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers }, body, ip: '1.1.1.1' }, res);
  return out;
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[1]} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const no = async (status, ...a) => { const r = await call(...a); assert.equal(r.status, status, `${a[1]} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const signIn = async (t, uid, email) => { fake.user(t, uid, email); await ok(t, '/auth/claim', {}); };
const E = 'p27ke', U1 = { k: 's', st: 'ST001', sn: '05' }, U3 = { k: 's', st: 'ST003', sn: '01' };
const form = (c1, c2, c3, rej = 2, reg = 600) => ({ cast: c1 + c2 + c3 + rej, rej, reg, votes: { c1, c2, c3 } });
async function seal(tok, r, u, f) { const s = await ok(tok, '/results/stage', { e: E, r, u, f }); return ok(tok, '/results/confirm', { e: E, r, u, f, tok: s.tok }); }
const rv = p => fake.read(p);

test.before(async () => {
  fake.user('root', 'r1', 'root@x.org', 'root'); fake.user('special', 's1', 'sp@x.org', 'special');
  const rows = [{ st: 'ST001', n: 'Naivasha Primary A', w: '0836', reg: 600 }, { st: 'ST002', n: 'Naivasha Primary B', w: '0836', reg: 500 }, { st: 'ST003', n: 'Hells Gate Chief Camp', w: '0837', reg: 700 }, { st: 'ST004', n: 'Karagita Dispensary', w: '0837', reg: 400 }];
  const cands = n => n.map((x, i) => ({ n: x, p: 'DCP', o: true }));
  await ok('root', '/admin/results/election', { action: 'create', e: E, type: 'primary', name: 'DCP Primaries 2027', consts: ['168'], requirePhoto: false, races: { mp: { pos: 'MP Naivasha', lv: 'c', cd: '168', cands: cands(['Aisha', 'Brian', 'Cate']) }, mca36: { pos: 'MCA Biashara', lv: 'w', cd: '0836', cands: cands(['Dan', 'Eve', 'Fred']) } } });
  await ok('special', '/admin/results/roster', { action: 'set', e: E, c: '168', rows });
  await ok('special', '/admin/admins/add', { email: 'pa1@x.org', role: 'pagent', stations: [{ c: '168', st: 'ST001' }] });
  await ok('special', '/admin/admins/add', { email: 'pa2@x.org', role: 'pagent', stations: [{ c: '168', st: 'ST003' }] });
  await ok('special', '/admin/admins/add', { email: 'tl@x.org', role: 'tally', scopes: [{ lv: 'c', cd: '168' }] });
  await signIn('pa1', 'up1', 'pa1@x.org'); await signIn('pa2', 'up2', 'pa2@x.org'); await signIn('tl', 'ut', 'tl@x.org');
  await ok('root', '/admin/results/election', { action: 'open', e: E });
  await ok('pa1', '/results/claim', { e: E, st: 'ST001', sn: '5' }); await ok('pa2', '/results/claim', { e: E, st: 'ST003', sn: '1' });   // D-day: each agent sets the stream they cover
});

test('only the right role, at the right station, can key; special/root cannot key at all', async () => {
  const h = await ok('pa1', '/results/home', {}); assert.equal(h.elections[0].units.length, 1); assert.equal(h.elections[0].units[0].races.length, 2);
  await no(403, 'pa1', '/results/stage', { e: E, r: 'mp', u: U3, f: form(1, 1, 1) });                    // someone else's centre
  await no(403, 'pa1', '/results/stage', { e: E, r: 'mp', u: { ...U1, sn: '06' }, f: form(1, 1, 1) });   // a stream nobody claimed
  await no(403, 'root', '/results/stage', { e: E, r: 'mp', u: U1, f: form(1, 1, 1) });                    // root cannot key numbers
  await no(403, 'special', '/results/stage', { e: E, r: 'mp', u: U1, f: form(1, 1, 1) });
  await no(403, 'tl', '/results/stage', { e: E, r: 'mp', u: U1, f: form(1, 1, 1) });                     // tally cannot key a station
  await no(400, 'pa2', '/results/stage', { e: E, r: 'mca36', u: U3, f: form(1, 1, 1) });                  // ward race not held at that station
  await no(400, 'pa1', '/results/stage', { e: E, r: 'mp', u: U1, f: { cast: 601, rej: 0, reg: 600, votes: { c1: 0, c2: 0, c3: 0 } } });   // more cast than registered
  await no(401, null, '/results/stage', { e: E, r: 'mp', u: U1, f: form(1, 1, 1) });
});

test('blind double entry: mismatch is refused, match seals, sealed values can never change', async () => {
  const f = form(300, 200, 50), s = await ok('pa1', '/results/stage', { e: E, r: 'mp', u: U1, f });
  await no(409, 'pa1', '/results/confirm', { e: E, r: 'mp', u: U1, f: form(300, 200, 51), tok: s.tok });  // second entry differs
  const forged = s.tok.split('.')[0] + '.' + 'a'.repeat(64); await no(400, 'pa1', '/results/confirm', { e: E, r: 'mp', u: U1, f, tok: forged });
  const r1 = await ok('pa1', '/results/confirm', { e: E, r: 'mp', u: U1, f, tok: s.tok });
  assert.equal(r1.seq, 1); assert.equal(rv('res/p27ke/d/mp/c/168/cast'), 552); assert.equal(rv('res/p27ke/d/mp/c/168/v/c1'), 300); assert.equal(rv('res/p27ke/d/mp/w/0836/n'), 1);
  assert.equal(rv('res/p27ke/u/S-ST001_05/mp'), 1); assert.equal(rv('res/p27ke/head').seq, 1);
  const s2 = await ok('pa1', '/results/stage', { e: E, r: 'mp', u: U1, f: form(1, 1, 1) });
  await no(409, 'pa1', '/results/confirm', { e: E, r: 'mp', u: U1, f: form(1, 1, 1), tok: s2.tok });     // overwrite attempt
  const again = await ok('pa1', '/results/confirm', { e: E, r: 'mp', u: U1, f, tok: s.tok }); assert.equal(again.dup, true);   // network retry is idempotent
  assert.equal(rv('res/p27ke/d/mp/c/168/cast'), 552);
});

test('roll-ups across stations, wards and constituency; three mismatches lock the unit', async () => {
  await seal('pa2', 'mp', U3, form(100, 400, 100, 10, 700));
  assert.equal(rv('res/p27ke/d/mp/c/168/n'), 2); assert.equal(rv('res/p27ke/d/mp/c/168/reg'), 1300); assert.equal(rv('res/p27ke/d/mp/c/168/cast'), 552 + 610);
  assert.equal(rv('res/p27ke/d/mp/w/0837/v/c2'), 400); assert.equal(rv('res/p27ke/d/mp/w/0836/v/c2'), 200);
  const bad = n => ({ e: E, r: 'mca36', u: U1, f: form(n, 1, 1), tok: null });
  for (let i = 0; i < 2; i++) { const s = await ok('pa1', '/results/stage', { ...bad(5), f: form(5, 1, 1) }); await no(409, 'pa1', '/results/confirm', { ...bad(6), tok: s.tok }); }
  const s = await ok('pa1', '/results/stage', { ...bad(5), f: form(5, 1, 1) }); await no(423, 'pa1', '/results/confirm', { ...bad(6), tok: s.tok });
  const s3 = await ok('pa1', '/results/stage', { ...bad(5), f: form(5, 1, 1) }); await no(423, 'pa1', '/results/confirm', { ...bad(5), tok: s3.tok });   // locked even for a correct entry
  assert.equal(rv('res/p27ke/u/S-ST001_05/mca36'), 3);
});

test('root controls: only root; excluded values leave the totals but stay on the ledger; reopen allows a new version', async () => {
  await no(403, 'special', '/root/results/ctl', { action: 'exclude', e: E, r: 'mp', u: U3, why: 'suspicious form' });
  await no(400, 'root', '/root/results/ctl', { action: 'exclude', e: E, r: 'mp', u: U3, why: 'x' });
  await ok('root', '/root/results/ctl', { action: 'exclude', e: E, r: 'mp', u: U3, why: 'suspicious form' });
  assert.equal(rv('res/p27ke/d/mp/c/168/n'), 1); assert.equal(rv('res/p27ke/d/mp/c/168/cast'), 552); assert.equal(rv('res/p27ke/d/mp/s/ST003_01/x'), 1); assert.equal(rv('res/p27ke/u/S-ST003_01/mp'), 2);
  await no(409, 'root', '/root/results/ctl', { action: 'exclude', e: E, r: 'mp', u: U3, why: 'again again' });
  await no(409, 'pa2', '/results/confirm', { e: E, r: 'mp', u: U3, f: form(1, 1, 1), tok: (await ok('pa2', '/results/stage', { e: E, r: 'mp', u: U3, f: form(1, 1, 1) })).tok });   // exclusion does not unlock
  await ok('root', '/root/results/ctl', { action: 'restore', e: E, r: 'mp', u: U3, why: 'checked the form' }); assert.equal(rv('res/p27ke/d/mp/c/168/cast'), 552 + 610);
  await ok('root', '/root/results/ctl', { action: 'exclude', e: E, r: 'mp', u: U3, why: 'wrong form keyed' });
  await ok('root', '/root/results/ctl', { action: 'reopen', e: E, r: 'mp', u: U3, why: 'agent to re-key' });
  assert.equal(rv('res/p27ke/d/mp/s/ST003_01'), null); assert.equal(rv('res/p27ke/d/mp/c/168/cast'), 552);
  const r = await seal('pa2', 'mp', U3, form(110, 390, 100, 10, 700)); assert.ok(r.seq > 4); assert.equal(rv('res/p27ke/d/mp/c/168/cast'), 552 + 610);
});

test('freeze + deduct removes that agent\'s numbers; unfreeze + restore brings them back', async () => {
  await ok('root', '/root/results/agent', { action: 'freeze', email: 'pa2@x.org', why: 'lost phone', deduct: true });
  assert.equal(rv('res/p27ke/d/mp/c/168/cast'), 552); assert.equal(rv('res/p27ke/d/mp/c/168/n'), 1);
  await no(403, 'pa2', '/results/stage', { e: E, r: 'mp', u: U3, f: form(1, 1, 1) });
  assert.equal((await ok('pa2', '/results/home', {})).frozen, true);
  await no(403, 'special', '/root/results/agent', { action: 'freeze', email: 'pa1@x.org', why: 'no power' });
  await ok('root', '/root/results/agent', { action: 'unfreeze', email: 'pa2@x.org', why: 'phone found', restore: true });
  assert.equal(rv('res/p27ke/d/mp/c/168/cast'), 552 + 610);
});

test('tally officer: double entry, diff vs station roll-up, ward scope allowed, other scope refused', async () => {
  const T = { k: 't', lv: 'c', cd: '168' };
  await no(403, 'tl', '/results/stage', { e: E, r: 'mp', u: { k: 't', lv: 'c', cd: '167' }, f: form(1, 1, 1) });
  await seal('tl', 'mp', T, { cast: 1170, rej: 12, votes: { c1: 410, c2: 590, c3: 158 } });
  const live = await call(null, `/public/results/live?e=${E}&r=mp`, null, 'GET'); assert.equal(live.status, 503);   // hidden until root opens it (fail closed)
  await no(503, null, `/public/results/ledger?e=${E}`, null, 'GET');
  await ok('root', '/root/flags/set', { patch: { resultsPublicOn: true } }); invalidate();
  const l = await ok(null, `/public/results/live?e=${E}&r=mp`, null, 'GET');
  assert.equal(l.nodes.c['168'].n, 2); assert.equal(l.nodes.c['168'].cands[0].v, 410); assert.equal(l.nodes.c['168'].cands[0].ofCast, 0.3528);
  assert.equal(l.tally.c['168'].diff.cast, 1170 - 1162); assert.equal(l.tally.c['168'].diff.match, false); assert.equal(l.tally.c['168'].partial, true);   // only 2 of 4 stations reported
  assert.equal(l.nodes.w['0836'].cands[1].v, 200);
  await ok('root', '/root/flags/set', { patch: { resultsPublicOn: false } }); invalidate();
  await no(503, null, `/public/results/live?e=${E}&r=mp`, null, 'GET');
  assert.equal((await ok('tl', `/public/results/live?e=${E}&r=mp`, null, 'GET')).nodes.c['168'].n, 2);   // staff screens still work
  assert.ok((await ok('root', `/public/results/live?e=${E}&r=mp`, null, 'GET')).feed.length > 0);
  await no(403, 'pa1', `/public/results/live?e=${E}&r=mp`, null, 'GET').catch(async () => no(503, 'pa1', `/public/results/live?e=${E}&r=mp`, null, 'GET'));   // a party agent is not staff for this
  const p = await ok('root', '/root/results/partner', { action: 'create', name: 'Citizen TV' });
  const viaKey = await call(null, `/public/results/head?e=${E}`, null, 'GET', { 'x-partner-key': p.key }); assert.equal(viaKey.status, 200); assert.ok(viaKey.body.seq > 0);
  await ok('root', '/root/results/partner', { action: 'revoke', id: p.id });
  await no(503, null, `/public/results/head?e=${E}`, null, 'GET', { 'x-partner-key': p.key });
});

test('D-day setup: several agents in one centre, each claims their own streams; caps and exclusivity', async () => {
  await ok('special', '/admin/admins/add', { email: 'pa3@x.org', role: 'pagent', stations: [{ c: '168', st: 'ST001' }] }); await signIn('pa3', 'up3', 'pa3@x.org');
  await no(409, 'pa3', '/results/claim', { e: E, st: 'ST001', sn: '05' });                        // already covered by pa1
  await no(403, 'pa3', '/results/claim', { e: E, st: 'ST003', sn: '01' });                        // not posted to that centre
  await no(400, 'pa3', '/results/claim', { e: E, st: 'ST001', sn: '../' });
  await no(403, 'special', '/root/results/limits', { st: 'ST001', maxAgents: 2 });
  await ok('root', '/root/results/limits', { st: 'ST001', maxAgents: 2 }); await ok('root', '/root/results/limits', { maxStreams: 2 });
  await no(409, 'special', '/admin/admins/add', { email: 'pa4@x.org', role: 'pagent', stations: [{ c: '168', st: 'ST001' }] });   // centre already has 2 agents
  await ok('pa3', '/results/claim', { e: E, st: 'ST001', sn: '06' }); await ok('pa3', '/results/claim', { e: E, st: 'ST001', sn: 'A' });
  await no(409, 'pa3', '/results/claim', { e: E, st: 'ST001', sn: '07' });                        // max 2 streams per agent
  const h = await ok('pa3', '/results/home', {}), c = h.elections[0].centres[0]; assert.deepEqual(c.claimed.map(x => x.sn + (x.mine ? '*' : '')).sort(), ['05', '06*', 'A*']);
  await no(400, 'pa3', '/results/stage', { e: E, r: 'mp', u: { k: 's', st: 'ST001', sn: '06' }, f: form(1, 1, 1, 2, 601) });   // more registered than the centre has
  await seal('pa3', 'mp', { k: 's', st: 'ST001', sn: '06' }, form(50, 40, 10, 0, 300));
  assert.equal(rv('res/p27ke/d/mp/c/168/n'), 3); assert.equal(rv('res/p27ke/d/mp/c/168/reg'), 600 + 700 + 300); assert.equal(rv('res/p27ke/d/mp/w/0836/n'), 2);
  await ok('pa3', '/results/claim', { e: E, st: 'ST001', sn: 'A', action: 'release' });             // unused stream can be released
  await ok('pa3', '/results/claim', { e: E, st: 'ST001', sn: '07' });
  await no(409, 'pa3', '/results/claim', { e: E, st: 'ST001', sn: '06', action: 'release' });      // sealed stream cannot be released
  await ok('special', '/admin/results/claim', { e: E, st: 'ST001', sn: '07' });                    // staff can free a claim
  await ok('root', '/root/results/ctl', { action: 'exclude', e: E, r: 'mp', u: { k: 's', st: 'ST001', sn: '06' }, why: 'test removal' });
  assert.equal(rv('res/p27ke/d/mp/c/168/n'), 2);
  await ok('root', '/root/results/ctl', { action: 'restore', e: E, r: 'mp', u: { k: 's', st: 'ST001', sn: '06' }, why: 'test restore' });
});

test('verify re-walks the chain, detects tampered roll-ups, repairs them; tampered ledger is reported', async () => {
  let v = await ok('root', '/root/results/verify', { e: E }); assert.equal(v.chain.ok, true); assert.equal(v.chain.headOk, true); assert.equal(v.drift, 0);
  fake.write('res/p27ke/d/mp/c/168/v/c1', 99999);                                    // someone edits a roll-up directly in the database
  v = await ok('root', '/root/results/verify', { e: E }); assert.equal(v.drift, 1);
  v = await ok('root', '/root/results/verify', { e: E, repair: true }); assert.equal(v.repaired, true);
  v = await ok('root', '/root/results/verify', { e: E }); assert.equal(v.drift, 0);
  const k = [...fake.fs.keys()].find(x => x.startsWith('ledger/') && fake.fs.get(x).c.k === 's'); fake.fs.get(k).c.f.votes.c1 += 1;   // and someone edits the ledger itself
  v = await ok('root', '/root/results/verify', { e: E }); assert.equal(v.chain.ok, false); assert.equal(v.chain.why, 'HASH');
  fake.fs.get(k).c.f.votes.c1 -= 1;
});

test('close and seal stop everything; election types stay separate', async () => {
  await no(400, 'root', '/admin/results/election', { action: 'create', e: 'g27ke', type: 'primary', consts: ['168'], races: {} });   // id prefix must match type
  await ok('root', '/admin/results/election', { action: 'close', e: E });
  await no(409, 'pa1', '/results/confirm', { e: E, r: 'mca36', u: U1, f: form(5, 1, 1), tok: (await ok('pa1', '/results/stage', { e: E, r: 'mca36', u: U1, f: form(5, 1, 1) })).tok });
  await ok('root', '/admin/results/election', { action: 'seal', e: E });
  await no(409, 'root', '/root/results/ctl', { action: 'exclude', e: E, r: 'mp', u: U1, why: 'too late now' });
  assert.equal(rv('res/p27ke/sealed').seq, rv('res/p27ke/head').seq);
});

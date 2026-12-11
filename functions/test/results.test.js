'use strict';
const test = require('node:test'), assert = require('node:assert');
const R = require('../src/shared/results'), C = require('../src/lib/results');
const key = C.deriveKey('test-pepper');
const race = { lv: 'c', cd: '168', cands: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }] };

test('form arithmetic: hard fails and flags', () => {
  assert.throws(() => R.normForm(race, { cast: 301, votes: { c1: 1, c2: 1, c3: 1 } }, 300), e => e.code === 'CAST_GT_REG');
  assert.throws(() => R.normForm(race, { cast: 10, votes: { c1: 9, c2: 2, c3: 0 } }, 300), e => e.code === 'SUM_GT_CAST');
  assert.throws(() => R.normForm(race, { cast: 10, votes: { c1: 1, c2: 1 } }, 300), /every candidate/);
  assert.throws(() => R.normForm(race, { cast: 10, votes: { c1: 1, c2: 1, c3: 1, zz: 1 } }, 300), /Unknown/);
  assert.throws(() => R.normForm(race, { cast: -1, votes: { c1: 0, c2: 0, c3: 0 } }, 300));
  assert.throws(() => R.normForm(race, { cast: 1.5, votes: { c1: 0, c2: 0, c3: 0 } }, 300));
  const f = R.normForm(race, { cast: 100, rej: 2, votes: { c1: 60, c2: 30, c3: 0 } }, 120);
  assert.deepEqual(f.flags, ['UNBAL']);
  assert.ok(R.normForm(race, { cast: 99, votes: { c1: 99, c2: 0, c3: 0 } }, 100).flags.includes('DOM98'));
});

test('stats give percentages of registered, of cast and of valid', () => {
  const s = R.stats({ n: 2, reg: 400, cast: 200, rej: 10, valid: 190, v: { c1: 100, c2: 60, c3: 30 } }, { n: 4, reg: 800 }, race.cands);
  assert.equal(s.turnout, 0.5); assert.equal(s.turnoutAll, 0.25);
  assert.equal(s.cands[0].ofCast, 0.5); assert.equal(s.cands[0].ofReg, 0.25); assert.equal(s.cands[0].ofRegAll, 0.125); assert.equal(s.cands[0].ofValid, 0.5263);
  assert.equal(R.stats(null, null, race.cands).turnout, null);
});

test('tally diff vs station roll-up', () => {
  const roll = { cast: 200, rej: 10, valid: 190, v: { c1: 100, c2: 60, c3: 30 } };
  assert.ok(R.diff({ cast: 200, rej: 10, valid: 190, v: { c1: 100, c2: 60, c3: 30 } }, roll, race.cands).match);
  const d = R.diff({ cast: 205, rej: 10, valid: 195, v: { c1: 105, c2: 60, c3: 30 } }, roll, race.cands);
  assert.equal(d.match, false); assert.equal(d.v.c1, 5); assert.equal(d.cast, 5);
});

const mk = (seq, prev, c) => C.mkEntry(key, 'p27', seq, prev, { t: 1000 + seq, e: 'p27', ...c });
function sealStation(st, w, votes, extra = {}) {
  const f = R.normForm(race, { cast: votes.reduce((a, b) => a + b, 0) + 3, rej: 3, votes: { c1: votes[0], c2: votes[1], c3: votes[2] } }, 500);
  return { k: 's', ty: 'primary', r: 'mp', rl: 'c', uk: `S-${st}_01`, st, sn: '01', w, cn: '168', reg: 500, v: 1, f: { cast: f.cast, rej: f.rej, valid: f.valid, votes: f.votes }, fl: f.flags, ph: null, by: 'x', ...extra };
}
function ledger() {
  const es = []; let prev = C.genesis('p27');
  for (const c of [sealStation('A1', '0836', [100, 50, 10]), sealStation('A2', '0836', [80, 90, 5]), sealStation('B1', '0837', [10, 20, 30]),
    { k: 'x', ev: 'exclude', r: 'mp', uk: 'S-A2_01', why: 'bad agent' }, { k: 'x', ev: 'hold', r: 'mp', uk: 'S-Z9_01', why: 'check' },
    { k: 't', ty: 'primary', r: 'mp', rl: 'c', uk: 'T-c-168', lv: 'c', cd: '168', reg: 1500, v: 1, f: { cast: 1, rej: 0, valid: 1, votes: { c1: 1, c2: 0, c3: 0 } }, fl: [], by: 't' }]) {
    const en = mk(es.length + 1, prev, c); es.push(en); prev = en.hash;
  }
  return es;
}

test('ledger chain detects any edit, removal, reorder or forged signature', () => {
  const es = ledger();
  assert.deepEqual(C.verifyChain('p27', es, key), { ok: true, seq: 6, hash: es[5].hash });
  const t1 = JSON.parse(JSON.stringify(es)); t1[0].c.f.votes.c1 = 101; assert.equal(C.verifyChain('p27', t1, key).why, 'HASH');
  const t2 = es.filter((_, i) => i !== 1); assert.equal(C.verifyChain('p27', t2, key).why, 'GAP');
  const t3 = JSON.parse(JSON.stringify(es)); t3[2].c.f.votes.c1 = 11; t3[2].hash = C.entryHash(t3[2].prev, t3[2].c); assert.ok(!C.verifyChain('p27', t3, key).ok);   // recomputed hash breaks the next link
  const t4 = JSON.parse(JSON.stringify(es)); t4[5].c.f.cast = 9; t4[5].hash = C.entryHash(t4[5].prev, t4[5].c); assert.equal(C.verifyChain('p27', t4, key).why, 'SIG');   // tail forged by someone without the key
  assert.ok(C.verifyChain('p27', t4).ok);   // a public verifier without the key still sees a consistent chain: the HMAC is the server-side defence
});

test('derived roll-ups: incremental deltas equal a rebuild from the ledger', () => {
  const es = ledger(), live = {};
  const put = ({ inc, set }) => { for (const [p, n] of Object.entries(inc)) live[p] = (live[p] || 0) + n; for (const [p, v] of Object.entries(set)) { if (v === null) { for (const k of Object.keys(live)) if (k.startsWith(p + '/')) delete live[k]; delete live[p]; } else live[p] = v; } };
  const src = {};
  for (const { c } of es) {
    if (c.k === 's' || c.k === 't') { src[c.uk] = c; put(C.eventDelta('seal', c)); }
    else if (c.ev === 'hold') put(C.eventDelta('hold', null, { e: 'p27', r: c.r, uk: c.uk }));
    else put(C.eventDelta(c.ev, src[c.uk]));
  }
  for (const k of Object.keys(live)) if (live[k] === 0) delete live[k];
  assert.deepEqual(C.compare(C.rebuild(es), live), []);
  const want = C.rebuild(es);
  assert.equal(want['res/p27/d/mp/c/168/cast'], 163 + 63);        // A1 + B1; excluded A2 deducted
  assert.equal(want['res/p27/d/mp/c/168/n'], 2);                 // A1 + B1 counted, A2 excluded
  assert.equal(want['res/p27/d/mp/w/0836/n'], 1);
  assert.equal(want['res/p27/d/mp/s/A2_01/x'], 1);                  // excluded values stay visible to admins, flagged
  assert.equal(want['res/p27/u/S-A2_01/mp'], 2); assert.equal(want['res/p27/u/S-Z9_01/mp'], 3);
});

test('exclude then restore returns roll-ups to exactly where they were; reopen clears the station', () => {
  const c = sealStation('A1', '0836', [100, 50, 10]), net = {};
  for (const d of [C.eventDelta('seal', c), C.eventDelta('exclude', c), C.eventDelta('restore', c), C.eventDelta('exclude', c)]) for (const [p, n] of Object.entries(d.inc)) net[p] = (net[p] || 0) + n;
  assert.ok(Object.values(net).every(n => n === 0));
  const es = []; let prev = C.genesis('p27');
  for (const x of [c, { k: 'x', ev: 'exclude', r: 'mp', uk: 'S-A1_01', why: 'x' }, { k: 'x', ev: 'reopen', r: 'mp', uk: 'S-A1_01', why: 'x' }]) { const en = mk(es.length + 1, prev, x); es.push(en); prev = en.hash; }
  assert.deepEqual(C.rebuild(es), {});
});

test('geography and scope rules', () => {
  assert.equal(C.WARD['0836'], '168'); assert.equal(C.CONST['168'], '032');
  assert.ok(C.stationInRace({ lv: 'w', cd: '0836' }, { w: '0836', c: '168' })); assert.ok(!C.stationInRace({ lv: 'w', cd: '0836' }, { w: '0837', c: '168' }));
  assert.ok(C.stationInRace({ lv: 'k', cd: '032' }, { w: '0836', c: '168' })); assert.ok(C.stationInRace({ lv: 'n', cd: 'KE' }, { w: '0836', c: '168' }));
  assert.ok(C.tallyAllowed(['c:168'], { lv: 'w', cd: '0840' })); assert.ok(!C.tallyAllowed(['c:167'], { lv: 'w', cd: '0840' })); assert.ok(!C.tallyAllowed(['w:0836'], { lv: 'c', cd: '168' }));
  assert.ok(C.unitInRace({ lv: 'c', cd: '168' }, { k: 't', lv: 'w', cd: '0836' })); assert.ok(!C.unitInRace({ lv: 'w', cd: '0836' }, { k: 't', lv: 'c', cd: '168' }));
  assert.ok(C.unitInRace({ lv: 'k', cd: '032' }, { k: 't', lv: 'c', cd: '168' }));
  assert.equal(C.normUnit({ k: 's', st: '../x', sn: '1' }), null); assert.equal(C.normUnit({ k: 't', lv: 'x', cd: '168' }), null);
  assert.equal(C.unitKey({ k: 't', lv: 'c', cd: '168' }), 'T-c-168');
  assert.equal(C.unitKey(C.normUnit({ k: 's', st: 'KINAMBA', sn: '5' })), 'S-KINAMBA_05'); assert.equal(C.normUnit({ k: 's', st: 'KINAMBA', sn: '5/..' }), null); assert.equal(C.normSn('a'), 'A');
});

test('step token: signed, bound to its payload, not forgeable', () => {
  const p = { u: 'u1', e: 'p27', r: 'mp', uk: 'S-A1_01', h: 'abc', iat: 5 }, tok = C.signStep(key, p);
  assert.deepEqual(C.readStep(key, tok), p);
  const [b, s] = tok.split('.'), forged = Buffer.from(JSON.stringify({ ...p, u: 'u2' })).toString('base64url') + '.' + s;
  assert.equal(C.readStep(key, forged), null); assert.equal(C.readStep(key, b + '.' + 'a'.repeat(64)), null); assert.equal(C.readStep(C.deriveKey('other'), tok), null); assert.equal(C.readStep(key, 'junk'), null);
  assert.notEqual(C.pseud(key, 'u1'), 'u1'); assert.equal(C.pseud(key, 'u1').length, 12);
});

'use strict';
/* Demo / dry-run engine (root only). Runs a COMPLETE fake election through the REAL results pipeline:
 * roster -> open -> sealed ledger entries (same hash chain, same transaction path) -> RTDB roll-ups -> tally entries ->
 * optional exclude/restore chaos -> close -> seal. Works for a party primary or a general (August) election, any
 * constituency. Nothing here can touch a real election: every demo id is pdmXXX / gdmXXX and carries demo:true.
 *
 * The browser drives it (one /root/demo `step` call per tick, so there is no scheduler, no always-on worker, nothing to
 * pay for). All state is in RTDB adm/demo/{e}. Free-tier guards: max 3 demos at once, max 1000 results per demo, and a
 * daily ceiling on simulated results (DEMO_DAILY_UNITS, default 2500 ~ 7.5k of the 20k free Firestore writes/day). */
const admin = require('firebase-admin');
const { E, AppError } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { requireRole } = require('../lib/auth');
const { guard } = require('../lib/flags');
const R = require('../shared/results');
const C = require('../lib/results');
const S = require('../lib/rstore');
const A = require('./resultsAdmin');
const geo = require('../shared/geo-nakuru');
const { fs, rt, KEY } = S;

const DAILY_CAP = () => +process.env.DEMO_DAILY_UNITS || 2500, MAX_UNITS = 1000, MAX_DEMOS = 3;
const ID_RE = /^[pg]dm[a-z0-9]{3}$/, LET = 'ABCDEFGHIJ';
const CNAME = {}; for (const [, , cons] of geo.counties) for (const c of cons) CNAME[c[0]] = c[1];

/* ---------- tiny deterministic PRNG: same seed, same demo ---------- */
const hs = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d; };
const pad2 = n => String(n).padStart(2, '0');

function cleanCfg(b) {
  const c = String(b.c || '168'); if (!C.CONST[c]) throw E.badRequest('Unknown constituency');
  const scope = b.scope === 'county' ? 'county' : 'const';
  return { c, scope, turnout: num(b.turnout, 20, 95, 62), closeness: num(b.closeness, 0, 100, 50), anomaly: num(b.anomaly, 0, 25, 3), chaos: num(b.chaos, 0, 10, 0),
    tallyErr: num(b.tallyErr, 0, 100, 0), manual: num(b.manual, 0, 50, 0), streams: num(b.streams, 1, 4, 1), centres: num(b.centres, 1, 150, scope === 'county' ? 60 : 40),
    mca: scope === 'const' && b.mca !== false, seed: num(b.seed, 1, 2147483000, 1 + Math.floor(Math.random() * 2147000000)) };
}
const constsOf = cfg => (cfg.scope === 'county' ? Object.keys(C.CONST).filter(c => C.CONST[c] === C.CONST[cfg.c]) : [cfg.c]);

/* ---------- fake geography of polling centres ---------- */
function buildRosters(cfg, consts) {
  const g = rng(hs('ro' + cfg.seed)), pairs = []; for (const c of consts) for (const w of C.CONST_WARDS[c]) pairs.push([c, w]);
  const per = Math.floor(cfg.centres / pairs.length), extra = Math.max(0, cfg.centres - per * pairs.length), out = {};
  pairs.forEach(([c, w], i) => {
    const k = Math.max(1, per + (i < extra ? 1 : 0)), rows = out[c] || (out[c] = {});
    for (let j = 1; j <= k; j++) rows[`D${w}${pad2(j)}`] = { n: `${C.WARD_NAME[w]} Demo ${j}`, w, reg: 250 + Math.floor(g() * 1750), ns: cfg.streams };
  });
  return out;
}
function buildRaces(cfg, type, consts) {
  const cands = tag => Array.from({ length: tag.n }, (_, i) => (type === 'primary' ? { n: `Demo Aspirant ${LET[i]}` } : { n: `Demo Candidate ${LET[i]}`, p: i === 0 ? 'DCP' : ['ALPHA', 'BRAVO', 'CIVIC'][(i - 1) % 3], o: i === 0 }));
  const races = {};
  for (const c of consts) races['mp' + c] = { pos: 'MP ' + CNAME[c], lv: 'c', cd: c, cands: cands({ n: 3 }) };
  if (cfg.scope === 'county') races.gov = { pos: 'Governor ' + (geo.counties.find(k => k[0] === C.CONST[cfg.c]) || [0, 'County'])[1], lv: 'k', cd: C.CONST[cfg.c], cands: cands({ n: 4 }) };
  if (cfg.mca) for (const w of C.CONST_WARDS[cfg.c]) races['mca' + w] = { pos: 'MCA ' + C.WARD_NAME[w], lv: 'w', cd: w, cands: cands({ n: 3 }) };
  return races;
}

/* ---------- the ordered list of results this demo will produce (stations in random order, then tallies) ---------- */
function planOf(el, rosters, cfg) {
  const st = []; for (const c of el.consts) for (const [id, row] of Object.entries(rosters[c] || {})) st.push({ st: id, c, w: row.w, n: row.n, reg: row.reg, ns: row.ns || 1 });
  st.sort((a, b) => (a.st < b.st ? -1 : 1)); if (cfg.manual) st.splice(Math.max(0, st.length - cfg.manual), cfg.manual);   // last N centres are left for real agents to key
  const g = rng(hs('ord' + cfg.seed)); for (let i = st.length - 1; i > 0; i--) { const j = Math.floor(g() * (i + 1)); [st[i], st[j]] = [st[j], st[i]]; }
  const units = [];
  for (const s of st) for (let k = 1; k <= s.ns; k++) {
    const base = Math.floor(s.reg / s.ns), reg = k === s.ns ? s.reg - base * (s.ns - 1) : base;
    for (const [r, race] of Object.entries(el.races)) if (C.stationInRace(race, { w: s.w, c: s.c })) units.push({ k: 's', st: s.st, sn: pad2(k), c: s.c, w: s.w, name: s.n, r, reg });
  }
  for (const [r, race] of Object.entries(el.races)) if (race.lv === 'w' || race.lv === 'c') units.push({ k: 't', lv: race.lv, cd: race.cd, r });
  return units;
}
const planMemo = async (e, cfg) => S.memo('dmplan:' + e, 600000, async () => {
  const el = await S.getElection(e), rosters = {}; for (const c of el.consts) rosters[c] = (await S.getRoster(e, c)) || {};
  const bases = {}; for (const [r, race] of Object.entries(el.races)) { const g = rng(hs(cfg.seed + '|' + r)), k = 0.3 + (1 - cfg.closeness / 100) * 3; bases[r] = race.cands.map(() => Math.pow(0.15 + g() * 0.85, k)); }
  return { el, units: planOf(el, rosters, cfg), bases };
});

/* ---------- one fake result form ---------- */
function genForm(cfg, race, base, u, i) {
  const g = rng(hs(`${cfg.seed}|${i}`)), wg = rng(hs(`${cfg.seed}|w|${u.w}|${u.r}`));
  let t = Math.min(0.97, Math.max(0.2, cfg.turnout / 100 + (g() - 0.5) * 0.26));
  const an = g() * 100 < cfg.anomaly ? 1 + Math.floor(g() * 3) : 0;           // 1 turnout>95%, 2 one candidate >98%, 3 ballots unaccounted for
  if (an === 1) t = 0.96 + g() * 0.04;
  const cast = Math.min(u.reg, Math.round(u.reg * t)), rej = Math.round(cast * (0.005 + g() * 0.015));
  let valid = cast - rej; if (an === 3 && valid > 5) valid -= 1 + Math.floor(g() * 4);
  const w = base.map(b => b * (0.6 + wg() * 0.8) * (0.85 + g() * 0.3)); if (an === 2) w[Math.floor(g() * w.length)] *= 400;
  const sum = w.reduce((a, b) => a + b, 0), votes = {}; let left = valid, top = 0;
  race.cands.forEach((c, j) => { votes[c.id] = Math.floor(valid * w[j] / sum); left -= votes[c.id]; if (w[j] > w[top]) top = j; });
  votes[race.cands[top].id] += left;
  return { cast, rej, votes };
}

/* ---------- seal one result (same ledger path as a real agent's confirm; no agent account involved) ---------- */
async function sealOne(e, key, core) {
  const ref = fs().collection('slots').doc(C.slotId(e, core.r, core.uk)), headRef = fs().collection('chain').doc(e);
  return fs().runTransaction(async tx => {
    const [sl, hd] = await Promise.all([tx.get(ref), tx.get(headRef)]);
    if (!hd.exists || hd.data().st !== 'open') throw E.conflict('This election is not open for results');
    if (sl.exists) return null;                                                // someone (a real agent, a retry) already has this slot: leave it
    const en = S.append(tx, key, e, hd, core);
    tx.set(ref, { e, r: core.r, uk: core.uk, state: 'sealed', v: 1, by: core.by, h: C.sha(C.canon({ uk: core.uk, f: core.f, reg: core.reg })), seq: en.seq, eh: en.hash });
    return en;
  });
}
const mergeDelta = ds => { const inc = {}, set = {}; for (const d of ds) { for (const [p, n] of Object.entries(d.inc)) inc[p] = (inc[p] || 0) + n; Object.assign(set, d.set); } return { inc, set }; };

/* ---------- actions ---------- */
const demoOnly = async e => {
  if (!ID_RE.test(String(e || ''))) throw E.badRequest('Not a demo election');
  const el = await S.getElection(e, { fresh: true }); if (el.demo !== true) throw E.forbidden('Not a demo election');
  return el;
};
const today = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');
async function listDemos() {
  const s = await fs().collection('elections').where('demo', '==', true).get(), st = (await rt().ref('adm/demo').once('value')).val() || {}, used = (await rt().ref(`adm/demoUse/${today()}`).once('value')).val() || 0;
  return { rows: s.docs.map(d => { const x = d.data(), z = st[x.id] || {}; return { e: x.id, name: x.name, type: x.type, state: x.state, run: z.st || 'none', cur: z.cur || 0, tot: z.tot || 0, cfg: z.cfg || null, ex: (z.ex || []).length }; }), used, cap: DAILY_CAP(), max: MAX_DEMOS };
}
async function start(ctx, body) {
  const { user } = ctx, type = body.type === 'general' ? 'general' : 'primary', cfg = cleanCfg(body), consts = constsOf(cfg);
  if ((await listDemos()).rows.length >= MAX_DEMOS) throw E.conflict(`You already have ${MAX_DEMOS} demos. Clear one first.`);
  const races = A.cleanRaces(type, 'DCP', buildRaces(cfg, type, consts)), rosters = buildRosters(cfg, consts);
  const doc0 = { type, party: 'DCP', requirePhoto: false, consts, races, state: 'draft', demo: true, name: `DEMO · ${type === 'primary' ? 'Party primary' : 'August general'} · ${cfg.scope === 'county' ? 'whole county' : CNAME[cfg.c]}` };
  const tot = planOf(doc0, rosters, cfg).length; if (!tot) throw E.badRequest('Nothing to simulate: add centres'); if (tot > MAX_UNITS) throw E.badRequest(`That makes ${tot} results; the limit is ${MAX_UNITS}. Use fewer centres, streams or races.`);
  let e = null;
  for (let i = 0; i < 6 && !e; i++) {
    const id = `${type[0]}dm${Math.floor(Math.random() * 46656).toString(36).padStart(3, '0')}`;
    try { await fs().collection('elections').doc(id).create({ ...doc0, id, by: user.uid, at: admin.firestore.FieldValue.serverTimestamp() }); e = id; } catch (x) { if (i === 5) throw E.conflict('Could not pick a demo id, try again'); }
  }
  for (const c of consts) await fs().collection('rosters').doc(`${e}_${c}`).set({ rows: rosters[c], by: user.uid, at: admin.firestore.FieldValue.serverTimestamp() });
  S.bust('el:' + e); S.bust('ro:' + e);
  await A.openCore(e, { ...doc0, id: e });
  await rt().ref().update({ [`public/res/el/${e}/dm`]: 1, [`res/${e}/meta/dm`]: 1, [`adm/demo/${e}`]: { cfg, cur: 0, tot, st: 'run', type, at: Date.now() } });
  S.bust('meta:' + e); await audit(ctx, 'results.demo.start', e, { type, tot });
  return { ok: true, e, tot, est: { firestoreWrites: tot * 3, firestoreReads: tot * 2 + 20 }, name: doc0.name };
}
async function step(ctx, body) {
  const e = String(body.e || ''); await demoOnly(e);
  const st = (await rt().ref(`adm/demo/${e}`).once('value')).val(); if (!st) throw E.notFound('Demo state missing: clear it and start again');
  if (st.st !== 'run') return { ok: true, e, cur: st.cur, tot: st.tot, run: st.st, idle: true };
  const hd = (await fs().collection('chain').doc(e).get()).data(); if (!hd || hd.st !== 'open') { await rt().ref(`adm/demo/${e}`).update({ st: 'done' }); return { ok: true, e, cur: st.cur, tot: st.tot, run: 'done', idle: true }; }
  let n = num(body.n, 1, 25, 2); const useRef = rt().ref(`adm/demoUse/${today()}`), used = (await useRef.once('value')).val() || 0, room = DAILY_CAP() - used;
  if (room <= 0) throw new AppError(429, 'DEMO_CAP', `Today's demo limit (${DAILY_CAP()} results) is used up. It protects the free Firebase quota. Try tomorrow, or set DEMO_DAILY_UNITS higher.`);
  n = Math.min(n, room);
  let prev = 0; await rt().ref(`adm/demo/${e}/cur`).transaction(c => { prev = c || 0; return Math.min(st.tot, prev + n); });
  const from = prev, to = Math.min(st.tot, prev + n), cfg = st.cfg, { el, units, bases } = await planMemo(e, cfg), key = KEY(), by = C.pseud(key, 'demo-sim');
  let chaos = null;
  if (cfg.chaos > 0 && from > 0 && Math.random() * 100 < cfg.chaos * (to - from)) {                  // safety-control test: exclude a sealed station result, later restore it
    const ex = st.ex || [];
    try {
      if (ex.length && Math.random() < 0.5) { const [r, uk] = ex.shift().split('|'); await S.applyEvent({ e, r, uk, ev: 'restore', why: 'demo chaos restore', by }); chaos = 'restore'; }
      else { const cand = units.slice(0, from).filter(u => u.k === 's'), u = cand[Math.floor(Math.random() * cand.length)]; if (u) { const uk = C.unitKey({ k: 's', st: u.st, sn: u.sn }); await S.applyEvent({ e, r: u.r, uk, ev: 'exclude', why: 'demo chaos exclude', by }); ex.push(`${u.r}|${uk}`); chaos = 'exclude'; } }
    } catch (x) { /* slot held back or already changed: chaos is best effort */ }
    await rt().ref(`adm/demo/${e}/ex`).set(ex.slice(-20));
  }
  const ds = [], feed = {}; let last = null, sealed = 0;
  const flush = async () => { if (ds.length) { await S.pushRt(e, mergeDelta(ds), feed); ds.length = 0; } };
  for (let i = from; i < to; i++) {
    const u = units[i], race = el.races[u.r], tg = rng(hs(`${cfg.seed}|t|${i}`)); let core;
    if (u.k === 's') {
      const f = genForm(cfg, race, bases[u.r], u, i), nf = R.normForm(race, f, u.reg), uk = C.unitKey({ k: 's', st: u.st, sn: u.sn });
      core = { k: 's', ty: el.type, e, r: u.r, rl: race.lv, uk, st: u.st, sn: u.sn, w: u.w, cn: u.c, reg: u.reg, v: 1, f: { cast: nf.cast, rej: nf.rej, valid: nf.valid, votes: nf.votes }, fl: nf.flags, ph: null, by, dm: 1 };
    } else {
      await flush();                                                                   // a tally reads the roll-up, so every earlier station must be in RTDB first
      const roll = (await rt().ref(`res/${e}/d/${u.r}/${u.lv}/${u.cd}`).once('value')).val(); if (!roll || !roll.n) continue;
      const votes = { ...(roll.v || {}) }; let cast = roll.cast || 0;
      if (tg() * 100 < cfg.tallyErr) { const id = race.cands[Math.floor(tg() * race.cands.length)].id, d = 1 + Math.floor((votes[id] || 0) * 0.03 * tg()); votes[id] = (votes[id] || 0) + d; cast += d; }   // the tally officer "mis-keys" one candidate
      const reg = await S.regOfScope(e, u.lv, u.cd); let nf; try { nf = R.normForm(race, { cast: Math.min(cast, reg), rej: roll.rej || 0, votes }, reg); } catch (x) { continue; }
      core = { k: 't', ty: el.type, e, r: u.r, rl: race.lv, uk: C.unitKey({ k: 't', lv: u.lv, cd: u.cd }), lv: u.lv, cd: u.cd, reg, v: 1, f: { cast: nf.cast, rej: nf.rej, valid: nf.valid, votes: nf.votes }, fl: nf.flags, ph: null, by, dm: 1 };
    }
    const en = await sealOne(e, key, core).catch(x => { if (x.status === 409) return null; throw x; }); if (!en) continue;
    ds.push(C.eventDelta('seal', en.c)); sealed++; last = !last || en.seq > last.seq ? en : last;
    feed[`res/${e}/feed/${en.seq % 20}`] = { r: u.r, p: u.k === 's' ? `${u.name} · ${u.sn}` : `${u.lv === 'w' ? C.WARD_NAME[u.cd] + ' ward' : 'Constituency'} tally`, t: en.c.t, q: en.seq };
    if (u.k === 't') await flush();
  }
  await flush();
  if (last) await S.pushHead(e, last);
  if (sealed) await useRef.transaction(c => (c || 0) + sealed);
  const done = to >= st.tot; if (done) await rt().ref(`adm/demo/${e}`).update({ st: 'done' });
  S.bust('live:' + e);
  return { ok: true, e, cur: to, tot: st.tot, sealed, run: done ? 'done' : 'run', chaos };
}
async function setRun(ctx, body, st) { const e = String(body.e || ''); await demoOnly(e); const cur = (await rt().ref(`adm/demo/${e}/st`).once('value')).val(); if (!cur) throw E.notFound('Demo state missing'); if (cur === 'done') throw E.conflict('This demo has finished'); await rt().ref(`adm/demo/${e}`).update({ st }); return { ok: true, run: st }; }
async function finish(ctx, body) {
  const e = String(body.e || ''), el = await demoOnly(e), key = KEY(), by = C.pseud(key, 'demo-sim'), z = (await rt().ref(`adm/demo/${e}`).once('value')).val() || {};
  for (const x of z.ex || []) { const [r, uk] = x.split('|'); await S.applyEvent({ e, r, uk, ev: 'restore', why: 'demo finish', by }).catch(() => { }); }
  const hd = (await fs().collection('chain').doc(e).get()).data() || {};
  if (hd.st === 'open') await A.advance(e, 'close', ctx.user.uid, 'demo finish'); if ((await fs().collection('chain').doc(e).get()).data().st === 'closed') await A.advance(e, 'seal', ctx.user.uid, 'demo finish');
  await rt().ref(`adm/demo/${e}`).update({ st: 'done', ex: null }); S.bust('el:' + e); await audit(ctx, 'results.demo.finish', e, { name: el.name }); return { ok: true };
}
async function wipeWhere(col, field, val) { for (;;) { const s = await fs().collection(col).where(field, '==', val).limit(400).get(); if (!s.docs.length) return; const b = fs().batch(); s.docs.forEach(d => b.delete(d.ref)); await b.commit(); if (s.docs.length < 400) return; } }
async function wipe(e) {
  const el = await demoOnly(e);
  await wipeWhere('ledger', 'e', e); await wipeWhere('slots', 'e', e); await wipeWhere('winners', 'e', e);
  for (const c of el.consts) await fs().collection('rosters').doc(`${e}_${c}`).delete();
  await fs().collection('chain').doc(e).delete(); await fs().collection('elections').doc(e).delete();
  await rt().ref().update({ [`res/${e}`]: null, [`public/res/el/${e}`]: null, [`adm/demo/${e}`]: null });
  for (const p of ['el:', 'ro:', 'rg:', 'meta:', 'live:', 'stn:', 'dmplan:']) S.bust(p + e);
}
async function reset(ctx, body) { const e = String(body.e || ''); if (body.all === true) { const l = await listDemos(); for (const x of l.rows) await wipe(x.e); await audit(ctx, 'results.demo.clear', null, { n: l.rows.length }); return { ok: true, cleared: l.rows.length }; } await wipe(e); await audit(ctx, 'results.demo.reset', e, null); return { ok: true, cleared: 1 }; }

async function demo(ctx, body) {
  requireRole(ctx.user, ['root']); guard(ctx.flags, { feature: null, mutating: true, role: 'root' });
  switch (String(body.action || 'list')) {
    case 'list': return listDemos();
    case 'start': return start(ctx, body);
    case 'step': return step(ctx, body);
    case 'pause': return setRun(ctx, body, 'pause');
    case 'resume': return setRun(ctx, body, 'run');
    case 'finish': return finish(ctx, body);
    case 'reset': return reset(ctx, body);
    default: throw E.badRequest('Unknown action');
  }
}
module.exports = { demo, genForm, buildRosters, buildRaces, planOf, cleanCfg };

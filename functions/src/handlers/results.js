'use strict';
/* Results streaming: party agents (polling station) and tally officers (ward/constituency) key numbers with a blind
 * double entry; every sealed value is immutable; roll-ups stream to RTDB; read-only public/partner endpoints. */
const admin = require('firebase-admin');
const { E, AppError } = require('../lib/errors');
const { requireRole } = require('../lib/auth');
const { guard } = require('../lib/flags');
const { enforce, hit } = require('../lib/ratelimit');
const { govern } = require('../lib/governor');
const { sha256 } = require('../lib/crypto');
const { logError } = require('../lib/audit');
const R = require('../shared/results');
const C = require('../lib/results');
const S = require('../lib/rstore');
const { fs, rt, KEY } = S;

const minWait = () => (process.env.RESULTS_MIN_WAIT_MS !== undefined ? +process.env.RESULTS_MIN_WAIT_MS : 8000), TOKEN_TTL_MS = 20 * 60000, PHOTO_MAX = 700 * 1024;
const bucket = () => admin.storage().bucket();

/* ---------------- shared authorisation for any entry ---------------- */
/* Single-stream centres need no "Set my station": the assigned agent owns stream 01 automatically (first assigned agent wins). */
async function autoClaim(e, st, ek) {
  const tx = await rt().ref(`res/${e}/cl/${st}/01`).transaction(cur => (cur == null || cur === ek ? ek : undefined));
  return tx.committed ? ek : (tx.snapshot.val() || null);
}
async function authUnit(ctx, body) {
  const { user } = ctx; requireRole(user, ['pagent', 'tally']);
  guard(ctx.flags, { feature: 'results', mutating: true, role: user.role });
  const e = String(body.e || ''), r = String(body.r || ''), el = await S.getElection(e);
  const race = el.races && el.races[r]; if (!race) throw E.notFound('Race not found');
  const u = C.normUnit(body.u); if (!u) throw E.badRequest('Bad unit');
  if ((u.k === 's') !== (user.role === 'pagent')) throw E.forbidden('This account cannot key that entry');
  const rec = await S.agentRec(user);
  let reg, meta, regMax = null;
  if (u.k === 's') {
    const c = rec.stn && rec.stn[u.st]; if (!c) throw E.forbidden('That polling centre is not assigned to you');
    const row = ((await S.getRoster(e, c)) || {})[u.st]; if (!row) throw E.notFound('Centre is not on the roster');
    if (!C.stationInRace(race, { w: row.w, c })) throw E.badRequest('This race is not held at this centre');
    let owner = (await rt().ref(`res/${e}/cl/${u.st}/${u.sn}`).once('value')).val();
    if (owner == null && row.ns === 1 && u.sn === '01') owner = await autoClaim(e, u.st, user.claims.ek);
    if (owner !== user.claims.ek) throw E.forbidden(row.ns === 1 ? 'Another agent already covers this centre. Ask HQ if that is wrong.' : 'Claim this stream first (Set my station)');
    reg = null; regMax = row.reg; if (row.ns === 1) reg = row.reg; /* one station: registered voters come from the roster, never typed */ meta = { st: u.st, sn: u.sn, w: row.w, cn: c, name: row.n };
  } else {
    if (!C.tallyAllowed(rec.scp, u)) throw E.forbidden('That scope is not assigned to you');
    if (!C.unitInRace(race, u)) throw E.badRequest('This race does not apply to that scope');
    reg = await S.regOfScope(e, u.lv, u.cd); meta = { lv: u.lv, cd: u.cd };
  }
  return { e, r, el, race, u, uk: C.unitKey(u), reg, regMax, meta };
}
const formOf = (a, f) => {
  try {
    let reg = a.reg;
    if (a.u.k === 's' && a.reg) reg = a.reg;                                              // roster-locked (single-station centre)
    else if (a.u.k === 's') { reg = f && f.reg; if (!R.isInt(reg) || reg < 1 || reg > a.regMax) throw new R.Bad(`Registered voters in this stream must be between 1 and ${a.regMax} (see the form)`, 'BAD_REG'); }
    const nf = R.normForm(a.race, f, reg); nf.reg = reg; return nf;
  } catch (x) { if (x.bad) throw E.badRequest(x.message, { code: x.code }); throw x; } };
const formHash = (a, nf) => C.sha(C.canon({ e: a.e, r: a.r, uk: a.uk, f: { cast: nf.cast, rej: nf.rej, votes: nf.votes }, reg: nf.reg }));
const slotRef = a => fs().collection('slots').doc(C.slotId(a.e, a.r, a.uk));

/* ---------------- agent home: only the caller's own units ---------------- */
async function home(ctx) {
  const { user } = ctx; requireRole(user, ['pagent', 'tally']);
  let rec; try { rec = await S.agentRec(user); } catch (x) { if (x.code === 'FROZEN') return { frozen: true, elections: [] }; throw x; }
  const list = (await rt().ref('public/res/el').once('value')).val() || {}, out = [];
  for (const [e, m] of Object.entries(list)) {
    if (!['open', 'closed'].includes(m.st)) continue;
    const el = await S.getElection(e), units = [];
    const unitRows = [], centres = [];
    if (user.role === 'pagent') for (const [st, c] of Object.entries(rec.stn || {})) {
      const row = ((await S.getRoster(e, c)) || {})[st]; if (!row) continue;
      let cl = (await rt().ref(`res/${e}/cl/${st}`).once('value')).val() || {};
      if (row.ns === 1 && m.st === 'open' && cl['01'] == null) { const o = await autoClaim(e, st, user.claims.ek); if (o) cl = { ...cl, '01': o }; }
      centres.push({ st, name: row.n, ns: row.ns || null, one: row.ns === 1, claimed: Object.entries(cl).map(([sn, o]) => ({ sn, mine: o === user.claims.ek })) });
      for (const [sn, o] of Object.entries(cl)) if (o === user.claims.ek) unitRows.push({ u: { k: 's', st, sn }, label: row.ns === 1 ? row.n : `${row.n} · stream ${sn}`, w: row.w, c, reg: row.reg, lock: row.ns === 1 });
    }
    else for (const sc of rec.scp || []) {
      const [lv, cd] = sc.split(':'), cds = lv === 'c' ? [['c', cd], ...C.CONST_WARDS[cd].map(w => ['w', w])] : [[lv, cd]];
      for (const [l, d] of cds) unitRows.push({ u: { k: 't', lv: l, cd: d }, label: l === 'w' ? C.WARD_NAME[d] + ' ward' : `${l === 'c' ? 'Constituency' : 'County'} ${d}`, reg: await S.regOfScope(e, l, d) });
    }
    for (const ur of unitRows) {
      const uk = C.unitKey(ur.u), st = (await rt().ref(`res/${e}/u/${uk}`).once('value')).val() || {};
      const races = Object.entries(el.races).filter(([, rc]) => (ur.u.k === 's' ? C.stationInRace(rc, { w: ur.w, c: ur.c }) : C.unitInRace(rc, ur.u)))
        .map(([r, rc]) => ({ r, pos: rc.pos, lv: rc.lv, cd: rc.cd, cands: rc.cands, s: st[r] || 0 }));
      units.push({ u: ur.u, label: ur.label, reg: ur.reg, lock: !!ur.lock, races });
    }
    out.push({ e, ty: el.type, name: el.name, st: m.st, rq: !!el.requirePhoto, units, centres });
  }
  return { role: user.role, elections: out };
}

/* ---------------- D-day setup: the agent claims the stream(s) they are covering inside their centre ---------------- */
async function claim(ctx, body) {
  const { user } = ctx; requireRole(user, ['pagent']); guard(ctx.flags, { feature: 'results', mutating: true, role: user.role });
  const e = String(body.e || ''), el = await S.getElection(e), rec = await S.agentRec(user), st = String(body.st || ''), sn = C.normSn(body.sn);
  const c = rec.stn && rec.stn[st]; if (!c) throw E.forbidden('That polling centre is not assigned to you'); if (!sn) throw E.badRequest('Enter the stream number, e.g. 05');
  if ((await rt().ref(`public/res/el/${e}/st`).once('value')).val() !== 'open') throw E.conflict('This election is not open');
  await enforce(`rcl:${user.uid}`, 30, 60); const ek = user.claims.ek, path = `res/${e}/cl/${st}/${sn}`;
  if (body.action === 'release') { await S.releaseClaim(e, st, sn, ek); return { ok: true }; }
  const row = ((await S.getRoster(e, c)) || {})[st]; if (!row) throw E.notFound('Centre is not on the roster');
  if (row.ns && !(/^\d+$/.test(sn) && +sn >= 1 && +sn <= row.ns)) throw E.badRequest(`This centre has streams 01 to ${String(row.ns).padStart(2, '0')}`);
  const max = (await rt().ref('adm/cfg/maxStreams').once('value')).val() || 5; let mine = 0;
  for (const cs of Object.keys(rec.stn)) { const cl = (await rt().ref(`res/${e}/cl/${cs}`).once('value')).val() || {}; mine += Object.entries(cl).filter(([k, o]) => o === ek && !(cs === st && k === sn)).length; }
  if (mine >= max) throw E.conflict(`You can cover at most ${max} streams`);
  const tx = await rt().ref(path).transaction(cur => (cur == null || cur === ek ? ek : undefined));
  if (!tx.committed) throw E.conflict('Another agent already covers that stream. Ask HQ if that is wrong.');
  return { ok: true };
}

/* ---------------- photo of the signed form (immutable, content-addressed) ---------------- */
async function photo(ctx, body) {
  const a = await authUnit(ctx, body);
  await enforce(`rph:${ctx.user.uid}:${a.uk}`, 8, 3600);
  const b64 = String(body.data || '').replace(/^data:image\/jpeg;base64,/, '');
  if (!b64 || b64.length > Math.ceil(PHOTO_MAX * 4 / 3) + 8) throw new AppError(413, 'TOO_LARGE', 'Photo too large: retake closer, it is compressed automatically');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 5000 || buf.length > PHOTO_MAX || buf[0] !== 0xFF || buf[1] !== 0xD8 || buf[2] !== 0xFF || buf[buf.length - 2] !== 0xFF || buf[buf.length - 1] !== 0xD9) throw E.badRequest('That is not a usable JPEG photo');
  const ph = C.sha(buf.toString('latin1')).slice(0, 40), file = bucket().file(`forms/${a.e}/${a.r}/${a.uk}/${ph}.jpg`);
  try { await file.save(buf, { contentType: 'image/jpeg', resumable: false, preconditionOpts: { ifGenerationMatch: 0 }, metadata: { cacheControl: 'private, max-age=0' } }); }
  catch (x) { if (x.code !== 412) { await logError(ctx, Object.assign(x, { status: 500 })); throw new AppError(503, 'STORAGE', 'Photo storage unavailable, try again'); } }
  return { ph };
}

/* ---------------- step 1: first entry -> server-signed token (stateless; nothing stored) ---------------- */
async function stage(ctx, body) {
  requireRole(ctx.user, ['pagent', 'tally']); await enforce(`rs:${ctx.user.uid}`, 40, 60); await govern();   // outsiders never consume the shared ceiling
  const a = await authUnit(ctx, body);
  const nf = formOf(a, body.f);
  const tok = C.signStep(KEY(), { u: ctx.user.uid, e: a.e, r: a.r, uk: a.uk, h: formHash(a, nf), iat: Date.now() });
  return { tok, flags: nf.flags, valid: nf.valid, minWaitMs: minWait() };
}

/* ---------------- step 2: blind re-entry must equal step 1; then ONE transaction seals it forever ---------------- */
async function confirm(ctx, body) {
  requireRole(ctx.user, ['pagent', 'tally']); await enforce(`rc:${ctx.user.uid}`, 20, 60); await govern();
  const a = await authUnit(ctx, body);
  const key = KEY(), st = C.readStep(key, body.tok);
  if (!st || st.u !== ctx.user.uid || st.e !== a.e || st.r !== a.r || st.uk !== a.uk) throw E.badRequest('Start again: enter the numbers first');
  const age = Date.now() - st.iat; if (age > TOKEN_TTL_MS) throw E.badRequest('Entry expired: start again'); if (age < minWait()) throw E.badRequest('Re-enter the numbers from the form, do not copy them');
  const nf = formOf(a, body.f), h = formHash(a, nf);
  if (!C.safeEq(h, st.h)) {
    if (!(await hit(`mm:${ctx.user.uid}:${a.e}:${a.r}:${a.uk}`, 2, 3600))) { // 3rd mismatch locks the unit for HQ review
      await S.applyEvent({ e: a.e, r: a.r, uk: a.uk, ev: 'hold', why: 'auto: 3 mismatched entries', by: C.pseud(key, ctx.user.uid) }).catch(() => { });
      throw new AppError(423, 'LOCKED', 'Three entries did not match. This unit is locked: call HQ.');
    }
    throw new AppError(409, 'MISMATCH', 'The two entries do not match. Check the form and start again.');
  }
  let ph = null;
  if (body.ph) { ph = String(body.ph); if (!/^[a-f0-9]{40}$/.test(ph) || !(await bucket().file(`forms/${a.e}/${a.r}/${a.uk}/${ph}.jpg`).exists())[0]) throw E.badRequest('Form photo not found: upload it again'); }
  else if (a.el.requirePhoto) throw E.badRequest('A photo of the signed form is required');

  const pseud = C.pseud(key, ctx.user.uid), ref = slotRef(a), headRef = fs().collection('chain').doc(a.e);
  const res = await fs().runTransaction(async tx => {
    const [sl, hd] = await Promise.all([tx.get(ref), tx.get(headRef)]), s = sl.exists ? sl.data() : null;
    if (!hd.exists || hd.data().st !== 'open') throw E.conflict('This election is not open for results');
    let v = 1;
    if (s) {
      if (s.state === 'held') throw new AppError(423, 'LOCKED', 'This unit is on hold: call HQ.');
      if (s.state === 'open') v = s.v;
      else if (s.state === 'sealed' && s.h === h && s.by === pseud) return { dup: true, seq: s.seq, hash: s.eh };
      else throw E.conflict('These results are already sealed and cannot be changed.');
    }
    const core = a.u.k === 's'
      ? { k: 's', ty: a.el.type, e: a.e, r: a.r, rl: a.race.lv, uk: a.uk, st: a.u.st, sn: a.u.sn, w: a.meta.w, cn: a.meta.cn, reg: nf.reg, v }
      : { k: 't', ty: a.el.type, e: a.e, r: a.r, rl: a.race.lv, uk: a.uk, lv: a.u.lv, cd: a.u.cd, reg: nf.reg, v };
    Object.assign(core, { f: { cast: nf.cast, rej: nf.rej, valid: nf.valid, votes: nf.votes }, fl: nf.flags, ph, by: pseud });
    const en = S.append(tx, key, a.e, hd, core);
    tx.set(ref, { e: a.e, r: a.r, uk: a.uk, state: 'sealed', v, by: pseud, h, seq: en.seq, eh: en.hash });
    return { en };
  });
  if (res.dup) return { ok: true, dup: true, seq: res.seq, hash: res.hash };
  const en = res.en, d = C.eventDelta('seal', en.c);
  const label = a.u.k === 's' ? `${a.meta.name} · ${a.u.sn}` : (a.u.lv === 'w' ? C.WARD_NAME[a.u.cd] + ' tally' : 'Constituency tally');
  const synced = await S.pushRt(a.e, d, { [`res/${a.e}/feed/${en.seq % 20}`]: { r: a.r, p: label, t: en.c.t, q: en.seq } });
  await S.pushHead(a.e, en);
  return { ok: true, seq: en.seq, hash: en.hash, flags: nf.flags, synced };
}

/* ---------------- staff: view a stored form photo ---------------- */
async function form(ctx, body) {
  const { user } = ctx; requireRole(user, ['root', 'special', 'tally', 'pagent']);
  const e = String(body.e || ''), r = String(body.r || ''), u = C.normUnit(body.u), ph = String(body.ph || '');
  if (!u || !C.ID.e.test(e) || !C.ID.r.test(r) || !/^[a-f0-9]{40}$/.test(ph)) throw E.badRequest('Bad request');
  if (user.role === 'pagent') { const rec = await S.agentRec(user); if (u.k !== 's' || !(rec.stn && rec.stn[u.st])) throw E.forbidden(); }
  await enforce(`rf:${user.uid}`, 60, 60);
  const [buf] = await bucket().file(`forms/${e}/${r}/${C.unitKey(u)}/${ph}.jpg`).download().catch(() => { throw E.notFound('Photo not found'); });
  return { raw: { type: 'image/jpeg', buf } };
}

/* ================= PUBLIC / PARTNER READ-ONLY API (GET, edge-cached) ================= */
const OPEN_CACHE = 'public, max-age=2, s-maxage=3, stale-while-revalidate=5';
async function gate(ctx) {
  const f = ctx.flags; if (f.lockdown && !(ctx.user && ctx.user.role === 'root')) throw E.locked();
  if (ctx.user && ['root', 'special', 'tally'].includes(ctx.user.role)) { ctx.cache = 'private, no-store'; return; }   // staff screens see results even while public is off
  if (f.resultsPublicOn === true && !f.kill.resultsPublic) { ctx.cache = OPEN_CACHE; return; }
  const pk = ctx.pk; if (pk) {
    const rec = await S.memo('pk:' + pk, 15000, async () => (await rt().ref('pk/' + sha256(pk)).once('value')).val());
    if (rec && rec.st === 'active') { await enforce(`pk:${rec.id}`, 120, 60); ctx.cache = 'private, max-age=2'; return; }
  }
  throw E.off('Public results');
}
const q1 = (ctx, k, re) => { const v = String((ctx.query || {})[k] || ''); if (re && !re.test(v)) throw E.badRequest(`Bad ${k}`); return v; };
async function metaOf(e) {
  const m = await S.memo('meta:' + e, 20000, async () => (await rt().ref(`res/${e}/meta`).once('value')).val());
  if (!m) throw E.notFound('Election not found'); return m;
}
const raceOf = (m, r) => { const rc = m.races && m.races[r]; if (!rc) throw E.notFound('Race not found'); return { ...rc, cands: rc.c.map(c => ({ id: c.id, n: c.n, p: c.p, own: !!c.o })) }; };

async function pubIndex(ctx) { await gate(ctx); const l = (await rt().ref('public/res/el').once('value')).val() || {}; return { elections: Object.entries(l).map(([e, m]) => ({ e, name: m.n, type: m.ty, state: m.st })) }; }
async function pubMeta(ctx) {
  await gate(ctx); const e = q1(ctx, 'e', C.ID.e), m = await metaOf(e);
  return { e, type: m.ty, name: m.name, party: m.party, state: m.st, photoRequired: !!m.rq, races: Object.entries(m.races).map(([r, x]) => ({ r, pos: x.pos, level: x.lv, code: x.cd, cands: raceOf(m, r).cands })) };
}
async function pubHead(ctx) { await gate(ctx); const e = q1(ctx, 'e', C.ID.e); await metaOf(e); const h = (await rt().ref(`res/${e}/head`).once('value')).val() || { seq: 0 }; return { e, seq: h.seq, hash: h.h || C.genesis(e), t: h.t || null }; }

async function liveData(e, r) {
  return S.memo(`live:${e}:${r}`, 2000, async () => {
    const b = `res/${e}/d/${r}`, get = async p => (await rt().ref(p).once('value')).val() || {};
    const [w, c, k, n, t, N, head, feed] = await Promise.all([get(`${b}/w`), get(`${b}/c`), get(`${b}/k`), get(`${b}/n`), get(`${b}/t`), get(`res/${e}/N`), get(`res/${e}/head`), get(`res/${e}/feed`)]);
    return { roll: { w, c, k, n }, t, N, head, feed: Object.values(feed).sort((x, y) => y.q - x.q).slice(0, 8) };
  });
}
async function pubLive(ctx) {
  await gate(ctx); const e = q1(ctx, 'e', C.ID.e), r = q1(ctx, 'r', C.ID.r), P = require('../lib/positions'), rc = raceOf(await metaOf(e), r);
  if ((await P.offMap())[P.posOf(r, rc)]) throw E.conflict('HQ has switched off live streaming of this position for now.');
  return buildLive(e, r);
}
/** The live payload for one race. Also used by the one-session TV links (handlers/screen.js). */
async function buildLive(e, r) {
  const m = await metaOf(e), rc = raceOf(m, r), d = await liveData(e, r);
  const inRace = (lv, cd) => C.chainOf(lv, cd)[rc.lv] === rc.cd && C.LV[lv] <= C.LV[rc.lv];
  const nodes = {}, tally = {}, N = d.N || {};
  for (const lv of C.UP) {
    if (C.LV[lv] > C.LV[rc.lv]) continue; nodes[lv] = {};
    const codes = new Set([...Object.keys(d.roll[lv] || {}), ...Object.keys(N[lv] || {})]);
    for (const cd of codes) if (inRace(lv, cd)) nodes[lv][cd] = R.stats(d.roll[lv][cd], N[lv] && N[lv][cd], rc.cands);
  }
  for (const [lv, o] of Object.entries(d.t || {})) for (const [cd, tn] of Object.entries(o)) {
    if (tn.x || !inRace(lv, cd)) continue;
    const roll = (d.roll[lv] || {})[cd], df = R.diff(tn, roll, rc.cands), ns = N[lv] && N[lv][cd];
    (tally[lv] = tally[lv] || {})[cd] = { cast: tn.cast, rej: tn.rej, valid: tn.valid, v: tn.v || {}, diff: df, partial: !(ns && roll && roll.n >= ns.n), stats: R.stats(tn, ns, rc.cands) };
  }
  return { e, type: m.ty, state: m.st, r, pos: rc.pos, level: rc.lv, code: rc.cd, cands: rc.cands, head: d.head ? { seq: d.head.seq, hash: d.head.h, t: d.head.t } : { seq: 0 }, nodes, tally, feed: d.feed };
}
async function pubStations(ctx) {
  await gate(ctx); const e = q1(ctx, 'e', C.ID.e), r = q1(ctx, 'r', C.ID.r), w = q1(ctx, 'w', /^\d{4}$/), m = await metaOf(e), rc = raceOf(m, r);
  if (!C.WARD[w]) throw E.badRequest('Bad w');   // unknown wards must never reach Firestore
  const rows = await S.memo(`stn:${e}:${r}:${w}`, 3000, async () => {
    const s = await rt().ref(`res/${e}/d/${r}/s`).orderByChild('w').equalTo(w).once('value'), out = [];
    s.forEach(x => { out.push({ ...x.val() }); }); return out;
  });
  const ro = (await S.getRoster(e, C.WARD[w])) || {};
  return { e, r, w, stations: rows.map(x => ({ st: x.ct, sn: x.sn, name: `${(ro[x.ct] || {}).n || x.ct} · ${x.sn}`, excluded: !!x.x, flags: x.fl ? x.fl.split(',') : [], t: x.t, ...R.stats({ n: 1, reg: x.reg, cast: x.cast, rej: x.rej, valid: x.valid, v: x.v }, null, rc.cands) })) };
}
/* Ledger entries are immutable, so each instance reads each one from Firestore at most once an hour, however many
 * different ?after=&limit= combinations are requested. */
const ledC = new Map(), LED_MAX = 6000, LED_TTL = 3600000;
async function ledgerRange(e, from, to) {
  const now = Date.now(), has = s => { const c = ledC.get(C.ledgerId(e, s)); return c && now - c.t < LED_TTL; };
  let a = from; while (a <= to && has(a)) a++;
  if (a <= to) {
    const D = admin.firestore.FieldPath.documentId();
    const snap = await fs().collection('ledger').where(D, '>', C.ledgerId(e, a - 1)).where(D, '<=', C.ledgerId(e, to)).orderBy(D).limit(to - a + 1).get();
    for (const d of snap.docs) { const x = d.data(); ledC.set(C.ledgerId(e, x.seq), { t: now, v: { seq: x.seq, prev: x.prev, hash: x.hash, c: x.c } }); }
  }
  const out = []; for (let s = from; s <= to; s++) { const c = ledC.get(C.ledgerId(e, s)); if (c) out.push(c.v); }
  while (ledC.size > LED_MAX) ledC.delete(ledC.keys().next().value);
  return out;
}
async function pubLedger(ctx) {
  await gate(ctx); const e = q1(ctx, 'e', C.ID.e), after = Math.max(0, parseInt(q1(ctx, 'after') || '0', 10) || 0), lim = Math.max(1, Math.min(200, parseInt(q1(ctx, 'limit') || '100', 10) || 100));
  await metaOf(e);
  const h = await S.memo('head:' + e, 2000, async () => (await rt().ref(`res/${e}/head`).once('value')).val() || { seq: 0 });
  const entries = await ledgerRange(e, after + 1, Math.min(h.seq || 0, after + lim));
  return { e, genesis: C.genesis(e), head: { seq: h.seq, hash: h.h || null }, entries };
}

module.exports = { buildLive, metaOf, raceOf, claim, home, photo, stage, confirm, form, pubIndex, pubMeta, pubHead, pubLive, pubStations, pubLedger };

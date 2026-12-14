'use strict';
/* Opinion polls. Everything is server-side; clients never touch the database.
 * RTDB (server only, bandwidth-billed, no per-op charges):
 *   poll/{pid}        definition: title, kind nom|open, aud member|public, position, areaCode, opts[{id,label,aid?}], opens, closes, status, ver
 *   pv/{pid}/{vk}     one ballot: {o option, t last-vote ms, w ward, s sex, y youth, d yyyymmdd, c changes}. vk = HMAC(pepper, pid, uid|email):
 *                     different per poll, so ballots cannot be linked across polls or back to an account from the database.
 *   ptn/{pid}/{opt}   option totals (tiny: this is what members, the board and the big screen read)
 *   pt/{pid}/o/{opt}  breakdowns for staff: n, w/{ward}, s/{sex}, y, d/{day}
 * Hide-until-vote: only /polls/vote and /polls/results ever return numbers to a member, and only when that member has a ballot. */
const crypto = require('crypto');
const admin = require('firebase-admin');
const A = require('../shared/aspirant');
const PL = require('../shared/poll');
const { create: createGeo } = require('../shared/geo');
const geoData = require('../shared/geo-nakuru');
const secrets = require('../lib/secrets');
const { hmacHex, sha256 } = require('../lib/crypto');
const points = require('../lib/points');
const { guard } = require('../lib/flags');
const { AppError, E } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { enforce } = require('../lib/ratelimit');
const { verifyTurnstile } = require('../lib/turnstile');
const { requireRole, requireRecentAuth } = require('../lib/auth');
const { logLine } = require('../lib/trace');
const engage = require('../lib/engage');
const V = require('../shared/viral');

const rt = () => admin.database();
const inc = n => admin.database.ServerValue.increment(n);
const geoFor = flags => createGeo(geoData, flags.scope);
const STAFF = ['root', 'special'];
const COOL = PL.L.changeAfterMs;
const dayKey = now => PL.today(now).replace(/-/g, '');
const checkPid = id => { const s = String(id || ''); if (!PL.PID_RE.test(s)) throw E.badRequest('Unknown poll'); return s; };
const off = ctx => { if ((ctx.flags.kill.polls || ctx.flags.lockdown) && !(ctx.user && ctx.user.role === 'root')) throw E.off('Opinion polls'); };

/* ---------- small per-instance caches (keep database reads low) ---------- */
let pollsC = null, pollsAt = 0, idxC = null, idxAt = 0;
async function allPolls(force) {
  if (force || !pollsC || Date.now() - pollsAt > 10000) {
    const v = (await rt().ref('poll').once('value')).val() || {};
    for (const [pid, p] of Object.entries(v)) p.pid = pid;
    pollsC = v; pollsAt = Date.now();
  }
  return pollsC;
}
async function aspIndex() { if (!idxC || Date.now() - idxAt > 30000) { idxC = (await rt().ref('aspIdx').once('value')).val() || {}; idxAt = Date.now(); } return idxC; }
const totC = new Map();
async function totals(poll) { // {n, rows[{id,label,aid,n,pct}]} from the tiny ptn node, cached 5s
  let hit = totC.get(poll.pid);
  if (!hit || Date.now() - hit.t > 5000) { hit = { t: Date.now(), v: (await rt().ref(`ptn/${poll.pid}`).once('value')).val() || {} }; if (totC.size > 300) totC.clear(); totC.set(poll.pid, hit); }
  const rows = poll.opts.map(o => ({ id: o.id, label: o.label, aid: o.aid || '', n: Math.max(0, hit.v[o.id] || 0) }));
  const n = rows.reduce((a, r) => a + r.n, 0);
  rows.forEach(r => { r.pct = n ? Math.round(r.n * 1000 / n) / 10 : 0; });
  return { n, rows };
}

/* ---------- who is voting ---------- */
const mem = new Map(); // positive results only, 2 min: a new joiner must be able to vote straight away
async function memberOf(user) {
  if (user.role !== 'member') return null;
  const hit = mem.get(user.uid); if (hit && Date.now() - hit.t < 120000) return hit.v;
  const profile = (await rt().ref(`users/${user.uid}`).once('value')).val();
  if (!profile) return null;
  const q = await admin.firestore().collection('members').where('uid', '==', user.uid).limit(1).get();
  const member = q.docs.length ? q.docs[0].data() : null;
  if (!member || member.status !== 'active') return null;
  const v = { profile, member }; if (mem.size > 2000) mem.clear(); mem.set(user.uid, { t: Date.now(), v });
  return v;
}
const eligible = (p, member) => p.aud === 'public' || (!!member && (!p.position || A.livesIn(member, p.position, p.areaCode)));
const vkey = (p, user) => hmacHex(secrets.ID_PEPPER.value(), `pv:${p.pid}:${p.aud}`, p.aud === 'public' ? PL.normEmail(user.email) : user.uid).slice(0, 24);
const ballotRef = (p, user) => rt().ref(`pv/${p.pid}/${vkey(p, user)}`);

/* ---------- shapes ---------- */
function view(p, geo, idx, ph) {
  return {
    pid: p.pid, title: p.title, desc: p.desc || '', imgV: p.imgV || 0, kind: p.kind, aud: p.aud, position: p.position, posLabel: p.position ? A.POSITIONS[p.position].label : '', areaName: p.position ? A.areaName(geo, p.position, p.areaCode) : '',
    phase: ph, opens: p.opens, closes: p.closes, opts: p.opts.map(o => ({ id: o.id, label: o.label, aid: o.aid || '', photoV: o.aid && idx[o.aid] ? idx[o.aid].photoV || 0 : 0 }))
  };
}
const teaser = (p, geo) => ({ pid: p.pid, title: p.title, imgV: p.imgV || 0, posLabel: p.position ? A.POSITIONS[p.position].label : '', areaName: p.position ? A.areaName(geo, p.position, p.areaCode) : '' });

/** What a voter may see: numbers, or the reason there are none. Never called for someone without a ballot. */
async function reveal(ctx, p) {
  if (p.aud === 'public' ? ctx.flags.kill.resultsPublic : ctx.flags.kill.results) return { hidden: 'off' };
  if (PL.blackout(ctx.flags)) return { hidden: 'blackout' };
  return totals(p);
}

/* ---------- public (cached at the edge): public polls + teasers for member polls ---------- */
async function publicList(ctx) {
  if (ctx.flags.kill.polls || ctx.flags.lockdown) return { polls: [], teasers: [] };
  const [all, idx] = await Promise.all([allPolls(), aspIndex()]), geo = geoFor(ctx.flags), polls = [], teasers = [];
  for (const p of Object.values(all)) {
    if (PL.phase(p, ctx.flags) !== 'open') continue;
    if (p.aud === 'public') polls.push(view(p, geo, idx, 'open')); else teasers.push(teaser(p, geo));
  }
  return { polls: polls.slice(0, 12), teasers: teasers.slice(0, 12) };
}

/* ---------- signed-in: my polls (only those I may vote in, ward-scoped for MCA) ---------- */
async function list(ctx) {
  const { user, flags } = ctx; off(ctx);
  if (user.role !== 'member') return { polls: [], teasers: [], staff: true };
  const [all, idx, j] = await Promise.all([allPolls(), aspIndex(), memberOf(user)]), geo = geoFor(flags), cand = [], teasers = [];
  for (const p of Object.values(all)) {
    const ph = PL.phase(p, flags);
    if (!PL.VOTER_PHASES.includes(ph)) continue;
    if (p.aud === 'member' && !j) { if (ph === 'open') teasers.push(teaser(p, geo)); continue; }
    if (eligible(p, j && j.member) && !(p.aud === 'public' && !user.email)) cand.push([p, ph]);
  }
  const top = cand.slice(0, 40), recs = await Promise.all(top.map(([p]) => ballotRef(p, user).once('value').then(s => s.val())));
  const polls = [];
  for (let i = 0; i < top.length; i++) {
    const [p, ph] = top[i], rec = recs[i];
    if (ph !== 'open' && !rec) continue; // closed polls are shown only to people who took part
    polls.push({ ...view(p, geo, idx, ph), mine: rec ? rec.o : null, canChangeAt: rec ? rec.t + COOL : 0, res: rec ? await reveal(ctx, p) : null });
  }
  return { polls, teasers: teasers.slice(0, 12), member: !!j };
}

/* ---------- vote (and change of vote) + reveal in one call ---------- */
const tallyPaths = (pid, r, sign) => {
  const b = `pt/${pid}/o/${r.o}`, u = { [`ptn/${pid}/${r.o}`]: sign, [`${b}/n`]: sign, [`${b}/w/${r.w || 'ext'}`]: sign, [`${b}/s/${r.s || 'X'}`]: sign, [`${b}/d/${r.d}`]: sign };
  if (r.y) u[`${b}/y`] = sign;
  return u;
};
async function vote(ctx, body) {
  const { user, flags } = ctx;
  guard(flags, { feature: 'voting', mutating: true, role: user.role }); off(ctx);
  if (user.role !== 'member') throw E.forbidden('Staff accounts cannot vote in polls');
  const pid = checkPid(body.pid), opt = String(body.opt || '');
  const poll = (await allPolls())[pid];
  if (!poll) throw E.notFound('Poll not found');
  if (PL.phase(poll, flags) !== 'open') throw new AppError(409, 'POLL_CLOSED', 'This poll is not open for voting');
  if (!poll.opts.some(o => o.id === opt)) throw E.badRequest('Pick one of the options');
  await enforce(`pollip:${ctx.ip}`, 200, 3600);
  await enforce(`pollu:${user.uid}`, 40, 3600);
  const j = await memberOf(user);
  if (poll.aud === 'public') {
    if (!user.email) throw E.forbidden('Sign in with a Google account that has a verified email');
    await verifyTurnstile(body.turnstile, ctx.ip);
    await enforce(`pollpip:${pid}:${sha256(ctx.ip || '-').slice(0, 16)}`, 25, 86400); // shared mobile IPs exist: a cap, not a one-per-IP rule
  } else {
    if (!j) throw new AppError(403, 'JOIN_FIRST', 'Join the movement first: only members can vote in this poll');
    if (!eligible(poll, j.member)) throw E.forbidden('This poll is for members of ' + A.areaName(geoFor(flags), poll.position, poll.areaCode));
  }
  const m = j && j.member, now = Date.now(), vref = V.cleanRef(body.ref), vch = V.cleanCh(body.ch);
  const rec = { o: opt, t: now, w: m ? m.wardCode : '', s: m ? (m.sex === 'F' ? 'F' : 'M') : 'X', y: m && m.yob && new Date().getFullYear() - m.yob <= 35 ? 1 : 0, d: dayKey(now) };
  const ref = ballotRef(poll, user);
  let prev = null, why = null, cur0 = null;
  const r = await ref.transaction(cur => {
    prev = null; why = null; cur0 = cur;
    if (!cur) return rec;
    if (cur.o === opt) { why = 'same'; return; }
    if (now - cur.t < COOL) { why = 'wait'; return; }
    prev = cur; return { ...rec, c: (cur.c || 0) + 1 };
  });
  if (!r.committed) {
    const last = r.snapshot.val() || cur0 || {};
    if (why === 'same') throw E.conflict('That is already your vote', { canChangeAt: last.t + COOL });
    throw new AppError(409, 'VOTE_LOCKED', 'You can change your vote 3 days after your last vote', { canChangeAt: last.t + COOL });
  }
  const upd = {};
  for (const [p, n] of Object.entries(tallyPaths(pid, rec, 1))) upd[p] = inc(n);
  if (prev) for (const [p, n] of Object.entries(tallyPaths(pid, prev, -1))) upd[p] = inc(n);
  try { await rt().ref().update(upd); }
  catch (e) { await ref.set(prev || null).catch(() => { }); throw e; } // never leave a ballot that the counters do not know about
  totC.delete(pid);
  if (!prev && j && !flags.kill.points) await points.award(user.uid, 'poll_vote', j.profile).catch(e => logLine('WARNING', 'poll points failed', { msg: String(e.message).slice(0, 80) })); // same points whichever option is chosen
  if (!prev) engage.voted(pid, { ref: vref, ch: vch, voterUid: user.uid }).catch(() => { });
  return { ok: true, changed: !!prev, mine: opt, canChangeAt: now + COOL, res: await reveal(ctx, poll) };
}

/** Numbers appear only for someone who already has a ballot in this poll. */
async function results(ctx, body) {
  const { user } = ctx; off(ctx);
  if (user.role !== 'member') throw E.forbidden('Staff see results in the admin area');
  const poll = (await allPolls())[checkPid(body.pid)];
  if (!poll || !PL.VOTER_PHASES.includes(PL.phase(poll, ctx.flags))) throw E.notFound('Poll not found');
  if (poll.aud === 'public' && !user.email) return { locked: true };
  const rec = (await ballotRef(poll, user).once('value')).val();
  if (!rec) return { locked: true };
  return { mine: rec.o, canChangeAt: rec.t + COOL, res: await reveal(ctx, poll) };
}

/* ---------- staff: board, detail, save, status, delete, recount ---------- */
const staff = ctx => requireRole(ctx.user, STAFF);
const sorted = all => Object.values(all).sort((a, b) => (b.t || 0) - (a.t || 0)).slice(0, 100);
const boardC = {};
async function board(ctx, body) {
  staff(ctx); const screen = !!body.screen, role = ctx.user.role;
  const g = screen ? await engage.summary(false).catch(() => null) : null; // participation counts only, never preferences
  if (screen) { // the big screen is a publication: it obeys the blackout and the big-screen switch
    if (ctx.flags.kill.bigScreen && role !== 'root') return { hidden: 'off', g };
    if (PL.blackout(ctx.flags)) return { hidden: 'blackout', g };
  }
  const key = screen ? 's' : 'a', hit = boardC[key];
  if (hit && Date.now() - hit.t < 10000) return hit.v;
  const geo = geoFor(ctx.flags), idx = await aspIndex(), list = sorted(await allPolls(true)).filter(p => !screen || PL.phase(p, ctx.flags) === 'open' || p.status === 'closed');
  const rows = await Promise.all(list.map(async p => {
    const t = await totals(p);
    return { ...view(p, geo, idx, PL.phase(p, ctx.flags)), status: p.status, ver: p.ver, n: t.n, opts: t.rows.map(r => ({ ...r, photoV: idx[r.aid] ? idx[r.aid].photoV || 0 : 0 })), areaCode: p.areaCode };
  }));
  const v = { g, rows, flags: { isNomCampaign: !!ctx.flags.isNomCampaign, blackout: PL.blackout(ctx.flags), kill: { polls: ctx.flags.kill.polls, voting: ctx.flags.kill.voting, results: ctx.flags.kill.results, resultsPublic: ctx.flags.kill.resultsPublic } } };
  boardC[key] = { t: Date.now(), v };
  return v;
}
async function detail(ctx, body) {
  staff(ctx);
  const poll = (await allPolls(true))[checkPid(body.pid)]; if (!poll) throw E.notFound('Poll not found');
  const t = (await rt().ref(`pt/${poll.pid}/o`).once('value')).val() || {};
  return { pid: poll.pid, title: poll.title, opts: poll.opts.map(o => { const x = t[o.id] || {}; return { id: o.id, label: o.label, aid: o.aid || '', n: x.n || 0, w: x.w || {}, s: x.s || {}, y: x.y || 0, d: x.d || {} }; }) };
}

async function build(ctx, body, position, areaCode, opts, existing) {
  const geo = geoFor(ctx.flags), idx = await aspIndex();
  const r = PL.validatePoll({ ...body, position, areaCode, opts }, { geo });
  if (!r.ok) throw E.badRequest(r.errors[0].m);
  const v = r.value;
  for (const o of v.opts) if (o.aid) {
    const a = idx[o.aid]; // active aspirants only (aspIdx holds live profiles)
    if (!a) throw E.badRequest('A chosen aspirant is not active');
    if (v.position && (a.position !== v.position || a.areaCode !== v.areaCode)) throw E.badRequest('An aspirant belongs to a different race');
    o.label = a.name;
  }
  if (v.aud === 'public' && ctx.user.role !== 'root') throw E.forbidden('Only root creates public polls');
  const pid = existing ? existing.pid : crypto.randomBytes(8).toString('hex');
  const doc = { ...v, imgV: existing ? existing.imgV || 0 : 0, status: existing ? existing.status : 'draft', ver: (existing ? existing.ver : 0) + 1, t: existing ? existing.t : Date.now(), by: existing ? existing.by : ctx.user.uid };
  return { pid, doc };
}
/** Version-checked write. The Admin SDK first runs a transaction with null (nothing cached), and returning undefined there
 * aborts without ever reading the server: hand null back so it retries with the stored poll. */
async function writeIfVer(pid, ver, change) {
  const r = await rt().ref(`poll/${pid}`).transaction(cur => (cur === null ? null : cur.ver === +ver ? change(cur) : undefined));
  if (!r.committed) throw E.conflict('Someone else changed this poll. Reload and try again.');
  if (!r.snapshot.val()) throw E.notFound('Poll not found');
  return r.snapshot.val();
}
async function votesIn(pid) { return Object.values((await rt().ref(`ptn/${pid}`).once('value')).val() || {}).reduce((a, n) => a + Math.max(0, n), 0); }

async function save(ctx, body) {
  staff(ctx); guard(ctx.flags, { feature: 'polls', mutating: true, role: ctx.user.role });
  const all = await allPolls(true);
  if (!body.pid) { // create, or one poll per area for a whole position ("*")
    const geo = geoFor(ctx.flags), idx = await aspIndex(), made = [], skipped = [];
    const areas = body.areaCode === '*' && body.position ? A.areas(geo, String(body.position)) : null;
    if (body.areaCode === '*' && !areas) throw E.badRequest('Choose a position for an all-areas poll');
    for (const ar of areas || [{ code: body.areaCode, name: '' }]) {
      const opts = areas ? Object.values(idx).filter(a => a.position === body.position && a.areaCode === ar.code).slice(0, PL.L.maxOpts).map(a => ({ aid: a.aid })) : body.opts;
      if (areas && opts.length < 2) { skipped.push(ar.name); continue; }
      const { pid, doc } = await build(ctx, body, body.position, ar.code, opts, null);
      await rt().ref(`poll/${pid}`).set(doc); made.push(pid);
    }
    if (!made.length) throw E.badRequest('No area has two or more active aspirants yet');
    pollsC = null; await audit(ctx, 'polls.create', made[0], { n: made.length, aud: body.aud === 'public' ? 'public' : 'member' });
    return { ok: true, created: made, skipped };
  }
  const pid = checkPid(body.pid), ex = all[pid]; if (!ex) throw E.notFound('Poll not found');
  if (ex.aud === 'public') requireRole(ctx.user, ['root']);
  if (ex.status === 'paused') requireRole(ctx.user, ['root']);
  const { doc } = await build(ctx, body, body.position, body.areaCode, body.opts, ex);
  if (await votesIn(pid)) { // once people have voted, the question's shape is frozen: only title, dates and status can move
    const sig = d => JSON.stringify([d.kind, d.aud, d.position, d.areaCode, d.opts.map(o => [o.id, o.label, o.aid || ''])]);
    if (sig(doc) !== sig(ex)) throw E.conflict('Voting has started: candidates, race and audience can no longer change');
  }
  await writeIfVer(pid, body.ver, () => doc);
  pollsC = null; delete boardC.a; delete boardC.s;
  await audit(ctx, 'polls.update', pid, { ver: doc.ver });
  return { ok: true, pid, ver: doc.ver };
}

async function status(ctx, body) {
  staff(ctx); guard(ctx.flags, { feature: 'polls', mutating: true, role: ctx.user.role });
  const pid = checkPid(body.pid), s = String(body.status || ''), p = (await allPolls(true))[pid];
  if (!p) throw E.notFound('Poll not found');
  if (!PL.STATUSES.includes(s)) throw E.badRequest('Unknown status');
  if ((s === 'paused' || p.status === 'paused' || p.aud === 'public') && ctx.user.role !== 'root') throw E.forbidden('Only root can pause, resume or run public polls');
  if (s === 'draft' && await votesIn(pid)) throw E.conflict('A poll with votes cannot go back to draft: close it instead');
  const saved = await writeIfVer(pid, body.ver, cur => ({ ...cur, status: s, ver: cur.ver + 1 }));
  pollsC = null; delete boardC.a; delete boardC.s;
  await audit(ctx, 'polls.status', pid, { from: p.status, to: s });
  return { ok: true, ver: saved.ver };
}

async function remove(ctx, body) { // root only, fresh sign-in, title typed; a live poll must be closed or paused first
  requireRole(ctx.user, ['root']); requireRecentAuth(ctx.user, 300);
  const pid = checkPid(body.pid), p = (await allPolls(true))[pid]; if (!p) throw E.notFound('Poll not found');
  if (String(body.confirm || '').trim() !== p.title) throw E.badRequest('Type the poll title to confirm');
  if (PL.phase(p, ctx.flags) === 'open') throw E.conflict('Close or pause the poll first');
  await rt().ref().update({ [`poll/${pid}`]: null, [`pv/${pid}`]: null, [`pt/${pid}`]: null, [`ptn/${pid}`]: null });
  pollsC = null; totC.delete(pid); delete boardC.a; delete boardC.s;
  await rt().ref().update({ [`eng/${pid}`]: null, [`eu/${pid}`]: null });
  await admin.firestore().collection('pollImages').doc(pid).delete().catch(() => { });
  await audit(ctx, 'polls.delete', pid, { votes: 'removed' });
  return { ok: true };
}

/** Rebuild counters from the ballots (repair tool). Only when nobody can be voting. */
async function recount(ctx, body) {
  requireRole(ctx.user, ['root']);
  const pid = checkPid(body.pid), p = (await allPolls(true))[pid]; if (!p) throw E.notFound('Poll not found');
  if (PL.phase(p, ctx.flags) === 'open') throw E.conflict('Pause or close the poll before recounting');
  const snap = await rt().ref(`pv/${pid}`).once('value'), pt = {}, ptn = {};
  const bump = (o, path) => { let n = o; path.forEach((k, i) => { if (i === path.length - 1) n[k] = (n[k] || 0) + 1; else n = n[k] = n[k] || {}; }); };
  snap.forEach(c => {
    const r = c.val(); if (!p.opts.some(o => o.id === r.o)) return;
    ptn[r.o] = (ptn[r.o] || 0) + 1;
    bump(pt, [r.o, 'n']); bump(pt, [r.o, 'w', r.w || 'ext']); bump(pt, [r.o, 's', r.s || 'X']); bump(pt, [r.o, 'd', r.d]); if (r.y) bump(pt, [r.o, 'y']);
  });
  await rt().ref().update({ [`ptn/${pid}`]: ptn, [`pt/${pid}/o`]: pt });
  totC.delete(pid); delete boardC.a; delete boardC.s;
  await audit(ctx, 'polls.recount', pid, { ballots: Object.values(ptn).reduce((a, n) => a + n, 0) });
  return { ok: true, n: Object.values(ptn).reduce((a, n) => a + n, 0) };
}

module.exports = { _x: { allPolls, aspIndex, geoFor, view, teaser, totals, memberOf, eligible, ballotRef, reveal, off, checkPid, staff, writeIfVer, invalidate: () => { pollsC = null; delete boardC.a; delete boardC.s; }, rt }, publicList, list, vote, results, board, detail, save, status, remove, recount };

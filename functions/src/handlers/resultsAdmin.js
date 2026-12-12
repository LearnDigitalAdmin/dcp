'use strict';
/* Results control room. Root controls SAFETY (freeze, exclude/restore, hold, open/close/seal, verify, partners).
 * Nobody, root included, has any route that edits a sealed number. */
const admin = require('firebase-admin');
const crypto = require('crypto');
const { E } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { requireRole, requireRecentAuth } = require('../lib/auth');
const { guard } = require('../lib/flags');
const { sha256 } = require('../lib/crypto');
const R = require('../shared/results');
const C = require('../lib/results');
const S = require('../lib/rstore');
const { fs, rt, KEY } = S;

const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const why = b => { const w = clean(b.why, 200); if (w.length < 5) throw E.badRequest('Give a reason (5+ characters)'); return w; };
const ekOf = email => sha256(String(email).trim().toLowerCase()).slice(0, 20);
const rootOnly = (ctx, reauth = true) => { requireRole(ctx.user, ['root']); if (reauth) requireRecentAuth(ctx.user, 600); };

/* ---------------- election lifecycle: draft -> open -> closed -> sealed (forward only) ---------------- */
function cleanRaces(type, party, input) {
  const keys = Object.keys(input || {}); if (!keys.length || keys.length > 40) throw E.badRequest('Add 1 to 40 races');
  const out = {};
  for (const r of keys) {
    const x = input[r]; if (!C.ID.r.test(r) || !x) throw E.badRequest(`Bad race id "${r}" (a-z, 0-9, 2-12 chars)`);
    const lv = x.lv, cd = String(x.cd || '');
    const okCd = lv === 'w' ? C.WARD[cd] : lv === 'c' ? C.CONST[cd] : lv === 'k' ? /^\d{3}$/.test(cd) : lv === 'n' ? cd === 'KE' : false;
    if (!okCd) throw E.badRequest(`Race ${r}: bad level/code`);
    const cands = (Array.isArray(x.cands) ? x.cands : []).map((c, i) => ({ id: 'c' + (i + 1), n: clean(c.n, 60), p: clean(c.p, 20), o: !!c.o }));
    if (!cands.length || cands.length > 30 || cands.some(c => c.n.length < 2) || new Set(cands.map(c => c.n.toLowerCase())).size !== cands.length) throw E.badRequest(`Race ${r}: 1-30 distinct candidate names`);
    if (type === 'primary') { for (const c of cands) { c.o = true; c.p = party; } }                 // primaries: own party aspirants only
    else { if (cands.some(c => !c.p)) throw E.badRequest(`Race ${r}: each candidate needs a party`); if (!cands.some(c => c.o)) throw E.badRequest(`Race ${r}: mark at least one candidate as ours`); }
    out[r] = { pos: clean(x.pos, 80) || r, lv, cd, cands };
  }
  return out;
}
/** Open a draft election: lock the roster, start the hash chain, publish meta + totals to RTDB. Shared with the demo engine. */
async function openCore(e, el) {
  const ref = fs().collection('elections').doc(e), chainRef = fs().collection('chain').doc(e);
    const N = { w: {}, c: {}, k: {}, n: {} }, add = (o, k, reg, ns) => { const x = o[k] || (o[k] = { n: 0, reg: 0 }); x.n += ns; x.reg += reg; };
    for (const c of el.consts) {
      const rows = await S.getRoster(e, c); if (!rows || !Object.keys(rows).length) throw E.badRequest(`Load the polling station roster for constituency ${c} first`);
      for (const row of Object.values(rows)) { const ns = row.ns || 1; add(N.w, row.w, row.reg, ns); add(N.c, c, row.reg, ns); add(N.k, C.CONST[c], row.reg, ns); add(N.n, 'KE', row.reg, ns); }
    }
    for (const [r, rc] of Object.entries(el.races)) { const has = rc.lv === 'w' ? N.w[rc.cd] : rc.lv === 'c' ? N.c[rc.cd] : rc.lv === 'k' ? N.k[rc.cd] : N.n.KE; if (!has || !has.n) throw E.badRequest(`Race ${r} has no stations on the roster`); }
    await fs().runTransaction(async tx => { if ((await tx.get(chainRef)).exists) throw E.conflict('Chain already exists'); tx.create(chainRef, { seq: 0, hash: C.genesis(e), st: 'open' }); tx.update(ref, { state: 'open', openedAt: admin.firestore.FieldValue.serverTimestamp() }); });
    const meta = { ty: el.type, name: el.name, party: el.party, st: 'open', rq: el.requirePhoto ? 1 : 0, races: Object.fromEntries(Object.entries(el.races).map(([r, x]) => [r, { pos: x.pos, lv: x.lv, cd: x.cd, c: x.cands }])) };
    await rt().ref().update({ [`res/${e}/meta`]: meta, [`res/${e}/N`]: N, [`public/res/el/${e}`]: { n: el.name, ty: el.type, st: 'open' } });
  S.bust('el:' + e); S.bust('meta:' + e);
}
/** close (open -> closed) or seal (closed -> sealed): one chained control entry. Shared with the demo engine. */
async function advance(e, act, uid, why) {
  await advanceCore(e, act, uid, why);
  try { if ((await S.getElection(e, { fresh: true })).type === 'primary') await require('../lib/winners').compute(e); } catch (x) { /* winners are recomputable; never block close/seal */ }
}
async function advanceCore(e, act, uid, why) {
  const ref = fs().collection('elections').doc(e), chainRef = fs().collection('chain').doc(e), key = KEY();
    const want = act === 'close' ? 'closed' : 'sealed', from = act === 'close' ? 'open' : 'closed';
    const en = await fs().runTransaction(async tx => {
      const hd = await tx.get(chainRef); if (!hd.exists || hd.data().st !== from) throw E.conflict(`Election must be ${from} to ${act}`);
      const en = S.append(tx, key, e, hd, { k: 'x', ev: act, e, why: clean(why, 200), by: C.pseud(key, uid) });
      tx.update(chainRef, { st: want }); tx.update(ref, { state: want }); return en;
    });
    await rt().ref().update({ [`res/${e}/meta/st`]: want, [`public/res/el/${e}/st`]: want, ...(act === 'seal' ? { [`res/${e}/sealed`]: { seq: en.seq, h: en.hash, t: en.c.t } } : {}) });
    await S.pushHead(e, en);
  S.bust('el:' + e); S.bust('meta:' + e);
}
const pad = (e, c) => `${e}_${c}`;
async function election(ctx, body) {
  const { user } = ctx; requireRole(user, ['root', 'special']);
  const act = String(body.action || 'get');
  if (act === 'list') { const s = await fs().collection('elections').orderBy('at', 'desc').limit(20).get(); return { rows: s.docs.map(d => { const x = d.data(); return { e: x.id, name: x.name, type: x.type, state: x.state, consts: x.consts }; }) }; }
  if (act === 'get') { const el = await S.getElection(String(body.e || ''), { fresh: true }); const h = (await fs().collection('chain').doc(el.id).get()).data() || null; return { election: el, chain: h && { seq: h.seq, hash: h.hash, st: h.st } }; }
  rootOnly(ctx); guard(ctx.flags, { feature: null, mutating: true, role: 'root' });
  const e = String(body.e || ''); if (!C.ID.e.test(e)) throw E.badRequest('Election id: starts with p (primary) or g (general), e.g. p27ke');
  const ref = fs().collection('elections').doc(e);
  if (act === 'create' || act === 'update') {
    const type = body.type === 'general' ? 'general' : 'primary';
    if ((type === 'primary') !== (e[0] === 'p')) throw E.badRequest('Primary ids start with p, general ids start with g');
    const party = clean(body.party, 20) || 'DCP', consts = [...new Set((Array.isArray(body.consts) ? body.consts : []).map(String))];
    if (!consts.length || consts.some(c => !C.CONST[c])) throw E.badRequest('Pick the constituencies covered');
    const doc = { id: e, type, name: clean(body.name, 80) || e, party, requirePhoto: body.requirePhoto !== false, consts, races: cleanRaces(type, party, body.races), state: 'draft' };
    if (act === 'create') await ref.create({ ...doc, by: user.uid, at: admin.firestore.FieldValue.serverTimestamp() });
    else { const cur = await S.getElection(e, { fresh: true }); if (cur.state !== 'draft') throw E.conflict('Only a draft election can be edited'); if (cur.type !== type) throw E.conflict('Type cannot change'); await ref.update(doc); }
    S.bust('el:' + e); await audit(ctx, 'results.election.' + act, e, { type }); return { ok: true };
  }
  const el = await S.getElection(e, { fresh: true });
  if (act === 'open') {
    if (el.state !== 'draft') throw E.conflict('Already opened');
    if (el.wiz && !(await require('../lib/setupval').passed(e))) {
      const why = String(body.why || '').trim();
      if (body.override !== true || why.length < 8) throw E.conflict('Validate the setup first (confirm, wait, then re-enter the numbers blind). Root can override with a written reason.');
      await audit(ctx, 'results.setup.override', e, { why: why.slice(0, 200) });
    }
    await openCore(e, el);
  } else if (act === 'close' || act === 'seal') {
    await advance(e, act, user.uid, body.why);
  } else throw E.badRequest('Unknown action');
  S.bust('el:' + e); S.bust('meta:' + e); await audit(ctx, 'results.election.' + act, e, null); return { ok: true, state: act === 'open' ? 'open' : act === 'close' ? 'closed' : 'sealed' };
}

/* ---------------- polling station roster per constituency (draft only) ---------------- */
async function roster(ctx, body) {
  const { user } = ctx; requireRole(user, ['root', 'special']);
  const e = String(body.e || ''), c = String(body.c || ''), el = await S.getElection(e, { fresh: true });
  if (!C.CONST[c]) throw E.badRequest('Unknown constituency');
  if (body.action !== 'set') { const rows = await S.getRoster(e, c); return { rows: rows || {} }; }
  guard(ctx.flags, { feature: null, mutating: true, role: user.role });
  if (el.state !== 'draft') throw E.conflict('Roster is locked once the election is open');
  const rows = {}, list = Array.isArray(body.rows) ? body.rows : []; if (!list.length || list.length > 800) throw E.badRequest('Send 1 to 800 stations');
  for (const x of list) {
    const st = String(x.st || '').trim(), w = String(x.w || '').trim(), reg = Number(x.reg);
    if (!C.ID.st.test(st) || rows[st]) throw E.badRequest(`Bad or duplicate station id "${st}"`);
    if (!(C.CONST_WARDS[c] || []).includes(w)) throw E.badRequest(`Station ${st}: ward ${w} is not in constituency ${c}`);
    if (!Number.isInteger(reg) || reg < 1 || reg > 100000) throw E.badRequest(`Station ${st}: bad registered count`);
    const ns = x.ns == null || x.ns === '' ? null : Number(x.ns); if (ns != null && (!Number.isInteger(ns) || ns < 1 || ns > 40)) throw E.badRequest(`Centre ${st}: streams must be 1 to 40`);
    rows[st] = { n: clean(x.n, 70) || st, w, reg, ...(ns ? { ns } : {}) };
  }
  await fs().collection('rosters').doc(pad(e, c)).set({ rows, by: user.uid, at: admin.firestore.FieldValue.serverTimestamp() });
  S.bust(`ro:${e}:${c}`);
  const sum = {}; for (const r of Object.values(rows)) { const s = sum[r.w] || (sum[r.w] = { n: 0, reg: 0 }); s.n++; s.reg += r.reg; }
  await audit(ctx, 'results.roster', pad(e, c), { n: list.length });
  return { ok: true, stations: list.length, wards: sum };
}

/* ---------------- assign stations / scopes to agents ---------------- */
function cleanAssign(b) {
  const stn = {}, scp = [];
  for (const x of Array.isArray(b.stations) ? b.stations : []) { if (!C.CONST[String(x.c)] || !C.ID.st.test(String(x.st))) throw E.badRequest('Bad station assignment'); stn[x.st] = String(x.c); }
  for (const x of Array.isArray(b.scopes) ? b.scopes : []) { const u = C.normUnit({ k: 't', lv: x.lv, cd: x.cd }); if (!u || (u.lv === 'w' ? !C.WARD[u.cd] : u.lv === 'c' ? !C.CONST[u.cd] : false)) throw E.badRequest('Bad tally scope'); scp.push(`${u.lv}:${u.cd}`); }
  if (Object.keys(stn).length > 5 || scp.length > 12) throw E.badRequest('Too many assignments');
  return { stn, scp };
}
/** Root can cap how many agents may be posted to one centre (e.g. the number of streams, once known). */
async function checkCaps(ek, stn) {
  const all = (await rt().ref('adm/agents').once('value')).val() || {}, cfg = (await rt().ref('adm/cfg/maxAgents').once('value')).val() || {};
  for (const st of Object.keys(stn)) {
    const cap = cfg[st]; if (!cap) continue;
    const n = Object.entries(all).filter(([k, a]) => k !== ek && a.role === 'pagent' && a.st !== 'frozen' && a.stn && a.stn[st]).length;
    if (n >= cap) throw E.conflict(`Centre ${st} already has its maximum of ${cap} agents`);
  }
}
async function limits(ctx, body) {
  rootOnly(ctx); const upd = {};
  if (body.maxStreams != null) { const n = Number(body.maxStreams); if (!Number.isInteger(n) || n < 1 || n > 20) throw E.badRequest('Streams per agent: 1 to 20'); upd['adm/cfg/maxStreams'] = n; }
  if (body.st != null) { const st = String(body.st); if (!C.ID.st.test(st)) throw E.badRequest('Bad centre id'); const n = body.maxAgents == null || body.maxAgents === '' ? null : Number(body.maxAgents); if (n != null && (!Number.isInteger(n) || n < 1 || n > 50)) throw E.badRequest('Max agents: 1 to 50 (blank = no limit)'); upd[`adm/cfg/maxAgents/${st}`] = n; }
  if (!Object.keys(upd).length) throw E.badRequest('Nothing to set');
  await rt().ref().update(upd); await audit(ctx, 'results.limits', null, upd); return { ok: true };
}
/** Staff can free a stream claim (lost phone, wrong stream) while nothing is sealed for it. */
async function claimAdmin(ctx, body) {
  requireRole(ctx.user, ['root', 'special']); const e = String(body.e || ''), st = String(body.st || ''), sn = C.normSn(body.sn); if (!sn || !C.ID.st.test(st)) throw E.badRequest('Bad request');
  await S.getElection(e); const ok = await S.releaseClaim(e, st, sn, null); await audit(ctx, 'results.claim.release', `${e}/${st}/${sn}`, null); return { ok: true, released: ok };
}

async function setAgentRec(email, name, role, extra) {
  const ek = ekOf(email); await rt().ref(`adm/agents/${ek}`).update({ em: email, nm: name || '', role, ...extra }); return ek;
}
async function assign(ctx, body) {
  const { user } = ctx; requireRole(user, ['root', 'special']); guard(ctx.flags, { feature: null, mutating: true, role: user.role });
  const email = String(body.email || '').trim().toLowerCase(), ek = ekOf(email), rec = (await rt().ref(`adm/agents/${ek}`).once('value')).val();
  if (!rec) throw E.notFound('No party agent or tally officer with that email (add them in Team first)');
  const { stn, scp } = cleanAssign(body);
  if (rec.role === 'pagent') await checkCaps(ek, stn);
  await rt().ref(`adm/agents/${ek}`).update({ stn: rec.role === 'pagent' ? stn : null, scp: rec.role === 'tally' ? scp : null });
  await fs().collection('invites').doc(sha256(email)).update({ stn, scp }).catch(() => { });
  await audit(ctx, 'results.assign', ek, { n: Object.keys(stn).length + scp.length }); return { ok: true };
}

/* ---------------- root: freeze agents, exclude/restore/reopen/hold units ---------------- */
async function ctl(ctx, body) {
  rootOnly(ctx); const ev = String(body.action || ''), e = String(body.e || ''), r = String(body.r || ''), u = C.normUnit(body.u);
  if (!u || !C.ID.r.test(r)) throw E.badRequest('Bad request'); await S.getElection(e);
  const out = await S.applyEvent({ e, r, uk: C.unitKey(u), ev, why: why(body), by: C.pseud(KEY(), ctx.user.uid) });
  await audit(ctx, 'results.' + ev, `${e}/${r}/${C.unitKey(u)}`, { seq: out.seq }); return { ok: true, ...out };
}
async function agent(ctx, body) {
  rootOnly(ctx); const email = String(body.email || '').trim().toLowerCase(), act = body.action, w = why(body), ek = ekOf(email);
  if (!['freeze', 'unfreeze'].includes(act)) throw E.badRequest('Unknown action');
  const rec = (await rt().ref(`adm/agents/${ek}`).once('value')).val(); if (!rec) throw E.notFound('Agent not found');
  await rt().ref(`adm/agents/${ek}`).update({ st: act === 'freeze' ? 'frozen' : 'active' });
  await fs().collection('invites').doc(sha256(email)).update({ frozen: act === 'freeze' }).catch(() => { });
  if (act === 'freeze' && rec.uid) await admin.auth().revokeRefreshTokens(rec.uid);   // signed out everywhere; next call is refused anyway
  if (act === 'freeze') { const l = (await rt().ref('public/res/el').once('value')).val() || {}; for (const e of Object.keys(l)) { const cl = (await rt().ref(`res/${e}/cl`).once('value')).val() || {}; for (const [st, m] of Object.entries(cl)) for (const [sn, o] of Object.entries(m)) if (o === ek) await S.releaseClaim(e, st, sn, ek).catch(() => { }); } }   // free streams with no sealed results so another agent can cover them
  let done = 0, more = false;
  const wantDeduct = act === 'freeze' && body.deduct === true, wantRestore = act === 'unfreeze' && body.restore === true;
  if ((wantDeduct || wantRestore) && rec.uid) {
    const ps = C.pseud(KEY(), rec.uid), tag = `freeze:${ek}`, list = await fs().collection('slots').where('by', '==', ps).get();
    for (const d of list.docs) {
      const s = d.data(), openEl = (await rt().ref(`public/res/el/${s.e}/st`).once('value')).val();
      if (!['open', 'closed'].includes(openEl)) continue;
      if (wantDeduct && s.state === 'sealed') { if (done >= 60) { more = true; break; } await S.applyEvent({ e: s.e, r: s.r, uk: s.uk, ev: 'exclude', why: tag, by: C.pseud(KEY(), ctx.user.uid) }); done++; }
      if (wantRestore && s.state === 'excluded' && s.exWhy === tag) { if (done >= 60) { more = true; break; } await S.applyEvent({ e: s.e, r: s.r, uk: s.uk, ev: 'restore', why: 'unfreeze', by: C.pseud(KEY(), ctx.user.uid) }); done++; }
    }
  }
  await audit(ctx, 'results.agent.' + act, ek, { why: w, done, deduct: wantDeduct, restore: wantRestore }); return { ok: true, adjusted: done, more };
}

/* ---------------- integrity: re-walk the chain, rebuild roll-ups from it, report/repair drift ---------------- */
async function verify(ctx, body) {
  rootOnly(ctx); const e = String(body.e || ''); await S.getElection(e);
  const D = admin.firestore.FieldPath.documentId(), entries = []; let last = C.ledgerId(e, 0);
  for (;;) { const s = await fs().collection('ledger').where(D, '>', last).where(D, '<=', C.ledgerId(e, 99999999)).orderBy(D).limit(500).get(); s.docs.forEach(d => entries.push(d.data())); if (s.size < 500) break; last = s.docs[s.size - 1].id; }
  const chain = C.verifyChain(e, entries, KEY()), head = (await fs().collection('chain').doc(e).get()).data() || {};
  const headOk = chain.ok && head.seq === chain.seq && head.hash === chain.hash;
  const want = C.rebuild(entries), have = {};
  for (const sub of ['d', 'u', 'fl']) Object.assign(have, C.flatten(`res/${e}/${sub}`, (await rt().ref(`res/${e}/${sub}`).once('value')).val()));
  const bad = C.compare(want, have); let repaired = false;
  if (body.repair === true && chain.ok && headOk && bad.length) {
    const upd = {}; for (const b of bad) upd[b.path] = b.want; const keys = Object.keys(upd);
    for (let i = 0; i < keys.length; i += 400) await rt().ref().update(Object.fromEntries(keys.slice(i, i + 400).map(k => [k, upd[k]])));
    repaired = true;
  }
  await audit(ctx, 'results.verify', e, { ok: chain.ok && headOk, drift: bad.length, repaired });
  return { entries: entries.length, chain: { ok: chain.ok, headOk, bad: chain.bad || null, why: chain.why || null, seq: chain.seq, hash: chain.hash }, drift: bad.length, sample: bad.slice(0, 15), repaired };
}

/* ---------------- partner keys for read-only consumers ---------------- */
async function partner(ctx, body) {
  rootOnly(ctx); const act = String(body.action || 'list');
  if (act === 'list') return { rows: Object.entries((await rt().ref('adm/partners').once('value')).val() || {}).map(([id, p]) => ({ id, name: p.name, st: p.st, t: p.t })) };
  if (act === 'create') {
    const name = clean(body.name, 60); if (name.length < 2) throw E.badRequest('Name the partner');
    const id = crypto.randomBytes(4).toString('hex'), key = 'dcpk_' + crypto.randomBytes(24).toString('base64url'), hk = sha256(key), t = Date.now();
    await rt().ref().update({ [`pk/${hk}`]: { id, name, st: 'active' }, [`adm/partners/${id}`]: { name, st: 'active', t, hk } });
    await audit(ctx, 'results.partner.create', id, { name }); return { id, key, note: 'Shown once. Send as header X-Partner-Key.' };
  }
  if (act === 'revoke') {
    const id = String(body.id || ''), p = (await rt().ref(`adm/partners/${id}`).once('value')).val(); if (!p) throw E.notFound();
    await rt().ref().update({ [`pk/${p.hk}/st`]: 'revoked', [`adm/partners/${id}/st`]: 'revoked' }); S.bust('pk:');
    await audit(ctx, 'results.partner.revoke', id, null); return { ok: true };
  }
  throw E.badRequest('Unknown action');
}

module.exports = { openCore, advance, cleanRaces, limits, claimAdmin, checkCaps, election, roster, assign, ctl, agent, verify, partner, setAgentRec, ekOf, cleanAssign };

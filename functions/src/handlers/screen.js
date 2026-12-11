'use strict';
/* Big-screen (TV) links. Root mints a link; a TV opens it; ONE device at a time may show it. Root can kick the current
 * device, switch the link off for good (revoke) or rotate it (revoke + a fresh link) at any moment.
 * Security model:
 *   - token = 24 random bytes (192 bits). Only its SHA-256 is stored (adm/screens/{hash}); the token itself exists only in the link.
 *   - the token travels in the URL #fragment (never sent to a server or logged) and in POST bodies, never in a query string.
 *   - every poll re-reads the record, so revoke / kick / expiry take effect on the very next poll (a few seconds).
 *   - a screen can only READ the live results payload; it cannot call any other route. Failed guesses are rate limited per IP.
 *   - the single-session lock is a heartbeat: a second device is refused while the first one polled in the last 45 s. */
const crypto = require('crypto');
const { E, AppError } = require('../lib/errors');
const { requireRole } = require('../lib/auth');
const { guard } = require('../lib/flags');
const { enforce, hit } = require('../lib/ratelimit');
const { sha256 } = require('../lib/crypto');
const { audit } = require('../lib/audit');
const C = require('../lib/results');
const S = require('../lib/rstore');
const Res = require('./results');
const geo = require('../shared/geo-nakuru');
const { rt } = S;

const SEEN_MS = 45000, BEAT_MS = 20000, MAX_ACTIVE = 10;
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/, SID_RE = /^[A-Za-z0-9]{8,40}$/, ID_RE = /^[a-f0-9]{12}$/;
const CN = {}; for (const [, , cons] of geo.counties) for (const c of cons) CN[c[0]] = c[1];
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const refOf = h => rt().ref(`adm/screens/${h}`);
const view = (h, x, now) => ({ id: h.slice(0, 12), nm: x.nm, e: x.e || null, r: x.r || null, st: x.st === 'active' && x.exp && x.exp < now ? 'expired' : x.st, exp: x.exp, inUse: !!(x.sid && now - (x.seen || 0) < SEEN_MS), seen: x.seen || null, at: x.at });
async function find(id) { if (!ID_RE.test(String(id || ''))) throw E.badRequest('Bad screen id'); const all = (await rt().ref('adm/screens').once('value')).val() || {}, h = Object.keys(all).find(k => k.startsWith(id)); if (!h) throw E.notFound('Screen link not found'); return [h, all[h]]; }

async function create(ctx, body, from) {
  const all = (await rt().ref('adm/screens').once('value')).val() || {}, now = Date.now();
  if (Object.values(all).filter(x => x.st === 'active' && (!x.exp || x.exp > now)).length >= MAX_ACTIVE) throw E.conflict(`Already ${MAX_ACTIVE} active links: revoke some first`);
  const e = body.e ? String(body.e) : '', r = body.r ? String(body.r) : '';
  if (e && !C.ID.e.test(e)) throw E.badRequest('Bad election id'); if (r && !C.ID.r.test(r)) throw E.badRequest('Bad race id');
  const token = crypto.randomBytes(24).toString('base64url'), h = sha256(token), hours = Math.min(168, Math.max(1, Math.round(Number(body.hours) || (from && from.hours) || 24)));
  await refOf(h).set({ nm: clean(body.nm, 40) || 'Big screen', e: e || null, r: r || null, st: 'active', exp: now + hours * 3600000, at: now, by: ctx.user.uid });
  await audit(ctx, 'screen.create', h.slice(0, 12), { e: e || null }); return { ok: true, id: h.slice(0, 12), token, hours };
}
async function admin(ctx, body) {
  requireRole(ctx.user, ['root']); guard(ctx.flags, { feature: null, mutating: true, role: 'root' });
  const act = String(body.action || 'list'), now = Date.now();
  if (act === 'list') { const all = (await rt().ref('adm/screens').once('value')).val() || {}; return { rows: Object.entries(all).map(([h, x]) => view(h, x, now)).sort((a, b) => b.at - a.at) }; }
  if (act === 'create') return create(ctx, body);
  if (act === 'purge') { const all = (await rt().ref('adm/screens').once('value')).val() || {}, upd = {}; for (const [k, v] of Object.entries(all)) if (v.st !== 'active' || (v.exp && v.exp < now)) upd[`adm/screens/${k}`] = null; await rt().ref().update(upd); return { ok: true, removed: Object.keys(upd).length }; }
  const [h, x] = await find(body.id);
  if (act === 'revoke') { await refOf(h).update({ st: 'revoked', sid: null, rv: now }); await audit(ctx, 'screen.revoke', h.slice(0, 12), null); return { ok: true }; }
  if (act === 'kick') { await refOf(h).update({ sid: null, seen: null }); return { ok: true }; }
  if (act === 'set') {
    const upd = {}; if (body.e !== undefined) { const e = String(body.e || ''); if (e && !C.ID.e.test(e)) throw E.badRequest('Bad election id'); upd.e = e || null; }
    if (body.r !== undefined) { const r = String(body.r || ''); if (r && !C.ID.r.test(r)) throw E.badRequest('Bad race id'); upd.r = r || null; }
    if (body.nm !== undefined) upd.nm = clean(body.nm, 40) || x.nm; if (!Object.keys(upd).length) throw E.badRequest('Nothing to change'); await refOf(h).update(upd); return { ok: true };
  }
  if (act === 'rotate') { await refOf(h).update({ st: 'revoked', sid: null, rv: now }); return create(ctx, { nm: x.nm, e: x.e, r: x.r }, { hours: Math.max(1, Math.round(((x.exp || now + 86400000) - (x.at || now)) / 3600000)) }); }
  throw E.badRequest('Unknown action');
}

/* ---------- the TV side: no account, no cookies; the link is the credential ---------- */
async function poll(ctx, body) {
  if (ctx.flags.lockdown) throw E.locked();
  const k = String(body.k || ''), sid = String(body.s || '');
  if (!TOKEN_RE.test(k) || !SID_RE.test(sid)) { await hit(`scrbad:${ctx.ip}`, 30, 300); throw new AppError(403, 'BAD_LINK', 'This link is not valid.'); }
  await enforce(`scr:${ctx.ip}`, 90, 60);                                            // a TV polls ~12 times a minute; 90 leaves room for retries
  const h = sha256(k), rec = (await refOf(h).once('value')).val(), now = Date.now();
  if (!rec) { if (!(await hit(`scrbad:${ctx.ip}`, 30, 300))) throw E.tooMany(); throw new AppError(403, 'BAD_LINK', 'This link is not valid.'); }
  if (rec.st !== 'active') throw new AppError(403, 'REVOKED', 'This link has been switched off. Ask HQ for a new one.');
  if (rec.exp && rec.exp < now) throw new AppError(403, 'EXPIRED', 'This link has expired. Ask HQ for a new one.');
  if (rec.sid !== sid) {                                                              // one device at a time
    if (rec.sid && now - (rec.seen || 0) < SEEN_MS) throw new AppError(409, 'IN_USE', 'Another screen is already showing this link.');
    const tx = await rt().ref(`adm/screens/${h}/sid`).transaction(cur => (cur == null || cur === rec.sid ? sid : undefined));
    if (!tx.committed) throw new AppError(409, 'IN_USE', 'Another screen is already showing this link.');
    await refOf(h).update({ seen: now });
  } else if (now - (rec.seen || 0) > BEAT_MS) await refOf(h).update({ seen: now });  // heartbeat, at most every 20 s
  // what to show
  let e = rec.e;
  if (!e) { const l = (await S.memo('scr:el', 5000, async () => (await rt().ref('public/res/el').once('value')).val() || {})); const ids = Object.keys(l); e = ids.find(i => l[i].st === 'open' && !l[i].dm) || ids.find(i => l[i].st === 'open') || ids[0]; }
  if (!e || !C.ID.e.test(e)) return { ok: true, empty: true, nm: rec.nm };
  const m = await Res.metaOf(e), races = Object.entries(m.races).map(([r, x]) => ({ r, pos: x.pos })), want = rec.r || String(body.r || ''), r = races.find(x => x.r === want) ? want : races[0].r;
  const head = (await rt().ref(`res/${e}/head`).once('value')).val() || { seq: 0 };
  if (body.seq === head.seq && body.r === r && body.e === e && body.st === m.st) return { ok: true, same: true };
  const live = await Res.buildLive(e, r), names = { w: C.WARD_NAME, c: CN };
  return { ok: true, nm: rec.nm, e, r, races, pinned: !!rec.r, type: m.ty, name: m.name, state: m.st, demo: !!m.dm, seq: head.seq, live, names };
}
module.exports = { admin, poll };

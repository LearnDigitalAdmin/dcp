'use strict';
/* Engagement counters for shared polls. RTDB only (no per-operation billing), server-side only, best effort:
 * a failure here must never block a vote or a sign-up.
 *   eng/{pid}/t  totals {v views, u unique devices, s shares, c arrivals through a member link, vt votes, vr votes through a link, j joins}
 *   eng/{pid}/ch/{ch}/{s|c|vt}   eng/{pid}/d/{yyyymmdd}/{v|vt|s|j}   eng/_g/... same shape across all polls
 *   eu/{pid}/{h}   one tiny key per device (8 hex of a salted hash), for unique counts
 *   shr/{uid}      {s, c, vr, j} per member;  lb/sh/{week}/{uid}  weekly "reach" score = verified votes + 5 x joins
 * Points are never paid for views, clicks or shares alone, only for verified votes and joins (capped, held 24h, reversible). */
const admin = require('firebase-admin');
const points = require('./points');
const { sha256 } = require('./crypto');
const { logLine } = require('./trace');

const rt = () => admin.database();
const inc = n => admin.database.ServerValue.increment(n);
const day = (d = new Date()) => d.toISOString().slice(0, 10).replace(/-/g, '');
const WEEK_SCORE = { vr: 1, j: 5 };

const refMem = new Map();                    // referral code -> uid (positive answers only, 10 min)
async function refOwner(code) {
  if (!code) return null;
  const h = refMem.get(code); if (h && Date.now() - h.t < 600000) return h.uid;
  const uid = (await rt().ref(`refs/${code}`).once('value')).val();
  if (uid) { if (refMem.size > 5000) refMem.clear(); refMem.set(code, { t: Date.now(), uid }); }
  return uid || null;
}
function bump(upd, pid, keys, ch, k) {
  const d = day();
  for (const base of [`eng/${pid}`, 'eng/_g']) {
    for (const t of keys) { upd[`${base}/t/${t}`] = inc(1); }
    if (k) upd[`${base}/d/${d}/${k}`] = inc(1);
    if (ch && k) upd[`${base}/ch/${ch}/${k === 'v' ? 'c' : k}`] = inc(1);
  }
}
/** Unique device per poll. Returns true the first time a device is seen. */
async function firstSeen(pid, dev) {
  const h = sha256('eu:' + dev).slice(0, 8);
  const r = await rt().ref(`eu/${pid}/${h}`).transaction(n => (n ? undefined : 1));
  return r.committed;
}
async function view(pid, { dev, ch, ref }) {
  const upd = {}, keys = ['v'];
  const first = await firstSeen(pid, dev);
  if (first) keys.push('u');
  const owner = first ? await refOwner(ref) : null;
  if (owner) { keys.push('c'); upd[`shr/${owner}/c`] = inc(1); }
  bump(upd, pid, keys, owner ? ch : '', 'v');
  await rt().ref().update(upd);
  return { first };
}
async function share(pid, { ch, uid, profile }) {
  const upd = {}; bump(upd, pid, ['s'], ch, 's');
  if (uid) upd[`shr/${uid}/s`] = inc(1);
  await rt().ref().update(upd);
  if (uid && profile) await points.award(uid, 'poll_share', profile).catch(() => { });
}
async function credit(uid, field, n) {
  const upd = { [`shr/${uid}/${field}`]: inc(1) };
  if (n > 0) upd[`lb/sh/${points.weekKey()}/${uid}`] = inc(n);
  await rt().ref().update(upd);
}
/** A first ballot was counted. ref/ch/dev come from the voter's browser and are only trusted after checks. */
async function voted(pid, { ref, ch, voterUid }) {
  try {
    const owner = await refOwner(ref), upd = {}; let via = false;
    if (owner && owner !== voterUid) {
      const profile = (await rt().ref(`users/${owner}`).once('value')).val() || {};
      const r = await points.award(owner, 'share_vote', profile);
      via = true; await credit(owner, 'vr', r.awarded ? WEEK_SCORE.vr : 0);
    }
    bump(upd, pid, via ? ['vt', 'vr'] : ['vt'], via ? ch : '', 'vt');
    await rt().ref().update(upd);
  } catch (e) { logLine('WARNING', 'engage.voted failed', { msg: String(e.message).slice(0, 80) }); }
}
/** A new member joined; pid says which poll brought them (may be empty), ref which member shared it. */
async function joined(pid, { ref, ch, uid }) {
  try {
    const owner = await refOwner(ref), upd = {};
    if (owner && owner !== uid) await credit(owner, 'j', WEEK_SCORE.j);
    if (pid) { bump(upd, pid, ['j'], ch, 'j'); await rt().ref().update(upd); }
  } catch (e) { logLine('WARNING', 'engage.joined failed', { msg: String(e.message).slice(0, 80) }); }
}
let sumC = null, sumAt = 0;
/** Cached 10s: global totals, last 14 days, channels, per-poll funnel rows (pid -> t) and this week's top sharers. */
async function summary(withPolls) {
  if (sumC && Date.now() - sumAt < 10000 && (!withPolls || sumC.polls)) return sumC;
  const all = (await rt().ref('eng').once('value')).val() || {}, g = all._g || {}, days = [];
  for (let i = 13; i >= 0; i--) { const k = day(new Date(Date.now() - i * 864e5)); days.push({ d: k, ...(g.d && g.d[k] || {}) }); }
  const top = []; const snap = await rt().ref(`lb/sh/${points.weekKey()}`).orderByValue().limitToLast(5).once('value');
  const ids = []; snap.forEach(c => { ids.push([c.key, c.val()]); });
  for (const [uid, pts] of ids.reverse()) { const u = (await rt().ref(`users/${uid}`).once('value')).val() || {}; const sh = (await rt().ref(`shr/${uid}`).once('value')).val() || {}; top.push({ dn: u.dn || 'Member', w: u.w || '', pts, vr: sh.vr || 0, j: sh.j || 0 }); }
  const polls = {}; if (withPolls) for (const [pid, x] of Object.entries(all)) if (pid !== '_g') polls[pid] = { t: x.t || {}, ch: x.ch || {} };
  sumC = { t: g.t || {}, ch: g.ch || {}, days, top, ...(withPolls ? { polls } : {}) }; sumAt = Date.now();
  return sumC;
}
module.exports = { summary, view, share, voted, joined, refOwner, day };

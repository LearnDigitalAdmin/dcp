'use strict';
/* Points engine. Balances, ledgers and leaderboards live in RTDB (free of per-op charges).
 * Held awards go to pend/{day}/{uid}; releaseHolds moves them to the balance after 24h unless reversed. */
const admin = require('firebase-admin');
const { ACTIONS, MILESTONES } = require('../shared/points');
const { keySafe } = require('../shared/validate');

const SV = () => admin.database.ServerValue;
const dayKey = (d = new Date()) => d.toISOString().slice(0, 10).replace(/-/g, '');
function weekKey(d = new Date()) { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const w = Math.floor((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 6048e5); return `${t.getUTCFullYear()}w${w}`; }

/** Cap check + increment in one RTDB transaction. Returns true if this award is allowed. */
async function underCap(uid, action, count = 1) {
  const cap = ACTIONS[action].cap || {};
  for (const [period, max] of Object.entries(cap)) {
    const bucket = period === 'day' ? dayKey() : period === 'week' ? weekKey() : 'life';
    const r = await admin.database().ref(`cap/${uid}/${action}/${bucket}`).transaction(n => ((n || 0) + count <= max ? (n || 0) + count : undefined));
    if (!r.committed) return false;
  }
  return true;
}

function balanceUpdates(uid, user, pts) {
  const u = {}, inc = SV().increment(pts);
  u[`users/${uid}/pts`] = inc; u[`lb/m/all/${uid}`] = inc;
  if (user.w) { u[`lb/m/w/${user.w}/${uid}`] = inc; if (user.v) u[`lb/m/v/${user.w}|${keySafe(user.v)}/${uid}`] = inc; }
  return u;
}

/** user: {w, v} cached profile bits (ward code, village). opts.refUid for referral. */
async function award(uid, action, user, opts = {}) {
  const def = ACTIONS[action]; if (!def) throw new Error('unknown action ' + action);
  const pts = opts.pts != null ? opts.pts : def.pts;
  const count = opts.count || 1;
  if (!pts || !(await underCap(uid, action, count))) return { awarded: 0 };
  const upd = {};
  const entry = { a: action, p: pts, t: SV().TIMESTAMP, ...(def.hold ? { h: 1 } : {}) };
  upd[`led/${uid}/${admin.database().ref().push().key}`] = entry;
  if (def.hold) upd[`pend/${dayKey()}/${uid}`] = SV().increment(pts);
  else Object.assign(upd, balanceUpdates(uid, user || {}, pts));
  if (def.track === 'registrar') upd[`lb/g/all/${uid}`] = SV().increment(count);
  await admin.database().ref().update(upd);
  return { awarded: pts, held: !!def.hold };
}

/** Referral conversion: pending points for the referrer + milestone bonuses on the verified count. */
async function awardReferral(referrerUid, referrerUser) {
  const r = await award(referrerUid, 'referral_join', referrerUser);
  const cnt = await admin.database().ref(`users/${referrerUid}/refs`).transaction(n => (n || 0) + 1);
  const n = cnt.snapshot.val();
  await admin.database().ref(`lb/r/all/${referrerUid}`).set(n);
  const m = MILESTONES.find(([k]) => k === n);
  if (m) await award(referrerUid, 'referral_bonus', referrerUser, { pts: m[1] });
  return r;
}

/** Move a day's held points into balances. Run for days older than 24h. */
async function releasePending(day, userLookup) {
  const ref = admin.database().ref(`pend/${day}`);
  const snap = await ref.once('value');
  const upd = {};
  snap.forEach(c => {
    const uid = c.key, pts = c.val();
    if (pts > 0) Object.assign(upd, balanceUpdates(uid, userLookup[uid] || {}, pts));
  });
  upd[`pend/${day}`] = null;
  if (Object.keys(upd).length) await admin.database().ref().update(upd);
  return snap.numChildren();
}

module.exports = { award, awardReferral, releasePending, dayKey, weekKey, underCap };

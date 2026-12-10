'use strict';
/* Live counters live in Realtime Database (billed by bandwidth, not by operation), so thousands of
 * registrations cost ZERO Firestore writes for statistics. Firestore stays the system of record;
 * the nightly job re-counts and repairs drift. */
const admin = require('firebase-admin');
const { isYouth, keySafe } = require('../shared/validate');

/** Pure: path -> increment for one member (sign=+1 add, -1 remove). */
function statsDelta(m, sign = 1, today = new Date()) {
  const d = {}, add = (p, n = sign) => { d[p] = (d[p] || 0) + n; };
  const w = m.wardCode, day = m.regDate.replace(/-/g, '');
  add('live/stats/total'); add(`live/stats/d/${day}`);
  add(`live/stats/w/${w}/n`); add(`live/stats/w/${w}/d/${day}`);
  add(`live/stats/w/${w}/${m.sex}`);
  add(`live/stats/w/${w}/src/${m.source}`);
  if (m.pwd) add(`live/stats/w/${w}/pwd`);
  if (m.dob && isYouth(m.dob, today)) add(`live/stats/w/${w}/youth`);
  if (m.village) add(`live/stats/v/${w}|${keySafe(m.village)}/n`);
  return d;
}
function merge(a, b) { for (const [k, v] of Object.entries(b)) a[k] = (a[k] || 0) + v; return a; }

async function applyDeltas(delta) {
  const upd = {};
  for (const [p, n] of Object.entries(delta)) if (n) upd[p] = admin.database.ServerValue.increment(n);
  if (Object.keys(upd).length) await admin.database().ref().update(upd);
}
async function pushFeed(entries) { // ring buffer of the last 30 joins (masked names only)
  for (const e of entries.slice(0, 3)) {
    const r = await admin.database().ref('live/feedSeq').transaction(n => (n || 0) + 1);
    await admin.database().ref(`live/feed/${r.snapshot.val() % 30}`).set({ ...e, t: admin.database.ServerValue.TIMESTAMP });
  }
}

module.exports = { statsDelta, merge, applyDeltas, pushFeed };

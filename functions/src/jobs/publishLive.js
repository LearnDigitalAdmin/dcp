'use strict';
/* Every minute: refresh top-N leaderboards (RTDB queries, no Firestore reads). Counters are already live
 * because registration increments them in place. */
const admin = require('firebase-admin');
const { getFlags } = require('../lib/flags');

async function top(path, n) {
  const s = await admin.database().ref(path).orderByValue().limitToLast(n).once('value');
  const rows = []; s.forEach(c => { rows.push({ uid: c.key, v: c.val() }); }); return rows.reverse();
}
async function named(rows, adminOnly) {
  return Promise.all(rows.map(async r => { const u = (await admin.database().ref(`users/${r.uid}`).once('value')).val() || {}; return adminOnly ? { uid: r.uid, dn: u.dn || 'Admin', n: r.v } : { dn: u.dn || 'Member', w: u.w || '', pts: r.v, n: r.v }; }));
}
exports.run = async () => {
  const f = await getFlags();
  if (f.kill.publicStats) return;
  const [m, r, g] = await Promise.all([top('lb/m/all', 50), top('lb/r/all', 20), top('lb/g/all', 20)]);
  await admin.database().ref().update({
    'live/leaders/members': await named(m), 'live/leaders/mobilisers': (await named(r)).map(x => ({ dn: x.dn, w: x.w, n: x.n })),
    'live/leaders/at': admin.database.ServerValue.TIMESTAMP,
    'adm/leaders/registrars': await named(g, true)
  });
};

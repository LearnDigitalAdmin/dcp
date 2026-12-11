'use strict';
/* Nightly: recount members per ward from Firestore (count() aggregation: ~1 read per 1000 docs) and repair RTDB drift.
 * Also purges expired rate-limit and cap buckets. */
const admin = require('firebase-admin');
const { create } = require('../shared/geo');
const data = require('../shared/geo-nakuru');
const { getFlags } = require('../lib/flags');
const aspirants = require('../handlers/aspirants');

exports.run = async () => {
  const f = await getFlags(true), geo = create(data, f.scope), rt = admin.database(), fixes = {};
  let total = 0;
  for (const w of geo.wards()) {
    const c = (await admin.firestore().collection('members').where('wardCode', '==', w.code).where('status', '==', 'active').count().get()).data().count;
    total += c;
    const cur = (await rt.ref(`live/stats/w/${w.code}/n`).once('value')).val() || 0;
    if (cur !== c) { fixes[`live/stats/w/${w.code}/n`] = c; console.warn('drift repaired', w.code, cur, '->', c); }
  }
  fixes['live/stats/total'] = total;
  await rt.ref().update(fixes);
  await aspirants.resync(); // public/admin aspirant snapshots
  const cutoff = Math.floor(Date.now() / 1000) - 2 * 86400;
  const rl = await rt.ref('rl').once('value'); const del = {};
  rl.forEach(k => { k.forEach(w => { if (+w.key < cutoff && k.key.indexOf(':') >= 0) del[`rl/${k.key}/${w.key}`] = null; }); });
  if (Object.keys(del).length) await rt.ref().update(del);
};

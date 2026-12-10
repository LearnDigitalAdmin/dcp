'use strict';
/* Held points (referrals, registrar credits) become real after 24h so duplicates/fakes can be reversed first. */
const admin = require('firebase-admin');
const { releasePending, dayKey } = require('../lib/points');

exports.run = async () => {
  const snap = await admin.database().ref('pend').once('value');
  const today = dayKey();
  for (const day of Object.keys(snap.val() || {})) {
    if (day >= today) continue; // still inside the hold window
    const lookup = {};
    await Promise.all(Object.keys(snap.val()[day]).map(async uid => { const u = (await admin.database().ref(`users/${uid}`).once('value')).val(); lookup[uid] = u ? { w: u.w, v: u.v } : {}; }));
    await releasePending(day, lookup);
  }
};

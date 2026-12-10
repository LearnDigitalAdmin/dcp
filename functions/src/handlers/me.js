'use strict';
const admin = require('firebase-admin');
const points = require('../lib/points');
const { guard } = require('../lib/flags');
const { E } = require('../lib/errors');

const rt = () => admin.database();
const dayNum = (d = new Date()) => Math.floor(d.getTime() / 864e5);

async function me(ctx) {
  const p = (await rt().ref(`users/${ctx.user.uid}`).once('value')).val();
  const led = await rt().ref(`led/${ctx.user.uid}`).orderByKey().limitToLast(15).once('value');
  const ledger = []; led.forEach(c => { ledger.push(c.val()); });
  return { role: ctx.user.role, profile: p, ledger: ledger.reverse() };
}

async function checkin(ctx) {
  const { user, flags } = ctx;
  guard(flags, { feature: 'points', mutating: true, role: user.role });
  const p = (await rt().ref(`users/${user.uid}`).once('value')).val();
  if (!p) throw E.badRequest('Complete your registration first');
  const today = dayNum();
  const r = await rt().ref(`users/${user.uid}/ci`).transaction(c => {
    c = c || { d: 0, s: 0 };
    if (c.d === today) return; // already done today
    return { d: today, s: c.d === today - 1 ? c.s + 1 : 1 };
  });
  if (!r.committed) return { already: true, streak: (r.snapshot.val() || {}).s || 0 };
  const streak = r.snapshot.val().s;
  await points.award(user.uid, 'daily_checkin', p);
  if (streak % 7 === 0) await points.award(user.uid, 'streak7', p);
  return { already: false, streak };
}
module.exports = { me, checkin };

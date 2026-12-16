'use strict';
const admin = require('firebase-admin');
const { sha256 } = require('./crypto');
const { hit } = require('./ratelimit');
const TTL_DAYS = 30;

/** Append-only. Written ONLY by functions (rules deny every client write). One entry per admin action/batch, never per record. */
async function audit(ctx, action, target, meta) {
  try {
    await admin.firestore().collection('audit').add({
      t: admin.firestore.FieldValue.serverTimestamp(), uid: ctx.user ? ctx.user.uid : null, role: ctx.user ? ctx.user.role : null,
      action, target: target || null, meta: meta || null, ref: ctx.ref, ipH: ctx.ip ? sha256(ctx.ip).slice(0, 12) : null
    });
  } catch (e) { console.error('audit failed', action, e.message); }
}
/** Root sees these together with the admin's on-screen "Ref". expireAt feeds a Firestore TTL policy. */
async function logError(ctx, err, extra) {
  try {
    // Daily ceiling so error spam can never eat the Firestore write quota; anonymous reports get the smaller bucket.
    if (!(await hit(ctx.user ? 'errlog:user' : 'errlog:anon', ctx.user ? 1500 : 300, 86400))) return;
    await admin.firestore().collection('errorLogs').add({
      t: admin.firestore.FieldValue.serverTimestamp(), ref: ctx.ref, uid: ctx.user ? ctx.user.uid : null, role: ctx.user ? ctx.user.role : null,
      route: ctx.route, code: err.code || 'INTERNAL', status: err.status || 500, msg: String(err.message || err).slice(0, 300),
      stackH: err.stack ? sha256(err.stack).slice(0, 12) : null, stack: err.status ? null : String(err.stack || '').slice(0, 1500),
      client: extra || null, expireAt: new Date(Date.now() + TTL_DAYS * 864e5)
    });
  } catch (e) { console.error('logError failed', e.message); }
}
module.exports = { audit, logError };

'use strict';
/* Root-only controls. Everything here is reversible: flags flip, nothing is deleted. */
const admin = require('firebase-admin');
const { requireRole, requireRecentAuth } = require('../lib/auth');
const { merge, publicSubset, DEFAULTS, invalidate } = require('../lib/flags');
const { E } = require('../lib/errors');
const { audit } = require('../lib/audit');

const BOOL = ['lockdown', 'readOnly', 'resultsPublicOn', 'isNomCampaign', 'liveBoost', 'requirePhoneLast4'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function setFlags(ctx, body) {
  requireRole(ctx.user, ['root']); requireRecentAuth(ctx.user, 600);
  const p = body.patch || {}, cur = merge((await admin.database().ref('ops/flags').once('value')).val()), next = { ...cur, kill: { ...cur.kill } };
  for (const k of BOOL) if (k in p) next[k] = !!p[k];
  for (const k of ['nominationDate', 'electionDate', 'minRegDate']) if (k in p) { if (!DATE.test(p[k])) throw E.badRequest(`${k} must be YYYY-MM-DD`); next[k] = p[k]; }
  if ('pollBlackoutDays' in p) { const n = Math.round(+p.pollBlackoutDays); if (!(n >= 0 && n <= 14)) throw E.badRequest('Blackout days must be 0 to 14'); next.pollBlackoutDays = n; }
  if ('target' in p) { const n = Math.round(+p.target); if (!(n > 0 && n < 1e8)) throw E.badRequest('Bad target'); next.target = n; }
  if (p.kill) for (const [k, v] of Object.entries(p.kill)) { if (!(k in DEFAULTS.kill)) throw E.badRequest(`Unknown switch ${k}`); next.kill[k] = !!v; }
  if (p.scope) { if (!['constituency', 'county', 'national'].includes(p.scope.level)) throw E.badRequest('Bad scope'); next.scope = { level: p.scope.level, code: String(p.scope.code || '') }; }
  next.v = (cur.v || 0) + 1; next.updatedBy = ctx.user.uid;
  await admin.database().ref().update({ 'ops/flags': next, 'public/flags': publicSubset(next) });
  invalidate();
  await audit(ctx, 'root.setFlags', null, { keys: Object.keys(p), kill: p.kill || null });
  return { flags: next };
}

async function getFlagsFull(ctx) { requireRole(ctx.user, ['root', 'special']); return { flags: ctx.flags }; }

async function listErrors(ctx, body) {
  requireRole(ctx.user, ['root']);
  let q = admin.firestore().collection('errorLogs');
  if (body.ref) q = q.where('ref', '==', String(body.ref).slice(0, 20));
  else if (body.uid) q = q.where('uid', '==', String(body.uid));
  const snap = await q.orderBy('t', 'desc').limit(50).get();
  return { rows: snap.docs.map(d => { const x = d.data(); return { ...x, t: x.t && x.t.toMillis ? x.t.toMillis() : null, expireAt: undefined }; }) };
}
async function listAudit(ctx, body) {
  requireRole(ctx.user, ['root']);
  let q = admin.firestore().collection('audit');
  if (body.action) q = q.where('action', '==', String(body.action));
  const snap = await q.orderBy('t', 'desc').limit(100).get();
  return { rows: snap.docs.map(d => { const x = d.data(); return { ...x, t: x.t && x.t.toMillis ? x.t.toMillis() : null }; }) };
}

module.exports = { setFlags, getFlagsFull, listErrors, listAudit };

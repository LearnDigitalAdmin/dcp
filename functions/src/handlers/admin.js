'use strict';
/* Admin accounts. NO sign-up: roles exist only as invites created by root/special, claimed by a verified Google
 * email. Claims are written by this server only. Special admins can add candidate/agent roles, never special/root. */
const admin = require('firebase-admin');
const { sha256 } = require('../lib/crypto');
const { E } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { requireRole, requireRecentAuth } = require('../lib/auth');
const { enforce } = require('../lib/ratelimit');
const V = require('../shared/validate');
const aspirants = require('./aspirants');
const { guard } = require('../lib/flags');

const ROLES_BY = { root: ['special', 'candidate', 'agent', 'pagent', 'tally'], special: ['candidate', 'agent', 'pagent', 'tally'] };
const RES = require('./resultsAdmin');
const col = () => admin.firestore().collection('invites');
const emailKey = e => sha256(String(e).trim().toLowerCase());

async function addAdmin(ctx, body) {
  const { user } = ctx; requireRole(user, ['root', 'special']); requireRecentAuth(user, 600);
  guard(ctx.flags, { feature: null, mutating: true, role: user.role });
  const email = String(body.email || '').trim().toLowerCase(), role = body.role;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw E.badRequest('Valid email required');
  if (!ROLES_BY[user.role].includes(role)) throw E.forbidden(`You cannot add ${role}`);
  const ref = col().doc(emailKey(email));
  if ((await ref.get()).exists) throw E.conflict('This email already has a role (edit or suspend it instead)');
  const asg = (role === 'pagent' || role === 'tally') ? RES.cleanAssign(body) : { stn: {}, scp: [] };   // polling-station party agent / constituency tally officer
  if (role === 'pagent') await RES.checkCaps(RES.ekOf(email), asg.stn);
  const aid = role === 'candidate' ? String(body.aid || '') : '';
  // check before the invite exists, so a bad aspirant id never leaves a half-made agent behind
  if (aid && !(/^[a-f0-9]{20}$/.test(aid) && (await admin.firestore().collection('aspirants').doc(aid).get()).exists)) throw E.badRequest('Aspirant not found');
  const doc = { email, name: String(body.name || '').trim().slice(0, 60), role, scope: body.scope || null, status: 'active', aid: null, ...(asg.scp.length || Object.keys(asg.stn).length ? { stn: asg.stn, scp: asg.scp } : {}), by: user.uid, at: admin.firestore.FieldValue.serverTimestamp() };
  await ref.create(doc);
  if (role === 'pagent' || role === 'tally') await RES.setAgentRec(email, doc.name, role, { st: 'active', stn: role === 'pagent' ? asg.stn : null, scp: role === 'tally' ? asg.scp : null });
  if (aid) await aspirants.attach(aid, email); // many agents per aspirant, one aspirant per agent
  await audit(ctx, 'admins.add', emailKey(email).slice(0, 12), { role, aid: aid || null });
  return { ok: true };
}

/** Called by the signed-in person after Google sign-in. Applies the invite's role as custom claims. */
async function claim(ctx) {
  const { user } = ctx;
  if (!user.email) throw E.forbidden('Verified email required');
  await enforce(`claim:${user.uid}`, 20, 3600);
  const s = await col().doc(emailKey(user.email)).get();
  if (!s.exists || s.data().status !== 'active') return { role: 'member' };
  const d = s.data();
  const ek = (d.role === 'pagent' || d.role === 'tally') ? RES.ekOf(user.email) : null;
  const claims = { role: d.role, ...(ek ? { ek } : {}), ...(d.pa ? { pa: 1 } : {}), ...(d.scope ? { scl: d.scope.level, scc: d.scope.code } : {}) };
  await admin.auth().setCustomUserClaims(user.uid, claims);
  if (ek) await admin.database().ref(`adm/agents/${ek}`).update({ uid: user.uid });
  await s.ref.update({ claimedBy: user.uid, claimedAt: admin.firestore.FieldValue.serverTimestamp() });
  await audit(ctx, 'admins.claim', emailKey(user.email).slice(0, 12), { role: d.role });
  return { role: d.role, refresh: true }; // client must call getIdToken(true)
}

async function listAdmins(ctx) {
  requireRole(ctx.user, ['root', 'special']);
  const snap = await col().orderBy('at', 'desc').limit(200).get();
  const rows = snap.docs.map(d => { const x = d.data(); return { email: x.email, name: x.name || '', role: x.role, status: x.status, aid: x.aid || null, claimed: !!x.claimedBy }; })
    .filter(r => ctx.user.role === 'root' || ROLES_BY.special.includes(r.role));
  return { rows };
}

async function setAdminStatus(ctx, body) {
  const { user } = ctx; requireRole(user, ['root', 'special']);
  guard(ctx.flags, { feature: null, mutating: true, role: user.role });
  const ref = col().doc(emailKey(body.email)), s = await ref.get();
  if (!s.exists) throw E.notFound();
  if (!ROLES_BY[user.role].includes(s.data().role)) throw E.forbidden();
  const status = body.status === 'suspended' ? 'suspended' : 'active';
  await ref.update({ status });
  const uid = s.data().claimedBy;
  if (uid && status === 'suspended') { await admin.auth().setCustomUserClaims(uid, {}); await admin.auth().revokeRefreshTokens(uid); }
  await audit(ctx, 'admins.status', emailKey(body.email).slice(0, 12), { status });
  return { ok: true };
}

/** Root only: remove a role altogether (wrong role or email). Signs the person out and frees their aspirant link. */
async function removeAdmin(ctx, body) {
  const { user } = ctx; requireRole(user, ['root']);
  const ref = col().doc(emailKey(body.email)), s = await ref.get();
  if (!s.exists) throw E.notFound();
  const d = s.data();
  if (d.role === 'root') throw E.forbidden();
  if (d.aid) await aspirants.detach(d.aid, ref.id);
  if (d.role === 'pagent' || d.role === 'tally') await admin.database().ref(`adm/agents/${RES.ekOf(body.email)}`).remove();
  if (d.claimedBy) { await admin.auth().setCustomUserClaims(d.claimedBy, {}); await admin.auth().revokeRefreshTokens(d.claimedBy); }
  await ref.delete();
  await audit(ctx, 'admins.remove', emailKey(body.email).slice(0, 12), { role: d.role });
  return { ok: true };
}

async function addVillage(ctx, body) {
  requireRole(ctx.user, ['root', 'special']);
  const name = V.normVillage(body.name), ward = String(body.wardCode || '');
  if (!name || !/^\d{4}$/.test(ward)) throw E.badRequest('Ward and village name required');
  await admin.database().ref(`public/villages/${ward}/${V.keySafe(name.toLowerCase())}`).set(name);
  await audit(ctx, 'geo.addVillage', ward, { name });
  return { ok: true };
}

module.exports = { addAdmin, claim, listAdmins, setAdminStatus, removeAdmin, addVillage };

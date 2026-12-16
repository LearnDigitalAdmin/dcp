'use strict';
const admin = require('firebase-admin');
const { AppError, E } = require('./errors');
const ADMIN_ROLES = ['root', 'special', 'candidate', 'agent', 'pagent', 'tally'];

/** Roles come ONLY from custom claims set by the server (claimInvite / bootstrap). Anyone else is a plain member. */
async function authenticate(req, { required = true, strict = false } = {}) {
  const m = (req.headers.authorization || '').match(/^Bearer (.+)$/);
  if (!m) { if (required) throw E.unauthenticated(); return null; }
  let t;
  try { t = await admin.auth().verifyIdToken(m[1], strict); } catch (e) { throw E.unauthenticated(); }
  const via = t.firebase && t.firebase.sign_in_provider;   // only Google may vouch for an email (invites are matched on it)
  return { uid: t.uid, email: t.email_verified && (!via || via === 'google.com') ? String(t.email || '').toLowerCase() : null, name: t.name || '', role: t.role || 'member', aid: t.aid || null, pa: !!t.pa, authTime: t.auth_time, claims: t };
}
const isAdmin = r => ADMIN_ROLES.includes(r);
function requireRole(user, roles) { if (!user || !roles.includes(user.role)) throw E.forbidden(); }
function requireRecentAuth(user, maxAgeSec = 300) {
  if (Date.now() / 1000 - user.authTime > maxAgeSec) throw new AppError(401, 'REAUTH_REQUIRED', 'Please sign in again to continue');
}
module.exports = { authenticate, isAdmin, requireRole, requireRecentAuth, ADMIN_ROLES };

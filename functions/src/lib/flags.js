'use strict';
/* Global flags and kill switches. Source of truth: RTDB ops/flags (cheap to read, no per-op billing).
 * Each instance caches for FLAG_TTL_MS. Switches are NON-DESTRUCTIVE toggles: nothing is deleted. */
const admin = require('firebase-admin');
const { E } = require('./errors');

const FLAG_TTL_MS = 20000;
const DEFAULTS = {
  v: 1, lockdown: false, readOnly: false, resultsPublicOn: false,   // public/partner-less results stay hidden until root turns this on (fail closed)
  kill: { selfRegister: false, adminRegister: false, import: false, signIn: false, referrals: false, points: false,
    publicStats: false, bigScreen: false, polls: false, voting: false, results: false, resultsPublic: false, uploads: false, export: false, aspirants: false, aspirantEdit: false, voices: false, updates: false, viral: false },
  isNomCampaign: false, nominationDate: '2027-05-08', electionDate: '2027-08-10',
  target: 20000, scope: { level: 'constituency', code: '168' }, liveBoost: false, requirePhoneLast4: false, minRegDate: '2025-05-01', pollBlackoutDays: 5
};
let cache = null, at = 0;

function merge(raw) {
  const f = Object.assign({}, DEFAULTS, raw || {});
  f.kill = Object.assign({}, DEFAULTS.kill, (raw && raw.kill) || {});
  return f;
}
async function getFlags(force) {
  if (!force && cache && Date.now() - at < FLAG_TTL_MS) return cache;
  try {
    const snap = await admin.database().ref('ops/flags').once('value');
    cache = merge(snap.val()); at = Date.now();
  } catch (e) {
    if (!cache) cache = merge({ readOnly: true }); // fail safe: nothing mutates if flags are unreadable on a cold start
  }
  return cache;
}
const invalidate = () => { cache = null; at = 0; };

/** feature: key in flags.kill (or null). mutating: true for writes. Root always passes. */
function guard(flags, { feature, mutating, role }) {
  if (role === 'root') return;
  if (flags.lockdown) throw E.locked();
  if (mutating && flags.readOnly) throw E.readOnly();
  if (feature && flags.kill[feature]) throw E.off(feature);
}
const publicSubset = f => ({ v: f.v, kill: f.kill, isNomCampaign: f.isNomCampaign, nominationDate: f.nominationDate, electionDate: f.electionDate, target: f.target, scope: f.scope, lockdown: f.lockdown, readOnly: f.readOnly });

module.exports = { getFlags, guard, invalidate, merge, publicSubset, DEFAULTS };

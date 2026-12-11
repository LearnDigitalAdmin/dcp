'use strict';
/* Fixed-window rate limits in RTDB (free). Cloudflare is the first line (IP, bots); this is per-account. */
const admin = require('firebase-admin');
const { E } = require('./errors');
const { keySafe } = require('../shared/validate');

async function hit(key, limit, windowSec) {
  const win = Math.floor(Date.now() / 1000 / windowSec) * windowSec; // window start (epoch s), so the nightly purge can age any window size
  const ref = admin.database().ref(`rl/${keySafe(key)}/${win}`);
  const res = await ref.transaction(n => (n || 0) + 1);
  return res.snapshot.val() <= limit;
}
async function enforce(key, limit, windowSec) { if (!(await hit(key, limit, windowSec))) throw E.tooMany(); }
module.exports = { hit, enforce };

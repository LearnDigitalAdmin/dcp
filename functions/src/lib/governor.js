'use strict';
/* Load safety. A hard per-minute ceiling on result submissions (stage + confirm) per server instance, so a flood of agents
 * or a bot cannot exhaust the free quotas. Root can change the ceiling (setup: loadSet); agents' apps retry politely on 429. */
const admin = require('firebase-admin');
const { AppError } = require('./errors');
const DEFAULT = 240, MIN = 20, MAX = 2000;
let win = 0, cnt = 0, cap = null, capAt = 0;
async function capNow() {
  if (cap !== null && Date.now() - capAt < 30000) return cap;
  try { const v = (await admin.database().ref('adm/cfg/loadCap').once('value')).val(); cap = Number.isInteger(v) && v >= MIN && v <= MAX ? v : DEFAULT; } catch (x) { cap = DEFAULT; }
  capAt = Date.now(); return cap;
}
async function govern() {
  const m = Math.floor(Date.now() / 60000); if (m !== win) { win = m; cnt = 0; }
  const c = await capNow();
  if (++cnt > c) throw new AppError(429, 'BUSY', 'Busy right now. Your numbers are safe, retrying automatically…');
}
const reset = () => { win = 0; cnt = 0; cap = null; capAt = 0; };
/* Firestore free tier is 20,000 writes/day. A sealed result costs about 3 writes (slot, ledger entry, chain head). */
const FREE_WRITES = 20000, WRITES_PER_RESULT = 3;
function estimate(stations, racesPerStation, tallyUnits) {
  const results = stations * racesPerStation + tallyUnits, writes = results * WRITES_PER_RESULT;
  return { results, writes, pct: Math.round(writes / FREE_WRITES * 100), level: writes > FREE_WRITES * 0.9 ? 'stop' : writes > FREE_WRITES * 0.6 ? 'warn' : 'ok' };
}
module.exports = { govern, reset, estimate, DEFAULT, MIN, MAX };

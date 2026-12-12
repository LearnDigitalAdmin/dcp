'use strict';
/* Setup validation: a human confirms the pre-set values, waits, then blindly re-types the key numbers and names.
 * Only an exact match unlocks opening a wizard-created election. Any later change to the setup breaks the hash and needs a fresh confirmation. */
const admin = require('firebase-admin');
const S = require('./rstore');
const C = require('./results');
const MAX_TRIES = 5, DEF_WAIT_MIN = 10;
const nameKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const namesOf = text => (Array.isArray(text) ? text : String(text || '').split(/\r?\n/)).map(l => nameKey(String(l).replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').split(',')[0])).filter(Boolean).sort();
async function snapshot(e) {
  const el = await S.getElection(e, { fresh: true }); let centres = 0, registered = 0;
  for (const c of el.consts || []) { const ro = (await S.getRoster(e, c)) || {}; for (const r of Object.values(ro)) { centres++; registered += r.reg; } }
  const races = {}; for (const [r, x] of Object.entries(el.races || {})) races[r] = x.cands.map(c => nameKey(c.n)).sort();
  return { el, centres, registered, races };
}
const hashOf = sn => C.sha(C.canon({ c: sn.centres, r: sn.registered, x: sn.races, ph: !!sn.el.requirePhoto }));
async function waitMin() { try { const v = (await admin.database().ref('adm/cfg/valWaitMin').once('value')).val(); return Number.isInteger(v) && v >= 0 && v <= 1440 ? v : DEF_WAIT_MIN; } catch (x) { return DEF_WAIT_MIN; } }
/** true when the election may be opened */
async function passed(e) { const sn = await snapshot(e), v = sn.el.val; if (!sn.el.wiz) return true; return !!(v && v.ok && v.h === hashOf(sn)); }
module.exports = { snapshot, hashOf, waitMin, passed, namesOf, MAX_TRIES };

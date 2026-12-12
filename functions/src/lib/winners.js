'use strict';
/* Primary winners. When a primary closes or seals, the top aspirant of every race is recorded in Firestore
 * `winners/{primary}_{race}` so the general-election setup can pull them in as our candidates (never re-typed, never re-added).
 * A winner is "auto" until root confirms or overrides it (e.g. after a dispute); confirmed rows are never overwritten by a recompute. */
const admin = require('firebase-admin');
const { E } = require('./errors');
const S = require('./rstore');
const { fs, rt } = S;

const docId = (e, r) => `${e}_${r}`;
const shape = d => ({ e: d.e, r: d.r, pos: d.pos, lv: d.lv, cd: d.cd, n: d.n || null, cid: d.cid || null, v: d.v || 0, valid: d.valid || 0, pct: d.pct || 0, margin: d.margin || 0, tie: !!d.tie, final: !!d.final, st: d.st });

/** Read each race's top-level roll-up from RTDB and store its winner. Safe to run again. */
async function compute(e) {
  const el = await S.getElection(e, { fresh: true }); if (el.type !== 'primary') throw E.badRequest('Winners are tracked for primaries');
  const out = [];
  for (const [r, race] of Object.entries(el.races)) {
    const [node, N] = await Promise.all([rt().ref(`res/${e}/d/${r}/${race.lv}/${race.cd}`).once('value'), rt().ref(`res/${e}/N/${race.lv}/${race.cd}`).once('value')]).then(a => a.map(x => x.val() || {}));
    const v = node.v || {}, ranked = race.cands.map(c => ({ c, x: v[c.id] || 0 })).sort((a, b) => b.x - a.x), top = ranked[0], second = ranked[1] ? ranked[1].x : 0, valid = node.valid || 0;
    const tie = !top || top.x === 0 || top.x === second, ref = fs().collection('winners').doc(docId(e, r)), cur = await ref.get();
    if (cur.exists && cur.data().st === 'confirmed') { out.push(shape(cur.data())); continue; }
    const doc = { e, r, pos: race.pos, lv: race.lv, cd: race.cd, party: el.party, n: tie ? null : top.c.n, cid: tie ? null : top.c.id, v: top ? top.x : 0, valid, pct: valid ? Math.round(top.x / valid * 1e4) / 1e4 : 0, margin: top ? top.x - second : 0, tie, final: !!(N.n && node.n >= N.n), st: 'auto', at: admin.firestore.FieldValue.serverTimestamp() };
    await ref.set(doc); out.push(shape(doc));
  }
  return out;
}
async function list(e) { const s = await fs().collection('winners').where('e', '==', e).get(); return s.docs.map(d => shape(d.data())).sort((a, b) => (a.r < b.r ? -1 : 1)); }
/** root confirms the recorded winner (cid omitted) or names a different one (cid given); either way the row is locked as confirmed. */
async function set(e, r, cid) {
  const el = await S.getElection(e, { fresh: true }), race = el.races[r]; if (!race) throw E.notFound('No such race');
  const ref = fs().collection('winners').doc(docId(e, r)), cur = await ref.get(), base = cur.exists ? cur.data() : { e, r, pos: race.pos, lv: race.lv, cd: race.cd, party: el.party, v: 0, valid: 0, pct: 0, margin: 0, tie: false, final: false };
  const pick = cid ? race.cands.find(c => c.id === cid) : race.cands.find(c => c.id === base.cid); if (!pick) throw E.badRequest('Pick the winner');
  await ref.set({ ...base, n: pick.n, cid: pick.id, tie: false, st: 'confirmed', at: admin.firestore.FieldValue.serverTimestamp() }); return { ok: true };
}
async function clear(e, r) { await fs().collection('winners').doc(docId(e, r)).delete(); return { ok: true }; }
module.exports = { compute, list, set, clear };

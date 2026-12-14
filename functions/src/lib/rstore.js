'use strict';
/* Results storage helpers: caches, election/roster/agent lookups, the ONE transactional append path, RTDB sync.
 * There is deliberately no function anywhere that updates or deletes a ledger entry. */
const admin = require('firebase-admin');
const { E, AppError } = require('./errors');
const secrets = require('./secrets');
const C = require('./results');

const fs = () => admin.firestore(), rt = () => admin.database();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let _key = null;
const KEY = () => _key || (_key = C.deriveKey(secrets.ID_PEPPER.value()));

const cache = new Map();
async function memo(key, ttl, fn) {
  const c = cache.get(key); if (c && Date.now() - c.t < ttl) return c.v;
  const v = await fn(); cache.set(key, { t: Date.now(), v }); if (cache.size > 300) cache.delete(cache.keys().next().value); return v;
}
const bust = prefix => { for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k); };

async function getElection(e, { fresh } = {}) {
  if (!C.ID.e.test(String(e || ''))) throw E.badRequest('Bad election id');
  if (fresh) bust('el:' + e);
  const el = await memo('el:' + e, 30000, async () => { const s = await fs().collection('elections').doc(e).get(); return s.exists ? s.data() : null; });
  if (!el) throw E.notFound('Election not found');
  return el;
}
/** roster rows: {stationId: {n, w, reg}} for one constituency. Immutable once the election is open. */
const getRoster = (e, c) => memo(`ro:${e}:${c}`, 60000, async () => { const s = await fs().collection('rosters').doc(`${e}_${c}`).get(); return s.exists ? s.data().rows : null; });
const regOfScope = (e, lv, cd) => memo(`rg:${e}:${lv}:${cd}`, 300000, async () => ((await rt().ref(`res/${e}/N/${lv}/${cd}`).once('value')).val() || {}).reg || 0);

/** Agent/tally record, read fresh every time so a freeze takes effect on the very next call. */
async function agentRec(user) {
  const ek = user.claims && user.claims.ek;
  if (!ek) throw E.forbidden('No assignment on this account');
  const rec = (await rt().ref(`adm/agents/${ek}`).once('value')).val();
  if (!rec || rec.role !== user.role) throw E.forbidden('No assignment on this account');
  if (rec.uid && rec.uid !== user.uid) throw E.forbidden();
  if (rec.st === 'frozen') throw new AppError(403, 'FROZEN', 'Your account is frozen by HQ. Contact your supervisor.');
  return rec;
}

async function pushRt(e, d, extra) {
  const upd = {};
  for (const [p, n] of Object.entries(d.inc)) upd[p] = admin.database.ServerValue.increment(n);
  Object.assign(upd, d.set, extra || {});
  if (!Object.keys(upd).length) return true;
  for (let i = 0; ; i++) {
    try { await rt().ref().update(upd); return true; }
    catch (err) { if (i >= 2) { console.error('rtdb sync failed', e, err.message); return false; } await sleep(150 * (i + 1)); }
  }
}
async function pushHead(e, en) {
  const head = { seq: en.seq, h: en.hash, t: en.c.t };
  try { await rt().ref(`res/${e}/head`).transaction(cur => (cur && cur.seq >= en.seq ? undefined : head)); } catch (err) { console.error('head sync', err.message); }
}

/** Create-only append inside a transaction body. `hd` is the chain head snapshot read in the same transaction. */
function append(tx, key, e, hd, core) {
  const h = hd.data(), seq = h.seq + 1, en = C.mkEntry(key, e, seq, h.hash, { ...core, t: Date.now() });
  tx.create(fs().collection('ledger').doc(C.ledgerId(e, seq)), en);   // create() fails if that seq already exists: no overwrite possible
  tx.update(fs().collection('chain').doc(e), { seq, hash: en.hash });
  return en;
}

/** Control events (root/system only): exclude | restore | reopen | hold | release. Values are never edited: derived roll-ups are
 * adjusted by an exact opposite delta, and the event itself is chained into the public ledger. */
async function applyEvent({ e, r, uk, ev, why, by }) {
  const key = KEY(), slotRef = fs().collection('slots').doc(C.slotId(e, r, uk)), headRef = fs().collection('chain').doc(e);
  const out = await fs().runTransaction(async tx => {
    const [sl, hd] = await Promise.all([tx.get(slotRef), tx.get(headRef)]);
    if (!hd.exists) throw E.conflict('Election is not open');
    if (hd.data().st === 'sealed') throw E.conflict('Election is sealed: nothing can change');
    const s = sl.exists ? sl.data() : null;
    let next, srcSeq = null;
    if (ev === 'exclude') { if (!s || s.state !== 'sealed') throw E.conflict('Only a sealed result can be excluded'); next = { ...s, state: 'excluded', exWhy: why }; srcSeq = s.seq; }
    else if (ev === 'restore') { if (!s || s.state !== 'excluded') throw E.conflict('Only an excluded result can be restored'); next = { ...s, state: 'sealed', exWhy: null }; srcSeq = s.seq; }
    else if (ev === 'reopen') { if (!s || s.state !== 'excluded') throw E.conflict('Exclude the result first; only an excluded slot can be reopened'); next = { e, r, uk, state: 'open', v: s.v + 1, by: null, h: null, seq: null, prevSeq: s.seq }; srcSeq = s.seq; }
    else if (ev === 'hold') { if (s && s.state !== 'open') throw E.conflict('Only a unit with no sealed result can be put on hold (exclude a sealed one instead)'); next = { e, r, uk, ...(s || { v: 1 }), state: 'held', hWhy: why }; }
    else if (ev === 'release') { if (!s || s.state !== 'held') throw E.conflict('Not on hold'); next = { ...s, state: 'open', hWhy: null }; }
    else throw E.badRequest('Unknown action');
    const src = srcSeq ? await tx.get(fs().collection('ledger').doc(C.ledgerId(e, srcSeq))) : null;
    const en = append(tx, key, e, hd, { k: 'x', ev, e, r, uk, why, by, ref: srcSeq });
    tx.set(slotRef, next);
    return { en, src: src && src.data().c };
  });
  const d = C.eventDelta(ev, out.src, { e, r, uk });
  const ok = await pushRt(e, d);
  await pushHead(e, out.en);
  return { seq: out.en.seq, synced: ok };
}

/** Free a stream claim (only while nothing has been sealed for it). expectEk=null means staff override. */
async function releaseClaim(e, st, sn, expectEk) {
  const uk = C.unitKey({ k: 's', st, sn });
  if ((await rt().ref(`res/${e}/u/${uk}`).once('value')).val()) throw E.conflict('Results already exist for this stream: ask HQ to exclude them first');
  let held = false; // the first run sees null (nothing cached): return null, not undefined, so the real claim is fetched
  const tx = await rt().ref(`res/${e}/cl/${st}/${sn}`).transaction(cur => { held = cur !== null; return cur === null || !expectEk || cur === expectEk ? null : undefined; });
  return tx.committed && held;
}

module.exports = { releaseClaim, fs, rt, KEY, memo, bust, getElection, getRoster, regOfScope, agentRec, pushRt, pushHead, append, applyEvent, sleep };

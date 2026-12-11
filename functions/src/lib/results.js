'use strict';
/* Results engine core (pure: no Firestore/RTDB calls, so it is fully unit-tested).
 * LEDGER: every sealed result, tally and control event is one immutable entry in a per-election hash chain:
 *   hash = sha256(prevHash | canonical(core)),  sig = HMAC(serverKey, hash).
 * Anyone holding the public chain can detect an altered or removed entry; only the server can have produced a valid sig.
 * ROLL-UPS (RTDB) are DERIVED from the ledger and can be rebuilt from it at any time (see rebuild). */
const crypto = require('crypto');
const geoData = require('../shared/geo-nakuru');

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest('hex');
const deriveKey = pepper => crypto.createHmac('sha256', String(pepper)).update('dcp-results-v1').digest();   // no extra secret to manage
const pseud = (key, uid) => hmac(key, 'by:' + uid).slice(0, 12);   // public ledger shows a pseudonym, never a Firebase uid
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const genesis = e => sha('DCP-RESULTS-GENESIS:' + e);
const entryHash = (prev, core) => sha(prev + '|' + canon(core));
const mkEntry = (key, e, seq, prev, core) => { const hash = entryHash(prev, core); return { e, seq, prev, hash, sig: hmac(key, hash), c: core }; };

/** Walk entries (ascending, contiguous from 1). Returns {ok, seq, hash, bad?}. keyForSig optional (server-side check). */
function verifyChain(e, entries, key) {
  let prev = genesis(e), seq = 0;
  for (const en of entries) {
    if (en.seq !== seq + 1) return { ok: false, bad: en.seq, why: 'GAP' };
    if (en.prev !== prev) return { ok: false, bad: en.seq, why: 'PREV' };
    if (en.hash !== entryHash(prev, en.c)) return { ok: false, bad: en.seq, why: 'HASH' };
    if (key && !safeEq(en.sig, hmac(key, en.hash))) return { ok: false, bad: en.seq, why: 'SIG' };
    prev = en.hash; seq = en.seq;
  }
  return { ok: true, seq, hash: prev };
}

/* ---------- step token: stateless double-entry (no Firestore write for the first entry) ---------- */
const b64 = s => Buffer.from(s).toString('base64url');
function signStep(key, p) { const body = b64(JSON.stringify(p)); return body + '.' + hmac(key, 'step:' + body); }
function readStep(key, tok) {
  const i = String(tok || '').indexOf('.'); if (i < 1) return null;
  const body = tok.slice(0, i), sig = tok.slice(i + 1);
  if (!safeEq(sig, hmac(key, 'step:' + body))) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch (e) { return null; }
}

/* ---------- geography (ward -> constituency -> county) ---------- */
const WARD = {}, CONST = {}, CONST_WARDS = {}, WARD_NAME = {};
for (const [kc, , cons] of geoData.counties) for (const [cc, , wards] of cons) { CONST[cc] = kc; CONST_WARDS[cc] = wards.map(w => w[0]); for (const w of wards) { WARD[w[0]] = cc; WARD_NAME[w[0]] = w[1]; } }
const LV = { s: 0, w: 1, c: 2, k: 3, n: 4 }, UP = ['w', 'c', 'k', 'n'];
const RACE_LV = { ward: 'w', const: 'c', county: 'k', national: 'n' };
const chainOf = (lv, cd) => { const o = {}; if (lv === 'w') { o.w = cd; o.c = WARD[cd]; } else if (lv === 'c') o.c = cd; else if (lv === 'k') o.k = cd; if (o.c) o.k = CONST[o.c]; o.n = 'KE'; return o; };
const stationInRace = (race, st) => { const ch = { w: st.w, c: st.c, k: CONST[st.c], n: 'KE' }; return ch[race.lv] === race.cd; };
const unitInRace = (race, u) => { if (u.k !== 't') return false; const ch = chainOf(u.lv, u.cd); return LV[u.lv] <= LV[race.lv] && ch[race.lv] === race.cd && (u.lv === 'w' ? !!WARD[u.cd] : u.lv === 'c' ? !!CONST[u.cd] : u.lv === 'k' ? /^\d{3}$/.test(u.cd) : false); };
/** a tally officer assigned a constituency may also key that constituency's wards */
const tallyAllowed = (scp, u) => Array.isArray(scp) && (scp.includes(`${u.lv}:${u.cd}`) || (u.lv === 'w' && scp.includes(`c:${WARD[u.cd]}`)));

const ID = { e: /^[pg][a-z0-9]{2,11}$/, r: /^[a-z0-9]{2,12}$/, st: /^[A-Za-z0-9_-]{3,24}$/ };
/** stream label inside a centre: '5' and '05' are the same stream; letters allowed (e.g. 'A') */
const normSn = s => { s = String(s == null ? '' : s).trim().toUpperCase(); if (/^\d{1,2}$/.test(s)) return s.padStart(2, '0'); return /^[A-Z0-9]{1,4}$/.test(s) ? s : null; };
function normUnit(u) {
  u = u || {};
  if (u.k === 's' && ID.st.test(String(u.st)) && normSn(u.sn)) return { k: 's', st: String(u.st), sn: normSn(u.sn) };
  if (u.k === 't' && ['w', 'c', 'k'].includes(u.lv) && /^\d{3,4}$/.test(String(u.cd))) return { k: 't', lv: u.lv, cd: String(u.cd) };
  return null;
}
const unitKey = u => (u.k === 's' ? `S-${u.st}_${u.sn}` : `T-${u.lv}-${u.cd}`);
const slotId = (e, r, uk) => `${e}_${r}_${uk}`;
const ledgerId = (e, seq) => `${e}_${String(seq).padStart(8, '0')}`;

/* ---------- RTDB deltas. inc: additive paths; set: absolute paths (null removes). ---------- */
const flat = (base, o, out) => { for (const [k, v] of Object.entries(o)) { if (v && typeof v === 'object') flat(`${base}/${k}`, v, out); else out[`${base}/${k}`] = v; } return out; };
function nodeSet(base, c) { // station or tally node (absolute values, kept even when excluded so admins can still inspect them)
  const o = { ct: c.st || null, sn: c.sn || null, w: c.w || c.cd || null, reg: c.reg || 0, cast: c.f.cast, rej: c.f.rej, valid: c.f.valid, v: c.f.votes, t: c.t };
  if (c.fl && c.fl.length) o.fl = c.fl.join(',');
  return flat(base, o, {});
}
const base = c => `res/${c.e}/d/${c.r}`;
const nodePath = c => (c.k === 's' ? `${base(c)}/s/${c.st}_${c.sn}` : `${base(c)}/t/${c.lv}/${c.cd}`);
const statusPath = c => `res/${c.e}/u/${c.uk}/${c.r}`;
/** Station contribution to w/c/k/n roll-ups, up to the race level. sign=+1 add, -1 remove. */
function incFor(c, sign) {
  const inc = {}; if (c.k !== 's') return inc;
  const codes = { w: c.w, c: c.cn, k: CONST[c.cn], n: 'KE' }, top = LV[c.rl];
  const add = (p, n) => { if (n) inc[p] = (inc[p] || 0) + sign * n; };
  for (const lv of UP) if (LV[lv] <= top) {
    const p = `${base(c)}/${lv}/${codes[lv]}`;
    add(`${p}/n`, 1); add(`${p}/reg`, c.reg); add(`${p}/cast`, c.f.cast); add(`${p}/rej`, c.f.rej); add(`${p}/valid`, c.f.valid);
    for (const [id, n] of Object.entries(c.f.votes)) add(`${p}/v/${id}`, n);
  }
  return inc;
}
/** What RTDB must change when `ev` happens to a unit whose sealed core is `src` (null for hold/release). */
function eventDelta(ev, src, ctx) {
  const inc = {}, set = {};
  if (ev === 'seal') { Object.assign(inc, incFor(src, +1)); Object.assign(set, nodeSet(nodePath(src), src)); set[statusPath(src)] = 1; if (src.fl && src.fl.length) set[`res/${src.e}/fl/${src.r}/${src.uk}`] = src.fl.join(','); }
  else if (ev === 'exclude') { Object.assign(inc, incFor(src, -1)); set[`${nodePath(src)}/x`] = 1; set[statusPath(src)] = 2; }
  else if (ev === 'restore') { Object.assign(inc, incFor(src, +1)); set[`${nodePath(src)}/x`] = null; set[statusPath(src)] = 1; }
  else if (ev === 'reopen') { set[nodePath(src)] = null; set[statusPath(src)] = null; set[`res/${src.e}/fl/${src.r}/${src.uk}`] = null; }
  else if (ev === 'hold') set[`res/${ctx.e}/u/${ctx.uk}/${ctx.r}`] = 3;
  else if (ev === 'release') set[`res/${ctx.e}/u/${ctx.uk}/${ctx.r}`] = null;
  return { inc, set };
}

/** Rebuild every derived RTDB leaf (res/{e}/d, u, fl) from the ledger alone. Returns a flat {path: value} map without zeros. */
function rebuild(entries) {
  const units = new Map();
  for (const { c } of entries) {
    if (c.k === 's' || c.k === 't') units.set(`${c.r}|${c.uk}`, { st: 'ok', src: c, hold: false });
    else if (c.k === 'x' && c.uk) {
      const id = `${c.r}|${c.uk}`, u = units.get(id) || { st: 'none', src: null, hold: false }; units.set(id, u);
      if (c.ev === 'exclude') u.st = 'ex'; else if (c.ev === 'restore') u.st = 'ok';
      else if (c.ev === 'reopen') { u.st = 'none'; u.src = null; } else if (c.ev === 'hold') u.hold = true; else if (c.ev === 'release') u.hold = false;
      u.ctx = { e: c.e, r: c.r, uk: c.uk };
    }
  }
  const out = {}, put = (inc, set) => { for (const [p, n] of Object.entries(inc)) out[p] = (out[p] || 0) + n; for (const [p, v] of Object.entries(set)) { if (v === null) { for (const k of Object.keys(out)) if (k.startsWith(p + '/')) delete out[k]; delete out[p]; } else out[p] = v; } };
  for (const u of units.values()) {
    if (u.src && (u.st === 'ok' || u.st === 'ex')) { put(...Object.values(eventDelta('seal', u.src))); if (u.st === 'ex') put(...Object.values(eventDelta('exclude', u.src))); }
    else if (u.hold && u.ctx) put(...Object.values(eventDelta('hold', null, u.ctx)));
  }
  for (const k of Object.keys(out)) if (out[k] === 0) delete out[k];
  return out;
}
/** Flatten an RTDB snapshot (nested) into the same path map, dropping zeros, so it can be compared with rebuild(). */
function flatten(prefix, tree) { const out = flat(prefix, tree || {}, {}); for (const k of Object.keys(out)) if (out[k] === 0 || out[k] == null) delete out[k]; return out; }
function compare(want, have) {
  const bad = []; for (const k of new Set([...Object.keys(want), ...Object.keys(have)])) if (want[k] !== have[k]) bad.push({ path: k, want: want[k] === undefined ? null : want[k], have: have[k] === undefined ? null : have[k] });
  return bad;
}

module.exports = { sha, hmac, deriveKey, pseud, safeEq, canon, genesis, entryHash, mkEntry, verifyChain, signStep, readStep,
  WARD, CONST, CONST_WARDS, WARD_NAME, LV, UP, RACE_LV, chainOf, stationInRace, unitInRace, tallyAllowed, ID, normSn, normUnit, unitKey, slotId, ledgerId,
  incFor, nodeSet, nodePath, statusPath, eventDelta, rebuild, flatten, compare };

'use strict';
/* Simple election setup: the UI sends plain choices (type, places, positions, names, a pasted table); this file does all the
 * coding: race ids, levels, codes, candidate ids, party marking, centre ids, ward matching, primary winners carried into the general. */
const admin = require('firebase-admin');
const { E } = require('../lib/errors');
const { requireRole } = require('../lib/auth');
const { guard } = require('../lib/flags');
const { audit } = require('../lib/audit');
const C = require('../lib/results');
const S = require('../lib/rstore');
const W = require('../lib/winners');
const A = require('./resultsAdmin');
const geo = require('../shared/geo-nakuru');
const { fs } = S;

/* display order = importance order on the big screen */
const POS = { pres: { label: 'President', lv: 'n', rank: 1 }, gov: { label: 'Governor', lv: 'k', rank: 2 }, sen: { label: 'Senator', lv: 'k', rank: 3 }, wr: { label: 'Woman Representative', lv: 'k', rank: 4 }, mp: { label: 'Member of National Assembly (MP)', lv: 'c', rank: 5 }, mca: { label: 'Member of County Assembly (MCA)', lv: 'w', rank: 6 } };
const CN = {}, KN = {}, CK = {}, WN = {}; for (const [kc, kn, cons] of geo.counties) { KN[kc] = kn; for (const [cc, cn, ws] of cons) { CN[cc] = cn; CK[cc] = kc; for (const w of ws) WN[w[0]] = w[1]; } }
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const rootOnly = ctx => { requireRole(ctx.user, ['root']); guard(ctx.flags, { feature: null, mutating: true, role: 'root' }); };
const raceKey = (k, cd) => (k === 'pres' ? 'pres' : k + cd);
const placeName = (k, cd) => (k === 'mp' ? CN[cd] : k === 'mca' ? WN[cd] : k === 'pres' ? 'Kenya' : KN[cd]);

function catalog() {
  return { positions: Object.entries(POS).map(([k, p]) => ({ k, label: p.label, lv: p.lv })),
    consts: Object.keys(CN).map(c => ({ c, n: CN[c], k: CK[c], kn: KN[CK[c]], wards: C.CONST_WARDS[c].map(w => ({ w, n: WN[w] })) })), };
}
/* "1. Jane Wanjiku, DCP" -> { n, p }  (party after the last comma, optional) */
function parseNames(text, ownParty, general) {
  const out = [];
  for (let line of String(text || '').split(/\r?\n/)) {
    line = line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim(); if (!line) continue;
    let n = line, p = '';
    if (general && line.includes(',')) { const i = line.lastIndexOf(','); n = line.slice(0, i).trim(); p = line.slice(i + 1).trim(); }
    out.push({ n: clean(n, 60), p: clean(p, 20), o: general ? (!p || p.toLowerCase() === ownParty.toLowerCase()) : true });
  }
  return out;
}
/** Build the races object the engine wants from plain choices. Returns { races, warnings, filled }. */
async function buildRaces(type, party, body) {
  const general = type === 'general', want = Array.isArray(body.races) ? body.races : [], races = {}, warnings = [], filled = [];
  const winners = {}; if (general && body.fromPrimary) for (const w of await W.list(String(body.fromPrimary))) if (w.n) winners[w.r] = w;
  for (const x of want) {
    const k = String(x.k || ''), cd = k === 'pres' ? 'KE' : String(x.cd || ''), p = POS[k]; if (!p) throw E.badRequest('Unknown position');
    const okCd = k === 'mp' ? CN[cd] : k === 'mca' ? WN[cd] : k === 'pres' ? true : KN[cd]; if (!okCd) throw E.badRequest(`Unknown place for ${p.label}`);
    const id = raceKey(k, cd), cands = parseNames(x.lines, party, general), w = winners[id];
    if (w && !cands.some(c => c.n.toLowerCase() === w.n.toLowerCase())) { cands.unshift({ n: w.n, p: party, o: true }); filled.push({ r: id, n: w.n }); }
    if (general) for (const c of cands) if (c.o) c.p = party;
    if (!cands.length) { warnings.push(`${p.label}, ${placeName(k, cd)}: no candidates yet`); continue; }
    if (general && !cands.some(c => c.o)) { warnings.push(`${p.label}, ${placeName(k, cd)}: no ${party} candidate (no primary winner found)`); continue; }
    races[id] = { pos: k === 'pres' ? 'President' : `${p.label.replace(/ \(.*/, '')}, ${placeName(k, cd)}`, lv: p.lv, cd, cands };
  }
  return { races: Object.keys(races).length ? A.cleanRaces(type, party, races) : {}, warnings, filled };
}
const newId = type => `${type[0]}${String(new Date().getFullYear()).slice(2)}${Math.floor(Math.random() * 46656).toString(36).padStart(3, '0')}`;

async function draft(ctx, body, save) {
  const type = body.type === 'general' ? 'general' : 'primary', party = clean(body.party, 20) || 'DCP', opts = body.opts || {};
  const consts = [...new Set((Array.isArray(body.consts) ? body.consts : []).map(String))]; if (!consts.length || consts.some(c => !CN[c])) throw E.badRequest('Tick at least one constituency');
  const { races, warnings, filled } = await buildRaces(type, party, body), nCands = Object.values(races).reduce((a, r) => a + r.cands.length, 0);
  const name = clean(body.name, 80) || `${party} ${type === 'primary' ? 'Primaries' : 'General Election'} ${new Date().getFullYear() + (new Date().getMonth() > 8 ? 1 : 0)}`;
  const summary = { name, type, races: Object.keys(races).length, candidates: nCands, consts: consts.length, warnings, filled };
  if (!save) return { ok: true, dry: true, ...summary };
  rootOnly(ctx); if (!summary.races) throw E.badRequest('Add at least one race with candidates'); if (warnings.length && body.force !== true) throw E.badRequest('Fix the warnings first or press "Create anyway"');
  const doc = { type, name, party, requirePhoto: opts.photo !== false, consts, races, opts: { ns: Math.min(40, Math.max(1, Math.round(Number(opts.ns) || 1))) }, from: body.fromPrimary ? String(body.fromPrimary) : null, state: 'draft' };
  let e = String(body.e || '');
  if (e) { const cur = await S.getElection(e, { fresh: true }); if (cur.state !== 'draft') throw E.conflict('Only a draft election can be changed'); if (cur.type !== type) throw E.conflict('Type cannot change'); await fs().collection('elections').doc(e).update({ ...doc, id: e }); }
  else for (let i = 0; i < 8 && !e; i++) { const id = newId(type); try { await fs().collection('elections').doc(id).create({ ...doc, id, by: ctx.user.uid, at: admin.firestore.FieldValue.serverTimestamp() }); e = id; } catch (x) { if (i === 7) throw E.conflict('Could not pick an id, try again'); } }
  S.bust('el:' + e); await audit(ctx, 'results.setup.draft', e, { type, races: summary.races }); return { ok: true, e, ...summary };
}

/* ---------- centres: paste / upload / grid -> roster ---------- */
const norm = s => String(s || '').toLowerCase().replace(/\bward\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function splitLine(l, d) { if (d === '\t') return l.split('\t').map(s => s.trim()); const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === d && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; } out.push(cur.trim()); return out; }
const toInt = s => { const t = String(s).replace(/[\s,'’]/g, ''); return /^\d+$/.test(t) ? Number(t) : NaN; };
/** text or rows -> clean roster rows for one constituency. Order of columns does not matter: ward = the cell that matches a ward, numbers = registered (then streams), the rest = name. */
function parseCentres(c, input, existing, defNs) {
  const wards = C.CONST_WARDS[c], byKey = {}; for (const w of wards) { byKey[w] = w; byKey[norm(WN[w])] = w; }
  const errors = [], raw = [];
  if (Array.isArray(input.rows)) input.rows.forEach((r, i) => raw.push({ i: i + 1, st: String(r.st || ''), n: String(r.n || ''), w: String(r.w || ''), reg: toInt(r.reg), ns: r.ns == null || r.ns === '' ? NaN : toInt(r.ns) }));
  else {
    const lines = String(input.text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean), d = lines.some(l => l.includes('\t')) ? '\t' : lines.some(l => l.includes(';') && !l.includes(',')) ? ';' : ',';
    lines.forEach((l, i) => {
      const cells = splitLine(l, d).filter(x => x !== ''); if (i === 0 && /name|centre|center|ward|registered|voters/i.test(l) && !cells.some(x => /^\d[\d,]*$/.test(x))) return;
      let w = '', nums = [], name = [];
      for (const cell of cells) { const k = byKey[cell] || byKey[norm(cell)]; if (k && !w) w = k; else if (!isNaN(toInt(cell))) nums.push(toInt(cell)); else name.push(cell); }
      raw.push({ i: i + 1, st: '', n: name.join(' '), w, reg: nums[0], ns: nums[1] != null && nums[1] <= 40 ? nums[1] : NaN });
    });
  }
  if (!raw.length) errors.push({ line: 0, msg: 'Nothing to read. Paste one centre per line: name, ward, registered voters.' });
  if (raw.length > 800) errors.push({ line: 0, msg: 'Max 800 centres at a time. Upload ward by ward.' });
  const cur = existing || {}, used = new Set(Object.keys(cur)), seq = {}, byName = {};
  for (const [st, r] of Object.entries(cur)) { byName[`${r.w}|${norm(r.n)}`] = st; const m = /-(\d+)$/.exec(st); if (m) seq[r.w] = Math.max(seq[r.w] || 0, +m[1]); }
  const rows = {}, seen = new Set();
  for (const x of raw) {
    const where = `line ${x.i}`; let w = x.w;
    if (!w) { errors.push({ line: x.i, msg: `${where}: ward not recognised. Use a ward of ${CN[c]}: ${wards.map(k => WN[k]).join(', ')}` }); continue; }
    if (!x.n || x.n.length < 2) { errors.push({ line: x.i, msg: `${where}: centre name missing` }); continue; }
    if (!Number.isInteger(x.reg) || x.reg < 1 || x.reg > 100000) { errors.push({ line: x.i, msg: `${where} (${x.n}): registered voters must be a number from 1 to 100,000` }); continue; }
    const key = `${w}|${norm(x.n)}`; if (seen.has(key)) { errors.push({ line: x.i, msg: `${where}: ${x.n} appears twice in ${WN[w]}` }); continue; } seen.add(key);
    let st = x.st && C.ID.st.test(x.st) ? x.st : byName[key];
    if (!st) { let n = seq[w] || 0; do { n++; st = `${w}-${String(n).padStart(2, '0')}`; } while (used.has(st) || rows[st]); seq[w] = n; }
    used.add(st); rows[st] = { n: clean(x.n, 70), w, reg: x.reg, ns: Number.isInteger(x.ns) && x.ns >= 1 ? x.ns : (cur[st] && cur[st].ns) || defNs };
  }
  const sum = {}; for (const r of Object.values(rows)) { const s = sum[r.w] || (sum[r.w] = { n: 0, reg: 0 }); s.n++; s.reg += r.reg; }
  return { rows, errors, wards: sum, centres: Object.keys(rows).length, registered: Object.values(rows).reduce((a, r) => a + r.reg, 0) };
}
async function centres(ctx, body, save) {
  const e = String(body.e || ''), c = String(body.c || ''), el = await S.getElection(e, { fresh: true }); if (!CN[c] || !el.consts.includes(c)) throw E.badRequest('That constituency is not part of this election');
  const merge = body.mode === 'merge', cur = merge || Array.isArray(body.rows) ? (await S.getRoster(e, c)) || {} : {}, p = parseCentres(c, body, Array.isArray(body.rows) ? {} : cur, (el.opts && el.opts.ns) || 1);
  const rows = merge && !Array.isArray(body.rows) ? { ...cur, ...p.rows } : p.rows;
  if (Array.isArray(body.rows)) { /* grid: ids come from the rows themselves; centres not sent are dropped */ }
  const wardTotals = {}; for (const r of Object.values(rows)) { const s = wardTotals[r.w] || (wardTotals[r.w] = { n: 0, reg: 0 }); s.n++; s.reg += r.reg; }
  const res = { ok: !p.errors.length, errors: p.errors, wards: wardTotals, centres: Object.keys(rows).length, registered: Object.values(rows).reduce((a, r) => a + r.reg, 0), added: p.centres };
  if (!save) return { ...res, dry: true, preview: Object.entries(rows).slice(0, 400).map(([st, r]) => ({ st, ...r })) };
  requireRole(ctx.user, ['root', 'special']); if (p.errors.length) throw E.badRequest(p.errors[0].msg);
  await A.roster(ctx, { action: 'set', e, c, rows: Object.entries(rows).map(([st, r]) => ({ st, n: r.n, w: r.w, reg: r.reg, ns: r.ns })) });
  return res;
}
/** one screen to answer "can I open this election?" */
async function ready(e) {
  const el = await S.getElection(e, { fresh: true }), out = { e, name: el.name, state: el.state, consts: [], ok: true };
  for (const c of el.consts) { const ro = (await S.getRoster(e, c)) || {}, n = Object.keys(ro).length, reg = Object.values(ro).reduce((a, r) => a + r.reg, 0), wards = C.CONST_WARDS[c].filter(w => !Object.values(ro).some(r => r.w === w)).map(w => WN[w]); out.consts.push({ c, n: CN[c], centres: n, registered: reg, emptyWards: wards }); if (!n) out.ok = false; }
  out.races = Object.keys(el.races).length; return out;
}

async function setup(ctx, body) {
  requireRole(ctx.user, ['root', 'special']);
  switch (String(body.action || 'meta')) {
    case 'meta': { const s = await fs().collection('elections').orderBy('at', 'desc').limit(20).get(); return { ...catalog(), elections: s.docs.map(d => { const x = d.data(); return { e: x.id, name: x.name, type: x.type, state: x.state, consts: x.consts, demo: !!x.demo }; }).filter(x => !x.demo) }; }
    case 'check': return draft(ctx, body, false);
    case 'save': return draft(ctx, body, true);
    case 'centresCheck': return centres(ctx, body, false);
    case 'centresSave': return centres(ctx, body, true);
    case 'ready': return ready(String(body.e || ''));
    case 'winners': return { rows: await W.list(String(body.e || '')) };
    case 'winnersCompute': rootOnly(ctx); return { rows: await W.compute(String(body.e || '')) };
    case 'winnerSet': rootOnly(ctx); await audit(ctx, 'results.winner', `${body.e}/${body.r}`, { cid: body.cid || 'confirm' }); return W.set(String(body.e || ''), String(body.r || ''), body.cid ? String(body.cid) : null);
    default: throw E.badRequest('Unknown action');
  }
}
module.exports = { setup, parseCentres, parseNames, buildRaces, POS };

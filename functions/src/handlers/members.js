'use strict';
/* Members: admin batch registration (also used by Excel import and the offline outbox), self registration,
 * reconciliation (Google account <-> admin-registered record by ID + DOB), listing, update, export, quarantine.
 * members/{idHash} — the doc id IS the blind index, so uniqueness costs no extra read or write. */
const admin = require('firebase-admin');
const { FieldValue } = admin.firestore;
const V = require('../shared/validate');
const { create: createGeo } = require('../shared/geo');
const geoData = require('../shared/geo-nakuru');
const secrets = require('../lib/secrets');
const engage = require('../lib/engage');
const { hmacHex, makeCipher, safeEqual, refCode } = require('../lib/crypto');
const live = require('../lib/live');
const points = require('../lib/points');
const { guard } = require('../lib/flags');
const { E } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { enforce } = require('../lib/ratelimit');
const { verifyTurnstile } = require('../lib/turnstile');
const { tracer } = require('../lib/trace');
const { requireRole, requireRecentAuth } = require('../lib/auth');

const db = () => admin.firestore();
const col = () => db().collection('members');
const byUid = uid => db().collection('byUid').doc(uid);   // one membership per Google account, enforced atomically
const rtdb = () => admin.database();
const isExists = e => e && (e.code === 6 || e.code === 'already-exists');
const cipher = () => makeCipher(secrets.DATA_KEYS.value());
const idHash = id => hmacHex(secrets.ID_PEPPER.value(), 'id', id);
const phoneHash = p => hmacHex(secrets.ID_PEPPER.value(), 'ph', p);

let geoCache = null, geoKey = '', geoAt = 0;
async function geoFor(flags) {
  const k = JSON.stringify(flags.scope);
  if (!geoCache || geoKey !== k) { geoCache = createGeo(geoData, flags.scope); geoKey = k; geoAt = 0; }
  if (Date.now() - geoAt > 60000) { // party-managed villages live in RTDB public/villages/{wardCode}/{key}=name
    try { const s = await rtdb().ref('public/villages').once('value'); s.forEach(w => w.forEach(v => geoCache.addVillage(w.key, v.val()))); } catch (e) { /* keep bundled list */ }
    geoAt = Date.now();
  }
  return geoCache;
}
const displayName = v => `${v.otherNames.split(' ')[0][0]}${v.otherNames.split(' ')[0].slice(1).toLowerCase()} ${v.surname[0]}.`;
const maskId = id => '*'.repeat(id.length - 3) + id.slice(-3);

function buildDoc(v, meta, h, c) {
  return {
    cid: meta.cid || null, idEnc: c.encrypt(v.idNo, h), dobEnc: c.encrypt(v.dob, h),
    phoneEnc: v.phone ? c.encrypt(v.phone, h) : '', phoneHash: v.phone ? phoneHash(v.phone) : '',
    idMask: maskId(v.idNo), phoneMask: v.phone ? v.phone.slice(0, 6) + '•••' + v.phone.slice(-3) : '',
    surname: v.surname, otherNames: v.otherNames, searchKey: v.surname.toLowerCase(), yob: +v.dob.slice(0, 4), sex: v.sex, pwd: v.pwd,
    countyCode: v.countyCode, constCode: v.constCode, wardCode: v.wardCode, village: v.village || '', regDate: v.regDate,
    source: v.source, batchId: meta.batchId || null, sheetNo: meta.sheetNo || null, rowNo: meta.rowNo || null,
    status: 'active', uid: meta.uid || null, linkedAt: meta.uid ? FieldValue.serverTimestamp() : null,
    createdBy: meta.createdBy || null, createdAt: FieldValue.serverTimestamp(), v: 1
  };
}
const publicRow = (id, d) => ({
  mid: id, idMask: d.idMask, phoneMask: d.phoneMask, surname: d.surname, otherNames: d.otherNames, sex: d.sex, yob: d.yob, pwd: d.pwd,
  wardCode: d.wardCode, village: d.village, regDate: d.regDate, source: d.source, batchId: d.batchId, linked: !!d.uid, status: d.status
});

/* ---------- admin batch (root + special) ---------- */
async function registerBatch(ctx, body) {
  const { user, flags } = ctx;
  requireRole(user, ['root', 'special']);
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length || items.length > 50) throw E.badRequest('Send 1 to 50 records per batch');
  const source = body.source === 'import' ? 'import' : 'admin';
  guard(flags, { feature: source === 'import' ? 'import' : 'adminRegister', mutating: true, role: user.role });
  await enforce(`reg:${user.uid}`, 600, 60);
  const g = await geoFor(flags), c = cipher(), def = body.defaults || {};
  const results = [], delta = {}, feed = [];
  await Promise.all(items.map(async it => {
    const r = V.validateMember(it, { geo: g, defaults: def, minRegDate: flags.minRegDate });
    if (!r.ok) return results.push({ cid: it.cid, status: 'invalid', errors: r.errors });
    const v = { ...r.value, source }, h = idHash(v.idNo);
    try {
      await col().doc(h).create(buildDoc(v, { cid: it.cid, batchId: body.batchId, sheetNo: it.sheetNo || body.sheetNo, rowNo: it.rowNo, createdBy: user.uid }, h, c));
      live.merge(delta, live.statsDelta(v, 1)); feed.push({ dn: displayName(v), w: v.wardCode });
      results.push({ cid: it.cid, status: 'ok', warnings: r.warnings });
    } catch (e) {
      if (!isExists(e)) throw e;
      const ex = (await col().doc(h).get()).data() || {};
      if (ex.cid && ex.cid === it.cid) results.push({ cid: it.cid, status: 'ok', replayed: true }); // retry of a record whose first ack was lost
      else results.push({ cid: it.cid, status: 'duplicate', existing: { name: ex.surname ? displayName(ex) : '', wardCode: ex.wardCode, regDate: ex.regDate, source: ex.source, status: ex.status, linked: !!ex.uid } });
    }
  }));
  const ok = results.filter(r => r.status === 'ok' && !r.replayed).length;
  if (ok) {
    await live.applyDeltas(delta);
    await rtdb().ref(`adm/reg/${user.uid}/${V.iso(new Date()).replace(/-/g, '')}`).transaction(n => (n || 0) + ok);
    if (!flags.kill.points) await points.award(user.uid, 'registrar_member', { w: null }, { pts: 10 * ok, count: ok });
    await live.pushFeed(feed);
  }
  await audit(ctx, 'members.registerBatch', body.batchId || null, { n: items.length, ok, source });
  return { results, summary: { ok, duplicate: results.filter(r => r.status === 'duplicate').length, invalid: results.filter(r => r.status === 'invalid').length } };
}

/* ---------- profile helpers ---------- */
async function makeProfile(uid, user, v, h, mid) {
  let rc = refCode();
  for (let i = 0; i < 3; i++) { const r = await rtdb().ref(`refs/${rc}`).transaction(x => (x ? undefined : uid)); if (r.committed) break; rc = refCode(); }
  const profile = { dn: displayName(v), mid: h.slice(0, 12), w: v.wardCode, v: v.village || '', pts: 0, rc, refs: 0, join: admin.database.ServerValue.TIMESTAMP };
  await rtdb().ref(`users/${uid}`).set(profile);
  return profile;
}
async function readProfile(uid) { return (await rtdb().ref(`users/${uid}`).once('value')).val(); }

async function giveJoinPoints(ctx, uid, profile, refCodeIn, src) {
  if (src && !ctx.flags.kill.viral) await engage.joined(/^[a-f0-9]{16}$/.test(String(src.pid || '')) ? src.pid : '', { ref: refCodeIn ? String(refCodeIn).toUpperCase().slice(0, 8) : '', ch: String((src && src.ch) || '').slice(0, 2), uid });
  if (ctx.flags.kill.points) return;
  await points.award(uid, 'signup', profile); await points.award(uid, 'profile_complete', profile);
  if (refCodeIn && !ctx.flags.kill.referrals) {
    const ru = (await rtdb().ref(`refs/${String(refCodeIn).toUpperCase().slice(0, 8)}`).once('value')).val();
    if (ru && ru !== uid) await points.awardReferral(ru, await readProfile(ru) || {});
  }
}

/* ---------- self registration ---------- */
async function selfRegister(ctx, body) {
  const { user, flags } = ctx, t = tracer(ctx, 'selfRegister');
  t('start', { role: user.role, hasEmail: !!user.email, hasTurnstile: !!body.turnstile, consent: body.consent === true, hasRef: !!body.ref });
  guard(flags, { feature: 'selfRegister', mutating: true, role: user.role });
  if (!user.email) throw E.forbidden('A verified Google account is required');
  await verifyTurnstile(body.turnstile, ctx.ip); t('turnstile ok');
  if (ctx.edge) await enforce(`selfregip:${ctx.ip}`, 60, 3600);   // generous: mobile carriers share addresses
  await enforce(`selfreg:${user.uid}`, 5, 3600); t('rate limit ok');
  const have = await readProfile(user.uid);
  if (have) { t('already registered'); return { status: 'already', profile: have }; }
  if (body.consent !== true) throw E.badRequest('Consent is required');
  const g = await geoFor(flags);
  const r = V.validateMember({ ...body, regDate: null }, { geo: g, minRegDate: flags.minRegDate, requirePhone: true });
  if (!r.ok) { t('validation failed', { fields: r.errors.map(e => e.f) }); return { status: 'invalid', errors: r.errors }; }
  t('validation ok');
  const v = { ...r.value, source: 'self' }, h = idHash(v.idNo);
  try {
    const b = db().batch();
    b.create(byUid(user.uid), { memberId: h });
    b.create(col().doc(h), buildDoc(v, { uid: user.uid, createdBy: user.uid }, h, cipher()));
    await b.commit();
  } catch (e) {
    if (isExists(e)) { t('member doc already exists, answering help'); return { status: 'help' }; } // deliberately generic: do not reveal whose record exists
    t('member doc create failed', { error: String(e && e.message || e).slice(0, 200) });
    throw e;
  }
  t('member doc created');
  const profile = await makeProfile(user.uid, user, v, h); t('profile written');
  await live.applyDeltas(live.merge(live.statsDelta(v, 1), { [`live/stats/w/${v.wardCode}/linked`]: 1, 'live/stats/linked': 1 })); t('live stats updated');
  await live.pushFeed([{ dn: profile.dn, w: v.wardCode }]); t('feed pushed');
  await giveJoinPoints(ctx, user.uid, profile, body.ref, { pid: body.rpid, ch: body.rch }); t('points awarded');
  return { status: 'ok', profile: await readProfile(user.uid) };
}

/* ---------- reconciliation: Google account <-> existing record by ID + DOB ---------- */
async function reconcile(ctx, body) {
  const { user, flags } = ctx, t = tracer(ctx, 'reconcile');
  t('start', { role: user.role, hasEmail: !!user.email, hasTurnstile: !!body.turnstile });
  guard(flags, { feature: 'selfRegister', mutating: true, role: user.role });
  if (!user.email) throw E.forbidden('A verified Google account is required');
  await verifyTurnstile(body.turnstile, ctx.ip); t('turnstile ok');
  await enforce(`recon:${user.uid}`, 5, 86400); await enforce(`reconip:${ctx.ip}`, 30, 3600); t('rate limits ok');
  const have = await readProfile(user.uid);
  if (have) { t('already has profile'); return { status: 'merged', profile: have }; }
  const id = V.normId(body.idNo).value, dob = V.parseDob(body.dob);
  if (!/^\d{7,10}$/.test(id) || !dob) throw E.badRequest('Check your ID number and date of birth');
  const h = idHash(id), ref = col().doc(h), c = cipher();
  await enforce(`reconid:${h.slice(0, 32)}`, 10, 86400); // caps guessing against one ID across many Google accounts
  const snap = await ref.get(), m = snap.data();
  let okDob = false, yearOnly = false;
  if (snap.exists && m.status === 'active') {
    try { const stored = c.decrypt(m.dobEnc, h); yearOnly = stored.length === 4; okDob = V.dobMatches(stored, dob); } catch (e) { okDob = false; }
  }
  // A birth year is easy to guess, so a year-only record also needs the registered phone's last 4 digits (when one is on file).
  if (okDob && (flags.requirePhoneLast4 || (yearOnly && m.phoneEnc))) {
    try { okDob = safeEqual(c.decrypt(m.phoneEnc, h).slice(-4), String(body.last4 || '')); } catch (e) { okDob = false; }
  }
  t('lookup done', { recordFound: snap.exists, dobMatch: okDob });  // booleans only; the client still gets one generic answer
  if (!okDob) return { status: 'no_match' };            // same answer for "no record" and "wrong DOB": no enumeration oracle
  if (m.uid && m.uid !== user.uid) return { status: 'help' };
  // A birth year alone (no phone on file) is guessable within days: these records are linked in person at the ward office.
  if (yearOnly && !m.phoneEnc && !m.uid) return { status: 'help' };
  await db().runTransaction(async tx => {
    const [s, u] = await Promise.all([tx.get(ref), tx.get(byUid(user.uid))]);
    if (s.data().uid && s.data().uid !== user.uid) throw E.conflict('Record already linked');
    if (s.data().status !== 'active' || (u.exists && u.data().memberId !== h)) throw E.conflict('This account cannot be linked: visit your ward office');
    tx.set(byUid(user.uid), { memberId: h });
    tx.update(ref, { uid: user.uid, linkedAt: FieldValue.serverTimestamp() });
  });
  const v = { otherNames: m.otherNames, surname: m.surname, wardCode: m.wardCode, village: m.village };
  const profile = await makeProfile(user.uid, user, v, h);
  await live.applyDeltas({ 'live/stats/linked': 1, [`live/stats/w/${m.wardCode}/linked`]: 1 });
  await giveJoinPoints(ctx, user.uid, profile, body.ref, { pid: body.rpid, ch: body.rch });
  await audit(ctx, 'members.reconcile', h.slice(0, 12), null);
  return { status: 'merged', profile: await readProfile(user.uid) };
}

/* ---------- list (masked; paged; special admins capped per day, no export) ---------- */
async function listMembers(ctx, body) {
  const { user } = ctx;
  requireRole(user, ['root', 'special']);
  const f = body.filters || {}, limit = Math.min(Math.max(+body.limit || 25, 1), 50);
  const cap = user.role === 'special' ? 2000 : 20000;
  const dayKey = V.iso(new Date()).replace(/-/g, '');
  const seen = await rtdb().ref(`adm/view/${user.uid}/${dayKey}`).transaction(n => ((n || 0) + limit > cap + limit ? undefined : (n || 0) + limit));
  if (!seen.committed) throw E.tooMany();
  let q = col().where('status', '==', f.status === 'quarantined' ? 'quarantined' : 'active');
  if (f.wardCode) q = q.where('wardCode', '==', f.wardCode); else if (f.constCode) q = q.where('constCode', '==', f.constCode); else if (f.countyCode) q = q.where('countyCode', '==', f.countyCode);
  if (f.village) q = q.where('village', '==', f.village);
  if (f.sex) q = q.where('sex', '==', f.sex);
  if (f.pwd) q = q.where('pwd', '==', true);
  if (f.source) q = q.where('source', '==', f.source);
  if (f.batchId) q = q.where('batchId', '==', f.batchId);
  let orderBy = 'regDate', dir = 'desc';
  if (f.q) { const s = String(f.q).toLowerCase().slice(0, 30); q = q.where('searchKey', '>=', s).where('searchKey', '<', s + ''); orderBy = 'searchKey'; dir = 'asc'; }
  else if (f.youth) { q = q.where('yob', '>=', new Date().getFullYear() - 35); orderBy = 'yob'; }
  else { if (f.from) q = q.where('regDate', '>=', f.from); if (f.to) q = q.where('regDate', '<=', f.to); }
  q = q.orderBy(orderBy, dir).orderBy(admin.firestore.FieldPath.documentId(), dir);
  if (Array.isArray(body.cursor)) q = q.startAfter(...body.cursor);
  const snap = await q.limit(limit).get();
  const rows = snap.docs.map(d => publicRow(d.id, d.data()));
  const last = snap.docs[snap.docs.length - 1];
  return { rows, next: snap.size === limit && last ? [last.get(orderBy), last.id] : null };
}

/* ---------- limited edits (root + special): contact, village, PWD, ward move ---------- */
async function updateMember(ctx, body) {
  const { user, flags } = ctx;
  requireRole(user, ['root', 'special']);
  guard(flags, { feature: 'adminRegister', mutating: true, role: user.role });
  const ref = col().doc(String(body.mid || '')), snap = await ref.get();
  if (!snap.exists) throw E.notFound();
  const m = snap.data(), p = body.patch || {}, upd = {}, c = cipher();
  if (p.phone !== undefined) { const ph = V.normPhone(p.phone); if (!ph) throw E.badRequest('Bad phone'); upd.phoneEnc = c.encrypt(ph, snap.id); upd.phoneHash = phoneHash(ph); upd.phoneMask = ph.slice(0, 6) + '•••' + ph.slice(-3); }
  if (p.village !== undefined) upd.village = V.normVillage(p.village);
  if (p.pwd !== undefined) upd.pwd = !!p.pwd;
  if (p.wardCode && p.wardCode !== m.wardCode) {
    const w = (await geoFor(flags)).ward(p.wardCode); if (!w || !(await geoFor(flags)).inScope(w.code)) throw E.badRequest('Ward out of scope');
    Object.assign(upd, { wardCode: w.code, constCode: w.constCode, countyCode: w.countyCode });
    const old = { ...m, dob: `${m.yob}-06-15` };
    await live.applyDeltas(live.merge(live.statsDelta(old, -1), live.statsDelta({ ...old, wardCode: w.code }, 1)));
  }
  if (!Object.keys(upd).length) throw E.badRequest('Nothing to change');
  upd.updatedAt = FieldValue.serverTimestamp(); upd.updatedBy = user.uid;
  await ref.update(upd);
  await audit(ctx, 'members.update', snap.id.slice(0, 12), { fields: Object.keys(p) });
  return { ok: true };
}

/* ---------- export: ROOT ONLY, fresh sign-in, audited, hard row cap (reads are the scarce free resource) ---------- */
async function exportMembers(ctx, body) {
  const { user, flags } = ctx;
  requireRole(user, ['root']); requireRecentAuth(user, 300);
  guard(flags, { feature: 'export', mutating: false, role: user.role });
  const f = body.filters || {}, c = cipher(), rows = [];
  let q = col().where('status', '==', 'active');
  if (f.wardCode) q = q.where('wardCode', '==', f.wardCode);
  q = q.orderBy(admin.firestore.FieldPath.documentId());
  if (body.after) q = q.startAfter(body.after);
  const snap = await q.limit(Math.min(+body.limit || 1000, 2000)).get();
  for (const d of snap.docs) {
    const m = d.data();
    rows.push([c.decrypt(m.idEnc, d.id), m.surname, m.otherNames, c.decrypt(m.dobEnc, d.id), m.sex, m.regDate, m.countyCode, m.constCode, m.wardCode, m.village, m.phoneEnc ? c.decrypt(m.phoneEnc, d.id) : '', m.pwd ? 'Y' : 'N', m.source]);
  }
  await audit(ctx, 'members.export', f.wardCode || 'all', { rows: rows.length });
  return { header: ['ID NO', 'SURNAME', 'OTHERNAMES', 'DOB', 'SEX', 'REGDATE', 'COUNTY', 'CONSTITUENCY', 'WARD', 'VILLAGE', 'MOBILENO', 'PWD', 'SOURCE'], rows, after: snap.size ? snap.docs[snap.size - 1].id : null, done: snap.size < Math.min(+body.limit || 1000, 2000) };
}

/* ---------- reversible quarantine of an import/registration batch (ROOT) ---------- */
async function quarantineBatch(ctx, body) {
  const { user } = ctx;
  requireRole(user, ['root']);
  const from = body.undo ? 'quarantined' : 'active', to = body.undo ? 'active' : 'quarantined', sign = body.undo ? 1 : -1;
  const snap = await col().where('batchId', '==', String(body.batchId)).where('status', '==', from).limit(400).get();
  const delta = {}, bw = db().bulkWriter();
  snap.docs.forEach(d => {
    const m = d.data();
    live.merge(delta, live.statsDelta({ ...m, dob: `${m.yob}-06-15` }, sign));
    bw.update(d.ref, { status: to, statusBy: user.uid, statusAt: FieldValue.serverTimestamp() });
  });
  await bw.close(); await live.applyDeltas(delta);
  await audit(ctx, body.undo ? 'members.restoreBatch' : 'members.quarantineBatch', body.batchId, { n: snap.size });
  return { changed: snap.size, remaining: snap.size === 400 };
}

module.exports = { registerBatch, selfRegister, reconcile, listMembers, updateMember, exportMembers, quarantineBatch, _buildDoc: buildDoc };

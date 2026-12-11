'use strict';
/* Aspirants and their manifestos.
 * Firestore (system of record): aspirants/{aid}, aspirantPhotos/{aid}. aid = HMAC(member id), so one member = one aspirant
 * without a query. RTDB (server-only snapshots): aspIdx = active cards, aspPub = active full profiles, adm/aspirants =
 * every card for admins, aspWall = latest updates/events for the home page. Public pages and admin lists therefore cost
 * ZERO Firestore reads. Updates and events live in aspirantPosts/{aid} (see handlers/voices.js).
 * Agents: invites/{sha256(email)}.aid. Many agents per aspirant, one aspirant per agent, ONE editor (aspirants.editor).
 * Assignment is read from the invite on every call, never from token claims, so changes take effect at once. */
const admin = require('firebase-admin');
const { FieldValue } = admin.firestore;
const V = require('../shared/validate');
const A = require('../shared/aspirant');
const { create: createGeo } = require('../shared/geo');
const geoData = require('../shared/geo-nakuru');
const secrets = require('../lib/secrets');
const { hmacHex, makeCipher, sha256 } = require('../lib/crypto');
const { guard } = require('../lib/flags');
const { AppError, E } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { enforce } = require('../lib/ratelimit');
const { requireRole, requireRecentAuth } = require('../lib/auth');
const crypto = require('crypto');

const db = () => admin.firestore();
const rt = () => admin.database();
const col = () => db().collection('aspirants');
const photos = () => db().collection('aspirantPhotos');
const posts = () => db().collection('aspirantPosts');
const invites = () => db().collection('invites');
const keyOf = email => sha256(String(email || '').trim().toLowerCase());
const newId = () => crypto.randomBytes(8).toString('hex');
const geoFor = flags => createGeo(geoData, flags.scope);
const STAFF = ['root', 'special', 'candidate'];
const LIVE_NEEDS = 'A public profile needs a photo and at least one manifesto point. Replace it, or ask HQ to deactivate first.';

/** Who is calling, and (for an agent) which aspirant they are attached to right now. */
async function actorOf(user) {
  requireRole(user, STAFF);
  if (user.role !== 'candidate') return { role: user.role };
  if (!user.email) throw E.forbidden();
  const key = keyOf(user.email), s = await invites().doc(key).get();
  if (!s.exists || s.data().status !== 'active' || s.data().role !== 'candidate') throw E.forbidden('Your agent access is not active');
  return { role: 'candidate', key, aid: s.data().aid || null };
}
const checkAid = aid => { const s = String(aid || ''); if (!A.ID_RE.test(s)) throw E.badRequest('Unknown aspirant'); return s; };

async function load(aid) {
  const s = await col().doc(aid).get();
  if (!s.exists) throw E.notFound('Aspirant not found');
  return s.data();
}
/** Load + permission check. Agents may only touch the one aspirant they are attached to. */
async function open(ctx, aidIn, action) {
  const aid = checkAid(aidIn), actor = await actorOf(ctx.user);
  const a = await load(aid);
  actor.isEditor = actor.role === 'candidate' && a.editor === actor.key;
  if (!A.can(actor, action, aid)) throw E.forbidden((action === 'edit' || action === 'post') && actor.aid === aid ? 'Only the editing agent can do this' : undefined);
  return { aid, actor, a };
}
function writeGuard(ctx) {
  guard(ctx.flags, { feature: ctx.user.role === 'candidate' ? 'aspirantEdit' : null, mutating: true, role: ctx.user.role });
}
const stale = () => new AppError(409, 'STALE', 'Someone else changed this profile. Reload it and apply your change again.');

/** Apply a change under optimistic concurrency, so two editors can never silently overwrite each other. */
async function mutate(aid, ver, uid, patch) {
  await db().runTransaction(async tx => {
    const ref = col().doc(aid), s = await tx.get(ref);
    if (!s.exists) throw E.notFound('Aspirant not found');
    if (ver != null && s.data().ver !== +ver) throw stale();
    tx.update(ref, { ...patch, ver: s.data().ver + 1, updatedAt: FieldValue.serverTimestamp(), updatedMs: Date.now(), updatedBy: uid });
  });
  return publish(aid);
}

/** Rebuild the RTDB snapshots from the record as it is now (also handles deletion). */
async function publish(aid) {
  const s = await col().doc(aid).get(), a = s.exists ? s.data() : null, active = !!a && a.status === 'active';
  const ps = active ? await posts().doc(aid).get() : null, items = ps && ps.exists ? ps.data().items : [];
  const wall = A.wallItems(items, A.today());
  await rt().ref().update({
    [`aspWall/${aid}`]: wall.length ? { name: a.ballotName, position: a.position, areaCode: a.areaCode, items: wall } : null,
    [`adm/aspirants/${aid}`]: a ? { ...A.card(aid, a), status: a.status, ver: a.ver, hasEditor: !!a.editor } : null,
    [`aspIdx/${aid}`]: active ? A.card(aid, a) : null,
    [`aspPub/${aid}`]: active ? { ...A.publicProfile(aid, a, new Date().getFullYear()), posts: items } : null
  });
  idxAt = 0; wallAt = 0; pubCache.delete(aid);
  return a;
}

/* ---------- public ---------- */
let idxCache = [], idxAt = 0, wallCache = {}, wallAt = 0;
const pubCache = new Map(), photoCache = new Map();
const publicOff = ctx => { if (ctx.flags.kill.aspirants || ctx.flags.lockdown) throw E.off('Aspirant pages'); };
async function index() {
  if (Date.now() - idxAt > 30000) { idxCache = Object.values((await rt().ref('aspIdx').once('value')).val() || {}).sort((x, y) => x.name.localeCompare(y.name)); idxAt = Date.now(); }
  return idxCache;
}
async function publicList(ctx) { publicOff(ctx); return { rows: await index() }; }
async function publicOne(ctx) {
  publicOff(ctx);
  const aid = checkAid(ctx.query.id);
  let hit = pubCache.get(aid);
  if (!hit || Date.now() - hit.t >= 30000) {
    const [p, going] = await Promise.all([`aspPub/${aid}`, `rsvpN/${aid}`].map(async x => (await rt().ref(x).once('value')).val()));
    if (!p) throw E.notFound('Profile not available');
    if (pubCache.size > 200) pubCache.clear();
    hit = { t: Date.now(), p, going: going || {} }; pubCache.set(aid, hit);
  }
  const off = ctx.flags.kill.updates; // applied after the cache, so the switch acts at once
  return { aspirant: { ...hit.p, posts: off ? [] : A.visiblePosts(hit.p.posts, A.today()), going: off ? {} : hit.going } };
}
/** Home page feed: upcoming events and the latest updates across all public aspirants. */
async function publicUpdates(ctx) {
  publicOff(ctx);
  if (ctx.flags.kill.updates) throw E.off('Campaign updates');
  if (Date.now() - wallAt > 60000) { wallCache = (await rt().ref('aspWall').once('value')).val() || {}; wallAt = Date.now(); }
  const all = [];
  for (const [aid, w] of Object.entries(wallCache)) for (const it of w.items || []) all.push({ ...it, aid, name: w.name, position: w.position, areaCode: w.areaCode });
  return { rows: A.visiblePosts(all, A.today()).slice(0, 200) };
}
async function publicPhoto(ctx) {
  publicOff(ctx);
  const aid = checkAid(ctx.query.id), v = +ctx.query.v || 0;
  const row = (await index()).find(x => x.aid === aid);
  if (!row || !row.photoV || row.photoV !== v) throw E.notFound('No photo'); // unknown versions never reach Firestore
  let img = photoCache.get(`${aid}:${v}`);
  if (!img) {
    const s = await photos().doc(aid).get();
    if (!s.exists || s.data().v !== v) throw E.notFound('No photo');
    img = { type: s.data().type, buf: Buffer.from(s.data().data, 'base64') };
    if (photoCache.size > 100) photoCache.clear();
    photoCache.set(`${aid}:${v}`, img);
  }
  return { raw: img };
}

/* ---------- admin reads ---------- */
async function list(ctx) {
  const actor = await actorOf(ctx.user);
  if (actor.role === 'candidate') {
    const x = actor.aid ? (await rt().ref(`adm/aspirants/${actor.aid}`).once('value')).val() : null;
    return { rows: x ? [x] : [], mine: actor.aid };
  }
  return { rows: Object.values((await rt().ref('adm/aspirants').once('value')).val() || {}).sort((a, b) => a.name.localeCompare(b.name)), mine: null };
}
async function agentsOf(aid, editor) {
  const q = await invites().where('aid', '==', aid).limit(20).get();
  return q.docs.map(d => { const x = d.data(); return { email: x.email, name: x.name || '', status: x.status, claimed: !!x.claimedBy, editor: d.id === editor }; });
}
async function get(ctx, body) {
  const { aid, actor, a } = await open(ctx, body.aid, 'view');
  const ph = a.photoV ? await photos().doc(aid).get() : null;
  return {
    aspirant: {
      ...A.publicProfile(aid, a, new Date().getFullYear()), status: a.status, ver: a.ver, wardCode: a.wardCode, memberName: a.name,
      photo: ph && ph.exists ? `data:${ph.data().type};base64,${ph.data().data}` : ''
    },
    agents: await agentsOf(aid, a.editor),
    perms: { post: A.can(actor, 'post', aid), edit: A.can(actor, 'edit', aid), status: A.can(actor, 'status', aid), agents: A.can(actor, 'agents', aid), remove: A.can(actor, 'delete', aid) }
  };
}

/* ---------- create: the aspirant must be an existing, active member ---------- */
async function createAspirant(ctx, body) {
  const actor = await actorOf(ctx.user);
  writeGuard(ctx);
  if (!A.can(actor, 'create')) throw E.conflict('You are already attached to an aspirant');
  const agent = actor.role === 'candidate';
  const position = String(body.position || ''), areaCode = String(body.areaCode || ''), geo = geoFor(ctx.flags);
  if (!A.POSITIONS[position]) throw E.badRequest('Choose a position');
  if (!A.areas(geo, position).some(x => x.code === areaCode)) throw E.badRequest('Choose the area for this position');
  if (body.consent !== true) throw E.badRequest('Confirm that the aspirant agreed to a public profile');
  const idNo = V.normId(body.idNo).value;
  if (!/^\d{7,10}$/.test(idNo)) throw E.badRequest('Enter the aspirant\'s ID number');
  await enforce(`aspnew:${ctx.user.uid}`, agent ? 10 : 100, 86400); // caps member probing

  const mid = hmacHex(secrets.ID_PEPPER.value(), 'id', idNo);
  const ms = await db().collection('members').doc(mid).get(), m = ms.exists ? ms.data() : null;
  let ok = !!m && m.status === 'active';
  // an agent must also prove they know the person (date of birth); the answer never says which part was wrong
  if (ok && agent) {
    let stored = ''; try { stored = makeCipher(secrets.DATA_KEYS.value()).decrypt(m.dobEnc, mid); } catch (e) { stored = ''; }
    ok = V.dobMatches(stored, V.parseDob(body.dob));
  }
  if (!ok) throw E.badRequest(agent ? 'No active member matches that ID and date of birth' : 'No active member has that ID. Register them as a member first.');
  if (!A.livesIn(m, position, areaCode)) throw E.badRequest('This member is not registered in that area. Move their record first if it is wrong.');
  if (A.POSITIONS[position].sex && m.sex !== A.POSITIONS[position].sex) throw E.badRequest('This position is reserved for women');

  const name = A.displayName(m.surname, m.otherNames);
  const p = A.validateProfile({ ...(body.profile || {}), ballotName: (body.profile || {}).ballotName || name });
  if (!p.ok) throw E.badRequest(p.errors[0].m);
  const aid = hmacHex(secrets.ID_PEPPER.value(), 'asp', mid).slice(0, 20), ref = col().doc(aid);
  const inviteRef = agent ? invites().doc(actor.key) : null;
  await db().runTransaction(async tx => {
    const [cur, inv] = await Promise.all([tx.get(ref), inviteRef ? tx.get(inviteRef) : null]);
    if (cur.exists) throw E.conflict('This member is already an aspirant');
    if (inv && inv.data().aid) throw E.conflict('You are already attached to an aspirant');
    tx.create(ref, {
      mid, position, areaCode, ...A.areaCodes(geo, position, areaCode), name, sex: m.sex, yob: m.yob, ...p.value,
      manifesto: [], photoV: 0, status: 'draft', editor: agent ? actor.key : null, ver: 1,
      consentAt: FieldValue.serverTimestamp(), createdBy: ctx.user.uid, createdAt: FieldValue.serverTimestamp(), updatedBy: ctx.user.uid, updatedAt: FieldValue.serverTimestamp(), updatedMs: Date.now()
    });
    if (inviteRef) tx.update(inviteRef, { aid });
  });
  await publish(aid);
  await audit(ctx, 'aspirants.create', aid, { position, areaCode });
  return { aid };
}

/* ---------- edits ---------- */
async function update(ctx, body) {
  const { aid, actor, a } = await open(ctx, body.aid, 'edit');
  writeGuard(ctx);
  await enforce(`aspedit:${ctx.user.uid}`, 60, 3600);
  const p = A.validateProfile(body.profile);
  if (!p.ok) throw E.badRequest(p.errors[0].m);
  const patch = { ...p.value };
  const position = String(body.position || a.position), areaCode = String(body.areaCode || a.areaCode);
  if (position !== a.position || areaCode !== a.areaCode) { // the race itself is a party decision
    if (actor.role === 'candidate') throw E.forbidden('Ask HQ to change the position or area');
    const geo = geoFor(ctx.flags);
    if (!A.POSITIONS[position] || !A.areas(geo, position).some(x => x.code === areaCode)) throw E.badRequest('Choose a valid position and area');
    const m = (await db().collection('members').doc(a.mid).get()).data();
    if (!m || !A.livesIn(m, position, areaCode)) throw E.badRequest('This member is not registered in that area');
    if (A.POSITIONS[position].sex && a.sex !== A.POSITIONS[position].sex) throw E.badRequest('This position is reserved for women');
    Object.assign(patch, { position, areaCode }, A.areaCodes(geo, position, areaCode));
  }
  const out = await mutate(aid, body.ver, ctx.user.uid, patch);
  await audit(ctx, 'aspirants.update', aid, { position: patch.position || null });
  return { ver: out.ver };
}

async function manifesto(ctx, body) {
  const { aid } = await open(ctx, body.aid, 'edit');
  writeGuard(ctx);
  await enforce(`aspedit:${ctx.user.uid}`, 60, 3600);
  const r = A.validateManifesto(body.items, newId);
  if (!r.ok) throw E.badRequest(r.errors[0].m);
  if (!r.value.length && (await load(aid)).status === 'active') throw E.badRequest(LIVE_NEEDS);
  const out = await mutate(aid, body.ver, ctx.user.uid, { manifesto: r.value });
  await audit(ctx, 'aspirants.manifesto', aid, { n: r.value.length });
  return { ver: out.ver, items: r.value };
}

const MAGIC = { 'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, 'image/png': b => b.readUInt32BE(0) === 0x89504e47, 'image/webp': b => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' };
function parsePhoto(data) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(String(data || ''));
  if (!m) throw E.badRequest('Photo must be a JPG, PNG or WEBP image');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > A.LIMITS.photoBytes) throw E.badRequest('Photo is too large');
  if (buf.length < 100 || !MAGIC[m[1]](buf)) throw E.badRequest('That file is not a valid image');
  return { type: m[1], data: buf.toString('base64') };
}
async function photo(ctx, body) {
  const { aid } = await open(ctx, body.aid, 'edit');
  writeGuard(ctx);
  if (ctx.user.role !== 'root' && ctx.flags.kill.uploads) throw E.off('Uploads');
  await enforce(`aspphoto:${ctx.user.uid}`, 20, 3600);
  const img = body.data ? parsePhoto(body.data) : null, v = img ? Date.now() : 0;
  await db().runTransaction(async tx => {
    const ref = col().doc(aid), s = await tx.get(ref);
    if (!s.exists) throw E.notFound('Aspirant not found');
    if (body.ver != null && s.data().ver !== +body.ver) throw stale();
    if (!img && s.data().status === 'active') throw E.badRequest(LIVE_NEEDS);
    if (img) tx.set(photos().doc(aid), { ...img, v, by: ctx.user.uid }); else tx.delete(photos().doc(aid));
    tx.update(ref, { photoV: v, ver: s.data().ver + 1, updatedAt: FieldValue.serverTimestamp(), updatedMs: Date.now(), updatedBy: ctx.user.uid });
  });
  const out = await publish(aid);
  await audit(ctx, img ? 'aspirants.photo' : 'aspirants.photoRemove', aid, null);
  return { ver: out.ver, photoV: v };
}

/* ---------- HQ only ---------- */
async function status(ctx, body) {
  requireRole(ctx.user, ['root', 'special']);
  writeGuard(ctx);
  const aid = checkAid(body.aid), to = body.status === 'active' ? 'active' : body.status === 'inactive' ? 'inactive' : null;
  if (!to) throw E.badRequest('Bad status');
  const a = await load(aid);
  if (to === 'active' && (!a.photoV || !(a.manifesto || []).length)) throw E.badRequest('Add a photo and at least one manifesto point before activating');
  const out = await mutate(aid, null, ctx.user.uid, { status: to });
  await audit(ctx, 'aspirants.status', aid, { status: to });
  return { status: out.status, ver: out.ver };
}

/** Attach an agent invite to an aspirant. The first agent attached becomes the editor. */
async function attach(aid, email) {
  const ref = col().doc(aid), inviteRef = invites().doc(keyOf(email));
  await db().runTransaction(async tx => {
    const [a, inv] = await Promise.all([tx.get(ref), tx.get(inviteRef)]);
    if (!a.exists) throw E.notFound('Aspirant not found');
    if (!inv.exists || inv.data().role !== 'candidate') throw E.badRequest('That email is not an aspirant agent. Add them under Team first.');
    if (inv.data().aid && inv.data().aid !== aid) throw E.conflict('This agent already works for another aspirant');
    tx.update(inviteRef, { aid });
    if (!a.data().editor) tx.update(ref, { editor: inviteRef.id, ver: a.data().ver + 1 });
  });
  await publish(aid);
}
/** Detach one invite (also used when an agent account is removed). */
async function detach(aid, key) {
  const ref = col().doc(aid), inviteRef = invites().doc(key);
  await db().runTransaction(async tx => {
    const [a, inv] = await Promise.all([tx.get(ref), tx.get(inviteRef)]);
    if (inv.exists && inv.data().aid === aid) tx.update(inviteRef, { aid: null });
    if (a.exists && a.data().editor === key) tx.update(ref, { editor: null, ver: a.data().ver + 1 });
  });
  await publish(aid);
}
async function agents(ctx, body) {
  requireRole(ctx.user, ['root', 'special']);
  writeGuard(ctx);
  const aid = checkAid(body.aid), key = keyOf(body.email), action = body.action;
  if (action === 'attach') await attach(aid, body.email);
  else if (action === 'detach') await detach(aid, key);
  else if (action === 'editor') {
    await db().runTransaction(async tx => {
      const ref = col().doc(aid), [a, inv] = await Promise.all([tx.get(ref), tx.get(invites().doc(key))]);
      if (!a.exists) throw E.notFound('Aspirant not found');
      if (!inv.exists || inv.data().aid !== aid || inv.data().status !== 'active') throw E.badRequest('Pick an active agent of this aspirant');
      tx.update(ref, { editor: key, ver: a.data().ver + 1 });
    });
    await publish(aid);
  } else throw E.badRequest('Unknown action');
  const a = await load(aid);
  await audit(ctx, `aspirants.agent.${action}`, aid, { agent: key.slice(0, 12) });
  return { agents: await agentsOf(aid, a.editor), ver: a.ver };
}

/** Permanent: root only, fresh sign-in, name typed to confirm. The member record is untouched. */
async function remove(ctx, body) {
  requireRole(ctx.user, ['root']); requireRecentAuth(ctx.user, 600);
  const aid = checkAid(body.aid), a = await load(aid);
  if (String(body.confirm || '').trim().toLowerCase() !== a.ballotName.toLowerCase()) throw E.badRequest('Type the aspirant\'s name exactly to confirm');
  const attached = await invites().where('aid', '==', aid).get(), batch = db().batch();
  attached.docs.forEach(d => batch.update(d.ref, { aid: null }));
  batch.delete(photos().doc(aid)); batch.delete(posts().doc(aid)); batch.delete(col().doc(aid));
  await batch.commit();
  for (let n = 400; n === 400;) { // member messages to this aspirant go too
    const q = await db().collection('voices').where('aid', '==', aid).limit(400).get(), b = db().batch();
    n = q.docs.length;
    if (n) { q.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
  }
  await rt().ref().update({ [`rsvp/${aid}`]: null, [`rsvpN/${aid}`]: null, [`vox/${aid}`]: null });
  await publish(aid);
  await audit(ctx, 'aspirants.delete', aid, { name: a.ballotName, position: a.position });
  return { ok: true };
}

/** Nightly safety net: rebuild every snapshot from Firestore and drop orphans. */
async function resync() {
  const [q, adm] = await Promise.all([col().get(), rt().ref('adm/aspirants').once('value')]);
  const ids = new Set(q.docs.map(d => d.id).concat(Object.keys(adm.val() || {})));
  for (const id of ids) await publish(id);
}

module.exports = { open, writeGuard, publish, checkAid, publicOff, publicUpdates, publicList, publicOne, publicPhoto, list, get, create: createAspirant, update, manifesto, photo, status, agents, remove, attach, detach, resync, parsePhoto };

'use strict';
/* Voices & updates.
 * Updates/events: aspirantPosts/{aid}.items (bounded), published into the aspirant's public snapshot, so reading them
 * costs ZERO Firestore reads. Written by the editing agent, root or special.
 * Voices: voices/{id}, private between one member and one campaign. ONLY a joined, active member registered in the
 * aspirant's area can send one. The campaign sees a masked name, ward and village, never the account, phone or ID.
 * RTDB (server only): rsvp/{aid}/{post}/{uid}, rsvpN/{aid}/{post}, vox/{aid} (topic tallies). */
const crypto = require('crypto');
const admin = require('firebase-admin');
const A = require('../shared/aspirant');
const asp = require('./aspirants');
const points = require('../lib/points');
const { guard } = require('../lib/flags');
const { AppError, E } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { enforce, hit } = require('../lib/ratelimit');
const { keySafe } = require('../shared/validate');

const db = () => admin.firestore();
const rt = () => admin.database();
const posts = () => db().collection('aspirantPosts');
const voices = () => db().collection('voices');
const newId = () => crypto.randomBytes(10).toString('hex');
const inc = n => admin.database.ServerValue.increment(n);
const PAGE = 30;
const checkId = id => { const s = String(id || ''); if (!/^[a-f0-9]{20}$/.test(s)) throw E.badRequest('Unknown item'); return s; };

/** Nobody speaks without joining: member account, completed registration, record still active. Staff never. */
async function joined(user) {
  if (user.role !== 'member') throw E.forbidden('Only joined members can do this, not staff accounts');
  const profile = (await rt().ref(`users/${user.uid}`).once('value')).val();
  const q = profile ? await db().collection('members').where('uid', '==', user.uid).limit(1).get() : null;
  const member = q && q.docs.length ? q.docs[0].data() : null;
  if (!member || member.status !== 'active') throw new AppError(403, 'JOIN_FIRST', 'Join the movement first: only members can do this');
  return { profile, member };
}

/* ---------- member ---------- */
async function send(ctx, body) {
  const { user, flags } = ctx;
  guard(flags, { feature: 'voices', mutating: true, role: user.role });
  asp.publicOff(ctx);
  const aid = asp.checkAid(body.aid), r = A.validateVoice(body);
  if (!r.ok) throw E.badRequest(r.errors[0].m);
  const { profile, member } = await joined(user);
  const to = (await rt().ref(`aspIdx/${aid}`).once('value')).val(); // public aspirants only
  if (!to) throw E.notFound('Aspirant not available');
  if (!A.livesIn(member, to.position, to.areaCode)) throw E.forbidden('Only members registered in this aspirant\'s area can send a message');
  await enforce(`voiceip:${ctx.ip}`, 60, 3600);
  if (!(await hit(`voice:${user.uid}`, A.LIMITS.voicesPerDay, 86400))) throw new AppError(429, 'RATE_LIMITED', `You can send ${A.LIMITS.voicesPerDay} messages a day. Try again tomorrow.`);
  await voices().doc(newId()).create({
    aid, to: to.name, uid: user.uid, name: profile.dn, wardCode: member.wardCode, village: member.village || '',
    ...r.value, status: 'new', reply: '', t: Date.now()
  });
  await rt().ref(`vox/${aid}`).update({ n: inc(1), [`topic/${keySafe(r.value.topic)}`]: inc(1) });
  return { ok: true };
}

async function mine(ctx) {
  const { user } = ctx;
  if (user.role !== 'member') throw E.forbidden();
  await enforce(`vmine:${user.uid}`, 30, 3600);
  const q = await voices().where('uid', '==', user.uid).orderBy('t', 'desc').limit(10).get();
  await rt().ref(`users/${user.uid}/vr`).set(null); // replies seen
  return { rows: q.docs.map(d => d.data()).filter(x => x.status !== 'removed').map(x => ({ aid: x.aid, to: x.to, topic: x.topic, text: x.text, reply: x.reply, t: x.t })) };
}

async function rsvp(ctx, body) {
  const { user, flags } = ctx;
  guard(flags, { feature: 'updates', mutating: true, role: user.role });
  asp.publicOff(ctx);
  const aid = asp.checkAid(body.aid), id = checkId(body.id);
  const { profile } = await joined(user);
  const list = (await rt().ref(`aspPub/${aid}/posts`).once('value')).val() || [];
  if (!Object.values(list).some(p => p.id === id && p.kind === 'event' && p.date >= A.today())) throw E.notFound('That event is no longer open');
  await enforce(`rsvp:${user.uid}`, 30, 86400);
  const r = await rt().ref(`rsvp/${aid}/${id}/${user.uid}`).transaction(x => (x ? undefined : 1));
  if (r.committed) {
    await rt().ref(`rsvpN/${aid}/${id}`).transaction(n => (n || 0) + 1);
    if (!flags.kill.points) await points.award(user.uid, 'event_rsvp', profile);
  }
  return { already: !r.committed, going: (await rt().ref(`rsvpN/${aid}/${id}`).once('value')).val() || 0 };
}

/* ---------- campaign: updates and events ---------- */
async function items(aid) { const s = await posts().doc(aid).get(); return s.exists ? s.data().items : []; }

async function postList(ctx, body) {
  const { aid, actor, a } = await asp.open(ctx, body.aid, 'view');
  return { name: a.ballotName, status: a.status, items: await items(aid), going: (await rt().ref(`rsvpN/${aid}`).once('value')).val() || {}, perms: { post: A.can(actor, 'post', aid) } };
}

async function change(aid, uid, fn) {
  await db().runTransaction(async tx => {
    const ref = posts().doc(aid), s = await tx.get(ref);
    tx.set(ref, { items: fn(s.exists ? s.data().items : []), updatedBy: uid, updatedMs: Date.now() });
  });
  await asp.publish(aid);
}

async function postAdd(ctx, body) {
  const { aid } = await asp.open(ctx, body.aid, 'post');
  asp.writeGuard(ctx);
  guard(ctx.flags, { feature: 'updates', mutating: true, role: ctx.user.role });
  const r = A.validatePost(body.post, A.today());
  if (!r.ok) throw E.badRequest(r.errors[0].m);
  if (ctx.user.role !== 'root') await enforce(`post:${ctx.user.uid}`, 20, 86400);
  const post = { id: newId(), ...r.value, at: Date.now() };
  await change(aid, ctx.user.uid, old => {
    const next = A.addPost(old, post, A.today());
    if (!next) throw E.conflict('Too many upcoming events. Remove one first.');
    return next;
  });
  await audit(ctx, 'posts.add', aid, { kind: post.kind, id: post.id });
  return { id: post.id };
}

/** Taking something down stays possible while updates are switched off (campaign silence still applies to agents). */
async function postRemove(ctx, body) {
  const { aid } = await asp.open(ctx, body.aid, 'post');
  asp.writeGuard(ctx);
  const id = checkId(body.id);
  await change(aid, ctx.user.uid, old => old.filter(p => p.id !== id));
  await rt().ref().update({ [`rsvp/${aid}/${id}`]: null, [`rsvpN/${aid}/${id}`]: null });
  await audit(ctx, 'posts.remove', aid, { id });
  return { ok: true };
}

/* ---------- campaign: voices inbox ---------- */
const row = d => { const x = d.data(); return { id: d.id, name: x.name, wardCode: x.wardCode, village: x.village, topic: x.topic, text: x.text, status: x.status, reply: x.reply, t: x.t }; };

async function inbox(ctx, body) {
  const { aid, actor, a } = await asp.open(ctx, body.aid, 'voices');
  if (ctx.user.role !== 'root') await enforce(`vlist:${ctx.user.uid}`, 120, 3600);
  let q = voices().where('aid', '==', aid);
  if (/^\d{4}$/.test(String(body.wardCode || ''))) q = q.where('wardCode', '==', String(body.wardCode));
  if (body.onlyNew === true) q = q.where('status', '==', 'new');
  q = q.orderBy('t', 'desc');
  if (+body.before > 0) q = q.startAfter(+body.before);
  const snap = await q.limit(PAGE).get(), last = snap.docs[snap.docs.length - 1];
  return {
    name: a.ballotName, rows: snap.docs.map(row).filter(x => x.status !== 'removed'), next: snap.docs.length === PAGE ? last.data().t : null,
    tally: (await rt().ref(`vox/${aid}`).once('value')).val() || {}, perms: { post: A.can(actor, 'post', aid) }
  };
}

async function act(ctx, body) {
  const { aid } = await asp.open(ctx, body.aid, 'post');
  asp.writeGuard(ctx);
  const id = checkId(body.id), action = body.action;
  if (!['read', 'reply', 'remove'].includes(action)) throw E.badRequest('Unknown action');
  const reply = A.clean(body.reply, A.LIMITS.reply, true);
  if (action === 'reply' && reply.length < 2) throw E.badRequest('Write a reply first');
  if (ctx.user.role !== 'root') await enforce(`vact:${ctx.user.uid}`, 300, 3600);
  let was;
  await db().runTransaction(async tx => {
    const ref = voices().doc(id), s = await tx.get(ref);
    if (!s.exists || s.data().aid !== aid) throw E.notFound('Message not found'); // never reach another campaign's inbox
    was = s.data();
    if (was.status === 'removed') throw E.notFound('Message was removed');
    if (action === 'read') { if (was.status === 'new') tx.update(ref, { status: 'read' }); }
    else if (action === 'reply') tx.update(ref, { status: 'answered', reply, repliedBy: ctx.user.uid, repliedAt: Date.now() });
    else tx.update(ref, { status: 'removed', removedBy: ctx.user.uid });
  });
  if (action === 'reply' && !was.reply) {
    await rt().ref(`vox/${aid}`).update({ a: inc(1) });
    const profile = (await rt().ref(`users/${was.uid}`).once('value')).val();
    if (profile) {
      await rt().ref(`users/${was.uid}`).update({ vr: inc(1) });
      if (!ctx.flags.kill.points) await points.award(was.uid, 'opinion_approved', profile);
    }
  }
  if (action === 'remove') await rt().ref(`vox/${aid}`).update({ n: inc(-1), [`topic/${keySafe(was.topic)}`]: inc(-1), ...(was.reply ? { a: inc(-1) } : {}) });
  if (action !== 'read') await audit(ctx, `voices.${action}`, aid, { id }); // never the text: it is the member's
  return { ok: true };
}

module.exports = { send, mine, rsvp, postList, postAdd, postRemove, inbox, act };

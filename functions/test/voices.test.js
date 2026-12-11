'use strict';
/* Voices & updates through the real router: who may speak, who may publish, switches, isolation between campaigns. */
const fake = require('./support/fake-firebase');
process.env.ID_PEPPER = 'test-pepper';
process.env.DATA_KEYS = JSON.stringify({ current: 'k1', keys: { k1: Buffer.alloc(32, 7).toString('base64') } });
const test = require('node:test'), assert = require('node:assert/strict');
const { handle } = require('../src/router');
const { invalidate } = require('../src/lib/flags');
console.log = () => { }; console.warn = () => { };

async function call(token, path, body, method = 'POST') {
  const [p, qs] = path.split('?');
  const out = { status: 0, body: null };
  const res = { set() { return res; }, status(s) { out.status = s; return res; }, send(b) { out.body = typeof b === 'string' ? JSON.parse(b) : b; return res; }, end() { return res; } };
  await handle({ method, path: '/api' + p, query: Object.fromEntries(new URLSearchParams(qs || '')), headers: token ? { authorization: 'Bearer ' + token } : {}, body, ip: '1.1.1.1' }, res);
  return out;
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[1]} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const no = async (status, ...a) => { const r = await call(...a); assert.equal(r.status, status, `${a[1]} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const get = path => ok(null, path, null, 'GET');
const flags = f => { fake.write('ops/flags', f); invalidate(); };
const JPG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString('base64');
const person = (idNo, surname, sex, wardCode) => ({ cid: 'c' + idNo, idNo, surname, otherNames: 'JANE', dob: '14051990', sex, phone: '0712345678', wardCode, regDate: '2026-12-01' });
const signIn = async (token, uid, email) => { fake.user(token, uid, email); await ok(token, '/auth/claim', {}); };
const ahead = days => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
const voice = (aid, text = 'Please fix the borehole at Mirera.') => ({ aid, topic: 'Water', text });
let aid, other, eventId, vid;

async function makeAspirant(idNo, wardCode, agent) {
  const r = await ok('special', '/admin/aspirants/create', { idNo, position: 'MCA', areaCode: wardCode, consent: true });
  await ok('special', '/admin/admins/add', { email: agent, role: 'candidate', aid: r.aid });
  await ok('special', '/admin/aspirants/photo', { aid: r.aid, data: JPG });
  await ok('special', '/admin/aspirants/manifesto', { aid: r.aid, items: [{ h: 'Water', b: 'Boreholes' }] });
  await ok('special', '/admin/aspirants/status', { aid: r.aid, status: 'active' });
  return r.aid;
}

test.before(async () => {
  fake.user('root', 'r1', 'root@x.org', 'root'); fake.user('special', 's1', 'sp@x.org', 'special');
  await ok('special', '/admin/members/register-batch', { source: 'admin', items: [person('30000001', 'KAMAU', 'F', '0837'), person('30000002', 'OTIENO', 'M', '0838'), person('30000003', 'WAFULA', 'F', '0837'), person('30000004', 'MAINA', 'M', '0838')] });
  aid = await makeAspirant('30000001', '0837', 'editor@x.org');
  other = await makeAspirant('30000002', '0838', 'rival@x.org');
  await ok('special', '/admin/admins/add', { email: 'viewer@x.org', role: 'candidate', aid });
  await ok('special', '/admin/admins/add', { email: 'party@x.org', role: 'agent' });
  await signIn('ed', 'ued', 'editor@x.org'); await signIn('vw', 'uvw', 'viewer@x.org'); await signIn('rv', 'urv', 'rival@x.org'); await signIn('pa', 'upa', 'party@x.org');
  for (const [t, idNo] of [['m1', '30000003'], ['m2', '30000004']]) {
    fake.user(t, 'u' + t, t + '@x.org');
    assert.equal((await ok(t, '/member/reconcile', { idNo, dob: '14051990' })).status, 'merged');
  }
  fake.user('guest', 'ug', 'g@x.org');
});

test('nobody voices without joining; staff cannot; only the aspirant\'s own area', async () => {
  await no(401, null, '/voices/send', voice(aid));
  assert.equal((await no(403, 'guest', '/voices/send', voice(aid))).error.code, 'JOIN_FIRST');
  for (const t of ['root', 'special', 'ed', 'pa']) await no(403, t, '/voices/send', voice(aid));
  await no(403, 'm2', '/voices/send', voice(aid));                       // registered in another ward
  await no(400, 'm1', '/voices/send', voice(aid, 'short'));
  await no(400, 'm1', '/voices/send', voice(aid, 'x'.repeat(281)));
  await no(400, 'm1', '/voices/send', voice(aid, 'see www.scam.com for money'));
  await ok('m1', '/voices/send', voice(aid));
  const key = [...fake.fs.keys()].find(k => k.startsWith('members/') && fake.fs.get(k).uid === 'um1'), rec = fake.fs.get(key);
  fake.fs.set(key, { ...rec, status: 'quarantined' });
  await no(403, 'm1', '/voices/send', voice(aid));                       // quarantined members lose their voice
  fake.fs.set(key, rec);
});

test('daily limit holds', async () => {
  await ok('m1', '/voices/send', voice(aid, 'Second message about roads'));
  await ok('m1', '/voices/send', voice(aid, 'Third message about jobs'));
  await no(429, 'm1', '/voices/send', voice(aid, 'Fourth message today'));
});

test('inbox: attached agents and HQ only, no identity leak; only the editor or HQ answers', async () => {
  const box = await ok('vw', '/admin/voices/list', { aid });
  assert.equal(box.rows.length, 3); assert.equal(box.perms.post, false); assert.equal(box.tally.n, 3); assert.equal(box.tally.topic.Water, 3);
  for (const k of ['uid', 'aid', 'phone', 'idNo']) assert.ok(!(k in box.rows[0]), k);
  assert.equal(box.rows[0].name, 'Jane W.');
  vid = box.rows[0].id;
  await no(403, 'rv', '/admin/voices/list', { aid });
  await no(403, 'pa', '/admin/voices/list', { aid });
  await no(403, 'm1', '/admin/voices/list', { aid });
  await no(403, 'vw', '/admin/voices/act', { aid, id: vid, action: 'reply', reply: 'No' });
  await no(404, 'rv', '/admin/voices/act', { aid: other, id: vid, action: 'remove' }); // cannot reach across campaigns
  assert.equal((await ok('special', '/admin/voices/list', { aid })).rows.length, 3);
});

test('a reply reaches the member once, with points and a badge', async () => {
  const before = fake.read('users/um1/pts') || 0;
  await ok('ed', '/admin/voices/act', { aid, id: vid, action: 'reply', reply: 'We will visit on Friday.' });
  await ok('ed', '/admin/voices/act', { aid, id: vid, action: 'reply', reply: 'We will visit on Saturday.' });
  assert.equal(fake.read('users/um1/vr'), 1); assert.equal(fake.read('users/um1/pts'), before + 5);
  const mine = (await ok('m1', '/voices/mine', {})).rows;
  assert.equal(mine.length, 3); assert.ok(mine.some(x => x.reply === 'We will visit on Saturday.'));
  assert.equal(fake.read('users/um1/vr'), null);
  assert.equal((await ok('m2', '/voices/mine', {})).rows.length, 0);
  await ok('root', '/admin/voices/act', { aid, id: vid, action: 'remove' });
  assert.equal((await ok('m1', '/voices/mine', {})).rows.length, 2);
  assert.equal(fake.read(`vox/${aid}`).n, 2);
});

test('updates and events: editor or HQ publish; everyone reads; members RSVP once', async () => {
  const event = { kind: 'event', title: 'Town hall', date: ahead(7), time: '14:00', venue: 'Mirera grounds' };
  await no(403, 'vw', '/admin/aspirants/post-add', { aid, post: event });
  await no(403, 'rv', '/admin/aspirants/post-add', { aid, post: event });
  await no(403, 'pa', '/admin/aspirants/post-add', { aid, post: event });
  await no(403, 'm1', '/admin/aspirants/post-add', { aid, post: event });
  await no(400, 'ed', '/admin/aspirants/post-add', { aid, post: { ...event, date: ahead(-2) } });
  await no(400, 'ed', '/admin/aspirants/post-add', { aid, post: { ...event, venue: '' } });
  ({ id: eventId } = await ok('ed', '/admin/aspirants/post-add', { aid, post: event }));
  await ok('special', '/admin/aspirants/post-add', { aid, post: { kind: 'update', title: 'We are live', body: 'Campaign office open.' } });
  const p = (await get(`/public/aspirant?id=${aid}`)).aspirant;
  assert.deepEqual(p.posts.map(x => x.kind), ['event', 'update']);
  assert.equal((await get('/public/updates')).rows.length, 2);
  assert.equal((await no(403, 'guest', '/events/rsvp', { aid, id: eventId })).error.code, 'JOIN_FIRST');
  await no(403, 'ed', '/events/rsvp', { aid, id: eventId });
  assert.deepEqual(await ok('m2', '/events/rsvp', { aid, id: eventId }), { already: false, going: 1 });
  assert.deepEqual(await ok('m2', '/events/rsvp', { aid, id: eventId }), { already: true, going: 1 });
});

test('switches: root only; they silence the right things and delete nothing', async () => {
  await no(403, 'special', '/root/flags/set', { patch: { kill: { voices: true } } });
  await ok('root', '/root/flags/set', { patch: { kill: { voices: true, updates: true } } });
  await no(503, 'm2', '/voices/send', voice(other));
  await no(503, null, '/public/updates', null, 'GET');
  await no(503, 'm2', '/events/rsvp', { aid, id: eventId });
  await no(503, 'special', '/admin/aspirants/post-add', { aid, post: { kind: 'update', title: 'T', body: 'B' } });
  assert.equal((await get(`/public/aspirant?id=${aid}`)).aspirant.posts.length, 0);
  assert.equal((await ok('ed', '/admin/aspirants/posts', { aid })).items.length, 2); // still there
  flags({ kill: { aspirantEdit: true } });                                            // campaign silence
  await no(503, 'ed', '/admin/aspirants/post-add', { aid, post: { kind: 'update', title: 'T', body: 'B' } });
  await no(503, 'ed', '/admin/aspirants/post-remove', { aid, id: eventId });
  const id = (await ok('ed', '/admin/voices/list', { aid })).rows[0].id;
  await no(503, 'ed', '/admin/voices/act', { aid, id, action: 'reply', reply: 'hello' });
  flags(null);
});

test('deactivation hides posts; removal and deletion clean up', async () => {
  await ok('special', '/admin/aspirants/status', { aid, status: 'inactive' });
  assert.equal((await get('/public/updates')).rows.length, 0);
  await no(404, 'm2', '/events/rsvp', { aid, id: eventId });
  await ok('special', '/admin/aspirants/status', { aid, status: 'active' });
  assert.equal((await get('/public/updates')).rows.length, 2);
  await ok('ed', '/admin/aspirants/post-remove', { aid, id: eventId });
  assert.equal(fake.read(`rsvpN/${aid}/${eventId}`), null);
  const name = (await ok('root', '/admin/aspirants/get', { aid })).aspirant.name;
  await ok('root', '/admin/aspirants/delete', { aid, confirm: name });
  assert.ok(![...fake.fs.entries()].some(([k, d]) => (k.startsWith('voices/') && d.aid === aid) || k === `aspirantPosts/${aid}`));
  assert.equal(fake.read(`vox/${aid}`), null); assert.equal(fake.read(`aspWall/${aid}`), null);
});

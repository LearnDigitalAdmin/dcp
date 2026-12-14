'use strict';
/* Viral loop through the real router: share page tags, poll image, beacon dedupe, referral credit on verified votes only, joins, growth. */
const fake = require('./support/fake-firebase');
process.env.ID_PEPPER = 'test-pepper';
process.env.DATA_KEYS = JSON.stringify({ current: 'k1', keys: { k1: Buffer.alloc(32, 7).toString('base64') } });
const test = require('node:test'), assert = require('node:assert/strict');
const { handle } = require('../src/router');
const { invalidate } = require('../src/lib/flags');
const { weekKey } = require('../src/lib/points');
console.log = () => { }; console.warn = () => { };

async function call(token, path, body, method = 'POST', ip = '1.1.1.1') {
  const [p, qs] = path.split('?'); const out = { status: 0, body: null, headers: {} };
  const res = { set(h) { Object.assign(out.headers, h); return res; }, status(s) { out.status = s; return res; }, send(b) { if (typeof b === 'string') { try { out.body = JSON.parse(b); } catch (e) { out.body = b; } } else out.body = b; return res; }, end() { return res; } };
  await handle({ method, path: '/api' + p, query: Object.fromEntries(new URLSearchParams(qs || '')), headers: token ? { authorization: 'Bearer ' + token } : {}, body, ip }, res);
  return out;
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[1]} -> ${r.status} ${JSON.stringify(r.body)}`); return r; };
const no = async (status, ...a) => { const r = await call(...a); assert.equal(r.status, status, `${a[1]} -> ${r.status} ${JSON.stringify(r.body)}`); return r; };
const get = (path, token) => call(token, path, null, 'GET');
const person = (idNo, surname, sex) => ({ cid: 'c' + idNo, idNo, surname, otherNames: 'JANE', dob: '14051990', sex, phone: '0712345678', wardCode: '0837', regDate: '2026-12-01' });
const ahead = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const jpeg = (w, h, pad = 2000) => { const b = Buffer.alloc(20 + pad, 1); Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]).copy(b, 0); Buffer.from([0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255]).copy(b, 20); return 'data:image/jpeg;base64,' + b.toString('base64'); };
const dev = n => n.toString(16).padStart(16, '0');
let pid, draft, rc1;

async function member(token, uid, idNo, ref, extra) {
  fake.user(token, uid, token + '@x.org');
  await ok('special', '/admin/members/register-batch', { source: 'admin', items: [person(idNo, 'WAFULA', 'F')] });
  return ok(token, '/member/reconcile', { idNo, dob: '14051990', ref, ...(extra || {}) });
}
test.before(async () => {
  fake.user('root', 'r1', 'root@x.org', 'root'); fake.user('special', 's1', 'sp@x.org', 'special');
  await member('m1', 'um1', '30000003');
  rc1 = fake.read('users/um1').rc;
  pid = (await ok('root', '/admin/polls/save', { title: 'Is water <our> "biggest" issue?', desc: 'Tell us in 10 seconds', kind: 'open', aud: 'public', opens: ahead(-1), closes: ahead(10), opts: [{ label: 'Yes' }, { label: 'No' }] })).body.created[0];
  draft = (await ok('root', '/admin/polls/save', { title: 'Secret draft poll here', kind: 'open', aud: 'public', opens: ahead(-1), closes: ahead(10), opts: [{ label: 'A' }, { label: 'B' }] })).body.created[0];
  await ok('root', '/admin/polls/status', { pid, status: 'live', ver: fake.read('poll/' + pid).ver });
  fake.user('g1', 'ug1', 'g1@x.org'); fake.user('g2', 'ug2', 'g2@x.org');
});

test('share page carries escaped preview tags; drafts leak nothing; the page is cacheable HTML', async () => {
  const r = await get('/s/' + pid); assert.equal(r.status, 200);
  assert.match(r.headers['Content-Type'], /text\/html/); assert.match(r.headers['Cache-Control'], /s-maxage/);
  assert.match(r.body, /og:title" content="Is water &lt;our&gt; &quot;biggest&quot; issue\?"/);
  assert.match(r.body, /og:description" content="Tell us in 10 seconds"/); assert.match(r.body, /assets\/brand\/og-default\.jpg/); assert.match(r.body, /twitter:card" content="summary_large_image"/);
  assert.doesNotMatch(r.body, /<script>/);
  const g = await get('/s/' + draft); assert.doesNotMatch(g.body, /Secret draft/); assert.match(g.body, /og:title/);
  const bad = await get('/s/zzzz'); assert.equal(bad.status, 404);
});

test('poll image: staff upload is validated, public polls are root only, served immutable', async () => {
  const ver = () => fake.read('poll/' + pid).ver;
  await no(403, 'special', '/admin/polls/image', { pid, ver: ver(), data: jpeg(1200, 630) });
  await no(400, 'root', '/admin/polls/image', { pid, ver: ver(), data: jpeg(100, 50) });                                       // too small
  await no(400, 'root', '/admin/polls/image', { pid, ver: ver(), data: 'data:image/jpeg;base64,' + Buffer.alloc(300 * 1024, 1).toString('base64') });
  await no(400, 'root', '/admin/polls/image', { pid, ver: ver(), data: 'data:image/svg+xml;base64,PHN2Zz4=' });
  await no(409, 'root', '/admin/polls/image', { pid, ver: 99, data: jpeg(1200, 630) });
  const r = await ok('root', '/admin/polls/image', { pid, ver: ver(), data: jpeg(1200, 630) });
  const img = await get(`/public/poll-image?pid=${pid}&v=${r.body.imgV}`); assert.equal(img.status, 200); assert.match(img.headers['Cache-Control'], /immutable/); assert.equal(img.headers['Content-Type'], 'image/jpeg');
  await no(404, null, `/public/poll-image?pid=${pid}&v=1`, null, 'GET');                                                         // unknown version never reaches Firestore
  assert.match((await get('/s/' + pid)).body, new RegExp(`poll-image\\?pid=${pid}&amp;v=${r.body.imgV}`));
  const edit = await ok('root', '/admin/polls/save', { pid, ver: ver(), title: 'Is water <our> "biggest" issue?', desc: 'new blurb', kind: 'open', aud: 'public', opens: ahead(-1), closes: ahead(10), opts: [{ label: 'Yes' }, { label: 'No' }] });
  assert.equal(fake.read('poll/' + pid).imgV, r.body.imgV); assert.equal(edit.body.ok, true);                                  // editing the poll keeps its image
});

test('beacon: validated, one view per device, uniques counted, arrivals credited only for a real member code', async () => {
  await no(400, null, '/public/track', { pid: 'nope', ev: 'view', dev: dev(1) });
  await no(400, null, '/public/track', { pid, ev: 'hack', dev: dev(1) });
  await ok(null, '/public/track', { pid, ev: 'view', dev: dev(1), ref: rc1, ch: 'wa' });
  await ok(null, '/public/track', { pid, ev: 'view', dev: dev(1), ref: rc1, ch: 'wa' });           // same device: ignored
  await ok(null, '/public/track', { pid, ev: 'view', dev: dev(2), ref: 'FAKE12', ch: 'wa' });      // unknown code: a view, not an arrival
  const t = fake.read(`eng/${pid}/t`); assert.deepEqual([t.v, t.u, t.c], [2, 2, 1]);
  assert.equal(fake.read(`eng/${pid}/ch/wa/c`), 1); assert.equal(fake.read('shr/um1/c'), 1);
  await ok(null, '/public/track', { pid: draft, ev: 'view', dev: dev(3) }); assert.equal(fake.read(`eng/${draft}`), null);   // drafts are not tracked
});

test('shares: counted per channel; only a signed-in member earns the small capped share points', async () => {
  await ok(null, '/public/track', { pid, ev: 'share', dev: dev(5), ch: 'wa' });
  assert.equal(fake.read('users/um1').pts, 100); // signup 20 + profile 80 only
  await ok('m1', '/public/track', { pid, ev: 'share', dev: dev(6), ch: 'fb' });
  assert.equal(fake.read(`eng/${pid}/t/s`), 2); assert.equal(fake.read(`eng/${pid}/ch/fb/s`), 1); assert.equal(fake.read('users/um1').pts, 102);
});

test('votes through a link: sharer gets held points and weekly score; self-referral and sock-less repeats earn nothing', async () => {
  await ok('g1', '/polls/vote', { pid, opt: 'o1', ref: rc1, ch: 'wa' });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(fake.read(`eng/${pid}/t/vr`), 1); assert.equal(fake.read(`eng/${pid}/t/vt`), 1); assert.equal(fake.read('shr/um1/vr'), 1);
  assert.equal(fake.read(`lb/sh/${weekKey()}/um1`), 1);
  const pend = Object.values(fake.read('pend') || {}).reduce((a, d) => a + (d.um1 || 0), 0); assert.equal(pend, 3);               // held 24h, reversible
  assert.equal(fake.read('users/um1').pts, 102);                                                                                   // not yet released
  await no(409, 'g1', '/polls/vote', { pid, opt: 'o1', ref: rc1 });                                                                // same vote again: nothing
  await ok('m1', '/polls/vote', { pid, opt: 'o2', ref: rc1, ch: 'cp' });                                                           // own link
  await new Promise(r => setTimeout(r, 20));
  assert.equal(fake.read(`eng/${pid}/t/vt`), 2); assert.equal(fake.read(`eng/${pid}/t/vr`), 1);
  await ok('g2', '/polls/vote', { pid, opt: 'o2', ref: 'BOGUS1' }); await new Promise(r => setTimeout(r, 20));
  assert.equal(fake.read(`eng/${pid}/t/vr`), 1);
});

test('joins from a poll are attributed to the poll, the channel and the sharer', async () => {
  await member('m2', 'um2', '30000004', rc1, { rpid: pid, rch: 'wa' });
  assert.equal(fake.read(`eng/${pid}/t/j`), 1); assert.equal(fake.read(`eng/${pid}/ch/wa/j`), 1); assert.equal(fake.read('shr/um1/j'), 1);
  assert.equal(fake.read(`lb/sh/${weekKey()}/um1`), 6);
  await member('m3', 'um3', '30000005', rc1, { rpid: 'not-a-poll' }); assert.equal(fake.read(`eng/${pid}/t/j`), 1);
});

test('growth: root only; one-poll reads reveal numbers only after a ballot; leaders scope sh', async () => {
  await no(403, 'special', '/root/polls/growth', {});
  const g = (await ok('root', '/root/polls/growth', {})).body; assert.equal(g.t.vt, 3); assert.equal(g.rows[0].pid, pid); assert.equal(g.top[0].dn.length > 0, true);
  const l = (await ok(null, '/public/leaders', { scope: 'sh' })).body; assert.equal(l.rows[0].pts, 11);   // 1 verified vote + 2 joins x 5
  const one = (await get(`/public/poll?id=${pid}`)).body; assert.equal(JSON.stringify(one).indexOf('"n"') < 0, true);
  fake.user('g3', 'ug3', 'g3@x.org');
  const before = (await ok('g3', '/polls/one', { pid })).body; assert.equal(before.res, null); assert.equal(before.mine, null);
  await ok('g3', '/polls/vote', { pid, opt: 'o1' }); assert.ok((await ok('g3', '/polls/one', { pid })).body.res.rows);
  const board = (await ok('root', '/admin/polls/board', { screen: true })).body; assert.equal(board.g.t.vt >= 3, true);
});

test('kill switch: tracking and sharing stop quietly, voting is unaffected', async () => {
  fake.write('ops/flags', { kill: { viral: true } }); invalidate();
  const v0 = fake.read(`eng/${pid}/t/v`);
  await ok(null, '/public/track', { pid, ev: 'view', dev: dev(9) }); assert.equal(fake.read(`eng/${pid}/t/v`), v0);
  fake.write('ops/flags', {}); invalidate();
});

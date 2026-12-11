'use strict';
/* Opinion polls through the real router: hide-until-vote, one ballot, 3-day change, ward scope, blackout, kill switches, public polls. */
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

let a1, a2, wardPoll, countyPoll, nomPoll, pubPoll;
const POL = (o = {}) => ({ title: 'Who should be our MCA candidate?', kind: 'open', aud: 'member', opens: ahead(-1), closes: ahead(10), ...o });
const setFlags = f => { flags(f); };
const ballotKey = () => Object.keys(fake.read('pv/' + wardPoll) || {})[0];

test.before(async () => {
  fake.user('root', 'r1', 'root@x.org', 'root'); fake.user('special', 's1', 'sp@x.org', 'special');
  await ok('special', '/admin/members/register-batch', { source: 'admin', items: [person('30000001', 'KAMAU', 'F', '0837'), person('30000002', 'OTIENO', 'M', '0837'), person('30000003', 'WAFULA', 'F', '0837'), person('30000004', 'MAINA', 'M', '0838')] });
  const mk = async idNo => { const r = await ok('special', '/admin/aspirants/create', { idNo, position: 'MCA', areaCode: '0837', consent: true }); await ok('special', '/admin/aspirants/photo', { aid: r.aid, data: JPG }); await ok('special', '/admin/aspirants/manifesto', { aid: r.aid, items: [{ h: 'Water', b: 'Boreholes' }] }); await ok('special', '/admin/aspirants/status', { aid: r.aid, status: 'active' }); return r.aid; };
  a1 = await mk('30000001'); a2 = await mk('30000002');
  for (const [t, idNo] of [['m1', '30000003'], ['m2', '30000004']]) { fake.user(t, 'u' + t, t + '@x.org'); assert.equal((await ok(t, '/member/reconcile', { idNo, dob: '14051990' })).status, 'merged'); }
  fake.user('guest', 'ug', 'g@x.org');
  fake.user('p1', 'up1', 'jo.hn@gmail.com'); fake.user('p2', 'up2', 'john+vote@gmail.com'); fake.user('p3', 'up3', 'other@gmail.com');
});

test('creating: candidates required, public polls are root only, nothing is visible as a draft', async () => {
  await no(400, 'special', '/admin/polls/save', POL({ position: 'MCA', areaCode: '0837', opts: [{ aid: a1 }] }));
  await no(400, 'special', '/admin/polls/save', POL({ position: 'MCA', areaCode: '0837', opts: [{ aid: a1 }, { aid: 'f'.repeat(20) }] }));      // not an active aspirant
  await no(403, 'special', '/admin/polls/save', POL({ aud: 'public', opts: [{ label: 'Yes' }, { label: 'No' }] }));
  await no(403, 'm1', '/admin/polls/save', POL({ opts: [{ label: 'Yes' }, { label: 'No' }] }));
  await no(400, 'root', '/admin/polls/save', POL({ kind: 'nom', aud: 'public', opts: [{ label: 'Yes' }, { label: 'No' }] }));
  wardPoll = (await ok('special', '/admin/polls/save', POL({ position: 'MCA', areaCode: '0837', opts: [{ aid: a1 }, { aid: a2 }] }))).created[0];
  const bulk = await ok('special', '/admin/polls/save', POL({ title: 'MCA race, every ward', position: 'MCA', areaCode: '*' }));
  assert.equal(bulk.created.length, 1); assert.ok(bulk.skipped.length >= 1);                                                                 // wards with <2 aspirants are skipped, not invented
  nomPoll = (await ok('special', '/admin/polls/save', POL({ kind: 'nom', title: 'Nomination: MCA flag bearer', position: 'MCA', areaCode: '0837', opts: [{ aid: a1 }, { aid: a2 }] }))).created[0];
  pubPoll = (await ok('root', '/admin/polls/save', POL({ aud: 'public', title: 'Is water our biggest issue?', opts: [{ label: 'Yes' }, { label: 'No' }] }))).created[0];
  assert.deepEqual((await ok('m1', '/polls/list', {})).polls, []);                                                                           // drafts are invisible
  for (const pid of [wardPoll, nomPoll, pubPoll]) { const v = fake.read('poll/' + pid).ver; await ok(pid === pubPoll ? 'root' : 'special', '/admin/polls/status', { pid, status: 'live', ver: v }); }
});

test('hide-until-vote, ward scope, join call, staff cannot vote', async () => {
  setFlags({});
  const l1 = await ok('m1', '/polls/list', {});
  const mine = l1.polls.find(p => p.pid === wardPoll);
  assert.ok(mine && mine.mine === null && mine.res === null && !('n' in mine));                                                              // no numbers before voting
  assert.ok(!l1.polls.some(p => p.pid === nomPoll));                                                                                         // nomination poll waits for isNomCampaign
  assert.deepEqual(await ok('m1', '/polls/results', { pid: wardPoll }), { locked: true });
  assert.ok(!(await ok('m2', '/polls/list', {})).polls.some(p => p.pid === wardPoll));                                                       // other ward never sees it
  await no(403, 'm2', '/polls/vote', { pid: wardPoll, opt: 'o1' });
  const g = await ok('guest', '/polls/list', {}); assert.ok(g.teasers.some(t => t.pid === wardPoll) && !g.polls.some(p => p.pid === wardPoll));
  assert.equal((await no(403, 'guest', '/polls/vote', { pid: wardPoll, opt: 'o1' })).error.code, 'JOIN_FIRST');
  for (const t of ['root', 'special']) await no(403, t, '/polls/vote', { pid: wardPoll, opt: 'o1' });
  await no(401, null, '/polls/vote', { pid: wardPoll, opt: 'o1' });
  const pub = await get('/public/polls'); assert.ok(JSON.stringify(pub).indexOf('"n"') < 0 && pub.teasers.some(t => t.pid === wardPoll));       // cached edge copy carries no counts and no member-poll options
  assert.ok(pub.teasers.every(t => !t.opts));
});

test('vote reveals results; one ballot; change only after 3 days; counters follow', async () => {
  await no(400, 'm1', '/polls/vote', { pid: wardPoll, opt: 'o9' });
  const v = await ok('m1', '/polls/vote', { pid: wardPoll, opt: 'o1' });
  assert.equal(v.res.n, 1); assert.equal(v.res.rows[0].n, 1); assert.equal(v.mine, 'o1');
  assert.equal((await no(409, 'm1', '/polls/vote', { pid: wardPoll, opt: 'o1' })).error.code, 'CONFLICT');
  assert.equal((await no(409, 'm1', '/polls/vote', { pid: wardPoll, opt: 'o2' })).error.code, 'VOTE_LOCKED');
  assert.equal((await ok('m1', '/polls/results', { pid: wardPoll })).res.n, 1);
  assert.equal(fake.read('led/um1') && Object.values(fake.read('led/um1')).filter(x => x.a === 'poll_vote').length, 1);                     // points on the first vote
  const k = ballotKey(), rec = fake.read(`pv/${wardPoll}/${k}`); assert.ok(!JSON.stringify(rec).includes('um1'));                           // no account id in the ballot
  fake.write(`pv/${wardPoll}/${k}/t`, rec.t - 4 * 864e5);
  const c = await ok('m1', '/polls/vote', { pid: wardPoll, opt: 'o2' });
  assert.equal(c.changed, true); assert.equal(c.res.n, 1); assert.equal(c.res.rows[1].n, 1); assert.equal(c.res.rows[0].n, 0);
  assert.equal(Object.values(fake.read('led/um1')).filter(x => x.a === 'poll_vote').length, 1);                                              // changing a vote earns nothing
});

test('nomination polls follow isNomCampaign', async () => {
  await no(409, 'm1', '/polls/vote', { pid: nomPoll, opt: 'o1' });
  setFlags({ isNomCampaign: true });
  await ok('m1', '/polls/vote', { pid: nomPoll, opt: 'o1' });
  setFlags({ isNomCampaign: false });
  assert.equal((await no(409, 'm1', '/polls/vote', { pid: nomPoll, opt: 'o2' })).error.code, 'POLL_CLOSED');
  assert.equal((await ok('m1', '/polls/results', { pid: nomPoll })).res.n, 1);                                                               // voters keep their results after it closes
  setFlags({});
});

test('blackout and kill switches', async () => {
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  setFlags({ electionDate: today });
  const r = await ok('m1', '/polls/results', { pid: wardPoll }); assert.equal(r.res.hidden, 'blackout');
  await ok('special', '/admin/polls/board', {});                                                                                              // staff always see results
  assert.equal((await ok('special', '/admin/polls/board', { screen: true })).hidden, 'blackout');                                            // the big screen is a publication
  setFlags({ kill: { results: true } }); assert.equal((await ok('m1', '/polls/results', { pid: wardPoll })).res.hidden, 'off');
  setFlags({ kill: { voting: true } }); await no(503, 'm2', '/polls/vote', { pid: wardPoll, opt: 'o1' });
  setFlags({ kill: { polls: true } }); await no(503, 'm1', '/polls/list', {}); assert.deepEqual((await get('/public/polls')).polls, []);
  setFlags({ readOnly: true }); await no(503, 'm1', '/polls/vote', { pid: wardPoll, opt: 'o1' }); setFlags({});
});

test('root pauses a poll; special cannot undo it', async () => {
  const v = fake.read('poll/' + wardPoll).ver;
  await no(403, 'special', '/admin/polls/status', { pid: wardPoll, status: 'paused', ver: v });
  const p = await ok('root', '/admin/polls/status', { pid: wardPoll, status: 'paused', ver: v });
  await no(403, 'special', '/admin/polls/status', { pid: wardPoll, status: 'live', ver: p.ver });
  await no(404, 'm1', '/polls/results', { pid: wardPoll });                                                                                  // paused polls vanish for members
  await ok('root', '/admin/polls/status', { pid: wardPoll, status: 'live', ver: p.ver });
});

test('public poll: any verified Google account, Gmail aliases are one person, results only after voting', async () => {
  const pv = await ok('p1', '/polls/vote', { pid: pubPoll, opt: 'o1' }); assert.equal(pv.res.n, 1);
  await no(409, 'p2', '/polls/vote', { pid: pubPoll, opt: 'o2' });                                                                           // jo.hn@gmail.com == john+vote@gmail.com
  await no(409, 'p1', '/polls/vote', { pid: pubPoll, opt: 'o2' });
  assert.equal((await ok('p3', '/polls/results', { pid: pubPoll })).locked, true);
  fake.user('unv', 'uunv', 'x@x.org'); // email not verified is modelled by missing email
  const r = await ok('p3', '/polls/vote', { pid: pubPoll, opt: 'o2' }); assert.equal(r.res.n, 2);
  await no(403, 'special', '/polls/vote', { pid: pubPoll, opt: 'o1' });
  setFlags({ kill: { resultsPublic: true } }); assert.equal((await ok('p3', '/polls/results', { pid: pubPoll })).res.hidden, 'off'); setFlags({});
});

test('staff board, filters data, freeze after votes, recount repairs, delete rules', async () => {
  const b = await ok('special', '/admin/polls/board', {}); const row = b.rows.find(x => x.pid === wardPoll);
  assert.equal(row.n, 1); assert.equal(row.opts[1].n, 1);
  await no(403, 'm1', '/admin/polls/board', {});
  const d = await ok('special', '/admin/polls/detail', { pid: wardPoll }); assert.equal(d.opts[1].w['0837'], 1); assert.equal(d.opts[1].s.F, 1);
  const ver = fake.read('poll/' + wardPoll).ver;
  await no(409, 'special', '/admin/polls/save', { ...POL({ position: 'MCA', areaCode: '0837', opts: [{ aid: a2 }, { aid: a1 }] }), pid: wardPoll, ver });  // candidates frozen
  await no(409, 'special', '/admin/polls/save', { ...POL({ title: 'Reworded question text', position: 'MCA', areaCode: '0837', opts: [{ aid: a1 }, { aid: a2 }] }), pid: wardPoll, ver: ver - 1 });  // stale version
  await ok('special', '/admin/polls/save', { ...POL({ title: 'Reworded question text', position: 'MCA', areaCode: '0837', opts: [{ aid: a1 }, { aid: a2 }] }), pid: wardPoll, ver });
  fake.write('ptn/' + wardPoll, null);
  await no(409, 'root', '/root/polls/recount', { pid: wardPoll });                                                                             // still open
  await no(403, 'special', '/root/polls/recount', { pid: wardPoll });
  const v2 = fake.read('poll/' + wardPoll).ver; await ok('root', '/admin/polls/status', { pid: wardPoll, status: 'closed', ver: v2 });
  assert.equal((await ok('root', '/root/polls/recount', { pid: wardPoll })).n, 1);
  assert.equal((await ok('special', '/admin/polls/board', {})).rows.find(x => x.pid === wardPoll).opts[1].n, 1);
  await no(403, 'special', '/admin/polls/delete', { pid: wardPoll, confirm: 'x' });
  await no(400, 'root', '/admin/polls/delete', { pid: wardPoll, confirm: 'wrong' });
  await ok('root', '/admin/polls/delete', { pid: wardPoll, confirm: 'Reworded question text' });
  assert.equal(fake.read('pv/' + wardPoll), null);
});

'use strict';
/* End to end through the real router: roles, agents, aspirants, manifestos, publishing, deletion. */
const fake = require('./support/fake-firebase');
process.env.ID_PEPPER = 'test-pepper';
process.env.DATA_KEYS = JSON.stringify({ current: 'k1', keys: { k1: Buffer.alloc(32, 7).toString('base64') } });
const test = require('node:test'), assert = require('node:assert/strict');
const { handle } = require('../src/router');
console.log = () => { }; console.warn = () => { };

async function call(token, path, body, method = 'POST') {
  const [p, qs] = path.split('?');
  const out = { status: 0, body: null, headers: {} };
  const res = { set(h) { Object.assign(out.headers, h); return res; }, status(s) { out.status = s; return res; }, send(b) { out.body = typeof b === 'string' ? JSON.parse(b) : b; return res; }, end() { return res; } };
  await handle({ method, path: '/api' + p, query: Object.fromEntries(new URLSearchParams(qs || '')), headers: token ? { authorization: 'Bearer ' + token } : {}, body, ip: '1.1.1.1' }, res);
  return out;
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[1]} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const no = async (status, ...a) => { const r = await call(...a); assert.equal(r.status, status, `${a[1]} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const JPG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString('base64');
const person = (idNo, surname, dob, sex, wardCode) => ({ cid: 'c' + idNo, idNo, surname, otherNames: 'JANE', dob, sex, phone: '0712345678', wardCode, regDate: '2026-12-01' });
const signIn = async (token, uid, email) => { fake.user(token, uid, email); await ok(token, '/auth/claim', {}); };
let aid;

test.before(async () => {
  fake.user('root', 'r1', 'root@x.org', 'root'); fake.user('special', 's1', 'sp@x.org', 'special');
  const r = await ok('special', '/admin/members/register-batch', { source: 'admin', items: [person('30000001', 'KAMAU', '14051990', 'F', '0837'), person('30000002', 'OTIENO', '1988', 'M', '0838')] });
  assert.equal(r.summary.ok, 2);
});

test('duplicate registration is reported with who and where', async () => {
  const r = await ok('special', '/admin/members/register-batch', { source: 'admin', items: [{ ...person('30000001', 'KAMAU', '14051990', 'F', '0837'), cid: 'other' }] });
  assert.equal(r.results[0].status, 'duplicate'); assert.equal(r.results[0].existing.name, 'Jane K.'); assert.equal(r.results[0].existing.wardCode, '0837');
});

test('reconcile: a year-only record needs the phone digits; a full record never matches a bare year', async () => {
  fake.user('m1', 'm1', 'm1@x.org'); fake.user('m2', 'm2', 'm2@x.org');
  assert.equal((await ok('m1', '/member/reconcile', { idNo: '30000002', dob: '02031988' })).status, 'no_match');
  assert.equal((await ok('m1', '/member/reconcile', { idNo: '30000002', dob: '02031988', last4: '5678' })).status, 'merged');
  assert.equal((await ok('m2', '/member/reconcile', { idNo: '30000001', dob: '1990' })).status, 'no_match');
});

test('team: only root/special invite, specials cannot add specials', async () => {
  fake.user('m3', 'm3', 'm3@x.org');
  await no(403, 'm3', '/admin/admins/add', { email: 'a@x.org', role: 'candidate' });
  await no(403, 'special', '/admin/admins/add', { email: 'a@x.org', role: 'special' });
  await ok('special', '/admin/admins/add', { email: 'agent1@x.org', role: 'candidate', name: 'One' });
  await ok('root', '/admin/admins/add', { email: 'agent2@x.org', role: 'candidate' });
  await ok('special', '/admin/admins/add', { email: 'party@x.org', role: 'agent' });
  await no(409, 'special', '/admin/admins/add', { email: 'agent1@x.org', role: 'agent' });
  await no(400, 'special', '/admin/admins/add', { email: 'agent9@x.org', role: 'candidate', aid: 'f'.repeat(20) });
  await signIn('a1', 'ua1', 'agent1@x.org'); await signIn('a2', 'ua2', 'agent2@x.org'); await signIn('pa', 'upa', 'party@x.org');
  assert.equal(fake.claims.get('ua1').role, 'candidate');
});

test('an agent creates their aspirant only for a real member they can identify', async () => {
  const body = { idNo: '30000001', dob: '14/05/1990', position: 'MCA', areaCode: '0837', consent: true, profile: { slogan: 'Kazi' } };
  await no(403, 'pa', '/admin/aspirants/create', body);
  await no(400, 'a1', '/admin/aspirants/create', { ...body, consent: false });
  await no(400, 'a1', '/admin/aspirants/create', { ...body, dob: '15/05/1990' });
  await no(400, 'a1', '/admin/aspirants/create', { ...body, idNo: '39999999' });
  await no(400, 'a1', '/admin/aspirants/create', { ...body, areaCode: '0838' });
  ({ aid } = await ok('a1', '/admin/aspirants/create', body));
  await no(409, 'a1', '/admin/aspirants/create', body);                                 // one aspirant per agent
  await no(409, 'special', '/admin/aspirants/create', body);                            // one profile per member
  assert.equal(fake.read(`aspPub/${aid}`), null);                                       // draft is not public
  assert.equal((await ok(null, '/public/aspirants', null, 'GET')).rows.length, 0);
});

test('many agents, one editor; an agent serves one aspirant', async () => {
  await ok('special', '/admin/aspirants/agents', { aid, email: 'agent2@x.org', action: 'attach' });
  const v = await ok('a2', '/admin/aspirants/get', { aid });
  assert.equal(v.perms.edit, false); assert.equal(v.agents.length, 2); assert.ok(v.agents.find(a => a.email === 'agent1@x.org').editor);
  await no(403, 'a2', '/admin/aspirants/manifesto', { aid, items: [] });
  await no(403, 'a1', '/admin/aspirants/agents', { aid, email: 'agent2@x.org', action: 'editor' });
  const other = await ok('root', '/admin/aspirants/create', { idNo: '30000002', position: 'MP', areaCode: '168', consent: true });
  await no(409, 'root', '/admin/aspirants/agents', { aid: other.aid, email: 'agent2@x.org', action: 'attach' });
  await no(403, 'a1', '/admin/aspirants/get', { aid: other.aid });
});

test('editor writes profile, manifesto and photo; stale versions are refused; HQ publishes', async () => {
  let v = (await ok('a1', '/admin/aspirants/get', { aid })).aspirant.ver;
  await no(400, 'a1', '/admin/aspirants/update', { aid, ver: v, profile: { ballotName: 'Jane', links: { x: 'javascript:alert(1)' } } });
  await no(403, 'a1', '/admin/aspirants/update', { aid, ver: v, profile: { ballotName: 'Jane' }, position: 'MP', areaCode: '168' });
  ({ ver: v } = await ok('a1', '/admin/aspirants/update', { aid, ver: v, profile: { ballotName: 'Mama Jane', bio: 'Line one\nLine two', publicPhone: '0712345678' } }));
  await no(409, 'a1', '/admin/aspirants/update', { aid, ver: v - 1, profile: { ballotName: 'Old' } });
  await no(400, 'special', '/admin/aspirants/status', { aid, status: 'active' });        // nothing to show yet
  await no(400, 'a1', '/admin/aspirants/manifesto', { aid, ver: v, items: [{ h: 'Water', b: '' }] });
  const m = await ok('a1', '/admin/aspirants/manifesto', { aid, ver: v, items: [{ h: 'Water', b: 'Boreholes in every village' }] });
  await no(400, 'a1', '/admin/aspirants/photo', { aid, ver: m.ver, data: 'data:image/jpeg;base64,' + Buffer.alloc(300, 1).toString('base64') });
  const ph = await ok('a1', '/admin/aspirants/photo', { aid, ver: m.ver, data: JPG });
  await no(403, 'a1', '/admin/aspirants/status', { aid, status: 'active' });
  await ok('special', '/admin/aspirants/status', { aid, status: 'active' });
  await no(400, 'a1', '/admin/aspirants/photo', { aid, data: null });                   // a live profile keeps its photo
  await no(400, 'a1', '/admin/aspirants/manifesto', { aid, items: [] });
  const p = (await ok(null, `/public/aspirant?id=${aid}`, null, 'GET')).aspirant;
  assert.equal(p.name, 'Mama Jane'); assert.equal(p.manifesto[0].h, 'Water'); assert.equal(p.bio, 'Line one\nLine two');
  for (const k of ['mid', 'editor', 'consentAt', 'createdBy']) assert.ok(!(k in p), k);
  const img = await call(null, `/public/aspirant-photo?id=${aid}&v=${ph.photoV}`, null, 'GET');
  assert.equal(img.status, 200); assert.ok(Buffer.isBuffer(img.body)); assert.equal(img.headers['Content-Type'], 'image/jpeg');
  await no(404, null, `/public/aspirant-photo?id=${aid}&v=1`, null, 'GET');
});

test('kill switches: campaign silence freezes agents; hiding pages does not delete', async () => {
  fake.write('ops/flags', { kill: { aspirantEdit: true } }); require('../src/lib/flags').invalidate();
  await no(503, 'a1', '/admin/aspirants/manifesto', { aid, items: [] });
  fake.write('ops/flags', { kill: { aspirants: true } }); require('../src/lib/flags').invalidate();
  await no(503, null, '/public/aspirants', null, 'GET');
  fake.write('ops/flags', null); require('../src/lib/flags').invalidate();
});

test('deactivate hides; editor hand-over; suspension and removal take effect', async () => {
  await ok('special', '/admin/aspirants/status', { aid, status: 'inactive' });
  await no(404, null, `/public/aspirant?id=${aid}`, null, 'GET');
  await ok('special', '/admin/aspirants/agents', { aid, email: 'agent2@x.org', action: 'editor' });
  await no(403, 'a1', '/admin/aspirants/manifesto', { aid, items: [] });
  await ok('a2', '/admin/aspirants/manifesto', { aid, items: [{ h: 'Roads', b: 'Grade the access roads' }] });
  await ok('special', '/admin/admins/status', { email: 'agent2@x.org', status: 'suspended' });
  await no(403, 'a2', '/admin/aspirants/get', { aid });
  await no(403, 'special', '/admin/admins/remove', { email: 'agent2@x.org' });
  await ok('root', '/admin/admins/remove', { email: 'agent2@x.org' });
  assert.ok(!(await ok('root', '/admin/aspirants/get', { aid })).agents.some(a => a.email === 'agent2@x.org'));
});

test('only root deletes, with the name typed; agents are freed, the member stays', async () => {
  await no(403, 'special', '/admin/aspirants/delete', { aid, confirm: 'Mama Jane' });
  await no(400, 'root', '/admin/aspirants/delete', { aid, confirm: 'wrong' });
  const members = [...fake.fs.keys()].filter(k => k.startsWith('members/')).length;
  await ok('root', '/admin/aspirants/delete', { aid, confirm: 'mama jane' });
  assert.ok(!fake.fs.has(`aspirants/${aid}`) && !fake.fs.has(`aspirantPhotos/${aid}`));
  assert.equal(fake.read(`adm/aspirants/${aid}`), null);
  assert.equal([...fake.fs.keys()].filter(k => k.startsWith('members/')).length, members);
  assert.ok([...fake.fs.entries()].every(([k, d]) => !k.startsWith('invites/') || d.aid !== aid));
});

test('nightly resync rebuilds lost snapshots', async () => {
  const [row] = (await ok('root', '/admin/aspirants/list', {})).rows;
  fake.write('adm/aspirants', null);
  await require('../src/handlers/aspirants').resync();
  const { rows } = await ok('root', '/admin/aspirants/list', {});
  assert.deepEqual(rows.map(r => r.aid), [row.aid]);
});

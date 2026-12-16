/* Security-rules tests. Run with the emulators:  npm run test:rules   (needs firebase-tools + @firebase/rules-unit-testing)
 * NOT executed in the authoring environment (no network): run this before go-live. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-dcp',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8') }, database: { rules: fs.readFileSync('database.rules.json', 'utf8') }, storage: { rules: fs.readFileSync('storage.rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async c => { await c.database().ref('live/stats/total').set(5); await c.database().ref('ops/flags/lockdown').set(false); await c.database().ref('users/u1/pts').set(10); await c.database().ref('adm/x').set(1); await c.database().ref('pend/u1').set(1); });
});
after(() => env && env.cleanup());
const member = () => env.authenticatedContext('u1', { role: 'member' }), other = () => env.authenticatedContext('u2', { role: 'member' }), root = () => env.authenticatedContext('r1', { role: 'root' }), special = () => env.authenticatedContext('s1', { role: 'special' });

test('Firestore is closed to every client, even root', async () => {
  for (const c of [env.unauthenticatedContext(), member(), root()]) { await assertFails(c.firestore().doc('members/a').get()); await assertFails(c.firestore().doc('members/a').set({ a: 1 })); }
});
test('RTDB: live stats are staff-only (the public uses the cached API), never writable by clients', async () => {
  await assertFails(env.unauthenticatedContext().database().ref('live/stats/total').get()); await assertFails(member().database().ref('live/stats/total').get());
  await assertSucceeds(special().database().ref('live/stats/total').get());
  for (const c of [env.unauthenticatedContext(), member(), root()]) await assertFails(c.database().ref('live/stats/total').set(9999));
});
test('RTDB: a member reads only their own profile', async () => {
  await assertSucceeds(member().database().ref('users/u1').get()); await assertFails(other().database().ref('users/u1').get());
  await assertFails(member().database().ref('users/u1/pts').set(1e6));
});
test('RTDB: ops flags root-only read; adm root/special read; counters/caps server-only', async () => {
  await assertSucceeds(root().database().ref('ops/flags').get()); await assertFails(special().database().ref('ops/flags').get()); await assertFails(member().database().ref('ops/flags').get());
  await assertSucceeds(special().database().ref('adm').get()); await assertFails(member().database().ref('adm').get());
  for (const p of ['pend/u1', 'cap/u1', 'rl/u1', 'refs/x']) { await assertFails(member().database().ref(p).get()); await assertFails(root().database().ref(p).set(1)); }
});
test('RTDB: aspirant snapshots are server-only; the admin index is root/special read', async () => {
  for (const p of ['aspIdx', 'aspPub', 'aspWall', 'rsvp', 'rsvpN', 'vox']) { await assertFails(env.unauthenticatedContext().database().ref(p).get()); await assertFails(root().database().ref(p + '/x').set(1)); }
  await assertSucceeds(special().database().ref('adm/aspirants').get()); await assertFails(member().database().ref('adm/aspirants').get());
});
test('Storage: nobody uploads without the matching aspirant claim', async () => {
  await assertFails(member().storage().ref('aspirants/a1/photo.jpg').put(new Uint8Array([1, 2, 3]), { contentType: 'image/jpeg' }));
});

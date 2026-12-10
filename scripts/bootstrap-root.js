/* One-time: create the FIRST root account. There is no sign-up for admins, so root is seeded from a trusted machine.
 * Usage:  GOOGLE_APPLICATION_CREDENTIALS=key.json node scripts/bootstrap-root.js you@gmail.com
 * The person must then sign in once with that Google account (the app claims the role automatically).
 * Delete the service-account key afterwards. Requires: npm i firebase-admin (in functions/). */
const path = require('path');
const admin = require(path.join(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));
const crypto = require('crypto');
const email = (process.argv[2] || '').trim().toLowerCase();
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error('Usage: node scripts/bootstrap-root.js you@gmail.com'); process.exit(1); }
admin.initializeApp({ databaseURL: process.env.RTDB_URL });
(async () => {
  const id = crypto.createHash('sha256').update(email).digest('hex');
  await admin.firestore().collection('invites').doc(id).set({ email, role: 'root', status: 'active', by: 'bootstrap', at: admin.firestore.FieldValue.serverTimestamp() }, { merge: false });
  const f = admin.database().ref('ops/flags');
  if (!(await f.get()).exists()) await f.set({ lockdown: false, readOnly: false, kill: {}, isNomCampaign: false, nominationDate: '2027-05-08', electionDate: '2027-08-10', target: 20000, scope: { level: 'constituency', code: '168' } });
  console.log('Root invite created for', email, '- sign in once with this Google account.');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

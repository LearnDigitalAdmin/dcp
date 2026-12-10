/* Seeds provisional Naivasha villages into RTDB public/villages (party-editable afterwards from the root console).
 * Usage: RTDB_URL=... GOOGLE_APPLICATION_CREDENTIALS=key.json node scripts/seed-villages.js */
const path = require('path');
const admin = require(path.join(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));
const G = require('../shared/geo-nakuru.js'), V = require('../shared/validate.js');
admin.initializeApp({ databaseURL: process.env.RTDB_URL });
(async () => {
  const upd = {}; let n = 0;
  G.counties.forEach(c => c[2].forEach(k => k[2].forEach(w => (w[3] || []).forEach(v => { upd[`public/villages/${w[0]}/${V.keySafe(v.toLowerCase())}`] = v; n++; }))));
  await admin.database().ref().update(upd); console.log('seeded', n, 'villages'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

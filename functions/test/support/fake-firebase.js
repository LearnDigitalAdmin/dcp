'use strict';
/* Tiny in-memory stand-in for the parts of firebase-admin the API uses, so routes can be tested end to end with no
 * emulator and no installed packages. Not a rules or index simulator: tests/rules.test.js covers rules. */
const Module = require('module');
const fs = new Map(); // 'collection/id' -> data
let tree = {}, auto = 0;
const users = new Map(); // token -> decoded claims
const claims = new Map();
const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)));

/* ---- Firestore ---- */
const snap = ref => { const d = fs.get(ref.path); return { exists: d !== undefined, id: ref.id, ref, data: () => clone(d) }; };
function docRef(c, id) {
  const ref = {
    id, path: `${c}/${id}`,
    get: async () => snap(ref),
    create: async d => { if (fs.has(ref.path)) throw Object.assign(new Error('exists'), { code: 6 }); fs.set(ref.path, clone(d)); },
    set: async d => { fs.set(ref.path, clone(d)); },
    update: async d => { if (!fs.has(ref.path)) throw new Error('no doc ' + ref.path); fs.set(ref.path, { ...fs.get(ref.path), ...clone(d) }); },
    delete: async () => { fs.delete(ref.path); }
  };
  return ref;
}
function query(c, filters = [], n = Infinity, sort = null, after = null) {
  return {
    where: (f, op, v) => { if (!['==', '>', '<='].includes(op)) throw new Error('only ==, >, <='); return query(c, filters.concat([[f, v, op]]), n, sort, after); },
    orderBy: (f, dir) => query(c, filters, n, typeof f === 'string' ? [f, dir === 'desc' ? -1 : 1] : sort, after),
    startAfter: v => query(c, filters, n, sort, v),
    limit: k => query(c, filters, k, sort, after),
    get: async () => {
      const gv = (k, f) => (f === '__name__' ? k.slice(c.length + 1) : f.split('.').reduce((o, x) => (o == null ? o : o[x]), fs.get(k)));
      let keys = [...fs.keys()].filter(k => k.startsWith(c + '/') && filters.every(([f, v, op]) => (op === '>' ? gv(k, f) > v : op === '<=' ? gv(k, f) <= v : gv(k, f) === v)));
      if (sort) { const [f, d] = sort, val = k => gv(k, f); keys.sort((x, y) => (val(x) > val(y) ? d : val(x) < val(y) ? -d : 0)); if (after != null) keys = keys.filter(k => (val(k) - after) * d > 0); }
      const docs = keys.slice(0, n).map(k => snap(docRef(c, k.slice(c.length + 1))));
      return { docs, size: docs.length };
    }
  };
}
const firestore = () => ({
  collection: c => Object.assign(query(c), { doc: id => { if (!id || String(id).includes('/')) throw new Error('bad doc id ' + id); return docRef(c, id); }, add: async d => { fs.set(`${c}/auto${++auto}`, clone(d)); } }),
  runTransaction: async fn => {
    const ops = [];
    const out = await fn({ get: r => r.get(), create: (r, d) => ops.push(() => r.create(d)), set: (r, d) => ops.push(() => r.set(d)), update: (r, d) => ops.push(() => r.update(d)), delete: r => ops.push(() => r.delete()) });
    for (const op of ops) await op();
    return out;
  },
  batch: () => { const ops = [], fresh = []; return { create: (r, d) => { fresh.push(r); ops.push(() => r.create(d)); }, update: (r, d) => ops.push(() => r.update(d)), delete: r => ops.push(() => r.delete()), commit: async () => { for (const r of fresh) if ((await r.get()).exists) throw Object.assign(new Error('exists'), { code: 6 }); for (const op of ops) await op(); } }; }
});
firestore.FieldValue = { serverTimestamp: () => Date.now() };
firestore.FieldPath = { documentId: () => '__name__' };

/* ---- Realtime Database ---- */
const parts = p => String(p || '').split('/').filter(Boolean);
const read = p => { let n = tree; for (const k of parts(p)) { n = n == null ? null : n[k]; } return n === undefined ? null : clone(n); };
function write(p, v) {
  const ks = parts(p), last = ks.pop(); let n = tree;
  for (const k of ks) { if (typeof n[k] !== 'object' || n[k] === null) n[k] = {}; n = n[k]; }
  if (v === null || v === undefined) delete n[last];
  else if (v && v.__inc !== undefined) n[last] = (n[last] || 0) + v.__inc;
  else n[last] = clone(v);
}
const rsnap = p => { const v = read(p); return { val: () => v, forEach: f => Object.entries(v || {}).forEach(([key, x]) => { f({ key, val: () => x, forEach: g => Object.entries(x || {}).forEach(([k2, y]) => g({ key: k2, val: () => y })) }); }), numChildren: () => Object.keys(v || {}).length }; };
const database = () => ({
  ref: (p = '') => ({
    once: async () => rsnap(p),
    set: async v => write(p, v),
    update: async o => { for (const [k, v] of Object.entries(o)) write(`${p}/${k}`, v); },
    // Like the Admin SDK with nothing cached: fn(null) runs first, and undefined there aborts without reading the server.
    transaction: async fn => {
      let nv = fn(null);
      if (nv === undefined) return { committed: false, snapshot: { val: () => null, exists: () => false } };
      if (read(p) != null) nv = fn(read(p)); // server disagrees with the null guess: rerun with the real value
      if (nv === undefined) return { committed: false, snapshot: rsnap(p) };
      write(p, nv); return { committed: true, snapshot: rsnap(p) };
    },
    push: () => ({ key: 'k' + (++auto) }),
    orderByValue: () => ({ limitToLast: n => ({ once: async () => { const e = Object.entries(read(p) || {}).sort((a, b) => a[1] - b[1]).slice(-n); return { val: () => Object.fromEntries(e), forEach: f => e.forEach(([key, v]) => f({ key, val: () => v })) }; } }) })
  })
});
database.ServerValue = { increment: n => ({ __inc: n }), TIMESTAMP: 1 };

const auth = () => ({
  verifyIdToken: async t => { const u = users.get(t); if (!u) throw new Error('bad token'); return { ...u, ...(claims.get(u.uid) || {}) }; },
  setCustomUserClaims: async (uid, c) => { claims.set(uid, c); },
  revokeRefreshTokens: async () => { }
});

const fake = { firestore, database, auth, initializeApp: () => { } };
const load = Module._load;
Module._load = function (req, ...a) {
  if (req === 'firebase-admin') return fake;
  if (req === 'firebase-functions/params') return { defineSecret: name => ({ value: () => process.env[name] || '' }) };
  return load.call(this, req, ...a);
};

module.exports = {
  fs, claims, read, write,
  reset() { fs.clear(); tree = {}; users.clear(); claims.clear(); },
  user(token, uid, email, role) { users.set(token, { uid, email, email_verified: true, auth_time: Math.floor(Date.now() / 1000), ...(role ? { role } : {}) }); }
};

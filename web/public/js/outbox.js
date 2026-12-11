/* Offline-first outbox for member registration (admin sheet, Excel import).
 * Records are written to IndexedDB BEFORE any network call, survive refresh/crash, retry with backoff + jitter,
 * are idempotent (client record id `cid` = server dedupe key). A saved record is removed from the device (and the list)
 * as soon as the server acknowledges it. Duplicates and rejected records stay until the operator fixes or dismisses them. */
(function () {
  const D = window.DCP;
  const DBN = 'dcp-outbox', ST = 'items', BATCH = 15;  // smaller batches survive weak links
  let dbp = null, mem = new Map(), busy = false, timer = null, saved = 0;
  const waiters = new Map(); // cid -> resolve, for callers that want the server's verdict on one record
  const answer = items => items.forEach(i => { const w = waiters.get(i.cid); if (w) { waiters.delete(i.cid); w(i); } });

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('no idb'));
      const r = indexedDB.open(DBN, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'cid' });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }).catch(() => null);
    return dbp;
  }
  const tx = async (mode, fn) => {
    const db = await open(); if (!db) return fn(null);
    return new Promise((res, rej) => { const t = db.transaction(ST, mode); const out = fn(t.objectStore(ST)); t.oncomplete = () => res(out && out._r !== undefined ? out._r : undefined); t.onerror = () => rej(t.error); });
  };
  async function all() {
    const db = await open(); if (!db) return [...mem.values()];
    return new Promise(res => { const r = db.transaction(ST).objectStore(ST).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => res([]); });
  }
  async function put(items) {
    const db = await open();
    if (!db) { items.forEach(i => mem.set(i.cid, i)); return; }
    await tx('readwrite', s => { items.forEach(i => s.put(i)); });
  }

  const Outbox = {
    async add(items, meta) {
      const now = Date.now();
      const rows = items.map(it => ({ cid: it.cid || D.uuid(), payload: it, meta, status: 'pending', attempts: 0, nextAt: 0, ts: now, label: `${it.otherNames || ''} ${it.surname || ''}`.trim(), ref: it.sheetNo ? `sheet ${it.sheetNo}${it.rowNo ? ' row ' + it.rowNo : ''}` : '', idMask: '*****' + String(it.idNo || '').slice(-3) }));
      rows.forEach(r => { r.payload.cid = r.cid; });
      await put(rows);
      D.bus.emit('outbox'); Outbox.kick(); return rows.length;
    },
    list: all,
    /** Wait for the server's verdict on one record. Resolves null when offline or after `ms`; the record stays queued. */
    settle(cid, ms) {
      if (!D.net.online()) return Promise.resolve(null);
      return new Promise(res => {
        const t = setTimeout(() => { waiters.delete(cid); res(null); }, ms);
        waiters.set(cid, i => { clearTimeout(t); res(i); });
        Outbox.kick();
      });
    },
    async remove(cid) { const db = await open(); if (!db) mem.delete(cid); else await tx('readwrite', s => { s.delete(cid); }); D.bus.emit('outbox'); },
    async counts() {
      const l = await all(), c = { pending: 0, syncing: 0, synced: saved, duplicate: 0, rejected: 0, total: l.length };
      l.forEach(i => { c[i.status] = (c[i.status] || 0) + 1; });
      return c;
    },
    /** Drop everything that is not waiting to be sent (duplicates and rejects the operator has dealt with). */
    async clearDone() {
      const done = (await all()).filter(i => !['pending', 'syncing'].includes(i.status));
      const db = await open();
      if (!db) done.forEach(i => mem.delete(i.cid)); else await tx('readwrite', s => { done.forEach(i => s.delete(i.cid)); });
      D.bus.emit('outbox');
    },
    async retryFailed() { const l = (await all()).filter(i => i.status === 'rejected' && i.err === 'net'); l.forEach(i => { i.status = 'pending'; i.nextAt = 0; }); await put(l); Outbox.kick(); },
    async wake() { const l = (await all()).filter(i => i.status === 'pending' && i.nextAt > 0 && i.err !== 'paused'); if (l.length) { l.forEach(i => { i.nextAt = 0; }); await put(l); } Outbox.kick(); },
    kick() { clearTimeout(timer); timer = setTimeout(Outbox.sync, 30); },
    async sync() {
      if (busy) return;
      if (!D.net.online() || !D.backend || !D.state.session) { D.bus.emit('outbox'); return; }
      busy = true;
      try {
        for (;;) {
          const now = Date.now(), l = (await all()).filter(i => (i.status === 'pending' || i.status === 'syncing') && i.nextAt <= now);
          if (!l.length) break;
          const byMeta = {}; l.slice(0, BATCH).forEach(i => { const k = JSON.stringify(i.meta); (byMeta[k] = byMeta[k] || []).push(i); });
          for (const group of Object.values(byMeta)) {
            group.forEach(i => { i.status = 'syncing'; }); await put(group); D.bus.emit('outbox');
            let res;
            try { res = await D.backend.registerBatch(group.map(i => i.payload), group[0].meta); }
            catch (e) {
              const auth = e && (e.status === 401 || e.code === 'UNAUTHENTICATED'), off = e && ['FEATURE_OFF', 'LOCKDOWN', 'READ_ONLY'].includes(e.code);
              group.forEach(i => { i.status = 'pending'; i.attempts++; i.err = auth ? 'auth' : off ? 'paused' : 'net'; i.nextAt = Date.now() + (auth || off ? 30000 : Math.min(300000, 2000 * Math.pow(2, Math.min(i.attempts, 7))) + Math.random() * 1500); });
              await put(group); D.bus.emit('outbox'); answer(group); busy = false; Outbox.schedule(); return;
            }
            const m = new Map(res.results.map(r => [r.cid, r]));
            group.forEach(i => {
              const r = m.get(i.cid);
              if (!r) { i.status = 'pending'; i.attempts++; i.nextAt = Date.now() + 5000; return; }
              i.status = r.status === 'ok' ? 'synced' : r.status === 'duplicate' ? 'duplicate' : 'rejected';
              i.result = r; i.err = null;
            });
            const done = group.filter(i => i.status === 'synced'), keep = group.filter(i => i.status !== 'synced');
            saved += done.length;
            await put(keep);
            const db = await open();
            if (!db) done.forEach(i => mem.delete(i.cid)); else await tx('readwrite', s => { done.forEach(i => s.delete(i.cid)); });
            D.bus.emit('outbox'); answer(group);
          }
        }
      } finally { busy = false; Outbox.schedule(); }
    },
    schedule() { clearTimeout(timer); timer = setTimeout(Outbox.sync, 4000); }
  };
  window.addEventListener('online', () => { D.bus.emit('net'); Outbox.wake(); });
  window.addEventListener('offline', () => D.bus.emit('net'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) Outbox.wake(); });
  D.outbox = Outbox;
  // entries acknowledged by an earlier app version are still stored: remove them
  all().then(async l => { const old = l.filter(i => i.status === 'synced'); for (const i of old) await Outbox.remove(i.cid); }).catch(() => { });
  Outbox.schedule();
})();

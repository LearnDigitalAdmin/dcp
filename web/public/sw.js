/* Offline-first shell. Static files: serve from cache instantly, refresh in the background (works on dead or very slow links).
 * Firebase SDK (versioned, immutable) is cached too so a cold start offline still boots. /api/ is never touched. */
const V = 'dcp-shell-v8', SDK = 'https://www.gstatic.com/firebasejs/11.0.2/';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'assets/brand/dcp-logo.png',
  'js/shared/validate.js', 'js/shared/geo.js', 'js/shared/geo-nakuru.js', 'js/shared/points.js', 'js/shared/aspirant.js', 'js/shared/poll.js', 'js/shared/viral.js', 'js/ui-viral.js', 'js/shared/results.js', 'js/config.js', 'js/core.js', 'js/outbox.js', 'js/xlsx-lite.js',
  'js/adapters/local.js', 'js/adapters/firebase.js', 'js/ui-shell.js', 'js/pwa.js', 'js/ui-public.js', 'js/ui-admin.js', 'js/ui-tools.js', 'js/ui-aspirants.js', 'js/ui-voices.js', 'js/ui-polls.js', 'js/ui-results.js', 'js/ui-setup.js', 'js/app.js'];
const SDK_ENTRIES = ['firebase-app.js', 'firebase-auth.js', 'firebase-database.js'].map(f => SDK + f);

async function crawl(c, url, seen, depth) {      // cache an SDK module and the modules it imports (best effort)
  if (seen.has(url) || depth > 3) return; seen.add(url);
  try {
    const r = await fetch(url); if (!r.ok) return; await c.put(url, r.clone());
    const txt = await r.text(), re = /(?:from|import)\s*["']([^"']+\.js)["']/g; let m;
    while ((m = re.exec(txt))) { const u = new URL(m[1], url).href; if (u.startsWith(SDK)) await crawl(c, u, seen, depth + 1); }
  } catch (e) { /* ignore: runtime caching will fill the gap */ }
}
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(async c => {
  await Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => { }))); // skip the HTTP cache: never mix old and new files
  const seen = new Set(); await Promise.all(SDK_ENTRIES.map(u => crawl(c, u, seen, 0)));
})); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  const sdk = r.url.startsWith(SDK), same = u.origin === location.origin;
  if (!sdk && (!same || u.pathname.startsWith('/api/') || u.pathname.startsWith('/s/'))) return;
  e.respondWith((async () => {
    const c = await caches.open(V), hit = await c.match(r, { ignoreSearch: true });
    const net = fetch(r).then(res => { if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) c.put(r, res.clone()); return res; });
    if (hit) { if (!sdk) e.waitUntil(net.catch(() => { })); return hit; }              // cached: answer now, refresh behind
    try { return await net; }
    catch (x) { return (r.mode === 'navigate' && await c.match('index.html')) || (await c.match('./')) || Response.error(); }
  })());
});

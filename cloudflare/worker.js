/* DCP edge: routes dcpyouth.co.ke/api/* to the `api` Cloud Run service in africa-south1.
   Firebase Hosting cannot rewrite to africa-south1, so Cloudflare does it instead.
   Config: API_ORIGIN (var in wrangler.toml), EDGE_KEY (secret: `npx wrangler secret put EDGE_KEY`). */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const share = /^\/s\/[a-f0-9]{16}\/?$/.test(url.pathname);   // poll share pages: link-preview tags for WhatsApp, Facebook, X, Telegram
    if (!share && !url.pathname.startsWith('/api/') && url.pathname !== '/api') {
      return new Response('Not found', { status: 404 });
    }

    const clientIp = request.headers.get('cf-connecting-ip') || '';
    const headers = new Headers(request.headers);
    headers.set('x-edge-key', env.EDGE_KEY);            // overwrites anything the client sent
    if (clientIp) {
      headers.set('x-forwarded-for', clientIp);          // router.js falls back to req.ip (from XFF)
      headers.set('cf-connecting-ip', clientIp);         // used first by router.js when it survives the hop
    }

    const init = { method: request.method, headers, redirect: 'manual' };
    if (request.method !== 'GET' && request.method !== 'HEAD') init.body = request.body;

    // Edge-cache only anonymous public reads. Photos are versioned by URL and keep the origin's longer lifetime;
    // errors are never held for long.
    if (share && request.method === 'GET') {
      // One cache entry per poll whatever the ?r=&c= tail is, so a viral link costs the origin about one request a minute.
      init.cf = { cacheEverything: true, cacheTtl: 120, cacheKey: env.API_ORIGIN + url.pathname.replace(/\/$/, '') };
      return fetch(new Request(env.API_ORIGIN + url.pathname, init));
    }
    if (request.method === 'GET' && url.pathname.startsWith('/api/public/')) {
      init.cf = url.pathname === '/api/public/aspirant-photo' || url.pathname === '/api/public/poll-image'
        ? { cacheEverything: true, cacheTtlByStatus: { '200-299': 3600, '300-599': 0 } }
        : { cacheEverything: true, cacheTtl: 15 };
    }

    return fetch(new Request(env.API_ORIGIN + url.pathname + url.search, init));
  },
};

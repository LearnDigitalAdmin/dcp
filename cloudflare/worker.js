/* DCP edge: routes dcpyouth.co.ke/api/* to the `api` Cloud Run service in africa-south1.
   Firebase Hosting cannot rewrite to africa-south1, so Cloudflare does it instead.
   Config: API_ORIGIN (var in wrangler.toml), EDGE_KEY (secret: `npx wrangler secret put EDGE_KEY`). */
const QUERY = ['after', 'e', 'id', 'limit', 'pid', 'r', 'v', 'w'];   // sorted: one cache key per resource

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

    if (share && request.method === 'GET') {
      // One cache entry per poll whatever the ?r=&c= tail is. TTL comes from the origin's Cache-Control.
      init.cf = { cacheEverything: true };
      return fetch(new Request(env.API_ORIGIN + url.pathname.replace(/\/$/, ''), init));
    }
    let search = url.search;
    if (request.method === 'GET' && url.pathname.startsWith('/api/public/')) {
      // Unknown parameters are dropped so "?x=random" cannot force a cache miss (and a database read) every time.
      const q = new URLSearchParams();
      for (const k of QUERY) if (url.searchParams.has(k)) q.set(k, url.searchParams.get(k));
      search = q.size ? '?' + q : '';
      // Signed-in and partner requests are never cached: their answers may be embargoed from everyone else.
      // Anonymous ones are cached only as the origin's Cache-Control allows (never force cacheTtl here).
      if (request.headers.has('authorization') || request.headers.has('x-partner-key')) init.cache = 'no-store';
      else init.cf = { cacheEverything: true };
    }

    return fetch(new Request(env.API_ORIGIN + url.pathname + search, init));
  },
};

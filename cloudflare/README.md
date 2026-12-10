# Cloudflare Free: abuse protection set-up (no Firebase App Check)

Goal: everything reaches Firebase **only through Cloudflare**, so abuse is stopped at the edge for free.
All limits below are the Free-plan limits verified in Dec 2026 (re-check the dashboard; plans change).

1. **Proxy the domain** (orange cloud) for `dcpyouth.co.ke` -> Firebase Hosting custom domain. SSL mode **Full (strict)**, Always Use HTTPS, TLS 1.2+, HSTS on.
2. **Edge key + API routing (Worker)**: Firebase Hosting cannot rewrite to `africa-south1`, so `dcpyouth.co.ke/api/*` is handled by the Worker in `cloudflare/worker.js`, which forwards to the `api` Cloud Run URL and adds `X-Edge-Key`. Set the key with `npx wrangler secret put EDGE_KEY` (same value as `firebase functions:secrets:set EDGE_KEY`). Then set `EDGE_REQUIRED=true` in `functions/.env.<projectId>` and redeploy functions so direct calls to the raw URL get 403. No Transform Rule is needed for the key.
3. **One rate-limiting rule** (Free allows 1; counts per IP; 10 s window):  
   Expression `starts_with(http.request.uri.path, "/api/")` -> 50 requests / 10 s -> block 10 s. Raise to 100 for events/venues where many users share one IP (mobile carrier NAT). Finer limits (per account, per ID) are enforced inside the API using RTDB counters.
4. **Turnstile** (free, unlimited): create a widget, put the site key in `web/public/js/config.js` (`turnstileSiteKey`) and the secret in Secret Manager as `TURNSTILE_SECRET`. It is invoked only on `/member/reconcile` and `/member/self-register`.
5. **Cache rule**: Cache Everything for `/api/public/*` and static assets, Edge TTL respect origin headers (the API sends `s-maxage`). This is what lets thousands of spectators watch live numbers while Firestore/RTDB see only a few requests a minute.
6. **Security settings**: Bot Fight Mode on, Security Level Medium, Browser Integrity Check on; block countries only if the party agrees (Kenyans abroad exist).
7. **Page Shield / Email obfuscation / Rocket Loader**: leave **off** (the strict CSP in `firebase.json` is the source of truth).
8. During a live event raise the rate limit and set `liveBoost` in the root console.

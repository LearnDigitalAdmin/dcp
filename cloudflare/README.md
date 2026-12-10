# Cloudflare Free: abuse protection set-up (no Firebase App Check)

Goal: everything reaches Firebase **only through Cloudflare**, so abuse is stopped at the edge for free.
All limits below are the Free-plan limits verified in Dec 2026 (re-check the dashboard; plans change).

1. **Proxy the domain** (orange cloud) for `skiza.<yourdomain>` -> Firebase Hosting custom domain. SSL mode **Full (strict)**, Always Use HTTPS, TLS 1.2+, HSTS on.
2. **Edge key** (blocks anyone calling `*.web.app` / `*.cloudfunctions.net` directly): Rules > Transform Rules > Modify Request Header: set `X-Edge-Key` = a long random value. Store the same value in Secret Manager as `EDGE_KEY` (`firebase functions:secrets:set EDGE_KEY`). The API rejects requests without it. **Verify in staging that Firebase Hosting forwards this header to the function.** If it does not, remove the edge-key block in `functions/src/router.js` and rely on per-account auth, Turnstile and the Cloudflare rate limit.
3. **One rate-limiting rule** (Free allows 1; counts per IP; 10 s window):  
   Expression `starts_with(http.request.uri.path, "/api/")` -> 50 requests / 10 s -> block 10 s. Raise to 100 for events/venues where many users share one IP (mobile carrier NAT). Finer limits (per account, per ID) are enforced inside the API using RTDB counters.
4. **Turnstile** (free, unlimited): create a widget, put the site key in `web/public/js/config.js` (`turnstileSiteKey`) and the secret in Secret Manager as `TURNSTILE_SECRET`. It is invoked only on `/member/reconcile` and `/member/self-register`.
5. **Cache rule**: Cache Everything for `/api/public/*` and static assets, Edge TTL respect origin headers (the API sends `s-maxage`). This is what lets thousands of spectators watch live numbers while Firestore/RTDB see only a few requests a minute.
6. **Security settings**: Bot Fight Mode on, Security Level Medium, Browser Integrity Check on; block countries only if the party agrees (Kenyans abroad exist).
7. **Page Shield / Email obfuscation / Rocket Loader**: leave **off** (the strict CSP in `firebase.json` is the source of truth).
8. During a live event raise the rate limit and set `liveBoost` in the root console.

# DCP "Skiza" platform: membership engine and aspirants

Pilot: Naivasha constituency. Read **docs/CONTRACT.md** first (architecture, security, modules, free-tier plan).

## Try the demo (no install)
Open `demo/dcp-skiza-demo.html` in Chrome/Edge. Everything is simulated on the device.
- Join: Continue with Google (pretend) → ID `30000001`, DOB `15/03/1992` → merges an existing record. Any other ID → self-registration.
- Switch role (bottom-left chip): Root / Special admin to see the dashboard, 18-row register sheet (try *Simulate offline*), Excel/CSV import, members, root console (kill switches, dates, scope switch to Nakuru County), big screen `#/tv`.
- Rebuild the demo after editing the web app: `node scripts/build-demo.js`.

## Run for real
1. `npm i -g firebase-tools`; copy `.firebaserc.example` → `.firebaserc`; create the projects (see CONTRACT §14).
2. `cd functions && npm i && npm test` (unit and route tests; 32 should pass).
3. `npm i` at the root, then `npm run serve` (emulators) and `npm run test:rules`.
4. Fill `web/public/js/config.js` (`firebase`, `googleClientId`, `turnstileSiteKey`), set secrets (`DATA_KEYS`, `ID_PEPPER`, `TURNSTILE_SECRET`, `EDGE_KEY`), configure Cloudflare (`cloudflare/README.md`).
5. `node scripts/bootstrap-root.js you@gmail.com`, then `firebase deploy`.

## Verification status (honest)
Run and passing: unit and route tests (32, against an in-memory Firebase stand-in), syntax checks, JSON validity, browser click-through of the demo.
**Not yet run:** Cloud Functions and security rules against emulators, the live Firebase adapter against a real project, load and device tests. See CONTRACT §15 and §17.

## Replace before launch
`web/public/assets/brand/dcp-logo.png` is a provisional crop from a photo: use the official emblem.

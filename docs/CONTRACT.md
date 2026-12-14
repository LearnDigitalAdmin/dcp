# DCP "Skiza" Platform: Build Contract & Architecture

Version 0.2 · 11 Dec 2026 · Pilot: Naivasha Constituency (Nakuru County) · Backend: Firebase + Google Cloud · Edge: Cloudflare Free

> **How to read this document.** Sections 1–9 are binding architecture and security. Section 10 is the free-tier capacity plan. Section 11 specifies every module (Phase 1 is built in this repo; Phases 2–3 are specified so nothing built now has to be redone). Section 17 lists what is **not yet verified** and the decisions the party must still take. Items marked **[VERIFY]** depend on external facts that must be re-checked before go-live.

---

## 1. Purpose, scope, phases

**Product.** A campaign + membership + mobilisation platform for the Democracy for the Citizens Party (DCP, "Skiza Wakenya"). It must outlive the election: after August 2027 the same platform tracks delivery of manifestos.

**Pilot scope.** Naivasha Constituency (IEBC constituency code 168; 8 wards). The *scope* is configuration, not code: `{level:'constituency'|'county'|'national', code}` (§5).

| Phase | Content | Status in this repo |
|---|---|---|
| **1: Membership engine** (now) | Landing, Google sign-up, ID+DOB reconciliation, self-registration, admin register sheet (paper-form clone), Excel/CSV import, KPI dashboard, big-screen live view, offline outbox, roles, flags/kill switches, gamification (points, ranks, leaderboard, invite links), audit + error logs | Built. Demo runs standalone; backend written, **not yet run against emulators** |
| **2: Candidates & voices** | Aspirants and manifestos, then voices, opinion polls (hide-until-vote) | Built: aspirants, agents, manifestos, public mini profiles (§11.5); voices and updates (§11.6). Polls specified; routes reserved (501) |
| **3: Primaries & general-election results** | Party agents key results per polling station, live roll-ups, disputes, big-screen results; IEBC register & opponents | Specified (§11) |
| **4: Delivery tracking** | Manifesto promises → projects → evidence → citizen feedback | Outline (§11.13) |

**Out of scope for Phase 1:** SMS/OTP, payments, public aspirant pages, push notifications, native apps (the PWA covers mobile).

## 2. Roles and permissions

No admin can sign up. Every non-member role exists only as an **invite** created by a higher role and claimed when that person signs in with the invited Google email. Roles live in Firebase Auth **custom claims** written only by the server.

| Capability | Root | Special admin | Candidate agent | Party agent | Member | Visitor |
|---|---|---|---|---|---|---|
| Read public numbers, leaderboard | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Own profile, points, invite link, check-in | n/a | n/a | n/a | n/a | ✔ (read; writes are server calls) | – |
| Register / import members | ✔ | ✔ | – | – | – | – |
| View member lists (masked ID/phone), filters | ✔ | ✔ (≤2000 rows/day) | – | – | – | – |
| Edit a member / fix a record | ✔ | ✔ (audited) | – | – | – | – |
| **Download / export data** | ✔ (≤2000 rows/call, audited, step-up re-auth) | **✘ never** | – | – | – | – |
| Add special admins | ✔ | – | – | – | – | – |
| Add candidate agents, party agents | ✔ | ✔ | – | – | – | – |
| Create an aspirant | ✔ | ✔ | ✔ only if not yet attached | – | – | – |
| Edit profile, photo, manifesto | ✔ | ✔ | editing agent only; other attached agents view | – | – | – |
| Activate / deactivate; attach agents; choose editor | ✔ | ✔ | – | – | – | – |
| Publish and remove campaign updates and events | ✔ | ✔ | editing agent only | – | – | – |
| Read an aspirant's voices inbox | ✔ | ✔ | own aspirant's agents | – | – | – |
| Reply to, mark or remove a voice | ✔ | ✔ | editing agent only | – | – | – |
| Send a voice, RSVP to an event | – | – | – | – | ✔ joined members only | – |
| Read updates and events | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| **Delete an aspirant permanently** | ✔ (step-up) | – | – | – | – | – |
| Remove a team member's role | ✔ | – | – | – | – | – |
| Create opinion polls (Phase 2) | ✔ | ✔ | – | – | – | – |
| Key results from assigned stations (Phase 3) | ✔ | ✔ | – | ✔ (assigned stations only) | – | – |
| Verify / correct results (Phase 3) | ✔ | ✔ | – | – | – | – |
| Kill switches, flags, dates, scope | ✔ | – | – | – | – | – |
| Quarantine / restore / soft-delete data batches | ✔ | – | – | – | – | – |
| Error logs (with the admin who hit the error), audit trail | ✔ | audit of own actions | – | – | – | – |

**Rules that are not negotiable**
1. **Members have no admin access and no client write.** Their only writes are server-validated calls during their own registration (reconcile/self-register) and the small set of "my activity" calls (check-in, share click) that the server rate-limits and caps.
2. **An aspirant may have many agents; an agent serves one aspirant; exactly one agent (the editor) may change the profile.** The aspirant must be an existing active member of the area contested. Assignment lives on the invite (`aid`) and the aspirant (`editor`) and is read on every call, not from token claims.
3. A party agent is either a stand-alone invite or a candidate agent with the `pa` claim added by root/special ("assign or update a candidate agent as party agent"). Station assignment is a list of station ids stored on the invite and copied to claims as `stn` (max 5 per agent so claims stay <1 KB; otherwise looked up from RTDB `adm/agents/{uid}`).
4. Special admins can create candidate/party agents, never other special admins and never root.
5. Suspending an account: server clears claims, calls `revokeRefreshTokens`, and the API checks revocation on every admin route (`verifyIdToken(token, true)`).

## 3. Architecture

```
 Browser (PWA)                      Cloudflare (Free)                 Google Cloud / Firebase
 ───────────────                    ─────────────────                 ───────────────────────
 static app ───────────────────────► CDN + WAF + 1 rate rule ───────► Firebase Hosting (static, rewrite /api/**)
 fetch /api/* ─────────────────────► Turnstile on signup endpoints ──► Cloud Function `api` (gen2, Node 22, africa-south1)
 Google sign-in (GIS → Auth)                                              │  Admin SDK only: Firestore, RTDB, Auth
 live numbers: GET /api/public/* (edge-cached 15 s)                       ├─ Firestore (system of record, europe/Africa region)
 big screens / admin: RTDB onValue (live/…)  ─────────────────────────────┤  RTDB (live counters, points, leaderboards, flags, rate limits)
                                                                          ├─ Cloud Storage (aspirant photos, result-form photos) [Phase 2/3]
                                                                          └─ Scheduler → publishLive (1 min), releaseHolds (hourly), nightlyReconcile
```

**Principles**
- **Zero client access to Firestore** (`firestore.rules` = deny all). Everything goes through `api`, which authenticates, authorises, validates, rate-limits, writes, audits.
- **RTDB is the high-churn store** (counters, points, leaderboards, rate limits, flags). It is billed by bandwidth/storage, not per operation, which is what makes the free tier stretch. Clients may *read* only `live/*`, `public/*` and their own `users/{uid}`, `led/{uid}`; they can never write anything.
- **One API function, many routes**, concurrency 80, max 20 instances (cost ceiling; §10). All traffic enters via Hosting rewrite `/api/**` so Cloudflare is in front of everything.
- **Public live data is served two ways**: cached JSON (`/api/public/stats`, edge cache 15 s, for the landing page and the millions of passive viewers) and RTDB listeners (big screens and admin dashboards, tens of connections). Never let anonymous users open RTDB listeners at scale.
- **Idempotency everywhere** a retry is possible (`cid` client record ids, server dedupes on member id = HMAC(ID)).
- **Regions.** Functions + Firestore `africa-south1` (Johannesburg) [verified supported for Functions 2nd gen and Firestore; Firestore location is immutable]. RTDB only exists in `us-central1`, `europe-west1`, `asia-southeast1`: use `europe-west1`. Cloud Storage free quota exists only in `us-central1/us-west1/us-east1` [verified]: use `us-central1` for the small photo bucket, or accept paying cents in `africa-south1`.
- **Billing.** Cloud Functions and Cloud Storage require the **Blaze** (pay-as-you-go) plan even though the free quotas still apply. Set a **budget alert at USD 5/10/25** and a Pub/Sub-triggered kill that sets `ops/flags.lockdown` (runbook §14) so cost can never silently run away.

## 4. Repository layout (this zip)

```
firebase.json  .firebaserc.example  firestore.rules  firestore.indexes.json  database.rules.json  storage.rules
functions/            Cloud Functions (api, publishLive, releaseHolds, nightlyReconcile)
  src/router.js       route table, edge-key check, ref ids, error logging
  src/lib/            crypto, flags, live, points, ratelimit, auth, audit, turnstile, secrets
  src/handlers/       members, admin, root, public, me
  src/jobs/           publishLive, reconcile, releaseHolds
  src/shared/         generated copy of /shared (do not edit)
shared/               validate.js, geo.js, geo-nakuru.js, points.js: ONE source of truth, used by server AND browser
web/public/           the app (no bundler): index.html, css/, js/, assets/, sw.js, manifest
  js/adapters/        local.js (demo backend) · firebase.js (live backend): same interface
scripts/              sync-shared, build-demo, bootstrap-root, seed-villages
tests/rules.test.js   emulator-based rules tests (run before go-live)
cloudflare/README.md  edge configuration within the Free plan
demo/                 dcp-skiza-demo.html: single-file offline demo
docs/CONTRACT.md      this file
```

## 5. Scope model: Naivasha → county → nation

- `scope = {level, code}` lives in `web/public/js/config.js` (and `ops/flags.scope` for the server).
- `shared/geo.js` builds the geography for a scope from IEBC data. `geo-nakuru.js` already holds **all 55 Nakuru wards** (IEBC codes, 2022 registered voters); Naivasha is 8 wards (0836–0843), total 157,128 voters.
- **Switch to county:** set scope to `{level:'county', code:'032'}` (root console button or flag). No schema change: member docs already carry `wardCode, constCode, countyCode`; counters are keyed by ward; roll-ups are computed by prefix.
- **Switch to national:** add the remaining counties' data files (`geo-<county>.js`, same shape: `[code,name,[[constCode,constName,[[wardCode,wardName,rv2022,[villages]]]]]]`), register them in `geo.js`, set `level:'national'`. Expect to change: RTDB counter paths stay per-ward (≈1,450 wards: fine), leaderboards gain county/constituency scopes, and **cost leaves the free tier** (§10).
- **Villages** are not IEBC data. They are party-maintained, provisional, stored in RTDB `public/villages/{ward}/{key}`; special admins add them; members choose from the list or "other" (stored as free text, normalised).
- **Boundary risk:** IEBC boundary reviews can change wards. All geography references go through codes; keep a `geoVersion` in `ops/flags` and migrate with a script.

## 6. Data model

### 6.1 Firestore (system of record; Admin-SDK only)

| Collection / doc | Key fields | Notes |
|---|---|---|
| `members/{idHash}` | `surname, otherNames, yob, sex, pwd, wardCode, constCode, countyCode, village, regDate, source('admin'\|'import'\|'self'), registrarUid, batchId, sheetNo, status('active'\|'quarantined'\|'deleted'), uid?, linkedAt?, createdAt, cid, enc{idNo, dob, phone}` | **Doc id = HMAC-SHA256(ID_PEPPER, idNo)**: uniqueness without a query (`create()` fails if it exists). `enc.*` are AES-256-GCM fields (§8.3). Names/ward/village/yob are plaintext so filters work (documented trade-off). Masked ID/phone are derived at read time. |
| `byUid/{uid}` | `memberId` | uid → member lookup |
| `invites/{sha256(email)}` | `email, role, status, aid?, pa?, stn?[], scope?, by, at, claimedBy?` | admin accounts (no sign-up) |
| `audit/{auto}` | `t, uid, role, action, target, meta, ref, ip(hash)` | append-only; written inside the same call as the action |
| `errorLogs/{auto}` | `t, ref, uid, role, route, code, message, ua, expireAt` | **TTL 30 days** on `expireAt` |
| `batches/{batchId}` | `source, count, by, at, status` | for quarantine/restore |
| *(Phase 2+)* `aspirants, voices, polls, pollVotes, stations, results, resultVersions, disputes, promises, projects` | see §11 | |

Composite indexes are in `firestore.indexes.json` (members by ward/regDate, by constCode/regDate, by source, by batch; audit by t; errorLogs by t).

### 6.2 Realtime Database (high churn; clients read selected branches only)

```
live/stats/{total, today, w/{ward}/{n, d/{yyyymmdd}, M, F, youth, pwd, linked, src/{admin,import,self}}, v/{ward|village}/n}
live/feed            ring buffer of the last 30 joins: {dn:"Faith W.", w:"0838", t}
live/leaders/…       top-N snapshots (published every minute by publishLive)
live/results/…       Phase 3, per ward / station roll-ups
public/villages/{ward}/{key}        party-editable village lists
public/flags                        public subset of flags (kill, dates, isNomCampaign, target, scope)
ops/flags                           FULL flags: root-read, server-write
users/{uid}   {name, w, v, pts, refs, rc, rank, mid}       own read only
led/{uid}/…   points ledger (30 latest)                     own read only
lb/m/{all|w/{ward}|v/{village}}/{uid: pts}                  indexed `.value`, server-only read via API
lb/r/all/{registrarUid: n}   lb/g/all/{…}                    registrar & group boards
pend/{day}/{uid}   held points (24 h hold; released hourly)  server only
cap/{uid}/{action}/{period}   per-action caps               server only
rl/{key}           rate-limit counters                       server only
refs/{code}        referral code → uid                       server only
adm/…              admin lookup caches                       root/special read
```

### 6.3 Cloud Storage (Phase 2/3)
`aspirants/{aid}/photo.jpg` (≤300 KB, image/*; write only by claim `aid`==path or special/root) and `forms/{stationId}/{resultId}.jpg` (≤800 KB; party agent assigned to the station). Photos are compressed client-side (canvas → JPEG ≤300 KB) so 1 GB serves thousands.

## 7. API contract

Base `/api`. JSON in/out. `Authorization: Bearer <Firebase ID token>`. Every response carries `Cache-Control` (`no-store` except `GET /public/*`). Every error body is `{error:{code,message,ref}}` where `ref` is an 8-hex id also written to `errorLogs` (so users can quote it and root can search it).

| Route | Auth | Purpose |
|---|---|---|
| `GET /public/stats` | none (edge-cached 15 s) | counters, wards, daily, feed, target, flags subset |
| `GET /public/flags` | none (20 s) | public flags |
| `POST /public/leaders` | none | top members/mobilisers by scope |
| `POST /me`, `/me/checkin` | member | own profile + ledger; daily check-in |
| `POST /member/reconcile` | member + Turnstile | link Google account to an admin-registered record by **ID + DOB** |
| `POST /member/self-register` | member + Turnstile | create own record |
| `POST /auth/claim` | signed in | apply invite role as custom claims; client then force-refreshes token |
| `POST /admin/members/register-batch` | root/special | ≤25 records, idempotent by `cid` |
| `POST /admin/members/list` | root/special | masked, filtered, cursor-paged (25/page) |
| `POST /admin/members/update` | root/special | edit (audited, before/after hashes) |
| `POST /admin/members/export` | **root only**, step-up | ≤2000 rows/call, audited |
| `POST /admin/admins/{add,list,status}` | root/special | invite & suspend |
| `POST /admin/geo/add-village` | root/special | |
| `POST /root/flags/{set,get}` | root | flags and kill switches |
| `POST /root/batch/quarantine` | root | hide/restore a batch (non-destructive) |
| `POST /root/logs/{errors,audit}` | root | |
| `POST /log/error` | optional | client error report (rate-limited 20/min/IP) |
| Reserved → `501` | | `/aspirants/*, /editor/*, /polls/*, /results/*, /stations/*` |

**Error codes:** `BAD_REQUEST 400, UNAUTHENTICATED 401, FORBIDDEN 403, NOT_FOUND 404, CONFLICT 409, TOO_LARGE 413, RATE_LIMITED 429, FEATURE_OFF 503, LOCKDOWN 503, READ_ONLY 503, CAPTCHA 403, EDGE_ONLY 403, NOT_IMPLEMENTED 501, INTERNAL 500`.

**Register-batch result (per record):** `ok | duplicate{existing:{wardCode,regDate,source,linked}} | invalid{errors[{f,c,m}]}`; replaying the same `cid` returns `ok, replayed:true`.

**Reconcile contract (anti-enumeration):** wrong ID and wrong DOB return the *same* `no_match`; max 5 attempts/uid/day and 10/ID/day; a year-only record also requires the phone's last 4 digits when a phone is on file; a record already linked to another uid returns generic `help` (never reveals who). Optional hardening flag `requirePhoneLast4` adds the last 4 digits of the registered phone as a third factor (recommended once volumes grow; ID+DOB are guessable by anyone who knows a person).

## 8. Security design

**Goal (from the brief):** *maximum security achievable on free tiers; role restrictions severe; outside tampering ≈ 0; no App Check (cost) → Cloudflare Free measures.*

### 8.1 Threat model (top items)
| Threat | Control |
|---|---|
| Client writes/reads data directly | Firestore deny-all; RTDB write false everywhere for clients; read only own/public branches; tested in `tests/rules.test.js` |
| Forged role | Roles only as server-set custom claims; invites claimed by **verified Google email**; `verifyIdToken(…, checkRevoked=true)` on admin routes; suspend = claims cleared + refresh tokens revoked |
| Bypassing Cloudflare / calling Functions URL directly | `X-Edge-Key` (Cloudflare Transform Rule) checked in API [VERIFY header forwarding through Hosting]; the raw function URL is not published |
| Bot sign-ups, scraping, credential stuffing | Turnstile on reconcile/self-register; Cloudflare rate rule (§8.5); per-uid/IP RTDB counters; Google sign-in only (no passwords to stuff) |
| Mass export by a rogue special admin | Special admins **cannot export**; list capped 2000 rows/day with masked ID/phone; every list/read is audited |
| Insider tampering | Append-only `audit` (written server-side in the same operation); member edits record before/after hashes; **soft delete / quarantine only**; root actions audited too |
| Stolen root session | Step-up re-auth (fresh sign-in ≤5 min) for export, flags, scope, add-admin; recommend a dedicated Google account with a hardware key / passkey |
| Data theft from database backup/exports | Field-level AES-256-GCM on ID, DOB, phone (§8.3); Google also encrypts at rest and in transit |
| Points/rewards fraud | Caps per action, 24 h hold on referral/registrar points, same-IP/device heuristics, ledger review, retroactive removal (§12) |
| Result tampering (Phase 3) | Versioned immutable submissions, double-entry option, photo hash, arithmetic checks, dual verification (§11.6) |
| Injection / XSS | Strict CSP (no inline script in the production build, `connect-src` allow-list), all output escaped, JSON only, input validated by one shared validator |
| DoS / cost attack | Cloudflare edge cache + rate rule, `maxInstances 20`, concurrency 80, kill switches, budget alarm → auto `lockdown` |

### 8.2 Authentication
Google sign-in via Google Identity Services (one tap) → `signInWithCredential` → Firebase ID token (1 h, auto-refreshed). Free tier: Identity Platform 50k MAU [verified]; **no SMS/phone auth** (billed). MFA for root/special: use Google account 2-step verification / passkeys (enforced by Google), not SMS-MFA in Firebase [VERIFY Identity Platform TOTP pricing before relying on it].

### 8.3 Encryption
- **In transit:** HTTPS only (Cloudflare Full-strict, TLS ≥1.2, HSTS; Firebase Hosting/Functions HTTPS).
- **At rest:** Google-managed encryption for Firestore/RTDB/Storage **plus field-level AES-256-GCM** for `idNo`, `dob`, `phone`: random 96-bit IV per field, **AAD = member idHash** (a ciphertext cannot be moved to another record), versioned key id in the envelope (`v1.<iv>.<ct>.<tag>`).
- **Blind index:** member id = HMAC-SHA256(`ID_PEPPER`, idNo). Equality lookup without storing the ID in clear.
- **Keys:** `DATA_KEYS` (JSON `{ "v1":"base64…32 bytes", "v2":… }`, newest used to encrypt, all used to decrypt → rotation by re-encrypt job), `ID_PEPPER`, `TURNSTILE_SECRET`, `EDGE_KEY` in **Secret Manager** (free: 6 active secret versions). Never in code, env files or the client.
- **Honest limits:** names, ward, village, year of birth, sex are plaintext so filtering works; anyone with Firestore *admin* IAM can read them. Mitigate with minimal IAM (§8.6). A database dump alone does not expose ID/DOB/phone.

### 8.4 Authorisation inside the API
Each handler starts with `requireRole(user, [...])`. Scope checks (a candidate agent may touch only `claims.aid`; a party agent only `claims.stn`) are in the handler, not the client. Feature gating `guard('feature', {mutating})` runs before the handler: lockdown/read-only/kill switches apply to everyone **except root**.

### 8.5 Cloudflare Free configuration (see `cloudflare/README.md`)
Free-plan facts [verified in docs]: **1 rate-limiting rule**, counting by **IP only**, **10-second** period, 10-second mitigation. So: one rule on `/api/` (e.g. 50 req/10 s/IP, relaxed for events), Turnstile (free), Bot Fight Mode, cache for `/api/public/*` and static, Transform Rule for the edge key. Anything finer (per account, per ID, per phone) is enforced **inside** the API with RTDB counters (`rl/`).

### 8.6 Google Cloud hygiene
Separate projects: `dcp-dev`, `dcp-staging`, `dcp-prod`. Least-privilege IAM: developers get Viewer + Functions deploy on staging; **only 1–2 people** have Owner/Datastore access on prod; service account for Functions has only Datastore User, Firebase Admin Auth/RTDB, Secret Accessor. Enable Cloud Audit Logs (Data Access) on Firestore & Secret Manager [free tier of logs is 50 GiB/project/month]. Turn on RTDB/Firestore **backups** (§14) to a locked bucket. No service-account JSON keys on laptops (use `gcloud auth application-default login`).

### 8.7 Privacy & legal (Kenya)
- **Data Protection Act 2019:** DCP is a *data controller* (and the dev team a *processor*): register with the **ODPC**, run a **DPIA**, publish a privacy notice, record **explicit consent** at sign-up (the checkbox is built), minimise data, set retention (§6, errors 30 d), honour access/correction/deletion (root tool: soft-delete + erase encrypted fields), log breaches (72 h notification duty). ODPC has issued election-period guidance: follow it. Counsel to review.
- **Political-party membership** is sensitive in practice: restrict lists, mask, audit.
- **Opinion Polls Act:** polls published during the election period must meet disclosure rules and **may not be published on election day or within 5 days before** [counsel to confirm]. The platform applies an automatic **publication blackout** around `nominationDate` and `electionDate` (configurable window, default 5 days) for opinion-poll results. Required disclosures per poll: sponsor, method, sample size/response count, date range, and that it is **not scientific** (self-selected sample).
- **Election Offences Act s.9 (bribery):** offering an inducement to vote, abstain, attend political events or support a party/candidate is an offence (fine up to KES 2M and/or up to 6 years). See §12: the rewards scheme must be reviewed by counsel before launch. **Do not launch rewards without this.**

## 9. Offline & low-connectivity contract

Applies to **admin registration (sheet + import)**; the member self-register flow needs a connection by design (Google sign-in) but preserves form state across failures.

1. **Write-ahead:** a record is written to IndexedDB (`dcp-outbox`) **before** any network call. Status: `pending → syncing → synced | duplicate | rejected`.
2. **Idempotency:** `cid` (UUID per record) is the dedupe key; the server answers `ok(replayed)` if it has seen it.
3. **Sync engine:** triggers: save, `online` event, tab becomes visible, every 4 s while pending. Batches of 25. Exponential backoff with jitter (2 s → 5 min cap); `auth`/`paused` errors retry every 30 s without burning attempts.
4. **Clear indication:** header chip *Online / Syncing · n waiting / Offline · n waiting / n need attention*; the register screen shows the saved/waiting/on-file/fix counters and per-record status; a banner explains offline mode.
5. **Safety redundancies:** records stay on the device until the server acknowledges; an acknowledged record is **removed from the device and the list**; rejected and duplicate records keep their data until fixed or dismissed; operators are told not to clear browser data while items are waiting. `navigator.storage.persist()` and a service-worker app shell are enabled in production so the app opens without a network.
6. **Validation is shared:** the same `shared/validate.js` runs in the browser (instant feedback offline) and on the server (authoritative).
7. **Spotty links:** payloads are small (25 records ≈ 8 KB); no images in Phase 1; Phase 3 uploads photos separately and resumably.

## 10. Free-tier capacity plan (Naivasha)

**Verified free quotas (Firebase pricing page, Dec 2026):** Firestore 1 GiB stored, 10 GiB/month egress, **20k writes, 50k reads, 20k deletes per day**; RTDB 1 GB stored, **360 MB/day download (~10 GB/month)**, 200k simultaneous connections; Functions 2M invocations, 400k GB-s, 200k CPU-s, 5 GB egress per month; Hosting 10 GB storage, 360 MB/day transfer; Auth 50k MAU; FCM free. [VERIFY again at launch: Google changes these.]

| Operation | Firestore | RTDB | Function calls |
|---|---|---|---|
| Admin registers 1 member | 1 write (member) + batch doc amortised | counters via multi-path update (few bytes) | 1/25 |
| Self-register | 2 writes (member, byUid) | profile, counters, feed | 1–2 |
| Reconcile | 1 read + 1 write | profile | 1 |
| Public page view | 0 | 0 (edge-cached JSON) | ≈0 (cache hit) |
| Admin member list page | ≤25 reads | – | 1 |
| Audit entry | 1 write | – | – |

- **Daily write budget:** 20k Firestore writes ≈ **~9k registrations/day** (≈2 writes + audit amortised). Naivasha target 20k members over weeks → fits. If a day exceeds it, set `liveBoost`/queue: the outbox simply retries after the daily reset (writes fail with `RESOURCE_EXHAUSTED` → client backs off).
- **Reads (50k/day):** reads are rare because public numbers come from RTDB/edge cache; admin lists are paged; nightly reconcile uses `count()` aggregation (1 read per 1,000 index entries).
- **RTDB bandwidth (360 MB/day):** the dangerous limit. `live/stats` is ~15–25 KB. A TV/admin listener re-downloads on change; with ~20 listeners and a change every second that is ~400 MB/h. **Mitigation:** (a) `publishLive` coalesces counters **once per minute** into a small node; big screens listen to `live/stats/total`, `today`, `feed` (a few hundred bytes) and refresh wards every 30 s; (b) public viewers use the edge-cached JSON (served by Cloudflare, free); (c) `liveBoost` drops the refresh to 5 s for an event on one screen only. Rule of thumb: **≤10 simultaneous RTDB listeners per hour of high churn**.
- **Functions:** 2M invocations/month ≈ 66k/day. Registration batches (25/call) and caching keep this far below. `concurrency 80` serves many requests per instance and lowers GB-s.
- **Spike behaviour (degradation ladder):** (1) edge cache absorbs reads; (2) rate rules shed abusers; (3) `maxInstances 20` caps cost; (4) writes beyond quota queue client-side; (5) root flips `kill.publicStats` / `bigScreen` / `referrals`; (6) `readOnly` / `lockdown`. Nothing is ever deleted by a kill switch.
- **When it stops being free:** county-wide (≈10× registrations, Storage photos, results nights). Expected cost is small (tens of USD/month) because of the architecture, but plan for it: budget alerts + a monthly review.

## 11. Module specifications

### 11.1 M1 Member registration by admins *(Phase 1, built)*
- Screen mirrors the paper form **"DCP Registration Form 2026"**: NO, ID NO, SURNAME, OTHERNAMES, DOB, SEX, REGDATE, COUNTY, CONSTITUENCY, WARD, MOBILENO, PWD; **18 rows per sheet** (sheet number recorded).
- **Auto-populated / set at top:** registration date (today, editable), county & constituency (from the scope and the chosen ward), default ward and village. Per-row ward can be overridden.
- Keyboard flow (Enter → next field), DOB auto-mask, inline validation, duplicate-ID-on-sheet detection, mobile card layout.
- Validation rules (shared): ID 7–10 digits (OCR slips `O→0`, `I/l→1` auto-fixed and flagged); DOB many formats, age ≥18; sex M/F; DOB also accepts `ddmmyyyy` or the birth year alone (stored as `YYYY`); phone → `+254…`; names upper-cased letters only; ward fuzzy-matched; village normalised.
- Saves through the offline outbox (§9). Duplicate ID → "already on file" with who/where and the recommended action, never overwritten: online it is reported before the form clears, offline at sync.
- **Adding a member does not create an account.** The record is `uid:null` until the person signs in and reconciles.

### 11.2 M1b Excel / CSV import *(Phase 1, built)*
Wizard: upload (.xlsx, .csv, .tsv; dependency-free parser, works offline) → map columns (auto-detected from synonyms) → review (ready / auto-corrected / needs fixing / duplicates; downloadable problem-rows CSV) → commit through the outbox with `source:'import'` and a `batchId` (so root can quarantine a bad batch). Designed for the party's plan: **photo/scan → AI OCR → .xlsx → import**; the OCR slips listed in M1 are tolerated and shown for review. Template download provided.

### 11.3 M1c Member self-registration & reconciliation *(Phase 1, built)*
1. Landing → **Continue with Google** (one tap).
2. Screen 2: ID number + date of birth.
3. Server: if a record with that ID exists, is active, DOB matches and is unlinked → **merge** (link `uid`, award signup points, return profile). Wrong ID or DOB → same `no_match`. Already linked → `help` (go to ward office).
4. `no_match` → short self-registration form (consent checkbox mandatory) → creates the record (`source:'self'`) → success screen with rank, points and share link.
5. Attempts limited (5/uid/day), Turnstile verified, Google sign-in required.

### 11.4 M1d KPI dashboard & big screen *(Phase 1, built)*
KPIs: total, today (vs yesterday), 7 days, Google-linked %, youth (18–35) %, women/men %, PWD, target ring, source split, 14-day trend, ward coverage vs IEBC registered voters, top villages, top registrars, import batches (root: quarantine/restore). **Global filters** (county/constituency/ward/village/date range) apply to every view that supports them and persist per device.
**Big screen** (`#/tv`): full-screen, no cursor, auto-refresh (3 s demo; production per §10), animated total, target progress, ward race, "just joined" feed, ticker with the join URL and slogan; respects `kill.bigScreen`/lockdown. Later: live primary results.

### 11.5 M2 Aspirants and manifestos *(built)*
**Positions:** MCA (ward), MP (constituency), Woman Rep (county, women only), Senator, Governor (county). `aid = HMAC(ID_PEPPER,'asp',memberId)`: one member, one aspirant, no query.
**Data:** `aspirants/{aid}` (member link, position, area, ballot name, sex, yob, slogan, bio, occupation, education, opt-in public phone, https links, `manifesto[≤20]{id,h,b}`, `photoV`, `status draft|active|inactive`, `editor`, `ver`, consent time); `aspirantPhotos/{aid}` (≤60 KB, re-encoded on the device, type verified by magic bytes). Manifesto item ids are stable and anchor Phase 4 delivery tracking.
**Rules:** created as `draft` with recorded consent; only root/special activate (needs a photo and ≥1 point) or deactivate; a live profile cannot lose its photo or last point; every write is optimistic-locked on `ver` and audited; changing position/area is root/special only; delete is root only, fresh sign-in, name typed.
**Reads cost no Firestore:** server-only RTDB snapshots `aspIdx` (active cards), `aspPub` (active profiles), `adm/aspirants` (all cards, root/special); the nightly job rebuilds them. Photos are served by the API, versioned by URL and edge-cached 1 h. Storage rules deny all clients.
**Routes:** `GET /public/{aspirants, aspirant?id=, aspirant-photo?id=&v=}`; `POST /admin/aspirants/{list,get,create,update,manifesto,photo,status,agents,delete}`; `POST /admin/admins/remove`.
**Switches:** `kill.aspirants` hides public pages; `kill.aspirantEdit` freezes agent edits (use for the campaign silence period before election day [counsel to confirm the window]); `kill.uploads` stops photo uploads.
**Later:** opponents (same schema, `party≠DCP`).

### 11.6 M3 Voices & updates *(built)*
**Updates and events.** `aspirantPosts/{aid}.items[≤30]{id,kind update|event,title≤100,body≤800,date,time,venue,at}`. Published by the editing agent, root or special (20/day, root unlimited); publish and remove only. A full list drops its oldest non-upcoming entry. Past events disappear from public pages by themselves (Kenya time). Public only while the aspirant is active: shipped inside the `aspPub` snapshot, and `aspWall` holds at most 3 short entries per aspirant for the home page, so public reads cost no Firestore.
**RSVP.** Joined members, once per event (`rsvp/{aid}/{post}/{uid}`, count in `rsvpN`); earns `event_rsvp` points.
**Voices.** `voices/{id}{aid,to,uid,name(masked),wardCode,village,topic,text 10–280,status new|read|answered|removed,reply≤500,t}`.
- Sender must be a signed-in member (never staff) with a completed registration, an **active** member record, and registered in the aspirant's area. 3 per day; no links.
- Private. The campaign sees masked name, ward and village, never uid, phone or ID. Never written to the audit log.
- Inbox: 30 per page, filter by ward and "new", topic tally (`vox/{aid}`). All attached agents read; the editor, root and special reply, mark read or remove (soft).
- First reply gives the member a badge (`users/{uid}/vr`) and `opinion_approved` points.
- Deleting an aspirant deletes its posts, RSVPs and voices.
**Routes:** `GET /public/updates`; `POST /voices/{send,mine}`, `/events/rsvp`; `POST /admin/aspirants/{posts,post-add,post-remove}`, `/admin/voices/{list,act}`.
**Switches (root only):** `kill.voices` stops new messages (inbox and replies stay); `kill.updates` hides updates/events and stops publishing and RSVP (removal still works); `kill.aspirantEdit` (campaign silence) also freezes agent publishing, removal and replies; `kill.aspirants` hides all of it from the public.
**Not built:** editor FAQ, drafts, themed/measurable promises (Phase 4 anchors on the existing manifesto item ids).

### 11.7 M4 Opinion polls *(built; routes `/polls/*`, `/public/polls`, `/admin/polls/*`, `/root/polls/recount`)*
- **Poll** = question, `kind` (`nom`: open only while root flag `isNomCampaign` is on; `open`: own dates), `aud` (`member`, or `public` = root only), optional `position` + `areaCode` (MCA = ward, MP = constituency, Woman Rep/Senator/Governor = county; members only ever see polls of their own area), **2 to 12 candidates required** (aspirant-linked or typed). Per-poll status `draft|live|paused|closed`; only root pauses/resumes (per-poll kill switch). After the first vote the race, candidates and audience are frozen.
- **Hide-until-vote:** `/polls/list`, `/polls/results` and `/polls/vote` return numbers only when the caller has a ballot; the vote call returns the results. `/public/polls` (edge cached) carries options of public polls and only titles of member polls (teasers that call non-members to join), never counts.
- **One ballot per poll**, stored under an HMAC key that differs per poll (no account id in the ballot). A vote can be changed **3 days after the last vote**, never earlier. Public polls need a verified Google email (Gmail dots/plus aliases count as one person), Turnstile on every vote, and a per-IP-per-poll daily cap. Staff accounts cannot vote.
- **Blackout:** results to members, public voters and the big screen are hidden from `pollBlackoutDays` (default 5, root sets 0-14) before `nominationDate` and `electionDate` through that day. Root/special consoles always see results. Switches: `kill.polls, voting, results, resultsPublic` (+ `bigScreen` for the screen).
- **Tracking (staff):** per option totals, by ward, sex, youth (<=35) and day, plus candidate popularity pooled across polls; big screen at `#/tv/polls` (staff signs in on the display). Points: `poll_vote`, first vote only, identical whichever option is chosen. Repair: root `recount` (poll must not be open).

### 11.8 M5 Primaries (nominations) results: *the critical module* *(Phase 3)*
**Actors:** **party agents** (ours) at each polling station. *(IEBC ROs/POs are IEBC officials; this system never calls our users that.)* Candidate agents may observe their own aspirant's totals.
**Reference data:** IEBC polling stations (code, name, ward, registered voters), **loaded and verified before use**; if unverifiable, agents choose "unlisted station" and a special admin confirms. Adding an agent lets the admin pick the assigned station(s) from the verified list.
**Result form (per station, per race):** registered voters, ballots cast, rejected, spoilt, valid, and **votes per aspirant** (including DCP aspirants only for primaries). Photo of the signed station form.
**Integrity controls**
1. **Immutable versions:** each submission is a new `resultVersions/{id}` doc; corrections create a new version with a reason; the latest verified version counts; history is visible to root/special.
2. **Arithmetic checks:** Σ votes = valid; valid + rejected + spoilt = cast; cast ≤ registered; no negative; hard-fail or *flag* (configurable).
3. **Optional double-entry:** two agents (or agent + special admin) key the same station; mismatch → flagged for review, neither is published.
4. **Form photo + SHA-256** stored with the submission; client-side blur/size check.
5. **Anomaly flags:** turnout >95%, one candidate >98%, identical counts to neighbouring station, late edits, submission far from the assigned station (optional geolocation), duplicate device bursts.
6. **States:** `draft → submitted → verified | disputed | rejected`. Only `verified` counts in public totals; `submitted` shown as "provisional" on admin screens.
7. **Disputes:** candidate agents and special admins raise a dispute on a station; it freezes that station until resolved by special/root with an audit note.
8. **Access:** a party agent sees and edits only assigned stations; edits locked after verification (special/root can reopen with a reason).
9. **Offline & low-signal:** same outbox pattern as §9; photos upload separately and resumably; SMS/USSD fallback is a listed option [future].
**Roll-ups:** station → ward → constituency → county, maintained by Functions into RTDB `live/results/...`; the **big screen** shows leading candidate per ward, stations reporting (n/N), turnout, provisional vs verified. Public results are gated by `kill.resultsPublic` and the party's declared policy (parties usually announce through their own organs: this is a decision, §17).
**Reuse for August:** identical engine with *general-election* races, opponents added as candidates; IEBC Form 34A figures can be reconciled against our station keying.

### 11.9 M6 Roles & admin management *(Phase 1, built)*
Invite-only; root adds special admins; special adds candidate/party agents; claim on first sign-in; suspend/reinstate; all audited. Station assignment UI arrives with M5.

### 11.10 M7 Flags, dates, kill switches *(Phase 1, built)*
Root-only. Flags in RTDB `ops/flags` (public subset mirrored to `public/flags`, cached ≤20 s per function instance):
`lockdown, readOnly, kill{selfRegister, adminRegister, import, signIn, referrals, points, publicStats, bigScreen, polls, voting, results, resultsPublic, uploads, export, aspirants, aspirantEdit, voices, updates}, isNomCampaign, nominationDate, electionDate, target, scope{level,code}, liveBoost, requirePhoneLast4, minRegDate, pollBlackoutDays`.
**Non-destructive by construction:** a switch only refuses new operations (HTTP 503 `FEATURE_OFF`) and hides UI; data is untouched. Root always passes the guard so root can repair. **Data operations** (all soft): quarantine/restore a batch, soft-delete a member, move a member's ward, merge duplicate records, bulk reassign registrar. *Hard erase* exists only as an explicit root script for legal deletion requests.

### 11.11 M8 Gamification & sharing *(Phase 1, built; see §12)*

### 11.12 M9 IEBC register & opponents *(Phase 3)*
Load IEBC registered voters per ward/polling station (2022 baseline now; the latest register when IEBC publishes), so coverage and turnout targets are exact. Opponent tracker: candidates of other parties per race, their strongholds, public statements; used by the results big screen and the August war-room.

### 11.13 M10 Delivery tracking *(Phase 4)*
Promise (from M6 manifesto) → project (budget, owner, dates, location) → status updates with evidence (photo/doc, GPS optional) → citizen feedback & ratings → public scorecard per aspirant/ward. Reuses aspirants, roles, filters, gamification (verified feedback earns points), offline outbox.

## 12. Gamification design

**Goal:** drive registration, mobilisation, awareness and participation. **Source of truth:** `shared/points.js` (server awards, client labels).

| Action | Points | Cap / rule |
|---|---|---|
| Joined with Google | 20 | once |
| Completed membership (reconciled or self-registered) | 80 | once |
| Daily check-in | 5 | 1/day |
| 7-day streak | 30 | weekly |
| **Friend joins with your link** | **50** | 40/day, **held 24 h** then released (anti-fraud) |
| Invite milestones | 5→100, 10→250, 25→700, 50→1,500, 100→4,000 | once each |
| Your link opened (share click) | 1 | 20/day |
| Took part in a poll | 10 | 3/day, same points whatever you choose |
| Voice answered by the campaign | 5 | 3/day |
| RSVP / attended event | 10 / 40 | 3 / 2 per day |
| Volunteer | 25 | once |
| Registrar: verified member registered | 10 | held 24 h; feeds the **Registrars** board |

**Ranks:** Listener *Msikilizaji* 0 · Mobiliser *Mhamasishaji* 100 · Captain *Nahodha* 500 · Commander *Kamanda* 1,500 · Champion *Bingwa* 4,000 · Legend *Gwiji* 10,000.
**Boards:** members, mobilisers (most invites), villages, wards, registrars; filterable by ward/village; the member's own row highlighted.
**Sharing links:** each member has a code (`?ref=`); opening the link stores it; on that person's successful registration the inviter is credited (held 24 h). WhatsApp/Copy buttons everywhere; share-click points are capped.
**Anti-abuse:** held points are reviewed/removed if the invited record is a duplicate, fake, same device/IP burst, or later quarantined; self-referral blocked; caps per action; ledger is append-only.

**Reward communication (requirement: make users *understand* they will be rewarded, safely, without specifics).** Approved copy (single source in `REWARDS_COPY`):
- *Short:* "Top members who make a real difference will be rewarded by the party."
- *Long:* "The party will reward members who make a real difference: registering, mobilising and showing up. Rewards are decided and announced by the party. Points have no cash value and are not a payment for any vote. Points earned by cheating, fake or duplicate accounts are removed."

**Legal guardrails (must be signed off by counsel before launch):** reward criteria must be tied to **engagement and membership work, never to how anyone votes or whether they vote**; poll points identical for every option; no cash-for-vote or cash-for-attendance wording; nothing in the UI says "win money/prizes for votes"; rewards are announced by the party after review; keep records of who is rewarded and why. This is a hard dependency because of Election Offences Act s.9 (§8.7). Variable pay for **registrars** (agents who register members) is an employment/commission matter: handle outside the points system.

## 13. Front-end contract
- Static, framework-free ES5/ES2020 scripts with a `window.DCP` namespace (no bundler → trivial to host, audit and cache). Hash routing (`#/`, `#/join`, `#/me`, `#/leaders`, `#/admin…`, `#/tv`).
- **Adapter pattern:** every screen talks to `DCP.backend` (`local.js` demo / `firebase.js` live) with identical methods: `init, session, signInGoogle, signOut, flags, stats, leaders, subscribe, reconcile, selfRegister, me, checkin, registerBatch, listMembers, exportMembers, quarantine, setFlags, setScope, listAdmins, addAdmin, setAdminStatus, addVillage, logs, logError`. Phase 2+ adds methods; screens never import Firebase directly.
- Design: dark, neon-green/crimson, mobile-first, bottom nav on phones, header with the **official DCP emblem** (`assets/brand/dcp-logo.png`: **provisional crop from the party's form; replace with the official SVG/PNG**; root console can upload a replacement in the demo, production stores it in Storage/Hosting) and "Skiza Naivasha" brand line from scope.
- Accessibility: labels on all inputs, focus outlines, colour never the only signal (icons + words), ≥16 px inputs on mobile, English + Kiswahili ranks now; full Kiswahili i18n string table is a Phase 2 task.
- Performance targets: first load <150 KB gzipped JS+CSS (currently ≈47 KB plus the Firebase SDK loaded from Google's CDN), Largest Contentful Paint <2.5 s on a 3G profile, app shell cached by the service worker.

## 14. Operations
- **Environments:** dev (emulators), staging project, prod project. `firebase deploy --only hosting,functions,database,firestore --project <alias>`; predeploy runs `sync-shared` and the unit tests.
- **First deploy checklist:** create projects; enable Auth (Google), Firestore (`africa-south1`), RTDB (`europe-west1`), Storage; Blaze + budget alerts; `firebase functions:secrets:set DATA_KEYS ID_PEPPER TURNSTILE_SECRET EDGE_KEY`; set Hosting custom domain behind Cloudflare; `node scripts/bootstrap-root.js you@gmail.com` (one-time, with a temporary key); `node scripts/seed-villages.js`; run `npm run test:rules` on emulators; deploy.
- **Backups:** Firestore scheduled backups (daily, 7-day retention) [VERIFY free-tier availability/cost] or a nightly export Function to a locked Storage bucket; RTDB daily export of `live/`, `users/`, `ops/`. Test a restore once before launch.
- **Monitoring:** Cloud Monitoring alerts on function errors >2 %, 5xx, p95 latency, `RESOURCE_EXHAUSTED`; budget alerts; a root "health" card (queue ages, last `publishLive`, flag state). `nightlyReconcile` compares RTDB counters with Firestore `count()` per ward and writes drift to `errorLogs`.
- **Runbooks:** *Cost spike* → set `lockdown` (or `kill.publicStats`), check Cloudflare analytics, tighten rate rule, review budget. *Bad import* → quarantine batch. *Suspected leak/insider* → suspend admin (revokes tokens), rotate `DATA_KEYS`/`EDGE_KEY`, review `audit`. *Election night* → set `liveBoost`, pre-warm instances (min instances 1 for `api` during the night: ~USD 3–6), freeze deploys, keep two admins on call.
- **Support:** every error shown to a user has a **Ref**; root searches Ref in the error log (shows the admin who saw it).

## 15. Testing & acceptance
- **Unit (run, passing):** shared validators/normalisers, geo matching and scope switch, points/ranks, crypto round-trip/rotation/tamper, stats-delta symmetry, kill-switch guard (`npm test`: 13/13).
- **Browser click-through of the demo (run, passing):** landing; Google sign-in; reconcile (30000001 / 15-03-1992); self-registration; check-in; admin register sheet incl. validation, **offline queue → automatic sync**; xlsx import with OCR-style mistakes, duplicates and bad rows; members list; role gating (special cannot export or open root console); kill switch pauses sign-up; TV view; no horizontal overflow at 390 px; no console errors.
- **Not run yet (must pass before go-live):** `tests/rules.test.js` on the emulators; Functions integration tests against emulators (register-batch idempotency, reconcile no-oracle, claim flow, export root-only); load test (k6/Artillery) at 50 rps on `/public/stats` and 20 rps register-batch; Cloudflare header-forwarding check; real Google sign-in; device tests on low-end Android + Chrome/Firefox/Samsung Internet; 2G/offline field test.
- **Acceptance (Phase 1):** register 18-row sheet offline, reconnect, all 18 appear; same ID re-entered → "already on file"; admin can never see full ID/phone; special admin cannot export; root kill switch blocks the action within 20 s; dashboard totals equal Firestore `count()` ±0 after reconcile; a stranger cannot read any Firestore data or write any RTDB path.

## 16. Delivery plan
| Step | Output | Est. |
|---|---|---|
| 0 | Party approvals: privacy notice, rewards wording (counsel), official logo, domain, Google Workspace/root account, ODPC registration started | before launch |
| 1 | Stand up projects, secrets, Cloudflare, emulators green (rules + functions) | 3–4 days |
| 2 | Live adapter hookup, real Google sign-in, staging pilot with 5 ward officers on real phones | 3–4 days |
| 3 | Field test (offline, 3G), import dry-run with scanned forms, load test, fixes | 3–4 days |
| 4 | Soft launch in one ward → Naivasha | – |
| 5 | Phase 2 (aspirants, editor, polls) before the nomination window (membership lists and primary schedules are due to IEBC **16 Mar 2027**; party primaries and disputes must conclude by about **8–9 May 2027**; nominations **29 May–11 Jun 2027**; campaign **29 May–7 Aug 2027**; election **10 Aug 2027**) [dates from IEBC timeline reports, which differ by a day: confirm with IEBC] | 3–4 weeks |
| 6 | Phase 3 results engine, dry-run primaries simulation, big-screen rehearsal | 3–4 weeks |

## 17. Risks, open decisions, unverified items
**Needs a party decision:** (1) confirm **candidate agent ↔ aspirant = 1:1**; (2) **rewards scheme** specifics and counsel sign-off; (3) who publishes primary results and when (public live vs internal); (4) official logo, domain, brand colours; (5) data retention periods; (6) whether `requirePhoneLast4` is mandatory for reconciliation; (7) who holds root and the recovery process.
**Technical risks:** Hosting may not forward the custom `X-Edge-Key` header [VERIFY]; Cloudflare Free allows only one rate-limit rule and IP-only counting (shared mobile IPs → raise limits at events); RTDB 360 MB/day download is the first free limit likely to bite under heavy live use; Firestore 20k writes/day caps ≈9k registrations/day; Cloud Storage free quota is US-only; ID+DOB reconciliation can be attempted by someone who knows both (mitigations: attempt caps, Turnstile, optional phone check, audit); Google sign-in requires an OAuth consent screen verified for production.
**Not verified in this build:** the backend (Functions, rules) has **not been executed against Firebase emulators or a real project** in the authoring environment (no network/firebase-tools); only pure-logic unit tests and the browser demo were run. The live adapter (`firebase.js`) has never talked to a real backend. Budget one to two days of integration debugging.
**Provisional assets:** the DCP emblem was cropped from a photo of the paper form: low resolution; replace it.

## Appendix A: Sample payloads
```jsonc
// POST /api/admin/members/register-batch
{ "source":"admin", "batchId":"SH9K2A", "sheetNo":12,
  "defaults":{ "regDate":"2026-12-10", "wardCode":"0838", "village":"" },
  "items":[ { "cid":"2d1f…", "idNo":"30000123", "surname":"KAMAU", "otherNames":"JANE WANJIRU",
              "dob":"14/05/1990", "sex":"F", "phone":"0712345678", "pwd":false, "wardCode":"0838" } ] }
// → { "results":[ { "cid":"2d1f…", "status":"ok" } ], "summary":{ "ok":1 } }

// POST /api/member/reconcile  { "idNo":"30000001", "dob":"1992-03-15", "turnstile":"…" }
// → { "status":"merged", "profile":{ "dn":"Mary W.", "pts":100, "rc":"SKZ4F2" } }  |  { "status":"no_match" }  |  { "status":"help" }

// Error
{ "error": { "code":"FEATURE_OFF", "message":"Registration is paused by HQ", "ref":"9F3A21BC" } }
```

## Appendix B: Environment & secrets
`RTDB_URL`, `FUNCTIONS_REGION` (env); Secret Manager: `DATA_KEYS` (JSON key map), `ID_PEPPER`, `TURNSTILE_SECRET`, `EDGE_KEY`. Web config in `config.js`: `firebase{apiKey,authDomain,projectId,appId,databaseURL}`, `googleClientId`, `turnstileSiteKey`, `scope`, `brand`.


## Viral polls: share links, tracking, growth

| Route | Auth | Purpose |
|---|---|---|
| `GET /s/<pid>?r=<refcode>&c=<channel>` | none | HTML with og:/twitter: tags (poll title, blurb, image). `/js/go.js` sends people to `#/p?id=<pid>&ref=&c=`. Edge-cached per poll (query ignored). Draft, paused and closed polls return the generic party card. |
| `GET /public/poll?id=` | none | One open poll (public) or teaser (members). No counts before a vote. |
| `GET /public/poll-image?pid=&v=` | none | Versioned, immutable, edge-cached poll image. |
| `POST /public/track` `{pid, ev: view\|share, dev, ch?, ref?}` | optional | Deduplicated beacon. Never earns points by itself. Silent no-op when `kill.viral`. |
| `POST /polls/one` `{pid}` | member | This poll, whether I may vote, my ballot, results only if I have one, my referral code. |
| `POST /polls/vote` | member/public | Now also takes `ref`, `ch`. First ballot via a valid foreign code credits the sharer `share_vote` (held 24h). |
| `POST /admin/polls/image` `{pid, ver, data\|null}` | staff | JPEG/PNG <= 220 KB, signature + dimensions checked. Public polls: root only. |
| `POST /root/polls/growth` | root | Totals, 14-day series, channels, per-poll funnel, weekly top sharers. |
| `POST /public/leaders {scope:'sh'}` | none | This week's top mobilisers (score = verified votes + 5 x joins). |
| `POST /member/self-register`, `/member/reconcile` | user | Now accept `rpid`, `rch` (poll and channel that brought the person). |

RTDB (server only): `eng/{pid}/{t,ch,d}`, `eng/_g/...`, `eu/{pid}/{deviceHash}`, `shr/{uid}`, `lb/sh/{week}/{uid}`.
Points: `poll_share` 2 (cap 3/day), `share_vote` 3 (cap 60/day, held 24h), `referral_join` 50 (existing). Views, clicks and shares alone never earn points.

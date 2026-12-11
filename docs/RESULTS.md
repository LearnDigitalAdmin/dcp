# Results streaming (phase 3): design, API, security

Two election types live side by side and never mix: **primary** (`p…` ids, only our own aspirants, denominators = party members on the roster) and **general** (`g…` ids, our candidates plus opponents, denominators = IEBC registered voters). The type is in the election id, every RTDB path, every ledger entry and every API payload.

## Roles
| role | does | cannot |
|---|---|---|
| `pagent` party agent | keys results for its assigned station(s) | see other stations, key anything else |
| `tally` tally officer | keys ward / constituency totals for assigned scopes | key stations |
| `special` | creates agents, loads rosters, views everything | key numbers, freeze, exclude |
| `root` | open/close/seal, freeze/unfreeze (+deduct/restore), exclude/restore/reopen/hold, verify, partner keys, switches | **edit any number (no route exists)**, key numbers |

## Centres, streams and agents (D-day model)
* The roster lists polling **centres** (`centre_id, name, ward, registered, streams?`). `streams` is optional: set it when the number of streams is known so n/N progress is exact; leave blank when unknown (counts as 1 and agents may claim any stream label).
* Root/special post one or several party agents to a centre without knowing the streams. Root can cap agents per centre (`/root/results/limits`) and streams per agent (default 5).
* On D-day each agent first does **Set my station**: claims the stream(s) they cover, e.g. `05` (`/results/claim`). A stream has one owner; a claimed stream can be released only while nothing is sealed for it (agent, or staff via `/admin/results/claim`). Freezing an agent frees their unsealed claims automatically.
* The unit of a result is the stream (`centre_sn`). The agent keys that stream's registered voters from the form (it must not exceed the centre total) plus cast, rejected and candidates; all roll-ups use those keyed registered numbers, so percentages against registered stay exact.

## Flow
1. Root creates a draft election (races, candidates, covered constituencies); special/root load the roster per constituency (`station,name,ward,registered`). Root **opens** it (roster + candidates lock forever; hash chain starts).
2. Agent photographs the signed form (`/results/photo`, JPEG <=600 KB, stored content-addressed, never overwritten), keys total cast, rejected and each candidate (`/results/stage`), then **blindly re-enters** (`/results/confirm`). The server signs a stateless token of entry 1; entry 2 must hash-match it, wait >= 8 s, and arrive within 20 min. Three mismatches lock the unit for HQ.
3. A matching confirm runs ONE Firestore transaction: slot must be empty, election open, ledger entry created (create-only), chain head advanced. Afterwards RTDB roll-ups get exact increments: station -> ward -> constituency -> county -> national (up to the race level), plus status, flags, head and a 20-item ticker.
4. Tally officers key their totals the same way. Roll-up vs tally difference is computed live (`diff`, `partial` while stations are still reporting).

Validation (same code in browser and server): whole numbers only; cast <= registered; candidate votes + rejected <= cast. Flags (not blocks): `UNBAL` unaccounted ballots, `EMPTY`, `TURNOUT95`, `DOM98`.

Percentages per candidate: `ofValid`, `ofCast`, `ofReg` (registered at reporting stations) and `ofRegAll` (all registered in scope). Fractions with 4 decimals.

## Tamper resistance
* Firestore and Storage rules deny all clients; RTDB `res/*` is read-only for staff; only the API (Admin SDK) writes.
* A sealed slot can never be overwritten: `create()` on a unique ledger id and slot state checks inside the transaction. A retried identical confirm is idempotent.
* Ledger: `hash = sha256(prevHash | canonical(core))`, `sig = HMAC(serverKey, hash)` (key derived from `ID_PEPPER`, nothing new to manage). Public ledger exposes `hash/prev/core` (agents appear as 12-char pseudonyms) so any partner can re-verify and keep their own copy; only the server can produce valid `sig`s.
* Control actions are ledger entries too (exclude, restore, reopen, hold, release, close, seal). Exclusion adjusts roll-ups by the exact negative delta; the original values stay on the ledger. Reopen is only possible after exclusion and creates version n+1; v1 stays forever.
* `verify` re-walks the chain (links, hashes, signatures, head), rebuilds every roll-up from the ledger and diffs it with RTDB; `repair` rewrites only derived roll-ups, never the ledger.
* `seal` records the final head hash; nothing (not even root) can append afterwards.
* Honest limit: someone with project-owner IAM can bypass any app logic. Mitigation: the chain/HMAC make silent edits detectable, and partners holding their own ledger copy expose rewrites. Publish the head hash periodically.
* Abuse: strict token revocation checks, per-user rate limits, size caps, IDs validated with allow-lists, freeze revokes refresh tokens and is checked fresh on every call.

## Read-only API (for big screens and other platforms)
All `GET`, CORS `*`, edge-cached 3 s, hidden until root sets `resultsPublicOn` (fail closed). Partner keys (header `X-Partner-Key`, 120 req/min) can read while public is off; staff signed in can too.
* `/api/public/results/index` elections
* `/api/public/results/meta?e=` races, candidates, type
* `/api/public/results/head?e=` `{seq, hash}`: poll this cheaply, fetch more only when `seq` changed
* `/api/public/results/live?e=&r=` nodes by level (`w`,`c`,`k`,`n`) with stats, tally + diff, ticker
* `/api/public/results/stations?e=&r=&w=` station lines for a ward
* `/api/public/results/ledger?e=&after=&limit=` hash chain; verify with `sha256(prev + "|" + canonicalJSON(c))` (sorted keys, JSON.stringify values)

Big screen: `#/tv/results?e=<election>[&r=<race>]` (rotates races every 15 s if no `r`). Signed-in staff screens refresh the instant a result seals (RTDB head listener); anonymous screens poll the cached API every 4 s.

## Free-tier budget (Naivasha, ~300 stations x 3 races)
~3 Firestore writes + 2 reads per sealed result (about 2,700 writes total), RTDB is bandwidth-only, public reads are absorbed by the 3 s edge cache (one function call per URL per 3 s). Photos: ~600 KB x ~900 = 0.5 GB: use a US free-tier bucket.

## Decisions to confirm
1. "Trigger deductions for frozen": implemented as excluding the frozen agent's sealed numbers from all totals (reversible with restore). If you meant points/payment deductions, say so.
2. Root/special cannot key numbers (separation of duty), a change from the earlier contract line.
3. Roles are new (`pagent`, `tally`) instead of the `pa` claim on `agent`.
4. Station-level lists are public when public results are on; say if you want ward-level only.

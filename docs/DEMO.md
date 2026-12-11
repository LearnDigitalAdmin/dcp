# Demo / dry-run mode and big-screen links (root only)

## Run a full test with no real election (2 taps)
Root -> Results control room -> **Demo & dry run** -> **Start PRIMARY demo** or **Start AUGUST (general) demo**.
It builds a fake election (labelled DEMO), opens it and streams results through the real pipeline: ledger, roll-ups, tally officers,
flags, ticker, big screen. Controls (change them live): speed (Trickle / Normal / Fast / Burst), one constituency or whole county,
centres, **streams per centre (1 = one station and one agent per centre)**, turnout, closeness, suspicious forms, tally mistakes,
chaos (exclude then restore results), and **hold back N centres** so real agents can key those on their phones against the same demo.
Buttons per demo: Run / Pause, Finish & seal, Wipe, Big screen. The browser tab drives the stream (no worker, no cost); close the tab
and it pauses, press Run to continue. Real elections are never touched (demo ids are `pdmXXX` / `gdmXXX` with `demo:true`).

## Big screens (TV / projector / HDMI laptop)
Control room -> **Big screens** -> Create link. The link is `https://<site>/screen.html#k=TOKEN`.
* Secret: shown once; only its hash is stored. Root only.
* **One device at a time.** A second device is refused until the first is kicked or has been silent for 45 s.
* **Kick device**, **Switch off** (dead on the next poll, a few seconds), **New link** (kills the old one, issues a fresh one), expiry (1-168 h).
* Pick an election, or "Auto: latest open election" (demo or real), or pin one race; otherwise it rotates races every 15 s.
* Cable: open the link on a laptop wired to the TV (Open here). Wireless: open it in the TV's browser, or cast the tab.
* Works on old TV browsers: plain ES5, no frameworks, scales a 1920x1080 stage to any screen, auto-reconnects, shows DEMO banner for demos.

## Free-tier budget
Demo of 40 centres, 1 stream, MP + 8 ward races: about 90 results = ~270 Firestore writes (+~180 deletes on Wipe).
Guards: max 3 demos at once, max 1000 results per demo, daily ceiling 2500 results (set `DEMO_DAILY_UNITS` to change).
A TV polls every ~5 s; unchanged results answer with a tiny `same` reply, and live data is memoised for 2 s on the server.

## Security notes
* Demo/screen routes are root-only (`strict` token check). The TV endpoint is the only unauthenticated one: 192-bit token, per-IP
  rate limit, brute-force lockout, record re-read on every poll, read-only payload, no cookies.
* Demo wipe refuses anything that is not `pdmXXX/gdmXXX` **and** `demo:true`.

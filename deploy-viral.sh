#!/usr/bin/env bash
# Viral polls patch for LearnDigitalAdmin/dcp. Keep this script and the .patch OUTSIDE the repo folder.
# From the root of your clone:   bash ../deploy-viral.sh ../dcp-viral-polls.patch
set -euo pipefail
PATCH="$(realpath "${1:-dcp-viral-polls.patch}")"
git checkout main && git pull --ff-only origin main
[ -z "$(git status --porcelain)" ] || { echo "Repo not clean"; exit 1; }
git checkout -b feat/viral-polls
git apply --check "$PATCH" && git apply "$PATCH"
npm ci && npm --prefix functions ci
node scripts/sync-shared.js
npm --prefix functions test                      # 87 tests, 8 new for the viral loop (no emulator needed)
git add -A && git commit -m "Viral polls: share links with previews, poll images, tracking, weekly sharers, growth dashboard"

# 1. Public origin for preview tags (functions/.env.<projectId>): add the line  PUBLIC_ORIGIN=https://dcpyouth.co.ke
# 2. Firebase: no new secrets, no new indexes. RTDB rules gain lb/sh indexOn and closed eng/eu/shr nodes.
firebase deploy --project prod --only functions:api,database,hosting
# 3. Cloudflare (adds the /s/* route and long image caching):
( cd cloudflare && npx wrangler deploy )
# 4. Smoke test (replace PID with a live public poll id):
#    curl -s https://dcpyouth.co.ke/s/PID | grep -E 'og:(title|image)'
#    Paste https://dcpyouth.co.ke/s/PID into WhatsApp: the card should show title, blurb and image.
#    Facebook cache refresh: https://developers.facebook.com/tools/debug/
# 5. Root console now has a "Poll sharing and tracking" kill switch. Growth: #/admin/growth. Big screen: #/tv/polls.
git push -u origin feat/viral-polls

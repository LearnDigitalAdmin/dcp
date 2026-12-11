#!/usr/bin/env bash
# Opinion polls patch for LearnDigitalAdmin/dcp (base: main @ d570b36).
# Usage: bash deploy-polls.sh /path/to/dcp-opinion-polls.patch
set -euo pipefail
PATCH="$(realpath "${1:-dcp-opinion-polls.patch}")"

git clone https://github.com/LearnDigitalAdmin/dcp.git dcp-polls && cd dcp-polls   # or: git pull inside your clone
git checkout -b feat/opinion-polls
git apply --check "$PATCH" && git apply "$PATCH"

npm ci && npm --prefix functions ci
node scripts/sync-shared.js
npm test                                  # 40 tests, 8 of them for polls (no emulator needed)

git add -A && git commit -m "Opinion polls: hide-until-vote, kill switches, blackout, public polls, staff tracking"

# Deploy: no new secrets, no new indexes, no Cloudflare change (/api/public/* is already edge-cached).
firebase deploy --project prod --only functions:api,database,hosting

# Optional smoke test (public list is cached 30s at the edge):
#   curl -s https://<your-domain>/api/public/polls
# Then: sign in as root -> Admin -> Polls -> New poll -> Save -> Go live.
# Root console now has 4 poll kill switches and "Poll blackout days".

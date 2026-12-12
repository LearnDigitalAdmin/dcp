#!/usr/bin/env bash
# Apply a DCP patch on main, test it, commit, push and deploy. Keep this script and the .patch OUTSIDE the repo folder.
# From the root of your dcp clone:   bash ../apply-patch.sh ../dcp-patch1-setup-winners.patch "Simple setup wizard, centre import, primary winners"
set -euo pipefail
PATCH="$(realpath "${1:?give the patch file}")"; MSG="${2:-Apply $(basename "$PATCH")}"
[ -f "$PATCH" ] || { echo "Patch not found: $PATCH"; exit 1; }
git checkout main
if [ -n "$(git status --porcelain)" ]; then echo "Repo is not clean. Commit or stash first."; git status --short; exit 1; fi
git pull --ff-only origin main
git apply --check "$PATCH"
git apply "$PATCH"
npm ci
npm --prefix functions ci
node scripts/sync-shared.js
npm --prefix functions test
git add -A
git commit -m "$MSG"
git push origin main
firebase deploy --project prod --only functions:api,hosting

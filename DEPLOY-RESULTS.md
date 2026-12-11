# Deploy: results streaming

```bash
git checkout -b results-streaming && git apply dcp-results.patch      # or unzip dcp-results-files.zip over the repo
node scripts/sync-shared.js
(cd functions && node --test test/*.test.js)                            # 49 tests, must pass

# 1. Photo bucket (free tier needs a US region). Put its name in functions/.env as STORAGE_BUCKET=
gcloud storage buckets create gs://YOUR-PROJECT-forms --location=us-central1 --uniform-bucket-level-access --public-access-prevention
# optional evidence lock (irreversible once locked): gcloud storage buckets update gs://YOUR-PROJECT-forms --retention-period=400d

# 2. Rules + function + hosting
firebase deploy --only database,firestore:rules,storage,functions:api,hosting

# 3. In the app (root): Results > Control room
#    create election -> load roster -> add agents/tally officers -> Open -> Public results ON when ready.
#    Existing production flags: resultsPublicOn defaults to false (hidden).
# Big screen: https://YOUR-DOMAIN/#/tv/results?e=p27ke
```
Roster from an IEBC extract: `node scripts/import-stations.js extract.csv 168 > roster-168.csv`, paste into the roster box.

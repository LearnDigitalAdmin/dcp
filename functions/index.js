'use strict';
/* DCP-QUIET-LOGS:BEGIN (managed by scripts/toggle-logs.js, do not edit) */
(function () { var n = function () {}, keep = false, lg = console.log;
  console.debug = console.info = console.trace = n;
  console.log = function (a) { if (keep && typeof a === 'string' && (a.indexOf('{"severity":"WARNING"') === 0 || a.indexOf('{"severity":"ERROR"') === 0)) lg.apply(console, arguments); };
  if (!keep) console.warn = console.error = n; })();
/* DCP-QUIET-LOGS:END */
const admin = require('firebase-admin');
const { setGlobalOptions } = require('firebase-functions/v2');
const { onRequest } = require('firebase-functions/v2/https');

admin.initializeApp({ databaseURL: process.env.RTDB_URL, storageBucket: process.env.STORAGE_BUCKET });
const REGION = process.env.FUNCTIONS_REGION || 'us-central1';
setGlobalOptions({ region: REGION, maxInstances: 20 });

const secrets = require('./src/lib/secrets');
const { handle } = require('./src/router');

// concurrency 80: one instance serves many requests at once, which is what keeps free GB-seconds sufficient during spikes.
exports.api = onRequest({ secrets: secrets.ALL, concurrency: 80, memory: '256MiB', timeoutSeconds: 30, cors: false, invoker: 'public' }, handle);

// Jobs are PRIVATE HTTP functions here and are triggered by
// Scheduler jobs created in a supported region (see scripts/setup-scheduler.sh). The pings carry no personal data;
// data stays in Firestore (africa-south1). invoker:'private' means only callers holding run.invoker (the scheduler's
// service account, via OIDC) can reach them.
const job = (fn) => async (req, res) => {
  try { await fn(); res.status(200).send('ok'); }
  catch (e) { console.error('job failed', e); res.status(500).send('error'); }
};
exports.publishLive = onRequest({ invoker: 'private', timeoutSeconds: 60, maxInstances: 1 }, job(require('./src/jobs/publishLive').run));
exports.releaseHolds = onRequest({ invoker: 'private', timeoutSeconds: 120, maxInstances: 1 }, job(require('./src/jobs/releaseHolds').run));
exports.nightlyReconcile = onRequest({ invoker: 'private', timeoutSeconds: 540, memory: '512MiB', maxInstances: 1 }, job(require('./src/jobs/reconcile').run));

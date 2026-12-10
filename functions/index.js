'use strict';
const admin = require('firebase-admin');
const { setGlobalOptions } = require('firebase-functions/v2');
const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');

admin.initializeApp({ databaseURL: process.env.RTDB_URL });
const REGION = process.env.FUNCTIONS_REGION || 'africa-south1';
setGlobalOptions({ region: REGION, maxInstances: 20 });

const secrets = require('./src/lib/secrets');
const { handle } = require('./src/router');

// concurrency 80: one instance serves many requests at once, which is what keeps free GB-seconds sufficient during spikes.
exports.api = onRequest({ secrets: secrets.ALL, concurrency: 80, memory: '256MiB', timeoutSeconds: 30, cors: false, invoker: 'public' }, handle);
exports.publishLive = onSchedule({ schedule: 'every 1 minutes', timeoutSeconds: 60 }, require('./src/jobs/publishLive').run);
exports.releaseHolds = onSchedule({ schedule: 'every 60 minutes', timeoutSeconds: 120 }, require('./src/jobs/releaseHolds').run);
exports.nightlyReconcile = onSchedule({ schedule: '30 2 * * *', timeZone: 'Africa/Nairobi', timeoutSeconds: 540, memory: '512MiB' }, require('./src/jobs/reconcile').run);

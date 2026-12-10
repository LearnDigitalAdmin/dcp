'use strict';
const { defineSecret } = require('firebase-functions/params');
// firebase functions:secrets:set DATA_KEYS  (JSON: {"current":"k1","keys":{"k1":"<base64 of 32 random bytes>"}})
const DATA_KEYS = defineSecret('DATA_KEYS');
const ID_PEPPER = defineSecret('ID_PEPPER');           // 32+ random bytes, base64. Rotating it re-keys all blind indexes: plan a migration.
const TURNSTILE_SECRET = defineSecret('TURNSTILE_SECRET');
const EDGE_KEY = defineSecret('EDGE_KEY');             // shared with a Cloudflare Transform Rule header, proves traffic came through Cloudflare
module.exports = { DATA_KEYS, ID_PEPPER, TURNSTILE_SECRET, EDGE_KEY, ALL: [DATA_KEYS, ID_PEPPER, TURNSTILE_SECRET, EDGE_KEY] };

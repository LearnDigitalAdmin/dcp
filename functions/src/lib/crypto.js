'use strict';
/* Field-level encryption (AES-256-GCM, rotating key ids) and blind indexes (HMAC-SHA256).
 * Keys come from Secret Manager (DATA_KEYS, ID_PEPPER); never from code or client. */
const crypto = require('crypto');

function hmacHex(pepper, domain, value) {
  return crypto.createHmac('sha256', pepper).update(`${domain}:${value}`).digest('hex');
}

/** keysJson: {"current":"k1","keys":{"k1":"<base64 32 bytes>"}} */
function makeCipher(keysJson) {
  const cfg = typeof keysJson === 'string' ? JSON.parse(keysJson) : keysJson;
  const keys = {};
  for (const [id, b64] of Object.entries(cfg.keys || {})) {
    const k = Buffer.from(b64, 'base64');
    if (k.length !== 32) throw new Error(`key ${id} must be 32 bytes`);
    keys[id] = k;
  }
  if (!keys[cfg.current]) throw new Error('current key missing');
  return {
    encrypt(plain, aad = '') {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', keys[cfg.current], iv);
      c.setAAD(Buffer.from(aad));
      const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
      return `${cfg.current}.${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url')}`;
    },
    decrypt(token, aad = '') {
      const dot = token.indexOf('.');
      const key = keys[token.slice(0, dot)];
      if (!key) throw new Error('unknown key id');
      const raw = Buffer.from(token.slice(dot + 1), 'base64url');
      const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
      d.setAAD(Buffer.from(aad));
      d.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
    }
  };
}

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const refCode = () => crypto.randomBytes(5).toString('base64url').replace(/[-_]/g, 'x').slice(0, 6).toUpperCase();

module.exports = { hmacHex, makeCipher, safeEqual, sha256, refCode };

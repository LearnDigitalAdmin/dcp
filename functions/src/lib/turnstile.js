'use strict';
/* Cloudflare Turnstile (free). Required on sign-up style endpoints so scripted floods fail before touching the database. */
const secrets = require('./secrets');
const { AppError } = require('./errors');
const { logLine } = require('./trace');

async function verifyTurnstile(token, ip) {
  if (process.env.FUNCTIONS_EMULATOR === 'true') return true;
  const secret = secrets.TURNSTILE_SECRET.value();
  if (!secret) { logLine('WARNING', 'turnstile: secret not configured, check skipped', {}); return true; } // not configured (staging only; production must set it)
  if (!token) { logLine('WARNING', 'turnstile: request had no token', {}); throw new AppError(400, 'CAPTCHA_REQUIRED', 'Please complete the check'); }
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token, remoteip: ip || '' }), signal: AbortSignal.timeout(4000)
    });
    const j = await r.json();
    if (!j.success) {
      // error-codes say why: invalid-input-response, timeout-or-duplicate (token reused or >5 min old), invalid-input-secret, hostname/action mismatch
      logLine('WARNING', 'turnstile: siteverify rejected the token', { codes: j['error-codes'], hostname: j.hostname, action: j.action });
      throw new AppError(400, 'CAPTCHA_FAILED', 'Check failed, try again');
    }
    logLine('INFO', 'turnstile: ok', { hostname: j.hostname });
    return true;
  } catch (e) {
    if (e instanceof AppError) throw e;
    logLine('ERROR', 'turnstile: siteverify call failed, failing closed', { error: String(e && e.message || e) });
    throw new AppError(503, 'CAPTCHA_UNAVAILABLE', 'Verification is busy, retry in a moment'); // fail closed
  }
}
module.exports = { verifyTurnstile };

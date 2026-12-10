'use strict';
/* Cloudflare Turnstile (free). Required on sign-up style endpoints so scripted floods fail before touching the database. */
const secrets = require('./secrets');
const { AppError } = require('./errors');

async function verifyTurnstile(token, ip) {
  if (process.env.FUNCTIONS_EMULATOR === 'true') return true;
  const secret = secrets.TURNSTILE_SECRET.value();
  if (!secret) return true; // not configured (staging only; production must set it)
  if (!token) throw new AppError(400, 'CAPTCHA_REQUIRED', 'Please complete the check');
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token, remoteip: ip || '' }), signal: AbortSignal.timeout(4000)
    });
    const j = await r.json();
    if (!j.success) throw new AppError(400, 'CAPTCHA_FAILED', 'Check failed, try again');
    return true;
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(503, 'CAPTCHA_UNAVAILABLE', 'Verification is busy, retry in a moment'); // fail closed
  }
}
module.exports = { verifyTurnstile };

'use strict';
/* Client address for rate limits. CF-Connecting-IP / leftmost X-Forwarded-For are whatever the caller typed unless the
 * request proves it came through our Worker (X-Edge-Key). Otherwise only the LAST X-Forwarded-For hop (added by Google)
 * is trustworthy. The result is restricted to address characters so it can never break a database key. */
const { safeEqual } = require('./crypto');
const edgeOk = (req, key) => { const k = String(key || '').trim(); return !!k && safeEqual(req.headers['x-edge-key'] || '', k); };
function clientIp(req, edge) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  const raw = edge ? req.headers['cf-connecting-ip'] || xff[0] : xff[xff.length - 1];
  const ip = String(raw || (req.socket && req.socket.remoteAddress) || req.ip || '');
  return /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : 'unknown';
}
module.exports = { clientIp, edgeOk };

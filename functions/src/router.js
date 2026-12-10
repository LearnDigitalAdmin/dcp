'use strict';
/* One HTTPS function, many routes: all traffic arrives through Firebase Hosting rewrite /api/** so Cloudflare
 * (WAF, rate limit, Turnstile, cache) sits in front of everything. */
const crypto = require('crypto');
const { authenticate } = require('./lib/auth');
const { getFlags, guard } = require('./lib/flags');
const { AppError, E } = require('./lib/errors');
const { logError } = require('./lib/audit');
const { enforce } = require('./lib/ratelimit');
const secrets = require('./lib/secrets');
const members = require('./handlers/members');
const adminH = require('./handlers/admin');
const rootH = require('./handlers/root');
const pub = require('./handlers/public');
const meH = require('./handlers/me');

// auth: 'none' | 'user' (any signed-in) ; roles are enforced inside handlers; strict = check token revocation
const ROUTES = {
  'GET /public/stats': { h: pub.stats, auth: 'none', cache: 'public, max-age=5, s-maxage=15, stale-while-revalidate=30' },
  'GET /public/flags': { h: pub.flags, auth: 'none', cache: 'public, max-age=10, s-maxage=20' },
  'POST /public/leaders': { h: pub.leaders, auth: 'none' },
  'POST /me': { h: meH.me, auth: 'user' },
  'POST /me/checkin': { h: meH.checkin, auth: 'user' },
  'POST /member/reconcile': { h: members.reconcile, auth: 'user' },
  'POST /member/self-register': { h: members.selfRegister, auth: 'user' },
  'POST /auth/claim': { h: adminH.claim, auth: 'user' },
  'POST /admin/members/register-batch': { h: members.registerBatch, auth: 'user', strict: true },
  'POST /admin/members/list': { h: members.listMembers, auth: 'user', strict: true },
  'POST /admin/members/update': { h: members.updateMember, auth: 'user', strict: true },
  'POST /admin/members/export': { h: members.exportMembers, auth: 'user', strict: true },
  'POST /admin/admins/add': { h: adminH.addAdmin, auth: 'user', strict: true },
  'POST /admin/admins/list': { h: adminH.listAdmins, auth: 'user', strict: true },
  'POST /admin/admins/status': { h: adminH.setAdminStatus, auth: 'user', strict: true },
  'POST /admin/geo/add-village': { h: adminH.addVillage, auth: 'user', strict: true },
  'POST /root/flags/set': { h: rootH.setFlags, auth: 'user', strict: true },
  'POST /root/flags/get': { h: rootH.getFlagsFull, auth: 'user', strict: true },
  'POST /root/batch/quarantine': { h: members.quarantineBatch, auth: 'user', strict: true },
  'POST /root/logs/errors': { h: rootH.listErrors, auth: 'user', strict: true },
  'POST /root/logs/audit': { h: rootH.listAudit, auth: 'user', strict: true },
  'POST /log/error': { h: clientError, auth: 'optional' }
};
// Reserved for later phases (see CONTRACT.md section 11): aspirants, editor, polls, primaries results.
const LATER = [/^\/aspirants/, /^\/editor/, /^\/polls/, /^\/results/, /^\/stations/];

async function clientError(ctx, body) {
  await enforce(`cerr:${ctx.ip}`, 20, 60);
  await logError({ ...ctx, ref: String(body.ref || ctx.ref).slice(0, 20), route: String(body.route || '').slice(0, 80) }, { status: 0, code: 'CLIENT', message: String(body.message || '').slice(0, 300) }, { ua: String(body.ua || '').slice(0, 120), ver: body.ver || null });
  return { ok: true };
}

function send(res, status, body, cache) {
  res.set({ 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cache || 'no-store' });
  res.status(status).send(JSON.stringify(body));
}

async function handle(req, res) {
  const ref = crypto.randomBytes(4).toString('hex').toUpperCase();
  const path = req.path.replace(/^\/api/, '').replace(/\/+$/, '') || '/';
  const key = `${req.method} ${path}`;
  const ctx = { ref, route: key, ip: req.headers['cf-connecting-ip'] || req.ip || '', user: null, flags: null };
  try {
    if (process.env.FUNCTIONS_EMULATOR !== 'true' && process.env.EDGE_REQUIRED === 'true') {
      const ek = secrets.EDGE_KEY.value();
      if (ek && req.headers['x-edge-key'] !== ek) throw new AppError(403, 'EDGE_ONLY', 'Direct access is not allowed');
    }
    if (req.method === 'OPTIONS') return res.status(204).end();
    const r = ROUTES[key];
    if (!r) { if (LATER.some(rx => rx.test(path))) throw E.notImpl(path); throw E.notFound('Unknown route'); }
    if (req.rawBody && req.rawBody.length > 300 * 1024) throw new AppError(413, 'TOO_LARGE', 'Payload too large');
    ctx.flags = await getFlags();
    ctx.user = await authenticate(req, { required: r.auth === 'user', strict: !!r.strict });
    if (r.auth === 'user') { guard(ctx.flags, { feature: null, mutating: false, role: ctx.user.role }); if (ctx.flags.kill.signIn && ctx.user.role !== 'root') throw E.off('Sign-in'); }
    const body = req.method === 'POST' ? (req.body && typeof req.body === 'object' ? req.body : {}) : {};
    const out = await r.h(ctx, body);
    return send(res, 200, out, r.cache);
  } catch (e) {
    const err = e instanceof AppError ? e : Object.assign(new AppError(500, 'INTERNAL', 'Something went wrong'), { stack: e.stack, cause: e });
    if (!(e instanceof AppError) || e.status >= 500) { console.error(ref, key, e); await logError(ctx, e instanceof AppError ? e : Object.assign(e, { status: 500 })); }
    return send(res, err.status, { error: { code: err.code, message: err.status === 500 ? 'Something went wrong' : err.message, ref } });
  }
}
module.exports = { handle, ROUTES };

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
const { logLine } = require('./lib/trace');
const { clientIp, edgeOk } = require('./lib/clientip');
const members = require('./handlers/members');
const adminH = require('./handlers/admin');
const rootH = require('./handlers/root');
const pub = require('./handlers/public');
const meH = require('./handlers/me');
const asp = require('./handlers/aspirants');
const vox = require('./handlers/voices');
const polls = require('./handlers/polls');
const viral = require('./handlers/viral');
const res = require('./handlers/results');
const resA = require('./handlers/resultsAdmin');
const demoH = require('./handlers/demo');
const scr = require('./handlers/screen');
const setupH = require('./handlers/setup');

// auth: 'none' | 'user' (any signed-in) ; roles are enforced inside handlers; strict = check token revocation
const ROUTES = {
  'GET /public/stats': { h: pub.stats, auth: 'none', cache: 'public, max-age=5, s-maxage=15, stale-while-revalidate=30' },
  'GET /public/flags': { h: pub.flags, auth: 'none', cache: 'public, max-age=10, s-maxage=20' },
  'POST /public/leaders': { h: pub.leaders, auth: 'none' },
  'GET /public/aspirants': { h: asp.publicList, auth: 'none', cache: 'public, max-age=30, s-maxage=60' },
  'GET /public/aspirant': { h: asp.publicOne, auth: 'none', cache: 'public, max-age=30, s-maxage=60' },
  'GET /public/aspirant-photo': { h: asp.publicPhoto, auth: 'none', cache: 'public, max-age=3600, s-maxage=3600' },
  'GET /public/updates': { h: asp.publicUpdates, auth: 'none', cache: 'public, max-age=30, s-maxage=60' },
  'GET /public/polls': { h: polls.publicList, auth: 'none', cache: 'public, max-age=20, s-maxage=30, stale-while-revalidate=60' },
  'GET /public/poll': { h: viral.pollOne, auth: 'none', cache: 'public, max-age=15, s-maxage=20, stale-while-revalidate=60' },
  'GET /public/poll-image': { h: viral.pollImage, auth: 'none' },
  'POST /public/track': { h: viral.track, auth: 'optional' },
  'POST /polls/one': { h: viral.one, auth: 'user' },
  'POST /admin/polls/image': { h: viral.image, auth: 'user', strict: true, max: 330 * 1024 },
  'POST /root/polls/growth': { h: viral.growth, auth: 'user', strict: true },
  'POST /polls/list': { h: polls.list, auth: 'user' },
  'POST /polls/vote': { h: polls.vote, auth: 'user' },
  'POST /polls/results': { h: polls.results, auth: 'user' },
  'POST /admin/polls/board': { h: polls.board, auth: 'user', strict: true },
  'POST /admin/polls/detail': { h: polls.detail, auth: 'user', strict: true },
  'POST /admin/polls/save': { h: polls.save, auth: 'user', strict: true },
  'POST /admin/polls/status': { h: polls.status, auth: 'user', strict: true },
  'POST /admin/polls/delete': { h: polls.remove, auth: 'user', strict: true },
  'POST /root/polls/recount': { h: polls.recount, auth: 'user', strict: true },
  'POST /voices/send': { h: vox.send, auth: 'user' },
  'POST /voices/mine': { h: vox.mine, auth: 'user' },
  'POST /events/rsvp': { h: vox.rsvp, auth: 'user' },
  'POST /admin/aspirants/posts': { h: vox.postList, auth: 'user', strict: true },
  'POST /admin/aspirants/post-add': { h: vox.postAdd, auth: 'user', strict: true },
  'POST /admin/aspirants/post-remove': { h: vox.postRemove, auth: 'user', strict: true },
  'POST /admin/voices/list': { h: vox.inbox, auth: 'user', strict: true },
  'POST /admin/voices/act': { h: vox.act, auth: 'user', strict: true },
  'POST /admin/aspirants/list': { h: asp.list, auth: 'user', strict: true },
  'POST /admin/aspirants/get': { h: asp.get, auth: 'user', strict: true },
  'POST /admin/aspirants/create': { h: asp.create, auth: 'user', strict: true },
  'POST /admin/aspirants/update': { h: asp.update, auth: 'user', strict: true },
  'POST /admin/aspirants/manifesto': { h: asp.manifesto, auth: 'user', strict: true },
  'POST /admin/aspirants/photo': { h: asp.photo, auth: 'user', strict: true },
  'POST /admin/aspirants/status': { h: asp.status, auth: 'user', strict: true },
  'POST /admin/aspirants/agents': { h: asp.agents, auth: 'user', strict: true },
  'POST /admin/aspirants/delete': { h: asp.remove, auth: 'user', strict: true },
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
  'POST /admin/admins/remove': { h: adminH.removeAdmin, auth: 'user', strict: true },
  'POST /admin/geo/add-village': { h: adminH.addVillage, auth: 'user', strict: true },
  'POST /root/flags/set': { h: rootH.setFlags, auth: 'user', strict: true },
  'POST /root/flags/get': { h: rootH.getFlagsFull, auth: 'user', strict: true },
  'POST /root/batch/quarantine': { h: members.quarantineBatch, auth: 'user', strict: true },
  'POST /root/logs/errors': { h: rootH.listErrors, auth: 'user', strict: true },
  'POST /root/logs/audit': { h: rootH.listAudit, auth: 'user', strict: true },
  // ---- Results streaming (phase 3). Agents/tally: strict token check. Public GETs are read-only, edge-cached, partner-key aware.
  'POST /results/home': { h: res.home, auth: 'user', strict: true },
  'POST /results/photo': { h: res.photo, auth: 'user', strict: true, max: 1000 * 1024 },
  'POST /results/claim': { h: res.claim, auth: 'user', strict: true },
  'POST /admin/results/claim': { h: resA.claimAdmin, auth: 'user', strict: true },
  'POST /root/results/limits': { h: resA.limits, auth: 'user', strict: true },
  'POST /results/stage': { h: res.stage, auth: 'user', strict: true },
  'POST /results/confirm': { h: res.confirm, auth: 'user', strict: true },
  'POST /admin/results/form': { h: res.form, auth: 'user', strict: true },
  'POST /admin/results/election': { h: resA.election, auth: 'user', strict: true },
  'POST /admin/results/setup': { h: setupH.setup, auth: 'user', strict: true },
  'POST /admin/results/roster': { h: resA.roster, auth: 'user', strict: true },
  'POST /admin/results/assign': { h: resA.assign, auth: 'user', strict: true },
  'POST /root/results/ctl': { h: resA.ctl, auth: 'user', strict: true },
  'POST /root/results/agent': { h: resA.agent, auth: 'user', strict: true },
  'POST /root/results/verify': { h: resA.verify, auth: 'user', strict: true },
  'POST /root/results/partner': { h: resA.partner, auth: 'user', strict: true },
  // ---- Demo / dry-run (root only) and one-session TV links. The TV poll has no account: the link is the credential.
  'POST /root/demo': { h: demoH.demo, auth: 'user', strict: true },
  'POST /root/screen': { h: scr.admin, auth: 'user', strict: true },
  'POST /screen/poll': { h: scr.poll, auth: 'none' },
  'GET /public/results/index': { h: res.pubIndex, auth: 'none', open: true },
  'GET /public/results/meta': { h: res.pubMeta, auth: 'none', open: true },
  'GET /public/results/head': { h: res.pubHead, auth: 'none', open: true },
  'GET /public/results/live': { h: res.pubLive, auth: 'none', open: true },
  'GET /public/results/stations': { h: res.pubStations, auth: 'none', open: true },
  'GET /public/results/ledger': { h: res.pubLedger, auth: 'none', open: true },
  'POST /log/error': { h: clientError, auth: 'optional' }
};
// Reserved for later phases (see CONTRACT.md section 11): editor extras, polls, primaries results.
const LATER = [/^\/editor/];

async function clientError(ctx, body) {
  await enforce(`cerr:${ctx.ip}`, 20, 60);
  await logError({ ...ctx, ref: String(body.ref || ctx.ref).slice(0, 20), route: String(body.route || '').slice(0, 80) }, { status: 0, code: 'CLIENT', message: String(body.message || '').slice(0, 300) }, { ua: String(body.ua || '').slice(0, 120), ver: String(body.ver || '').slice(0, 20) || null });
  return { ok: true };
}

const SHARE_RE = /^\/s\/([a-f0-9]{16})$/;
const SHARE_ROUTE = { h: viral.page, auth: 'none', cache: 'public, max-age=60, s-maxage=120, stale-while-revalidate=300' };
function sendHtml(res, html, cache) {
  res.set({ 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': cache || 'no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" });
  res.status(200).send(html);
}
function send(res, status, body, cache, ref, open) {
  res.set({ ...(open ? { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'X-Partner-Key', 'Access-Control-Expose-Headers': 'X-Ref', 'Vary': 'X-Partner-Key' } : {}), 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cache || 'no-store', ...(ref ? { 'X-Ref': ref } : {}) });
  res.status(status).send(JSON.stringify(body));
}

async function handle(req, res) {
  const ref = crypto.randomBytes(4).toString('hex').toUpperCase();
  const path = req.path.replace(/^\/api/, '').replace(/\/+$/, '') || '/';
  const key = `${req.method} ${path}`;
  const t0 = Date.now();
  const ctx = { ref, route: key, ip: '', edge: false, query: req.query || {}, user: null, flags: null, pk: String(req.headers['x-partner-key'] || '').slice(0, 80), cache: null };
  try {
    const sm = req.method === 'GET' || req.method === 'HEAD' ? SHARE_RE.exec(path) : null;   // the preview page is public and harmless: no edge key needed
    const ek = secrets.EDGE_KEY.value();
    ctx.edge = edgeOk(req, ek);            // true only when the request carries the Worker's secret
    ctx.ip = clientIp(req, ctx.edge);
    if (!sm && process.env.FUNCTIONS_EMULATOR !== 'true' && process.env.EDGE_REQUIRED === 'true' && ek && !ctx.edge) throw new AppError(403, 'EDGE_ONLY', 'Direct access is not allowed');
    if (req.method === 'OPTIONS') { res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'X-Partner-Key', 'Access-Control-Max-Age': '600' }); return res.status(204).end(); }
    const r = sm ? SHARE_ROUTE : ROUTES[key];
    if (sm) ctx.params = { pid: sm[1] };
    if (!r) { if (LATER.some(rx => rx.test(path))) throw E.notImpl(path); throw E.notFound('Unknown route'); }
    if (req.rawBody && req.rawBody.length > (r.max || 300 * 1024)) throw new AppError(413, 'TOO_LARGE', 'Payload too large');
    ctx.flags = await getFlags();
    ctx.user = await authenticate(req, { required: r.auth === 'user', strict: !!r.strict });
    if (r.auth === 'user') { guard(ctx.flags, { feature: null, mutating: false, role: ctx.user.role }); if (ctx.flags.kill.signIn && ctx.user.role !== 'root') throw E.off('Sign-in'); }
    const body = req.method === 'POST' ? (req.body && typeof req.body === 'object' ? req.body : {}) : {};
    const out = await r.h(ctx, body);
    // log state-changing calls (not the polled public reads or the client error beacon)
    if (req.method !== 'GET' && !key.startsWith('POST /public/') && !key.startsWith('POST /screen/') && key !== 'POST /log/error') logLine('INFO', `${key} 200 ${Date.now() - t0}ms ref=${ref}`, { ref, route: key, status: 200, ms: Date.now() - t0, uid: ctx.user ? ctx.user.uid : null, result: out && out.status });
    if (out && out.raw) { // binary (aspirant photo)
      res.set({ 'Content-Type': out.raw.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': ctx.cache || 'private, no-store', 'Content-Security-Policy': "default-src 'none'" });
      return res.status(200).send(out.raw.buf);
    }
    if (out && out.html) return sendHtml(res, out.html, ctx.cache || r.cache);
    return send(res, 200, out, ctx.cache || r.cache, ref, r.open);
  } catch (e) {
    const err = e instanceof AppError ? e : Object.assign(new AppError(500, 'INTERNAL', 'Something went wrong'), { stack: e.stack, cause: e });
    if (!(e instanceof AppError)) { console.error(ref, key, e); await logError(ctx, Object.assign(e, { status: 500 })); }   // expected refusals (4xx/501/503) never cost a Firestore write
    else if (key !== 'POST /log/error') logLine('WARNING', `${key} ${err.status} ${err.code} ref=${ref}`, { ref, route: key, status: err.status, code: err.code, msg: err.message, ms: Date.now() - t0, uid: ctx.user ? ctx.user.uid : null });  // 4xx used to leave no server log at all
    return send(res, err.status, { error: { code: err.code, message: err.status === 500 ? 'Something went wrong' : err.message, ref } }, null, ref, (ROUTES[key] || {}).open);
  }
}
module.exports = { handle, ROUTES };

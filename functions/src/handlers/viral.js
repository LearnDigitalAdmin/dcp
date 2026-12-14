'use strict';
/* Viral loop: share page with link-preview tags, poll image, single-poll reads, anonymous engagement beacon,
 * poll image upload (staff) and the growth dashboard (root). Counters live in lib/engage.js. */
const admin = require('firebase-admin');
const PL = require('../shared/poll');
const V = require('../shared/viral');
const A = require('../shared/aspirant');
const engage = require('../lib/engage');
const { audit } = require('../lib/audit');
const { guard } = require('../lib/flags');
const { E, AppError } = require('../lib/errors');
const { hit, enforce } = require('../lib/ratelimit');
const { requireRole } = require('../lib/auth');
const { logLine } = require('../lib/trace');
const X = require('./polls')._x;

const ORIGIN = () => (process.env.PUBLIC_ORIGIN || 'https://dcpyouth.co.ke').replace(/\/+$/, '');
const PARTY = 'Democracy for the Citizens Party';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const imgs = () => admin.firestore().collection('pollImages');
const off = ctx => { if (ctx.flags.kill.viral && !(ctx.user && ctx.user.role === 'root')) throw E.off('Poll sharing'); };

/* ---------- GET /s/<pid>: preview tags for WhatsApp, Facebook, X, Telegram; people are redirected by /js/go.js ---------- */
async function page(ctx) {
  const pid = ctx.params && ctx.params.pid, o = ORIGIN();
  let p = null;
  try { p = pid && PL.PID_RE.test(pid) && !ctx.flags.kill.polls && !ctx.flags.lockdown ? (await X.allPolls())[pid] : null; } catch (e) { p = null; }
  if (p && PL.phase(p, ctx.flags) !== 'open') p = null;           // drafts, paused and closed polls leak nothing: generic card
  const scope = (() => { try { return X.geoFor(ctx.flags).scopeName(); } catch (e) { return 'Kenya'; } })();
  const title = p ? p.title : `Skiza ${scope}: have your say`;
  const desc = p ? (p.desc || `Vote in 10 seconds and see how ${scope} is thinking. ${PARTY}.`) : `Opinion polls, news and rewards from ${PARTY}. Join the movement.`;
  const img = p && p.imgV ? `${o}/api/public/poll-image?pid=${pid}&v=${p.imgV}` : `${o}/assets/brand/og-default.jpg`;
  const url = p ? `${o}/s/${pid}` : o, dest = p ? `/#/p?id=${pid}` : '/';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${esc(url)}"><meta name="theme-color" content="#070b09">
<meta property="og:type" content="website"><meta property="og:site_name" content="Skiza ${esc(scope)} · DCP"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:locale" content="en_KE">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(img)}">
<noscript><meta http-equiv="refresh" content="0;url=${esc(dest)}"></noscript><script src="/js/go.js" defer></script></head>
<body style="font-family:system-ui,sans-serif;background:#070b09;color:#fff;text-align:center;padding:40px 16px"><h1 style="font-size:22px">${esc(title)}</h1><p>${esc(desc)}</p><p><a style="color:#3ddc84" href="${esc(dest)}">Open the poll →</a></p></body></html>`;
  return { html, status: 200 };
}

/* ---------- GET /public/poll-image: versioned, immutable, edge-cached ---------- */
const imgC = new Map();
async function pollImage(ctx) {
  const pid = X.checkPid(ctx.query.pid), v = +ctx.query.v || 0, p = (await X.allPolls())[pid];
  if (!p || !p.imgV || p.imgV !== v) throw E.notFound('No image');
  let im = imgC.get(`${pid}:${v}`);
  if (!im) {
    const s = await imgs().doc(pid).get();
    if (!s.exists || s.data().v !== v) throw E.notFound('No image');
    im = { type: s.data().type, buf: Buffer.from(s.data().data, 'base64') };
    if (imgC.size > 40) imgC.clear(); imgC.set(`${pid}:${v}`, im);
  }
  ctx.cache = 'public, max-age=86400, s-maxage=604800, immutable';
  return { raw: im };
}

/* ---------- one poll for the landing page ---------- */
async function pollOne(ctx) {
  if (ctx.flags.kill.polls || ctx.flags.lockdown) throw E.off('Opinion polls');
  const pid = X.checkPid(ctx.query.id), p = (await X.allPolls())[pid];
  if (!p || PL.phase(p, ctx.flags) !== 'open') throw E.notFound('This poll is not open');
  const geo = X.geoFor(ctx.flags), idx = await X.aspIndex();   // no counts before a vote: same hide-until-vote rule as the poll list
  if (p.aud === 'public') return { poll: X.view(p, geo, idx, 'open') };
  return { teaser: { ...X.teaser(p, geo), desc: p.desc || '' } };
}
/** Signed in: this poll plus what this person may do with it (never returns numbers without a ballot). */
async function one(ctx, body) {
  const { user } = ctx; X.off(ctx);
  if (user.role !== 'member') return { staff: true };
  const pid = X.checkPid(body.pid), p = (await X.allPolls())[pid];
  if (!p || !PL.VOTER_PHASES.includes(PL.phase(p, ctx.flags))) throw E.notFound('Poll not found');
  const j = await X.memberOf(user), geo = X.geoFor(ctx.flags), idx = await X.aspIndex();
  const out = { member: !!j, rc: j ? j.profile.rc || '' : '', pts: j ? j.profile.pts || 0 : 0 };
  if (p.aud === 'member' && !(j && X.eligible(p, j.member))) return { ...out, eligible: false, teaser: X.teaser(p, geo) };
  if (p.aud === 'public' && !user.email) return { ...out, eligible: false };
  const rec = (await X.ballotRef(p, user).once('value')).val();
  return { ...out, eligible: true, poll: X.view(p, geo, idx, PL.phase(p, ctx.flags)), mine: rec ? rec.o : null, canChangeAt: rec ? rec.t + PL.L.changeAfterMs : 0, res: rec ? await X.reveal(ctx, p) : null };
}

/* ---------- anonymous beacon: view | share. Cheap, deduplicated, rate limited, never trusted for points ---------- */
const seen = new Map();
async function track(ctx, body) {
  if (ctx.flags.kill.viral || ctx.flags.lockdown || ctx.flags.readOnly) return { ok: true };
  const pid = String(body.pid || ''), ev = body.ev === 'share' ? 'share' : body.ev === 'view' ? 'view' : '', dev = V.cleanDev(body.dev);
  if (!PL.PID_RE.test(pid) || !ev || !dev) throw E.badRequest('Bad event');
  const k = `${ev}:${pid}:${dev}`, now = Date.now(), last = seen.get(k) || 0;
  if (now - last < (ev === 'view' ? 1800000 : 2000)) return { ok: true };       // same device, same poll: counted once per 30 min / 2 s
  if (seen.size > 20000) seen.clear(); seen.set(k, now);
  if (!(await hit(`trk:${ctx.ip}`, 90, 60))) return { ok: true };                // over the cap: silently ignored, no error to chase
  const p = (await X.allPolls())[pid]; if (!p || p.status === 'draft') return { ok: true };
  const ch = V.cleanCh(body.ch), ref = V.cleanRef(body.ref);
  try {
    if (ev === 'view') await engage.view(pid, { dev, ch, ref });
    else {
      const m = ctx.user && ctx.user.role === 'member' ? await X.memberOf(ctx.user) : null;
      await engage.share(pid, { ch: ch || 'cp', uid: m ? ctx.user.uid : '', profile: m ? m.profile : null });
    }
  } catch (e) { logLine('WARNING', 'track failed', { msg: String(e.message).slice(0, 80) }); }
  return { ok: true };
}

/* ---------- staff: poll image (<=220 KB JPEG/PNG, validated by signature and size; the browser resizes to 1200x630) ---------- */
function dims(b, type) {
  if (type === 'image/png') return b.length > 24 ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
function parseImage(data) {
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+=*)$/.exec(String(data || ''));
  if (!m) throw E.badRequest('Image must be a JPG or PNG');
  const b = Buffer.from(m[2], 'base64');
  if (b.length > PL.L.imgBytes) throw E.badRequest('Image is too large (max 220 KB)');
  const sig = m[1] === 'image/png' ? b.length > 24 && b.readUInt32BE(0) === 0x89504e47 : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const d = sig && dims(b, m[1]);
  if (!d || d[0] < 400 || d[1] < 200 || d[0] > 2400 || d[1] > 2400) throw E.badRequest('Use a landscape image at least 600 x 315 pixels');
  return { type: m[1], data: b.toString('base64') };
}
async function image(ctx, body) {
  X.staff(ctx); guard(ctx.flags, { feature: 'polls', mutating: true, role: ctx.user.role });
  const pid = X.checkPid(body.pid), p = (await X.allPolls(true))[pid]; if (!p) throw E.notFound('Poll not found');
  if (p.aud === 'public' || p.status === 'paused') requireRole(ctx.user, ['root']);
  await enforce(`pollimg:${ctx.user.uid}`, 30, 3600);
  const im = body.data ? parseImage(body.data) : null, v = im ? Date.now() : 0;
  const saved = await X.writeIfVer(pid, body.ver, cur => ({ ...cur, imgV: v, ver: cur.ver + 1 }));   // null-safe version check
  if (im) await imgs().doc(pid).set({ ...im, v, by: ctx.user.uid }); else await imgs().doc(pid).delete().catch(() => { });
  X.invalidate(); await audit(ctx, im ? 'polls.image' : 'polls.imageRemove', pid, null);
  return { ok: true, ver: saved.ver, imgV: v };
}

/* ---------- root: growth dashboard ---------- */
async function growth(ctx) {
  requireRole(ctx.user, ['root']);
  const [s, all] = await Promise.all([engage.summary(true), X.allPolls()]);
  const rows = Object.entries(s.polls).filter(([pid]) => all[pid]).map(([pid, x]) => ({ pid, title: all[pid].title, aud: all[pid].aud, status: all[pid].status, t: x.t, ch: x.ch })).sort((a, b) => (b.t.v || 0) - (a.t.v || 0)).slice(0, 60);
  return { t: s.t, ch: s.ch, days: s.days, top: s.top, rows, channels: V.CHANNELS };
}
module.exports = { page, pollImage, pollOne, one, track, image, growth, parseImage };

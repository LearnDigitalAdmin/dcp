'use strict';
/* Public, cacheable reads. Cloudflare "Cache Everything" on /api/public/* means origin sees a few hits a minute
 * no matter how many people are watching. Never returns personal data. */
const admin = require('firebase-admin');
const { publicSubset } = require('../lib/flags');
const { E } = require('../lib/errors');

let statsCache = null, statsAt = 0;
const lbCache = new Map();

async function stats(ctx) {
  if (ctx.flags.kill.publicStats && !(ctx.user && ctx.user.role === 'root')) throw E.off('Public stats');
  if (statsCache && Date.now() - statsAt < 5000) return statsCache;
  const [s, l, f] = await Promise.all(['live/stats', 'live/leaders', 'live/feed'].map(p => admin.database().ref(p).once('value')));
  statsCache = { asOf: Date.now(), stats: s.val() || {}, leaders: l.val() || {}, feed: Object.values(f.val() || {}).sort((a, b) => b.t - a.t).slice(0, 15), flags: publicSubset(ctx.flags) };
  statsAt = Date.now();
  return statsCache;
}
const flags = async ctx => ({ flags: publicSubset(ctx.flags) });

/** Ward/village leaderboards computed lazily and cached 30s, so only requested scopes cost bandwidth. */
async function leaders(ctx, body) {
  const key = String(body.scope || 'all').replace(/[^0-9A-Za-z|_ -]/g, '').slice(0, 60);
  const path = key === 'sh' ? `lb/sh/${require('../lib/points').weekKey()}` : key === 'all' ? 'lb/m/all' : /^\d{4}$/.test(key) ? `lb/m/w/${key}` : `lb/m/v/${key}`;
  const hit = lbCache.get(path);
  if (hit && Date.now() - hit.t < 30000) return hit.v;
  const snap = await admin.database().ref(path).orderByValue().limitToLast(20).once('value');
  const rows = [];
  snap.forEach(c => { rows.push({ uid: c.key, pts: c.val() }); });
  rows.reverse();
  const out = await Promise.all(rows.map(async r => { const u = (await admin.database().ref(`users/${r.uid}`).once('value')).val() || {}; return { dn: u.dn || 'Member', w: u.w || '', pts: r.pts }; }));
  const v = { rows: out };
  lbCache.set(path, { t: Date.now(), v });
  return v;
}
module.exports = { stats, flags, leaders };

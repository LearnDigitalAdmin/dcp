/* LIVE backend adapter: Firebase Auth (Google) + the /api Functions + Realtime Database for live counters.
 * Same interface as adapters/local.js. NOTE: written to the contract in docs/CONTRACT.md; exercise it against the
 * Firebase emulators / a staging project before production (see README "Verification status"). */
(function () {
  const D = window.DCP, C = D.config;
  if (C.mode === 'demo') return;
  const SDK = 'https://www.gstatic.com/firebasejs/11.0.2/';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let fb = null;
  async function sdk() {
    if (fb) return fb;
    const [a, au, db] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-database.js')]);
    const app = a.initializeApp(C.firebase);
    fb = { au, db, auth: au.getAuth(app), rtdb: C.firebase.databaseURL ? db.getDatabase(app) : null };
    return fb;
  }
  const mkErr = (m, extra) => Object.assign(new Error(m), extra);

  async function api(path, body, o = {}) {
    const method = o.method || 'POST', headers = { 'content-type': 'application/json' }, tag = `${method} ${path}`, t0 = performance.now();
    if (o.auth !== false) {
      const f = await sdk(), u = f.auth.currentUser;
      if (!u) { D.warn('api', `${tag} blocked: no signed-in Firebase user`); throw mkErr('Sign in required', { status: 401, code: 'UNAUTHENTICATED' }); }
      headers.authorization = 'Bearer ' + await u.getIdToken();
    }
    if (method === 'POST') D.log('api', `-> ${tag}`, { fields: Object.keys(body || {}), turnstile: body && 'turnstile' in body ? (body.turnstile ? `token(len ${body.turnstile.length})` : 'EMPTY') : 'n/a' });
    for (let i = 0; ; i++) {
      try {
        const ac = new AbortController(), to = setTimeout(() => ac.abort(), o.timeout || 20000); let r;
        try { r = await fetch(C.apiBase + path, { method, headers, body: method === 'POST' ? JSON.stringify(body || {}) : undefined, signal: ac.signal }); } finally { clearTimeout(to); }
        const j = await r.json().catch(x => { D.warn('api', `${tag} reply (HTTP ${r.status}) was not JSON; Cloudflare or Hosting may have answered instead of the function`, x); return {}; });
        const ms = Math.round(performance.now() - t0), xref = r.headers.get('x-ref') || (j.error && j.error.ref) || '-';
        if (!r.ok) { D.warn('api', `<- ${tag} HTTP ${r.status} in ${ms}ms ref=${xref}`, { code: j.error && j.error.code, message: j.error && j.error.message }); throw mkErr((j.error && j.error.message) || 'Request failed', { status: r.status, code: j.error && j.error.code, ref: j.error && j.error.ref }); }
        if (method === 'POST') D.log('api', `<- ${tag} HTTP ${r.status} in ${ms}ms ref=${xref}`, j && j.status ? { status: j.status } : undefined);
        return j;
      } catch (e) {
        if (e.code === 'REAUTH_REQUIRED' && !o.reauthed) { D.toast('Confirm it is you: sign in again'); await B.signInGoogle(); return api(path, body, { ...o, reauthed: true }); }
        if (e.status) throw e;                               // server answered: do not blindly retry
        D.err('api', `${tag} attempt ${i + 1} failed before any server answer (offline, DNS, CSP, extension or Cloudflare block)`, e);
        if (i >= (o.retries == null ? 2 : o.retries)) throw mkErr('No connection', { code: 'NETWORK' });
        await sleep(600 * Math.pow(2, i) + Math.random() * 400);
      }
    }
  }
  function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.async = true; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }

  async function turnstileToken(why) {
    if (!C.turnstileSiteKey) { D.log('turnstile', 'skipped: no site key configured'); return ''; }
    const t0 = performance.now(), took = () => Math.round(performance.now() - t0) + 'ms';
    D.log('turnstile', `start (${why || '?'}), host=${location.hostname}. If DevTools jumps to Sources here, that is Cloudflare's anti-debug 'debugger' trap, not DCP code`);
    try { await loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'); }
    catch (e) { D.err('turnstile', 'api.js failed to load (adblock, CSP or network)', e); throw mkErr('Check failed', { code: 'CAPTCHA', detail: 'script' }); }
    if (!window.turnstile) { D.err('turnstile', 'api.js loaded but window.turnstile is missing'); throw mkErr('Check failed', { code: 'CAPTCHA', detail: 'no-global' }); }
    return new Promise((res, rej) => {
      const box = document.createElement('div'); document.body.appendChild(box);
      let wid = null, done = false, timer = null;
      // remove through the Turnstile API (not box.remove() alone), otherwise it later warns "Cannot find Widget"
      const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); try { if (wid != null) window.turnstile.remove(wid); } catch (x) { D.warn('turnstile', 'remove() failed', x); } box.remove(); fn(v); };
      const arm = ms => { clearTimeout(timer); timer = setTimeout(() => { D.err('turnstile', `no token after ${ms / 1000}s (widget id=${wid}); rejecting instead of hanging on "Saving…" forever`); finish(rej, mkErr('Check timed out', { code: 'CAPTCHA_TIMEOUT' })); }, ms); };
      arm(30000);
      try {
        wid = window.turnstile.render(box, {
          sitekey: C.turnstileSiteKey,
          callback: t => { D.log('turnstile', `token received after ${took()} (len ${t.length})`); finish(res, t); },
          'error-callback': code => { D.err('turnstile', `error-callback code=${code} after ${took()} (110xxx = bad site key / hostname not allowed in the widget settings; 300xxx/600xxx = challenge failed; 4xxxxx = browser/config)`); finish(rej, mkErr('Check failed (' + code + ')', { code: 'CAPTCHA', detail: String(code) })); },
          'expired-callback': () => D.warn('turnstile', 'token expired before use'),
          'timeout-callback': () => D.warn('turnstile', 'interactive challenge timed out'),
          'unsupported-callback': () => { D.err('turnstile', 'browser unsupported'); finish(rej, mkErr('Check failed', { code: 'CAPTCHA', detail: 'unsupported' })); },
          'before-interactive-callback': () => { D.warn('turnstile', 'showing a visible challenge: the person must tick it (timer extended to 120s)'); arm(120000); },
          'after-interactive-callback': () => { D.log('turnstile', 'visible challenge done'); arm(30000); }
        });
        D.log('turnstile', `widget rendered id=${wid}`);
      } catch (e) { D.err('turnstile', 'render() threw', e); finish(rej, e); }
    });
  }
  async function refreshSession(forceToken) {
    const f = await sdk(), u = f.auth.currentUser;
    if (!u) { D.log('session', 'no Firebase user'); D.store.del('sess'); D.state.session = null; D.bus.emit('session'); return null; }
    let t; try { t = await u.getIdTokenResult(!!forceToken); }
    catch (e) { const c = D.store.get('sess', null); if (c && c.uid === u.uid && Date.now() - c.ts < 30 * 864e5) { D.state.session = { role: c.role, uid: c.uid, email: c.email, name: c.name }; D.bus.emit('session'); return D.state.session; } throw e; } // offline + token expired: UI keeps the last verified role; the server still enforces every write
    // an ordinary member is remembered for 10 minutes so every page load does not cost a database read
    let known = false; try { const x = JSON.parse(sessionStorage.getItem('dcp.member') || 'null'); known = !!x && x.u === u.uid && Date.now() - x.t < 600000; } catch (e) { /* ignore */ }
    if (!t.claims.role && !known) { try { const c = await api('/auth/claim', {}); if (c.refresh) t = await u.getIdTokenResult(true); else sessionStorage.setItem('dcp.member', JSON.stringify({ u: u.uid, t: Date.now() })); } catch (e) { D.log('session', `/auth/claim gave no role (${e.code || e.message}); treating as plain member`); } }
    D.state.session = { role: t.claims.role || 'member', uid: u.uid, email: u.email, name: u.displayName || u.email };
    D.store.set('sess', Object.assign({ ts: Date.now() }, D.state.session));
    D.log('session', `signed in as role=${D.state.session.role}`);
    D.bus.emit('session'); return D.state.session;
  }
  const dayStr = k => `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6)}`;

  /** Turn the RTDB counter tree into the same snapshot shape the UI uses everywhere. */
  function shape(api_, f) {
    const s = api_.stats || {}, W = s.w || {}, today = D.todayISO(), yday = D.addDays(today, -1), wk = D.addDays(today, -6);
    const o = { asOf: api_.asOf, total: 0, today: 0, yesterday: 0, week: 0, linked: 0, youth: 0, pwd: 0, M: 0, F: 0, src: { admin: 0, import: 0, self: 0 }, daily: [], wards: [], villages: [], registrars: [], batches: [], target: (api_.flags || {}).target || 0, feed: [] };
    const dm = {}; for (let i = 13; i >= 0; i--) dm[D.addDays(today, -i)] = 0;
    const inR = d => (!f.from || d >= f.from) && (!f.to || d <= f.to);
    D.geo.wards().forEach(w => {
      const x = W[w.code] || {}, geoOk = (!f.constCode || w.constCode === f.constCode) && (!f.countyCode || w.countyCode === f.countyCode);
      const days = Object.entries(x.d || {}).map(([k, n]) => [dayStr(k), n]);
      const n = (f.from || f.to) ? days.filter(([d]) => inR(d)).reduce((a, [, n_]) => a + n_, 0) : (x.n || 0);
      if (geoOk) o.wards.push({ code: w.code, name: w.name, constCode: w.constCode, rv: w.rv2022, n, today: (x.d || {})[today.replace(/-/g, '')] || 0 });
      if (!geoOk || (f.ward && w.code !== f.ward)) return;
      o.total += f.village ? 0 : n; o.linked += x.linked || 0; o.youth += x.youth || 0; o.pwd += x.pwd || 0; o.M += x.M || 0; o.F += x.F || 0;
      ['admin', 'import', 'self'].forEach(k => { o.src[k] += (x.src || {})[k] || 0; });
      days.forEach(([d, n_]) => { if (d in dm) dm[d] += n_; if (d === today) o.today += n_; if (d === yday) o.yesterday += n_; if (d >= wk) o.week += n_; });
      Object.entries(s.v || {}).forEach(([k, v]) => { if (k.startsWith(w.code + '|')) o.villages.push({ key: k, w: w.name, v: k.split('|')[1], n: v.n || 0 }); });
    });
    if (f.village) { const v = (s.v || {})[f.ward + '|' + f.village]; o.total = v ? v.n || 0 : 0; }
    o.daily = Object.entries(dm).map(([d, n]) => ({ d, n }));
    o.wards.sort((a, b) => b.n / b.rv - a.n / a.rv); o.villages.sort((a, b) => b.n - a.n); o.villages = o.villages.slice(0, 12);
    o.rv = D.geo.totalRV({ ward: f.ward, constCode: f.constCode, countyCode: f.countyCode });
    o.feed = (api_.feed || []).map(x => ({ dn: x.dn, w: (D.geo.ward(x.w) || {}).name || '', t: x.t }));
    return o;
  }

  const B = {
    mode: 'live',
    async init() {
      D.initGeo();
      try { const f = await sdk(); f.au.onAuthStateChanged(f.auth, () => refreshSession().catch(() => { })); }
      catch (e) { const c = D.store.get('sess', null); if (c && Date.now() - c.ts < 30 * 864e5) D.state.session = { role: c.role, uid: c.uid, email: c.email, name: c.name }; } // SDK not reachable and not cached yet
      api('/public/flags', null, { method: 'GET', auth: false, retries: 0, timeout: 8000 }).then(j => { D.state.flags = j.flags; D.refresh && D.refresh(); }).catch(() => { });
    },
    session: () => D.state.session,
    async signInGoogle() {
      const f = await sdk(); await loadScript('https://accounts.google.com/gsi/client');
      return new Promise((res, rej) => {
        let got = false;
        window.google.accounts.id.initialize({ client_id: C.googleClientId, callback: async r => { got = true; try { sessionStorage.removeItem('dcp.member'); await f.au.signInWithCredential(f.auth, f.au.GoogleAuthProvider.credential(r.credential)); D.closeModal(); res(await refreshSession(true)); } catch (e) { rej(e); } } });
        const d = D.modal('<h3>Continue with Google</h3><div id="gbtn" class="mt"></div>');
        d.addEventListener('close', () => { if (!got) rej(mkErr('Sign-in cancelled', { code: 'CANCELLED' })); }, { once: true });
        window.google.accounts.id.renderButton(d.querySelector('#gbtn'), { theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill' });
      });
    },
    async demoRole() { /* not available live */ },
    async signOut() { D.store.del('sess'); sessionStorage.removeItem('dcp.member'); const f = await sdk(); await f.au.signOut(f.auth); },
    async flags() { return (await api('/public/flags', null, { method: 'GET', auth: false })).flags; },
    async stats(f) { return shape(await api('/public/stats', null, { method: 'GET', auth: false }), f || {}); },
    async leaders(f) {
      const scope = f.village ? `${f.ward}|${f.village}` : f.ward || 'all';
      const j = await api('/public/leaders', { scope }, { auth: false });
      const pub = await api('/public/stats', null, { method: 'GET', auth: false });
      return { members: j.rows.map(r => ({ dn: r.dn, w: (D.geo.ward(r.w) || {}).name || '', pts: r.pts })), mobilisers: ((pub.leaders || {}).mobilisers || []).map(r => ({ dn: r.dn, w: (D.geo.ward(r.w) || {}).name || '', n: r.n })) };
    },
    subscribe(cb) { // staff get an RTDB listener (throttled); everyone else refreshes from the edge-cached API once a minute
      let off = false, un = null, busy = false, pending = null;
      const fire = () => { if (!off && document.visibilityState !== 'hidden') cb(); };
      const soon = () => { if (!pending) pending = setTimeout(() => { pending = null; fire(); }, 10000); };
      const drop = () => { if (un) { un(); un = null; } };
      const attach = () => {
        if (!D.isAdmin()) return drop();
        if (un || busy || off) return;
        busy = true;
        sdk().then(f => { if (!off && f.rtdb) un = f.db.onValue(f.db.ref(f.rtdb, 'live/stats'), soon, () => drop()); }).catch(() => { }).then(() => { busy = false; });
      };
      const first = setTimeout(attach, 5000), t = setInterval(() => { attach(); fire(); }, 60000);
      return () => { off = true; clearTimeout(first); clearTimeout(pending); clearInterval(t); drop(); };
    },
    async reconcile(p) { return api('/member/reconcile', { ...p, ...(D.viral ? D.viral.joinSrc() : {}), turnstile: await turnstileToken('reconcile'), ref: sessionStorage.getItem('dcp.ref') || '' }); },
    async selfRegister(rec, ref) { return api('/member/self-register', { ...rec, ...(D.viral ? D.viral.joinSrc() : {}), ref, consent: true, turnstile: await turnstileToken('self-register') }); },
    async me() { const j = await api('/me', {}); return j.profile ? { ...j.profile, name: j.profile.dn, led: (j.ledger || []).map(l => ({ a: l.a, p: l.p, t: l.t, label: (window.DCPShared.points.ACTIONS[l.a] || {}).label || l.a })) } : null; },
    async checkin() { return api('/me/checkin', {}); },
    async registerBatch(items, meta) { return api('/admin/members/register-batch', { items, source: meta.source, batchId: meta.batchId, sheetNo: meta.sheetNo, defaults: meta.defaults }, { retries: 1 }); },
    async listMembers(f, cursor) { const j = await api('/admin/members/list', { filters: f, cursor }); return { rows: j.rows.map(r => ({ ...r, age: new Date().getFullYear() - r.yob })), next: j.next, total: null }; },
    async exportMembers(f) {
      const out = []; let after = null, hdr = null;
      for (;;) { const j = await api('/admin/members/export', { filters: { wardCode: f.ward }, after }); hdr = j.header; out.push(...j.rows); if (j.done) break; after = j.after; }
      return D.csv([hdr].concat(out));
    },
    async quarantine(batchId, undo) { let n = 0, more = true; while (more) { const j = await api('/root/batch/quarantine', { batchId, undo }); n += j.changed; more = j.remaining; } return { changed: n }; },
    async setFlags(patch) { const j = await api('/root/flags/set', { patch }); D.state.flags = j.flags; return j.flags; },
    async setScope(level) { await B.setFlags({ scope: level === 'county' ? { level: 'county', code: '032' } : { level: 'constituency', code: '168' } }); location.reload(); },
    async listAdmins() { return (await api('/admin/admins/list', {})).rows; },
    async addAdmin(email, role, extra) { await api('/admin/admins/add', { email, role, ...(extra || {}) }); return B.listAdmins(); },
    async removeAdmin(email) { await api('/admin/admins/remove', { email }); return B.listAdmins(); },
    async aspirants() { return (await api('/public/aspirants', null, { method: 'GET', auth: false })).rows; },
    async aspirant(id) { return (await api('/public/aspirant?id=' + encodeURIComponent(id), null, { method: 'GET', auth: false })).aspirant; },
    photoUrl: x => (x.photoV ? `${C.apiBase}/public/aspirant-photo?id=${x.aid}&v=${x.photoV}` : ''),
    async adminAspirants() { return api('/admin/aspirants/list', {}); },
    async adminAspirant(aid) { return api('/admin/aspirants/get', { aid }); },
    async createAspirant(p) { return api('/admin/aspirants/create', p, { retries: 0 }); },
    async updateAspirant(p) { return api('/admin/aspirants/update', p, { retries: 0 }); },
    async saveManifesto(aid, ver, items) { return api('/admin/aspirants/manifesto', { aid, ver, items }, { retries: 0 }); },
    async setAspirantPhoto(aid, ver, data) { return api('/admin/aspirants/photo', { aid, ver, data }, { retries: 0 }); },
    async setAspirantStatus(aid, status) { return api('/admin/aspirants/status', { aid, status }); },
    async aspirantAgent(aid, email, action) { return api('/admin/aspirants/agents', { aid, email, action }); },
    async deleteAspirant(aid, confirm) { return api('/admin/aspirants/delete', { aid, confirm }, { retries: 0 }); },
    async updates() { return (await api('/public/updates', null, { method: 'GET', auth: false })).rows; },
    async rsvp(aid, id) { return api('/events/rsvp', { aid, id }); },
    async sendVoice(aid, topic, text) { return api('/voices/send', { aid, topic, text }, { retries: 0 }); },
    async myVoices() { return (await api('/voices/mine', {})).rows; },
    async adminPosts(aid) { return api('/admin/aspirants/posts', { aid }); },
    async publishPost(aid, post) { return api('/admin/aspirants/post-add', { aid, post }, { retries: 0 }); },
    async removePost(aid, id) { return api('/admin/aspirants/post-remove', { aid, id }); },
    async voiceInbox(aid, f) { return api('/admin/voices/list', { aid, ...f }); },
    async voiceAct(aid, id, action, reply) { return api('/admin/voices/act', { aid, id, action, reply }, { retries: 0 }); },
    async pollsPublic() { return api('/public/polls', null, { method: 'GET', auth: false, retries: 1, timeout: 10000 }); },
    async pollsMine() { return api('/polls/list', {}, { retries: 1 }); },
    async pollVote(pid, opt, aud) { const v = D.viral ? D.viral.src() : {}; return api('/polls/vote', { pid, opt, ref: v.ref || '', ch: v.ch || '', ...(aud === 'public' ? { turnstile: await turnstileToken('poll-vote') } : {}) }, { retries: 0 }); },
    async pollOne(id) { return api('/public/poll?id=' + encodeURIComponent(id), null, { method: 'GET', auth: false, retries: 1, timeout: 10000 }); },
    async pollMineOne(pid) { return api('/polls/one', { pid }, { retries: 1 }); },
    async track(pid, ev, ch, ref, dev, signed) { return api('/public/track', { pid, ev, ch: ch || '', ref: ref || '', dev }, { auth: !!signed, retries: 0, timeout: 6000 }); },
    async pollImage(pid, ver, data) { return api('/admin/polls/image', { pid, ver, data }, { retries: 0 }); },
    pollImageUrl: x => (x.imgV ? `${C.apiBase}/public/poll-image?pid=${x.pid}&v=${x.imgV}` : ''),
    async growth() { return api('/root/polls/growth', {}); },
    async sharers() { return (await api('/public/leaders', { scope: 'sh' }, { auth: false })).rows; },
    async pollBoard(screen) { return api('/admin/polls/board', { screen: !!screen }); },
    async pollDetail(pid) { return api('/admin/polls/detail', { pid }); },
    async pollSave(p) { return api('/admin/polls/save', p, { retries: 0 }); },
    async pollStatus(pid, status, ver) { return api('/admin/polls/status', { pid, status, ver }, { retries: 0 }); },
    async pollDelete(pid, confirm) { return api('/admin/polls/delete', { pid, confirm }, { retries: 0 }); },
    async pollRecount(pid) { return api('/root/polls/recount', { pid }, { retries: 0 }); },
    async setAdminStatus(email, status) { await api('/admin/admins/status', { email, status }); return B.listAdmins(); },
    async addVillage(wardCode, name) { await api('/admin/geo/add-village', { wardCode, name }); D.geo.addVillage(wardCode, name); },
    rapi: (p, b, o) => api(p, b, o),   // results module: raw API access (POST by default; {method:'GET', auth:false} for public)
    async watch(path, cb) { const f = await sdk(); if (!f.rtdb) return () => { }; return f.db.onValue(f.db.ref(f.rtdb, path), s => cb(s.val()), e => D.warn('rtdb', 'watch denied ' + path, e && e.code)); },
    async logs() { const [a, e] = await Promise.all([api('/root/logs/audit', {}), api('/root/logs/errors', {})]); return { audit: a.rows.map(r => ({ t: r.t, role: r.role, action: r.action, target: r.target })), errors: e.rows.map(r => ({ t: r.t, ref: r.ref, role: r.role, route: r.route, message: r.msg })) }; },
    logError(e) { try { fetch(C.apiBase + '/log/error', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...e, ua: navigator.userAgent, ver: C.version }), keepalive: true }); } catch (x) { /* ignore */ } },
    award() { }, hasMe: () => true, sim() { }
  };
  D.backend = B;
})();

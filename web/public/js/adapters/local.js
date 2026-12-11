/* DEMO backend: simulates the production API entirely on this device (no network, no real data).
 * It implements the same interface as adapters/firebase.js, so the UI code is identical in both modes. */
(function () {
  const D = window.DCP, S = window.DCPShared, V = S.validate, P = S.points;
  const lat = (ms = 140) => new Promise(r => setTimeout(r, ms + Math.random() * 120));
  const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const h53 = (s, seed = 7) => { let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); } h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909); h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909); return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16); };
  const err = (code, status, message) => Object.assign(new Error(message || code), { code, status });
  const SUR = 'KAMAU MWANGI NJOROGE KARIUKI MAINA GITHINJI WAWERU KIMANI MUTUA OTIENO OCHIENG ODHIAMBO KIPROTICH KOECH LEKISHON MUSYOKA WAFULA BARASA ABDI HASSAN KIRUI NDUNGU CHEGE'.split(' ');
  const GIV = 'JOHN MARY PETER JANE GRACE DAVID FAITH JOSEPH ESTHER SAMUEL LUCY JAMES ANN BRIAN MERCY KEVIN WANJIRU NJERI WAMBUI ACHIENG AKINYI CHEBET NASERIAN TABITHA PAUL SIMON NANCY IRENE'.split(' ');
  const REGS = ['Faith W.', 'Kevin O.', 'Naserian L.', 'Brian K.', 'Mercy A.', 'Peter M.'];
  const DEF_FLAGS = { lockdown: false, readOnly: false, kill: { selfRegister: false, adminRegister: false, import: false, signIn: false, referrals: false, points: false, publicStats: false, bigScreen: false, polls: false, voting: false, results: false, resultsPublic: false, uploads: false, export: false, aspirants: false, aspirantEdit: false, voices: false, updates: false }, isNomCampaign: false, nominationDate: '2027-05-08', electionDate: '2027-08-10', target: 20000, requirePhoneLast4: false, liveBoost: false };

  let M = [], idx = new Map(), added = [], users = [], me = null, simT = null, flagsC = null;
  const geo = () => D.geo;
  const flags = () => flagsC || (flagsC = Object.assign({}, DEF_FLAGS, D.store.get('flags', {}), { kill: Object.assign({}, DEF_FLAGS.kill, (D.store.get('flags', {}) || {}).kill) }));
  const saveFlags = () => D.store.set('flags', flagsC);
  const audit = (action, target) => { const a = D.store.get('audit', []); a.unshift({ t: Date.now(), role: D.role(), action, target: target || '' }); D.store.set('audit', a.slice(0, 80)); };

  function genBase() {
    const R = mulberry(20261209), wards = D.geo.wards(), tot = wards.reduce((a, w) => a + w.rv2022, 0), today = D.todayISO(), used = new Set(), out = [];
    const pick = a => a[Math.floor(R() * a.length)];
    const N = Math.round(Math.min(3400, 22 * wards.reduce((a, w) => a + w.rv2022, 0) / 1000 / 5.2 * 1)) ;
    for (let i = 0; i < Math.max(900, N); i++) {
      let r = R() * tot, w = wards[0]; for (const x of wards) { if ((r -= x.rv2022) <= 0) { w = x; break; } }
      const daysAgo = Math.floor(45 * Math.pow(R(), 1.8)), regDate = D.addDays(today, -daysAgo), q = R();
      const source = q < 0.5 ? 'admin' : q < 0.78 ? 'import' : 'self', sex = R() < 0.46 ? 'M' : 'F', age = 18 + Math.floor(Math.pow(R(), 1.5) * 52);
      let idNo; do { idNo = String(R() < 0.8 ? 20000000 + Math.floor(R() * 19000000) : 1000000 + Math.floor(R() * 8000000)); } while (used.has(idNo)); used.add(idNo);
      const dob = D.addDays(today, -(age * 365 + Math.floor(R() * 360)));
      const m = { id: h53(idNo), idNo, surname: pick(SUR), otherNames: pick(GIV) + (R() < .6 ? ' ' + pick(GIV) : ''), dob, sex, phone: '+2547' + String(Math.floor(R() * 1e8)).padStart(8, '0'), pwd: R() < 0.04, wardCode: w.code, village: w.villages.length && R() < .8 ? pick(w.villages) : '', regDate, source, registrar: source === 'self' ? '' : pick(REGS), batchId: source === 'import' ? 'IMP-' + regDate.slice(5) + '-' + w.code.slice(-1) : null, status: 'active', uid: source === 'self' ? 'u' + i : null, createdAt: new Date(regDate + 'T' + String(8 + Math.floor(R() * 10)).padStart(2, '0') + ':' + String(Math.floor(R() * 60)).padStart(2, '0') + ':00').getTime() };
      if (m.uid) { users.push({ uid: m.uid, dn: m.otherNames.split(' ')[0][0] + m.otherNames.split(' ')[0].slice(1).toLowerCase() + ' ' + m.surname[0] + '.', w: m.wardCode, v: m.village, pts: Math.floor(40 + Math.pow(R(), 4) * 3600), refs: Math.floor(Math.pow(R(), 5) * 45) }); }
      out.push(m);
    }
    const mk = (idNo, sur, giv, dob, sex, w, v) => ({ id: h53(idNo), idNo, surname: sur, otherNames: giv, dob, sex, phone: '+254712000111', pwd: false, wardCode: w, village: v, regDate: D.addDays(today, -9), source: 'admin', registrar: 'Faith W.', batchId: null, status: 'active', uid: null, createdAt: Date.now() - 9 * 864e5 });
    out.push(mk('30000001', 'WANJIRU', 'MARY NJERI', '1992-03-15', 'F', '0837', 'Mirera'), mk('30000002', 'OTIENO', 'JOHN', '1988-11-02', 'M', '0843', 'Sokoni'));
    return out;
  }
  function reindex() { idx = new Map(M.map(m => [m.idNo, m])); }
  function init() {
    D.initGeo(); users = []; M = genBase().concat(D.store.get('added', [])); added = D.store.get('added', []); reindex();
    users.sort((a, b) => b.pts - a.pts);
    const s = D.store.get('session', null); if (s) D.state.session = s;
    me = s && s.role === 'member' ? D.store.get('me:' + s.email, null) : null;
    D.state.flags = flags();
  }
  const wardName = c => (geo().ward(c) || {}).name || c;
  const dn = m => m.otherNames.split(' ')[0][0] + m.otherNames.split(' ')[0].slice(1).toLowerCase() + ' ' + m.surname[0] + '.';
  const persist = () => D.store.set('added', added.slice(-4000));

  function match(m, f, skip) {
    if (m.status !== 'active') return false;
    const w = geo().ward(m.wardCode); if (!w) return false;
    if (!(skip && skip.geo)) {
      if (f.ward && m.wardCode !== f.ward) return false; if (f.village && m.village !== f.village) return false;
      if (f.constCode && w.constCode !== f.constCode) return false; if (f.countyCode && w.countyCode !== f.countyCode) return false;
    } else { if (f.constCode && w.constCode !== f.constCode) return false; if (f.countyCode && w.countyCode !== f.countyCode) return false; }
    if (f.from && m.regDate < f.from) return false; if (f.to && m.regDate > f.to) return false;
    return true;
  }

  const AS = S.aspirant;
  const LIVE_NEEDS = 'A public profile needs a photo and at least one manifesto point. Replace it, or ask HQ to deactivate first.';
  const DEF_ADMINS = [{ email: 'amina.special@example.org', role: 'special', status: 'active', claimed: true }, { email: 'wanjiru.agent@example.org', role: 'agent', status: 'active', claimed: false }, { email: 'candidate@example.org', name: 'Demo aspirant agent', role: 'candidate', status: 'active', claimed: true, aid: null }];
  const admins = () => D.store.get('admins', DEF_ADMINS.map(a => ({ ...a })));
  const saveAdmins = l => D.store.set('admins', l);
  const asps = () => D.store.get('aspirants', {});
  const saveAsps = o => D.store.set('aspirants', o);
  const pubOpen = () => { const f = flags(); if (f.kill.aspirants || f.lockdown) throw err('FEATURE_OFF', 503, 'Aspirant pages are paused by HQ'); };
  const posts = () => D.store.get('posts', {}), voices = () => D.store.get('voices', []), rsvps = () => D.store.get('rsvps', {});
  const uidNew = () => Math.random().toString(16).slice(2, 12).padEnd(10, '0') + Date.now().toString(16).slice(-10).padStart(10, '0');
  const open = k => { const f = flags(); if (D.role() !== 'root' && (f.lockdown || f.readOnly || f.kill[k])) throw err('FEATURE_OFF', 503, 'This is paused by HQ'); };
  const joined = () => { if (D.role() !== 'member' && D.state.session) throw err('FORBIDDEN', 403, 'Only joined members can do this, not staff accounts'); if (!me) throw err('JOIN_FIRST', 403, 'Join the movement first: only members can do this'); };
  function actor() {
    const role = D.role(); if (!['root', 'special', 'candidate'].includes(role)) throw err('FORBIDDEN', 403, 'Not allowed');
    if (role !== 'candidate') return { role };
    const email = D.state.session.email, x = admins().find(a => a.email === email);
    if (!x || x.status !== 'active' || x.role !== 'candidate') throw err('FORBIDDEN', 403, 'Your agent access is not active');
    return { role, email, aid: x.aid || null };
  }
  function writable(act) { const f = flags(); if (act.role !== 'root' && (f.lockdown || f.readOnly || (act.role === 'candidate' && f.kill.aspirantEdit))) throw err('FEATURE_OFF', 503, 'Editing is paused by HQ'); }
  function openAsp(aid, action) {
    const act = actor(), a = asps()[aid]; if (!a) throw err('NOT_FOUND', 404, 'Aspirant not found');
    act.isEditor = act.role === 'candidate' && a.editor === act.email;
    if (!AS.can(act, action, aid)) throw err('FORBIDDEN', 403, action === 'edit' && act.aid === aid ? 'Only the editing agent can change this profile' : 'Not allowed');
    return { a, act };
  }
  function change(aid, ver, patch, what) {
    const all = asps(), a = all[aid]; if (ver != null && a.ver !== +ver) throw err('STALE', 409, 'Someone else changed this profile. Reload it and apply your change again.');
    Object.assign(a, patch, { ver: a.ver + 1, updatedMs: Date.now() }); saveAsps(all); audit(what, aid.slice(0, 8)); return a.ver;
  }
  const agentsOf = (aid, editor) => admins().filter(x => x.aid === aid).map(x => ({ email: x.email, name: x.name || '', status: x.status, claimed: !!x.claimed, editor: x.email === editor }));

  const B = {
    mode: 'demo',
    async init() { init(); },
    session: () => D.state.session,
    /* ---- auth ---- */
    signInGoogle() {
      return new Promise(res => {
        const d = D.modal(`<h3>Choose an account</h3><p class="mut">Demo only: no real Google sign-in happens here.</p>
          <label class="f">Your name</label><input id="gn" value="Demo Citizen"><label class="f">Email</label><input id="ge" value="demo.citizen@example.org">
          <button class="btn pri mt" style="width:100%" id="gok">Continue</button>`);
        d.querySelector('#gok').onclick = () => {
          const email = d.querySelector('#ge').value.trim().toLowerCase() || 'demo@example.org', name = d.querySelector('#gn').value.trim() || 'Demo Citizen';
          const s = { role: 'member', uid: 'g_' + h53(email), email, name }; D.state.session = s; D.store.set('session', s);
          me = D.store.get('me:' + email, null); D.closeModal(); D.bus.emit('session'); res(s);
        };
      });
    },
    async demoRole(role) {
      const names = { root: 'Root (you)', special: 'Amina (Special admin)', candidate: 'Candidate agent', agent: 'Party agent', member: null };
      if (role === 'visitor') return B.signOut();
      if (role === 'member') return B.signInGoogle();
      const s = { role, uid: 'a_' + role, email: role + '@example.org', name: names[role] }; D.state.session = s; D.store.set('session', s); me = null; D.bus.emit('session'); return s;
    },
    async signOut() { D.state.session = null; D.store.del('session'); me = null; D.bus.emit('session'); },
    /* ---- reads ---- */
    async flags() { return flags(); },
    async stats(f) {
      await lat(60); f = f || {}; const today = D.todayISO(), yday = D.addDays(today, -1), wk = D.addDays(today, -6);
      const o = { asOf: Date.now(), total: 0, today: 0, yesterday: 0, week: 0, linked: 0, youth: 0, pwd: 0, M: 0, F: 0, src: { admin: 0, import: 0, self: 0 }, daily: [], wards: [], villages: [], registrars: [], feed: [], batches: [], target: flags().target };
      const dm = {}, wm = {}, vm = {}, rm = {};
      for (let i = 13; i >= 0; i--) dm[D.addDays(today, -i)] = 0;
      geo().wards().forEach(w => { wm[w.code] = { code: w.code, name: w.name, constCode: w.constCode, rv: w.rv2022, n: 0, today: 0 }; });
      const bm = {};
      for (const m of M) {
        if (m.batchId) { const b = bm[m.batchId] = bm[m.batchId] || { id: m.batchId, n: 0, q: 0, ward: m.wardCode, date: m.regDate }; if (m.status === 'quarantined') b.q++; else b.n++; }
        if (match(m, f, { geo: true }) && wm[m.wardCode]) { wm[m.wardCode].n++; if (m.regDate === today) wm[m.wardCode].today++; }
        if (!match(m, f)) continue;
        const sf = { ...f, from: '', to: '' };
        o.total++; if (m.regDate === today) o.today++; if (m.regDate === yday) o.yesterday++; if (m.regDate >= wk) o.week++;
        if (m.uid) o.linked++; if (V.isYouth(m.dob)) o.youth++; if (m.pwd) o.pwd++; o[m.sex]++; o.src[m.source]++;
        if (m.regDate in dm && match(m, sf)) dm[m.regDate]++;
        if (m.village) { const k = m.wardCode + '|' + m.village; vm[k] = vm[k] || { key: k, w: wardName(m.wardCode), v: m.village, n: 0 }; vm[k].n++; }
        if (m.registrar) { const r = rm[m.registrar] = rm[m.registrar] || { name: m.registrar, n: 0, today: 0 }; r.n++; if (m.regDate === today) r.today++; }
      }
      o.daily = Object.entries(dm).map(([d, n]) => ({ d, n }));
      o.wards = Object.values(wm).sort((a, b) => b.n / b.rv - a.n / a.rv);
      o.villages = Object.values(vm).sort((a, b) => b.n - a.n).slice(0, 12);
      o.registrars = Object.values(rm).sort((a, b) => b.n - a.n);
      o.batches = Object.values(bm).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15);
      o.feed = M.filter(m => m.status === 'active').sort((a, b) => b.createdAt - a.createdAt).slice(0, 12).map(m => ({ dn: dn(m), w: wardName(m.wardCode), t: m.createdAt }));
      o.rv = geo().totalRV({ ward: f.ward, constCode: f.constCode, countyCode: f.countyCode });
      return o;
    },
    async leaders(f) {
      await lat(40); f = f || {};
      const all = users.concat(me && me.pts != null ? [{ uid: me.uid, dn: me.dn, w: me.w, v: me.v, pts: me.pts, refs: me.refs || 0, me: true }] : []);
      const sel = all.filter(u => (!f.ward || u.w === f.ward) && (!f.village || u.v === f.village));
      return { members: sel.slice().sort((a, b) => b.pts - a.pts).slice(0, 25).map(u => ({ dn: u.dn, w: wardName(u.w), pts: u.pts, me: !!u.me })), mobilisers: sel.filter(u => u.refs).sort((a, b) => b.refs - a.refs).slice(0, 15).map(u => ({ dn: u.dn, w: wardName(u.w), n: u.refs, me: !!u.me })) };
    },
    subscribe(cb) { const f = () => cb(); D.bus.on('data', f); return () => {}; },
    /* ---- member journeys ---- */
    async reconcile({ idNo, dob, last4 }) {
      await lat(); const fl = flags(); if (fl.kill.selfRegister || fl.lockdown) throw err('FEATURE_OFF', 503, 'Registration is paused by HQ');
      const id = V.normId(idNo).value, d = V.parseDob(dob); if (!/^\d{7,10}$/.test(id) || !d) throw err('BAD_REQUEST', 400, 'Check your ID number and date of birth');
      const m = idx.get(id);
      if (!m || m.status !== 'active' || !V.dobMatches(m.dob, d)) return { status: 'no_match' };
      if ((fl.requirePhoneLast4 || (m.dob.length === 4 && m.phone)) && m.phone.slice(-4) !== String(last4 || '')) return { status: 'no_match' };
      if (m.uid && m.uid !== D.state.session.uid) return { status: 'help' };
      m.uid = D.state.session.uid; m.linkedAt = Date.now();
      if (!added.find(a => a.id === m.id)) added.push(m); persist();
      me = mkProfile(m); award('signup'); award('profile_complete'); D.bus.emit('data');
      return { status: 'merged', profile: me };
    },
    async selfRegister(rec, ref) {
      await lat(); const fl = flags(); if (fl.kill.selfRegister || fl.lockdown) throw err('FEATURE_OFF', 503, 'Registration is paused by HQ');
      if (me) return { status: 'already', profile: me };
      const r = V.validateMember({ ...rec, regDate: null }, { geo: geo(), requirePhone: true });
      if (!r.ok) return { status: 'invalid', errors: r.errors };
      const v = r.value; if (idx.has(v.idNo)) return { status: 'help' };
      const m = { id: h53(v.idNo), ...v, registrar: '', batchId: null, status: 'active', source: 'self', uid: D.state.session.uid, createdAt: Date.now() };
      M.push(m); added.push(m); idx.set(m.idNo, m); persist();
      me = mkProfile(m); award('signup'); award('profile_complete');
      if (ref) { const ru = users.find(u => u.rc === String(ref).toUpperCase()); if (ru) { ru.pts += 50; ru.refs++; users.sort((a, b) => b.pts - a.pts); } }
      D.bus.emit('data'); return { status: 'ok', profile: me };
    },
    async me() { return me; },
    async checkin() {
      await lat(60); if (!me) throw err('BAD_REQUEST', 400, 'Join first');
      const day = Math.floor(Date.now() / 864e5); const c = me.ci || { d: 0, s: 0 };
      if (c.d === day) return { already: true, streak: c.s };
      me.ci = { d: day, s: c.d === day - 1 ? c.s + 1 : 1 }; award('daily_checkin'); if (me.ci.s % 7 === 0) award('streak7');
      save(); D.bus.emit('data'); return { already: false, streak: me.ci.s };
    },
    async simulateFriend() { // demo only: a friend joins through my link
      if (!me) return; const R = Math.random, pick = a => a[Math.floor(R() * a.length)], w = pick(geo().wards());
      let idNo; do { idNo = String(20000000 + Math.floor(R() * 19000000)); } while (idx.has(idNo));
      const m = { id: h53(idNo), idNo, surname: pick(SUR), otherNames: pick(GIV), dob: '1995-06-10', sex: R() < .5 ? 'M' : 'F', phone: '+254711000222', pwd: false, wardCode: w.code, village: pick(w.villages.concat([''])), regDate: D.todayISO(), source: 'self', registrar: '', batchId: null, status: 'active', uid: 'f' + Date.now(), createdAt: Date.now() };
      M.push(m); added.push(m); idx.set(idNo, m); persist();
      me.refs = (me.refs || 0) + 1; award('referral_join');
      const ms = P.MILESTONES.find(x => x[0] === me.refs); if (ms) { me.pts += ms[1]; (me.led = me.led || []).unshift({ a: 'referral_bonus', p: ms[1], t: Date.now(), label: `Invite milestone: ${ms[0]} friends` }); }
      save(); D.bus.emit('data'); return dn(m);
    },
    /* ---- admin ---- */
    async registerBatch(items, meta) {
      await lat(200); if (!D.net.online()) throw Object.assign(new Error('offline'), { code: 'NETWORK' });
      const role = D.role(), fl = flags(); if (!['root', 'special'].includes(role)) throw err('FORBIDDEN', 403, 'Not allowed');
      const killed = meta.source === 'import' ? fl.kill.import : fl.kill.adminRegister;
      if (role !== 'root' && (fl.lockdown || fl.readOnly || killed)) throw err('FEATURE_OFF', 503, 'Registration is paused by HQ');
      const results = []; let ok = 0; const reg = D.state.session.name.replace(/ \(.*/, '');
      for (const it of items) {
        const r = V.validateMember(it, { geo: geo(), defaults: meta.defaults || {} });
        if (!r.ok) { results.push({ cid: it.cid, status: 'invalid', errors: r.errors }); continue; }
        const ex = idx.get(r.value.idNo);
        if (ex) { results.push(ex.cid && ex.cid === it.cid ? { cid: it.cid, status: 'ok', replayed: true } : { cid: it.cid, status: 'duplicate', existing: { name: dn(ex), wardCode: ex.wardCode, regDate: ex.regDate, source: ex.source, status: ex.status, linked: !!ex.uid } }); continue; }
        const m = { id: h53(r.value.idNo), cid: it.cid, ...r.value, source: meta.source || 'admin', registrar: reg, batchId: meta.batchId || null, sheetNo: it.sheetNo || meta.sheetNo || null, rowNo: it.rowNo || null, status: 'active', uid: null, createdAt: Date.now() };
        M.push(m); added.push(m); idx.set(m.idNo, m); ok++; results.push({ cid: it.cid, status: 'ok', warnings: r.warnings });
      }
      persist(); if (ok) { audit('members.registerBatch', meta.batchId || ('sheet ' + (meta.sheetNo || ''))); D.bus.emit('data'); }
      return { results, summary: { ok } };
    },
    async listMembers(f, cursor) {
      await lat(80); if (!['root', 'special'].includes(D.role())) throw err('FORBIDDEN', 403);
      const st = f.status === 'quarantined' ? 'quarantined' : 'active';
      const q = (f.q || '').toLowerCase();
      let l = M.filter(m => m.status === st && (!f.ward || m.wardCode === f.ward) && (!f.village || m.village === f.village) && (!f.constCode || (geo().ward(m.wardCode) || {}).constCode === f.constCode) && (!f.sex || m.sex === f.sex) && (!f.pwd || m.pwd) && (!f.youth || V.isYouth(m.dob)) && (!f.source || m.source === f.source) && (!f.unlinked || !m.uid) && (!f.batchId || m.batchId === f.batchId) && (!f.from || m.regDate >= f.from) && (!f.to || m.regDate <= f.to) && (!q || m.surname.toLowerCase().startsWith(q) || m.otherNames.toLowerCase().startsWith(q)));
      l.sort((a, b) => b.regDate.localeCompare(a.regDate) || b.createdAt - a.createdAt);
      const start = cursor || 0, page = l.slice(start, start + 25);
      return { total: l.length, next: start + 25 < l.length ? start + 25 : null, rows: page.map(m => ({ mid: m.id, idMask: '*****' + m.idNo.slice(-3), phoneMask: m.phone ? m.phone.slice(0, 6) + '•••' + m.phone.slice(-3) : '', surname: m.surname, otherNames: m.otherNames, sex: m.sex, age: V.ageOn(m.dob), pwd: m.pwd, wardCode: m.wardCode, village: m.village, regDate: m.regDate, source: m.source, registrar: m.registrar, linked: !!m.uid })) };
    },
    async exportMembers(f) {
      await lat(300); if (!D.can('export')) throw err('FORBIDDEN', 403, 'Only root can export');
      audit('members.export', 'demo');
      const l = M.filter(m => m.status === 'active' && (!f.ward || m.wardCode === f.ward));
      return D.csv([['ID NO', 'SURNAME', 'OTHERNAMES', 'DOB', 'SEX', 'REGDATE', 'COUNTY', 'CONSTITUENCY', 'WARD', 'VILLAGE', 'MOBILENO', 'PWD', 'SOURCE']].concat(l.map(m => { const w = geo().ward(m.wardCode); return [m.idNo, m.surname, m.otherNames, m.dob, m.sex, m.regDate, geo().county(w.countyCode).name, geo().constituency(w.constCode).name, w.name, m.village, m.phone, m.pwd ? 'Y' : 'N', m.source]; })));
    },
    async quarantine(batchId, undo) {
      await lat(200); if (!D.can('quarantine')) throw err('FORBIDDEN', 403);
      let n = 0; M.forEach(m => { if (m.batchId === batchId && m.status === (undo ? 'quarantined' : 'active')) { m.status = undo ? 'active' : 'quarantined'; n++; if (!added.includes(m)) added.push(m); } });
      persist(); audit(undo ? 'members.restoreBatch' : 'members.quarantineBatch', batchId); D.bus.emit('data'); return { changed: n };
    },
    async setFlags(patch) {
      await lat(80); if (!D.can('flags')) throw err('FORBIDDEN', 403);
      const f = flags(); Object.keys(patch).forEach(k => { if (k === 'kill') Object.assign(f.kill, patch.kill); else f[k] = patch[k]; });
      saveFlags(); audit('root.setFlags', Object.keys(patch).join(',') + (patch.kill ? ':' + Object.keys(patch.kill).join(',') : '')); D.state.flags = f; D.bus.emit('data'); return f;
    },
    async setScope(level) {
      D.store.set('scope', level === 'county' ? { level: 'county', code: '032' } : { level: 'constituency', code: '168' });
      audit('root.setScope', level); location.reload();
    },
    async listAdmins() { return admins().filter(a => D.role() === 'root' || a.role === 'candidate' || a.role === 'agent'); },
    async addAdmin(email, role, extra) {
      const rolesBy = { root: ['special', 'candidate', 'agent'], special: ['candidate', 'agent'] }[D.role()] || [];
      if (!rolesBy.includes(role)) throw err('FORBIDDEN', 403, `You cannot add ${role}`);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw err('BAD_REQUEST', 400, 'Valid email required');
      email = email.toLowerCase();
      const l = admins(); if (l.find(a => a.email === email)) throw err('CONFLICT', 409, 'This email already has a role');
      l.unshift({ email, name: (extra && extra.name) || '', role, status: 'active', claimed: false, aid: null }); saveAdmins(l);
      if (role === 'candidate' && extra && extra.aid) await B.aspirantAgent(extra.aid, email, 'attach');
      audit('admins.add', role); return B.listAdmins();
    },
    async setAdminStatus(email, status) { const l = admins(); const a = l.find(x => x.email === email); if (a) a.status = status; saveAdmins(l); audit('admins.status', status); return B.listAdmins(); },
    async removeAdmin(email) {
      if (D.role() !== 'root') throw err('FORBIDDEN', 403, 'Only root can remove');
      const a = admins().find(x => x.email === email); if (a && a.aid) await B.aspirantAgent(a.aid, email, 'detach');
      saveAdmins(admins().filter(x => x.email !== email)); audit('admins.remove', a && a.role); return B.listAdmins();
    },
    /* ---- aspirants (same rules as the server, from shared/aspirant.js) ---- */
    async aspirants() { await lat(40); pubOpen(); return Object.entries(asps()).filter(([, a]) => a.status === 'active').map(([id, a]) => AS.card(id, a)).sort((x, y) => x.name.localeCompare(y.name)); },
    async aspirant(id) { await lat(40); pubOpen(); const a = asps()[id]; if (!a || a.status !== 'active') throw err('NOT_FOUND', 404, 'Profile not available'); const off = flags().kill.updates;
      const going = {}; Object.entries(rsvps()).forEach(([k, l]) => { going[k] = l.length; });
      return { ...AS.publicProfile(id, a, new Date().getFullYear()), posts: off ? [] : AS.visiblePosts(posts()[id], AS.today()), going: off ? {} : going }; },
    photoUrl: x => (x.photoV && (asps()[x.aid] || {}).photo) || '',
    async adminAspirants() {
      await lat(40); const act = actor(), all = asps();
      const rows = Object.entries(all).filter(([id]) => act.role !== 'candidate' || id === act.aid).map(([id, a]) => ({ ...AS.card(id, a), status: a.status, ver: a.ver, hasEditor: !!a.editor }));
      return { rows, mine: act.aid || null };
    },
    async adminAspirant(aid) {
      await lat(40); const { a, act } = openAsp(aid, 'view');
      return { aspirant: { ...AS.publicProfile(aid, a, new Date().getFullYear()), status: a.status, ver: a.ver, wardCode: a.wardCode, memberName: a.name, photo: a.photo || '' }, agents: agentsOf(aid, a.editor), perms: { post: AS.can(act, 'post', aid), edit: AS.can(act, 'edit', aid), status: AS.can(act, 'status', aid), agents: AS.can(act, 'agents', aid), remove: AS.can(act, 'delete', aid) } };
    },
    async createAspirant(p) {
      await lat(); const act = actor(); writable(act);
      if (!AS.can(act, 'create')) throw err('CONFLICT', 409, 'You are already attached to an aspirant');
      const P0 = AS.POSITIONS[p.position]; if (!P0) throw err('BAD_REQUEST', 400, 'Choose a position');
      if (!AS.areas(geo(), p.position).some(x => x.code === p.areaCode)) throw err('BAD_REQUEST', 400, 'Choose the area for this position');
      if (p.consent !== true) throw err('BAD_REQUEST', 400, 'Confirm that the aspirant agreed to a public profile');
      const m = idx.get(V.normId(p.idNo).value), agent = act.role === 'candidate';
      if (!m || m.status !== 'active' || (agent && !V.dobMatches(m.dob, V.parseDob(p.dob)))) throw err('BAD_REQUEST', 400, agent ? 'No active member matches that ID and date of birth' : 'No active member has that ID. Register them as a member first.');
      const w = geo().ward(m.wardCode), where = { wardCode: m.wardCode, constCode: w.constCode, countyCode: w.countyCode };
      if (!AS.livesIn(where, p.position, p.areaCode)) throw err('BAD_REQUEST', 400, 'This member is not registered in that area. Move their record first if it is wrong.');
      if (P0.sex && m.sex !== P0.sex) throw err('BAD_REQUEST', 400, 'This position is reserved for women');
      const name = AS.displayName(m.surname, m.otherNames), v = AS.validateProfile({ ...p.profile, ballotName: (p.profile || {}).ballotName || name });
      if (!v.ok) throw err('BAD_REQUEST', 400, v.errors[0].m);
      const aid = (h53(m.idNo, 11) + h53(m.idNo, 13) + '00000000000000000000').slice(0, 20), all = asps();
      if (all[aid]) throw err('CONFLICT', 409, 'This member is already an aspirant');
      all[aid] = { position: p.position, areaCode: p.areaCode, ...AS.areaCodes(geo(), p.position, p.areaCode), name, sex: m.sex, yob: +m.dob.slice(0, 4), ...v.value, manifesto: [], photoV: 0, photo: '', status: 'draft', editor: agent ? act.email : null, ver: 1, updatedMs: Date.now() };
      saveAsps(all);
      if (agent) { const l = admins(), me_ = l.find(x => x.email === act.email); me_.aid = aid; saveAdmins(l); }
      audit('aspirants.create', p.position); return { aid };
    },
    async updateAspirant(p) {
      await lat(); const { a, act } = openAsp(p.aid, 'edit'); writable(act);
      const v = AS.validateProfile(p.profile); if (!v.ok) throw err('BAD_REQUEST', 400, v.errors[0].m);
      const position = p.position || a.position, areaCode = p.areaCode || a.areaCode, patch = { ...v.value };
      if (position !== a.position || areaCode !== a.areaCode) {
        if (act.role === 'candidate') throw err('FORBIDDEN', 403, 'Ask HQ to change the position or area');
        if (!AS.areas(geo(), position).some(x => x.code === areaCode)) throw err('BAD_REQUEST', 400, 'Choose a valid position and area');
        Object.assign(patch, { position, areaCode }, AS.areaCodes(geo(), position, areaCode));
      }
      return { ver: change(p.aid, p.ver, patch, 'aspirants.update') };
    },
    async saveManifesto(aid, ver, items) {
      await lat(); writable(openAsp(aid, 'edit').act);
      const r = AS.validateManifesto(items, () => Math.random().toString(36).slice(2, 10).padEnd(8, '0')); if (!r.ok) throw err('BAD_REQUEST', 400, r.errors[0].m);
      if (!r.value.length && asps()[aid].status === 'active') throw err('BAD_REQUEST', 400, LIVE_NEEDS);
      return { ver: change(aid, ver, { manifesto: r.value }, 'aspirants.manifesto'), items: r.value };
    },
    async setAspirantPhoto(aid, ver, data) {
      await lat(); writable(openAsp(aid, 'edit').act);
      if (!data && asps()[aid].status === 'active') throw err('BAD_REQUEST', 400, LIVE_NEEDS);
      const photoV = data ? Date.now() : 0;
      return { ver: change(aid, ver, { photo: data || '', photoV }, 'aspirants.photo'), photoV };
    },
    async setAspirantStatus(aid, status) {
      await lat(); const { a, act } = openAsp(aid, 'status'); writable(act);
      if (status === 'active' && (!a.photoV || !a.manifesto.length)) throw err('BAD_REQUEST', 400, 'Add a photo and at least one manifesto point before activating');
      return { status, ver: change(aid, null, { status }, 'aspirants.status') };
    },
    async aspirantAgent(aid, email, action) {
      await lat(60); const { a, act } = openAsp(aid, 'agents'); writable(act);
      const l = admins(), x = l.find(y => y.email === email.toLowerCase()), all = asps();
      if (action === 'attach') {
        if (!x || x.role !== 'candidate') throw err('BAD_REQUEST', 400, 'That email is not an aspirant agent. Add them under Team first.');
        if (x.aid && x.aid !== aid) throw err('CONFLICT', 409, 'This agent already works for another aspirant');
        x.aid = aid; if (!a.editor) all[aid].editor = x.email;
      } else if (action === 'detach') { if (x && x.aid === aid) x.aid = null; if (a.editor === email) all[aid].editor = null; }
      else { if (!x || x.aid !== aid || x.status !== 'active') throw err('BAD_REQUEST', 400, 'Pick an active agent of this aspirant'); all[aid].editor = x.email; }
      all[aid].ver++; saveAdmins(l); saveAsps(all); audit('aspirants.agent.' + action, aid.slice(0, 8));
      return { agents: agentsOf(aid, all[aid].editor), ver: all[aid].ver };
    },
    async deleteAspirant(aid, confirm) {
      await lat(); const { a } = openAsp(aid, 'delete');
      if (String(confirm || '').trim().toLowerCase() !== a.ballotName.toLowerCase()) throw err('BAD_REQUEST', 400, 'Type the aspirant\'s name exactly to confirm');
      const all = asps(); delete all[aid]; saveAsps(all);
      const ps = posts(); delete ps[aid]; D.store.set('posts', ps); D.store.set('voices', voices().filter(v => v.aid !== aid));
      const l = admins(); l.forEach(x => { if (x.aid === aid) x.aid = null; }); saveAdmins(l); audit('aspirants.delete', a.ballotName); return { ok: true };
    },
    /* ---- voices & updates ---- */
    async updates() {
      await lat(40); pubOpen(); if (flags().kill.updates) throw err('FEATURE_OFF', 503, 'Campaign updates are paused by HQ');
      const all = [], ps = posts();
      Object.entries(asps()).filter(([, a]) => a.status === 'active').forEach(([aid, a]) => AS.wallItems(ps[aid], AS.today()).forEach(it => all.push({ ...it, aid, name: a.ballotName, position: a.position, areaCode: a.areaCode })));
      return AS.visiblePosts(all, AS.today());
    },
    async rsvp(aid, id) {
      await lat(60); open('updates'); pubOpen(); joined();
      if (!(posts()[aid] || []).some(p => p.id === id && p.kind === 'event' && p.date >= AS.today()) || (asps()[aid] || {}).status !== 'active') throw err('NOT_FOUND', 404, 'That event is no longer open');
      const all = rsvps(), l = all[id] || (all[id] = []), already = l.includes(D.state.session.uid);
      if (!already) { l.push(D.state.session.uid); D.store.set('rsvps', all); award('event_rsvp'); }
      return { already, going: l.length };
    },
    async sendVoice(aid, topic, text) {
      await lat(); open('voices'); pubOpen();
      const r = AS.validateVoice({ topic, text }); if (!r.ok) throw err('BAD_REQUEST', 400, r.errors[0].m);
      joined(); const a = asps()[aid], w = geo().ward(me.w);
      if (!a || a.status !== 'active') throw err('NOT_FOUND', 404, 'Aspirant not available');
      if (!AS.livesIn({ wardCode: w.code, constCode: w.constCode, countyCode: w.countyCode }, a.position, a.areaCode)) throw err('FORBIDDEN', 403, 'Only members registered in this aspirant\'s area can send a message');
      const l = voices(), uid = D.state.session.uid;
      if (l.filter(v => v.uid === uid && Date.now() - v.t < 864e5).length >= AS.LIMITS.voicesPerDay) throw err('RATE_LIMITED', 429, `You can send ${AS.LIMITS.voicesPerDay} messages a day. Try again tomorrow.`);
      l.unshift({ id: uidNew(), aid, to: a.ballotName, uid, name: me.dn, wardCode: me.w, village: me.v || '', ...r.value, status: 'new', reply: '', t: Date.now() });
      D.store.set('voices', l); return { ok: true };
    },
    async myVoices() { await lat(60); const uid = (D.state.session || {}).uid; if (me) { me.vr = 0; save(); } return voices().filter(v => v.uid === uid && v.status !== 'removed').slice(0, 10); },
    async adminPosts(aid) {
      await lat(40); const { a, act } = openAsp(aid, 'view'), going = {}; Object.entries(rsvps()).forEach(([k, l]) => { going[k] = l.length; });
      return { name: a.ballotName, status: a.status, items: posts()[aid] || [], going, perms: { post: AS.can(act, 'post', aid) } };
    },
    async publishPost(aid, post) {
      await lat(); writable(openAsp(aid, 'post').act); open('updates');
      const r = AS.validatePost(post, AS.today()); if (!r.ok) throw err('BAD_REQUEST', 400, r.errors[0].m);
      const all = posts(), p = { id: uidNew(), ...r.value, at: Date.now() }, next = AS.addPost(all[aid], p, AS.today());
      if (!next) throw err('CONFLICT', 409, 'Too many upcoming events. Remove one first.');
      all[aid] = next; D.store.set('posts', all); audit('posts.add', p.kind); return { id: p.id };
    },
    async removePost(aid, id) { await lat(); writable(openAsp(aid, 'post').act); const all = posts(); all[aid] = (all[aid] || []).filter(p => p.id !== id); D.store.set('posts', all); audit('posts.remove', id); return { ok: true }; },
    async voiceInbox(aid, f) {
      await lat(60); const { a, act } = openAsp(aid, 'voices'), mine_ = voices().filter(v => v.aid === aid && v.status !== 'removed'), tally = { n: mine_.length, a: 0, topic: {} };
      mine_.forEach(v => { tally.topic[v.topic] = (tally.topic[v.topic] || 0) + 1; if (v.reply) tally.a++; });
      const rows = mine_.filter(v => (!f.wardCode || v.wardCode === f.wardCode) && (!f.onlyNew || v.status === 'new') && (!f.before || v.t < f.before)).slice(0, 30)
        .map(v => ({ id: v.id, name: v.name, wardCode: v.wardCode, village: v.village, topic: v.topic, text: v.text, status: v.status, reply: v.reply, t: v.t }));
      return { name: a.ballotName, rows, next: rows.length === 30 ? rows[29].t : null, tally, perms: { post: AS.can(act, 'post', aid) } };
    },
    async voiceAct(aid, id, action, reply) {
      await lat(60); writable(openAsp(aid, 'post').act);
      const l = voices(), v = l.find(x => x.id === id && x.aid === aid && x.status !== 'removed'); if (!v) throw err('NOT_FOUND', 404, 'Message not found');
      if (action === 'read') { if (v.status === 'new') v.status = 'read'; }
      else if (action === 'reply') {
        const t = AS.clean(reply, AS.LIMITS.reply, true); if (t.length < 2) throw err('BAD_REQUEST', 400, 'Write a reply first');
        if (!v.reply) { // badge and points for the member who sent it, even if they are signed out in this demo
          const key = Object.keys(localStorage).find(k => k.startsWith('dcp.me:') && (D.store.get(k.slice(4), {}) || {}).uid === v.uid);
          if (key) { const m = D.store.get(key.slice(4)); m.vr = (m.vr || 0) + 1; if (!flags().kill.points) { const pts = P.ACTIONS.opinion_approved.pts; m.pts += pts; (m.led = m.led || []).unshift({ a: 'opinion_approved', p: pts, t: Date.now(), label: P.ACTIONS.opinion_approved.label }); } D.store.set(key.slice(4), m); }
        }
        v.reply = t; v.status = 'answered';
      } else v.status = 'removed';
      D.store.set('voices', l); if (action !== 'read') audit('voices.' + action, id); return { ok: true };
    },
    async addVillage(wardCode, name) { name = V.normVillage(name); if (!name) throw err('BAD_REQUEST', 400, 'Name required'); geo().addVillage(wardCode, name); const l = D.store.get('villages', []); l.push([wardCode, name]); D.store.set('villages', l); audit('geo.addVillage', name); },
    async logs() { return { audit: D.store.get('audit', []), errors: D.store.get('errors', []) }; },
    logError(e) { const l = D.store.get('errors', []); l.unshift({ t: Date.now(), role: D.role(), ...e }); D.store.set('errors', l.slice(0, 50)); },
    /* ---- demo helpers ---- */
    sim(on) {
      clearInterval(simT); D.state.sim = !!on; if (!on) return;
      simT = setInterval(() => {
        const R = Math.random, pick = a => a[Math.floor(R() * a.length)], ws = geo().wards(); const w = ws[Math.floor(Math.pow(R(), 1.3) * ws.length)];
        let idNo; do { idNo = String(20000000 + Math.floor(R() * 19000000)); } while (idx.has(idNo));
        const self = R() < .4, m = { id: h53(idNo), idNo, surname: pick(SUR), otherNames: pick(GIV), dob: D.addDays(D.todayISO(), -365 * (19 + Math.floor(R() * 40))), sex: R() < .47 ? 'M' : 'F', phone: '+254722000333', pwd: R() < .03, wardCode: w.code, village: pick(w.villages.concat([''])), regDate: D.todayISO(), source: self ? 'self' : 'admin', registrar: self ? '' : pick(REGS), batchId: null, status: 'active', uid: self ? 's' + Date.now() : null, createdAt: Date.now() };
        M.push(m); idx.set(idNo, m); D.bus.emit('data');
      }, 2200);
    },
    resetDemo() { Object.keys(localStorage).filter(k => k.startsWith('dcp.')).forEach(k => localStorage.removeItem(k)); indexedDB && indexedDB.deleteDatabase('dcp-outbox'); location.reload(); }
  };

  function mkProfile(m) {
    const p = { uid: D.state.session.uid, dn: dn(m), name: D.nameOf(m), w: m.wardCode, v: m.village, pts: 0, refs: 0, rc: ('SKZ' + h53(m.idNo).slice(0, 3)).toUpperCase(), join: Date.now(), led: [], mid: m.id };
    return p;
  }
  function save() { if (me && D.state.session) D.store.set('me:' + D.state.session.email, me); }
  function award(action, opts) {
    if (!me || flags().kill.points) return 0; const def = P.ACTIONS[action]; const pts = opts && opts.pts != null ? opts.pts : def.pts;
    me.pts += pts; (me.led = me.led || []).unshift({ a: action, p: pts, t: Date.now(), label: def.label }); me.led = me.led.slice(0, 30); save(); return pts;
  }
  B.award = award; B.hasMe = () => !!me;
  D.backend = B;
  D.config.mode === 'demo' && (D.config.scope = D.store.get('scope', D.config.scope));
})();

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
  const DEF_FLAGS = { lockdown: false, readOnly: false, kill: { selfRegister: false, adminRegister: false, import: false, signIn: false, referrals: false, points: false, publicStats: false, bigScreen: false, polls: false, voting: false, results: false, resultsPublic: false, uploads: false, export: false }, isNomCampaign: false, nominationDate: '2027-05-08', electionDate: '2027-08-10', target: 20000, requirePhoneLast4: false, liveBoost: false };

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
    async reconcile({ idNo, dob }) {
      await lat(); const fl = flags(); if (fl.kill.selfRegister || fl.lockdown) throw err('FEATURE_OFF', 503, 'Registration is paused by HQ');
      const id = V.normId(idNo).value, d = V.parseDob(dob); if (!/^\d{7,10}$/.test(id) || !d) throw err('BAD_REQUEST', 400, 'Check your ID number and date of birth');
      const m = idx.get(id);
      if (!m || m.status !== 'active' || m.dob !== d) return { status: 'no_match' };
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
        if (ex) { results.push(ex.cid && ex.cid === it.cid ? { cid: it.cid, status: 'ok', replayed: true } : { cid: it.cid, status: 'duplicate', existing: { wardCode: ex.wardCode, regDate: ex.regDate, source: ex.source, linked: !!ex.uid } }); continue; }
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
    async listAdmins() { return D.store.get('admins', [{ email: 'amina.special@example.org', role: 'special', status: 'active', claimed: true }, { email: 'wanjiru.agent@example.org', role: 'agent', status: 'active', claimed: false }, { email: 'kamau.cand@example.org', role: 'candidate', status: 'active', claimed: true }]); },
    async addAdmin(email, role) {
      const rolesBy = { root: ['special', 'candidate', 'agent'], special: ['candidate', 'agent'] }[D.role()] || [];
      if (!rolesBy.includes(role)) throw err('FORBIDDEN', 403, `You cannot add ${role}`);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw err('BAD_REQUEST', 400, 'Valid email required');
      const l = await B.listAdmins(); if (l.find(a => a.email === email.toLowerCase())) throw err('CONFLICT', 409, 'This email already has a role');
      l.unshift({ email: email.toLowerCase(), role, status: 'active', claimed: false }); D.store.set('admins', l); audit('admins.add', role); return l;
    },
    async setAdminStatus(email, status) { const l = await B.listAdmins(); const a = l.find(x => x.email === email); if (a) a.status = status; D.store.set('admins', l); audit('admins.status', status); return l; },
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

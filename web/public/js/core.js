/* Core runtime: helpers, state, event bus, router, modal, toast, delegated actions. No framework, no build step. */
(function () {
  const D = window.DCP = window.DCP || {};
  const S = window.DCPShared;
  /* Console logging for debugging flows. Always on, prefixed [DCP scope], timestamped from page load.
   * Never pass personal values (ID, DOB, phone, tokens): log lengths / booleans instead.
   * DCP.dumpLog() returns the last 300 lines as text: run  copy(DCP.dumpLog())  in the console to share them. */
  const T0 = performance.now(); D.logBuf = [];
  const mkLog = (level, css) => (scope, msg, data) => {
    const t = ((performance.now() - T0) / 1000).toFixed(2) + 's';
    try { D.logBuf.push(`${t} ${level.toUpperCase()} [${scope}] ${msg}${data === undefined ? '' : ' ' + (data instanceof Error ? (data.stack || data.message) : JSON.stringify(data))}`); if (D.logBuf.length > 300) D.logBuf.shift(); } catch (x) { /* unserialisable data: skip buffer */ }
    const args = [`%c[DCP ${scope}]%c ${t} ${msg}`, css, 'color:inherit']; if (data !== undefined) args.push(data);
    console[level](...args);
  };
  D.log = mkLog('log', 'color:#0a7;font-weight:bold'); D.warn = mkLog('warn', 'color:#c80;font-weight:bold'); D.err = mkLog('error', 'color:#d33;font-weight:bold');
  D.dumpLog = () => D.logBuf.join('\n');
  D.$ = (s, r) => (r || document).querySelector(s);
  D.$$ = (s, r) => [...(r || document).querySelectorAll(s)];
  D.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  D.fmt = n => Number(n || 0).toLocaleString('en-KE');
  D.pct = (a, b, d = 1) => b ? (a * 100 / b).toFixed(d) + '%' : '0%';
  D.todayISO = () => S.validate.iso(new Date());
  D.addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return S.validate.iso(d); };
  D.uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  D.store = {
    get(k, d) { try { const v = localStorage.getItem('dcp.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('dcp.' + k, JSON.stringify(v)); } catch (e) { /* storage full or blocked: keep running in memory */ } },
    del(k) { try { localStorage.removeItem('dcp.' + k); } catch (e) { /* ignore */ } }
  };
  const subs = {};
  D.bus = { on(e, f) { (subs[e] = subs[e] || []).push(f); }, emit(e, a) { (subs[e] || []).forEach(f => { try { f(a); } catch (x) { console.error(x); } }); } };
  D.state = { filters: { countyCode: '', constCode: '', ward: '', village: '', from: '', to: '' }, flags: null, session: null, forceOffline: false };
  D.net = { online: () => !D.state.forceOffline && navigator.onLine !== false };

  /* geography for the configured scope */
  D.initGeo = () => {
    D.geo = S.geo.create(S.geoData, D.config.scope);
    (D.store.get('villages', []) || []).forEach(([w, n]) => D.geo.addVillage(w, n));
  };

  /* capabilities by role (UI gating only: the server enforces the same matrix) */
  const CAPS = {
    root: ['results', 'dash', 'register', 'import', 'members', 'export', 'flags', 'admins', 'logs', 'brand', 'scope', 'sim', 'quarantine', 'village', 'aspirants', 'polls'],
    special: ['results', 'dash', 'register', 'import', 'members', 'admins', 'village', 'aspirants', 'polls'],
    candidate: ['dash', 'aspirants'], agent: ['dash'], pagent: ['results'], tally: ['results'], member: [], visitor: []
  };
  D.role = () => (D.state.session ? D.state.session.role : 'visitor');
  D.can = c => (CAPS[D.role()] || []).includes(c);
  D.isAdmin = () => ['root', 'special', 'candidate', 'agent', 'pagent', 'tally'].includes(D.role());

  /* actions: <button data-act="name" data-x="..."> */
  D.actions = {};
  D.act = (n, f) => { D.actions[n] = f; };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled || el.classList.contains('dis')) return;
    const f = D.actions[el.dataset.act];
    if (f) {
      if (el.tagName !== 'INPUT') e.preventDefault();
      D.log('act', el.dataset.act);
      try { const r = f(el, e); if (r && typeof r.catch === 'function') r.catch(err => D.errRef(err, 'act:' + el.dataset.act)); }  // async handlers: a rejection used to vanish silently
      catch (err) { D.errRef(err, 'act:' + el.dataset.act); }
    }
  });
  document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el && D.actions[el.dataset.change]) D.actions[el.dataset.change](el, e); });
  document.addEventListener('input', e => { const el = e.target.closest('[data-input]'); if (el && D.actions[el.dataset.input]) D.actions[el.dataset.input](el, e); });

  /* toast + modal */
  D.toast = (m, bad) => {
    let t = D.$('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = m; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(t._h); t._h = setTimeout(() => { t.className = ''; }, 2800);
  };
  D.modal = html => {
    let d = D.$('#dlg'); if (!d) { d = document.createElement('dialog'); d.id = 'dlg'; document.body.appendChild(d); d.addEventListener('click', e => { if (e.target === d) d.close(); }); }
    d.innerHTML = `<div class="row between nowrap"><span></span><button class="btn xs" data-act="closeModal">Close ✕</button></div>${html}`;
    if (!d.open) d.showModal();
    return d;
  };
  D.act('closeModal', () => { const d = D.$('#dlg'); if (d && d.open) d.close(); });
  D.closeModal = () => D.actions.closeModal();

  /* router */
  D.views = {};
  D.view = (path, v) => { D.views[path] = v; };
  D.cur = () => { const h = (location.hash || '#/').slice(1) || '/'; const [path, qs] = h.split('?'); return { path, q: Object.fromEntries(new URLSearchParams(qs || '')) }; };
  D.go = p => { if (location.hash === '#' + p) D.render(); else location.hash = '#' + p; };
  let liveT = null;
  D.render = () => {
    const { path, q } = D.cur();
    const v = D.views[path] || D.views['/'];
    D.curView = v; D.curPath = path;
    D.shell && D.shell(path, v);
    const main = D.$('#main');
    if (!main) return;
    try { main.innerHTML = v.render(q); v.mount && v.mount(main, q); }
    catch (e) { console.error(e); main.innerHTML = `<div class="card note r">Something broke on this page. Ref ${D.errRef(e)}. Try again, or go back.</div>`; }
  };
  D.refresh = () => { // soft re-render for live views (never for forms)
    clearTimeout(liveT);
    liveT = setTimeout(() => { if (D.curView && D.curView.live) { const y = scrollY; D.render(); scrollTo(0, y); } else if (D.shellStatus) D.shellStatus(); }, 250);
  };
  window.addEventListener('hashchange', () => { D.render(); scrollTo(0, 0); });

  /* errors: every failure gets a short Ref the admin can quote and root can search */
  D.errRef = (e, ctx) => {
    const ref = (e && e.ref) || Math.random().toString(16).slice(2, 10).toUpperCase();
    D.err('error', `ref=${ref}${ctx ? ' ctx=' + ctx : ''} route=${D.curPath || '-'} code=${e && e.code || '-'} status=${e && e.status || '-'} :: ${e && e.message || e}`, e instanceof Error ? e : undefined);
    try { D.backend && D.backend.logError && D.backend.logError({ ref, route: D.curPath, message: String(e && e.message || e), ctx }); } catch (x) { /* ignore */ }
    return ref;
  };
  window.addEventListener('error', e => D.errRef(e.error || e.message, 'window'));
  window.addEventListener('unhandledrejection', e => D.errRef(e.reason, 'promise'));

  D.nameOf = r => `${r.otherNames.split(' ')[0]} ${r.surname}`;
  D.csv = rows => rows.map(r => r.map(c => { let s = String(c == null ? '' : c); if (/^[=@\t\r]|^[+-](?!\d)/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  D.download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: type || 'text/csv;charset=utf-8' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  D.countUp = (el, to) => {
    const from = +el.dataset.v || 0; el.dataset.v = to; if (from === to) { el.textContent = D.fmt(to); return; }
    const t0 = performance.now(), dur = 900;
    const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = D.fmt(Math.round(from + (to - from) * e)); if (k < 1) requestAnimationFrame(step); else { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); } };
    requestAnimationFrame(step);
  };
})();

/* Admin views: KPI dashboard, single-entry member registration (offline-first), members list. */
(function () {
  const D = window.DCP, $ = D.$, $$ = D.$$, esc = D.esc, fmt = D.fmt, V = window.DCPShared.validate;
  const shown = {};
  const num = (key, val, cls) => `<b class="${cls || ''}" data-cu="${key}" data-to="${val}" data-v="${shown[key] || 0}">${fmt(shown[key] || 0)}</b>`;
  const animate = root => $$('[data-cu]', root).forEach(el => { const to = +el.dataset.to; shown[el.dataset.cu] = to; D.countUp(el, to); });
  const nav = () => `<div class="row mt mb">${D.can('register') ? '<a class="btn pri" href="#/admin/register">✍️ Register members</a><a class="btn" href="#/admin/import">📥 Import Excel/CSV</a>' : ''}${D.can('members') ? '<a class="btn" href="#/admin/members">👥 Members</a>' : ''}${D.can('aspirants') ? '<a class="btn" href="#/admin/aspirants">🎤 Aspirants</a>' : ''}${D.can('results') ? '<a class="btn" href="#/results">🗳️ Results</a>' : ''}${D.can('polls') ? '<a class="btn" href="#/admin/polls">📊 Polls</a>' : ''}${D.can('admins') ? '<a class="btn" href="#/admin/team">🧑‍🤝‍🧑 Team</a>' : ''}<a class="btn" href="#/tv" target="_blank" rel="noopener">📺 Big screen</a>${D.can('flags') ? '<a class="btn" href="#/admin/root">🛡️ Root console</a>' : ''}<a class="btn" href="#/admin/next">🧭 Coming next</a></div>`;
  D.adminNav = nav;

  /* ---------------- Dashboard ---------------- */
  const delta = (a, b) => b ? `<small class="${a >= b ? 'up' : 'down'}">${a >= b ? '▲' : '▼'} ${Math.abs(a - b)} vs yesterday</small>` : '';
  function dash(s) {
    if (!s) return '<div class="card c mut">Loading…</div>';
    const mxd = Math.max(1, ...s.daily.map(x => x.n)), srcT = Math.max(1, s.src.admin + s.src.import + s.src.self);
    const mxw = Math.max(0.0001, ...s.wards.map(w => w.n / w.rv));
    const tgtP = s.target ? Math.min(100, s.total * 100 / s.target) : 0;
    return `<div class="g4"><div class="stat">${num('d_total', s.total)}<span>members</span></div><div class="stat">${num('d_today', s.today)}<span>today</span>${delta(s.today, s.yesterday)}</div><div class="stat">${num('d_week', s.week)}<span>last 7 days</span></div><div class="stat"><b>${D.pct(s.linked, s.total, 0)}</b><span>signed in with Google</span></div>
      <div class="stat"><b>${D.pct(s.youth, s.total, 0)}</b><span>youth 18–35</span></div><div class="stat"><b>${D.pct(s.F, s.total, 0)}</b><span>women</span></div><div class="stat"><b>${D.pct(s.M, s.total, 0)}</b><span>men</span></div><div class="stat"><b>${fmt(s.pwd)}</b><span>PWD</span></div></div>
      <div class="g2 mt"><div class="card"><h3>Target</h3><div class="row nowrap" style="gap:14px"><div class="ring" style="--p:${tgtP}"><div>${tgtP.toFixed(0)}%<small>of ${fmt(s.target)}</small></div></div><div class="grow mut">Registered voters in view: <b>${fmt(s.rv)}</b> (IEBC 2022 register).<br>Party members equal <b>${D.pct(s.total, s.rv, 2)}</b> of them.</div></div></div>
      <div class="card"><h3>How members joined</h3>${[['admin', 'Admin registered'], ['import', 'Imported'], ['self', 'Self (Google)']].map(([k, l]) => `<div class="row between nowrap sm"><span>${l}</span><span>${fmt(s.src[k])} · ${D.pct(s.src[k], srcT, 0)}</span></div><div class="barx"><i style="width:${s.src[k] * 100 / srcT}%"></i></div>`).join('')}</div></div>
      <div class="card mt"><h3>Last 14 days</h3><div style="display:flex;align-items:flex-end;gap:4px;height:120px">${s.daily.map(x => `<div title="${x.d}: ${x.n}" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%"><span class="sm mut">${x.n || ''}</span><div style="width:100%;background:linear-gradient(var(--g),var(--g2));border-radius:5px 5px 0 0;height:${Math.max(2, x.n * 86 / mxd)}%"></div></div>`).join('')}</div><div class="row between sm mut"><span>${s.daily[0].d.slice(5)}</span><span>${s.daily[s.daily.length - 1].d.slice(5)}</span></div></div>
      <h2>Wards: coverage of registered voters</h2><div class="card tw"><table><thead><tr><th>Ward</th><th>Members</th><th>Voters (2022)</th><th style="min-width:130px">Coverage</th><th>Today</th></tr></thead><tbody>${s.wards.map(w => `<tr><td>${esc(w.name)}</td><td>${fmt(w.n)}</td><td>${fmt(w.rv)}</td><td><div class="barx"><i style="width:${Math.max(1, (w.n / w.rv) / mxw * 100)}%"></i></div><span class="sm mut">${D.pct(w.n, w.rv, 2)}</span></td><td>${w.today ? '+' + w.today : '-'}</td></tr>`).join('')}</tbody></table></div>
      <div class="g2 mt"><div class="card"><h3>Top villages</h3>${s.villages.map((v, i) => `<div class="rank" style="grid-template-columns:24px 1fr auto"><span class="n">${i + 1}</span><span>${esc(v.v)} <span class="mut sm">${esc(v.w)}</span></span><b>${fmt(v.n)}</b></div>`).join('') || '<p class="mut">No village data yet.</p>'}</div>
      <div class="card"><h3>Top registrars</h3>${s.registrars.slice(0, 8).map((r, i) => `<div class="rank" style="grid-template-columns:24px 1fr auto"><span class="n">${i + 1}</span><span>${esc(r.name)}</span><b>${fmt(r.n)}${r.today ? ` <span class="up sm">+${r.today}</span>` : ''}</b></div>`).join('') || '<p class="mut">No registrar data yet.</p>'}</div></div>
      ${D.can('quarantine') ? `<h2>Batches (root)</h2><div class="card tw"><table><thead><tr><th>Batch</th><th>Date</th><th>Active</th><th>Quarantined</th><th></th></tr></thead><tbody>${s.batches.map(b => `<tr><td>${esc(b.id)}</td><td>${b.date}</td><td>${b.n}</td><td>${b.q}</td><td>${b.n ? `<button class="btn xs red" data-act="quar" data-id="${esc(b.id)}">Quarantine</button>` : ''}${b.q ? `<button class="btn xs" data-act="restore" data-id="${esc(b.id)}">Restore</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="mut">No import batches.</td></tr>'}</tbody></table><p class="mut sm mt">Quarantine hides a batch from counts without deleting it. Restore brings it back.</p></div>` : ''}`;
  }
  D.view('/admin', {
    filters: true, live: true,
    render() {
      const g = D.needAdmin('dash'); if (g) return g;
      const staff = D.can('members');
      return `<h2 style="margin-top:16px">Dashboard <span class="pill ${D.role() === 'root' ? 'bad' : 'info'}">${esc(D.role())}</span></h2>${D.flagBanner()}${nav()}
        ${staff ? `<div id="dv">${dash(D._as)}</div>` : D.can('aspirants') ? '<div class="card note g">Open <a href="#/admin/aspirants">your aspirant</a> to manage the profile and manifesto.</div>' : '<div class="card note g">Your results-entry workspace arrives in a later phase. See <a href="#/admin/next">what is coming</a>.</div>'}`;
    },
    mount(main) { if (!D.can('members')) return; D.backend.stats(D.state.filters).then(s => { D._as = s; const v = $('#dv', main); if (v) { v.innerHTML = dash(s); animate(v); } }).catch(e => { const v = $('#dv', main); if (v) v.innerHTML = `<div class="note r">Could not load (Ref ${D.errRef(e)})</div>`; }); }
  });
  D.act('quar', async el => { if (!confirm('Quarantine this batch? It will be hidden from all counts (not deleted).')) return; const r = await D.backend.quarantine(el.dataset.id); D.toast(`${r.changed} records quarantined`); D.render(); });
  D.act('restore', async el => { const r = await D.backend.quarantine(el.dataset.id, true); D.toast(`${r.changed} records restored`); D.render(); });

  /* ---------------- Register members: one-at-a-time entry ----------------
   * Defaults (date, ward, village, sheet no., row no.) carry over to every record. Each saved member goes
   * straight into the offline outbox (already per-record, idempotent by cid). Enter on the last field saves,
   * clears the form and returns focus to ID NO. The ID is never checked against the server while typing. */
  const ROWS = 18;                       // rows on one paper sheet: after row 18 we move to the next sheet
  const RD = { regDate: '', dateTouched: false, wardCode: '', village: '', sheetNo: 1, rowNo: 1, batchId: '', seen: new Map(), fix: null, busy: false };
  const geo = () => D.geo;
  const FIELDS = ['idNo', 'surname', 'otherNames', 'dob', 'sex', 'pwd', 'phone', 'wardCode'];
  const fld = f => $(`#re [data-f=${f}]`);
  const gv = f => { const e = fld(f); return !e ? '' : e.type === 'checkbox' ? e.checked : e.value.trim(); };
  const sv = (f, v) => { const e = fld(f); if (!e) return; if (e.type === 'checkbox') e.checked = !!v; else e.value = v || ''; };
  const slot = f => f === 'ward' ? 'ward' : f;
  function setErr(f, msg) {
    const s = $(`[data-e="${slot(f)}"]`), el = f === 'ward' ? $('#t_ward') : f === 'regDate' ? $('#t_date') : fld(f);
    if (s) s.textContent = msg || ''; if (el) el.classList.toggle('bad', !!msg);
  }
  const clearErrs = () => $$('[data-e]').forEach(s => setErr(s.dataset.e, ''));
  const wardOpts = sel => geo().wards().map(x => `<option value="${x.code}" ${x.code === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  const villOpts = (w, sel) => w && w.villages.length ? '<option value="">(none)</option>' + w.villages.map(v => `<option ${sel === v ? 'selected' : ''}>${esc(v)}</option>`).join('') : '<option value="">Pick a ward first</option>';

  function syncDefaults() {
    const t = id => { const e = $('#' + id); return e ? e.value : ''; };
    if (!$('#t_date')) return;
    RD.regDate = t('t_date') || D.todayISO(); RD.dateTouched = RD.regDate !== D.todayISO();
    RD.wardCode = t('t_ward'); RD.village = t('t_vil');
    const sn = Math.max(1, Math.floor(+t('t_sheet')) || 1), rn = Math.min(ROWS, Math.max(1, Math.floor(+t('t_row')) || 1));
    if (sn !== RD.sheetNo) RD.batchId = '';
    RD.sheetNo = sn; RD.rowNo = rn;
  }
  const defaults = () => ({ regDate: RD.regDate, wardCode: RD.wardCode, village: RD.village });
  function recNow() {
    return { idNo: gv('idNo'), surname: gv('surname'), otherNames: gv('otherNames'), dob: gv('dob'), sex: gv('sex'), phone: gv('phone'), pwd: gv('pwd'),
      wardCode: gv('wardCode') || RD.wardCode, village: RD.village, regDate: RD.regDate, sheetNo: RD.sheetNo, rowNo: RD.rowNo };
  }
  function check(rec) {
    const r = V.validateMember(rec, { geo: geo(), defaults: defaults(), requirePhone: false });
    const errs = r.errors.map(e => e.f === 'ward' && !rec.wardCode ? { f: 'ward', m: 'Pick the default ward first' } : e);
    const nid = V.normId(rec.idNo).value, at = nid && RD.seen.get(nid);
    if (at) errs.push({ f: 'idNo', m: `This ID was already entered on this device (${at}). Check the ID card; if it is the same person, skip this row.` });
    return { r, errs };
  }
  function refreshCtx() {
    const w = RD.wardCode ? geo().ward(RD.wardCode) : null;
    const c = $('#re_ctx'); if (c) c.textContent = `Saving to: ${w ? w.name : 'no ward yet'}${RD.village ? ' · ' + RD.village : ''} · ${RD.regDate}`;
    const p = $('#re_pos'); if (p) p.textContent = `Sheet ${RD.sheetNo} · row ${RD.rowNo} of ${ROWS}`;
  }
  function entryHTML() {
    const w = RD.wardCode ? geo().ward(RD.wardCode) : null, mt = 'style="margin-top:0"';
    const txt = (f, label, extra) => `<div><label class="f" ${mt}>${label}</label><input data-f="${f}" data-change="fieldCheck" autocomplete="off" enterkeyhint="next" ${extra || ''}><div class="rowmsg" data-e="${f}"></div></div>`;
    return `<div class="card"><div class="g4" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr))">
      <div><label class="f" ${mt}>Registration date</label><input type="date" id="t_date" value="${RD.regDate}" data-change="topChange"><div class="rowmsg" data-e="regDate"></div></div>
      <div><label class="f" ${mt}>County / Constituency</label><input id="t_cc" disabled value="${esc(geo().scopeName())}"></div>
      <div><label class="f" ${mt}>Default ward</label><select id="t_ward" data-change="topChange"><option value="">Select ward</option>${wardOpts(RD.wardCode)}</select><div class="rowmsg" data-e="ward"></div></div>
      <div><label class="f" ${mt}>Village / estate</label><select id="t_vil" data-change="topChange">${villOpts(w, RD.village)}</select></div>
      <div><label class="f" ${mt}>Sheet no.</label><input id="t_sheet" type="number" min="1" inputmode="numeric" value="${RD.sheetNo}" data-change="topChange"></div>
      <div><label class="f" ${mt}>Next row no.</label><input id="t_row" type="number" min="1" max="${ROWS}" inputmode="numeric" value="${RD.rowNo}" data-change="topChange"></div></div></div>
      <div class="card mt" id="re">
        <div class="row between"><h3>New member</h3><span class="pill info" id="re_pos"></span></div>
        <div class="g2 mt">
          ${txt('idNo', 'ID NO', 'inputmode="numeric" maxlength="10" aria-label="ID number"')}
          ${txt('surname', 'SURNAME', 'style="text-transform:uppercase"')}
          ${txt('otherNames', 'OTHER NAMES', 'style="text-transform:uppercase"')}
          ${txt('dob', 'DATE OF BIRTH', 'inputmode="numeric" placeholder="ddmmyyyy or yyyy" maxlength="10" data-input="maskDob"')}
          <div><label class="f" ${mt}>SEX</label><select data-f="sex" data-change="fieldCheck"><option value=""></option><option>M</option><option>F</option></select><div class="rowmsg" data-e="sex"></div></div>
          <div><label class="f" ${mt}>PWD</label><label class="row" style="gap:8px;padding:9px 0"><input data-f="pwd" type="checkbox" style="width:auto"> Person with disability <span class="mut sm">(Tab to reach)</span></label></div>
          ${txt('phone', 'MOBILE NO', 'inputmode="tel" placeholder="07XX…" maxlength="14" enterkeyhint="done"')}
        </div>
        <details class="mt" id="re_ward"><summary class="sm mut" style="cursor:pointer">Different ward for this member?</summary>
          <select data-f="wardCode" data-skip="1" data-change="fieldCheck" class="mt"><option value="">Same as default ward</option>${wardOpts('')}</select></details>
        <div class="note mt" id="re_note" style="display:none"></div>
        <div class="row mt"><button class="btn pri big" id="re_save" data-act="saveMember">💾 Save member</button><button class="btn" data-act="clearEntry">Clear</button>${D.config.mode === 'demo' ? '<button class="btn" data-act="toggleOffline" id="offbtn">' + (D.state.forceOffline ? '📶 Go back online' : '✈️ Simulate offline') + '</button>' : ''}<span class="mut sm">Enter moves to the next field; Enter on Mobile saves and returns to ID NO.</span></div>
      </div>
      <div class="card mt"><div class="mut sm" id="re_ctx"></div></div>
      <div class="card mt" id="obx"></div>`;
  }
  async function obxHTML() {
    const el = $('#obx'); if (!el) return;
    const l = (await D.outbox.list()).sort((a, b) => b.ts - a.ts), c = await D.outbox.counts();
    el.innerHTML = `<div class="row between"><h3>Waiting and problem entries</h3><div class="row"><span class="pill ok">${c.synced} saved</span><span class="pill warn">${c.pending + c.syncing} waiting</span><span class="pill bad">${c.duplicate} on file</span><span class="pill bad">${c.rejected} fix</span></div></div>
      ${!D.net.online() ? '<div class="note r mt">Offline: entries are stored safely on this device. They upload and are checked for duplicates when you are back online. Do not clear browser data.</div>' : ''}
      <div class="mt" style="max-height:300px;overflow:auto">${l.slice(0, 40).map(i => D.syncRow(i, true)).join('') || '<p class="mut">Nothing waiting. Saved records leave this list automatically.</p>'}</div>
      <div class="row mt"><button class="btn xs" data-act="syncNow">Sync now</button><button class="btn xs" data-act="clearDone">Dismiss all problems</button></div>`;
  }
  D.bus.on('outbox', () => { if (D.curPath === '/admin/register') obxHTML(); });
  D.bus.on('net', () => { if (D.curPath === '/admin/register') { obxHTML(); const b = $('#offbtn'); if (b) b.textContent = D.state.forceOffline ? '📶 Go back online' : '✈️ Simulate offline'; } });
  D.view('/admin/register', {
    render() {
      const g = D.needAdmin('register'); if (g) return g;
      if (!RD.dateTouched) RD.regDate = D.todayISO();
      if (!RD.wardCode) RD.wardCode = D.state.filters.ward || '';
      return `<h2 style="margin-top:16px">Register members <span class="mut sm">(one member at a time)</span></h2>${D.flagBanner()}${nav()}<div id="sv">${entryHTML()}</div>`;
    },
    mount(main) { if (D.can('register')) { obxHTML(); refreshCtx(); const t = $('input[data-f=idNo]', main); t && t.focus({ preventScroll: true }); } }
  });
  D.act('topChange', el => {
    const prev = RD.wardCode; syncDefaults();
    if (el.id === 't_ward' && RD.wardCode !== prev) { const w = RD.wardCode ? geo().ward(RD.wardCode) : null; $('#t_vil').innerHTML = villOpts(w, ''); RD.village = ''; setErr('ward', ''); }
    refreshCtx();
  });
  D.act('fieldCheck', el => {         // inline per-field validation with the shared validator (client only, no server lookup)
    const f = el.dataset.f; if (el.type !== 'checkbox' && !el.value.trim()) return setErr(f === 'wardCode' ? 'ward' : f, '');
    syncDefaults(); const { errs } = check(recNow()), key = f === 'wardCode' ? 'ward' : f;
    const m = errs.filter(e => e.f === key).map(e => e.m).join(' · '); setErr(key, m);
  });
  document.addEventListener('input', e => { const el = e.target; if (el && el.dataset && el.dataset.f && el.closest && el.closest('#re')) setErr(el.dataset.f === 'wardCode' ? 'ward' : el.dataset.f, ''); });
  const blank = () => { FIELDS.forEach(f => sv(f, f === 'pwd' ? false : '')); clearErrs(); };
  const note = (html, cls) => { const n = $('#re_note'); if (!n) return; n.className = 'note mt ' + (cls || ''); n.style.display = html ? '' : 'none'; n.innerHTML = html || ''; };
  const putPos = () => { const s = $('#t_sheet'), r = $('#t_row'); if (s) s.value = RD.sheetNo; if (r) r.value = RD.rowNo; refreshCtx(); };
  D.act('clearEntry', () => {
    blank(); note('');
    if (RD.fix) { RD.sheetNo = RD.fix.sheet; RD.rowNo = RD.fix.row; RD.fix = null; RD.batchId = ''; putPos(); }
    const t = fld('idNo'); t && t.focus();
  });
  D.act('toggleOffline', () => { D.state.forceOffline = !D.state.forceOffline; D.bus.emit('net'); if (!D.state.forceOffline) D.outbox.kick(); D.toast(D.state.forceOffline ? 'Simulating no internet: entries will queue' : 'Back online'); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || !e.target.closest || !e.target.closest('#re') || !e.target.dataset.f) return;
    if (e.target.tagName === 'BUTTON') return;
    const f = $$('#re [data-f]:not([type=checkbox]):not([data-skip])'), i = f.indexOf(e.target); if (i < 0) return; e.preventDefault();
    if (i === f.length - 1) return D.actions.saveMember();
    const n = f[i + 1]; if (n) { n.focus(); if (n.select) n.select(); }
  });
  D.act('saveMember', async () => {
    if (RD.busy || !$('#re')) return; RD.busy = true; const btn = $('#re_save'); if (btn) btn.disabled = true;
    try {
      syncDefaults(); clearErrs(); note('');
      const rec = recNow();
      if (!(rec.idNo || rec.surname || rec.otherNames || rec.dob || rec.phone)) { D.toast('Fill in the member first', true); return; }
      const { r, errs } = check(rec);
      if (errs.length) {
        const by = {}; errs.forEach(x => { by[x.f] = (by[x.f] ? by[x.f] + ' · ' : '') + x.m; }); Object.keys(by).forEach(k => setErr(k, by[k]));
        const first = FIELDS.find(f => by[f === 'wardCode' ? 'ward' : f] && f !== 'wardCode') || null;
        const el = first ? fld(first) : by.ward ? $('#t_ward') : by.regDate ? $('#t_date') : null; el && el.focus();
        D.toast(`Fix ${Object.keys(by).length} field${Object.keys(by).length > 1 ? 's' : ''} first`, true); return;
      }
      const nid = V.normId(rec.idNo).value;
      if ((await D.outbox.list()).some(i => i.payload && V.normId(i.payload.idNo).value === nid && ['pending', 'syncing'].includes(i.status))) {
        setErr('idNo', 'This ID is already waiting to be sent'); note('➜ Nothing to do for the earlier entry. If this is a different person, check the ID card.', 'r'); fld('idNo').focus(); return;
      }
      if (!RD.batchId) RD.batchId = 'SH' + Date.now().toString(36).toUpperCase();
      rec.cid = D.uuid();
      await D.outbox.add([rec], { source: 'admin', batchId: RD.batchId, sheetNo: RD.sheetNo, defaults: defaults() });
      // online: wait for the server's verdict so a duplicate or invalid record is reported while the form is still filled
      if (D.net.online()) note('Checking with the server…', '');
      const form = $('#re'); if (form && D.net.online()) form.inert = true; // nothing typed now may be wiped by the reply
      let verdict;
      try { verdict = await D.outbox.settle(rec.cid, 12000); } finally { if (form) form.inert = false; }
      if (verdict && (verdict.status === 'duplicate' || verdict.status === 'rejected')) {
        const p = D.syncProblem(verdict);
        await D.outbox.remove(verdict.cid);
        if (verdict.status === 'duplicate') setErr('idNo', 'Already registered');
        else (verdict.result.errors || []).forEach(x => setErr(x.f, x.m));
        note(`<b>Not saved.</b> ${esc(p.what)}<br>➜ ${esc(p.todo)}`, 'r');
        D.toast(verdict.status === 'duplicate' ? 'Already on file' : 'The server rejected this record', true);
        const el = fld('idNo'); el && el.focus(); return;
      }
      const at = `sheet ${RD.sheetNo} row ${RD.rowNo}`; RD.seen.set(nid, at);
      const warns = r.warnings.filter(w => w.c !== 'phone_missing').map(w => w.m);
      let msg = `Saved ✓ ${at}`;
      if (RD.fix) { RD.sheetNo = RD.fix.sheet; RD.rowNo = RD.fix.row; RD.fix = null; RD.batchId = ''; }
      else if (RD.rowNo >= ROWS) { RD.sheetNo++; RD.rowNo = 1; RD.batchId = ''; msg += ` · sheet full, now on sheet ${RD.sheetNo}`; }
      else RD.rowNo++;
      blank(); putPos();
      note(warns.length ? esc(warns.join(' · ')) : '', 'y');
      D.toast(verdict && verdict.status === 'synced' ? msg : msg.replace('Saved ✓', 'Queued') + ' · will send and be checked when the connection allows');
      const t = fld('idNo'); t && t.focus();
    } finally { RD.busy = false; const b = $('#re_save'); if (b) b.disabled = false; }
  });
  D.act('fixItem', async el => {       // load a rejected entry back into the form so it can be corrected and re-saved
    const it = (await D.outbox.list()).find(x => x.cid === el.dataset.cid); if (!it || !it.payload || !it.payload.idNo) return;
    if (D.curPath !== '/admin/register') return;
    if (FIELDS.some(f => f !== 'wardCode' && gv(f)) && !confirm('Replace what you are typing with this entry?')) return;
    const p = it.payload; if (!RD.fix) RD.fix = { sheet: RD.sheetNo, row: RD.rowNo };
    await D.outbox.remove(it.cid); RD.seen.delete(V.normId(p.idNo).value);
    blank(); ['idNo', 'surname', 'otherNames', 'dob', 'sex', 'phone', 'pwd'].forEach(f => sv(f, p[f]));
    if (p.wardCode && p.wardCode !== RD.wardCode) { sv('wardCode', p.wardCode); const dt = $('#re_ward'); if (dt) dt.open = true; }
    if (p.sheetNo) RD.sheetNo = p.sheetNo; if (p.rowNo) RD.rowNo = Math.min(ROWS, p.rowNo); RD.batchId = ''; putPos();
    const pr = D.syncProblem(it);
    note(`Fixing ${esc(it.label || 'entry')}${pr ? ': ' + esc(pr.what) + '<br>➜ ' + esc(pr.todo) : ''}<br>Save to resend, or Clear to cancel.`, 'r');
    const t = fld('idNo'); t && t.focus();
  });

  /* ---------------- Members list ---------------- */
  let ML = { rows: [], next: null, total: 0, q: '', sex: '', youth: false, pwd: false, source: '', unlinked: false, status: 'active', loading: false };
  const mlHTML = () => `<div class="card"><div class="row"><input id="ml_q" placeholder="Search name (starts with)" value="${esc(ML.q)}" style="max-width:240px" data-change="mlQ">
      <select data-change="mlSex" style="width:auto"><option value="">Any sex</option><option value="F" ${ML.sex === 'F' ? 'selected' : ''}>Women</option><option value="M" ${ML.sex === 'M' ? 'selected' : ''}>Men</option></select>
      <select data-change="mlSource" style="width:auto"><option value="">Any source</option>${['admin', 'import', 'self'].map(s => `<option ${ML.source === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <button class="chip ${ML.youth ? 'on' : ''}" data-act="mlTog" data-k="youth">Youth 18–35</button><button class="chip ${ML.pwd ? 'on' : ''}" data-act="mlTog" data-k="pwd">PWD</button><button class="chip ${ML.unlinked ? 'on' : ''}" data-act="mlTog" data-k="unlinked">No Google link</button>
      ${D.can('quarantine') ? `<button class="chip ${ML.status === 'quarantined' ? 'on' : ''}" data-act="mlQuar">Quarantined</button>` : ''}
      ${D.can('export') ? '<button class="btn xs" data-act="mlExport">⬇ Export CSV (root)</button>' : '<span class="pill info">Viewing only: downloads are root-only</span>'}</div></div>
    <div class="card mt tw"><div class="mut sm mb">${fmt(ML.total)} member${ML.total === 1 ? '' : 's'} match. ID and phone are masked.</div><table><thead><tr><th>Name</th><th>ID</th><th>Sex</th><th>Age</th><th>Ward</th><th>Village</th><th>Reg date</th><th>Source</th><th>Phone</th><th></th></tr></thead><tbody>${ML.rows.map(r => `<tr><td><b>${esc(r.surname)}</b> ${esc(r.otherNames)}</td><td>${esc(r.idMask)}</td><td>${r.sex}</td><td>${r.age}</td><td>${esc((geo().ward(r.wardCode) || {}).name || '')}</td><td>${esc(r.village || '')}</td><td>${r.regDate}</td><td>${r.source}</td><td>${esc(r.phoneMask)}</td><td>${r.linked ? '<span class="pill ok">Google</span>' : ''}${r.pwd ? ' <span class="pill info">PWD</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="10" class="mut">No members match.</td></tr>'}</tbody></table>${ML.next != null ? '<div class="c mt"><button class="btn" data-act="mlMore">Load more</button></div>' : ''}</div>`;
  async function mlLoad(more) {
    if (ML.loading) return; ML.loading = true;
    try {
      const f = { ...D.state.filters, q: ML.q, sex: ML.sex, youth: ML.youth, pwd: ML.pwd, source: ML.source, unlinked: ML.unlinked, status: ML.status };
      const r = await D.backend.listMembers(f, more ? ML.next : null); ML.rows = more ? ML.rows.concat(r.rows) : r.rows; ML.next = r.next; ML.total = r.total == null ? ML.rows.length : r.total;
    } catch (e) { D.toast(e.message || 'Could not load', true); }
    ML.loading = false; const v = $('#mlv'); if (v) v.innerHTML = mlHTML();
  }
  D.view('/admin/members', {
    filters: true,
    render() { const g = D.needAdmin('members'); if (g) return g; return `<h2 style="margin-top:16px">Members</h2>${nav()}<div id="mlv">${mlHTML()}</div>`; },
    mount() { if (D.can('members')) mlLoad(false); }
  });
  D.act('mlQ', el => { ML.q = el.value; mlLoad(false); }); D.act('mlSex', el => { ML.sex = el.value; mlLoad(false); }); D.act('mlSource', el => { ML.source = el.value; mlLoad(false); });
  D.act('mlTog', el => { ML[el.dataset.k] = !ML[el.dataset.k]; mlLoad(false); }); D.act('mlQuar', () => { ML.status = ML.status === 'active' ? 'quarantined' : 'active'; mlLoad(false); }); D.act('mlMore', () => mlLoad(true));
  D.act('mlExport', async () => { try { D.download(`dcp-members-${D.todayISO()}.csv`, await D.backend.exportMembers(D.state.filters)); D.toast('Export downloaded (logged in the audit trail)'); } catch (e) { D.toast(e.message, true); } });
})();

/* Admin views: KPI dashboard, paper-form register sheet (offline-first), members list. */
(function () {
  const D = window.DCP, $ = D.$, $$ = D.$$, esc = D.esc, fmt = D.fmt, V = window.DCPShared.validate;
  const shown = {};
  const num = (key, val, cls) => `<b class="${cls || ''}" data-cu="${key}" data-to="${val}" data-v="${shown[key] || 0}">${fmt(shown[key] || 0)}</b>`;
  const animate = root => $$('[data-cu]', root).forEach(el => { const to = +el.dataset.to; shown[el.dataset.cu] = to; D.countUp(el, to); });
  const nav = () => `<div class="row mt mb">${D.can('register') ? '<a class="btn pri" href="#/admin/register">✍️ Register members</a><a class="btn" href="#/admin/import">📥 Import Excel/CSV</a>' : ''}${D.can('members') ? '<a class="btn" href="#/admin/members">👥 Members</a>' : ''}<a class="btn" href="#/tv" target="_blank" rel="noopener">📺 Big screen</a>${D.can('flags') ? '<a class="btn" href="#/admin/root">🛡️ Root console</a>' : ''}<a class="btn" href="#/admin/next">🧭 Coming next</a></div>`;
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
        ${staff ? `<div id="dv">${dash(D._as)}</div>` : '<div class="card note g">Your editor / results-entry workspace arrives in the next phase. See <a href="#/admin/next">what is coming</a>.</div>'}`;
    },
    mount(main) { if (!D.can('members')) return; D.backend.stats(D.state.filters).then(s => { D._as = s; const v = $('#dv', main); if (v) { v.innerHTML = dash(s); animate(v); } }).catch(e => { const v = $('#dv', main); if (v) v.innerHTML = `<div class="note r">Could not load (Ref ${D.errRef(e)})</div>`; }); }
  });
  D.act('quar', async el => { if (!confirm('Quarantine this batch? It will be hidden from all counts (not deleted).')) return; const r = await D.backend.quarantine(el.dataset.id); D.toast(`${r.changed} records quarantined`); D.render(); });
  D.act('restore', async el => { const r = await D.backend.quarantine(el.dataset.id, true); D.toast(`${r.changed} records restored`); D.render(); });

  /* ---------------- Register sheet (mirrors the paper form) ---------------- */
  const ROWS = 18; let sheetNo = 1;
  const geo = () => D.geo;
  function rowHTML(i, d) {
    const w = d.wardCode ? geo().ward(d.wardCode) : null;
    return `<tr data-i="${i}"><td class="no">${i + 1}</td>
      <td data-l="ID NO"><input data-f="idNo" inputmode="numeric" maxlength="9" autocomplete="off" aria-label="ID number row ${i + 1}"></td>
      <td data-l="SURNAME"><input data-f="surname" autocomplete="off" style="text-transform:uppercase"></td>
      <td data-l="OTHER NAMES"><input data-f="otherNames" autocomplete="off" style="text-transform:uppercase"></td>
      <td data-l="DOB" style="width:118px"><input data-f="dob" inputmode="numeric" placeholder="dd/mm/yyyy" maxlength="10" data-input="maskDob"></td>
      <td data-l="SEX" style="width:64px"><select data-f="sex"><option></option><option>M</option><option>F</option></select></td>
      <td class="auto" data-f-auto="reg">${esc(d.regDate)}</td>
      <td class="auto" data-f-auto="county">${w ? esc(geo().county(w.countyCode).name) : ''}</td>
      <td class="auto" data-f-auto="const">${w ? esc(geo().constituency(w.constCode).name) : ''}</td>
      <td data-l="WARD" style="min-width:140px"><select data-f="wardCode" data-change="rowWard"><option value="">${d.wardCode ? '' : '(set top ward)'}</option>${geo().wards().map(x => `<option value="${x.code}" ${x.code === d.wardCode ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></td>
      <td data-l="MOBILE NO" style="width:130px"><input data-f="phone" inputmode="tel" placeholder="07XX…" maxlength="14"></td>
      <td data-l="PWD" style="width:44px;text-align:center"><input data-f="pwd" type="checkbox" style="width:auto"></td></tr>
      <tr class="rm" data-m="${i}" style="display:none"><td colspan="12" class="rowmsg"></td></tr>`;
  }
  function topDefaults() { return { regDate: $('#t_date') ? $('#t_date').value : D.todayISO(), wardCode: $('#t_ward') ? $('#t_ward').value : '', village: $('#t_vil') ? $('#t_vil').value : '' }; }
  function sheetHTML(d) {
    const w = d.wardCode ? geo().ward(d.wardCode) : null;
    return `<div class="card"><div class="g4" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))"><div><label class="f" style="margin-top:0">Registration date (auto)</label><input type="date" id="t_date" value="${d.regDate}" data-change="topChange"></div>
      <div><label class="f" style="margin-top:0">County / Constituency</label><input id="t_cc" disabled value="${esc(geo().scopeName())}"></div>
      <div><label class="f" style="margin-top:0">Default ward</label><select id="t_ward" data-change="topChange"><option value="">Select ward</option>${geo().wards().map(x => `<option value="${x.code}" ${x.code === d.wardCode ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
      <div><label class="f" style="margin-top:0">Village / estate</label><select id="t_vil">${(w ? w.villages : []).length ? '<option value="">(none)</option>' + w.villages.map(v => `<option ${d.village === v ? 'selected' : ''}>${esc(v)}</option>`).join('') : '<option value="">Pick a ward first</option>'}</select></div>
      <div><label class="f" style="margin-top:0">Sheet no.</label><input id="t_sheet" type="number" min="1" value="${sheetNo}"></div></div></div>
      <div class="card mt tw" id="sheetwrap"><table class="sheet" id="sheet"><thead><tr><th>NO</th><th>ID NO</th><th>SURNAME</th><th>OTHER NAMES</th><th>DOB</th><th>SEX</th><th>REG DATE</th><th>COUNTY</th><th>CONSTITUENCY</th><th>WARD</th><th>MOBILE NO</th><th>PWD</th></tr></thead>
      <tbody>${Array.from({ length: ROWS }, (_, i) => rowHTML(i, d)).join('')}</tbody></table></div>
      <div class="row mt"><button class="btn pri big" data-act="saveSheet">💾 Save sheet</button><button class="btn" data-act="clearSheet">Clear sheet</button>${D.config.mode === 'demo' ? '<button class="btn" data-act="toggleOffline" id="offbtn">' + (D.state.forceOffline ? '📶 Go back online' : '✈️ Simulate offline') + '</button>' : ''}<span class="mut sm">Tip: press Enter to jump to the next field. Date auto-formats as you type.</span></div>
      <div class="card mt" id="obx"></div>`;
  }
  async function obxHTML() {
    const el = $('#obx'); if (!el) return;
    const l = (await D.outbox.list()).sort((a, b) => b.ts - a.ts), c = await D.outbox.counts();
    const pill = i => ({ pending: '<span class="pill warn">waiting to send</span>', syncing: '<span class="pill info">sending…</span>', synced: '<span class="pill ok">saved ✓</span>', duplicate: '<span class="pill info">already on file</span>', rejected: '<span class="pill bad">fix needed</span>' }[i.status]);
    el.innerHTML = `<div class="row between"><h3>Saved on this device → server</h3><div class="row"><span class="pill ok">${c.synced} saved</span><span class="pill warn">${c.pending + c.syncing} waiting</span><span class="pill info">${c.duplicate} on file</span><span class="pill bad">${c.rejected} fix</span></div></div>
      ${!D.net.online() ? '<div class="note r mt">Offline: entries are stored safely on this device and will upload automatically when you are back online. Do not clear browser data.</div>' : ''}
      <div class="mt" style="max-height:260px;overflow:auto">${l.slice(0, 40).map(i => `<div class="rank" style="grid-template-columns:1fr auto"><span>${esc(i.label || 'Record')} <span class="mut sm">${esc(i.idMask)}</span>${i.result && i.result.errors ? `<div class="rowmsg">${esc(i.result.errors.map(e => e.m).join('; '))}</div>` : ''}${i.status === 'duplicate' ? '<div class="mut sm">This ID is already registered, so nothing changed.</div>' : ''}</span>${pill(i)}</div>`).join('') || '<p class="mut">Nothing saved yet.</p>'}</div>
      <div class="row mt"><button class="btn xs" data-act="syncNow">Sync now</button><button class="btn xs" data-act="clearDone">Clear finished</button></div>`;
  }
  D.bus.on('outbox', () => { if (D.curPath === '/admin/register') obxHTML(); });
  D.bus.on('net', () => { if (D.curPath === '/admin/register') { obxHTML(); const b = $('#offbtn'); if (b) b.textContent = D.state.forceOffline ? '📶 Go back online' : '✈️ Simulate offline'; } });
  D.view('/admin/register', {
    render() {
      const g = D.needAdmin('register'); if (g) return g;
      const d = { regDate: D.todayISO(), wardCode: D.state.filters.ward || '', village: '' };
      return `<h2 style="margin-top:16px">Register members <span class="mut sm">(same layout as the paper form)</span></h2>${D.flagBanner()}${nav()}<div id="sv">${sheetHTML(d)}</div>`;
    },
    mount(main) { if (D.can('register')) { obxHTML(); const t = $('input[data-f=idNo]', main); t && t.focus({ preventScroll: true }); } }
  });
  D.act('topChange', el => {
    const d = topDefaults(), w = d.wardCode ? geo().ward(d.wardCode) : null;
    if (el.id === 't_ward') $('#t_vil').innerHTML = w && w.villages.length ? '<option value="">(none)</option>' + w.villages.map(v => `<option>${esc(v)}</option>`).join('') : '<option value="">Pick a ward first</option>';
    $$('#sheet tbody tr[data-i]').forEach(tr => {
      const ws = $('[data-f=wardCode]', tr); if (el.id === 't_ward' && !ws.dataset.touched) ws.value = d.wardCode;
      setAuto(tr); $('[data-f-auto=reg]', tr).textContent = d.regDate;
      if (ws.options[0]) ws.options[0].textContent = d.wardCode ? '' : '(set top ward)';
    });
  });
  function setAuto(tr) { const w = geo().ward($('[data-f=wardCode]', tr).value); $('[data-f-auto=county]', tr).textContent = w ? geo().county(w.countyCode).name : ''; $('[data-f-auto=const]', tr).textContent = w ? geo().constituency(w.constCode).name : ''; }
  D.act('rowWard', el => { el.dataset.touched = '1'; setAuto(el.closest('tr')); });
  D.act('clearSheet', () => { if ($$('#sheet input[data-f]').some(i => i.value) && !confirm('Clear all rows on this sheet?')) return; $$('#sheet [data-f]').forEach(e => { if (e.type === 'checkbox') e.checked = false; else if (e.dataset.f !== 'wardCode') e.value = ''; }); $$('#sheet tr').forEach(t => { t.classList.remove('err', 'okr', 'wrn'); }); $$('#sheet tr.rm').forEach(t => { t.style.display = 'none'; }); });
  D.act('toggleOffline', () => { D.state.forceOffline = !D.state.forceOffline; D.bus.emit('net'); if (!D.state.forceOffline) D.outbox.kick(); D.toast(D.state.forceOffline ? 'Simulating no internet: entries will queue' : 'Back online'); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.closest || !e.target.closest('#sheet')) return;
    const f = $$('#sheet [data-f]:not([type=checkbox])'), i = f.indexOf(e.target); if (i < 0) return; e.preventDefault();
    const n = f[i + 1]; if (n) { n.focus(); if (n.select) n.select(); }
  });
  D.act('saveSheet', async () => {
    const d = topDefaults(); sheetNo = +$('#t_sheet').value || 1;
    const items = [], seen = new Set(); let bad = 0;
    $$('#sheet tbody tr[data-i]').forEach(tr => {
      const g = f => { const e = $(`[data-f=${f}]`, tr); return e.type === 'checkbox' ? e.checked : e.value.trim(); };
      const rec = { idNo: g('idNo'), surname: g('surname'), otherNames: g('otherNames'), dob: g('dob'), sex: g('sex'), phone: g('phone'), pwd: g('pwd'), wardCode: g('wardCode') || d.wardCode, village: d.village, regDate: d.regDate, sheetNo };
      const msg = $(`tr[data-m="${tr.dataset.i}"]`), mc = msg.firstElementChild;
      tr.classList.remove('err', 'okr', 'wrn'); msg.style.display = 'none'; $$('[data-f]', tr).forEach(x => x.classList.remove('bad'));
      if (!(rec.idNo || rec.surname || rec.otherNames || rec.dob || rec.phone)) return;
      const r = V.validateMember(rec, { geo: geo(), defaults: d, requirePhone: false });
      const nid = V.normId(rec.idNo).value; const dup = nid && seen.has(nid); if (nid) seen.add(nid);
      if (!r.ok || dup) {
        bad++; tr.classList.add('err'); const errs = r.errors.slice(); if (dup) errs.push({ f: 'idNo', m: 'Same ID appears twice on this sheet' });
        errs.forEach(x => { const el = $(`[data-f=${x.f === 'ward' ? 'wardCode' : x.f}]`, tr); el && el.classList.add('bad'); });
        mc.textContent = errs.map(x => x.m).join(' · '); msg.style.display = 'table-row'; return;
      }
      if (r.warnings.some(w => w.c !== 'phone_missing')) { tr.classList.add('wrn'); mc.style.color = 'var(--y)'; mc.textContent = r.warnings.filter(w => w.c !== 'phone_missing').map(w => w.m).join(' · '); msg.style.display = 'table-row'; }
      items.push({ rec, tr });
    });
    if (!items.length) return D.toast(bad ? `Fix ${bad} highlighted row${bad > 1 ? 's' : ''} first` : 'Nothing to save yet', true);
    const batchId = 'SH' + Date.now().toString(36).toUpperCase();
    await D.outbox.add(items.map(x => x.rec), { source: 'admin', batchId, sheetNo, defaults: { regDate: d.regDate, wardCode: d.wardCode, village: d.village } });
    items.forEach(({ tr }) => { $$('[data-f]', tr).forEach(e => { if (e.type === 'checkbox') e.checked = false; else if (e.dataset.f !== 'wardCode') e.value = ''; }); tr.classList.remove('wrn'); tr.classList.add('okr'); const m = $(`tr[data-m="${tr.dataset.i}"]`); m.style.display = 'none'; setTimeout(() => tr.classList.remove('okr'), 1800); });
    D.toast(`${items.length} record${items.length > 1 ? 's' : ''} saved on this device${D.net.online() ? ' and sending' : ': will send when online'}${bad ? ` · ${bad} need fixing` : ''}`);
    if (!bad) { sheetNo++; $('#t_sheet').value = sheetNo; $('input[data-f=idNo]').focus(); }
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

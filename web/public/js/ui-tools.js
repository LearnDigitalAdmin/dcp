/* Import wizard, root console, big-screen (TV) view, roadmap page. */
(function () {
  const D = window.DCP, $ = D.$, $$ = D.$$, esc = D.esc, fmt = D.fmt, V = window.DCPShared.validate;

  /* ---------------- Import wizard ---------------- */
  const FIELDS = [['idNo', 'ID NO', ['id', 'idno', 'id no', 'id number', 'national id', 'nationalid']], ['surname', 'SURNAME', ['surname', 'last name', 'lastname', 'family name']], ['otherNames', 'OTHER NAMES', ['othernames', 'other names', 'other name', 'first name', 'firstname', 'given names', 'names']],
    ['dob', 'DOB', ['dob', 'date of birth', 'birth', 'birthdate', 'birth date']], ['sex', 'SEX', ['sex', 'gender']], ['regDate', 'REG DATE', ['regdate', 'reg date', 'registration date', 'date registered']], ['ward', 'WARD', ['ward']], ['constituency', 'CONSTITUENCY', ['constituency', 'const']],
    ['village', 'VILLAGE', ['village', 'estate']], ['phone', 'MOBILE NO', ['mobileno', 'mobile no', 'mobile', 'phone', 'tel', 'telephone', 'phone number']], ['pwd', 'PWD', ['pwd', 'disability']]];
  const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const I = { step: 1, rows: [], head: [], map: {}, out: null, name: '' };
  const autoMap = head => { const m = {}; FIELDS.forEach(([k, , syn]) => { const i = head.findIndex((h, j) => syn.includes(norm(h)) && !Object.values(m).includes(j)); if (i >= 0) m[k] = i; }); return m; };
  const steps = () => `<div class="steps">${['Upload', 'Match columns', 'Review', 'Done'].map((t, i) => `<span class="${i + 1 === I.step ? 'on' : i + 1 < I.step ? 'done' : ''}">${i + 1}. ${t}</span>`).join('')}</div>`;
  function recOf(row) { const rec = {}; FIELDS.forEach(([k]) => { if (I.map[k] != null && I.map[k] >= 0) rec[k] = row[I.map[k]]; }); if (rec.constituency) { const c = D.geo.constituencies().find(x => norm(x.name) === norm(rec.constituency)); if (c) rec.constCode = c.code; } return rec; }
  function review() {
    const d = { regDate: D.todayISO(), wardCode: D.state.filters.ward || '' }, seen = new Set(); const out = { ok: [], warn: [], bad: [], dup: 0 };
    I.rows.forEach((row, n) => {
      const rec = recOf(row); if (!Object.values(rec).some(x => String(x == null ? '' : x).trim())) return;
      const r = V.validateMember(rec, { geo: D.geo, defaults: d });
      const id = r.value && r.value.idNo; if (id && seen.has(id)) { out.dup++; out.bad.push({ n, rec, errors: [{ m: 'Duplicate ID in this file' }] }); return; } if (id) seen.add(id);
      if (!r.ok) out.bad.push({ n, rec, errors: r.errors }); else { (r.warnings.some(w => w.c !== 'phone_missing') ? out.warn : out.ok).push({ n, rec: { ...rec, regDate: rec.regDate || d.regDate }, warnings: r.warnings }); }
    });
    I.out = out; return out;
  }
  function impHTML() {
    if (I.step === 1) return `${steps()}<div class="drop" id="drop" data-act="pickFile"><div style="font-size:40px">📄</div><b>Drop your Excel or CSV file here</b><div class="mut">or tap to choose. Works offline. Columns: ID NO, SURNAME, OTHER NAMES, DOB, SEX, REG DATE, WARD, MOBILE NO, PWD.</div><input type="file" id="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" hidden data-change="gotFile"></div>
      <div class="row mt">${D.config.mode === "demo" ? "" : `<a class="btn xs" href="assets/templates/dcp-members-template.xlsx" download>Download Excel template</a>`}<button class="btn xs" data-act="tplCsv">Download CSV template</button></div><p class="mut sm mt">Scanned the paper forms with AI/OCR? Paste the result into the template. Typical OCR slips (O for 0, dates like 5-3-92, names in lowercase) are fixed automatically and flagged for review.</p>`;
    if (I.step === 2) return `${steps()}<div class="card"><b>${esc(I.name)}</b> · ${fmt(I.rows.length)} rows. Check that each field points at the right column.</div><div class="card mt"><div class="g3" style="grid-template-columns:repeat(auto-fill,minmax(200px,1fr))">${FIELDS.map(([k, l]) => `<div><label class="f" style="margin-top:0">${l}${['idNo', 'surname', 'otherNames', 'dob', 'sex'].includes(k) ? ' *' : ''}</label><select data-change="mapCol" data-k="${k}"><option value="-1">(not in file)</option>${I.head.map((h, i) => `<option value="${i}" ${I.map[k] === i ? 'selected' : ''}>${esc(h || 'Column ' + (i + 1))}</option>`).join('')}</select></div>`).join('')}</div></div>
      <div class="tw card mt"><table><thead><tr>${I.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${I.rows.slice(0, 4).map(r => `<tr>${I.head.map((_, i) => `<td>${esc(r[i] == null ? '' : r[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="row mt"><button class="btn" data-act="impBack">← Back</button><button class="btn pri" data-act="impReview">Review rows →</button></div>`;
    if (I.step === 3) { const o = I.out; return `${steps()}<div class="g4"><div class="stat"><b>${fmt(o.ok.length)}</b><span>ready</span></div><div class="stat"><b style="color:var(--y)">${fmt(o.warn.length)}</b><span>ready, auto-corrected</span></div><div class="stat"><b style="color:var(--r)">${fmt(o.bad.length)}</b><span>need fixing</span></div><div class="stat"><b>${fmt(o.dup)}</b><span>duplicates in file</span></div></div>
      ${o.warn.length ? `<div class="card mt"><h3>Auto-corrected (please glance)</h3>${o.warn.slice(0, 6).map(x => `<div class="rank" style="grid-template-columns:1fr"><span>Row ${x.n + 2}: ${esc(x.rec.surname || '')} <span class="mut sm">${esc(x.warnings.filter(w => w.c !== 'phone_missing').map(w => w.m).join(' · '))}</span></span></div>`).join('')}</div>` : ''}
      ${o.bad.length ? `<div class="card mt"><div class="row between"><h3>Rows with problems</h3><button class="btn xs" data-act="badCsv">⬇ Download problem rows</button></div><div style="max-height:260px;overflow:auto">${o.bad.slice(0, 60).map(x => `<div class="rank" style="grid-template-columns:1fr"><span>Row ${x.n + 2}: <b>${esc((x.rec.surname || '') + ' ' + (x.rec.otherNames || ''))}</b> <span class="rowmsg">${esc(x.errors.map(e => e.m).join(' · '))}</span></span></div>`).join('')}</div><p class="mut sm">Fix these in your file and import them again. Good rows are not blocked.</p></div>` : ''}
      <div class="row mt"><button class="btn" data-act="impBack">← Back</button><button class="btn pri big" data-act="impCommit" ${o.ok.length + o.warn.length ? '' : 'disabled'}>Import ${fmt(o.ok.length + o.warn.length)} members</button></div>`; }
    return `${steps()}<div class="card glow c"><div style="font-size:44px">✅</div><h2 style="margin:4px 0">${fmt(I.done)} records queued</h2><p class="mut">They are saved on this device and uploading in the background. Watch the sync chip at the top. Anyone already on the register is skipped automatically.</p><div class="row" style="justify-content:center"><a class="btn pri" href="#/admin">Dashboard</a><button class="btn" data-act="impAgain">Import another file</button></div></div><div class="card mt" id="obxi"></div>`;
  }
  const paint = () => { const v = $('#iv'); if (v) { v.innerHTML = impHTML(); wireDrop(); if (I.step === 4) obxi(); } };
  async function obxi() { const el = $('#obxi'); if (!el) return; const c = await D.outbox.counts(); el.innerHTML = `<div class="row"><span class="pill ok">${c.synced} saved</span><span class="pill warn">${c.pending + c.syncing} waiting</span><span class="pill info">${c.duplicate} already on file</span><span class="pill bad">${c.rejected} fix</span></div>`; }
  D.bus.on('outbox', () => { if (D.curPath === '/admin/import' && I.step === 4) obxi(); });
  function wireDrop() { const d = $('#drop'); if (!d) return; ['dragover', 'dragenter'].forEach(e => d.addEventListener(e, ev => { ev.preventDefault(); d.classList.add('over'); })); ['dragleave', 'drop'].forEach(e => d.addEventListener(e, () => d.classList.remove('over'))); d.addEventListener('drop', ev => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); }); }
  async function load(f) {
    try {
      D.toast('Reading file…'); const { rows } = await D.sheetFile.read(f); if (rows.length < 2) throw new Error('The file has no data rows.');
      let h = rows.findIndex((r, i) => i < 8 && r.filter(c => FIELDS.some(x => x[2].includes(norm(c)))).length >= 3); if (h < 0) h = 0;
      I.head = rows[h].map(String); I.rows = rows.slice(h + 1); I.map = autoMap(I.head); I.name = f.name; I.step = 2; paint();
    } catch (e) { D.toast(e.message || 'Could not read the file', true); D.errRef(e, 'import-read'); }
  }
  D.view('/admin/import', { render() { const g = D.needAdmin('import'); if (g) return g; I.step = 1; return `<h2 style="margin-top:16px">Import members</h2>${D.flagBanner()}${D.adminNav()}<div id="iv">${impHTML()}</div>`; }, mount() { wireDrop(); } });
  D.act('pickFile', () => $('#file').click()); D.act('gotFile', el => el.files[0] && load(el.files[0]));
  D.act('mapCol', el => { I.map[el.dataset.k] = +el.value; });
  D.act('impBack', () => { I.step = I.step === 3 ? 2 : 1; paint(); });
  D.act('impReview', () => { const m = I.map; const miss = ['idNo', 'surname', 'otherNames', 'dob', 'sex'].filter(k => m[k] == null || m[k] < 0); if (miss.length) return D.toast('Match these columns first: ' + miss.join(', '), true); review(); I.step = 3; paint(); });
  D.act('impCommit', async () => {
    const o = I.out, items = o.ok.concat(o.warn).map(x => x.rec); const batchId = 'IM' + Date.now().toString(36).toUpperCase();
    items.forEach(r => { r.pwd = r.pwd; }); await D.outbox.add(items, { source: 'import', batchId, defaults: { regDate: D.todayISO(), wardCode: D.state.filters.ward || '' } });
    I.done = items.length; I.step = 4; paint(); D.toast('Queued for upload');
  });
  D.act('impAgain', () => { I.step = 1; paint(); });
  D.act('badCsv', () => D.download('problem-rows.csv', D.csv([I.head.concat(['PROBLEM'])].concat(I.out.bad.map(x => I.rows[x.n].concat([x.errors.map(e => e.m).join('; ')]))))));
  D.act('tplCsv', () => D.download('dcp-members-template.csv', D.csv([FIELDS.map(f => f[1]), ['30000123', 'KAMAU', 'JANE WANJIRU', '14/05/1990', 'F', D.todayISO(), 'Hells Gate', '', '', '0712345678', 'N']])));

  /* ---------------- Root console ---------------- */
  const KILL = [['selfRegister', 'Self sign-up'], ['adminRegister', 'Admin registration'], ['import', 'Excel import'], ['signIn', 'Member sign-in'], ['referrals', 'Referral points'], ['points', 'All points'], ['publicStats', 'Public live numbers'], ['bigScreen', 'Big screen'], ['export', 'Data export'], ['uploads', 'Uploads']];
  const SOON = ['polls', 'voting', 'results', 'resultsPublic'];
  let RC = { admins: [], logs: null };
  const sw = (a, on, extra) => `<span class="sw ${on ? 'on' : ''}"><input type="checkbox" ${on ? '' : ''} ${a} ${extra || ''}><i></i></span>`;
  function rootHTML() {
    const f = D.state.flags, k = f.kill;
    return `<div class="card ${f.lockdown ? '' : 'glow'}"><div class="row between"><div><h3>🛑 Lockdown</h3><div class="mut sm">Freezes everything except root. Nothing is deleted. Switch off to resume.</div></div><span class="sw"><input type="checkbox" data-change="setFlag" data-k="lockdown" ${f.lockdown ? 'checked' : ''}><i></i></span></div>
      <div class="row between mt"><div><h3>Read-only</h3><div class="mut sm">Everyone can read, nobody can write.</div></div><span class="sw"><input type="checkbox" data-change="setFlag" data-k="readOnly" ${f.readOnly ? 'checked' : ''}><i></i></span></div></div>
      <h2>Kill switches <span class="mut sm">(red = switched off)</span></h2><div class="card">${KILL.map(([x, l]) => `<div class="row between nowrap rank" style="grid-template-columns:1fr auto"><span>${l}</span><span class="sw"><input type="checkbox" data-change="setKill" data-k="${x}" ${k[x] ? 'checked' : ''}><i></i></span></div>`).join('')}<p class="mut sm mt">Later modules (polls, voting, results) get their own switches: ${SOON.join(', ')}.</p></div>
      <h2>Dates, campaign flag and target</h2><div class="card"><div class="g3"><div><label class="f" style="margin-top:0">Nomination date</label><input type="date" id="r_nom" value="${f.nominationDate}"></div><div><label class="f" style="margin-top:0">Election date</label><input type="date" id="r_el" value="${f.electionDate}"></div><div><label class="f" style="margin-top:0">Membership target</label><input type="number" id="r_tgt" value="${f.target}"></div></div>
      <div class="row between mt"><div><b>isNomCampaign</b><div class="mut sm">Opens nomination opinion polls when on, closes them when off.</div></div><span class="sw on"><input type="checkbox" data-change="setFlag" data-k="isNomCampaign" ${f.isNomCampaign ? 'checked' : ''}><i></i></span></div><button class="btn pri mt" data-act="saveDates">Save dates & target</button></div>
      <h2>Scope</h2><div class="card"><p class="mut">Current: <b>${esc(D.geo.scopeName())}</b>. Switching reloads with every ward of the wider area. No code change.</p><div class="row"><button class="btn ${D.config.scope.level === 'constituency' ? 'pri' : ''}" data-act="scope" data-l="constituency">Naivasha</button><button class="btn ${D.config.scope.level === 'county' ? 'pri' : ''}" data-act="scope" data-l="county">Nakuru County</button></div></div>
      <h2>Admins <span class="mut sm">(added by invitation only)</span></h2><div class="card"><div class="row"><input id="a_em" placeholder="email@example.org" style="max-width:260px"><select id="a_role" style="width:auto"><option value="special">Special admin</option><option value="candidate">Candidate agent</option><option value="agent">Party agent</option></select><button class="btn pri" data-act="addAdm">Add</button></div>
      <div class="mt">${RC.admins.map(a => `<div class="rank" style="grid-template-columns:1fr auto auto"><span>${esc(a.email)} <span class="mut sm">${a.claimed ? 'signed in' : 'invited, not yet signed in'}</span></span><span class="pill info">${esc(a.role)}</span><button class="btn xs ${a.status === 'active' ? 'red' : ''}" data-act="admStatus" data-e="${esc(a.email)}" data-s="${a.status === 'active' ? 'suspended' : 'active'}">${a.status === 'active' ? 'Suspend' : 'Reinstate'}</button></div>`).join('')}</div></div>
      <h2>Villages</h2><div class="card"><div class="row"><select id="v_w" style="width:auto">${D.geo.wards().map(w => `<option value="${w.code}">${esc(w.name)}</option>`).join('')}</select><input id="v_n" placeholder="New village name" style="max-width:220px"><button class="btn" data-act="addVil">Add village</button></div></div>
      <h2>Brand</h2><div class="card"><div class="row">${D.logoImg('logo')}<div class="grow mut sm">The emblem shown is provisional. Upload the official DCP logo (PNG/SVG).</div><input type="file" id="logo" accept="image/*" hidden data-change="logoFile"><button class="btn" data-act="pickLogo">Upload logo</button></div></div>
      ${D.config.mode === 'demo' ? `<h2>Demo tools</h2><div class="card row"><span>Simulate live registrations</span><span class="sw on"><input type="checkbox" data-change="simTog" ${D.state.sim ? 'checked' : ''}><i></i></span></div>` : ''}
      <h2>Audit trail & error log</h2><div class="card" id="logs"><button class="btn" data-act="loadLogs">Load logs</button></div>`;
  }
  D.view('/admin/root', { render() { const g = D.needAdmin('flags'); if (g) return g; return `<h2 style="margin-top:16px">Root console</h2>${D.adminNav()}<div id="rv"></div>`; }, async mount() { if (!D.can('flags')) return; D.state.flags = await D.backend.flags(); RC.admins = await D.backend.listAdmins(); const v = $('#rv'); if (v) v.innerHTML = rootHTML(); } });
  const repaint = () => { const y = scrollY; const v = $('#rv'); if (v) { v.innerHTML = rootHTML(); scrollTo(0, y); } };
  const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { D.toast((e.message || 'Failed') + ' (Ref ' + D.errRef(e) + ')', true); repaint(); } };
  D.act('setFlag', guard(async el => { await D.backend.setFlags({ [el.dataset.k]: el.checked }); D.toast('Saved'); repaint(); }));
  D.act('setKill', guard(async el => { await D.backend.setFlags({ kill: { [el.dataset.k]: el.checked } }); D.toast(el.checked ? 'Feature switched OFF' : 'Feature back ON'); repaint(); }));
  D.act('saveDates', guard(async () => { await D.backend.setFlags({ nominationDate: $('#r_nom').value, electionDate: $('#r_el').value, target: +$('#r_tgt').value || 0 }); D.toast('Saved'); repaint(); }));
  D.act('scope', guard(async el => D.backend.setScope(el.dataset.l)));
  D.act('addAdm', guard(async () => { RC.admins = await D.backend.addAdmin($('#a_em').value.trim(), $('#a_role').value); D.toast('Invited. They sign in with this Google email.'); repaint(); }));
  D.act('admStatus', guard(async el => { RC.admins = await D.backend.setAdminStatus(el.dataset.e, el.dataset.s); repaint(); }));
  D.act('addVil', guard(async () => { await D.backend.addVillage($('#v_w').value, $('#v_n').value); D.toast('Village added'); repaint(); }));
  D.act('pickLogo', () => $('#logo').click());
  D.act('logoFile', el => { const f = el.files[0]; if (!f) return; if (f.size > 400000) return D.toast('Logo must be under 400KB', true); const r = new FileReader(); r.onload = () => { D.config.brand.logo = r.result; D.store.set('logo', r.result); D.toast('Logo updated on this device (production: stored in Cloud Storage)'); D.render(); }; r.readAsDataURL(f); });
  D.act('simTog', el => { D.backend.sim(el.checked); D.store.set('sim', el.checked); });
  D.act('loadLogs', guard(async () => { const l = await D.backend.logs(); const t = x => new Date(x).toLocaleString('en-KE'); $('#logs').innerHTML = `<h3>Errors <span class="mut sm">(with the admin who saw them)</span></h3>${l.errors.slice(0, 15).map(e => `<div class="rank" style="grid-template-columns:1fr"><span><b>${esc(e.ref || '')}</b> <span class="pill info">${esc(e.role || '')}</span> ${esc(e.route || '')}<div class="mut sm">${esc(e.message || '')} · ${t(e.t)}</div></span></div>`).join('') || '<p class="mut">No errors recorded.</p>'}<h3 class="mt">Audit</h3>${l.audit.slice(0, 20).map(a => `<div class="rank" style="grid-template-columns:1fr auto"><span>${esc(a.action)} <span class="mut sm">${esc(a.target)}</span></span><span class="mut sm">${esc(a.role)} · ${t(a.t)}</span></div>`).join('') || '<p class="mut">Empty.</p>'}`; }));

  /* ---------------- Big screen ---------------- */
  let tvT = null;
  function tvHTML(s) {
    const f = D.state.flags || { kill: {} };
    if (f.kill.bigScreen || f.lockdown) return `<div class="tv"><div class="hd">${D.logoImg('logo')}<b>SKIZA ${esc(D.geo.scopeName().toUpperCase())}</b></div><div class="c" style="font-size:3vw;align-self:center">Live screen paused</div><div></div></div>`;
    if (!s) return '<div class="tv"><div class="c mut" style="align-self:center;font-size:2vw">Connecting…</div></div>';
    const tgt = s.target, p = tgt ? Math.min(100, s.total * 100 / tgt) : 0, top = s.wards.slice(0, 7), mx = Math.max(0.0001, ...top.map(w => w.n / w.rv));
    return `<div class="tv"><div class="hd">${D.logoImg('logo')}<b>SKIZA <span style="color:var(--g)">${esc(D.geo.scopeName().replace(/ (Constituency|County)$/i, '').toUpperCase())}</span></b><span style="margin-left:auto" class="live">● LIVE</span><span class="mut" style="font-size:1.6vw" id="clk"></span></div>
      <div class="grid3"><div class="card c" style="display:grid;align-content:center"><div class="mut b" style="font-size:1.5vw;letter-spacing:.3vw">MEMBERS JOINED</div><div class="big" data-cu="tv_total" data-to="${s.total}" data-v="${tvShown.total || 0}">${fmt(tvShown.total || 0)}</div><div class="barx" style="margin:1vw 2vw"><i style="width:${p}%"></i></div><div class="mut" style="font-size:1.5vw">${tgt ? `${p.toFixed(1)}% of ${fmt(tgt)} target` : ''}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:1vw;margin-top:1.5vw"><div><div style="font-size:3.4vw;font-weight:900;color:var(--g)">+${fmt(s.today)}</div><div class="mut" style="font-size:1.2vw">today</div></div><div><div style="font-size:3.4vw;font-weight:900;color:var(--g)">${D.pct(s.youth, s.total, 0)}</div><div class="mut" style="font-size:1.2vw">youth</div></div></div></div>
      <div class="card"><h3>Ward race (share of registered voters)</h3>${top.map((w, i) => `<div class="rank"><span class="n">${i + 1}</span><span>${esc(w.name)}<div class="barx"><i style="width:${Math.max(2, (w.n / w.rv) / mx * 100)}%"></i></div></span><b>${fmt(w.n)}</b></div>`).join('')}</div>
      <div class="card"><h3>Just joined</h3>${s.feed.slice(0, 9).map(x => `<div class="rank" style="grid-template-columns:1fr auto"><span>${esc(x.dn)}<div class="mut" style="font-size:1.1vw">${esc(x.w)}</div></span><span class="up">●</span></div>`).join('')}</div></div>
      <div class="tk"><span>${esc(D.config.brand.slogan)} · ${esc(D.config.brand.party)} · Join with your phone: ${esc(location.host + location.pathname)} · ${esc(window.DCPShared.points.REWARDS_COPY.short)}</span></div><a class="btn xs tvbtn" href="#/admin">Exit</a></div>`;
  }
  const tvShown = {};
  async function tvTick() {
    try { const s = await D.backend.stats({}); const root = $('#main'); if (D.curPath !== '/tv' || !root) return; root.innerHTML = tvHTML(s); const el = $('[data-cu=tv_total]', root); if (el) { const to = +el.dataset.to; tvShown.total = to; D.countUp(el, to); } clk(); } catch (e) { /* keep last frame */ }
  }
  const clk = () => { const c = $('#clk'); if (c) c.textContent = new Date().toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }); };
  D.view('/tv', {
    bare: true,
    render() { return tvHTML(null); },
    mount() { clearInterval(tvT); if (D.config.mode === 'demo' && !D.state.sim) { D.backend.sim(true); } tvTick(); tvT = setInterval(() => { if (D.curPath !== '/tv') { clearInterval(tvT); return; } tvTick(); }, 3000); }
  });

  /* ---------------- Roadmap ---------------- */
  D.view('/admin/next', {
    render() {
      const g = D.needAdmin(); if (g) return g;
      const m = [['Aspirants', 'MCA and MP profiles with photo, ward, bio, agenda. Special admins CRUD; one candidate agent per aspirant.'], ['Editor', 'Candidate agents publish manifestos and campaign updates, and read the voices sent to their aspirant.'], ['Opinion polls', 'Candidates required. Results hidden until you vote. Opens and closes with isNomCampaign. Auto-blackout around election days.'], ['Party primaries results', 'Party agents key results per polling station with a photo of the form; roll up station → ward → constituency → live on the big screen.'], ['Opponents & IEBC register', 'Load IEBC registered voter counts and opponent data to track August properly.'], ['Delivery tracker', 'After the election: manifesto promises, status, evidence, citizen feedback.']];
      return `<h2 style="margin-top:16px">Coming next</h2>${D.adminNav()}<div class="grid">${m.map(([t, d], i) => `<div class="card"><span class="pill info">Phase ${i < 4 ? 2 : 3}</span><h3 class="mt">${t}</h3><p class="mut">${d}</p></div>`).join('')}</div><p class="mut mt">Full specification is in docs/CONTRACT.md.</p>`;
    }
  });
})();

/* Results streaming UI: party agent / tally entry (blind double entry), root control room, live big screen. Live mode only. */
(function () {
  const D = window.DCP, $ = D.$, esc = D.esc, fmt = D.fmt, RS = window.DCPShared.results;
  const api = (p, b, o) => (D.backend.rapi ? D.backend.rapi(p, b, o) : Promise.reject(new Error('Results need the live backend (not the demo)')));
  const P = v => (v == null ? '–' : (v * 100).toFixed(1) + '%');
  const uStr = u => (u.k === 's' ? `s:${u.st}:${u.sn}` : `t:${u.lv}:${u.cd}`);
  const uObj = s => { const a = s.split(':'); return a[0] === 's' ? { k: 's', st: a[1], sn: a[2] } : { k: 't', lv: a[1], cd: a[2] }; };
  const STAT = { 0: ['Not keyed', ''], 1: ['Sealed ✓', 'ok'], 2: ['Excluded', 'bad'], 3: ['On hold', 'bad'] };
  const chip = (t, c) => `<span class="rchip ${c || ''}">${esc(t)}</span>`;
  const wardName = c => ((D.geo && D.geo.ward(c)) || {}).name || c;
  const err = x => D.toast(x && x.message ? x.message : 'Failed');
  const val = id => ($('#' + id) || {}).value || '';
  const once = path => new Promise(res => { let un; Promise.resolve(D.backend.watch(path, v => { res(v); try { un && un(); } catch (e) { /* ignore */ } })).then(u => { un = u; }); });
  const tyBadge = t => chip(t === 'primary' ? 'PARTY PRIMARY' : 'GENERAL ELECTION', t === 'primary' ? 'warn' : 'ok');
  let H = null;

  /* ================= agent / tally home ================= */
  D.view('/results', {
    render() { const g = D.needAdmin('results'); if (g) return g; if (['root', 'special'].includes(D.role())) return `<h2 style="margin-top:16px">Results</h2>${D.adminNav()}<div class="row"><a class="btn pri" href="#/results/root">Control room</a><a class="btn" href="#/tv/results?e=">Big screen</a></div><div class="note mt">Root and special admins do not key numbers: only party agents and tally officers do.</div>`; return `<h2 style="margin-top:16px">Results</h2>${D.flagBanner()}<div id="rh" class="mt"><div class="card c mut">Loading…</div></div>`; },
    async mount() {
      if (['root', 'special'].includes(D.role())) return;
      try { H = await api('/results/home', {}); } catch (e) { $('#rh').innerHTML = `<div class="note r">${esc(e.message)}</div>`; return; }
      if (H.frozen) { $('#rh').innerHTML = '<div class="note r"><b>Your account is frozen by HQ.</b> Contact your supervisor.</div>'; return; }
      $('#rh').innerHTML = H.elections.length ? H.elections.map(el => `<div class="card mb"><h3>${esc(el.name)} ${tyBadge(el.ty)} ${el.st === 'closed' ? chip('CLOSED', 'bad') : ''}</h3>${(el.centres || []).filter(c => !c.one).map(c => `<div class="note mt"><b>Set my station</b>: ${esc(c.name)}${c.ns ? ' · streams 01–' + String(c.ns).padStart(2, '0') : ''}<div class="row mt"><input id="cl_${esc(c.st)}" placeholder="stream no. e.g. 05" style="width:11rem" inputmode="text"><button class="btn xs pri" data-act="rsClaim" data-e="${el.e}" data-st="${esc(c.st)}">Cover this stream</button></div><div class="mut mt">${c.claimed.length ? c.claimed.map(x => x.mine ? `<span class="rchip ok">${esc(x.sn)} (mine) <a href="#" data-act="rsUnclaim" data-e="${el.e}" data-st="${esc(c.st)}" data-sn="${esc(x.sn)}">✕</a></span>` : `<span class="rchip">${esc(x.sn)} taken</span>`).join(' ') : 'No streams covered yet.'}</div></div>`).join('')}${el.units.map(u => `<div class="mt"><b>${esc(u.label)}</b> <span class="mut">registered ${fmt(u.reg)}</span>${u.races.map(r => `<div class="rank" style="grid-template-columns:1fr auto auto"><span>${esc(r.pos)}</span>${chip(...STAT[r.s || 0])}${r.s || el.st !== 'open' ? '' : `<a class="btn xs pri" href="#/results/enter?e=${el.e}&r=${r.r}&u=${encodeURIComponent(uStr(u.u))}">Enter</a>`}</div>`).join('')}</div>`).join('')}</div>`).join('') : '<div class="note">No election is open for you right now.</div>';
    }
  });

  D.act('rsClaim', el => run(async () => { await api('/results/claim', { e: el.dataset.e, st: el.dataset.st, sn: val('cl_' + el.dataset.st) }); H = null; D.render(); }, 'Stream set'));
  D.act('rsUnclaim', el => run(async () => { await api('/results/claim', { e: el.dataset.e, st: el.dataset.st, sn: el.dataset.sn, action: 'release' }); H = null; D.render(); }));

  /* ================= entry: photo -> entry 1 -> blind entry 2 -> seal ================= */
  let X = null;
  async function compress(file) {
    const bmp = await createImageBitmap(file); let sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    for (let q = 0.8, i = 0; i < 8; i++, q = Math.max(0.4, q - 0.07), sc *= 0.9) { const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); const d = c.toDataURL('image/jpeg', q); if (d.length * 0.75 < 600 * 1024) return d; }
    throw new Error('Photo too large: step back a little and retake');
  }
  const readForm = () => { const n = id => { const v = val(id).trim(); return v === '' ? NaN : Number(v); }; const votes = {}; X.race.cands.forEach(c => { votes[c.id] = n('v_' + c.id); }); const f = { cast: n('f_cast'), rej: val('f_rej').trim() === '' ? 0 : n('f_rej'), votes }; if (X.u.k === 's') f.reg = X.lock ? X.reg : n('f_reg'); return f; };
  function sumHTML() {
    const f = readForm(), vs = Object.values(f.votes), valid = vs.reduce((a, b) => a + (b || 0), 0), un = (f.cast || 0) - valid - (f.rej || 0);
    return `<div class="note ${un < 0 || f.cast > (f.reg || X.reg) ? 'r' : ''}">Valid votes <b>${fmt(valid)}</b> · rejected ${fmt(f.rej || 0)} · cast ${fmt(f.cast || 0)} of ${fmt(f.reg || X.reg || 0)} registered (${P(f.reg ? (f.cast || 0) / f.reg : null)}) · unaccounted <b>${un}</b></div>`;
  }
  function fields(show) {
    return (X.u.k === 's' && X.lock ? `<div class="rrow"><label><b>Registered voters</b><br><small class="mut">set by HQ</small></label><b class="rin" style="border:0">${fmt(X.reg)}</b></div>` : X.u.k === 's' ? `<div class="rrow"><label><b>Registered voters in this stream</b><br><small class="mut">from the form (centre total ${fmt(X.reg)})</small></label><input class="rin" id="f_reg" inputmode="numeric" autocomplete="off"></div>` : '') + `<div class="rrow"><label><b>Total ballots cast</b></label><input class="rin" id="f_cast" inputmode="numeric" autocomplete="off"></div><div class="rrow"><label>Rejected / spoilt</label><input class="rin" id="f_rej" inputmode="numeric" autocomplete="off" placeholder="0"></div>` +
      X.race.cands.map(c => `<div class="rrow"><label><b>${esc(c.n)}</b> <small class="mut">${esc(c.p)}</small></label><input class="rin ${c.o ? 'own' : ''}" id="v_${c.id}" inputmode="numeric" autocomplete="off"></div>`).join('') + (show ? '<div id="rsum"></div>' : '');
  }
  function draw() {
    const m = $('#rent'); if (!m) return; const s = X.step;
    const head = `<h3>${esc(X.race.pos)} <small class="mut">· ${esc(X.label)}</small></h3>`;
    if (s === 'photo') m.innerHTML = `${head}<p>1. Photograph the <b>signed result form</b> flat, in good light.</p><input type="file" id="rph" accept="image/*" capture="environment" class="btn">${X.ph ? '<p>' + chip('Photo saved ✓', 'ok') + '</p><button class="btn pri" data-act="rsPhotoNext">Continue</button>' : ''}`;
    else if (s === 'one') m.innerHTML = `${head}<p>${X.rq ? '2. ' : '1. '}Enter the numbers from the form.</p>${fields(true)}<button class="btn pri mt" data-act="rsNext">Next: re-enter to confirm</button>`;
    else if (s === 'two') m.innerHTML = `${head}<div class="note">Now <b>re-enter every number again from the paper form</b>. Do not copy from the previous screen. The system seals the results only if both entries match.</div>${fields(false)}<div id="rdiff"></div><button class="btn pri mt" data-act="rsSeal">Seal results</button> <button class="btn mt" data-act="rsBack">Start over</button>`;
    else m.innerHTML = `${head}<div class="note g"><b>Sealed ✓</b> Entry #${X.seq}. These numbers can no longer be changed by anyone.<div class="mut">Receipt ${esc(String(X.hash).slice(0, 12))}${X.flags && X.flags.length ? ' · flagged for review: ' + esc(X.flags.join(', ')) : ''}</div></div><a class="btn pri mt" href="#/results">Back</a>`;
    if (s === 'one') $('#rsum').innerHTML = sumHTML();
  }
  const call = async (path, extra) => { for (let i = 0; ; i++) { try { return await api(path, { e: X.e, r: X.r, u: X.u, ...extra }, { retries: 0 }); } catch (e) { if (!(e && (e.code === 'BUSY' || e.status === 429)) || i >= 6) throw e; await new Promise(r => setTimeout(r, 2500 * (i + 1))); } } };   // busy: wait and retry, numbers stay on screen
  D.view('/results/enter', {
    render() { return '<div class="card mt" id="rent"><div class="mut">Loading…</div></div>'; },
    async mount(root, q) {
      try {
        if (!H) H = await api('/results/home', {});
        const el = H.elections.find(x => x.e === q.e), u = q.u && uObj(q.u), un = el && u && el.units.find(x => uStr(x.u) === uStr(u)), rc = un && un.races.find(x => x.r === q.r);
        if (!rc) throw new Error('Not available for you');
        X = { e: q.e, r: q.r, u, label: un.label, reg: un.reg, lock: !!un.lock, rq: el.rq, race: rc, step: el.rq ? 'photo' : 'one', ph: null, tok: null, f1: null };
      } catch (e) { $('#rent').innerHTML = `<div class="note r">${esc(e.message)}</div><a class="btn" href="#/results">Back</a>`; return; }
      draw();
      root.oninput = () => { if (X.step === 'one' && $('#rsum')) $('#rsum').innerHTML = sumHTML(); };
      root.onchange = async ev => {
        if (ev.target.id !== 'rph' || !ev.target.files[0]) return;
        try { D.toast('Uploading photo…'); const r = await call('/results/photo', { data: await compress(ev.target.files[0]) }); X.ph = r.ph; draw(); } catch (e) { err(e); }
      };
    }
  });
  D.act('rsPhotoNext', () => { X.step = 'one'; draw(); });
  D.act('rsBack', () => { X.step = 'one'; X.tok = null; draw(); });
  D.act('rsNext', async () => {
    const f = readForm();
    try { if (X.u.k === 's' && !(f.reg >= 1 && f.reg <= X.reg)) throw new Error(`Registered voters must be 1 to ${X.reg}`); RS.normForm(X.race, f, f.reg || X.reg); } catch (e) { return err(e); }
    try { const s = await call('/results/stage', { f }); X.tok = s.tok; X.f1 = f; X.step = 'two'; draw(); } catch (e) { err(e); }
  });
  D.act('rsSeal', async () => {
    const f = readForm(), bad = [];
    if (f.cast !== X.f1.cast) bad.push('total cast'); if (X.u.k === 's' && f.reg !== X.f1.reg) bad.push('registered'); if (f.rej !== X.f1.rej) bad.push('rejected');
    X.race.cands.forEach(c => { if (f.votes[c.id] !== X.f1.votes[c.id]) bad.push(c.n); });
    if (bad.length) { $('#rdiff').innerHTML = `<div class="note r">Does not match your first entry: <b>${esc(bad.join(', '))}</b>. Check the paper form.</div>`; return; }
    try { const r = await call('/results/confirm', { f, tok: X.tok, ph: X.ph || undefined }); Object.assign(X, { step: 'done', seq: r.seq, hash: r.hash, flags: r.flags }); H = null; draw(); }
    catch (e) { if (e.code === 'MISMATCH') { X.step = 'one'; X.tok = null; draw(); } err(e); }
  });

  /* ================= root / special control room ================= */
  const TEMPLATE = JSON.stringify({ mp: { pos: 'Member of National Assembly, Naivasha', lv: 'c', cd: '168', cands: [{ n: 'Aspirant One', o: true }, { n: 'Aspirant Two', o: true }] }, mca0836: { pos: 'MCA Biashara', lv: 'w', cd: '0836', cands: [{ n: 'Aspirant Three', o: true }, { n: 'Aspirant Four', o: true }] } }, null, 1);
  const sec = (t, b) => `<div class="card mb"><h3>${t}</h3>${b}</div>`;
  const inp = (id, ph, w) => `<input id="${id}" placeholder="${ph}" style="width:${w || 12}rem">`;
  D.view('/results/root', {
    render() { const g = D.needAdmin('results'); if (g) return g; if (!['root', 'special'].includes(D.role())) return '<div class="note r">Not for your role</div>'; const root = D.role() === 'root';
      return `<h2 style="margin-top:16px">Results control room</h2>${D.adminNav()}<div class="note g mb"><b>New here?</b> <a href="#/results/setup">Open the simple election setup</a>: no JSON, no codes.</div>
      ${sec('Election', `<div id="rel" class="mut">Loading…</div>${root ? `<div class="row mt">${inp('el_e', 'id e.g. p27ke / g27ke')}<select id="el_t"><option value="primary">Party primary</option><option value="general">General election</option></select>${inp('el_n', 'name', 16)}${inp('el_c', 'constituencies e.g. 168', 12)}</div><textarea id="el_r" rows="9" style="width:100%;font-family:monospace">${esc(TEMPLATE)}</textarea><button class="btn pri mt" data-act="rsElCreate">Create draft election</button><div class="mut mt">Races: lv w/c/k/n = ward/constituency/county/national. Primaries accept only our own aspirants. General: set <code>"p":"UDA"</code> and <code>"o":false</code> for opponents.</div>` : ''}`)}
      ${root ? demoCardHTML() + scrCardHTML() : ''}
      ${sec('Polling station roster', `<div class="row">${inp('ro_e', 'election id')}${inp('ro_c', 'constituency', 8)}</div><textarea id="ro_t" rows="6" style="width:100%;font-family:monospace" placeholder="centre_id,centre name,ward_code,registered[,streams]\n0836-01,Naivasha Primary,0836,612,4"></textarea><button class="btn mt" data-act="rsRoster">Save roster (draft only)</button> <button class="btn mt" data-act="rsRosterGet">Load existing</button>`)}
      ${sec('Party agents (posted to polling centres) &amp; tally officers', `<div class="row">${inp('tm_em', 'email', 16)}${inp('tm_nm', 'name', 10)}<select id="tm_ro"><option value="pagent">Party agent (polling station)</option><option value="tally">Tally officer (ward/constituency)</option></select>${inp('tm_as', 'centres 168:0836-01,168:0836-02 or scopes c:168,w:0836', 22)}<button class="btn pri" data-act="rsTeamAdd">Add</button><button class="btn" data-act="rsTeamAsg">Update assignment</button></div><div id="rag" class="mt mut">Loading…</div>`)}
      ${root ? sec('Safety controls', `<div class="row">${inp('ct_e', 'election')}${inp('ct_r', 'race', 7)}${inp('ct_u', 's:ST001:05 or t:c:168', 10)}${inp('ct_w', 'reason (required)', 16)}</div><div class="row mt">${['exclude', 'restore', 'reopen', 'hold', 'release'].map(a => `<button class="btn" data-act="rsCtl" data-a="${a}">${a}</button>`).join('')}</div><div class="mut mt">Exclude = deduct from totals (values stay on the ledger). Reopen = after exclusion, let the agent key a new version. Nothing here can edit a number.</div><div id="rfl" class="mt"></div>`) : ''}
      ${root ? sec('Agent limits &amp; stream claims', `<div class="row">${inp('lm_st', 'centre id', 10)}${inp('lm_ma', 'max agents', 6)}<button class="btn" data-act="rsLimit">Set max agents for centre</button>${inp('lm_ms', 'streams/agent', 8)}<button class="btn" data-act="rsLimit" data-g="1">Set max streams per agent</button></div><div class="row mt">${inp('rl_e', 'election', 8)}${inp('rl_st', 'centre id', 10)}${inp('rl_sn', 'stream', 5)}<button class="btn" data-act="rsRelease">Release a claimed stream</button></div><div class="mut mt">A centre can have several agents; each covers the streams they set on D-day. Release only works while nothing is sealed for that stream.</div>`) : ''}
      ${root ? sec('Integrity &amp; switches', `<div class="row">${inp('vf_e', 'election')}<button class="btn pri" data-act="rsVerify">Verify ledger</button><button class="btn" data-act="rsVerify" data-rep="1">Verify + repair roll-ups</button></div><pre id="rvf" class="mt" style="white-space:pre-wrap"></pre><div class="row mt"><button class="btn" data-act="rsFlag" data-k="resultsPublicOn" data-v="1">Public results ON</button><button class="btn" data-act="rsFlag" data-k="resultsPublicOn" data-v="0">Public results OFF</button><button class="btn" data-act="rsKill" data-k="results" data-v="1">Pause entry</button><button class="btn" data-act="rsKill" data-k="results" data-v="0">Resume entry</button></div>`) : ''}
      ${root ? sec('Read-only partner keys (other platforms)', `<div class="row">${inp('pk_n', 'partner name')}<button class="btn" data-act="rsPk">Create key</button></div><div id="rpk" class="mt"></div>`) : ''}`; },
    async mount() { loadTop(); if (D.role() === 'root') { dmList(); scrLoad(); } }
  });
  async function loadTop() {
    try { const l = await api('/admin/results/election', { action: 'list' }); $('#rel').innerHTML = l.rows.length ? l.rows.map(x => `<div class="rank" style="grid-template-columns:1fr auto auto"><span><b>${esc(x.e)}</b> ${esc(x.name)} ${tyBadge(x.type)}</span>${chip(x.state, x.state === 'open' ? 'ok' : '')}<span>${D.role() === 'root' ? ['open', 'close', 'seal'].map(a => `<button class="btn xs" data-act="rsLife" data-e="${x.e}" data-a="${a}">${a}</button>`).join('') : ''}</span></div>`).join('') : 'No elections yet.'; } catch (e) { $('#rel').textContent = e.message; }
    try { const ag = await once('adm/agents'); $('#rag').innerHTML = Object.values(ag || {}).map(a => `<div class="rank" style="grid-template-columns:1fr auto auto"><span>${esc(a.nm || a.em)} <small class="mut">${esc(a.em)} · ${a.role === 'pagent' ? 'party agent ' + esc(Object.keys(a.stn || {}).join(', ')) : 'tally ' + esc((a.scp || []).join(', '))}${a.uid ? '' : ' · not signed in yet'}</small></span>${chip(a.st === 'frozen' ? 'FROZEN' : 'active', a.st === 'frozen' ? 'bad' : 'ok')}${D.role() === 'root' ? `<span>${a.st === 'frozen' ? `<button class="btn xs" data-act="rsAg" data-em="${esc(a.em)}" data-a="unfreeze" data-x="1">Unfreeze + restore</button><button class="btn xs" data-act="rsAg" data-em="${esc(a.em)}" data-a="unfreeze">Unfreeze</button>` : `<button class="btn xs" data-act="rsAg" data-em="${esc(a.em)}" data-a="freeze" data-x="1">Freeze + deduct</button><button class="btn xs" data-act="rsAg" data-em="${esc(a.em)}" data-a="freeze">Freeze</button>`}</span>` : ''}</div>`).join('') || 'None yet.'; } catch (e) { $('#rag').textContent = 'Could not load agents'; }
  }
  const run = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) D.toast(okMsg); return r; } catch (e) { err(e); } };
  const asg = s => { const stations = [], scopes = []; s.split(',').map(x => x.trim()).filter(Boolean).forEach(x => { const a = x.split(':'); if (/^[cwk]$/.test(a[0])) scopes.push({ lv: a[0], cd: a[1] }); else stations.push({ c: a[0], st: a[1] }); }); return { stations, scopes }; };
  D.act('rsElCreate', () => run(async () => { let races; try { races = JSON.parse(val('el_r')); } catch (e) { throw new Error('Races JSON is not valid'); } await api('/admin/results/election', { action: 'create', e: val('el_e').trim(), type: val('el_t'), name: val('el_n'), consts: val('el_c').split(',').map(s => s.trim()).filter(Boolean), races }); loadTop(); }, 'Draft created'));
  D.act('rsLife', el => { if (!confirm(`${el.dataset.a.toUpperCase()} election ${el.dataset.e}? This cannot be undone.`)) return; run(async () => { await api('/admin/results/election', { action: el.dataset.a, e: el.dataset.e, why: el.dataset.a === 'open' ? '' : prompt('Reason') || '' }); loadTop(); }, 'Done'); });
  D.act('rsRoster', () => run(async () => { const rows = val('ro_t').split('\n').map(l => l.split(',').map(s => s.trim())).filter(a => a.length >= 4 && a[0] && !/^station/i.test(a[0])).map(a => ({ st: a[0], n: a[1], w: a[2], reg: Number(a[3]), ns: a[4] || null })); const r = await api('/admin/results/roster', { action: 'set', e: val('ro_e').trim(), c: val('ro_c').trim(), rows }); return r; }, 'Roster saved'));
  D.act('rsRosterGet', () => run(async () => { const r = await api('/admin/results/roster', { e: val('ro_e').trim(), c: val('ro_c').trim() }); $('#ro_t').value = Object.entries(r.rows).map(([st, x]) => `${st},${x.n},${x.w},${x.reg},${x.ns || ''}`).join('\n'); }));
  D.act('rsTeamAdd', () => run(async () => { await D.backend.addAdmin(val('tm_em').trim(), val('tm_ro'), { name: val('tm_nm'), ...asg(val('tm_as')) }); loadTop(); }, 'Added: they sign in with Google'));
  D.act('rsTeamAsg', () => run(async () => { await api('/admin/results/assign', { email: val('tm_em').trim(), ...asg(val('tm_as')) }); loadTop(); }, 'Assignment updated'));
  D.act('rsAg', el => { const why = prompt('Reason (required)'); if (!why) return; run(async () => { const r = await api('/root/results/agent', { email: el.dataset.em, action: el.dataset.a, why, deduct: el.dataset.a === 'freeze' && !!el.dataset.x, restore: el.dataset.a === 'unfreeze' && !!el.dataset.x }); loadTop(); if (r.more) D.toast('More units to adjust: press again'); }, 'Done'); });
  D.act('rsCtl', el => run(async () => { const r = await api('/root/results/ctl', { action: el.dataset.a, e: val('ct_e').trim(), r: val('ct_r').trim(), u: uObj(val('ct_u').trim()), why: val('ct_w') }); return r; }, 'Done: chained into the ledger'));
  D.act('rsVerify', el => run(async () => { $('#rvf').textContent = 'Verifying…'; const r = await api('/root/results/verify', { e: val('vf_e').trim(), repair: !!el.dataset.rep }, { timeout: 60000 }); $('#rvf').textContent = (r.chain.ok && r.chain.headOk ? '✅ Ledger intact' : '❌ LEDGER PROBLEM ' + JSON.stringify(r.chain)) + `\n${r.entries} entries · roll-up drift: ${r.drift}${r.repaired ? ' (repaired)' : ''}` + (r.sample.length ? '\n' + JSON.stringify(r.sample, null, 1) : ''); }));
  D.act('rsLimit', el => run(async () => { await api('/root/results/limits', el.dataset.g ? { maxStreams: Number(val('lm_ms')) } : { st: val('lm_st').trim(), maxAgents: val('lm_ma').trim() }); }, 'Saved'));
  D.act('rsRelease', () => run(async () => { await api('/admin/results/claim', { e: val('rl_e').trim(), st: val('rl_st').trim(), sn: val('rl_sn').trim() }); }, 'Released'));
  D.act('rsFlag', el => run(async () => { await D.backend.setFlags({ [el.dataset.k]: el.dataset.v === '1' }); }, 'Saved'));
  D.act('rsKill', el => run(async () => { await D.backend.setFlags({ kill: { [el.dataset.k]: el.dataset.v === '1' } }); }, 'Saved'));
  D.act('rsPk', () => run(async () => { const r = await api('/root/results/partner', { action: 'create', name: val('pk_n') }); $('#rpk').innerHTML = `<div class="note"><b>Key (shown once):</b> <code>${esc(r.key)}</code><br>Header: <code>X-Partner-Key</code> · GET /api/public/results/live?e=…&amp;r=…</div>`; }));

  /* ================= demo / dry-run engine + one-session TV links (root) ================= */
  const nv = (id, lb, v, w, tip) => `<label class="mut" title="${esc(tip || '')}">${lb} <input id="${id}" value="${v}" inputmode="numeric" style="width:${w || 4}rem"></label>`;
  const demoCardHTML = () => sec('Demo &amp; dry run: test everything with no real election', `
    <div class="note">Runs a full fake election through the <b>real</b> pipeline (ledger, roll-ups, tallies, big screen). Two taps: pick Primary or August, watch it stream. Safe: demo data is separate, labelled DEMO, and can be wiped at any time.</div>
    <div class="row mt"><button class="btn pri" data-act="dmStart" data-t="primary">▶ Start PRIMARY demo</button><button class="btn pri" data-act="dmStart" data-t="general">▶ Start AUGUST (general) demo</button></div>
    <div class="row mt"><label class="mut">Speed <select id="dm_int"><option value="1">Trickle (1 every 2.5s)</option><option value="2" selected>Normal (2/s)</option><option value="3">Fast (8/s)</option><option value="4">Burst (as fast as possible)</option></select></label>
      <label class="mut">Where <select id="dm_sc"><option value="const">One constituency: MP + ward MCAs</option><option value="county">Whole county: Governor + all MPs</option></select></label>${inp('dm_c', 'constituency code', 9).replace('placeholder', 'value="168" placeholder')}</div>
    <div class="row mt">${nv('dm_ce', 'Centres', 40, 4, 'polling centres to simulate')}${nv('dm_st', 'Streams per centre', 1, 3, '1 = one station and one agent per centre')}${nv('dm_tu', 'Turnout %', 62, 3)}${nv('dm_cl', 'Closeness 0-100', 50, 3, '100 = neck and neck, 0 = landslide')}${nv('dm_an', 'Suspicious forms %', 3, 3, 'forms that trip the integrity flags')}${nv('dm_ta', 'Tally mistakes %', 20, 3, 'tally officers who mis-key a candidate')}${nv('dm_ch', 'Chaos %', 0, 3, 'randomly exclude then restore results')}${nv('dm_ma', 'Hold back centres', 0, 3, 'leave the last N centres for real agents to key on their phones')}<label class="mut"><input type="checkbox" id="dm_mca" checked> ward MCA races</label></div>
    <div id="rdm" class="mt mut">Loading…</div>`);
  const dm = { run: {} }, INT = { 1: { n: 1, ms: 2500 }, 2: { n: 2, ms: 1000 }, 3: { n: 8, ms: 1000 }, 4: { n: 20, ms: 0 } };
  const nval = id => { const v = val(id).trim(); return v === '' ? undefined : Number(v); };
  const dmCfg = () => ({ c: val('dm_c').trim() || '168', scope: val('dm_sc') || 'const', centres: nval('dm_ce'), streams: nval('dm_st'), turnout: nval('dm_tu'), closeness: nval('dm_cl'), anomaly: nval('dm_an'), tallyErr: nval('dm_ta'), chaos: nval('dm_ch'), manual: nval('dm_ma'), mca: !!($('#dm_mca') || {}).checked });
  const dmRow = x => `<div class="rank" style="grid-template-columns:1fr auto"><span><b>${esc(x.e)}</b> ${esc(x.name)} ${chip(x.state, x.state === 'open' ? 'ok' : '')}<br><progress id="dmp_${x.e}" max="${x.tot || 1}" value="${x.cur}" style="width:16rem"></progress> <small class="mut" id="dmt_${x.e}">${x.cur}/${x.tot} results${x.ex ? ` · ${x.ex} excluded` : ''}</small></span>
    <span>${x.state === 'open' && x.run !== 'done' ? (dm.run[x.e] ? `<button class="btn" data-act="dmPause" data-e="${x.e}">Pause</button>` : `<button class="btn pri" data-act="dmRun" data-e="${x.e}">Run</button>`) : ''}${x.state !== 'sealed' ? `<button class="btn" data-act="dmFinish" data-e="${x.e}">Finish &amp; seal</button>` : ''}<button class="btn" data-act="dmTv" data-e="${x.e}">📺 Big screen</button><button class="btn" data-act="dmReset" data-e="${x.e}">Wipe</button></span></div>`;
  async function dmList() {
    if (!$('#rdm')) return;
    try { const l = await api('/root/demo', { action: 'list' }); $('#rdm').innerHTML = (l.rows.length ? l.rows.map(dmRow).join('') : '<span>No demo running.</span>') + `<div class="mut mt">Today: ${l.used}/${l.cap} simulated results used (free-tier guard) · up to ${l.max} demos at once${l.rows.length ? ' · <button class="btn" data-act="dmWipeAll">wipe all demo data</button>' : ''}</div>`; }
    catch (e) { $('#rdm').innerHTML = `<div class="note r">${esc(e.message)}</div>`; }
  }
  function dmGo(e) {
    if (dm.run[e]) return; dm.run[e] = 1;
    const tick = async () => {
      if (!dm.run[e] || D.curPath !== '/results/root') { dm.run[e] = 0; return; }
      const lv = INT[val('dm_int')] || INT[2];
      try {
        const r = await api('/root/demo', { action: 'step', e, n: lv.n }, { retries: 0 });
        const b = $('#dmp_' + e), t = $('#dmt_' + e); if (b) b.value = r.cur; if (t) t.textContent = `${r.cur}/${r.tot} results${r.chaos ? ' · chaos: ' + r.chaos : ''}`;
        if (r.run !== 'run') { dm.run[e] = 0; D.toast('Demo finished: close and seal it, or wipe it'); dmList(); return; }
      } catch (x) { dm.run[e] = 0; err(x); dmList(); return; }
      setTimeout(tick, lv.ms);
    };
    tick();
  }
  D.act('dmStart', el => run(async () => { const r = await api('/root/demo', { action: 'start', type: el.dataset.t, ...dmCfg() }); D.toast(`Demo ${r.e} ready: ${r.tot} results (≈${r.est.firestoreWrites} Firestore writes)`); await dmList(); dmGo(r.e); }));
  D.act('dmRun', el => { dmGo(el.dataset.e); dmList(); });
  D.act('dmPause', el => { dm.run[el.dataset.e] = 0; dmList(); });
  D.act('dmFinish', el => { if (!confirm('Close and seal this demo election?')) return; dm.run[el.dataset.e] = 0; run(async () => { await api('/root/demo', { action: 'finish', e: el.dataset.e }); await dmList(); }, 'Demo closed and sealed'); });
  D.act('dmReset', el => { if (!confirm('Wipe this demo completely? (real elections are never touched)')) return; dm.run[el.dataset.e] = 0; run(async () => { await api('/root/demo', { action: 'reset', e: el.dataset.e }, { timeout: 60000 }); await dmList(); scrLoad(); }, 'Wiped'); });
  D.act('dmWipeAll', () => { if (!confirm('Wipe ALL demo data? (real elections are never touched)')) return; Object.keys(dm.run).forEach(k => { dm.run[k] = 0; }); run(async () => { await api('/root/demo', { action: 'reset', all: true }, { timeout: 60000 }); await dmList(); scrLoad(); }, 'All demo data wiped'); });
  D.act('dmTv', el => run(async () => { const r = await api('/root/screen', { action: 'create', nm: 'Demo screen', e: el.dataset.e }); showLink(r); scrLoad(); }));

  const sc = { tok: {} }, link = t => `${location.origin}/screen.html#k=${t}`;
  const scrCardHTML = () => sec('Big screens (TV, projector, HDMI laptop)', `
    <div class="note">A screen link is secret, shows <b>one device at a time</b>, and only ever shows results. Cable: open the link on a laptop wired to the TV. Wireless: send the link to the TV's browser. Kick the device, switch the link off, or get a fresh link at any time.</div>
    <div class="row mt">${inp('sc_nm', 'screen name', 12)}<select id="sc_e"><option value="">Auto: latest open election</option></select>${inp('sc_r', 'pin one race (blank = rotate)', 14)}${nv('sc_h', 'Valid hours', 24, 3)}<button class="btn pri" data-act="scNew">Create link</button></div>
    <div id="rsl" class="mt"></div><div id="rsp" class="mt"></div><div id="rsc" class="mt mut">Loading…</div>`);
  function showLink(r) {
    sc.tok[r.id] = r.token; const l = link(r.token);
    $('#rsl').innerHTML = `<div class="note g"><b>Link (shown once):</b><br><code style="word-break:break-all;font-size:1.05em">${esc(l)}</code><div class="row mt"><button class="btn pri" data-act="scCopy" data-id="${r.id}">Copy link</button><button class="btn" data-act="scOpen" data-id="${r.id}">Open here (HDMI / cable)</button></div><div class="mut">Valid ${r.hours} h. Lost it? Press “New link” on the row below.</div></div>`;
  }
  async function scrLoad() {
    if (!$('#rsc')) return;
    try {
      const [l, el] = await Promise.all([api('/root/screen', { action: 'list' }), api('/admin/results/election', { action: 'list' })]); const sel = $('#sc_e');
      if (sel && sel.options.length < 2) el.rows.forEach(x => { const o = document.createElement('option'); o.value = x.e; o.textContent = `${x.e} · ${x.name}`; sel.appendChild(o); });
      $('#rsp').innerHTML = `<div class="card"><b>Positions streaming (everywhere)</b><div class="mut">Untick a position to stop building and serving it on every big screen and the public live pages: saves cost. Result entry carries on as normal.</div><div class="row mt">${l.positions.map(p => `<label class="mut"><input type="checkbox" class="posck" data-k="${p.k}" ${l.off[p.k] ? '' : 'checked'}> ${esc(p.label)}</label>`).join('')}<button class="btn pri" data-act="posSave">Save</button></div></div>`;
      const ctl = x => { const rs = l.races[x.eff] || []; return `<div class="row mt"><label class="mut">Show <select data-change="scRace" data-id="${x.id}"><option value="">Auto: by importance, rotating</option>${rs.map(r => `<option value="${esc(r.r)}" ${x.r === r.r ? 'selected' : ''}>${esc(r.pos)}${r.off ? ' (switched off)' : ''}</option>`).join('')}</select></label>
        <label class="mut"><input type="checkbox" data-act="scUnder" data-id="${x.id}" ${x.u ? 'checked' : ''}> Lower races below (MP under Governor, MCAs under MP)</label>
        <label class="mut">Change every <select data-change="scSec" data-id="${x.id}">${[10, 15, 20, 30, 45, 60].map(n => `<option value="${n}" ${x.sec === n ? 'selected' : ''}>${n}s</option>`).join('')}</select></label>
        <button class="btn ${x.hold ? 'pri' : ''}" data-act="scHold" data-id="${x.id}" data-h="${x.hold ? 0 : 1}">${x.hold ? 'Standby ON: show results' : 'Standby screen'}</button></div>`; };
      $('#rsc').innerHTML = l.rows.length ? l.rows.map(x => `<div class="card mb"><div class="rank" style="grid-template-columns:1fr auto"><span><b>${esc(x.nm)}</b> ${chip(x.st === 'active' ? (x.inUse ? 'IN USE' : 'READY') : x.st.toUpperCase(), x.st === 'active' ? 'ok' : 'bad')} <small class="mut">${esc(x.e || 'auto: latest open election')} · until ${new Date(x.exp).toLocaleString('en-KE', { dateStyle: 'short', timeStyle: 'short' })}</small></span><span>
        ${sc.tok[x.id] && x.st === 'active' ? `<button class="btn" data-act="scCopy" data-id="${x.id}">Copy</button><button class="btn" data-act="scOpen" data-id="${x.id}">Open here</button>` : ''}${x.st === 'active' ? `<button class="btn" data-act="scKick" data-id="${x.id}">Kick device</button><button class="btn" data-act="scNewLink" data-id="${x.id}">New link</button><button class="btn" data-act="scRevoke" data-id="${x.id}">Switch off</button>` : ''}</span></div>${x.st === 'active' ? ctl(x) : ''}</div>`).join('') + '<div class="mt"><button class="btn" data-act="scPurge">remove old links</button></div>' : 'No screen links yet.';
    } catch (e) { $('#rsc').innerHTML = `<div class="note r">${esc(e.message)}</div>`; }
  }
  const scSet = (id, o, m) => run(async () => { await api('/root/screen', { action: 'set', id, ...o }); scrLoad(); }, m || 'Screen updated within a few seconds');
  D.act('scRace', el => scSet(el.dataset.id, { r: el.value }));
  D.act('scSec', el => scSet(el.dataset.id, { sec: Number(el.value) }));
  D.act('scUnder', el => scSet(el.dataset.id, { u: el.checked }));
  D.act('scHold', el => scSet(el.dataset.id, { hold: el.dataset.h === '1' }));
  D.act('posSave', () => run(async () => { const off = [...document.querySelectorAll('.posck')].filter(x => !x.checked).map(x => x.dataset.k); await api('/root/screen', { action: 'posOff', off }); scrLoad(); }, 'Saved: switched-off positions stop streaming within seconds'));
  const copy = t => (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t).then(() => D.toast('Link copied')).catch(() => prompt('Copy this link', t)) : prompt('Copy this link', t));
  D.act('scNew', () => run(async () => { const r = await api('/root/screen', { action: 'create', nm: val('sc_nm'), e: val('sc_e'), r: val('sc_r').trim(), hours: Number(val('sc_h')) || 24 }); showLink(r); scrLoad(); }));
  D.act('scCopy', el => copy(link(sc.tok[el.dataset.id])));
  D.act('scOpen', el => { window.open(link(sc.tok[el.dataset.id]), '_blank'); });
  D.act('scKick', el => run(async () => { await api('/root/screen', { action: 'kick', id: el.dataset.id }); scrLoad(); }, 'Device kicked: the next device can take the seat'));
  D.act('scRevoke', el => { if (!confirm('Switch this link off for good? The screen goes blank on its next refresh.')) return; run(async () => { await api('/root/screen', { action: 'revoke', id: el.dataset.id }); delete sc.tok[el.dataset.id]; scrLoad(); }, 'Link switched off'); });
  D.act('scNewLink', el => run(async () => { const r = await api('/root/screen', { action: 'rotate', id: el.dataset.id }); delete sc.tok[el.dataset.id]; showLink(r); scrLoad(); }, 'Old link is dead; new link below'));
  D.act('scPurge', () => run(async () => { await api('/root/screen', { action: 'purge' }); scrLoad(); }));

  /* ================= big screen ================= */
  const tv = { i: 0, stop: [] };
  const STAFF = () => ['root', 'special', 'tally'].includes(D.role());
  const getPub = p => api(p, null, { method: 'GET', auth: STAFF() });
  function tvHTML(L) {
    if (!L) return '<div class="tv"><div class="c mut" style="align-self:center;font-size:2vw">Connecting…</div></div>';
    const top = L.nodes[L.level] && L.nodes[L.level][L.code], cn = Object.fromEntries(L.cands.map(c => [c.id, c])), rows = top ? top.cands.slice().sort((a, b) => b.v - a.v) : [];
    const wards = Object.entries(L.nodes.w || {}).sort((a, b) => a[0].localeCompare(b[0]));
    const tl = []; for (const lv of ['c', 'w', 'k']) for (const [cd, t] of Object.entries((L.tally || {})[lv] || {})) tl.push([lv, cd, t]);
    return `<div class="tv"><div class="hd">${D.logoImg ? D.logoImg('logo') : ''}<b>${esc(tv.meta.name)}</b> ${tyBadge(tv.meta.type)}<span style="margin-left:auto" class="live">● LIVE</span><span class="mut" style="font-size:1.6vw" id="clk"></span></div>
    <div style="padding:0 1.5vw"><div style="font-size:2.6vw;font-weight:900">${esc(L.pos)}</div><div class="mut" style="font-size:1.4vw">Stations reporting <b>${top ? top.n : 0} / ${top ? top.N : 0}</b> · turnout ${P(top && top.turnout)} of registered at reporting stations · ${P(top && top.turnoutAll)} of all registered</div><div class="rbar" style="margin:.6vw 0"><i style="width:${top && top.N ? top.n * 100 / top.N : 0}%"></i></div></div>
    <div class="rtv"><div class="card">${rows.map((r, i) => `<div style="margin:.8vw 0"><div style="display:flex;justify-content:space-between;align-items:baseline"><span class="cn">${i === 0 && r.v ? '👑 ' : ''}${esc(cn[r.id].n)} <small>${esc(cn[r.id].p)}${cn[r.id].own ? ' · OURS' : ''}</small></span><span class="pc">${P(r.ofValid)}</span></div><div class="rbar ${cn[r.id].own ? 'own' : ''}"><i style="width:${(r.ofValid || 0) * 100}%"></i></div><small><b>${fmt(r.v)}</b> votes · ${P(r.ofCast)} of cast · ${P(r.ofReg)} of registered (reporting) · ${P(r.ofRegAll)} of all registered</small></div>`).join('')}</div>
    <div><div class="card"><h3>Wards</h3>${wards.map(([cd, w]) => { const l = w.cands.slice().sort((a, b) => b.v - a.v)[0]; return `<div class="rank" style="grid-template-columns:1fr auto auto"><span>${esc(wardName(cd))}</span><small>${w.n}/${w.N}</small><b>${l && l.v ? esc(cn[l.id].n.split(' ')[0]) + ' ' + P(l.ofValid) : '–'}</b></div>`; }).join('') || '<span class="mut">—</span>'}</div>
    ${tl.length ? `<div class="card mt"><h3>Tally officers vs stations</h3>${tl.map(([lv, cd, t]) => `<div class="rank" style="grid-template-columns:1fr auto"><span>${lv === 'w' ? esc(wardName(cd)) : lv === 'c' ? 'Constituency ' + esc(cd) : 'County ' + esc(cd)} <small class="mut">${t.partial ? 'stations still reporting' : ''}</small></span>${t.diff.match ? chip('MATCH', 'ok') : chip('DIFF cast ' + (t.diff.cast > 0 ? '+' : '') + t.diff.cast, t.partial ? 'warn' : 'bad')}</div>${t.diff.match ? '' : `<small class="mut">${L.cands.filter(c => t.diff.v[c.id]).map(c => esc(c.n.split(' ')[0]) + ' ' + (t.diff.v[c.id] > 0 ? '+' : '') + t.diff.v[c.id]).join(' · ')}</small>`}`).join('')}</div>` : ''}</div></div>
    <div class="tk"><span>Ledger #${L.head.seq} · ${esc(String(L.head.hash || '').slice(0, 16))} · ${(L.feed || []).map(f => esc(f.p)).join(' ● ')}</span></div></div>`;
  }
  async function tvLoad() {
    const q = D.cur().q; if (D.curPath !== '/tv/results') return;
    try {
      if (!tv.meta) { tv.meta = await getPub('/public/results/meta?e=' + encodeURIComponent(q.e)); }
      const rs = tv.meta.races.map(x => x.r), r = q.r || rs[tv.i % rs.length];
      tv.L = await getPub(`/public/results/live?e=${encodeURIComponent(q.e)}&r=${r}`);
      const m = $('#main'); if (m && D.curPath === '/tv/results') { m.innerHTML = tvHTML(tv.L); const c = $('#clk'); if (c) c.textContent = new Date().toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }); }
    } catch (e) { /* keep last frame; show message only if nothing yet */ if (!tv.L && $('#main')) $('#main').innerHTML = `<div class="tv"><div class="c" style="align-self:center;font-size:2vw">${esc(e.message)}</div></div>`; }
  }
  D.view('/tv/results', {
    bare: true,
    render() { return tvHTML(null); },
    async mount(root, q) {
      tv.stop.forEach(f => { try { f(); } catch (e) { /* ignore */ } }); tv.stop = []; tv.meta = null; tv.L = null; tv.i = 0; tv.seq = -1;
      if (!q.e) { $('#main').innerHTML = '<div class="tv"><div class="c" style="align-self:center;font-size:2vw">Add ?e=ELECTION_ID to the address</div></div>'; return; }
      await tvLoad();
      const poll = setInterval(tvLoad, STAFF() && D.backend.watch ? 20000 : 4000), rot = setInterval(() => { if (!q.r && tv.meta) { tv.i++; tvLoad(); } }, 15000);
      tv.stop.push(() => clearInterval(poll), () => clearInterval(rot));
      if (STAFF() && D.backend.watch) { const un = await D.backend.watch(`res/${q.e}/head`, h => { if (h && h.seq !== tv.seq) { tv.seq = h.seq; tvLoad(); } }); tv.stop.push(un); }   // instant refresh on every sealed result, no polling cost
      const guard = setInterval(() => { if (D.curPath !== '/tv/results') { tv.stop.forEach(f => { try { f(); } catch (e) { /* ignore */ } }); clearInterval(guard); } }, 2000);
    }
  });
})();

/* Election setup wizard: plain choices, no JSON, no codes. The server turns them into races, ids and rosters. Root creates; special can check. */
(function () {
  const D = window.DCP, $ = D.$, esc = D.esc, fmt = D.fmt;
  const api = (p, b, o) => (D.backend.rapi ? D.backend.rapi(p, b, o) : Promise.reject(new Error('Needs the live backend')));
  const setup = b => api('/admin/results/setup', b);
  const err = x => D.toast(x && x.message ? x.message : 'Failed');
  const run = async (fn, ok) => { try { const r = await fn(); if (ok) D.toast(ok); return r; } catch (e) { err(e); } };
  const chip = (t, c) => `<span class="rchip ${c || ''}">${esc(t)}</span>`;
  const sec = (n, t, b, h) => `<div class="card mb"><h3><span class="rchip ok">${n}</span> ${t}</h3>${h ? `<div class="mut mb">${h}</div>` : ''}${b}</div>`;
  const W = { meta: null, type: 'primary', name: '', consts: {}, pos: { pres: false, gov: false, sen: false, wr: false, mp: true, mca: true }, lines: {}, from: '', photo: true, ns: 1, e: '', chk: null, cE: '', cC: '', cText: '', cMode: 'merge', cPrev: null, grid: null, rd: null, wE: '', wRows: null };
  const isRoot = () => D.role() === 'root';
  const nCons = () => Object.keys(W.consts).filter(c => W.consts[c]);
  const consOf = c => W.meta.consts.find(x => x.c === c);
  const raceList = () => {       // what the candidate boxes must cover, derived from the ticks
    const out = [], cs = nCons().map(consOf), ks = [...new Set(cs.map(c => c.k))];
    if (W.pos.pres) out.push({ k: 'pres', cd: 'KE', t: 'President', g: 'National' });
    for (const k of ['gov', 'sen', 'wr']) if (W.pos[k]) for (const kc of ks) out.push({ k, cd: kc, t: W.meta.positions.find(p => p.k === k).label, g: 'County: ' + cs.find(c => c.k === kc).kn });
    if (W.pos.mp) for (const c of cs) out.push({ k: 'mp', cd: c.c, t: 'MP', g: 'Constituency: ' + c.n });
    if (W.pos.mca) for (const c of cs) for (const w of c.wards) out.push({ k: 'mca', cd: w.w, t: 'MCA', g: 'Wards of ' + c.n, n: w.n });
    return out.map(r => ({ ...r, id: r.k === 'pres' ? 'pres' : r.k + r.cd }));
  };
  const payload = () => ({ type: W.type, name: W.name, consts: nCons(), fromPrimary: W.type === 'general' ? W.from : '', opts: { photo: W.photo, ns: W.ns }, races: raceList().map(r => ({ k: r.k, cd: r.cd, lines: W.lines[r.id] || '' })).filter(r => r.lines.trim() || W.type === 'general') });
  const drafts = () => (W.meta ? W.meta.elections.filter(x => x.state === 'draft') : []);

  function html() {
    if (!W.meta) return '<div class="card c mut">Loading…</div>';
    const m = W.meta, gen = W.type === 'general', rl = raceList(), prim = m.elections.filter(x => x.type === 'primary');
    let h = sec(1, 'New election', `
      <div class="row"><button class="btn ${gen ? '' : 'pri'}" data-act="swType" data-t="primary">Party primary</button><button class="btn ${gen ? 'pri' : ''}" data-act="swType" data-t="general">General election (August)</button></div>
      <div class="row mt"><input data-f="name" value="${esc(W.name)}" placeholder="Name (optional, made for you)" style="width:22rem"></div>
      <div class="mt"><b>Where</b> <a href="#" data-act="swAll">select all</a><div class="row mt">${m.consts.map(c => `<label class="mut"><input type="checkbox" data-act="swConst" data-c="${c.c}" ${W.consts[c.c] ? 'checked' : ''}> ${esc(c.n)}</label>`).join('')}</div></div>
      <div class="mt"><b>Positions</b><div class="row mt">${m.positions.map(p => `<label class="mut"><input type="checkbox" data-act="swPos" data-k="${p.k}" ${W.pos[p.k] ? 'checked' : ''}> ${esc(p.label)}</label>`).join('')}</div></div>
      <div class="row mt"><label class="mut"><input type="checkbox" data-act="swPhoto" ${W.photo ? 'checked' : ''}> Agents must photograph the signed form</label><label class="mut">Streams per centre <input data-f="ns" value="${W.ns}" inputmode="numeric" style="width:3rem"></label></div>
      <div class="mut mt">One station and one agent per centre: leave streams at 1.</div>`);
    if (!nCons().length) return h + '<div class="note mt">Tick at least one constituency to continue.</div>';
    h += sec(2, 'Candidates', `${gen ? `<div class="row mb"><b>Our candidates come from</b><select data-change="swFrom"><option value="">(none: type them)</option>${prim.map(x => `<option value="${x.e}" ${W.from === x.e ? 'selected' : ''}>${esc(x.name)} (${x.e})</option>`).join('')}</select></div><div class="mut mb">Primary winners are added as our candidate automatically. Type only the rivals, one per line as <b>Name, Party</b>.</div>` : '<div class="mut mb">One aspirant per line.</div>'}` +
      (rl.length ? (() => { let g = '', last = ''; for (const r of rl) { if (r.g !== last) { if (last.startsWith('Wards')) g += '</details>'; g += r.g.startsWith('Wards') ? `<details class="mt"><summary><b>${esc(r.g)}</b></summary>` : `<div class="mt"><b>${esc(r.g)}</b></div>`; last = r.g; } g += `<div class="mt"><label class="mut">${esc(r.n || r.t)}</label><textarea data-l="${r.id}" rows="3" style="width:100%" placeholder="${gen ? 'Rival Name, Party' : 'Aspirant name'}">${esc(W.lines[r.id] || '')}</textarea></div>`; } return g + (last.startsWith('Wards') ? '</details>' : ''); })() : '<div class="note">Tick a position above.</div>'));
    const c = W.chk;
    h += sec(3, 'Review and create', `<div class="row"><button class="btn" data-act="swCheck">Check</button>${isRoot() ? `<button class="btn pri" data-act="swSave">${W.e ? 'Update draft' : 'Create election'}</button>` : '<span class="mut">Only root can create.</span>'}</div>` +
      (c ? `<div class="mt"><b>${esc(c.name)}</b>: ${c.races} races, ${c.candidates} candidates ${c.filled && c.filled.length ? chip(c.filled.length + ' primary winners added', 'ok') : ''}</div>${(c.warnings || []).map(x => `<div class="note r mt">${esc(x)}</div>`).join('')}${c.warnings && c.warnings.length && isRoot() ? '<div class="mt"><button class="btn" data-act="swSave" data-force="1">Create anyway (skip those races)</button></div>' : ''}` : '') + (W.e ? `<div class="note g mt">Saved as draft <b>${esc(W.e)}</b>. Next: add the polling centres below.</div>` : ''));
    h += centresCard(); h += winnersCard(); return h;
  }
  function centresCard() {
    const dr = drafts(); if (!dr.length) return sec(4, 'Polling centres and registered voters', '<div class="mut">Create a draft election first.</div>');
    if (!W.cE || !dr.some(x => x.e === W.cE)) W.cE = (W.e && dr.some(x => x.e === W.e) ? W.e : dr[0].e);
    const el = dr.find(x => x.e === W.cE), cons = el.consts.map(consOf); if (!W.cC || !el.consts.includes(W.cC)) W.cC = el.consts[0];
    const p = W.cPrev;
    return sec(4, 'Polling centres and registered voters', `
      <div class="row"><select data-change="cpEl">${dr.map(x => `<option value="${x.e}" ${x.e === W.cE ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><select data-change="cpC">${cons.map(c => `<option value="${c.c}" ${c.c === W.cC ? 'selected' : ''}>${esc(c.n)}</option>`).join('')}</select></div>
      <div class="mut mt">Paste or upload the IEBC list: one centre per line, <b>centre name, ward, registered voters</b> (any order, tab or comma). Codes and ids are made for you; turnout and totals are worked out automatically.</div>
      <textarea data-f="cText" rows="6" style="width:100%" placeholder="Naivasha Primary School, Biashara, 612">${esc(W.cText)}</textarea>
      <div class="row mt"><input type="file" id="cf" accept=".csv,.txt,.tsv"><label class="mut"><input type="radio" name="cm" data-act="cpMode" data-m="merge" ${W.cMode === 'merge' ? 'checked' : ''}> add and update</label><label class="mut"><input type="radio" name="cm" data-act="cpMode" data-m="replace" ${W.cMode === 'replace' ? 'checked' : ''}> replace all</label><button class="btn" data-act="cpCheck">Check</button><button class="btn pri" data-act="cpSave">Save centres</button></div>
      ${p ? `<div class="mt">${p.errors && p.errors.length ? p.errors.slice(0, 8).map(x => `<div class="note r">${esc(x.msg)}</div>`).join('') : chip('Looks good', 'ok')} <b>${fmt(p.centres)}</b> centres, <b>${fmt(p.registered)}</b> registered voters${Object.entries(p.wards || {}).length ? '<div class="mut">' + Object.entries(p.wards).map(([w, s]) => `${esc(wn(w))}: ${s.n} centres, ${fmt(s.reg)}`).join(' &middot; ') + '</div>' : ''}</div>` : ''}
      <div class="row mt"><button class="btn" data-act="cpGrid">Edit saved centres</button><button class="btn" data-act="cpReady">Ready to open?</button></div>
      ${W.grid ? gridHTML() : ''}${W.rd ? readyHTML() : ''}`, 'Do this after the IEBC announcement. You can come back and change numbers until you open the election.');
  }
  const wn = w => { for (const c of W.meta.consts) { const x = c.wards.find(k => k.w === w); if (x) return x.n; } return w; };
  const gridHTML = () => `<div class="mt"><b>Saved centres</b> (change a number, then Save changes)<table class="tbl" style="width:100%"><tr><th>Centre</th><th>Ward</th><th>Registered</th><th>Streams</th></tr>${W.grid.map((r, i) => `<tr><td>${esc(r.n)}</td><td>${esc(wn(r.w))}</td><td><input data-g="${i}" data-gf="reg" value="${r.reg}" inputmode="numeric" style="width:5rem"></td><td><input data-g="${i}" data-gf="ns" value="${r.ns || 1}" inputmode="numeric" style="width:3rem"></td></tr>`).join('')}</table><button class="btn pri mt" data-act="cpGridSave">Save changes</button></div>`;
  const readyHTML = () => { const r = W.rd; return `<div class="mt"><b>${esc(r.name)}</b>: ${r.races} races${r.consts.map(c => `<div>${c.centres ? chip('OK', 'ok') : chip('MISSING', 'bad')} ${esc(c.n)}: ${fmt(c.centres)} centres, ${fmt(c.registered)} registered${c.emptyWards.length ? `<div class="mut">No centres yet in: ${esc(c.emptyWards.join(', '))}</div>` : ''}</div>`).join('')}${isRoot() ? `<div class="mt"><button class="btn ${r.ok ? 'pri' : ''}" data-act="cpOpen" ${r.ok ? '' : 'disabled'}>Open election for results</button> <span class="mut">After this, centres and candidates are locked.</span></div>` : ''}</div>`; };
  function winnersCard() {
    const prim = W.meta.elections.filter(x => x.type === 'primary' && x.state !== 'draft'); if (!prim.length) return sec(5, 'Primary winners', '<div class="mut">Winners appear here once a primary is closed.</div>');
    if (!W.wE) W.wE = prim[0].e; const rows = W.wRows;
    return sec(5, 'Primary winners', `<div class="row"><select data-change="wpEl">${prim.map(x => `<option value="${x.e}" ${x.e === W.wE ? 'selected' : ''}>${esc(x.name)} (${x.state})</option>`).join('')}</select>${isRoot() ? '<button class="btn" data-act="wpCompute">Recalculate</button>' : ''}</div>` +
      (rows ? `<table class="tbl mt" style="width:100%"><tr><th>Race</th><th>Winner</th><th>Votes</th><th>Share</th><th>Lead</th><th></th></tr>${rows.map(w => `<tr><td>${esc(w.pos)}</td><td>${w.n ? `<b>${esc(w.n)}</b>` : chip(w.tie ? 'TIE / no votes' : '-', 'bad')}</td><td>${fmt(w.v)}</td><td>${(w.pct * 100).toFixed(1)}%</td><td>${fmt(w.margin)}</td><td>${chip(w.st === 'confirmed' ? 'confirmed' : w.final ? 'final count' : 'counting', w.st === 'confirmed' ? 'ok' : '')}${isRoot() && w.n && w.st !== 'confirmed' ? `<button class="btn xs" data-act="wpConfirm" data-r="${w.r}">Confirm</button>` : ''}${isRoot() ? `<button class="btn xs" data-act="wpPick" data-r="${w.r}">Change</button>` : ''}</td></tr>`).join('')}</table><div class="mut mt">Winners are carried into the general election automatically when you pick this primary in step 2.</div>` : '<div class="mt mut">Loading…</div>'), 'Tracked automatically when a primary is closed or sealed.');
  }
  const paint = () => { const el = $('#sw'); if (!el) return; const y = window.scrollY; el.innerHTML = html(); window.scrollTo(0, y); };
  const load = async () => { W.meta = await setup({ action: 'meta' }); if (!Object.keys(W.consts).length && W.meta.consts.find(c => c.c === '168')) W.consts['168'] = true; paint(); };

  D.view('/results/setup', {
    render() { const g = D.needAdmin('results'); if (g) return g; if (!['root', 'special'].includes(D.role())) return '<div class="note r">Not for your role</div>'; return `<h2 style="margin-top:16px">Election setup</h2>${D.adminNav()}<div class="mut mb">Choose, paste, confirm. The system does the coding. <a href="#/results/root">Control room</a></div><div id="sw"><div class="card c mut">Loading…</div></div>`; },
    async mount() {
      try { await load(); } catch (e) { err(e); return; }
      const root = $('#sw');
      root.addEventListener('input', ev => { const t = ev.target; if (t.dataset.l) W.lines[t.dataset.l] = t.value; else if (t.dataset.f === 'name') W.name = t.value; else if (t.dataset.f === 'ns') W.ns = Math.min(40, Math.max(1, parseInt(t.value, 10) || 1)); else if (t.dataset.f === 'cText') W.cText = t.value; else if (t.dataset.g != null && W.grid) W.grid[+t.dataset.g][t.dataset.gf] = parseInt(t.value, 10) || 0; });
      root.addEventListener('change', ev => { const t = ev.target; if (t.id === 'cf' && t.files && t.files[0]) { const fr = new FileReader(); fr.onload = () => { W.cText = String(fr.result || '').slice(0, 400000); W.cPrev = null; paint(); }; fr.readAsText(t.files[0]); } });
    }
  });
  const on = (n, f) => D.act(n, (el, ev) => { f(el, ev); });
  on('swType', el => { W.type = el.dataset.t; W.chk = null; paint(); });
  on('swConst', el => { W.consts[el.dataset.c] = el.checked; W.chk = null; paint(); });
  on('swAll', (el, ev) => { if (ev && ev.preventDefault) ev.preventDefault(); const all = W.meta.consts.every(c => W.consts[c.c]); W.meta.consts.forEach(c => { W.consts[c.c] = !all; }); paint(); });
  on('swPos', el => { W.pos[el.dataset.k] = el.checked; W.chk = null; paint(); });
  on('swPhoto', el => { W.photo = el.checked; });
  on('swFrom', el => { W.from = el.value; W.chk = null; paint(); });
  on('swCheck', () => run(async () => { W.chk = await setup({ action: 'check', ...payload() }); paint(); }));
  on('swSave', el => { if (!confirm('Create this election as a draft? You can still change it until you open it.')) return; run(async () => { const r = await setup({ action: 'save', ...payload(), e: W.e, force: el.dataset.force === '1' }); W.e = r.e; W.chk = r; await load(); W.cE = r.e; paint(); }, 'Saved'); });
  on('cpEl', el => { W.cE = el.value; W.cC = ''; W.cPrev = null; W.grid = null; W.rd = null; paint(); });
  on('cpC', el => { W.cC = el.value; W.cPrev = null; W.grid = null; paint(); });
  on('cpMode', el => { W.cMode = el.dataset.m; });
  const cbody = () => ({ e: W.cE, c: W.cC, text: W.cText, mode: W.cMode });
  on('cpCheck', () => run(async () => { W.cPrev = await setup({ action: 'centresCheck', ...cbody() }); paint(); }));
  on('cpSave', () => run(async () => { W.cPrev = await setup({ action: 'centresSave', ...cbody() }); W.cText = ''; W.grid = null; W.rd = null; paint(); }, 'Centres saved'));
  on('cpGrid', () => run(async () => { const r = await api('/admin/results/roster', { e: W.cE, c: W.cC }); W.grid = Object.entries(r.rows).map(([st, x]) => ({ st, ...x })).sort((a, b) => (a.st < b.st ? -1 : 1)); paint(); }));
  on('cpGridSave', () => run(async () => { W.cPrev = await setup({ action: 'centresSave', e: W.cE, c: W.cC, rows: W.grid }); paint(); }, 'Saved'));
  on('cpReady', () => run(async () => { W.rd = await setup({ action: 'ready', e: W.cE }); paint(); }));
  on('cpOpen', () => { if (!confirm('Open this election for results? Centres and candidates are locked from now on.')) return; run(async () => { await api('/admin/results/election', { action: 'open', e: W.cE }); W.rd = null; await load(); }, 'Election is open'); });
  const wload = async () => { W.wRows = (await setup({ action: 'winners', e: W.wE })).rows; paint(); };
  on('wpEl', el => { W.wE = el.value; W.wRows = null; paint(); run(wload); });
  on('wpCompute', () => run(async () => { W.wRows = (await setup({ action: 'winnersCompute', e: W.wE })).rows; paint(); }, 'Recalculated'));
  on('wpConfirm', el => run(async () => { await setup({ action: 'winnerSet', e: W.wE, r: el.dataset.r }); await wload(); }, 'Confirmed'));
  on('wpPick', el => run(async () => { const g = await api('/admin/results/election', { action: 'get', e: W.wE }), race = g.election.races[el.dataset.r], list = race.cands.map((c, i) => `${i + 1}. ${c.n}`).join('\n'), n = parseInt(prompt(`Winner of ${race.pos}? Type the number:\n${list}`), 10); if (!n || !race.cands[n - 1]) return; await setup({ action: 'winnerSet', e: W.wE, r: el.dataset.r, cid: race.cands[n - 1].id }); await wload(); }, 'Winner set'));
  const wr0 = D.views['/results/setup'].mount; D.views['/results/setup'].mount = async function () { await wr0.apply(this, arguments); if (W.meta && W.meta.elections.some(x => x.type === 'primary' && x.state !== 'draft')) { W.wE = W.wE || W.meta.elections.find(x => x.type === 'primary' && x.state !== 'draft').e; run(wload); } };
})();

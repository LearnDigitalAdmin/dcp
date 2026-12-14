/* Opinion polls UI: landing section + #/polls (members, public), #/admin/polls (root/special), #/tv/polls (big screen, staff sign-in).
 * Results are only ever shown from what the server returns after a ballot exists: the browser never decides who may see numbers. */
(function () {
  const D = window.DCP, $ = D.$, $$ = D.$$, esc = D.esc, fmt = D.fmt, S = window.DCPShared, PL = S.poll;
  if (!D.backend || !D.backend.pollsPublic) return;           // demo build: no polls backend
  const P = { data: null, at: 0, busy: null, sel: {}, loading: false };
  const dshort = ms => new Date(ms).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' });
  const fail = (e, ctx) => D.toast((e.message || 'Failed') + ' (Ref ' + D.errRef(e, ctx) + ')', true);

  /* ---------------- members & public ---------------- */
  async function load(force) {
    if (P.loading || (!force && P.data && Date.now() - P.at < 45000)) return;
    P.loading = true;
    try { const s = D.state.session; P.data = s && s.role === 'member' ? await D.backend.pollsMine() : await D.backend.pollsPublic(); P.at = Date.now(); }
    catch (e) { if (e.code !== 'FEATURE_OFF') D.errRef(e, 'polls-load'); P.data = { polls: [], teasers: [] }; P.at = Date.now(); }
    P.loading = false; paint();
  }
  const optRow = (p, o, on) => `<label class="opt ${on ? 'on' : ''}"><input type="radio" name="po_${p.pid}" value="${o.id}" data-change="pollPick" data-pid="${p.pid}" ${on ? 'checked' : ''}>${o.aid && o.photoV ? `<img class="av" src="${esc(D.backend.photoUrl(o))}" alt="" loading="lazy">` : ''}<span>${esc(o.label)}</span></label>`;
  function resHTML(p) {
    const r = p.res; if (!r) return '';
    if (r.hidden === 'blackout') return '<div class="note mt">Results are hidden during the legal blackout around election days. They return afterwards.</div>';
    if (r.hidden === 'off') return '<div class="note mt">Results are paused by HQ for now.</div>';
    const mx = Math.max(1, ...r.rows.map(x => x.n));
    return r.rows.map(x => `<div class="mt"><div class="row between nowrap"><span>${x.id === p.mine ? '✔ ' : ''}${esc(x.label)}</span><b>${x.pct}% <span class="mut sm">${fmt(x.n)}</span></b></div><div class="barx"><i style="width:${Math.max(2, x.n * 100 / mx)}%"></i></div></div>`).join('') + `<div class="mut sm mt">${fmt(r.n)} vote${r.n === 1 ? '' : 's'} so far</div>`;
  }
  function card(p) {
    const open = p.phase === 'open', voted = !!p.mine, can = voted && Date.now() >= p.canChangeAt, sel = P.sel[p.pid] || p.mine || '';
    const form = open && (!voted || can) ? `<div class="mt">${p.opts.map(o => optRow(p, o, sel === o.id)).join('')}</div><button class="btn pri mt" data-act="pollVote" data-pid="${p.pid}" ${P.busy === p.pid ? 'disabled' : ''}>${P.busy === p.pid ? 'Saving…' : voted ? 'Change my vote' : 'Vote'}</button>${voted ? '' : '<div class="mut sm mt">Results appear after you vote.</div>'}` : '';
    return `<div class="card"><div class="row between nowrap"><b>${esc(p.title)}</b><span class="pill ${open ? 'ok' : 'info'}">${open ? 'Open' : 'Closed'}</span></div>
      <div class="mut sm">${p.posLabel ? esc(p.posLabel) + ' · ' + esc(p.areaName) : 'Issue poll'}${p.aud === 'public' ? ' · open to everyone' : ' · members'}</div>
      ${voted ? resHTML(p) : ''}${voted && open && !can ? `<div class="mut sm mt">Your vote is in. You can change it from ${dshort(p.canChangeAt)}.</div>` : ''}${form}
      <div class="row mt"><button class="btn xs" data-act="vShare" data-pid="${p.pid}">↗ Share this poll</button></div>
      ${voted && p.aud === 'public' && P.data && !P.data.member ? '<a class="btn xs mt" href="#/join">Join the party to vote in member polls and earn points</a>' : ''}
      <div class="mut sm mt">Opinion poll by ${esc(D.config.brand.party)}. Self-selected sample, not scientific. ${p.kind === 'nom' ? 'Runs while the nomination campaign is on.' : esc(p.opens) + ' to ' + esc(p.closes) + '.'}</div></div>`;
  }
  const teaserCard = t => `<div class="card"><b>${esc(t.title)}</b><div class="mut sm">${t.posLabel ? esc(t.posLabel) + ' · ' + esc(t.areaName) : 'Members poll'}</div><p class="mut">Members vote and see the results. Join to take part and earn points.</p><div class="row"><a class="btn pri" href="#/join">✊ Join to vote</a><button class="btn" data-act="vShare" data-pid="${t.pid}">↗ Share</button></div></div>`;
  function html(full) {
    const d = P.data; if (!d) return full ? '<div class="card mt c mut">Loading…</div>' : '';
    const polls = d.polls || [], tz = d.teasers || [], lim = full ? 99 : 3;
    if (!polls.length && !tz.length) return full ? '<div class="card mt mut">No polls are open right now. Check back soon.</div>' : '';
    const shownP = polls.slice(0, lim);
    return `<h2>📊 Opinion polls</h2><div class="g2">${shownP.map(card).join('')}${tz.slice(0, Math.max(0, lim - shownP.length)).map(teaserCard).join('')}</div>${!full && polls.length + tz.length > lim ? '<a class="btn mt" href="#/polls">See all polls →</a>' : ''}`;
  }
  function paint() { $$('[data-polls]').forEach(el => { el.innerHTML = html(el.dataset.polls === 'full'); }); }
  D.pollsMount = (el, full) => { el.dataset.polls = full ? 'full' : 'mini'; el.innerHTML = html(full); load(false); };
  D.view('/polls', { render: () => '<div id="pp" style="margin-top:12px"></div>', mount: m => D.pollsMount($('#pp', m), true) });
  D.bus.on('session', () => { P.data = null; P.at = 0; P.sel = {}; });
  D.act('pollPick', el => { P.sel[el.dataset.pid] = el.value; const c = el.closest('.card'); if (c) $$('.opt', c).forEach(l => l.classList.toggle('on', l.querySelector('input').checked)); });
  D.act('pollVote', async el => {
    const pid = el.dataset.pid, c = el.closest('.card'), chosen = c && $('input:checked', c), opt = P.sel[pid] || (chosen && chosen.value);
    if (!opt) return D.toast('Pick an option first', true);
    if (!D.state.session) { try { await D.backend.signInGoogle(); } catch (e) { return D.toast('Sign-in cancelled', true); } await load(true); P.sel[pid] = opt; }
    const p = ((P.data || {}).polls || []).find(x => x.pid === pid);
    if (!p) return D.toast('This poll is not open to you', true);
    P.busy = pid; paint();
    try { const r = await D.backend.pollVote(pid, opt, p.aud); Object.assign(p, { mine: r.mine, canChangeAt: r.canChangeAt, res: r.res }); delete P.sel[pid]; D.toast(r.changed ? 'Vote changed' : 'Vote counted. Thank you!'); }
    catch (e) { if (e.code === 'JOIN_FIRST') { D.toast('Join the movement to vote in this poll', true); D.go('/join'); } else fail(e, 'poll-vote'); }
    P.busy = null; paint();
  });

  /* ---------------- admin: board, popularity, editor ---------------- */
  const AP = { b: null, asp: [], f: { pos: '', ph: '', aud: '', area: '' }, form: null };
  const POS = () => Object.entries(PL.POSITIONS);
  const phaseCls = { open: 'ok', closed: 'info', draft: 'warn', paused: 'bad', waiting: 'warn', scheduled: 'warn' };
  const fRows = () => AP.b.rows.filter(r => (!AP.f.pos || r.position === AP.f.pos) && (!AP.f.ph || r.phase === AP.f.ph) && (!AP.f.aud || r.aud === AP.f.aud) && (!AP.f.area || r.areaName === AP.f.area));
  function popularity(rows) {
    const m = {};
    rows.filter(r => r.n).forEach(r => r.opts.forEach(o => { if (!o.aid) return; const x = m[o.aid] = m[o.aid] || { name: o.label, n: 0, tot: 0, polls: 0 }; x.n += o.n; x.tot += r.n; x.polls++; }));
    return Object.values(m).map(x => ({ ...x, share: x.tot ? x.n * 100 / x.tot : 0 })).sort((a, b) => b.share - a.share).slice(0, 10);
  }
  const sel = (id, act, val, opts) => `<select id="${id}" data-change="${act}" style="width:auto">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  function btns(r) {
    const root = D.role() === 'root', b = (s, l, cls) => `<button class="btn xs ${cls || ''}" data-act="apStatus" data-pid="${r.pid}" data-s="${s}">${l}</button>`;
    const x = [`<button class="btn xs" data-act="apView" data-pid="${r.pid}">Results</button>`, `<button class="btn xs" data-act="apEdit" data-pid="${r.pid}">Edit</button>`];
    if (r.status === 'draft') x.push(b('live', 'Go live', 'pri'));
    if (r.status === 'live') x.push(b('closed', 'Close'));
    if (r.status === 'closed') x.push(b('live', 'Reopen'));
    if (root && r.status !== 'paused') x.push(b('paused', 'Pause', 'red'));
    if (root && r.status === 'paused') x.push(b('live', 'Resume', 'pri'));
    if (root && r.phase !== 'open') x.push(`<button class="btn xs" data-act="apRecount" data-pid="${r.pid}">Recount</button><button class="btn xs red" data-act="apDel" data-pid="${r.pid}">Delete</button>`);
    return x.join(' ');
  }
  function formHTML() {
    const f = AP.form, root = D.role() === 'root', ar = f.position ? S.aspirant.areas(D.geo, f.position) : [];
    const cands = f.position && f.areaCode && f.areaCode !== '*' ? AP.asp.filter(a => a.position === f.position && a.areaCode === f.areaCode) : [];
    return `<div class="card glow mt"><h3>${f.pid ? 'Edit poll' : 'New poll'}</h3>
      <label class="f">Question</label><input id="pf_title" maxlength="${PL.L.title}" value="${esc(f.title)}" placeholder="e.g. Who should carry our flag as MCA?">
      <label class="f">Share blurb (optional, shown in WhatsApp and Facebook previews)</label><input id="pf_desc" maxlength="${PL.L.desc}" value="${esc(f.desc || '')}" placeholder="One line that makes people tap">
      ${f.pid ? `<label class="f">Preview image (optional)</label><div class="row">${f.imgV ? `<img src="${esc(D.backend.pollImageUrl({ pid: f.pid, imgV: f.imgV }))}" alt="" style="height:64px;border-radius:8px">` : '<span class="mut sm">No image: the party card is used.</span>'}<input type="file" id="pf_file" accept="image/*" hidden data-change="pfImg"><button class="btn xs" data-act="pfPick">${f.imgV ? 'Replace' : 'Add image'}</button>${f.imgV ? '<button class="btn xs red" data-act="pfImgDel">Remove</button>' : ''}</div><div class="mut sm">Landscape works best. It is resized to 1200 x 630 on your device.</div>` : '<div class="mut sm mt">Save the poll first, then you can add a preview image.</div>'}
      <div class="g2"><div><label class="f">Type</label>${sel('pf_kind', 'pfChange', f.kind, [['nom', 'Nomination (opens and closes with isNomCampaign)'], ['open', 'Independent (own dates)']])}</div>
      <div><label class="f">Audience</label>${sel('pf_aud', 'pfChange', f.aud, [['member', 'Members only']].concat(root ? [['public', 'Public: anyone with a Google account']] : []))}</div></div>
      <div class="g2"><div><label class="f">Position</label>${sel('pf_pos', 'pfChange', f.position, [['', 'Issue (no position)']].concat(POS().map(([k, v]) => [k, v.label])))}</div>
      <div><label class="f">Area</label>${f.position ? sel('pf_area', 'pfChange', f.areaCode, [['', 'Choose…']].concat(f.pid ? [] : [['*', 'ALL areas (one poll each, needs 2+ active aspirants)']]).concat(ar.map(x => [x.code, x.name]))) : '<div class="mut sm">Whole scope</div>'}</div></div>
      ${f.kind === 'open' ? `<div class="g2"><div><label class="f">Opens</label><input type="date" id="pf_open" value="${esc(f.opens)}"></div><div><label class="f">Closes</label><input type="date" id="pf_close" value="${esc(f.closes)}"></div></div>` : ''}
      ${f.position && f.areaCode === '*' ? '<div class="note mt">Candidates are picked automatically: every active aspirant in each area. Areas with fewer than two are skipped.</div>' : `
      ${f.position ? `<label class="f">Active aspirants in this race (tick at least two, or add names below)</label>${cands.map(a => `<label class="opt"><input type="checkbox" class="pf_asp" value="${a.aid}" ${f.picked.includes(a.aid) ? 'checked' : ''}><span>${esc(a.name)}</span></label>`).join('') || '<div class="mut sm">No active aspirants here yet.</div>'}` : ''}
      <label class="f">${f.position ? 'Other candidates' : 'Options'} (one per line)</label><textarea id="pf_manual" rows="4" maxlength="800">${esc(f.manual)}</textarea>`}
      <div class="row mt"><button class="btn pri" data-act="apSave">Save${f.pid ? '' : ' as draft'}</button><button class="btn" data-act="apCancel">Cancel</button></div>
      ${f.pid ? '<div class="mut sm mt">After the first vote, candidates, race and audience are frozen. Title, dates and status can still change.</div>' : ''}</div>`;
  }
  function adminHTML() {
    const b = AP.b, rows = fRows(), pop = popularity(rows), k = b.flags.kill, off = Object.keys(k).filter(x => k[x]);
    const areas = [...new Set(b.rows.map(r => r.areaName).filter(Boolean))];
    return `<div class="row mt"><button class="btn pri" data-act="apNew">＋ New poll</button><a class="btn" href="#/tv/polls" target="_blank" rel="noopener">📺 Poll big screen</a>${D.role() === 'root' ? '<a class="btn" href="#/admin/growth">📈 Growth</a>' : ''}
      <span class="pill ${b.flags.isNomCampaign ? 'ok' : 'warn'}">isNomCampaign ${b.flags.isNomCampaign ? 'ON' : 'OFF'}</span>${b.flags.blackout ? '<span class="pill bad">Publication blackout</span>' : ''}${off.length ? `<span class="pill bad">Switched off: ${off.map(esc).join(', ')}</span>` : ''}</div>
      ${AP.form ? formHTML() : ''}
      <div class="row mt">${sel('pfl_pos', 'apFilter', AP.f.pos, [['', 'All positions']].concat(POS().map(([k2, v]) => [k2, v.label])))}${sel('pfl_area', 'apFilter', AP.f.area, [['', 'All areas']].concat(areas.map(a => [a, a])))}${sel('pfl_ph', 'apFilter', AP.f.ph, [['', 'Any status'], ['open', 'Open'], ['closed', 'Closed'], ['draft', 'Draft'], ['paused', 'Paused'], ['waiting', 'Waiting for campaign']])}${sel('pfl_aud', 'apFilter', AP.f.aud, [['', 'Members + public'], ['member', 'Members'], ['public', 'Public']])}</div>
      ${pop.length ? `<h3>Candidate popularity <span class="mut sm">(share of votes across the polls shown)</span></h3><div class="card">${pop.map((x, i) => `<div class="mt"><div class="row between nowrap"><span><b>${i + 1}.</b> ${esc(x.name)} <span class="mut sm">${x.polls} poll${x.polls > 1 ? 's' : ''} · ${fmt(x.n)} votes</span></span><b>${x.share.toFixed(1)}%</b></div><div class="barx"><i style="width:${Math.max(2, x.share)}%"></i></div></div>`).join('')}</div>` : ''}
      <h3>Polls</h3><div class="card tw"><table><thead><tr><th>Poll</th><th>Status</th><th>Votes</th><th>Leading</th><th></th></tr></thead><tbody>${rows.map(r => { const top = r.n ? [...r.opts].sort((a, c) => c.n - a.n)[0] : null; return `<tr><td><b>${esc(r.title)}</b><div class="mut sm">${r.posLabel ? esc(r.posLabel) + ' · ' + esc(r.areaName) : 'Issue'} · ${r.aud === 'public' ? 'public' : 'members'} · ${r.kind === 'nom' ? 'nomination' : esc(r.opens) + ' to ' + esc(r.closes)}</div></td><td><span class="pill ${phaseCls[r.phase] || ''}">${esc(r.phase)}</span></td><td>${fmt(r.n)}</td><td>${top ? `${esc(top.label)} <span class="mut sm">${top.pct}%</span>` : '–'}</td><td style="white-space:normal">${btns(r)}</td></tr>`; }).join('') || '<tr><td colspan="5" class="mut">No polls match.</td></tr>'}</tbody></table></div>
      <p class="mut sm">Opinion Polls Act: results shown to members and on the big screen are hidden automatically in the days before nomination day and election day (root sets the window). Staff always see results here.</p>`;
  }
  const repaint = () => { const v = $('#apv'); if (v) { const y = scrollY; v.innerHTML = adminHTML(); scrollTo(0, y); } };
  async function loadBoard() { AP.b = await D.backend.pollBoard(false); try { if (!AP.asp.length) AP.asp = await D.backend.aspirants(); } catch (e) { /* aspirant pages may be off */ } repaint(); }
  const run = (n, fn) => D.act(n, async (...a) => { try { await fn(...a); } catch (e) { fail(e, n); if (AP.b) loadBoard().catch(() => { }); } });
  D.view('/admin/polls', {
    render() { const g = D.needAdmin('polls'); if (g) return g; return `<h2 style="margin-top:16px">Opinion polls</h2>${D.adminNav()}<div id="apv"><div class="card c mut">Loading…</div></div>`; },
    mount() { if (D.can('polls')) loadBoard().catch(e => { const v = $('#apv'); if (v) v.innerHTML = `<div class="note r">Could not load polls (Ref ${D.errRef(e)})</div>`; }); }
  });
  const val = id => { const e = $('#' + id); return e ? e.value : ''; };
  const readForm = () => { const f = AP.form; f.title = val('pf_title') || f.title; f.desc = $('#pf_desc') ? val('pf_desc') : f.desc; f.kind = val('pf_kind') || f.kind; f.aud = val('pf_aud') || f.aud; f.position = $('#pf_pos') ? val('pf_pos') : f.position; f.areaCode = f.position ? (val('pf_area') || '') : ''; f.opens = $('#pf_open') ? val('pf_open') : f.opens; f.closes = $('#pf_close') ? val('pf_close') : f.closes; f.manual = $('#pf_manual') ? val('pf_manual') : f.manual; f.picked = $$('.pf_asp').filter(x => x.checked).map(x => x.value); if (f.aud === 'public') f.kind = 'open'; };
  D.act('apFilter', () => { AP.f = { pos: val('pfl_pos'), area: val('pfl_area'), ph: val('pfl_ph'), aud: val('pfl_aud') }; repaint(); });
  D.act('pfChange', () => { const o = AP.form.position; readForm(); if (AP.form.position !== o) { AP.form.areaCode = ''; AP.form.picked = []; } repaint(); });
  D.act('apNew', () => { AP.form = { title: '', kind: 'open', aud: 'member', position: '', areaCode: '', opens: D.todayISO(), closes: D.addDays(D.todayISO(), 14), picked: [], manual: '' }; repaint(); });
  D.act('apCancel', () => { AP.form = null; repaint(); });
  D.act('apEdit', el => { const r = AP.b.rows.find(x => x.pid === el.dataset.pid); AP.form = { pid: r.pid, ver: r.ver, imgV: r.imgV || 0, desc: r.desc || '', title: r.title, kind: r.kind, aud: r.aud, position: r.position, areaCode: r.areaCode || '', opens: r.opens || D.todayISO(), closes: r.closes || D.addDays(D.todayISO(), 14), picked: r.opts.filter(o => o.aid).map(o => o.aid), manual: r.opts.filter(o => !o.aid).map(o => o.label).join('\n') }; repaint(); scrollTo(0, 0); });
  run('apSave', async () => {
    readForm(); const f = AP.form, opts = f.areaCode === '*' ? [] : f.picked.map(aid => ({ aid })).concat(f.manual.split('\n').map(s => s.trim()).filter(Boolean).map(label => ({ label })));
    const r = await D.backend.pollSave({ pid: f.pid, ver: f.ver, title: f.title, desc: f.desc || '', kind: f.kind, aud: f.aud, position: f.position, areaCode: f.areaCode, opens: f.opens, closes: f.closes, opts });
    D.toast(r.created ? `${r.created.length} poll${r.created.length > 1 ? 's' : ''} saved as draft${r.skipped && r.skipped.length ? `; skipped (under 2 aspirants): ${r.skipped.join(', ')}` : ''}` : 'Saved'); AP.form = null; await loadBoard();
  });
  run('apStatus', async el => {
    const r = AP.b.rows.find(x => x.pid === el.dataset.pid), s = el.dataset.s;
    if (['closed', 'paused'].includes(s) && !confirm(s === 'paused' ? 'Pause this poll for everyone? Voters stop seeing it until you resume.' : 'Close this poll? Voting stops; voters keep their results.')) return;
    await D.backend.pollStatus(r.pid, s, r.ver); D.toast('Updated'); await loadBoard();
  });
  run('apDel', async el => { const r = AP.b.rows.find(x => x.pid === el.dataset.pid), t = prompt(`Delete this poll and ALL its votes? Type the exact title to confirm:\n${r.title}`); if (t == null) return; await D.backend.pollDelete(r.pid, t); D.toast('Deleted'); await loadBoard(); });
  run('apRecount', async el => { const r = await D.backend.pollRecount(el.dataset.pid); D.toast(`Recounted ${fmt(r.n)} ballots`); await loadBoard(); });

  D.act('pfPick', () => { const f = $('#pf_file'); if (f) f.click(); });
  run('pfImg', async el => {
    readForm(); const file = el.files && el.files[0]; if (!file) return;
    const data = await D.viral.resize(file, PL.L.imgBytes), r = await D.backend.pollImage(AP.form.pid, AP.form.ver, data);
    AP.form.ver = r.ver; AP.form.imgV = r.imgV; D.toast('Image saved'); await loadBoard();
  });
  run('pfImgDel', async () => { readForm(); const r = await D.backend.pollImage(AP.form.pid, AP.form.ver, null); AP.form.ver = r.ver; AP.form.imgV = 0; D.toast('Image removed'); await loadBoard(); });

  /* detail: filterable by ward / sex / age / day */
  let DT = null;
  const dayLabel = k => `${k.slice(6)}/${k.slice(4, 6)}`;
  function detailHTML() {
    const { d, by } = DT, tot = d.opts.reduce((a, o) => a + o.n, 0);
    const chips = [['all', 'Overall'], ['w', 'By ward'], ['s', 'By sex'], ['y', 'By age'], ['d', 'Trend']].map(([k, l]) => `<button class="chip ${by === k ? 'on' : ''}" data-act="apBy" data-b="${k}">${l}</button>`).join('');
    let body;
    if (by === 'all') { const mx = Math.max(1, ...d.opts.map(o => o.n)); body = d.opts.map(o => `<div class="mt"><div class="row between nowrap"><span>${esc(o.label)}</span><b>${tot ? (o.n * 100 / tot).toFixed(1) : 0}% <span class="mut sm">${fmt(o.n)}</span></b></div><div class="barx"><i style="width:${Math.max(2, o.n * 100 / mx)}%"></i></div></div>`).join(''); }
    else {
      const keys = by === 'w' ? [...new Set(d.opts.flatMap(o => Object.keys(o.w)))] : by === 's' ? ['F', 'M', 'X'] : by === 'y' ? ['youth', 'other'] : [...new Set(d.opts.flatMap(o => Object.keys(o.d)))].sort().slice(-14);
      const get = (o, k) => by === 'w' ? o.w[k] || 0 : by === 's' ? o.s[k] || 0 : by === 'y' ? (k === 'youth' ? o.y : o.n - o.y) : o.d[k] || 0;
      const lab = k => by === 'w' ? (D.geo.ward(k) ? D.geo.ward(k).name : 'Non-members') : by === 's' ? { F: 'Women', M: 'Men', X: 'Not members' }[k] : by === 'y' ? (k === 'youth' ? 'Youth (≤35)' : 'Others') : dayLabel(k);
      body = `<div class="tw"><table><thead><tr><th></th>${d.opts.map(o => `<th>${esc(o.label)}</th>`).join('')}</tr></thead><tbody>${keys.map(k => { const t = d.opts.reduce((a, o) => a + get(o, k), 0), mx = Math.max(...d.opts.map(o => get(o, k))); return `<tr><td>${esc(lab(k))} <span class="mut sm">${fmt(t)}</span></td>${d.opts.map(o => { const n = get(o, k); return `<td ${n && n === mx ? 'style="font-weight:800;color:var(--g)"' : ''}>${fmt(n)} <span class="mut sm">${t ? Math.round(n * 100 / t) : 0}%</span></td>`; }).join('')}</tr>`; }).join('') || '<tr><td class="mut">No data yet.</td></tr>'}</tbody></table></div>`;
    }
    return `<h3>${esc(d.title)}</h3><p class="mut sm">${fmt(tot)} votes. Trend counts each person on the day of their latest vote.</p><div class="chips mb">${chips}</div>${body}`;
  }
  run('apView', async el => { DT = { d: await D.backend.pollDetail(el.dataset.pid), by: 'all' }; D.modal(detailHTML()); });
  D.act('apBy', el => { DT.by = el.dataset.b; D.modal(detailHTML()); });

  /* ---------------- big screen (staff signs in on the display; obeys blackout and the big-screen switch) ---------------- */
  const TV = { b: null, i: 0, err: '' };
  let tvT = null, tvN = 0;
  function tvHTML() {
    const hd = `<div class="hd">${D.logoImg('logo')}<b>SKIZA <span style="color:var(--g)">${esc(D.geo.scopeName().replace(/ (Constituency|County)$/i, '').toUpperCase())}</span> · OPINION POLLS</b></div>`;
    const msg = (t, extra) => `<div class="tv">${hd}<div class="c" style="font-size:2.4vw;align-self:center">${t}${extra || ''}</div></div>`;
    if (!D.can('polls')) return msg('Sign in as party staff to show live poll results.', '<div class="mt"><button class="btn pri big" data-act="tvSign">Sign in with Google</button></div>');
    if (TV.err) return msg('Could not load polls. ' + esc(TV.err));
    if (!TV.b) return msg('Connecting…');
    if (TV.b.hidden === 'blackout') return TV.b.g && D.viral ? `<div class="tv">${hd}<div class="note mb" style="font-size:1.6vw">Opinion poll results are in the legal blackout. Participation numbers only:</div>${D.viral.tvGrowth(TV.b.g)}</div>` : msg('Opinion poll results are in the legal blackout around election days.');
    if (TV.b.hidden === 'off') return msg('The big screen is paused by HQ.');
    const rows = TV.b.rows; if (!rows.length) return msg('No polls are running.');
    if (TV.b.g && TV.i % (rows.length + 1) === rows.length && D.viral) return `<div class="tv">${hd}${D.viral.tvGrowth(TV.b.g)}</div>`;
    const r = rows[TV.i % rows.length], mx = Math.max(1, ...r.opts.map(o => o.n)), top = [...r.opts].sort((a, b) => b.n - a.n);
    return `<div class="tv">${hd}<div class="grid3" style="grid-template-columns:2fr 1fr"><div class="card"><div class="mut" style="font-size:1.4vw">${r.posLabel ? esc(r.posLabel) + ' · ' + esc(r.areaName) : 'Issue poll'} · ${r.aud === 'public' ? 'open to everyone' : 'members'}</div><div style="font-size:2.8vw;font-weight:800;margin:.4vw 0 1vw">${esc(r.title)}</div>
      ${top.map(o => `<div style="margin:.8vw 0"><div class="row between nowrap" style="font-size:2vw"><span>${esc(o.label)}</span><b>${o.pct}% <span class="mut" style="font-size:1.4vw">${fmt(o.n)}</span></b></div><div class="barx"><i style="width:${Math.max(1, o.n * 100 / mx)}%"></i></div></div>`).join('')}
      <div class="mut" style="font-size:1.4vw;margin-top:1vw">${fmt(r.n)} votes · self-selected sample, not scientific</div></div>
      <div class="card"><div class="mut" style="font-size:1.4vw">All polls</div>${rows.map((x, i) => `<div class="rank" style="${i === TV.i % rows.length ? 'color:var(--g)' : ''}"><span class="n">${i + 1}</span><span>${esc(x.title)}</span><b>${fmt(x.n)}</b></div>`).join('')}</div></div></div>`;
  }
  const tvPaint = () => { const m = $('#main'); if (m && D.curPath === '/tv/polls') m.innerHTML = tvHTML(); };
  async function tvFetch() { try { TV.b = await D.backend.pollBoard(true); TV.err = ''; } catch (e) { TV.err = e.message || 'error'; D.errRef(e, 'tv-polls'); } tvPaint(); }
  D.view('/tv/polls', {
    bare: true, render: () => tvHTML(),
    mount() { clearInterval(tvT); tvN = 0; if (D.can('polls')) tvFetch(); tvT = setInterval(() => { if (D.curPath !== '/tv/polls') return clearInterval(tvT); tvN++; TV.i++; if (D.can('polls') && tvN % 3 === 0) tvFetch(); else tvPaint(); }, 10000); }
  });
  D.act('tvSign', async () => { try { await D.backend.signInGoogle(); D.render(); } catch (e) { fail(e, 'tv-sign'); } });
})();

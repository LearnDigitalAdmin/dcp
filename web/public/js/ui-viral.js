/* Viral loop UI: poll landing page (#/p?id=), share sheet, growth dashboard (#/admin/growth, root) and the big-screen growth scene.
 * The browser only sends what the server re-validates; it never decides points, uniqueness or who may see numbers. */
(function () {
  const D = window.DCP, $ = D.$, $$ = D.$$, esc = D.esc, fmt = D.fmt, S = window.DCPShared, V = S.viral, PL = S.poll, P = S.points;
  if (!D.backend || !D.backend.pollOne) return;
  const K = 'dcp.v', TTL = 14 * 864e5;
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  let memDev = '';
  const dev = () => {
    let d = ls.get('dcp.dev'); if (V.DEV_RE.test(d || '')) return d;
    d = memDev || Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join(''); memDev = d; ls.set('dcp.dev', d); return d;
  };
  const saved = () => { try { const o = JSON.parse(ls.get(K) || '{}'); return o.t && Date.now() - o.t < TTL ? o : {}; } catch (e) { return {}; } };
  /** Remember who sent this person and which poll brought them, for 14 days, so a later sign-up is credited. */
  function keep(q, pid) {
    const o = saved(), ref = V.cleanRef(q && q.ref), ch = V.cleanCh(q && q.c);
    const n = { ref: ref || o.ref || '', ch: ref ? ch : (o.ch || ch), pid: pid || o.pid || '', t: ref || pid ? Date.now() : (o.t || 0) };
    if (n.ref || n.pid) ls.set(K, JSON.stringify(n));
    if (n.ref) { try { sessionStorage.setItem('dcp.ref', n.ref); } catch (e) { /* ignore */ } }
  }
  const origin = () => (location.protocol === 'file:' || !/^https?:/.test(location.origin) ? D.config.siteOrigin : location.origin);
  let me = null;                                              // {rc, pts} of a signed-in member, loaded when needed
  async function myCode() {
    if (me) return me.rc;
    if (!D.state.session || D.state.session.role !== 'member') return '';
    try { const m = await D.backend.me(); me = { rc: (m && m.rc) || '', pts: (m && m.pts) || 0 }; } catch (e) { me = { rc: '', pts: 0 }; }
    return me.rc;
  }
  D.bus.on('session', () => { me = null; });

  D.viral = {
    src: () => { const o = saved(); return { ref: o.ref || '', ch: o.ch || '' }; },
    joinSrc: () => { const o = saved(); return { rpid: o.pid || '', rch: o.ch || '' }; },
    /** Centre-crop to 1200x630 and re-encode as JPEG under maxBytes (also strips location data). */
    resize(file, maxBytes) {
      return new Promise((res, rej) => {
        const img = new Image(), url = URL.createObjectURL(file);
        img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file is not an image')); };
        img.onload = () => {
          URL.revokeObjectURL(url);
          const W = 1200, H = 630, c = document.createElement('canvas'); c.width = W; c.height = H;
          const sc = Math.max(W / img.width, H / img.height), w = img.width * sc, h = img.height * sc;
          c.getContext('2d').drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
          for (let q = 0.86; q > 0.3; q -= 0.08) { const d = c.toDataURL('image/jpeg', q); if (d.length * 0.75 <= maxBytes - 400) return res(d); }
          rej(new Error('Could not make that image small enough'));
        };
        img.src = url;
      });
    },
    tvGrowth: g => tvGrowth(g)
  };

  /* ---------------- share sheet ---------------- */
  const scope = () => D.geo.scopeName();
  const beacon = (pid, ev, ch) => { const o = saved(); D.backend.track(pid, ev, ch, o.ref, dev(), ev === 'share' && !!D.state.session).catch(() => { }); };
  async function shareSheet(pid, title, imgUrl) {
    const rc = await myCode(), url = ch => V.shareUrl(origin(), pid, rc, ch), text = V.shareText(title, scope());
    const b = (ch, label, cls) => `<button class="btn ${cls || ''}" data-act="vGo" data-pid="${pid}" data-ch="${ch}" data-t="${esc(title)}">${label}</button>`;
    D.modal(`<h3 style="margin-top:0">Share this poll</h3>${imgUrl ? `<img src="${esc(imgUrl)}" alt="" style="width:100%;border-radius:12px;margin-bottom:8px">` : ''}<p><b>${esc(title)}</b></p>
      <div class="row">${b('wa', '💬 WhatsApp', 'pri')}${b('fb', 'Facebook')}${b('x', 'X')}${b('tg', 'Telegram')}${b('sm', 'SMS')}${navigator.share ? b('nv', 'More…') : ''}${b('cp', '🔗 Copy link')}</div>
      ${rc ? `<p class="mut sm mt">Your personal link: you earn ${P.ACTIONS.share_vote.pts} points each time a friend votes through it and ${P.ACTIONS.referral_join.pts} when one joins.</p>` : `<div class="note mt">Join the party to get your own link, earn points for every friend who votes or joins, and climb the weekly ranking. <a href="#/join" data-act="closeModal">Join free →</a></div>`}`);
    ShareCtx = { url, text };
  }
  let ShareCtx = null;
  D.act('vShare', async el => {
    const pid = el.dataset.pid, p = (D.viralPolls && D.viralPolls[pid]) || {};
    let t = el.closest('.card') && $('b', el.closest('.card')); shareSheet(pid, p.title || (t ? t.textContent : 'Opinion poll'), p.imgV ? D.backend.pollImageUrl({ pid, imgV: p.imgV }) : '');
  });
  D.act('vGo', async el => {
    const ch = el.dataset.ch, pid = el.dataset.pid; if (!ShareCtx) return;
    const url = ShareCtx.url(ch), text = ShareCtx.text; beacon(pid, 'share', ch);
    if (ch === 'cp') { try { await navigator.clipboard.writeText(url); D.toast('Link copied. Paste it in any group!'); } catch (e) { prompt('Copy this link', url); } return; }
    if (ch === 'nv') { try { await navigator.share({ title: el.dataset.t, text, url }); } catch (e) { /* cancelled */ } return; }
    window.open(V.intent(ch, url, text), '_blank', 'noopener');
  });

  /* ---------------- poll landing page ---------------- */
  const G = { pid: '', poll: null, teaser: null, mine: null, res: null, canChangeAt: 0, member: false, eligible: true, err: '', busy: false, sel: '', more: [], top: null, pts: 0 };
  const resHTML = (p, r, mine) => {
    if (!r) return '';
    if (r.hidden === 'blackout') return '<div class="note mt">Results are hidden during the legal blackout around election days. They return afterwards.</div>';
    if (r.hidden === 'off') return '<div class="note mt">Results are paused by HQ for now.</div>';
    const mx = Math.max(1, ...r.rows.map(x => x.n));
    return r.rows.map(x => `<div class="mt"><div class="row between nowrap"><span>${x.id === mine ? '✔ ' : ''}${esc(x.label)}</span><b>${x.pct}% <span class="mut sm">${fmt(x.n)}</span></b></div><div class="barx"><i style="width:${Math.max(2, x.n * 100 / mx)}%"></i></div></div>`).join('') + `<div class="mut sm mt">${fmt(r.n)} vote${r.n === 1 ? '' : 's'} so far</div>`;
  };
  const hero = p => (p.imgV ? `<img src="${esc(D.backend.pollImageUrl(p))}" alt="" style="width:100%;aspect-ratio:1200/630;object-fit:cover;border-radius:14px;margin-bottom:12px">` : '');
  function afterVote() {
    const p = G.poll, member = G.member;
    const earn = member ? `<div class="card glow c mt"><div style="font-size:34px">🎉</div><h3 style="margin:4px 0">Your voice is counted</h3><div class="mut">+${P.ACTIONS.poll_vote.pts} points earned · you now have <b>${fmt(G.pts)}</b></div></div>`
      : `<div class="card glow mt"><h3 style="margin-top:0">Your voice is counted. Make it count more ✊</h3><p class="mut">Join the party in 2 minutes: you start with ${P.ACTIONS.signup.pts + P.ACTIONS.profile_complete.pts} points, a rank, a personal share link and a place on the weekly leaderboard. ${esc(P.REWARDS_COPY.short)}</p><a class="btn pri big" href="#/join">Join free and claim my points</a></div>`;
    return `${earn}<div class="card mt"><h3 style="margin-top:0">Now get 3 friends to vote 🔥</h3><p class="mut">Every vote through your link shows on the party scoreboard${member ? ` and earns you ${P.ACTIONS.share_vote.pts} points` : ''}.</p><button class="btn pri big" data-act="vShare" data-pid="${p.pid}">↗ Share on WhatsApp and more</button></div>`;
  }
  function more() {
    const rows = G.more.filter(x => x.pid !== G.pid).slice(0, 3);
    return (rows.length ? `<h3>More polls to vote in</h3><div class="card">${rows.map(x => `<a class="rank" style="grid-template-columns:1fr auto" href="#/p?id=${x.pid}"><span>${esc(x.title)}</span><span class="pill ok">Vote</span></a>`).join('')}</div>` : '') +
      (G.top && G.top.length ? `<h3>🔥 Top mobilisers this week</h3><div class="card">${G.top.slice(0, 5).map((r, i) => `<div class="rank" style="grid-template-columns:2rem 1fr auto"><span class="n">${i + 1}</span><span><b>${esc(r.dn)}</b><div class="mut sm">${esc((D.geo.ward(r.w) || {}).name || '')}</div></span><span class="pill ok">${fmt(r.pts)}</span></div>`).join('')}<a class="btn xs mt" href="#/leaders">Full leaderboard →</a></div>` : '');
  }
  function body() {
    if (G.err) return `<div class="card mt c"><h3>${esc(G.err)}</h3><a class="btn pri" href="#/polls">See open polls</a> <a class="btn" href="#/join">Join the movement</a></div>`;
    const p = G.poll, t = G.teaser;
    if (!p && !t) return '<div class="card mt c mut">Loading…</div>';
    if (!p || G.eligible === false) { const x = t || p; return `<div class="mt">${hero(x)}<div class="card"><span class="pill info">Members poll</span><h2 style="margin:8px 0">${esc(x.title)}</h2><p class="mut">${esc(x.desc || '')}</p><p class="mt">Only registered members vote in this poll and see the results.</p><a class="btn pri big" href="#/join">✊ Join free to vote</a> <button class="btn" data-act="vShare" data-pid="${x.pid}">↗ Share</button></div></div>`; }
    const voted = !!G.mine, can = voted && Date.now() >= G.canChangeAt, open = p.phase === 'open';
    const form = open && (!voted || can) ? `<div class="mt">${p.opts.map(o => `<label class="opt ${(G.sel || G.mine) === o.id ? 'on' : ''}"><input type="radio" name="vp" value="${o.id}" data-change="vPick" ${(G.sel || G.mine) === o.id ? 'checked' : ''}>${o.aid && o.photoV ? `<img class="av" src="${esc(D.backend.photoUrl(o))}" alt="" loading="lazy">` : ''}<span>${esc(o.label)}</span></label>`).join('')}</div><button class="btn pri big mt" data-act="vVote" ${G.busy ? 'disabled' : ''}>${G.busy ? 'Saving…' : voted ? 'Change my vote' : 'Vote'}</button>${voted ? '' : '<div class="mut sm mt">Takes 10 seconds. Results appear after you vote.</div>'}` : '';
    return `<div class="mt">${hero(p)}<div class="card"><div class="row between nowrap"><span class="pill ${open ? 'ok' : 'info'}">${open ? 'Open' : 'Closed'}</span>${voted && G.res && G.res.n ? `<span class="mut sm">🔥 ${fmt(G.res.n)} voted</span>` : ''}</div><h2 style="margin:8px 0">${esc(p.title)}</h2>${p.desc ? `<p class="mut">${esc(p.desc)}</p>` : ''}
      ${voted ? resHTML(p, G.res, G.mine) + (open && !can ? `<div class="mut sm mt">You can change your vote from ${new Date(G.canChangeAt).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })}.</div>` : '') : ''}${form}
      <div class="row mt"><button class="btn xs" data-act="vShare" data-pid="${p.pid}">↗ Share</button></div>
      <div class="mut sm mt">Opinion poll by ${esc(D.config.brand.party)}. Self-selected sample, not scientific.</div></div>${voted ? afterVote() : ''}${voted ? more() : ''}</div>`;
  }
  const paint = () => { const e = $('#vpg'); if (e) e.innerHTML = body(); };
  async function loadMine() {
    if (!D.state.session || D.state.session.role !== 'member') return;
    try {
      const r = await D.backend.pollMineOne(G.pid); if (r.staff) return;
      Object.assign(G, { member: r.member, eligible: r.eligible !== false, pts: r.pts || 0 });
      if (r.rc) me = { rc: r.rc, pts: r.pts };
      if (r.poll) { G.poll = r.poll; G.mine = r.mine; G.canChangeAt = r.canChangeAt; G.res = r.res; } else if (r.teaser) { G.teaser = r.teaser; G.poll = null; }
    } catch (e) { if (e.code !== 'NOT_FOUND') D.errRef(e, 'poll-one'); }
  }
  D.view('/p', {
    render: () => '<div id="vpg">' + '</div>',
    async mount(main, q) {
      const pid = String(q.id || ''); Object.assign(G, { pid, poll: null, teaser: null, mine: null, res: null, err: '', sel: '', eligible: true });
      if (!PL.PID_RE.test(pid)) { G.err = 'This poll link is not valid'; return paint(); }
      keep(q, pid); paint();
      const seenKey = 'dcp.tv.' + pid; let first = true; try { first = !sessionStorage.getItem(seenKey); sessionStorage.setItem(seenKey, '1'); } catch (e) { /* ignore */ }
      if (first) beacon(pid, 'view', saved().ch);
      try { const r = await D.backend.pollOne(pid); G.poll = r.poll || null; G.teaser = r.teaser || null; D.viralPolls = D.viralPolls || {}; D.viralPolls[pid] = r.poll || r.teaser; }
      catch (e) { G.err = e.code === 'NOT_FOUND' ? 'This poll has closed or does not exist' : e.code === 'FEATURE_OFF' ? 'Polls are paused for now' : 'Could not load this poll. Check your connection.'; if (e.code === 'NETWORK') D.errRef(e, 'poll-page'); }
      paint(); await loadMine(); paint();
      D.backend.pollsPublic().then(r => { G.more = r.polls || []; paint(); }).catch(() => { });
    }
  });
  D.act('vPick', el => { G.sel = el.value; $$('#vpg .opt').forEach(l => l.classList.toggle('on', l.querySelector('input').checked)); });
  D.act('vVote', async () => {
    const p = G.poll, opt = G.sel || (($('#vpg input:checked') || {}).value); if (!p || !opt) return D.toast('Pick an option first', true);
    try {
      if (!D.state.session) { try { await D.backend.signInGoogle(); } catch (e) { return D.toast('Sign-in cancelled', true); } await loadMine(); if (G.eligible === false) return paint(); }
      G.busy = true; paint();
      const r = await D.backend.pollVote(p.pid, opt, p.aud);
      Object.assign(G, { mine: r.mine, canChangeAt: r.canChangeAt, res: r.res, sel: '' }); if (!r.changed && G.member) G.pts += P.ACTIONS.poll_vote.pts;
      D.toast(r.changed ? 'Vote changed' : 'Vote counted. Thank you!');
      D.backend.sharers().then(t => { G.top = t; paint(); }).catch(() => { });
    } catch (e) { if (e.code === 'JOIN_FIRST') { D.toast('Join the movement to vote in this poll', true); D.go('/join'); } else D.toast((e.message || 'Failed') + ' (Ref ' + D.errRef(e, 'poll-vote') + ')', true); }
    G.busy = false; paint();
  });

  /* ---------------- growth: dashboard (root) and big screen ---------------- */
  const t0 = t => ({ v: 0, u: 0, s: 0, c: 0, vt: 0, vr: 0, j: 0, ...(t || {}) });
  const pct = (a, b) => (b ? (a * 100 / b).toFixed(1) + '%' : '0%');
  const kpi = (n, l, sub) => `<div class="card c"><div class="big-n" style="font-size:34px">${fmt(n)}</div><div class="mut">${l}</div>${sub ? `<div class="mut sm">${sub}</div>` : ''}</div>`;
  function growthHTML(g) {
    const t = t0(g.t), mx = Math.max(1, ...g.days.map(d => d.v || 0));
    const chans = Object.entries(g.ch).map(([k, x]) => ({ k, s: x.s || 0, c: x.c || 0, vt: x.vt || 0, j: x.j || 0 })).sort((a, b) => (b.c + b.s) - (a.c + a.s));
    return `<div class="g2 mt">${kpi(t.v, 'Poll page views', fmt(t.u) + ' unique devices')}${kpi(t.vt, 'Votes', pct(t.vt, t.u) + ' of unique visitors')}${kpi(t.s, 'Shares tapped', pct(t.c, t.u) + ' arrived through a link')}${kpi(t.j, 'Joined the party from a poll', fmt(t.vr) + ' votes came through member links')}</div>
    <h3>Last 14 days <span class="mut sm">views, votes</span></h3><div class="card"><div style="display:flex;gap:4px;align-items:flex-end;height:110px">${g.days.map(d => `<div title="${d.d}: ${d.v || 0} views, ${d.vt || 0} votes" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;height:100%"><div style="background:var(--g);opacity:.45;height:${Math.round((d.v || 0) * 100 / mx)}%"></div><div style="background:var(--g);height:${Math.round((d.vt || 0) * 100 / mx)}%"></div></div>`).join('')}</div></div>
    <div class="g2"><div><h3>Where people come from</h3><div class="card tw"><table><thead><tr><th>Channel</th><th>Shares</th><th>Arrivals</th><th>Votes</th><th>Joins</th></tr></thead><tbody>${chans.map(x => `<tr><td>${esc(g.channels[x.k] || x.k)}</td><td>${fmt(x.s)}</td><td>${fmt(x.c)}</td><td>${fmt(x.vt)}</td><td>${fmt(x.j)}</td></tr>`).join('') || '<tr><td colspan="5" class="mut">No shares yet</td></tr>'}</tbody></table></div></div>
    <div><h3>Top mobilisers this week</h3><div class="card">${g.top.map((r, i) => `<div class="rank" style="grid-template-columns:2rem 1fr auto"><span class="n">${i + 1}</span><span><b>${esc(r.dn)}</b><div class="mut sm">${esc((D.geo.ward(r.w) || {}).name || '')} · ${fmt(r.vr)} votes · ${fmt(r.j)} joins</div></span><span class="pill ok">${fmt(r.pts)}</span></div>`).join('') || '<p class="mut">Nobody yet</p>'}</div></div></div>
    <h3>Every poll's funnel</h3><div class="card tw"><table><thead><tr><th>Poll</th><th>Views</th><th>Unique</th><th>Shares</th><th>Link arrivals</th><th>Votes</th><th>Vote rate</th><th>Joins</th></tr></thead><tbody>${g.rows.map(r => { const x = t0(r.t); return `<tr><td><b>${esc(r.title)}</b><div class="mut sm">${r.aud === 'public' ? 'public' : 'members'} · ${esc(r.status)}</div></td><td>${fmt(x.v)}</td><td>${fmt(x.u)}</td><td>${fmt(x.s)}</td><td>${fmt(x.c)}</td><td>${fmt(x.vt)}</td><td>${pct(x.vt, x.u)}</td><td>${fmt(x.j)}</td></tr>`; }).join('')}</tbody></table></div>
    <p class="mut sm">Views, shares and arrivals are activity counts and can be inflated by scripts, so they never earn points. Points are paid only for verified votes and joins, are capped, held 24 hours and can be reversed.</p>`;
  }
  let gT = null;
  async function gLoad() { try { const g = await D.backend.growth(); const v = $('#gv'); if (v) v.innerHTML = growthHTML(g); } catch (e) { const v = $('#gv'); if (v) v.innerHTML = `<div class="note r">Could not load growth (Ref ${D.errRef(e, 'growth')})</div>`; } }
  D.view('/admin/growth', {
    render() { const g = D.needAdmin('polls'); if (g) return g; if (D.role() !== 'root') return '<div class="card note r mt">Root only.</div>'; return `<h2 style="margin-top:16px">Growth</h2>${D.adminNav()}<div class="row mt"><a class="btn" href="#/admin/polls">← Polls</a><a class="btn" href="#/tv/polls" target="_blank" rel="noopener">📺 Big screen</a></div><div id="gv"><div class="card c mut mt">Loading…</div></div>`; },
    mount() { clearInterval(gT); if (D.role() !== 'root') return; gLoad(); gT = setInterval(() => { if (D.curPath !== '/admin/growth') return clearInterval(gT); gLoad(); }, 30000); }
  });
  function tvGrowth(g) {
    const t = t0(g.t), big = (n, l) => `<div class="card c"><div class="big-n" style="font-size:5vw">${fmt(n)}</div><div class="mut" style="font-size:1.6vw">${l}</div></div>`;
    return `<div style="font-size:2.4vw;font-weight:800;margin:.6vw 0">🔥 People power</div><div class="grid3" style="grid-template-columns:repeat(4,1fr)">${big(t.v, 'poll views')}${big(t.vt, 'votes')}${big(t.s, 'shares')}${big(t.j, 'joined from polls')}</div>
      <div class="card" style="margin-top:1vw"><div class="mut" style="font-size:1.5vw">Top mobilisers this week</div>${(g.top || []).map((r, i) => `<div class="rank"><span class="n">${i + 1}</span><span>${esc(r.dn)} <span class="mut">${esc((D.geo.ward(r.w) || {}).name || '')}</span></span><b>${fmt(r.pts)}</b></div>`).join('') || '<div class="mut" style="font-size:1.6vw">Share a poll to get on this board</div>'}</div>`;
  }
})();

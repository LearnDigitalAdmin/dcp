/* Public views: landing, join (Google -> ID+DOB reconcile -> self registration), my points, leaderboards, privacy. */
(function () {
  const D = window.DCP, $ = D.$, esc = D.esc, fmt = D.fmt, P = window.DCPShared.points, V = window.DCPShared.validate;
  const shown = {};
  const num = (key, val, cls) => `<b class="${cls || ''}" data-cu="${key}" data-to="${val}" data-v="${shown[key] || 0}">${fmt(shown[key] || 0)}</b>`;
  D.animate = root => D.$$('[data-cu]', root).forEach(el => { const to = +el.dataset.to; shown[el.dataset.cu] = to; D.countUp(el, to); });
  const GBTN = '<svg viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';
  const shareLink = rc => location.protocol === 'file:' ? `https://${D.config.shortLink}?ref=${rc}` : `${location.origin}${location.pathname}#/join?ref=${rc}`;
  const feedText = f => `🟢 ${esc(f.dn)}${f.w ? ' from ' + esc(f.w) : ''} just joined`;

  /* ---------------- Landing ---------------- */
  function landBody(s) {
    const g = D.geo, name = g.scopeName(), tgt = (s && s.target) || 0, total = s ? s.total : 0;
    const killed = D.state.flags && (D.state.flags.kill.publicStats);
    if (killed) return `<div class="card note mt">Live numbers are paused by HQ. You can still join below.</div>`;
    const wards = s ? s.wards.filter(w => !D.state.filters.ward || w.code === D.state.filters.ward).slice(0, 8) : [];
    const mx = Math.max(1, ...wards.map(w => w.n / w.rv));
    return `<div class="card glow mt c"><div class="mut b" style="letter-spacing:2px">MEMBERS WHO HAVE JOINED</div>${num('total', total, 'big-n')}
      <div class="mut mt">${tgt ? `Target ${fmt(tgt)} · ${D.pct(total, tgt)} there` : ''}</div>${tgt ? `<div class="barx" style="max-width:420px;margin:8px auto"><i style="width:${Math.min(100, total * 100 / tgt)}%"></i></div>` : ''}</div>
      <div class="g4 mt"><div class="stat">${num('today', s ? s.today : 0)}<span>joined today</span></div><div class="stat">${num('week', s ? s.week : 0)}<span>last 7 days</span></div>
      <div class="stat"><b>${s ? D.pct(s.youth, s.total, 0) : '0%'}</b><span>youth 18–35</span></div><div class="stat"><b>${s ? D.pct(s.F, s.total, 0) : '0%'}</b><span>women</span></div></div>
      ${s && s.feed.length ? `<div class="ticker mt"><span>${s.feed.map(feedText).join(' &nbsp;&nbsp;·&nbsp;&nbsp; ')}</span></div>` : ''}
      <h2>Which ward is leading?</h2><div class="card">${wards.map((w, i) => `<div style="margin:8px 0"><div class="row between nowrap"><span><b>${i + 1}.</b> ${esc(w.name)}</span><span class="mut">${fmt(w.n)} <span class="sm">· ${D.pct(w.n, w.rv, 2)} of voters</span></span></div><div class="barx"><i style="width:${Math.max(2, (w.n / w.rv) / mx * 100)}%"></i></div></div>`).join('') || '<p class="mut">Loading…</p>'}
      <a class="btn xs" href="#/leaders">See leaderboards →</a></div>`;
  }
  D.view('/', {
    filters: true, live: true,
    render() {
      const name = D.geo.scopeName().replace(/ (Constituency|County)$/i, ''), me = D.state.session && D.state.session.role === 'member';
      return `<section class="hero"><div class="kicker">${esc(D.config.brand.slogan)} · ${esc(D.geo.scopeName().toUpperCase())}</div>
        <h1>Skiza<br><em>${esc(name)}</em></h1>
        <p class="lead">Your voice. Your ward. Your party. Join the movement, shape who carries our flag, and be counted. It takes one minute.</p>
        <div class="row"><a class="btn pri big" href="#/join">${me ? 'My profile' : '✊ Join the movement'}</a><a class="btn big" href="#/leaders">🏆 Leaderboard</a></div>
        <p class="mut mt sm">${esc(P.REWARDS_COPY.short)}</p></section>
        ${D.flagBanner()}<div id="polls"></div><div id="v">${landBody(D._s)}</div><div id="wall"></div>
        <h2>How it works</h2><div class="g3">
        ${[['Sign in with Google', 'One tap. No password to remember.'], ['Confirm who you are', 'Enter your ID number and date of birth. If the party already registered you, we link it. If not, a short form finishes it.'], ['Earn points, climb ranks', 'Invite friends, check in daily, take part. Top members who make a real difference will be rewarded by the party.']].map(([t, d], i) => `<div class="card step"><b class="num">${i + 1}</b><div><b>${t}</b><div class="mut">${d}</div></div></div>`).join('')}</div>
        <div class="card note g mt2"><b>Rewards.</b> ${esc(P.REWARDS_COPY.long)}</div>`;
    },
    mount(main) {
      if (D.pollsMount) D.pollsMount(D.$('#polls', main), false);
      D.wallMount(D.$('#wall', main));
      D.backend.stats(D.state.filters).then(s => { D._s = s; const v = D.$('#v', main); if (v) { v.innerHTML = landBody(s); D.animate(v); } }).catch(e => { const v = D.$('#v', main); if (v) v.innerHTML = `<div class="card note r mt">Could not load numbers (Ref ${D.errRef(e)}). Pull to refresh.</div>`; });
    }
  });

  /* ---------------- Join / reconcile / self registration ---------------- */
  const J = { step: null, idNo: '', dob: '', busy: false, msg: '', errs: {}, rec: {} };
  const val = id => { const e = D.$('#' + id); return e ? e.value : ''; };
  async function initJoin(q) {
    if (q && q.ref) { try { sessionStorage.setItem('dcp.ref', q.ref.toUpperCase().slice(0, 12)); } catch (e) { /* ignore */ } }
    const s = D.state.session;
    if (!s) { J.step = 'signin'; return; }
    if (s.role !== 'member') { J.step = 'staff'; return; }
    const me = await D.backend.me().catch(e => { D.warn('join', `me() failed (${e.code || e.message}); treating as not registered yet`); return null; });
    if (me) { if (J.step === 'done') return; D.log('join', 'already a member, going to /me'); D.go('/me'); return; }
    if (!['id', 'form', 'done'].includes(J.step)) J.step = 'id';
    D.log('join', `step=${J.step}`);
  }
  const stepper = n => `<div class="steps">${['Google', 'Your ID', 'Done'].map((t, i) => `<span class="${i + 1 === n ? 'on' : i + 1 < n ? 'done' : ''}">${i + 1}. ${t}</span>`).join('')}</div>`;
  function joinHTML() {
    const kill = D.state.flags && (D.state.flags.kill.selfRegister || D.state.flags.lockdown);
    if (kill) return '<div class="card note mt">Joining is temporarily paused by the party HQ. Please check back soon.</div>';
    if (J.step === 'signin' || !J.step) return `${stepper(1)}<div class="card glow c"><h2 style="margin-top:0">Join Skiza ${esc(D.geo.scopeName().replace(/ (Constituency|County)$/i, ''))}</h2><p class="mut">Sign in with your Google account to start. We never post anything for you.</p><div class="mt"><button class="gbtn" data-act="gsign">${GBTN} Continue with Google</button></div>${D.config.mode === 'demo' ? '<p class="mut sm mt">Demo: a pretend Google chooser opens. To see a match, then use ID 30000001 and date of birth 15/03/1992.</p>' : ''}</div>`;
    if (J.step === 'staff') return `<div class="card note">You are signed in as party staff (${esc(D.role())}). Staff accounts do not join as members. <a href="#/admin">Go to admin</a>.</div>`;
    if (J.step === 'id') return `${stepper(2)}<div class="card"><h2 style="margin-top:0">Confirm your identity</h2><p class="mut">If the party already has you on its register, we will link your account. Otherwise we will take you through a short form.</p>
      <label class="f">National ID number</label><input id="j_id" inputmode="numeric" autocomplete="off" maxlength="10" placeholder="e.g. 30000001" value="${esc(J.idNo)}">
      <label class="f">Date of birth</label><input id="j_dob" inputmode="numeric" placeholder="ddmmyyyy or yyyy" maxlength="10" data-input="maskDob" value="${esc(J.dob)}">
      <label class="f">Last 4 digits of your mobile ${D.state.flags && D.state.flags.requirePhoneLast4 ? '' : '(needed if the party only has your birth year)'}</label><input id="j_l4" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="e.g. 5678" value="${esc(J.last4 || '')}">
      ${J.msg ? `<div class="note r mt">${esc(J.msg)}</div>` : ''}<button class="btn pri big mt" style="width:100%" data-act="doReconcile" ${J.busy ? 'disabled' : ''}>${J.busy ? 'Checking…' : 'Continue'}</button>
      <p class="mut sm mt">Your ID and date of birth are stored encrypted and are only used to keep one record per person.</p></div>`;
    if (J.step === 'form') return `${stepper(2)}<div class="card"><h2 style="margin-top:0">Tell us about you</h2><div class="note g">We could not find you on the party register, so let us register you now.</div>${formFields(J.rec, J.errs)}
      <label class="row mt" style="gap:8px;align-items:flex-start;flex-wrap:nowrap"><input type="checkbox" id="f_consent" style="width:auto;margin-top:4px"><span class="mut">I agree that the party may keep my details to manage my membership, in line with the Data Protection Act. I can ask for them to be deleted.</span></label>
      ${J.msg ? `<div class="note r mt">${esc(J.msg)}</div>` : ''}<button class="btn pri big mt" style="width:100%" data-act="doSelf" ${J.busy ? 'disabled' : ''}>${J.busy ? 'Saving…' : 'Join now'}</button></div>`;
    if (J.step === 'done') return doneHTML();
    return '';
  }
  function formFields(r, e) {
    const w = r.wardCode ? D.geo.ward(r.wardCode) : null, fe = k => e[k] ? `<div class="rowmsg">${esc(e[k])}</div>` : '';
    return `<div class="g2" style="margin-top:0"><div><label class="f">Surname</label><input id="f_surname" value="${esc(r.surname || '')}" autocomplete="family-name">${fe('surname')}</div><div><label class="f">Other names</label><input id="f_other" value="${esc(r.otherNames || '')}" autocomplete="given-name">${fe('otherNames')}</div></div>
    <div class="g2"><div><label class="f">ID number</label><input id="f_id" inputmode="numeric" maxlength="10" value="${esc(r.idNo || '')}">${fe('idNo')}</div><div><label class="f">Date of birth</label><input id="f_dob" inputmode="numeric" placeholder="ddmmyyyy or yyyy" maxlength="10" data-input="maskDob" value="${esc(r.dob || '')}">${fe('dob')}</div></div>
    <div class="g2"><div><label class="f">Sex</label><select id="f_sex"><option value="">Select</option><option value="F" ${r.sex === 'F' ? 'selected' : ''}>Female</option><option value="M" ${r.sex === 'M' ? 'selected' : ''}>Male</option></select>${fe('sex')}</div><div><label class="f">Mobile number</label><input id="f_phone" inputmode="tel" placeholder="07XX XXX XXX" value="${esc(r.phone || '')}">${fe('phone')}</div></div>
    <div class="g2"><div><label class="f">Ward</label><select id="f_ward" data-change="fwardChange"><option value="">Select ward</option>${D.geo.wards().map(x => `<option value="${x.code}" ${r.wardCode === x.code ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>${fe('ward')}</div><div><label class="f">Village / estate (optional)</label><select id="f_village">${villOpts(w, r.village)}</select></div></div>
    <label class="row mt" style="gap:8px"><input type="checkbox" id="f_pwd" style="width:auto" ${r.pwd ? 'checked' : ''}><span class="mut">I am a person living with a disability (optional)</span></label>`;
  }
  const villOpts = (w, cur) => `<option value="">${w ? 'Select (optional)' : 'Pick a ward first'}</option>${(w ? w.villages : []).map(v => `<option ${cur === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
  D.act('fwardChange', el => { const w = D.geo.ward(el.value); D.$('#f_village').innerHTML = villOpts(w, ''); });
  // Slashes are added only once all 8 digits are in, so a birth year alone (1990) can be typed.
  D.act('maskDob', el => { const v = el.value.replace(/[^\d\/.\-]/g, '').slice(0, 10); el.value = /^\d{8}$/.test(v) ? `${v.slice(0, 2)}/${v.slice(2, 4)}/${v.slice(4)}` : v; });
  function doneHTML() {
    const me = J.profile; if (!me) return '';
    const r = P.rankFor(me.pts), link = shareLink(me.rc);
    return `${stepper(3)}<div class="card glow c"><div style="font-size:46px">🎉</div><h2 style="margin:6px 0">Karibu, ${esc(me.name)}!</h2><p class="mut">${J.merged ? 'We found you on the party register and linked your account.' : 'You are now a registered member.'}</p>
      <div class="big-n" style="font-size:54px">${fmt(me.pts)}</div><div class="mut">points earned already</div><div class="mt"><span class="rankbadge">${esc(r.name)} · ${esc(r.sw)}</span></div></div>
      <div class="card mt"><h3>Now invite your friends: this is where points grow</h3><p class="mut">You earn ${P.ACTIONS.referral_join.pts} points for every friend who joins with your link, plus bonuses at 5, 10, 25, 50 and 100 invites.</p>
      <div class="row mt"><a class="btn pri" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent('Join me in Skiza ' + D.geo.scopeName() + '. Be counted, earn points: ' + link)}">Share on WhatsApp</a><button class="btn" data-act="copyLink" data-l="${esc(link)}">Copy my link</button><a class="btn" href="#/me">My profile</a></div>
      <p class="mut sm mt">${esc(P.REWARDS_COPY.short)}</p></div>`;
  }
  D.act('gsign', async () => { try { await D.backend.signInGoogle(); await initJoin(); D.render(); } catch (e) { D.toast('Sign-in failed. Ref ' + D.errRef(e), true); } });
  D.act('doReconcile', async () => {
    J.idNo = val('j_id').trim(); J.dob = val('j_dob').trim(); J.last4 = val('j_l4').replace(/\D/g, '').slice(0, 4); J.msg = '';
    const id = V.normId(J.idNo).value, d = V.parseDob(J.dob);
    D.log('join', 'reconcile: submit', { idDigits: id.length, dobParsed: !!d });
    if (!/^\d{7,10}$/.test(id)) { D.warn('join', 'reconcile: blocked locally, ID must be 7-10 digits'); J.msg = 'ID number must be 7 to 10 digits.'; return D.render(); }
    if (!d) { D.warn('join', 'reconcile: blocked locally, DOB did not parse'); J.msg = 'Please enter your date of birth as ddmmyyyy, or just the year.'; return D.render(); }
    J.busy = true; D.render();
    const t0 = performance.now();
    try {
      const r = await D.backend.reconcile({ idNo: id, dob: d, last4: J.last4 });
      D.log('join', `reconcile: server status=${r.status} in ${Math.round(performance.now() - t0)}ms`);
      if (r.status === 'merged') { J.profile = r.profile; J.merged = true; J.step = 'done'; }
      else if (r.status === 'help') { J.msg = 'This ID needs help from a party officer. Please visit your ward office.'; }
      else { J.step = 'form'; J.rec = { idNo: id, dob: J.dob }; J.msg = ''; }
    } catch (e) { const ref = D.errRef(e, 'reconcile'); J.msg = e.code === 'NETWORK' ? 'No connection. Please try again when you are online. (Ref ' + ref + ')' : (e.message || 'Something went wrong') + ' (Ref ' + ref + ')'; }
    J.busy = false; D.render();
  });
  D.act('doSelf', async () => {
    const pwdEl = D.$('#f_pwd'), consentEl = D.$('#f_consent');
    if (!pwdEl || !consentEl) { D.err('join', 'self-register: form elements missing from the page', { pwd: !!pwdEl, consent: !!consentEl, step: J.step }); J.msg = 'The form did not load properly. Please refresh and try again.'; return D.render(); }
    const rec = { surname: val('f_surname'), otherNames: val('f_other'), idNo: val('f_id'), dob: val('f_dob'), sex: val('f_sex'), phone: val('f_phone'), wardCode: val('f_ward'), village: val('f_village'), pwd: pwdEl.checked };
    J.rec = rec; J.errs = {}; J.msg = '';
    D.log('join', 'self-register: submit', { filled: Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, typeof v === 'boolean' ? v : !!v])), consent: consentEl.checked });
    if (!consentEl.checked) { D.warn('join', 'self-register: blocked locally, consent box not ticked'); J.msg = 'Please tick the consent box to continue.'; return D.render(); }
    const r = V.validateMember(rec, { geo: D.geo, requirePhone: true });
    if (!r.ok) { D.warn('join', 'self-register: blocked locally by validation', r.errors.map(e => `${e.f}: ${e.m}`)); r.errors.forEach(e => { J.errs[e.f] = e.m; }); J.msg = 'Please fix the highlighted fields.'; return D.render(); }
    D.log('join', 'self-register: local validation passed, requesting Turnstile + sending');
    J.busy = true; D.render();
    const t0 = performance.now();
    try {
      const out = await D.backend.selfRegister(rec, sessionStorage.getItem('dcp.ref') || '');
      D.log('join', `self-register: server status=${out.status} in ${Math.round(performance.now() - t0)}ms`, out.status === 'invalid' ? out.errors : undefined);
      if (out.status === 'ok' || out.status === 'already') { J.profile = out.profile; J.merged = false; J.step = 'done'; }
      else if (out.status === 'help') J.msg = 'We could not complete this online. Please visit your ward office for help.';
      else if (out.status === 'invalid') { out.errors.forEach(e => { J.errs[e.f] = e.m; }); J.msg = 'Please fix the highlighted fields.'; }
      else { D.err('join', 'self-register: unexpected reply, nothing was saved', out); J.msg = 'Unexpected reply from the server. Please try again. (Ref ' + D.errRef(new Error('unexpected status ' + out.status), 'self-register') + ')'; }
    } catch (e) { const ref = D.errRef(e, 'self-register'); J.msg = e.code === 'NETWORK' ? 'No connection. Your details are still on this page: try again when online. (Ref ' + ref + ')' : (e.message || 'Error') + ' (Ref ' + ref + ')'; }
    J.busy = false; D.render();
  });
  D.act('copyLink', el => { const l = el.dataset.l; (navigator.clipboard ? navigator.clipboard.writeText(l) : Promise.reject()).then(() => D.toast('Link copied. Share it!'), () => D.modal(`<h3>Your link</h3><input value="${esc(l)}" onfocus="this.select()">`)); });
  D.view('/join', {
    render() { return `<div style="max-width:560px;margin:18px auto"><div id="jv">${J._booted ? joinHTML() : '<div class="card c mut">Loading…</div>'}</div></div>`; },
    mount(main, q) { initJoin(q).then(() => { J._booted = true; const v = D.$('#jv', main); if (v) v.innerHTML = joinHTML(); }); }
  });
  D.bus.on('session', () => { J.step = null; J._booted = false; J.profile = null; J.msg = ''; });

  /* ---------------- My points ---------------- */
  D.view('/me', {
    render() { return '<div id="mev"><div class="card c mut mt">Loading…</div></div>'; },
    async mount(main) {
      if (!D.state.session) return D.go('/join');
      const me = await D.backend.me().catch(() => null); if (!me) return D.go('/join');
      const r = P.rankFor(me.pts), nx = P.nextRank(me.pts), prog = nx ? Math.round((me.pts - r.min) * 100 / (nx.min - r.min)) : 100, link = shareLink(me.rc);
      const nextMs = P.MILESTONES.find(m => m[0] > (me.refs || 0));
      const earn = Object.entries(P.ACTIONS).filter(([k]) => !['referral_bonus', 'registrar_member', 'opinion_approved', 'event_attend', 'volunteer'].includes(k));
      D.$('#mev', main).innerHTML = `<div class="card glow mt"><div class="row nowrap" style="gap:16px"><div class="ring" style="--p:${prog}"><div>${fmt(me.pts)}<small>points</small></div></div><div class="grow"><div class="mut sm">Welcome back</div><h2 style="margin:0">${esc(me.name)}</h2><div class="mt"><span class="rankbadge">${esc(r.name)} · ${esc(r.sw)}</span></div><div class="mut mt sm">${nx ? `${fmt(nx.min - me.pts)} points to ${esc(nx.name)} (${esc(nx.sw)})` : 'Top rank reached. Gwiji!'}</div></div></div></div>
      <div class="g2 mt"><div class="card"><h3>Daily check-in</h3><p class="mut">+${P.ACTIONS.daily_checkin.pts} points a day, bonus for a 7-day streak.</p><button class="btn pri" data-act="checkin">Check in today</button></div>
      <div class="card"><h3>Invite friends 🔥</h3><p class="mut">${fmt(me.refs || 0)} joined through you${nextMs ? ` · next bonus at ${nextMs[0]} invites (+${nextMs[1]})` : ''}.</p><div class="row"><a class="btn pri" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent('Join me in Skiza ' + D.geo.scopeName() + ': ' + link)}">WhatsApp</a><button class="btn" data-act="copyLink" data-l="${esc(link)}">Copy link</button>${D.config.mode === 'demo' ? '<button class="btn xs" data-act="simFriend">Demo: a friend joins</button>' : ''}</div><div class="mut sm mt">${esc(link)}</div></div></div>
      <div class="card note g mt">${esc(P.REWARDS_COPY.long)}</div>
      ${D.myVoicesHTML(me)}
      <h2>Ways to earn</h2><div class="card">${earn.map(([k, a]) => `<div class="rank" style="grid-template-columns:1fr auto"><span>${esc(a.label)}${a.cap && a.cap.day ? ` <span class="mut sm">(up to ${a.cap.day}/day)</span>` : ''}</span><span class="pill ok">+${a.pts || 'bonus'}</span></div>`).join('')}</div>
      <h2>Recent activity</h2><div class="card">${(me.led || []).slice(0, 12).map(l => `<div class="rank" style="grid-template-columns:1fr auto"><span>${esc(l.label)}<div class="mut sm">${new Date(l.t).toLocaleString('en-KE')}</div></span><span class="pill ok">+${l.p}</span></div>`).join('') || '<p class="mut">Nothing yet. Check in to get started.</p>'}</div>`;
    }
  });
  D.act('checkin', async () => { try { const r = await D.backend.checkin(); D.toast(r.already ? 'Already checked in today. See you tomorrow!' : `Checked in! Streak: ${r.streak} day${r.streak > 1 ? 's' : ''}`); D.render(); } catch (e) { D.toast(e.message, true); } });
  D.act('simFriend', async () => { const n = await D.backend.simulateFriend(); D.toast(`${n} joined with your link: +${P.ACTIONS.referral_join.pts} points`); D.render(); });

  /* ---------------- Leaderboards ---------------- */
  let tab = 'members', LB = null;
  const lbHTML = () => {
    if (!LB) return '<p class="mut">Loading…</p>';
    const rows = tab === 'members' ? LB.members : LB.mobilisers;
    return rows.length ? rows.map((r, i) => `<div class="rank ${r.me ? 'me' : ''}"><span class="n">${i + 1}</span><span><b>${esc(r.dn)}</b>${r.me ? ' (you)' : ''}<div class="mut sm">${esc(r.w || '')}${tab === 'members' ? ' · ' + esc(P.rankFor(r.pts).name) : ''}</div></span><span class="pill ok">${fmt(tab === 'members' ? r.pts : r.n)} ${tab === 'members' ? 'pts' : 'invited'}</span></div>`).join('') : '<p class="mut">No one here yet. Be the first!</p>';
  };
  D.view('/leaders', {
    filters: true, live: true,
    render() { return `<h2 style="margin-top:18px">Leaderboard</h2><div class="chips mb"><button class="chip ${tab === 'members' ? 'on' : ''}" data-act="lbTab" data-t="members">Top members</button><button class="chip ${tab === 'mobilisers' ? 'on' : ''}" data-act="lbTab" data-t="mobilisers">Top mobilisers</button></div><div class="card" id="lb">${lbHTML()}</div><div class="card note g mt">${esc(P.REWARDS_COPY.short)} Points come from real activity only: duplicate or fake accounts are removed.</div>`; },
    mount(main) { D.backend.leaders(D.state.filters).then(l => { LB = l; const e = D.$('#lb', main); if (e) e.innerHTML = lbHTML(); }); }
  });
  D.act('lbTab', el => { tab = el.dataset.t; D.render(); });

  D.view('/privacy', { render: () => `<div class="card mt" style="max-width:720px;margin-inline:auto"><h2 style="margin-top:0">Privacy</h2><p class="mut">The party keeps your name, ID number, date of birth, phone number and ward to manage your membership. ID, date of birth and phone are stored encrypted. Only authorised party officials can see members, and only masked in lists. You can ask for your data to be corrected or deleted through your ward office. Public pages only ever show totals, and first names with a ward for the leaderboard. A message you send to an aspirant is private: that campaign and party HQ see it with your first name, ward and village.</p><p class="mut sm">Draft wording for the demo: final text to be approved by the party's data protection counsel and registered with the ODPC.</p></div>` });
})();

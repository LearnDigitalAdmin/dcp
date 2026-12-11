/* Shell: header (official emblem), global filters, sync chip, bottom nav, demo role switcher. */
(function () {
  const D = window.DCP, $ = D.$, esc = D.esc;
  let kind = null;

  const scopeName = () => D.geo.scopeName();
  const brandName = () => { const n = scopeName().replace(/ (Constituency|County)$/i, ''); return n.toUpperCase(); };

  D.logoImg = (cls) => `<img class="${cls || 'logo'}" src="${esc(D.config.brand.logo)}" alt="DCP emblem" onerror="this.outerHTML='<span class=&quot;${cls || 'logo'} ph&quot;>DCP</span>'">`;

  function filtersHTML() {
    const f = D.state.filters, g = D.geo, wards = g.wards().filter(w => (!f.constCode || w.constCode === f.constCode));
    const w = f.ward ? g.ward(f.ward) : null, vill = w ? w.villages : [];
    const showConst = D.config.scope.level !== 'constituency';
    return `<div class="filters" id="filters">
      ${showConst ? `<select data-change="fConst" aria-label="Constituency"><option value="">All constituencies</option>${g.constituencies().map(c => `<option value="${c.code}" ${f.constCode === c.code ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
      <select data-change="fWard" aria-label="Ward"><option value="">All wards</option>${wards.map(x => `<option value="${x.code}" ${f.ward === x.code ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <select data-change="fVillage" aria-label="Village" ${w ? '' : 'disabled'}><option value="">${w ? 'All villages' : 'Pick a ward first'}</option>${vill.map(v => `<option ${f.village === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <input type="date" data-change="fFrom" value="${f.from}" aria-label="From date" title="From date">
      <input type="date" data-change="fTo" value="${f.to}" aria-label="To date" title="To date">
      <div class="fx">${(f.ward || f.village || f.from || f.to || f.constCode) ? '<button class="btn xs" data-act="fClear">Clear</button>' : ''}</div></div>`;
  }
  const setF = (k, v) => { Object.assign(D.state.filters, { [k]: v }); if (k === 'ward') D.state.filters.village = ''; if (k === 'constCode') { D.state.filters.ward = ''; D.state.filters.village = ''; } D.store.set('filters', D.state.filters); D.render(); };
  D.act('fConst', el => setF('constCode', el.value)); D.act('fWard', el => setF('ward', el.value)); D.act('fVillage', el => setF('village', el.value));
  D.act('fFrom', el => setF('from', el.value)); D.act('fTo', el => setF('to', el.value));
  D.act('fClear', () => { D.state.filters = { countyCode: '', constCode: '', ward: '', village: '', from: '', to: '' }; D.store.set('filters', D.state.filters); D.render(); });

  function navItems() {
    const a = [['/', '🏠', 'Home'], [D.backend.hasMe && D.backend.hasMe() ? '/me' : '/join', D.backend.hasMe && D.backend.hasMe() ? '⭐' : '✊', D.role() === 'member' ? 'Me' : 'Join'], ['/aspirants', '🎤', 'Aspirants'], ['/polls', '📊', 'Polls'], ['/leaders', '🏆', 'Leaders']];
    if (D.isAdmin()) a.push(['/admin', '📊', 'Admin']);
    return a;
  }
  function chrome() {
    const s = D.state.session;
    return `${D.config.mode === 'demo' ? '<div class="demo">DEMO: simulated data on this device only. Nothing here is real or sent anywhere.</div>' : ''}
    <header class="top"><div class="wrap">
      <div class="bar1">
        <a class="brand" href="#/">${D.logoImg('logo')}<span style="min-width:0"><b>SKIZA <i>${esc(brandName())}</i></b><small>${esc(D.config.brand.party)} · ${esc(D.config.brand.slogan)}</small></span></a>
        <nav class="tabs" id="tabs"></nav>
        ${D.pwaBtn ? D.pwaBtn() : ''}
        <span class="sync" id="sync" data-act="syncPanel" role="button" tabindex="0"></span>
        ${s ? `<button class="btn xs" data-act="signOut" title="${esc(s.email || '')}">Sign out</button>` : ''}
      </div>
      <div id="fbar"></div>
    </div></header>
    <main class="wrap" id="main"></main>
    <footer><div class="wrap">${esc(D.config.brand.party)} · ${esc(D.config.brand.slogan)}. ${esc(window.DCPShared.points.REWARDS_COPY.short)} <a href="#/privacy">Privacy</a></div></footer>
    <nav class="bot" id="bnav"></nav>
    <div id="rolebox"></div>`;
  }
  D.shell = (path, v) => {
    const app = $('#app'), k = v.bare ? 'bare' : 'full';
    if (kind !== k) { app.innerHTML = k === 'bare' ? '<div id="main"></div>' : chrome(); kind = k; }
    if (k === 'bare') return;
    D.shellStatus();
    const on = p => (p === '/' ? path === '/' : path.startsWith(p));
    const items = navItems();
    $('#tabs').innerHTML = items.map(([p, , l]) => `<a href="#${p}" class="${on(p) ? 'on' : ''}">${l}</a>`).join('');
    $('#bnav').innerHTML = items.map(([p, i, l]) => `<a href="#${p}" class="${on(p) ? 'on' : ''}"><i>${i}</i>${l}</a>`).join('');
    $('#fbar').innerHTML = v.filters ? filtersHTML() : '';
    const fl = D.state.flags;
    const rb = $('#rolebox');
    if (D.config.mode === 'demo') rb.innerHTML = `<span class="demo-role" data-act="roleSwitch">Demo role: <b>${esc(D.role())}</b> ▾</span>`;
    // banner for killed / locked features
    if (fl && (fl.lockdown || fl.readOnly)) { /* shown on pages */ }
  };
  D.shellStatus = async () => {
    const el = $('#sync'); if (!el) return;
    let c = { pending: 0, syncing: 0, rejected: 0 }; try { c = await D.outbox.counts(); } catch (e) { /* ignore */ }
    const off = !D.net.online(), pend = c.pending + c.syncing, bad = c.rejected + (c.duplicate || 0);
    el.className = 'sync' + (off ? ' off' : pend ? ' pend' : '');
    el.innerHTML = `<i></i>${off ? 'Offline' : pend ? 'Syncing' : 'Online'}${pend ? ` · ${pend} waiting` : ''}${bad ? ` · ${bad} need attention` : ''}`;
  };
  D.bus.on('outbox', () => D.shellStatus()); D.bus.on('net', () => D.shellStatus());
  D.bus.on('session', () => { kind = null; D.render(); });

  const PILL = { pending: ['warn', 'waiting to send'], syncing: ['info', 'sending…'], synced: ['ok', 'saved ✓'], duplicate: ['bad', 'already on file'], rejected: ['bad', 'fix needed'] };
  /** What went wrong with one queued record, and what to do about it. */
  D.syncProblem = i => {
    const V = window.DCPShared.validate, r = i.result || {};
    if (i.status === 'duplicate') {
      const x = r.existing || {}, w = x.wardCode && D.geo.ward(x.wardCode);
      return { what: `This ID is already registered${x.name ? ' to ' + x.name : ''}${w ? ' in ' + w.name : ''}${x.regDate ? ' on ' + x.regDate : ''}. Nothing was changed.`, todo: V.duplicateAdvice(x) };
    }
    if (i.status === 'rejected') return { what: (r.errors || []).map(e => e.m).join('; ') || 'The server did not accept this record.', todo: V.advise(r.errors) || 'Fix the record and save it again.' };
    if (i.err === 'auth') return { what: 'Your sign-in expired.', todo: 'Sign in again. The record is kept and will send.' };
    if (i.err === 'paused') return { what: 'HQ has paused data entry.', todo: 'Keep the app data; it sends when entry reopens.' };
    if (i.err === 'net') return { what: 'Network problem, retrying.', todo: '' };
    return null;
  };
  D.syncRow = (i, canFix) => {
    const p = D.syncProblem(i), failed = i.status === 'duplicate' || i.status === 'rejected', [cls, label] = PILL[i.status] || PILL.pending;
    return `<div class="rank" style="grid-template-columns:1fr"><span>${esc(i.label || 'Record')} <span class="mut sm">${esc(i.idMask)}${i.ref ? ' · ' + esc(i.ref) : ''}</span>${p ? `<div class="${failed ? 'rowmsg' : 'mut sm'}">${esc(p.what)}</div>${p.todo ? `<div class="mut sm">➜ ${esc(p.todo)}</div>` : ''}` : ''}</span><span class="row" style="gap:6px"><span class="pill ${cls}">${label}</span>${failed && canFix && i.payload && i.payload.idNo ? `<button class="btn xs" data-act="fixItem" data-cid="${esc(i.cid)}">Fix</button>` : ''}${failed ? `<button class="btn xs" data-act="dropItem" data-cid="${esc(i.cid)}">Dismiss</button>` : ''}</span></div>`;
  };
  const syncModal = async () => {
    const l = (await D.outbox.list()).sort((a, b) => b.ts - a.ts).slice(0, 40), c = await D.outbox.counts();
    D.modal(`<h3 id="sync_h">Sync status</h3><p class="mut">${D.net.online() ? 'You are online.' : 'You are offline. Entries are safe on this device and will send automatically when the connection returns.'}</p>
      <div class="row mt"><span class="pill ok">${c.synced} saved</span><span class="pill warn">${c.pending + c.syncing} waiting</span><span class="pill bad">${c.duplicate} already on file</span><span class="pill bad">${c.rejected} fix needed</span></div>
      <div class="mt" style="max-height:40vh;overflow:auto">${l.map(i => D.syncRow(i, false)).join('') || '<p class="mut">Nothing queued. Saved records leave this list automatically.</p>'}</div>
      <div class="row mt"><button class="btn pri" data-act="syncNow">Sync now</button><button class="btn" data-act="clearDone">Dismiss all problems</button></div>`);
  };
  D.act('syncPanel', syncModal);
  D.act('dropItem', async el => { await D.outbox.remove(el.dataset.cid); if (D.$('#dlg') && D.$('#dlg').open && D.$('#sync_h')) await syncModal(); });
  D.act('syncNow', () => { D.outbox.kick(); D.toast('Syncing…'); });
  D.act('clearDone', async () => { if (!confirm('Dismiss all duplicate and rejected entries? They have NOT been saved.')) return; await D.outbox.clearDone(); D.closeModal(); D.toast('Cleared'); });
  D.act('signOut', async () => { await D.backend.signOut(); D.go('/'); });
  D.act('roleSwitch', () => {
    D.modal(`<h3>Demo: switch role</h3><p class="mut">In the real system nobody can pick a role: admins are added by invitation and their role is read from a signed token. This switcher exists only so you can see each view.</p>
      <div class="grid mt" style="grid-template-columns:1fr 1fr">${[['visitor', 'Visitor'], ['member', 'Member (Google sign-in)'], ['root', 'Root'], ['special', 'Special admin'], ['candidate', 'Candidate agent'], ['agent', 'Party agent']].map(([r, l]) => `<button class="btn ${D.role() === r ? 'pri' : ''}" data-act="setRole" data-r="${r}">${l}</button>`).join('')}</div>
      <div class="row mt"><button class="btn red xs" data-act="resetDemo">Reset demo data</button></div>`);
  });
  D.act('setRole', async el => { D.closeModal(); await D.backend.demoRole(el.dataset.r); const r = el.dataset.r; D.go(['root', 'special', 'candidate', 'agent'].includes(r) ? '/admin' : r === 'member' ? '/join' : '/'); });
  D.act('resetDemo', () => D.backend.resetDemo());

  /* Guards used by views */
  D.needAdmin = (cap) => {
    if (!D.isAdmin()) return `<div class="card note r mt">This area is for party officials. Admins are added by invitation: there is no sign-up. ${D.config.mode === 'demo' ? 'In this demo use the role switcher at the bottom.' : ''}</div>`;
    if (cap && !D.can(cap)) return `<div class="card note r mt">Your role (${esc(D.role())}) does not include this area.</div>`;
    return '';
  };
  D.flagBanner = () => {
    const f = D.state.flags; if (!f) return '';
    const k = f.kill || {}, off = Object.keys(k).filter(x => k[x]);
    return (f.lockdown ? '<div class="note r mb"><b>LOCKDOWN:</b> HQ has paused the system. Only root can act.</div>' : '') + (f.readOnly ? '<div class="note mb"><b>Read-only mode:</b> data entry is paused by HQ.</div>' : '') + (off.length && D.isAdmin() ? `<div class="note mb">Switched off by HQ: ${off.map(esc).join(', ')}</div>` : '');
  };
})();

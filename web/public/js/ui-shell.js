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
    const a = [['/', '🏠', 'Home'], [D.backend.hasMe && D.backend.hasMe() ? '/me' : '/join', D.backend.hasMe && D.backend.hasMe() ? '⭐' : '✊', D.role() === 'member' ? 'Me' : 'Join'], ['/leaders', '🏆', 'Leaders']];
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
    const off = !D.net.online(), pend = c.pending + c.syncing;
    el.className = 'sync' + (off ? ' off' : pend ? ' pend' : '');
    el.innerHTML = `<i></i>${off ? 'Offline' : pend ? 'Syncing' : 'Online'}${pend ? ` · ${pend} waiting` : ''}${c.rejected ? ` · ${c.rejected} need attention` : ''}`;
  };
  D.bus.on('outbox', () => D.shellStatus()); D.bus.on('net', () => D.shellStatus());
  D.bus.on('session', () => { kind = null; D.render(); });

  D.act('syncPanel', async () => {
    const l = (await D.outbox.list()).sort((a, b) => b.ts - a.ts).slice(0, 40), c = await D.outbox.counts();
    const pill = i => ({ pending: '<span class="pill warn">waiting</span>', syncing: '<span class="pill info">sending</span>', synced: '<span class="pill ok">saved</span>', duplicate: '<span class="pill info">already on file</span>', rejected: '<span class="pill bad">fix needed</span>' }[i.status]);
    D.modal(`<h3>Sync status</h3><p class="mut">${D.net.online() ? 'You are online.' : 'You are offline. Entries are safe on this device and will send automatically when the connection returns.'}</p>
      <div class="row mt"><span class="pill ok">${c.synced} saved</span><span class="pill warn">${c.pending + c.syncing} waiting</span><span class="pill info">${c.duplicate} already on file</span><span class="pill bad">${c.rejected} fix needed</span></div>
      <div class="mt" style="max-height:40vh;overflow:auto">${l.map(i => `<div class="rank" style="grid-template-columns:1fr auto"><span>${esc(i.label || 'Record')} <span class="mut">${esc(i.idMask)}</span>${i.result && i.result.errors ? `<div class="rowmsg">${esc(i.result.errors.map(e => e.m).join('; '))}</div>` : ''}${i.err === 'net' ? '<div class="mut sm">Network problem: retrying</div>' : ''}</span>${pill(i)}</div>`).join('') || '<p class="mut">Nothing queued.</p>'}</div>
      <div class="row mt"><button class="btn pri" data-act="syncNow">Sync now</button><button class="btn" data-act="clearDone">Clear finished</button></div>`);
  });
  D.act('syncNow', () => { D.outbox.kick(); D.toast('Syncing…'); });
  D.act('clearDone', async () => { await D.outbox.clearDone(); D.closeModal(); D.toast('Cleared'); });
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

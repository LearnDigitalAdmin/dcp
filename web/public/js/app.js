/* Boot */
(async function () {
  const D = window.DCP;
  try {
    const lg = D.store.get('logo', null); if (lg) D.config.brand.logo = lg;
    await D.backend.init();
    D.state.filters = Object.assign(D.state.filters, D.store.get('filters', {}));
    if (D.state.filters.ward && !D.geo.ward(D.state.filters.ward)) D.state.filters = { countyCode: '', constCode: '', ward: '', village: '', from: '', to: '' };
    try { D.state.flags = await D.backend.flags(); } catch (e) { /* offline */ }
    D.backend.subscribe(() => D.refresh());
    D.bus.on('data', async () => { try { D.state.flags = await D.backend.flags(); } catch (e) { /* ignore */ } });
    if (D.config.mode === 'demo' && D.store.get('sim', false)) D.backend.sim(true);
    if (!location.hash) location.hash = '#/';
    D.render();
    if ('serviceWorker' in navigator && D.config.mode === 'live' && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  } catch (e) { console.error(e); document.getElementById('app').innerHTML = `<div class="wrap"><div class="card note r mt">Could not start. Ref ${D.errRef(e)}. Please refresh.</div></div>`; }
})();

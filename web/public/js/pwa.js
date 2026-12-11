/* Always-visible "Install app" button until the app is installed (or running standalone).
 * Uses the native prompt when Chrome/Edge offers it; otherwise shows short device-specific steps. */
(function () {
  const D = window.DCP; if (D.config.mode !== 'live') return;
  let ev = null, done = false;
  const mm = q => window.matchMedia && matchMedia(q).matches;
  const standalone = () => mm('(display-mode: standalone)') || mm('(display-mode: window-controls-overlay)') || mm('(display-mode: minimal-ui)') || navigator.standalone === true;
  const show = () => !standalone() && !done;
  D.pwaBtn = () => show() ? '<button class="btn xs pwa" id="pwa" data-act="pwaInstall">⬇ Install app</button>' : '';
  function upd() {
    const el = document.getElementById('pwa');
    if (!show()) { if (el) el.remove(); return; }
    if (el) return;
    const s = document.getElementById('sync'); if (!s || !s.parentNode) return;
    s.insertAdjacentHTML('beforebegin', D.pwaBtn());
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); ev = e; upd(); });
  window.addEventListener('appinstalled', () => { done = true; ev = null; upd(); D.toast && D.toast('App installed ✓'); });
  try { matchMedia('(display-mode: standalone)').addEventListener('change', upd); } catch (e) { /* old browser */ }
  D.bus.on('session', () => setTimeout(upd, 0)); D.bus.on('net', upd);
  setTimeout(upd, 300);
  function help() {
    const ua = navigator.userAgent, ios = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), inapp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)/i.test(ua);
    const steps = inapp ? 'This in-app browser cannot install apps. Tap <b>⋮ / Share → Open in Chrome</b> (or Safari), then tap <b>Install app</b> again.'
      : ios ? 'Tap the <b>Share</b> button in Safari, then <b>Add to Home Screen</b>, then <b>Add</b>.'
      : /android/i.test(ua) ? 'In Chrome tap the <b>⋮ menu</b>, then <b>Install app</b> (or <b>Add to Home screen</b>).'
      : 'In Chrome or Edge click the <b>install icon</b> at the right of the address bar, or the <b>⋮ menu → Install Skiza</b>.';
    D.modal(`<h3>Install the app</h3><p class="mut">Works offline and opens like a normal app.</p><p class="mt">${steps}</p>`);
  }
  D.act('pwaInstall', async () => {
    if (!ev) return help();
    const p = ev; ev = null;
    try { p.prompt(); const r = await p.userChoice; if (r && r.outcome === 'accepted') { done = true; } } catch (e) { /* prompt unavailable */ }
    upd();
  });
})();

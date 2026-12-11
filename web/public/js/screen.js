/* Big-screen results page. Deliberately plain ES5, no frameworks, no storage requirement, no service worker: it has to run on
 * old smart-TV browsers, set-top boxes and projectors. The link (#k=TOKEN) is the only credential; ONE device may show it at a time. */
(function () {
  'use strict';
  var W = 1920, H = 1080, ROT_MS = 15000, S = { k: '', sid: '', seq: -1, r: '', e: '', st: '', d: null, bad: 0, stop: false, wait: 5000, t: 0, rot: 0, ri: 0 };
  var $v = document.getElementById('v'), $st = document.getElementById('stage');
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmt(n) { n = Math.round(Number(n) || 0); return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function pct(v) { return v == null ? '-' : (v * 100).toFixed(1) + '%'; }
  function clock() { var d = new Date(), m = d.getMinutes(); return d.getHours() + ':' + (m < 10 ? '0' : '') + m; }
  function rid() { var a = '', c = 'abcdefghijklmnopqrstuvwxyz0123456789', i; try { var u = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(u); for (i = 0; i < 16; i++) a += c.charAt(u[i] % 36); return a; } catch (e) { for (i = 0; i < 16; i++) a += c.charAt(Math.floor(Math.random() * 36)); return a; } }
  try { S.sid = localStorage.getItem('dcp_scr_sid') || ''; if (!S.sid) { S.sid = rid(); localStorage.setItem('dcp_scr_sid', S.sid); } } catch (e) { S.sid = S.sid || rid(); }   // reload on the same TV keeps its seat
  var m = /[#&?]k=([A-Za-z0-9_-]{32})/.exec(location.hash || ''); S.k = m ? m[1] : '';

  function fit() {
    var w = window.innerWidth || document.documentElement.clientWidth || W, h = window.innerHeight || document.documentElement.clientHeight || H, s = Math.min(w / W, h / H), x = Math.max(0, (w - W * s) / 2), y = Math.max(0, (h - H * s) / 2), t = 'scale(' + s + ')';
    $st.style.left = x + 'px'; $st.style.top = y + 'px'; $st.style.webkitTransform = t; $st.style.transform = t;
  }
  window.onresize = fit; fit();

  function msg(html, cls) { $v.innerHTML = '<div class="abs hd"><b>Live results</b><span class="clk">' + clock() + '</span></div><div class="abs msg ' + (cls || '') + '">' + html + '</div>'; }

  function render() {
    var d = S.d; if (!d || !d.live) return;
    var L = d.live, top = (L.nodes[L.level] || {})[L.code] || { n: 0, N: 0, cands: [], valid: 0, turnout: null }, byId = {}, i, c, html = '';
    for (i = 0; i < L.cands.length; i++) byId[L.cands[i].id] = L.cands[i];
    var rows = (top.cands || []).slice().sort(function (a, b) { return b.v - a.v; }), max = rows.length && rows[0].v ? rows[0].v : 1;
    html += '<div class="abs hd"><b>' + esc(d.name) + '</b><span class="badge" style="left:' + (60 + Math.min(900, esc(d.name).length * 21)) + 'px;background:' + (d.type === 'primary' ? '#e0a800;color:#201700' : '#1f8a4c') + '">' + (d.type === 'primary' ? 'PARTY PRIMARY' : 'GENERAL ELECTION') + '</span>' + (d.state !== 'open' ? '<span class="badge" style="left:' + (60 + Math.min(900, esc(d.name).length * 21) + 300) + 'px;background:#444">' + esc(String(d.state).toUpperCase()) + '</span>' : '') + '<span class="live">&#9679; LIVE</span><span class="clk">' + clock() + '</span></div>';
    if (d.demo) html += '<div class="abs demo">DEMONSTRATION &middot; SIMULATED DATA &middot; NOT REAL RESULTS</div><div class="abs wm">DEMO</div>';
    var y0 = d.demo ? 150 : 110;
    html += '<div class="abs ttl" style="top:' + y0 + 'px">' + esc(L.pos) + '</div>';
    html += '<div class="abs sub" style="top:' + (y0 + 74) + 'px">Stations reporting <b style="color:#eef5ef">' + fmt(top.n) + ' / ' + fmt(top.N) + '</b> &nbsp;&middot;&nbsp; Turnout <b style="color:#eef5ef">' + pct(top.turnout) + '</b> &nbsp;&middot;&nbsp; Valid votes <b style="color:#eef5ef">' + fmt(top.valid) + '</b></div>';
    var py = y0 + 130;
    html += '<div class="abs panel" style="left:40px;top:' + py + 'px;width:1100px;height:' + (1000 - py) + 'px">';
    for (i = 0; i < rows.length && i < 7; i++) {
      c = byId[rows[i].id] || { n: rows[i].id, p: '' };
      html += '<div class="row ' + (c.own ? 'own' : '') + '" style="top:' + (20 + i * 112) + 'px"><div class="nm">' + (i === 0 && rows[i].v ? '&#128081; ' : '') + esc(c.n) + ' <small>' + esc(c.p) + '</small></div><div class="vt">' + fmt(rows[i].v) + ' &nbsp; ' + pct(rows[i].ofValid) + '</div><div class="bar"><div class="fill" style="width:' + Math.max(1, Math.round(rows[i].v / max * 100)) + '%"></div></div></div>';
    }
    if (!rows.length) html += '<div class="row" style="top:40px"><div class="nm" style="color:#9db5a3">Waiting for the first results&hellip;</div></div>';
    html += '</div>';
    var wards = [], k; for (k in (L.nodes.w || {})) if (L.nodes.w.hasOwnProperty(k)) wards.push([k, L.nodes.w[k]]);
    wards.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
    var tl = [], lv, cd; for (lv in (L.tally || {})) for (cd in L.tally[lv]) tl.push([lv, cd, L.tally[lv][cd]]);
    html += '<div class="abs panel" style="left:1180px;top:' + py + 'px;width:700px;height:' + (1000 - py) + 'px"><div class="h3">' + (L.level === 'w' ? 'Result by candidate' : 'Wards') + '</div>';
    var wy = 60, shown = 0;
    for (i = 0; i < wards.length && shown < 11 && L.level !== 'w'; i++, shown++) {
      var wn = wards[i][1], best = (wn.cands || []).slice().sort(function (a, b) { return b.v - a.v; })[0], bc = best && best.v ? (byId[best.id] || {}).n : '-';
      html += '<div class="wr" style="top:' + wy + 'px">' + esc((d.names.w || {})[wards[i][0]] || wards[i][0]) + ' <i>' + wn.n + '/' + wn.N + ' &middot; ' + esc(bc) + ' ' + (best && best.v ? pct(best.ofValid) : '') + '</i></div>'; wy += 46;
    }
    if (tl.length) {
      html += '<div class="h3" style="top:' + (wy + 14) + 'px">Tally officers vs stations</div>'; wy += 66;
      for (i = 0; i < tl.length && i < 4; i++) { var t = tl[i][2], nm = tl[i][0] === 'w' ? (d.names.w || {})[tl[i][1]] || tl[i][1] : 'Constituency ' + ((d.names.c || {})[tl[i][1]] || tl[i][1]); html += '<div class="wr" style="top:' + wy + 'px">' + esc(nm) + ' <i class="' + (t.diff && t.diff.match ? 'ok' : 'bad') + '">' + (t.diff && t.diff.match ? 'matches' : 'differs by ' + fmt(Math.abs(t.diff ? t.diff.valid : 0)) + ' votes') + (t.partial ? ' (partial)' : '') + '</i></div>'; wy += 46; }
    }
    html += '</div>';
    var fd = (L.feed || []), ft = ''; for (i = 0; i < fd.length && i < 6; i++) ft += (i ? ' &#9679; ' : '') + esc(fd[i].p);
    html += '<div class="abs dots">' + (d.races.length > 1 && !d.pinned ? (function () { var s = ''; for (var j = 0; j < d.races.length; j++) s += d.races[j].r === d.r ? '&#9679; ' : '&#9675; '; return s; })() : '') + '</div>';
    html += '<div class="abs tk">&nbsp;Ledger #' + fmt(L.head && L.head.seq) + ' &middot; ' + esc(String((L.head && L.head.hash) || '').slice(0, 16)) + ' &nbsp;&#9679;&nbsp; ' + ft + '</div>';
    $v.innerHTML = html;
  }

  function post(body, cb) {
    var x = new XMLHttpRequest(); x.open('POST', '/api/screen/poll', true); x.timeout = 20000; x.setRequestHeader('Content-Type', 'application/json');
    x.onreadystatechange = function () { if (x.readyState !== 4) return; var j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* not json */ } cb(x.status, j); };
    x.ontimeout = function () { cb(0, null); }; x.onerror = function () { cb(0, null); }; x.send(JSON.stringify(body));
  }
  function later(ms) { clearTimeout(S.t); if (!S.stop) S.t = setTimeout(tick, ms); }
  function tick() {
    var body = { k: S.k, s: S.sid, seq: S.seq, r: S.r, e: S.e, st: S.st };
    post(body, function (code, j) {
      if (code === 200 && j) {
        S.wait = 5000; S.bad = 0;
        if (j.empty) { msg('No election is open yet.<br><span style="font-size:36px;color:#9db5a3">This screen will start by itself.</span>'); return later(8000); }
        if (!j.same) { S.d = j; S.seq = j.seq; S.r = j.r; S.e = j.e; S.st = j.state; render(); }
        else { var c = document.querySelector('.clk'); if (c) c.innerHTML = clock(); }
        return later(S.wait);
      }
      var cd = j && j.error && j.error.code;
      if (code === 403 || (code === 404)) { S.stop = true; return msg(cd === 'EXPIRED' ? 'This link has expired.' : cd === 'REVOKED' ? 'This link has been switched off.' : 'This link is not valid.', 'bad'); }
      if (code === 409) { msg('Another screen is already showing this link.<br><span style="font-size:36px;color:#9db5a3">Waiting for a free seat&hellip;</span>'); return later(6000); }
      if (code === 429) { S.wait = Math.min(30000, S.wait * 2); return later(S.wait); }
      if (code === 503 && cd === 'LOCKDOWN') { msg('Results are paused by HQ.'); return later(15000); }
      S.bad++; S.wait = Math.min(30000, 5000 + S.bad * 5000); if (!S.d) msg('Connecting&hellip;'); else { var c2 = document.querySelector('.clk'); if (c2) c2.innerHTML = '&#9888; reconnecting'; }
      later(S.wait);
    });
  }
  function rotate() {   // next race every 15 s unless HQ pinned one
    if (!S.d || S.d.pinned || !S.d.races || S.d.races.length < 2) return;
    var i = 0, j; for (j = 0; j < S.d.races.length; j++) if (S.d.races[j].r === S.r) i = j;
    S.r = S.d.races[(i + 1) % S.d.races.length].r; S.seq = -1; later(0);
  }
  function full() { var e = document.documentElement, f = e.requestFullscreen || e.webkitRequestFullscreen || e.mozRequestFullScreen || e.msRequestFullscreen; try { if (f) f.call(e); } catch (x) { /* TV browsers may refuse */ } }
  var idle = 0; function wake() { document.body.className = ''; clearTimeout(idle); idle = setTimeout(function () { document.body.className = 'idle'; }, 3000); }
  document.onmousemove = wake; document.onclick = full; document.onkeydown = function (ev) { if ((ev.keyCode || ev.which) === 13 || (ev.keyCode || ev.which) === 70) full(); };
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(function () { }); } catch (x) { /* optional */ }
  setInterval(function () { var c = document.querySelector('.clk'); if (c && S.d) c.innerHTML = clock(); }, 20000);
  if (!S.k) { S.stop = true; msg('Open the link HQ gave you.<br><span style="font-size:36px;color:#9db5a3">It ends with #k=&hellip;</span>', 'bad'); }
  else { msg('Connecting&hellip;'); tick(); setInterval(rotate, ROT_MS); }
})();

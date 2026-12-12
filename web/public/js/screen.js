/* Big-screen results page. Plain ES5, no frameworks: runs on old smart-TV browsers. HQ (root) decides what is shown, remotely;
 * this page only draws what the server sends: the focus race, the races one level down, winners and the ticker.
 * The link (#k=TOKEN) is the only credential; ONE device may show it at a time. */
(function () {
  'use strict';
  var W = 1920, H = 1080, COL = ['#3b82f6', '#10b981', '#a855f7', '#f97316', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'], CHILD = { n: 'k', k: 'c', c: 'w' }, LVN = { n: 'National', k: 'County', c: 'Constituency', w: 'Ward' }, CHN = { k: 'Counties', c: 'Constituencies', w: 'Wards' };
  var S = { k: '', sid: '', seq: -1, r: '', e: '', st: '', cv: -1, d: null, bad: 0, stop: false, wait: 5000, t: 0, pv: {}, pw: {}, page: 0, key: '' };
  var $v = document.getElementById('v'), $st = document.getElementById('stage'), anim = [], raf = window.requestAnimationFrame || window.webkitRequestAnimationFrame || function (f) { return setTimeout(function () { f(new Date().getTime()); }, 33); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmt(n) { n = Math.round(Number(n) || 0); return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function p1(v) { return ((Number(v) || 0) * 100).toFixed(1); }
  function clock() { var d = new Date(), m = d.getMinutes(); return d.getHours() + ':' + (m < 10 ? '0' : '') + m; }
  function ini(n) { var a = String(n || '?').replace(/[^A-Za-z ]/g, '').split(/\s+/); return ((a[0] || '?').charAt(0) + (a.length > 1 ? a[a.length - 1].charAt(0) : '')).toUpperCase(); }
  function rid() { var a = '', c = 'abcdefghijklmnopqrstuvwxyz0123456789', i; try { var u = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(u); for (i = 0; i < 16; i++) a += c.charAt(u[i] % 36); return a; } catch (e) { for (i = 0; i < 16; i++) a += c.charAt(Math.floor(Math.random() * 36)); return a; } }
  try { S.sid = localStorage.getItem('dcp_scr_sid') || ''; if (!S.sid) { S.sid = rid(); localStorage.setItem('dcp_scr_sid', S.sid); } } catch (e) { S.sid = S.sid || rid(); }
  var m = /[#&?]k=([A-Za-z0-9_-]{32})/.exec(location.hash || ''); S.k = m ? m[1] : '';

  function fit() { var w = window.innerWidth || W, h = window.innerHeight || H, s = Math.min(w / W, h / H), t = 'scale(' + s + ')'; $st.style.left = Math.max(0, (w - W * s) / 2) + 'px'; $st.style.top = Math.max(0, (h - H * s) / 2) + 'px'; $st.style.webkitTransform = t; $st.style.transform = t; }
  window.onresize = fit; fit();

  /* ---------- count-up numbers and growing bars ---------- */
  function cu(key, to, kind, cls) { var from = S.pv[key] == null ? 0 : S.pv[key]; S.pv[key] = to; return '<span class="' + (cls || '') + '" data-cu="' + esc(key) + '" data-from="' + from + '" data-to="' + to + '" data-k="' + kind + '">' + (kind === 'p' ? (from).toFixed(1) : fmt(from)) + '</span>'; }
  function bw(key, pct, extra) { var from = S.pw[key] == null ? 0 : S.pw[key]; S.pw[key] = pct; return 'data-bw="' + esc(key) + '" data-to="' + pct + '" style="width:' + from + '%;' + (extra || '') + '"'; }
  function sh(n) { var a = String(n || '').split(/\s+/); return a.length > 1 ? a[0].charAt(0) + '. ' + a[a.length - 1] : a[0]; }
  function ease(t) { return 1 - Math.pow(1 - t, 3); }
  function animate() {
    var els = $v.querySelectorAll('[data-cu]'), bars = $v.querySelectorAll('[data-bw]'), i, t0 = new Date().getTime(), dur = 1500;
    for (i = 0; i < bars.length; i++) bars[i].setAttribute('data-go', '1');
    setTimeout(function () { for (var j = 0; j < bars.length; j++) bars[j].style.width = bars[j].getAttribute('data-to') + '%'; }, 60);
    anim = []; for (i = 0; i < els.length; i++) { var f = parseFloat(els[i].getAttribute('data-from')), t = parseFloat(els[i].getAttribute('data-to')); if (f !== t) anim.push({ el: els[i], f: f, t: t, p: els[i].getAttribute('data-k') === 'p' }); else els[i].innerHTML = els[i].getAttribute('data-k') === 'p' ? t.toFixed(1) : fmt(t); }
    var mine = anim; if (!mine.length) return;
    (function step() { if (mine !== anim) return; var k = Math.min(1, (new Date().getTime() - t0) / dur), e = ease(k), n; for (n = 0; n < mine.length; n++) { var a = mine[n], v = a.f + (a.t - a.f) * e; a.el.innerHTML = a.p ? v.toFixed(1) : fmt(v); } if (k < 1) raf(step); })();
  }

  /* ---------- pieces ---------- */
  function msg(html, cls) { $v.innerHTML = '<div class="abs hd"><div class="logo">DCP</div><b>Live results</b><span class="clk">' + clock() + '</span></div><div class="abs msg ' + (cls || '') + '">' + html + '</div>'; anim = []; }
  function nameOf(d, lv, cd) { return lv === 'n' ? 'Kenya' : (d.names[lv] && d.names[lv][cd]) || cd; }
  function rowsOf(node) { return (node.cands || []).slice().sort(function (a, b) { return b.v - a.v; }); }
  function candRows(d, L, top, x, y, w, h) {
    var rows = rowsOf(top), n = Math.min(rows.length, 8), rh = Math.min(104, Math.floor((h - 12) / Math.max(1, n))), big = rh >= 84, byId = {}, i, c, html = '', idx = {};
    for (i = 0; i < L.cands.length; i++) { byId[L.cands[i].id] = L.cands[i]; idx[L.cands[i].id] = i; }
    var max = rows.length && rows[0].v ? rows[0].v : 1;
    for (i = 0; i < n; i++) {
      c = byId[rows[i].id] || { n: rows[i].id, p: '' }; var col = COL[idx[rows[i].id] % COL.length], win = top.win === rows[i].id, lead = !top.win && i === 0 && rows[i].v > 0, key = L.r + '|' + rows[i].id, fs = big ? 40 : 30, av = big ? 64 : 46;
      html += '<div class="row' + (win ? ' win' : '') + '" style="top:' + (6 + i * rh) + 'px;height:' + (rh - 8) + 'px"><div class="rk" style="top:' + (big ? 24 : 12) + 'px">' + (i + 1) + '</div><div class="av" style="top:' + (big ? 10 : 5) + 'px;width:' + av + 'px;height:' + av + 'px;line-height:' + av + 'px;font-size:' + (big ? 26 : 19) + 'px;background:' + col + '">' + esc(ini(c.n)) + '</div>' +
        '<div class="nm" style="top:' + (big ? 8 : 3) + 'px;font-size:' + fs + 'px;width:' + (w - 560) + 'px">' + esc(c.n) + (c.p ? '<small style="font-size:' + (fs - 16) + 'px">' + esc(c.p) + '</small>' : '') + (win ? '<span class="tag w">' + (top.final ? 'WINNER' : 'WINNER &middot; DECIDED') + '</span>' : lead ? '<span class="tag l">LEADING</span>' : '') + '</div>' +
        '<div class="vt" style="top:' + (big ? 6 : 2) + 'px;font-size:' + (fs + 4) + 'px">' + cu(key + '|v', rows[i].v, 'n') + '</div><div class="pc" style="top:' + (big ? 10 : 4) + 'px;font-size:' + (fs - 6) + 'px">' + cu(key + '|p', (rows[i].ofValid || 0) * 100, 'p') + '%</div>' +
        '<div class="bar" style="top:' + (big ? 62 : 46) + 'px;height:' + (big ? 16 : 11) + 'px"><div class="fill" ' + bw(key, Math.max(rows[i].v ? 1 : 0, Math.round(rows[i].v / max * 100)), 'background:' + col) + '></div></div></div>';
    }
    if (!rows.length) html = '<div class="row" style="top:30px;height:80px"><div class="nm" style="left:30px;top:16px;font-size:34px;color:#94a3b8">Waiting for the first results&hellip;</div></div>';
    return html;
  }
  function chip(x, w, label, inner, bar) { return '<div class="abs glass chip" style="left:' + x + 'px;width:' + w + 'px;top:CHIPY"><div class="l">' + label + '</div><div class="v">' + inner + '</div>' + (bar || '') + '</div>'; }
  function rightPanel(d, L, top, x, y, w, h) {
    var html = '', i, ch = CHILD[L.level], list = [], k, tl = [], lv, cd, wy = 62;
    if (ch && L.nodes[ch]) for (k in L.nodes[ch]) if (L.nodes[ch].hasOwnProperty(k)) list.push([k, L.nodes[ch][k]]);
    list.sort(function (a, b) { var na = nameOf(d, ch, a[0]), nb = nameOf(d, ch, b[0]); return na < nb ? -1 : 1; });
    for (lv in (L.tally || {})) for (cd in L.tally[lv]) tl.push([lv, cd, L.tally[lv][cd]]);
    var tlh = tl.length ? Math.min(3, tl.length) * 40 + 54 : 0, avail = h - 70 - tlh, rows = Math.max(1, Math.floor(avail / 48)), idx = {};
    for (i = 0; i < L.cands.length; i++) idx[L.cands[i].id] = L.cands[i];
    html += '<div class="h3">' + (ch ? CHN[ch] : 'Latest results') + '</div>';
    if (ch) {
      for (i = 0; i < list.length && i < rows; i++) {
        var nd = list[i][1], best = rowsOf(nd)[0], bc = best && best.v ? idx[best.id] : null, pct = nd.N ? Math.round(nd.n / nd.N * 100) : 0;
        html += '<div class="cr" style="top:' + wy + 'px"><div class="n">' + esc(nameOf(d, ch, list[i][0])) + '</div><div class="m"><div class="fill" ' + bw(L.r + '|g|' + list[i][0], pct) + '></div></div><div class="t">' + (bc ? (nd.win ? '<span class="ok">&#10003;</span> ' : '') + '<b>' + esc(sh(bc.n)) + '</b> ' + p1(best.ofValid) + '%' : '<span style="color:#64748b">no results</span>') + '</div></div>'; wy += 48;
      }
      if (list.length > rows) html += '<div class="cr" style="top:' + wy + 'px;color:#64748b;font-size:22px">+ ' + (list.length - rows) + ' more</div>';
    } else { var fd = L.feed || []; for (i = 0; i < fd.length && i < rows; i++) { html += '<div class="cr" style="top:' + wy + 'px"><div class="t" style="left:0;width:620px">' + esc(fd[i].p) + '</div></div>'; wy += 48; } }
    if (tl.length) {
      var ty = h - tlh + 6; html += '<div class="h3" style="top:' + ty + 'px;font-size:21px">Tally officers vs stations</div>';
      for (i = 0; i < tl.length && i < 3; i++) { var t = tl[i][2], ok = t.diff && t.diff.match, nm = tl[i][0] === 'w' ? nameOf(d, 'w', tl[i][1]) : nameOf(d, 'c', tl[i][1]); html += '<div class="cr" style="top:' + (ty + 46 + i * 40) + 'px;height:36px;font-size:23px"><div class="n" style="width:260px">' + esc(nm) + '</div><div class="t" style="left:280px;width:360px"><span class="' + (ok ? 'ok' : 'bad') + '">' + (ok ? '&#10003; matches' : '&#9888; differs by ' + fmt(Math.abs(t.diff ? t.diff.valid : 0))) + '</span>' + (t.partial ? ' <span style="color:#64748b">partial</span>' : '') + '</div></div>'; }
    }
    return html;
  }
  function underHTML(d) {
    var u = d.under || [], per = 4, pages = Math.ceil(u.length / per), pg = pages ? S.page % pages : 0, i, html = '', lvName = u.length ? LVN[u[0].lv] : '';
    var title = u.length ? (u[0].lv === 'w' ? 'MCA races' : u[0].lv === 'c' ? 'MP races' : u[0].lv === 'k' ? 'Governor races' : '') : '';
    html += '<div class="abs" style="left:42px;top:0;font-size:25px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:3px">' + esc(title) + (pages > 1 ? ' &nbsp;<span style="color:#64748b;letter-spacing:1px">' + (pg + 1) + ' / ' + pages + '</span>' : '') + '</div>';
    for (i = pg * per; i < u.length && i < pg * per + per; i++) {
      var x = u[i], t = x.top[0] || {}, has = t.v > 0, j = i - pg * per, key = 'u|' + x.r + '|' + t.id;
      html += '<div class="abs glass uc' + (x.win ? ' win' : '') + '" style="left:' + (40 + j * 465) + 'px;width:445px;top:44px"><div class="p">' + esc(nameOf(d, x.lv, x.cd)) + '</div><div class="q">' + x.n + '/' + x.N + ' stations</div><div class="w">' + (has ? (x.win ? '<span class="ok">&#10003;</span> ' : '') + esc(t.n) + (t.p ? '<small>' + esc(t.p) + '</small>' : '') : '<span style="color:#64748b;font-size:26px">Awaiting results</span>') + '</div>' + (has ? '<div class="g">' + fmt(t.v) + ' votes' + (x.top[1] ? ' &middot; next ' + p1(x.top[1].ofValid) + '%' : '') + '</div><div class="x">' + cu(key, (t.ofValid || 0) * 100, 'p') + '%</div><div class="bar"><div class="fill" ' + bw(key, Math.round((t.ofValid || 0) * 100), 'background:' + (x.win ? '#f5c518' : '#38bdf8')) + '></div></div>' : '') + '</div>';
    }
    return html;
  }

  function render() {
    var d = S.d, L = d.live, o = d.demo ? 40 : 0, top = (L.nodes[L.level] || {})[L.code] || { n: 0, N: 0, cands: [], valid: 0, turnout: null, regAll: 0, reg: 0 }, html = '', nm = esc(d.name), bx = 130 + Math.min(900, nm.length * 20), hasUnder = !!(d.under && d.under.length);
    html += '<div class="abs hd"><div class="logo">DCP</div><b>' + nm + '</b><span class="badge" style="left:' + bx + 'px;background:' + (d.type === 'primary' ? '#f5c518;color:#1a1400' : '#16a34a') + '">' + (d.type === 'primary' ? 'PARTY PRIMARY' : 'GENERAL ELECTION') + '</span>' + (d.state !== 'open' ? '<span class="badge" style="left:' + (bx + 290) + 'px;background:#475569">' + esc(String(d.state).toUpperCase()) + '</span>' : '') + '<span class="live"><i></i>LIVE</span><span class="clk">' + clock() + '</span></div>';
    if (d.demo) html += '<div class="abs demo">DEMONSTRATION &middot; SIMULATED DATA &middot; NOT REAL RESULTS</div><div class="abs wm">DEMO</div>';
    var ty = o + 100, cy = o + 214, py = o + 322, underY = 806, ph = (hasUnder ? underY - 16 : 1018) - py, pw = 1150, rx = 1220;
    html += '<div class="abs ttl" style="top:' + ty + 'px">' + esc(L.pos) + '</div><div class="abs sub" style="top:' + (ty + 70) + 'px">' + LVN[L.level] + ' &middot; ' + esc(nameOf(d, L.level, L.code)) + '</div>';
    if (top.win) { var wc; for (var q = 0; q < L.cands.length; q++) if (L.cands[q].id === top.win) wc = L.cands[q]; if (wc) html += '<div class="ban" style="top:' + (ty + 6) + 'px">&#9733; ' + esc(wc.n) + ' WINS<small>' + (top.final ? 'FINAL COUNT' : 'CANNOT BE CAUGHT') + '</small></div>'; }
    var rep = top.N ? Math.round(top.n / top.N * 100) : 0, key = L.r + '|';
    html += chip(40, 330, 'Stations reporting', cu(key + 'n', top.n, 'n') + ' <small>/ ' + fmt(top.N) + '</small>', '<div class="pbar"><div class="fill" ' + bw(key + 'rep', rep) + '></div></div>').replace('CHIPY', cy + 'px');
    html += chip(386, 250, 'Turnout', cu(key + 't', (top.turnout || 0) * 100, 'p') + '<small>%</small>').replace('CHIPY', cy + 'px');
    html += chip(652, 270, 'Valid votes', cu(key + 'val', top.valid, 'n')).replace('CHIPY', cy + 'px');
    html += chip(938, 252, 'Registered', cu(key + 'reg', top.regAll || top.reg, 'n')).replace('CHIPY', cy + 'px');
    html += '<div class="abs glass" style="left:40px;top:' + py + 'px;width:' + pw + 'px;height:' + ph + 'px;overflow:hidden">' + candRows(d, L, top, 0, 0, pw, ph) + '</div>';
    html += '<div class="abs glass" style="left:' + rx + 'px;top:' + (cy) + 'px;width:660px;height:' + ((hasUnder ? underY - 16 : 1018) - cy) + 'px;overflow:hidden">' + rightPanel(d, L, top, 0, 0, 660, (hasUnder ? underY - 16 : 1018) - cy) + '</div>';
    html += '<div id="under" class="abs" style="left:0;top:' + underY + 'px;width:1920px;height:220px">' + (hasUnder ? underHTML(d) : '') + '</div>';
    var fd = L.feed || [], ft = '', i; for (i = 0; i < fd.length && i < 8; i++) ft += (i ? '  &#9679;  ' : '') + esc(fd[i].p);
    html += '<div class="abs tk"><div>Ledger #' + fmt(L.head && L.head.seq) + ' &middot; ' + esc(String((L.head && L.head.hash) || '').slice(0, 16)) + '  &#9679;  ' + ft + '</div></div>';
    var fresh = S.key !== L.r; S.key = L.r;
    $v.innerHTML = '<div class="' + (fresh ? 'fadein' : '') + '">' + html + '</div>'; animate();
  }

  /* ---------- talking to the server ---------- */
  function post(body, cb) { var x = new XMLHttpRequest(); x.open('POST', '/api/screen/poll', true); x.timeout = 20000; x.setRequestHeader('Content-Type', 'application/json'); x.onreadystatechange = function () { if (x.readyState !== 4) return; var j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* not json */ } cb(x.status, j); }; x.ontimeout = function () { cb(0, null); }; x.onerror = function () { cb(0, null); }; x.send(JSON.stringify(body)); }
  function later(ms) { clearTimeout(S.t); if (!S.stop) S.t = setTimeout(tick, ms); }
  function tick() {
    post({ k: S.k, s: S.sid, seq: S.seq, r: S.r, e: S.e, st: S.st, cv: S.cv }, function (code, j) {
      if (code === 200 && j) {
        S.wait = 5000; S.bad = 0;
        if (j.empty) { msg('No election is open yet.<small>This screen will start by itself.</small>'); S.cv = j.cv; return later(8000); }
        if (j.hold) { S.cv = j.cv; S.seq = -1; msg('<span style="font-size:120px;font-weight:900;color:#f5c518;letter-spacing:6px">DCP</span><small>Results will appear shortly</small>'); return later(S.wait); }
        if (j.blocked) { S.cv = j.cv; S.seq = -1; msg(esc(j.blocked) + '<small>Waiting for HQ</small>'); return later(S.wait); }
        if (!j.same) { S.d = j; S.seq = j.seq; S.r = j.r; S.e = j.e; S.st = j.state; S.cv = j.cv; render(); }
        else { var c = document.querySelector('.clk'); if (c) c.innerHTML = clock(); }
        return later(S.wait);
      }
      var cd = j && j.error && j.error.code;
      if (code === 403 || code === 404) { S.stop = true; return msg(cd === 'EXPIRED' ? 'This link has expired.' : cd === 'REVOKED' ? 'This link has been switched off.' : 'This link is not valid.', 'bad'); }
      if (code === 409) { msg('Another screen is already showing this link.<small>Waiting for a free seat&hellip;</small>'); return later(6000); }
      if (code === 429) { S.wait = Math.min(30000, S.wait * 2); return later(S.wait); }
      if (code === 503) { msg('Results are paused by HQ.'); return later(15000); }
      S.bad++; S.wait = Math.min(30000, 5000 + S.bad * 5000); if (!S.d) msg('Connecting&hellip;'); else { var c2 = document.querySelector('.clk'); if (c2) c2.innerHTML = '&#9888; reconnecting'; }
      later(S.wait);
    });
  }
  setInterval(function () { if (!S.d || !S.d.under || S.d.under.length <= 4) return; S.page++; var u = document.getElementById('under'); if (u) { u.innerHTML = underHTML(S.d); animate(); } }, 8000);
  function full() { var e = document.documentElement, f = e.requestFullscreen || e.webkitRequestFullscreen || e.mozRequestFullScreen || e.msRequestFullscreen; try { if (f) f.call(e); } catch (x) { /* TV browsers may refuse */ } }
  var idle = 0; function wake() { document.body.className = ''; clearTimeout(idle); idle = setTimeout(function () { document.body.className = 'idle'; }, 3000); }
  document.onmousemove = wake; document.onclick = full; document.onkeydown = function (ev) { var k = ev.keyCode || ev.which; if (k === 13 || k === 70) full(); };
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(function () { }); } catch (x) { /* optional */ }
  setInterval(function () { var c = document.querySelector('.clk'); if (c && S.d) c.innerHTML = clock(); }, 20000);
  if (!S.k) { S.stop = true; msg('Open the link HQ gave you.<small>It ends with #k=&hellip;</small>', 'bad'); } else { msg('Connecting&hellip;'); tick(); }
})();

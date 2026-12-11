/* Voices & updates. Public: campaign updates, events (RSVP) and "send your voice" (joined members only).
 * Workspace: publish updates/events and answer the voices inbox. The server enforces every rule shown here. */
(function () {
  const D = window.DCP, $ = D.$, esc = D.esc, S = window.DCPShared, A = S.aspirant, L = A.LIMITS;
  const val = id => { const e = $('#' + id); return e ? e.value.trim() : ''; };
  const fail = (e, ctx) => { if (e.code === 'CANCELLED') return; D.toast(`${e.message || 'Failed'} (Ref ${D.errRef(e, ctx)})`, true); };
  const run = (name, fn) => D.act(name, async el => { if (el.dataset.busy) return; el.dataset.busy = 1; el.disabled = true; try { await fn(el); } catch (e) { fail(e, name); } finally { delete el.dataset.busy; el.disabled = false; } });
  const note = (v, e) => { if (v) v.innerHTML = `<div class="note r mt">${esc(e.message || 'Could not load')} (Ref ${D.errRef(e)})</div>`; };
  const when = t => new Date(t).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' });
  const eventWhen = p => new Date(p.date + 'T12:00:00').toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' }) + (p.time ? ` · ${p.time}` : '');
  const kill = k => { const f = D.state.flags; return !!f && !!(f.lockdown || (f.kill || {})[k]); };
  const profileLink = aid => `${location.origin}${location.pathname}#/aspirants/view?id=${aid}`;
  const wa = (p, aid) => `https://wa.me/?text=${encodeURIComponent(p.title + (p.kind === 'event' ? ` · ${eventWhen(p)} · ${p.venue}` : '') + ' ' + profileLink(aid))}`;
  const share = (p, aid) => `<a class="btn xs" target="_blank" rel="noopener" href="${esc(wa(p, aid))}">Share</a>`;

  /* ---------------- Public profile ---------------- */
  let going = {};
  const goingText = n => (n ? `${D.fmt(n)} going` : 'Be the first to say you are going');
  const eventCard = (p, aid) => `<div class="card glow mt"><span class="pill ok">${esc(eventWhen(p))}</span><h3 class="mt">${esc(p.title)}</h3><div class="mut">📍 ${esc(p.venue)}</div>${p.body ? `<p class="pre">${esc(p.body)}</p>` : ''}
    <div class="row mt"><button class="btn pri xs" data-act="rsvp" data-a="${esc(aid)}" data-id="${esc(p.id)}">✋ I'm going</button>${share(p, aid)}<span class="mut sm" id="go_${esc(p.id)}">${goingText(going[p.id])}</span></div></div>`;
  const updateCard = (p, aid) => `<div class="card mt"><div class="row between nowrap"><h3>${esc(p.title)}</h3><span class="mut sm">${esc(when(p.at))}</span></div><p class="mut pre">${esc(p.body)}</p><div class="row">${share(p, aid)}</div></div>`;
  D.postsHTML = p => {
    going = p.going || {};
    const ev = (p.posts || []).filter(x => x.kind === 'event'), up = (p.posts || []).filter(x => x.kind === 'update');
    return (ev.length ? `<h2>Upcoming events</h2>${ev.map(x => eventCard(x, p.aid)).join('')}` : '') +
      (up.length ? `<h2>Updates</h2>${up.slice(0, 3).map(x => updateCard(x, p.aid)).join('')}${up.length > 3 ? `<details class="mt"><summary class="btn xs">Earlier updates (${up.length - 3})</summary>${up.slice(3).map(x => updateCard(x, p.aid)).join('')}</details>` : ''}` : '') +
      '<div id="vox"></div>';
  };
  const joinFirst = e => { if (e.code !== 'JOIN_FIRST' && e.code !== 'UNAUTHENTICATED') throw e; D.toast('Join the movement first, then come back', true); D.go('/join'); };
  run('rsvp', async el => {
    if (!D.state.session) return joinFirst({ code: 'UNAUTHENTICATED' });
    try {
      const r = await D.backend.rsvp(el.dataset.a, el.dataset.id);
      const c = $('#go_' + el.dataset.id); if (c) c.textContent = goingText(r.going);
      D.toast(r.already ? 'You are already on the list' : 'See you there!');
    } catch (e) { joinFirst(e); }
  });

  /* ---------------- Send your voice ---------------- */
  const myList = rows => rows.map(r => `<div class="rank" style="grid-template-columns:1fr"><span><b>${esc(r.to)}</b> <span class="pill info">${esc(r.topic)}</span> <span class="mut sm">${esc(when(r.t))}</span><div class="pre">${esc(r.text)}</div>${r.reply ? `<div class="note g pre"><b>Reply:</b> ${esc(r.reply)}</div>` : '<div class="mut sm">No reply yet</div>'}</span></div>`).join('') || '<p class="mut">You have not sent any messages yet.</p>';
  run('myVoices', async () => { const rows = await D.backend.myVoices(), v = $('#myv'); if (v) v.innerHTML = myList(rows); });
  const mineBox = me => `${me.vr ? '<div class="note g mt">💬 A campaign has replied to you.</div>' : ''}<button class="btn xs mt" data-act="myVoices">My messages and replies</button><div id="myv"></div>`;
  D.myVoicesHTML = me => `<h2>Your voice</h2><div class="card"><p class="mut">Open an aspirant to send a message. <a href="#/aspirants">See aspirants →</a></p>${mineBox(me)}</div>`;

  D.voiceMount = async (box, p) => {
    if (!box) return;
    const wrap = html => { box.innerHTML = `<h2>Send ${esc(p.name)} your voice</h2><div class="card">${html}</div>`; };
    if (kill('voices')) return wrap('<p class="mut">Messages are paused by HQ for now.</p>');
    const s = D.state.session;
    if (s && s.role !== 'member') return wrap('<p class="mut">Only joined members can send messages. Staff accounts cannot.</p>');
    const me = s ? await D.backend.me().catch(() => null) : null;
    if (!box.isConnected) return;
    if (!me) return wrap('<p class="mut">Only members can send a message. It takes one minute to join.</p><a class="btn pri" href="#/join">✊ Join to be heard</a>');
    const w = D.geo.ward(me.w);
    if (!w || !A.livesIn({ wardCode: w.code, constCode: w.constCode, countyCode: w.countyCode }, p.position, p.areaCode)) return wrap(`<p class="mut">Only members registered in ${esc(A.areaName(D.geo, p.position, p.areaCode))} can send a message here.</p>${mineBox(me)}`);
    wrap(`<label class="f">What is it about?</label><select id="vx_topic"><option value="">Choose a topic</option>${A.TOPICS.map(t => `<option>${esc(t)}</option>`).join('')}</select>
      <label class="f">Your message (up to ${L.voice} characters)</label><textarea id="vx_text" maxlength="${L.voice}"></textarea>
      <p class="mut sm">Private: only this campaign sees it, with your first name, ward and village. Up to ${L.voicesPerDay} messages a day.</p>
      <button class="btn pri" data-act="voiceSend" data-a="${esc(p.aid)}">Send</button><div>${mineBox(me)}</div>`);
  };
  run('voiceSend', async el => {
    const msg = { topic: val('vx_topic'), text: val('vx_text') }, check = A.validateVoice(msg);
    if (!check.ok) return D.toast(check.errors[0].m, true);
    try { await D.backend.sendVoice(el.dataset.a, msg.topic, msg.text); $('#vx_text').value = ''; D.toast('Sent. Replies appear under "My messages".'); }
    catch (e) { joinFirst(e); }
  });

  /* ---------------- Home page feed ---------------- */
  let wall = null, wallAt = 0;
  D.wallMount = async box => {
    if (!box || kill('updates') || kill('aspirants')) return;
    try {
      if (!wall || Date.now() - wallAt > 60000) { wall = await D.backend.updates(); wallAt = Date.now(); }
    } catch (e) { return; } // the home page never breaks because of the feed
    const f = D.state.filters.ward, w = f && D.geo.ward(f), rows = wall.filter(r => !w || [w.code, w.constCode, w.countyCode].includes(r.areaCode)).slice(0, 6);
    if (!rows.length || !box.isConnected) return;
    box.innerHTML = `<h2>From the campaigns</h2><div class="grid">${rows.map(r => `<a class="card" href="#/aspirants/view?id=${esc(r.aid)}"><span class="pill ${r.kind === 'event' ? 'ok' : 'info'}">${r.kind === 'event' ? esc(eventWhen(r)) : 'Update'}</span><h3 class="mt">${esc(r.title)}</h3><div class="mut sm">${esc(r.kind === 'event' ? r.venue : r.x)}</div><div class="mut sm">${esc(r.name)} · ${esc(A.POSITIONS[r.position].label)}</div></a>`).join('')}</div>`;
  };

  /* ---------------- Workspace ---------------- */
  const page = (title, q) => D.needAdmin('aspirants') || `<h2 style="margin-top:16px">${title}</h2>${D.flagBanner()}${D.adminNav()}<a class="btn xs mb" href="#/admin/aspirants/edit?id=${esc(q.id || '')}">← Profile</a><div id="wx"><div class="card c mut">Loading…</div></div>`;

  let P = null;
  const postRow = p => `<div class="rank" style="grid-template-columns:1fr auto"><span><b>${esc(p.title)}</b><div class="mut sm">${p.kind === 'event' ? `Event · ${esc(eventWhen(p))} · ${esc(p.venue)} · ${D.fmt(P.going[p.id] || 0)} going${p.date < A.today() ? ' · past' : ''}` : `Update · ${esc(when(p.at))}`}</div></span>${P.perms.post ? `<button class="btn xs red" data-act="postDel" data-id="${esc(p.id)}">Remove</button>` : ''}</div>`;
  const postForm = () => `<div class="card"><div class="g2"><div><label class="f">Type</label><select id="po_kind" data-change="postKind"><option value="update">Update</option><option value="event">Event</option></select></div><div><label class="f">Headline</label><input id="po_title" maxlength="${L.title}"></div></div>
    <div id="po_ev" style="display:none"><div class="g3"><div><label class="f">Date (ddmmyyyy)</label><input id="po_date" inputmode="numeric" maxlength="10" data-input="maskDob"></div><div><label class="f">Time (optional)</label><input id="po_time" type="time"></div><div><label class="f">Venue</label><input id="po_venue" maxlength="${L.venue}"></div></div></div>
    <label class="f">Details</label><textarea id="po_body" maxlength="${L.post}"></textarea><button class="btn pri mt" data-act="postAdd">Publish</button></div>`;
  const postsHTML = () => `<p class="mut">${esc(P.name)}${P.status === 'active' ? '' : ' · profile is not public yet, so nothing here is visible to the public'}</p>${P.perms.post ? postForm() : '<div class="note mb">View only. The editing agent or HQ publishes.</div>'}<div class="card mt">${P.items.map(postRow).join('') || '<p class="mut">Nothing published yet.</p>'}</div>`;
  async function loadPosts(aid) { const r = await D.backend.adminPosts(aid); P = { aid, ...r }; const v = $('#wx'); if (v) v.innerHTML = postsHTML(); }
  D.view('/admin/aspirants/posts', {
    render: q => page('Updates & events', q),
    mount(main, q) { P = null; if (D.can('aspirants')) loadPosts(q.id || '').catch(e => note($('#wx', main), e)); }
  });
  D.act('postKind', el => { $('#po_ev').style.display = el.value === 'event' ? '' : 'none'; });
  run('postAdd', async () => {
    const post = { kind: val('po_kind'), title: val('po_title'), body: val('po_body'), date: val('po_date'), time: val('po_time'), venue: val('po_venue') }, check = A.validatePost(post, A.today());
    if (!check.ok) return D.toast(check.errors[0].m, true);
    await D.backend.publishPost(P.aid, post); wall = null; D.toast('Published'); await loadPosts(P.aid);
  });
  run('postDel', async el => { if (!confirm('Remove this? It disappears for everyone.')) return; await D.backend.removePost(P.aid, el.dataset.id); wall = null; await loadPosts(P.aid); });

  let V = null;
  const voiceCard = r => {
    const w = D.geo.ward(r.wardCode), id = esc(r.id);
    return `<div class="card mt"><div class="row between"><span><b>${esc(r.name)}</b> <span class="mut sm">${esc(w ? w.name : r.wardCode)}${r.village ? ' · ' + esc(r.village) : ''} · ${esc(when(r.t))}</span></span><span class="row"><span class="pill info">${esc(r.topic)}</span><span class="pill ${r.status === 'answered' ? 'ok' : r.status === 'new' ? 'warn' : ''}">${esc(r.status)}</span></span></div>
      <p class="pre">${esc(r.text)}</p>${V.perms.post ? `<textarea id="rp_${id}" maxlength="${L.reply}" placeholder="Reply to ${esc(r.name)}">${esc(r.reply)}</textarea><div class="row mt"><button class="btn xs pri" data-act="vxAct" data-do="reply" data-id="${id}">${r.reply ? 'Update reply' : 'Send reply'}</button>${r.status === 'new' ? `<button class="btn xs" data-act="vxAct" data-do="read" data-id="${id}">Mark read</button>` : ''}<button class="btn xs red" data-act="vxAct" data-do="remove" data-id="${id}">Remove</button></div>` : r.reply ? `<div class="note g pre">${esc(r.reply)}</div>` : ''}</div>`;
  };
  const countText = () => `${D.fmt(V.tally.n || 0)} message${V.tally.n === 1 ? '' : 's'} · ${D.fmt(V.tally.a || 0)} answered`;
  const listHTML = () => `${V.rows.map(voiceCard).join('') || '<div class="card mt mut">No messages here.</div>'}${V.next ? '<button class="btn mt" data-act="vxMore">Load more</button>' : ''}`;
  function inboxHTML() {
    const t = V.tally, top = Object.entries(t.topic || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]), mx = top.length ? top[0][1] : 1;
    return `<p class="mut">${esc(V.name)} · <span id="vx_count">${countText()}</span></p>
      ${top.length ? `<div class="card"><h3>What members are raising</h3>${top.map(([k, n]) => `<div class="row between nowrap"><span>${esc(k)}</span><span class="mut">${D.fmt(n)}</span></div><div class="barx"><i style="width:${n * 100 / mx}%"></i></div>`).join('')}</div>` : ''}
      <div class="row mt"><select id="vx_ward" data-change="vxFilter" style="width:auto"><option value="">All wards</option>${D.geo.wards().map(w => `<option value="${w.code}" ${V.wardCode === w.code ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select><label class="row" style="gap:6px"><input type="checkbox" id="vx_new" data-change="vxFilter" style="width:auto" ${V.onlyNew ? 'checked' : ''}> New only</label></div>
      <div id="vx_list">${listHTML()}</div>`;
  }
  async function loadInbox(aid, wardCode, onlyNew) { const r = await D.backend.voiceInbox(aid, { wardCode, onlyNew }); V = { aid, wardCode, onlyNew, ...r }; const v = $('#wx'); if (v) v.innerHTML = inboxHTML(); }
  D.view('/admin/aspirants/voices', {
    render: q => page('Voices inbox', q),
    mount(main, q) { V = null; if (D.can('aspirants')) loadInbox(q.id || '', '', false).catch(e => note($('#wx', main), e)); }
  });
  D.act('vxFilter', () => loadInbox(V.aid, val('vx_ward'), $('#vx_new').checked).catch(e => fail(e, 'voices')));
  run('vxMore', async () => { const r = await D.backend.voiceInbox(V.aid, { wardCode: V.wardCode, onlyNew: V.onlyNew, before: V.next }); V.rows = V.rows.concat(r.rows); V.next = r.next; $('#vx_list').innerHTML = listHTML(); });
  run('vxAct', async el => {
    const action = el.dataset.do, id = el.dataset.id, reply = val('rp_' + id);
    if (action === 'reply' && reply.length < 2) return D.toast('Write a reply first', true);
    if (action === 'remove' && !confirm('Remove this message from the inbox?')) return;
    await D.backend.voiceAct(V.aid, id, action, reply);
    // update in place so half-typed replies on other messages survive
    const r = V.rows.find(x => x.id === id), card = el.closest('.card');
    if (action === 'remove') { V.tally.n--; if (r.reply) V.tally.a--; $('#vx_count').textContent = countText(); V.rows = V.rows.filter(x => x !== r); card.remove(); return; }
    if (action === 'reply' && !r.reply) { V.tally.a = (V.tally.a || 0) + 1; $('#vx_count').textContent = countText(); }
    Object.assign(r, action === 'reply' ? { reply, status: 'answered' } : { status: 'read' });
    card.outerHTML = voiceCard(r); if (action === 'reply') D.toast('Reply sent');
  });

  D.bus.on('session', () => { P = null; V = null; });
})();

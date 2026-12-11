/* Aspirants: public list and mini profile, the editing workspace (profile, photo, manifesto, agents) and Team. */
(function () {
  const D = window.DCP, $ = D.$, $$ = D.$$, esc = D.esc, S = window.DCPShared, A = S.aspirant, L = A.LIMITS;
  const ROLE = { root: 'Root', special: 'Special admin', candidate: 'Aspirant agent', agent: 'Party agent' };
  const STATUS = { draft: ['warn', 'draft: not public'], active: ['ok', 'public'], inactive: ['bad', 'deactivated'] };
  const val = id => { const e = $('#' + id); return e ? e.value.trim() : ''; };
  const where = a => `${A.POSITIONS[a.position].label} · ${A.areaName(D.geo, a.position, a.areaCode)}`;
  const initials = n => esc(String(n).split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase());
  const avatar = (name, src, cls) => src ? `<img class="av ${cls || ''}" src="${esc(src)}" alt="Photo of ${esc(name)}" loading="lazy">` : `<span class="av ph ${cls || ''}">${initials(name)}</span>`;
  const fail = (e, ctx) => { if (e.code === 'CANCELLED') return; D.toast(`${e.message || 'Failed'} (Ref ${D.errRef(e, ctx)})`, true); };
  /** One action at a time, button disabled while it runs, every failure shown. */
  const run = (name, fn) => D.act(name, async el => { if (el.dataset.busy) return; el.dataset.busy = 1; el.disabled = true; try { await fn(el); } catch (e) { fail(e, name); } finally { delete el.dataset.busy; el.disabled = false; } });
  const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const field = (id, label, value, max, extra) => `<div><label class="f">${label}</label><input id="${id}" maxlength="${max}" value="${esc(value || '')}" ${extra || ''}></div>`;
  const area = (id, label, value, max) => `<label class="f">${label}</label><textarea id="${id}" maxlength="${max}">${esc(value || '')}</textarea>`;

  /* ---------------- Public ---------------- */
  let list = null, listAt = 0, pos = '';
  async function publicRows() {
    if (list && Date.now() - listAt < 60000) return list;
    try { list = await D.backend.aspirants(); listAt = Date.now(); D.store.set('aspirants.public', list); }
    catch (e) { const old = e.code === 'NETWORK' && D.store.get('aspirants.public', null); if (!old) throw e; list = old; }
    return list;
  }
  const cardsHTML = rows => {
    const f = D.state.filters.ward, w = f && D.geo.ward(f);
    // a ward filter keeps every race that ward votes in
    const mine = rows.filter(r => (!pos || r.position === pos) && (!w || [w.code, w.constCode, w.countyCode].includes(r.areaCode)));
    return mine.length ? `<div class="grid">${mine.map(r => `<a class="card acard" href="#/aspirants/view?id=${esc(r.aid)}">${avatar(r.name, D.backend.photoUrl(r))}<span class="grow"><b>${esc(r.name)}</b><div class="mut">${esc(where(r))}</div>${r.slogan ? `<div class="sm">“${esc(r.slogan)}”</div>` : ''}</span></a>`).join('')}</div>` : '<div class="card c mut">No aspirants published here yet.</div>';
  };
  D.view('/aspirants', {
    filters: true,
    render() { return `<h2 style="margin-top:18px">Aspirants</h2><div class="chips mb">${[['', 'All'], ...Object.entries(A.POSITIONS).map(([k, p]) => [k, p.label])].map(([k, l]) => `<button class="chip ${pos === k ? 'on' : ''}" data-act="aspPos" data-p="${k}">${l}</button>`).join('')}</div><div id="al"><div class="card c mut">Loading…</div></div>`; },
    mount(main) { publicRows().then(r => { const v = $('#al', main); if (v) v.innerHTML = cardsHTML(r); }).catch(e => { const v = $('#al', main); if (v) v.innerHTML = `<div class="note r">${esc(e.message || 'Could not load')}</div>`; }); }
  });
  D.act('aspPos', el => { pos = el.dataset.p; D.render(); });

  const profileHTML = (p, src) => {
    const link = `${location.origin}${location.pathname}#/aspirants/view?id=${p.aid}`;
    const facts = [p.occupation, p.education, `${p.age} years`, p.sex === 'F' ? 'Woman' : 'Man'].filter(Boolean);
    const links = Object.entries(p.links || {}).filter(([, u]) => A.safeUrl(u)).map(([k, u]) => `<a class="btn xs" target="_blank" rel="noopener noreferrer nofollow" href="${esc(u)}">${esc(k)}</a>`).join('');
    return `<div class="card glow mt c">${avatar(p.name, src, 'big')}<h2 style="margin:10px 0 2px">${esc(p.name)}</h2><div class="mut">${esc(where(p))}</div>${p.slogan ? `<p class="lead" style="margin:10px auto">“${esc(p.slogan)}”</p>` : ''}<div class="mut sm">${facts.map(esc).join(' · ')}</div>
      <div class="row mt" style="justify-content:center">${p.publicPhone ? `<a class="btn xs" href="tel:${esc(p.publicPhone)}">📞 ${esc(p.publicPhone)}</a>` : ''}${links}<a class="btn xs pri" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(p.name + ' for ' + where(p) + ': ' + link)}">Share on WhatsApp</a></div></div>
      ${D.postsHTML(p)}
      ${p.bio ? `<div class="card mt"><h3>About</h3><p class="pre">${esc(p.bio)}</p></div>` : ''}
      <h2>Manifesto</h2>${(p.manifesto || []).map((m, i) => `<div class="card mt step"><b class="num">${i + 1}</b><div class="grow"><b>${esc(m.h)}</b><p class="mut pre">${esc(m.b)}</p></div></div>`).join('') || '<div class="card mut">Coming soon.</div>'}`;
  };
  D.view('/aspirants/view', {
    render() { return '<div style="max-width:720px;margin:0 auto"><a class="btn xs mt" href="#/aspirants">← All aspirants</a><div id="ap"><div class="card c mut mt">Loading…</div></div></div>'; },
    mount(main, q) { D.backend.aspirant(q.id || '').then(p => { const v = $('#ap', main); if (v) { v.innerHTML = profileHTML(p, D.backend.photoUrl(p)); D.voiceMount($('#vox', v), p); } }).catch(e => { const v = $('#ap', main); if (v) v.innerHTML = `<div class="note r mt">${esc(e.message || 'Could not load')}</div>`; }); }
  });

  /* ---------------- Workspace: list ---------------- */
  const head = t => `<h2 style="margin-top:16px">${t}</h2>${D.flagBanner()}${D.adminNav()}`;
  const loading = id => `<div id="${id}"><div class="card c mut">Loading…</div></div>`;
  const into = (main, id, p) => p.then(html => { const v = $('#' + id, main); if (v) v.innerHTML = html; }).catch(e => { const v = $('#' + id, main); if (v) v.innerHTML = `<div class="note r">${esc(e.message || 'Could not load')} (Ref ${D.errRef(e)})</div>`; });
  D.view('/admin/aspirants', {
    render() { return D.needAdmin('aspirants') || head('Aspirants') + loading('wl'); },
    mount(main) {
      if (!D.can('aspirants')) return;
      into(main, 'wl', D.backend.adminAspirants().then(r => {
        const mayAdd = D.role() !== 'candidate' || !r.mine;
        return `${mayAdd ? `<div class="row mb"><a class="btn pri" href="#/admin/aspirants/new">＋ ${D.role() === 'candidate' ? 'Create your aspirant' : 'New aspirant'}</a></div>` : ''}
          <div class="card">${r.rows.map(a => `<div class="rank" style="grid-template-columns:1fr auto auto"><span><b>${esc(a.name)}</b><div class="mut sm">${esc(where(a))} · ${a.points} manifesto point${a.points === 1 ? '' : 's'}${a.photoV ? '' : ' · no photo'}${a.hasEditor ? '' : ' · no editing agent'}</div></span><span class="pill ${STATUS[a.status][0]}">${STATUS[a.status][1]}</span><a class="btn xs" href="#/admin/aspirants/edit?id=${esc(a.aid)}">Open</a></div>`).join('') || '<p class="mut">No aspirants yet.</p>'}</div>`;
      }));
    }
  });

  /* ---------------- Create ---------------- */
  const posOpts = cur => opts(Object.entries(A.POSITIONS).map(([k, p]) => [k, p.label]), cur);
  const areaOpts = (p, cur) => opts(A.areas(D.geo, p).map(x => [x.code, x.name]), cur);
  const profileFields = p => `<div class="g2">${field('p_name', 'Name to show', p.ballotName || p.name, L.ballotName)}${field('p_slogan', 'Slogan', p.slogan, L.slogan)}${field('p_occ', 'Occupation', p.occupation, L.occupation)}${field('p_edu', 'Education', p.education, L.education)}${field('p_phone', 'Public phone (optional, shown to everyone)', p.publicPhone, 16, 'inputmode="tel"')}${A.LINKS.map(k => field('p_l_' + k, k + ' link (https://…)', (p.links || {})[k], L.link, 'inputmode="url"')).join('')}</div>${area('p_bio', 'Short bio', p.bio, L.bio)}`;
  const readProfile = () => ({ ballotName: val('p_name'), slogan: val('p_slogan'), occupation: val('p_occ'), education: val('p_edu'), publicPhone: val('p_phone'), bio: val('p_bio'), links: Object.fromEntries(A.LINKS.map(k => [k, val('p_l_' + k)])) });
  D.view('/admin/aspirants/new', {
    render() {
      const g = D.needAdmin('aspirants'); if (g) return g;
      const agent = D.role() === 'candidate';
      return `${head('New aspirant')}<div class="card"><div class="note g">The aspirant must already be a registered member of the area they want to represent.</div>
        <div class="g2">${field('n_id', 'Aspirant\'s national ID number', '', 10, 'inputmode="numeric" autocomplete="off"')}${agent ? field('n_dob', 'Aspirant\'s date of birth (ddmmyyyy or yyyy)', '', 10, 'inputmode="numeric" data-input="maskDob" autocomplete="off"') : '<div></div>'}
        <div><label class="f">Position</label><select id="n_pos" data-change="nPos">${posOpts('MCA')}</select></div><div><label class="f">Area</label><select id="n_area">${areaOpts('MCA', D.state.filters.ward)}</select></div></div>
        ${profileFields({})}<p class="mut sm">Leave "Name to show" blank to use the registered name.</p>
        <label class="row mt" style="gap:8px;flex-wrap:nowrap;align-items:flex-start"><input type="checkbox" id="n_consent" style="width:auto;margin-top:4px"><span class="mut">The aspirant has agreed to have this profile published by the party.</span></label>
        <button class="btn pri big mt" data-act="aspCreate">Create (saved as draft)</button></div>`;
    }
  });
  D.act('nPos', el => { $('#n_area').innerHTML = areaOpts(el.value); });
  run('aspCreate', async () => {
    const profile = readProfile(), check = A.validateProfile({ ...profile, ballotName: profile.ballotName || 'x' });
    if (!check.ok) return D.toast(check.errors[0].m, true);
    if (!/^\d{7,10}$/.test(S.validate.normId(val('n_id')).value)) return D.toast('Enter the aspirant\'s ID number', true);
    if (!$('#n_consent').checked) return D.toast('Tick the consent box first', true);
    const r = await D.backend.createAspirant({ idNo: val('n_id'), dob: val('n_dob'), position: val('n_pos'), areaCode: val('n_area'), profile, consent: true });
    D.toast('Created. Add a photo and the manifesto next.'); D.go('/admin/aspirants/edit?id=' + r.aid);
  });

  /* ---------------- Edit one ---------------- */
  let E = null;
  const dis = () => (E.perms.edit ? '' : 'disabled');
  const itemsHTML = () => E.items.map((m, i) => `<div class="card mt mpoint" data-i="${i}"><div class="row between nowrap"><b>Point ${i + 1}</b>${E.perms.edit ? `<span class="row nowrap"><button class="btn xs" data-act="mUp" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Move up">↑</button><button class="btn xs" data-act="mDown" data-i="${i}" ${i < E.items.length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button><button class="btn xs red" data-act="mDel" data-i="${i}">Remove</button></span>` : ''}</div>
    <label class="f">Header</label><input class="m_h" maxlength="${L.head}" value="${esc(m.h)}" ${dis()}><label class="f">Body</label><textarea class="m_b" maxlength="${L.body}" ${dis()}>${esc(m.b)}</textarea></div>`).join('') || '<p class="mut">No points yet.</p>';
  const readItems = () => { E.items = $$('#m_list .mpoint').map(c => ({ id: E.items[+c.dataset.i].id, h: c.querySelector('.m_h').value, b: c.querySelector('.m_b').value })); };
  const drawItems = () => { $('#m_list').innerHTML = itemsHTML(); const b = $('#m_add'); if (b) b.disabled = E.items.length >= L.items; };
  const agentsHTML = () => `${E.agents.map(g => `<div class="rank" style="grid-template-columns:1fr auto"><span>${esc(g.name || g.email)} <span class="mut sm">${esc(g.name ? g.email : '')}${g.claimed ? '' : ' · not signed in yet'}${g.status === 'active' ? '' : ' · suspended'}</span></span><span class="row">${g.editor ? '<span class="pill ok">edits profile</span>' : E.perms.agents ? `<button class="btn xs" data-act="agEditor" data-e="${esc(g.email)}">Make editor</button>` : '<span class="pill info">view only</span>'}${E.perms.agents ? `<button class="btn xs red" data-act="agDetach" data-e="${esc(g.email)}">Remove</button>` : ''}</span></div>`).join('') || '<p class="mut">No agents attached.</p>'}
    ${E.perms.agents ? `<div class="row mt">${E.free.length ? `<select id="ag_new" style="width:auto">${opts(E.free.map(x => [x.email, x.name || x.email]), '')}</select><button class="btn" data-act="agAttach">Attach agent</button>` : '<span class="mut sm">No unattached aspirant agents. Add one under <a href="#/admin/team">Team</a>.</span>'}</div>` : ''}`;
  const statusHTML = () => `<span class="pill ${STATUS[E.a.status][0]}">${STATUS[E.a.status][1]}</span>${E.perms.status ? (E.a.status === 'active' ? '<button class="btn xs red" data-act="aspStatus" data-s="inactive">Deactivate</button>' : '<button class="btn xs pri" data-act="aspStatus" data-s="active">Activate (publish)</button>') : '<span class="mut sm">HQ activates the profile.</span>'}${E.a.status === 'active' ? `<a class="btn xs" href="#/aspirants/view?id=${esc(E.a.aid)}">View public page</a>` : ''}`;
  function editHTML() {
    const a = E.a;
    return `${E.perms.edit ? '' : '<div class="note mb">View only. Only the editing agent or HQ can change this profile.</div>'}
      <div class="card"><div class="row between"><div><b>${esc(a.name)}</b><div class="mut sm">${esc(where(a))} · member: ${esc(a.memberName)}</div></div><div class="row" id="e_status">${statusHTML()}</div></div>
        <div class="row mt"><span id="e_av">${avatar(a.name, a.photo, 'big')}</span>${E.perms.edit ? '<input type="file" id="e_file" accept="image/*" hidden data-change="aspPhoto"><button class="btn" data-act="aspPick">Upload photo</button><button class="btn xs red" data-act="aspNoPhoto">Remove photo</button>' : ''}</div></div>
      <div class="row mt"><a class="btn" href="#/admin/aspirants/posts?id=${esc(a.aid)}">📣 Updates & events</a><a class="btn" href="#/admin/aspirants/voices?id=${esc(a.aid)}">💬 Voices inbox</a></div>
      <h2>Mini profile</h2><div class="card"><fieldset style="border:0" ${dis()}>${D.role() === 'candidate' ? '' : `<div class="g2"><div><label class="f">Position</label><select id="e_pos" data-change="ePos">${posOpts(a.position)}</select></div><div><label class="f">Area</label><select id="e_area">${areaOpts(a.position, a.areaCode)}</select></div></div>`}${profileFields(a)}</fieldset>${E.perms.edit ? '<button class="btn pri mt" data-act="aspSave">Save profile</button>' : ''}</div>
      <h2>Manifesto <span class="mut sm">(header and body, up to ${L.items})</span></h2><div id="m_list">${itemsHTML()}</div>
      ${E.perms.edit ? `<div class="row mt"><button class="btn" id="m_add" data-act="mAdd" ${E.items.length >= L.items ? 'disabled' : ''}>＋ Add point</button><button class="btn pri" data-act="mSave">Save manifesto</button></div>` : ''}
      <h2>Agents</h2><div class="card" id="e_agents">${agentsHTML()}</div>
      ${E.perms.remove ? `<h2>Delete permanently</h2><div class="card"><p class="mut">Removes the profile, photo and manifesto and frees its agents. The member record stays. This cannot be undone. Deactivate instead if you only want to hide it.</p><div class="row"><input id="e_confirm" placeholder="Type: ${esc(a.name)}" style="max-width:280px"><button class="btn red" data-act="aspDelete">Delete aspirant</button></div></div>` : ''}`;
  }
  const freeAgents = async () => (D.can('admins') ? (await D.backend.listAdmins()).filter(x => x.role === 'candidate' && x.status === 'active' && !x.aid) : []);
  D.view('/admin/aspirants/edit', {
    render() { return D.needAdmin('aspirants') || head('Aspirant') + loading('we'); },
    mount(main, q) {
      if (!D.can('aspirants')) return;
      E = null;
      into(main, 'we', Promise.all([D.backend.adminAspirant(q.id || ''), freeAgents()]).then(([r, free]) => {
        E = { a: r.aspirant, items: r.aspirant.manifesto.map(m => ({ ...m })), agents: r.agents, perms: r.perms, free }; return editHTML();
      }));
    }
  });
  D.act('ePos', el => { $('#e_area').innerHTML = areaOpts(el.value); });
  run('aspSave', async () => {
    const profile = readProfile(), check = A.validateProfile(profile);
    if (!check.ok) return D.toast(check.errors[0].m, true);
    const r = await D.backend.updateAspirant({ aid: E.a.aid, ver: E.a.ver, profile, position: val('e_pos') || E.a.position, areaCode: val('e_area') || E.a.areaCode });
    E.a.ver = r.ver; listAt = 0; D.toast('Profile saved');
  });
  const move = (i, d) => { readItems(); const x = E.items.splice(i, 1)[0]; E.items.splice(i + d, 0, x); drawItems(); };
  D.act('mUp', el => move(+el.dataset.i, -1)); D.act('mDown', el => move(+el.dataset.i, 1));
  D.act('mDel', el => { if (!confirm('Remove this point? It is permanent once you save.')) return; readItems(); E.items.splice(+el.dataset.i, 1); drawItems(); });
  D.act('mAdd', () => { readItems(); if (E.items.length >= L.items) return; E.items.push({ id: '', h: '', b: '' }); drawItems(); const h = $$('.m_h').pop(); h && h.focus(); });
  run('mSave', async () => {
    readItems();
    const check = A.validateManifesto(E.items, () => 'x'.repeat(8));
    if (!check.ok) return D.toast(check.errors[0].m, true);
    const r = await D.backend.saveManifesto(E.a.aid, E.a.ver, E.items);
    E.a.ver = r.ver; E.items = r.items; drawItems(); listAt = 0; D.toast('Manifesto saved');
  });

  /* photo: centre-cropped square, re-encoded on the device (also strips location data), small enough to be nearly free to serve */
  function shrink(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file is not an image')); };
      img.onload = () => {
        URL.revokeObjectURL(url);
        const side = Math.min(img.width, img.height), max = Math.floor((L.photoBytes * 4) / 3);
        for (const size of [400, 320, 240]) {
          const c = document.createElement('canvas'); c.width = c.height = size;
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
          g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
          for (const q of [0.85, 0.72, 0.6, 0.48]) { const out = c.toDataURL('image/jpeg', q); if (out.length <= max) return res(out); }
        }
        rej(new Error('Could not make that photo small enough'));
      };
      img.src = url;
    });
  }
  async function savePhoto(data) {
    const r = await D.backend.setAspirantPhoto(E.a.aid, E.a.ver, data);
    E.a.ver = r.ver; E.a.photo = data || ''; $('#e_av').innerHTML = avatar(E.a.name, data, 'big'); listAt = 0; D.toast(data ? 'Photo saved' : 'Photo removed');
  }
  D.act('aspPick', () => $('#e_file').click());
  D.act('aspPhoto', async el => { const f = el.files[0]; el.value = ''; if (!f) return; try { await savePhoto(await shrink(f)); } catch (e) { fail(e, 'photo'); } });
  run('aspNoPhoto', async () => { if (E.a.photo && confirm('Remove the photo?')) await savePhoto(null); });
  run('aspStatus', async el => {
    const to = el.dataset.s; if (!confirm(to === 'active' ? 'Publish this profile and manifesto to everyone?' : 'Hide this aspirant from the public?')) return;
    const r = await D.backend.setAspirantStatus(E.a.aid, to); E.a.status = r.status; E.a.ver = r.ver; listAt = 0; $('#e_status').innerHTML = statusHTML(); D.toast(to === 'active' ? 'Published' : 'Deactivated');
  });
  async function agent(email, action) {
    const r = await D.backend.aspirantAgent(E.a.aid, email, action);
    E.agents = r.agents; E.a.ver = r.ver; E.free = await freeAgents(); $('#e_agents').innerHTML = agentsHTML(); D.toast('Saved');
  }
  run('agAttach', async () => agent(val('ag_new'), 'attach'));
  run('agEditor', async el => agent(el.dataset.e, 'editor'));
  run('agDetach', async el => { if (confirm('Remove this agent from the aspirant?')) await agent(el.dataset.e, 'detach'); });
  run('aspDelete', async () => {
    if (val('e_confirm').toLowerCase() !== E.a.name.toLowerCase()) return D.toast('Type the name exactly to confirm', true);
    await D.backend.deleteAspirant(E.a.aid, val('e_confirm')); listAt = 0; D.toast('Deleted'); D.go('/admin/aspirants');
  });

  /* ---------------- Team: special admins, aspirant agents, party agents ---------------- */
  let T = { admins: [], asps: [] };
  const aspName = aid => (T.asps.find(x => x.aid === aid) || {}).name || 'aspirant';
  const teamRows = () => T.admins.map(a => `<div class="rank" style="grid-template-columns:1fr auto"><span>${esc(a.name || a.email)} <span class="pill info">${esc(ROLE[a.role] || a.role)}</span><div class="mut sm">${a.name ? esc(a.email) + ' · ' : ''}${a.claimed ? 'signed in' : 'invited, not yet signed in'}${a.status === 'active' ? '' : ' · SUSPENDED'}${a.aid ? ` · <a href="#/admin/aspirants/edit?id=${esc(a.aid)}">${esc(aspName(a.aid))}</a>` : a.role === 'candidate' ? ' · no aspirant yet' : ''}</div></span>
    <span class="row"><button class="btn xs ${a.status === 'active' ? 'red' : ''}" data-act="admStatus" data-e="${esc(a.email)}" data-s="${a.status === 'active' ? 'suspended' : 'active'}">${a.status === 'active' ? 'Suspend' : 'Reinstate'}</button>${D.role() === 'root' ? `<button class="btn xs red" data-act="admRemove" data-e="${esc(a.email)}">Remove</button>` : ''}</span></div>`).join('') || '<p class="mut">No one added yet.</p>';
  const drawTeam = () => { const v = $('#t_rows'); if (v) v.innerHTML = teamRows(); };
  D.view('/admin/team', {
    render() { return D.needAdmin('admins') || head('Team <span class="mut sm">(added by invitation only)</span>') + loading('tm'); },
    mount(main) {
      if (!D.can('admins')) return;
      into(main, 'tm', Promise.all([D.backend.listAdmins(), D.backend.adminAspirants()]).then(([admins, r]) => {
        T = { admins, asps: r.rows };
        const roles = (D.role() === 'root' ? ['candidate', 'agent', 'special'] : ['candidate', 'agent']).map(k => [k, ROLE[k]]);
        return `<div class="card"><div class="g2">${field('t_email', 'Google email', '', 120, 'type="email" autocomplete="off"')}${field('t_name', 'Name', '', 60, 'autocomplete="off"')}
          <div><label class="f">Role</label><select id="t_role" data-change="tRole">${opts(roles, 'candidate')}</select></div>
          <div id="t_aspbox"><label class="f">Aspirant (optional)</label><select id="t_asp">${opts([['', 'None yet'], ...T.asps.map(x => [x.aid, `${x.name} (${A.POSITIONS[x.position].label})`])], '')}</select></div></div>
          <p class="mut sm">An aspirant can have several agents; the first one attached edits the profile. An agent serves one aspirant.</p><button class="btn pri" data-act="addAdm">Add</button></div>
          <div class="card mt" id="t_rows">${teamRows()}</div>`;
      }));
    }
  });
  D.act('tRole', el => { $('#t_aspbox').style.display = el.value === 'candidate' ? '' : 'none'; });
  run('addAdm', async () => {
    const email = val('t_email'), role = val('t_role');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return D.toast('Enter a valid email', true);
    T.admins = await D.backend.addAdmin(email, role, { name: val('t_name'), aid: role === 'candidate' ? val('t_asp') : '' });
    $('#t_email').value = ''; $('#t_name').value = ''; drawTeam(); D.toast('Invited. They sign in with this Google email.');
  });
  run('admStatus', async el => { T.admins = await D.backend.setAdminStatus(el.dataset.e, el.dataset.s); drawTeam(); });
  run('admRemove', async el => { if (!confirm(`Remove ${el.dataset.e}? Their access ends immediately.`)) return; T.admins = await D.backend.removeAdmin(el.dataset.e); drawTeam(); });

  D.bus.on('session', () => { E = null; T = { admins: [], asps: [] }; });
})();

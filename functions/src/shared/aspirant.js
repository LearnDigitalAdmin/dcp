/* Aspirants: positions, limits, validation, permissions and the public projection.
 * ONE source of truth: the server enforces it, the browser and the demo reuse it. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./validate') : root.DCPShared.validate);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.DCPShared = root.DCPShared || {}; root.DCPShared.aspirant = api; }
})(typeof self !== 'undefined' ? self : this, function (V) {
  const POSITIONS = {
    MCA: { label: 'MCA', area: 'ward' },
    MP: { label: 'Member of Parliament', area: 'const' },
    WREP: { label: 'Woman Representative', area: 'county', sex: 'F' },
    SEN: { label: 'Senator', area: 'county' },
    GOV: { label: 'Governor', area: 'county' }
  };
  const LIMITS = { ballotName: 60, slogan: 100, bio: 800, occupation: 80, education: 160, link: 200, head: 120, body: 2000, items: 20, photoBytes: 60 * 1024,
    title: 100, post: 800, venue: 100, posts: 30, voiceMin: 10, voice: 280, reply: 500, voicesPerDay: 3 };
  const TOPICS = ['Water', 'Roads', 'Jobs', 'Health', 'Education', 'Security', 'Farming & business', 'Other'];
  const LINKS = ['facebook', 'x', 'tiktok', 'instagram', 'website'];
  const STATUSES = ['draft', 'active', 'inactive'];
  const ID_RE = /^[a-f0-9]{20}$/;

  // strip control characters; keep line breaks only where they are meaningful
  const clean = (s, max, multiline) => {
    let t = String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, ' ');
    t = multiline ? t.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : t.replace(/\s+/g, ' ');
    return t.trim().slice(0, max);
  };
  const safeUrl = s => /^https:\/\/[a-z0-9.\-]+\.[a-z]{2,}(\/[^\s"'<>\\`]*)?$/i.test(s);

  /** The areas a position can be contested in, within the deployment scope. */
  function areas(geo, position) {
    const p = POSITIONS[position]; if (!p) return [];
    const list = p.area === 'ward' ? geo.wards() : p.area === 'const' ? geo.constituencies() : geo.counties();
    return list.map(x => ({ code: x.code, name: x.name }));
  }
  function areaName(geo, position, code) {
    const p = POSITIONS[position]; if (!p) return '';
    const x = p.area === 'ward' ? geo.ward(code) : p.area === 'const' ? geo.constituency(code) : geo.county(code);
    return x ? x.name : '';
  }
  function areaCodes(geo, position, code) {
    const p = POSITIONS[position];
    if (p.area === 'ward') { const w = geo.ward(code); return { wardCode: w.code, constCode: w.constCode, countyCode: w.countyCode }; }
    if (p.area === 'const') { const c = geo.constituency(code); return { wardCode: '', constCode: c.code, countyCode: c.countyCode }; }
    return { wardCode: '', constCode: '', countyCode: code };
  }
  /** The member must live in the area they want to represent. */
  function livesIn(member, position, code) {
    const a = POSITIONS[position].area;
    return (a === 'ward' ? member.wardCode : a === 'const' ? member.constCode : member.countyCode) === code;
  }

  /** Profile text fields. Returns {ok, errors:[{f,m}], value}. Unknown keys are dropped. */
  function validateProfile(input) {
    const i = input || {}, errors = [], v = {};
    ['ballotName', 'slogan', 'occupation', 'education'].forEach(k => { v[k] = clean(i[k], LIMITS[k]); });
    v.bio = clean(i.bio, LIMITS.bio, true);
    if (!v.ballotName) errors.push({ f: 'ballotName', m: 'Enter the name to show on the profile' });
    const ph = String(i.publicPhone == null ? '' : i.publicPhone).trim();
    v.publicPhone = ph ? V.normPhone(ph) || '' : '';
    if (ph && !v.publicPhone) errors.push({ f: 'publicPhone', m: 'Public phone must look like 07XX XXX XXX, or be left blank' });
    v.links = {};
    LINKS.forEach(k => {
      const u = String((i.links || {})[k] || '').trim();
      if (!u) return;
      if (u.length > LIMITS.link || !safeUrl(u)) errors.push({ f: k, m: `${k} link must start with https://` });
      else v.links[k] = u;
    });
    return { ok: !errors.length, errors, value: v };
  }

  /** Manifesto = ordered items of header + body. `newId` supplies ids for new items (ids stay stable for delivery tracking). */
  function validateManifesto(items, newId) {
    if (!Array.isArray(items)) return { ok: false, errors: [{ f: 'items', m: 'Manifesto must be a list' }], value: [] };
    if (items.length > LIMITS.items) return { ok: false, errors: [{ f: 'items', m: `At most ${LIMITS.items} manifesto points` }], value: [] };
    const errors = [], seen = new Set();
    const value = items.map((it, n) => {
      const h = clean(it && it.h, LIMITS.head), b = clean(it && it.b, LIMITS.body, true);
      if (!h || !b) errors.push({ f: 'item' + n, m: `Point ${n + 1} needs both a header and a body` });
      let id = String((it && it.id) || '');
      if (!/^[a-z0-9]{6,20}$/.test(id) || seen.has(id)) id = newId();
      seen.add(id);
      return { id, h, b };
    });
    return { ok: !errors.length, errors, value };
  }

  /** actor: {role, aid?, isEditor?}. Only root deletes; only root/special publish and manage agents. */
  function can(actor, action, aid) {
    const r = actor && actor.role;
    if (r === 'root') return true;
    if (r === 'special') return action !== 'delete';
    if (r !== 'candidate') return false;
    if (action === 'create') return !actor.aid;
    if (action === 'view') return !!actor.aid && actor.aid === aid;
    if (action === 'voices') return !!actor.aid && actor.aid === aid;                       // read the inbox
    if (action === 'edit' || action === 'post') return !!actor.aid && actor.aid === aid && !!actor.isEditor; // post: updates, events, replies
    return false;
  }

  /* ---------- campaign updates, events and member voices ---------- */
  const today = now => new Date((now || Date.now()) + 3 * 3600e3).toISOString().slice(0, 10); // Kenya is UTC+3, all year

  function validatePost(input, day) {
    const i = input || {}, errors = [], kind = i.kind === 'event' ? 'event' : 'update';
    const v = { kind, title: clean(i.title, LIMITS.title), body: clean(i.body, LIMITS.post, true), date: '', time: '', venue: '' };
    if (!v.title) errors.push({ f: 'title', m: 'Add a headline' });
    if (kind === 'update' && !v.body) errors.push({ f: 'body', m: 'Write the update' });
    if (kind === 'event') {
      v.date = V.parseDate(i.date) || '';
      if (!v.date || v.date < day || v.date > `${+day.slice(0, 4) + 2}${day.slice(4)}`) errors.push({ f: 'date', m: 'Enter an upcoming event date (ddmmyyyy)' });
      const t = String(i.time || '').trim();
      if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) errors.push({ f: 'time', m: 'Time must look like 14:00, or be left blank' });
      else v.time = t;
      v.venue = clean(i.venue, LIMITS.venue);
      if (!v.venue) errors.push({ f: 'venue', m: 'Say where the event is' });
    }
    return { ok: !errors.length, errors, value: v };
  }
  /** Upcoming events (soonest first), then updates (newest first). Past events drop off by themselves. */
  function visiblePosts(items, day) {
    const l = items || [];
    return l.filter(p => p.kind === 'event' && p.date >= day).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
      .concat(l.filter(p => p.kind === 'update').sort((a, b) => b.at - a.at));
  }
  /** Bounded history: when full, the oldest thing that is not an upcoming event makes room. null = no room. */
  function addPost(items, post, day) {
    const l = [post].concat(items || []);
    if (l.length <= LIMITS.posts) return l;
    for (let i = l.length - 1; i > 0; i--) if (!(l[i].kind === 'event' && l[i].date >= day)) { l.splice(i, 1); return l; }
    return null;
  }
  /** What one aspirant contributes to the home page: at most 3 short entries, so the public feed stays tiny. */
  function wallItems(items, day) {
    const l = visiblePosts(items, day), ev = l.filter(p => p.kind === 'event').slice(0, 2);
    return ev.concat(l.filter(p => p.kind === 'update').slice(0, 3 - ev.length))
      .map(p => ({ id: p.id, kind: p.kind, title: p.title, x: (p.body || '').slice(0, 120), date: p.date, time: p.time, venue: p.venue, at: p.at }));
  }
  const LINKISH = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|ke|ly|me|io|info|xyz)\b)/i;
  function validateVoice(input) {
    const i = input || {}, errors = [], text = clean(i.text, LIMITS.voice + 1, true), topic = TOPICS.includes(i.topic) ? i.topic : '';
    if (!topic) errors.push({ f: 'topic', m: 'Choose a topic' });
    if (text.length < LIMITS.voiceMin) errors.push({ f: 'text', m: `Write at least ${LIMITS.voiceMin} characters` });
    if (text.length > LIMITS.voice) errors.push({ f: 'text', m: `Keep it within ${LIMITS.voice} characters` });
    if (LINKISH.test(text)) errors.push({ f: 'text', m: 'Links are not allowed' });
    return { ok: !errors.length, errors, value: { topic, text } };
  }

  const displayName = (surname, other) => `${other} ${surname}`.toLowerCase().replace(/(^|[\s\-.])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

  /** Compact card for lists. */
  const card = (aid, a) => ({ aid, name: a.ballotName, position: a.position, areaCode: a.areaCode, slogan: a.slogan || '', photoV: a.photoV || 0, points: (a.manifesto || []).length });
  /** Everything the public may see. Never the member link, the phone on the register, or who edits. */
  const publicProfile = (aid, a, year) => ({
    ...card(aid, a), sex: a.sex, age: year - a.yob, bio: a.bio || '', occupation: a.occupation || '', education: a.education || '',
    publicPhone: a.publicPhone || '', links: a.links || {}, manifesto: (a.manifesto || []).map(x => ({ id: x.id, h: x.h, b: x.b })), updatedAt: a.updatedMs || 0
  });

  return { TOPICS, today, validatePost, visiblePosts, addPost, wallItems, validateVoice, POSITIONS, LIMITS, LINKS, STATUSES, ID_RE, clean, safeUrl, areas, areaName, areaCodes, livesIn, validateProfile, validateManifesto, can, displayName, card, publicProfile };
});

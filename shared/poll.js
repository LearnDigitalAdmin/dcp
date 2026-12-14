/* Opinion polls: limits, validation, phase and blackout rules. ONE source of truth: the server enforces it, the browser reuses it. */
(function (root, factory) {
  const A = typeof module === 'object' && module.exports ? require('./aspirant') : root.DCPShared.aspirant;
  const api = factory(A);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.DCPShared = root.DCPShared || {}; root.DCPShared.poll = api; }
})(typeof self !== 'undefined' ? self : this, function (A) {
  const L = { title: 120, desc: 160, imgBytes: 220 * 1024, label: 60, minOpts: 2, maxOpts: 12, changeAfterMs: 3 * 864e5, maxDays: 366 };
  const KINDS = ['nom', 'open'];            // nom = follows the root flag isNomCampaign; open = independent, own dates
  const AUD = ['member', 'public'];          // public polls are created by root only
  const STATUSES = ['draft', 'live', 'paused', 'closed']; // paused = root's per-poll kill switch
  const PID_RE = /^[a-f0-9]{16}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const today = A.today;                    // Kenya date (UTC+3)
  const clean = A.clean;

  const validDate = s => { if (!DATE_RE.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };
  const shiftDay = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

  /** Same person, many Gmail spellings: a.b+x@gmail.com == ab@gmail.com. Used only to stop duplicate public votes. */
  function normEmail(e) {
    let s = String(e || '').trim().toLowerCase(); const at = s.lastIndexOf('@'); if (at < 1) return '';
    let u = s.slice(0, at), d = s.slice(at + 1);
    u = u.replace(/\+.*$/, ''); if (d === 'googlemail.com') d = 'gmail.com'; if (d === 'gmail.com') u = u.replace(/\./g, '');
    return u + '@' + d;
  }

  /** Returns {ok, errors:[{f,m}], value}. Unknown keys are dropped. Options keep ids o1..oN (immutable once voting starts). */
  function validatePoll(input, ctx) {
    const i = input || {}, errors = [], v = {}, bad = (f, m) => errors.push({ f, m });
    v.title = clean(i.title, L.title); if (v.title.length < 6) bad('title', 'Write the question (at least 6 characters)');
    v.kind = KINDS.includes(i.kind) ? i.kind : 'open'; v.aud = AUD.includes(i.aud) ? i.aud : 'member';
    if (v.kind === 'nom' && v.aud === 'public') bad('aud', 'Nomination polls are for members only');
    v.desc = clean(i.desc, L.desc);
    v.position = i.position ? String(i.position) : '';
    if (v.position && !A.POSITIONS[v.position]) bad('position', 'Unknown position');
    v.areaCode = v.position ? String(i.areaCode || '') : '';
    if (v.position && ctx.geo && !A.areas(ctx.geo, v.position).some(x => x.code === v.areaCode)) bad('areaCode', 'Choose the area for this position');
    const raw = Array.isArray(i.opts) ? i.opts : [], seen = new Set(), opts = [];
    for (const r of raw) {
      const aid = r && r.aid ? String(r.aid) : '', label = clean(r && r.label, L.label);
      if (aid && !A.ID_RE.test(aid)) { bad('opts', 'Bad candidate'); continue; }
      if (!label && !aid) continue;
      const k = (aid || label.toLowerCase()); if (seen.has(k)) { bad('opts', `"${label}" is listed twice`); continue; }
      seen.add(k); opts.push({ id: 'o' + (opts.length + 1), label: label || '?', ...(aid ? { aid } : {}) }); // label for aid options is replaced by the server with the ballot name
    }
    if (opts.length < L.minOpts) bad('opts', 'Candidates are required: add at least 2');
    if (opts.length > L.maxOpts) bad('opts', `At most ${L.maxOpts} options`);
    v.opts = opts;
    if (v.kind === 'open') {
      v.opens = String(i.opens || ''); v.closes = String(i.closes || '');
      if (!validDate(v.opens) || !validDate(v.closes)) bad('opens', 'Set valid open and close dates');
      else if (v.closes < v.opens) bad('closes', 'Closing date is before the opening date');
      else if ((Date.parse(v.closes) - Date.parse(v.opens)) / 864e5 > L.maxDays) bad('closes', 'A poll can run for at most a year');
    } else { v.opens = ''; v.closes = ''; }
    return { ok: !errors.length, errors, value: v };
  }

  /** draft | scheduled | open | closed | waiting (nomination poll while isNomCampaign is off) | paused */
  function phase(p, flags, now) {
    if (p.status === 'draft') return 'draft';
    if (p.status === 'paused') return 'paused';
    if (p.status === 'closed') return 'closed';
    if (p.kind === 'nom') return flags.isNomCampaign ? 'open' : 'waiting';
    const t = today(now);
    return t < p.opens ? 'scheduled' : t > p.closes ? 'closed' : 'open';
  }
  /** Publication blackout: the run-up to nomination day and election day, day itself included (default 5 days, root can set 0-14). */
  function blackout(flags, now) {
    const t = today(now), n = Math.max(0, Math.min(14, flags.pollBlackoutDays == null ? 5 : Math.round(+flags.pollBlackoutDays) || 0));
    return [flags.nominationDate, flags.electionDate].some(d => validDate(d || '') && t <= d && t >= shiftDay(d, -n));
  }
  const VOTER_PHASES = ['open', 'closed', 'waiting'];

  return { L, KINDS, AUD, STATUSES, PID_RE, validDate, shiftDay, normEmail, validatePoll, phase, blackout, today, VOTER_PHASES, POSITIONS: A.POSITIONS };
});

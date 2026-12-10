/* Shared validation & normalisation. Runs in browser (window.DCPShared.validate) and Node (require).
 * ONE source of truth: the browser pre-checks, the server re-checks with the same code. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.DCPShared = root.DCPShared || {}; root.DCPShared.validate = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

  function normId(raw) {
    let s = typeof raw === 'number' ? String(Math.round(raw)) : String(raw == null ? '' : raw);
    s = s.trim().replace(/[\s.\-_,]/g, '');
    const t = s.replace(/[OoIl|]/g, c => (c === 'O' || c === 'o' ? '0' : '1'));
    return { value: t, fixed: t !== s && /^\d+$/.test(t), original: s };
  }
  function normPhone(raw) {
    let s = String(raw == null ? '' : raw).replace(/[\s\-().]/g, '');
    if (!s) return null;
    if (/^\+?254/.test(s)) s = s.replace(/^\+?254/, '');
    else if (/^0/.test(s)) s = s.slice(1);
    return /^[17]\d{8}$/.test(s) ? '+254' + s : null;
  }
  function validYMD(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  /** Accepts dd/mm/yyyy, d-m-yy, yyyy-mm-dd, "14 May 1990", Excel serials, Date. Returns YYYY-MM-DD or null. */
  function parseDate(raw, today) {
    if (raw == null || raw === '') return null;
    today = today || new Date();
    if (raw instanceof Date) return isNaN(raw) ? null : iso(raw);
    const s = String(raw).trim();
    let y, mo, d, m;
    if (typeof raw === 'number' || /^\d{5}(\.\d+)?$/.test(s)) {
      const n = Math.floor(Number(raw));
      if (n < 10000 || n > 60000) return null;
      const t = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
      return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
    }
    const maxYY = (today.getFullYear() - 18) % 100;
    if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = s.match(/^(\d{1,2})[-\/.\s](\d{1,2})[-\/.\s](\d{2}|\d{4})$/))) {
      d = +m[1]; mo = +m[2]; y = +m[3];
      if (m[3].length === 2) y = y <= maxYY ? 2000 + y : 1900 + y;
    } else if ((m = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s,]*(\d{2}|\d{4})$/))) {
      d = +m[1]; mo = MONTHS[m[2].slice(0, 4).toLowerCase()] || MONTHS[m[2].slice(0, 3).toLowerCase()]; y = +m[3];
      if (!mo) return null;
      if (m[3].length === 2) y = y <= maxYY ? 2000 + y : 1900 + y;
    } else return null;
    return validYMD(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  const parseDob = parseDate;
  function ageOn(dob, today) {
    today = today || new Date();
    const [y, m, d] = dob.split('-').map(Number);
    let a = today.getFullYear() - y;
    if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) a--;
    return a;
  }
  const isYouth = (dob, today) => { const a = ageOn(dob, today); return a >= 18 && a <= 35; };
  function normName(raw) {
    const s = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ').toUpperCase();
    return /^[\p{L}][\p{L} '.\-]{0,39}$/u.test(s) ? s : null;
  }
  function normSex(raw) {
    const s = String(raw == null ? '' : raw).trim().toLowerCase();
    if (['m', 'male', 'man', 'mwanaume'].includes(s)) return 'M';
    if (['f', 'female', 'woman', 'mwanamke'].includes(s)) return 'F';
    return null;
  }
  function normBool(raw) { return ['y', 'yes', 'true', '1', 'x', '✓', 'pwd'].includes(String(raw == null ? '' : raw).trim().toLowerCase()); }
  function normVillage(raw) {
    const s = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} '.\-]/gu, '');
    return s.slice(0, 40);
  }
  const keySafe = s => String(s).replace(/[.$#\[\]\/]/g, '_');

  /** ctx: {today, geo, defaults:{wardCode, village, regDate}, minRegDate, requirePhone} */
  function validateMember(rec, ctx) {
    ctx = ctx || {};
    const errors = [], warnings = [], v = {};
    const today = ctx.today || new Date();
    const T = iso(today);
    const err = (f, c, m) => errors.push({ f, c, m });
    const warn = (f, c, m) => warnings.push({ f, c, m });
    const def = ctx.defaults || {};

    const id = normId(rec.idNo);
    if (!/^\d{7,10}$/.test(id.value)) err('idNo', 'id_format', 'ID must be 7 to 10 digits');
    else { v.idNo = id.value; if (id.fixed) warn('idNo', 'id_autofix', `ID auto-corrected from "${id.original}"`); }

    v.surname = normName(rec.surname); if (!v.surname) err('surname', 'surname', 'Surname missing or has invalid characters');
    v.otherNames = normName(rec.otherNames); if (!v.otherNames) err('otherNames', 'othernames', 'Other names missing or invalid');

    const dob = parseDob(rec.dob, today);
    if (!dob) err('dob', 'dob_format', 'Date of birth not understood (use dd/mm/yyyy)');
    else {
      const a = ageOn(dob, today);
      if (a < 18) err('dob', 'under_18', 'Must be 18 or older');
      else if (a > 110) err('dob', 'dob_range', 'Date of birth out of range');
      else v.dob = dob;
    }
    v.sex = normSex(rec.sex); if (!v.sex) err('sex', 'sex', 'Sex must be M or F');

    const rawPhone = String(rec.phone == null ? '' : rec.phone).trim();
    if (!rawPhone) { if (ctx.requirePhone) err('phone', 'phone_missing', 'Mobile number required'); else warn('phone', 'phone_missing', 'No mobile number'); v.phone = ''; }
    else { const p = normPhone(rawPhone); if (!p) err('phone', 'phone_format', 'Mobile must look like 07XX XXX XXX'); else v.phone = p; }
    v.pwd = normBool(rec.pwd);

    let ward = null;
    if (ctx.geo) {
      if (rec.wardCode) ward = ctx.geo.ward(rec.wardCode);
      if (!ward && rec.ward) {
        const m = ctx.geo.matchWard(rec.ward, rec.constCode || def.constCode);
        if (m && m.ward) { ward = m.ward; if (m.how !== 'exact') warn('ward', 'ward_fuzzy', `Ward "${rec.ward}" matched to ${m.ward.name}`); }
        else if (m && m.ambiguous) err('ward', 'ward_ambiguous', 'Ward name is ambiguous, add constituency');
      }
      if (!ward && !rec.ward && !rec.wardCode && def.wardCode) ward = ctx.geo.ward(def.wardCode);
      if (!ward) { if (!errors.some(e => e.f === 'ward')) err('ward', 'ward_unknown', 'Ward not recognised'); }
      else if (!ctx.geo.inScope(ward.code)) err('ward', 'ward_out_of_scope', `${ward.name} is outside this deployment`);
      else { v.wardCode = ward.code; v.constCode = ward.constCode; v.countyCode = ward.countyCode; }
    }
    v.village = normVillage(rec.village || def.village || '');
    if (v.village && ward && !ward.villages.some(x => x.toLowerCase() === v.village.toLowerCase())) warn('village', 'village_new', `New village "${v.village}"`);
    else if (v.village && ward) v.village = ward.villages.find(x => x.toLowerCase() === v.village.toLowerCase());

    const rd = rec.regDate || def.regDate || T;
    const regDate = parseDate(rd, today);
    const min = ctx.minRegDate || '2025-05-01';
    if (!regDate || regDate > T || regDate < min) err('regDate', 'reg_date', `Registration date must be between ${min} and today`);
    else v.regDate = regDate;
    return { ok: errors.length === 0, errors, warnings, value: v };
  }

  return { iso, normId, normPhone, parseDate, parseDob, ageOn, isYouth, normName, normSex, normBool, normVillage, keySafe, validateMember };
});

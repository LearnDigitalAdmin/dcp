/* Geography engine. Data-driven: the deployment SCOPE decides what is visible, so moving
 * Naivasha -> Nakuru County -> national is a config change plus loading more geo data. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.DCPShared = root.DCPShared || {}; root.DCPShared.geo = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '').replace(/ward$/, '');
  const ALIAS = { viwanda: 'viwandani', maeilla: 'maiella', maiela: 'maiella', maiellaward: 'maiella' };
  function lev(a, b) {
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return dp[a.length][b.length];
  }
  /** data.counties = [[code,name,[[constCode,constName,[[wardCode,wardName,rv2022,[villages]]]]]]]
   *  scope = {level:'constituency'|'county'|'national', code} */
  function create(data, scope) {
    scope = scope || { level: 'national' };
    const counties = [], consts = [], wards = [], byW = {}, byC = {}, byK = {};
    for (const [ck, cn, cs] of data.counties) {
      const county = { code: ck, name: cn }; counties.push(county); byK[ck] = county;
      for (const [sk, sn, ws] of cs) {
        const con = { code: sk, name: sn, countyCode: ck }; consts.push(con); byC[sk] = con;
        for (const w of ws) {
          const ward = { code: w[0], name: w[1], rv2022: w[2] || 0, rv: w[2] || 0, villages: (w[3] || []).slice(), constCode: sk, countyCode: ck, key: norm(w[1]) };
          wards.push(ward); byW[ward.code] = ward;
        }
      }
    }
    const inS = w => scope.level === 'national' || (scope.level === 'county' && w.countyCode === scope.code) || (scope.level === 'constituency' && w.constCode === scope.code);
    const sw = wards.filter(inS);
    const sc = consts.filter(c => sw.some(w => w.constCode === c.code));
    const sk = counties.filter(c => sw.some(w => w.countyCode === c.code));
    const api = {
      scope,
      counties: () => sk,
      constituencies: county => county ? sc.filter(c => c.countyCode === county) : sc,
      wards: con => con ? sw.filter(w => w.constCode === con) : sw,
      ward: c => byW[c] || null, constituency: c => byC[c] || null, county: c => byK[c] || null,
      inScope: code => !!byW[code] && inS(byW[code]),
      villages: code => byW[code] ? byW[code].villages : [],
      addVillage(code, name) { const w = byW[code]; if (w && name && !w.villages.some(v => v.toLowerCase() === name.toLowerCase())) w.villages.push(name); },
      totalRV: sel => sw.filter(w => (!sel.ward || w.code === sel.ward) && (!sel.constCode || w.constCode === sel.constCode) && (!sel.countyCode || w.countyCode === sel.countyCode)).reduce((a, w) => a + w.rv2022, 0),
      scopeName() { return scope.level === 'national' ? 'Kenya' : scope.level === 'county' ? (byK[scope.code] || {}).name + ' County' : (byC[scope.code] || {}).name; },
      matchWard(text, constHint) {
        const k0 = norm(text); if (!k0) return null;
        const k = ALIAS[k0] || k0;
        const pool = sw.filter(w => !constHint || w.constCode === constHint);
        let m = pool.filter(w => w.key === k);
        if (m.length === 1) return { ward: m[0], how: 'exact' };
        if (m.length > 1) return { ambiguous: true };
        if (k.length >= 4) { m = pool.filter(w => w.key.startsWith(k) || k.startsWith(w.key)); if (m.length === 1) return { ward: m[0], how: 'prefix' }; }
        if (k.length >= 5) {
          const tol = k.length >= 8 ? 2 : 1; let best = null, bd = 9, tie = false;
          for (const w of pool) { const d = lev(k, w.key); if (d < bd) { bd = d; best = w; tie = false; } else if (d === bd) tie = true; }
          if (best && bd <= tol && !tie) return { ward: best, how: 'fuzzy' };
        }
        return null;
      }
    };
    return api;
  }
  return { create, norm };
});

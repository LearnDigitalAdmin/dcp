/* Results maths shared by browser and server: form validation, percentages, tally-vs-station diff.
 * ONE source of truth: the agent's screen pre-checks with this code, the server re-checks with the same code. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.DCPShared = root.DCPShared || {}; root.DCPShared.results = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  const INT_MAX = 2000000;
  class Bad extends Error { constructor(m, code) { super(m); this.bad = true; this.code = code || 'BAD_FORM'; } }
  const isInt = n => Number.isInteger(n) && n >= 0 && n <= INT_MAX;
  /** race: {cands:[{id}]}; input: {cast, rej, votes:{id:n}}; reg: registered voters of the unit. Returns the normalised form. */
  function normForm(race, input, reg) {
    if (!input || typeof input !== 'object') throw new Bad('Form is missing');
    const cast = input.cast, rej = input.rej == null || input.rej === '' ? 0 : input.rej, v = input.votes || {};
    if (!isInt(cast)) throw new Bad('Enter the total ballots cast as a whole number');
    if (!isInt(rej)) throw new Bad('Rejected ballots must be a whole number');
    const ids = race.cands.map(c => c.id);
    for (const k of Object.keys(v)) if (!ids.includes(k)) throw new Bad('Unknown candidate');
    const votes = {}; let valid = 0;
    for (const id of ids) { if (!isInt(v[id])) throw new Bad('Enter votes for every candidate (0 if none)'); votes[id] = v[id]; valid += v[id]; }
    if (!(reg >= 0)) throw new Bad('Registered voters unknown for this unit', 'NO_REG');
    if (cast > reg) throw new Bad(`Total cast (${cast}) is more than registered voters (${reg})`, 'CAST_GT_REG');
    if (valid + rej > cast) throw new Bad('Candidate votes plus rejected ballots are more than total cast', 'SUM_GT_CAST');
    const flags = [];
    if (valid + rej < cast) flags.push('UNBAL');                       // ballots unaccounted for
    if (cast === 0) flags.push('EMPTY');
    if (reg >= 20 && cast / reg > 0.95) flags.push('TURNOUT95');
    if (valid >= 30 && Math.max(...Object.values(votes)) / valid > 0.98) flags.push('DOM98');
    return { cast, rej, valid, votes, flags };
  }
  const q = (a, b) => (b > 0 ? Math.round(a * 10000) / (b * 10000) : null);
  const r4 = x => (x == null ? null : Math.round(x * 10000) / 10000);
  /** node: roll-up {n,reg,cast,rej,valid,v}; N: {n,reg} totals for the scope (all stations). Fractions, 4 dp. */
  /* Mathematically decided? The leader cannot be caught if their votes beat the runner-up plus EVERY vote that could still arrive:
   * all registered voters at stations not yet reporting. Example: a ward with 100 registered voters and one candidate on 51 is
   * decided, because the other candidates can reach at most 49. When every station has reported (n >= N) the leader simply wins
   * (a tie has no winner). Unknown registered totals never produce an early call. */
  function decide(node, N, cands) {
    const v = (node && node.v) || {}, reg = (node && node.reg) || 0, regAll = (N && N.reg) || 0, nn = (node && node.n) || 0, NN = (N && N.n) || 0;
    let top = -1, v1 = 0, v2 = 0;
    cands.forEach((c, i) => { const x = v[c.id] || 0; if (x > v1) { v2 = v1; v1 = x; top = i; } else if (x > v2) v2 = x; });
    const complete = NN > 0 && nn >= NN, left = complete ? 0 : (regAll > 0 ? Math.max(0, regAll - reg) : Infinity);
    const win = top >= 0 && v1 > 0 && v1 > v2 + left;
    return { win: win ? cands[top].id : null, final: win && complete, lead: v1 - v2, left: Number.isFinite(left) ? left : null };
  }
  function stats(node, N, cands) {
    node = node || {}; N = N || {};
    const reg = node.reg || 0, cast = node.cast || 0, valid = node.valid || 0, regAll = N.reg || 0, v = node.v || {};
    return {
      n: node.n || 0, N: N.n || 0, reg, regAll, cast, rej: node.rej || 0, valid, turnout: r4(q(cast, reg)), turnoutAll: r4(q(cast, regAll)), ...decide(node, N, cands),
      cands: cands.map(c => { const x = v[c.id] || 0; return { id: c.id, v: x, ofCast: r4(q(x, cast)), ofValid: r4(q(x, valid)), ofReg: r4(q(x, reg)), ofRegAll: r4(q(x, regAll)) }; })
    };
  }
  /** Tally officer's numbers minus the station roll-up for the same scope (positive = tally is higher). */
  function diff(tally, roll, cands) {
    const r = roll || {}, rv = r.v || {}, tv = tally.v || {};
    const d = { cast: (tally.cast || 0) - (r.cast || 0), rej: (tally.rej || 0) - (r.rej || 0), valid: (tally.valid || 0) - (r.valid || 0), v: {} };
    let zero = !d.cast && !d.rej && !d.valid;
    for (const c of cands) { d.v[c.id] = (tv[c.id] || 0) - (rv[c.id] || 0); if (d.v[c.id]) zero = false; }
    d.match = zero; return d;
  }
  function leader(node, cands) {
    const v = (node && node.v) || {}; let best = null;
    for (const c of cands) if ((v[c.id] || 0) > ((best && v[best.id]) || 0)) best = c;
    return best;
  }
  return { INT_MAX, Bad, isInt, normForm, stats, diff, leader };
});

'use strict';
/* Position catalogue (single source of truth) + the root-wide streaming switches.
 * rank = importance on the big screen: President first, then Governor, Senator, Woman Rep, MP, MCA. */
const S = require('./rstore');
const POS = { pres: { label: 'President', lv: 'n', rank: 1 }, gov: { label: 'Governor', lv: 'k', rank: 2 }, sen: { label: 'Senator', lv: 'k', rank: 3 }, wr: { label: 'Woman Representative', lv: 'k', rank: 4 }, mp: { label: 'Member of National Assembly (MP)', lv: 'c', rank: 5 }, mca: { label: 'Member of County Assembly (MCA)', lv: 'w', rank: 6 } };
const BY_LV = { n: 'pres', k: 'gov', c: 'mp', w: 'mca' };
/** position key of a race: from its id prefix (pres, gov168, mca0836...), else from its level. */
const posOf = (rid, race) => { const m = /^(pres|gov|sen|wr|mp|mca)/.exec(String(rid)); return m ? m[1] : (BY_LV[race && race.lv] || 'mp'); };
const byImportance = (a, b) => (a.rank - b.rank) || (a.cd < b.cd ? -1 : a.cd > b.cd ? 1 : 0) || (a.r < b.r ? -1 : 1);
/** { mca: 1, wr: 1 }: positions HQ has switched off for streaming (big screens and public live pages). Cached 5 s so it costs ~nothing. */
const offMap = () => S.memo('posoff', 5000, async () => (await S.rt().ref('adm/posOff').once('value')).val() || {});
module.exports = { POS, posOf, byImportance, offMap };

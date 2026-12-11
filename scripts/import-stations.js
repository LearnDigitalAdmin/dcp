#!/usr/bin/env node
'use strict';
/* Normalise an IEBC polling-station register extract into the roster CSV the control room accepts.
 *   node scripts/import-stations.js iebc-naivasha.csv 168 > roster-168.csv
 * Input needs a header row containing: ward (name or code), station name, registered voters, and optionally a station code.
 * Ward names are matched to the DCP ward codes; anything unmatched is reported on stderr and NOT guessed. */
const fs = require('fs');
const C = require('../functions/src/lib/results');
const [file, cons] = process.argv.slice(2);
if (!file || !C.CONST[cons]) { console.error('usage: import-stations.js <file.csv> <constituency-code e.g. 168>'); process.exit(1); }
const split = l => { const o = []; let c = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c.trim()); c = ''; } else c += ch; } o.push(c.trim()); return o; };
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean), head = split(lines[0]).map(h => h.toLowerCase());
const col = re => head.findIndex(h => re.test(h)), iW = col(/ward/), iN = col(/station|centre|center|name/), iR = col(/regist|voters|total/), iC = col(/code|id/), iS = col(/stream/);
if (iW < 0 || iN < 0 || iR < 0) { console.error('Could not find ward / station name / registered columns in:', head.join(' | ')); process.exit(1); }
const norm = s => s.toLowerCase().replace(/[^a-z]/g, ''), byName = {}; for (const w of C.CONST_WARDS[cons]) byName[norm(C.WARD_NAME[w])] = w;
const seen = new Set(), out = ['station_id,station_name,ward_code,registered']; let bad = 0, n = 0; const tot = {};
for (const l of lines.slice(1)) {
  const a = split(l), wr = a[iW], w = C.CONST_WARDS[cons].includes(wr) ? wr : byName[norm(wr || '')], reg = parseInt(String(a[iR]).replace(/[, ]/g, ''), 10), name = (a[iN] || '').replace(/,/g, ' ');
  let id = iC >= 0 && /^[A-Za-z0-9_-]{3,24}$/.test(a[iC] || '') ? a[iC] : `${w || 'XXXX'}-${String(++n).padStart(3, '0')}`;
  if (!w || !(reg > 0) || !name || seen.has(id)) { bad++; console.error('SKIPPED (not guessed):', l); continue; }
  seen.add(id); tot[w] = (tot[w] || 0) + reg; out.push([id, name, w, reg, iS >= 0 ? (parseInt(a[iS], 10) || '') : ''].join(','));
}
console.log(out.join('\n')); console.error(`${out.length - 1} stations OK, ${bad} skipped. Registered per ward:`, Object.fromEntries(Object.entries(tot).map(([w, r]) => [C.WARD_NAME[w], r])));

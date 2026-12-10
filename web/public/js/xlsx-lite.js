/* Dependency-free spreadsheet reader: .xlsx (zip+xml, first sheet) and CSV/TSV. Works offline.
 * Returns {rows: any[][]}: cells are strings, or numbers for numeric cells (so Excel date serials survive). */
(function () {
  const D = window.DCP;
  const td = new TextDecoder();
  function zipIndex(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let e = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('This is not an .xlsx file. Save it as .xlsx or CSV and try again.');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const ent = {};
    for (let k = 0; k < n && dv.getUint32(p, true) === 0x02014b50; k++) {
      const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      ent[td.decode(u8.subarray(p + 46, p + 46 + nl))] = { m: dv.getUint16(p + 10, true), cs: dv.getUint32(p + 20, true), lho: dv.getUint32(p + 42, true) };
      p += 46 + nl + el + cl;
    }
    return { ent, u8, dv };
  }
  async function extract(z, name) {
    const e = z.ent[name]; if (!e) return null;
    const nl = z.dv.getUint16(e.lho + 26, true), el = z.dv.getUint16(e.lho + 28, true), s = e.lho + 30 + nl + el;
    const data = z.u8.subarray(s, s + e.cs);
    if (e.m === 0) return td.decode(data);
    if (e.m !== 8) throw new Error('Unsupported compression in this file');
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open .xlsx offline. Save the sheet as CSV instead.');
    return td.decode(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const colIdx = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

  async function readXlsx(file) {
    const z = zipIndex(await file.arrayBuffer());
    const wb = xml(await extract(z, 'xl/workbook.xml')), sheet = wb.getElementsByTagName('sheet')[0];
    if (!sheet) throw new Error('No worksheet found');
    let path = 'xl/worksheets/sheet1.xml';
    const rels = await extract(z, 'xl/_rels/workbook.xml.rels');
    if (rels) { const rid = sheet.getAttribute('r:id'); for (const r of xml(rels).getElementsByTagName('Relationship')) if (r.getAttribute('Id') === rid) { const t = r.getAttribute('Target'); path = t[0] === '/' ? t.slice(1) : 'xl/' + t; } }
    const ssx = await extract(z, 'xl/sharedStrings.xml'), ss = [];
    if (ssx) for (const si of xml(ssx).getElementsByTagName('si')) ss.push([...si.getElementsByTagName('t')].map(t => t.textContent).join(''));
    const sx = await extract(z, path); if (!sx) throw new Error('Worksheet data missing');
    const rows = [];
    for (const row of xml(sx).getElementsByTagName('row')) {
      const out = []; let any = false;
      for (const c of row.getElementsByTagName('c')) {
        const i = colIdx(c.getAttribute('r') || 'A1'), t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0];
        let val = '';
        if (t === 's' && v) val = ss[+v.textContent] || '';
        else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map(x => x.textContent).join('');
        else if (v) val = (t === 'str' || t === 'e' || t === 'b') ? v.textContent : (isNaN(+v.textContent) ? v.textContent : +v.textContent);
        if (val !== '') any = true; out[i] = val;
      }
      if (any) { for (let k = 0; k < out.length; k++) if (out[k] === undefined) out[k] = ''; rows.push(out); }
      if (rows.length > 60000) break;
    }
    return { rows };
  }
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0], d = [',', ';', '\t'].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === d) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
      else cur += ch;
    }
    row.push(cur); if (row.some(x => x.trim() !== '')) rows.push(row);
    return { rows: rows.map(r => r.map(x => x.trim())) };
  }
  D.sheetFile = {
    async read(file) {
      const n = file.name.toLowerCase();
      if (n.endsWith('.xlsx') || n.endsWith('.xlsm')) return readXlsx(file);
      if (n.endsWith('.xls')) throw new Error('Old .xls files are not supported. In Excel choose Save As > .xlsx (or CSV).');
      return parseCSV(await file.text());
    },
    parseCSV
  };
})();

'use strict';
// firebase-admin is not needed for these pure-logic tests: stub it so they run without installing anything.
const Module = require('module'); const _load = Module._load;
Module._load = function (req, ...a) { return req === 'firebase-admin' ? { database: Object.assign(() => ({}), { ServerValue: { increment: n => ({ inc: n }) } }), firestore: {} } : _load.call(this, req, ...a); };
const test = require('node:test'), assert = require('node:assert/strict');
const V = require('../src/shared/validate'), Geo = require('../src/shared/geo'), data = require('../src/shared/geo-nakuru'), P = require('../src/shared/points');
const crypto = require('../src/lib/crypto'), live = require('../src/lib/live'), flags = require('../src/lib/flags');
const T = new Date(2026, 11, 9);
const geo = Geo.create(data, { level: 'constituency', code: '168' });

test('phone normalisation', () => {
  assert.equal(V.normPhone('0712 345 678'), '+254712345678');
  assert.equal(V.normPhone('+254 112345678'), '+254112345678');
  assert.equal(V.normPhone(712345678), '+254712345678');   // Excel dropped the leading zero
  assert.equal(V.normPhone('0612345678'), null);
  assert.equal(V.normPhone('07123'), null);
});
test('date parsing', () => {
  assert.equal(V.parseDate('14/05/1990', T), '1990-05-14');
  assert.equal(V.parseDate('4-5-90', T), '1990-05-04');
  assert.equal(V.parseDate('01/02/05', T), '2005-02-01');
  assert.equal(V.parseDate('14 May 1990', T), '1990-05-14');
  assert.equal(V.parseDate(33000, T), '1990-05-07');       // Excel serial
  assert.equal(V.parseDate('31/02/1990', T), null);
  assert.equal(V.parseDate('1990-05-14', T), '1990-05-14');
});
test('ID normalisation and OCR fixes', () => {
  assert.deepEqual([V.normId('3O12 3456').value, V.normId('3O123456').fixed], ['30123456', true]);
  assert.equal(V.normId(30123456).value, '30123456');
  assert.equal(V.normId('12-34-567').value, '1234567');
});
test('age, youth, names', () => {
  assert.equal(V.ageOn('2008-12-10', T), 17); assert.equal(V.ageOn('2008-12-09', T), 18);
  assert.ok(V.isYouth('1995-01-01', T)); assert.ok(!V.isYouth('1980-01-01', T));
  assert.equal(V.normName("  mary  wanjiru "), 'MARY WANJIRU'); assert.equal(V.normName('J0HN'), null);
});
const good = { idNo: '30123456', surname: 'Kamau', otherNames: 'John Mwangi', dob: '14/05/1990', sex: 'm', phone: '0712345678', ward: 'hellsgate' };
test('validateMember ok + geo', () => {
  const r = V.validateMember(good, { geo, today: T });
  assert.ok(r.ok, JSON.stringify(r.errors)); assert.equal(r.value.wardCode, '0837'); assert.equal(r.value.constCode, '168'); assert.equal(r.value.sex, 'M');
});
test('validateMember rejections', () => {
  assert.equal(V.validateMember({ ...good, dob: '14/05/2012' }, { geo, today: T }).errors[0].c, 'under_18');
  assert.ok(V.validateMember({ ...good, idNo: '123' }, { geo, today: T }).errors.some(e => e.c === 'id_format'));
  assert.ok(V.validateMember({ ...good, ward: 'Molo' }, { geo, today: T }).errors.some(e => e.c === 'ward_unknown' || e.c === 'ward_out_of_scope'));
  assert.ok(V.validateMember({ ...good, regDate: '2031-01-01' }, { geo, today: T }).errors.some(e => e.c === 'reg_date'));
});
test('defaults fill ward/date and village is flagged new', () => {
  const r = V.validateMember({ ...good, ward: '', village: 'Kihoto' }, { geo, today: T, defaults: { wardCode: '0838', regDate: '2026-12-01' } });
  assert.ok(r.ok); assert.equal(r.value.wardCode, '0838'); assert.equal(r.value.regDate, '2026-12-01'); assert.equal(r.value.village, 'Kihoto');
  assert.ok(V.validateMember({ ...good, village: 'Zzz' }, { geo, today: T }).warnings.some(w => w.c === 'village_new'));
});
test('ward fuzzy matching (OCR/spelling)', () => {
  for (const [t, c] of [['Lakeview', '0838'], ['HELLS GATE', '0837'], ['Viwanda', '0843'], ['Maeilla', '0840'], ['Mai-Mahiu', '0839'], ['Naivasha East Ward', '0842'], ['Hellgate', '0837'], ['Olkaria', '0841']])
    assert.equal(geo.matchWard(t).ward.code, c, t);
  assert.equal(geo.matchWard('Nakuru'), null);
});
test('scope switch: county sees 55 wards, constituency 8; Biashara ambiguity is resolved by hint', () => {
  const county = Geo.create(data, { level: 'county', code: '032' });
  assert.equal(county.wards().length, 55); assert.equal(geo.wards().length, 8);
  assert.equal(geo.totalRV({}), 157128);
  assert.ok(county.matchWard('Biashara').ambiguous); assert.equal(county.matchWard('Biashara', '168').ward.code, '0836');
});
test('points ranks', () => {
  assert.equal(P.rankFor(0).id, 'listener'); assert.equal(P.rankFor(100).id, 'mobiliser'); assert.equal(P.rankFor(4200).id, 'champion'); assert.equal(P.nextRank(20000), null);
});
test('crypto roundtrip, rotation and tamper detection', () => {
  const k1 = crypto.makeCipher({ current: 'k1', keys: { k1: Buffer.alloc(32, 1).toString('base64') } });
  const tok = k1.encrypt('30123456', 'AAD1'); assert.equal(k1.decrypt(tok, 'AAD1'), '30123456');
  assert.throws(() => k1.decrypt(tok, 'AAD2'));                                  // ciphertext bound to its record
  const k2 = crypto.makeCipher({ current: 'k2', keys: { k1: Buffer.alloc(32, 1).toString('base64'), k2: Buffer.alloc(32, 2).toString('base64') } });
  assert.equal(k2.decrypt(tok, 'AAD1'), '30123456'); assert.ok(k2.encrypt('x').startsWith('k2.'));
  assert.notEqual(crypto.hmacHex('p', 'id', '1'), crypto.hmacHex('p', 'ph', '1'));
  assert.ok(crypto.safeEqual('a', 'a') && !crypto.safeEqual('a', 'b'));
});
test('stats deltas are symmetrical (add then remove = zero)', () => {
  const m = { wardCode: '0837', regDate: '2026-12-09', sex: 'F', source: 'admin', pwd: true, dob: '1998-01-01', village: 'Mirera' };
  const a = live.merge(live.statsDelta(m, 1, T), live.statsDelta(m, -1, T));
  assert.ok(Object.values(a).every(v => v === 0));
  assert.equal(live.statsDelta(m, 1, T)['live/stats/w/0837/youth'], 1);
});
test('kill switches', () => {
  const f = flags.merge({ kill: { selfRegister: true } });
  assert.throws(() => flags.guard(f, { feature: 'selfRegister', mutating: true, role: 'member' }), /paused/);
  flags.guard(f, { feature: 'selfRegister', mutating: true, role: 'root' });          // root passes
  assert.throws(() => flags.guard(flags.merge({ readOnly: true }), { mutating: true, role: 'special' }), /read-only/);
  assert.throws(() => flags.guard(flags.merge({ lockdown: true }), { role: 'special' }), /lockdown/);
});
test('date of birth: ddmmyyyy, year only, matching', () => {
  assert.equal(V.parseDate('14051990', T), '1990-05-14');
  assert.equal(V.parseDate(5051990, T), '1990-05-05');       // spreadsheet dropped the leading zero
  assert.equal(V.parseDate('31021990', T), null);
  assert.equal(V.parseDob('1990', T), '1990');
  assert.equal(V.parseDob(1990, T), '1990');
  assert.equal(V.parseDob('2031', T), null);
  assert.equal(V.parseDate('1990', T), null);                // a registration date still needs the full date
  assert.equal(V.ageOn('1990', T), 36);
  const r = V.validateMember({ ...good, dob: '1990' }, { geo, today: T });
  assert.ok(r.ok); assert.equal(r.value.dob, '1990'); assert.ok(r.warnings.some(w => w.c === 'dob_year_only'));
  assert.equal(V.validateMember({ ...good, dob: '2012' }, { geo, today: T }).errors[0].c, 'under_18');
  assert.ok(V.dobMatches('1990', '1990-05-14') && V.dobMatches('1990', '1990'));
  assert.ok(!V.dobMatches('1990-05-14', '1990') && !V.dobMatches('1990', '1991-01-01'));
});
test('every validation error code has a recommended action', () => {
  const r = V.validateMember({ idNo: '1', surname: '', otherNames: '', dob: 'x', sex: '', phone: '1', ward: 'zzz', regDate: '2031-01-01' }, { geo, today: T });
  r.errors.forEach(e => assert.ok(V.advise([e]), e.c));
});

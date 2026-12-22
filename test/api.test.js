// Run: node test/api.test.js  (memakai server tiruan, tanpa jaringan luar)
const assert = require('assert');
const Api = require('../api.js');
const { create } = require('./mock-server.js');

let checks = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const ok = (c, m) => { assert.ok(c, m); checks++; };

(async () => {
  const m = create({ password: 'pw-uji' });
  await new Promise(r => m.server.listen(0, '127.0.0.1', r));
  const port = m.server.address().port;
  Api.configure({ base: 'http://127.0.0.1:' + port });
  const A = Api.admin;

  // get_wheel
  const w = await Api.getWheel();
  eq(w.items.length, 24, '24 section');
  eq(w.version, 1);

  // spin: validasi nama, lokasi, pemenang ada di roda
  eq((await Api.spin('   ', null)).error, 'name');
  const r1 = await Api.spin('  Budi   Santoso ', { source: 'gps', lat: -6.2, lon: 106.8, accuracy: 20 });
  ok(r1.ok && w.items.some(i => i.id === r1.winnerId && i.label === r1.prize), 'pemenang ada di roda');
  eq(r1.wheel.items.length, 24);
  const r2 = await Api.spin('Ani', { source: 'gps', lat: 999, lon: 0 });   // koordinat tidak valid
  const r3 = await Api.spin('Cici', { source: 'ip', text: 'Jakarta, Jakarta, Indonesia' });
  const r4 = await Api.spin('<img src=x onerror=alert(1)>', { source: 'none' });
  ok(r2.ok && r3.ok && r4.ok);

  // admin: tanpa / salah password ditolak
  eq((await A.listSpins('salah')).error, 'password');
  eq((await A.listSpins(null)).error, 'password');
  eq((await A.deleteAll('salah')).error, 'password');
  eq(m.st.spins.length, 4, 'data tidak terhapus');

  // admin: daftar
  const l = await A.listSpins('pw-uji', null, 2);
  ok(l.ok); eq(l.total, 4); eq(l.rows.length, 2); eq(l.rows[0].name, '<img src=x onerror=alert(1)>');
  eq(l.by_prize.reduce((s, p) => s + p.n, 0), 4, 'ringkasan mencakup semua data');
  const l2 = await A.listSpins('pw-uji', l.rows[1].id, 10);
  eq(l2.rows.length, 2); eq(l2.rows[1].name, 'Budi Santoso'); eq(l2.rows[1].loc_source, 'gps');
  eq(m.st.spins.find(s => s.name === 'Ani').loc_source, 'none', 'koordinat tidak valid jadi none');

  // simpan roda: versi, konflik, validasi
  const items = w.items.map(i => ({ ...i }));
  items[0].label = 'Ubah';
  const s1 = await A.saveWheel('pw-uji', { title: 'Judul', removeWinner: true, items, version: 1 });
  ok(s1.ok); eq(s1.wheel.version, 2); eq(s1.wheel.items[0].label, 'Ubah');
  const s2 = await A.saveWheel('pw-uji', { title: 'x', removeWinner: false, items, version: 1 });
  eq(s2.error, 'conflict'); eq(s2.wheel.version, 2);
  const bad = items.map(i => ({ ...i })); bad[1].color = 'merah';
  eq((await A.saveWheel('pw-uji', { title: 'x', removeWinner: false, items: bad, version: 2 })).error, 'invalid');
  eq((await A.saveWheel('salah', { title: 'x', removeWinner: false, items, version: 2 })).error, 'password');

  // removeWinner menonaktifkan pemenang dan menaikkan versi; respons memuat roda SEBELUM dinonaktifkan
  const r5 = await Api.spin('Dedi', null);
  eq(r5.wheel.items.length, 24); ok(r5.wheel.items.find(i => i.id === r5.winnerId).enabled);
  const after = await Api.getWheel();
  eq(after.version, 3); eq(after.items.find(i => i.id === r5.winnerId).enabled, false);

  // hapus satu, hapus semua
  const del = await A.deleteSpin('pw-uji', l.rows[0].id);
  eq(del.deleted, 1); eq((await A.listSpins('pw-uji')).total, 4);
  eq((await A.deleteAll('pw-uji')).deleted, 4);
  eq((await A.listSpins('pw-uji')).total, 0);

  // roda kosong
  const none = await A.saveWheel('pw-uji', { title: 'x', removeWinner: false, items: [], version: 3 });
  ok(none.ok); eq((await Api.spin('Eko', null)).error, 'empty');

  // kunci setelah 10 kegagalan; password benar pun ditolak sementara
  for (let i = 0; i < 10; i++) await A.login('salah');
  eq((await A.login('pw-uji')).error, 'locked');

  // tabel tidak terbaca lewat REST, tanpa apikey ditolak
  eq((await fetch(`http://127.0.0.1:${port}/rest/v1/spins`, { headers: { apikey: require('./mock-server.js').KEY } })).status, 404);
  eq((await fetch(`http://127.0.0.1:${port}/rest/v1/rpc/get_wheel`, { method: 'POST' })).status, 401);

  // kegagalan jaringan -> Error code 'network'
  Api.configure({ base: 'http://127.0.0.1:1' });
  await assert.rejects(Api.getWheel(), e => e.code === 'network'); checks++;
  m.server.close();

  // CSV
  eq(Api.csvText('=SUM(1)'), "'=SUM(1)");
  eq(Api.csvText('+1'), "'+1"); eq(Api.csvText('-1'), "'-1"); eq(Api.csvText('@x'), "'@x");
  eq(Api.csvText('a,"b"'), '"a,""b"""');
  eq(Api.csvText('Rina'), 'Rina');
  const csv = Api.toCsv([{ at: '2026-12-23T07:05:09Z', name: '=cmd', prize: 'Kipas', ip: '1.2.3.4', loc_source: 'gps', lat: -6.2, lon: 106.8, accuracy_m: 12, loc_text: null }]);
  ok(csv.startsWith('\ufeffWaktu (WIB)'), 'BOM');
  ok(csv.includes('2026-12-23 14:05:09,\'=cmd,Kipas,1.2.3.4,gps,-6.2,106.8,12,'), csv);

  console.log('OK: ' + checks + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });

// Server tiruan: file statis + /rest/v1/rpc/<fungsi> yang meniru kontrak supabase/schema.sql.
// Hanya untuk uji lokal. Jalankan: node test/mock-server.js [port]
// Password uji (bukan password asli): MOCK_PASSWORD, bawaan "uji-lokal-123".
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Store = require('../store.js');

const ROOT = path.join(__dirname, '..');
const KEY = 'sb_publishable_4cTEgLGL0zkpHK-YlfzlAw_twnNAqPy';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

function create(opts = {}) {
  const password = opts.password || process.env.MOCK_PASSWORD || 'uji-lokal-123';
  const st = {
    cfg: { title: 'Spin Nataru', remove_winner: false, items: Store.sample().items, version: 1 },
    spins: [], nextId: 1, fails: [],
    byPrize: opts.byPrize !== false, // false = meniru skema tanpa by_prize
    rateLimit: opts.rateLimit || 30
  };
  const cfgJson = () => ({ title: st.cfg.title, removeWinner: st.cfg.remove_winner, items: st.cfg.items, version: st.cfg.version });

  function checkAdmin(pw, ip) {
    const now = Date.now();
    st.fails = st.fails.filter(f => now - f.at < 86400000);
    if (st.fails.filter(f => f.ip === ip && now - f.at < 900000).length >= 10) return 'locked';
    if (typeof pw === 'string' && pw.length <= 72 && pw === password) return null;
    st.fails.push({ ip, at: now });
    return 'password';
  }

  const fn = {
    get_wheel: () => cfgJson(),
    spin(a, ip) {
      let name = String(a.p_name == null ? '' : a.p_name).trim().replace(/\s+/g, ' ').slice(0, 80);
      let src = a.p_loc_source || 'none';
      let { p_lat: lat, p_lon: lon, p_accuracy: acc } = a;
      if (!name) return { ok: false, error: 'name' };
      if (src !== 'gps' && src !== 'ip') src = 'none';
      if (lat == null || lon == null || !(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) {
        lat = lon = acc = null; if (src === 'gps') src = 'none';
      }
      const now = Date.now();
      if (st.spins.filter(s => s.ip === ip && now - Date.parse(s.at) < 60000).length >= st.rateLimit) return { ok: false, error: 'rate' };
      const active = st.cfg.items.filter(i => i.enabled);
      if (!active.length) return { ok: false, error: 'empty' };
      const win = active[crypto.randomInt(active.length)];
      const before = cfgJson();
      const row = {
        id: st.nextId++, at: new Date().toISOString(), name, prize: win.label, ip,
        lat: lat == null ? null : lat, lon: lon == null ? null : lon, accuracy_m: acc == null ? null : acc,
        loc_source: src, loc_text: a.p_loc_text ? String(a.p_loc_text).trim().slice(0, 120) || null : null
      };
      st.spins.push(row);
      if (st.cfg.remove_winner) {
        st.cfg.items = st.cfg.items.map(i => i.id === win.id ? { ...i, enabled: false } : i);
        st.cfg.version++;
      }
      return { ok: true, winnerId: win.id, prize: win.label, at: row.at, wheel: before };
    },
    admin_login(a, ip) { const e = checkAdmin(a.p_password, ip); return e ? { ok: false, error: e } : { ok: true }; },
    admin_save_wheel(a, ip) {
      const e = checkAdmin(a.p_password, ip);
      if (e) return { ok: false, error: e };
      const items = a.p_items;
      const bad = !Array.isArray(items) || items.length > 200 || items.some(i =>
        !i || typeof i !== 'object' || typeof i.enabled !== 'boolean' ||
        typeof i.label !== 'string' || !(i.label.trim().length >= 1 && i.label.trim().length <= 100) ||
        typeof i.id !== 'string' || !(i.id.length >= 1 && i.id.length <= 40) ||
        !/^#[0-9a-fA-F]{6}$/.test(i.color || '')) ||
        (Array.isArray(items) && new Set(items.map(i => i && i.id)).size !== items.length);
      if (bad) return { ok: false, error: 'invalid' };
      if (st.cfg.version !== a.p_version) return { ok: false, error: 'conflict', wheel: cfgJson() };
      st.cfg.items = items.map(i => ({ id: i.id, label: i.label.trim(), color: i.color.toLowerCase(), enabled: i.enabled }));
      st.cfg.title = String(a.p_title || '').trim().slice(0, 80) || 'Spin Nataru';
      st.cfg.remove_winner = a.p_remove_winner === true;
      st.cfg.version++;
      return { ok: true, wheel: cfgJson() };
    },
    admin_list_spins(a, ip) {
      const e = checkAdmin(a.p_password, ip);
      if (e) return { ok: false, error: e };
      const lim = Math.min(Math.max(a.p_limit || 200, 1), 1000);
      const rows = st.spins.filter(s => a.p_before_id == null || s.id < a.p_before_id).sort((x, y) => y.id - x.id).slice(0, lim);
      const out = { ok: true, total: st.spins.length, rows };
      if (st.byPrize) {
        const m = {};
        st.spins.forEach(s => { m[s.prize] = (m[s.prize] || 0) + 1; });
        out.by_prize = Object.keys(m).map(p => ({ prize: p, n: m[p] })).sort((x, y) => y.n - x.n);
      }
      return out;
    },
    admin_delete_spins(a, ip) {
      const e = checkAdmin(a.p_password, ip);
      if (e) return { ok: false, error: e };
      const before = st.spins.length;
      if (a.p_all === true && a.p_id == null) st.spins = []; else st.spins = st.spins.filter(s => s.id !== a.p_id);
      return { ok: true, deleted: before - st.spins.length };
    }
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, content-type, authorization', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    const json = (code, o) => { res.writeHead(code, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };

    if (url.pathname.startsWith('/rest/v1/')) {
      if (req.headers.apikey !== KEY) return json(401, { message: 'No API key found in request' });
      const m = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
      if (!m || req.method !== 'POST' || !fn[m[1]]) return json(404, { message: 'not found' }); // tabel tidak diekspos
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        let a = {};
        try { a = body ? JSON.parse(body) : {}; } catch (e) { return json(400, { message: 'bad json' }); }
        const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
        if (st.failNext) { st.failNext = false; return json(500, { message: 'boom' }); }
        if (st.delay) return setTimeout(() => json(200, fn[m[1]](a, ip)), st.delay);
        json(200, fn[m[1]](a, ip));
      });
      return;
    }
    if (url.pathname === '/__state') return json(200, { spins: st.spins, cfg: cfgJson(), delay: st.delay || 0 });
    if (url.pathname === '/__set') { // ?delay=ms&failNext=1&remove=1
      if (url.searchParams.has('delay')) st.delay = +url.searchParams.get('delay');
      if (url.searchParams.get('failNext')) st.failNext = true;
      return json(200, { ok: true });
    }
    if (url.pathname === '/__seed') { // ?n=250 : isi data uji langsung
      const n = +url.searchParams.get('n') || 0, labels = [...new Set(st.cfg.items.map(i => i.label))];
      for (let i = 0; i < n; i++) st.spins.push({ id: st.nextId++, at: new Date(Date.now() - (n - i) * 1000).toISOString(), name: 'Peserta ' + (i + 1), prize: labels[i % labels.length], ip: '10.0.' + (i % 5) + '.' + (i % 250), lat: null, lon: null, accuracy_m: null, loc_source: 'none', loc_text: null });
      return json(200, { total: st.spins.length });
    }
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || /[\\/](test|supabase|\.git)[\\/]/.test(file) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); return res.end('404');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return { server, st, password };
}

module.exports = { create, KEY };

if (require.main === module) {
  const port = +process.argv[2] || 8790;
  const m = create();
  m.server.listen(port, '127.0.0.1', () => console.log('mock on http://127.0.0.1:' + port + '  (password uji: ' + m.password + ')'));
}

(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Api = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  // Kunci publishable memang publik. Data hanya bisa diakses lewat fungsi RPC.
  var SUPABASE_URL = 'https://pqitpcqawthpiuvhnsot.supabase.co';
  var KEY = 'sb_publishable_4cTEgLGL0zkpHK-YlfzlAw_twnNAqPy';
  var cfg = { base: null, fetch: null };

  // Hanya di localhost: alamat server uji disimpan di localStorage 'spincxm:api'.
  function base() {
    if (cfg.base) return cfg.base;
    try {
      var h = root.location && root.location.hostname;
      if (h === 'localhost' || h === '127.0.0.1') {
        var o = root.localStorage.getItem('spincxm:api');
        if (o && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o)) return o;
      }
    } catch (e) { /* abaikan */ }
    return SUPABASE_URL;
  }

  function configure(o) { cfg.base = o.base || null; cfg.fetch = o.fetch || null; }

  // Resolves ke objek JSON dari fungsi. Reject dengan Error (code 'network' | 'http').
  function rpc(name, args, timeoutMs) {
    var f = cfg.fetch || root.fetch.bind(root);
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, timeoutMs || 15000) : null;
    return f(base() + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { 'apikey': KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {}),
      signal: ctl ? ctl.signal : undefined
    }).then(function (r) {
      if (!r.ok) { var e = new Error('HTTP ' + r.status); e.code = 'http'; e.status = r.status; throw e; }
      return r.json();
    }).then(function (j) {
      if (timer) clearTimeout(timer);
      return j;
    }, function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.code === 'http') throw err;
      var e = new Error('network'); e.code = 'network'; throw e;
    });
  }

  function getWheel() {
    return rpc('get_wheel', {}).then(function (w) {
      if (!w || !Array.isArray(w.items)) { var e = new Error('bad wheel'); e.code = 'http'; throw e; }
      return w;
    });
  }

  // loc: { source:'gps'|'ip'|'none', lat, lon, accuracy, text }
  function spin(name, loc) {
    loc = loc || { source: 'none' };
    return rpc('spin', {
      p_name: name, p_lat: loc.lat == null ? null : loc.lat, p_lon: loc.lon == null ? null : loc.lon,
      p_accuracy: loc.accuracy == null ? null : loc.accuracy, p_loc_source: loc.source || 'none', p_loc_text: loc.text || null
    });
  }

  var admin = {
    login: function (pw) { return rpc('admin_login', { p_password: pw }); },
    saveWheel: function (pw, w) {
      return rpc('admin_save_wheel', { p_password: pw, p_title: w.title, p_remove_winner: !!w.removeWinner, p_items: w.items, p_version: w.version });
    },
    listSpins: function (pw, beforeId, limit) {
      return rpc('admin_list_spins', { p_password: pw, p_before_id: beforeId == null ? null : beforeId, p_limit: limit || 200 });
    },
    deleteSpin: function (pw, id) { return rpc('admin_delete_spins', { p_password: pw, p_id: id, p_all: false }); },
    deleteAll: function (pw) { return rpc('admin_delete_spins', { p_password: pw, p_id: null, p_all: true }); }
  };

  // ---- lokasi ----
  var CACHE_MS = 5 * 60 * 1000;
  var cached = null;

  function gps(timeoutMs) {
    return new Promise(function (resolve) {
      var nav = root.navigator;
      if (!nav || !nav.geolocation) { resolve(null); return; }
      var done = false;
      function fin(v) { if (!done) { done = true; clearTimeout(t); resolve(v); } }
      // Chrome tidak menghitung batas waktu selama kotak izin masih terbuka: pasang pengatur waktu sendiri.
      var t = setTimeout(function () { fin(null); }, timeoutMs);
      try {
        nav.geolocation.getCurrentPosition(function (p) {
          var c = p.coords;
          if (!isFinite(c.latitude) || !isFinite(c.longitude)) return fin(null);
          fin({ source: 'gps', lat: c.latitude, lon: c.longitude, accuracy: isFinite(c.accuracy) ? c.accuracy : null, text: null });
        }, function () { fin(null); }, { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: CACHE_MS });
      } catch (e) { fin(null); }
    });
  }

  function ipCity(timeoutMs) {
    var f = cfg.fetch || (root.fetch && root.fetch.bind(root));
    if (!f) return Promise.resolve(null);
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, timeoutMs) : null;
    var hard = new Promise(function (res) { setTimeout(function () { res(null); }, timeoutMs + 200); });
    var req = f('https://ipwho.is/?fields=success,city,region,country', { signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || j.success === false) return null;
        var parts = [j.city, j.region, j.country].filter(function (s) { return typeof s === 'string' && s; });
        return parts.length ? { source: 'ip', text: parts.join(', ').slice(0, 120) } : null;
      })
      .catch(function () { return null; })
      .then(function (v) { if (timer) clearTimeout(timer); return v; });
    return Promise.race([req, hard]);
  }

  // Tidak pernah reject. GPS (8 dtk) lalu kota dari IP (4 dtk) lalu 'none'.
  function getLocation() {
    if (cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.loc);
    return gps(8000).then(function (g) { return g || ipCity(4000); }).then(function (loc) {
      loc = loc || { source: 'none' };
      if (loc.source !== 'none') cached = { at: Date.now(), loc: loc };
      return loc;
    });
  }

  // ---- helpers tampilan ----
  function fmtWib(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' });
  }

  function csvText(v) {
    var s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csvNum(v) { return v == null || !isFinite(v) ? '' : String(v); }

  // rows dari admin_list_spins. Berawalan BOM agar Excel membaca UTF-8.
  function toCsv(rows) {
    var out = ['Waktu (WIB),Nama,Hadiah,IP,Sumber lokasi,Latitude,Longitude,Akurasi (m),Lokasi'];
    rows.forEach(function (r) {
      out.push([fmtWib(r.at), csvText(r.name), csvText(r.prize), csvText(r.ip), csvText(r.loc_source),
        csvNum(r.lat), csvNum(r.lon), csvNum(r.accuracy_m), csvText(r.loc_text)].join(','));
    });
    return '\ufeff' + out.join('\r\n') + '\r\n';
  }

  return {
    configure: configure, rpc: rpc, getWheel: getWheel, spin: spin, admin: admin, getLocation: getLocation,
    fmtWib: fmtWib, toCsv: toCsv, csvText: csvText
  };
});

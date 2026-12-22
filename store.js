(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Store = api;
})(typeof self !== 'undefined' ? self : this, function () {
  var KEY = 'spincxm:v1';
  var PALETTE = ['#b3122b', '#0b6e4f', '#e0a526', '#1d4f91', '#8e2c6b', '#d9622b', '#2a9d8f', '#5b4a9e'];
  var MAX_ITEMS = 200;
  var MAX_HISTORY = 500;
  var HEX = /^#[0-9a-fA-F]{6}$/;

  function newId() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  // Isi awal: jumlah section per hadiah, disebar merata di roda.
  var DEFAULT_PRIZES = [
    { label: 'Tumblr', count: 2, color: '#b3122b' },
    { label: 'Kipas', count: 3, color: '#e0a526' },
    { label: 'Payung', count: 5, color: '#1d4f91' },
    { label: 'Goodiebag', count: 6, color: '#8e2c6b' },
    { label: 'Refreshment', count: 8, color: '#0b6e4f' }
  ];

  function sample() {
    var slots = [];
    DEFAULT_PRIZES.forEach(function (p, pi) {
      for (var k = 0; k < p.count; k++) slots.push({ pos: (k + 0.5) / p.count, pi: pi, p: p });
    });
    slots.sort(function (x, y) { return x.pos - y.pos || x.pi - y.pi; });
    // roda melingkar: ujung dan awal tidak boleh sama
    var n = slots.length;
    if (slots[n - 1].p === slots[0].p) { var t = slots[n - 1]; slots[n - 1] = slots[n - 2]; slots[n - 2] = t; }
    var items = slots.map(function (s) {
      return { id: newId(), label: s.p.label, color: s.p.color, enabled: true };
    });
    return { title: 'Spin Nataru', removeWinner: false, items: items, history: [] };
  }

  // Returns { ok: true, data } or { ok: false, error }.
  function validate(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Isi file bukan objek data.' };
    if (!Array.isArray(raw.items)) return { ok: false, error: 'Daftar "items" tidak ada.' };
    if (raw.items.length > MAX_ITEMS) return { ok: false, error: 'Item terlalu banyak (maks ' + MAX_ITEMS + ').' };
    var seen = {};
    var items = [];
    for (var i = 0; i < raw.items.length; i++) {
      var it = raw.items[i];
      if (!it || typeof it !== 'object' || typeof it.label !== 'string') {
        return { ok: false, error: 'Item ke-' + (i + 1) + ' tidak punya label teks.' };
      }
      var label = it.label.trim().slice(0, 100);
      if (!label) return { ok: false, error: 'Item ke-' + (i + 1) + ' berlabel kosong.' };
      var id = typeof it.id === 'string' && it.id && !seen[it.id] ? it.id.slice(0, 40) : newId();
      seen[id] = true;
      items.push({
        id: id,
        label: label,
        color: typeof it.color === 'string' && HEX.test(it.color) ? it.color.toLowerCase() : PALETTE[i % PALETTE.length],
        enabled: it.enabled !== false
      });
    }
    var history = [];
    if (Array.isArray(raw.history)) {
      for (var j = 0; j < raw.history.length && history.length < MAX_HISTORY; j++) {
        var h = raw.history[j];
        if (h && typeof h.label === 'string' && typeof h.at === 'number' && isFinite(h.at)) {
          history.push({ label: h.label.slice(0, 100), at: h.at });
        }
      }
    }
    var title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 80) : '';
    return {
      ok: true,
      data: { title: title || 'Spin Nataru', removeWinner: raw.removeWinner === true, items: items, history: history }
    };
  }

  function load() {
    try {
      var s = localStorage.getItem(KEY);
      if (s) {
        var r = validate(JSON.parse(s));
        if (r.ok) return r.data;
      }
    } catch (e) { /* fall through to sample */ }
    return sample();
  }

  function save(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }

  return { KEY: KEY, PALETTE: PALETTE, MAX_ITEMS: MAX_ITEMS, sample: sample, validate: validate, load: load, save: save, newId: newId };
});

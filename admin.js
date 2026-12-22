(function () {
  // Password diperiksa server (admin_login). Disimpan di sessionStorage selama sesi tab
  // dan dikirim ke setiap fungsi admin. Tidak ada password atau hash di berkas ini.
  var AUTH = 'spincxm:pw';
  var PAGE = 200;
  var $ = function (id) { return document.getElementById(id); };
  var pw = sessionStorage.getItem(AUTH) || '';

  var statusTimer;
  function say(msg, keep) {
    $('status').textContent = msg;
    clearTimeout(statusTimer);
    if (!keep) statusTimer = setTimeout(function () { $('status').textContent = ''; }, 4000);
  }

  function el(tag, props, text) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) { n[k] = props[k]; });
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function ask(text) {
    return new Promise(function (resolve) {
      var dlg = $('confirm');
      $('confirmText').textContent = text;
      dlg.returnValue = '';
      dlg.addEventListener('close', function () { resolve(dlg.returnValue === 'yes'); }, { once: true });
      dlg.showModal();
    });
  }

  // ---- panggilan admin: selalu resolve ke { ok, error?, ... } ----
  function adm(call) {
    return call(pw).then(function (r) {
      if (r && r.ok) return r;
      var e = r && r.error;
      if (e === 'password' || e === 'locked') logout(e === 'locked' ? lockedMsg : 'Password tidak lagi diterima. Masuk lagi.');
      return r || { ok: false, error: 'network' };
    }, function () { return { ok: false, error: 'network' }; });
  }
  var lockedMsg = 'Terlalu banyak percobaan gagal dari jaringan ini. Tunggu 15 menit lalu coba lagi.';

  // ---- login ----
  function show(authed) {
    $('gate').hidden = authed;
    $('panel').hidden = !authed;
    if (authed) { openTab('dash'); }
    else stopAuto();
  }
  function logout(msg) {
    pw = ''; sessionStorage.removeItem(AUTH);
    show(false);
    $('loginErr').textContent = msg || '';
  }
  $('login').addEventListener('submit', function (e) {
    e.preventDefault();
    $('loginErr').textContent = '';
    var typed = $('pw').value;
    $('pw').value = '';
    Api.admin.login(typed).then(function (r) {
      if (r && r.ok) { pw = typed; sessionStorage.setItem(AUTH, pw); show(true); }
      else if (r && r.error === 'locked') $('loginErr').textContent = lockedMsg;
      else $('loginErr').textContent = 'Password salah.';
    }, function () { $('loginErr').textContent = 'Tidak bisa terhubung ke server. Periksa koneksi.'; });
  });
  $('logout').addEventListener('click', function () { logout(''); });

  // ---- tab ----
  function openTab(name) {
    var dash = name === 'dash';
    $('tabDash').setAttribute('aria-selected', String(dash));
    $('tabWheel').setAttribute('aria-selected', String(!dash));
    $('dash').hidden = !dash;
    $('wheelPane').hidden = dash;
    if (dash) { loadFirst(); startAuto(); }
    else { stopAuto(); if (!dirty) loadWheel(); }
  }
  $('tabDash').addEventListener('click', function () { openTab('dash'); });
  $('tabWheel').addEventListener('click', function () { openTab('wheel'); });

  // ================= Dashboard =================
  var rows = [], total = 0, byPrize = null, busy = false;

  function merge(r) {
    total = r.total;
    byPrize = r.by_prize || null;
    if (r.rows.length < PAGE) rows = r.rows;
    else {
      var minId = r.rows[r.rows.length - 1].id;
      rows = r.rows.concat(rows.filter(function (x) { return x.id < minId; }));
    }
  }

  function loadFirst() {
    if (busy) return Promise.resolve();
    busy = true;
    return adm(function (p) { return Api.admin.listSpins(p, null, PAGE); }).then(function (r) {
      busy = false;
      if (!r.ok) { if (r.error === 'network') say('Gagal memuat data. Periksa koneksi.'); return; }
      merge(r); renderDash();
    });
  }
  function loadMore(limit) {
    if (busy || !rows.length) return Promise.resolve(0);
    busy = true;
    return adm(function (p) { return Api.admin.listSpins(p, rows[rows.length - 1].id, limit || PAGE); }).then(function (r) {
      busy = false;
      if (!r.ok) { if (r.error === 'network') say('Gagal memuat data. Periksa koneksi.'); return 0; }
      total = r.total;
      if (r.by_prize) byPrize = r.by_prize;
      rows = rows.concat(r.rows);
      renderDash();
      return r.rows.length;
    });
  }

  function filtered() {
    var q = $('q').value.trim().toLowerCase(), pf = $('prizeFilter').value;
    return rows.filter(function (r) {
      if (pf && r.prize !== pf) return false;
      return !q || r.name.toLowerCase().indexOf(q) >= 0 || String(r.ip).toLowerCase().indexOf(q) >= 0;
    });
  }

  function locCell(r) {
    var td = el('td'); td.dataset.label = 'Lokasi';
    if (r.loc_source === 'gps' && r.lat != null && r.lon != null) {
      var lat = Number(r.lat), lon = Number(r.lon);
      var txt = lat.toFixed(5) + ', ' + lon.toFixed(5) + (r.accuracy_m != null ? ' (±' + Math.round(Number(r.accuracy_m)) + ' m)' : '');
      var a = el('a', {
        href: 'https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=17/' + lat + '/' + lon,
        target: '_blank', rel: 'noopener noreferrer'
      }, txt);
      td.appendChild(a);
      td.appendChild(el('span', { className: 'tag' }, 'GPS'));
    } else if (r.loc_source === 'ip' && r.loc_text) {
      td.textContent = r.loc_text;
      td.appendChild(el('span', { className: 'tag' }, 'perkiraan'));
    } else {
      td.textContent = '—';
      td.className = 'muted';
    }
    return td;
  }

  function renderDash() {
    $('total').textContent = String(total);
    var complete = rows.length >= total;

    // ringkasan per hadiah: dari server bila ada (semua data), jika tidak dari baris termuat
    var list = byPrize;
    if (!list) {
      var m = {};
      rows.forEach(function (r) { m[r.prize] = (m[r.prize] || 0) + 1; });
      list = Object.keys(m).map(function (k) { return { prize: k, n: m[k] }; }).sort(function (a, b) { return b.n - a.n; });
    }
    $('sumNote').textContent = !byPrize && !complete ? '(hanya dari data yang sudah dimuat)' : '';
    var ul = $('byPrize'); ul.textContent = '';
    list.forEach(function (p) {
      var li = el('li'); li.appendChild(el('span', null, p.prize)); li.appendChild(el('b', null, String(p.n))); ul.appendChild(li);
    });

    // pilihan filter hadiah
    var sel = $('prizeFilter'), cur = sel.value;
    sel.textContent = '';
    sel.appendChild(el('option', { value: '' }, 'Semua hadiah'));
    var seen = {};
    list.concat(rows.map(function (r) { return { prize: r.prize }; })).forEach(function (p) {
      if (seen[p.prize]) return; seen[p.prize] = true;
      sel.appendChild(el('option', { value: p.prize }, p.prize));
    });
    sel.value = seen[cur] ? cur : '';

    var shown = filtered();
    var tb = $('rows'); tb.textContent = '';
    shown.forEach(function (r) {
      var tr = el('tr');
      [['Waktu (WIB)', Api.fmtWib(r.at)], ['Nama', r.name], ['Hadiah', r.prize], ['IP', r.ip]].forEach(function (c) {
        var td = el('td', null, c[1]); td.dataset.label = c[0]; tr.appendChild(td);
      });
      tr.appendChild(locCell(r));
      var act = el('td'); act.className = 'act';
      var del = el('button', { type: 'button', className: 'danger' }, 'Hapus');
      del.setAttribute('aria-label', 'Hapus data ' + r.name);
      del.addEventListener('click', function () { delOne(r); });
      act.appendChild(del); tr.appendChild(act);
      tb.appendChild(tr);
    });
    $('listInfo').textContent = total === 0 ? 'Belum ada putaran.' :
      'Menampilkan ' + shown.length + ' dari ' + rows.length + ' data termuat (total ' + total + ').' +
      (complete ? '' : ' Pencarian dan filter hanya mencakup data yang sudah dimuat.');
    $('more').hidden = complete;
  }

  function delOne(r) {
    ask('Hapus data putaran "' + r.name + '" (' + r.prize + ')? Tidak bisa dibatalkan.').then(function (ok) {
      if (!ok) return;
      adm(function (p) { return Api.admin.deleteSpin(p, r.id); }).then(function (res) {
        if (!res.ok) { say('Gagal menghapus.'); return; }
        rows = rows.filter(function (x) { return x.id !== r.id; });
        say('Data dihapus.');
        loadFirst();
      });
    });
  }
  $('delAll').addEventListener('click', function () {
    ask('Hapus SEMUA data putaran (' + total + ' baris)? Tidak bisa dibatalkan.').then(function (ok) {
      if (!ok) return;
      adm(function (p) { return Api.admin.deleteAll(p); }).then(function (res) {
        if (!res.ok) { say('Gagal menghapus.'); return; }
        rows = []; total = 0;
        say('Semua data dihapus (' + res.deleted + ').');
        loadFirst();
      });
    });
  });

  $('q').addEventListener('input', renderDash);
  $('prizeFilter').addEventListener('change', renderDash);
  $('refresh').addEventListener('click', function () { loadFirst().then(function () { say('Disegarkan.'); }); });
  $('more').addEventListener('click', function () { loadMore(); });

  var autoTimer = null;
  function startAuto() {
    stopAuto();
    autoTimer = setInterval(function () {
      if ($('auto').checked && !document.hidden && !$('dash').hidden && !$('panel').hidden) loadFirst();
    }, 30000);
  }
  function stopAuto() { clearInterval(autoTimer); autoTimer = null; }

  $('csv').addEventListener('click', function () {
    var btn = $('csv'); btn.disabled = true; say('Menyiapkan CSV…', true);
    (function more() {
      if (rows.length >= total) return Promise.resolve(true);
      return loadMore(1000).then(function (n) { return n > 0 ? more() : rows.length >= total; });
    })().then(function (complete) {
      btn.disabled = false;
      var out = filtered();
      var blob = new Blob([Api.toCsv(out)], { type: 'text/csv;charset=utf-8' });
      var a = el('a', { href: URL.createObjectURL(blob), download: 'spincxm-data-' + new Date().toISOString().slice(0, 10) + '.csv' });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      say('CSV: ' + out.length + ' baris.' + (complete ? '' : ' Sebagian data gagal dimuat.'));
    });
  });

  // ================= Isi Roda (draf lokal, disimpan lewat admin_save_wheel) =================
  var server = null, draft = null, dirty = false;
  function clone(w) { return JSON.parse(JSON.stringify(w)); }
  function setDirty(v) { dirty = v; $('dirty').hidden = !v; }
  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  function loadWheel() {
    return Api.getWheel().then(function (w) {
      server = w; draft = clone(w); setDirty(false); renderWheel();
    }, function () { say('Gagal memuat isi roda. Periksa koneksi.'); });
  }

  function renderWheel() {
    if (!draft) return;
    if (document.activeElement !== $('titleIn')) $('titleIn').value = draft.title;
    $('removeWinner').checked = draft.removeWinner;
    var on = draft.items.filter(function (i) { return i.enabled; }).length;
    $('count').textContent = '(' + draft.items.length + ' item, ' + on + ' aktif)';
    $('warn').textContent = on > 40 ? 'Lebih dari 40 item aktif: teks di roda jadi sulit terbaca.' : '';

    var ul = $('items');
    ul.textContent = '';
    draft.items.forEach(function (it, idx) {
      var li = el('li');
      if (!it.enabled) li.className = 'off';
      var color = el('input', { type: 'color', value: it.color, title: 'Warna' });
      color.setAttribute('aria-label', 'Warna ' + it.label);
      color.addEventListener('change', function () { it.color = color.value; setDirty(true); });
      var label = el('input', { type: 'text', value: it.label, maxLength: 100 });
      label.setAttribute('aria-label', 'Label item ' + (idx + 1));
      label.addEventListener('change', function () {
        var v = label.value.trim();
        if (!v) { label.value = it.label; return; }
        it.label = v; setDirty(true);
      });
      var en = el('input', { type: 'checkbox', checked: it.enabled, title: 'Aktif' });
      en.setAttribute('aria-label', 'Aktif: ' + it.label);
      en.addEventListener('change', function () { it.enabled = en.checked; setDirty(true); renderWheel(); });
      var up = el('button', { type: 'button', disabled: idx === 0, title: 'Naik' }, '↑');
      up.setAttribute('aria-label', 'Naikkan ' + it.label);
      up.addEventListener('click', function () { move(idx, -1); });
      var down = el('button', { type: 'button', disabled: idx === draft.items.length - 1, title: 'Turun' }, '↓');
      down.setAttribute('aria-label', 'Turunkan ' + it.label);
      down.addEventListener('click', function () { move(idx, 1); });
      var del = el('button', { type: 'button', className: 'danger', title: 'Hapus' }, 'Hapus');
      del.setAttribute('aria-label', 'Hapus ' + it.label);
      del.addEventListener('click', function () { draft.items.splice(idx, 1); setDirty(true); renderWheel(); });
      [color, label, en, up, down, del].forEach(function (n) { li.appendChild(n); });
      ul.appendChild(li);
    });
  }

  function move(i, dir) {
    var j = i + dir;
    if (j < 0 || j >= draft.items.length) return;
    var t = draft.items[i]; draft.items[i] = draft.items[j]; draft.items[j] = t;
    setDirty(true); renderWheel();
  }
  function addLabels(labels) {
    labels.forEach(function (l) {
      if (draft.items.length >= Store.MAX_ITEMS) return;
      draft.items.push({ id: Store.newId(), label: l.slice(0, 100), color: Store.PALETTE[draft.items.length % Store.PALETTE.length], enabled: true });
    });
    setDirty(true); renderWheel();
  }

  $('titleIn').addEventListener('change', function () { if (!draft) return; draft.title = $('titleIn').value.trim() || 'Spin Nataru'; setDirty(true); });
  $('removeWinner').addEventListener('change', function () { if (!draft) return; draft.removeWinner = $('removeWinner').checked; setDirty(true); });
  $('enableAll').addEventListener('click', function () { if (!draft) return; draft.items.forEach(function (t) { t.enabled = true; }); setDirty(true); renderWheel(); });
  $('addForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = $('newLabel').value.trim();
    if (!v || !draft) return;
    $('newLabel').value = '';
    addLabels([v]);
  });
  $('bulkAdd').addEventListener('click', function () {
    if (!draft) return;
    var lines = $('bulk').value.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!lines.length) return;
    $('bulk').value = '';
    addLabels(lines);
  });
  $('clearItems').addEventListener('click', function () {
    if (!draft) return;
    ask('Hapus SEMUA item dari draf? Berlaku untuk semua perangkat setelah Simpan.').then(function (ok) {
      if (ok) { draft.items = []; setDirty(true); renderWheel(); }
    });
  });

  $('save').addEventListener('click', function () {
    if (!draft) return;
    var btn = $('save'); btn.disabled = true;
    var sending = { title: draft.title, removeWinner: draft.removeWinner, items: draft.items, version: server.version };
    adm(function (p) { return Api.admin.saveWheel(p, sending); }).then(function (r) {
      btn.disabled = false;
      if (r.ok) { server = r.wheel; draft = clone(r.wheel); setDirty(false); renderWheel(); say('Tersimpan. Berlaku di semua perangkat.'); }
      else if (r.error === 'conflict') {
        server = r.wheel; draft = clone(r.wheel); setDirty(false); renderWheel();
        say('Isi roda sudah diubah di tempat lain (atau oleh putaran). Versi terbaru dimuat; ulangi perubahan Anda.', true);
      } else if (r.error === 'invalid') say('Data ditolak server: periksa label (1–100 karakter), warna, dan jumlah item (maks 200).', true);
      else if (r.error === 'network') say('Gagal menyimpan: tidak bisa terhubung. Draf masih ada, coba lagi.', true);
    });
  });
  $('discard').addEventListener('click', function () { loadWheel(); });

  $('export').addEventListener('click', function () {
    if (!draft) return;
    var blob = new Blob([JSON.stringify({ title: draft.title, removeWinner: draft.removeWinner, items: draft.items }, null, 2)], { type: 'application/json' });
    var a = el('a', { href: URL.createObjectURL(blob), download: 'spincxm-roda-' + new Date().toISOString().slice(0, 10) + '.json' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  $('file').addEventListener('change', function () {
    var f = $('file').files[0];
    if (!f) return;
    var r = new FileReader();
    r.onload = function () { $('importText').value = String(r.result); };
    r.readAsText(f);
  });
  $('import').addEventListener('click', function () {
    $('importErr').textContent = '';
    if (!draft) return;
    var parsed;
    try { parsed = JSON.parse($('importText').value); }
    catch (e) { $('importErr').textContent = 'Impor ditolak: bukan JSON yang valid. Draf tidak diubah.'; return; }
    var v = Store.validate(parsed);
    if (!v.ok) { $('importErr').textContent = 'Impor ditolak: ' + v.error + ' Draf tidak diubah.'; return; }
    ask('Impor akan MENGGANTI draf saat ini dengan ' + v.data.items.length + ' item dari berkas. Lanjutkan?').then(function (ok) {
      if (!ok) return;
      draft.title = v.data.title; draft.removeWinner = v.data.removeWinner; draft.items = v.data.items;
      $('importText').value = ''; setDirty(true); renderWheel(); say('Impor masuk draf. Tekan Simpan untuk menerapkan.');
    });
  });

  // ---- mulai: pakai password sesi bila masih diterima server ----
  if (pw) {
    Api.admin.login(pw).then(function (r) {
      if (r && r.ok) show(true); else logout(r && r.error === 'locked' ? lockedMsg : '');
    }, function () { show(false); $('loginErr').textContent = 'Tidak bisa terhubung ke server.'; });
  } else show(false);
})();

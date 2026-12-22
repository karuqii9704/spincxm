(function () {
  // SHA-256 of the admin password. Client-side gate only: it keeps casual
  // visitors out of the UI, it is not real security (data lives in this browser).
  var PASS_HASH = '316c387a28f8704b23210b5ee7d1e6cf02afec902cb0e335cb7c6bc351c26233';
  var AUTH = 'spincxm:auth';
  var $ = function (id) { return document.getElementById(id); };

  function sha256(text) {
    if (!window.crypto || !crypto.subtle) return Promise.reject(new Error('no-subtle'));
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }

  function show(authed) {
    $('gate').hidden = authed;
    $('panel').hidden = !authed;
    if (authed) render();
  }

  $('login').addEventListener('submit', function (e) {
    e.preventDefault();
    $('loginErr').textContent = '';
    sha256($('pw').value).then(function (h) {
      $('pw').value = '';
      if (h === PASS_HASH) { sessionStorage.setItem(AUTH, '1'); show(true); }
      else $('loginErr').textContent = 'Password salah.';
    }, function () {
      $('loginErr').textContent = 'Browser ini tidak mendukung verifikasi password (butuh HTTPS atau localhost).';
    });
  });
  $('logout').addEventListener('click', function () { sessionStorage.removeItem(AUTH); show(false); });

  var statusTimer;
  function say(msg) {
    $('status').textContent = msg;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () { $('status').textContent = ''; }, 3000);
  }

  // Read-modify-write against fresh storage so history from the spin page is never overwritten.
  function update(fn, rerender) {
    var d = Store.load();
    fn(d);
    if (Store.save(d)) say('Tersimpan.'); else say('Gagal menyimpan: penyimpanan browser penuh atau diblokir.');
    if (rerender !== false) render();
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

  function el(tag, props, text) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) { n[k] = props[k]; });
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function render() {
    var d = Store.load();
    if (document.activeElement !== $('titleIn')) $('titleIn').value = d.title;
    $('removeWinner').checked = d.removeWinner;
    var on = d.items.filter(function (i) { return i.enabled; }).length;
    $('count').textContent = '(' + d.items.length + ' item, ' + on + ' aktif)';
    $('warn').textContent = on > 40 ? 'Lebih dari 40 item aktif: teks di roda jadi sulit terbaca.' : '';

    var ul = $('items');
    ul.textContent = '';
    d.items.forEach(function (it, idx) {
      var li = el('li');
      if (!it.enabled) li.className = 'off';
      var color = el('input', { type: 'color', value: it.color, title: 'Warna' });
      color.setAttribute('aria-label', 'Warna ' + it.label);
      color.addEventListener('change', function () {
        update(function (x) { var t = find(x, it.id); if (t) t.color = color.value; }, false);
      });
      var label = el('input', { type: 'text', value: it.label, maxLength: 100 });
      label.setAttribute('aria-label', 'Label item ' + (idx + 1));
      label.addEventListener('change', function () {
        var v = label.value.trim();
        if (!v) { label.value = it.label; return; }
        update(function (x) { var t = find(x, it.id); if (t) t.label = v; }, false);
      });
      var en = el('input', { type: 'checkbox', checked: it.enabled, title: 'Aktif' });
      en.setAttribute('aria-label', 'Aktif: ' + it.label);
      en.addEventListener('change', function () {
        update(function (x) { var t = find(x, it.id); if (t) t.enabled = en.checked; });
      });
      var up = el('button', { type: 'button', disabled: idx === 0, title: 'Naik' }, '↑');
      up.setAttribute('aria-label', 'Naikkan ' + it.label);
      up.addEventListener('click', function () { move(it.id, -1); });
      var down = el('button', { type: 'button', disabled: idx === d.items.length - 1, title: 'Turun' }, '↓');
      down.setAttribute('aria-label', 'Turunkan ' + it.label);
      down.addEventListener('click', function () { move(it.id, 1); });
      var del = el('button', { type: 'button', className: 'danger', title: 'Hapus' }, 'Hapus');
      del.setAttribute('aria-label', 'Hapus ' + it.label);
      del.addEventListener('click', function () {
        update(function (x) { x.items = x.items.filter(function (t) { return t.id !== it.id; }); });
      });
      [color, label, en, up, down, del].forEach(function (n) { li.appendChild(n); });
      ul.appendChild(li);
    });

    $('hcount').textContent = '(' + d.history.length + ')';
    var ol = $('history');
    ol.textContent = '';
    d.history.slice(0, 100).forEach(function (h) {
      ol.appendChild(el('li', null, new Date(h.at).toLocaleString('id-ID') + ' — ' + h.label));
    });
  }

  function find(d, id) {
    for (var i = 0; i < d.items.length; i++) if (d.items[i].id === id) return d.items[i];
    return null;
  }
  function move(id, dir) {
    update(function (x) {
      var i = x.items.findIndex(function (t) { return t.id === id; });
      var j = i + dir;
      if (i < 0 || j < 0 || j >= x.items.length) return;
      var t = x.items[i]; x.items[i] = x.items[j]; x.items[j] = t;
    });
  }
  function addLabels(labels) {
    update(function (x) {
      labels.forEach(function (l) {
        if (x.items.length >= Store.MAX_ITEMS) return;
        x.items.push({ id: Store.newId(), label: l.slice(0, 100), color: Store.PALETTE[x.items.length % Store.PALETTE.length], enabled: true });
      });
    });
  }

  $('titleIn').addEventListener('change', function () {
    var v = $('titleIn').value.trim();
    update(function (x) { x.title = v || 'Spin Nataru'; });
  });
  $('removeWinner').addEventListener('change', function () {
    var v = $('removeWinner').checked;
    update(function (x) { x.removeWinner = v; });
  });
  $('enableAll').addEventListener('click', function () {
    update(function (x) { x.items.forEach(function (t) { t.enabled = true; }); });
  });
  $('addForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = $('newLabel').value.trim();
    if (!v) return;
    $('newLabel').value = '';
    addLabels([v]);
  });
  $('bulkAdd').addEventListener('click', function () {
    var lines = $('bulk').value.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!lines.length) return;
    $('bulk').value = '';
    addLabels(lines);
  });
  $('clearItems').addEventListener('click', function () {
    ask('Hapus SEMUA item? Tindakan ini tidak bisa dibatalkan.').then(function (ok) {
      if (ok) update(function (x) { x.items = []; });
    });
  });
  $('clearHistory').addEventListener('click', function () {
    ask('Hapus seluruh riwayat hasil?').then(function (ok) {
      if (ok) update(function (x) { x.history = []; });
    });
  });

  $('export').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify(Store.load(), null, 2)], { type: 'application/json' });
    var a = el('a', { href: URL.createObjectURL(blob), download: 'spincxm-' + new Date().toISOString().slice(0, 10) + '.json' });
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
    var parsed;
    try { parsed = JSON.parse($('importText').value); }
    catch (e) { $('importErr').textContent = 'Impor ditolak: bukan JSON yang valid. Data lama tidak diubah.'; return; }
    var v = Store.validate(parsed);
    if (!v.ok) { $('importErr').textContent = 'Impor ditolak: ' + v.error + ' Data lama tidak diubah.'; return; }
    ask('Impor akan MENIMPA semua data saat ini (' + v.data.items.length + ' item dari berkas). Lanjutkan?').then(function (ok) {
      if (!ok) return;
      if (Store.save(v.data)) { $('importText').value = ''; say('Impor berhasil.'); render(); }
      else $('importErr').textContent = 'Gagal menyimpan: penyimpanan browser penuh.';
    });
  });

  window.addEventListener('storage', function (e) {
    if (!$('panel').hidden && (e.key === null || e.key === Store.KEY)) render();
  });

  show(sessionStorage.getItem(AUTH) === '1');
})();

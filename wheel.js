(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SpinWheel = api;
  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('wheel')) {
    api.initPage();
  }
})(typeof self !== 'undefined' ? self : this, function (root) {
  var TAU = Math.PI * 2;
  var TIER_NAMES = ['', '', 'Langka', 'Sangat Langka', 'Super Langka'];

  function mod(x, m) { return ((x % m) + m) % m; }

  function u32() {
    var c = (root.crypto || globalThis.crypto);
    return c.getRandomValues(new Uint32Array(1))[0];
  }

  // Uniform integer in [0, n) via rejection sampling (no modulo bias).
  function randomInt(n, getU32) {
    getU32 = getU32 || u32;
    var limit = Math.floor(0x100000000 / n) * n;
    var x;
    do { x = getU32(); } while (x >= limit);
    return x % n;
  }

  // Wheel at rotation R (radians, clockwise). Segment i spans [i*a, (i+1)*a)
  // clockwise from the top at R = 0. The pointer is at the top.
  function segmentAt(rotation, n) {
    var a = TAU / n;
    var idx = Math.floor(mod(-rotation, TAU) / a);
    return Math.min(idx, n - 1);
  }

  // Rotation >= current + spins full turns that leaves `winner` under the pointer.
  function landingRotation(current, winner, n, spins, offsetFrac) {
    var a = TAU / n;
    var desired = mod(-(winner + offsetFrac) * a, TAU);
    var delta = mod(desired - mod(current, TAU), TAU) + spins * TAU;
    return current + delta;
  }

  // Rarity tier 0..4 per item. Items sharing a label are one prize; the fewer
  // sections a prize has, the higher its tier. Relative to the other counts on
  // the wheel: the most common count is tier 0, the rarest is tier 4 (when 5+
  // distinct counts exist). One distinct count (e.g. all unique) = no decoration.
  function tiersFor(items) {
    var counts = {};
    items.forEach(function (i) { counts[i.label] = (counts[i.label] || 0) + 1; });
    var distinct = Object.keys(counts).map(function (k) { return counts[k]; })
      .filter(function (v, i, a) { return a.indexOf(v) === i; })
      .sort(function (x, y) { return y - x; });
    var d = distinct.length;
    return items.map(function (i) {
      var idx = distinct.indexOf(counts[i.label]);
      if (d <= 1) return 0;
      return d <= 5 ? idx : Math.round(idx * 4 / (d - 1));
    });
  }

  function lum(hex) {
    var r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  function fit(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t.trim() + '…';
  }

  function hash(i, k) {
    var x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  function star(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.quadraticCurveTo(x, y, x + s, y);
    ctx.quadraticCurveTo(x, y, x, y + s);
    ctx.quadraticCurveTo(x, y, x - s, y);
    ctx.quadraticCurveTo(x, y, x, y - s);
    ctx.fill();
  }

  // opts: { tiers: number[], t: seconds (twinkle clock), logo: HTMLImageElement|null, still: boolean }
  function draw(canvas, items, rotation, opts) {
    opts = opts || {};
    var css = canvas.clientWidth || 600;
    var dpr = (root.devicePixelRatio || 1);
    var px = Math.round(css * dpr);
    if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(px / css, 0, 0, px / css, 0, 0);
    ctx.clearRect(0, 0, css, css);
    var cx = css / 2, R = css / 2 - 3, rim = css * 0.04, r = R - rim;
    var n = items.length;
    var tiers = opts.tiers || items.map(function () { return 0; });
    var t = opts.t || 0;

    var g = ctx.createLinearGradient(0, 0, css, css);
    g.addColorStop(0, '#f6d77a'); g.addColorStop(0.5, '#c8921f'); g.addColorStop(1, '#f6d77a');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cx, R, 0, TAU); ctx.fill();

    if (n === 0) {
      ctx.fillStyle = '#12362d';
      ctx.beginPath(); ctx.arc(cx, cx, r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#f6e9c8';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '600 ' + Math.round(css * 0.05) + 'px Georgia, serif';
      ctx.fillText('Belum ada item', cx, cx + css * 0.2);
    } else {
      var a = TAU / n;
      var fs = Math.max(8, Math.min(css * 0.042, a * r * 0.3));
      var i, s, tier;
      // pass 1: fills, shine, labels
      for (i = 0; i < n; i++) {
        s = -Math.PI / 2 + rotation + i * a; tier = tiers[i];
        ctx.fillStyle = items[i].color;
        ctx.beginPath(); ctx.moveTo(cx, cx); ctx.arc(cx, cx, r, s, s + a); ctx.closePath(); ctx.fill();
        if (tier >= 3) {
          var rg = ctx.createRadialGradient(cx, cx, r * 0.35, cx, cx, r);
          rg.addColorStop(0, 'rgba(255,240,170,0)');
          rg.addColorStop(1, 'rgba(255,236,150,' + (tier === 4 ? 0.55 : 0.38) + ')');
          ctx.fillStyle = rg;
          ctx.beginPath(); ctx.moveTo(cx, cx); ctx.arc(cx, cx, r, s, s + a); ctx.closePath(); ctx.fill();
        }
        if (n > 1) {
          ctx.strokeStyle = 'rgba(255,246,224,.55)'; ctx.lineWidth = n > 20 ? 0.8 : 1.6;
          ctx.beginPath(); ctx.moveTo(cx, cx); ctx.arc(cx, cx, r, s, s + a); ctx.closePath(); ctx.stroke();
        }
        ctx.save();
        ctx.translate(cx, cx); ctx.rotate(s + a / 2);
        ctx.font = '700 ' + fs.toFixed(1) + 'px "Segoe UI", system-ui, sans-serif';
        ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
        if (tier >= 3) { ctx.shadowColor = tier === 4 ? 'rgba(255,224,120,.95)' : 'rgba(255,224,120,.6)'; ctx.shadowBlur = tier === 4 ? 6 : 3; }
        ctx.fillStyle = lum(items[i].color) > 0.6 ? '#1b1b1b' : '#fff8e6';
        ctx.fillText(fit(ctx, items[i].label, r * 0.54), r * 0.9, 0);
        ctx.restore();
      }
      // pass 2: rarity ornaments (drawn after fills so neighbours never cover them)
      for (i = 0; i < n; i++) {
        tier = tiers[i];
        if (tier < 1) continue;
        s = -Math.PI / 2 + rotation + i * a;
        var mid = s + a / 2;
        // gold hairline along the outer edge
        ctx.strokeStyle = tier >= 4 ? '#fff2b0' : 'rgba(255,226,140,.85)';
        ctx.lineWidth = tier >= 3 ? 2.2 : 1.3;
        ctx.beginPath(); ctx.arc(cx, cx, r * 0.975, s + a * 0.04, s + a * 0.96); ctx.stroke();
        var ss = Math.max(2, Math.min(css * (0.012 + 0.006 * tier), a * r * 0.4));
        ctx.fillStyle = '#fff2b8';
        if (tier >= 2) { // gem dot / stars along the rim
          var sx = cx + Math.cos(mid) * r * 0.935, sy = cx + Math.sin(mid) * r * 0.935;
          if (tier === 2) { ctx.beginPath(); ctx.arc(sx, sy, ss * 0.55, 0, TAU); ctx.fill(); }
          else star(ctx, sx, sy, ss * 1.3);
        }
        if (tier >= 4) { // legendary: gold border on the whole slice
          ctx.strokeStyle = '#ffe58a'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(cx, cx); ctx.arc(cx, cx, r - 1.5, s, s + a); ctx.closePath(); ctx.stroke();
        }
        if (tier >= 3) { // twinkling sparkles
          var cnt = tier === 4 ? 5 : 3;
          for (var k = 0; k < cnt; k++) {
            var side = k % 2 ? 0.78 : 0.08; // keep sparkles off the label line
            var ang = s + a * (side + 0.14 * hash(i, k));
            var rad = r * (0.5 + 0.42 * hash(k, i + 3));
            var al = opts.still ? 0.85 : 0.35 + 0.65 * Math.abs(Math.sin(t * 2.6 + hash(i, k + 9) * 9));
            ctx.globalAlpha = al;
            ctx.fillStyle = '#ffffff';
            star(ctx, cx + Math.cos(ang) * rad, cx + Math.sin(ang) * rad, Math.max(1.5, ss * (0.4 + 0.5 * hash(k, i))));
          }
          ctx.globalAlpha = 1;
        }
      }
    }
    // bulbs on the rim
    ctx.fillStyle = '#fff6d6';
    for (var b = 0; b < 28; b++) {
      var ba = (b / 28) * TAU;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ba) * (R - rim / 2), cx + Math.sin(ba) * (R - rim / 2), rim * 0.2, 0, TAU);
      ctx.fill();
    }
    // hub with logo
    var hr = css * 0.15;
    ctx.fillStyle = '#c8921f'; ctx.beginPath(); ctx.arc(cx, cx, hr + css * 0.012, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx, cx, hr, 0, TAU); ctx.fill();
    var logo = opts.logo;
    if (logo && logo.complete && logo.naturalWidth) {
      var lw = hr * 1.75, lh = lw * logo.naturalHeight / logo.naturalWidth;
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cx, hr, 0, TAU); ctx.clip();
      ctx.drawImage(logo, cx - lw / 2, cx - lh / 2, lw, lh);
      ctx.restore();
    }
  }

  function initPage() {
    var $ = function (id) { return document.getElementById(id); };
    var canvas = $('wheel'), btn = $('spin'), dlg = $('result'), nameDlg = $('nameDlg');
    var data = null, active = [], tiers = [];
    var rotation = 0, spinning = false, waiting = false, anim = null, hasSpun = false, current = null;
    var reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var logo = new Image();
    logo.onload = function () { if (!anim) render(performance.now()); };
    logo.src = 'assets/logo.png';

    function render(ts) {
      draw(canvas, active, rotation, { tiers: tiers, t: ts / 1000, logo: logo, still: reduce });
    }
    function notice(msg) { $('notice').textContent = msg || ''; }

    function applyWheel(w) {
      data = w;
      active = w.items.filter(function (i) { return i.enabled; });
      tiers = tiersFor(active);
      $('title').textContent = w.title;
      document.title = w.title;
      var none = active.length === 0;
      btn.disabled = none || spinning;
      $('empty').hidden = !none;
      rotation = mod(rotation, TAU);
      render(performance.now());
    }

    // Isi roda dari server: saat dibuka, saat tab aktif lagi, dan tiap 30 dtk. Tidak saat putaran / hasil.
    var loading = false;
    function loadWheel() {
      if (spinning || loading || dlg.open) return;
      loading = true;
      Api.getWheel().then(function (w) {
        loading = false;
        if (spinning || dlg.open) return;
        notice('');
        if (!data || w.version !== data.version) applyWheel(w);
      }, function () {
        loading = false;
        if (!data) { btn.disabled = true; notice('Gagal memuat isi roda. Mencoba lagi…'); }
      });
    }

    // single render loop: spin animation + twinkle (idle throttled to ~30 fps)
    var last = 0, prevTs = 0;
    var IDLE_SPEED = 0.1; // rad/s, very slow, only before the first spin
    var WAIT_SPEED = 9;   // rad/s, while the server picks the winner
    function frame(ts) {
      root.requestAnimationFrame(frame);
      var dt = prevTs ? Math.min(0.1, (ts - prevTs) / 1000) : 0; prevTs = ts;
      if (!anim && !spinning && !hasSpun && !reduce) rotation += IDLE_SPEED * dt;
      if (waiting && !reduce) { rotation += WAIT_SPEED * dt; render(ts); last = ts; return; }
      if (anim) {
        var p = Math.min(1, (ts - anim.t0) / anim.dur);
        rotation = anim.from + (anim.to - anim.from) * (1 - Math.pow(1 - p, 4));
        render(ts); last = ts;
        if (p >= 1) { rotation = anim.to; var a = anim; anim = null; finish(a.res, a.name, a.idx); }
      } else if (!reduce && ts - last > 33) {
        last = ts;
        render(ts);
      }
    }
    root.requestAnimationFrame(frame);

    function openName(msg) {
      if (spinning || !data || active.length === 0) return;
      $('nameErr').textContent = msg || '';
      if (nameDlg.showModal) nameDlg.showModal(); else nameDlg.setAttribute('open', '');
      $('nameIn').focus();
    }

    // Kegagalan sebelum atau saat memilih pemenang: roda tidak berputar, nama tetap di kolom.
    function fail(code) {
      spinning = false; waiting = false; notice('');
      var msg = {
        name: 'Nama wajib diisi.',
        rate: 'Terlalu banyak putaran dalam waktu singkat. Tunggu sebentar lalu coba lagi.',
        empty: 'Belum ada item aktif di roda.',
        locked: 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.'
      }[code] || 'Gagal terhubung ke server. Roda tidak diputar. Periksa koneksi lalu coba lagi.';
      refreshButton();
      if (code === 'empty') loadWheel();
      openName(msg);
    }
    function refreshButton() { btn.disabled = spinning || !data || active.length === 0; }

    function begin(name) {
      spinning = true; waiting = true; btn.disabled = true;
      notice('Menyiapkan putaran…');
      Api.getLocation().then(function (loc) { return Api.spin(name, loc); }).then(function (res) {
        if (!res || res.ok !== true) { fail(res && res.error); return; }
        waiting = false; notice('');
        if (!res.wheel || !Array.isArray(res.wheel.items)) { if (!hasSpun) { hasSpun = true; document.body.classList.add('spun'); } finish(res, name, -1); return; }
        applyWheel(res.wheel);          // isi roda saat pemenang dipilih
        spinning = true; btn.disabled = true;
        var idx = -1;
        active.forEach(function (it, i) { if (it.id === res.winnerId) idx = i; });
        if (!hasSpun) { hasSpun = true; document.body.classList.add('spun'); }
        if (idx < 0) { finish(res, name, -1); return; }
        var n = active.length;
        var spins = reduce ? 0 : 5 + randomInt(3);
        var off = 0.1 + 0.8 * (randomInt(1000) / 1000);
        anim = {
          from: rotation, to: landingRotation(rotation, idx, n, spins, off),
          dur: reduce ? 500 : 5500, t0: performance.now(), res: res, name: name, idx: idx
        };
      }, function () { fail('network'); });
    }

    function confetti(tier) {
      var box = $('confetti');
      box.textContent = '';
      var counts = [0, 6, 16, 40, 90];
      if (reduce || !counts[tier]) return;
      var cols = ['#f2c14e', '#b3122b', '#0b6e4f', '#fff6e0', '#1d4f91'];
      for (var i = 0; i < counts[tier]; i++) {
        var c = document.createElement('i');
        c.style.left = Math.random() * 100 + 'vw';
        c.style.background = cols[randomInt(cols.length)];
        c.style.width = 6 + Math.random() * 7 + 'px';
        c.style.height = 10 + Math.random() * 10 + 'px';
        c.style.animationDuration = 2.4 + Math.random() * 2.4 + 's';
        c.style.animationDelay = Math.random() * 0.9 + 's';
        box.appendChild(c);
      }
    }

    function finish(res, name, idx) {
      var tier = (idx >= 0 && tiers[idx]) || 0;
      dlg.dataset.tier = String(tier);
      $('kicker').textContent = tier >= 2 ? TIER_NAMES[tier] + ' ✦' : 'Pemenang';
      $('winner').textContent = res.prize;
      $('who').textContent = name;
      $('live').textContent = name + ' memenangkan ' + res.prize + (tier >= 2 ? ' (' + TIER_NAMES[tier] + ')' : '');
      confetti(tier);
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    }

    dlg.addEventListener('close', function () {
      $('confetti').textContent = '';
      $('nameIn').value = ''; // peserta berikutnya mulai dari kolom kosong
      spinning = false;
      refreshButton();
      loadWheel();
      if (!btn.disabled) btn.focus({ preventScroll: true });
    });
    $('close').addEventListener('click', function () { dlg.close(); });

    $('nameForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('nameIn').value.replace(/\s+/g, ' ').trim();
      if (!name) { $('nameErr').textContent = 'Nama wajib diisi.'; $('nameIn').focus(); return; }
      if (spinning) return;
      nameDlg.close();
      begin(name);
    });
    $('nameCancel').addEventListener('click', function () { nameDlg.close(); });

    function trySpin() { if (!spinning) openName(); }
    btn.addEventListener('click', trySpin);
    document.addEventListener('keydown', function (e) {
      if (document.querySelector('dialog[open]') || e.altKey || e.metaKey) return;
      if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); trySpin(); }
      else if (!e.ctrlKey && (e.key === ' ' || e.key === 'Enter') && e.target === document.body) { e.preventDefault(); trySpin(); }
    });
    $('stage').addEventListener('click', trySpin); // tap the wheel on a phone
    document.addEventListener('visibilitychange', function () { if (!document.hidden) loadWheel(); });
    setInterval(loadWheel, 30000);
    root.addEventListener('resize', function () { render(performance.now()); });

    root.__spinDebug = function () {
      return { rotation: rotation, labels: active.map(function (i) { return i.label; }), index: segmentAt(rotation, active.length), spinning: spinning, tiers: tiers, version: data && data.version };
    };
    btn.disabled = true;
    loadWheel();
    var retry = setInterval(function () { if (data) clearInterval(retry); else loadWheel(); }, 4000);
  }

  return {
    TAU: TAU, mod: mod, randomInt: randomInt, segmentAt: segmentAt, landingRotation: landingRotation,
    tiersFor: tiersFor, draw: draw, initPage: initPage
  };
});

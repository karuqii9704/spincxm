(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SpinWheel = api;
  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('wheel')) {
    api.initPage();
  }
})(typeof self !== 'undefined' ? self : this, function (root) {
  var TAU = Math.PI * 2;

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
  // offsetFrac in (0,1): where inside the segment the pointer lands.
  function landingRotation(current, winner, n, spins, offsetFrac) {
    var a = TAU / n;
    var desired = mod(-(winner + offsetFrac) * a, TAU);
    var delta = mod(desired - mod(current, TAU), TAU) + spins * TAU;
    return current + delta;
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

  function draw(canvas, items, rotation) {
    var css = canvas.clientWidth || 600;
    var dpr = (root.devicePixelRatio || 1);
    var px = Math.round(css * dpr);
    if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(px / css, 0, 0, px / css, 0, 0);
    ctx.clearRect(0, 0, css, css);
    var cx = css / 2, R = css / 2 - 3, rim = css * 0.04, r = R - rim;
    var n = items.length;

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
      ctx.fillText('Belum ada item', cx, cx + css * 0.16);
    } else {
      var a = TAU / n;
      var fs = Math.max(8, Math.min(css * 0.05, a * r * 0.75 * 0.5));
      ctx.font = '700 ' + fs.toFixed(1) + 'px "Segoe UI", system-ui, sans-serif';
      ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
      for (var i = 0; i < n; i++) {
        var s = -Math.PI / 2 + rotation + i * a;
        ctx.fillStyle = items[i].color;
        ctx.beginPath(); ctx.moveTo(cx, cx); ctx.arc(cx, cx, r, s, s + a); ctx.closePath(); ctx.fill();
        if (n > 1) {
          ctx.strokeStyle = 'rgba(255,246,224,.55)'; ctx.lineWidth = n > 20 ? 0.8 : 1.6; ctx.stroke();
        }
        ctx.save();
        ctx.translate(cx, cx); ctx.rotate(s + a / 2);
        ctx.fillStyle = lum(items[i].color) > 0.6 ? '#1b1b1b' : '#fff8e6';
        ctx.fillText(fit(ctx, items[i].label, r * 0.7), r * 0.93, 0);
        ctx.restore();
      }
    }
    // bulbs on the rim
    ctx.fillStyle = '#fff6d6';
    for (var k = 0; k < 28; k++) {
      var ang = (k / 28) * TAU;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * (R - rim / 2), cx + Math.sin(ang) * (R - rim / 2), rim * 0.2, 0, TAU);
      ctx.fill();
    }
    // hub
    ctx.fillStyle = '#c8921f'; ctx.beginPath(); ctx.arc(cx, cx, css * 0.06, 0, TAU); ctx.fill();
    ctx.fillStyle = '#12362d'; ctx.beginPath(); ctx.arc(cx, cx, css * 0.04, 0, TAU); ctx.fill();
  }

  function initPage() {
    var $ = function (id) { return document.getElementById(id); };
    var canvas = $('wheel'), btn = $('spin'), dlg = $('result');
    var data = Store.load();
    var active = [];
    var rotation = 0, spinning = false, stale = false, lastWinnerId = null;

    function refresh() {
      data = Store.load();
      active = data.items.filter(function (i) { return i.enabled; });
      $('title').textContent = data.title;
      document.title = data.title;
      var none = active.length === 0;
      btn.disabled = none;
      $('empty').hidden = !none;
      rotation = mod(rotation, TAU);
      draw(canvas, active, rotation);
    }

    var reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function spin() {
      if (spinning || active.length === 0) return;
      spinning = true; btn.disabled = true;
      var n = active.length;
      var winnerIdx = randomInt(n);
      var winner = active[winnerIdx];
      var spins = reduce ? 0 : 5 + randomInt(3);
      var off = 0.1 + 0.8 * (randomInt(1000) / 1000);
      var from = rotation;
      var to = landingRotation(from, winnerIdx, n, spins, off);
      var dur = reduce ? 500 : 5500;
      var t0 = null;
      function step(ts) {
        if (t0 === null) t0 = ts;
        var p = Math.min(1, (ts - t0) / dur);
        rotation = from + (to - from) * (1 - Math.pow(1 - p, 4));
        draw(canvas, active, rotation);
        if (p < 1) return requestAnimationFrame(step);
        rotation = to;
        finish(winner);
      }
      requestAnimationFrame(step);
    }

    function finish(winner) {
      var fresh = Store.load();
      fresh.history.unshift({ label: winner.label, at: Date.now() });
      fresh.history = fresh.history.slice(0, 500);
      Store.save(fresh);
      lastWinnerId = winner.id;
      $('winner').textContent = winner.label;
      $('live').textContent = 'Pemenang: ' + winner.label;
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    }

    dlg.addEventListener('close', function () {
      var fresh = Store.load();
      if (fresh.removeWinner && lastWinnerId) {
        fresh.items.forEach(function (i) { if (i.id === lastWinnerId) i.enabled = false; });
        Store.save(fresh);
      }
      lastWinnerId = null;
      spinning = false; stale = false;
      refresh();
      if (!btn.disabled) btn.focus();
    });
    $('close').addEventListener('click', function () { dlg.close(); });

    btn.addEventListener('click', spin);
    root.addEventListener('storage', function (e) {
      if (e.key !== null && e.key !== Store.KEY) return;
      if (spinning) stale = true; else refresh();
    });
    root.addEventListener('resize', function () { draw(canvas, active, rotation); });

    root.__spinDebug = function () {
      return { rotation: rotation, labels: active.map(function (i) { return i.label; }), index: segmentAt(rotation, active.length), spinning: spinning };
    };
    refresh();
  }

  return { TAU: TAU, mod: mod, randomInt: randomInt, segmentAt: segmentAt, landingRotation: landingRotation, draw: draw, initPage: initPage };
});

// Run: node test/wheel.test.js
const assert = require('assert');
const W = require('../wheel.js');
const S = require('../store.js');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

// Landing: every winner index, n = 1..40, varied start angles and offsets.
for (let n = 1; n <= 40; n++) {
  for (let w = 0; w < n; w++) {
    for (const start of [0, 0.3, 1, 3.14159, 6.2, 12.9, 100.123, -5.5]) {
      for (const off of [0.1, 0.5, 0.9, 0.33]) {
        const to = W.landingRotation(start, w, n, 5, off);
        ok(to >= start + 5 * W.TAU - 1e-9, 'spins at least 5 turns');
        ok(W.segmentAt(to, n) === w, `n=${n} w=${w} start=${start} off=${off}`);
      }
    }
  }
}

// Rotating with mid-animation values never yields an out-of-range index.
for (let i = 0; i < 2000; i++) {
  const n = 1 + (i % 40);
  const idx = W.segmentAt(i * 0.37 - 300, n);
  ok(idx >= 0 && idx < n, 'index in range');
}

// randomInt: in range, rejects biased tail, roughly uniform.
let calls = 0;
const seq = [0xffffffff, 0xfffffffe, 7];
ok(W.randomInt(10, () => seq[calls++]) === 7 && calls === 3, 'rejection sampling skips biased tail');
for (const n of [1, 2, 3, 7, 40]) {
  const counts = new Array(n).fill(0);
  const N = 20000 * n;
  for (let i = 0; i < N; i++) counts[W.randomInt(n)]++;
  for (const c of counts) ok(Math.abs(c / (N / n) - 1) < 0.08, `uniform n=${n}`);
}

// Store validation.
ok(!S.validate(null).ok && !S.validate({}).ok && !S.validate({ items: [{ label: 5 }] }).ok, 'rejects bad shapes');
ok(!S.validate({ items: [{ label: '  ' }] }).ok, 'rejects blank labels');
const v = S.validate({ items: [{ label: ' A ', color: 'nope' }, { label: 'B', id: 'x' }, { label: 'C', id: 'x' }] });
ok(v.ok && v.data.items[0].label === 'A' && /^#[0-9a-f]{6}$/.test(v.data.items[0].color), 'normalizes');
ok(new Set(v.data.items.map(i => i.id)).size === 3, 'unique ids');
const cnt = {};
S.sample().items.forEach(i => { cnt[i.label] = (cnt[i.label] || 0) + 1; });
ok(JSON.stringify(cnt) === JSON.stringify({ Refreshment: 8, Goodiebag: 6, Payung: 5, Kipas: 3, Tumblr: 2 }) || (cnt.Tumblr === 2 && cnt.Kipas === 3 && cnt.Payung === 5 && cnt.Goodiebag === 6 && cnt.Refreshment === 8), 'default prize counts');
const sl = S.sample().items.map(i => i.label);
ok(sl.length === 24 && sl.every((l, i) => l !== sl[(i + 1) % 24]), 'no equal neighbours');

// Rarity tiers: fewer sections of a prize = higher tier.
const L = (label, n) => Array.from({ length: n }, () => ({ label }));
const T = W.tiersFor([...L('Tumblr', 2), ...L('Kipas', 3), ...L('Payung', 5), ...L('Goodiebag', 6), ...L('Refreshment', 8)]);
const tierOfLabel = {}; [...L('Tumblr', 2), ...L('Kipas', 3), ...L('Payung', 5), ...L('Goodiebag', 6), ...L('Refreshment', 8)].forEach((x, i) => { tierOfLabel[x.label] = T[i]; });
ok(JSON.stringify(tierOfLabel) === JSON.stringify({ Tumblr: 4, Kipas: 3, Payung: 2, Goodiebag: 1, Refreshment: 0 }), 'tiers by rarity');
ok(W.tiersFor([{ label: 'a' }, { label: 'b' }]).every(x => x === 0), 'all equal = no decoration');
ok(W.tiersFor([]).length === 0, 'empty ok');
const many = []; for (let c = 1; c <= 9; c++) many.push(...L('p' + c, c));
const mt = W.tiersFor(many); ok(Math.max(...mt) === 4 && Math.min(...mt) === 0, 'compresses to 0..4');

console.log(`OK: ${checks} checks passed`);

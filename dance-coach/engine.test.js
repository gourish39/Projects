// Run with: node --test
const test = require('node:test'), assert = require('node:assert'), E = require('./engine.js');
// A standing figure at x, arms at angle deg from straight down (same direction for both arms).
const body = (x, deg) => {
  const a = deg * Math.PI / 180, dx = Math.sin(a) * .06, dy = Math.cos(a) * .06;
  return [x, .2, x + .04, .3, x - .04, .3, x + .04 + dx, .3 + dy, x - .04 + dx, .3 + dy, x + .04 + 2 * dx, .3 + 2 * dy, x - .04 + 2 * dx, .3 + 2 * dy,
    x + .03, .5, x - .03, .5, x + .03, .65, x - .03, .65, x + .03, .8, x - .03, .8];
};
const clip = (fa, fb, n = 40) => ({ fps: 10, t0: 0, aspect: 1, A: Array.from({ length: n }, (_, i) => fa(i)), B: Array.from({ length: n }, (_, i) => fb(i)) });
const wave = i => 90 + 80 * Math.sin(i / 4);
test('identical moves score 100', () => assert.equal(E.section(E.prepare(clip(i => body(.3, wave(i)), i => body(.7, wave(i)))), 0, 4).score, 100));
test('mirrored moves score 100 only when facing', () => {
  const T = E.prepare(clip(() => body(.3, 60), () => body(.7, -60)));
  assert.equal(E.section(T, 0, 4, true).score, 100); assert.ok(E.section(T, 0, 4, false).score < 40);
});
test('the late dancer is named', () => {
  const r = E.section(E.prepare(clip(i => body(.3, wave(i)), i => body(.7, wave(i - 3)))), 0, 4);
  assert.equal(r.lag, .3); assert.match(E.advice(r, { A: 'Ann', B: 'Bo' })[0].text, /^Bo looks about 0.3 s behind Ann/);
});
test('solo advice speaks to the one dancing', () => {
  const r = E.section(E.prepare(clip(i => body(.3, wave(i)), i => body(.7, wave(i - 3)))), 0, 4);
  assert.match(E.soloAdvice(r, 'B', 'Ann')[0].text, /^You are about 0.3 s late/); assert.match(E.soloAdvice(r, 'A', 'Bo')[0].text, /^You are about 0.3 s early/);
});
test('upside-down and missing detections count as lost', () => {
  const flip = body(.7, 60).map((v, i) => i % 2 ? 1 - v : v);
  const r = E.section(E.prepare(clip(() => body(.3, 60), i => i < 12 ? flip : body(.7, 60))), 0, 4);
  assert.equal(r.score, 100); assert.ok(Math.abs(r.B.out - .3) < .01);
});
test('nobody in shot gives no score', () => assert.equal(E.section(E.prepare(clip(() => body(.3, 0), () => null)), 0, 4).score, null));
test('music lines up; noise does not', () => {
  let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647 - .5;
  const x = new Float32Array(22050 * 40); for (let b = 0; b < 200; b++) { const at = Math.floor((rnd() + .5) * (x.length - 3000)); for (let i = 0; i < 3000; i++) x[at + i] += rnd() * Math.exp(-i / 500); }
  const ref = E.envelope(x, 22050), cut = E.align(ref, E.envelope(x.slice(22050 * 5), 22050), 8, 35);
  assert.ok(cut.sure && Math.abs(cut.offset + 5) < .05);
  assert.equal(E.align(ref, E.envelope(x.map(() => rnd()), 22050), 8, 35).sure, false);
});

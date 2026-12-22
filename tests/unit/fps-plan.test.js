import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFps, framesBetween, motionSize, isCut } from '../../assets/lib/fps-plan.js';

test('planFps offers only higher rates and stays on exact multiples', () => {
  assert.deepEqual(planFps(30), { ok: true, options: [60, 90, 120], target: 60, fps: 60 });
  assert.ok(Math.abs(planFps(30000 / 1001).fps - 60000 / 1001) < 1e-9, '29.97 becomes 59.94, so source frames are kept');
  assert.equal(planFps(30, 90).fps, 90);
  assert.equal(planFps(24).fps, 60);
  assert.deepEqual(planFps(60).options, [90, 120]);
  assert.equal(planFps(30, 45).target, 60);
  for (const bad of [120, 240, 0, NaN]) assert.equal(planFps(bad).ok, false);
});

/** Walks a whole clip the way the video pipeline does. */
function walk(src, dst, n, jitter = 0) {
  const t = Array.from({ length: n }, (_, i) => Math.round((i / src + (i % 2) * jitter) * 1000) / 1000), ks = [0];
  let mid = 0;
  for (let i = 1; i < n; i++) for (const { k, u } of framesBetween(t[i - 1], t[i], dst)) { ks.push(k); assert.ok(u > 0 && u <= 1); if (u < 1) mid++; }
  return { ks, mid };
}
test('framesBetween never skips or repeats an output frame', () => {
  for (const [s, d] of [[30, 60], [30, 90], [30, 120], [24, 60], [25, 60], [25, 120], [60, 90], [15, 60], [12, 90], [23.976, 60]]) for (const j of [0, 0.004]) {
    const { ks } = walk(s, d, 400, j);
    ks.forEach((k, i) => assert.equal(k, i, `${s}->${d} jitter ${j}: frame ${i} is ${k}`));
    assert.ok(Math.abs(ks.length - (399 / s) * d) <= 2 + d * j);
  }
});
test('30 to 60 draws one new frame per gap, 30 to 90 two (even with rounded millisecond times)', () => {
  assert.equal(walk(30, 60, 100).mid, 99); assert.equal(walk(30, 90, 100).mid, 198);
});
test('motionSize keeps multiples of 64 and the shape', () => {
  assert.deepEqual(motionSize(1920, 1080), { w: 448, h: 256 }); assert.deepEqual(motionSize(1080, 1920), { w: 256, h: 448 });
  for (const [w, h] of [[640, 480], [3840, 2160], [100, 2000], [720, 720]]) { const m = motionSize(w, h); assert.equal(m.w % 64 + m.h % 64, 0); assert.ok(m.w >= 128 && m.h >= 128); }
});
test('isCut: movement that the motion explains is not a cut; unrelated pictures are', () => {
  const w = 64, h = 64, n = w * h, pic = (f) => { const d = new Float32Array(3 * n); for (let c = 0; c < 3; c++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[c * n + y * w + x] = f(x, y); return d; };
  const wave = (dx) => (x) => 0.5 + 0.5 * Math.sin((x - dx) / 4), motion = new Float32Array(5 * n); motion.fill(-4, 0, n); motion.fill(4, 2 * n, 3 * n);
  assert.equal(isCut(pic(wave(0)), pic(wave(8)), motion, w, h), false);
  assert.equal(isCut(pic(wave(0)), pic((x, y) => (y % 9 < 4 ? 1 : 0)), motion, w, h), true);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookSize, markMask, exactMarks, fillMarks } from '../../assets/lib/scratches.js';

test('the finder sees whole steps of 16, never more than the photo has, long photos stay small', () => {
  assert.deepEqual(lookSize(1200, 900), { w: 512, h: 384 }); assert.deepEqual(lookSize(320, 240), { w: 320, h: 240 }); assert.deepEqual(lookSize(6000, 600), { w: 768, h: 80 }); assert.deepEqual(lookSize(5, 5), { w: 16, h: 16 });
});
test('a line in the small map covers the same line in the big photo and a little around it', () => {
  const p = new Float32Array(100); for (let y = 0; y < 10; y++) p[y * 10 + 5] = 1;
  const m = markMask(p, 10, 10, 40, 40); assert.equal(m[20 * 40 + 22], 1); assert.equal(m[20 * 40 + 5], 0); assert.equal(m[20 * 40 + 38], 0);
});
test('marks are painted over with what is around them; the rest is untouched', () => {
  const w = 40, h = 30, a = new Uint8ClampedArray(w * h * 4), mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { a.set([(i % w) * 4, 90, 60, 255], i * 4); if (Math.abs((i % w) - 20) < 6) { a.set([255, 255, 255, 255], i * 4); mask[i] = 1; } }
  assert.equal(fillMarks(a, w, h, mask), 11 * h);
  for (let i = 0; i < w * h; i++) { assert.equal(a[i * 4 + 1], 90); assert.ok(Math.abs(a[i * 4] - (i % w) * 4) < 26, `${i % w}: ${a[i * 4]}`); }
});
test('nothing marked, everything marked: no change and no endless loop', () => {
  const a = new Uint8ClampedArray(64).fill(7); assert.equal(fillMarks(a, 4, 4, new Uint8Array(16)), 0); assert.equal(fillMarks(a, 4, 4, new Uint8Array(16).fill(1)), 0); assert.ok(a.every((v) => v === 7));
});
test('a thin line is a scratch only where the finder saw one; the whole line goes even when only half of it was seen', () => {
  const w = 60, h = 60, a = new Uint8ClampedArray(w * h * 4).fill(90), seen = new Uint8Array(w * h);
  for (let y = 5; y < 55; y++) for (const x of [15, 45]) a.set([230, 230, 230, 255], (y * w + x) * 4);
  for (let y = 5; y < 30; y++) for (let x = 13; x < 18; x++) seen[y * w + x] = 1;
  const m = exactMarks(a, w, h, seen); assert.equal(m[50 * w + 15], 1); assert.equal(m[20 * w + 45], 0); assert.equal(m[20 * w + 30], 0); assert.equal(m[10 * w + 13], 0);
  assert.equal(exactMarks(a, w, h, seen, { keep: true })[10 * w + 13], 1); assert.ok(exactMarks(a, w, h, new Uint8Array(w * h)).every((v) => v === 0));
});
test('dark dust on a smooth wall goes, a dot with things around it stays', () => {
  const w = 80, h = 60, a = new Uint8ClampedArray(w * h * 4).fill(150), dot = (cx, cy) => { for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (x * x + y * y <= 5) a.set([20, 20, 20, 255], ((cy + y) * w + cx + x) * 4); };
  for (let y = 0; y < h; y++) for (let x = 45; x < w; x++) if ((x + y) % 14 < 7) a.set([190, 190, 190, 255], (y * w + x) * 4);
  dot(20, 30); dot(62, 30); const m = exactMarks(a, w, h, new Uint8Array(w * h)); assert.equal(m[30 * w + 20], 1); assert.equal(m[30 * w + 62], 0);
});

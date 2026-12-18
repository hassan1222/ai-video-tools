import test from 'node:test';
import assert from 'node:assert/strict';
import { letterbox, iou, nms, decode, toInput, SIZE } from '../../assets/lib/face-detect.js';
import { buildTracks, dropFlicker, boxAt, coverAt, grow } from '../../assets/lib/face-track.js';

test('letterbox fits a wide and a tall image into the square', () => {
  assert.deepEqual(letterbox(1280, 640), { scale: 0.5, dw: 640, dh: 320 });
  assert.deepEqual(letterbox(320, 640), { scale: 1, dw: 320, dh: 640 });
});
test('toInput is channels-first BGR', () => {
  const px = new Uint8ClampedArray(SIZE * SIZE * 4); px[0] = 10; px[1] = 20; px[2] = 30;
  const o = toInput(px); assert.deepEqual([o[0], o[SIZE * SIZE], o[2 * SIZE * SIZE]], [30, 20, 10]);
});
test('iou and nms keep the best of overlapping boxes', () => {
  const a = { x: 0, y: 0, w: 10, h: 10, score: 0.9 }, b = { x: 1, y: 1, w: 10, h: 10, score: 0.8 }, c = { x: 50, y: 50, w: 10, h: 10, score: 0.7 };
  assert.ok(iou(a, b) > 0.6); assert.equal(iou(a, c), 0);
  assert.deepEqual(nms([b, a, c]).map((x) => x.score), [0.9, 0.7]);
});
test('decode finds one face from a single hot cell and maps it back to image pixels', () => {
  const out = {}; for (const s of [8, 16, 32]) { const n = (SIZE / s) ** 2; out[`cls_${s}`] = new Float32Array(n); out[`obj_${s}`] = new Float32Array(n); out[`bbox_${s}`] = new Float32Array(n * 4); }
  const cols = SIZE / 16, i = 10 * cols + 12; out.cls_16[i] = 0.95; out.obj_16[i] = 0.95; out.bbox_16.set([0.5, 0.5, Math.log(4), Math.log(5)], i * 4);
  const f = decode(out, { scale: 0.5, width: 1280, height: 1280 });
  assert.equal(f.length, 1);
  const cx = (12.5 * 16) / 0.5, cy = (10.5 * 16) / 0.5;
  assert.ok(Math.abs(f[0].x + f[0].w / 2 - cx) < 1 && Math.abs(f[0].y + f[0].h / 2 - cy) < 1);
  assert.ok(Math.abs(f[0].w - (4 * 16) / 0.5) < 1);
});
const face = (x, y) => ({ x, y, w: 40, h: 50, score: 0.9 });
test('tracks follow two people and keep them apart', () => {
  const frames = []; for (let i = 0; i < 10; i++) frames.push({ t: i * 0.2, faces: [face(10 + i * 3, 20), face(200 - i * 3, 30)] });
  const t = buildTracks(frames); assert.equal(t.length, 2); assert.ok(t.every((k) => k.samples.length === 10));
});
test('a person who leaves and comes back after a long gap is a new track; one-off detections are dropped as flicker', () => {
  const frames = [{ t: 0, faces: [face(10, 10)] }, { t: 0.2, faces: [face(10, 10)] }, { t: 0.4, faces: [face(10, 10)] }, { t: 5, faces: [face(10, 10)] }, { t: 5.2, faces: [face(300, 200)] }];
  const t = buildTracks(frames); assert.equal(t.length, 3); assert.equal(dropFlicker(t).length, 1);
});
test('boxAt moves smoothly between sightings and holds a little after the last one', () => {
  const k = { first: 0, last: 1, samples: [{ t: 0, x: 0, y: 0, w: 10, h: 10 }, { t: 1, x: 100, y: 0, w: 10, h: 10 }] };
  assert.equal(boxAt(k, 0.5).x, 50); assert.equal(boxAt(k, 1.3).x, 100); assert.equal(boxAt(k, 2), null); assert.equal(boxAt(k, -1), null);
});
test('coverAt joins the moving box with both sightings so nothing between them is left uncovered', () => {
  const k = { first: 0, last: 1, samples: [{ t: 0, x: 0, y: 0, w: 10, h: 10 }, { t: 1, x: 100, y: 0, w: 10, h: 10 }] };
  const c = coverAt(k, 0.5); assert.deepEqual([c.x, c.w], [0, 110]); assert.equal(coverAt(k, 1.2).x, 100); assert.equal(coverAt(k, 3), null);
});
test('grow stays inside the picture', () => {
  const g = grow({ x: 2, y: 2, w: 40, h: 40 }, 50, 50); assert.ok(g.x >= 0 && g.y >= 0 && g.x + g.w <= 50 && g.y + g.h <= 50);
});

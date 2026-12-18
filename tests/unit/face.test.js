import test from 'node:test';
import assert from 'node:assert/strict';
import { letterbox, iou, nms, decode, toInput, SIZE } from '../../assets/lib/face-detect.js';
import { buildTracks, dropFlicker, boxAt, coverAt, grow, groupTracks, rangesOf } from '../../assets/lib/face-track.js';
import { similarity, TEMPLATE, normalize, cosine, meanEmbedding } from '../../assets/lib/face-align.js';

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

test('similarity maps the landmarks onto the template (shift, scale and turn)', () => {
  const ang = 0.3, k = 2, src = []; for (let i = 0; i < 5; i++) { const x = TEMPLATE[2 * i], y = TEMPLATE[2 * i + 1]; src.push(k * (x * Math.cos(ang) - y * Math.sin(ang)) + 40, k * (x * Math.sin(ang) + y * Math.cos(ang)) + 70); }
  const { a, b, tx, ty } = similarity(src);
  for (let i = 0; i < 5; i++) { const x = a * src[2 * i] - b * src[2 * i + 1] + tx, y = b * src[2 * i] + a * src[2 * i + 1] + ty; assert.ok(Math.abs(x - TEMPLATE[2 * i]) < 1e-6 && Math.abs(y - TEMPLATE[2 * i + 1]) < 1e-6); }
});
const emb = (...v) => normalize(Float32Array.from(v));
const trk = (id, e, t0, t1) => ({ id, emb: e, samples: Array.from({ length: Math.round((t1 - t0) / 0.2) + 1 }, (_, i) => ({ t: t0 + i * 0.2, x: 0, y: 0, w: 1, h: 1 })), first: t0, last: t1 });   // a sighting every 0.2 s
test('groupTracks joins the same person across scenes, keeps different people apart, and never joins faces that are on screen together', () => {
  const A = emb(1, 0.05, 0), A2 = emb(1, 0.1, 0.02), B = emb(0, 1, 0), tracks = [trk(1, A, 0, 2), trk(2, B, 0, 2), trk(3, A2, 10, 12), trk(4, A, 1, 3), trk(5, null, 20, 21)];
  const g = groupTracks(tracks).map((x) => x.ids), has = (a, b) => g.some((x) => x.includes(a) && x.includes(b));
  assert.equal(g.length, 4); assert.ok(has(1, 3) || has(3, 4));            // the later scene joins one of the earlier sightings
  assert.ok(!has(1, 4)); assert.ok(!has(2, 1) && !has(2, 3) && !has(2, 4)); // two faces on screen together, or a different person, are never joined
  assert.ok(g.some((x) => x.length === 1 && x[0] === 5));                   // no fingerprint: stays alone
});
test('groupTracks leaves faces alone when they are not similar enough', () => {
  assert.equal(groupTracks([trk(1, emb(1, 0, 0), 0, 1), trk(2, emb(0.6, 0.8, 0), 5, 6)]).length, 2);
});
test('rangesOf joins close sightings and splits long gaps', () => {
  assert.deepEqual(rangesOf([{ t: 0 }, { t: 1 }, { t: 2.2 }, { t: 9 }, { t: 9.5 }]), [[0, 2.2], [9, 9.5]]);
});
test('meanEmbedding is unit length and cosine of equal vectors is 1', () => {
  const m = meanEmbedding([emb(1, 0, 0), emb(0, 1, 0)]); assert.ok(Math.abs(cosine(m, m) - 1) < 1e-6);
});

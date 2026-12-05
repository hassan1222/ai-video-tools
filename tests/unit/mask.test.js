import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  workingSize, smoothstep, sampleLogit, upsampleLogits, boxBlur, guidedFilter, luma, unionMax, refineAlpha,
  resizeAlpha, applyAlpha, orderByArea, decontaminate, resizeRGBA, SAM_GRID,
} from '../../assets/lib/mask.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('workingSize: shrinks big photos, never upscales, keeps the aspect ratio', () => {
  assert.deepEqual(workingSize(4000, 3000), { width: 2048, height: 1536, scale: 0.512 });
  assert.deepEqual(workingSize(640, 480), { width: 640, height: 480, scale: 1 });
  const p = workingSize(3000, 6000);
  assert.deepEqual([p.width, p.height], [1024, 2048]);
});

test('smoothstep: 0 below, 1 above, 0.5 in the middle, monotonic', () => {
  assert.equal(smoothstep(0.3, 0.7, 0.1), 0);
  assert.equal(smoothstep(0.3, 0.7, 0.9), 1);
  near(smoothstep(0.3, 0.7, 0.5), 0.5);
  assert.ok(smoothstep(0.3, 0.7, 0.45) < smoothstep(0.3, 0.7, 0.55));
});

test('sampleLogit: bilinear in the valid region and never reads SAM padding', () => {
  const g = new Float32Array(SAM_GRID * SAM_GRID);
  for (let y = 0; y < SAM_GRID; y++) for (let x = 0; x < SAM_GRID; x++) g[y * SAM_GRID + x] = x < 128 ? x : 999; // 999 = padding
  near(sampleLogit(g, 128, 128, 100, 100, 50, 50), (50.5 * 128) / 100 - 0.5, 1e-4);
  for (let x = 0; x < 100; x++) assert.ok(sampleLogit(g, 128, 128, 100, 100, x, 10) < 999, `padding leaked at x=${x}`);
  assert.ok(sampleLogit(g, 128, 128, 100, 100, 99, 99) <= 127.0001);   // clamps at the last valid cell
});

test('upsampleLogits: a blob in the top-left stays in the top-left; inside > 0.5 > outside', () => {
  const g = new Float32Array(SAM_GRID * SAM_GRID).fill(-6);
  for (let y = 20; y < 60; y++) for (let x = 20; x < 60; x++) g[y * SAM_GRID + x] = 6;
  const W = 512, H = 512;
  const p = upsampleLogits(g, 256, 256, W, H);
  assert.equal(p.length, W * H);
  assert.ok(p[80 * W + 80] > 0.9, 'inside (grid 40,40 -> px 80,80)');
  assert.ok(p[400 * W + 400] < 0.1, 'bottom-right is outside');
  assert.ok(p[400 * W + 80] < 0.1 && p[80 * W + 400] < 0.1, 'not mirrored');
});

test('upsampleLogits on a non-square picture uses only the valid part of the grid', () => {
  const g = new Float32Array(SAM_GRID * SAM_GRID).fill(-6);
  for (let y = 0; y < 96; y++) for (let x = 0; x < 128; x++) g[y * SAM_GRID + x] = 6;   // the whole valid 128x96 area
  const p = upsampleLogits(g, 128, 96, 400, 300);
  assert.ok(p.every((v) => v > 0.9), 'every pixel of the picture is inside');
});

test('boxBlur matches a naive window mean (borders included) and preserves constants', () => {
  const w = 7, h = 5, r = 2;
  const src = Float32Array.from({ length: w * h }, (_, i) => Math.sin(i * 1.7) + i * 0.1);
  const got = boxBlur(src, w, h, r);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) { s += src[j * w + i]; n++; }
    near(got[y * w + x], s / n, 1e-5);
  }
  assert.ok(boxBlur(new Float32Array(30).fill(0.7), 6, 5, 3).every((v) => Math.abs(v - 0.7) < 1e-6));
  assert.deepEqual(Array.from(boxBlur(src, w, h, 0)), Array.from(src));
});

// Row-based helpers for the guided filter tests.
const rows = (w, h, f) => Float32Array.from({ length: w * h }, (_, i) => f(i % w, Math.floor(i / w)));
const crossing = (arr, w, y) => { for (let x = 1; x < w; x++) { const a = arr[y * w + x - 1], b = arr[y * w + x]; if (a < 0.5 && b >= 0.5) return x - 1 + (0.5 - a) / (b - a); } return NaN; };

test('guidedFilter snaps a misplaced mask edge onto the edge in the guide image', () => {
  const w = 64, h = 16;
  const guide = rows(w, h, (x) => (x < 32 ? 0.1 : 0.9));                 // the real edge is at x = 32
  const sloppy = rows(w, h, (x) => 1 / (1 + Math.exp(-(x - 28) / 2)));    // SAM-like blurry edge, 4 px too far left
  assert.ok(Math.abs(crossing(sloppy, w, 8) - 28) < 0.5);
  const q = guidedFilter(guide, sloppy, w, h, 8, 1e-4);
  const c = crossing(q, w, 8);
  assert.ok(Math.abs(c - 32) < 1.5, `edge moved to ${c}, want ~32`);
});

test('guidedFilter: with a flat guide it is just a blur (applied twice), and constants stay constant', () => {
  const w = 20, h = 20;
  const flat = new Float32Array(w * h).fill(0.5);
  const p = rows(w, h, (x) => (x < 10 ? 0 : 1));
  const q = guidedFilter(flat, p, w, h, 3, 1e-3);
  const blur = boxBlur(boxBlur(p, w, h, 3), w, h, 3);   // no edges in the guide: coefficients a=0, b=blur(p), then blurred again
  for (let i = 0; i < q.length; i++) near(q[i], blur[i], 1e-4);
  assert.ok(guidedFilter(rows(w, h, (x) => x / w), new Float32Array(w * h).fill(0.25), w, h, 2, 1e-3).every((v) => Math.abs(v - 0.25) < 1e-4));
});

test('luma: black 0, white 1, green brighter than blue', () => {
  const l = luma(Uint8ClampedArray.from([0, 0, 0, 255, 255, 255, 255, 255, 0, 255, 0, 255, 0, 0, 255, 255]), 4, 1);
  near(l[0], 0); near(l[1], 1);
  assert.ok(l[2] > 0.5 && l[3] < 0.2);
});

test('unionMax is the per-pixel maximum; empty gives null', () => {
  assert.deepEqual(Array.from(unionMax([Float32Array.from([0, 1, 0.2]), Float32Array.from([0.5, 0, 0.3])])), [0.5, 1, Math.fround(0.3)]);
  assert.equal(unionMax([]), null);
});

test('refineAlpha gives a crisp edge exactly where the picture has one', () => {
  const w = 60, h = 12;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = x < 30 ? 30 : 220; rgba.set([v, v, v, 255], (y * w + x) * 4); }
  const prob = rows(w, h, (x) => 1 / (1 + Math.exp(-(x - 27) / 2.5)));    // soft mask whose edge is 3 px off
  const a = refineAlpha(prob, rgba, w, h, { radius: 8, eps: 1e-4 });
  const row = Array.from(a.slice(6 * w, 7 * w));
  assert.equal(row[2], 0); assert.equal(row[57], 255);
  const transition = row.filter((v) => v > 12 && v < 243).length;
  assert.ok(transition <= 4, `edge is ${transition} px wide`);
  const mid = row.findIndex((v) => v >= 128);
  assert.ok(Math.abs(mid - 30) <= 1.5, `edge at ${mid}, want 30`);
});

test('resizeAlpha: identity for same size, correct size and edge position when enlarged', () => {
  const a = Uint8ClampedArray.from({ length: 8 * 4 }, (_, i) => ((i % 8) < 4 ? 0 : 255));
  assert.equal(resizeAlpha(a, 8, 4, 8, 4), a);
  const big = resizeAlpha(a, 8, 4, 32, 16);
  assert.equal(big.length, 32 * 16);
  const row = Array.from(big.slice(5 * 32, 6 * 32));
  assert.equal(row[2], 0); assert.equal(row[30], 255);
  assert.ok(Math.abs(row.findIndex((v) => v >= 128) - 16) <= 2);
});

test('applyAlpha replaces only the alpha channel and does not mutate its input', () => {
  const rgba = Uint8ClampedArray.from([10, 20, 30, 255, 40, 50, 60, 255]);
  const out = applyAlpha(rgba, Uint8ClampedArray.from([0, 128]));
  assert.deepEqual(Array.from(out), [10, 20, 30, 0, 40, 50, 60, 128]);
  assert.deepEqual(Array.from(rgba), [10, 20, 30, 255, 40, 50, 60, 255]);
});

test('orderByArea sorts candidates smallest to largest', () => {
  const mk = (n) => { const a = new Float32Array(100).fill(-1); for (let i = 0; i < n; i++) a[i] = 1; return a; };
  assert.deepEqual(orderByArea([mk(50), mk(10), mk(90)]), [1, 0, 2]);
});

test('decontaminate: edge pixels lose the background colour they picked up and take the object colour', () => {
  // Red object (x < 20) on a pink background; the 6 px edge band is a red/pink mix with partial alpha.
  const w = 40, h = 8;
  const rgba = new Uint8ClampedArray(w * h * 4), alpha = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x < 17) { rgba.set([200, 20, 20, 255], i * 4); alpha[i] = 255; }
    else if (x < 23) { const t = (x - 16) / 7; rgba.set([Math.round(200 * (1 - t) + 255 * t), Math.round(20 * (1 - t) + 120 * t), Math.round(20 * (1 - t) + 190 * t), 255], i * 4); alpha[i] = Math.round(255 * (1 - t)); }
    else { rgba.set([255, 120, 190, 255], i * 4); alpha[i] = 0; }
  }
  const out = decontaminate(rgba, alpha, w, h, { radius: 6 });
  for (let x = 17; x < 23; x++) {                                    // every semi-transparent pixel is now the object's red
    const p = (3 * w + x) * 4;
    assert.ok(Math.abs(out[p] - 200) < 2 && Math.abs(out[p + 1] - 20) < 2 && Math.abs(out[p + 2] - 20) < 2, `x=${x}: ${out[p]},${out[p + 1]},${out[p + 2]}`);
  }
  assert.deepEqual(Array.from(out.slice(5 * 4, 5 * 4 + 4)), [200, 20, 20, 255], 'solid pixels untouched');
  assert.equal(out[(3 * w + 17) * 4 + 3], 255, 'alpha channel is left alone');
  assert.equal(rgba[(3 * w + 20) * 4], Math.round(200 * (1 - 4 / 7) + 255 * (4 / 7)), 'input not mutated');
});

test('decontaminate: pixels with no solid neighbour in range keep their colour', () => {
  const w = 30, h = 3;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(77);
  const alpha = new Uint8ClampedArray(w * h).fill(128);              // a thin wisp: nothing is fully opaque
  const out = decontaminate(rgba, alpha, w, h, { radius: 3 });
  assert.deepEqual(Array.from(out), Array.from(rgba));
});

test('decontaminate: a fully opaque but colour-contaminated rim is recoloured from the object interior', () => {
  // A crisp mask (alpha is 0 or 255) but the 3 outermost object pixels are pink-tinted by the background.
  const w = 40, h = 8;
  const rgba = new Uint8ClampedArray(w * h * 4), alpha = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x < 20) { alpha[i] = 255; rgba.set(x >= 17 ? [230, 90, 150, 255] : [60, 60, 60, 255], i * 4); }
    else { alpha[i] = 0; rgba.set([255, 120, 190, 255], i * 4); }
  }
  const out = decontaminate(rgba, alpha, w, h, { radius: 8, erode: 3 });
  for (let x = 17; x < 20; x++) assert.deepEqual(Array.from(out.slice((3 * w + x) * 4, (3 * w + x) * 4 + 3)), [60, 60, 60], `rim pixel x=${x}`);
  assert.deepEqual(Array.from(out.slice((3 * w + 10) * 4, (3 * w + 10) * 4 + 3)), [60, 60, 60], 'interior unchanged');
});

test('decontaminate: with erode 0 only partly transparent pixels are touched', () => {
  const w = 20, h = 4;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(100), alpha = new Uint8ClampedArray(w * h).fill(255);
  rgba[(2 * w + 19) * 4] = 250;                                        // a different colour on an opaque edge pixel
  const out = decontaminate(rgba, alpha, w, h, { radius: 4, erode: 0 });
  assert.equal(out[(2 * w + 19) * 4], 250);
});

test('resizeRGBA enlarges colours smoothly, keeps the size and sets alpha to opaque', () => {
  const small = Uint8ClampedArray.from([0, 0, 0, 0, 200, 100, 50, 0, 0, 0, 0, 0, 200, 100, 50, 0]);   // 2x2: black | colour
  const big = resizeRGBA(small, 2, 2, 8, 8);
  assert.equal(big.length, 8 * 8 * 4);
  assert.ok(big.every((v, i) => i % 4 !== 3 || v === 255), 'alpha is opaque');
  assert.deepEqual(Array.from(big.slice(0, 3)), [0, 0, 0]);                                // left edge is black
  assert.deepEqual(Array.from(big.slice(7 * 4, 7 * 4 + 3)), [200, 100, 50]);              // right edge is the colour
  const mid = big[3 * 4], mid2 = big[4 * 4];
  assert.ok(mid > 0 && mid2 < 200 && mid <= mid2, 'smooth ramp in between');
  assert.deepEqual(Array.from(resizeRGBA(small, 2, 2, 2, 2)).filter((_, i) => i % 4 !== 3), Array.from(small).filter((_, i) => i % 4 !== 3));
});

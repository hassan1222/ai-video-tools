import test from 'node:test';
import assert from 'node:assert/strict';
import { planTiles, runTiled } from '../../assets/lib/tiles.js';

const pic = (w, h) => { const a = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { a[i * 4] = (i * 7) % 256; a[i * 4 + 1] = (i * 13) % 256; a[i * 4 + 2] = (i * 29) % 256; a[i * 4 + 3] = 255; } return a; };

test('tiles cover the picture exactly once', () => {
  for (const [w, h] of [[1, 1], [5, 9], [100, 100], [128, 64], [333, 211], [1000, 3]]) {
    const hit = new Uint8Array(w * h);
    for (const t of planTiles(w, h, 64, 8)) for (let y = t.cy; y < t.cy + t.ch; y++) for (let x = t.cx; x < t.cx + t.cw; x++) hit[y * w + x]++;
    assert.ok(hit.every((v) => v === 1), `${w}x${h}`);
  }
});

test('identity model gives back the same picture, for odd sizes', async () => {
  for (const [w, h] of [[1, 1], [7, 3], [50, 80], [129, 65], [200, 200]]) {
    const rgba = pic(w, h);
    const out = await runTiled({ rgba, width: w, height: h, tile: 32, margin: 4, scale: 1, infer: async (c) => c });
    assert.deepEqual(Array.from(out), Array.from(rgba), `${w}x${h}`);
  }
});

test('a 2x model (pixel doubling) lines up at tile borders', async () => {
  const w = 70, h = 45, rgba = pic(w, h), tile = 32, scale = 2;
  const up = async (c) => { const n = tile * tile, s = tile * scale, o = new Float32Array(3 * s * s); for (let ch = 0; ch < 3; ch++) for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) o[ch * s * s + y * s + x] = c[ch * n + (y >> 1) * tile + (x >> 1)]; return o; };
  const out = await runTiled({ rgba, width: w, height: h, tile, margin: 4, scale, infer: up });
  for (let y = 0; y < h * 2; y++) for (let x = 0; x < w * 2; x++) for (let c = 0; c < 3; c++) assert.equal(out[(y * w * 2 + x) * 4 + c], rgba[((y >> 1) * w + (x >> 1)) * 4 + c]);
});

test('cancelling stops the run', async () => {
  const ac = new AbortController(); let n = 0;
  await assert.rejects(runTiled({ rgba: pic(300, 300), width: 300, height: 300, tile: 32, margin: 4, infer: async (c) => { if (++n === 3) ac.abort(); return c; }, signal: ac.signal }), { name: 'AbortError' });
});

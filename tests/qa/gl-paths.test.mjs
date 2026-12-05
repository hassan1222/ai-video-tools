// The fast two-pass (separable) Lanczos path must give the same picture as the single-pass reference, and be faster.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { start, openPage } from '../e2e/helpers.mjs';
import { FX } from './fixtures.mjs';
import { record } from '../bench/harness.mjs';

let ctx, page;
before(async () => { ctx = await start(); ({ page } = await openPage(ctx, '/')); });
after(() => ctx?.close());

async function compare(img, w, h, scale, sharp) {
  return page.evaluate(async ({ b64, w, h, scale, sharp }) => {
    const { GLUpscaler } = await import('/assets/lib/gl-upscaler.js');
    const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]), { resizeWidth: w, resizeHeight: h });
    const run = (separable) => {
      const g = new GLUpscaler(w * scale, h * scale, sharp, { separable });
      const used = g.separable;
      const c = g.draw(bmp, w, h);
      const x = new OffscreenCanvas(w * scale, h * scale).getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0);
      const px = x.getImageData(0, 0, w * scale, h * scale).data;
      const t = performance.now(); const one = new Uint8Array(4); for (let i = 0; i < 6; i++) { g.draw(bmp, w, h); g.gl.readPixels(0, 0, 1, 1, g.gl.RGBA, g.gl.UNSIGNED_BYTE, one); } const ms = (performance.now() - t) / 6;   // readPixels forces the GPU work to finish
      g.dispose(); return { px, ms, used };
    };
    const ref = run(false), fast = run(true);
    let se = 0, max = 0, n = 0; for (let i = 0; i < ref.px.length; i += 4) for (let k = 0; k < 3; k++) { const d = Math.abs(ref.px[i + k] - fast.px[i + k]); max = Math.max(max, d); se += d * d; n++; }
    return { psnr: se ? 10 * Math.log10(255 * 255 / (se / n)) : 99, maxDiff: max, refMs: ref.ms, fastMs: fast.ms, fastUsed: fast.used, refUsed: ref.used };
  }, { b64: readFileSync(join(FX, img)).toString('base64'), w, h, scale, sharp });
}
for (const [img, w, h, scale, sharp] of [['cats.jpg', 320, 240, 2, 0.45], ['tiger.jpg', 301, 199, 3, 0.7], ['city-streets.jpg', 200, 200, 4, 0.0], ['cats.jpg', 641, 361, 2, 1.0]]) {
  test(`two-pass Lanczos equals single-pass: ${img} ${w}x${h} x${scale} sharp ${sharp}`, async (t) => {
    const r = await compare(img, w, h, scale, sharp);
    t.diagnostic(`PSNR vs reference ${r.psnr.toFixed(1)} dB, max diff ${r.maxDiff}/255 | single-pass ${r.refMs.toFixed(0)} ms/frame, two-pass ${r.fastMs.toFixed(0)} ms/frame (${(r.refMs / r.fastMs).toFixed(1)}x)`);
    record('gl-paths', `${img}-${w}x${h}-x${scale}`, r);
    assert.equal(r.refUsed, false); assert.equal(r.fastUsed, true, 'float render targets must be available for the fast path');
    assert.ok(r.maxDiff <= 6, `max difference ${r.maxDiff}`);
    assert.ok(r.psnr > 50, `PSNR ${r.psnr}`);
  });
}

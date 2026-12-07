// Which sharpening makes upscaled video look closest to the real high-resolution picture? Ground truth: real photo crops (1280x720),
// shrunk by K with an exact box average, enlarged K times, compared with the original. Measures PSNR and "acutance" = mean edge
// strength of the result divided by that of the truth (1.0 = as crisp as the original; below 1 = blurry).
import { join } from 'node:path';
import { start, openPage } from '../e2e/helpers.mjs';
import { FX } from '../qa/fixtures.mjs';
import { round } from './harness.mjs';

const ctx = await start(); const { page } = await openPage(ctx, '/');
await ctx.context.route('**/__img/**', (r) => r.fulfill({ path: join(FX, new URL(r.request().url()).pathname.replace('/__img/', '')) }));
const IMAGES = ['cats.jpg', 'city-streets.jpg', 'butterfly.jpg', 'tiger.jpg', 'astronaut.png', 'football-match.jpg'];
const CANDIDATES = [['lanczos only', { enhance: 1 }, 0], ['v1 default', { enhance: 1 }, 'v1'],
  ...[0.3, 0.5, 0.7, 0.9, 1.2, 1.6].map((a) => [`v2 amount ${a}`, { enhance: 2 }, a])];
const res = await page.evaluate(async ({ IMAGES, CANDIDATES }) => {
  const { GLUpscaler } = await import('/assets/lib/gl-upscaler.js');
  const { sharpnessFor } = await import('/assets/lib/upscale-plan.js');
  const W = 1280, H = 720, out = {};
  const luma = (a) => { const l = new Float32Array(a.length / 4); for (let i = 0, p = 0; i < l.length; i++, p += 4) l[i] = 0.299 * a[p] + 0.587 * a[p + 1] + 0.114 * a[p + 2]; return l; };
  const grad = (l) => { let s = 0; for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const gx = l[y * W + x + 1] - l[y * W + x - 1], gy = l[(y + 1) * W + x] - l[(y - 1) * W + x]; s += Math.hypot(gx, gy); } return s / ((W - 2) * (H - 2)); };
  const psnr = (a, b) => { let se = 0, n = 0; for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) { const d = a[i + c] - b[i + c]; se += d * d; n++; } return 10 * Math.log10(255 * 255 / (se / n)); };
  for (const name of IMAGES) {
    const bmp = await createImageBitmap(await (await fetch('/__img/' + name)).blob());
    const s = Math.max(W / bmp.width, H / bmp.height), c0 = new OffscreenCanvas(W, H), x0 = c0.getContext('2d', { willReadFrequently: true });
    x0.imageSmoothingQuality = 'high'; x0.drawImage(bmp, (W - bmp.width * s) / 2, (H - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
    const GT = x0.getImageData(0, 0, W, H).data, gGT = grad(luma(GT));
    for (const K of [2, 3, 4]) {
      const w = Math.floor(W / K), h = Math.floor(H / K), lr = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { let a = 0; for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) a += GT[((y * K + j) * W + x * K + i) * 4 + c]; lr[(y * w + x) * 4 + c] = Math.round(a / (K * K)); }
      const lrBmp = await createImageBitmap(new ImageData(lr, w, h));
      const OW = w * K, OH = h * K, cmpGT = new Uint8ClampedArray(OW * OH * 4); for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) for (let c = 0; c < 4; c++) cmpGT[(y * OW + x) * 4 + c] = GT[(y * W + x) * 4 + c];
      for (const [label, opt, amt] of CANDIDATES) {
        const gl = new GLUpscaler(OW, OH, amt === 'v1' ? sharpnessFor(K) : amt, { ...opt, scale: K });
        const cv = gl.draw(lrBmp, w, h), cp = new OffscreenCanvas(OW, OH), xx = cp.getContext('2d', { willReadFrequently: true }); xx.drawImage(cv, 0, 0);
        const P = xx.getImageData(0, 0, OW, OH).data;
        const lp = luma(P), lg = luma(cmpGT); let sg = 0, sp = 0; for (let y = 1; y < OH - 1; y++) for (let x = 1; x < OW - 1; x++) { sg += Math.hypot(lg[y * OW + x + 1] - lg[y * OW + x - 1], lg[(y + 1) * OW + x] - lg[(y - 1) * OW + x]); sp += Math.hypot(lp[y * OW + x + 1] - lp[y * OW + x - 1], lp[(y + 1) * OW + x] - lp[(y - 1) * OW + x]); }
        (out[`x${K} ${label}`] ??= []).push({ psnr: psnr(P, cmpGT), acut: sp / sg }); gl.dispose();
      }
    }
  }
  return out;
}, { IMAGES, CANDIDATES });
const m = (a, k) => a.reduce((s, x) => s + x[k], 0) / a.length;
for (const k of Object.keys(res)) console.log(k.padEnd(24), 'PSNR', round(m(res[k], 'psnr'), 2), ' sharpness vs original', round(m(res[k], 'acut'), 3));
await ctx.close();

// Upscaler quality vs ground truth. For each real photo: GT (original) -> LR (2x downscale) -> upscale -> compare with GT.
// Metrics are computed in the page on what Chrome decodes (so colour handling is identical for every candidate):
// PSNR over RGB and mean SSIM over luma (8x8 windows, stride 4). Candidates: browser bilinear, browser "high quality" smoothing,
// our GPU Lanczos (sharpness 0), a sharpness sweep, and the real end-to-end pipeline (including the H.264 encode).
import { join } from 'node:path';
import { start, openPage } from '../e2e/helpers.mjs';
import { record, round, systemInfo } from './harness.mjs';
import { upscalerFixtures } from '../qa/upscaler-fixtures.mjs';
import { readFileSync } from 'node:fs';

const fx = upscalerFixtures();
const ctx = await start();
const { page } = await openPage(ctx, '/');
const SHARP = [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1.0];
const rows = [];
for (const g of fx.gt) {
  const lrBytes = readFileSync(g.lr).toString('base64'), gtBytes = readFileSync(g.gt).toString('base64');
  const r = await page.evaluate(async ({ lrBytes, gtBytes, SHARP, w, h }) => {
    const bin = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const frameOf = async (bytes, type = 'video/mp4') => {
      const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(new Blob([bytes], { type }));
      await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('decode failed')); });
      v.currentTime = 0.1; await new Promise((ok) => (v.onseeked = ok));
      const bmp = await createImageBitmap(v); URL.revokeObjectURL(v.src); return bmp;
    };
    const pixels = (bmp, W, H, smooth) => { const c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true }); if (smooth) { x.imageSmoothingEnabled = true; x.imageSmoothingQuality = smooth; } else x.imageSmoothingEnabled = false; x.drawImage(bmp, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
    const psnr = (a, b) => { let se = 0, n = 0; for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) { const d = a[i + c] - b[i + c]; se += d * d; n++; } return 10 * Math.log10((255 * 255) / (se / n)); };
    const luma = (a) => { const l = new Float32Array(a.length / 4); for (let i = 0, p = 0; i < l.length; i++, p += 4) l[i] = 0.299 * a[p] + 0.587 * a[p + 1] + 0.114 * a[p + 2]; return l; };
    const ssim = (A, B) => { const a = luma(A), b = luma(B), W = w, H = h, C1 = 6.5025, C2 = 58.5225; let sum = 0, cnt = 0;
      for (let y = 0; y + 8 <= H; y += 4) for (let x = 0; x + 8 <= W; x += 4) { let ma = 0, mb = 0; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { ma += a[(y + j) * W + x + i]; mb += b[(y + j) * W + x + i]; } ma /= 64; mb /= 64;
        let va = 0, vb = 0, cv = 0; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const da = a[(y + j) * W + x + i] - ma, db = b[(y + j) * W + x + i] - mb; va += da * da; vb += db * db; cv += da * db; } va /= 63; vb /= 63; cv /= 63;
        sum += ((2 * ma * mb + C1) * (2 * cv + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2)); cnt++; } return sum / cnt; };

    const lr = await frameOf(bin(lrBytes)), gt = await frameOf(bin(gtBytes));
    const GT = pixels(gt, w, h, 'high');
    const out = {};
    const score = (name, P) => { out[name] = { psnr: psnr(P, GT), ssim: ssim(P, GT) }; };
    score('browser bilinear', pixels(lr, w, h, 'low'));
    score('browser smooth-high', pixels(lr, w, h, 'high'));
    const { GLUpscaler } = await import('/assets/lib/gl-upscaler.js');
    for (const s of SHARP) {
      const gl = new GLUpscaler(w, h, s); const c = gl.draw(lr, lr.width, lr.height);
      const cp = new OffscreenCanvas(w, h), x = cp.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0);
      score(`GPU Lanczos sharp=${s}`, x.getImageData(0, 0, w, h).data); gl.dispose();
    }
    // end to end: the real pipeline, default sharpness, including encode
    const { upscaleVideo } = await import('/assets/lib/video-upscale.js');
    const res = await upscaleVideo(new File([bin(lrBytes)], 'lr.mp4', { type: 'video/mp4' }), { scale: 2 }).promise;
    const e2e = await frameOf(new Uint8Array(await res.blob.arrayBuffer()), res.blob.type);
    score('END-TO-END default (with H.264)', pixels(e2e, w, h, 'high'));
    return out;
  }, { lrBytes, gtBytes, SHARP, w: g.w, h: g.h });
  rows.push({ name: g.name, r });
}
const names = Object.keys(rows[0].r);
const avg = (n, k) => rows.reduce((a, x) => a + x.r[n][k], 0) / rows.length;
console.log('\n' + 'candidate'.padEnd(36) + rows.map((x) => x.name.padStart(9)).join('') + '   | mean PSNR  mean SSIM');
const summary = {};
for (const n of names) {
  console.log(n.padEnd(36) + rows.map((x) => round(x.r[n].psnr, 2).toString().padStart(9)).join('') + `   | ${round(avg(n, 'psnr'), 2)} dB   ${round(avg(n, 'ssim'), 4)}`);
  summary[n] = { psnr: round(avg(n, 'psnr'), 2), ssim: round(avg(n, 'ssim'), 4) };
}
record('upscale-quality', 'groundTruth2x', { images: rows.map((x) => x.name), summary, perImage: Object.fromEntries(rows.map((x) => [x.name, x.r])) });
await ctx.close();

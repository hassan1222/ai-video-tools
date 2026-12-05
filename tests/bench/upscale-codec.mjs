// How much quality does the H.264/VP9 encode cost, and what do higher quality settings buy (and cost in file size)?
// Ground-truth photos at a REALISTIC frame rate (24 fps), 2x upscale, end to end through the real pipeline.
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { start, openPage } from '../e2e/helpers.mjs';
import { record, round } from './harness.mjs';
import { ff, QA, FX } from '../qa/fixtures.mjs';

const U = join(QA, 'up');
const IMGS = [['cats', 'cats.jpg', 640, 480], ['tiger', 'tiger.jpg', 608, 400], ['street', 'city-streets.jpg', 800, 800], ['football', 'football-match.jpg', 800, 528]];
const made = IMGS.map(([name, file, w, h]) => {
  const gt = join(U, `gt24-${name}.mp4`), lr = join(U, `lr24-${name}.mp4`);
  if (!existsSync(gt)) ff('-loop', '1', '-framerate', '24', '-i', join(FX, file), '-t', '1', '-vf', `crop=${w}:${h}:0:0,format=yuv420p`, '-c:v', 'libx264', '-crf', '0', gt);
  if (!existsSync(lr)) ff('-i', gt, '-vf', `scale=${w / 2}:${h / 2}:flags=area,format=yuv420p`, '-c:v', 'libx264', '-crf', '0', lr);
  return { name, w, h, gt, lr };
});
const ctx = await start(); const { page } = await openPage(ctx, '/');
const QUALITIES = ['high', 'very-high'];
const out = {};
for (const q of QUALITIES) {
  const rows = [];
  for (const m of made) {
    const r = await page.evaluate(async ({ lr, gt, q, w, h }) => {
      const bin = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const frameOf = async (bytes, type = 'video/mp4') => { const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(new Blob([bytes], { type })); await new Promise((ok) => (v.onloadeddata = ok)); v.currentTime = 0.5; await new Promise((ok) => (v.onseeked = ok)); const b = await createImageBitmap(v); URL.revokeObjectURL(v.src); return b; };
      const px = (bmp) => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; };
      const psnr = (a, b) => { let se = 0, n = 0; for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) { const d = a[i + c] - b[i + c]; se += d * d; n++; } return 10 * Math.log10((255 * 255) / (se / n)); };
      const lum = (a) => { const l = new Float32Array(a.length / 4); for (let i = 0, p = 0; i < l.length; i++, p += 4) l[i] = 0.299 * a[p] + 0.587 * a[p + 1] + 0.114 * a[p + 2]; return l; };
      const ssim = (A, B) => { const a = lum(A), b = lum(B); let s = 0, c = 0; for (let y = 0; y + 8 <= h; y += 4) for (let x = 0; x + 8 <= w; x += 4) { let ma = 0, mb = 0; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { ma += a[(y + j) * w + x + i]; mb += b[(y + j) * w + x + i]; } ma /= 64; mb /= 64; let va = 0, vb = 0, cv = 0; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const da = a[(y + j) * w + x + i] - ma, db = b[(y + j) * w + x + i] - mb; va += da * da; vb += db * db; cv += da * db; } va /= 63; vb /= 63; cv /= 63; s += ((2 * ma * mb + 6.5025) * (2 * cv + 58.5225)) / ((ma * ma + mb * mb + 6.5025) * (va + vb + 58.5225)); c++; } return s / c; };
      const { upscaleVideo } = await import('/assets/lib/video-upscale.js');
      const res = await upscaleVideo(new File([bin(lr)], 'lr.mp4', { type: 'video/mp4' }), { scale: 2, quality: q }).promise;
      const GT = px(await frameOf(bin(gt))), O = px(await frameOf(new Uint8Array(await res.blob.arrayBuffer()), res.blob.type));
      return { psnr: psnr(O, GT), ssim: ssim(O, GT), kb: Math.round(res.blob.size / 1024), codec: res.codec };
    }, { lr: readFileSync(m.lr).toString('base64'), gt: readFileSync(m.gt).toString('base64'), q, w: m.w, h: m.h });
    rows.push({ name: m.name, ...r });
  }
  const mean = (k) => rows.reduce((a, r) => a + r[k], 0) / rows.length;
  out[q] = { psnr: round(mean('psnr'), 2), ssim: round(mean('ssim'), 4), meanKB: Math.round(mean('kb')), perImage: rows };
  console.log(`quality=${q.padEnd(10)} mean PSNR ${out[q].psnr} dB  SSIM ${out[q].ssim}  mean size ${out[q].meanKB} KB  (${rows.map((r) => `${r.name} ${round(r.psnr)}`).join(', ')})`);
}
record('upscale-quality', 'codec24fps', out);
await ctx.close();

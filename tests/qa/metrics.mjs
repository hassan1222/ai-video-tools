// Quality metrics used by the QA suite (pure functions + ffmpeg wrappers).
import { spawnSync } from 'node:child_process';

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);

/** Word error rate with substitution / deletion / insertion counts. WER = (S + D + I) / N. */
export function wer(reference, hypothesis) {
  const r = norm(reference), h = norm(hypothesis);
  const d = Array.from({ length: r.length + 1 }, () => new Array(h.length + 1).fill(0));
  for (let i = 0; i <= r.length; i++) d[i][0] = i;
  for (let j = 0; j <= h.length; j++) d[0][j] = j;
  for (let i = 1; i <= r.length; i++) for (let j = 1; j <= h.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
  }
  let i = r.length, j = h.length, S = 0, D = 0, I = 0;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1)) { if (r[i - 1] !== h[j - 1]) S++; i--; j--; }
    else if (i > 0 && d[i][j] === d[i - 1][j] + 1) { D++; i--; }
    else { I++; j--; }
  }
  return { S, D, I, N: r.length, wer: r.length ? (S + D + I) / r.length : (h.length ? 1 : 0) };
}

/** Intersection over Union of two boolean masks given as predicates or arrays of 0/1. */
export function iou(pred, truth) {
  let inter = 0, uni = 0;
  for (let i = 0; i < pred.length; i++) { const a = pred[i] > 0, b = truth[i] > 0; if (a && b) inter++; if (a || b) uni++; }
  return uni ? inter / uni : 1;
}

/** Pixels of a mask that lie within `tol` px of its boundary (4-neighbour edge, then dilated by Chebyshev distance). */
function boundary(mask, w, h) {
  const edge = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = mask[y * w + x] > 0;
    if (v && ((x > 0 && !(mask[y * w + x - 1] > 0)) || (x < w - 1 && !(mask[y * w + x + 1] > 0)) || (y > 0 && !(mask[(y - 1) * w + x] > 0)) || (y < h - 1 && !(mask[(y + 1) * w + x] > 0)) || x === 0 || y === 0 || x === w - 1 || y === h - 1)) edge[y * w + x] = 1;
  }
  return edge;
}
function dilate(edge, w, h, r) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (edge[y * w + x]) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) out[Y * w + X] = 1;
  }
  return out;
}
/** Boundary F-score: precision/recall of predicted boundary pixels vs the true boundary within `tol` pixels. */
export function boundaryF(pred, truth, w, h, tol = 2) {
  const bp = boundary(pred, w, h), bt = boundary(truth, w, h);
  const dt = dilate(bt, w, h, tol), dp = dilate(bp, w, h, tol);
  let np = 0, nt = 0, hitP = 0, hitT = 0;
  for (let i = 0; i < w * h; i++) { if (bp[i]) { np++; if (dt[i]) hitP++; } if (bt[i]) { nt++; if (dp[i]) hitT++; } }
  const P = np ? hitP / np : 1, R = nt ? hitT / nt : 1;
  return { precision: P, recall: R, f: P + R ? (2 * P * R) / (P + R) : 0 };
}

/** PSNR (dB, average over frames) and SSIM (All) of `test` against `ref` using ffmpeg; both are scaled to `ref`'s size if needed. */
export function psnrSsim(test, ref, { frames } = {}) {
  const lim = frames ? ['-frames:v', String(frames)] : [];
  const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', ref], { encoding: 'utf8' }).stdout.trim().split('x').map(Number);
  const fg = `[0:v]scale=${probe[0]}:${probe[1]}:flags=bicubic,format=gbrp,split=2[a1][a2];[1:v]format=gbrp,split=2[b1][b2];[a1][b1]psnr[p];[a2][b2]ssim[s]`;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', test, '-i', ref, '-filter_complex', fg, '-map', '[p]', '-map', '[s]', ...lim, '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1e8 });
  const psnr = /PSNR[^\n]*average:([\d.]+|inf)/.exec(r.stderr)?.[1], ssim = /SSIM[^\n]*All:([\d.]+)/.exec(r.stderr)?.[1];
  return { psnr: psnr === 'inf' ? Infinity : Number(psnr), ssim: Number(ssim) };
}

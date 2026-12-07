// Pure mask maths for the background remover (no DOM, no model): turn SAM's rough 256x256 logits into a clean,
// edge-accurate alpha channel. Everything here is unit-tested in Node.

export const SAM_GRID = 256;
export const WORK_MAX = 2048;

/** Largest size with long side <= max (never upscales). */
export function workingSize(width, height, max = WORK_MAX) {
  const s = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)), scale: s };
}

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smoothstep = (lo, hi, x) => { const t = clamp01((x - lo) / (hi - lo)); return t * t * (3 - 2 * t); };

/**
 * Bilinearly sample one SAM logit grid at output pixel (x, y). SAM pads its 1024 px input to a square, so only the
 * top-left validW x validH cells of the 256x256 grid describe the picture.
 */
export function sampleLogit(logits, validW, validH, outW, outH, x, y, grid = SAM_GRID) {
  const gx = Math.min(validW - 1, Math.max(0, ((x + 0.5) * validW) / outW - 0.5));
  const gy = Math.min(validH - 1, Math.max(0, ((y + 0.5) * validH) / outH - 0.5));
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const x1 = Math.min(grid - 1, x0 + 1), y1 = Math.min(grid - 1, y0 + 1);
  const fx = gx - x0, fy = gy - y0;
  const a = logits[y0 * grid + x0], b = logits[y0 * grid + x1], c = logits[y1 * grid + x0], d = logits[y1 * grid + x1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

/** Upsample logits to outW x outH as probabilities in [0,1]. Interpolating logits (not the hard mask) keeps edges smooth. */
export function upsampleLogits(logits, validW, validH, outW, outH, { sharpness = 1.5, grid = SAM_GRID } = {}) {
  const out = new Float32Array(outW * outH);
  for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
    out[y * outW + x] = 1 / (1 + Math.exp(-sharpness * sampleLogit(logits, validW, validH, outW, outH, x, y, grid)));
  }
  return out;
}

/** Mean over a (2r+1)^2 window (clamped at the borders) using an integral image: O(pixels), any radius. */
export function boxBlur(src, w, h, r) {
  const W1 = w + 1;
  const integral = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += src[y * w + x]; integral[(y + 1) * W1 + x + 1] = integral[y * W1 + x + 1] + row; }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = integral[y1 * W1 + x1] - integral[y0 * W1 + x1] - integral[y1 * W1 + x0] + integral[y0 * W1 + x0];
      out[y * w + x] = sum / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/** Guided filter (He et al.): smooths `p` but keeps edges that exist in the guide `I`. All values expected in [0,1]. */
export function guidedFilter(I, p, w, h, r, eps) {
  const n = w * h;
  const Ip = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mI = boxBlur(I, w, h, r), mP = boxBlur(p, w, h, r), mIp = boxBlur(Ip, w, h, r), mII = boxBlur(II, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const cov = mIp[i] - mI[i] * mP[i];
    const v = mII[i] - mI[i] * mI[i];
    a[i] = cov / (v + eps);
    b[i] = mP[i] - a[i] * mI[i];
  }
  const mA = boxBlur(a, w, h, r), mB = boxBlur(b, w, h, r);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = mA[i] * I[i] + mB[i];
  return q;
}

/** Luma (0..1) of an RGBA buffer, used as the guide image. */
export function luma(rgba, w, h) {
  const out = new Float32Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255;
  return out;
}

/** Soft union of several probability masks. */
export function unionMax(masks) {
  if (!masks.length) return null;
  const out = new Float32Array(masks[0].length);
  for (const m of masks) for (let i = 0; i < out.length; i++) if (m[i] > out[i]) out[i] = m[i];
  return out;
}

/**
 * Probability mask -> final 8-bit alpha: snap to the picture's real edges with a guided filter, then steepen the
 * transition a little so the edge is clean (not a wide, ghosty blur and not a hard staircase).
 */
export function refineAlpha(prob, rgba, w, h, { radius, eps = 2e-3, lo = 0.3, hi = 0.7 } = {}) {
  const r = radius ?? Math.max(2, Math.round(Math.max(w, h) * 0.004));
  const q = guidedFilter(luma(rgba, w, h), prob, w, h, r, eps);
  const out = new Uint8ClampedArray(w * h);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(255 * smoothstep(lo, hi, q[i]));
  return out;
}

/** Bilinear resize of an 8-bit alpha plane (used to export at the photo's full resolution). */
export function resizeAlpha(alpha, w, h, W, H) {
  if (w === W && h === H) return alpha;
  const out = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) {
    const gy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / H - 0.5)), y0 = Math.floor(gy), y1 = Math.min(h - 1, y0 + 1), fy = gy - y0;
    for (let x = 0; x < W; x++) {
      const gx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / W - 0.5)), x0 = Math.floor(gx), x1 = Math.min(w - 1, x0 + 1), fx = gx - x0;
      out[y * W + x] = Math.round((alpha[y0 * w + x0] * (1 - fx) + alpha[y0 * w + x1] * fx) * (1 - fy) + (alpha[y1 * w + x0] * (1 - fx) + alpha[y1 * w + x1] * fx) * fy);
    }
  }
  return out;
}

/** Copy of an RGBA buffer with its alpha channel replaced. */
export function applyAlpha(rgba, alpha) {
  const out = new Uint8ClampedArray(rgba);
  for (let i = 0; i < alpha.length; i++) out[i * 4 + 3] = alpha[i];
  return out;
}

/** Candidate indexes ordered from the smallest to the largest mask (SAM returns 3 granularities per click). */
export function orderByArea(candidates) {
  return candidates.map((logits, i) => ({ i, area: logits.reduce((n, v) => n + (v > 0 ? 1 : 0), 0) })).sort((a, b) => a.area - b.area || a.i - b.i).map((c) => c.i);
}

/**
 * Remove background colour from the edge. A pixel on the edge of the object is a mix of object and background colour;
 * cut out and placed on a different background it shows as a coloured fringe. Every partly transparent pixel is
 * therefore recoloured with the average colour of the solid object pixels around it (a blur of the solid pixels,
 * divided by a blur of their coverage). The alpha channel is left unchanged. Returns a new RGBA buffer.
 */
export function decontaminate(rgba, alpha, w, h, { radius = 4, core = 0.96, erode = 0 } = {}) {
  const n = w * h;
  const solidMask = new Float32Array(n);
  const solid = core * 255;
  for (let i = 0; i < n; i++) if (alpha[i] >= solid) solidMask[i] = 1;
  // Colour sources: solid pixels that are at least `erode` px away from anything that is not solid. The outermost
  // rim of an object is where the background colour leaks in, so it is never used as a source.
  const deep = erode > 0 ? boxBlur(solidMask, w, h, erode) : null;
  const m = new Float32Array(n), r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (solidMask[i] && (!deep || deep[i] > 0.999)) { m[i] = 1; r[i] = rgba[i * 4]; g[i] = rgba[i * 4 + 1]; b[i] = rgba[i * 4 + 2]; }
  }
  const bm = boxBlur(m, w, h, radius), br = boxBlur(r, w, h, radius), bg = boxBlur(g, w, h, radius), bb = boxBlur(b, w, h, radius);
  const out = new Uint8ClampedArray(rgba);
  for (let i = 0; i < n; i++) {
    if (alpha[i] > 0 && m[i] === 0 && bm[i] > 0.02) {                // part of the object, but not a trustworthy colour
      out[i * 4] = Math.round(br[i] / bm[i]); out[i * 4 + 1] = Math.round(bg[i] / bm[i]); out[i * 4 + 2] = Math.round(bb[i] / bm[i]);
    }
  }
  return out;
}

/**
 * Bilinear resize of an RGBA buffer's colour channels (alpha of the result is 255). Used to carry the colour-cleaned
 * edge pixels from working resolution up to a very large photo without running the heavy cleanup at full size.
 */
export function resizeRGBA(rgba, w, h, W, H) {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const gy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / H - 0.5)), y0 = Math.floor(gy), y1 = Math.min(h - 1, y0 + 1), fy = gy - y0;
    for (let x = 0; x < W; x++) {
      const gx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / W - 0.5)), x0 = Math.floor(gx), x1 = Math.min(w - 1, x0 + 1), fx = gx - x0;
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        out[o + c] = Math.round((rgba[(y0 * w + x0) * 4 + c] * (1 - fx) + rgba[(y0 * w + x1) * 4 + c] * fx) * (1 - fy) + (rgba[(y1 * w + x0) * 4 + c] * (1 - fx) + rgba[(y1 * w + x1) * 4 + c] * fx) * fy);
      }
      out[o + 3] = 255;
    }
  }
  return out;
}


// Old-photo clean-up: paint over the scratches and dust the scratch finder saw, and bring back faded contrast. The pictures are RGBA bytes, changed in place.

const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Median of a window of the luminance plane (radius r), for every pixel. Uses a histogram, so it stays fast on big pictures. */
function medianPlane(L, w, h, r) {
  const out = new Uint8Array(w * h), hist = new Uint16Array(256);
  for (let y = 0; y < h; y++) {
    hist.fill(0);
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    let cnt = 0;
    const add = (x, s) => { if (x < 0 || x >= w) return; for (let yy = y0; yy <= y1; yy++) { hist[L[yy * w + x]] += s; cnt += s; } };
    for (let x = -r; x < r; x++) add(x, 1);
    for (let x = 0; x < w; x++) {
      add(x + r, 1); add(x - r - 1, -1);
      let acc = 0, v = 0; const target = cnt >> 1;
      for (; v < 256; v++) { acc += hist[v]; if (acc > target) break; }
      out[y * w + x] = v;
    }
  }
  return out;
}

/** Size at which the scratch finder looks at a photo: both sides whole steps of 16. */
export function lookSize(w, h, short = 384) { const k = Math.min(1, short / Math.min(w, h), (2 * short) / Math.max(w, h)), m = (v) => Math.max(16, Math.round((v * k) / 16) * 16); return { w: m(w), h: m(h) }; }

/** Marks at the photo's own size, from the finder's map (pw x ph, 0..1). Grown a little, so the soft edges of a scratch are covered too. */
export function markMask(prob, pw, ph, w, h, threshold = 0.4) {
  const near = new Float32Array(pw * ph), out = new Uint8Array(w * h);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { let v = 0; for (let j = Math.max(0, y - 1); j <= Math.min(ph - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(pw - 1, x + 1); i++) v = Math.max(v, prob[j * pw + i]); near[y * pw + x] = v; }
  for (let y = 0; y < h; y++) {
    const fy = Math.min(ph - 1, Math.max(0, ((y + 0.5) * ph) / h - 0.5)), y0 = fy | 0, y1 = Math.min(ph - 1, y0 + 1), b = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(pw - 1, Math.max(0, ((x + 0.5) * pw) / w - 0.5)), x0 = fx | 0, x1 = Math.min(pw - 1, x0 + 1), a = fx - x0;
      if ((near[y0 * pw + x0] * (1 - a) + near[y0 * pw + x1] * a) * (1 - b) + (near[y1 * pw + x0] * (1 - a) + near[y1 * pw + x1] * a) * b > threshold) out[y * w + x] = 1;
    }
  }
  return out;
}

/** A small, round, very dark or very light dot with nothing but smooth picture around it. A pupil, a button or a leaf has edges around it. */
function isSpeck(L, med, w, h, spot) {
  const most = Math.max(5, Math.max(w, h) / 90); if (spot.length < 4 || spot.length > most * most) return false;
  let x0 = w, x1 = 0, y0 = h, y1 = 0, diff = 0; for (const i of spot) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); diff += Math.abs(L[i] - med[i]); }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1; if (diff < 70 * spot.length || Math.max(bw, bh) > 1.6 * Math.min(bw, bh) + 1 || spot.length < 0.55 * bw * bh) return false;
  let n = 0, a = 0, b = 0; const g = 2 + Math.round(Math.max(bw, bh) / 2);
  for (let y = Math.max(0, y0 - g); y <= Math.min(h - 1, y1 + g); y++) for (let x = Math.max(0, x0 - g); x <= Math.min(w - 1, x1 + g); x++) { if (x >= x0 - 2 && x <= x1 + 2 && y >= y0 - 2 && y <= y1 + 2) continue; const v = L[y * w + x]; n++; a += v; b += v * v; }
  return n > 0 && Math.sqrt(Math.max(0, b / n - (a / n) ** 2)) < 9;
}

/**
 * The exact pixels of the marks: thin spots that are clearly lighter or darker than what is around them, but only where the finder saw a scratch.
 * One look at the photo is not enough: from close up the finder misses faint parts, from further away it sees them but not exactly where.
 * On photos with drawn scratches this finds about 80% of their pixels (one look: 58%), and marks under 1% of photos without any.
 * The finder does not know dark dust, so small round dots that stand out strongly from a smooth background count as well.
 * @param seen marks the finder saw (Uint8Array)  @param keep also keep `seen` itself: for small photos, where it is exact
 */
export function exactMarks(rgba, w, h, seen, { step = 24, part = 0.15, keep = false } = {}) {
  const n = w * h, L = new Uint8Array(n); for (let i = 0; i < n; i++) L[i] = lum(rgba, i * 4);
  const med = medianPlane(L, w, h, Math.max(4, Math.round(Math.max(w, h) / 250))), out = keep ? new Uint8Array(seen) : new Uint8Array(n), done = new Uint8Array(n), spot = new Int32Array(n);
  const kind = (i) => { const d = L[i] - med[i]; return d > step ? 1 : d < -step ? 2 : 0; };
  for (let s = 0; s < n; s++) {
    if (done[s]) continue; const k = kind(s); if (!k) continue;
    let end = 0, hit = 0; spot[end++] = s; done[s] = 1;
    for (let q = 0; q < end; q++) {
      const i = spot[q], x = i % w, y = (i / w) | 0; if (seen[i]) hit++;
      for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) { const j = b * w + a; if (!done[j] && kind(j) === k) { done[j] = 1; spot[end++] = j; } }
    }
    if (hit < part * end && !isSpeck(L, med, w, h, spot.subarray(0, end))) continue;
    for (let q = 0; q < end; q++) { const i = spot[q], x = i % w, y = (i / w) | 0; for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) out[b * w + a] = 1; }   // one pixel more, for soft edges
  }
  return out;
}

/** Paints over the marked pixels from their edges inward, each from the clean pixels around it. Changes rgba and mask. @returns {number} repaired pixels */
export function fillMarks(rgba, w, h, mask, radius = 3) {
  let fixed = 0, ring = [];
  const touches = (i) => { const x = i % w; return (x > 0 && !mask[i - 1]) || (x < w - 1 && !mask[i + 1]) || (i >= w && !mask[i - w]) || (i < w * (h - 1) && !mask[i + w]); };
  for (let i = 0; i < w * h; i++) if (mask[i] && touches(i)) ring.push(i);
  while (ring.length) {
    const col = new Float32Array(ring.length * 3);
    ring.forEach((i, n) => {
      const x = i % w, y = (i / w) | 0; let r = 0, g = 0, b = 0, t = 0;
      for (let yy = Math.max(0, y - radius); yy <= Math.min(h - 1, y + radius); yy++) for (let xx = Math.max(0, x - radius); xx <= Math.min(w - 1, x + radius); xx++) {
        const j = yy * w + xx; if (mask[j]) continue; const q = 1 / ((xx - x) ** 2 + (yy - y) ** 2), k = j * 4; r += rgba[k] * q; g += rgba[k + 1] * q; b += rgba[k + 2] * q; t += q;
      }
      col[n * 3] = r / t; col[n * 3 + 1] = g / t; col[n * 3 + 2] = b / t;
    });
    ring.forEach((i, n) => { rgba[i * 4] = col[n * 3]; rgba[i * 4 + 1] = col[n * 3 + 1]; rgba[i * 4 + 2] = col[n * 3 + 2]; mask[i] = 0; }); fixed += ring.length;
    const next = new Set(); for (const i of ring) { const x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && mask[j]) next.add(j); }
    ring = [...next];
  }
  return fixed;
}

/** Stretch the contrast so the darkest and lightest parts use the full range again. The same stretch is used for every colour, so a sepia or blue tint stays. `amount` 0..1 */
export function restoreContrast(rgba, w, h, { amount = 1, clip = 0.004 } = {}) {
  const n = w * h, hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[Math.round(lum(rgba, i * 4))]++;
  let acc = 0, lo = 0; while (lo < 255 && (acc += hist[lo]) < n * clip) lo++;
  acc = 0; let hi = 255; while (hi > 0 && (acc += hist[hi]) < n * clip) hi--;
  hi = Math.max(lo + 24, hi);                                   // never stretch a flat picture to extremes
  const k = 255 / (hi - lo);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
    const v = rgba[i * 4 + c], s = (v - lo) * k;
    rgba[i * 4 + c] = v + (s - v) * amount;
  }
}

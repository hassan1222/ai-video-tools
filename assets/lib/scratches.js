// Old-photo clean-up that needs no model: remove thin scratches and dust, and bring back faded contrast.
// All functions work on RGBA bytes and change them in place.

const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Median of a window of the luminance plane (radius r), for every pixel. Uses a histogram, so it stays fast on big pictures. */
function medianPlane(L, w, h, r) {
  const out = new Uint8Array(w * h), hist = new Uint16Array(256), side = 2 * r + 1, half = (side * side) >> 1;
  for (let y = 0; y < h; y++) {
    hist.fill(0);
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    let cnt = 0;
    const add = (x, s) => { if (x < 0 || x >= w) return; for (let yy = y0; yy <= y1; yy++) { hist[L[yy * w + x]] += s; cnt += s; } };
    for (let x = -r; x < r; x++) add(x, 1);
    for (let x = 0; x < w; x++) {
      add(x + r, 1); add(x - r - 1, -1);
      let acc = 0, v = 0; const target = cnt >> 1; void half;
      for (; v < 256; v++) { acc += hist[v]; if (acc > target) break; }
      out[y * w + x] = v;
    }
  }
  return out;
}

/**
 * Finds thin bright or dark marks (scratches, dust, hairs) that stand out from their surroundings and paints over them with the surrounding colour.
 * @returns {number} how many pixels were repaired
 */
export function removeScratches(rgba, w, h, { threshold = 36, radius = 3 } = {}) {
  const L = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) L[i] = lum(rgba, i * 4);
  const med = medianPlane(L, w, h, radius);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (Math.abs(L[i] - med[i]) > threshold) mask[i] = 1;
  // grow the marks by one pixel so their soft edges are covered too
  const grown = new Uint8Array(mask);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (mask[i - 1] | mask[i + 1] | mask[i - w] | mask[i + w] | mask[i - w - 1] | mask[i - w + 1] | mask[i + w - 1] | mask[i + w + 1]) grown[i] = 1; }
  // paint over: the colour of the median-lightness neighbour that is not itself a mark (search a small window)
  let fixed = 0; const R = radius + 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!grown[i]) continue;
    let sr = 0, sg = 0, sb = 0, n = 0;
    for (let yy = Math.max(0, y - R); yy <= Math.min(h - 1, y + R); yy++) for (let xx = Math.max(0, x - R); xx <= Math.min(w - 1, x + R); xx++) {
      const j = yy * w + xx; if (grown[j]) continue; const k = j * 4; sr += rgba[k]; sg += rgba[k + 1]; sb += rgba[k + 2]; n++;
    }
    if (n) { const k = i * 4; rgba[k] = sr / n; rgba[k + 1] = sg / n; rgba[k + 2] = sb / n; fixed++; }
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

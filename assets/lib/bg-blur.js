// Soft background for Portrait Blur: a fast blur on a small copy, then a mix of the sharp and blurred pictures through the person's mask.

/** Three box-blur passes (about a Gaussian) on RGBA, in place. radius in pixels. */
export function blurRGBA(rgba, w, h, radius) {
  const r = Math.max(0, Math.round(radius)); if (!r) return;
  const tmp = new Float32Array(Math.max(w, h) * 4);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) boxLine(rgba, y * w * 4, 4, w, r, tmp);
    for (let x = 0; x < w; x++) boxLine(rgba, x * 4, w * 4, h, r, tmp);
  }
}
function boxLine(d, start, step, n, r, tmp) {
  const win = 2 * r + 1; let s0 = 0, s1 = 0, s2 = 0;
  const at = (i) => start + Math.min(n - 1, Math.max(0, i)) * step;
  for (let i = -r; i <= r; i++) { const k = at(i); s0 += d[k]; s1 += d[k + 1]; s2 += d[k + 2]; }
  for (let i = 0; i < n; i++) {
    tmp[i * 4] = s0 / win; tmp[i * 4 + 1] = s1 / win; tmp[i * 4 + 2] = s2 / win;
    const a = at(i + r + 1), b = at(i - r); s0 += d[a] - d[b]; s1 += d[a + 1] - d[b + 1]; s2 += d[a + 2] - d[b + 2];
  }
  for (let i = 0; i < n; i++) { const k = start + i * step; d[k] = tmp[i * 4]; d[k + 1] = tmp[i * 4 + 1]; d[k + 2] = tmp[i * 4 + 2]; }
}

const smooth = (t) => t * t * (3 - 2 * t);
/** out = sharp where mask is 1, blurred where it is 0. `crisp` pushes the mask toward 0/1 for a cleaner outline. Writes into `out` (RGBA, same size). */
export function compositeBackground(sharp, blurred, mask, out, { crisp = true } = {}) {
  const n = mask.length;
  for (let i = 0; i < n; i++) {
    let m = mask[i]; if (crisp) m = m <= 0.25 ? 0 : m >= 0.75 ? 1 : smooth((m - 0.25) / 0.5);
    const k = i * 4, inv = 1 - m;
    out[k] = sharp[k] * m + blurred[k] * inv; out[k + 1] = sharp[k + 1] * m + blurred[k + 1] * inv; out[k + 2] = sharp[k + 2] * m + blurred[k + 2] * inv; out[k + 3] = 255;
  }
}

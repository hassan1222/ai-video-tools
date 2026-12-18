// Face recognition helpers (pure): align a face to the model's 112x112 template, compare faces, group people.
export const TEMPLATE = [38.2946, 51.6963, 73.5318, 51.5014, 56.0252, 71.7366, 41.5493, 92.3655, 70.7299, 92.2041];

/** Best rotation + scale + shift that moves the 5 landmarks `src` onto `dst` (flat x,y lists). Canvas form: setTransform(a, b, -b, a, tx, ty). */
export function similarity(src, dst = TEMPLATE) {
  const n = src.length / 2; let sx = 0, sy = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { sx += src[2 * i]; sy += src[2 * i + 1]; dx += dst[2 * i]; dy += dst[2 * i + 1]; }
  sx /= n; sy /= n; dx /= n; dy /= n;
  let re = 0, im = 0, den = 0;
  for (let i = 0; i < n; i++) {
    const ax = src[2 * i] - sx, ay = src[2 * i + 1] - sy, bx = dst[2 * i] - dx, by = dst[2 * i + 1] - dy;
    re += ax * bx + ay * by; im += ax * by - ay * bx; den += ax * ax + ay * ay;
  }
  const a = re / den, b = im / den;
  return { a, b, tx: dx - (a * sx - b * sy), ty: dy - (b * sx + a * sy) };
}

export function normalize(v) { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Float32Array.from(v, (x) => x / s); }
export const cosine = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
export function meanEmbedding(list) { const m = new Float32Array(list[0].length); for (const e of list) for (let i = 0; i < m.length; i++) m[i] += e[i]; return normalize(m); }

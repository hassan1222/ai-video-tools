// Person cut-out for video (PP-MattingV2): finds the person in each frame, steadies the outline between frames, and paints a new background.
import { openFastPool } from './fast-pool.js';
import { openModel } from './image-ai.js';

const M32 = (n) => Math.max(32, Math.round(n / 32) * 32);
const BODY = 256;                                            // picture size of the body finder
const canvas = (w, h) => new OffscreenCanvas(w, h);

/** Colours spread outward from the pixels that count (weight 1) into the ones that do not. Planar work on a small copy; returns opaque RGBA. */
export function spread(rgba, weight, w, h, radius) {
  const n = w * h, r = Math.max(1, Math.round(radius)), p = [0, 1, 2, 3].map((c) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = c < 3 ? rgba[i * 4 + c] * weight[i] : weight[i] + 1e-4; return a; });
  let mr = 0, mg = 0, mb = 0, mw = 0; for (let i = 0; i < n; i++) { mr += p[0][i]; mg += p[1][i]; mb += p[2][i]; mw += p[3][i]; }
  for (let i = 0; i < n; i++) { p[0][i] += 1e-4 * mr / mw; p[1][i] += 1e-4 * mg / mw; p[2][i] += 1e-4 * mb / mw; }      // far from everything: the average colour
  const line = new Float32Array(Math.max(w, h));
  const box = (a, start, step, len) => {
    const at = (i) => start + Math.min(len - 1, Math.max(0, i)) * step; let s = 0; for (let i = -r; i <= r; i++) s += a[at(i)];
    for (let i = 0; i < len; i++) { line[i] = s / (2 * r + 1); s += a[at(i + r + 1)] - a[at(i - r)]; }
    for (let i = 0; i < len; i++) a[start + i * step] = line[i];
  };
  for (const a of p) for (let k = 0; k < 2; k++) { for (let y = 0; y < h; y++) box(a, y * w, 1, w); for (let x = 0; x < w; x++) box(a, x, w, h); }
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) { const q = Math.max(p[3][i], 1e-9); out[i * 4] = p[0][i] / q; out[i * 4 + 1] = p[1][i] / q; out[i * 4 + 2] = p[2][i] / q; out[i * 4 + 3] = 255; }
  return out;
}

/**
 * One frame that disagrees with both of its neighbours, which agree with each other, is a flicker: use the neighbours.
 * Something that passes by quickly looks like that too and must not get holes: where the picture changed as well, the body finder decides.
 * Each frame: { a: share of person, px: RGBA of the same size, w, h, body: S x S from the body finder or null }.
 */
export function steady(prev, cur, next) {
  const c = cur.a, n = c.length; if (!prev || !next || prev.a.length !== n || next.a.length !== n) return c;
  const o = new Float32Array(c), P = prev.px, C = cur.px, N = next.px, same = (q, i) => Math.abs(q[i] - C[i]) + Math.abs(q[i + 1] - C[i + 1]) + Math.abs(q[i + 2] - C[i + 2]) < 48;
  const real = (i) => !!cur.body && (at(cur.body, BODY, ((i % cur.w) + 0.5) / cur.w, (Math.floor(i / cur.w) + 0.5) / cur.h) > 0.5) === c[i] > 0.5;
  for (let i = 0; i < n; i++) { const a = prev.a[i], b = next.a[i]; if (Math.abs(a - b) < 0.1 && Math.abs(c[i] - a) > 0.1 && Math.abs(c[i] - b) > 0.1 && ((same(P, i * 4) && same(N, i * 4)) || !real(i))) o[i] = (a + b) / 2; }
  return o;
}
/** Smoothly read a square n x n map at (u, v), both 0..1. */
function at(map, n, u, v) {
  const fx = Math.min(n - 1.001, Math.max(0, u * n - 0.5)), fy = Math.min(n - 1.001, Math.max(0, v * n - 0.5)), x = fx | 0, y = fy | 0, a = fx - x, b = fy - y, k = y * n + x;
  return (map[k] * (1 - a) + map[k + 1] * a) * (1 - b) + (map[k + n] * (1 - a) + map[k + n + 1] * a) * b;
}
/**
 * The cut-out model has sharp edges but cannot tell a person from a parked car or a ball. The body finder can.
 * Removes every separate shape in which it sees no person. a: w x h, body: S x S (share of person, 0..1).
 */
export function onlyPeople(a, w, h, body, S) {
  const n = w * h, seen = new Uint8Array(n), stack = new Int32Array(n), o = new Float32Array(a), LOW = 0.05;
  for (let s = 0; s < n; s++) {
    if (seen[s] || a[s] <= LOW) continue; let top = 0, solid = 0, person = 0; const all = [];
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const i = stack[--top], x = i % w, y = (i / w) | 0; all.push(i);
      if (a[i] > 0.5) { solid++; if (at(body, S, (x + 0.5) / w, (y + 0.5) / h) > 0.5) person++; }
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && !seen[j] && a[j] > LOW) { seen[j] = 1; stack[top++] = j; }
    }
    if (person < Math.max(1, solid * 0.25)) for (const i of all) o[i] = 0;
  }
  return o;
}
/**
 * People who are small in the picture get too few pixels for a clean cut-out. This is the part to zoom in on: everyone the body finder sees, with
 * room around them, in the shape of the whole picture. In pixels of the w x h copy; null = use the whole picture. Rounded so it does not shake.
 */
export function zoomOn(body, S, w, h) {
  let x0 = S, y0 = S, x1 = -1, y1 = -1; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (body[y * S + x] > 0.5) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return null; const bw = ((x1 + 1 - x0) / S) * w, bh = ((y1 + 1 - y0) / S) * h, room = 0.25 * Math.max(bw, bh);
  const k = Math.max(0.25, Math.ceil(8 * Math.max((bw + 2 * room) / w, (bh + 2 * room) / h)) / 8); if (k > 0.75) return null;
  const place = (mid, len, full) => Math.min(full - len, Math.max(0, Math.round((mid - len / 2) / 16) * 16)), W = Math.round(w * k), H = Math.round(h * k);
  return { x: place(((x0 + x1 + 1) / 2 / S) * w, W, w), y: place(((y0 + y1 + 1) / 2 / S) * h, H, h), w: W, h: H };
}
/**
 * RGBA picture -> planar RGB 0..1, S x S, by averaging to d x d first. With d < S the picture is softened: small sharp details make the body
 * finder see people in cars (share of a car taken for a person: up to 1.00 sharp, 0.07 soft; people stay above 0.5).
 */
export function shrink(px, w, h, d, S) {
  const sum = new Float32Array(3 * d * d), cnt = new Float32Array(d * d), n = S * S, o = new Float32Array(3 * n);
  const X = new Int32Array(w); for (let x = 0; x < w; x++) X[x] = Math.floor(((x + 0.5) * d) / w);
  for (let y = 0; y < h; y++) { const r = Math.floor(((y + 0.5) * d) / h) * d; for (let x = 0; x < w; x++) { const k = r + X[x], i = (y * w + x) * 4; sum[3 * k] += px[i]; sum[3 * k + 1] += px[i + 1]; sum[3 * k + 2] += px[i + 2]; cnt[k]++; } }
  const cell = (x, y, c) => { const k = y * d + x; return cnt[k] ? sum[3 * k + c] / cnt[k] : px[(Math.floor(((y + 0.5) * h) / d) * w + Math.floor(((x + 0.5) * w) / d)) * 4 + c]; };       // a very small picture has empty cells
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const fx = Math.min(d - 1, Math.max(0, ((x + 0.5) * d) / S - 0.5)), fy = Math.min(d - 1, Math.max(0, ((y + 0.5) * d) / S - 0.5)), x0 = fx | 0, y0 = fy | 0, x1 = Math.min(d - 1, x0 + 1), y1 = Math.min(d - 1, y0 + 1), a = fx - x0, b = fy - y0;
    for (let c = 0; c < 3; c++) o[c * n + y * S + x] = ((cell(x0, y0, c) * (1 - a) + cell(x1, y0, c) * a) * (1 - b) + (cell(x0, y1, c) * (1 - a) + cell(x1, y1, c) * a) * b) / 255;
  }
  return o;
}
/**
 * Small misses inside a person are filled from the body finder, which is blurry but sure about the middle of a person,
 * only next to something the cut-out model already found. a: w x h, body: S x S.
 */
export function fillHoles(a, w, h, body, S) {
  const G = 24, sum = new Float32Array(G * G), cnt = new Float32Array(G * G), near = new Float32Array(G * G), low = new Float32Array(S * S), o = new Float32Array(a);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const g = Math.floor(y * G / h) * G + Math.floor(x * G / w); sum[g] += a[y * w + x]; cnt[g]++; }
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { let s = 0, n = 0; for (let j = Math.max(0, y - 2); j <= Math.min(G - 1, y + 2); j++) for (let i = Math.max(0, x - 2); i <= Math.min(G - 1, x + 2); i++) { s += sum[j * G + i]; n += cnt[j * G + i]; } near[y * G + x] = n ? s / n : 0; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let m = 1; for (let j = Math.max(0, y - 1); j <= Math.min(S - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(S - 1, x + 1); i++) m = Math.min(m, body[j * S + i]); low[y * S + x] = m; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (a[i] > 0.98) continue; const close = Math.min(1, (at(near, G, x / w, y / h) - 0.25) * 5); if (close <= 0) continue;
    const b = at(low, S, x / w, y / h); if (b > 0.7) o[i] = Math.max(a[i], close * Math.min(1, (b - 0.7) / 0.25));
  }
  return o;
}
const ramp = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Matte {
  constructor(pool, body = null) { this.pool = pool; this.body = body; this.lanes = pool.lanes; this.device = pool.device; this.short = pool.device === 'gpu' ? 512 : 384; }
  static async open(opts) {
    const probe = () => ({ img: { data: Float32Array.from({ length: 3 * 256 * 256 }, (_, i) => Math.sin(i / 97) * 0.8), dims: [1, 3, 256, 256] } });
    const pool = await openFastPool('matting', { ...opts, probe }); let body = null;
    try { body = await openModel('selfie', { workers: 1, signal: opts?.signal }); } catch (e) { if (opts?.signal?.aborted) { pool.dispose(); throw e; } console.warn('Working without the second model:', e?.message || e); }
    return new Matte(pool, body);
  }
  size(w, h) { const k = Math.min(this.short / Math.min(w, h), 1024 / Math.max(w, h)); return { w: M32(w * k), h: M32(h * k) }; }
  /** @returns {Promise<{a:Float32Array,w:number,h:number,px:Uint8ClampedArray}>} a = share of person per pixel of a small copy; px = that copy */
  async look(source, sw, sh) {
    const { w, h } = this.size(sw, sh), c = canvas(w, h).getContext('2d', { alpha: false, willReadFrequently: true }); c.imageSmoothingQuality = 'high'; c.drawImage(source, 0, 0, w, h);
    const px = c.getImageData(0, 0, w, h).data, n = w * h;
    const body = (d) => this.body.run({ [this.body.inputs[0]]: { data: shrink(px, w, h, d, BODY), dims: [1, 3, BODY, BODY] } }).then((r) => r[this.body.outputs[0]].data);
    const cut = async (q) => { const x = new Float32Array(3 * n); for (let i = 0; i < n; i++) { x[i] = q[i * 4] / 127.5 - 1; x[n + i] = q[i * 4 + 1] / 127.5 - 1; x[2 * n + i] = q[i * 4 + 2] / 127.5 - 1; } return (await this.pool.run({ [this.pool.inputs[0]]: { data: x, dims: [1, 3, h, w] } }))[this.pool.outputs[0]].data; };
    if (!this.body) return { a: await cut(px), w, h, px };
    const [sharp, soft] = await Promise.all([body(BODY), body(BODY / 2)]), z = zoomOn(soft, BODY, w, h); let a;
    if (z) {
      c.drawImage(source, (z.x / w) * sw, (z.y / h) * sh, (z.w / w) * sw, (z.h / h) * sh, 0, 0, w, h);
      const near = await cut(c.getImageData(0, 0, w, h).data), cnt = new Float32Array(n); a = new Float32Array(n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (z.y + Math.floor(((y + 0.5) * z.h) / h)) * w + z.x + Math.floor(((x + 0.5) * z.w) / w); a[i] += near[y * w + x]; cnt[i]++; }
      for (let i = 0; i < n; i++) if (cnt[i]) a[i] /= cnt[i];
    } else a = await cut(px);
    return { a: fillHoles(onlyPeople(a, w, h, soft, BODY), w, h, sharp, BODY), w, h, px, body: soft };
  }
  dispose() { this.pool.dispose(); this.body?.dispose(); }
}

/** Paints frames with a new background. bg = { mode: 'blur', strength 1..10 } | { mode: 'color', color } | { mode: 'image', image } | { mode: 'none' } (transparent). */
export class Painter {
  constructor(w, h) { this.w = w; this.h = h; this.edge = canvas(w, h); this.body = canvas(w, h); }
  #mask(data, a, lo, hi) {
    const { w, h } = data, img = new ImageData(w, h); for (let i = 0; i < a.length; i++) img.data[i * 4 + 3] = Math.round(255 * ramp(a[i], lo, hi));
    const c = canvas(w, h); c.getContext('2d').putImageData(img, 0, 0); return c;
  }
  #small(data, a, person, radius) {              // colours of the person only, or of the background only, on a half-size copy
    const w = data.w >> 1, h = data.h >> 1, px = new Uint8ClampedArray(w * h * 4), wt = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, j = 2 * y * data.w + 2 * x; px[i * 4] = data.px[j * 4]; px[i * 4 + 1] = data.px[j * 4 + 1]; px[i * 4 + 2] = data.px[j * 4 + 2]; wt[i] = person ? (a[j] > 0.95 ? 1 : 0) : (a[j] < 0.05 ? 1 : 0); }
    const c = canvas(w, h); c.getContext('2d').putImageData(new ImageData(spread(px, wt, w, h, radius), w, h), 0, 0); return c;
  }
  /** For a transparent video: whole RGBA pixels whose hidden parts carry the person's own colour, so no dark line shows around them in an editor. */
  straight(frame, data, prev = null, next = null) {
    const { w, h } = this, a = steady(prev, data, next), x = (this.flat ??= canvas(w, h).getContext('2d', { alpha: false, willReadFrequently: true })), m = (this.hole ??= canvas(w, h).getContext('2d', { willReadFrequently: true }));
    x.imageSmoothingQuality = 'high'; x.drawImage(this.#small(data, a, true, 4), 0, 0, w, h); const b = this.body.getContext('2d'); b.globalCompositeOperation = 'source-over'; b.clearRect(0, 0, w, h); b.drawImage(frame, 0, 0, w, h); b.globalCompositeOperation = 'destination-in'; b.imageSmoothingQuality = 'high'; b.drawImage(this.#mask(data, a, 0.6, 0.97), 0, 0, w, h); x.drawImage(this.body, 0, 0);
    m.clearRect(0, 0, w, h); m.imageSmoothingQuality = 'high'; m.drawImage(this.#mask(data, a, 0.08, 0.92), 0, 0, w, h);
    const px = x.getImageData(0, 0, w, h).data, k = m.getImageData(0, 0, w, h).data; for (let i = 3; i < px.length; i += 4) px[i] = k[i]; return px;
  }
  paint(ctx, frame, data, bg, prev = null, next = null) {
    const { w, h } = this, a = steady(prev, data, next), shape = (c, img, mask) => { const x = c.getContext('2d'); x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h); x.globalCompositeOperation = 'destination-in'; x.drawImage(mask, 0, 0, w, h); };
    ctx.imageSmoothingQuality = 'high';
    if (bg.mode === 'none') ctx.clearRect(0, 0, w, h);
    else if (bg.mode === 'color') { ctx.fillStyle = bg.color; ctx.fillRect(0, 0, w, h); }
    else if (bg.mode === 'image') { const k = Math.max(w / bg.image.width, h / bg.image.height), iw = bg.image.width * k, ih = bg.image.height * k; ctx.drawImage(bg.image, (w - iw) / 2, (h - ih) / 2, iw, ih); }
    else ctx.drawImage(this.#small(data, a, false, 1 + (Math.min(data.w, data.h) / 2) * 0.012 * bg.strength), 0, 0, w, h);    // blurred without the person, so no glow around them
    if (bg.mode === 'blur') { shape(this.body, frame, this.#mask(data, a, 0.1, 0.9)); ctx.drawImage(this.body, 0, 0); return; }   // the real edge pixels already fit this background
    // New background: soft edge pixels still hold the old background's colour, so there the person's own nearby colour is used.
    shape(this.edge, this.#small(data, a, true, 4), this.#mask(data, a, 0.08, 0.92)); ctx.drawImage(this.edge, 0, 0);
    shape(this.body, frame, this.#mask(data, a, 0.6, 0.97)); ctx.drawImage(this.body, 0, 0);
  }
}

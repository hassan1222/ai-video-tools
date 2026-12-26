// First cut-out for photos: three models look at the picture and vote.
//   ISNet            finds what the photo is about (people, animals, things), but can miss dark clothes and keep a bench
//   PP-MattingV2     finds people very exactly, but also keeps other clear shapes
//   body finder      is blurry, but knows a person from a thing
import { openModel } from './image-ai.js';
import { shrink } from './matte.js';
import { smoothstep } from './mask.js';

const BODY = 256;

/** Smoothly read a w x h map at (u, v), both 0..1. */
function read(m, u, v) {
  const x = Math.min(m.w - 1, Math.max(0, u * m.w - 0.5)), y = Math.min(m.h - 1, Math.max(0, v * m.h - 0.5)), x0 = x | 0, y0 = y | 0, x1 = Math.min(m.w - 1, x0 + 1), y1 = Math.min(m.h - 1, y0 + 1), a = x - x0, b = y - y0, d = m.data;
  return (d[y0 * m.w + x0] * (1 - a) + d[y0 * m.w + x1] * a) * (1 - b) + (d[y1 * m.w + x0] * (1 - a) + d[y1 * m.w + x1] * a) * b;
}

/**
 * Is this a photo of people? Yes when what the body finder sees is also seen by the person finder (measured on 56 photos: at least 0.8 with people
 * in front, under 0.5 for nearly all things), and those people are not just small figures next to a big object. Maps: {data, w, h}, 0..1.
 */
export function aboutPeople(subject, person, body) {
  const G = 128; let bodies = 0, both = 0, things = 0;
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const u = (x + 0.5) / G, v = (y + 0.5) / G, b = read(body, u, v) > 0.5;
    if (b) { bodies++; if (read(person, u, v) > 0.5) both++; }
    if (read(subject, u, v) > 0.5) things++;
  }
  return bodies >= 0.004 * G * G && both >= 0.75 * bodies && bodies >= 0.25 * things;
}

/** The vote, as a share 0..1 for every pixel of a w x h picture. person and body may be null (then the subject finder decides alone). */
export function vote(subject, person, body, w, h) {
  const out = new Float32Array(w * h), people = !!person && !!body && aboutPeople(subject, person, body);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w, v = (y + 0.5) / h, s = read(subject, u, v);
    out[y * w + x] = people ? smoothstep(0.42, 0.58, 0.4 * s + 0.4 * read(person, u, v) + 0.2 * read(body, u, v)) : smoothstep(0.3, 0.7, s);
  }
  return { prob: dropSpecks(out, w, h), people };
}
/** Removes loose bits that are tiny next to everything that is kept. Changes prob. */
export function dropSpecks(prob, w, h, least = 0.01) {
  const n = w * h, seen = new Uint8Array(n), stack = new Int32Array(n), parts = []; let total = 0;
  for (let s = 0; s < n; s++) {
    if (seen[s] || prob[s] <= 0.1) continue; let top = 0, size = 0; stack[top++] = s; seen[s] = 1;
    while (top) {
      const i = stack[--top], x = i % w; if (prob[i] > 0.5) size++;
      if (x && !seen[i - 1] && prob[i - 1] > 0.1) { seen[i - 1] = 1; stack[top++] = i - 1; } if (x < w - 1 && !seen[i + 1] && prob[i + 1] > 0.1) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (i >= w && !seen[i - w] && prob[i - w] > 0.1) { seen[i - w] = 1; stack[top++] = i - w; } if (i < n - w && !seen[i + w] && prob[i + w] > 0.1) { seen[i + w] = 1; stack[top++] = i + w; }
    }
    parts.push([s, size]); total += size;
  }
  for (const [s, size] of parts) {
    if (size >= least * total) continue; let top = 0; stack[top++] = s; prob[s] = 0;
    while (top) { const i = stack[--top], x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && prob[j] > 0.1) { prob[j] = 0; stack[top++] = j; } }
  }
  return prob;
}
/** Is this one plain colour, with nothing on it? px = RGBA. */
export const isFlat = (px) => { for (let c = 0; c < 3; c++) { let lo = 255, hi = 0; for (let i = c; i < px.length; i += 4) { if (px[i] < lo) lo = px[i]; if (px[i] > hi) hi = px[i]; } if (hi - lo > 12) return false; } return true; };
/** Share of the picture that is kept. */
export const share = (prob) => { let n = 0; for (const p of prob) if (p > 0.5) n++; return n / Math.max(1, prob.length); };

const planar = (px, n, std) => { const o = new Float32Array(3 * n); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) o[c * n + i] = (px[i * 4 + c] / 255 - 0.5) / std; return o; };
const M32 = (v) => Math.max(32, Math.round(v / 32) * 32);

export class Cutout {
  constructor() { this.pools = {}; }
  /** Downloads (once) and starts the models. Without the two person models it still works, only less well with people. */
  load(onProgress) {
    return (this.ready ??= (async () => {
      const got = {}, size = { subject: 46, matting: 36, selfie: 0.5 }, all = 82.5;
      const open = async (key) => { this.pools[key] = await openModel(key, { workers: 1, onDownload: (f, cached) => { got[key] = f * size[key]; if (!cached) onProgress?.(Object.values(got).reduce((a, b) => a + b, 0) / all); } }); };
      const [main, ...rest] = await Promise.allSettled(['subject', 'matting', 'selfie'].map(open));
      if (main.status === 'rejected') { this.dispose(); throw main.reason; }
      for (const r of rest) if (r.status === 'rejected') console.warn('Working without one of the person models:', r.reason?.message || r.reason);
    })().catch((e) => { this.ready = null; throw e; }));
  }
  async #run(key, data, w, h) { const p = this.pools[key], r = (await p.run({ [p.inputs[0]]: { data, dims: [1, 3, h, w] } }))[p.outputs[0]]; return { data: r.data, w, h }; }
  /** @param draw (w, h) => RGBA pixels of the whole photo at that size  @returns {Promise<{prob:Float32Array, people:boolean}>} */
  async cut(draw, w, h, { small = false } = {}) {
    const S = small ? 768 : 1024, k = Math.min(512 / Math.min(w, h), 1024 / Math.max(w, h)), pw = M32(w * k), ph = M32(h * k), px = draw(pw, ph);
    if (isFlat(px)) return { prob: new Float32Array(w * h), people: false };                   // an empty page: the models would make something up
    const subject = await this.#run('subject', planar(draw(S, S), S * S, 1), S, S);
    if (!this.pools.matting || !this.pools.selfie) return vote(subject, null, null, w, h);
    const person = await this.#run('matting', planar(px, pw * ph, 0.5), pw, ph), body = await this.#run('selfie', shrink(px, pw, ph, BODY / 2, BODY), BODY, BODY);
    return vote(subject, person, body, w, h);
  }
  dispose() { for (const p of Object.values(this.pools)) p.dispose(); this.pools = {}; this.ready = null; }
}

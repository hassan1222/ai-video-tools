// Pure decisions for the FPS booster: which frame rates to offer, and which output frames fall between two source frames.
export const TARGETS = [60, 90, 120];
const NEAR = 0.0013;              // seconds: an output frame this close to a source frame just is that source frame (file timestamps are rounded)

/** @returns {{ok:boolean, options:number[], target:number, fps:number}} `target` is the label (60), `fps` the exact rate (59.94 for a 29.97 source). */
export function planFps(source, forced) {
  const options = TARGETS.filter((t) => t >= source * 1.25);
  if (!(source > 0) || !options.length) return { ok: false, options: [], target: 0, fps: 0 };
  const target = options.includes(forced) ? forced : options[0], whole = Math.round(target / source);
  // Stay on an exact multiple when it is that close: then every source frame is kept as it is and only the new ones are drawn.
  const fps = Math.abs(target / source - whole) < 0.01 ? source * whole : target;
  return { ok: true, options, target, fps };
}

/** The output frames k that belong to the gap t0..t1 (times count from the first frame). `u` is the position between the two source frames: 0 = first, 1 = second. */
export function framesBetween(t0, t1, fps) {
  const out = []; if (!(t1 > t0)) return out;
  // Both ends use the same fixed margin, so with uneven frame times a frame is never skipped or handed to two gaps.
  for (let k = Math.floor((t0 + NEAR) * fps + 1e-6) + 1; k <= Math.floor((t1 + NEAR) * fps + 1e-6); k++) out.push({ k, u: k / fps >= t1 - NEAR ? 1 : (k / fps - t0) / (t1 - t0) });
  return out;
}

/** Size of the small copy the AI looks at: the model needs multiples of 64, and about `area` pixels in the video's own shape. */
export function motionSize(width, height, area = 448 * 256) {
  const k = Math.sqrt(area / (width * height)), m = (n) => Math.max(128, Math.round((n * k) / 64) * 64);
  return { w: m(width), h: m(height) };
}

/** Mean difference between two small copies (planar RGB 0..1). */
export function difference(a, b) { let s = 0, n = 0; for (let i = 0; i < a.length; i += 3) { s += Math.abs(a[i] - b[i]); n++; } return s / n; }

/**
 * Did the motion explain the change? Moves both frames onto the in-between moment and compares them. For real movement most of the
 * difference goes away (measured: over half); across a scene cut almost none does (under 20%).
 */
export function isCut(a, b, motion, w, h) {
  const n = w * h, cl = (v, m) => (v < 0 ? 0 : v > m ? m : v); let before = 0, after = 0, c = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = y * w + x;
    const p = cl(Math.round(y + motion[n + i]), h - 1) * w + cl(Math.round(x + motion[i]), w - 1);
    const q = cl(Math.round(y + motion[3 * n + i]), h - 1) * w + cl(Math.round(x + motion[2 * n + i]), w - 1);
    for (let ch = 0; ch < 3; ch++) { before += Math.abs(a[ch * n + i] - b[ch * n + i]); after += Math.abs(a[ch * n + p] - b[ch * n + q]); c++; }
  }
  return after / c > 0.06 && after > before * 0.7;
}

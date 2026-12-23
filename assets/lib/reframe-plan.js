// Pure logic of Auto Reframe: where the crop window goes. Times in seconds, positions in source pixels.

/** The biggest window of shape aw:ah that fits in the picture (even numbers). */
export function cropSize(w, h, aw, ah) { const k = Math.min(w / aw, h / ah), e = (n) => Math.max(2, Math.floor(n / 2 + 1e-6) * 2); return { w: Math.min(e(w), e(aw * k)), h: Math.min(e(h), e(ah * k)) }; }

/** Is this frame the start of a new scene? `d` is its difference from the frame before (0..1), `recent` the differences just before that. */
export function newScene(d, recent) { const s = [...recent].sort((a, b) => a - b), mid = s.length ? s[s.length >> 1] : 0; return d > 0.12 && d > 3 * mid + 0.03; }

/**
 * Who to look at. looks: [{ t, faces:[{ id, x,y,w,h }], body?:{x,y} }]. `follow` is a track id or null for automatic.
 * Per scene: the person who fills the most picture over the scene; when they are away, the biggest one there; then a body; else nobody (null).
 */
export function targets(looks, cuts, follow = null) {
  const scene = (t) => { let n = 0; while (n < cuts.length && cuts[n] <= t + 1e-6) n++; return n; }, sums = new Map();
  for (const l of looks) { const k = scene(l.t); for (const f of l.faces) { const key = `${k}|${f.id}`; sums.set(key, (sums.get(key) ?? 0) + f.w * f.h); } }
  return looks.map((l) => {
    const k = scene(l.t), f = l.faces.find((x) => x.id === follow) ?? [...l.faces].sort((a, b) => (sums.get(`${k}|${b.id}`) ?? 0) - (sums.get(`${k}|${a.id}`) ?? 0))[0];
    return { t: l.t, scene: k, p: f ? { x: f.x + f.w / 2, y: f.y + f.h * 1.2 } : l.body ?? null };      // a little below the face, so the head sits in the upper part
  });
}

/** Smooth camera path for one direction. size = window, full = picture. Returns [{ t, scene, v }], v = left (or top) edge of the window. */
export function cameraPath(points, axis, size, full, { hold = 0.1, blur = 0.45 } = {}) {
  const room = full - size, out = [];
  for (let i = 0; i < points.length;) {
    let j = i; while (j < points.length && points[j].scene === points[i].scene) j++;
    const part = points.slice(i, j); i = j;
    let cam = part.find((p) => p.p)?.p[axis] ?? full / 2;
    const raw = part.map(({ p }) => { if (p) { const d = p[axis] - cam, dead = hold * size; if (Math.abs(d) > dead) cam += d - Math.sign(d) * dead; } return Math.min(room, Math.max(0, cam - size / 2)); });   // small movements do not move the camera
    part.forEach((p, a) => { let s = 0, w = 0; part.forEach((q, b) => { const g = Math.exp(-(((q.t - p.t) / blur) ** 2) / 2); s += raw[b] * g; w += g; }); out.push({ t: p.t, scene: p.scene, v: s / w }); });
  }
  return out;
}
/** Moves the window by hand. v = where the AI put its edge; `move` = { shift } (moved, but still following) or { centre: 0..1 } (stays there). Never leaves the picture. */
export function byHand(v, size, full, move) {
  const room = Math.max(0, full - size); return Math.min(room, Math.max(0, move?.centre != null ? move.centre * full - size / 2 : v + (move?.shift ?? 0) * full));
}
/** Window edge at time t. Never glides across a cut. */
export function at(path, cuts, t) {
  if (!path.length) return 0; let sc = 0; while (sc < cuts.length && cuts[sc] <= t + 1e-6) sc++;
  let a = null, b = null; for (const p of path) { if (p.scene !== sc) continue; if (p.t <= t) a = p; else { b = p; break; } }
  if (!a && !b) return path.reduce((x, y) => (Math.abs(y.t - t) < Math.abs(x.t - t) ? y : x)).v;
  if (!a || !b) return (a ?? b).v; return a.v + (b.v - a.v) * (t - a.t) / (b.t - a.t);
}

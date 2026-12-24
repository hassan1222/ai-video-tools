// The detector loses a plate now and then (blur, glare, an odd angle). These functions keep it covered: they follow what the plate looks like,
// backwards and forwards from the moments it was found, and out of the picture.

/** A small grey copy of a picture: { d, w, h, k } where k = small / full width. */
export function greyOf(rgba, W, H, long = 480) {
  const k = Math.min(1, long / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), sum = new Float32Array(w * h), n = new Uint16Array(w * h), d = new Uint8Array(w * h);
  for (let y = 0; y < H; y++) { const r = Math.min(h - 1, Math.floor(y * h / H)) * w; for (let x = 0; x < W; x++) { const o = r + Math.min(w - 1, Math.floor(x * w / W)), i = (y * W + x) * 4; sum[o] += rgba[i] * 0.3 + rgba[i + 1] * 0.59 + rgba[i + 2] * 0.11; n[o]++; } }
  for (let i = 0; i < d.length; i++) d[i] = sum[i] / n[i]; return { d, w, h, k: w / W };
}
const read = (g, x, y) => { const a = Math.floor(x), b = Math.floor(y); if (a < 0 || b < 0 || a >= g.w - 1 || b >= g.h - 1) return -1; const u = x - a, v = y - b, i = b * g.w + a; return (g.d[i] * (1 - u) + g.d[i + 1] * u) * (1 - v) + (g.d[i + g.w] * (1 - u) + g.d[i + g.w + 1] * u) * v; };
const NX = 28, NY = 14;
/** What the plate and its surroundings look like: NX x NY grey values, -1 outside the picture. */
const look = (g, b, out = new Float32Array(NX * NY)) => { const w = b.w * 1.6, h = b.h * 2.4, x0 = b.x + b.w / 2 - w / 2, y0 = b.y + b.h / 2 - h / 2; for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) out[j * NX + i] = read(g, x0 + w * (i + 0.5) / NX, y0 + h * (j + 0.5) / NY); return out; };
/** How alike two looks are, -1..1 (brightness and contrast do not matter). */
function alike(p, q) {
  let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0; for (let i = 0; i < p.length; i++) { if (p[i] < 0 || q[i] < 0) continue; n++; a += p[i]; b += q[i]; aa += p[i] * p[i]; bb += q[i] * q[i]; ab += p[i] * q[i]; }
  if (n < p.length * 0.45) return -1; const va = aa - a * a / n, vb = bb - b * b / n; return va < n * 4 || vb < n * 4 ? -1 : (ab - a * b / n) / Math.sqrt(va * vb);
}
/**
 * Finds the look `t` near box `b`: a coarse search, then a fine one that also tries other sizes. The steps are about as small as the strokes of
 * the digits, or the right place is stepped over and a similar one (one digit further) wins. A place far from the expected one must look clearly better.
 */
function find(g, t, b, reach) {
  const tmp = new Float32Array(NX * NY); let best = { v: -2, s: -1, b, x: b.x, y: b.y };
  const test = (x, y, z) => { const c = { x: x + b.w * (1 - z) / 2, y: y + b.h * (1 - z) / 2, w: b.w * z, h: b.h * z }, s = alike(t, look(g, c, tmp)), v = s - 0.15 * Math.hypot(x - b.x, y - b.y) / reach; if (v > best.v) best = { v, s, b: c, x, y }; };
  const step = Math.max(1, Math.min(b.h / 12, b.w / 40)); for (let dy = -reach; dy <= reach; dy += step) for (let dx = -reach; dx <= reach; dx += step) test(b.x + dx, b.y + dy, 1);
  if (best.s < 0.3) return best;
  for (let q = step / 2; q >= 0.25; q /= 2) { const { x, y } = best; for (const dy of [-q, 0, q]) for (const dx of [-q, 0, q]) test(x + dx, y + dy, 1); }
  const { x, y } = best; for (const z of [0.95, 1.05]) test(x, y, z); return best;
}
/** Sightings that continue a track from its first or last one (dir -1 or 1), as long as the plate still looks the same. */
export function follow(track, greys, times, dir, { max = 6 } = {}) {
  const s = track.samples, a = dir > 0 ? s.at(-1) : s[0], near = s.filter((p) => Math.abs(p.t - a.t) <= 0.5), o = dir > 0 ? near[0] : near.at(-1), dt = Math.abs(a.t - o.t), out = [];
  let i = times.findIndex((t) => Math.abs(t - a.t) < 1e-6), v = dt > 0.05 ? [((a.x + a.w / 2) - (o.x + o.w / 2)) / dt, ((a.y + a.h / 2) - (o.y + o.h / 2)) / dt] : [0, 0]; if (i < 0) return out;
  const k = greys[i].k, W = greys[i].w, H = greys[i].h; let b = { x: a.x * k, y: a.y * k, w: a.w * k, h: a.h * k }; v = v.map((q) => q * k); const first = look(greys[i], b); let last = first, t = a.t;
  for (i += dir; i >= 0 && i < greys.length && Math.abs(times[i] - a.t) <= max; i += dir) {
    const d = Math.abs(times[i] - t), g = greys[i], guess = { ...b, x: b.x + v[0] * d, y: b.y + v[1] * d }, f = find(g, last, guess, Math.max(4, Math.min(b.w * 0.8, 40))); if (f.s < 0.72) break;
    const now = look(g, f.b), like = alike(first, now); if (like < 0.4) break;
    v = [0.5 * v[0] + 0.5 * (f.b.x + f.b.w / 2 - b.x - b.w / 2) / d, 0.5 * v[1] + 0.5 * (f.b.y + f.b.h / 2 - b.y - b.h / 2) / d]; b = f.b; last = now; t = times[i];
    const x = Math.max(0, b.x), y = Math.max(0, b.y), x2 = Math.min(W, b.x + b.w), y2 = Math.min(H, b.y + b.h); if (x2 - x < 2 || y2 - y < 2) break;
    out.push({ t, x: x / k, y: y / k, w: (x2 - x) / k, h: (y2 - y) / k, score: 0 });
  }
  return dir > 0 ? out : out.reverse();
}
const over = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h / Math.min(a.w * a.h, b.w * b.h) : 0; };
/** Every track, continued both ways. Two tracks that turn out to be one plate are joined. greys and times belong together. */
export function followAll(tracks, greys, times) {
  const list = tracks.map((k) => { const s = [...follow(k, greys, times, -1), ...k.samples, ...follow(k, greys, times, 1)]; return { ...k, samples: s, first: s[0].t, last: s.at(-1).t }; }).sort((a, b) => a.first - b.first), out = [];
  for (const k of list) {
    const same = out.find((o) => { const at = new Map(o.samples.map((p) => [p.t, p])), both = k.samples.filter((p) => at.has(p.t)); return both.length && both.filter((p) => over(p, at.get(p.t)) > 0.5).length > both.length * 0.7; });
    if (!same) { out.push(k); continue; }
    const m = new Map(same.samples.map((p) => [p.t, p])); for (const p of k.samples) if (!m.has(p.t) || m.get(p.t).score < p.score) m.set(p.t, p);
    same.samples = [...m.values()].sort((a, b) => a.t - b.t); same.first = same.samples[0].t; same.last = same.samples.at(-1).t;
  }
  return out;
}

/** The same track with sightings added before the first and after the last one, moving on at the same speed, when the plate is near the edge of the picture. */
export function leave(track, W, H, { span = 1.5, step = 0.1 } = {}) {
  const s = track.samples, more = (list, dir) => {                                   // list: sightings, the outermost one first
    const a = list[0], b = list.find((p) => Math.abs(p.t - a.t) >= 0.3) ?? list.at(-1), dt = Math.abs(a.t - b.t); if (dt < 0.05) return [];
    const mid = (p) => [p.x + p.w / 2, p.y + p.h / 2], [ax, ay] = mid(a), [bx, by] = mid(b), vx = (ax - bx) / dt, vy = (ay - by) / dt, out = [];
    // Only when it is heading for an edge that it will reach soon.
    const reach = Math.min(vx > 0 ? (W - ax) / vx : vx < 0 ? -ax / vx : Infinity, vy > 0 ? (H - ay) / vy : vy < 0 ? -ay / vy : Infinity); if (reach > span) return [];
    for (let d = step; d <= reach + a.w / Math.max(1, Math.abs(vx)) + step && d <= 2 * span; d += step) {
      const x = a.x + vx * d, y = a.y + vy * d; if (x >= W || y >= H || x + a.w <= 0 || y + a.h <= 0) break;
      const x0 = Math.max(0, x), y0 = Math.max(0, y); out.push({ t: a.t + dir * d, x: x0, y: y0, w: Math.min(W, x + a.w) - x0, h: Math.min(H, y + a.h) - y0, score: 0 });
    }
    return out;
  };
  const samples = [...more(s, -1).reverse(), ...s, ...more([...s].reverse(), 1)];
  return { ...track, samples, first: samples[0].t, last: samples.at(-1).t };
}

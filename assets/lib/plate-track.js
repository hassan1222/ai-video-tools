// A plate that drives out of the picture is found only while most of it can be seen. This keeps it covered until it is really gone.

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

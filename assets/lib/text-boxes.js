// Text in photos: from the finder's map to tilted boxes, and from boxes to lines in reading order. Plain functions, tested without a browser.

/** Smallest rectangle around some points, at any angle. Returns { cx, cy, w, h, angle }. */
export function minRect(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const s = []; for (const q of list) { while (s.length > 1 && cross(s.at(-2), s.at(-1), q) <= 0) s.pop(); s.push(q); } s.pop(); return s; };
  const hull = p.length < 3 ? p : [...half(p), ...half([...p].reverse())]; let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length], t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), s = Math.sin(t);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of hull) { const u = x * c + y * s, v = y * c - x * s; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
    const w = x1 - x0, h = y1 - y0; if (best && w * h >= best.w * best.h - 1e-6) continue;
    const u = (x0 + x1) / 2, v = (y0 + y1) / 2; best = { cx: u * c - v * s, cy: u * s + v * c, w, h, angle: t };
  }
  return best;
}
/** The same rectangle, described so that its text runs as near to left-to-right as possible (angle between -45 and 45 degrees). */
export function upright(r) {
  let { w, h, angle } = r; const q = Math.PI / 2;
  while (angle > q / 2 + 1e-9) { angle -= q; [w, h] = [h, w]; } while (angle <= -q / 2 - 1e-9) { angle += q; [w, h] = [h, w]; }
  return { ...r, w, h, angle };
}
/** @param map w x h, how sure the finder is of text at each pixel. Boxes are in pixels of the map and a little larger than the letters. */
export function findBoxes(map, w, h, { threshold = 0.3, sure = 0.6, grow = 1.5 } = {}) {
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), out = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || map[s] <= threshold) continue; let top = 0, n = 0, sum = 0; const rim = [];
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const i = stack[--top], x = i % w, y = (i / w) | 0; n++; sum += map[i]; let edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let k = Math.max(0, x - 1); k <= Math.min(w - 1, x + 1); k++) { const q = j * w + k; if (map[q] <= threshold) edge = true; else if (!seen[q]) { seen[q] = 1; stack[top++] = q; } }
      if (edge) rim.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]);
    }
    if (n < 12 || sum / n < sure) continue;
    const r = upright(minRect(rim)); if (Math.min(r.w, r.h) < 3) continue;
    const d = (r.w * r.h * grow) / (2 * (r.w + r.h)); out.push({ ...r, w: r.w + 2 * d, h: r.h + 2 * d, score: sum / n });
  }
  return out;
}
/** The model's answer (steps x classes) as text: the best class per step, repeats joined, class 0 = nothing. The last class is a space. */
export function decodeText(data, steps, classes, chars) {
  let text = '', last = 0, sum = 0, n = 0;
  for (let t = 0; t < steps; t++) {
    let k = 0, v = -Infinity; for (let c = 0; c < classes; c++) if (data[t * classes + c] > v) { v = data[t * classes + c]; k = c; }
    if (k && k !== last) { text += k === classes - 1 ? ' ' : chars[k - 1] ?? ''; sum += v; n++; }
    last = k;
  }
  return { text: text.replace(/\s+/g, ' ').trim(), conf: n ? sum / n : 0 };
}
const bounds = (r) => { const c = Math.abs(Math.cos(r.angle)), s = Math.abs(Math.sin(r.angle)), w = (r.w * c + r.h * s) / 2, h = (r.w * s + r.h * c) / 2; return { x0: r.cx - w, y0: r.cy - h, x1: r.cx + w, y1: r.cy + h }; };
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
/** Two columns of running text next to each other: the x between them, or null. A list with short prices on the right is not that. */
function gutter(items) {
  if (items.length < 8) return null; const xs = items.flatMap((i) => [i.u0, i.u1]).sort((a, b) => a - b); let best = null;
  for (let k = 0; k < xs.length - 1; k++) {
    const m = (xs[k] + xs[k + 1]) / 2, L = items.filter((i) => i.u1 <= m), R = items.filter((i) => i.u0 >= m);
    if (L.length + R.length < items.length || L.length < 4 || R.length < 4) continue;
    const wide = (g) => median(g.map((i) => (i.u1 - i.u0) / i.r.h)) > 6; if (!wide(L) || !wide(R)) continue;
    const gap = xs[k + 1] - xs[k]; if (!best || gap > best.gap) best = { m, gap };
  }
  return best?.m ?? null;
}
/** Boxes with text -> lines in reading order. Pieces that sit side by side become one line; columns of text are read one after the other. */
export function toLines(items) {
  if (!items.length) return [];
  const tilt = median(items.filter((i) => i.r.w > i.r.h * 1.5).map((i) => i.r.angle)), c = Math.cos(tilt), s = Math.sin(tilt);
  const flat = items.map((i) => { const u = i.r.cx * c + i.r.cy * s, v = i.r.cy * c - i.r.cx * s; return { ...i, u0: u - i.r.w / 2, u1: u + i.r.w / 2, v }; });
  const rows = (list) => {
    const cut = gutter(list); if (cut !== null) return [...rows(list.filter((i) => i.u1 <= cut)), ...rows(list.filter((i) => i.u0 >= cut))];
    const out = [];
    for (const i of [...list].sort((a, b) => a.v - b.v)) {
      const row = out.find((q) => Math.abs(q.v - i.v) < 0.5 * Math.min(q.h, i.r.h) && Math.max(q.h, i.r.h) < 2 * Math.min(q.h, i.r.h) && q.items.every((o) => o.u1 <= i.u0 + 0.4 * i.r.h || i.u1 <= o.u0 + 0.4 * i.r.h));
      if (row) { row.items.push(i); row.v = row.items.reduce((a, o) => a + o.v, 0) / row.items.length; } else out.push({ v: i.v, h: i.r.h, items: [i] });
    }
    return out.sort((a, b) => a.v - b.v);
  };
  return rows(flat).map((row) => {
    const parts = row.items.sort((a, b) => a.u0 - b.u0), b = parts.map((i) => bounds(i.r));
    return { text: parts.map((i) => i.text).join(' '), conf: 100 * parts.reduce((a, i) => a + i.conf, 0) / parts.length, x0: Math.min(...b.map((q) => q.x0)), y0: Math.min(...b.map((q) => q.y0)), x1: Math.max(...b.map((q) => q.x1)), y1: Math.max(...b.map((q) => q.y1)) };
  });
}
/** Is at least a third of this line inside text the finder saw? */
export const onText = (line, boxes) => { const area = Math.max(1, (line.x1 - line.x0) * (line.y1 - line.y0)); let hit = 0; for (const r of boxes) { const b = bounds(r); hit += Math.max(0, Math.min(b.x1, line.x1) - Math.max(b.x0, line.x0)) * Math.max(0, Math.min(b.y1, line.y1) - Math.max(b.y0, line.y0)); } return hit > area / 3; };
/** Is the middle of box r inside one of these boxes? */
export const covered = (r, boxes) => boxes.some((o) => { const c = Math.cos(o.angle), s = Math.sin(o.angle), x = r.cx - o.cx, y = r.cy - o.cy; return Math.abs(x * c + y * s) < o.w / 2 && Math.abs(y * c - x * s) < o.h / 2; });

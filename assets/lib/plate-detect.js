// License plate finder: YOLOX-S (Apache-2.0, 640x640). Plain functions, so they can be tested without a browser.
export const SIZE = 640;

export function letterbox(w, h) { const scale = Math.min(SIZE / w, SIZE / h); return { scale, dw: Math.round(w * scale), dh: Math.round(h * scale) }; }

/** RGBA 640x640 pixels -> CHW float, RGB, 0..255 (this model wants unscaled values) */
export function toInput(rgba) {
  const n = SIZE * SIZE, out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { out[i] = rgba[i * 4]; out[n + i] = rgba[i * 4 + 1]; out[2 * n + i] = rgba[i * 4 + 2]; }
  return out;
}

const iou = (a, b) => {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)), i = ix * iy;
  return i / (a.w * a.h + b.w * b.h - i || 1);
};
export function nms(boxes, thr = 0.45) {
  const out = []; for (const b of [...boxes].sort((p, q) => q.score - p.score)) if (out.every((o) => iou(o, b) < thr)) out.push(b);
  return out;
}

/** @param out Float32Array [8400*6]: x,y,w,h (grid-relative), objectness, class score */
export function decode(out, { scale, width, height, threshold = 0.4 }) {
  const boxes = []; let i = 0;
  for (const stride of [8, 16, 32]) {
    const n = SIZE / stride;
    for (let gy = 0; gy < n; gy++) for (let gx = 0; gx < n; gx++, i++) {
      const o = i * 6, score = out[o + 4] * out[o + 5];
      if (score < threshold) continue;
      const cx = (out[o] + gx) * stride, cy = (out[o + 1] + gy) * stride, w = Math.exp(out[o + 2]) * stride, h = Math.exp(out[o + 3]) * stride;
      const x0 = Math.max(0, (cx - w / 2) / scale), y0 = Math.max(0, (cy - h / 2) / scale), x1 = Math.min(width, (cx + w / 2) / scale), y1 = Math.min(height, (cy + h / 2) / scale);
      if (x1 - x0 > 2 && y1 - y0 > 2) boxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, score });
    }
  }
  return nms(boxes);
}

/** @param scores [n] 0..1  @param boxes [n*4] middle x, middle y, width, height as shares of the picture */
export function decodeQueries(scores, boxes, { width, height, threshold }) {
  const out = [];
  for (let i = 0; i < scores.length; i++) {
    if (!(scores[i] >= threshold)) continue; const [cx, cy, w, h] = boxes.subarray(i * 4, i * 4 + 4);
    const x0 = Math.max(0, (cx - w / 2) * width), y0 = Math.max(0, (cy - h / 2) * height), x1 = Math.min(width, (cx + w / 2) * width), y1 = Math.min(height, (cy + h / 2) * height);
    if (x1 - x0 > 2 && y1 - y0 > 2) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, score: scores[i] });
  }
  return out;
}

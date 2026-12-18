// Face detection helpers for the YuNet model (640x640 input). Pure functions, so they can be unit tested without a browser.
export const SIZE = 640;
const STRIDES = [8, 16, 32];

/** How a w x h image is fitted into the 640 x 640 square (top-left, black padding on the right or bottom). */
export function letterbox(w, h) {
  const scale = Math.min(SIZE / w, SIZE / h);
  return { scale, dw: Math.max(1, Math.round(w * scale)), dh: Math.max(1, Math.round(h * scale)) };
}

/** RGBA pixels (640x640) -> the model's input: channels first, BGR order, values 0..255. */
export function toInput(rgba) {
  const n = SIZE * SIZE, out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { out[i] = rgba[i * 4 + 2]; out[n + i] = rgba[i * 4 + 1]; out[2 * n + i] = rgba[i * 4]; }
  return out;
}

export function iou(a, b) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1), u = a.w * a.h + b.w * b.h - inter;
  return u > 0 ? inter / u : 0;
}

export function nms(boxes, threshold = 0.3) {
  const sorted = [...boxes].sort((a, b) => b.score - a.score), keep = [];
  for (const b of sorted) if (keep.every((k) => iou(k, b) < threshold)) keep.push(b);
  return keep;
}

/**
 * Turn the model's 12 outputs into boxes in the ORIGINAL image's pixels.
 * `out` maps output name -> Float32Array (cls_8, obj_8, bbox_8, ... for strides 8, 16, 32).
 */
export function decode(out, { scale, width, height, threshold = 0.6, nmsThreshold = 0.3 }) {
  const found = [];
  for (const s of STRIDES) {
    const cls = out[`cls_${s}`], obj = out[`obj_${s}`], bbox = out[`bbox_${s}`], kps = out[`kps_${s}`], cols = SIZE / s, count = cols * cols;
    for (let i = 0; i < count; i++) {
      const c = Math.min(1, Math.max(0, cls[i])), o = Math.min(1, Math.max(0, obj[i])), score = Math.sqrt(c * o);
      if (score < threshold) continue;
      const r = Math.floor(i / cols), col = i % cols;
      const cx = (col + bbox[i * 4]) * s, cy = (r + bbox[i * 4 + 1]) * s, w = Math.exp(bbox[i * 4 + 2]) * s, h = Math.exp(bbox[i * 4 + 3]) * s;
      const marks = kps ? Array.from({ length: 10 }, (_, j) => ((j % 2 ? r : col) + kps[i * 10 + j]) * s / scale) : null;   // right eye, left eye, nose, right and left mouth corner (x, y pairs)
      found.push({ x: (cx - w / 2) / scale, y: (cy - h / 2) / scale, w: w / scale, h: h / scale, score, kps: marks });
    }
  }
  return nms(found, nmsThreshold).map((b) => {
    const x = Math.max(0, b.x), y = Math.max(0, b.y), x2 = Math.min(width, b.x + b.w), y2 = Math.min(height, b.y + b.h);
    return { x, y, w: x2 - x, h: y2 - y, score: b.score, kps: b.kps };
  }).filter((b) => b.w >= 4 && b.h >= 4);
}

// Faces found in a copy of a photo that was turned a quarter: put their boxes back on the photo itself.

/** @param boxes in a w x h copy, which is the photo made k times as large and turned clockwise (turn 1) or anti-clockwise (turn -1) */
export const unturned = (boxes, turn, w, h, k) => boxes.map(({ x, y, w: bw, h: bh, score }) => ({ x: (turn > 0 ? y : h - y - bh) / k, y: (turn > 0 ? w - x - bw : x) / k, w: bh / k, h: bw / k, score }));
/** Shared area as a part of the smaller box, 0..1. */
export const overlap = (a, b) => (Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))) / Math.max(1e-6, Math.min(a.w * a.h, b.w * b.h));

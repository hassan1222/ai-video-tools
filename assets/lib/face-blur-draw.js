// Hides a face-shaped area of a canvas: smooth blur, pixels or a solid shape. Works in every browser (no canvas filters needed).
export const MODES = ['blur', 'pixel', 'solid'];
let scratch = null;
const tmp = (w, h) => {
  if (!scratch) scratch = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  if (scratch.width < w) scratch.width = w; if (scratch.height < h) scratch.height = h;
  return scratch;
};

/**
 * @param ctx 2D context of the canvas that already holds the picture
 * @param box {x,y,w,h} the (already grown) area in canvas pixels
 * @param {{mode:'blur'|'pixel'|'solid', strength:number}} style strength 1..10
 */
export function hide(ctx, box, { mode = 'blur', strength = 6 } = {}) {
  const x = Math.floor(box.x), y = Math.floor(box.y), w = Math.ceil(box.w), h = Math.ceil(box.h);
  if (w < 2 || h < 2) return;
  ctx.save();
  ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.clip();
  if (mode === 'solid') { ctx.fillStyle = '#111'; ctx.fillRect(x, y, w, h); ctx.restore(); return; }
  const cells = Math.max(2, Math.round((14 - strength) * (Math.max(w, h) / 120) + 2 - strength * 0.4));   // fewer cells = stronger
  const sw = Math.max(1, Math.round(w * (cells / Math.max(w, h)))), sh = Math.max(1, Math.round(h * (cells / Math.max(w, h))));
  const c = tmp(w, h), t = c.getContext('2d', { willReadFrequently: false });
  t.clearRect(0, 0, c.width, c.height);
  t.imageSmoothingEnabled = true; t.imageSmoothingQuality = 'high';
  // shrink in halves (smooth), then stretch back
  let cw = w, ch = h; t.drawImage(ctx.canvas, x, y, w, h, 0, 0, w, h);
  while (cw / 2 > sw || ch / 2 > sh) { const nw = Math.max(sw, Math.floor(cw / 2)), nh = Math.max(sh, Math.floor(ch / 2)); t.drawImage(c, 0, 0, cw, ch, 0, 0, nw, nh); cw = nw; ch = nh; }
  ctx.imageSmoothingEnabled = mode === 'blur'; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, cw, ch, x, y, w, h);
  ctx.restore();
}

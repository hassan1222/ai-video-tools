// Hides a face-shaped area of a canvas: smooth blur, pixels or a solid shape. Works in every browser (no canvas filters needed).
export const MODES = ['blur', 'pixel', 'solid'];
let scratch = null, scratch2 = null;
const tmp = (w, h) => {
  if (!scratch) scratch = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  if (scratch.width < w) scratch.width = w; if (scratch.height < h) scratch.height = h;
  return scratch;
};

const mk = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
function tmp2(w, h) { if (!scratch2) scratch2 = mk(w, h); if (scratch2.width < w) scratch2.width = w; if (scratch2.height < h) scratch2.height = h; return scratch2; }

/**
 * @param ctx 2D context of the canvas that already holds the picture
 * @param box {x,y,w,h} the (already grown) area in canvas pixels
 * @param {{mode:'blur'|'pixel'|'solid', strength:number}} style strength 1..10
 */
export function hide(ctx, box, { mode = 'blur', strength = 6, shape = 'ellipse' } = {}) {
  const x = Math.floor(box.x), y = Math.floor(box.y), w = Math.ceil(box.w), h = Math.ceil(box.h);
  if (w < 2 || h < 2) return;
  if (mode === 'solid') {
    ctx.save(); if (shape === 'rect') ctx.beginPath(); else { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.clip(); }
    ctx.fillStyle = '#111'; ctx.fillRect(x, y, w, h); ctx.restore(); return;
  }
  // how many blocks fit across the face: few blocks = nobody can be recognised (strength 1 = 12 blocks, 10 = 3)
  const across = Math.max(2, Math.round(3 + (10 - strength) * 1.0));
  const sw = Math.max(1, Math.round(w >= h ? across : across * w / h)), sh = Math.max(1, Math.round(h > w ? across : across * h / w));
  const c = tmp(w, h), t = c.getContext('2d');
  t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, c.width, c.height);
  t.imageSmoothingEnabled = true; t.imageSmoothingQuality = 'high';
  let cw = w, ch = h; t.drawImage(ctx.canvas, x, y, w, h, 0, 0, w, h);
  while (cw / 2 > sw || ch / 2 > sh) { const nw = Math.max(sw, Math.floor(cw / 2)), nh = Math.max(sh, Math.floor(ch / 2)); t.drawImage(c, 0, 0, cw, ch, 0, 0, nw, nh); cw = nw; ch = nh; }
  // stretch back to full size on a second canvas, then fade its edge so there is no hard outline
  const o = tmp2(w, h), u = o.getContext('2d'); u.globalCompositeOperation = 'source-over'; u.clearRect(0, 0, o.width, o.height);
  u.imageSmoothingEnabled = mode === 'blur'; u.imageSmoothingQuality = 'high'; u.drawImage(c, 0, 0, cw, ch, 0, 0, w, h);
  if (shape === 'rect') { ctx.drawImage(o, 0, 0, w, h, x, y, w, h); return; }
  u.globalCompositeOperation = 'destination-in';
  u.save(); u.translate(w / 2, h / 2); u.scale(w / 2, h / 2);
  const g = u.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, '#000'); g.addColorStop(0.8, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)');
  u.fillStyle = g; u.fillRect(-1, -1, 2, 2); u.restore();
  ctx.drawImage(o, 0, 0, w, h, x, y, w, h);
}

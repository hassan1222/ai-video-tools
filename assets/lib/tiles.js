// Cutting a big picture into tiles for a model that takes a fixed size, and putting the answers back together.
// Each tile is cut with a margin around it; only the middle ("core") of the answer is kept, so tile edges do not show.

/** @returns {{cx,cy,cw,ch,sx,sy}[]} cx,cy,cw,ch = the core in the picture; sx,sy = top-left of the tile (may be negative) */
export function planTiles(w, h, tile, margin) {
  const core = tile - 2 * margin; if (core < 1) throw new RangeError('margin too large for tile');
  const out = [];
  for (let cy = 0; cy < h; cy += core) for (let cx = 0; cx < w; cx += core) out.push({ cx, cy, cw: Math.min(core, w - cx), ch: Math.min(core, h - cy), sx: cx - margin, sy: cy - margin });
  return out;
}

/** RGBA bytes -> a CHW float tile (0..1). Pixels outside the picture repeat the nearest edge pixel. */
export function cropTile(src, w, h, t, tile, into) {
  const n = tile * tile, out = into || new Float32Array(3 * n);
  for (let y = 0; y < tile; y++) {
    const yy = Math.min(h - 1, Math.max(0, t.sy + y)) * w;
    for (let x = 0; x < tile; x++) {
      const i = (yy + Math.min(w - 1, Math.max(0, t.sx + x))) * 4, o = y * tile + x;
      out[o] = src[i] / 255; out[n + o] = src[i + 1] / 255; out[2 * n + o] = src[i + 2] / 255;
    }
  }
  return out;
}

/** Write the core of a model answer (CHW float 0..1, `tile*scale` square) into RGBA bytes (alpha is left alone). */
export function pasteTile(dst, dw, t, tile, margin, scale, chw) {
  const side = tile * scale, n = side * side;
  for (let y = 0; y < t.ch * scale; y++) {
    const oy = (t.cy * scale + y) * dw;
    const ty = (t.cy - t.sy) * scale + y;
    for (let x = 0; x < t.cw * scale; x++) {
      const tx = (t.cx - t.sx) * scale + x, i = (oy + t.cx * scale + x) * 4, o = ty * side + tx;
      const r = chw[o], g = chw[n + o], b = chw[2 * n + o];
      dst[i] = r * 255; dst[i + 1] = g * 255; dst[i + 2] = b * 255; dst[i + 3] = 255;   // the array clamps and rounds
    }
  }
}

/**
 * Run `infer(chwTile) -> Promise<Float32Array>` over every tile of an RGBA picture, a few at a time.
 * @returns {Promise<Uint8ClampedArray>} RGBA bytes of size (w*scale) x (h*scale)
 */
export async function runTiled({ rgba, width, height, tile, margin, scale = 1, infer, concurrency = 1, onProgress, signal }) {
  const tiles = planTiles(width, height, tile, margin), dw = width * scale;
  const dst = new Uint8ClampedArray(dw * height * scale * 4); let done = 0, i = 0;
  const abort = () => { if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' }); };
  async function lane() {
    while (i < tiles.length) {
      abort(); const t = tiles[i++];
      const out = await infer(cropTile(rgba, width, height, t, tile));
      abort(); pasteTile(dst, dw, t, tile, margin, scale, out);
      onProgress?.(++done / tiles.length);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, lane));
  return dst;
}

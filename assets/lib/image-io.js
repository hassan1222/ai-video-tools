// Opening and saving pictures. Photos with a rotation flag (phones) are turned the right way up when they are opened.
export class ImageError extends Error { constructor(msg, code) { super(msg); this.name = 'ImageError'; this.code = code; } }
export const MAX_PIXELS = 120e6;

const canvasOf = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

/** @returns {Promise<{rgba:Uint8ClampedArray,width:number,height:number}>} (transparent areas become white) */
export async function openImage(file, { maxPixels = MAX_PIXELS } = {}) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new ImageError("This image couldn't be opened. It may be damaged, or in a format this browser can't read. Try a JPG or PNG.", 'bad-image'); }
  if (bmp.width * bmp.height > maxPixels) { bmp.close?.(); throw new ImageError(`This photo is too large (over ${Math.round(maxPixels / 1e6)} megapixels). Try a smaller one.`, 'too-big'); }
  const c = canvasOf(bmp.width, bmp.height), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0); bmp.close?.();
  const d = g.getImageData(0, 0, c.width, c.height);
  return { rgba: d.data, width: d.width, height: d.height };
}

export function toCanvas({ rgba, width, height }, target) {
  const c = target || canvasOf(width, height); if (target) { c.width = width; c.height = height; }
  c.getContext('2d').putImageData(new ImageData(rgba, width, height), 0, 0); return c;
}

/** type: 'image/png' | 'image/jpeg' | 'image/webp' */
export async function toBlob(img, type = 'image/png', quality = 0.92) {
  const c = toCanvas(img);
  const blob = c.convertToBlob ? await c.convertToBlob({ type, quality }) : await new Promise((r) => c.toBlob(r, type, quality));
  if (!blob) throw new ImageError("The picture is too large for this browser to save. Try a smaller one.", 'save');
  return blob;
}

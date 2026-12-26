import { initImagePage } from '../assets/lib/image-page.js';
import { upscale, repairScratches, openModel } from '../assets/lib/image-ai.js';
import { openFastPool } from '../assets/lib/fast-pool.js';
import { restoreContrast } from '../assets/lib/scratches.js';

const probe = () => ({ image: { data: Float32Array.from({ length: 3 * 128 * 128 }, (_, i) => 0.5 + 0.4 * Math.sin(i / 9)), dims: [1, 3, 128, 128] } });
/** Two models, each started when it is first needed. */
class Tools {
  constructor(onDownload) { this.onDownload = onDownload; }
  finder(signal) { return this.#keep('find', () => openModel('scratches', { signal, onDownload: this.onDownload })); }
  sharpener(signal) { return this.#keep('sharp', () => openFastPool('esrgan', { signal, probe, onProgress: this.onDownload })); }
  #keep(k, open) { return (this[k] ??= open().catch((e) => { this[k] = null; throw e; })); }
  dispose() { for (const p of [this.find, this.sharp]) p?.then((q) => q.dispose(), () => {}); this.find = this.sharp = null; }
}
initImagePage({
  id: 'restore', modelLabel: 'scratch finder', open: async ({ onDownload }) => new Tools(onDownload), working: 'Restoring', rerun: ['scratches', 'sharp'], liveMax: 1e9, maxPixels: 40e6,
  check: (img) => (img.width * img.height > 12e6 ? 'This scan is over 12 megapixels. Try a smaller copy of it (about 3000 pixels wide is plenty for a photo).' : null),
  needsModel: (o) => o.sharp || o.scratches,
  slowNote: () => 'This is a big scan. Making it sharper can take several minutes. You can switch "Make it sharper" off for a quick result.',
  async run({ img, opts, pool, onProgress, signal }) {
    let base = new Uint8ClampedArray(img.rgba), fixed = 0;
    if (opts.scratches) { const p = await pool.finder(signal); onProgress?.(0.1); fixed = await repairScratches(p, { rgba: base, width: img.width, height: img.height, onProgress: (f) => onProgress?.((opts.sharp ? 0.2 : 1) * f) }); }
    onProgress?.(opts.sharp ? 0.2 : 1);
    if (opts.sharp) base = (await upscale(await pool.sharpener(signal), { rgba: base, width: img.width, height: img.height, scale: 1, onProgress: (f) => onProgress?.(0.2 + 0.8 * f), signal })).rgba;
    return { base, fixed, width: img.width, height: img.height };
  },
  render(h, o) {
    const rgba = new Uint8ClampedArray(h.base); if (o.fade) restoreContrast(rgba, h.width, h.height);
    return { rgba, width: h.width, height: h.height };
  },
  title: () => 'Photo restored', summary: (h, o) => (o.scratches && h.fixed ? `Repaired ${h.fixed.toLocaleString('en')} marked pixels.` : o.scratches ? 'No scratches found. Drag the line to compare.' : 'Drag the line to compare.'),
  suffix: () => 'restored',
});

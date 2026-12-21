import { initImagePage } from '../assets/lib/image-page.js';
import { upscale } from '../assets/lib/image-ai.js';
import { removeScratches, restoreContrast } from '../assets/lib/scratches.js';

initImagePage({
  id: 'restore', model: 'esrgan', modelLabel: 'enlarger', working: 'Restoring', rerun: ['scratches', 'sharp'], liveMax: 1e9, maxPixels: 40e6,
  check: (img) => (img.width * img.height > 12e6 ? 'This scan is over 12 megapixels. Try a smaller copy of it (about 3000 pixels wide is plenty for a photo).' : null),
  needsModel: (o) => o.sharp,
  slowNote: () => 'This is a big scan. Making it sharper can take several minutes. You can switch "Make it sharper" off for a quick result.',
  async run({ img, opts, pool, onProgress, signal }) {
    let base = new Uint8ClampedArray(img.rgba), fixed = 0;
    if (opts.scratches) fixed = removeScratches(base, img.width, img.height);
    onProgress?.(opts.sharp ? 0.02 : 1);
    if (opts.sharp) base = (await upscale(pool, { rgba: base, width: img.width, height: img.height, scale: 1, onProgress, signal })).rgba;
    return { base, fixed, width: img.width, height: img.height };
  },
  render(h, o) {
    const rgba = new Uint8ClampedArray(h.base); if (o.fade) restoreContrast(rgba, h.width, h.height);
    return { rgba, width: h.width, height: h.height };
  },
  title: () => 'Photo restored', summary: (h, o) => (o.scratches && h.fixed ? `Repaired ${h.fixed.toLocaleString('en')} marked pixels.` : 'Drag the line to compare.'),
  suffix: () => 'restored',
});

import { initImagePage } from '../assets/lib/image-page.js';
import { denoise } from '../assets/lib/image-ai.js';

const A = { gentle: 0.55, balanced: 0.85, strong: 1 };
initImagePage({
  id: 'denoise', model: 'scunet', modelLabel: 'noise remover', working: 'Removing grain', maxPixels: 30e6, liveMax: 1e9,
  probe: () => ({ image: { data: Float32Array.from({ length: 3 * 64 * 64 }, (_, i) => 0.5 + 0.4 * Math.sin(i / 9)), dims: [1, 3, 64, 64] } }),
  check: (img) => (img.width * img.height > 16e6 ? 'This photo is over 16 megapixels, which would take a very long time. Try a smaller copy of it.' : null),
  slowNote: (img) => `${(img.width * img.height / 1e6).toFixed(0)} megapixels is a big photo. Removing grain can take several minutes. You can leave this tab open.`,
  async run({ img, pool, onProgress, signal }) { return { clean: (await denoise(pool, { ...img, onProgress, signal })).rgba, orig: img }; },
  render(h, o) {
    const a = A[o.strength] ?? 0.85, { clean, orig } = h, out = new Uint8ClampedArray(clean.length);
    for (let i = 0; i < clean.length; i++) out[i] = i % 4 === 3 ? 255 : orig.rgba[i] + (clean[i] - orig.rgba[i]) * a;
    return { rgba: out, width: orig.width, height: orig.height };
  },
  title: () => 'Grain removed', summary: (h, o) => (o.strength === 'strong' ? 'Strongest clean-up. Fine detail can look softer.' : 'Drag the line to see the difference. Zoom in to see the grain.'),
  suffix: (o) => `clean-${o.strength}`,
});

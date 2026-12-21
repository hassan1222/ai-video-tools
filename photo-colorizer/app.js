import { initImagePage } from '../assets/lib/image-page.js';
import { colorizeAB, applyColor } from '../assets/lib/image-ai.js';

initImagePage({
  id: 'colorize', model: 'ddcolor', modelLabel: 'colorizer', working: 'Adding colour', maxPixels: 60e6, liveMax: 3e6,
  async run({ img, pool, onProgress }) { onProgress?.(0.3); const ab = await colorizeAB(pool, img); onProgress?.(1); return { ab, orig: img }; },
  render: (h, o) => ({ rgba: applyColor(h.orig.rgba, h.orig.width, h.orig.height, h.ab, Number(o.vivid) / 100), width: h.orig.width, height: h.orig.height }),
  title: () => 'Photo colourised', summary: () => 'Colours are a best guess. Use "How vivid" if they look too strong or too weak.',
  suffix: () => 'colour',
});

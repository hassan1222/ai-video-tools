import { initImagePage } from '../assets/lib/image-page.js';
import { Cutout, share } from '../assets/lib/cutout.js';
import { blurRGBA, compositeBackground } from '../assets/lib/bg-blur.js';
import { resizeRGBA, resizePlane } from '../assets/lib/resample.js';

const SMALL_DEVICE = (navigator.deviceMemory ?? 8) <= 4 || /iPhone|iPad|Android/i.test(navigator.userAgent);
function blurred(h, amount) {
  if (h.cache?.amount === amount) return h.cache.rgba;
  const { orig } = h, k = Math.min(1, 1000 / Math.max(orig.width, orig.height)), w = Math.max(1, Math.round(orig.width * k)), ht = Math.max(1, Math.round(orig.height * k));
  const small = k < 1 ? resizeRGBA(orig.rgba, orig.width, orig.height, w, ht) : new Uint8ClampedArray(orig.rgba);
  blurRGBA(small, w, ht, amount * 0.006 * Math.max(w, ht));
  const full = k < 1 ? resizeRGBA(small, w, ht, orig.width, orig.height) : small;
  h.cache = { amount, rgba: full }; return full;
}
initImagePage({
  id: 'portrait', modelLabel: 'person finder', working: 'Finding the person', maxPixels: 60e6, liveMax: 4e6,
  open: async ({ onDownload }) => { const c = new Cutout(); await c.load(onDownload); return c; },
  async run({ img, pool, onProgress }) {
    onProgress?.(0.3);
    const k = Math.min(1, 1024 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
    const { prob } = await pool.cut((a, b) => resizeRGBA(img.rgba, img.width, img.height, a, b), w, h, { small: SMALL_DEVICE }); onProgress?.(1);
    return { orig: img, matte: k < 1 ? resizePlane(prob, w, h, img.width, img.height) : prob, found: share(prob) > 0.01 };
  },
  render(h, o) {
    const { orig } = h, out = new Uint8ClampedArray(orig.rgba.length);
    if (!h.found) { out.set(orig.rgba); return { rgba: out, width: orig.width, height: orig.height }; }
    compositeBackground(orig.rgba, blurred(h, Number(o.amount)), h.matte, out, { crisp: o.crisp });
    return { rgba: out, width: orig.width, height: orig.height };
  },
  title: (h) => (h.found ? 'Background blurred' : 'No person or object found'),
  summary: (h) => (h.found ? 'Drag the line to compare.' : 'We could not find a person or main object in this photo, so nothing was blurred. This tool works best with people.'),
  suffix: () => 'portrait',
});

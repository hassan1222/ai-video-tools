import { initImagePage } from '../assets/lib/image-page.js';
import { personMatte } from '../assets/lib/image-ai.js';
import { blurRGBA, compositeBackground } from '../assets/lib/bg-blur.js';
import { resizeRGBA } from '../assets/lib/resample.js';

function blurred(h, amount) {
  if (h.cache?.amount === amount) return h.cache.rgba;
  const { orig } = h, k = Math.min(1, 1000 / Math.max(orig.width, orig.height)), w = Math.max(1, Math.round(orig.width * k)), ht = Math.max(1, Math.round(orig.height * k));
  const small = k < 1 ? resizeRGBA(orig.rgba, orig.width, orig.height, w, ht) : new Uint8ClampedArray(orig.rgba);
  blurRGBA(small, w, ht, amount * 0.006 * Math.max(w, ht));
  const full = k < 1 ? resizeRGBA(small, w, ht, orig.width, orig.height) : small;
  h.cache = { amount, rgba: full }; return full;
}
initImagePage({
  id: 'portrait', model: 'modnet', modelLabel: 'person finder', working: 'Finding the person', maxPixels: 60e6, liveMax: 4e6,
  async run({ img, pool, onProgress }) {
    onProgress?.(0.3); const matte = await personMatte(pool, img); onProgress?.(1);
    let on = 0; for (let i = 0; i < matte.length; i += 7) if (matte[i] > 0.5) on++;
    return { orig: img, matte, found: on * 7 > matte.length * 0.01 };
  },
  render(h, o) {
    const { orig } = h, out = new Uint8ClampedArray(orig.rgba.length);
    if (!h.found) { out.set(orig.rgba); return { rgba: out, width: orig.width, height: orig.height }; }
    compositeBackground(orig.rgba, blurred(h, Number(o.amount)), h.matte, out, { crisp: o.crisp });
    return { rgba: out, width: orig.width, height: orig.height };
  },
  title: (h) => (h.found ? 'Background blurred' : 'No person found'),
  summary: (h) => (h.found ? 'Drag the line to compare.' : 'We could not find a person in this photo, so nothing was blurred. This tool works best with people.'),
  suffix: () => 'portrait',
});

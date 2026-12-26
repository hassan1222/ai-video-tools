import { initImagePage } from '../assets/lib/image-page.js';
import { upscale } from '../assets/lib/image-ai.js';
import { ImageError } from '../assets/lib/image-io.js';

const MAX_IN = 25e6, MAX_OUT = 100e6;
initImagePage({
  id: 'imgup', model: 'esrgan', modelLabel: 'enlarger', working: 'Enlarging', rerun: ['scale'], liveMax: 0,
  probe: () => ({ image: { data: Float32Array.from({ length: 3 * 128 * 128 }, (_, i) => 0.5 + 0.4 * Math.sin(i / 9)), dims: [1, 3, 128, 128] } }),
  check(img) { if (img.width * img.height > MAX_IN) return 'This photo is already very large (over 25 megapixels). Try a smaller one to enlarge.'; },
  onOpen(img, el) {
    const big = img.width * img.height * 16 > MAX_OUT, four = document.querySelector('[data-opt="scale"][data-val="4"]'), two = document.querySelector('[data-opt="scale"][data-val="2"]');
    four.disabled = big; four.title = big ? 'Too large for 4×. Try 2×.' : '';
    if (big) { two.setAttribute('aria-pressed', 'true'); four.setAttribute('aria-pressed', 'false'); }
  },
  slowNote: (img) => `${(img.width * img.height / 1e6).toFixed(0)} megapixels is a big photo. Enlarging it can take several minutes. You can leave this tab open and come back.`,
  async run({ img, opts, pool, onProgress, signal }) {
    const scale = Number(opts.scale) || 2;
    if (img.width * img.height * scale * scale > MAX_OUT) throw new ImageError('The enlarged photo would be too big for this browser. Choose 2× or a smaller photo.', 'too-big');
    return { scale, out: await upscale(pool, { ...img, scale, onProgress, signal }) };
  },
  render: (h) => h.out,
  title: () => 'Photo enlarged',
  summary: (h, o, s) => `${s.img.width} × ${s.img.height} → ${h.out.width} × ${h.out.height}`,
  suffix: (o) => `${o.scale}x`,
});

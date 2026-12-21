// Reads the text in a picture with Tesseract (Apache-2.0). The runtime, its WebAssembly core and the language file are loaded from a pinned CDN version
// the first time and kept by the browser; the picture itself never leaves the device.
const V = { lib: '5.1.1', core: '5.1.1', data: '1.0.0' };
const CDN = 'https://cdn.jsdelivr.net/npm';
export const LANGS = { eng: 'English', hin: 'Hindi', spa: 'Spanish', fra: 'French', deu: 'German', por: 'Portuguese', ita: 'Italian', ara: 'Arabic', rus: 'Russian' };
export const urls = (lang) => ({
  script: `${CDN}/tesseract.js@${V.lib}/dist/tesseract.min.js`,
  worker: `${CDN}/tesseract.js@${V.lib}/dist/worker.min.js`,
  core: `${CDN}/tesseract.js-core@${V.core}/`,
  lang: `${CDN}/@tesseract.js-data/${lang}@${V.data}/4.0.0_best_int`,
});

let loading = null;
export function loadLibrary() {
  if (globalThis.Tesseract) return Promise.resolve(globalThis.Tesseract);
  return (loading ??= new Promise((ok, fail) => {
    const s = document.createElement('script'); s.src = urls('eng').script; s.async = true;
    s.onload = () => (globalThis.Tesseract ? ok(globalThis.Tesseract) : fail(new Error('Failed to load the text reader')));
    s.onerror = () => { loading = null; fail(new Error('Failed to load the text reader (network)')); };
    document.head.append(s);
  }));
}

/** Very small pictures read badly, so they are enlarged first. Returns a canvas and the factor used. */
export function prepare(canvas) {
  const long = Math.max(canvas.width, canvas.height), k = long < 1100 ? Math.min(3, 1400 / long) : 1;
  if (k <= 1.05) return { canvas, k: 1 };
  const c = document.createElement('canvas'); c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, c.width, c.height); return { canvas: c, k };
}

/** @returns {Promise<{text:string, lines:{text:string,x0:number,y0:number,x1:number,y1:number,conf:number}[], confidence:number, words:number}>} boxes in the original picture's pixels */
export async function readText(canvas, { lang = 'eng', onStatus, signal } = {}) {
  const T = await loadLibrary(), u = urls(lang), { canvas: input, k } = prepare(canvas);
  let worker;
  const abort = () => { if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' }); };
  signal?.addEventListener('abort', () => worker?.terminate(), { once: true });
  worker = await T.createWorker(lang, 1, {
    workerPath: u.worker, corePath: u.core, langPath: u.lang, workerBlobURL: true, gzip: true,
    logger: (m) => onStatus?.(m),
  });
  try {
    abort();
    const r = await worker.recognize(input, {}, { blocks: true, text: true });
    abort();
    const data = r.data, lines = [];
    for (const b of data.blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) {
      const t = (l.text || '').trim(); if (t) lines.push({ text: t, x0: l.bbox.x0 / k, y0: l.bbox.y0 / k, x1: l.bbox.x1 / k, y1: l.bbox.y1 / k, conf: l.confidence });
    }
    const text = (data.text || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return { text, lines, confidence: data.confidence ?? 0, words: text ? text.split(/\s+/).length : 0 };
  } finally { await worker.terminate().catch(() => {}); }
}

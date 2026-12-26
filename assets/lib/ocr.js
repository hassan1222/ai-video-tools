// Reads the text in a picture. PP-OCRv5 (Apache-2.0) finds where text is, in documents and in photos, and reads most languages. Hindi and Arabic are read by
// Tesseract (Apache-2.0), which is better at them, but only where the finder saw text, so a photo without text gives no made-up words.
// The programs and language files are downloaded the first time and kept by the browser; the picture itself never leaves the device.
import { openModel } from './image-ai.js';
import { CHARS } from './ocr-chars.js';
import { findBoxes, decodeText, toLines, onText, covered } from './text-boxes.js';

const READER = { eng: 'latin', spa: 'latin', fra: 'latin', deu: 'latin', por: 'latin', ita: 'latin', rus: 'eslav' };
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

const pixels = (w, h, paint) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; paint(g); return g; };

/** Where is text? Boxes in the picture's own pixels. Big pictures get a second, closer look for small letters. */
async function find(pool, canvas) {
  const W = canvas.width, H = canvas.height, look = async (side) => {
    const long = Math.max(W, H), k = Math.min(side / long, 3), w = Math.max(32, Math.round((W * k) / 32) * 32), h = Math.max(32, Math.round((H * k) / 32) * 32), n = w * h;
    const px = pixels(w, h, (g) => g.drawImage(canvas, 0, 0, w, h)).getImageData(0, 0, w, h).data, x = new Float32Array(3 * n), M = [0.485, 0.456, 0.406], D = [0.229, 0.224, 0.225];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (px[i * 4 + 2 - c] / 255 - M[c]) / D[c];
    const map = (await pool.run({ [pool.inputs[0]]: { data: x, dims: [1, 3, h, w] } }))[pool.outputs[0]].data;
    return findBoxes(map, w, h).map((r) => ({ ...r, cx: (r.cx * W) / w, cy: (r.cy * H) / h, w: (r.w * W) / w, h: (r.h * H) / h }));
  };
  const boxes = await look(960);
  if (Math.max(W, H) > 1200) for (const r of await look(1536)) if (!covered(r, boxes) && !boxes.some((b) => covered(b, [r]))) boxes.push(r);
  return boxes;
}
/** Read one box. Tall boxes hold text that runs up or down: both ways are tried and the surer answer is kept. */
async function readBox(pool, canvas, r, chars) {
  const tall = r.h > r.w * 1.5, turns = tall ? [-Math.PI / 2, Math.PI / 2] : [0], w = tall ? r.h : r.w, h = tall ? r.w : r.h; let best = { text: '', conf: 0 };
  for (const turn of turns) {
    const fine = Math.min(1, 96 / h), iw = Math.max(4, Math.round(w * fine)), ih = Math.max(4, Math.round(h * fine)), a = r.angle + turn;
    const cut = pixels(iw, ih, (g) => { g.translate(iw / 2, ih / 2); g.scale(iw / w, ih / h); g.rotate(-a); g.translate(-r.cx, -r.cy); g.drawImage(canvas, 0, 0); });
    const S = 48, tw = Math.min(2400, Math.max(16, Math.round((S * w) / h))), full = Math.max(320, tw), px = pixels(tw, S, (g) => g.drawImage(cut.canvas, 0, 0, tw, S)).getImageData(0, 0, tw, S).data, x = new Float32Array(3 * S * full);
    for (let y = 0; y < S; y++) for (let i = 0; i < tw; i++) for (let c = 0; c < 3; c++) x[(c * S + y) * full + i] = px[(y * tw + i) * 4 + 2 - c] / 127.5 - 1;
    const o = (await pool.run({ [pool.inputs[0]]: { data: x, dims: [1, 3, S, full] } }))[pool.outputs[0]], got = decodeText(o.data, o.dims[1], o.dims[2], chars);
    if (got.conf > best.conf) best = got;
  }
  return best;
}

const pools = {};
/** Keeps a model ready between pictures. */
async function model(key, signal, onDownload) { return (pools[key] ??= openModel(key, { workers: 1, signal, onDownload }).catch((e) => { delete pools[key]; throw e; })); }
export function closeReader() { for (const k of Object.keys(pools)) { pools[k].then((p) => p.dispose(), () => {}); delete pools[k]; } }

/** @returns same as readWithTesseract */
export async function readText(canvas, { lang = 'eng', onStatus, signal } = {}) {
  const abort = () => { if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' }); }, reader = READER[lang];
  const got = [0, 0], tell = (i, share) => (f, cached) => { got[i] = f * share; if (!cached) onStatus?.({ status: 'downloading', progress: got[0] + got[1] }); };
  const finder = await model('textfind', signal, tell(0, reader ? 0.37 : 1)), words = reader ? await model(reader, signal, tell(1, 0.63)) : null; abort();
  onStatus?.({ status: 'recognizing text', progress: 0 });
  const boxes = await find(finder, canvas); abort();
  const pack = (lines) => { const text = lines.map((l) => l.text).join('\n'); return { text, lines, confidence: lines.length ? lines.reduce((a, l) => a + l.conf, 0) / lines.length : 0, words: text ? text.split(/\s+/).length : 0 }; };
  if (!boxes.length) return pack([]);
  if (!reader) return pack((await readWithTesseract(canvas, { lang, onStatus, signal })).lines.filter((l) => onText(l, boxes)));
  const items = []; let n = 0;
  for (const r of boxes) {
    const t = await readBox(words, canvas, r, CHARS[reader]); abort(); onStatus?.({ status: 'recognizing text', progress: ++n / boxes.length });
    if (t.conf >= 0.7 && /[\p{L}\p{N}]/u.test(t.text) && (t.text.length > 1 || t.conf > 0.9)) items.push({ r, ...t });
  }
  return pack(toLines(items).filter((l) => (l.text.match(/[\p{L}\p{N}]/gu) || []).length > 1 || l.conf > 98));     // a wheel or a lamp can look like a lone 0
}

/** @returns {Promise<{text:string, lines:{text:string,x0:number,y0:number,x1:number,y1:number,conf:number}[], confidence:number, words:number}>} boxes in the original picture's pixels */
async function readWithTesseract(canvas, { lang = 'eng', onStatus, signal } = {}) {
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

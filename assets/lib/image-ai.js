// The picture models: load one, run it, turn pictures into model input and back.
import { getModelBytes } from './model-store.js';
import { OnnxPool, defaultWorkers } from './onnx-pool.js';
import { MODELS } from './image-models.js';
import { runTiled } from './tiles.js';
import { resizeRGBA, resizePlane } from './resample.js';
import { rgbToLab, labToRgb } from './lab.js';
import { lookSize, markMask, exactMarks, fillMarks } from './scratches.js';
import * as plate from './plate-detect.js';

const abortErr = () => Object.assign(new Error('Cancelled'), { name: 'AbortError' });

/** Download (once) and start a model. onDownload(fraction, fromCache) reports the download. Returns an OnnxPool. */
export async function openModel(key, { onDownload, workers, signal } = {}) {
  const m = MODELS[key], total = m.files.reduce((a, f) => a + f.size, 0); let before = 0;
  const bytes = [];
  for (const f of m.files) {
    const b0 = before;
    bytes.push(await getModelBytes({ ...f, label: m.label }, { signal, onProgress: (p, cached) => onDownload?.((b0 + p * f.size) / total, cached) }));
    before += f.size;
  }
  if (signal?.aborted) throw abortErr();
  const pool = new OnnxPool(workers ?? m.workers ?? defaultWorkers(m.workerBytes ?? bytes[0].byteLength));
  try { await pool.load(bytes[0], m.files.filter((f) => f.external).map((f, i) => ({ path: f.external, data: bytes[m.files.indexOf(f)] }))); }
  catch (e) { pool.dispose(); throw e; }
  return pool;
}

const chwFeed = (name, data, h, w) => ({ [name]: { data, dims: [1, 3, h, w] } });

/** Real-ESRGAN: make the picture 4x, 2x or 1x (same size, sharper: it is enlarged 4x and averaged back down) as large. */
export async function upscale(pool, { rgba, width, height, scale = 4, onProgress, signal }) {
  const T = 128, M = 8, name = pool.inputs[0], f = 4 / scale, side = T * 4, out_ = T * scale;
  const infer = async (chw) => {
    const out = (await pool.run(chwFeed(name, chw, T, T)))[pool.outputs[0]].data;
    if (f === 1) return out;
    // average each f x f block of the 4x answer (clean, and uses less memory than keeping the 4x picture)
    const r = new Float32Array(3 * out_ * out_), k = f * f;
    for (let c = 0; c < 3; c++) for (let y = 0; y < out_; y++) for (let x = 0; x < out_; x++) {
      let sum = 0; for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) sum += out[c * side * side + (y * f + dy) * side + x * f + dx];
      r[c * out_ * out_ + y * out_ + x] = sum / k;
    }
    return r;
  };
  const data = await runTiled({ rgba, width, height, tile: T, margin: M, scale, infer, concurrency: pool.lanes ?? pool.size, onProgress, signal });
  return { rgba: data, width: width * scale, height: height * scale };
}

/** SCUNet: remove noise. Returns RGBA at the same size. */
export async function denoise(pool, { rgba, width, height, onProgress, signal }) {
  const T = 192, M = 12, name = pool.inputs[0];
  const infer = async (chw) => (await pool.run(chwFeed(name, chw, T, T)))[pool.outputs[0]].data;
  return { rgba: await runTiled({ rgba, width, height, tile: T, margin: M, scale: 1, infer, concurrency: pool.lanes ?? pool.size, onProgress, signal }), width, height };
}

/** DDColor: guess the colours. Returns the a/b planes (Float32, 512x512 each, concatenated) to be combined with the photo's own lightness. */
export async function colorizeAB(pool, { rgba, width, height }) {
  const S = 512, small = resizeRGBA(rgba, width, height, S, S), n = S * S, gray = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { const L = rgbToLab(small[i * 4], small[i * 4 + 1], small[i * 4 + 2])[0] / 100; gray[i] = gray[n + i] = gray[2 * n + i] = L; }
  const out = (await pool.run({ [pool.inputs[0]]: { data: gray, dims: [1, 3, S, S] } }))[pool.outputs[0]].data;
  return Float32Array.from(out);
}

/** Put the guessed colour onto the photo. `vivid` 0..2 (1 = as guessed). Returns RGBA at the photo's size. */
export function applyColor(rgba, width, height, ab, vivid = 1) {
  const S = 512, a = resizePlane(ab.subarray(0, S * S), S, S, width, height), b = resizePlane(ab.subarray(S * S), S, S, width, height);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const k = i * 4, L = rgbToLab(rgba[k], rgba[k + 1], rgba[k + 2])[0], [r, g, bl] = labToRgb(L, a[i] * vivid, b[i] * vivid);
    out[k] = r; out[k + 1] = g; out[k + 2] = bl; out[k + 3] = 255;
  }
  return out;
}

/** MODNet: how much of each pixel is the person (0..1). Returns the matte at the photo's own size. */
export async function personMatte(pool, { rgba, width, height }) {
  const short = 512, k = short / Math.min(width, height), cap = 1024 / Math.max(width, height), f = Math.min(k, cap);
  const w = Math.max(32, Math.round((width * f) / 32) * 32), h = Math.max(32, Math.round((height * f) / 32) * 32);
  const small = resizeRGBA(rgba, width, height, w, h), n = w * h, chw = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { chw[i] = (small[i * 4] / 255 - 0.5) / 0.5; chw[n + i] = (small[i * 4 + 1] / 255 - 0.5) / 0.5; chw[2 * n + i] = (small[i * 4 + 2] / 255 - 0.5) / 0.5; }
  const out = (await pool.run(chwFeed(pool.inputs[0], chw, h, w)))[pool.outputs[0]].data;
  return resizePlane(Float32Array.from(out), w, h, width, height);
}

/** YOLOX: find license plates. Returns [{x,y,w,h,score}] in the photo's pixels. */
export async function findPlates(pool, { rgba, width, height, threshold = 0.4 }) {
  const { scale, dw, dh } = plate.letterbox(width, height), S = plate.SIZE;
  const small = resizeRGBA(rgba, width, height, Math.max(1, dw), Math.max(1, dh)), canvas = new Uint8ClampedArray(S * S * 4);
  for (let i = 0; i < S * S; i++) { canvas[i * 4] = canvas[i * 4 + 1] = canvas[i * 4 + 2] = 114; canvas[i * 4 + 3] = 255; }
  for (let y = 0; y < dh; y++) canvas.set(small.subarray(y * dw * 4, (y + 1) * dw * 4), y * S * 4);
  const out = (await pool.run(chwFeed(pool.inputs[0], plate.toInput(canvas), S, S)))[pool.outputs[0]].data;
  return plate.decode(out, { scale, width, height, threshold });
}

/** D-FINE: find license plates in a photo. Returns [{x,y,w,h,score}] in the photo's pixels. */
async function findPhotoPlates(pool, { rgba, width, height, threshold }) {
  const S = plate.SIZE, n = S * S, small = resizeRGBA(rgba, width, height, S, S), x = new Float32Array(3 * n);     // this model wants the picture squeezed to a square
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = small[i * 4 + c] / 255;
  const out = await pool.run(chwFeed(pool.inputs[0], x, S, S));
  return plate.nms(plate.decodeQueries(out.scores.data, out.boxes.data, { width, height, threshold }), 0.35);
}

/** Plates in a big photo can be small, so for large photos also look at overlapping parts of it, zoomed in. */
export async function findPlatesDeep(pool, { rgba, width, height, threshold = 0.3, onProgress }) {
  let boxes = await findPhotoPlates(pool, { rgba, width, height, threshold });
  if (Math.max(width, height) <= 1200) return boxes;
  const cw = Math.round(width * 0.6), ch = Math.round(height * 0.6), xs = [0, width - cw], ys = [0, height - ch];
  let n = 0;
  for (const oy of ys) for (const ox of xs) {
    const crop = new Uint8ClampedArray(cw * ch * 4);
    for (let y = 0; y < ch; y++) crop.set(rgba.subarray(((oy + y) * width + ox) * 4, ((oy + y) * width + ox + cw) * 4), y * cw * 4);
    for (const b of await findPhotoPlates(pool, { rgba: crop, width: cw, height: ch, threshold })) boxes.push({ ...b, x: b.x + ox, y: b.y + oy });
    onProgress?.(++n / 4);
  }
  return plate.nms(boxes, 0.35);
}

/** Finds scratches, folds and dust in an old photo and paints over them, in place. Returns how many pixels were repaired. */
export async function repairScratches(pool, { rgba, width, height, onProgress }) {
  const look = async (short) => {
    const { w, h } = lookSize(width, height, short), px = resizeRGBA(rgba, width, height, w, h), x = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) x[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 127.5 - 1;
    return markMask((await pool.run({ [pool.inputs[0]]: { data: x, dims: [1, 1, h, w] } }))[pool.outputs[0]].data, w, h, width, height);
  };
  const seen = await look(384); onProgress?.(0.6); const far = await look(256); onProgress?.(0.8); for (let i = 0; i < far.length; i++) seen[i] |= far[i];
  const marks = exactMarks(rgba, width, height, seen, { keep: Math.min(width, height) <= 600 });
  return fillMarks(rgba, width, height, marks, Math.max(3, Math.round(Math.max(width, height) / 400)));
}

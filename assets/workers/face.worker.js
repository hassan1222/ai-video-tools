// Finds faces off the main thread. The model (YuNet, 233 KB) ships with the site; the runtime is loaded once from a pinned CDN version.
// Protocol: {type:'init'} -> {type:'ready'}   |   {type:'detect', id, bitmap, threshold} -> {type:'faces', id, faces}   |   {type:'error', id?, message}
import { SIZE, letterbox, toInput, decode } from '../lib/face-detect.js';
import { similarity, normalize } from '../lib/face-align.js';

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist';
let session = null, ort = null, canvas = null, ctx = null, rec = null, recCanvas = null, recCtx = null;

async function init() {
  if (session) return;
  ort = await import(`${ORT}/ort.wasm.min.mjs`);
  ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error';
  ort.env.wasm.wasmPaths = `${ORT}/`;
  const model = await (await fetch(new URL('../models/yunet.onnx', import.meta.url))).arrayBuffer();
  session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'], logSeverityLevel: 3 });
  canvas = new OffscreenCanvas(SIZE, SIZE); ctx = canvas.getContext('2d', { willReadFrequently: true });
}

async function detect(bitmap, threshold) {
  const { width, height } = bitmap, { scale, dw, dh } = letterbox(width, height);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, SIZE, SIZE); ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, dw, dh);
  bitmap.close?.();
  const input = new ort.Tensor('float32', toInput(ctx.getImageData(0, 0, SIZE, SIZE).data), [1, 3, SIZE, SIZE]);
  const res = await session.run({ input });
  const out = {}; for (const k of Object.keys(res)) out[k] = res[k].data;
  return decode(out, { scale, width, height, threshold });
}

/** A 128-number fingerprint of a face (SFace, loaded the first time it is needed). `kps` are the 5 landmarks in the bitmap's pixels. */
async function embed(bitmap, kps) {
  await init();
  if (!rec) {
    const model = await (await fetch(new URL('../models/sface-int8.onnx', import.meta.url))).arrayBuffer();
    rec = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'], logSeverityLevel: 3 });
    recCanvas = new OffscreenCanvas(112, 112); recCtx = recCanvas.getContext('2d', { willReadFrequently: true });
  }
  const { a, b, tx, ty } = similarity(kps);
  recCtx.setTransform(1, 0, 0, 1, 0, 0); recCtx.fillStyle = '#000'; recCtx.fillRect(0, 0, 112, 112);
  recCtx.imageSmoothingQuality = 'high'; recCtx.setTransform(a, b, -b, a, tx, ty); recCtx.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  const px = recCtx.getImageData(0, 0, 112, 112).data, n = 112 * 112, data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { data[i] = px[i * 4]; data[n + i] = px[i * 4 + 1]; data[2 * n + i] = px[i * 4 + 2]; }   // RGB order
  const out = await rec.run({ data: new ort.Tensor('float32', data, [1, 3, 112, 112]) });
  return normalize(out.fc1.data);
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') { await init(); self.postMessage({ type: 'ready' }); }
    else if (data.type === 'embed') self.postMessage({ type: 'embedding', id: data.id, embedding: await embed(data.bitmap, data.kps) });
    else if (data.type === 'detect') { await init(); self.postMessage({ type: 'faces', id: data.id, faces: await detect(data.bitmap, data.threshold ?? 0.6) }); }
  } catch (e) { self.postMessage({ type: 'error', id: data.id, message: String(e?.message || e) }); }
};

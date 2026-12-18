// Finds faces off the main thread. The model (YuNet, 233 KB) ships with the site; the runtime is loaded once from a pinned CDN version.
// Protocol: {type:'init'} -> {type:'ready'}   |   {type:'detect', id, bitmap, threshold} -> {type:'faces', id, faces}   |   {type:'error', id?, message}
import { SIZE, letterbox, toInput, decode } from '../lib/face-detect.js';

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist';
let session = null, ort = null, canvas = null, ctx = null;

async function init() {
  if (session) return;
  ort = await import(`${ORT}/ort.wasm.min.mjs`);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = `${ORT}/`;
  const model = await (await fetch(new URL('../models/yunet.onnx', import.meta.url))).arrayBuffer();
  session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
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

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') { await init(); self.postMessage({ type: 'ready' }); }
    else if (data.type === 'detect') { await init(); self.postMessage({ type: 'faces', id: data.id, faces: await detect(data.bitmap, data.threshold ?? 0.6) }); }
  } catch (e) { self.postMessage({ type: 'error', id: data.id, message: String(e?.message || e) }); }
};

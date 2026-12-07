// A stand-in for @huggingface/transformers used by the mocked suites. `mockSource(behaviour)` returns the module source that
// the CDN route serves, so each test can make downloads fail, inference crash, output loop, or run slowly - deterministically.
export function mockSource(b = {}) {
  return `
const B = ${JSON.stringify(b)};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0, sam = 0;
export const env = {};
export class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
export class RawImage { constructor(data, width, height, channels) { this.data = data; this.width = width; this.height = height; this.channels = channels; } }
async function download(cb) { if (!cb || !B.progress) return; for (let i = 1; i <= 5; i++) { await sleep(B.progressMs ?? 60); cb({ status: 'progress', file: 'model.onnx', loaded: i * 8e6, total: 40e6 }); } }
export async function pipeline(task, model, opts = {}) {
  await download(opts.progress_callback);
  if (B.failLoad) throw new Error(B.failLoad);
  await sleep(B.loadMs ?? 10);
  const fn = async (audio, o = {}) => {
    calls++;
    if ((B.failOnCall && calls === B.failOnCall) || (B.failFromCall && calls >= B.failFromCall)) throw new Error(B.failMessage ?? 'inference failed');
    await sleep(B.inferMs ?? 20);
    const dur = audio.length / 16000;
    if (B.loopText) return { chunks: [{ text: B.loopText, timestamp: [0, dur] }] };
    return { chunks: [{ text: ' caption ' + calls + ' [' + model + (o.language ? ' lang=' + o.language : '') + ']', timestamp: [0, Math.min(dur, 3)] }] };
  };
  fn.dispose = async () => {};
  return fn;
}
export const SamModel = { from_pretrained: async (m, o = {}) => {
  await download(o.progress_callback);
  if (B.failSam) throw new Error(B.failSam);
  await sleep(B.loadMs ?? 10);
  const model = async (inputs) => {
    sam++;
    if (B.failSamOnCall && sam === B.failSamOnCall) throw new Error(B.failSamMessage ?? 'decoder failed');
    await sleep(B.decodeMs ?? 15);
    const [x, y] = inputs.input_points.data, G = 256, masks = new Float32Array(3 * G * G);
    [10, 22, 44].forEach((r, k) => { for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) masks[k * G * G + j * G + i] = Math.hypot(i - x / 4, j - y / 4) < r ? 6 : -6; });
    return { pred_masks: { data: masks }, iou_scores: { data: new Float32Array([0.5, 0.9, 0.6]) } };
  };
  model.get_image_embeddings = async () => { await sleep(B.embedMs ?? 30); return { image_embeddings: {}, image_positional_embeddings: {} }; };
  return model;
} };
export const AutoProcessor = { from_pretrained: async () => async (image) => ({ pixel_values: {}, original_sizes: [[image.height, image.width]], reshaped_input_sizes: [[image.height, image.width]] }) };
`;
}

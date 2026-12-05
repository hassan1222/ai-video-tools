// Runs SlimSAM (Segment Anything, Apache-2.0) off the main thread.
// main -> worker: {type:'load'} | {type:'embed', id, rgba, width, height} | {type:'segment', id, points:[[x,y,label],...]}
// worker -> main: {type:'download', file, loaded, total} | {type:'ready'} | {type:'embedded', id, reshaped} |
//                 {type:'segmented', id, masks, scores, reshaped} | {type:'error', id?, message}
// Point coordinates are in the pixel space of the image given to 'embed'.

const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
const MODEL = 'Xenova/slimsam-77-uniform';

let lib, model, processor, embeds = null, reshaped = null, sent = null;

async function load() {
  lib = await import(TRANSFORMERS);
  lib.env.allowLocalModels = false;
  const progress_callback = (p) => {
    if (p.status === 'progress' && p.total) self.postMessage({ type: 'download', file: p.file, loaded: p.loaded, total: p.total });
  };
  model = await lib.SamModel.from_pretrained(MODEL, { dtype: 'q8', progress_callback });
  processor = await lib.AutoProcessor.from_pretrained(MODEL);
  self.postMessage({ type: 'ready' });
}

async function embed({ id, rgba, width, height }) {
  const rgb = new Uint8ClampedArray(width * height * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2]; }
  const image = new lib.RawImage(rgb, width, height, 3);
  const t0 = performance.now();
  const inputs = await processor(image);
  const t1 = performance.now();
  embeds = await model.get_image_embeddings(inputs);
  const t2 = performance.now();
  reshaped = inputs.reshaped_input_sizes[0];            // [height, width] of the picture inside SAM's 1024 square
  sent = { width, height };
  self.postMessage({ type: 'embedded', id, reshaped: { width: reshaped[1], height: reshaped[0] }, ms: { preprocess: t1 - t0, encoder: t2 - t1 } });
}

async function segment({ id, points }) {
  const [rh, rw] = reshaped;
  // Points arrive in the embedded image's pixels; SAM wants them in its resized (<=1024) pixels.
  const sx = rw / sent.width, sy = rh / sent.height;
  const coords = new Float32Array(points.length * 2);
  points.forEach(([x, y], i) => { coords[2 * i] = x * sx; coords[2 * i + 1] = y * sy; });
  const input_points = new lib.Tensor('float32', coords, [1, 1, points.length, 2]);
  const input_labels = new lib.Tensor('int64', BigInt64Array.from(points.map((p) => BigInt(p[2]))), [1, 1, points.length]);
  const t0 = performance.now();
  const out = await model({ ...embeds, input_points, input_labels });
  const decoderMs = performance.now() - t0;
  const masks = new Float32Array(out.pred_masks.data);   // 3 candidates x 256 x 256 logits (copy: tensor memory is reused)
  const scores = new Float32Array(out.iou_scores.data);
  self.postMessage({ type: 'segmented', id, masks, scores, reshaped: { width: rw, height: rh }, ms: { decoder: decoderMs } }, [masks.buffer]);
}

// One message at a time: an ONNX session must never run two inferences at once.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'load') await load();
      else if (data.type === 'embed') await embed(data);
      else if (data.type === 'segment') await segment(data);
    } catch (e) {
      self.postMessage({ type: 'error', id: data.id, message: String(e?.message || e) });
    }
  });
};

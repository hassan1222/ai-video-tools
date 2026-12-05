// Runs Whisper off the main thread so the page never freezes.
// Protocol (main -> worker): {type:'load'}  |  {type:'run', id, audio: Float32Array, language, task}
// Protocol (worker -> main): {type:'download', progress}  |  {type:'ready', device, model}  |
//                            {type:'result', id, chunks}  |  {type:'error', id?, message}

const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';

let asr = null;

async function hasWebGPU() {
  try { return !!(await navigator.gpu?.requestAdapter()); } catch { return false; }
}

async function load() {
  const { pipeline, env } = await import(TRANSFORMERS);
  env.allowLocalModels = false;
  const progress_callback = (p) => {
    if (p.status === 'progress' && p.total) self.postMessage({ type: 'download', file: p.file, loaded: p.loaded, total: p.total });
  };
  // Best case: GPU + the larger model. Otherwise a small quantised model on the CPU (WASM).
  if (await hasWebGPU()) {
    try {
      const model = 'onnx-community/whisper-base';
      asr = await pipeline('automatic-speech-recognition', model, {
        device: 'webgpu',
        dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
        progress_callback,
      });
      self.postMessage({ type: 'ready', device: 'webgpu', model });
      return;
    } catch (e) {
      console.warn('WebGPU Whisper failed, falling back to WASM', e);
    }
  }
  const model = 'Xenova/whisper-tiny';
  asr = await pipeline('automatic-speech-recognition', model, { progress_callback });
  self.postMessage({ type: 'ready', device: 'wasm', model });
}

async function run({ id, audio, language, task }) {
  const opts = { return_timestamps: true, chunk_length_s: 30 };
  if (language && language !== 'auto') opts.language = language;
  if (task === 'translate') opts.task = 'translate';
  const out = await asr(audio, opts);
  self.postMessage({ type: 'result', id, chunks: out.chunks ?? [{ text: out.text, timestamp: [0, null] }] });
}

// Messages are handled strictly one at a time: an ONNX session must never run two inferences at once.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'load') await load();
      else if (data.type === 'run') await run(data);
    } catch (e) {
      self.postMessage({ type: 'error', id: data.id, message: String(e?.message || e) });
    }
  });
};

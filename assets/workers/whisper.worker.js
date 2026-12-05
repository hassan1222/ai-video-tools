// Runs Whisper off the main thread so the page never freezes.
// Protocol (main -> worker): {type:'load'}  |  {type:'run', id, audio: Float32Array, language, task}
// Protocol (worker -> main): {type:'download', progress}  |  {type:'ready', device, model}  |
//                            {type:'result', id, chunks}  |  {type:'error', id?, message}

const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';

import { pickModel, isEnglishOnly, modelKey } from '../lib/whisper-models.js';

let asr = null, loadedKey = null, loadedModel = null;

async function hasWebGPU() {
  try { return !!(await navigator.gpu?.requestAdapter()); } catch { return false; }
}

async function load({ model: forcedModel, device: forcedDevice, dtype: forcedDtype, language } = {}) {
  const { pipeline, env } = await import(TRANSFORMERS);
  env.allowLocalModels = false;
  const progress_callback = (p) => {
    if (p.status === 'progress' && p.total) self.postMessage({ type: 'download', file: p.file, loaded: p.loaded, total: p.total });
  };
  const create = async (cfg) => {
    const key = modelKey(cfg);
    if (asr && loadedKey === key) { self.postMessage({ type: 'ready', device: cfg.device, model: cfg.model }); return; }   // already loaded
    if (asr) { try { await asr.dispose?.(); } catch { /* ignore */ } asr = null; }                                       // free the old model first
    asr = await pipeline('automatic-speech-recognition', cfg.model, { device: cfg.device, dtype: cfg.dtype, progress_callback });
    loadedKey = key; loadedModel = cfg.model;
    self.postMessage({ type: 'ready', device: cfg.device ?? 'wasm', model: cfg.model });
  };
  if (forcedModel) return create({ model: forcedModel, device: forcedDevice, dtype: forcedDtype });     // explicit choice (benchmarks)
  if (await hasWebGPU()) {
    try { return await create(pickModel({ gpu: true, language })); } catch (e) { console.warn('WebGPU Whisper failed, falling back to WASM', e); }
  }
  return create(pickModel({ gpu: false, language }));
}

async function run({ id, audio, language, task, gen = {} }) {
  const opts = { return_timestamps: true, chunk_length_s: 30 };
  // A loop must not run for hundreds of tokens: speech is at most ~10 tokens/second (incl. timestamp tokens).
  opts.max_new_tokens = Math.min(440, Math.ceil((audio.length / 16000) * 10) + 24);
  if (!isEnglishOnly(loadedModel)) {                    // English-only models reject language/task
    if (language && language !== 'auto') opts.language = language;
    if (task === 'translate') opts.task = 'translate';
  }
  Object.assign(opts, gen);                              // extra generation settings (benchmarks only)
  const out = await asr(audio, opts);
  self.postMessage({ type: 'result', id, chunks: out.chunks ?? [{ text: out.text, timestamp: [0, null] }] });
}

// Messages are handled strictly one at a time: an ONNX session must never run two inferences at once.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'load') await load(data);
      else if (data.type === 'run') await run(data);
    } catch (e) {
      self.postMessage({ type: 'error', id: data.id, message: String(e?.message || e) });
    }
  });
};

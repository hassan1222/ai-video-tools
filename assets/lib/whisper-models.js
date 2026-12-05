// Which Whisper model to use. Measured on 37 real LibriSpeech clips (CPU/WASM, quantised) in tests/bench/results/wer.json:
//   tiny.en 11.3% WER, 0.37x real time, 1.6 GB | base.en 12.2%, 0.68x, 2.4 GB | base (multilingual) 15.8%, 0.68x, 2.6 GB
//   tiny (multilingual) was both inaccurate (~28%) and prone to repetition loops, so it is no longer used.
export const GPU_MODEL = { model: 'onnx-community/whisper-base', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, device: 'webgpu' };
export const CPU_ENGLISH = { model: 'Xenova/whisper-tiny.en', device: 'wasm' };
export const CPU_MULTILINGUAL = { model: 'Xenova/whisper-base', device: 'wasm' };

/** @param {{gpu: boolean, language?: string}} o  language: 'auto' | 'english' | any Whisper language name */
export function pickModel({ gpu = false, language = 'auto' } = {}) {
  if (gpu) return { ...GPU_MODEL };
  return { ...(language === 'english' ? CPU_ENGLISH : CPU_MULTILINGUAL) };
}
/** English-only models reject the language / task options. */
export const isEnglishOnly = (model) => /\.en$/.test(model);
export const modelKey = (m) => `${m.model}|${m.device}|${JSON.stringify(m.dtype ?? null)}`;

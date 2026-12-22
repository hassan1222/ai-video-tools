// Runs a translation model off the main thread. One model is in memory at a time.
// main -> worker: {id, type:'load', model:{id,revision}} | {id, type:'run', text}
// worker -> main: {type:'download', file, loaded, total} | {id, type:'done', text?} | {id, type:'error', message}
const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
let pipe = null, loaded = null, queue = Promise.resolve();

async function load({ id, revision }) {
  if (loaded === id) return;
  const { pipeline, env } = await import(TRANSFORMERS); env.allowLocalModels = false;
  if (pipe) { try { await pipe.dispose(); } catch { /* ignore */ } pipe = null; loaded = null; }
  pipe = await pipeline('translation', id, { revision, dtype: 'q8', device: 'wasm', progress_callback: (p) => { if (p.status === 'progress' && p.total) self.postMessage({ type: 'download', file: p.file, loaded: p.loaded, total: p.total }); } });
  loaded = id;
}
async function run(text) {
  // One sentence at a time: in a batch the short ones are padded, and these small models then ramble on.
  const r = await pipe(text, { max_new_tokens: Math.min(400, 24 + Math.ceil(text.length * (/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(text) ? 3 : 0.9))) });
  return r[0].translation_text;
}
self.onmessage = ({ data }) => { queue = queue.then(async () => { try { const text = data.type === 'load' ? await load(data.model) : await run(data.text); self.postMessage({ id: data.id, type: 'done', text }); } catch (e) { self.postMessage({ id: data.id, type: 'error', message: String(e?.message || e) }); } }); };

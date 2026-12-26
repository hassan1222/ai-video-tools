// Starts a model on the graphics chip when that gives the right answers, otherwise on several processor cores.
import { OnnxPool, defaultWorkers } from './onnx-pool.js';
import { getModelBytes } from './model-store.js';
import { MODELS } from './image-models.js';

async function realGpu() { if (globalThis.__anyGpu) return true; try { const a = await navigator.gpu?.requestAdapter(); return !!a && !(a.info?.isFallbackAdapter ?? a.isFallbackAdapter); } catch { return false; } }

/** @param probe ()=>feeds, a small test input: the chip's answer is compared with the processor's before the chip is trusted */
export async function openFastPool(key, { probe, onProgress, signal, forceCpu = false } = {}) {
  const m = MODELS[key], total = m.files.reduce((a, f) => a + f.size, 0), bytes = []; let before = 0;
  for (const f of m.files) { const b0 = before; bytes.push(await getModelBytes({ ...f, label: m.label }, { signal, onProgress: (p, cached) => onProgress?.((b0 + p * f.size) / total, cached) })); before += f.size; }
  const model = bytes[0], external = m.files.flatMap((f, i) => (f.external ? [{ path: f.external, data: bytes[i] }] : []));
  const start = async (n, ep) => {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const pool = new OnnxPool(n), stop = () => pool.dispose(); signal?.addEventListener('abort', stop, { once: true });
    try { await pool.load(model, external.length ? external : undefined, { ep }); pool.device = ep === 'webgpu' ? 'gpu' : 'cpu'; pool.lanes = ep === 'webgpu' ? 2 : n; return pool; }
    catch (e) { pool.dispose(); if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); throw e; } finally { signal?.removeEventListener('abort', stop); }
  };
  if (!forceCpu && probe && await realGpu()) {
    let gpu = null, cpu = null;
    try {
      gpu = await start(1, 'webgpu'); cpu = await start(1, 'wasm');
      const [a, b] = await Promise.all([gpu.run(probe()), cpu.run(probe())]), x = a[gpu.outputs[0]].data, y = b[cpu.outputs[0]].data;
      let worst = 0; for (let i = 0; i < y.length; i++) worst = Math.max(worst, Math.abs(x[i] - y[i]) / (1 + Math.abs(y[i])));
      if (!(worst < 0.05)) throw new Error(`the graphics chip's answer is off by ${worst}`);
      cpu.dispose(); return gpu;
    } catch (e) { gpu?.dispose(); cpu?.dispose(); if (signal?.aborted) throw e; console.warn('WebGPU not used:', e?.message || e); }
  }
  return start(m.workers ?? defaultWorkers(m.workerBytes ?? model.byteLength), 'wasm');
}

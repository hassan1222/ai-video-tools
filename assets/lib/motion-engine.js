// Runs the motion model (RIFE): on the graphics chip (WebGPU) when that works, otherwise on several processor cores.
import { OnnxPool } from './onnx-pool.js';
import { MODELS } from './image-models.js';
import { getModelBytes } from './model-store.js';

/** A pattern moved 8 px to the right must come back as motion of about 4 px each way. Catches graphics drivers that give wrong answers. */
async function selfTest(pool, w, h) {
  const make = (dx) => {
    const d = new Float32Array(3 * w * h);
    for (let c = 0; c < 3; c++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[(c * h + y) * w + x] = 0.5 + 0.25 * Math.sin((x - dx) / 9 + c) + 0.2 * Math.sin(y / 7 + (x - dx) / 23);
    return d;
  };
  const m = await infer(pool, make(0), make(8), 0.5, w, h);
  let a = 0, b = 0, n = 0;
  for (let y = h >> 2; y < (h * 3) >> 2; y++) for (let x = w >> 2; x < (w * 3) >> 2; x++) { a += m[y * w + x]; b += m[(2 * h + y) * w + x]; n++; }
  return Math.abs(a / n + 4) < 1.5 && Math.abs(b / n - 4) < 1.5;
}

async function infer(pool, a, b, u, w, h) {
  const dims = [1, 3, h, w];      // copies: the pool hands its buffers to the worker, and each frame is used twice
  const r = await pool.run({ img0: { data: a.slice(), dims }, img1: { data: b.slice(), dims }, timestep: { data: new Float32Array([u]), dims: [1, 1, 1, 1] } });
  return r.motion.data;
}

export class MotionEngine {
  constructor(pool, w, h, device) { Object.assign(this, { pool, w, h, device }); this.lanes = device === 'gpu' ? 2 : pool.size; }
  /** @param size {(gpu:boolean)=>{w:number,h:number}} size of the small copy */
  static async open(size, { onProgress, signal, forceCpu = false } = {}) {
    const spec = MODELS.rife, model = await getModelBytes({ ...spec.files[0], label: spec.label }, { onProgress, signal });
    const start = async (n, dev) => {
      const { w, h } = size(dev === 'gpu'), pool = new OnnxPool(n), stop = () => pool.dispose();
      signal?.addEventListener('abort', stop, { once: true });
      try {
        await pool.load(model, undefined, { ep: dev === 'gpu' ? 'webgpu' : 'wasm', dims: { h, w } });
        if (dev === 'gpu' && !(await selfTest(pool, w, h))) throw new Error('The graphics chip gave a wrong answer in the self-test.');
        return new MotionEngine(pool, w, h, dev);
      } catch (e) { pool.dispose(); throw e; } finally { signal?.removeEventListener('abort', stop); }
    };
    let adapter = null; if (!forceCpu) try { adapter = await navigator.gpu?.requestAdapter(); } catch { /* no WebGPU */ }
    if (adapter && !(adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter)) {
      try { return await start(1, 'gpu'); } catch (e) { if (signal?.aborted) throw e; console.warn('WebGPU not used:', e?.message || e); }
    }
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    return start(Math.max(1, Math.min((navigator.hardwareConcurrency || 2) - 1, 4)), 'cpu');
  }
  /** Motion for the moment `u` between two small copies: planar [5,h,w] = dx,dy into the first frame, dx,dy into the second, share of the first. */
  motion(a, b, u) { return infer(this.pool, a, b, u, this.w, this.h); }
  dispose() { this.pool.dispose(); }
}

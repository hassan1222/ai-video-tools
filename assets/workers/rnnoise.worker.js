// Runs the RNNoise noise-suppression network (small neural net, WebAssembly) off the main thread.
// main -> worker: {type:'init'} | {type:'process', id, samples: Float32Array (48 kHz mono, length a multiple of 480), wet, gate}
// worker -> main: {type:'ready'} | {type:'done', id, out: Float32Array, vad: Float32Array (one speech score per 10 ms)} | {type:'error', id?, message}
import createModule from '../vendor/rnnoise-sync.js';

const FRAME = 480;                       // 10 ms at 48 kHz
let M = null, state = 0, buf = 0, gain = 1;

async function init() {
  M = await createModule(); await M.ready;
  state = M._rnnoise_create(0); buf = M._malloc(FRAME * 4);
}

function process({ samples, wet, gate }) {
  const n = samples.length, frames = n / FRAME, out = new Float32Array(n), vad = new Float32Array(frames), o = buf >> 2;
  for (let f = 0; f < frames; f++) {
    const base = f * FRAME;
    let h = M.HEAPF32;
    for (let k = 0; k < FRAME; k++) h[o + k] = samples[base + k] * 32768;    // the network expects 16-bit-sized values
    const v = M._rnnoise_process_frame(state, buf, buf);
    h = M.HEAPF32; vad[f] = v;
    const target = gate && v < 0.2 ? 0.25 : 1, next = gain + (target - gain) * 0.35, step = (next - gain) / FRAME;
    for (let k = 0; k < FRAME; k++) {
      const dry = samples[base + k], proc = h[o + k] / 32768;
      out[base + k] = (dry + (proc - dry) * wet) * (gain + step * k);
    }
    gain = next;
  }
  return { out, vad };
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') { await init(); self.postMessage({ type: 'ready' }); }
    else if (m.type === 'process') { const r = process(m); self.postMessage({ type: 'done', id: m.id, ...r }, [r.out.buffer, r.vad.buffer]); }
  } catch (err) { self.postMessage({ type: 'error', id: m.id, message: String(err?.message || err) }); }
};

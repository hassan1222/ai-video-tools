// A small pool of model workers. Big pictures are cut into tiles and the tiles run on several workers at once.
let next = 1;

export function defaultWorkers(modelBytes = 0) {
  const cores = navigator.hardwareConcurrency || 2;
  const byMemory = Math.max(1, Math.floor((navigator.deviceMemory >= 8 ? 480e6 : 450e6) / Math.max(1, modelBytes * 2)));   // a worker holds the model about twice; the noise remover (77 MB) gets a third worker on computers with plenty of memory
  return Math.max(1, Math.min(cores - 1, 4, byMemory));
}

const stopped = () => Object.assign(new Error('Stopped'), { name: 'AbortError' });
export class OnnxPool {
  constructor(size = 1) {
    this.size = size; this.pending = new Map(); this.queue = []; this.idle = [];
    this.workers = Array.from({ length: size }, () => {
      const w = new Worker(new URL('../workers/onnx.worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => this.#message(w, e.data);
      w.onerror = (e) => this.#fail(w, new Error(e.message || 'The model worker stopped.'));
      return w;
    });
    this.idle = [...this.workers];
  }
  #message(w, m) {
    const p = this.pending.get(m.id); if (!p) return;
    this.pending.delete(m.id);
    if (m.type === 'error') p.reject(new Error(m.message)); else p.resolve(m);
    if (p.isRun) { this.idle.push(w); this.#pump(); }
  }
  #fail(w, err) { for (const [id, p] of this.pending) if (p.worker === w) { this.pending.delete(id); p.reject(err); } }
  #send(w, msg, transfer, isRun) {
    const id = next++;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject, worker: w, isRun }); w.postMessage({ ...msg, id }, transfer || []); });
  }
  /** Load the same model into every worker. `model` is an ArrayBuffer; `external` is [{path, data}] for models with a separate weights file.
   *  `opts.ep: 'webgpu'` runs on the graphics chip; `opts.dims` fixes named sizes in the model ahead of time. */
  async load(model, external, opts) {
    const r = await Promise.all(this.workers.map((w) => this.#send(w, { type: 'load', model, external, ...opts }, null, false)));
    this.inputs = r[0].inputs; this.outputs = r[0].outputs; return r[0];
  }
  #pump() {
    while (this.idle.length && this.queue.length) {
      const w = this.idle.pop(), job = this.queue.shift();
      this.#send(w, { type: 'run', feeds: job.feeds }, job.transfer, true).then(job.resolve, job.reject);
    }
  }
  /** feeds: {name:{data:Float32Array, dims:number[]}}. The feed buffers are handed over (not copied). */
  run(feeds) {
    if (this.stopped) return Promise.reject(stopped());
    return new Promise((resolve, reject) => {
      this.queue.push({ feeds, transfer: Object.values(feeds).map((f) => f.data.buffer), resolve, reject });
      this.#pump();
    }).then((m) => m.outputs);
  }
  /** Stops everything. Work that was running or waiting is answered with an AbortError, so nobody waits forever. */
  dispose() { this.stopped = true; for (const w of this.workers) w.terminate(); for (const p of [...this.pending.values(), ...this.queue]) p.reject(stopped()); this.pending.clear(); this.queue = []; }
}

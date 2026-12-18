// Main-thread side of the face finder: one worker, a queue-free request/answer protocol.
import { createWorker } from './worker.js';

export class FaceFinder {
  constructor(workerUrl = new URL('../workers/face.worker.js', import.meta.url)) {
    this.worker = createWorker(workerUrl); this.next = 1; this.pending = new Map();
    this.ready = new Promise((ok, fail) => { this.pending.set('init', { ok, fail }); });
    this.worker.onmessage = ({ data }) => {
      const key = data.type === 'ready' ? 'init' : data.id ?? 'init', p = this.pending.get(key);
      if (!p) return; this.pending.delete(key);
      if (data.type === 'error') p.fail(new Error(data.message)); else p.ok(data.faces ?? data.embedding ?? true);
    };
    this.worker.onerror = (e) => { for (const p of this.pending.values()) p.fail(new Error(e.message || 'The face finder could not start.')); this.pending.clear(); };
    this.worker.postMessage({ type: 'init' });
  }
  /** @param {CanvasImageSource|ImageBitmap} source  @returns {Promise<{x,y,w,h,score}[]>} boxes in the source's pixels */
  async detect(source, threshold = 0.6) {
    await this.ready;
    const bitmap = source instanceof ImageBitmap ? source : await createImageBitmap(source);
    const id = this.next++;
    return new Promise((ok, fail) => { this.pending.set(id, { ok, fail }); this.worker.postMessage({ type: 'detect', id, bitmap, threshold }, [bitmap]); });
  }
  /** Fingerprint of one face. `kps` = its 5 landmarks (10 numbers) in the source's pixels. */
  async embed(source, kps) {
    await this.ready;
    const bitmap = source instanceof ImageBitmap ? source : await createImageBitmap(source);
    const id = this.next++;
    return new Promise((ok, fail) => { this.pending.set(id, { ok, fail }); this.worker.postMessage({ type: 'embed', id, bitmap, kps }, [bitmap]); });
  }
  terminate() { this.worker.terminate(); }
}

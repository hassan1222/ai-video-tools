// Main-thread wrapper around the SlimSAM worker.
import { createWorker } from './worker.js';
export class Segmenter {
  constructor(workerUrl) {
    this.workerUrl = workerUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.onDownload = null;
    this.failed = false;
    this._spawn();
  }

  _spawn() {
    this.worker = createWorker(this.workerUrl);
    this.worker.onmessage = ({ data }) => {
      if (data.type === 'download') this.onDownload?.(data);
      else if (data.type === 'ready') this._ready?.resolve();
      else if (data.type === 'embedded' || data.type === 'segmented') this.pending.get(data.id)?.resolve(data);
      else if (data.type === 'error') {
        const err = new Error(data.message);
        if (data.id && this.pending.has(data.id)) this.pending.get(data.id).reject(err); else this._ready?.reject(err);
      }
    };
    this.worker.onerror = (e) => {
      const err = new Error(e.message || 'The AI worker crashed.');
      this._ready?.reject(err);
      this.pending.forEach((p) => p.reject(err));
    };
  }

  load() {
    // A worker remembers a failed import for its whole life, so after a failed load the retry starts a fresh worker.
    if (this.failed) { this.worker.terminate(); this._spawn(); this.failed = false; this.ready = null; }
    if (!this.ready) {
      this.ready = new Promise((resolve, reject) => { this._ready = { resolve, reject }; });
      this.ready.catch(() => { this.ready = null; this.failed = true; });   // a failed download must be retryable, not remembered forever
      this.worker.postMessage({ type: 'load' });
    }
    return this.ready;
  }

  _call(msg, transfer) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...msg, id }, transfer);
    }).finally(() => this.pending.delete(id));
  }

  /** Study the picture once (the slow step). `rgba` is transferred. */
  async embed(rgba, width, height) { await this.load(); this.lastEmbed = this._call({ type: 'embed', rgba, width, height }, [rgba.buffer]); return this.lastEmbed; }

  /** Masks for the given points ([x, y, 1 = keep | 0 = not this]). Fast: the picture is already studied. */
  segment(points) { return this._call({ type: 'segment', points }); }

  terminate() { this.worker.terminate(); this.pending.forEach((p) => p.reject(new DOMException('Aborted', 'AbortError'))); }
}

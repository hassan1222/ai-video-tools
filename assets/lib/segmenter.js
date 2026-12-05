// Main-thread wrapper around the SlimSAM worker.
export class Segmenter {
  constructor(workerUrl) {
    this.worker = new Worker(workerUrl, { type: 'module' });
    this.nextId = 1;
    this.pending = new Map();
    this.onDownload = null;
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
    if (!this.ready) {
      this.ready = new Promise((resolve, reject) => { this._ready = { resolve, reject }; });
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
  async embed(rgba, width, height) { await this.load(); return this._call({ type: 'embed', rgba, width, height }, [rgba.buffer]); }

  /** Masks for the given points ([x, y, 1 = keep | 0 = not this]). Fast: the picture is already studied. */
  segment(points) { return this._call({ type: 'segment', points }); }

  terminate() { this.worker.terminate(); this.pending.forEach((p) => p.reject(new DOMException('Aborted', 'AbortError'))); }
}

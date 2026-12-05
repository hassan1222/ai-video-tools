// Main-thread wrapper around the Whisper worker plus the chunk loop that turns audio into live segments.
import { planChunks, trimToSpeech, WHISPER_SAMPLE_RATE } from './audio-chunks.js';
import { whisperChunksToSegments } from './captions-format.js';

export class Transcriber {
  constructor(workerUrl) {
    this.worker = new Worker(workerUrl, { type: 'module' });
    this.nextId = 1;
    this.pending = new Map();
    this.ready = null;
    this.onDownload = null;
    this.device = null;
    this.worker.onmessage = ({ data }) => {
      if (data.type === 'download') this.onDownload?.(data);
      else if (data.type === 'ready') { this.device = data.device; this.model = data.model; this._ready?.resolve(data); }
      else if (data.type === 'result') this.pending.get(data.id)?.resolve(data.chunks);
      else if (data.type === 'error') {
        const err = new Error(data.message);
        if (data.id && this.pending.has(data.id)) this.pending.get(data.id).reject(err);
        else this._ready?.reject(err);
      }
    };
    this.worker.onerror = (e) => {
      const err = new Error(e.message || 'The AI worker crashed.');
      this._ready?.reject(err);
      this.pending.forEach((p) => p.reject(err));
    };
  }

  /** Start downloading/loading the model. Safe to call early (e.g. while audio is being extracted). */
  load() {
    if (!this.ready) {
      this.ready = new Promise((resolve, reject) => { this._ready = { resolve, reject }; });
      this.worker.postMessage({ type: 'load' });
    }
    return this.ready;
  }

  _run(audio, opts) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ type: 'run', id, audio, ...opts }, [audio.buffer]);
    }).finally(() => this.pending.delete(id));
  }

  /**
   * Transcribe all of `samples` (16 kHz mono). Calls onSegments(allSegmentsSoFar) after each window and
   * onProgress(0..1). Silent windows are skipped. `signal` aborts between windows.
   */
  async transcribe(samples, { language = 'auto', task = 'transcribe', onSegments, onProgress, signal } = {}) {
    await this.load();
    const chunks = planChunks(samples, WHISPER_SAMPLE_RATE);
    const total = samples.length;
    const segments = [];
    for (const c of chunks) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      // Only the part of the window that contains speech goes to Whisper: faster, no hallucination on silence,
      // and caption times line up with the real speech instead of the window start.
      const speech = trimToSpeech(samples, c.start, c.end);
      if (speech) {
        const slice = samples.slice(speech.start, speech.end); // copy: it gets transferred to the worker
        const raw = await this._run(slice, { language, task });
        segments.push(...whisperChunksToSegments(raw, speech.start / WHISPER_SAMPLE_RATE, (speech.end - speech.start) / WHISPER_SAMPLE_RATE));
        onSegments?.(segments);
      }
      onProgress?.(c.end / total);
    }
    return segments;
  }

  terminate() {
    this.worker.terminate();
    this.pending.forEach((p) => p.reject(new DOMException('Aborted', 'AbortError')));
  }
}

// Main-thread wrapper around the Whisper worker plus the chunk loop that turns audio into live segments.
import { createWorker } from './worker.js';
import { planChunks, speechGain, applyGain, trimToSpeech, clampToSpeech, WHISPER_SAMPLE_RATE } from './audio-chunks.js';
import { whisperChunksToSegments } from './captions-format.js';

export class Transcriber {
  constructor(workerUrl) {
    this.workerUrl = workerUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.ready = null;
    this.failed = false;
    this.onDownload = null;
    this.device = null;
    this._spawn();
  }

  _spawn() {
    this.worker = createWorker(this.workerUrl);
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
  load(options = {}) {
    // A worker remembers a failed import for its whole life, so after a failed load the retry starts a fresh worker.
    if (this.failed) { this.worker.terminate(); this._spawn(); this.failed = false; this.ready = null; }
    const key = JSON.stringify([options.language ?? 'auto', options.model ?? null]);
    if (this.ready && this.loadedFor !== key) this.ready = null;       // language changed: the worker swaps the model
    if (!this.ready) {
      this.loadedFor = key;
      this.ready = new Promise((resolve, reject) => { this._ready = { resolve, reject }; });
      this.ready.catch(() => { this.ready = null; this.failed = true; });   // a failed download must be retryable, not remembered forever
      this.worker.postMessage({ type: 'load', ...options });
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
    // Use whatever model load() already started. Calling load() with no options here would look like a language change
    // and silently swap the English model for the multilingual one (found by the production-default benchmark).
    await (this.ready ?? this.load({ language }));
    applyGain(samples, speechGain(samples)); // very quiet recordings: bring speech up so it isn't gated out as silence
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
        const found = whisperChunksToSegments(raw, speech.start / WHISPER_SAMPLE_RATE, (speech.end - speech.start) / WHISPER_SAMPLE_RATE);
        segments.push(...clampToSpeech(found, speech.speechStart / WHISPER_SAMPLE_RATE, speech.speechEnd / WHISPER_SAMPLE_RATE));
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

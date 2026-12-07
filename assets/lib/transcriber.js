// Main-thread wrapper around the Whisper worker plus the chunk loop that turns audio into live segments.
import { createWorker } from './worker.js';
import { planChunks, speechGain, applyGain, trimToSpeech, clampToSpeech, speechRuns, uncoveredSpeech, WHISPER_SAMPLE_RATE } from './audio-chunks.js';
import { whisperChunksToSegments } from './captions-format.js';

class WhisperWorker {
  constructor(workerUrl, factory = createWorker) {
    this.workerUrl = workerUrl;
    this.factory = factory;
    this.crashed = false;
    this.nextId = 1;
    this.pending = new Map();
    this.ready = null;
    this.failed = false;
    this.onDownload = null;
    this.device = null;
    this._spawn();
  }

  _spawn() {
    this.worker = this.factory(this.workerUrl);
    this.crashed = false;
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
      this.crashed = true;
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

  /** Replace a crashed worker with a fresh one and load the model again. */
  revive(options = {}) {
    try { this.worker.terminate(); } catch { /* already gone */ }
    this.pending.forEach((p) => p.reject(new Error('The AI worker was restarted.'))); this.pending.clear();
    this.failed = false; this.ready = null; this._spawn();
    return this.load(options);
  }

  _run(audio, opts) {
    const id = this.nextId++;
    if (this.crashed) return Promise.reject(new Error('The AI worker crashed.'));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ type: 'run', id, audio, ...opts }, [audio.buffer]);
    }).finally(() => this.pending.delete(id));
  }

  terminate() {
    this.worker.terminate();
    this.pending.forEach((p) => p.reject(new DOMException('Aborted', 'AbortError')));
  }
}

/** How many Whisper workers to run side by side. GitHub Pages cannot send the headers that unlock multi-threaded WASM, so each
 *  worker is single-threaded and the cores are used by running several workers on different chunks of the audio. */
export function defaultWorkerCount(nav = globalThis.navigator) {
  // Measured (10 min of speech, 4 cores): 1 worker 164 s / 2.4 GB, 2 workers 90 s / 3.8 GB, 3 workers 67 s / 5.5 GB.
  // Every extra worker costs about 1.5 GB, so be conservative: 2 by default, 3 only on clearly big machines.
  const cores = nav?.hardwareConcurrency || 2, mem = nav?.deviceMemory;   // deviceMemory is capped at 8 and missing in Firefox/Safari
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(nav?.userAgent ?? '');
  if (mobile || cores < 4 || (mem != null && mem < 4)) return 1;
  if (cores >= 8 && mem != null && mem >= 8) return 3;
  return 2;
}

export class Transcriber {
  constructor(workerUrl, { maxWorkers = defaultWorkerCount(), minParallelSec = 45, workerFactory = createWorker } = {}) {
    this.workerUrl = workerUrl;
    this.workerFactory = workerFactory;
    this.maxWorkers = maxWorkers;
    this.minParallelSec = minParallelSec;
    this.main = new WhisperWorker(workerUrl, workerFactory);
    this.lastLoad = {};
    this.workersUsed = 1;
  }
  get onDownload() { return this.main.onDownload; }
  set onDownload(f) { this.main.onDownload = f; }
  get device() { return this.main.device; }
  get model() { return this.main.model; }
  get ready() { return this.main.ready; }

  /** Start downloading/loading the model. Safe to call early (e.g. while audio is being extracted). */
  load(options = {}) { this.lastLoad = options; return this.main.load(options); }

  /**
   * Transcribe all of `samples` (16 kHz mono). Calls onSegments(allSegmentsSoFar) after each window and
   * onProgress(0..1). Silent windows are skipped. `signal` aborts between windows. Long audio is split across several workers.
   */
  async transcribe(samples, { language = 'auto', task = 'transcribe', onSegments, onProgress, signal } = {}) {
    // Use whatever model load() already started. Calling load() with no options here would look like a language change
    // and silently swap the English model for the multilingual one (found by the production-default benchmark).
    await (this.main.ready ?? this.load({ language }));
    applyGain(samples, speechGain(samples)); // very quiet recordings: bring speech up so it isn't gated out as silence
    const total = samples.length;
    const jobs = planChunks(samples, WHISPER_SAMPLE_RATE).map((c) => ({ c, speech: trimToSpeech(samples, c.start, c.end), done: false, segs: [] }));
    const speechSec = jobs.reduce((n, j) => n + (j.speech ? (j.speech.end - j.speech.start) / WHISPER_SAMPLE_RATE : 0), 0);
    const todo = jobs.filter((j) => j.speech).length;

    let emitted = 0, firstError = null;
    const flush = () => {      // report progress and the finished prefix of the audio, in order
      while (emitted < jobs.length && jobs[emitted].done) emitted++;
      const out = []; for (let i = 0; i < emitted; i++) out.push(...jobs[i].segs);
      if (emitted > 0 || jobs.every((j) => j.done)) onSegments?.(out);
      onProgress?.(Math.min(1, jobs.filter((j) => j.done).reduce((n, j) => n + (j.c.end - j.c.start), 0) / total));
    };
    const sr = WHISPER_SAMPLE_RATE;
    /** Transcribe one stretch of audio (absolute sample range) and return segments in absolute seconds, clamped to the real speech inside it. */
    const transcribeRange = async (w, from, to, speechFrom, speechTo) => {
      const slice = samples.slice(from, to); // copy: it gets transferred to the worker
      const raw = await w._run(slice, { language, task });
      return clampToSpeech(whisperChunksToSegments(raw, from / sr, (to - from) / sr), speechFrom / sr, speechTo / sr);
    };
    /** The AI sometimes stops early inside a long window (music, a pause) and silently skips the rest. Find loud stretches nobody captioned and transcribe those again as short windows. */
    const fillGaps = async (w, j) => {
      // A caption that is empty, or stretches over many seconds with only a word or two, is the AI skimming over speech: treat its time as uncaptioned.
      const words = (t) => (String(t).match(/\S+/g) ?? []).length;
      let skimmed = 0;
      j.segs = j.segs.filter((s) => { const bad = words(s.text) === 0 || (s.end - s.start > 6 && words(s.text) / (s.end - s.start) < 0.9); if (bad) skimmed += s.end - s.start; return !bad; });
      const sp = j.speech, found = uncoveredSpeech(speechRuns(samples, sp.speechStart, sp.speechEnd).map(([a, b]) => [a / sr, b / sr]), j.segs);
      let budget = 12 + skimmed;      // seconds of extra work per window at most: music or noise that is loud but not speech must not make long files crawl
      const holes = found.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0])).filter(([a, b]) => (budget -= b - a) >= 0);
      for (const [a, b] of holes) {
        for (let from = a; from < b - 0.4; from += 8) {
          const to = Math.min(b, from + 8), s0 = Math.max(0, Math.floor((from - 1) * sr)), s1 = Math.min(samples.length, Math.floor((to + 1) * sr));
          const part = await transcribeRange(w, s0, s1, Math.floor(from * sr), Math.floor(to * sr));
          j.segs.push(...part); j.refilled = (j.refilled ?? 0) + part.length;
        }
      }
      j.segs.sort((x, y) => x.start - y.start);
    };
    // A queue instead of a fixed assignment: when a worker fails on a window (out of memory, crash), the window goes back and another worker
    // does it. Nothing is skipped silently: after three failed attempts the error is reported.
    const queue = jobs.map((_, i) => i); let inflight = 0, wake = null;
    const idle = () => new Promise((r) => { wake = r; setTimeout(r, 150); });
    const work = async (w, isMain) => {
      for (;;) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const idx = queue.shift();
        if (idx === undefined) { if (inflight === 0) return; await idle(); continue; }
        const j = jobs[idx]; inflight++;
        try {
          if (j.speech) {
            j.segs = await transcribeRange(w, j.speech.start, j.speech.end, j.speech.speechStart, j.speech.speechEnd);
            if (this.fillGaps !== false) await fillGaps(w, j);
          }
          j.done = true; flush();
        } catch (e) {
          if (e?.name === 'AbortError' || signal?.aborted) throw e;
          j.tries = (j.tries ?? 0) + 1; j.segs = [];
          if (j.tries >= 3) throw e;
          queue.push(idx);                                    // someone else (or this worker, once revived) tries again
          if (w.crashed) { if (isMain) await w.revive(this.lastLoad).catch(() => {}); else { w.dead = true; } }
        } finally { inflight--; wake?.(); }
        if (w.dead) return;
      }
    };

    const helpers = [];
    const wantHelpers = this.main.device === 'wasm' && todo >= 3 && speechSec >= this.minParallelSec ? Math.min(this.maxWorkers, todo) - 1 : 0;
    const helperRuns = [];
    for (let i = 0; i < wantHelpers; i++) {
      const h = new WhisperWorker(this.workerUrl, this.workerFactory); helpers.push(h);
      // The model is already in the browser cache after the first worker loaded it, so helpers start quickly; they join in as soon as they are ready.
      helperRuns.push(h.load(this.lastLoad).then(() => work(h, false)).catch((e) => { if (e?.name === 'AbortError') throw e; /* a helper that fails to start just means less parallelism */ }));
    }
    this.workersUsed = 1 + wantHelpers;
    try {
      await Promise.all([work(this.main, true), ...helperRuns]);
    } catch (e) { firstError = e; }
    finally { for (const h of helpers) h.terminate(); }
    if (firstError) throw firstError;
    return jobs.flatMap((j) => j.segs);
  }

  terminate() { this.main.terminate(); }
}

// The shared pipeline of the audio tools: decode a file piece by piece, run the noise network in a worker, and keep the results.
import { createWorker } from './worker.js';
import { readMono48k, Blocker, RATE } from './audio-stream.js';
import { float32ToInt16, wavBlob, PeakMeter, Biquad, rmsOf } from './dsp.js';
export { RATE };

const FRAME = 480, BLOCK = FRAME * 100 * 30;   // 30 s blocks, a whole number of 10 ms frames
const LATE = 2;                                 // the network answers 2 frames (20 ms) late; this is taken out again so the cleaned sound stays in step

export class NoiseWorker {
  constructor(url = new URL('../workers/rnnoise.worker.js', import.meta.url)) {
    this.w = createWorker(url); this.pending = new Map(); this.nextId = 1;
    this.ready = new Promise((res, rej) => { this._ready = res; this._fail = rej; });
    this.w.onmessage = ({ data: m }) => {
      if (m.type === 'ready') this._ready();
      else if (m.type === 'done') { this.pending.get(m.id)?.res(m); this.pending.delete(m.id); }
      else if (m.type === 'error') { if (m.id && this.pending.has(m.id)) { this.pending.get(m.id).rej(new Error(m.message)); this.pending.delete(m.id); } else this._fail(new Error(m.message)); }
    };
    this.w.onerror = (e) => { const err = new Error(e.message || 'The noise model could not start.'); this._fail(err); for (const p of this.pending.values()) p.rej(err); this.pending.clear(); };
    this.w.postMessage({ type: 'init' });
  }
  process(samples, opts) { const id = this.nextId++; return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.w.postMessage({ type: 'process', id, samples, ...opts }, [samples.buffer]); }); }
  terminate() { this.w.terminate(); }
}

/**
 * Process a whole file once. The result keeps the original audio and the cleaned audio (as Blob pieces, which the browser stores
 * outside the page's memory) plus a speech score per 10 ms, so the tools can change their settings afterwards without decoding again.
 * @returns { rate, start (seconds on the file's clock), samples, duration, orig: Blob[], proc: Blob[], pieceSamples: number[], vad: Float32Array, speechRms, peaksIn, peaksProc }
 */
export async function processFile(file, { onProgress, signal, worker = new NoiseWorker() } = {}) {
  const info = { duration: 0 };
  const orig = [], proc = [], pieceSamples = [], vads = [];
  let samples = 0, meterIn = null, meterOut = null, speechSum = 0, speechCount = 0;
  const pending = [];                                       // pieces handed to the worker, finished in order
  let held = null;                                          // the last answer, waiting for its final 20 ms from the next one
  const finish = async (job) => {
    const next = await job.p, last = held; held = { ...next, len: job.len }; if (!last) return;
    const shift = (a, b, n) => { const o = new Float32Array(a.length); o.set(a.subarray(n)); o.set(b.subarray(0, n), a.length - n); return o; };
    const r = { out: shift(last.out, next.out, LATE * FRAME), vad: shift(last.vad, next.vad, LATE) }, cleaned = r.out.subarray(0, last.len);
    vads.push(r.vad);
    for (let i = 0; i < r.vad.length; i++) if (r.vad[i] > 0.6) { speechSum += rmsOf(cleaned.subarray(i * FRAME, (i + 1) * FRAME)) ** 2; speechCount++; }
    (meterOut ??= new PeakMeter(Math.max(1, Math.round((info.duration || 1) * RATE)), 600)).add(cleaned);
    proc.push(new Blob([float32ToInt16(cleaned)])); pieceSamples.push(last.len); samples += last.len;
    onProgress?.(info.duration ? Math.min(0.99, samples / RATE / info.duration) : 0);
  };
  const blocker = new Blocker(BLOCK);
  const submit = async (block, len) => {
    (meterIn ??= new PeakMeter(Math.max(1, Math.round((info.duration || 1) * RATE)), 600)).add(block.subarray(0, len));
    orig.push(new Blob([float32ToInt16(block.subarray(0, len))]));
    const padLen = Math.ceil(len / FRAME) * FRAME; let send = block;
    if (padLen !== block.length) { send = new Float32Array(padLen); send.set(block.subarray(0, len)); }
    pending.push({ len, p: worker.process(send, { wet: 1, gate: false }) });
    while (pending.length > 2) await finish(pending.shift());
  };
  try {
    await worker.ready;
    for await (const piece of readMono48k(file, info, signal)) {
      if (signal?.aborted) throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
      for (const b of blocker.push(piece)) await submit(b, b.length);
    }
    const rest = blocker.flush(); if (rest) await submit(rest, rest.length);
    if (orig.length) pending.push({ len: 0, p: worker.process(new Float32Array(LATE * FRAME), { wet: 1, gate: false }) });
    while (pending.length) await finish(pending.shift());
  } finally { worker.terminate?.(); }
  if (!samples) throw Object.assign(new Error('no audio'), { code: 'no-audio' });
  const vad = new Float32Array(vads.reduce((n, v) => n + v.length, 0)); let at = 0; for (const v of vads) { vad.set(v, at); at += v.length; }
  return { rate: RATE, start: info.start ?? 0, samples, duration: samples / RATE, orig, proc, pieceSamples, vad, speechRms: speechCount ? Math.sqrt(speechSum / speechCount) : 0, peaksIn: meterIn?.peaks, peaksProc: meterOut?.peaks };
}

/**
 * Build the output WAV from a processed result.
 * @param o.wet 0..1 share of the cleaned sound (1 = fully cleaned, 0 = original)
 * @param o.gate quieten stretches with no speech
 * @param o.clarity cut rumble and lift the voice a little
 * @param o.normalize bring speech to a comfortable level (about -20 dB), never more than +12 dB
 */
export async function mixWav(result, { wet = 1, gate = false, clarity = false, normalize = false } = {}) {
  const hp = clarity ? new Biquad('highpass', RATE, 90, 0.707) : null, presence = clarity ? new Biquad('peaking', RATE, 3000, 0.9, 3) : null;
  let g = 1; const target = 0.1, speechGain = normalize && result.speechRms > 1e-5 ? Math.max(0.5, Math.min(4, target / result.speechRms)) : 1;
  let frame = 0; const parts = [], peaks = new PeakMeter(Math.max(1, result.samples), 600);
  for (let p = 0; p < result.orig.length; p++) {
    const n = result.pieceSamples[p], a = new Int16Array(await result.orig[p].arrayBuffer()), b = new Int16Array(await result.proc[p].arrayBuffer());
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) { const dry = a[i] / 32768, cl = b[i] / 32768; x[i] = dry + (cl - dry) * wet; }
    if (gate) for (let f = 0; f * FRAME < n; f++) {
      const v = result.vad[frame + f], t = v < 0.2 ? 0.25 : 1, next = g + (t - g) * 0.35, step = (next - g) / FRAME;
      for (let k = f * FRAME, e = Math.min(n, k + FRAME), j = 0; k < e; k++, j++) x[k] *= g + step * j;
      g = next;
    }
    frame += Math.ceil(n / FRAME);
    if (clarity) { hp.process(x); presence.process(x); }
    if (speechGain !== 1) for (let i = 0; i < n; i++) x[i] *= speechGain;
    peaks.add(x); parts.push(float32ToInt16(x));
  }
  return { blob: wavBlob(parts, result.samples, result.rate), peaks: peaks.peaks };
}

/** WAV of just the given time ranges of the original audio (a Blob slice of the saved pieces, nothing is decoded again). */
export function sliceWav(result, ranges) {
  const whole = new Blob(result.orig), parts = []; let n = 0;
  for (const { start, end } of ranges) {
    const a = Math.max(0, Math.round(start * result.rate)), b = Math.min(result.samples, Math.round(end * result.rate));
    if (b > a) { parts.push(whole.slice(a * 2, b * 2)); n += b - a; }
  }
  return new Blob([wavBlob([], n, result.rate), ...parts], { type: 'audio/wav' });
}

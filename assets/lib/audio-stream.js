// Reads any audio or video file as mono 48 kHz audio, a few seconds at a time, so long files never have to fit in memory at once.
// Primary path: mediabunny + the browser's decoder, streamed. Fallback: the browser's whole-file decoder (smaller files only).
import { Input, BlobSource, ALL_FORMATS, AudioSampleSink } from '../vendor/mediabunny.min.mjs';
import { LinearResampler } from './dsp.js';
import { MediaError, looksLikeMedia } from './audio-extract.js';

export const RATE = 48000;
const PIECE = RATE * 30;   // 30 s per piece handed on

/** Collects pieces and hands them on in blocks of exactly `size` samples (the rest comes out of flush()). */
export class Blocker {
  constructor(size) { this.size = size; this.buf = new Float32Array(size); this.n = 0; }
  *push(x) {
    let i = 0;
    while (i < x.length) {
      const take = Math.min(this.size - this.n, x.length - i);
      this.buf.set(x.subarray(i, i + take), this.n); this.n += take; i += take;
      if (this.n === this.size) { yield this.buf; this.buf = new Float32Array(this.size); this.n = 0; }
    }
  }
  flush() { if (!this.n) return null; const r = this.buf.subarray(0, this.n); this.buf = new Float32Array(this.size); this.n = 0; return r; }
}

/**
 * Async generator of Float32Array pieces (mono, 48 kHz). `info.duration` is filled in (seconds, best guess) as soon as it is known,
 * and `info.start` is the moment of the first sample. Samples follow the file's clock: what lies before 0 is left out (AAC has such a lead-in), and gaps are filled with silence.
 * Throws MediaError for files with no audio, empty files and files that cannot be read.
 */
export async function* readMono48k(file, info = {}, signal) {
  if (!file.size) throw new MediaError('empty', 'This file is empty (0 bytes), so there is nothing to read. Try another file.');
  let streamed = false;
  try {
    for await (const piece of viaStream(file, info, signal)) { streamed = true; yield piece; }
    return;
  } catch (err) {
    if (err instanceof MediaError && err.code === 'no-audio') throw err;
    if (err?.name === 'AbortError') throw err;
    if (streamed) throw new MediaError('unsupported', 'This file could not be read to the end. It may be damaged.');
    console.warn('Streaming read failed, trying the browser decoder:', err);
  }
  yield* viaWebAudio(file, info);
}

async function* viaStream(file, info, signal) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new MediaError('no-audio', 'This file has no audio track, so there is nothing to process.');
    if (!(await track.canDecode())) throw new MediaError('unsupported-codec', 'unsupported audio codec');
    try { info.duration = (await track.computeDuration()) || info.duration; } catch { /* unknown: filled in at the end */ }
    const sink = new AudioSampleSink(track);
    let rs = null, mix = null, at = null, pieces = new Blocker(PIECE);
    for await (const s of sink.samples()) {
      if (signal?.aborted) { s.close(); throw Object.assign(new Error('cancelled'), { name: 'AbortError' }); }
      const n = s.numberOfFrames, ch = s.numberOfChannels, skip = s.timestamp < 0 ? Math.min(n, Math.round(-s.timestamp * s.sampleRate)) : 0; if (skip === n) { s.close(); continue; }
      if (!rs) rs = new LinearResampler(s.sampleRate, RATE);
      if (!mix || mix.length < n) mix = new Float32Array(n);
      const mono = mix.subarray(0, n); mono.fill(0);
      const plane = new Float32Array(n);
      for (let c = 0; c < ch; c++) { s.copyTo(plane, { planeIndex: c, format: 'f32-planar' }); for (let i = 0; i < n; i++) mono[i] += plane[i] / ch; }
      const begin = s.timestamp + skip / s.sampleRate, gap = at === null ? 0 : begin - at; info.start ??= begin; at = begin + (n - skip) / s.sampleRate; s.close();
      if (gap > 0.03 && gap < 3600) for (let left = Math.round(gap * RATE); left > 0; left -= PIECE) for (const block of pieces.push(new Float32Array(Math.min(left, PIECE)))) yield block;
      const r = rs.process(mono.subarray(skip));
      for (const block of pieces.push(r)) yield block;
    }
    const rest = pieces.flush(); if (rest) yield rest;
  } finally { input.dispose?.(); }
}

async function* viaWebAudio(file, info) {
  if (file.size > 400e6) throw new MediaError('too-large', 'This file is too large for this browser to read. Try Chrome or Edge, or a smaller file.');
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctx) throw new MediaError('unsupported', "This browser can't read audio files here. Try the latest Chrome, Edge, Firefox or Safari.");
  const ctx = new Ctx({ sampleRate: RATE });
  try {
    const data = await file.arrayBuffer();
    if (!looksLikeMedia(new Uint8Array(data, 0, Math.min(data.byteLength, 200)))) throw new MediaError('unsupported', "This file couldn't be read. Is it an audio or video file? Try MP3, WAV, M4A, FLAC or MP4.");
    const buf = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new MediaError('unsupported', "This file couldn't be read. Is it an audio or video file? Try MP3, WAV, M4A, FLAC or MP4.")), Math.min(180_000, 10_000 + file.size / 20_000));
      const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
      try { Promise.resolve(ctx.decodeAudioData(data, done(resolve), done(reject))).then(done(resolve), done(reject)); } catch (e) { done(reject)(e); }
    });
    info.duration = buf.duration;
    const ch = buf.numberOfChannels, n = buf.length, mono = new Float32Array(n);
    for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / ch; }
    const out = buf.sampleRate === RATE ? mono : new LinearResampler(buf.sampleRate, RATE).process(mono);
    for (let i = 0; i < out.length; i += PIECE) yield out.slice(i, i + PIECE);
  } finally { ctx.close?.(); }
}

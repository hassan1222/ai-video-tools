// Pure audio helpers for Whisper: cut audio into <=30s windows at the quietest moment
// (so words are not sliced in half), and skip windows that are only silence
// (faster, and stops Whisper hallucinating text on silence).

export const WHISPER_SAMPLE_RATE = 16000;

/** Root-mean-square level (0..1) of samples[start, end). */
export function rms(samples, start = 0, end = samples.length) {
  let sum = 0;
  const n = Math.max(0, end - start);
  for (let i = start; i < end; i++) sum += samples[i] * samples[i];
  return n ? Math.sqrt(sum / n) : 0;
}

/**
 * Plan windows over `samples`. Each window is at most maxSec long. When a window has to be cut, the cut is
 * placed at the quietest 50 ms frame within the last `searchSec` seconds of the window.
 * Returns [{ start, end }] in sample indexes covering the whole input with no gaps.
 */
export function planChunks(samples, sampleRate = WHISPER_SAMPLE_RATE, { maxSec = 30, searchSec = 6, frameSec = 0.05 } = {}) {
  const n = samples.length;
  const max = Math.floor(maxSec * sampleRate);
  const search = Math.floor(searchSec * sampleRate);
  const frame = Math.max(1, Math.floor(frameSec * sampleRate));
  const chunks = [];
  let pos = 0;
  while (pos < n) {
    if (n - pos <= max) { chunks.push({ start: pos, end: n }); break; }
    const windowEnd = pos + max;
    // Measure every frame in the search area, then find the longest run of "quiet" frames and cut in its middle.
    // Cutting right at the edge of the silence would start the next window on top of the first word, which
    // Whisper tends to drop.
    const starts = [];
    const levels = [];
    for (let f = windowEnd - search; f + frame <= windowEnd; f += frame) { starts.push(f); levels.push(rms(samples, f, f + frame)); }
    const quiet = Math.max(Math.min(...levels) * 1.5, 0.002);
    let best = { len: 0, from: 0 };
    for (let i = 0; i < levels.length;) {
      if (levels[i] > quiet) { i++; continue; }
      let j = i;
      while (j < levels.length && levels[j] <= quiet) j++;
      if (j - i >= best.len) best = { len: j - i, from: i }; // `>=` prefers the later run: keeps windows long
      i = j;
    }
    const mid = starts[best.from] + Math.floor((best.len * frame) / 2);
    const cut = Math.min(windowEnd, Math.max(pos + frame, mid));
    chunks.push({ start: pos, end: cut });
    pos = cut;
  }
  return chunks;
}

/** True when no 50 ms frame in [start, end) reaches the speech threshold (about -42 dBFS). */
export function isSilent(samples, start = 0, end = samples.length, { threshold = 0.008, frameSec = 0.05, sampleRate = WHISPER_SAMPLE_RATE } = {}) {
  const frame = Math.max(1, Math.floor(frameSec * sampleRate));
  for (let f = start; f < end; f += frame) {
    if (rms(samples, f, Math.min(end, f + frame)) >= threshold) return false;
  }
  return true;
}

/**
 * Shrink [start, end) to the part that actually contains speech, plus `padSec` on each side (never beyond the
 * original bounds). Whisper stamps the first segment of a window at 0, so a window that opens with silence would
 * show its first caption early; trimming makes timestamps accurate and gives Whisper less to process.
 * Returns null when there is no speech.
 */
export function trimToSpeech(samples, start = 0, end = samples.length, { threshold = 0.008, frameSec = 0.05, padSec = 0.2, sampleRate = WHISPER_SAMPLE_RATE } = {}) {
  const frame = Math.max(1, Math.floor(frameSec * sampleRate));
  let first = -1, last = -1;
  for (let f = start; f < end; f += frame) {
    if (rms(samples, f, Math.min(end, f + frame)) >= threshold) { if (first < 0) first = f; last = Math.min(end, f + frame); }
  }
  if (first < 0) return null;
  const pad = Math.floor(padSec * sampleRate);
  return { start: Math.max(start, first - pad), end: Math.min(end, last + pad) };
}

/** Parse a 16-bit PCM WAV (as produced by mediabunny) into mono Float32 samples. Returns { samples, sampleRate }. */
export function parseWav(buffer) {
  const view = new DataView(buffer);
  const tag = (o) => String.fromCharCode(view.getUint8(o), view.getUint8(o + 1), view.getUint8(o + 2), view.getUint8(o + 3));
  if (buffer.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let off = 12, fmt = null, data = null;
  while (off + 8 <= buffer.byteLength) {
    const id = tag(off);
    const size = view.getUint32(off + 4, true);
    if (id === 'fmt ') {
      fmt = {
        format: view.getUint16(off + 8, true),
        channels: view.getUint16(off + 10, true),
        sampleRate: view.getUint32(off + 12, true),
        bits: view.getUint16(off + 22, true),
      };
    } else if (id === 'data') {
      data = { start: off + 8, size: Math.min(size, buffer.byteLength - (off + 8)) };
      break;
    }
    off += 8 + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('Malformed WAV file');
  if (fmt.bits !== 16 || fmt.format !== 1) throw new Error('Unsupported WAV format');
  const frames = Math.floor(data.size / (2 * fmt.channels));
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let acc = 0;
    for (let c = 0; c < fmt.channels; c++) acc += view.getInt16(data.start + (i * fmt.channels + c) * 2, true);
    samples[i] = acc / fmt.channels / 32768;
  }
  return { samples, sampleRate: fmt.sampleRate };
}

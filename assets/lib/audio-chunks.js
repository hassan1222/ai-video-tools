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
 * Shrink [start, end) to the part that contains speech, keeping `padSec` of lead-in and tail for the model.
 * The margin must be generous: with only ~0.2 s Whisper falls into repetition loops and invents text (measured:
 * 134% word error rate vs 26% for the same clips with a 1 s margin). Returns null when there is no speech, otherwise
 * { start, end } (the padded range to transcribe) and { speechStart, speechEnd } (the real speech, for timing).
 */
export function trimToSpeech(samples, start = 0, end = samples.length, { threshold = 0.008, frameSec = 0.05, padSec = 1.0, sampleRate = WHISPER_SAMPLE_RATE } = {}) {
  const frame = Math.max(1, Math.floor(frameSec * sampleRate));
  let first = -1, last = -1;
  for (let f = start; f < end; f += frame) {
    if (rms(samples, f, Math.min(end, f + frame)) >= threshold) { if (first < 0) first = f; last = Math.min(end, f + frame); }
  }
  if (first < 0) return null;
  const pad = Math.floor(padSec * sampleRate);
  return { start: Math.max(start, first - pad), end: Math.min(end, last + pad), speechStart: first, speechEnd: last };
}

/**
 * Whisper stamps the first caption of a window at 0 even when the window opens with silence. Pull every caption
 * back inside [speechStart, speechEnd] (seconds, plus a little slack) so captions never show over silence.
 */
export function clampToSpeech(segments, speechStart, speechEnd, slack = 0.15) {
  const lo = speechStart - slack, hi = speechEnd + slack, r = (x) => Math.round(x * 1e6) / 1e6;
  return segments.map((s) => {
    const start = Math.max(s.start, lo);
    return { ...s, start: r(start), end: r(Math.max(start + 0.05, Math.min(s.end, hi))) };
  });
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

/**
 * Gain that brings very quiet SPEECH up to a normal level so the silence gate and Whisper can hear it.
 * Never attenuates. Quiet stationary noise (no loud/quiet modulation like syllables) is left alone so it
 * is not boosted into hallucinated text.
 */
export function speechGain(samples, { sampleRate = WHISPER_SAMPLE_RATE, targetRms = 0.08, maxGain = 100, minDynamic = 3 } = {}) {
  const frame = Math.max(1, Math.round(0.05 * sampleRate));
  const levels = [];
  for (let i = 0; i + frame <= samples.length; i += frame) levels.push(rms(samples, i, i + frame));
  if (levels.length < 4) return 1;
  levels.sort((a, b) => a - b);
  const p10 = levels[Math.floor(levels.length * 0.1)];
  const p95 = levels[Math.min(levels.length - 1, Math.floor(levels.length * 0.95))];
  if (p95 >= targetRms * 0.5 || p95 < 1e-5) return 1;
  if (p95 / Math.max(p10, 1e-6) < minDynamic) return 1;
  return Math.min(maxGain, targetRms / p95);
}

export function applyGain(samples, g) {
  if (g === 1) return;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] * g;
    samples[i] = v > 1 ? 1 : v < -1 ? -1 : v;
  }
}

/**
 * Stretches of [start, end) that are loud enough to be speech, in sample indexes. Stretches closer than `mergeGap` seconds are joined,
 * ones shorter than `minSec` are dropped.
 */
export function speechRuns(samples, start = 0, end = samples.length, { threshold = 0.008, frameSec = 0.05, mergeGap = 0.6, minSec = 0.3, sampleRate = WHISPER_SAMPLE_RATE } = {}) {
  const frame = Math.max(1, Math.floor(frameSec * sampleRate)), gap = Math.floor(mergeGap * sampleRate), runs = [];
  for (let f = start; f < end; f += frame) {
    if (rms(samples, f, Math.min(end, f + frame)) < threshold) continue;
    const e = Math.min(end, f + frame), last = runs[runs.length - 1];
    if (last && f - last[1] <= gap) last[1] = e; else runs.push([f, e]);
  }
  return runs.filter(([a, b]) => b - a >= minSec * sampleRate);
}

/**
 * Parts of the speech runs that no caption covers (all in seconds). A caption "covers" its own time span plus `slack` on both sides.
 * Only holes of at least `minSec` are reported: those are where the AI skipped speech.
 */
export function uncoveredSpeech(runsSec, segments, { slack = 0.4, minSec = 2 } = {}) {
  const cov = segments.map((s) => [s.start - slack, s.end + slack]).sort((a, b) => a[0] - b[0]);
  const holes = [];
  for (const [a, b] of runsSec) {
    let cur = a;
    for (const [cs, ce] of cov) {
      if (ce <= cur) continue;
      if (cs >= b) break;
      if (cs > cur) holes.push([cur, Math.min(cs, b)]);
      cur = Math.max(cur, ce);
      if (cur >= b) break;
    }
    if (cur < b) holes.push([cur, b]);
  }
  return holes.filter(([a, b]) => b - a >= minSec);
}

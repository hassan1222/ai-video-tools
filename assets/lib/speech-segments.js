// Turns the per-frame "is this speech?" scores from the noise model into time ranges to keep, and writes them out.

/**
 * @param vad Float32Array of scores 0..1, one per frame
 * @param opts.frameSec length of one frame (RNNoise: 10 ms)
 * @param opts.threshold score above which a frame counts as speech
 * @param opts.minSpeech speech shorter than this (seconds) is dropped as a click or cough
 * @param opts.pad seconds of quiet kept before and after each stretch of speech (so words are never clipped)
 * @param opts.mergeGap stretches closer together than this (seconds) are joined
 * @param opts.duration total length in seconds (to stop padding at the ends)
 * @returns [{start, end}] in seconds, sorted, not overlapping
 */
export function segmentsFromVad(vad, { frameSec = 0.01, threshold = 0.5, minSpeech = 0.25, pad = 0.3, mergeGap = 0.4, duration = vad.length * frameSec } = {}) {
  const runs = []; let s = -1;
  for (let i = 0; i <= vad.length; i++) {
    const on = i < vad.length && vad[i] >= threshold;
    if (on && s < 0) s = i;
    if (!on && s >= 0) { runs.push([s * frameSec, i * frameSec]); s = -1; }
  }
  const joined = [];
  for (const r of runs) { const last = joined.at(-1); if (last && r[0] - last[1] <= mergeGap) last[1] = r[1]; else joined.push([...r]); }
  const out = [];
  for (const [a, b] of joined) {
    if (b - a < minSpeech) continue;
    const st = Math.max(0, a - pad), en = Math.min(duration, b + pad), last = out.at(-1);
    if (last && st <= last.end) last.end = Math.max(last.end, en); else out.push({ start: st, end: en });
  }
  return out;
}
export const keptSeconds = (segs) => segs.reduce((n, s) => n + (s.end - s.start), 0);

export function formatClock(sec) {
  const t = Math.max(0, Math.round(sec)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export const toCsv = (segs) => 'start_seconds,end_seconds,start,end\n' + segs.map((s) => `${s.start.toFixed(2)},${s.end.toFixed(2)},${formatClock(s.start)},${formatClock(s.end)}`).join('\n') + '\n';

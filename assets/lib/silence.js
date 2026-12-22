// Pure logic of the silence remover: which parts stay, and where every moment lands in the shorter video.
import { segmentsFromVad } from './speech-segments.js';

/**
 * @param vad speech scores (one per 10 ms) of the sound track
 * @param o.minPause pauses shorter than this (seconds) stay
 * @param o.pad quiet kept on each side of the talking
 * @param o.offset second in the video at which the sound starts
 * @param o.duration length of the video
 */
export function planKeep(vad, { minPause = 0.5, pad = 0.15, offset = 0, duration }) {
  const segs = segmentsFromVad(vad, { pad: 0, mergeGap: Math.max(minPause, 2 * pad), minSpeech: 0.15, duration: vad.length * 0.01 }), out = [];
  for (const s of segs) {
    const a = Math.max(0, s.start + offset - pad), b = Math.min(duration, s.end + offset + pad), last = out.at(-1);
    if (b - a < 0.05) continue;
    if (last && a <= last.end) last.end = Math.max(last.end, b); else out.push({ start: a, end: b });
  }
  let at = 0; for (const s of out) { s.at = at; at += s.end - s.start; }
  return out;
}
/** The first kept part that ends after t (binary search). */
export function partAfter(keep, t) { let lo = 0, hi = keep.length; while (lo < hi) { const m = (lo + hi) >> 1; if (keep[m].end > t) hi = m; else lo = m + 1; } return keep[lo] ?? null; }
/** Where the frame a..b goes: { start, duration } in the new video, or null when it is cut. */
export function moveFrame(keep, a, b) {
  const p = partAfter(keep, a); if (!p || p.start >= b) return null;
  const s = Math.max(a, p.start), e = Math.min(b, p.end); return e - s > 0.004 ? { start: p.at + s - p.start, duration: e - s } : null;
}
export const total = (keep) => { const l = keep.at(-1); return l ? l.at + l.end - l.start : 0; };

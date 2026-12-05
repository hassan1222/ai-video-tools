// Pure caption logic: cleaning Whisper output, splitting it into readable cues,
// and serialising to SRT / VTT / TXT. No DOM, no browser APIs -> unit-testable in Node.

const pad = (n, w = 2) => String(n).padStart(w, '0');

export function formatTimestamp(seconds, sep) {
  const ms = Math.round(Math.max(0, Number(seconds) || 0) * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms % 1000, 3)}`;
}
export const srtTime = (s) => formatTimestamp(s, ',');
export const vttTime = (s) => formatTimestamp(s, '.');

// Whisper emits these for silence / music. They are not speech.
const NON_SPEECH = /^[\[(♪*\s]*(blank[_ ]audio|silence|music|applause|laughter|noise|inaudible)[\])♪*\s.]*$/i;
// A whole segment that is only a sound tag such as "[wind blowing]", "(clears throat)", "*sighs*" or "♪ la la ♪".
const SOUND_TAG = /^\s*[\[(*♪][^\])*♪]{0,40}[\])*♪]\s*[.]?\s*$/;

/**
 * Whisper (especially the small models) sometimes gets stuck repeating one phrase INSIDE a single segment, which
 * floods the captions with the same words (measured: one 7 s clip produced ~300 extra words). Cut such loops back to
 * one copy. A long phrase (12-80 chars) must repeat 3+ times, a short one 5+ times, so natural repeats are kept.
 */
export function collapseRepeats(text) {
  const once = (t, min, max, runs) => {
    const m = new RegExp(`(.{${min},${max}}?)(?:\\1){${runs - 1},}`, 'su').exec(t);
    if (!m) return t;
    const g = m[1], end = m.index + m[0].length, rest = t.slice(end);
    // Loops usually stop mid-phrase (token limit): if what is left is just the start of the phrase again, drop it too.
    let k = 0; while (k < rest.length && k < g.length && rest[k] === g[k]) k++;
    return t.slice(0, m.index) + g + t.slice(end + (rest.length > 0 && k === rest.length ? k : 0));
  };
  let t = text, prev;
  for (let i = 0; i < 20 && t !== prev; i++) { prev = t; t = once(once(t, 12, 80, 3), 2, 11, 5); }
  return t === text ? text : t.trimEnd();
}

/** Trim, drop empty / non-speech segments, collapse runaway repeats, fix ordering. */
export function cleanSegments(segments) {
  const out = [];
  let repeats = 0;
  const sorted = segments
    .map((s) => ({ start: Number(s.start), end: Number(s.end), text: collapseRepeats(String(s.text ?? '').replace(/\s+/g, ' ').trim()).trim() }))
    .filter((s) => Number.isFinite(s.start) && s.text && !NON_SPEECH.test(s.text) && !SOUND_TAG.test(s.text))
    .sort((a, b) => a.start - b.start);
  for (const s of sorted) {
    if (!Number.isFinite(s.end) || s.end < s.start) s.end = s.start;
    const prev = out[out.length - 1];
    if (prev && prev.text.toLowerCase() === s.text.toLowerCase()) {
      // Whisper sometimes loops on one phrase. Allow a genuine repeat, drop the rest.
      if (++repeats >= 2) continue;
    } else repeats = 0;
    out.push(s);
  }
  return out;
}

/** Break text into at most two balanced lines of roughly maxChars each. */
export function wrapLines(text, maxChars = 42) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= maxChars) return t;
  const mid = t.length / 2;
  let best = -1;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === ' ' && (best === -1 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  }
  if (best === -1) return t;
  return t.slice(0, best) + '\n' + t.slice(best + 1);
}

const SENTENCE_END = /[.!?…。！？]["')\]]?$/;
const CLAUSE_END = /[,;:，、]["')\]]?$/;

// Split one segment's words into groups no longer than maxLen characters, preferring sentence/clause breaks.
function groupWords(words, maxLen) {
  const groups = [];
  let cur = [];
  let len = 0;
  const flush = () => { if (cur.length) groups.push(cur); cur = []; len = 0; };
  for (const w of words) {
    const add = (cur.length ? 1 : 0) + w.length;
    if (cur.length && len + add > maxLen) flush();
    cur.push(w);
    len += (cur.length > 1 ? 1 : 0) + w.length;
    if (SENTENCE_END.test(w) && len >= maxLen * 0.4) flush();
    else if (CLAUSE_END.test(w) && len >= maxLen * 0.75) flush();
  }
  flush();
  return groups;
}

/**
 * Turn raw segments into subtitle cues: <= 2 lines of ~maxChars, <= maxDuration seconds,
 * timed proportionally to character count within each segment.
 */
export function splitIntoCues(segments, { maxChars = 42, maxDuration = 6 } = {}) {
  const cues = [];
  for (const seg of segments) {
    const words = seg.text.split(' ').filter(Boolean);
    if (!words.length) continue;
    let groups = groupWords(words, maxChars * 2);
    // Each group "owns" its characters plus one separator, so the weights of any grouping always sum to
    // text.length + 1 and the same per-character time applies both when checking and when allocating.
    const total = Math.max(seg.end - seg.start, 0.001);
    const text = words.join(' ');
    const perChar = total / (text.length + 1);
    const weight = (g) => g.join(' ').length + 1;
    // Enforce max duration by halving over-long groups until they fit.
    const fit = (g) => {
      if (weight(g) * perChar <= maxDuration || g.length < 2) return [g];
      const half = Math.ceil(g.length / 2);
      return [...fit(g.slice(0, half)), ...fit(g.slice(half))];
    };
    groups = groups.flatMap(fit);
    let t = seg.start;
    groups.forEach((g, i) => {
      const end = i === groups.length - 1 ? seg.end : t + weight(g) * perChar;
      cues.push({ start: t, end, text: wrapLines(g.join(' '), maxChars) });
      t = end;
    });
  }
  return cues;
}

/** Make cues readable: minimum on-screen time, no overlaps. */
export function fixTiming(cues, { minDuration = 1.0, gap = 0.04 } = {}) {
  const out = cues.map((c) => ({ ...c }));
  for (let i = 0; i < out.length; i++) {
    const c = out[i];
    const next = out[i + 1];
    if (c.end - c.start < minDuration) c.end = c.start + minDuration;
    if (next) {
      const limit = next.start - gap;
      if (c.end > limit) c.end = Math.max(c.start + 0.05, limit);
      if (c.end > next.start) next.start = c.end;               // no room left: move the next cue later rather than overlap
    }
    c.start = Math.round(c.start * 1000) / 1000;
    c.end = Math.round(c.end * 1000) / 1000;
  }
  return out;
}

/** Full pipeline: raw Whisper segments -> final cues. */
export function buildCues(segments, opts = {}) {
  return fixTiming(splitIntoCues(cleanSegments(segments), opts), opts);
}

/**
 * transformers.js returns chunks like { text, timestamp: [start, end|null] } relative to the audio it was given.
 * Convert to absolute segments by adding the chunk offset (seconds).
 */
export function whisperChunksToSegments(chunks, offset = 0, audioDuration = Infinity) {
  return (chunks || []).map((c) => {
    const [s, e] = c.timestamp || [0, null];
    const start = (s ?? 0) + offset;
    const end = (e == null ? audioDuration : e) + offset;
    return { start, end: Math.max(end, start), text: c.text };
  });
}

export const toSrt = (cues) =>
  cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');

export const toVtt = (cues) =>
  'WEBVTT\n\n' + cues.map((c) => `${vttTime(c.start)} --> ${vttTime(c.end)}\n${c.text}\n`).join('\n');

/** Plain transcript; a new paragraph starts after a pause of paragraphGap seconds. */
export function toTxt(cues, paragraphGap = 2) {
  let out = '';
  cues.forEach((c, i) => {
    const text = c.text.replace(/\s*\n\s*/g, ' ');
    if (i === 0) out = text;
    else out += (c.start - cues[i - 1].end > paragraphGap ? '\n\n' : ' ') + text;
  });
  return out + (out ? '\n' : '');
}

/** The cue visible at time t, or null. Cues must be sorted and non-overlapping. */
export function activeCue(cues, t) {
  let lo = 0, hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = cues[mid];
    if (t < c.start) hi = mid - 1;
    else if (t >= c.end) lo = mid + 1;
    else return c;
  }
  return null;
}

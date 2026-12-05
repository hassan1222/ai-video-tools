// Read SRT and WebVTT subtitle files into cues [{start, end, text}] (seconds), sorted and non-overlapping.

const TIME = /(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/;
const ARROW = /^\s*(\S+)\s*-->\s*(\S+)/;

export function parseTimestamp(str) {
  const m = TIME.exec(str ?? '');
  if (!m) return NaN;
  const [, h = '0', mi, s, ms = '0'] = m;
  return Number(h) * 3600 + Number(mi) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
}

/** Remove markup that subtitle files carry but a burned-in caption must not show (<i>, <b>, {\an8}, &amp; ...). */
export function cleanText(t) {
  return t
    .replace(/\{\\[^}]*\}/g, '')            // ASS/SSA style overrides such as {\an8}
    .replace(/<\/?[a-zA-Z][^>]*>|<\d{1,2}:\d{2}[^>]*>/g, "")     // <i>, <b>, <font ...>, <c.yellow>, <00:00:01.000>
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
}

/** @returns {{start:number,end:number,text:string}[]} */
export function parseSubtitles(input) {
  const text = String(input ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const blocks = text.split(/\n{2,}/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l !== undefined);
    const i = lines.findIndex((l) => ARROW.test(l));
    if (i < 0) continue;                         // WEBVTT header, NOTE, STYLE, REGION blocks and junk
    const m = ARROW.exec(lines[i]);
    const start = parseTimestamp(m[1]), end = parseTimestamp(m[2]);
    const body = cleanText(lines.slice(i + 1).join('\n'));
    if (!Number.isFinite(start) || !Number.isFinite(end) || !body) continue;
    cues.push({ start, end: end > start ? end : start + 0.5, text: body });
  }
  cues.sort((a, b) => a.start - b.start || a.end - b.end);
  // activeCue() needs non-overlapping cues. A cue that starts while the previous one is still showing cuts the previous one short;
  // if both start at (almost) the same moment, the later one waits until the earlier one is done so neither text is lost.
  for (let k = 1; k < cues.length; k++) {
    const prev = cues[k - 1], cur = cues[k];
    if (cur.start >= prev.end) continue;
    if (cur.start - prev.start >= 0.05) prev.end = cur.start;
    else { const len = cur.end - cur.start; cur.start = prev.end; cur.end = Math.max(cur.end, cur.start + Math.min(len, 0.5)); }
  }
  return cues.filter((c) => c.end > c.start);
}

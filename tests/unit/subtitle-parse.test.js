import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { parseSubtitles, parseTimestamp, cleanText } from '../../assets/lib/subtitle-parse.js';
import { toSrt, toVtt } from '../../assets/lib/captions-format.js';

test('parseTimestamp: SRT, VTT, short and long forms', () => {
  assert.equal(parseTimestamp('00:00:01,500'), 1.5);
  assert.equal(parseTimestamp('01:02:03.250'), 3723.25);
  assert.equal(parseTimestamp('02:03.5'), 123.5);          // VTT without hours, 1-digit ms means 500
  assert.equal(parseTimestamp('00:00:07'), 7);
  assert.ok(Number.isNaN(parseTimestamp('nope')));
});
test('parses a normal SRT', () => {
  const c = parseSubtitles('1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:00:03,000 --> 00:00:04,000\nSecond\nline\n');
  assert.deepEqual(c, [{ start: 1, end: 2.5, text: 'Hello there' }, { start: 3, end: 4, text: 'Second\nline' }]);
});
test('parses WebVTT: header, NOTE, STYLE, cue ids, settings, hour-less times', () => {
  const vtt = 'WEBVTT - title\n\nNOTE a comment\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.000 --> 00:02.000 align:start position:10%\n<v Roger>Hi <i>there</i></v>\n\n00:00:03.000 --> 00:00:04.000\nBye\n';
  assert.deepEqual(parseSubtitles(vtt), [{ start: 1, end: 2, text: 'Hi there' }, { start: 3, end: 4, text: 'Bye' }]);
});
test('tolerates BOM, CRLF, old Mac line ends, missing numbers, extra blank lines, and junk', () => {
  const crlf = '﻿1\r\n00:00:01,000 --> 00:00:02,000\r\nA\r\n\r\n\r\n\r\n00:00:03,000 --> 00:00:04,000\r\nB\r\n';
  assert.equal(parseSubtitles(crlf).length, 2);
  assert.equal(parseSubtitles('1\r00:00:01,000 --> 00:00:02,000\rA\r\r2\r00:00:03,000 --> 00:00:04,000\rB').length, 2);
  assert.deepEqual(parseSubtitles(''), []); assert.deepEqual(parseSubtitles('just some text'), []); assert.deepEqual(parseSubtitles(null), []);
});
test('strips markup and ASS overrides; keeps real text', () => {
  assert.equal(cleanText('{\\an8}<b>Bold</b> &amp; <font color="red">red</font> &lt;3'), 'Bold & red <3');
  assert.equal(cleanText('<c.yellow>x</c> <00:00:01.000>y'), 'x y');
  assert.equal(cleanText('1 < 2 and 3 > 2'), '1 < 2 and 3 > 2');
});
test('drops empty cues, repairs zero/negative length, sorts, and removes overlaps', () => {
  const c = parseSubtitles('1\n00:00:05,000 --> 00:00:06,000\nLate\n\n2\n00:00:01,000 --> 00:00:01,000\nZero\n\n3\n00:00:02,000 --> 00:00:03,000\n<i></i>\n\n4\n00:00:01,500 --> 00:00:04,000\nOverlap start\n');
  assert.deepEqual(c.map((x) => x.text), ['Zero', 'Overlap start', 'Late']);
  for (let i = 0; i < c.length - 1; i++) assert.ok(c[i].end <= c[i + 1].start + 1e-9, 'no overlap');
  assert.ok(c.every((x) => x.end > x.start));
});
test('unicode text survives (Urdu, Arabic, CJK, emoji)', () => {
  const c = parseSubtitles('1\n00:00:01,000 --> 00:00:02,000\nمیں ٹھیک ہوں 😀\n\n2\n00:00:02,500 --> 00:00:03,000\n你好，世界\n');
  assert.equal(c[0].text, 'میں ٹھیک ہوں 😀'); assert.equal(c[1].text, '你好，世界');
});
const cueArb = fc.array(fc.record({ len: fc.integer({ min: 1, max: 5000 }), gap: fc.integer({ min: 0, max: 3000 }), text: fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 ,.'!?]{0,38}[A-Za-z0-9.!?]$/) }), { minLength: 1, maxLength: 40 })
  .map((a) => { let t = 0; return a.map((x) => { const start = (t += x.gap) / 1000; t += x.len; return { start, end: t / 1000, text: x.text.replace(/\s+/g, ' ') }; }); });
test('property: toSrt and toVtt round-trip through parseSubtitles (within 1 ms)', () => {
  fc.assert(fc.property(cueArb, (cues) => {
    for (const out of [toSrt(cues), toVtt(cues)]) {
      const back = parseSubtitles(out);
      assert.equal(back.length, cues.length);
      back.forEach((b, i) => { assert.ok(Math.abs(b.start - cues[i].start) < 0.0011); assert.ok(Math.abs(b.end - cues[i].end) < 0.0011); assert.equal(b.text, cues[i].text); });
    }
  }), { numRuns: 200 });
});
test('property: any input never throws and always returns sorted, non-overlapping, positive-length cues', () => {
  fc.assert(fc.property(fc.string({ maxLength: 400 }), (s) => {
    const c = parseSubtitles(s);
    c.forEach((x, i) => { assert.ok(x.end > x.start && x.text.length > 0); if (i) assert.ok(c[i - 1].end <= x.start + 1e-9); });
  }), { numRuns: 400 });
  fc.assert(fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 7200 }), fc.integer({ min: 0, max: 7200 })), { maxLength: 15 }), (pairs) => {
    const txt = pairs.map(([a, b], i) => `${i}\n00:00:${String(a % 60).padStart(2, '0')},000 --> 00:01:${String(b % 60).padStart(2, '0')},000\nline ${i}\n`).join('\n');
    const c = parseSubtitles(txt); c.forEach((x, i) => { assert.ok(x.end > x.start); if (i) assert.ok(c[i - 1].end <= x.start + 1e-9); });
  }), { numRuns: 200 });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  srtTime, vttTime, cleanSegments, wrapLines, splitIntoCues, fixTiming, buildCues,
  whisperChunksToSegments, toSrt, toVtt, toTxt, activeCue, collapseRepeats,
} from '../../assets/lib/captions-format.js';

test('timestamps: SRT uses comma, VTT uses dot, rolls over hours', () => {
  assert.equal(srtTime(0), '00:00:00,000');
  assert.equal(vttTime(3.5), '00:00:03.500');
  assert.equal(srtTime(61.0049), '00:01:01,005');
  assert.equal(srtTime(3661.25), '01:01:01,250');
  assert.equal(srtTime(-5), '00:00:00,000');
  assert.equal(srtTime(NaN), '00:00:00,000');
  assert.equal(srtTime(59.9996), '00:01:00,000'); // rounding carries over
});

test('cleanSegments: trims, drops empty and non-speech, sorts', () => {
  const out = cleanSegments([
    { start: 5, end: 6, text: '  second  line ' },
    { start: 0, end: 1, text: ' first' },
    { start: 2, end: 3, text: '   ' },
    { start: 3, end: 4, text: '[BLANK_AUDIO]' },
    { start: 4, end: 5, text: '(Music)' },
    { start: 4.5, end: 4.9, text: '♪ music ♪' },
  ]);
  assert.deepEqual(out.map((s) => s.text), ['first', 'second line']);
});

test('cleanSegments: keeps one genuine repeat but kills Whisper repetition loops', () => {
  const same = (i) => ({ start: i, end: i + 1, text: 'Thank you.' });
  const out = cleanSegments([0, 1, 2, 3, 4, 5].map(same));
  assert.equal(out.length, 2);
  // A different line resets the loop counter.
  const out2 = cleanSegments([same(0), same(1), { start: 2, end: 3, text: 'Other' }, same(3), same(4)]);
  assert.equal(out2.length, 5);
});

test('cleanSegments: repairs bad end times', () => {
  const [a, b] = cleanSegments([{ start: 3, end: 1, text: 'a' }, { start: 5, end: NaN, text: 'b' }]);
  assert.equal(a.end, 3);
  assert.equal(b.end, 5);
});

test('wrapLines: short text stays on one line, long text becomes two balanced lines', () => {
  assert.equal(wrapLines('Hello world', 42), 'Hello world');
  const w = wrapLines('Ask not what your country can do for you, ask what you can do for your country', 42);
  const lines = w.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(Math.abs(lines[0].length - lines[1].length) < 14, w);
  assert.ok(lines.every((l) => l.length <= 46), w);
  assert.equal(wrapLines('Supercalifragilisticexpialidocious'.repeat(2), 20).includes('\n'), false); // no spaces: leave alone
});

test('splitIntoCues: a long segment becomes several cues covering the same time span', () => {
  const text = 'And so my fellow Americans, ask not what your country can do for you. Ask what you can do for your country. My fellow citizens of the world, ask not what America will do for you, but what together we can do for the freedom of man.';
  const cues = splitIntoCues([{ start: 10, end: 30, text }]);
  assert.ok(cues.length >= 3, `got ${cues.length}`);
  assert.equal(cues[0].start, 10);
  assert.ok(Math.abs(cues.at(-1).end - 30) < 1e-9);
  for (let i = 1; i < cues.length; i++) assert.ok(Math.abs(cues[i].start - cues[i - 1].end) < 1e-9, 'contiguous');
  for (const c of cues) {
    assert.ok(c.text.split('\n').length <= 2);
    assert.ok(c.text.split('\n').every((l) => l.length <= 50), c.text);
    assert.ok(c.end - c.start <= 6.01, `cue too long: ${c.end - c.start}`);
  }
  // No words lost or reordered.
  assert.equal(cues.map((c) => c.text.replace(/\n/g, ' ')).join(' '), text);
});

test('splitIntoCues: slow speech is split to respect max duration', () => {
  const cues = splitIntoCues([{ start: 0, end: 20, text: 'one two three four five six seven eight' }]);
  assert.ok(cues.length >= 4);
  assert.ok(cues.every((c) => c.end - c.start <= 6.01));
});

test('splitIntoCues: breaks at a sentence end rather than mid-sentence', () => {
  const first = 'This is the first sentence of the talk.';
  const second = 'And this is the second one, which keeps going on a bit longer.';
  const cues = splitIntoCues([{ start: 0, end: 8, text: `${first} ${second}` }]);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text.replace(/\n/g, ' '), first);
  assert.equal(cues[1].text.replace(/\n/g, ' '), second);
});

test('splitIntoCues: short text stays one cue with the full time span', () => {
  assert.deepEqual(splitIntoCues([{ start: 2, end: 4, text: 'Hello world' }]), [{ start: 2, end: 4, text: 'Hello world' }]);
  assert.deepEqual(splitIntoCues([{ start: 2, end: 4, text: '' }]), []);
});

test('fixTiming: enforces minimum duration without overlapping the next cue', () => {
  const out = fixTiming([
    { start: 0, end: 0.2, text: 'a' },
    { start: 0.5, end: 3, text: 'b' },
    { start: 10, end: 10.1, text: 'c' },
  ]);
  assert.ok(out[0].end <= out[1].start, 'no overlap');
  assert.ok(out[0].end > 0.2);
  assert.equal(out[2].end, 11); // enough room -> full minimum duration
  for (let i = 1; i < out.length; i++) assert.ok(out[i].start >= out[i - 1].end);
});

test('whisperChunksToSegments: applies offset and fills a missing end', () => {
  const segs = whisperChunksToSegments([{ text: ' Hi', timestamp: [0, 1.5] }, { text: ' there', timestamp: [1.5, null] }], 60, 4);
  assert.deepEqual(segs, [{ start: 60, end: 61.5, text: ' Hi' }, { start: 61.5, end: 64, text: ' there' }]);
  assert.deepEqual(whisperChunksToSegments(undefined), []);
});

test('SRT output is valid and numbered from 1', () => {
  const srt = toSrt([{ start: 0, end: 1.5, text: 'Hello' }, { start: 2, end: 3.25, text: 'Two\nlines' }]);
  assert.equal(srt, '1\n00:00:00,000 --> 00:00:01,500\nHello\n\n2\n00:00:02,000 --> 00:00:03,250\nTwo\nlines\n');
});

test('VTT output starts with the WEBVTT header and uses dots', () => {
  const vtt = toVtt([{ start: 0, end: 1.5, text: 'Hello' }]);
  assert.equal(vtt, 'WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello\n');
});

test('TXT output joins lines and starts a paragraph after a pause', () => {
  const txt = toTxt([
    { start: 0, end: 1, text: 'Hello\nthere' },
    { start: 1.2, end: 2, text: 'friend.' },
    { start: 9, end: 10, text: 'New topic.' },
  ]);
  assert.equal(txt, 'Hello there friend.\n\nNew topic.\n');
  assert.equal(toTxt([]), '');
});

test('activeCue: binary search finds the cue at a time, null in gaps and outside', () => {
  const cues = [{ start: 1, end: 2, text: 'a' }, { start: 3, end: 4, text: 'b' }, { start: 5, end: 6, text: 'c' }];
  assert.equal(activeCue(cues, 0.5), null);
  assert.equal(activeCue(cues, 1).text, 'a');
  assert.equal(activeCue(cues, 1.99).text, 'a');
  assert.equal(activeCue(cues, 2), null);
  assert.equal(activeCue(cues, 3.5).text, 'b');
  assert.equal(activeCue(cues, 5.5).text, 'c');
  assert.equal(activeCue(cues, 9), null);
  assert.equal(activeCue([], 1), null);
});

test('buildCues: end to end on messy Whisper-like input', () => {
  const cues = buildCues([
    { start: 0, end: 0, text: '' },
    { start: 0, end: 11, text: ' And so, my fellow Americans, ask not what your country can do for you, ask what you can do for your country.' },
    { start: 11, end: 11.5, text: '[BLANK_AUDIO]' },
  ]);
  assert.ok(cues.length >= 2);
  assert.equal(cues[0].start, 0);
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].start >= cues[i - 1].end);
  assert.ok(toSrt(cues).startsWith('1\n00:00:00,000 -->'));
});

test('collapseRepeats: a Whisper repetition loop inside ONE segment is cut back to a single copy', () => {
  assert.equal(collapseRepeats("I'm just going to say, I'm just going to say, I'm just going to say, I'm just going to say, I'm just going to say"), "I'm just going to say,");
  assert.equal(collapseRepeats('The answer to the question is, "The answer to the question is, "The answer to the question is, "The answer to the question').startsWith('The answer to the question is, "'), true);
  assert.ok(collapseRepeats('The answer to the question is, "'.repeat(6)).length < 40);
});
test('collapseRepeats: keeps ordinary speech, including natural short repeats', () => {
  for (const t of ['And so my fellow Americans ask not what your country can do for you', 'bye bye', 'no no no', 'very very good', 'It was a long, long, long time ago', 'ha ha ha', 'one two one two one two three']) assert.equal(collapseRepeats(t), t, t);
});
test('collapseRepeats: collapses long chains of one short word, and loops in scripts without spaces', () => {
  assert.ok(collapseRepeats('no no no no no no no no no no').split(' ').length <= 2);
  assert.ok(collapseRepeats('我们我们我们我们我们我们我们我们我们我们我们我们').length <= 8);
  assert.ok(collapseRepeats('شكرا شكرا شكرا شكرا شكرا شكرا شكرا شكرا').length < 15);
});
test('cleanSegments applies loop collapsing to every segment', () => {
  const out = cleanSegments([{ start: 0, end: 7, text: "I'm just going to say, ".repeat(12) }]);
  assert.equal(out.length, 1); assert.ok(out[0].text.length < 40, out[0].text.length);
});

test('cleanSegments drops segments that are only a sound annotation, but keeps real words around one', () => {
  const out = cleanSegments([
    { start: 0, end: 1, text: '[wind blowing]' }, { start: 1, end: 2, text: '(clears throat)' }, { start: 2, end: 3, text: '*sighs*' }, { start: 3, end: 4, text: '♪ la la la ♪' },
    { start: 4, end: 6, text: 'Hello [laughs] world' }, { start: 6, end: 8, text: 'He said (quietly) goodbye.' },
  ]);
  assert.deepEqual(out.map((s) => s.text), ['Hello [laughs] world', 'He said (quietly) goodbye.']);
});

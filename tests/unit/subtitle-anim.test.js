import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { wordSpans, wordTimings, frameState, drawCaption, DEFAULT_STYLE, ANIMS } from '../../assets/lib/subtitle-render.js';

test('wordSpans: words and their positions, also for scripts without spaces', () => {
  assert.deepEqual(wordSpans('Hello big world'), [{ text: 'Hello', from: 0, to: 5 }, { text: 'big', from: 6, to: 9 }, { text: 'world', from: 10, to: 15 }]);
  assert.deepEqual(wordSpans('你好吗').map((w) => w.text), ['你', '好', '吗']);
  assert.deepEqual(wordSpans('Hi 你好').map((w) => w.text), ['H', 'i', '你', '好']);
  assert.deepEqual(wordSpans('  '), []);
  assert.deepEqual(wordSpans('a😀b'.replace('b', ' b')).map((w) => w.text), ['a😀', 'b']);
});

test('wordTimings: covers the whole cue, in order, without gaps', () => {
  fc.assert(fc.property(fc.array(fc.string({ minLength: 1, maxLength: 12 }), { minLength: 1, maxLength: 30 }), fc.double({ min: 0.05, max: 30, noNaN: true }), (words, dur) => {
    const t = wordTimings(words, dur);
    assert.equal(t.length, words.length);
    assert.equal(t[0].start, 0); assert.ok(Math.abs(t.at(-1).end - dur) < 1e-9);
    for (let i = 0; i < t.length; i++) { assert.ok(t[i].end >= t[i].start); if (i) assert.ok(Math.abs(t[i].start - t[i - 1].end) < 1e-9); }
  }));
  const t = wordTimings(['I', 'understanding', 'it.'], 3);
  assert.ok(t[1].end - t[1].start > t[0].end - t[0].start, 'longer words take longer');
  assert.deepEqual(wordTimings([], 2), []);
});

test('frameState: highlight marks exactly one word at a time, pop reveals words in order, fade eases in and out', () => {
  const tm = wordTimings(['one', 'two', 'three', 'four'], 4);
  for (let t = 0; t < 4; t += 0.05) assert.equal(frameState('highlight', tm, t, 4).words.filter((w) => w.hi).length, 1, `t=${t}`);
  assert.equal(frameState('highlight', tm, 0.01, 4).words[0].hi, true);
  assert.equal(frameState('highlight', tm, 3.99, 4).words[3].hi, true);
  assert.equal(frameState('highlight', tm, 4, 4).words[3].hi, true, 'the last word stays lit to the end');
  let prev = 0;
  for (let t = 0; t < 4; t += 0.05) { const n = frameState('pop', tm, t, 4).words.filter((w) => w.visible).length; assert.ok(n >= prev && n <= 4); prev = n; }
  assert.equal(frameState('pop', tm, 0, 4).words.filter((w) => w.visible).length, 1, 'first word shows right away');
  assert.equal(prev, 4, 'all words are shown by the end');
  const f0 = frameState('fade', tm, 0, 4), f1 = frameState('fade', tm, 2, 4), f2 = frameState('fade', tm, 3.99, 4);
  assert.ok(f0.alpha < 0.1 && f1.alpha === 1 && f2.alpha < 0.2);
  const ln = frameState('line', tm, 2, 4); assert.ok(ln.words.every((w) => w.hi && w.visible), 'whole line: every word is highlighted at once');
  assert.ok(frameState('line', tm, 0, 4).words[0].scale < 1 && frameState('line', tm, 2, 4).words[0].scale === 1, 'whole line: settles in with a small bounce');
  assert.ok(frameState('none', tm, 1, 4).words.every((w) => w.visible && !w.hi && w.scale === 1));
});

// A recording context: counts what is drawn, no pixels needed.
const fakeCtx = () => { const calls = []; const c = { calls, font: '', save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, roundRect() {}, fill() { calls.push(['box']); }, measureText: (t) => ({ width: t.length * 10 }), fillText(t) { calls.push(['fill', t, c.fillStyle]); }, strokeText(t) { calls.push(['stroke', t]); } }; return c; };
test('drawCaption: every animation draws, none throws, and nothing is drawn when fully faded or empty', () => {
  for (const anim of ANIMS) for (const look of ['outline', 'yellow', 'box']) for (const text of ['Hello brave new world', '你好世界今天很好', 'مرحبا بالعالم', 'x', 'a very long line '.repeat(12)]) for (const t of [0, 0.5, 2, 3.99]) {
    const c = fakeCtx(); assert.doesNotThrow(() => drawCaption(c, text, 640, 360, { ...DEFAULT_STYLE, look, anim }, t, 4));
    assert.ok(c.calls.length > 0 || t === 0, `${anim}/${look}/${text.slice(0, 8)}/${t}`);
  }
  const c = fakeCtx(); drawCaption(c, '', 640, 360, DEFAULT_STYLE, 0, 1); drawCaption(c, '   ', 640, 360, DEFAULT_STYLE, 0, 1); assert.equal(c.calls.length, 0);
  const f = fakeCtx(); drawCaption(f, 'Hello', 640, 360, { ...DEFAULT_STYLE, anim: 'fade' }, 0, 4); assert.equal(f.calls.length, 0, 'invisible at the very start of a fade');
  const p = fakeCtx(); drawCaption(p, 'one two three', 640, 360, { ...DEFAULT_STYLE, anim: 'pop' }, 0.01, 6);
  assert.deepEqual(p.calls.filter((x) => x[0] === 'fill').map((x) => x[1]), ['one']);
  const hl = fakeCtx(); drawCaption(hl, 'one two three', 640, 360, { ...DEFAULT_STYLE, anim: 'highlight' }, 0.01, 6);
  const fills = hl.calls.filter((x) => x[0] === 'fill'); assert.deepEqual(fills.map((x) => x[1]), ['one', 'two', 'three']); assert.notEqual(fills[0][2], fills[1][2], 'the spoken word has its own colour');
  const wl = fakeCtx(); drawCaption(wl, 'one two three', 640, 360, { ...DEFAULT_STYLE, anim: 'line' }, 1, 6);
  const wf = wl.calls.filter((x) => x[0] === 'fill'); assert.equal(wf.length, 3); assert.ok(wf.every((x) => x[2] === wf[0][2]) && wf[0][2] !== '#fff', 'whole line: one highlight colour for all words');
  const rl = fakeCtx(); drawCaption(rl, 'مرحبا بالعالم', 640, 360, { ...DEFAULT_STYLE, anim: 'line' }, 1, 6); assert.equal(rl.calls.filter((x) => x[0] === 'fill').length, 1, 'right-to-left text is drawn as one line, in the highlight colour');
  const st = fakeCtx(); drawCaption(st, 'one two three', 640, 360, { ...DEFAULT_STYLE, anim: 'highlight' }); assert.equal(st.calls.filter((x) => x[0] === 'fill').length, 1, 'without a time the caption is drawn as one static line');
});

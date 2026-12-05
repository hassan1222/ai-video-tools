import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { wrapText, layoutCaption, fontPx, isRtl, DEFAULT_STYLE, SIZES, POSITIONS } from '../../assets/lib/subtitle-render.js';

const m = (t) => t.length * 10;                 // every character is 10 px wide
const mAt = (px, t) => t.length * px * 0.5;     // width grows with font size

test('wrapText: greedy, never exceeds the width, keeps all words in order', () => {
  assert.deepEqual(wrapText(m, 'one two three four', 100), ['one two', 'three four']);
  assert.deepEqual(wrapText(m, 'short', 100), ['short']);
  assert.deepEqual(wrapText(m, '  a \n b\n\n c  ', 1000), ['a b c']);
  assert.deepEqual(wrapText(m, '', 100), []); assert.deepEqual(wrapText(m, '   \n ', 100), []);
});
test('wrapText: a single word wider than the line is split by characters, never dropped or overflowing', () => {
  const lines = wrapText(m, 'abcdefghijklmnopqrstuvwxyz', 100);
  assert.ok(lines.length >= 3); assert.equal(lines.join(''), 'abcdefghijklmnopqrstuvwxyz'); lines.forEach((l) => assert.ok(m(l) <= 100));
});
test('wrapText: scripts without spaces (CJK, Thai) wrap by character', () => {
  const lines = wrapText(m, '你好世界你好世界你好世界你好世界', 80);
  assert.equal(lines.join(''), '你好世界你好世界你好世界你好世界'); lines.forEach((l) => assert.ok(m(l) <= 80));
});
test('property: wrapping never loses characters (ignoring spaces) and respects the width', () => {
  fc.assert(fc.property(fc.string({ maxLength: 200 }), fc.integer({ min: 30, max: 400 }), (text, width) => {
    const lines = wrapText(m, text, width);
    assert.equal(lines.join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
    lines.forEach((l) => assert.ok(m(l) <= width || Array.from(l).length === 1, `line "${l}" too wide`));
  }), { numRuns: 300 });
});
test('fontPx: scales with the picture, portrait is not tiny, never below the minimum', () => {
  assert.equal(fontPx(1920, 1080, 'medium'), Math.round(1080 * SIZES.medium));
  assert.ok(fontPx(1080, 1920, 'medium') > 35, 'portrait 1080x1920 should have readable text');
  assert.ok(fontPx(1920, 1080, 'small') < fontPx(1920, 1080, 'medium') && fontPx(1920, 1080, 'medium') < fontPx(1920, 1080, 'large'));
  assert.equal(fontPx(40, 20), 12);
  assert.equal(fontPx(1920, 1080, 'bogus'), fontPx(1920, 1080, 'medium'));
});
test('layoutCaption: bottom/middle/top positions, centred, inside the frame', () => {
  const W = 1280, H = 720;
  const L = {}; for (const position of POSITIONS) L[position] = layoutCaption(mAt, 'Hello world', W, H, { ...DEFAULT_STYLE, position });
  assert.ok(L.top.top < L.middle.top && L.middle.top < L.bottom.top);
  assert.ok(Math.abs(L.middle.top + L.middle.blockH / 2 - H / 2) <= 1, 'middle is vertically centred');
  assert.ok(L.bottom.top + L.bottom.blockH <= H * 0.95 && L.top.top >= H * 0.05, 'stays off the very edge');
  assert.equal(L.bottom.x, W / 2);
});
test('layoutCaption: long text wraps and shrinks, always inside the frame; empty text gives no lines', () => {
  const long = 'This is a very long subtitle line that keeps going and going so it needs to wrap onto several lines to fit the picture width';
  const a = layoutCaption(mAt, long, 640, 360, DEFAULT_STYLE);
  assert.ok(a.lines.length >= 2); assert.ok(a.px <= fontPx(640, 360, 'medium'));
  a.lines.forEach((l) => assert.ok(mAt(a.px, l) <= 640 * 0.9 + 1));
  assert.ok(a.top >= 0 && a.top + a.blockH <= 360);
  assert.deepEqual(layoutCaption(mAt, '   ', 640, 360).lines, []);
});
test('property: for any text, size, position and frame the caption block stays fully inside the frame', () => {
  fc.assert(fc.property(fc.string({ maxLength: 160 }), fc.integer({ min: 160, max: 3840 }), fc.integer({ min: 120, max: 2160 }), fc.constantFrom(...Object.keys(SIZES)), fc.constantFrom(...POSITIONS), (text, w, h, size, position) => {
    const L = layoutCaption(mAt, text, w, h, { size, position, look: 'outline' });
    if (!L.lines.length) return;
    assert.ok(L.top >= 0, `top ${L.top}`);
    if (L.lines.length <= 3) assert.ok(L.top + L.blockH <= h, `bottom ${L.top + L.blockH} > ${h}`);
    L.lines.forEach((l) => assert.ok(mAt(L.px, l) <= w * 0.9 + L.px || Array.from(l).length <= 1));
  }), { numRuns: 300 });
});
test('isRtl detects Arabic, Urdu and Hebrew text', () => {
  assert.equal(isRtl('میں ٹھیک ہوں'), true); assert.equal(isRtl('مرحبا'), true); assert.equal(isRtl('שלום'), true);
  assert.equal(isRtl('Hello'), false); assert.equal(isRtl('你好'), false);
});

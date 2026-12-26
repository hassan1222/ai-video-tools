import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minRect, upright, findBoxes, decodeText, toLines, onText, covered } from '../../assets/lib/text-boxes.js';
import { decodeQueries } from '../../assets/lib/plate-detect.js';

const near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m ?? ''} ${a} is not near ${b}`);
const item = (text, x, y, w, h = 20, angle = 0) => ({ text, conf: 0.9, r: { cx: x + w / 2, cy: y + h / 2, w, h, angle } });
const texts = (items) => toLines(items).map((l) => l.text);

test('smallest rectangle around tilted points, described the way the text runs', () => {
  for (const deg of [0, 7, -30, 44]) {
    const t = (deg * Math.PI) / 180, p = [[-50, -8], [50, -8], [50, 8], [-50, 8]].map(([x, y]) => [100 + x * Math.cos(t) - y * Math.sin(t), 80 + x * Math.sin(t) + y * Math.cos(t)]);
    const r = upright(minRect(p)); near(r.w, 100, 0.01, 'w'); near(r.h, 16, 0.01, 'h'); near(r.angle, t, 1e-6, 'angle'); near(r.cx, 100, 0.01); near(r.cy, 80, 0.01);
  }
});
test('boxes from the finder map: unsure areas and dots are ignored, boxes grow a little', () => {
  const w = 200, h = 100, m = new Float32Array(w * h); const fill = (x0, y0, x1, y1, v) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = v; };
  fill(20, 20, 120, 30, 0.9); fill(20, 60, 120, 70, 0.4); fill(180, 80, 182, 82, 0.95);
  const b = findBoxes(m, w, h); assert.equal(b.length, 1); assert.ok(b[0].w > 100 && b[0].w < 125 && b[0].h > 10 && b[0].h < 30); near(b[0].cx, 70, 0.5); near(b[0].cy, 25, 0.5);
  assert.deepEqual(findBoxes(new Float32Array(100), 10, 10), []);
});
test('answers become text: repeats joined, blanks split double letters, the last class is a space', () => {
  const chars = ['a', 'b'], C = 4, seq = [1, 1, 0, 1, 3, 2], d = new Float32Array(seq.length * C); seq.forEach((k, t) => { d[t * C + k] = 0.8; });
  const r = decodeText(d, seq.length, C, chars); assert.equal(r.text, 'aa b'); near(r.conf, 0.8, 1e-6); assert.deepEqual(decodeText(new Float32Array(8).map((_, i) => (i % 4 === 0 ? 1 : 0)), 2, 4, chars), { text: '', conf: 0 });
});
test('a receipt: name and price on one line, lines from top to bottom', () => {
  const L = []; for (let i = 0; i < 10; i++) L.push(item(`${i}.50`, 500, 40 + i * 30, 50), item(`item number ${i}`, 40, 41 + i * 30, 160));
  assert.deepEqual(texts(L).slice(0, 2), ['item number 0 0.50', 'item number 1 1.50']); assert.equal(texts(L).length, 10);
});
test('two columns of running text are read one after the other', () => {
  const L = []; for (let i = 0; i < 6; i++) L.push(item(`L${i}`, 40, 40 + i * 30, 300), item(`R${i}`, 400, 42 + i * 30, 300));
  assert.deepEqual(texts(L), ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'R0', 'R1', 'R2', 'R3', 'R4', 'R5']);
});
test('a tilted page keeps its lines apart and in order', () => {
  const t = 0.12, turn = (i) => ({ ...i, r: { ...i.r, cx: i.r.cx * Math.cos(t) - i.r.cy * Math.sin(t), cy: i.r.cx * Math.sin(t) + i.r.cy * Math.cos(t), angle: t } });
  assert.deepEqual(texts([item('b', 40, 70, 600), item('a2', 500, 40, 140), item('a1', 40, 40, 440), item('c', 40, 100, 600)].map(turn)), ['a1 a2', 'b', 'c']);
});
test('big and small letters next to each other are not one line; nothing gives nothing', () => { assert.equal(texts([item('BIG', 0, 0, 200, 80), item('small', 220, 30, 60, 16)]).length, 2); assert.deepEqual(toLines([]), []); });
test('lines away from any found text are recognised as made up', () => {
  const b = [item('', 40, 40, 200).r]; assert.equal(onText({ x0: 50, y0: 42, x1: 220, y1: 58 }, b), true); assert.equal(onText({ x0: 50, y0: 200, x1: 220, y1: 220 }, b), false); assert.equal(covered({ cx: 100, cy: 50 }, b), true); assert.equal(covered({ cx: 100, cy: 90 }, b), false);
});
test('plate answers: shares of the picture become pixels, weak ones and slivers are dropped', () => {
  const r = decodeQueries(new Float32Array([0.9, 0.1, 0.8]), new Float32Array([0.5, 0.5, 0.2, 0.1, 0.5, 0.5, 0.2, 0.1, 0.5, 0.5, 0.0001, 0.1]), { width: 1000, height: 500, threshold: 0.3 });
  assert.equal(r.length, 1); near(r[0].x, 400, 0.01); near(r[0].y, 225, 0.01); near(r[0].w, 200, 0.01); near(r[0].h, 50, 0.01);
});

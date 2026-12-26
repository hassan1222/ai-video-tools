import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vote, aboutPeople, dropSpecks, share, isFlat } from '../../assets/lib/cutout.js';
import { Selection } from '../../assets/lib/selection.js';
import { SAM_GRID } from '../../assets/lib/mask.js';

const N = 64, map = (f) => ({ w: N, h: N, data: Float32Array.from({ length: N * N }, (_, i) => f((i % N) / N, Math.floor(i / N) / N)) });
const box = (x0, y0, x1, y1, v = 1) => (x, y) => (x >= x0 && x < x1 && y >= y0 && y < y1 ? v : 0);
const at = (p, x, y) => p[Math.floor(y * N) * N + Math.floor(x * N)];

test('people: a coat the subject finder is unsure about is kept, a bench only it sees is dropped', () => {
  const subject = map((x, y) => Math.max(box(0.3, 0.1, 0.6, 0.5)(x, y), box(0.3, 0.5, 0.6, 0.9, 0.3)(x, y), box(0.6, 0.6, 0.9, 0.9)(x, y)));
  const person = map(box(0.3, 0.1, 0.6, 0.9)), body = map(box(0.3, 0.1, 0.6, 0.9));
  const r = vote(subject, person, body, N, N);
  assert.equal(r.people, true);
  assert.ok(at(r.prob, 0.45, 0.3) > 0.9, 'face'); assert.ok(at(r.prob, 0.45, 0.7) > 0.9, 'coat'); assert.ok(at(r.prob, 0.75, 0.75) < 0.1, 'bench');
});
test('people: something only the person finder sees is dropped', () => {
  const p = box(0.2, 0.1, 0.5, 0.9), r = vote(map(p), map((x, y) => Math.max(p(x, y), box(0.7, 0.1, 0.9, 0.3)(x, y))), map(p), N, N);
  assert.ok(at(r.prob, 0.8, 0.2) < 0.1); assert.ok(at(r.prob, 0.3, 0.5) > 0.9);
});
test('things: the subject finder decides alone, also with tiny people next to a big thing or a body finder that is wrong', () => {
  const car = map(box(0.1, 0.3, 0.9, 0.8)), none = map(() => 0), small = map(box(0.02, 0.4, 0.09, 0.6));
  assert.ok(at(vote(car, none, none, N, N).prob, 0.5, 0.5) > 0.9);
  assert.equal(aboutPeople(car, small, small), false);
  assert.equal(aboutPeople(car, none, map(box(0.2, 0.3, 0.8, 0.8))), false);
  assert.ok(at(vote(car, null, null, N, N).prob, 0.5, 0.5) > 0.9, 'works without the person models');
});
test('tiny loose bits go, separate things of a real size stay', () => {
  const p = map((x, y) => Math.max(box(0.1, 0.1, 0.5, 0.9)(x, y), box(0.7, 0.4, 0.85, 0.6)(x, y), box(0.95, 0.95, 0.98, 0.98)(x, y))).data;
  dropSpecks(p, N, N); assert.equal(at(p, 0.96, 0.96), 0); assert.equal(at(p, 0.75, 0.5), 1); assert.equal(at(p, 0.3, 0.5), 1);
  assert.equal(share(new Float32Array(10)), 0); assert.equal(dropSpecks(new Float32Array(9), 3, 3).every((v) => v === 0), true);
});

const W = 128, grey = new Uint8ClampedArray(W * W * 4).fill(128);
const blob = (cx, cy, r) => Float32Array.from({ length: SAM_GRID * SAM_GRID }, (_, i) => (Math.hypot((i % SAM_GRID) - cx * 2, Math.floor(i / SAM_GRID) - cy * 2) < r * 2 ? 6 : -6));
const pick = (x, y, r) => ({ x, y, candidates: [blob(x, y, r)], scores: [0.9], validW: SAM_GRID, validH: SAM_GRID });
const two = () => { const s = new Selection(W, W, grey); s.addBase(Float32Array.from({ length: W * W }, (_, i) => (Math.min(Math.hypot((i % W) - 35, Math.floor(i / W) - 64), Math.hypot((i % W) - 95, Math.floor(i / W) - 64)) < 20 ? 1 : 0))); return s; };
test('the automatic cut-out counts as an object: it can be hit, undone and cleared', () => {
  const s = two(); assert.equal(s.size, 1); assert.equal(s.indexAt(35, 64), 0); assert.equal(s.indexAt(64, 10), -1); assert.equal(s.alpha()[64 * W + 35], 255); assert.equal(s.step(1), false); assert.equal(s.canStep(1), false);
  assert.equal(s.undo(), true); assert.equal(s.hasContent, false);
});
test('one of two people can be taken out of it, put back with a click, and both steps undone', () => {
  const s = two(), a = (x) => s.alpha()[64 * W + x];
  s.cut(pick(95, 64, 22)); assert.equal(a(95), 0); assert.equal(a(35), 255); assert.equal(s.indexAt(95, 64), -1, 'no longer counts as kept');
  s.add(pick(95, 64, 20)); assert.equal(a(95), 255); s.undo(); assert.equal(a(95), 0); s.undo(); assert.equal(a(95), 255); assert.equal(s.size, 1);
});
test('an empty page is recognised, a page with a small mark is not empty', () => { const p = new Uint8ClampedArray(4000).fill(250); assert.equal(isFlat(p), true); p.set([20, 20, 20, 255], 400); assert.equal(isFlat(p), false); });

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseSubjects, maskStats } from '../../assets/lib/auto-subject.js';
import { Selection } from '../../assets/lib/selection.js';

const G = 256;
/** Logit plane with a filled rectangle (fractions of the 256 grid) positive. */
const rect = (x0, y0, x1, y1) => { const a = new Float32Array(G * G).fill(-5); for (let y = Math.round(y0 * G); y < y1 * G; y++) for (let x = Math.round(x0 * G); x < x1 * G; x++) a[y * G + x] = 5; return a; };
const pick = (m, s = 0.95) => ({ candidates: [m, m, m], scores: [s, s, s], validW: G, validH: G });

test('maskStats: area, centre and border contact', () => {
  const st = maskStats(rect(0.25, 0.25, 0.75, 0.75), G, G);
  assert.ok(Math.abs(st.area - 0.25) < 0.01); assert.ok(Math.abs(st.cx - 0.5) < 0.01); assert.equal(st.border, 0);
  assert.ok(maskStats(rect(0, 0, 1, 1), G, G).border > 0.99);
});
test('the central subject wins; the background that touches every edge is rejected', () => {
  const subject = pick(rect(0.3, 0.3, 0.7, 0.8)), bg = pick(rect(0, 0, 1, 1), 0.99);
  assert.deepEqual(chooseSubjects([bg, subject, bg]), [1]);
});
test('the same object seen from several spots is returned once', () => {
  const m = rect(0.3, 0.3, 0.7, 0.8);
  assert.deepEqual(chooseSubjects([pick(m), pick(m), pick(m)]).length, 1);
});
test('a second clear object is kept, a weak or tiny one is not', () => {
  const a = pick(rect(0.1, 0.3, 0.4, 0.8)), b = pick(rect(0.6, 0.3, 0.9, 0.8)), weak = pick(rect(0.45, 0.05, 0.55, 0.12), 0.5), tiny = pick(rect(0.5, 0.9, 0.52, 0.92));
  const got = chooseSubjects([a, b, weak, tiny]);
  assert.equal(got.length, 2); assert.ok(!got.includes(2) && !got.includes(3));
});
test('nothing clear → empty result', () => { assert.deepEqual(chooseSubjects([pick(rect(0, 0, 1, 1)), pick(rect(0.2, 0.2, 0.21, 0.21))]), []); });

const rgba = (w, h) => new Uint8ClampedArray(w * h * 4).fill(128);
test('brush: paint back, erase and undo in order', () => {
  const s = new Selection(40, 40, rgba(40, 40));
  assert.equal(s.alpha(), null);
  s.paint('add', 20, 20, 6); s.endStroke();
  assert.ok(s.hasContent); assert.equal(s.alpha()[20 * 40 + 20], 255); assert.equal(s.alpha()[2 * 40 + 2], 0);
  s.paint('erase', 20, 20, 3); s.endStroke();
  assert.equal(s.alpha()[20 * 40 + 20], 0); assert.ok(s.alpha()[20 * 40 + 25] > 0);
  assert.ok(s.undo()); assert.equal(s.alpha()[20 * 40 + 20], 255);
  assert.ok(s.undo()); assert.equal(s.hasContent && s.alpha() !== null && s.alpha()[20 * 40 + 20] > 0, false);
});
test('brush edges are soft', () => {
  const s = new Selection(60, 60, rgba(60, 60));
  s.paint('add', 30, 30, 20, 0.5); s.endStroke();
  const row = Array.from({ length: 21 }, (_, i) => s.alpha()[30 * 60 + 30 + i]);
  assert.ok(row[0] === 255 && row[20] < 40 && row.some((v) => v > 0 && v < 255));
});
test('brush correction survives with picked objects and clear() resets it', () => {
  const s = new Selection(30, 30, rgba(30, 30));
  const m = new Float32Array(G * G).fill(-5); for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) m[y * G + x] = 5;
  s.add({ x: 5, y: 5, candidates: [m, m, m], scores: [0.9, 0.9, 0.9], validW: G, validH: G });
  s.paint('add', 25, 25, 3); s.endStroke();
  assert.ok(s.alpha()[25 * 30 + 25] === 255 && s.alpha()[5 * 30 + 5] > 200);
  s.clear(); assert.equal(s.alpha(), null);
});

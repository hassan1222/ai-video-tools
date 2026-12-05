import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Selection } from '../../assets/lib/selection.js';
import { SAM_GRID } from '../../assets/lib/mask.js';

const W = 128, H = 128;
const grey = new Uint8ClampedArray(W * H * 4).fill(128);
// A circle drawn on SAM's 256x256 grid (the picture is 128x128 so grid = 2x picture), positive inside.
const circle = (cx, cy, r) => Float32Array.from({ length: SAM_GRID * SAM_GRID }, (_, i) => (Math.hypot((i % SAM_GRID) - cx * 2, Math.floor(i / SAM_GRID) - cy * 2) < r * 2 ? 6 : -6));
const pick = (cx, cy, radii, scores) => ({ x: cx, y: cy, candidates: radii.map((r) => circle(cx, cy, r)), scores, validW: SAM_GRID, validH: SAM_GRID });
const sum = (a) => a.reduce((n, v) => n + v, 0);

test('empty selection has no alpha', () => {
  const s = new Selection(W, H, grey);
  assert.equal(s.size, 0);
  assert.equal(s.alpha(), null);
  assert.equal(s.indexAt(10, 10), -1);
  assert.equal(s.undo(), false);
});

test('adding an object selects the circle and nothing else', () => {
  const s = new Selection(W, H, grey);
  s.add(pick(40, 40, [8], [0.9]));
  const a = s.alpha();
  assert.equal(a.length, W * H);
  assert.equal(a[40 * W + 40], 255);
  assert.equal(a[100 * W + 100], 0);
  assert.equal(a[40 * W + 60], 0);
  const area = sum(a) / 255;
  assert.ok(Math.abs(area - Math.PI * 64) < 40, `area ${area}`);
});

test('the most confident of the 3 candidates is used first', () => {
  const s = new Selection(W, H, grey);
  s.add(pick(64, 64, [30, 10, 20], [0.2, 0.5, 0.9]));       // candidate 2 (radius 20) has the best score
  const area = sum(s.alpha()) / 255;
  assert.ok(Math.abs(area - Math.PI * 400) < 120, `area ${area}`);
});

test('two separate objects are both kept (union)', () => {
  const s = new Selection(W, H, grey);
  s.add(pick(30, 30, [8], [1]));
  s.add(pick(95, 95, [8], [1]));
  const a = s.alpha();
  assert.equal(a[30 * W + 30], 255);
  assert.equal(a[95 * W + 95], 255);
  assert.equal(a[30 * W + 95], 0);
  assert.equal(s.size, 2);
});

test('indexAt finds the object under a point, preferring the latest; remove drops only that object', () => {
  const s = new Selection(W, H, grey);
  s.add(pick(30, 30, [8], [1]));
  s.add(pick(95, 95, [8], [1]));
  assert.equal(s.indexAt(30, 30), 0);
  assert.equal(s.indexAt(95, 95), 1);
  assert.equal(s.indexAt(64, 64), -1);
  s.remove(0);
  assert.equal(s.size, 1);
  const a = s.alpha();
  assert.equal(a[30 * W + 30], 0);
  assert.equal(a[95 * W + 95], 255);
  s.remove(5); // out of range is ignored
  assert.equal(s.size, 1);
});

test('undo removes the last object; clear removes everything; the alpha updates', () => {
  const s = new Selection(W, H, grey);
  s.add(pick(30, 30, [8], [1])); s.add(pick(95, 95, [8], [1]));
  assert.ok(s.undo());
  assert.equal(s.size, 1);
  assert.equal(s.alpha()[95 * W + 95], 0);
  s.clear();
  assert.equal(s.alpha(), null);
});

test('step makes the last object smaller or larger, within the 3 candidates', () => {
  const s = new Selection(W, H, grey);
  s.add(pick(64, 64, [30, 10, 20], [0.1, 0.1, 0.9]));       // starts at the middle size (radius 20)
  const mid = sum(s.alpha());
  assert.ok(s.canStep(-1) && s.canStep(+1));
  assert.ok(s.step(+1));
  const big = sum(s.alpha());
  assert.ok(big > mid * 1.5, 'larger');
  assert.ok(!s.canStep(+1) && !s.step(+1), 'cannot go past the largest');
  s.step(-1); s.step(-1);
  const small = sum(s.alpha());
  assert.ok(small < mid * 0.5, 'smaller');
  assert.ok(!s.step(-1), 'cannot go past the smallest');
});

test('alpha is cached until the selection changes', () => {
  const s = new Selection(W, H, grey);
  s.add(pick(30, 30, [8], [1]));
  const a = s.alpha();
  assert.equal(s.alpha(), a, 'same array returned');
  s.add(pick(95, 95, [8], [1]));
  assert.notEqual(s.alpha(), a);
});

test('stepping only affects the last object', () => {
  const s = new Selection(W, H, grey);
  s.add(pick(30, 30, [6, 12, 9], [0.1, 0.9, 0.2]));
  s.add(pick(95, 95, [6, 12, 9], [0.1, 0.9, 0.2]));
  const before = s.alpha()[30 * W + 38];                    // 8 px from the first centre: inside radius 12, outside 6
  s.step(-1);
  assert.equal(s.alpha()[30 * W + 38], before, 'first object unchanged');
});

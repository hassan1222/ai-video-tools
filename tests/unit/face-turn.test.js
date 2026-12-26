import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unturned, overlap } from '../../assets/lib/face-turn.js';

test('a box found in a turned copy goes back to its place in the photo, both ways', () => {
  const W = 400, H = 300, k = 0.5, face = { x: 60, y: 200, w: 40, h: 50 }, w = H * k, h = W * k, score = 0.9;
  // clockwise: photo (x, y) -> copy (H - y, x); anti-clockwise: -> (y, W - x)
  const cw = { x: (H - face.y - face.h) * k, y: face.x * k, w: face.h * k, h: face.w * k, score }, ccw = { x: face.y * k, y: (W - face.x - face.w) * k, w: face.h * k, h: face.w * k, score };
  assert.deepEqual(unturned([cw], 1, w, h, k), [{ ...face, score }]); assert.deepEqual(unturned([ccw], -1, w, h, k), [{ ...face, score }]);
});
test('overlap is measured against the smaller box', () => {
  assert.equal(overlap({ x: 0, y: 0, w: 100, h: 100 }, { x: 10, y: 10, w: 10, h: 10 }), 1); assert.equal(overlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 10, h: 10 }), 0); assert.equal(overlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 0, w: 10, h: 10 }), 0.5);
});

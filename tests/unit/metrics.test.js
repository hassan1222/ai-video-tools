import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wer, iou, boundaryF } from '../qa/metrics.mjs';

test('WER matches the worked example: 100 words, 5 substitutions, 3 deletions, 2 insertions = 10%', () => {
  const ref = Array.from({ length: 100 }, (_, i) => `w${i}`);
  const hyp = [...ref];
  for (const i of [3, 15, 27, 44, 60]) hyp[i] = `X${i}`;                  // 5 substitutions
  for (const i of [90, 70, 50]) hyp.splice(i, 1);                          // 3 deletions
  hyp.splice(20, 0, 'ins1'); hyp.splice(80, 0, 'ins2');                    // 2 insertions
  const r = wer(ref.join(' '), hyp.join(' '));
  assert.deepEqual([r.S, r.D, r.I, r.N], [5, 3, 2, 100]);
  assert.ok(Math.abs(r.wer - 0.10) < 1e-9);
});
test('WER ignores case and punctuation, and handles empty input', () => {
  assert.equal(wer('Hello, World!', 'hello world').wer, 0);
  assert.equal(wer('', '').wer, 0);
  assert.equal(wer('a b', '').wer, 1);
  assert.equal(wer('', 'x').wer, 1);
});
test('IoU: identical 1, disjoint 0, half overlap 1/3', () => {
  assert.equal(iou([1, 1, 0, 0], [1, 1, 0, 0]), 1);
  assert.equal(iou([1, 1, 0, 0], [0, 0, 1, 1]), 0);
  assert.ok(Math.abs(iou([1, 1, 0], [0, 1, 1]) - 1 / 3) < 1e-9);
});
test('boundaryF: perfect match scores 1; a shifted square scores by tolerance', () => {
  const w = 40, h = 40;
  const sq = (x0) => Uint8Array.from({ length: w * h }, (_, i) => ((i % w) >= x0 && (i % w) < x0 + 20 && Math.floor(i / w) >= 10 && Math.floor(i / w) < 30 ? 1 : 0));
  assert.equal(boundaryF(sq(10), sq(10), w, h, 2).f, 1);
  assert.ok(boundaryF(sq(11), sq(10), w, h, 2).f > 0.9, '1 px off is within tolerance');
  assert.ok(boundaryF(sq(16), sq(10), w, h, 2).f < 0.7, '6 px off is not');
});

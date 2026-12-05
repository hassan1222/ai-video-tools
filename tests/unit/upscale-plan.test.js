import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  outputSize, availableScales, chooseScale, planUpscale, sharpnessFor,
  qualityLabel, formatDuration, formatBytes, etaSeconds,
} from '../../assets/lib/upscale-plan.js';

test('outputSize always returns even dimensions (encoders reject odd sizes)', () => {
  assert.deepEqual(outputSize(640, 360, 2), { width: 1280, height: 720 });
  assert.deepEqual(outputSize(321, 181, 2), { width: 642, height: 362 });
  const o = outputSize(333, 333, 3);
  assert.equal(o.width % 2, 0);
  assert.equal(o.height % 2, 0);
});

test('chooseScale: low-res sources go to Full HD, HD goes 2x, 4K has no option', () => {
  assert.equal(chooseScale(640, 360), 3);    // 360p -> 1080p
  assert.equal(chooseScale(480, 270), 4);    // 270p -> 1080p
  assert.equal(chooseScale(854, 480), 3);    // 480p -> 1440p (3x is the smallest that reaches 1080)
  assert.equal(chooseScale(1280, 720), 2);   // 720p -> 1440p
  assert.equal(chooseScale(1920, 1080), 2);  // 1080p -> 4K
  assert.equal(chooseScale(3840, 2160), null);
  assert.equal(chooseScale(2560, 1440), null); // 2x would exceed 4K
});

test('chooseScale: portrait video is handled by the short side', () => {
  assert.equal(chooseScale(360, 640), 3);
  assert.equal(chooseScale(1080, 1920), 2);
});

test('availableScales: every offered scale stays within 4K', () => {
  assert.deepEqual(availableScales(640, 360), [2, 3, 4]);   // 4x = 2560x1440
  for (const [w, h] of [[320, 180], [640, 360], [854, 480], [1280, 720], [1920, 1080], [1000, 1000]]) {
    for (const s of availableScales(w, h)) {
      const o = outputSize(w, h, s);
      assert.ok(Math.max(o.width, o.height) <= 3842 && Math.min(o.width, o.height) <= 2162, `${w}x${h} @${s}x -> ${o.width}x${o.height}`);
    }
  }
});

test('availableScales: exact limits', () => {
  assert.deepEqual(availableScales(960, 540), [2, 3, 4]);   // 4x = 3840x2160 exactly
  assert.deepEqual(availableScales(1920, 1080), [2]);       // 2x = 3840x2160 exactly
  assert.deepEqual(availableScales(1921, 1081), [2]);       // odd source rounds up to 3842x2162: 2 px tolerated
  assert.deepEqual(availableScales(1930, 1090), []);        // clearly over -> nothing fits
  assert.deepEqual(availableScales(3840, 2160), []);
  assert.deepEqual(availableScales(1080, 1920), [2]);       // portrait
});

test('planUpscale: honours a valid requested scale, falls back to auto otherwise', () => {
  assert.equal(planUpscale(640, 360, 2).scale, 2);
  assert.equal(planUpscale(640, 360, 2).width, 1280);
  assert.equal(planUpscale(640, 360, 4).scale, 4);
  assert.equal(planUpscale(1920, 1080, 4).scale, 2); // 4x not allowed -> auto
  assert.equal(planUpscale(640, 360).scale, 3);
  const big = planUpscale(3840, 2160);
  assert.equal(big.ok, false);
  assert.equal(big.reason, 'already-large');
});

test('sharpness increases with scale and has a default', () => {
  assert.ok(sharpnessFor(2) < sharpnessFor(3) && sharpnessFor(3) < sharpnessFor(4));
  assert.equal(sharpnessFor(7), 0.5);
});

test('qualityLabel', () => {
  assert.equal(qualityLabel(3840, 2160), '4K');
  assert.equal(qualityLabel(1920, 1080), 'Full HD');
  assert.equal(qualityLabel(1280, 720), 'HD');
  assert.equal(qualityLabel(640, 360), '360p');
  assert.equal(qualityLabel(360, 640), '360p');
});

test('formatDuration', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(3725), '1:02:05');
  assert.equal(formatDuration(NaN), '–');
  assert.equal(formatDuration(-1), '–');
});

test('formatBytes', () => {
  assert.equal(formatBytes(500), '1 KB');
  assert.equal(formatBytes(250000), '250 KB');
  assert.equal(formatBytes(5.5e6), '5.5 MB');
  assert.equal(formatBytes(120e6), '120 MB');
  assert.equal(formatBytes(2.5e9), '2.50 GB');
});

test('etaSeconds: unknown at the start and end, proportional in the middle', () => {
  assert.equal(etaSeconds(1, 0.01), null);
  assert.equal(etaSeconds(10, 1), null);
  assert.equal(etaSeconds(10, 0.5), 10);
  assert.equal(etaSeconds(30, 0.25), 90);
});

import { noUpscaleMessage } from '../../assets/lib/upscale-plan.js';
test('noUpscaleMessage: tells the truth about 4K vs "too big to double"', () => {
  assert.match(noUpscaleMessage(3840, 2160), /already 4K/);
  assert.match(noUpscaleMessage(3000, 1688), /3000×1688/);
  assert.doesNotMatch(noUpscaleMessage(3000, 1688), /already 4K/);
  assert.match(noUpscaleMessage(3000, 1688), /bigger than 4K/);
});

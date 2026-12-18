import test from 'node:test';
import assert from 'node:assert/strict';
import { LinearResampler, float32ToInt16, int16ToFloat32, wavHeader, wavBlob, Biquad, PeakMeter, rmsOf } from '../../assets/lib/dsp.js';
import { segmentsFromVad, keptSeconds, formatClock, toCsv } from '../../assets/lib/speech-segments.js';

const sine = (n, f, rate) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * f * i) / rate));

test('resampler: length follows the rate ratio and pieces join without a gap', () => {
  const x = sine(44100, 440, 44100), r1 = new LinearResampler(44100, 48000), whole = r1.process(x);
  assert.ok(Math.abs(whole.length - 48000) <= 2, `got ${whole.length}`);
  const r2 = new LinearResampler(44100, 48000), a = r2.process(x.subarray(0, 10001)), b = r2.process(x.subarray(10001));
  assert.ok(Math.abs(a.length + b.length - whole.length) <= 2);
  const joined = new Float32Array(a.length + b.length); joined.set(a); joined.set(b, a.length);
  for (let i = 0; i < Math.min(joined.length, whole.length); i += 97) assert.ok(Math.abs(joined[i] - whole[i]) < 1e-3, `sample ${i}`);
});
test('resampler: a 440 Hz tone keeps its level and pitch (zero crossings)', () => {
  const y = new LinearResampler(16000, 48000).process(sine(16000, 440, 16000));
  assert.ok(Math.abs(rmsOf(y) - Math.SQRT1_2) < 0.02);
  let z = 0; for (let i = 1; i < y.length; i++) if (y[i - 1] < 0 && y[i] >= 0) z++;
  assert.ok(Math.abs(z - 440) <= 2, `crossings ${z}`);
});
test('resampler: same rate returns the input as is; empty input is fine', () => {
  const x = sine(100, 5, 48000); assert.equal(new LinearResampler(48000, 48000).process(x), x);
  assert.equal(new LinearResampler(44100, 48000).process(new Float32Array(0)).length, 0);
});
test('sample formats round-trip and clip', () => {
  const i = float32ToInt16(Float32Array.from([0, 1, -1, 2, -2, 0.5])); assert.deepEqual([...i], [0, 32767, -32768, 32767, -32768, 16384]);
  assert.ok(Math.abs(int16ToFloat32(i)[5] - 0.5) < 1e-4);
});
test('wav header is a valid 16-bit mono header', async () => {
  const h = wavHeader(48000, 48000), v = new DataView(h.buffer);
  assert.equal(new TextDecoder().decode(h.subarray(0, 4)), 'RIFF'); assert.equal(v.getUint32(4, true), 36 + 96000); assert.equal(v.getUint16(22, true), 1); assert.equal(v.getUint32(24, true), 48000); assert.equal(v.getUint32(40, true), 96000);
  const b = wavBlob([new Int16Array(48000)], 48000); assert.equal(b.size, 44 + 96000); assert.equal(b.type, 'audio/wav');
});
test('high-pass removes a 30 Hz rumble and keeps a 1 kHz tone', () => {
  const rate = 48000, lo = sine(rate, 30, rate), hi = sine(rate, 1000, rate);
  new Biquad('highpass', rate, 100).process(lo); new Biquad('highpass', rate, 100).process(hi);
  assert.ok(rmsOf(lo.subarray(4800)) < 0.12); assert.ok(rmsOf(hi.subarray(4800)) > 0.65);
});
test('peaking filter boosts its own frequency', () => {
  const rate = 48000, x = sine(rate, 3000, rate); new Biquad('peaking', rate, 3000, 1, 6).process(x);
  assert.ok(rmsOf(x.subarray(4800)) > Math.SQRT1_2 * 1.8);
});
test('peak meter keeps the biggest value per slice, across pieces', () => {
  const m = new PeakMeter(1000, 10); m.add(new Float32Array(500).fill(0.1)); const p = new Float32Array(500).fill(0.2); p[10] = -0.9; m.add(p);
  assert.ok(Math.abs(m.peaks[0] - 0.1) < 1e-6); assert.ok(Math.abs(m.peaks[5] - 0.9) < 1e-6); assert.ok(Math.abs(m.peaks[9] - 0.2) < 1e-6);
});

const frames = (spec) => Float32Array.from(spec.flatMap(([n, v]) => Array(n).fill(v)));
test('speech segments: keeps speech with padding, drops short blips, joins close stretches', () => {
  const vad = frames([[100, 0.05], [200, 0.9], [20, 0.1], [100, 0.9], [300, 0.05], [10, 0.95], [300, 0.05], [150, 0.9], [50, 0.02]]);
  const segs = segmentsFromVad(vad, { pad: 0.3, minSpeech: 0.25, mergeGap: 0.4 });
  assert.equal(segs.length, 2, JSON.stringify(segs));
  assert.ok(Math.abs(segs[0].start - 0.7) < 1e-6 && Math.abs(segs[0].end - 4.5) < 1e-6, JSON.stringify(segs[0]));
  assert.ok(Math.abs(segs[1].start - 10.0) < 1e-6 && Math.abs(segs[1].end - 12.1) < 1e-6, JSON.stringify(segs[1]));
});
test('speech segments: nothing spoken gives nothing; padding stops at the file ends; pad can be zero', () => {
  assert.deepEqual(segmentsFromVad(frames([[500, 0.01]])), []);
  const segs = segmentsFromVad(frames([[10, 0.01], [100, 0.9], [10, 0.01]]), { pad: 5 }); assert.deepEqual(segs, [{ start: 0, end: 1.2 }]);
  const tight = segmentsFromVad(frames([[100, 0.01], [100, 0.9], [100, 0.01]]), { pad: 0 }); assert.ok(Math.abs(tight[0].start - 1) < 1e-9 && Math.abs(tight[0].end - 2) < 1e-9);
});
test('speech segments: overlapping padded stretches merge; helpers format', () => {
  const segs = segmentsFromVad(frames([[50, 0.9], [60, 0.01], [50, 0.9]]), { pad: 0.5, mergeGap: 0.1, minSpeech: 0.1 });
  assert.equal(segs.length, 1); assert.ok(Math.abs(keptSeconds(segs) - 1.6) < 1e-9, String(keptSeconds(segs)));
  assert.equal(formatClock(3725), '1:02:05'); assert.equal(formatClock(65), '1:05');
  assert.match(toCsv([{ start: 1.5, end: 3 }]), /1\.50,3\.00,0:02,0:03/);
});

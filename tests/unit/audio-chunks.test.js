import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rms, planChunks, isSilent, trimToSpeech, clampToSpeech, parseWav } from '../../assets/lib/audio-chunks.js';

const SR = 16000;
const tone = (sec, amp = 0.3) => Float32Array.from({ length: sec * SR }, (_, i) => amp * Math.sin((2 * Math.PI * 220 * i) / SR));
const concat = (...a) => { const o = new Float32Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };

test('rms: silence is 0, full-scale square is 1', () => {
  assert.equal(rms(new Float32Array(100)), 0);
  assert.equal(rms(new Float32Array(100).fill(1)), 1);
  assert.equal(rms(new Float32Array(0)), 0);
});

test('planChunks: short audio is a single chunk', () => {
  const x = tone(10);
  assert.deepEqual(planChunks(x), [{ start: 0, end: x.length }]);
});

test('planChunks: chunks are contiguous, cover everything, and never exceed 30 s', () => {
  const x = tone(95);
  const chunks = planChunks(x);
  assert.equal(chunks[0].start, 0);
  assert.equal(chunks.at(-1).end, x.length);
  for (let i = 1; i < chunks.length; i++) assert.equal(chunks[i].start, chunks[i - 1].end);
  for (const c of chunks) assert.ok(c.end - c.start <= 30 * SR);
  assert.ok(chunks.length >= 4);
});

test('planChunks: cuts at the quiet gap instead of mid-speech', () => {
  // 27 s of tone, 0.5 s of silence (27.0 - 27.5), then 30 s more tone. The cut must land inside the silence.
  const x = concat(tone(27), new Float32Array(Math.floor(0.5 * SR)), tone(30));
  const [first] = planChunks(x);
  assert.ok(first.end >= 27 * SR && first.end <= 27.5 * SR, `cut at ${first.end / SR}s`);
});

test('planChunks: cuts in the MIDDLE of a silence, not right next to the speech that follows it', () => {
  // 24 s speech, 2.5 s silence, 14 s speech. The 30 s window ends 3.5 s into the second speech;
  // the silence (24.0 - 26.5) sits inside the search area. Cutting at its end would clip the next word's onset.
  const x = concat(tone(24), new Float32Array(Math.floor(2.5 * SR)), tone(14));
  const [first] = planChunks(x);
  const cut = first.end / SR;
  assert.ok(cut > 24.6 && cut < 25.9, `cut at ${cut}s should be well inside the 24.0-26.5 silence`);
});

test('planChunks: prefers the longest silence when there are several quiet spots', () => {
  // short 0.2 s pause at 25 s, long 2 s silence at 27-29 s, both inside the last 6 s of the first 30 s window.
  const x = concat(tone(25), new Float32Array(Math.floor(0.2 * SR)), tone(1.8), new Float32Array(2 * SR), tone(20));
  const [first] = planChunks(x);
  const cut = first.end / SR;
  assert.ok(cut > 27.5 && cut < 28.5, `cut at ${cut}s should be in the long silence (27.0-29.0)`);
});

test('planChunks: empty input gives no chunks', () => {
  assert.deepEqual(planChunks(new Float32Array(0)), []);
});

test('isSilent: detects silence, quiet noise, and speech-level audio', () => {
  assert.equal(isSilent(new Float32Array(SR * 5)), true);
  assert.equal(isSilent(tone(5, 0.001)), true);
  assert.equal(isSilent(tone(5, 0.2)), false);
  // A short burst inside a long silence still counts as non-silent.
  const x = concat(new Float32Array(SR * 5), tone(1, 0.2), new Float32Array(SR * 5));
  assert.equal(isSilent(x), false);
  assert.equal(isSilent(x, 0, SR * 4), true); // sub-range
});

function makeWav({ channels = 1, sampleRate = 16000, frames = [0, 16384, -16384, 32767] } = {}) {
  const data = new Int16Array(frames.length * channels);
  frames.forEach((v, i) => { for (let c = 0; c < channels; c++) data[i * channels + c] = c === 0 ? v : 0; });
  const buf = new ArrayBuffer(44 + data.byteLength);
  const v = new DataView(buf);
  const w = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + data.byteLength, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * channels * 2, true);
  v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, data.byteLength, true);
  new Int16Array(buf, 44).set(data);
  return buf;
}

test('parseWav: reads mono 16-bit PCM', () => {
  const { samples, sampleRate } = parseWav(makeWav());
  assert.equal(sampleRate, 16000);
  assert.equal(samples.length, 4);
  assert.equal(samples[0], 0);
  assert.equal(samples[1], 0.5);
  assert.equal(samples[2], -0.5);
  assert.ok(Math.abs(samples[3] - 0.99997) < 1e-4);
});

test('parseWav: downmixes stereo to mono', () => {
  const { samples } = parseWav(makeWav({ channels: 2, frames: [20000, -20000] }));
  assert.equal(samples.length, 2);
  assert.ok(Math.abs(samples[0] - 20000 / 2 / 32768) < 1e-6);
});

test('parseWav: rejects garbage with a clear error', () => {
  assert.throws(() => parseWav(new ArrayBuffer(4)), /Not a WAV/);
  assert.throws(() => parseWav(new TextEncoder().encode('RIFFxxxxWAVEjunkjunkjunk').buffer), /Malformed/);
});

test('trimToSpeech: trims leading and trailing silence but keeps a small pad around the speech', () => {
  const x = concat(new Float32Array(3 * SR), tone(2), new Float32Array(4 * SR));   // speech at 3.0 - 5.0 s
  const { start, end } = trimToSpeech(x, 0, x.length, { padSec: 0.2 });
  assert.ok(Math.abs(start / SR - 2.8) < 0.06, `start ${start / SR}`);
  assert.ok(Math.abs(end / SR - 5.2) < 0.06, `end ${end / SR}`);
});

test('trimToSpeech: never leaves the chunk, and works on a sub-range', () => {
  const x = concat(tone(1), new Float32Array(5 * SR), tone(1));
  const a = trimToSpeech(x, 0, x.length, { padSec: 0.5 });
  assert.equal(a.start, 0);               // speech starts at the very beginning: nothing to trim
  assert.equal(a.end, x.length);
  const b = trimToSpeech(x, 2 * SR, 6.5 * SR, { padSec: 0.2 });   // silence until 6.0 s, then speech
  assert.ok(b.start >= 2 * SR && b.end <= 6.5 * SR);
  assert.ok(Math.abs(b.start / SR - 5.8) < 0.06, `start ${b.start / SR}`);
});

test('trimToSpeech: returns null when there is no speech at all', () => {
  assert.equal(trimToSpeech(new Float32Array(5 * SR), 0, 5 * SR), null);
  assert.equal(trimToSpeech(tone(3, 0.0005), 0, 3 * SR), null);
});

test('trimToSpeech also reports where the speech really starts and ends (without the margin)', () => {
  const x = concat(new Float32Array(3 * SR), tone(2), new Float32Array(4 * SR));        // speech at 3.0 - 5.0 s
  const t = trimToSpeech(x, 0, x.length, { padSec: 1 });
  assert.ok(Math.abs(t.start / SR - 2) < 0.06 && Math.abs(t.end / SR - 6) < 0.06, 'margin kept for the model');
  assert.ok(Math.abs(t.speechStart / SR - 3) < 0.06, `speech starts at ${t.speechStart / SR}`);
  assert.ok(Math.abs(t.speechEnd / SR - 5) < 0.06, `speech ends at ${t.speechEnd / SR}`);
});

test('the default margin around speech is at least 1 s (a short margin makes Whisper loop and invent text)', () => {
  const x = concat(new Float32Array(3 * SR), tone(2), new Float32Array(4 * SR));
  const t = trimToSpeech(x, 0, x.length);
  assert.ok(t.speechStart - t.start >= 0.95 * SR, `lead-in ${(t.speechStart - t.start) / SR}s`);
  assert.ok(t.end - t.speechEnd >= 0.95 * SR, `tail ${(t.end - t.speechEnd) / SR}s`);
});

test('clampToSpeech pulls caption times back inside the real speech (plus a small slack)', () => {
  const segs = [{ start: 20, end: 23, text: 'a' }, { start: 23, end: 29, text: 'b' }];
  const out = clampToSpeech(segs, 21, 26, 0.15);
  assert.deepEqual(out.map((s) => [s.start, s.end]), [[20.85, 23], [23, 26.15]]);
  assert.deepEqual(clampToSpeech([{ start: 5, end: 6, text: 'x' }], 5.2, 5.8, 0.1), [{ start: 5.1, end: 5.9, text: 'x' }]);
  assert.equal(clampToSpeech([{ start: 1, end: 1.05, text: 'tiny' }], 3, 4, 0.1)[0].end >= clampToSpeech([{ start: 1, end: 1.05, text: 'tiny' }], 3, 4, 0.1)[0].start, true, 'never negative length');
});

import { speechGain, applyGain } from '../../assets/lib/audio-chunks.js';
// speech-like: bursts of tone (syllables) separated by near-silence
const burstSignal = (amp, floor, sec = 8) => Float32Array.from({ length: sec * SR }, (_, i) => { const t = i / SR, on = (t % 0.5) < 0.3; return (on ? amp : floor) * Math.sin((2 * Math.PI * 200 * i) / SR); });
const p95 = (x) => { const f = []; for (let i = 0; i + 800 <= x.length; i += 800) f.push(rms(x, i, i + 800)); f.sort((a, b) => a - b); return f[Math.floor(f.length * 0.95)]; };

test('speechGain: very quiet speech-like audio is boosted to a normal level', () => {
  const x = burstSignal(0.003, 0.00005);
  const g = speechGain(x);
  assert.ok(g > 10 && g <= 100, `gain ${g}`);
  const y = Float32Array.from(x); applyGain(y, g);
  assert.ok(p95(y) > 0.04 && p95(y) < 0.2, `level after gain ${p95(y)}`);
  assert.equal(isSilent(x), true, 'unboosted it would be thrown away as silence');
  assert.equal(isSilent(y), false, 'boosted it is detected as speech');
});
test('speechGain: normal and loud audio is never changed (never attenuates)', () => {
  assert.equal(speechGain(burstSignal(0.3, 0.001)), 1);
  assert.equal(speechGain(burstSignal(0.08, 0.001)), 1);
});
test('speechGain: quiet STATIONARY noise (no speech-like modulation) is not boosted into something Whisper would transcribe', () => {
  let s = 7; const noise = Float32Array.from({ length: 8 * SR }, () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return ((s / 0x7fffffff) - 0.5) * 0.004; });
  assert.equal(speechGain(noise), 1);
});
test('speechGain: digital silence and empty input give 1; the gain is capped', () => {
  assert.equal(speechGain(new Float32Array(SR * 5)), 1); assert.equal(speechGain(new Float32Array(0)), 1);
  const g = speechGain(burstSignal(0.0002, 0.000001)); assert.ok(g <= 100, `gain ${g}`);
});
test('applyGain scales in place, clamps to [-1, 1], and a gain of 1 is a no-op', () => {
  const x = Float32Array.from([0.1, -0.2, 0.9]); applyGain(x, 1); assert.deepEqual(Array.from(x), [Float32Array.from([0.1])[0], Float32Array.from([-0.2])[0], Float32Array.from([0.9])[0]]);
  applyGain(x, 5); assert.deepEqual(Array.from(x), [0.5, -1, 1].map((v) => Math.fround(v)));
});

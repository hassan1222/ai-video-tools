import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessSupport, blockerMessage } from '../../assets/lib/device-capabilities.js';

const modern = () => ({ userAgent: 'Chrome/158', webgl2: true, webgpu: { adapter: true }, webcodecs: { videoDecoder: true, videoEncoder: true, audioDecoder: true, audioEncoder: true, videoFrame: true },
  encode: { h264: true, vp9: true, av1: true }, decode: { h264: true, vp9: true, av1: true, hevc: false }, wasm: { supported: true, simd: true, threads: false }, workers: { worker: true, moduleWorker: true },
  canvas: { offscreen: true, imageBitmap: true }, storage: { cacheStorage: true, indexedDB: true }, memory: { deviceMemoryGB: 8, cores: 8 }, input: { touch: false, mobileUA: false }, audio: { audioContext: true } });
const with_ = (patch) => { const c = modern(); for (const [k, v] of Object.entries(patch)) c[k] = typeof v === 'object' && !Array.isArray(v) && c[k] ? { ...c[k], ...v } : v; return c; };

test('a modern desktop browser supports all three tools', () => {
  const v = assessSupport(modern());
  assert.deepEqual([v.captions.ok, v.upscaler.ok, v.remover.ok], [true, true, true]);
  assert.equal(v.captions.mode, 'webgpu');
});
test('no WebGPU adapter: captions fall back to the CPU and say what to expect', () => {
  const v = assessSupport(with_({ webgpu: { adapter: false } }));
  assert.equal(v.captions.ok, true); assert.equal(v.captions.mode, 'wasm'); assert.ok(v.captions.warnings.some((w) => /CPU/.test(w)));
});
test('no WebGL 2: the upscaler is blocked with a clear reason, captions and remover still work', () => {
  const v = assessSupport(with_({ webgl2: false }));
  assert.equal(v.upscaler.ok, false); assert.match(blockerMessage(v.upscaler), /WebGL 2/); assert.equal(v.captions.ok, true); assert.equal(v.remover.ok, true);
});
test('older Safari without WebCodecs: upscaler blocked, AI tools fine', () => {
  const v = assessSupport(with_({ webcodecs: { videoDecoder: false, videoEncoder: false, videoFrame: false }, encode: undefined }));
  assert.equal(v.upscaler.ok, false); assert.match(blockerMessage(v.upscaler), /WebCodecs/); assert.equal(v.captions.ok, true);
});
test('H.264 encoding missing but VP9 present: upscaler works and warns the result will be WebM', () => {
  const v = assessSupport(with_({ encode: { h264: false, vp9: true, av1: false } }));
  assert.equal(v.upscaler.ok, true); assert.ok(v.upscaler.warnings.some((w) => /WebM/.test(w)));
});
test('no encoders at all: upscaler blocked', () => {
  const v = assessSupport(with_({ encode: { h264: false, vp9: false, av1: false } }));
  assert.equal(v.upscaler.ok, false); assert.match(blockerMessage(v.upscaler), /encode/);
});
test('no module workers: both AI tools blocked', () => {
  const v = assessSupport(with_({ workers: { worker: true, moduleWorker: false } }));
  assert.equal(v.captions.ok, false); assert.equal(v.remover.ok, false); assert.equal(v.upscaler.ok, true);
});
test('Cache Storage blocked (private mode): AI tools blocked with an explanation because the model could not be saved', () => {
  const v = assessSupport(with_({ storage: { cacheStorage: false } }));
  assert.equal(v.captions.ok, false); assert.match(blockerMessage(v.remover), /Cache Storage/);
});
test('low-memory phone: still allowed, but warned about memory and long files', () => {
  const v = assessSupport(with_({ input: { mobileUA: true, touch: true }, memory: { deviceMemoryGB: 2 } }));
  assert.equal(v.captions.ok, true);
  assert.ok(v.captions.warnings.some((w) => /2 GB/.test(w)) && v.captions.warnings.some((w) => /Phones/.test(w)));
  assert.ok(v.upscaler.warnings.some((w) => /Phones/.test(w))); assert.ok(v.remover.warnings.some((w) => /Large photos/.test(w)));
});
test('an empty / unknown environment never throws and blocks everything with a reason', () => {
  const v = assessSupport({});
  for (const t of ['captions', 'upscaler', 'remover']) { assert.equal(v[t].ok, false); assert.ok(blockerMessage(v[t]).length > 10); }
});
test('only the first blocker is shown as the message (one clear sentence)', () => {
  const v = assessSupport({}); assert.equal(typeof blockerMessage(v.upscaler), 'string'); assert.equal(blockerMessage({ ok: true, reasons: [] }), null);
});

test('subtitles: needs video encode/decode, but the AI part is optional (own SRT file still works)', () => {
  assert.equal(assessSupport(modern()).subtitles.ok, true);
  assert.equal(assessSupport(with_({ webgl2: false })).subtitles.ok, true, 'burning in does not need WebGL');
  const noAI = assessSupport(with_({ wasm: { supported: false }, workers: { worker: false, moduleWorker: false } })).subtitles;
  assert.equal(noAI.ok, true);
  assert.match(noAI.warnings.join(' '), /own SRT or VTT/);
  const noCodecs = assessSupport(with_({ webcodecs: { videoDecoder: false, videoEncoder: false, videoFrame: false }, encode: undefined })).subtitles;
  assert.equal(noCodecs.ok, false);
});

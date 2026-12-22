// What can THIS browser/device do? Detection (needs a browser) is separate from the decision logic (pure, unit-tested).

const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

async function codecSupport(Ctor, configs) {
  const out = {};
  for (const [name, cfg] of Object.entries(configs)) { try { out[name] = !!(await Ctor.isConfigSupported(cfg)).supported; } catch { out[name] = false; } }
  return out;
}

/** Read what the browser reports. Never throws. */
export async function detectCapabilities(env = globalThis) {
  const nav = env.navigator ?? {};
  const has = (n) => typeof env[n] !== 'undefined';
  const c = { userAgent: nav.userAgent ?? '', platform: nav.platform ?? '' };
  try { c.webgl2 = !!new env.OffscreenCanvas(1, 1).getContext('webgl2'); } catch { c.webgl2 = false; }
  try { const a = await nav.gpu?.requestAdapter(); c.webgpu = a ? { adapter: true, info: a.info ? `${a.info.vendor ?? ''} ${a.info.architecture ?? ''}`.trim() : '' } : { adapter: false }; } catch { c.webgpu = { adapter: false }; }
  c.webcodecs = { videoDecoder: has('VideoDecoder'), videoEncoder: has('VideoEncoder'), audioDecoder: has('AudioDecoder'), audioEncoder: has('AudioEncoder'), videoFrame: has('VideoFrame') };
  if (c.webcodecs.videoEncoder) c.encode = await codecSupport(env.VideoEncoder, { h264: { codec: 'avc1.640028', width: 1280, height: 720 }, vp9: { codec: 'vp09.00.10.08', width: 1280, height: 720 }, av1: { codec: 'av01.0.04M.08', width: 1280, height: 720 } });
  if (c.webcodecs.videoDecoder) c.decode = await codecSupport(env.VideoDecoder, { h264: { codec: 'avc1.640028' }, vp9: { codec: 'vp09.00.10.08' }, av1: { codec: 'av01.0.04M.08' }, hevc: { codec: 'hvc1.1.6.L93.B0' } });
  let simd = false; try { simd = env.WebAssembly?.validate(SIMD_PROBE) ?? false; } catch { /* no wasm */ }
  c.wasm = { supported: has('WebAssembly'), simd, threads: has('SharedArrayBuffer') && !!env.crossOriginIsolated };
  c.workers = { worker: has('Worker'), moduleWorker: (() => { try { let ok = false; const w = new env.Worker(new URL('./probe-worker.js', import.meta.url).href, { get type() { ok = true; return 'classic'; } }); w.addEventListener?.('error', (e) => e.preventDefault?.()); w.onerror = (e) => { e?.preventDefault?.(); }; const t = setTimeout(() => w.terminate(), 400); t?.unref?.(); return ok; } catch { return false; } })() };
  c.canvas = { offscreen: has('OffscreenCanvas'), imageBitmap: has('createImageBitmap') };
  c.storage = { cacheStorage: has('caches'), indexedDB: has('indexedDB') };
  try { const e = await nav.storage?.estimate?.(); c.storage.quotaMB = e?.quota ? Math.round(e.quota / 1048576) : null; c.storage.usageMB = e?.usage ? Math.round(e.usage / 1048576) : 0; } catch { /* ignore */ }
  c.memory = { deviceMemoryGB: nav.deviceMemory ?? null, cores: nav.hardwareConcurrency ?? null, jsHeapLimitMB: env.performance?.memory ? Math.round(env.performance.memory.jsHeapSizeLimit / 1048576) : null };
  c.input = { touch: (nav.maxTouchPoints ?? 0) > 0, mobileUA: /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent ?? '') };
  c.audio = { audioContext: has('AudioContext') || has('webkitAudioContext') };
  c.files = { fileSystemAccess: has('showSaveFilePicker'), clipboardWrite: !!nav.clipboard?.writeText };
  return c;
}

/**
 * Decide, per tool, whether it can run and what to warn about. Pure function of the capabilities object.
 * @returns {{captions, upscaler, remover, subtitles, fps, video, videoai}} each { ok: boolean, reasons: string[] (blockers), warnings: string[], mode?: string }
 */
export function assessSupport(c) {
  const verdict = () => ({ ok: true, reasons: [], warnings: [] });
  const need = (v, cond, msg) => { if (!cond) { v.ok = false; v.reasons.push(msg); } };
  const warnMemory = (v, gb) => { if (c.memory?.deviceMemoryGB && c.memory.deviceMemoryGB <= 2) v.warnings.push(`This device reports only ${c.memory.deviceMemoryGB} GB of memory, so ${gb} may be slow or run out of memory. Use short files.`); };
  const mobile = c.input?.mobileUA;

  const captions = verdict();
  need(captions, c.wasm?.supported, 'This browser cannot run WebAssembly, which the AI model needs.');
  need(captions, c.workers?.worker && c.workers?.moduleWorker, 'This browser does not support module Web Workers (needs Chrome/Edge 80+, Firefox 114+, Safari 15+).');
  need(captions, c.audio?.audioContext, 'This browser has no audio decoder available.');
  need(captions, c.storage?.cacheStorage, 'This browser blocks Cache Storage, so the AI model cannot be saved and would be downloaded again every time (private browsing?).');
  captions.mode = c.webgpu?.adapter ? 'webgpu' : 'wasm';
  if (captions.mode === 'wasm') captions.warnings.push(c.wasm?.threads ? 'Running on the CPU.' : 'Running on the CPU on one thread: expect about 0.7x real time (a 10 minute video takes roughly 7 minutes).');
  if (mobile) captions.warnings.push('Phones can run out of memory on long files. Try files under 10 minutes.');
  warnMemory(captions, 'captions');

  const upscaler = verdict();
  need(upscaler, c.webgl2, 'This browser does not support WebGL 2, which the upscaler needs.');
  need(upscaler, c.webcodecs?.videoDecoder && c.webcodecs?.videoEncoder && c.webcodecs?.videoFrame, 'This browser does not support WebCodecs video, which the upscaler needs. Use the latest Chrome or Edge.');
  if (upscaler.ok) need(upscaler, c.encode && (c.encode.h264 || c.encode.vp9 || c.encode.av1), 'This browser cannot encode video at HD sizes.');
  need(upscaler, c.canvas?.offscreen, 'This browser does not support OffscreenCanvas.');
  if (upscaler.ok && !c.encode?.h264) upscaler.warnings.push('MP4 (H.264) encoding is not available here, so the result will be a WebM file.');
  if (mobile) upscaler.warnings.push('Phones can run out of memory on long or large videos. Try short clips.');
  warnMemory(upscaler, 'the upscaler');

  const remover = verdict();
  need(remover, c.wasm?.supported, 'This browser cannot run WebAssembly, which the AI model needs.');
  need(remover, c.workers?.worker && c.workers?.moduleWorker, 'This browser does not support module Web Workers.');
  need(remover, c.canvas?.offscreen && c.canvas?.imageBitmap, 'This browser lacks OffscreenCanvas / createImageBitmap, which the remover needs.');
  need(remover, c.storage?.cacheStorage, 'This browser blocks Cache Storage, so the AI model cannot be saved (private browsing?).');
  if (mobile) remover.warnings.push('Large photos may run out of memory on phones. The photo is reduced for the AI step, and the full size is only used for saving.');
  warnMemory(remover, 'the remover');
  // Burn-in subtitles: needs video encode/decode. The AI part is optional because the visitor can bring their own SRT/VTT file.
  const subtitles = verdict();
  need(subtitles, c.webcodecs?.videoDecoder && c.webcodecs?.videoEncoder && c.webcodecs?.videoFrame, 'This browser does not support WebCodecs video, which burning in subtitles needs. Use the latest Chrome or Edge.');
  if (subtitles.ok) need(subtitles, c.encode && (c.encode.h264 || c.encode.vp9 || c.encode.av1), 'This browser cannot encode video at HD sizes.');
  need(subtitles, c.canvas?.offscreen, 'This browser does not support OffscreenCanvas.');
  if (subtitles.ok && !captions.ok) subtitles.warnings.push(`Automatic subtitles are not available in this browser (${captions.reasons[0]}). You can still use your own SRT or VTT file.`);
  else if (subtitles.ok) subtitles.warnings.push(...captions.warnings.filter((w) => /one thread/.test(w)));
  if (subtitles.ok && !c.encode?.h264) subtitles.warnings.push('MP4 (H.264) encoding is not available here, so the result will be a WebM file.');
  if (mobile) subtitles.warnings.push('Phones can run out of memory on long or large videos. Try short clips.');
  warnMemory(subtitles, 'burning in subtitles');
  // FPS booster: the video pipeline of the upscaler plus the AI model.
  const fps = verdict();
  need(fps, c.wasm?.supported && c.workers?.worker && c.workers?.moduleWorker, 'This browser cannot run the AI model. Use the latest Chrome or Edge.');
  need(fps, c.webgl2, 'This browser does not support WebGL 2, which the FPS booster needs.');
  need(fps, c.webcodecs?.videoDecoder && c.webcodecs?.videoEncoder && c.webcodecs?.videoFrame, 'This browser does not support WebCodecs video, which the FPS booster needs. Use the latest Chrome or Edge.');
  if (fps.ok) need(fps, c.encode && (c.encode.h264 || c.encode.vp9 || c.encode.av1), 'This browser cannot encode video at HD sizes.');
  if (!c.webgpu?.adapter) fps.warnings.push('No graphics chip access here (WebGPU), so the AI runs on the processor. It works, but it is slower: start with a short clip.');
  if (fps.ok && !c.encode?.h264) fps.warnings.push('MP4 (H.264) encoding is not available here, so the result will be a WebM file.');
  if (mobile) fps.warnings.push('Phones can run out of memory on long or large videos. Try short clips.');
  warnMemory(fps, 'the FPS booster');
  // The other video tools: read and write video, some with an AI model.
  const video = verdict();
  need(video, c.wasm?.supported && c.workers?.worker && c.workers?.moduleWorker, 'This browser cannot run the AI model. Use the latest Chrome or Edge.');
  need(video, c.webcodecs?.videoDecoder && c.webcodecs?.videoEncoder && c.webcodecs?.videoFrame, 'This browser does not support WebCodecs video, which this tool needs. Use the latest Chrome or Edge.');
  if (video.ok) need(video, c.encode && (c.encode.h264 || c.encode.vp9 || c.encode.av1), 'This browser cannot encode video at HD sizes.');
  need(video, c.canvas?.offscreen, 'This browser does not support OffscreenCanvas.');
  if (video.ok && !c.encode?.h264) video.warnings.push('MP4 (H.264) encoding is not available here, so the result will be a WebM file.');
  if (mobile) video.warnings.push('Phones can run out of memory on long or large videos. Try short clips.');
  warnMemory(video, 'this tool');
  // ... and the ones whose model looks at every single frame.
  const videoai = { ...video, reasons: [...video.reasons], warnings: [...(c.webgpu?.adapter ? [] : ['No graphics chip access here (WebGPU), so the AI runs on the processor. It works, but it is slower: start with a short clip.']), ...video.warnings] };
  return { captions, upscaler, remover, subtitles, fps, video, videoai };
}

/** One readable message when a tool cannot run, or null. */
export const blockerMessage = (verdict) => (verdict.ok ? null : verdict.reasons[0]);

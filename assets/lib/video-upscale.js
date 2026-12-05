// Video upscaling pipeline: demux + decode (WebCodecs) -> GPU upscale -> encode (WebCodecs) -> mux.
// Audio is passed through untouched. Everything runs locally; nothing is uploaded.
import {
  Input, Output, Conversion, BlobSource, ALL_FORMATS, BufferTarget, Mp4OutputFormat, WebMOutputFormat,
  getFirstEncodableVideoCodec, QUALITY_HIGH, VideoSample, StreamTarget,
} from '../vendor/mediabunny.min.mjs';
import { GLUpscaler, webglAvailable } from './gl-upscaler.js';
import { planUpscale, sharpnessFor, noUpscaleMessage } from './upscale-plan.js';
import { MediaError } from './audio-extract.js';

/** Open a file and read what we need to plan the upscale. Throws MediaError with a friendly message. */
export async function probeVideo(file) {
  if (!webglAvailable()) throw new MediaError('no-webgl', 'Your browser does not support WebGL 2, which the upscaler needs. Try the latest Chrome, Edge or Firefox.');
  if (typeof VideoDecoder === 'undefined' || typeof VideoEncoder === 'undefined') {
    throw new MediaError('no-webcodecs', 'Your browser does not support WebCodecs, which the upscaler needs. Try the latest Chrome or Edge.');
  }
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let track;
  try {
    track = await input.getPrimaryVideoTrack();
  } catch {
    input.dispose?.();
    throw new MediaError('not-media', "This doesn't look like a video file. Try MP4, MOV or WebM.");
  }
  if (!track) { input.dispose?.(); throw new MediaError('no-video', 'No video was found in this file.'); }
  if (!(await track.canDecode())) {
    input.dispose?.();
    throw new MediaError('unsupported-codec', `Your browser can't play this video's format (${track.codec ?? 'unknown'}). Chrome or Edge can usually open it, or convert it to MP4 first.`);
  }
  const duration = await input.computeDuration();
  return { input, track, width: track.displayWidth, height: track.displayHeight, duration, codec: track.codec };
}

/**
 * Where the finished video is written. Large results (hundreds of MB to GB) must not sit in memory twice (once as the muxer's
 * buffer, once more when it is copied into a Blob), so the output goes to the browser's private file storage (OPFS) when it can,
 * and the final Blob is then backed by that file on disk. Falls back to memory where OPFS writing is not available.
 */
async function openOutputTarget() {
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('tmp-output', { create: true });
    for await (const [n, h] of dir.entries()) {          // leftovers from a tab that was closed before cleaning up
      try { if (h.kind === 'file' && Date.now() - (await h.getFile()).lastModified > 6 * 3600e3) await dir.removeEntry(n); } catch { /* in use */ }
    }
    const name = `out-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`;
    const handle = await dir.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    return { target: new StreamTarget(writable, { chunked: true, chunkSize: 8 * 2 ** 20 }), file: () => handle.getFile(), dispose: async () => { try { await writable.abort(); } catch { /* locked by the muxer or already closed */ } await dir.removeEntry(name).catch(() => {}); } };   // an open writer locks the file, so close it first
  } catch { return null; }
}

/**
 * Run the full upscale. Returns { blob, codec, container, width, height, audioKept, seconds }.
 * `handle.cancel()` aborts; the promise then rejects with name 'AbortError'.
 */
export function upscaleVideo(file, { scale, onProgress, sharpness, disk = true } = {}) {
  let conversion = null;
  let canceled = false;
  const handle = {
    cancel() { canceled = true; return conversion?.cancel(); },
    promise: null,
  };
  handle.promise = (async () => {
    const started = performance.now();
    const probe = await probeVideo(file);
    const plan = planUpscale(probe.width, probe.height, scale);
    if (!plan.ok) throw new MediaError('already-large', noUpscaleMessage(probe.width, probe.height));

    const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: plan.width, height: plan.height });
    if (!codec) throw new MediaError('no-encoder', `Your browser can't encode ${plan.width}×${plan.height} video. Try a smaller scale, or use Chrome or Edge.`);
    const container = codec === 'avc' ? 'mp4' : 'webm';
    const store = disk ? await openOutputTarget() : null;
    const output = new Output({ format: container === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(), target: store?.target ?? new BufferTarget() });

    const gl = new GLUpscaler(plan.width, plan.height, sharpness ?? sharpnessFor(plan.scale));
    const perf = (globalThis.__perf ??= { frames: 0, glCreated: 0, glDisposed: 0 });
    perf.glCreated++;
    try {
      conversion = await Conversion.init({
        input: probe.input,
        output,
        video: {
          codec,
          quality: QUALITY_HIGH,
          processedWidth: plan.width,
          processedHeight: plan.height,
          process: (sample) => {
            const t = performance.now();
            perf.frames++;
            const canvas = gl.draw(sample.toCanvasImageSource(), sample.displayWidth, sample.displayHeight);
            // Snapshot now: the shared canvas is overwritten by the next frame.
            const frame = new VideoFrame(canvas, { timestamp: sample.microsecondTimestamp, duration: sample.microsecondDuration });
            perf.processMs = (perf.processMs ?? 0) + (performance.now() - t);   // time spent in our GPU step (the rest is decode + encode)
            return new VideoSample(frame);
          },
        },
      });
      if (!conversion.isValid) throw new MediaError('conversion-invalid', "This video couldn't be converted in your browser.");
      const audioKept = !conversion.discardedTracks.some((d) => d.track.type === 'audio');
      conversion.onProgress = (p, t) => onProgress?.({ progress: p, time: t, elapsed: (performance.now() - started) / 1000 });
      try {
        await conversion.execute();
      } catch (e) {
        if (canceled) throw new DOMException('Cancelled', 'AbortError');
        throw e;
      }
      const mime = await output.getMimeType();
      const type = mime.split(';')[0];
      const blob = store ? new Blob([await store.file()], { type }) : new Blob([output.target.buffer], { type });
      return { blob, dispose: store?.dispose ?? (() => {}), stored: !!store, codec, container, width: plan.width, height: plan.height, scale: plan.scale, audioKept, seconds: (performance.now() - started) / 1000, duration: probe.duration };
    } catch (e) {
      if (store) { try { await output.cancel(); } catch { /* already finished or cancelled */ } store.dispose(); }      // release the file, then never leave a half-written one behind
      if (!canceled && /quota|space/i.test(String(e?.name) + String(e?.message))) throw new MediaError('no-space', "This device doesn't have enough free storage for the finished video. Free some space, or try a smaller scale.");
      throw e;
    } finally {
      gl.dispose(); perf.glDisposed++;
      probe.input.dispose?.();
    }
  })();
  return handle;
}

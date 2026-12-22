// Face-blur video pipeline: read frames (WebCodecs) -> hide the chosen faces -> encode -> mux. Audio is passed through untouched. Nothing is uploaded.
import { keepSound } from './keep-sound.js';
import { Input, BlobSource, ALL_FORMATS, CanvasSink, Output, Conversion, BufferTarget, Mp4OutputFormat, WebMOutputFormat, getFirstEncodableVideoCodec, QUALITY_HIGH, VideoSample } from '../vendor/mediabunny.min.mjs';
import { openOutputTarget } from './output-target.js';
import { MediaError } from './audio-extract.js';

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

export async function openVideo(file) {
  if (typeof VideoDecoder === 'undefined' || typeof VideoEncoder === 'undefined') throw new MediaError('no-webcodecs', 'Your browser does not support WebCodecs, which video needs. Try the latest Chrome or Edge.');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let track; try { track = await input.getPrimaryVideoTrack(); } catch { input.dispose?.(); throw new MediaError('not-media', "This file couldn't be opened as a video. It may be damaged, or not a video at all. Try MP4, MOV or WebM."); }
  if (!track) { input.dispose?.(); throw new MediaError('no-video', 'No video was found in this file.'); }
  if (!(await track.canDecode())) { input.dispose?.(); throw new MediaError('unsupported-codec', `Your browser can't read this video's format (${track.codec ?? 'unknown'}). Chrome or Edge can usually open it, or convert it to MP4 first.`); }
  return { input, track, width: track.displayWidth, height: track.displayHeight, duration: await input.computeDuration() };
}

/**
 * Look at the video every `step` seconds. Calls `onFrame(canvas, t)` (canvas is at most `long` px on its longest side) and reports progress 0..1.
 */
export async function scanFrames(video, { step = 0.2, long = 640, onFrame, onProgress, signal }) {
  const k = Math.min(1, long / Math.max(video.width, video.height));
  const sink = new CanvasSink(video.track, { width: Math.max(2, Math.round(video.width * k)), height: Math.max(2, Math.round(video.height * k)), fit: 'fill' });
  const times = []; for (let t = 0; t < video.duration; t += step) times.push(t);
  let i = 0;
  for await (const wrapped of sink.canvasesAtTimestamps(times)) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (wrapped) await onFrame(wrapped.canvas, times[i], k);
    i++; onProgress?.(i / times.length);
  }
  return { scale: k, step };
}

/** One frame at time t at (about) the given width, for thumbnails. */
export async function frameAt(video, t, width = 480) {
  const sink = new CanvasSink(video.track, { width, height: Math.max(2, Math.round(width * video.height / video.width)), fit: 'fill' });
  return (await sink.getCanvas(Math.min(t, Math.max(0, video.duration - 0.05))))?.canvas ?? null;
}

/**
 * @param {File} file
 * @param {(ctx:OffscreenCanvasRenderingContext2D, t:number, w:number, h:number)=>void} hideAt draws over the frame that was already painted at time t
 * Returns { cancel(), promise }; the promise resolves to { blob, dispose, container, codec, width, height, audioKept, seconds, duration, stored }.
 */
export function blurVideo(file, hideAt, { onProgress, disk = true } = {}) {
  let conversion = null, canceled = false;
  const handle = { cancel() { canceled = true; return conversion?.cancel(); }, promise: null };
  handle.promise = (async () => {
    const started = performance.now();
    const video = await openVideo(file);
    const width = even(video.width), height = even(video.height);
    const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height });
    if (!codec) throw new MediaError('no-encoder', `Your browser can't encode ${width}×${height} video. Try Chrome or Edge.`);
    const container = codec === 'avc' ? 'mp4' : 'webm';
    const store = disk ? await openOutputTarget() : null;
    const output = new Output({ format: container === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(), target: store?.target ?? new BufferTarget() });
    const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d', { alpha: false });
    try {
      conversion = await Conversion.init({
        input: video.input, output, ...(await keepSound(video.input, container)),
        video: {
          codec, quality: QUALITY_HIGH, processedWidth: width, processedHeight: height,
          process: (sample) => {
            ctx.drawImage(sample.toCanvasImageSource(), 0, 0, width, height);
            hideAt(ctx, sample.timestamp + sample.duration / 2, width, height);
            return new VideoSample(new VideoFrame(canvas, { timestamp: sample.microsecondTimestamp, duration: sample.microsecondDuration }));
          },
        },
      });
      if (!conversion.isValid) throw new MediaError('conversion-invalid', "This video couldn't be converted in your browser.");
      const audioKept = !conversion.discardedTracks.some((d) => d.track.type === 'audio');
      conversion.onProgress = (p, t) => onProgress?.({ progress: p, time: t, elapsed: (performance.now() - started) / 1000 });
      try { await conversion.execute(); } catch (e) { if (canceled) throw new DOMException('Cancelled', 'AbortError'); throw e; }
      const type = (await output.getMimeType()).split(';')[0];
      const blob = store ? new Blob([await store.file()], { type }) : new Blob([output.target.buffer], { type });
      return { blob, dispose: store?.dispose ?? (() => {}), stored: !!store, codec, container, width, height, audioKept, seconds: (performance.now() - started) / 1000, duration: video.duration };
    } catch (e) {
      if (store) { try { await output.cancel(); } catch { /* already finished */ } store.dispose(); }
      if (!canceled && /quota|space/i.test(String(e?.name) + String(e?.message))) throw new MediaError('no-space', "This device doesn't have enough free storage for the finished video. Free some space and try again.");
      throw e;
    } finally { video.input.dispose?.(); }
  })();
  return handle;
}

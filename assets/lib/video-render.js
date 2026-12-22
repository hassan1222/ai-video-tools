// The shared engine of the video tools: read frames (WebCodecs) -> let a model look at each one (several at a time) -> draw -> encode -> mux.
// Sound is passed through untouched unless the tool changes it. Nothing is uploaded.
import { keepSound } from './keep-sound.js';
import { Output, Conversion, BufferTarget, Mp4OutputFormat, WebMOutputFormat, getFirstEncodableVideoCodec, QUALITY_HIGH, VideoSample, EncodedPacketSink } from '../vendor/mediabunny.min.mjs';
import { openVideo } from './blur-video.js';
import { openOutputTarget } from './output-target.js';
import { MediaError } from './audio-extract.js';

export const even = (n) => Math.max(2, Math.round(n / 2) * 2);
/** Seconds that a finished video's clock is behind the source's clock (some files do not start at 0). */
export const startOf = async (video) => Math.max(0, await video.input.getFirstTimestamp());

/**
 * Runs one conversion and takes care of storage, cancelling, clean-up and error wording.
 * `build(video, { signal })` returns { video, audio, container?, dispose? } where video/audio are mediabunny conversion options.
 * Returns { cancel(), promise }; the promise resolves to { blob, dispose, container, audioKept, seconds, duration, ...extra() }.
 */
export function convertVideo(file, build, { onProgress, disk = true } = {}) {
  let conversion = null, canceled = false; const abort = new AbortController();
  const handle = { cancel() { canceled = true; abort.abort(); return conversion?.cancel(); }, promise: null };
  handle.promise = (async () => {
    let video = null, store = null, output = null, plan = null;
    const stop = () => { if (canceled) throw new DOMException('Cancelled', 'AbortError'); };
    try {
      video = await openVideo(file); stop();
      plan = await build(video, { signal: abort.signal }); stop();
      const started = performance.now(), container = plan.container ?? 'mp4';
      store = disk ? await openOutputTarget() : null; stop();
      output = new Output({ format: container === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(), target: store?.target ?? new BufferTarget() });
      conversion = await Conversion.init({ input: video.input, output, ...(plan.video && { video: plan.video }), ...(plan.audio ? { audio: plan.audio } : await keepSound(video.input, container)), showWarnings: false }); stop();
      if (!conversion.isValid || conversion.discardedTracks.some((d) => d.track === video.track)) throw new MediaError('conversion-invalid', "This video couldn't be converted in your browser. Try Chrome or Edge.");
      const audioKept = !conversion.discardedTracks.some((d) => d.track.type === 'audio');
      if (plan.needsAudio && !audioKept) throw new MediaError('no-audio-encoder', "This browser can't write the new sound into a video. Try the latest Chrome or Edge.");
      conversion.onProgress = (p) => onProgress?.({ progress: p, elapsed: (performance.now() - started) / 1000 });
      await conversion.execute();
      const type = (await output.getMimeType()).split(';')[0];
      const blob = store ? new Blob([await store.file()], { type }) : new Blob([output.target.buffer], { type });
      return { blob, dispose: store?.dispose ?? (() => {}), container, audioKept, seconds: (performance.now() - started) / 1000, duration: video.duration, width: video.width, height: video.height, ...plan.extra?.() };
    } catch (e) {
      if (store) { try { await output?.cancel(); } catch { /* already finished */ } store.dispose(); }
      if (canceled) throw new DOMException('Cancelled', 'AbortError');
      if (/quota|space/i.test(String(e?.name) + String(e?.message))) throw new MediaError('no-space', "This device doesn't have enough free storage for the finished video. Free some space and try again.");
      throw e;
    } finally { plan?.dispose?.(); video?.input.dispose?.(); }
  })();
  return handle;
}

/**
 * Conversion options that redraw every frame.
 * @param o.width,o.height size of the new video
 * @param o.lanes how many frames may be looked at together (0 = draw does not need a model)
 * @param o.look (canvas, i, t) => Promise|value: what the model says about this frame. `canvas` is the source frame, upright.
 * @param o.draw (ctx, canvas, { t, i, data, prev, next }) paints the new frame (or, with alpha, returns its RGBA pixels); prev/next are the neighbours' data (null at the ends)
 * @param o.alpha keep transparency (WebM, VP9)
 */
export async function redraw(video, { width, height, lanes = 0, look, draw, alpha = false }) {
  const codec = alpha ? await getFirstEncodableVideoCodec(['vp9', 'vp8'], { width, height }) : await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height });
  if (!codec) throw new MediaError('no-encoder', `Your browser can't encode ${width}×${height} video. Try Chrome or Edge.`);
  const sw = even(video.width), sh = even(video.height), depth = lanes ? lanes + 1 : 0, offset = await startOf(video);
  const ring = Array.from({ length: depth + 2 }, () => new OffscreenCanvas(sw, sh)), ctxs = ring.map((c) => c.getContext('2d', { alpha: false }));
  const out = new OffscreenCanvas(width, height), ctx = out.getContext('2d', { alpha });
  const last = await new EncodedPacketSink(video.track).getPacket(Infinity, { metadataOnly: true }), span = last ? last.timestamp - await video.track.getFirstTimestamp() : 0;
  const queue = []; let i = -1, first = null, prev = null;
  const finish = async () => {
    const f = queue.shift(), data = await f.data, next = queue[0] ? await queue[0].data : null;
    const raw = draw(ctx, f.canvas, { t: f.t, i: f.i, data, prev, next }), time = { timestamp: f.us, duration: f.dur }; prev = data ?? null;
    return new VideoSample(alpha && raw ? new VideoFrame(raw, { format: 'RGBA', codedWidth: width, codedHeight: height, ...time }) : new VideoFrame(out, { ...time, ...(alpha && { alpha: 'keep' }) }));
  };
  return {
    container: codec === 'avc' ? 'mp4' : 'webm',
    video: {
      codec, quality: QUALITY_HIGH, processedWidth: width, processedHeight: height, ...(alpha && { alpha: 'keep' }),
      process: async (sample) => {
        i++; first ??= sample.timestamp;
        const slot = i % ring.length, t = sample.timestamp + sample.duration / 2 + offset; ctxs[slot].drawImage(sample.toCanvasImageSource(), 0, 0, sw, sh);
        const data = look ? Promise.resolve(look(ring[slot], i, t)) : null; data?.catch(() => {});
        queue.push({ i, t, canvas: ring[slot], data, us: sample.microsecondTimestamp, dur: sample.microsecondDuration });
        const end = sample.timestamp - first >= span - 1e-3, done = [];
        while (queue.length > (end ? 0 : depth)) done.push(await finish());
        return done.length ? done : null;
      },
    },
  };
}

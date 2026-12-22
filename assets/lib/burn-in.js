// Burn subtitles into a video: demux + decode (WebCodecs) -> draw the frame and the caption on a 2D canvas -> encode -> mux.
// Audio is passed through untouched. Everything runs locally; nothing is uploaded.
import { keepSound } from './keep-sound.js';
import { Output, Conversion, BufferTarget, Mp4OutputFormat, WebMOutputFormat, getFirstEncodableVideoCodec, QUALITY_HIGH, VideoSample } from '../vendor/mediabunny.min.mjs';
import { probeVideo } from './video-upscale.js';
import { openOutputTarget } from './output-target.js';
import { drawCaption, DEFAULT_STYLE } from './subtitle-render.js';
import { activeCue } from './captions-format.js';
import { MediaError } from './audio-extract.js';

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/**
 * @param {File} file the video
 * @param {{start:number,end:number,text:string}[]} cues sorted, non-overlapping
 * @param {{size:string,position:string,look:string}} style
 * Returns a handle { promise, cancel() }; the promise resolves to { blob, dispose, codec, container, width, height, audioKept, seconds, duration, stored }.
 */
export function burnSubtitles(file, cues, style = DEFAULT_STYLE, { onProgress, disk = true } = {}) {
  let conversion = null, canceled = false;
  const handle = { cancel() { canceled = true; return conversion?.cancel(); }, promise: null };
  handle.promise = (async () => {
    const started = performance.now();
    const probe = await probeVideo(file);
    const width = even(probe.width), height = even(probe.height);
    const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height });
    if (!codec) throw new MediaError('no-encoder', `Your browser can't encode ${width}×${height} video. Try Chrome or Edge.`);
    const container = codec === 'avc' ? 'mp4' : 'webm';
    const store = disk ? await openOutputTarget() : null;
    const output = new Output({ format: container === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(), target: store?.target ?? new BufferTarget() });
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: false });
    const perf = (globalThis.__perf ??= { frames: 0 });
    try {
      conversion = await Conversion.init({
        input: probe.input, output, ...(await keepSound(probe.input, container)),
        video: {
          codec, quality: QUALITY_HIGH, processedWidth: width, processedHeight: height,
          process: (sample) => {
            perf.frames++;
            ctx.drawImage(sample.toCanvasImageSource(), 0, 0, width, height);
            const at = sample.timestamp + sample.duration / 2;
            const cue = activeCue(cues, at);                                          // the caption that is on screen for most of this frame
            if (cue) drawCaption(ctx, cue.text, width, height, style, at - cue.start, cue.end - cue.start);
            return new VideoSample(new VideoFrame(canvas, { timestamp: sample.microsecondTimestamp, duration: sample.microsecondDuration }));
          },
        },
      });
      if (!conversion.isValid) throw new MediaError('conversion-invalid', "This video couldn't be converted in your browser.");
      const audioKept = !conversion.discardedTracks.some((d) => d.track.type === 'audio');
      conversion.onProgress = (p, t) => onProgress?.({ progress: p, time: t, elapsed: (performance.now() - started) / 1000 });
      try { await conversion.execute(); }
      catch (e) { if (canceled) throw new DOMException('Cancelled', 'AbortError'); throw e; }
      const mime = await output.getMimeType();
      const type = mime.split(';')[0];
      const blob = store ? new Blob([await store.file()], { type }) : new Blob([output.target.buffer], { type });
      return { blob, dispose: store?.dispose ?? (() => {}), stored: !!store, codec, container, width, height, audioKept, seconds: (performance.now() - started) / 1000, duration: probe.duration };
    } catch (e) {
      if (store) { try { await output.cancel(); } catch { /* already finished or cancelled */ } store.dispose(); }
      if (!canceled && /quota|space/i.test(String(e?.name) + String(e?.message))) throw new MediaError('no-space', "This device doesn't have enough free storage for the finished video. Free some space and try again.");
      throw e;
    } finally {
      probe.input.dispose?.();
    }
  })();
  return handle;
}

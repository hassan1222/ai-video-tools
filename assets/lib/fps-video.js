// FPS booster pipeline: read frames (WebCodecs) -> AI finds the motion on a small copy -> new frames drawn at full size (WebGL) -> encode.
// Sound is passed through untouched. Nothing is uploaded.
import { keepSound } from './keep-sound.js';
import { Output, Conversion, BufferTarget, Mp4OutputFormat, WebMOutputFormat, getFirstEncodableVideoCodec, QUALITY_HIGH, VideoSample, EncodedPacketSink } from '../vendor/mediabunny.min.mjs';
import { openVideo } from './blur-video.js';
import { openOutputTarget } from './output-target.js';
import { MediaError } from './audio-extract.js';
import { MotionEngine } from './motion-engine.js';
import { GLWarp } from './gl-warp.js';
import { plainColour } from './plain-colour.js';
import { planFps, framesBetween, motionSize, difference, isCut } from './fps-plan.js';

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const MAX_GAP = 0.25;             // a longer pause between two source frames is a still picture, not movement

export async function probeFps(file) {
  const video = await openVideo(file);
  const stats = await video.track.computePacketStats(240);
  return { ...video, fps: stats.averagePacketRate };
}

/** Returns { cancel(), promise }; the promise resolves to { blob, dispose, container, width, height, fps, audioKept, seconds, device, made, kept, cuts }. */
export function boostFps(file, { target, onProgress, onStage, disk = true, forceCpu = false } = {}) {
  let conversion = null, canceled = false; const abort = new AbortController();
  const handle = { cancel() { canceled = true; abort.abort(); engine?.dispose(); return conversion?.cancel(); }, promise: null };
  let engine = null;
  handle.promise = (async () => {
    let video = null, store = null, output = null, gl = null;
    const stop = () => { if (canceled) throw new DOMException('Cancelled', 'AbortError'); };
    try {
      video = await probeFps(file); stop();
      const plan = planFps(video.fps, target);
      if (!plan.ok) throw new MediaError('already-smooth', `This video already plays at ${Math.round(video.fps)} fps, so there is nothing to add.`);
      const width = even(video.width), height = even(video.height);
      const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height, frameRate: plan.fps });
      if (!codec) throw new MediaError('no-encoder', `Your browser can't make a ${width}×${height} video at ${plan.target} fps. Try a lower frame rate, or use Chrome or Edge.`);
      onStage?.('model', 0);
      engine = await MotionEngine.open((gpu) => motionSize(video.width, video.height, gpu ? 640 * 384 : undefined), { signal: abort.signal, forceCpu, onProgress: (p) => onStage?.('model', p) }); stop();
      onStage?.('frames');
      const started = performance.now(), depth = engine.lanes + 1, { w, h } = engine;
      gl = new GLWarp(width, height, w, h, depth + 2); const plain = plainColour();
      const small = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true, alpha: false }); small.imageSmoothingQuality = 'high';
      const shrink = (src) => { small.drawImage(src, 0, 0, w, h); const d = small.getImageData(0, 0, w, h).data, n = w * h, o = new Float32Array(3 * n); for (let i = 0; i < n; i++) { o[i] = d[i * 4] / 255; o[n + i] = d[i * 4 + 1] / 255; o[2 * n + i] = d[i * 4 + 2] / 255; } return o; };

      const lastPacket = await new EncodedPacketSink(video.track).getPacket(Infinity, { metadataOnly: true }), firstTs = await video.track.getFirstTimestamp();
      const span = lastPacket ? lastPacket.timestamp - firstTs : 0;                       // first frame to last frame: tells us when to empty the queue
      const container = codec === 'avc' ? 'mp4' : 'webm';
      store = disk ? await openOutputTarget() : null; stop();
      output = new Output({ format: container === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(), target: store?.target ?? new BufferTarget() });

      const count = { made: 0, kept: 0, cuts: 0 }, queue = []; let index = -1, base = 0, prev = null;
      const emit = (k, i, motion) => { const us = Math.round((base + k / plan.fps) * 1e6), next = Math.round((base + (k + 1) / plan.fps) * 1e6); return new VideoSample(new VideoFrame(gl.draw(i, motion), { timestamp: us, duration: next - us })); };
      /** Finish the oldest gap: frame `i` to frame `i+1`. */
      const finish = async ({ i, a, b, items }) => {
        const out = []; let cut = null;
        for (const it of items) {
          const m = it.motion && cut !== true ? await it.motion : null;
          if (m && cut === null && (cut = isCut(a, b, m, w, h))) count.cuts++;
          if (m && !cut) { out.push(emit(it.k, i, m)); count.made++; } else { out.push(emit(it.k, it.u < 0.5 ? i : i + 1)); count.kept++; }
        }
        return out;
      };
      conversion = await Conversion.init({
        input: video.input, output, ...(await keepSound(video.input, container)),
        video: {
          codec, quality: QUALITY_HIGH, processedWidth: width, processedHeight: height,
          process: async (sample) => {
            const src = sample.toCanvasImageSource(), out = []; index++;
            const cur = { t: sample.timestamp, px: shrink(src) };
            if (!prev) base = cur.t;
            else {
              const items = framesBetween(prev.t - base, cur.t - base, plan.fps), still = cur.t - prev.t > MAX_GAP || difference(prev.px, cur.px) < 0.0015;
              for (const it of items) if (it.u < 1 && !still) { it.motion = engine.motion(prev.px, cur.px, it.u); it.motion.catch(() => {}); } else if (it.u < 1) it.u = 0;
              queue.push({ i: index - 1, a: prev.px, b: cur.px, items });
            }
            gl.upload(index, plain(src, width, height));
            if (!prev) { out.push(emit(0, 0)); count.kept++; }
            prev = cur;
            const last = cur.t - base >= span - 1e-3;
            while (queue.length > (last ? 0 : depth - 1)) out.push(...await finish(queue.shift()));
            if (last) {                                                  // hold the final picture for as long as the original did
              for (const it of framesBetween(cur.t - base, cur.t - base + Math.min(1, sample.duration), plan.fps)) if (it.u < 1) { out.push(emit(it.k, index)); count.kept++; }
            }
            return out.length ? out : null;
          },
        },
      });
      stop();
      if (!conversion.isValid) throw new MediaError('conversion-invalid', "This video couldn't be converted in your browser.");
      const audioKept = !conversion.discardedTracks.some((d) => d.track.type === 'audio');
      conversion.onProgress = (p) => onProgress?.({ progress: p, elapsed: (performance.now() - started) / 1000 });
      await conversion.execute();
      const type = (await output.getMimeType()).split(';')[0];
      const blob = store ? new Blob([await store.file()], { type }) : new Blob([output.target.buffer], { type });
      return { blob, dispose: store?.dispose ?? (() => {}), codec, container, width, height, fps: plan.fps, target: plan.target, sourceFps: video.fps, audioKept, seconds: (performance.now() - started) / 1000, duration: video.duration, device: engine.device, ...count };
    } catch (e) {
      if (store) { try { await output?.cancel(); } catch { /* already finished */ } store.dispose(); }
      if (canceled) throw new DOMException('Cancelled', 'AbortError');
      if (/quota|space/i.test(String(e?.name) + String(e?.message))) throw new MediaError('no-space', "This device doesn't have enough free storage for the finished video. Free some space and try again.");
      throw e;
    } finally { gl?.dispose(); engine?.dispose(); video?.input.dispose?.(); }
  })();
  return handle;
}

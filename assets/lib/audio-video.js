// Video tools that change the sound: put cleaned sound back into the video, and cut the silent parts out of both.
import { AudioSample, VideoSample, Mp4OutputFormat, getFirstEncodableVideoCodec, QUALITY_HIGH } from '../vendor/mediabunny.min.mjs';
import { convertVideo, startOf, even } from './video-render.js';
import { moveFrame, partAfter } from './silence.js';
import { MediaError } from './audio-extract.js';

const RATE = 48000;
/** MP4 when it can hold the picture as it is, otherwise WebM. */
const boxFor = (codec) => (new Mp4OutputFormat().getSupportedVideoCodecs().includes(codec) && codec !== 'vp8' ? 'mp4' : 'webm');

/** Reads the 16-bit pieces of a processed recording as one long row of samples. */
class Pieces {
  constructor(blobs, counts) { this.blobs = blobs; this.counts = counts; this.k = -1; this.from = 0; this.data = null; }
  async read(pos, out) {
    let done = 0;
    while (done < out.length) {
      while (this.k < 0 || pos + done >= this.from + this.counts[this.k]) { if (this.k >= 0) this.from += this.counts[this.k]; this.k++; if (this.k >= this.blobs.length) { this.k = this.blobs.length - 1; this.from -= this.counts[this.k]; return out; } this.data = null; }
      this.data ??= new Int16Array(await this.blobs[this.k].arrayBuffer());
      const s = pos + done - this.from, n = Math.min(out.length - done, this.counts[this.k] - s); for (let i = 0; i < n; i++) out[done + i] = this.data[s + i] / 32768; done += n;
    }
    return out;
  }
}

/** Same picture (not re-encoded), cleaned sound. `clean` is the result of processFile(); wet 0..1 is the share of the cleaned sound. */
export function replaceSound(file, clean, { wet = 1 } = {}, opts) {
  return convertVideo(file, async (video) => {
    const dry = new Pieces(clean.orig, clean.pieceSamples), done = new Pieces(clean.proc, clean.pieceSamples); let pos = null; const offset = await startOf(video);
    return {
      container: boxFor(video.track.codec), needsAudio: true,
      audio: {
        numberOfChannels: 1, sampleRate: RATE, forceTranscode: true, processedNumberOfChannels: 1, processedSampleRate: RATE,
        process: async (s) => {
          // The place in the cleaned sound comes from the clock, so a late start or a gap cannot shift it. Tiny rounding differences are ignored.
          const n = s.numberOfFrames, want = Math.max(0, Math.round((s.timestamp + offset - clean.start) * RATE)); if (pos === null || want - pos > RATE * 0.02) pos = want;
          const a = await dry.read(pos, new Float32Array(n)), b = await done.read(pos, new Float32Array(n)); pos += n;
          for (let i = 0; i < n; i++) a[i] += (b[i] - a[i]) * wet;
          return new AudioSample({ data: a, format: 'f32', numberOfChannels: 1, sampleRate: RATE, timestamp: s.timestamp });
        },
      },
    };
  }, opts);
}

/** Keeps only the parts in `keep` (see planKeep), picture and sound together. */
export function cutSilence(file, keep, opts) {
  return convertVideo(file, async (video) => {
    const width = even(video.width), height = even(video.height), codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height }), offset = await startOf(video);
    if (!codec) throw new MediaError('no-encoder', `Your browser can't encode ${width}×${height} video. Try Chrome or Edge.`);
    const kept = keep.map((k) => ({ ...k, start: k.start - offset, end: k.end - offset })); let at = -1;
    const FADE = Math.round(RATE * 0.004);
    return {
      container: codec === 'avc' ? 'mp4' : 'webm', needsAudio: true,
      video: {
        codec, quality: QUALITY_HIGH, processedWidth: width, processedHeight: height,
        process: (s) => {
          const m = moveFrame(kept, s.timestamp, s.timestamp + s.duration); if (!m) return null;
          const us = Math.max(at + 1, Math.round(m.start * 1e6)); at = us;
          return new VideoSample(new VideoFrame(s.toCanvasImageSource(), { timestamp: us, duration: Math.max(1, Math.round(m.duration * 1e6)) }));
        },
      },
      audio: {
        sampleRate: RATE, forceTranscode: true, sampleFormat: 'f32', processedSampleRate: RATE,
        process: (s) => {
          const out = [], ch = s.numberOfChannels, n = s.numberOfFrames, from = Math.round(s.timestamp * RATE); let data = null;
          for (let p = partAfter(kept, s.timestamp); p; p = kept[kept.indexOf(p) + 1]) {
            const ps = Math.round(p.start * RATE), pe = Math.round(p.end * RATE), a = Math.max(from, ps), b = Math.min(from + n, pe); if (a >= from + n) break; if (b <= a) continue;
            if (!data) { data = new Float32Array(n * ch); s.copyTo(data, { planeIndex: 0, format: 'f32' }); }
            const part = data.slice((a - from) * ch, (b - from) * ch);
            for (let i = 0; i < b - a; i++) { const g = Math.min(1, (a + i - ps + 1) / FADE, (pe - a - i) / FADE); if (g < 1) for (let c = 0; c < ch; c++) part[i * ch + c] *= g; }   // no click at the joins
            out.push(new AudioSample({ data: part, format: 'f32', numberOfChannels: ch, sampleRate: RATE, timestamp: (Math.round(p.at * RATE) + a - ps) / RATE }));
          }
          return out.length ? out : null;
        },
      },
    };
  }, opts);
}

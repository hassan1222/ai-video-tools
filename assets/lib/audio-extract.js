// Extract speech audio from a video/audio file as 16 kHz mono Float32 (what Whisper expects).
// Primary path streams through mediabunny (low memory, any container). Fallback: the browser's own decoder.
import { Input, Output, Conversion, BlobSource, ALL_FORMATS, BufferTarget, WavOutputFormat } from '../vendor/mediabunny.min.mjs';
import { parseWav, WHISPER_SAMPLE_RATE } from './audio-chunks.js';

export class MediaError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

async function viaMediabunny(file, onProgress) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new MediaError('no-audio', 'This video has no audio track, so there is nothing to caption.');
    if (!(await track.canDecode())) throw new MediaError('unsupported-codec', 'unsupported audio codec');
    const output = new Output({ format: new WavOutputFormat(), target: new BufferTarget() });
    const conversion = await Conversion.init({
      input,
      output,
      video: { discard: true },
      audio: { numberOfChannels: 1, sampleRate: WHISPER_SAMPLE_RATE, codec: 'pcm-s16' },
    });
    if (!conversion.isValid) throw new MediaError('unsupported-codec', 'audio could not be converted');
    conversion.onProgress = (p) => onProgress?.(p);
    await conversion.execute();
    const samples = parseWav(output.target.buffer).samples;
    // Audio that starts later than the file's start: keep that offset so captions land on the media timeline.
    let pad = 0;
    try { pad = Math.min(3600, Math.max(0, (await track.getFirstTimestamp()) - (await input.getFirstTimestamp()))); } catch { /* unknown: no offset */ }
    if (pad > 0.05) {
      const out = new Float32Array(Math.round(pad * WHISPER_SAMPLE_RATE) + samples.length);
      out.set(samples, out.length - samples.length);
      return out;
    }
    return samples;
  } finally {
    input.dispose?.();
  }
}

/** Does the start of the file look like a known audio/video container? (Safari's decoder can crash its page on other data, so we never hand it anything else.) */
export function looksLikeMedia(b) {
  const t = (o, str) => [...str].every((ch, i) => b[o + i] === ch.charCodeAt(0));
  return t(0, 'RIFF') || t(0, 'ID3') || t(0, 'OggS') || t(0, 'fLaC') || t(0, 'FORM') || t(0, '#!AMR') || t(0, 'wvpk') || t(0, 'MAC ') || t(0, 'FLV') || t(0, 'caff') || t(0, '.RMF') || t(0, 'ADIF') || (b[0] === 0x0b && b[1] === 0x77) || (b[0] === 0 && b[1] === 0 && b[2] === 1 && (b[3] === 0xba || b[3] === 0xb3)) || t(4, 'ftyp') || t(4, 'moov') || t(4, 'mdat') || t(4, 'free') || t(4, 'wide') || t(4, 'skip')
    || (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) || (b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xb2 && b[3] === 0x75) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) || (b[0] === 0x47 && b[188] === 0x47);
}

async function viaWebAudio(file) {
  if (file.size > 400e6) throw new MediaError('too-large', 'This file is too large for this browser to read. Try Chrome or Edge, or a smaller file.');
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  const ctx = new Ctx({ sampleRate: WHISPER_SAMPLE_RATE });
  try {
    const data = await file.arrayBuffer();
    if (!looksLikeMedia(new Uint8Array(data, 0, Math.min(data.byteLength, 200)))) throw new MediaError('unsupported', "This file couldn't be read. Is it a video or audio file? Try MP4, MOV, WebM, MP3 or WAV.");
    // Some browsers (Safari) never answer for data they cannot decode: give up after a while instead of waiting forever.
    const buf = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new MediaError('unsupported', "This file couldn't be read. Is it a video or audio file? Try MP4, MOV, WebM, MP3 or WAV.")), Math.min(180_000, 10_000 + file.size / 20_000));
      const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
      try { Promise.resolve(ctx.decodeAudioData(data, done(resolve), done(reject))).then(done(resolve), done(reject)); } catch (e) { done(reject)(e); }
    });
    const out = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < ch.length; i++) out[i] += ch[i] / buf.numberOfChannels;
    }
    return out;
  } finally {
    ctx.close?.();
  }
}

/** Runs a job that reports progress; if nothing is reported for `ms`, the job is abandoned (some browsers never settle on files they cannot decode). */
function withStallGuard(job, ms = 15_000) {
  return new Promise((resolve, reject) => {
    let timer; const kick = () => { clearTimeout(timer); timer = setTimeout(() => reject(new MediaError('stalled', 'stalled')), ms); };
    kick(); job(kick).then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

/** @returns {Promise<Float32Array>} mono samples at 16 kHz */
export async function extractAudio(file, onProgress) {
  if (!file.size) throw new MediaError('empty', 'This file is empty (0 bytes), so there is nothing to read. Try another file.');
  try {
    return await withStallGuard((report) => viaMediabunny(file, (p) => { report(); onProgress?.(p); }));
  } catch (err) {
    if (err instanceof MediaError && err.code === 'no-audio') throw err;
    console.warn('Streaming audio extraction failed, trying browser decoder:', err);
    try {
      return await viaWebAudio(file);
    } catch (err2) {
      if (err2 instanceof MediaError) throw err2;
      throw new MediaError('unsupported', "This file couldn't be read. Is it a video or audio file? Try MP4, MOV, WebM, MP3 or WAV.");
    }
  }
}

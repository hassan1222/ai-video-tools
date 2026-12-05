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
    return parseWav(output.target.buffer).samples;
  } finally {
    input.dispose?.();
  }
}

async function viaWebAudio(file) {
  if (file.size > 400e6) throw new MediaError('too-large', 'This file is too large for this browser to read. Try Chrome or Edge, or a smaller file.');
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  const ctx = new Ctx({ sampleRate: WHISPER_SAMPLE_RATE });
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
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

/** @returns {Promise<Float32Array>} mono samples at 16 kHz */
export async function extractAudio(file, onProgress) {
  try {
    return await viaMediabunny(file, onProgress);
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

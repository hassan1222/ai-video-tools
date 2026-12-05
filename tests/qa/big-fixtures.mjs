// Large, long and corrupted fixtures for the size-scaling tests. Built once with ffmpeg (deterministic), cached in tests/fixtures/v3/big.
import { existsSync, mkdirSync, readdirSync, writeFileSync, readFileSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { FX, LS, ff } from './fixtures.mjs';

export const BIG = join(FX, 'big'); mkdirSync(BIG, { recursive: true });
const once = (name, build) => { const p = join(BIG, name); if (!existsSync(p)) { const t = Date.now(); build(p); console.log(`built ${name} (${(statSync(p).size / 1e6).toFixed(1)} MB, ${((Date.now() - t) / 1000).toFixed(0)} s)`); } return p; };

/** All LibriSpeech clips joined (real speech, ~minutes), the unit that longer files loop. */
export function speechBase() {
  return once('speech-base.wav', (o) => {
    const list = join(BIG, 'list.txt');
    writeFileSync(list, readdirSync(LS).filter((f) => f.endsWith('.flac')).sort().map((f) => `file '${join(LS, f)}'`).join('\n'));
    ff('-f', 'concat', '-safe', '0', '-i', list, '-ar', '16000', '-ac', '1', o);
  });
}
const baseSec = () => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', speechBase()]).toString());

/** speech of `minutes` length: the base looped */
export function longAudio(minutes, ext = 'm4a') {
  const base = speechBase();
  const codec = ext === 'mp3' ? ['-c:a', 'libmp3lame', '-b:a', '96k'] : ext === 'wav' ? [] : ['-c:a', 'aac', '-b:a', '96k'];
  return once(`speech-${minutes}min.${ext}`, (o) => ff('-stream_loop', String(Math.ceil((minutes * 60) / baseSec())), '-i', base, '-t', String(minutes * 60), ...codec, o));
}
/** video with the speech as audio. `mbps` controls the file size. */
export function longVideo(minutes, { w = 1280, h = 720, mbps = 4 } = {}) {
  const base = speechBase();
  return once(`video-${w}x${h}-${minutes}min-${mbps}mbps.mp4`, (o) => ff('-f', 'lavfi', '-i', `testsrc2=s=${w}x${h}:r=30`, '-stream_loop', String(Math.ceil((minutes * 60) / baseSec())), '-i', base,
    '-t', String(minutes * 60), '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', `${mbps}M`, '-maxrate', `${mbps}M`, '-bufsize', `${mbps * 2}M`, '-pix_fmt', 'yuv420p', '-g', '60', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', o));
}
/** short real-ish clip for the upscaler at a given resolution/duration */
export function clip(w, h, sec, fps = 30, mbps = 0) {
  return once(`clip-${w}x${h}-${sec}s-${fps}fps.mp4`, (o) => ff('-f', 'lavfi', '-i', `testsrc2=s=${w}x${h}:r=${fps}`, '-f', 'lavfi', '-i', 'sine=f=440:r=44100', '-t', String(sec),
    '-c:v', 'libx264', '-preset', 'veryfast', ...(mbps ? ['-b:v', `${mbps}M`] : ['-crf', '23']), '-pix_fmt', 'yuv420p', '-c:a', 'aac', o));
}
/** big photos made from a real photo (tiled + noise so JPEG size is realistic) */
export function photo(megapixels, fmt = 'jpg') {
  const w = Math.round(Math.sqrt(megapixels * 1e6 * 4 / 3)), h = Math.round(w * 3 / 4);
  return once(`photo-${megapixels}mp.${fmt}`, (o) => ff('-i', join(FX, 'cats.jpg'), '-vf', `scale=${w}:${h}:flags=bicubic,noise=alls=6:allf=t`, '-frames:v', '1', ...(fmt === 'jpg' ? ['-q:v', '3'] : []), o));
}

// ---------- corrupted variants of a valid file ----------
const bytes = (f) => readFileSync(f);
export function corrupt(src, kind) {
  const ext = src.slice(src.lastIndexOf('.'));
  return once(`bad-${kind}-${src.split('/').pop()}`, (o) => {
    const b = bytes(src); let out;
    if (kind === 'truncated-50') out = b.subarray(0, Math.floor(b.length * 0.5));
    else if (kind === 'truncated-90') out = b.subarray(0, Math.floor(b.length * 0.9));
    else if (kind === 'header-only') out = b.subarray(0, 2048);
    else if (kind === 'zero-bytes') out = Buffer.alloc(0);
    else if (kind === 'zero-filled') out = Buffer.alloc(b.length);
    else if (kind === 'garbage-middle') { out = Buffer.from(b); let s = 7; for (let i = Math.floor(b.length * 0.4); i < Math.floor(b.length * 0.4) + Math.min(200_000, Math.floor(b.length * 0.1)); i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; out[i] = s & 255; } }
    else if (kind === 'random-bytes') { out = Buffer.alloc(Math.min(b.length, 5_000_000)); let s = 3; for (let i = 0; i < out.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; out[i] = s >> 8 & 255; } }
    else if (kind === 'wrong-extension') out = Buffer.from('this is plain text, not media at all\n'.repeat(1000));
    else if (kind === 'flipped-header') { out = Buffer.from(b); for (let i = 0; i < 64 && i < out.length; i++) out[i] ^= 0xff; }
    else throw new Error(kind);
    writeFileSync(o, out);
  });
}
export const CORRUPT_KINDS = ['truncated-50', 'truncated-90', 'header-only', 'zero-bytes', 'zero-filled', 'garbage-middle', 'random-bytes', 'wrong-extension', 'flipped-header'];

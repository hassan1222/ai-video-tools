// QA fixtures: generated deterministically with ffmpeg from public-domain / open speech (JFK clip, LibriSpeech samples).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FX = fileURLToPath(new URL('../fixtures/v3/', import.meta.url));
export const QA = join(FX, 'qa'); mkdirSync(QA, { recursive: true });
export const LS = join(FX, 'librispeech');
const JFK = fileURLToPath(new URL('../fixtures/v2/jfk.wav', import.meta.url));
export const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: 'pipe', maxBuffer: 1e9 });
const once = (name, build) => { const p = join(QA, name); if (!existsSync(p)) build(p); return p; };
export const probeJson = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]).toString());

export const JFK_TEXT = 'And so my fellow Americans ask not what your country can do for you ask what you can do for your country';
export const lsClips = () => readdirSync(LS).filter((f) => f.endsWith('.flac')).sort().map((f) => ({ id: f.replace('.flac', ''), path: join(LS, f), text: readFileSync(join(LS, f.replace('.flac', '.txt')), 'utf8') }));

const dur = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

export function captionFixtures() {
  const c = {};
  // ---- containers and codecs (same speech) ----
  c.mp3 = once('jfk.mp3', (o) => ff('-i', JFK, '-c:a', 'libmp3lame', '-b:a', '128k', o));
  c.m4a = once('jfk.m4a', (o) => ff('-i', JFK, '-c:a', 'aac', '-b:a', '96k', o));
  c.flac = once('jfk.flac', (o) => ff('-i', JFK, '-c:a', 'flac', o));
  c.ogg = once('jfk.ogg', (o) => ff('-i', JFK, '-c:a', 'libvorbis', o));
  c.opus = once('jfk-opus.ogg', (o) => ff('-i', JFK, '-c:a', 'libopus', o));
  c.wav48st = once('jfk-48k-stereo.wav', (o) => ff('-i', JFK, '-ar', '48000', '-ac', '2', o));
  c.wav44 = once('jfk-44k.wav', (o) => ff('-i', JFK, '-ar', '44100', o));
  c.wav8k = once('jfk-8k.wav', (o) => ff('-i', JFK, '-ar', '8000', o));
  c.wav24 = once('jfk-24bit.wav', (o) => ff('-i', JFK, '-c:a', 'pcm_s24le', o));
  const vid = (name, v, a, extra = []) => once(name, (o) => ff('-f', 'lavfi', '-i', 'color=c=0x203040:s=320x180:r=15:d=11', '-i', JFK, '-shortest', ...v, ...a, ...extra, o));
  c.mp4 = vid('jfk.mp4', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'], ['-c:a', 'aac']);
  c.mov = vid('jfk.mov', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'], ['-c:a', 'aac']);
  c.mkv = vid('jfk.mkv', ['-c:v', 'libvpx-vp9', '-b:v', '100k'], ['-c:a', 'libopus']);
  // ---- difficult audio (same speech, degraded) ----
  const mix = (name, chain) => once(name, (o) => ff('-i', JFK, ...chain, o));
  const noise = (g, kind = 'white') => ['-f', 'lavfi', '-t', '11', '-i', `anoisesrc=c=${kind}:a=${g}:r=16000`, '-filter_complex', '[0][1]amix=inputs=2:normalize=0', '-ar', '16000'];
  c.noise20 = mix('noise-snr20.wav', noise(0.035));
  c.noise10 = mix('noise-snr10.wav', noise(0.11));
  c.noise5 = mix('noise-snr5.wav', noise(0.19));
  c.hum = once('hum50.wav', (o) => ff('-i', JFK, '-f', 'lavfi', '-t', '11', '-i', 'sine=f=50:r=16000', '-filter_complex', '[1]volume=0.08[h];[0][h]amix=inputs=2:normalize=0', o));
  c.music = once('music.wav', (o) => ff('-i', JFK, '-f', 'lavfi', '-t', '11', '-i', 'sine=f=261:r=16000', '-f', 'lavfi', '-t', '11', '-i', 'sine=f=329:r=16000', '-f', 'lavfi', '-t', '11', '-i', 'sine=f=392:r=16000', '-filter_complex', '[1][2][3]amix=inputs=3:normalize=0,volume=0.12[m];[0][m]amix=inputs=2:normalize=0', o));
  c.clipped = mix('clipped.wav', ['-af', "volume=24dB,aeval='clip(val(0),-0.9,0.9)':c=same"]);
  c.quiet30 = mix('quiet-30dB.wav', ['-af', 'volume=-30dB']);
  c.quiet40 = mix('quiet-40dB.wav', ['-af', 'volume=-40dB']);
  c.quiet50 = mix('quiet-50dB.wav', ['-af', 'volume=-50dB']);
  c.fast15 = mix('fast-1.5x.wav', ['-af', 'atempo=1.5']);
  c.fast20 = mix('fast-2.0x.wav', ['-af', 'atempo=2.0']);
  // Two voices at once: the same speech plus a higher-pitched, faster copy (reinterpret the 44.1 kHz samples at 55.1 kHz = 1.25x faster and higher), starting 0.5 s later.
  c.overlap = once('overlap-two-voices.wav', (o) => {
    const shifted = join(QA, '_shifted.wav');
    ff('-i', JFK, '-af', 'asetrate=55125', '-ar', '16000', shifted);
    ff('-i', JFK, '-i', shifted, '-filter_complex', '[1:a]adelay=500|500[s];[0:a][s]amix=inputs=2:duration=longest:normalize=0', '-ar', '16000', o);
  });
  // ---- speech-free audio that should NOT produce captions ----
  c.silence30 = once('silence-30s.wav', (o) => ff('-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '30', o));
  c.trafficNoise = once('traffic-noise-20s.wav', (o) => ff('-f', 'lavfi', '-i', 'anoisesrc=c=brown:a=0.35:r=16000', '-t', '20', o));
  c.fanNoise = once('fan-noise-20s.wav', (o) => ff('-f', 'lavfi', '-i', 'anoisesrc=c=pink:a=0.08:r=16000', '-t', '20', o));
  c.musicOnly = once('music-only-20s.wav', (o) => ff('-f', 'lavfi', '-i', 'sine=f=261:r=16000', '-f', 'lavfi', '-i', 'sine=f=329:r=16000', '-f', 'lavfi', '-i', 'sine=f=392:r=16000', '-filter_complex', '[0][1][2]amix=inputs=3:normalize=0,volume=0.5', '-t', '20', o));
  // ---- very short ----
  const ls0 = lsClips()[0].path;
  for (const s of [0.05, 0.2, 1, 2, 3]) c[`short${s}`] = once(`short-${s}s.wav`, (o) => ff('-i', ls0, '-t', String(s), '-ar', '16000', '-ac', '1', o));
  // ---- structure: long pauses, leading silence, speech that runs through a 30 s chunk boundary ----
  c.pause = once('speech-pause20-speech.wav', (o) => ff('-i', JFK, '-f', 'lavfi', '-t', '20', '-i', 'anullsrc=r=16000:cl=mono', '-i', JFK, '-filter_complex', '[0:a]aresample=16000[a];[1:a][2:a]concat=n=2:v=0:a=1[b];[a][b]concat=n=2:v=0:a=1', o));
  c.leadSilence = once('silence15-speech.wav', (o) => ff('-f', 'lavfi', '-t', '15', '-i', 'anullsrc=r=16000:cl=mono', '-i', JFK, '-filter_complex', '[0:a][1:a]concat=n=2:v=0:a=1', o));
  // continuous speech: LibriSpeech utterances back to back (no gaps) until >= 46 s, so a chunk cut MUST fall inside speech
  const clips = lsClips(); let total = 0; const picked = [];
  for (const cl of clips) { picked.push(cl); total += dur(cl.path); if (total >= 46) break; }
  c.continuousText = picked.map((p) => p.text).join(' ');
  c.continuousIds = picked.map((p) => p.id);
  c.continuous = once('continuous-46s.wav', (o) => ff(...picked.flatMap((p) => ['-i', p.path]), '-filter_complex',
    picked.map((_, i) => `[${i}:a]aresample=16000,aformat=channel_layouts=mono[a${i}]`).join(';') + ';' + picked.map((_, i) => `[a${i}]`).join('') + `concat=n=${picked.length}:v=0:a=1[out]`, '-map', '[out]', '-ar', '16000', o));
  return c;
}

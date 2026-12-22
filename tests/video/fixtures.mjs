// Test videos for the video tools: made with ffmpeg from photos and speech in this repo, plus a few real clips that are downloaded once.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, openSync, writeSync, closeSync, statSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../..', import.meta.url)); export const DIR = join(ROOT, 'tests/fixtures/video'); mkdirSync(DIR, { recursive: true });
const FX = (p) => join(ROOT, 'tests/fixtures', p), F = (n) => join(DIR, n);
const run = (out, ...a) => { if (existsSync(out)) return out; const tmp = out.replace(/(\.[^.]+)$/, '.part$1'); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...a, tmp], { cwd: ROOT }); renameSync(tmp, out); return out; };
const own = (out, make) => { if (!existsSync(out)) make(out); return out; };
const CLIPS = 'https://huggingface.co/datasets/raushan-testing-hf/videos-test/resolve/main/';
const get = (name, url) => own(F(name), (o) => { execFileSync('curl', ['-sSL', '--fail', '--retry', '5', '--retry-all-errors', '--retry-delay', '10', '-o', `${o}.part`, url]); renameSync(`${o}.part`, o); });
const X = ['-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p'], A = ['-c:a', 'aac', '-b:a', '96k'], JFK = FX('v2/jfk.wav');

export function makeFixtures() {
  /* real clips */
  const kid = get('real-kid.mp4', `${CLIPS}sample_demo_1.mp4`), big4k = get('real-4k-60mb.mp4', `${CLIPS}karate.mp4`), long = get('real-5min-55mb.mp4', `${CLIPS}Cooking_cake.mp4`), avi = get('real.avi', `${CLIPS}sample_video_2.avi`);
  const G = {}; const add = (id, file, note, x = {}) => { G[id] = { id, file, note, ...x }; };
  // The base clip: 1 s of a real child reading, with speech as sound.
  const base = run(F('base.mp4'), '-ss', '1', '-t', '1', '-i', kid, '-ss', '0.3', '-t', '1', '-i', JFK, '-map', '0:v', '-map', '1:a', '-ar', '48000', '-ac', '2', ...X, ...A, '-movflags', '+faststart');
  add('mp4', base, 'MP4, H.264 + AAC, 640×360, 1 s', { ok: 1 });
  add('mov', run(F('phone.mov'), '-i', base, '-c', 'copy'), 'MOV, H.264 + AAC', { ok: 1 });
  add('webm', run(F('vp9.webm'), '-i', base, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '6', '-b:v', '1M', '-c:a', 'libopus'), 'WebM, VP9 + Opus', { ok: 1 });
  add('vp8', run(F('vp8.webm'), '-i', base, '-c:v', 'libvpx', '-b:v', '1M', '-c:a', 'libvorbis'), 'WebM, VP8 + Vorbis', { ok: 1 });
  add('mkv', run(F('movie.mkv'), '-i', base, '-c', 'copy'), 'MKV, H.264 + AAC', { ok: 1 });
  add('av1', run(F('av1.mp4'), '-i', base, '-c:v', 'libaom-av1', '-cpu-used', '8', '-crf', '35', '-c:a', 'copy'), 'MP4 with AV1 picture', { ok: 1 });
  add('hevc', run(F('iphone-hevc.mp4'), '-i', base, '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-tag:v', 'hvc1', '-c:a', 'copy'), 'MP4 with HEVC/H.265 picture (new iPhones). This test browser has no HEVC decoder', { either: 1 });
  add('h264-10bit', run(F('h264-10bit.mp4'), '-i', base, '-c:v', 'libx264', '-pix_fmt', 'yuv420p10le', '-c:a', 'copy'), 'H.264 in 10-bit colour (rare)', { either: 1 });
  add('ts', run(F('tv.ts'), '-i', base, '-c', 'copy', '-f', 'mpegts'), 'MPEG-TS (.ts) recording', { either: 1 });
  add('avi', avi, 'AVI, an old container', { reject: 1 });
  add('gif', run(F('anim.gif'), '-i', base, '-t', '0.4', '-vf', 'scale=160:-2'), 'Animated GIF', { reject: 1 });
  /* sound */
  add('no-sound', run(F('no-sound.mp4'), '-i', base, '-an', '-c:v', 'copy'), 'Video without a sound track', { ok: 1, noAudio: 1 });
  add('silent-track', run(F('silent-track.mp4'), '-i', base, '-f', 'lavfi', '-t', '1', '-i', 'anullsrc=r=48000:cl=stereo', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', ...A), 'Sound track that is completely silent', { ok: 1, noSpeech: 1 });
  add('mono-8k', run(F('mono-8k.mov'), '-i', base, '-c:v', 'copy', '-c:a', 'pcm_s16le', '-ar', '8000', '-ac', '1'), 'Mono 8 kHz uncompressed sound', { ok: 1 });
  add('surround', run(F('surround.mp4'), '-i', base, '-c:v', 'copy', '-ac', '6', '-c:a', 'aac'), '5.1 surround sound', { ok: 1 });
  add('mp3-sound', run(F('mp3-sound.mp4'), '-i', base, '-c:v', 'copy', '-c:a', 'libmp3lame', '-ar', '44100'), 'MP3 sound inside MP4', { ok: 1 });
  add('late-sound', run(F('late-sound.mkv'), '-i', base, '-itsoffset', '0.4', '-i', base, '-map', '0:v', '-map', '1:a', '-c', 'copy'), 'Sound starts 0.4 s after the picture', { ok: 1 });
  add('two-tracks', run(F('two-tracks.mp4'), '-i', base, '-map', '0:v', '-map', '0:a', '-map', '0:a', '-c', 'copy'), 'Two sound tracks', { ok: 1 });
  /* shapes and sizes */
  add('tall', run(F('tall.mp4'), '-i', base, '-vf', 'crop=202:360,scale=360:640', ...X, '-c:a', 'copy'), 'Vertical 360×640', { ok: 1 });
  add('rotated', own(F('rotated.mp4'), (o) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-display_rotation', '90', '-i', base, '-c', 'copy', o])), 'Phone video with a rotation flag (stored sideways)', { ok: 1, turned: 1 });
  add('square', run(F('square.mp4'), '-i', base, '-vf', 'crop=360:360', ...X, '-c:a', 'copy'), 'Square 360×360', { ok: 1 });
  add('odd', run(F('odd.webm'), '-i', base, '-vf', 'scale=321:181', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '6', '-pix_fmt', 'yuv420p', '-c:a', 'libopus'), 'Odd size 321×181', { ok: 1 });
  add('tiny', run(F('tiny.mp4'), '-i', base, '-vf', 'scale=64:36', ...X, '-c:a', 'copy'), 'Tiny 64×36 picture', { ok: 1 });
  add('strip', run(F('strip.mp4'), '-i', base, '-vf', 'crop=640:64', ...X, '-c:a', 'copy'), 'Very wide strip 640×64', { ok: 1 });
  add('anamorphic', run(F('anamorphic.mp4'), '-i', base, '-vf', 'scale=360:288,setsar=16/11', ...X, '-c:a', 'copy'), 'Non-square pixels (old TV recording)', { ok: 1 });
  add('1080p60', run(F('1080p60.mp4'), '-i', base, '-t', '0.4', '-vf', 'scale=1920:1080,fps=60', ...X, '-c:a', 'copy'), 'Full HD 1920×1080 at 60 fps, 0.4 s', { ok: 1 });
  add('4k', run(F('4k.mp4'), '-ss', '2', '-t', '0.3', '-i', big4k, '-ss', '0.3', '-t', '0.3', '-i', JFK, '-map', '0:v', '-map', '1:a', ...X, ...A), '4K 3840×2160, 0.3 s', { ok: 1 });
  /* length and timing */
  add('one-frame', run(F('one-frame.mp4'), '-i', base, '-frames:v', '1', '-an', ...X), 'One single frame', { ok: 1, noAudio: 1 });
  add('blink', run(F('blink.mp4'), '-i', base, '-t', '0.16', ...X, ...A), 'Only 0.16 s long', { ok: 1 });
  add('vfr', run(F('vfr.mp4'), '-i', base, '-vf', "select='not(between(n,5,11))+eq(n,8)',setpts=PTS+0.004*random(1)/TB", '-fps_mode', 'vfr', ...X, '-c:a', 'copy'), 'Uneven frame times (screen recorder)', { ok: 1 });
  add('5fps', run(F('5fps.mp4'), '-i', base, '-vf', 'fps=5', ...X, '-c:a', 'copy'), 'Only 5 frames a second', { ok: 1 });
  add('offset', run(F('offset.mkv'), '-itsoffset', '3', '-i', base, '-c', 'copy'), 'Clock starts at 3 s instead of 0', { ok: 1 });
  add('fragmented', run(F('fragmented.mp4'), '-i', base, '-c', 'copy', '-movflags', 'frag_keyframe+empty_moov'), 'Fragmented MP4 (from a streaming site)', { ok: 1 });
  add('bframes', run(F('bframes.mp4'), '-i', base, '-c:v', 'libx264', '-bf', '8', '-g', '250', '-pix_fmt', 'yuv420p', '-c:a', 'copy'), 'Heavy compression with 8 B-frames', { ok: 1 });
  add('black', run(F('black.mp4'), '-f', 'lavfi', '-i', 'color=black:s=320x180:r=25:d=0.8', '-ss', '0.3', '-t', '0.8', '-i', JFK, ...X, ...A), 'Completely black picture', { ok: 1, noPerson: 1 });
  /* names */
  const copy = (n) => own(F(n), (o) => copyFileSync(base, o));
  add('hindi-name', copy('मेरा वीडियो 🎬 #1 (final) 100%.mp4'), 'Hindi letters, emoji and signs in the file name', { ok: 1 });
  add('caps', copy('HOLIDAY.MP4'), 'Capital letters in the ending (.MP4)', { ok: 1 });
  add('wrong-ending', copy('really-an-mp4.webm'), 'MP4 content named .webm', { ok: 1 });
  add('long-name', copy(`${'a very long name '.repeat(12)}.mp4`), 'File name of over 200 letters', { ok: 1 });
  /* wrong and broken files */
  const bytes = readFileSync(base), junk = (n, data) => own(F(n), (o) => writeFileSync(o, data));
  add('empty', junk('empty.mp4', ''), 'Empty file (0 bytes)', { reject: 1 });
  add('text', junk('text.mp4', 'This is only text, not a video.\n'.repeat(50)), 'Text file renamed to .mp4', { reject: 1 });
  add('txt', junk('notes.txt', 'just notes'), 'Text file (.txt)', { reject: 1 });
  add('random', junk('random.mp4', Buffer.from(Array.from({ length: 200000 }, (_, i) => (i * 7919 + (i >> 3) * 31) & 255))), 'Random bytes renamed to .mp4', { reject: 1 });
  add('photo', FX('faces/portrait.jpg'), 'A photo (.jpg)', { reject: 1 });
  add('photo-as-mp4', own(F('photo.mp4'), (o) => copyFileSync(FX('faces/portrait.jpg'), o)), 'Photo renamed to .mp4', { reject: 1 });
  add('pdf', junk('paper.pdf', '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'), 'PDF document', { reject: 1 });
  add('zip', junk('archive.mp4', Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(5000, 7)])), 'ZIP archive renamed to .mp4', { reject: 1 });
  add('wav', JFK, 'Sound file (.wav)', { audioOnly: 1 });
  add('audio-in-mp4', run(F('audio-only.mp4'), '-i', base, '-vn', '-c:a', 'copy'), 'MP4 with sound but no picture', { audioOnly: 1 });
  add('cut-off', own(F('cut-off.mp4'), (o) => { const s = F('nofast.mp4'); run(s, '-i', base, '-c', 'copy'); const b = readFileSync(s); writeFileSync(o, b.subarray(0, Math.floor(b.length * 0.6))); }), 'Download that stopped at 60% (index missing)', { reject: 1 });
  add('half', own(F('half.mp4'), (o) => writeFileSync(o, bytes.subarray(0, Math.floor(bytes.length * 0.6)))), 'Second half missing, index present', { either: 1 });
  add('header', junk('header.mp4', bytes.subarray(0, 40)), 'Only the first 40 bytes', { reject: 1 });
  add('scrambled', own(F('scrambled.mp4'), (o) => { const b = Buffer.from(bytes); for (let i = Math.floor(b.length * 0.35); i < b.length * 0.65; i++) b[i] = (b[i] * 31 + i) & 255; writeFileSync(o, b); }), 'Middle of the file is scrambled', { either: 1 });
  add('bit-rot', own(F('bit-rot.mp4'), (o) => { const b = Buffer.from(bytes); for (let i = Math.floor(b.length * 0.3); i < b.length; i += 9001) b[i] ^= 0xff; writeFileSync(o, b); }), 'A few damaged bytes here and there', { either: 1 });
  add('broken-webm', own(F('broken.webm'), (o) => { const b = readFileSync(F('vp9.webm')); writeFileSync(o, b.subarray(0, Math.floor(b.length * 0.5))); }), 'WebM cut in half', { either: 1 });
  /* big ones, used only by chosen cases */
  add('big-4k', big4k, '4K, 20 s, 58 MB', { big: 1 }); add('long', long, '720p, 5 minutes, 53 MB', { big: 1 }); add('kid', kid, 'Real 10 s clip of a child reading', { big: 1 });
  add('talk', run(F('talk.mp4'), '-f', 'lavfi', '-i', 'testsrc=s=640x360:r=25:d=17', '-i', JFK, '-filter_complex', '[1]atrim=0:4.7,asetpts=N/SR/TB[a];[1]atrim=4.7:11,asetpts=N/SR/TB[b];anullsrc=r=16000:cl=mono,atrim=0:3[s];anullsrc=r=16000:cl=mono,atrim=0:3[z];[a][s][b][z]concat=n=4:v=0:a=1,aresample=48000[x];anoisesrc=r=48000:a=0.03:d=17:s=7[n];[x][n]amix=2:normalize=0[o]', '-map', '0:v', '-map', '[o]', '-t', '17', ...X, ...A), 'Speech with two 3 s pauses and steady noise, 17 s', { big: 1 });
  return G;
}
export const sizeOf = (f) => { const n = statSync(f).size; return n < 1000 ? `${n} B` : n < 1e6 ? `${(n / 1000).toFixed(0)} KB` : `${(n / 1e6).toFixed(1)} MB`; };
if (process.argv[1] === fileURLToPath(import.meta.url)) { const g = makeFixtures(); console.log(Object.keys(g).length, 'files'); }

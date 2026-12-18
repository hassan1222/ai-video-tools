// Fixtures for the test matrix: many file types, sizes and broken variants. Built once with ffmpeg and cached in tests/fixtures/v4.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, statSync, openSync, writeSync, closeSync, readFileSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIR = fileURLToPath(new URL('../fixtures/v4/', import.meta.url)); mkdirSync(DIR, { recursive: true });
const JFK = fileURLToPath(new URL('../fixtures/v2/jfk.wav', import.meta.url));
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: 'pipe', maxBuffer: 1e9 });
const failed = [];
const once = (name, build) => { const p = join(DIR, name); if (!existsSync(p) || statSync(p).size === 0) { try { build(p); } catch (e) { failed.push(name); return null; } } return existsSync(p) ? p : null; };
const vsrc = (s = '320x180', d = 3, r = 15) => ['-f', 'lavfi', '-i', `testsrc2=s=${s}:r=${r}:d=${d}`];
const asrc = ['-t', '3', '-i', JFK];
const vid = (name, vc, ac, fmt = [], size = '320x180', d = 3, r = 15) => once(name, (o) => ff(...vsrc(size, d, r), ...asrc, '-shortest', ...vc, ...ac, ...fmt, o));
const img = (name, args = [], size = '200x150') => once(name, (o) => ff('-f', 'lavfi', '-i', `testsrc2=s=${size}:d=1`, '-frames:v', '1', ...args, o));
const aud = (name, args) => once(name, (o) => ff(...asrc, ...args, o));
const raw = (name, buf) => once(name, (o) => writeFileSync(o, buf));

export const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'], AAC = ['-c:a', 'aac'];
/** id -> { path, mime, kind } ; kind is what the file really is: video | audio | image | text | binary | caption */
export function build() {
  const F = {}; const add = (id, path, mime, kind) => { if (path) F[id] = { id, path, mime, kind }; };
  // video containers / codecs (3 s, speech)
  add('mp4', vid('t.mp4', H264, AAC), 'video/mp4', 'video');
  add('m4v', vid('t.m4v', H264, AAC, ['-f', 'mp4']), 'video/x-m4v', 'video');
  add('mov', vid('t.mov', H264, AAC), 'video/quicktime', 'video');
  add('webm', vid('t.webm', ['-c:v', 'libvpx-vp9', '-b:v', '200k'], ['-c:a', 'libopus']), 'video/webm', 'video');
  add('webm-vp8', vid('t-vp8.webm', ['-c:v', 'libvpx', '-b:v', '200k'], ['-c:a', 'libopus']), 'video/webm', 'video');
  add('mkv', vid('t.mkv', ['-c:v', 'libvpx-vp9', '-b:v', '200k'], ['-c:a', 'libopus']), 'video/x-matroska', 'video');
  add('mkv-h264', vid('t-h264.mkv', H264, AAC), 'video/x-matroska', 'video');
  add('avi', vid('t.avi', ['-c:v', 'mpeg4'], ['-c:a', 'libmp3lame']), 'video/x-msvideo', 'video');
  add('flv', vid('t.flv', ['-c:v', 'flv'], ['-c:a', 'libmp3lame']), 'video/x-flv', 'video');
  add('wmv', vid('t.wmv', ['-c:v', 'wmv2'], ['-c:a', 'wmav2']), 'video/x-ms-wmv', 'video');
  add('3gp', vid('t.3gp', ['-c:v', 'mpeg4'], AAC, ['-f', '3gp']), 'video/3gpp', 'video');
  add('mpg', vid('t.mpg', ['-c:v', 'mpeg1video'], ['-c:a', 'mp2']), 'video/mpeg', 'video');
  add('ts', vid('t.ts', H264, AAC), 'video/mp2t', 'video');
  add('hevc', vid('t-hevc.mp4', ['-c:v', 'libx265', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1'], AAC), 'video/mp4', 'video');
  add('av1', vid('t-av1.mp4', ['-c:v', 'libsvtav1', '-pix_fmt', 'yuv420p'], AAC), 'video/mp4', 'video');
  add('mp4-noaudio', once('t-noaudio.mp4', (o) => ff(...vsrc(), ...H264, o)), 'video/mp4', 'video');
  add('mp4-3audio', once('t-3audio.mp4', (o) => ff(...vsrc(), ...asrc, ...asrc, ...asrc, '-map', '0:v', '-map', '1:a', '-map', '2:a', '-map', '3:a', ...H264, ...AAC, '-shortest', o)), 'video/mp4', 'video');
  // audio
  add('mp3', aud('t.mp3', ['-c:a', 'libmp3lame']), 'audio/mpeg', 'audio');
  add('wav', aud('t.wav', ['-c:a', 'pcm_s16le']), 'audio/wav', 'audio');
  add('m4a', aud('t.m4a', ['-c:a', 'aac']), 'audio/mp4', 'audio');
  add('ogg', aud('t.ogg', ['-c:a', 'libvorbis']), 'audio/ogg', 'audio');
  add('opus', aud('t.opus', ['-c:a', 'libopus']), 'audio/ogg', 'audio');
  add('flac', aud('t.flac', ['-c:a', 'flac']), 'audio/flac', 'audio');
  add('aac', aud('t.aac', ['-c:a', 'aac', '-f', 'adts']), 'audio/aac', 'audio');
  add('wma', aud('t.wma', ['-c:a', 'wmav2']), 'audio/x-ms-wma', 'audio');
  add('aiff', aud('t.aiff', ['-c:a', 'pcm_s16be']), 'audio/aiff', 'audio');
  add('mp2', aud('t.mp2', ['-c:a', 'mp2']), 'audio/mpeg', 'audio');
  // images
  add('png', img('t.png'), 'image/png', 'image');
  add('jpg', img('t.jpg', ['-q:v', '3']), 'image/jpeg', 'image');
  add('webp', img('t.webp', ['-c:v', 'libwebp']), 'image/webp', 'image');
  add('gif', img('t.gif'), 'image/gif', 'image');
  add('bmp', img('t.bmp'), 'image/bmp', 'image');
  add('tiff', img('t.tiff'), 'image/tiff', 'image');
  add('avif', img('t.avif', ['-c:v', 'libaom-av1', '-still-picture', '1', '-pix_fmt', 'yuv420p']), 'image/avif', 'image');
  add('png-1x1', img('t-1x1.png', [], '1x1'), 'image/png', 'image');
  add('png-16bit', img('t-16bit.png', ['-pix_fmt', 'rgba64be']), 'image/png', 'image');
  add('png-gray', img('t-gray.png', ['-pix_fmt', 'gray']), 'image/png', 'image');
  add('jpg-gray', img('t-gray.jpg', ['-pix_fmt', 'gray']), 'image/jpeg', 'image');
  // text / documents / binaries / captions
  add('svg', raw('t.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#2fd27a"/><script>alert(1)</script></svg>'), 'image/svg+xml', 'image');
  add('pdf', raw('t.pdf', '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'), 'application/pdf', 'binary');
  add('txt', raw('t.txt', 'hello world\n'), 'text/plain', 'text');
  add('html', raw('t.html', '<h1>hi</h1><script>alert(1)</script>'), 'text/html', 'text');
  add('js', raw('t.js', 'alert(1)'), 'text/javascript', 'text');
  add('json', raw('t.json', '{"a":1}'), 'application/json', 'text');
  add('zip', raw('t.zip', Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(60)])), 'application/zip', 'binary');
  add('exe', raw('t.exe', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 1)])), 'application/x-msdownload', 'binary');
  add('docx', raw('t.docx', Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(100, 2)])), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'binary');
  add('srt', raw('t.srt', '1\n00:00:00,000 --> 00:00:02,000\nHello there\n\n2\n00:00:02,000 --> 00:00:03,000\nSecond line\n'), 'application/x-subrip', 'caption');
  add('vtt', raw('t.vtt', 'WEBVTT\n\n00:00.000 --> 00:02.000\nHello there\n\n00:02.000 --> 00:03.000\nSecond line\n'), 'text/vtt', 'caption');
  // broken / hostile
  const mp4 = F.mp4 && readFileSync(F.mp4.path);
  if (mp4) {
    add('mp4-truncated', raw('trunc.mp4', mp4.subarray(0, Math.floor(mp4.length * 0.45))), 'video/mp4', 'broken');
    add('mp4-headonly', raw('head.mp4', mp4.subarray(0, 48)), 'video/mp4', 'broken');
    const z = Buffer.from(mp4); for (let i = 200; i < z.length; i += 37) z[i] ^= 0xff; add('mp4-bitrot', raw('rot.mp4', z), 'video/mp4', 'broken');
    add('mp4-as-png', raw('mp4-as.png', mp4), 'image/png', 'video');
    add('mp4-no-ext', raw('mp4noext', mp4), 'video/mp4', 'video');
    add('MP4-upper', raw('T.MP4', mp4), 'video/mp4', 'video');
    add('mp4.exe', raw('t.mp4.exe', mp4), 'application/x-msdownload', 'video');
    add('exe.mp4', raw('t.exe.mp4', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(300, 7)])), 'video/mp4', 'broken');
  }
  const png = F.png && readFileSync(F.png.path);
  if (png) { add('png-as-mp4', raw('png-as.mp4', png), 'video/mp4', 'image'); add('png-truncated', raw('trunc.png', png.subarray(0, Math.floor(png.length / 2))), 'image/png', 'broken'); add('PNG-upper', raw('T.PNG', png), 'image/png', 'image'); }
  add('zero.mp4', raw('zero.mp4', Buffer.alloc(0)), 'video/mp4', 'broken');
  add('zero.png', raw('zero.png', Buffer.alloc(0)), 'image/png', 'broken');
  add('zero.mp3', raw('zero.mp3', Buffer.alloc(0)), 'audio/mpeg', 'broken');
  add('one-byte.mp4', raw('one.mp4', Buffer.from([0])), 'video/mp4', 'broken');
  const rnd = Buffer.alloc(200_000); let s = 12345; for (let i = 0; i < rnd.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; rnd[i] = s >> 16; }
  add('random.mp4', raw('rnd.mp4', rnd), 'video/mp4', 'broken'); add('random.mp3', raw('rnd.mp3', rnd), 'audio/mpeg', 'broken'); add('random.png', raw('rnd.png', rnd), 'image/png', 'broken'); add('random.jpg', raw('rnd.jpg', rnd), 'image/jpeg', 'broken');
  return F;
}
export const missing = () => failed;

/** Larger media, built lazily (they take a few seconds each). */
export function sized() {
  const S = {}; const add = (id, path, mime, kind) => { if (path) S[id] = { id, path, mime, kind }; };
  add('v-16x16', vid('s-16x16.mp4', H264, AAC, [], '16x16'), 'video/mp4', 'video');
  add('v-333x187', vid('s-odd.mp4', H264, AAC, [], '332x186'), 'video/mp4', 'video');
  add('v-portrait', vid('s-portrait.mp4', H264, AAC, [], '180x320'), 'video/mp4', 'video');
  add('v-720p', vid('s-720p.mp4', H264, AAC, [], '1280x720', 4), 'video/mp4', 'video');
  add('v-1080p', vid('s-1080p.mp4', H264, AAC, [], '1920x1080', 4), 'video/mp4', 'video');
  add('v-4k', vid('s-4k.mp4', H264, AAC, [], '3840x2160', 3, 10), 'video/mp4', 'video');
  add('v-8k', vid('s-8k.mp4', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast'], AAC, [], '7680x4320', 2, 5), 'video/mp4', 'video');
  add('v-1fps', vid('s-1fps.mp4', H264, AAC, [], '320x180', 5, 1), 'video/mp4', 'video');
  add('v-120fps', vid('s-120fps.mp4', H264, AAC, [], '320x180', 3, 120), 'video/mp4', 'video');
  add('v-hdr10', once('s-hdr.mp4', (o) => ff(...vsrc('640x360', 3, 24), ...asrc, '-shortest', '-c:v', 'libx265', '-pix_fmt', 'yuv420p10le', '-colorspace', 'bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-tag:v', 'hvc1', ...AAC, o)), 'video/mp4', 'video');
  add('v-rot90', once('s-rot.mp4', (o) => ff(...vsrc(), ...asrc, '-shortest', ...H264, ...AAC, '-metadata:s:v', 'rotate=90', o)), 'video/mp4', 'video');
  add('v-30s', once('s-30s.mp4', (o) => ff(...vsrc('320x180', 30), '-f', 'lavfi', '-i', 'sine=f=300:d=30', '-shortest', ...H264, ...AAC, o)), 'video/mp4', 'video');
  add('v-30s-webm', once('s-30s.webm', (o) => ff(...vsrc('320x180', 30), '-f', 'lavfi', '-i', 'sine=f=300:d=30', '-shortest', '-c:v', 'libvpx-vp9', '-b:v', '150k', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', o)), 'video/webm', 'video');
  add('v-5min', once('s-5min.mp4', (o) => ff('-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=5:d=300', '-f', 'lavfi', '-i', 'sine=f=440:d=300', '-shortest', ...H264, ...AAC, o)), 'video/mp4', 'video');
  add('v-30min-lowfps', once('s-30min.mp4', (o) => ff('-f', 'lavfi', '-i', 'color=c=0x203040:s=160x90:r=1:d=1800', '-f', 'lavfi', '-i', 'sine=f=300:r=16000:d=1800', '-shortest', ...H264, '-preset', 'ultrafast', ...AAC, '-b:a', '24k', o)), 'video/mp4', 'video');
  add('a-1h', once('s-1h.wav', (o) => ff('-f', 'lavfi', '-i', 'sine=f=220:r=16000:d=3600', '-ac', '1', o)), 'audio/wav', 'audio');
  add('a-4h', once('s-4h.wav', (o) => ff('-f', 'lavfi', '-i', 'sine=f=220:r=8000:d=14400', '-ac', '1', o)), 'audio/wav', 'audio');
  add('a-1s', once('s-1s.wav', (o) => ff('-f', 'lavfi', '-i', 'sine=f=220:r=16000:d=1', o)), 'audio/wav', 'audio');
  add('a-0.1s', once('s-01s.wav', (o) => ff('-f', 'lavfi', '-i', 'sine=f=220:r=16000:d=0.1', o)), 'audio/wav', 'audio');
  add('i-64x64', img('s-64.png', [], '64x64'), 'image/png', 'image');
  add('i-1080p', img('s-1080.png', [], '1920x1080'), 'image/png', 'image');
  add('i-4k', img('s-4k.jpg', ['-q:v', '4'], '3840x2160'), 'image/jpeg', 'image');
  add('i-8k', img('s-8k.png', [], '7680x4320'), 'image/png', 'image');
  add('i-12k', img('s-12k.jpg', ['-q:v', '8'], '12000x8000'), 'image/jpeg', 'image');
  add('i-tall', img('s-tall.png', [], '200x6000'), 'image/png', 'image');
  add('i-wide', img('s-wide.png', [], '6000x200'), 'image/png', 'image');
  add('i-exif', once('s-exif.jpg', (o) => ff('-f', 'lavfi', '-i', 'testsrc2=s=300x200:d=1', '-frames:v', '1', '-q:v', '3', '-metadata:s:v', 'rotate=90', o)), 'image/jpeg', 'image');
  add('i-gif-anim', once('s-anim.gif', (o) => ff('-f', 'lavfi', '-i', 'testsrc2=s=160x120:r=10:d=2', o)), 'image/gif', 'image');
  add('i-webp-anim', once('s-anim.webp', (o) => ff('-f', 'lavfi', '-i', 'testsrc2=s=160x120:r=10:d=2', '-c:v', 'libwebp_anim', o)), 'image/webp', 'image');
  // 2 GB of zeros named like a video: must be rejected without reading it all into memory
  add('big-2gb-fake', once('fake-2g.mp4', (o) => { const fd = openSync(o, 'w'); closeSync(fd); truncateSync(o, 2 * 1024 ** 3); }), 'video/mp4', 'broken');
  add('big-300mb-fake-png', once('fake-300m.png', (o) => { const fd = openSync(o, 'w'); closeSync(fd); truncateSync(o, 300 * 1024 ** 2); }), 'image/png', 'broken');
  return S;
}

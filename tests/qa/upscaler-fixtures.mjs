// Upscaler QA fixtures (ffmpeg-generated). Natural photos give ground truth: downscale -> our upscaler -> compare with the original.
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ff, FX, QA } from './fixtures.mjs';

const U = join(QA, 'up'); mkdirSync(U, { recursive: true });
const once = (name, build) => { const p = join(U, name); if (!existsSync(p)) build(p); return p; };
const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '14'];
const BT709 = ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
const src = (size, dur, fps) => ['-f', 'lavfi', '-i', `testsrc2=s=${size}:r=${fps}:d=${dur}`];
const tone = (dur, f = 440, extra = '') => ['-f', 'lavfi', '-i', `sine=f=${f}:d=${dur}${extra}`];
const IMG = (n) => join(FX, n);

export function upscalerFixtures() {
  const c = {};
  // ---- resolutions (few frames each: software GL is slow at 4K output) ----
  for (const [k, size, fps] of [['p240', '426x240', 12], ['p360', '640x360', 12], ['p480', '854x480', 12], ['p720', '1280x720', 6], ['p1080', '1920x1080', 3]]) {
    c[k] = once(`${k}.mp4`, (o) => ff(...src(size, 1, fps), ...tone(1), ...H264, '-c:a', 'aac', '-shortest', o));
  }
  c.k4 = once('k4-3840x2160.mp4', (o) => ff(...src('3840x2160', 1, 2), ...H264, o));
  c.large3000 = once('large-3000x1688.mp4', (o) => ff(...src('3000x1688', 1, 2), ...H264, o));  // 2x would exceed 4K
  // ---- frame rates ----
  for (const fps of [24, 25, 30, 60]) c[`fps${fps}`] = once(`fps${fps}.mp4`, (o) => ff(...src('320x180', 2, fps), ...tone(2), ...H264, '-c:a', 'aac', '-shortest', o));
  c.vfr = once('vfr.mp4', (o) => ff(...src('320x180', 3, 30), ...tone(3), '-vf', "setpts='PTS+if(eq(mod(N,4),0),0.013,0)/TB'", ...H264, '-fps_mode', 'passthrough', '-c:a', 'aac', o));
  // ---- phone-style metadata ----
  const base = once('_landscape.mp4', (o) => ff(...src('320x180', 2, 24), ...tone(2), ...H264, '-c:a', 'aac', '-shortest', o));
  for (const deg of [90, 180, 270]) c[`rot${deg}`] = once(`rot${deg}.mp4`, (o) => ff('-display_rotation', String(deg), '-i', base, '-c', 'copy', o));
  c.startOffset = once('start-offset-5s.mp4', (o) => ff('-itsoffset', '5', ...src('320x180', 2, 24), '-itsoffset', '5', ...tone(2), ...H264, '-fps_mode', 'passthrough', '-c:a', 'aac', '-shortest', o));
  // ---- audio variants ----
  c.noAudio = once('no-audio.mp4', (o) => ff(...src('320x180', 2, 24), ...H264, o));
  c.stereoMusic = once('stereo-music.mp4', (o) => ff(...src('320x180', 2, 24), '-f', 'lavfi', '-i', 'sine=f=440:d=2', '-f', 'lavfi', '-i', 'sine=f=660:d=2', '-filter_complex', '[1][2]amerge=inputs=2', ...H264, '-c:a', 'aac', '-shortest', o));
  c.twoAudio = once('two-audio-tracks.mp4', (o) => ff(...src('320x180', 2, 24), ...tone(2, 440), ...tone(2, 880), '-map', '0:v', '-map', '1:a', '-map', '2:a', ...H264, '-c:a', 'aac', '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=urd', '-shortest', o));
  c.surround = once('surround-5.1.mp4', (o) => ff(...src('320x180', 2, 24), '-f', 'lavfi', '-i', 'anoisesrc=d=2:a=0.1:r=48000', '-af', 'aformat=channel_layouts=5.1', ...H264, '-c:a', 'aac', '-shortest', o));
  // ---- unusual shapes ----
  c.cinema = once('aspect-2.35.mp4', (o) => ff(...src('640x272', 2, 24), ...H264, o));
  c.square = once('aspect-1x1.mp4', (o) => ff(...src('360x360', 2, 24), ...H264, o));
  c.tall = once('aspect-9x21.mp4', (o) => ff(...src('180x420', 2, 24), ...H264, o));
  c.tiny16 = once('tiny-16x16.mp4', (o) => ff(...src('16x16', 1, 12), ...H264, o));
  c.tiny64 = once('tiny-64x64.webm', (o) => ff(...src('64x64', 1, 12), '-c:v', 'libvpx-vp9', '-b:v', '200k', o));
  c.odd = once('odd-321x181.webm', (o) => ff(...src('321x181', 1, 12), '-c:v', 'libvpx-vp9', '-b:v', '200k', '-pix_fmt', 'yuv420p', o));
  // ---- colour tagging ---- (bt2020 is really converted from normal colours, as cameras' SDR footage is; the test pattern's pure colours would lie outside what a screen shows)
  for (const [k, tag] of [['bt601', ['smpte170m', 'smpte170m', 'smpte170m']], ['bt709', ['bt709', 'bt709', 'bt709']], ['bt2020', ['bt2020nc', 'bt2020', 'bt2020-10']]]) {
    c[`color_${k}`] = once(`color-${k}.mp4`, (o) => ff(...src('320x180', 1, 12), '-vf', `${k === 'bt2020' ? `${BT709[1]},colorspace=all=bt2020:format=yuv420p` : `scale=out_color_matrix=${k}:out_range=tv,format=yuv420p`},setparams=color_primaries=${tag[1]}:color_trc=${tag[2]}:colorspace=${tag[0]}`, '-colorspace', tag[0], '-color_primaries', tag[1], '-color_trc', tag[2], '-color_range', 'tv', ...H264.slice(0, 2), '-crf', '14', o));
  }
  // ---- stress shapes ----
  c.highBitrate = once('high-bitrate-100M.mp4', (o) => ff(...src('640x360', 2, 24), '-c:v', 'libx264', '-b:v', '100M', '-g', '1', '-pix_fmt', 'yuv420p', o));
  c.dark = once('dark-noisy.mp4', (o) => ff(...src('320x180', 2, 24), '-vf', 'eq=brightness=-0.65:contrast=1.2,noise=alls=18:allf=t', ...H264, o));
  c.motion = once('fast-motion.mp4', (o) => ff('-loop', '1', '-framerate', '30', '-i', IMG('football-match.jpg'), '-t', '2', '-vf', "crop=320:180:x='(iw-320)*abs(sin(t*3))':y='(ih-180)*abs(sin(t*2))'", ...H264, o));
  // ---- sync probe: white flash frames and 1 kHz beeps at exactly 1.0 s and 2.0 s ----
  c.sync = once('sync-probe.mp4', (o) => ff('-f', 'lavfi', '-i', "color=c=black:s=320x180:r=25:d=3.2,drawbox=x=0:y=0:w=320:h=180:c=white:t=fill:enable='between(t,1,1.12)+between(t,2,2.12)'", '-f', 'lavfi', '-i', "sine=f=1000:d=3.2:r=48000,volume='if(between(t,1,1.12)+between(t,2,2.12),1,0)':eval=frame", ...H264, '-c:a', 'aac', '-shortest', o));
  // ---- ground truth for quality metrics: crop of a real photo (GT) and its 2x-downscaled low-resolution clip (LR) ----
  c.gt = [];
  for (const [name, file, w, h] of [['cats', 'cats.jpg', 640, 480], ['tiger', 'tiger.jpg', 608, 400], ['street', 'city-streets.jpg', 800, 800], ['football', 'football-match.jpg', 800, 528], ['bread', 'bread_small.png', 640, 424]]) {
    const gt = once(`gt-${name}.mp4`, (o) => ff('-loop', '1', '-framerate', '6', '-i', IMG(file), '-t', '0.5', '-vf', `crop=${w}:${h}:0:0,${BT709[1]}`, '-c:v', 'libx264', '-crf', '0', '-pix_fmt', 'yuv420p', o));
    const lr = once(`lr-${name}.mp4`, (o) => ff('-i', gt, '-vf', `scale=${w / 2}:${h / 2}:flags=area,${BT709[1]}`, '-c:v', 'libx264', '-crf', '0', '-pix_fmt', 'yuv420p', o));
    c.gt.push({ name, gt, lr, w, h });
  }
  return c;
}

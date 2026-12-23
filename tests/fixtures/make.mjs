// Generates all test media with ffmpeg (deterministic, nothing large is committed).
// The only download is a public-domain 11 s speech sample (JFK, 1961) used to verify transcription.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIR = fileURLToPath(new URL('.', import.meta.url));
export const f = (name) => join(DIR, name);
const ff = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' });
// Bump when the generator changes so stale files from an older generator are never reused.
const VERSION = 'v2';
mkdirSync(join(DIR, VERSION), { recursive: true });
const once = (name, build) => {
  const path = join(DIR, VERSION, name);
  if (!existsSync(path)) build(path);
  return path;
};

// Ground truth for the shapes image (x, y, width, height in a 640x480 picture): four objects on a noisy grey background.
export const SHAPES = {
  A: { x: 60, y: 80, w: 160, h: 160, color: '0xcc2222' },    // red square
  B: { x: 300, y: 60, w: 120, h: 140, color: '0x22aa33' },   // green rectangle
  C: { x: 450, y: 260, w: 150, h: 160, color: '0x2244cc' },  // blue square
  D: { x: 80, y: 300, w: 100, h: 80, color: '0xddcc22' },    // small yellow rectangle
};
export const SHAPES_BIG_SCALE = 4.5;                          // shapes-big.png is 2880x2160

export const JFK_TEXT = 'And so, my fellow Americans, ask not what your country can do for you, ask what you can do for your country.';

export function ensureFixtures() {
  const jfk = once('jfk.wav', (out) => {
    execFileSync('curl', ['-sSfL', '--max-time', '60', '-o', out, 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/jfk.wav']);
  });
  const testsrc = (size, dur, rate = 24) => ['-f', 'lavfi', '-i', `testsrc2=s=${size}:r=${rate}:d=${dur}`];
  const sine = (dur) => ['-f', 'lavfi', '-i', `sine=f=440:d=${dur}`];
  // Real HD video is BT.709 limited range. Untagged files make decoders disagree (ffmpeg assumes BT.601, browsers BT.709).
  // setparams writes the labels into the frames: from version 8 on, ffmpeg leaves two of them out when they are only given as options.
  const bt709 = ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
  const vp9 = [...bt709, '-c:v', 'libvpx-vp9', '-crf', '15', '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '8'];

  return {
    jfk,
    speech: once('speech.webm', (o) => ff('-f', 'lavfi', '-i', 'color=c=0x203040:s=320x180:r=15', '-i', jfk, '-shortest', '-c:v', 'libvpx-vp9', '-b:v', '150k', '-c:a', 'libopus', o)),
    // 11 s speech, 15 s silence, 11 s speech = 37 s: forces more than one 30 s Whisper window.
    longSpeech: once('long-speech.webm', (o) => ff('-i', jfk, '-f', 'lavfi', '-t', '15', '-i', 'anullsrc=r=16000:cl=mono', '-i', jfk,
      '-f', 'lavfi', '-i', 'color=c=0x203040:s=320x180:r=10:d=37', '-filter_complex', '[0:a][1:a][2:a]concat=n=3:v=0:a=1[a]', '-map', '3:v', '-map', '[a]',
      '-t', '37', '-c:v', 'libvpx-vp9', '-b:v', '100k', '-c:a', 'libopus', o)),
    lowres: once('lowres.webm', (o) => ff(...testsrc('320x180', 4), ...sine(4), ...vp9, '-c:a', 'libopus', o)),
    lowresMp4: once('lowres.mp4', (o) => ff(...testsrc('320x180', 3), ...sine(3), ...bt709, '-c:v', 'libx264', '-crf', '14', '-c:a', 'aac', o)),
    // Soft, camera-like content (blurred test pattern): resampling fidelity is meaningful here, unlike razor-edged patterns.
    natural: once('natural.webm', (o) => ff('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24:d=3', ...bt709.map((x, i) => (i === 1 ? 'gblur=sigma=1.3,' + x : x)), '-c:v', 'libvpx-vp9', '-crf', '10', '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '8', o)),
    // Eight flat colour patches (2 rows x 4): red green blue white / grey yellow cyan dark-grey.
    patches: once('patches.webm', (o) => ff('-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=24:d=2', '-vf',
      [['0', '0', 'FF0000'], ['80', '0', '00FF00'], ['160', '0', '0000FF'], ['240', '0', 'FFFFFF'], ['0', '90', '808080'], ['80', '90', 'FFFF00'], ['160', '90', '00FFFF'], ['240', '90', '404040']]
        .map(([x, y, c]) => `drawbox=x=${x}:y=${y}:w=80:h=90:c=0x${c}:t=fill`).join(',') + ',scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-c:v', 'libvpx-vp9', '-crf', '5', '-b:v', '0', o)),
    // Same soft content as H.264 MP4: the most common real-world input, colour tags live in the container.
    naturalMp4: once('natural.mp4', (o) => ff('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24:d=3', ...bt709.map((x, i) => (i === 1 ? 'gblur=sigma=1.3,' + x : x)), '-c:v', 'libx264', '-crf', '12', o)),
    portrait: once('portrait.webm', (o) => ff(...testsrc('180x320', 2), ...vp9, o)),
    noAudio: once('no-audio.webm', (o) => ff(...testsrc('320x180', 2), ...vp9, o)),
    silent: once('silent.webm', (o) => ff('-f', 'lavfi', '-i', 'color=c=0x203040:s=320x180:r=10:d=6', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '6', '-c:v', 'libvpx-vp9', '-b:v', '80k', '-c:a', 'libopus', o)),
    big4k: once('big-4k.webm', (o) => ff('-f', 'lavfi', '-i', 'color=c=gray:s=3840x2160:r=2:d=1', '-c:v', 'libvpx-vp9', '-b:v', '200k', '-deadline', 'realtime', '-cpu-used', '8', o)),
    cats: once('cats.jpg', (o) => execFileSync('curl', ['-sSfL', '--max-time', '60', '-o', o, 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/cats.jpg'])),
    shapes: once('shapes.png', (o) => ff('-f', 'lavfi', '-i', 'color=c=0xd8d8d8:s=640x480', '-vf',
      Object.values(SHAPES).map(({ x, y, w, h, color }) => `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:c=${color}:t=fill`).join(',') + ',noise=alls=6:allf=t', '-frames:v', '1', o)),
    shapesBig: once('shapes-big.png', (o) => ff('-i', f('v2/shapes.png'), '-vf', 'scale=2880:2160:flags=neighbor', '-frames:v', '1', o)),
    shapesHuge: once('shapes-huge.png', (o) => ff('-i', f('v2/shapes.png'), '-vf', 'scale=6000:4500:flags=neighbor', '-frames:v', '1', o)),
    brokenImage: once('broken.png', (o) => writeFileSync(o, Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'))),
    notMedia: once('not-media.txt', (o) => writeFileSync(o, 'this is not a video\n'.repeat(50))),
  };
}

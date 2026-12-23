// Fixtures and helpers for the burn-in subtitle tests. Source videos are flat dark colour + a small moving square, so any caption pixels
// are easy to find by differencing the output frame against the same frame of the source.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ff, QA } from './fixtures.mjs';
import { OUT, ffprobe } from '../e2e/helpers.mjs';

export const SUB = join(QA, 'sub'); mkdirSync(SUB, { recursive: true });
const once = (name, build) => { const p = join(SUB, name); if (!existsSync(p)) build(p); return p; };

/** flat-colour test video with a moving square and a sine tone */
export function flat(w, h, sec, fps = 30, { name, audio = true, codec = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'], ext = 'mp4', extra = [], tracks = 1 } = {}) {
  return once(name ?? `flat-${w}x${h}-${sec}s-${fps}fps${audio ? '' : '-noaudio'}${tracks > 1 ? `-${tracks}tracks` : ''}.${ext}`, (o) => {
    const inputs = ['-f', 'lavfi', '-i', `color=c=0x203040:s=${w}x${h}:r=${fps}:d=${sec}`, '-f', 'lavfi', '-i', `color=c=white:s=${Math.max(2, Math.round(h / 30))}x${Math.max(2, Math.round(h / 30))}:r=${fps}:d=${sec}`];
    const fc = `[0][1]overlay=x='mod(t*${Math.max(10, Math.round(w / 8))},W-w)':y=${Math.round(h * 0.15)}[v]`;
    const a = []; for (let i = 0; i < tracks && audio; i++) { inputs.push('-f', 'lavfi', '-i', `sine=f=${440 * (i + 1)}:d=${sec}`); a.push('-map', `${i + 2}:a`); }
    ff(...inputs, '-filter_complex', fc, '-map', '[v]', ...a, ...codec, ...(audio ? ['-c:a', ext === 'webm' ? 'libopus' : 'aac'] : []), ...extra, o);
  });
}

export const srt = (cues) => cues.map((c, i) => `${i + 1}\n${stamp(c[0])} --> ${stamp(c[1])}\n${c[2]}\n`).join('\n');
const stamp = (t) => { const ms = Math.round(t * 1000); const p = (n, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
export function srtFile(name, cues) { const f = join(SUB, name); writeFileSync(f, srt(cues)); return f; }

/** luma of frame n as a Uint8Array (w*h) */
export function gray(file, n, w, h) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),format=rgb24,format=gray`, '-fps_mode', 'passthrough', '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
  if (buf.length !== w * h) throw new Error(`frame ${n} of ${file}: got ${buf.length} bytes, expected ${w * h}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
}
export function rgb(file, n, w, h) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),format=rgb24`, '-fps_mode', 'passthrough', '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
}
/** bounding box and pixel count where the output differs from the source by more than `thr` */
export function changed(out, src, w, h, thr = 60, yFrom = 0) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = yFrom; y < h; y++) for (let x = 0; x < w; x++) { if (Math.abs(out[y * w + x] - src[y * w + x]) > thr) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return { n, x0, y0, x1, y1, empty: n === 0 };
}
export function psnrGray(a, b) { let se = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; se += d * d; } return se ? 10 * Math.log10(255 * 255 / (se / a.length)) : 99; }

export const info = (file) => { const p = ffprobe(file); const v = p.streams.find((s) => s.codec_type === 'video'); return { v, audio: p.streams.filter((s) => s.codec_type === 'audio'), frames: Number(v.nb_read_frames), w: v.width, h: v.height, dur: Number(p.format.duration), format: p.format.format_name, rotation: v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0 }; };

/**
 * Drive the real page: load own subtitles (file or text), drop the video, optionally set the style, create the video, download it.
 * Returns { out, text, seconds, phase, message }.
 */
export async function burn(page, { video, cues, style = {}, name = 'out', wait = 240_000, keepOpen = false }) {
  const f = typeof cues === 'string' ? cues : srtFile(`${name}.srt`, cues);
  await page.setInputFiles('#srt', f);
  await page.setInputFiles('#file', video);
  await page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]', { timeout: 60_000 });
  if ((await page.getAttribute('#app', 'data-phase')) === 'error') return { phase: 'error', message: (await page.textContent('#error')).trim() };
  for (const [k, v] of Object.entries({ size: 'medium', position: 'bottom', look: 'outline', anim: 'none', ...style })) await page.click(`.chips[data-key="${k}"] .chip[data-v="${v}"]`);
  const t0 = Date.now();
  await page.click('#create');
  await page.waitForFunction(() => document.querySelector('#app').dataset.phase !== 'rendering', null, { timeout: wait });   // click() sets 'rendering' synchronously
  const phase = await page.getAttribute('#app', 'data-phase');
  if (phase !== 'done') return { phase, message: (await page.textContent('#status')).trim(), seconds: (Date.now() - t0) / 1000 };
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const out = join(OUT, `${name}.mp4`); await dl.saveAs(out);
  return { phase, out, seconds: (Date.now() - t0) / 1000, text: (await page.textContent('#done-text')).trim(), filename: dl.suggestedFilename() };
}
export const resetPage = async (page) => { if (await page.isVisible('#again')) await page.click('#again'); };

/** RGB frame at time t (seconds): accurate seek, so this also works on very long files. */
export function rgbAt(file, t, w, h) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'format=rgb24', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
  if (buf.length !== w * h * 3) throw new Error(`frame at ${t}s of ${file}: got ${buf.length} bytes, expected ${w * h * 3}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
}
/** Where is the caption? Counts on the part of the picture below yFrom (fraction of the height); yellow = the highlighted word (#ffd400). */
export function ink(rgbBuf, w, h, yFrom = 0.55) {
  let yellow = 0, white = 0, sx = 0;
  for (let y = Math.floor(h * yFrom); y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3, r = rgbBuf[i], g = rgbBuf[i + 1], b = rgbBuf[i + 2];
    if (r > 200 && g > 160 && b < 90) { yellow++; sx += x; } else if (r > 235 && g > 235 && b > 235) white++;
  }
  return { yellow, white, yellowCx: yellow ? sx / yellow : null, any: yellow + white };
}
/** number of pixels that differ clearly from the source frame at the same time (a caption is there) */
export function diffAt(out, src, t, w, h, yFrom = 0.4) {
  const a = rgbAt(out, t, w, h), b = rgbAt(src, t, w, h); let n = 0;
  for (let y = Math.floor(h * yFrom); y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3; if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 200) n++; }
  return n;
}

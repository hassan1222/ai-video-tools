// Runs one tool on one file in real Chromium with the real AI models and says what happened.
import { join, basename } from 'node:path';
import { mkdirSync, statSync, readFileSync } from 'node:fs';
import { start, openPage, ffprobe, decodeErrors, OUT } from '../e2e/helpers.mjs';
export { start, openPage, ffprobe, decodeErrors };
export const TOOLS = {
  captions: { path: 'captions', name: 'Captions & Subtitles' }, upscaler: { path: 'upscaler', name: 'Video Upscaler' }, fps: { path: 'fps-booster', name: 'FPS Booster' }, vblur: { path: 'video-face-blur', name: 'Video Face Blur' },
  vbg: { path: 'video-background-remover', name: 'Video Background Remover' }, vblurbg: { path: 'video-background-blur', name: 'Video Background Blur' }, reframe: { path: 'auto-reframe', name: 'Auto Reframe' },
  vnoise: { path: 'video-noise-remover', name: 'Video Noise Remover', sound: 1 }, silence: { path: 'silence-remover', name: 'Silence Remover', sound: 1 }, vplates: { path: 'video-license-plate-blur', name: 'Video License Plate Blur' }, subtr: { path: 'subtitle-translator', name: 'Subtitle Translator', sound: 1 },
};
export const SRT = '1\n00:00:00,000 --> 00:00:00,600\nHello everyone\n\n2\n00:00:00,600 --> 00:00:05,000\nwelcome back to my channel.\n';
const phaseIs = (...p) => p.map((x) => `#app[data-phase="${x}"]`).join(',');
const text = (page, sel) => page.evaluate((q) => { const e = document.querySelector(q); return e && !e.hidden && e.offsetParent !== null ? e.textContent.trim() : ''; }, sel);
export async function save(page, sel = '#save') { const dir = join(OUT, 'video'); mkdirSync(dir, { recursive: true }); const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.click(sel)]); const file = join(dir, `${process.pid}-${Math.random().toString(36).slice(2, 7)}${/\.[^.]+$/.exec(d.suggestedFilename())?.[0] ?? ''}`); await d.saveAs(file); return { file, name: d.suggestedFilename() }; }
export async function drag(page, fx0, fy0, fx1, fy1) { await page.locator('#view').scrollIntoViewIfNeeded(); const b = await page.locator('#view').boundingBox(); await page.mouse.move(b.x + b.width * fx0, b.y + b.height * fy0); await page.mouse.down(); await page.mouse.move(b.x + b.width * (fx0 + fx1) / 2, b.y + b.height * (fy0 + fy1) / 2); await page.mouse.move(b.x + b.width * fx1, b.y + b.height * fy1); await page.mouse.up(); }

/** @returns {{ kind:'made'|'message'|'nothing', text?, file?, name? }} */
export async function use(page, tool, file, { timeout = 120_000, full = true, srt = SRT, before } = {}) {
  // Without a UTF-8 system language, Chromium cannot open such a path from disk, so the file is handed over directly under its real name.
  if (typeof file === 'string' && /[^\x00-\x7f]/.test(file)) file = { name: basename(file), mimeType: 'video/mp4', buffer: readFileSync(file) };
  const wait = (sel) => page.waitForSelector(sel, { timeout }), err = '#error:not([hidden])';
  const message = async () => ({ kind: 'message', text: await text(page, '#error') });
  if (tool === 'captions') {
    if (srt) { await page.setInputFiles('#srt', { name: 'my.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(srt) }); await page.waitForFunction(() => /loaded from/.test(document.querySelector('#note').textContent)); }
    await page.setInputFiles('#file', file); await wait(`${phaseIs('ready')},${err}`); if (await page.isVisible('#error')) return message();
    if (await page.isDisabled('#tab-video')) return { kind: 'message', text: await text(page, '#burnnote') || await page.getAttribute('#tab-video', 'title') };
    if (!(await page.isEnabled('#create'))) return { kind: 'nothing', text: await text(page, '#status') };
    await before?.(); await page.click('#create'); await page.waitForFunction(() => { const p = document.querySelector('#app').dataset.phase; return p === 'done' || p === 'error' || (p === 'ready' && document.querySelector('#status').textContent); }, null, { timeout });
    if (await page.isVisible('#error')) return message(); if (await page.getAttribute('#app', 'data-phase') !== 'done') return { kind: 'message', text: await text(page, '#status') };
    return { kind: 'made', ...await save(page) };
  }
  await page.setInputFiles('#file', file);
  if (tool === 'upscaler') { await wait(`${phaseIs('done')},${err}`); if (await page.isVisible('#error')) return message(); return { kind: 'made', ...await save(page) }; }
  if (tool === 'vblur') {
    await wait(`${phaseIs('ready')},${err}`); if (await page.isVisible('#error')) return message(); if (await page.isDisabled('#save')) return { kind: 'nothing', text: await text(page, '#title') };
    await before?.(); const [r] = await Promise.all([Promise.race([save(page), page.waitForSelector('#status .err', { timeout }).then(async () => ({ bad: await text(page, '#status') })).catch(() => new Promise(() => {}))])]); return r.bad ? { kind: 'message', text: r.bad } : { kind: 'made', ...r };
  }
  await wait(`${phaseIs('choose')},${err}`); if (await page.isVisible('#error')) return message();
  if (tool === 'subtr') { if (!full) return { kind: 'nothing', text: 'opened, ready to translate' }; await before?.(); await page.click('#go'); await page.waitForFunction(() => { const a = document.querySelector('#app').dataset.phase; return a === 'done' || a === 'error' || (a === 'choose' && document.querySelector('#status').textContent); }, null, { timeout }); if (await page.isVisible('#error')) return message(); if (await page.getAttribute('#app', 'data-phase') !== 'done') return { kind: 'message', text: await text(page, '#status') }; return { kind: 'made', ...await save(page, '#srt') }; }
  await before?.();
  if (tool === 'vplates' && await page.isDisabled('#go')) await drag(page, 0.2, 0.2, 0.6, 0.6);
  if (tool === 'reframe' && await page.isDisabled('#go')) await page.click('#shape [data-val="1:1"]');
  if (await page.isDisabled('#go')) return { kind: 'nothing', text: await text(page, '#title') };
  await page.click('#go'); await wait(`${phaseIs('done', 'failed')},${err}`); if (await page.isVisible('#error')) return message();
  if (await page.getAttribute('#app', 'data-phase') === 'failed') return { kind: 'message', text: await text(page, '#status') };
  return { kind: 'made', ...await save(page) };
}
export function facts(file) { const p = ffprobe(file), v = p.streams.find((s) => s.codec_type === 'video'), a = p.streams.find((s) => s.codec_type === 'audio'), rot = Math.abs(Number(v?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0)) % 180 === 90, sar = (v?.sample_aspect_ratio ?? '1:1').split(':').map(Number), dw = v ? v.width * (sar[0] && sar[1] ? sar[0] / sar[1] : 1) : 0; const len = (s) => Number(s?.duration ?? 0) || Number(String(s?.tags?.DURATION ?? '').split(':').reduce((n, x) => n * 60 + Number(x), 0)); return { width: rot ? v?.height : dw, height: rot ? v?.width : v?.height, frames: Number(v?.nb_read_frames ?? 0), duration: Number(p.format.duration) - Number(p.format.start_time > 0.5 ? p.format.start_time : 0), vlen: len(v), alen: len(a), audio: !!a, vcodec: v?.codec_name, acodec: a?.codec_name, channels: a?.channels, size: statSync(file).size }; }
/** Problems of a finished video compared with its source, as plain words. */
export function check(tool, src, out) {
  const bad = [], a = facts(src), b = facts(out), e = decodeErrors(out); if (e) bad.push(`the result does not play cleanly: ${e.slice(0, 120)}`); if (!b.frames) bad.push('no pictures in the result');
  if (/\.mp4$/.test(out) && /vorbis|pcm/.test(b.acodec ?? '')) bad.push(`${b.acodec} sound in an MP4 is silent in many players`);
  if (a.audio && !b.audio) bad.push('the sound is missing'); if (tool !== 'silence' && Math.abs(a.duration - b.duration) > Math.max(0.12, a.duration * 0.02)) bad.push(`length ${a.duration.toFixed(2)} s became ${b.duration.toFixed(2)} s`);
  if (!['silence', 'fps'].includes(tool) && Math.abs(a.frames - b.frames) > 1) bad.push(`${a.frames} frames became ${b.frames}`); if (tool === 'fps' && b.frames < a.frames) bad.push(`${a.frames} frames became only ${b.frames}`);
  if (!['reframe', 'upscaler'].includes(tool) && (Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2)) bad.push(`size ${Math.round(a.width)}×${a.height} became ${Math.round(b.width)}×${b.height}`);
  if (tool === 'upscaler' && Math.abs(a.width / a.height - b.width / b.height) > 0.06 * a.width / a.height) bad.push(`shape changed: ${Math.round(a.width)}×${a.height} became ${b.width}×${b.height}`);
  return { bad, a, b, say: `${Math.round(b.width)}×${b.height}, ${b.duration.toFixed(2)} s, ${b.frames} frames, ${b.vcodec}${b.audio ? ` + ${b.acodec}` : ', no sound'}` };
}

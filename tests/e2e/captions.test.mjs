import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { start, openPage, OUT } from './helpers.mjs';
import { ensureFixtures, JFK_TEXT } from '../fixtures/make.mjs';

const WEBGPU = process.env.E2E_WEBGPU === '1';
let ctx, fx;
before(async () => { fx = ensureFixtures(); ctx = await start({ webgpu: WEBGPU }); });
after(() => ctx?.close());

const TIMEOUT = 300_000;
const doneOrError = '#app[data-phase="ready"], #app[data-phase="error"]';

async function run(path, { page: existing } = {}) {
  const opened = existing ? { page: existing, errors: [] } : await openPage(ctx, '/captions/');
  const { page, errors } = opened;
  const t0 = Date.now();
  await page.setInputFiles('#file', path);
  await page.waitForSelector(doneOrError, { timeout: TIMEOUT });
  return { page, errors, seconds: (Date.now() - t0) / 1000, phase: await page.getAttribute('#app', 'data-phase') };
}
async function download(page, selector, name) {
  await page.click('#tab-file');   // the caption files live on the "Download caption file" tab
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  const out = join(OUT, name);
  await dl.saveAs(out);
  return { text: readFileSync(out, 'utf8'), filename: dl.suggestedFilename() };
}

const words = (s) => s.toLowerCase().replace(/[^a-z' ]+/g, ' ').split(/\s+/).filter(Boolean);
/** Word error rate (Levenshtein over words) of `hyp` against `ref`. */
function wer(ref, hyp) {
  const r = words(ref), h = words(hyp);
  const d = Array.from({ length: r.length + 1 }, (_, i) => [i, ...Array(h.length).fill(0)]);
  for (let j = 1; j <= h.length; j++) d[0][j] = j;
  for (let i = 1; i <= r.length; i++) for (let j = 1; j <= h.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
  return d[r.length][h.length] / r.length;
}
function parseSrt(text) {
  return text.trim().split(/\n\n+/).map((block, i) => {
    const lines = block.split('\n');
    assert.equal(lines[0], String(i + 1), `cue numbering at block ${i + 1}`);
    const m = /^(\d\d):(\d\d):(\d\d),(\d{3}) --> (\d\d):(\d\d):(\d\d),(\d{3})$/.exec(lines[1]);
    assert.ok(m, `bad timing line: ${lines[1]}`);
    const sec = (h, mi, s, ms) => +h * 3600 + +mi * 60 + +s + +ms / 1000;
    return { start: sec(...m.slice(1, 5)), end: sec(...m.slice(5, 9)), text: lines.slice(2).join('\n') };
  });
}

test('transcribes real speech from a video: accurate text, valid SRT, sensible timing', async (t) => {
  const r = await run(fx.speech);
  assert.equal(r.phase, 'ready', await r.page.textContent('#error').catch(() => ''));
  const full = await r.page.$$eval('#cues .t', (els) => els.map((e) => e.textContent).join(' '));
  const rate = wer(JFK_TEXT, full);
  t.diagnostic(`took ${r.seconds.toFixed(1)} s (incl. model load) | WER ${(rate * 100).toFixed(1)}% | "${full}"`);
  assert.ok(rate <= 0.25, `word error rate ${rate}: "${full}"`);

  const { text: srt, filename } = await download(r.page, '#dl-srt', 'speech.srt');
  assert.equal(filename, 'speech.srt');
  const cues = parseSrt(srt);
  assert.ok(cues.length >= 2, 'long sentence is split into several cues');
  assert.ok(cues[0].start < 3, `first cue starts near the beginning: ${cues[0].start}`);
  for (let i = 0; i < cues.length; i++) {
    assert.ok(cues[i].end > cues[i].start, 'positive duration');
    assert.ok(cues[i].end <= 11.6, `cue ends inside the 11 s clip: ${cues[i].end}`);
    if (i) assert.ok(cues[i].start >= cues[i - 1].end - 1e-6, 'no overlap');
    assert.ok(cues[i].text.split('\n').length <= 2, 'max two lines');
  }
  // onnxruntime reports benign warnings ([W:onnxruntime ...], e.g. shape ops placed on the CPU) via console.error.
  assert.deepEqual(r.errors.filter((e) => !/favicon|\[W:onnxruntime/i.test(e)), [], 'no console errors');
});

test('VTT and TXT downloads are well formed', async () => {
  const r = await run(fx.speech);
  const vtt = await download(r.page, '#dl-vtt', 'speech.vtt');
  assert.ok(vtt.text.startsWith('WEBVTT\n\n'));
  assert.match(vtt.text, /\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3}/);
  assert.equal(vtt.filename, 'speech.vtt');
  const txt = await download(r.page, '#dl-txt', 'speech.txt');
  assert.ok(wer(JFK_TEXT, txt.text) <= 0.25);
  assert.ok(txt.text.endsWith('\n'));
});

test('captions show over the video at the right moment and the active line is highlighted', async () => {
  const r = await run(fx.speech);
  const cues = parseSrt((await download(r.page, '#dl-srt', 'overlay.srt')).text);
  const mid = (cues[1].start + cues[1].end) / 2;
  await r.page.evaluate(async (t) => { const v = document.querySelector('#video'); v.currentTime = t; await new Promise((ok) => (v.onseeked = ok)); }, mid);
  await r.page.waitForFunction(() => document.querySelector('#cap').textContent.trim().length > 0);
  assert.equal((await r.page.textContent('#cap')).replace(/\s+/g, ' ').trim(), cues[1].text.replace(/\s+/g, ' '));
  assert.equal(await r.page.$$eval('#cues li.now', (l) => l.length), 1);
  // And no caption in a gap before the first cue.
  if (cues[0].start > 0.3) {
    await r.page.evaluate(async () => { const v = document.querySelector('#video'); v.currentTime = 0; await new Promise((ok) => (v.onseeked = ok)); });
    assert.equal((await r.page.textContent('#cap')).trim(), '');
  }
});

test('editing a caption line changes the downloaded file', async () => {
  const r = await run(fx.speech);
  await r.page.click('#cues li:first-child .t');
  await r.page.keyboard.press('ControlOrMeta+A');
  await r.page.keyboard.type('Edited by the user');
  const { text } = await download(r.page, '#dl-srt', 'edited.srt');
  assert.ok(text.includes('Edited by the user'));
  assert.equal(parseSrt(text)[0].text, 'Edited by the user');
});

test('clicking a timestamp seeks the video', async () => {
  const r = await run(fx.speech);
  const second = await r.page.$$eval('#cues li', (l) => l[1].querySelector('time').textContent);
  await r.page.click('#cues li:nth-child(2) .ts');
  const [m, s] = second.split(':').map(Number);
  await r.page.waitForFunction((t) => Math.abs(document.querySelector('#video').currentTime - t) < 1, m * 60 + s);
});

test('audio-only files (WAV) work too', async () => {
  const r = await run(fx.jfk);
  assert.equal(r.phase, 'ready');
  const full = await r.page.$$eval('#cues .t', (els) => els.map((e) => e.textContent).join(' '));
  assert.ok(wer(JFK_TEXT, full) <= 0.25, full);
});

test('long audio (37 s) is chunked: both speech parts transcribed, silence in between produces nothing', async (t) => {
  const r = await run(fx.longSpeech);
  assert.equal(r.phase, 'ready', await r.page.textContent('#error').catch(() => ''));
  const cues = parseSrt((await download(r.page, '#dl-srt', 'long.srt')).text);
  const first = cues.filter((c) => c.start < 12).map((c) => c.text).join(' ');
  const second = cues.filter((c) => c.start >= 25.5).map((c) => c.text).join(' ');
  const gap = cues.filter((c) => c.start > 12.5 && c.start < 25.5);
  const onset = cues.find((c) => c.start >= 25.5)?.start;
  t.diagnostic(`second speech really starts at 26.0 s; first caption of it appears at ${onset} s`);
  assert.ok(onset >= 25.6 && onset <= 26.4, `second part's first caption should appear when the speech starts (26.0 s), not early: ${onset}`);
  t.diagnostic(`${r.seconds.toFixed(1)} s | part 1 WER ${(wer(JFK_TEXT, first) * 100).toFixed(0)}% | part 2 WER ${(wer(JFK_TEXT, second) * 100).toFixed(0)}% | cues in silence: ${gap.length}`);
  assert.ok(wer(JFK_TEXT, first) <= 0.3, first);
  assert.ok(wer(JFK_TEXT, second) <= 0.3, second);
  assert.equal(gap.length, 0, `hallucinated captions in silence: ${JSON.stringify(gap)}`);
  assert.ok(cues.at(-1).end <= 37.5);
});

test('a video that is silent gets "no speech" and no invented captions', async () => {
  const r = await run(fx.silent);
  assert.equal(r.phase, 'ready');
  assert.match(await r.page.textContent('#status'), /No speech/i);
  assert.equal(await r.page.$$eval('#cues .t', (e) => e.length), 0);
  assert.ok(await r.page.isHidden('#tabarea'));
});

test('a video with no audio track explains why', async () => {
  const r = await run(fx.noAudio);
  assert.equal(r.phase, 'error');
  assert.match(await r.page.textContent('#error'), /no audio/i);
  assert.ok(await r.page.isVisible('#zone'));
});

test('a non-media file gives a friendly error', async () => {
  const r = await run(fx.notMedia);
  assert.equal(r.phase, 'error');
  assert.match(await r.page.textContent('#error'), /video or audio file|couldn't be read/i);
});

test('"New video" resets and a second file can be captioned straight away', async () => {
  const r = await run(fx.speech);
  await r.page.click('#again');
  assert.equal(await r.page.getAttribute('#app', 'data-phase'), 'idle');
  const r2 = await run(fx.jfk, { page: r.page });
  assert.equal(r2.phase, 'ready');
  assert.ok(await r.page.isVisible('#tabarea'));
});

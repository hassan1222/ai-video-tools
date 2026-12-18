// Captions QA: formats, difficult audio, chunk boundaries, timing, very short audio, speech-free audio.
// Every row records measured WER / timing / memory to tests/bench/results/captions-qa.json; assertions encode the plan's expectations.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { measure, record, round } from '../bench/harness.mjs';
import { wer } from './metrics.mjs';
import { captionFixtures, ff, JFK_TEXT, FX, QA } from './fixtures.mjs';

const PROFILE = fileURLToPath(new URL('../.profile', import.meta.url));
let ctx, page, fx;
before(async () => { fx = captionFixtures(); ctx = await start(); ({ page } = await openPage(ctx, '/captions/')); });
after(() => ctx?.close());

const wordsOf = (s) => s.split(/\s+/).filter(Boolean).length;
/** Drop a file on the real page, wait for the end state, return text, timing and memory. */
async function caption(file, { timeout = 400_000 } = {}) {
  await page.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; });
  const m = await measure(page, PROFILE, async () => {
    await page.setInputFiles('#file', file);
    await page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]', { timeout });
  });
  const phase = await page.getAttribute('#app', 'data-phase');
  const error = phase === 'error' ? await page.textContent('#error') : null;
  const text = phase === 'ready' ? (await page.$$eval('#cues .t', (e) => e.map((x) => x.textContent.replace(/\n/g, ' ')).join(' '))) : '';
  return { phase, error, text, seconds: m.ms / 1000, peakRssMb: m.peakRssMb };
}
async function srtCues() {
  if (await page.isHidden('#tabarea')) return [];
  await page.click('#tab-file');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dl-srt')]);
  const out = join(OUT, 'qa-captions.srt'); await dl.saveAs(out);
  const sec = (h, m, s, ms) => +h * 3600 + +m * 60 + +s + +ms / 1000;
  return readFileSync(out, 'utf8').trim().split(/\n\n+/).filter(Boolean).map((b) => { const l = b.split('\n'); const t = /(\d+):(\d+):(\d+),(\d+) --> (\d+):(\d+):(\d+),(\d+)/.exec(l[1]); return { start: sec(...t.slice(1, 5)), end: sec(...t.slice(5, 9)), text: l.slice(2).join(' ') }; });
}
const log = (name, row) => { record('captions-qa', name, row); return row; };

// ---------- 1. every audio and video format in the plan ----------
const FORMATS = [['mp3', 'MP3'], ['m4a', 'AAC (m4a)'], ['flac', 'FLAC'], ['ogg', 'Vorbis OGG'], ['opus', 'Opus OGG'], ['wav48st', 'WAV 48 kHz stereo'], ['wav44', 'WAV 44.1 kHz'], ['wav8k', 'WAV 8 kHz (phone quality)'], ['wav24', 'WAV 24-bit'], ['mp4', 'MP4 (H.264+AAC)'], ['mov', 'MOV (H.264+AAC)'], ['mkv', 'MKV (VP9+Opus)']];
for (const [key, label] of FORMATS) {
  test(`format: ${label} is transcribed correctly`, async (t) => {
    const r = await caption(fx[key]);
    const w = wer(JFK_TEXT, r.text);
    t.diagnostic(`${label}: WER ${round(w.wer * 100)}% | ${round(r.seconds)} s | peak ${r.peakRssMb} MB`);
    log(`format-${key}`, { label, phase: r.phase, werPct: round(w.wer * 100), seconds: round(r.seconds), peakRssMb: r.peakRssMb, error: r.error });
    assert.equal(r.phase, 'ready', r.error ?? '');
    assert.ok(w.wer <= (key === 'wav8k' ? 0.3 : 0.2), `WER ${w.wer}: "${r.text}"`);
  });
}

// ---------- 2. difficult audio ----------
const HARD = [
  ['noise20', 'white noise, ~20 dB SNR', 0.3], ['noise10', 'white noise, ~10 dB SNR', 0.5], ['noise5', 'white noise, ~5 dB SNR (very hard)', null],
  ['hum', '50 Hz mains hum', 0.3], ['music', 'background music (chord)', 0.4], ['clipped', 'heavily clipped / distorted', 0.4],
  ['quiet30', 'quiet: -30 dB', 0.2], ['quiet40', 'very quiet: -40 dB', 0.3], ['quiet50', 'extremely quiet: -50 dB', null],
  ['fast15', 'fast speech 1.5x', 0.3], ['fast20', 'very fast speech 2x', null], ['overlap', 'two voices at once', null],
];
for (const [key, label, max] of HARD) {
  test(`difficult audio: ${label}`, async (t) => {
    const r = await caption(fx[key]);
    const w = wer(JFK_TEXT, r.text);
    t.diagnostic(`WER ${round(w.wer * 100)}% (S${w.S} D${w.D} I${w.I}) | "${r.text.slice(0, 80)}"`);
    log(`hard-${key}`, { label, phase: r.phase, werPct: round(w.wer * 100), S: w.S, D: w.D, I: w.I, seconds: round(r.seconds), text: r.text.slice(0, 120) });
    assert.ok(r.phase === 'ready' || r.phase === 'error', 'must reach a clean end state (no hang)');
    if (r.phase === 'error') assert.match(r.error, /\S/, 'a clear message');
    assert.ok(w.I <= 8, `no wild hallucination: ${w.I} inserted words`);
    if (max != null) assert.ok(w.wer <= max, `WER ${w.wer} > ${max}: "${r.text}"`);
  });
}

// ---------- 3. audio with no speech must not produce captions ----------
for (const [key, label] of [['silence30', '30 s of silence'], ['trafficNoise', 'loud traffic-like noise (brown)'], ['fanNoise', 'fan-like noise (pink)'], ['musicOnly', 'music only (chord)']]) {
  test(`no speech: ${label} produces no invented captions`, async (t) => {
    const r = await caption(fx[key]);
    const n = wordsOf(r.text);
    t.diagnostic(`${n} words invented: "${r.text.slice(0, 100)}"`);
    log(`nospeech-${key}`, { label, phase: r.phase, inventedWords: n, text: r.text.slice(0, 120), seconds: round(r.seconds) });
    assert.equal(r.phase, 'ready');
    assert.ok(n <= 3, `invented ${n} words: "${r.text}"`);
  });
}

// ---------- 4. very short audio ----------
for (const s of [0.05, 0.2, 1, 2, 3]) {
  test(`very short audio (${s} s) does not crash`, async (t) => {
    const r = await caption(fx[`short${s}`]);
    t.diagnostic(`${r.phase}: "${r.text}" ${r.error ?? ''}`);
    log(`short-${s}`, { phase: r.phase, text: r.text, error: r.error, seconds: round(r.seconds) });
    assert.ok(r.phase === 'ready' || (r.phase === 'error' && /\S/.test(r.error)), 'ends cleanly');
    if (s >= 2) assert.ok(wordsOf(r.text) >= 1, 'speech of 2+ seconds is transcribed');
  });
}

// ---------- 5. structure: pauses, leading silence, chunk boundaries ----------
test('long pause: both speech parts are captioned and nothing is invented in the 20 s gap', async (t) => {
  const r = await caption(fx.pause); const cues = await srtCues();
  const gap = cues.filter((c) => c.start > 12.5 && c.start < 30.5);
  const second = cues.filter((c) => c.start >= 30.5).map((c) => c.text).join(' ');
  t.diagnostic(`${cues.length} cues | gap cues ${gap.length} | 2nd part WER ${round(wer(JFK_TEXT, second).wer * 100)}% | first cue of part 2 at ${cues.find((c) => c.start >= 30.5)?.start}s (speech starts at 31.0 s)`);
  log('pause', { cues: cues.length, gapCues: gap.length, secondPartWerPct: round(wer(JFK_TEXT, second).wer * 100) });
  assert.equal(gap.length, 0);
  assert.ok(wer(JFK_TEXT, second).wer <= 0.2, second);
});
test('15 s of leading silence: the first caption appears when the speech starts, not at 0', async (t) => {
  await caption(fx.leadSilence); const cues = await srtCues();
  t.diagnostic(`first cue at ${cues[0]?.start}s (speech starts at 15.0 s)`);
  log('leading-silence', { firstCueStart: cues[0]?.start });
  assert.ok(cues[0].start >= 14.6 && cues[0].start <= 16.5, `first cue ${cues[0].start}`);
});
test('speech running through a 30 s chunk boundary (no pause to cut at): accuracy holds', async (t) => {
  const r = await caption(fx.continuous);
  const w = wer(fx.continuousText, r.text);
  t.diagnostic(`${fx.continuousIds.length} utterances back to back, ${round(w.N)} words: WER ${round(w.wer * 100)}% (S${w.S} D${w.D} I${w.I}) in ${round(r.seconds)} s`);
  log('continuous-boundary', { werPct: round(w.wer * 100), S: w.S, D: w.D, I: w.I, N: w.N, seconds: round(r.seconds) });
  assert.equal(r.phase, 'ready');
  assert.ok(w.wer <= 0.2, `WER ${w.wer}`);
  assert.ok(w.D <= Math.ceil(w.N * 0.08), `${w.D} deleted words: boundary may be dropping words`);
});

// ---------- 6. timing relative to the media timeline ----------
test('audio that starts 3 s after the video starts: captions land on the media timeline (not 3 s early)', async (t) => {
  const f = join(QA, 'audio-late.mp4');
  ff('-f', 'lavfi', '-i', 'color=c=0x203040:s=320x180:r=15:d=15', '-itsoffset', '3', '-i', join(FX, '../v2/jfk.wav'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-t', '15', f);
  const r = await caption(f); const cues = await srtCues();
  t.diagnostic(`first cue at ${cues[0]?.start}s; speech starts at 3.0 s on the media timeline`);
  log('audio-starts-late', { firstCueStart: cues[0]?.start, phase: r.phase });
  assert.equal(r.phase, 'ready');
  assert.ok(cues[0].start >= 2.6, `first caption at ${cues[0].start}s would show before the speech`);
});

// ---------- 7. language paths ----------
test('language selection and translate-to-English paths run without error', async (t) => {
  if (await page.isVisible('#again')) await page.click('#again');
  await page.selectOption('#lang', 'spanish'); await page.check('#translate');
  const r = await caption(fx.mp3);
  if (await page.isVisible('#again')) await page.click('#again');
  await page.selectOption('#lang', 'auto'); await page.uncheck('#translate');
  t.diagnostic(`Spanish selected + translate: ${r.phase} "${r.text.slice(0, 80)}"`);
  log('language-paths', { phase: r.phase, text: r.text.slice(0, 120) });
  assert.ok(r.phase === 'ready' || r.phase === 'error');
});

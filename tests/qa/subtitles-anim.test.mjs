// Dynamic (animated) subtitles: what each animation looks like frame by frame, that the captions are there on the WHOLE video,
// the live preview, every look/position, small / medium / large videos, the AI path on a long video, and damaged files.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { record, round } from '../bench/harness.mjs';
import { ff } from './fixtures.mjs';
import { speechBase, longVideo, clip, corrupt, BIG } from './big-fixtures.mjs';
import { flat, srtFile, rgbAt, ink, diffAt, info, burn, resetPage, SUB } from './sub-helpers.mjs';
import { existsSync } from 'node:fs';

let ctx, page;
before(async () => { ctx = await start(); ({ page } = await openPage(ctx, '/captions/')); });
after(() => ctx?.close());
const log = (n, d) => record('subtitles-anim', n, d);
const fresh = async () => { await page.goto(page.url()); await page.waitForSelector('#app[data-phase="idle"]'); };
const ANIMS = ['none', 'highlight', 'line', 'pop', 'fade'];
const W = 640, H = 360;
const TEXT = 'One two three four five six';

test('look of each animation, frame by frame (cue 1.0 to 5.0 s)', async () => {
  const src = flat(W, H, 6, 30), rows = {};
  const at = [1.04, 2.0, 3.0, 4.0, 4.92];
  for (const anim of ANIMS) {
    await fresh();
    const r = await burn(page, { video: src, cues: [[1, 5, TEXT]], name: `anim-${anim}`, style: { anim } });
    assert.equal(r.phase, 'done', r.message);
    rows[anim] = at.map((t) => ink(rgbAt(r.out, t, W, H), W, H));
  }
  log('look', Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.map((x) => ({ yellow: x.yellow, white: x.white, cx: x.yellowCx && Math.round(x.yellowCx) }))])));
  const none = rows.none; assert.ok(none.every((x) => x.yellow === 0 && x.white > 100), 'none: plain white text all the time');
  assert.ok(Math.max(...none.map((x) => x.white)) / Math.min(...none.map((x) => x.white)) < 1.15, 'none: the caption is steady');
  const hl = rows.highlight;
  assert.ok(hl.every((x) => x.yellow > 15 && x.white > 60), 'highlight: one yellow word and the other words stay white, all the time');
  for (let i = 1; i < hl.length; i++) assert.ok(hl[i].yellowCx > hl[i - 1].yellowCx - 2, `highlight moves right: ${hl.map((x) => Math.round(x.yellowCx))}`);
  assert.ok(hl.at(-1).yellowCx - hl[0].yellowCx > W * 0.25, 'highlight travels across the line');
  const ln = rows.line;
  assert.ok(ln.slice(1).every((x) => x.yellow > 100 && x.white < x.yellow * 0.15), `whole line: every word is highlighted at once (${ln.map((x) => `${x.yellow}/${x.white}`)})`);
  assert.ok(Math.abs(ln[1].yellowCx - ln.at(-1).yellowCx) < W * 0.03, 'whole line: the highlight does not travel');
  const pop = rows.pop.map((x) => x.any);
  assert.ok(pop[0] < pop.at(-1) * 0.4, `pop: first word only at the start (${pop})`);
  for (let i = 1; i < pop.length; i++) assert.ok(pop[i] >= pop[i - 1] * 0.95, `pop: words accumulate (${pop})`);
  const fade = rows.fade.map((x) => x.any);
  assert.ok(fade[0] < fade[2] * 0.8 && fade.at(-1) < fade[2] * 0.8 && fade[2] > 100, `fade: eases in and out (${fade})`);
});

/* ---------- the captions must be on the WHOLE video ---------- */
// cues every 3 s, 2 s long: [k*3+0.5, k*3+2.5]; sample the start, middle and end of each cue and the middle of each gap
const grid = (dur) => { const cues = [], gaps = []; for (let k = 0; k * 3 + 2.6 < dur; k++) { cues.push([k * 3 + 0.5, k * 3 + 2.5, `Cue ${k + 1}: the quick brown fox`]); gaps.push(k * 3 + 2.75); } return { cues, gaps: gaps.filter((g) => g < dur - 0.3) }; };
const SIZES = [['small', 320, 240, 30], ['medium', 1280, 720, 60]];
for (const [label, w, h, sec] of SIZES) for (const anim of ANIMS) {
  test(`whole video, ${label} (${w}x${h}, ${sec} s), animation "${anim}": a caption on every cue, none in the gaps`, async () => {
    await fresh();
    const src = flat(w, h, sec, 30), { cues, gaps } = grid(sec);
    const r = await burn(page, { video: src, cues, name: `whole-${label}-${anim}`, style: { anim }, wait: 600_000 });
    assert.equal(r.phase, 'done', r.message);
    const a = info(src), b = info(r.out); assert.equal(b.frames, a.frames); assert.equal(b.audio.length, 1);
    const thr = Math.max(25, w * h * 0.0004), miss = [], extra = [];
    for (const [s, e] of cues) for (const t of [s + 0.45, (s + e) / 2, e - 0.1]) { if (anim === 'fade' && t > e - 0.2) continue; if (diffAt(r.out, src, t, w, h) < thr) miss.push(round(t)); }
    for (const t of gaps) if (diffAt(r.out, src, t, w, h) > thr * 0.3) extra.push(round(t));
    log(`whole-${label}-${anim}`, { cues: cues.length, missing: miss, extra, seconds: r.seconds });
    assert.deepEqual(miss, [], 'a caption is missing at these times');
    assert.deepEqual(extra, [], 'a caption is showing at these times, between cues');
  });
}

test('whole video, large: the 10 minute 1080p 12 Mbit file (about 900 MB), 60 cues spread over the whole length, highlight', async (t) => {
  const f = longVideo(10, { w: 1920, h: 1080, mbps: 12 });
  const dur = 600, cues = Array.from({ length: 60 }, (_, k) => [k * 10 + 1, k * 10 + 4.5, `Part ${k + 1} of the long video, still captioned`]);
  await fresh();
  const r = await burn(page, { video: f, cues, name: 'whole-large-hl', style: { anim: 'highlight' }, wait: 2_700_000 });   // without a graphics card, Chromium 153 draws only about 13 of these frames a second
  assert.equal(r.phase, 'done', r.message);
  const a = info(f), b = info(r.out); assert.equal(b.frames, a.frames); assert.ok(Math.abs(b.dur - a.dur) < 0.2);
  // Measured on this video: a caption changes 51,000 to 57,000 pixels, compression alone 66 to 479, and being one frame off at least 5,700.
  const at = (tt) => [tt, diffAt(r.out, f, tt, 1920, 1080)], shown = [0, 1, 7, 15, 23, 31, 40, 47, 55, 58, 59].map((k) => at((cues[k][0] + cues[k][1]) / 2)), clear = [0.5, 5.5, 9.5, 65.5, 125.5, 185.5, 305.2, 365.5, 485.5, 595.5, 599].map(at);
  const miss = shown.filter(([, n]) => n < 25_000), extra = clear.filter(([, n]) => n > 3000);
  t.diagnostic(`pixels changed with a caption: ${shown.map((x) => x[1])}; without: ${clear.map((x) => x[1])}`);
  t.diagnostic(`${round(r.seconds)} s for ${dur} s of 1080p (${round(dur / r.seconds)}x real time), output ${(r.out && b.dur)} s`);
  log('whole-large', { seconds: r.seconds, miss, extra });
  assert.deepEqual(miss, []); assert.deepEqual(extra, []);
});

/* ---------- every look and position with every animation ---------- */
test('anim x look x position (3 s clips): the caption is drawn in the right third of the picture', async () => {
  const src = flat(W, H, 3, 30), bad = [];
  for (const anim of ['highlight', 'pop', 'fade']) for (const look of ['outline', 'yellow', 'box']) for (const position of ['bottom', 'middle', 'top']) {
    await fresh();
    const r = await burn(page, { video: src, cues: [[0, 3, 'A dynamic caption here']], name: `combo-${anim}-${look}-${position}`, style: { anim, look, position } });
    if (r.phase !== 'done') { bad.push(`${anim}/${look}/${position}: ${r.message}`); continue; }
    const rgbF = rgbAt(r.out, 2.4, W, H), g = (y0, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) { const i = (y * H * 0 + y * W + x) * 3; if (rgbF[i] > 200 && rgbF[i + 1] > 150) n++; } return n; };
    const thirds = [g(Math.round(H * 0.25), Math.round(H * 0.34)) , g(Math.round(H * 0.4), Math.round(H * 0.6)), g(Math.round(H * 0.8), H)];   // above the square lane, middle, bottom
    const where = position === 'top' ? g(0, Math.round(H * 0.3)) : position === 'middle' ? thirds[1] : thirds[2];
    if (where < 30) bad.push(`${anim}/${look}/${position}: only ${where} caption pixels`);
  }
  assert.deepEqual(bad, []);
});

/* ---------- the live preview animates too ---------- */
test('live preview: the highlight moves while the video plays and when you jump around', async () => {
  await fresh();
  const src = flat(W, H, 6, 30);
  await page.setInputFiles('#srt', srtFile('prev.srt', [[1, 5, TEXT]]));
  await page.setInputFiles('#file', src);
  await page.waitForSelector('#app[data-phase="ready"]', { timeout: 60_000 });
  const yellow = () => page.evaluate(() => { const c = document.querySelector('#ov'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, sx = 0; for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const i = (y * c.width + x) * 4; if (d[i] > 200 && d[i + 1] > 160 && d[i + 2] < 90 && d[i + 3] > 200) { n++; sx += x; } } return { n, cx: n ? sx / n / c.width : null }; });
  const seek = async (t) => { await page.evaluate((t) => new Promise((res) => { const v = document.querySelector('video'); v.pause(); v.addEventListener('seeked', () => requestAnimationFrame(() => requestAnimationFrame(res)), { once: true }); v.currentTime = t; }), t); return yellow(); };
  const xs = []; for (const t of [1.1, 2.0, 3.0, 4.0, 4.9]) { const y = await seek(t); assert.ok(y.n > 15, `highlighted word visible at ${t}`); xs.push(y.cx); }
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] > xs[i - 1] - 0.01, `moves right: ${xs.map((x) => round(x))}`);
  assert.equal((await seek(0.5)).n, 0, 'nothing before the cue'); assert.equal((await seek(5.5)).n, 0, 'nothing after the cue');
  // playing: the word keeps moving without any seeking
  await seek(1.0);
  await page.evaluate(() => { const v = document.querySelector('video'); v.muted = true; v.play(); });
  await page.waitForTimeout(400); const p1 = await yellow(); await page.waitForTimeout(1500); const p2 = await yellow();
  await page.evaluate(() => document.querySelector('video').pause());
  log('preview', { xs, p1: p1.cx, p2: p2.cx });
  assert.ok(p1.n > 0 && p2.n > 0 && p2.cx > p1.cx, `while playing the highlight advances (${p1.cx} -> ${p2.cx})`);
  // changing the animation updates the preview straight away
  await page.click('.chips[data-key="anim"] .chip[data-v="none"]'); await seek(3); assert.equal((await yellow()).n, 0, 'no highlight with animation "None"');
  await page.click('.chips[data-key="anim"] .chip[data-v="highlight"]');
});

/* ---------- the video the user reported ("some of the subtitles got missed") ---------- */
const REPORTED = process.env.REPORTED_VIDEO ?? '/mnt/user-data/uploads/56067588-fd59-4d35-a708-515a7cd6b232/UnthinkableX_Day5_Taiwan_Cut_Off-subtitled.mp4';
test('reported video (60 s portrait talk): no stretch of speech is left without a subtitle, whole-line highlight', { skip: !existsSync(REPORTED) && 'video not available here' }, async (t) => {
  await fresh();
  const t0 = Date.now();
  await page.setInputFiles('#file', REPORTED);
  await page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]', { timeout: 900_000 });
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'ready', await page.textContent('#status'));
  const cues = await page.evaluate(() => __cues()), dur = info(REPORTED).dur;
  const maxGap = Math.max(...cues.map((c, i) => c.start - (i ? cues[i - 1].end : 0)), dur - cues.at(-1).end);
  t.diagnostic(`${cues.length} cues in ${round((Date.now() - t0) / 1000)} s; first ${round(cues[0].start)} s, last end ${round(cues.at(-1).end)} of ${round(dur)} s; longest empty stretch ${round(maxGap)} s`);
  log('reported-video', { cues: cues.length, first: cues[0].start, lastEnd: cues.at(-1).end, dur, maxGap });
  assert.ok(cues.length >= 10, `${cues.length} cues`);
  assert.ok(cues[0].start < 6 && cues.at(-1).end > dur - 8, `covers the start and the end (${cues[0].start} .. ${cues.at(-1).end})`);
  assert.ok(maxGap < 8, `longest stretch without a subtitle ${maxGap} s`);
  await page.click('.chips[data-key="anim"] .chip[data-v="line"]');
  await page.click('#create');
  await page.waitForFunction(() => document.querySelector('#app').dataset.phase !== 'rendering', null, { timeout: 900_000 });
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'done');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const out = join(OUT, 'reported-line.mp4'); await dl.saveAs(out);
  const ov = info(out);
  assert.equal(`${ov.w}x${ov.h}`, '1080x1920');
  const miss = [];
  for (const c of cues) { const tt = c.start + Math.min(0.6, (c.end - c.start) / 2); if (diffAt(out, REPORTED, tt, 1080, 1920) < 20) miss.push(`${round(tt)}s "${c.text.slice(0, 20)}"`); }
  assert.deepEqual(miss, [], 'cues with no caption drawn in the exported video');
});

/* ---------- automatic subtitles on a long video, dynamic, whole length ---------- */
test('AI path on a 3 minute video: subtitles are written for the whole video and every cue is on screen, highlight', async (t) => {
  const f = join(SUB, 'speech-3min-flat.mp4');
  if (!existsSync(f)) ff('-f', 'lavfi', '-i', 'color=c=0x203040:s=640x360:r=30:d=180', '-stream_loop', '3', '-i', speechBase(), '-t', '180', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k', '-shortest', f);
  await fresh();
  const t0 = Date.now();
  await page.setInputFiles('#file', f);
  await page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]', { timeout: 600_000 });
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'ready', await page.textContent('#status'));
  const tAi = (Date.now() - t0) / 1000;
  const cues = await page.evaluate(() => __cues());
  const dur = info(f).dur;
  const covered = cues.reduce((n, c) => n + (c.end - c.start), 0), maxGap = Math.max(...cues.map((c, i) => c.start - (i ? cues[i - 1].end : 0)), dur - cues.at(-1).end);
  t.diagnostic(`${cues.length} cues in ${round(tAi)} s, covering ${round(covered)} of ${round(dur)} s, longest empty stretch ${round(maxGap)} s`);
  log('ai-long', { cues: cues.length, seconds: tAi, covered, maxGap, dur });
  assert.ok(cues.length > 25, `${cues.length} cues`);
  assert.ok(cues[0].start < 8 && cues.at(-1).end > dur - 15, `first ${cues[0].start}, last end ${cues.at(-1).end} of ${dur}`);
  assert.ok(maxGap < 12, `longest stretch without subtitles ${maxGap} s`);
  await page.click('.chips[data-key="anim"] .chip[data-v="highlight"]');
  await page.click('#create');
  await page.waitForFunction(() => document.querySelector('#app').dataset.phase !== 'rendering', null, { timeout: 600_000 });
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'done');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const out = join(OUT, 'ai-long.mp4'); await dl.saveAs(out);
  const miss = [], step = Math.max(1, Math.floor(cues.length / 40));
  for (let i = 0; i < cues.length; i += step) { const c = cues[i], tt = c.start + Math.min(0.5, (c.end - c.start) / 2); if (diffAt(out, f, tt, 640, 360) < 25) miss.push(`${round(tt)}s "${c.text.slice(0, 20)}"`); }
  assert.deepEqual(miss, [], 'cues without a caption in the exported video');
});

/* ---------- damaged files, every animation ---------- */
for (const anim of ANIMS) test(`damaged videos with animation "${anim}": clear message, nothing left behind`, async () => {
  const kinds = ['truncated-90', 'garbage-middle', 'zero-bytes', 'header-only', 'flipped-header'], bad = [];
  for (const kind of kinds) {
    await fresh();
    const f = corrupt(clip(320, 240, 10), kind);
    await page.setInputFiles('#srt', srtFile(`dmg-${anim}.srt`, [[0.5, 4, 'Hello again, damaged file']]));
    await page.setInputFiles('#file', f);
    await page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]', { timeout: 60_000 });
    await page.click(`.chips[data-key="anim"] .chip[data-v="${anim}"]`);
    if ((await page.getAttribute('#app', 'data-phase')) === 'ready') { await page.click('#create'); await page.waitForFunction(() => document.querySelector('#app').dataset.phase !== 'rendering', null, { timeout: 120_000 }); }
    const ph = await page.getAttribute('#app', 'data-phase'), msg = (await page.textContent('#status')).trim() + (await page.isVisible('#error') ? await page.textContent('#error') : '');
    if (ph === 'rendering') bad.push(`${kind}: stuck`);
    if (ph !== 'done' && (msg.length < 15 || /undefined|NaN|\[object/.test(msg) || /Check them, then create/.test(msg))) bad.push(`${kind}: message "${msg}"`);
    const left = await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { const d = await r.getDirectoryHandle('tmp-output'); let n = 0; for await (const _ of d.entries()) n++; return n; } catch { return 0; } });
    if (left && ph !== 'done') bad.push(`${kind}: ${left} temp file(s) left`);
  }
  assert.deepEqual(bad, []);
});

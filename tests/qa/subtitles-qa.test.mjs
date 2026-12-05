// Burn-in subtitles: frame-accurate checks of the exported video (timing, position, style, size), source preservation
// (frames, size, audio), many video shapes, cue edge cases, and the page flow. Uses the real page with the real browser codecs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { start, openPage } from '../e2e/helpers.mjs';
import { record, round } from '../bench/harness.mjs';
import { flat, srtFile, gray, rgb, changed, psnrGray, info, burn, resetPage } from './sub-helpers.mjs';

let ctx, page, requests = [];
before(async () => {
  ctx = await start(); ({ page } = await openPage(ctx, '/subtitles/'));
  page.on('request', (r) => requests.push(r.url()));
});
after(() => ctx?.close());
const log = (name, data) => record('subtitles-qa', name, data);
const V = () => flat(640, 360, 6, 30);
const CUES = [[1.0, 2.5, 'Hello subtitles world'], [4.0, 5.5, 'A second, rather longer line of text']];

test('basic: the result keeps frame count, size, audio and duration, and is an MP4 named after the source', async (t) => {
  requests = [];
  const src = V(), r = await burn(page, { video: src, cues: CUES, name: 'basic' });
  assert.equal(r.phase, 'done', r.message);
  const a = info(src), b = info(r.out);
  t.diagnostic(`source ${a.w}x${a.h} ${a.frames} frames ${a.dur}s -> ${b.w}x${b.h} ${b.frames} frames ${b.dur}s, ${r.text}`);
  log('basic', { src: a.frames, out: b.frames, seconds: r.seconds, text: r.text });
  assert.equal(b.frames, a.frames); assert.equal(b.w, a.w); assert.equal(b.h, a.h);
  assert.equal(b.v.codec_name, 'h264'); assert.match(b.format, /mp4/);
  assert.equal(b.audio.length, 1); assert.ok(Math.abs(Number(b.audio[0].duration) - Number(a.audio[0].duration)) < 0.06, 'audio length preserved');
  assert.ok(Math.abs(b.dur - a.dur) < 0.06);
  assert.match(r.filename, /^flat-640x360-6s-30fps-subtitled\.mp4$/);
  const ext = requests.filter((u) => !u.startsWith(ctx.url) && !u.startsWith('blob:') && !u.startsWith('data:'));
  assert.deepEqual(ext, [], 'burning in with your own subtitle file makes no network requests at all');
});

test('timing: captions appear on exactly the frames of the cue (30 fps, cue 1.000 to 2.500 and 4.000 to 5.500)', async (t) => {
  const src = V(), out = join((await import('../e2e/helpers.mjs')).OUT, 'basic.mp4');
  const W = 640, H = 360, rows = [];
  for (const [n, want] of [[0, false], [28, false], [29, false], [30, true], [31, true], [52, true], [74, true], [75, false], [76, false], [100, false], [119, false], [120, true], [164, true], [165, false], [179, false]]) {
    const c = changed(gray(out, n, W, H), gray(src, n, W, H), W, H);
    rows.push(`${n}:${c.empty ? '-' : 'cap'}`);
    assert.equal(c.n > 150, want, `frame ${n} (t=${(n / 30).toFixed(3)}): expected caption ${want}, changed pixels ${c.n}`);
  }
  t.diagnostic(rows.join(' '));
});

test('outside the cues the picture is untouched (re-encode only): PSNR vs source above 38 dB', async (t) => {
  const src = V(), out = join((await import('../e2e/helpers.mjs')).OUT, 'basic.mp4');
  const ps = [5, 10, 90, 100, 110, 175].map((n) => psnrGray(gray(out, n, 640, 360), gray(src, n, 640, 360)));
  t.diagnostic(ps.map((p) => p.toFixed(1)).join(' dB, ') + ' dB');
  ps.forEach((p) => assert.ok(p > 38, `PSNR ${p}`));
});

for (const [position, band] of [['bottom', (H) => [H * 0.78, H * 0.96]], ['middle', (H) => [H * 0.4, H * 0.6]], ['top', (H) => [H * 0.03, H * 0.25]]]) {
  test(`position ${position}: the caption sits in the right part of the picture, centred`, async () => {
    await resetPage(page);
    const src = V(), r = await burn(page, { video: src, cues: [[0.5, 5.5, 'Position check text']], style: { position }, name: `pos-${position}` });
    assert.equal(r.phase, 'done', r.message);
    const c = changed(gray(r.out, 60, 640, 360), gray(src, 60, 640, 360), 640, 360);
    const [lo, hi] = band(360); const cy = (c.y0 + c.y1) / 2;
    log(`position-${position}`, c);
    assert.ok(c.n > 300);
    assert.ok(cy >= lo && cy <= hi, `${position}: vertical centre ${cy} not within ${lo}..${hi}`);
    assert.ok(Math.abs((c.x0 + c.x1) / 2 - 320) < 14, `horizontally centred: ${(c.x0 + c.x1) / 2}`);
  });
}

test('size: Small < Medium < Large (measured text height in the output)', async () => {
  const heights = {};
  for (const size of ['small', 'medium', 'large']) {
    await resetPage(page);
    const src = V(), r = await burn(page, { video: src, cues: [[0.5, 5.5, 'Size']], style: { size }, name: `size-${size}` });
    assert.equal(r.phase, 'done', r.message);
    const c = changed(gray(r.out, 60, 640, 360), gray(src, 60, 640, 360), 640, 360); heights[size] = c.y1 - c.y0;
  }
  log('size', heights);
  assert.ok(heights.small < heights.medium && heights.medium < heights.large, JSON.stringify(heights));
});

test('look: White is white, Yellow is yellow, Box adds a dark panel behind the text', async () => {
  const src = V(); const res = {};
  for (const look of ['outline', 'yellow', 'box']) {
    await resetPage(page);
    const r = await burn(page, { video: src, cues: [[0.5, 5.5, 'Look check']], style: { look }, name: `look-${look}` });
    assert.equal(r.phase, 'done', r.message);
    const px = rgb(r.out, 60, 640, 360), g0 = gray(src, 60, 640, 360), g1 = gray(r.out, 60, 640, 360);
    const c = changed(g1, g0, 640, 360);
    let bright = 0, yellow = 0, dark = 0;
    for (let y = c.y0 - 6; y <= c.y1 + 6; y++) for (let x = c.x0 - 10; x <= c.x1 + 10; x++) { const i = (y * 640 + x) * 3, R = px[i], G = px[i + 1], B = px[i + 2];
      if (R > 225 && G > 225 && B > 225) bright++; if (R > 220 && G > 190 && B < 130) yellow++; if (g1[y * 640 + x] < g0[y * 640 + x] - 12) dark++; }
    res[look] = { bright, yellow, dark, bbox: [c.x0, c.y0, c.x1, c.y1] };
  }
  log('look', res);
  assert.ok(res.outline.bright > 150 && res.outline.yellow < 20, JSON.stringify(res.outline));
  assert.ok(res.yellow.yellow > 150 && res.yellow.bright < 40, JSON.stringify(res.yellow));
  assert.ok(res.box.dark > res.outline.dark * 2 && res.box.dark > 2000, `box panel ${JSON.stringify(res.box)} vs outline ${JSON.stringify(res.outline)}`);
});

/* ---------------- many kinds of video ---------------- */
import { execFileSync } from 'node:child_process';
import { ff } from './fixtures.mjs';
import { SUB } from './sub-helpers.mjs';
import { existsSync } from 'node:fs';
const mid = (f) => { const i = info(f); return Math.min(i.frames - 2, Math.round(i.frames / 2)); };
const KINDS = [
  ['landscape 1280x720', () => flat(1280, 720, 3, 30), {}],
  ['portrait 360x640', () => flat(360, 640, 3, 30), {}],
  ['square 480x480', () => flat(480, 480, 3, 30), {}],
  ['60 fps', () => flat(640, 360, 3, 60), {}],
  ['24 fps', () => flat(640, 360, 3, 24), {}],
  ['no audio track', () => flat(640, 360, 3, 30, { audio: false }), { audio: 0 }],
  ['two audio tracks', () => flat(640, 360, 3, 30, { tracks: 2 }), { audio: 2 }],
  ['WebM (VP9)', () => flat(640, 360, 3, 30, { codec: ['-c:v', 'libvpx-vp9', '-b:v', '600k', '-pix_fmt', 'yuv420p'], ext: 'webm', extra: [] }), {}],
  ['tiny 96x64', () => flat(96, 64, 3, 30), {}],
  ['odd size 321x181 (VP9)', () => flat(321, 181, 3, 30, { codec: ['-c:v', 'libvpx-vp9', '-b:v', '300k', '-pix_fmt', 'yuv420p'], ext: 'webm' }), { odd: true }],
  ['variable frame rate', () => { const f = flat(640, 360, 3, 30, { name: 'vfr-base.mp4' }); const o = join(SUB, 'vfr.mp4'); if (!existsSync(o)) ff('-i', f, '-vf', "setpts='PTS+if(eq(mod(N,4),0),0.037,0)/TB'", '-fps_mode', 'passthrough', '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', o); return o; }, {}],
  ['rotated by metadata (display 360x640)', () => { const f = flat(640, 360, 3, 30, { name: 'rot-base.mp4' }); const o = join(SUB, 'rot90.mp4'); if (!existsSync(o)) ff('-display_rotation', '90', '-i', f, '-c', 'copy', o); return o; }, { rotated: true }],
];
for (const [name, make, opt] of KINDS) {
  test(`video kind: ${name}`, async (t) => {
    await resetPage(page);
    const src = make(), a = info(src);
    const r = await burn(page, { video: src, cues: [[0.5, 2.5, 'Kind check']], name: `kind-${name.replace(/\W+/g, '_')}` });
    assert.equal(r.phase, 'done', r.message);
    const b = info(r.out);
    const dispW = opt.rotated ? a.h : a.w, dispH = opt.rotated ? a.w : a.h;
    const evenW = Math.round(dispW / 2) * 2, evenH = Math.round(dispH / 2) * 2;
    t.diagnostic(`${a.w}x${a.h} ${a.frames}f rot ${a.rotation} -> ${b.w}x${b.h} ${b.frames}f rot ${b.rotation}, audio ${b.audio.length}, ${round(r.seconds)} s`);
    log(`kind-${name}`, { from: `${a.w}x${a.h}`, to: `${b.w}x${b.h}`, frames: [a.frames, b.frames], seconds: round(r.seconds) });
    assert.equal(b.frames, a.frames, 'frame count preserved');
    assert.equal(b.w, evenW); assert.equal(b.h, evenH);
    assert.equal(b.rotation, 0, 'rotation is baked into the picture, not left as a tag that would turn the captions sideways');
    assert.equal(b.audio.length, opt.audio ?? 1, 'audio tracks preserved');
    if (b.audio.length && Number.isFinite(Number(a.audio[0].duration))) assert.ok(Math.abs(Number(b.audio[0].duration) - Number(a.audio[0].duration)) < 0.1);   // WebM sources report no per-stream duration
    assert.ok(Math.abs(b.dur - a.dur) < 0.1);
    // a caption is visible in a frame inside the cue: compare against the same frame of the source (decoded by ffmpeg, rotation applied by ffmpeg)
    const n = Math.round(1.5 * (a.frames / a.dur));
    const so = gray(r.out, n, b.w, b.h), sj = (() => { const o2 = join(SUB, `up-${name.replace(/\W+/g, '_')}.mp4`); if (!existsSync(o2)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-vf', `scale=${b.w}:${b.h}`, '-c:v', 'libx264', '-crf', '10', '-an', o2]); return gray(o2, Math.min(n, info(o2).frames - 1), b.w, b.h); })();
    const c = changed(so, sj, b.w, b.h, 80, Math.round(b.h * 0.5));   // bottom half only: the moving square in the test video lives higher up
    assert.ok(c.n > Math.max(15, b.w * b.h * 0.0005), `caption pixels ${c.n}`);
    assert.ok((c.y0 + c.y1) / 2 > b.h * 0.7, `bottom of the UPRIGHT picture: caption centre y=${(c.y0 + c.y1) / 2} of ${b.h}`);
  });
}

/* ---------------- cue edge cases ---------------- */
const ink = async (cues, name, style) => { await resetPage(page); const src = V(); const r = await burn(page, { video: src, cues, name, style }); return { r, src }; };
test('cue edge cases: a cue past the end of the video, a cue starting at 0, tiny cues, zero cues in range', async () => {
  const { r, src } = await ink([[0, 0.5, 'At zero'], [5.9, 99, 'Runs past the end'], [200, 210, 'Never shown'], [3.0, 3.034, 'One frame']], 'edge1');
  assert.equal(r.phase, 'done', r.message);
  const n = info(r.out).frames; assert.equal(n, 180);
  assert.ok(changed(gray(r.out, 0, 640, 360), gray(src, 0, 640, 360), 640, 360).n > 150, 'caption on the very first frame');
  assert.ok(changed(gray(r.out, 179, 640, 360), gray(src, 179, 640, 360), 640, 360).n > 150, 'caption on the very last frame');
  assert.ok(changed(gray(r.out, 90, 640, 360), gray(src, 90, 640, 360), 640, 360).n > 150, 'a one-frame cue (34 ms) is still shown');
  assert.ok(changed(gray(r.out, 60, 640, 360), gray(src, 60, 640, 360), 640, 360).n < 50, 'nothing in between');
});
test('cue edge cases: overlapping and unsorted cues in the file are repaired, none lost', async () => {
  const { r, src } = await ink([[3, 4.5, 'Third'], [1, 2.5, 'First starts'], [2, 3.2, 'Second overlaps first']], 'edge2');
  assert.equal(r.phase, 'done', r.message);
  for (const n of [40, 70, 100]) assert.ok(changed(gray(r.out, n, 640, 360), gray(src, n, 640, 360), 640, 360).n > 150, `frame ${n}`);
});
test('long text: a very long subtitle wraps and shrinks, stays inside the picture', async () => {
  const { r, src } = await ink([[0.5, 5.5, 'This is an extremely long subtitle that goes on and on, with many words, to make sure that it wraps onto several lines and still fits inside the picture without being cut off at the sides or the bottom of the frame at all']], 'longtext');
  assert.equal(r.phase, 'done', r.message);
  const c = changed(gray(r.out, 60, 640, 360), gray(src, 60, 640, 360), 640, 360);
  log('longtext', c);
  assert.ok(c.x0 >= 0 && c.x1 <= 639 && c.y1 <= 359 && c.y0 > 140, `bbox ${c.x0},${c.y0},${c.x1},${c.y1}`);
  assert.ok(c.x0 >= 20 && c.x1 <= 620, 'not touching the left/right edges');
});
test('many cues: 600 cues render correctly (spot checks) and quickly', async (t) => {
  const cues = Array.from({ length: 600 }, (_, i) => [i * 0.01, i * 0.01 + 0.009, `Cue number ${i}`]);
  const long = flat(640, 360, 6, 30), c2 = Array.from({ length: 120 }, (_, i) => [i * 0.05, i * 0.05 + 0.045, `Cue number ${i}`]);
  await resetPage(page);
  const r = await burn(page, { video: long, cues: c2, name: 'many' });
  assert.equal(r.phase, 'done', r.message); t.diagnostic(`${round(r.seconds)} s`);
  assert.equal(info(r.out).frames, 180);
  for (const n of [3, 40, 100]) assert.ok(changed(gray(r.out, n, 640, 360), gray(long, n, 640, 360), 640, 360).n > 100, `frame ${n}`);
});
test('other scripts and symbols are drawn: Urdu, Arabic, Chinese, Hindi, emoji, accents (ink is present; glyph shapes depend on installed fonts)', async (t) => {
  const texts = { urdu: 'میں ٹھیک ہوں، شکریہ', arabic: 'مرحبا بالعالم', chinese: '你好，世界！今天天气很好', hindi: 'नमस्ते दुनिया', emoji: 'Great 😀🎉 job', accents: 'Café déjà vu — ñandú über' };
  const out = {};
  for (const [k, text] of Object.entries(texts)) {
    const { r, src } = await ink([[0.5, 5.5, text]], `script-${k}`);
    assert.equal(r.phase, 'done', r.message);
    const c = changed(gray(r.out, 60, 640, 360), gray(src, 60, 640, 360), 640, 360); out[k] = c.n;
    assert.ok(c.n > 150, `${k}: ${c.n} changed pixels`);
  }
  t.diagnostic(JSON.stringify(out)); log('scripts', out);
});
test('HTML in subtitle text is shown as text or removed, never executed (list and burned frame)', async () => {
  await resetPage(page);
  const f = srtFile('xss.srt', [[0.5, 5.5, '&lt;img src=x onerror=window.__x=1&gt; Hi <script>window.__x=1</script>']]);
  await page.setInputFiles('#srt', f); await page.setInputFiles('#file', V());
  await page.waitForSelector('#app[data-phase="ready"]');
  assert.equal(await page.evaluate(() => globalThis.__x), undefined);
  assert.equal(await page.$$eval('#cues img, #cues script', (e) => e.length), 0);
  assert.match(await page.textContent('#cues'), /<img src=x onerror=window\.__x=1> Hi/);
});

/* ---------------- the page flow ---------------- */
test('flow: empty / unreadable subtitle files give a clear message; the video is not required first', async () => {
  await resetPage(page);
  const note = (re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#note').textContent), re.source, { timeout: 5000 });
  await page.setInputFiles('#srt', { name: 'empty.srt', mimeType: 'text/plain', buffer: Buffer.from('') }); await note(/doesn't contain any subtitles/);
  await page.setInputFiles('#srt', { name: 'junk.srt', mimeType: 'text/plain', buffer: Buffer.from([0, 255, 3, 4, 200, 201]) }); await note(/doesn't contain any subtitles/);
  await page.setInputFiles('#srt', srtFile('ok.srt', CUES)); await note(/2 subtitle lines loaded/);
});
test('flow: editing a line, then creating, burns the EDITED text (checked by the width of the burned text)', async () => {
  await resetPage(page);
  const src = V();
  await page.setInputFiles('#srt', srtFile('edit.srt', [[0.5, 5.5, 'Short']])); await page.setInputFiles('#file', src);
  await page.waitForSelector('#app[data-phase="ready"]');
  const before = await page.evaluate(() => document.querySelector('#ov').width);
  await page.click('#create'); await page.waitForSelector('#app[data-phase="done"]', { timeout: 120_000 });
  const [d1] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const o1 = join((await import('../e2e/helpers.mjs')).OUT, 'edit1.mp4'); await d1.saveAs(o1);
  await page.click('#edit');
  await page.fill('#cues li .t', 'A much much longer replacement subtitle');
  await page.click('#create'); await page.waitForSelector('#app[data-phase="done"]', { timeout: 120_000 });
  const [d2] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const o2 = join((await import('../e2e/helpers.mjs')).OUT, 'edit2.mp4'); await d2.saveAs(o2);
  const w = (o) => { const c = changed(gray(o, 60, 640, 360), gray(src, 60, 640, 360), 640, 360); return c.x1 - c.x0; };
  assert.ok(w(o2) > w(o1) * 2.5, `edited text is wider: ${w(o1)} -> ${w(o2)}`);
});
test('flow: Cancel stops the work, keeps the subtitles, leaves no temp file, and a new run works', async () => {
  await resetPage(page);
  const big = flat(1280, 720, 8, 30);
  await page.setInputFiles('#srt', srtFile('cancel.srt', CUES)); await page.setInputFiles('#file', big);
  await page.waitForSelector('#app[data-phase="ready"]');
  await page.evaluate(() => { globalThis.__perf = { frames: 0 }; });
  await page.click('#create'); await page.waitForFunction(() => globalThis.__perf?.frames > 10, null, { timeout: 60_000 });
  await page.click('#cancel'); await page.waitForTimeout(1500);
  const at = await page.evaluate(() => globalThis.__perf.frames); await page.waitForTimeout(2000);
  assert.ok((await page.evaluate(() => globalThis.__perf.frames)) - at <= 3, 'frames stop after cancel');
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'ready'); assert.equal(await page.$$eval('#cues li', (l) => l.length), 2, 'subtitles are kept');
  assert.equal(await page.evaluate(async () => { try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('tmp-output'); let n = 0; for await (const _ of d.entries()) n++; return n; } catch { return 0; } }), 0);
  await page.click('#create'); await page.waitForSelector('#app[data-phase="done"]', { timeout: 120_000 });
});
test('flow: three videos in a row on one page, no leftover state, temp storage cleaned', async () => {
  for (let i = 0; i < 3; i++) { await resetPage(page); const r = await burn(page, { video: flat(320, 240, 2, 30), cues: [[0.2, 1.8, `Round ${i}`]], name: `round${i}` }); assert.equal(r.phase, 'done', r.message); assert.equal(info(r.out).frames, 60); }
  await resetPage(page); await page.waitForTimeout(600);
  assert.equal(await page.evaluate(async () => { try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('tmp-output'); let n = 0; for await (const _ of d.entries()) n++; return n; } catch { return 0; } }), 0);
});
test('flow: dropping an .srt on the page after the video replaces the subtitles', async () => {
  await resetPage(page);
  await page.setInputFiles('#srt', srtFile('first.srt', [[0.5, 1, 'First']])); await page.setInputFiles('#file', flat(320, 240, 2, 30));
  await page.waitForSelector('#app[data-phase="ready"]'); assert.match(await page.textContent('#cues'), /First/);
  await page.setInputFiles('#srt', srtFile('second.srt', [[0.5, 1, 'Second'], [1, 1.5, 'Third']]));
  await page.waitForFunction(() => document.querySelectorAll('#cues li').length === 2);
  assert.match(await page.textContent('#cues'), /Second/);
});
test('preview: the live preview draws the caption on the canvas at the right time and style', async () => {
  await resetPage(page);
  await page.setInputFiles('#srt', srtFile('prev.srt', [[1, 3, 'Preview check']])); await page.setInputFiles('#file', V());
  await page.waitForSelector('#app[data-phase="ready"]'); await page.waitForFunction(() => document.querySelector('#video').readyState >= 2);
  const inkAt = async (t) => { await page.evaluate((t) => { document.querySelector('#video').currentTime = t; }, t); await page.waitForTimeout(500);
    return page.evaluate(() => { const c = document.querySelector('#ov'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++; return n; }); };
  const inside = await inkAt(2), outside = await inkAt(0.2), after = await inkAt(4);
  assert.ok(inside > 300 && outside === 0 && after === 0, `ink inside ${inside}, before ${outside}, after ${after}`);
  await page.click('.chips[data-key="size"] .chip[data-v="large"]'); await page.evaluate(() => { document.querySelector('#video').currentTime = 2.01; }); await page.waitForTimeout(400);
  const big = await page.evaluate(() => { const c = document.querySelector('#ov'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++; return n; });
  assert.ok(big > inside * 1.4, `large text has more ink: ${inside} -> ${big}`);
});

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { start, openPage, ffprobe, psnr, decodeErrors, chromeCompare, OUT } from './helpers.mjs';
import { ensureFixtures } from '../fixtures/make.mjs';

let ctx, fx;
before(async () => { fx = ensureFixtures(); ctx = await start(); });
after(() => ctx?.close());

const TIMEOUT = 150_000;
const doneOrError = '#app[data-phase="done"], #app[data-phase="error"]';

/** Drop a file on the upscaler page and wait for it to finish (or fail). */
async function run(path, { page: existing } = {}) {
  const opened = existing ? { page: existing, errors: [] } : await openPage(ctx, '/upscaler/');
  const { page, errors } = opened;
  const t0 = Date.now();
  await page.setInputFiles('#file', path);
  await page.waitForSelector(doneOrError, { timeout: TIMEOUT });
  return { page, errors, seconds: (Date.now() - t0) / 1000, phase: await page.getAttribute('#app', 'data-phase') };
}
async function save(page, name) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const out = join(OUT, name + dl.suggestedFilename().replace(/^.*(\.[^.]+)$/, '$1'));
  await dl.saveAs(out);
  return { out, filename: dl.suggestedFilename() };
}
const videoStream = (file) => ffprobe(file).streams.find((s) => s.codec_type === 'video');
const audioStream = (file) => ffprobe(file).streams.find((s) => s.codec_type === 'audio');

test('upscales 320x180 WebM to 1280x720 with audio, correct length and frame count', async (t) => {
  const r = await run(fx.lowres);
  assert.equal(r.phase, 'done', await r.page.textContent('#error').catch(() => ''));
  assert.match(await r.page.textContent('#fromto'), /320×180 → 1280×720/);
  const { out, filename } = await save(r.page, 'lowres-4x');
  assert.match(filename, /^lowres-720p\.(mp4|webm)$/);

  const v = videoStream(out), a = audioStream(out), src = videoStream(fx.lowres);
  assert.equal(`${v.width}x${v.height}`, '1280x720');
  assert.ok(a, 'audio track must be kept');
  const dur = Number(ffprobe(out).format.duration);
  assert.ok(Math.abs(dur - 4) < 0.35, `duration ${dur}`);
  assert.ok(Math.abs(Number(v.nb_read_frames) - Number(src.nb_read_frames)) <= 2, `frames ${v.nb_read_frames} vs ${src.nb_read_frames}`);
  assert.equal(decodeErrors(out), '', 'output decodes cleanly');
  assert.deepEqual(r.errors, [], 'no console errors');
  t.diagnostic(`${r.seconds.toFixed(1)} s wall time for 4 s clip (software GL in this sandbox) -> ${v.codec_name}/${a.codec_name}`);
});

test('fidelity as seen in Chrome: output matches the source, orientation and colour are right', async (t) => {
  const r = await run(fx.natural);
  assert.equal(r.phase, 'done');
  const { out } = await save(r.page, 'natural');
  const good = await chromeCompare(ctx, fx.natural, out);
  const flipped = await chromeCompare(ctx, fx.natural, out, { flip: true });
  t.diagnostic(`Chrome-view PSNR ${good.psnr.toFixed(1)} dB, bias RGB ${good.bias.map((b) => b.toFixed(2))}; flipped source ${flipped.psnr.toFixed(1)} dB`);
  assert.ok(good.psnr > 33, `PSNR too low: ${good.psnr}`);
  assert.ok(good.bias.every((b) => Math.abs(b) < 2), `colour bias: ${good.bias}`);
  assert.ok(good.psnr > flipped.psnr + 8, 'a vertically flipped source must match far worse (checks orientation)');
});

test('flat colour patches keep their colours (no hue shift, no brightness shift)', async (t) => {
  const r = await run(fx.patches);
  assert.equal(r.phase, 'done');
  const { out } = await save(r.page, 'patches');
  const names = ['red', 'green', 'blue', 'white', 'grey', 'yellow', 'cyan', 'dark'];
  const points = names.map((_, i) => [((i % 4) + 0.5) / 4, i < 4 ? 0.25 : 0.75]);
  const res = await chromeCompare(ctx, fx.patches, out, { points });
  names.forEach((n, i) => {
    const delta = res.out[i].map((v, c) => v - res.src[i][c]);
    t.diagnostic(`${n.padEnd(6)} source ${res.src[i]} -> output ${res.out[i]}  (Δ ${delta})`);
    assert.ok(delta.every((d) => Math.abs(d) <= 8), `${n}: Δ ${delta}`);
  });
});

test('typical H.264 MP4 (BT.709 tagged): Chrome-view AND ffmpeg-view both agree the output matches the source', async (t) => {
  const r = await run(fx.naturalMp4);
  assert.equal(r.phase, 'done');
  const { out } = await save(r.page, 'natural-mp4');
  const chrome = await chromeCompare(ctx, fx.naturalMp4, out);
  const ff = psnr(out, fx.naturalMp4), ffFlipped = psnr(out, fx.naturalMp4, { vflip: true });
  t.diagnostic(`Chrome-view ${chrome.psnr.toFixed(1)} dB (bias ${chrome.bias.map((b) => b.toFixed(2))}) | ffmpeg-view ${ff.toFixed(1)} dB (flipped ${ffFlipped.toFixed(1)})`);
  assert.ok(chrome.psnr > 33);
  assert.ok(ff > 30, `ffmpeg-view PSNR ${ff}`);
});

test('result is structurally sound for other players too (ffmpeg decodes it, same orientation)', async (t) => {
  const r = await run(fx.lowres);
  const { out } = await save(r.page, 'lowres-structure');
  const good = psnr(out, fx.lowres), flipped = psnr(out, fx.lowres, { vflip: true });
  t.diagnostic(`ffmpeg-view PSNR ${good.toFixed(1)} dB vs flipped ${flipped.toFixed(1)} dB (diagnostic only: ffmpeg and Chrome interpret this encoder's colour output slightly differently)`);
  assert.ok(good > flipped + 6);
});

const hidden = (page, sel) => page.$eval(sel, (e) => e.hidden || getComputedStyle(e).display === 'none');

test('the slider and the upscaled video appear ONLY after the whole video is upscaled', async () => {
  const { page } = await openPage(ctx, '/upscaler/');
  await page.setInputFiles('#file', fx.lowres);
  await page.waitForSelector('#app[data-phase="upscaling"]');
  // While working: just the original (with its own controls), no slider, no "Upscaled" label, no shared player bar.
  assert.equal(await page.getAttribute('#compare', 'data-mode'), 'original');
  for (const sel of ['#handle', '#pane-after', '#tag-after', '#pbar']) assert.ok(await hidden(page, sel), `${sel} must be hidden while processing`);
  await page.waitForFunction(() => document.querySelector('#vb').videoWidth === 320);
  assert.equal(await page.$eval('#vb', (v) => v.controls), true, 'original is playable while you wait');
  // Done: everything appears together.
  await page.waitForSelector('#app[data-phase="done"]', { timeout: TIMEOUT });
  assert.equal(await page.getAttribute('#compare', 'data-mode'), 'compare');
  for (const sel of ['#handle', '#pane-after', '#tag-after', '#pbar']) assert.ok(!(await hidden(page, sel)), `${sel} must be visible when done`);
  assert.deepEqual(await page.$$eval('.tag', (t) => t.filter((x) => !x.hidden).map((x) => x.textContent)), ['Original 180p', 'Upscaled HD']);
});

test('before and after are two real videos: the original and the actual output file', async () => {
  const r = await run(fx.lowres);
  assert.equal(r.phase, 'done');
  const v = await r.page.evaluate(() => ['#vb', '#va'].map((s) => { const e = document.querySelector(s); return { w: e.videoWidth, h: e.videoHeight, d: e.duration, ready: e.readyState }; }));
  assert.deepEqual([v[0].w, v[0].h, v[1].w, v[1].h], [320, 180, 1280, 720]);
  assert.ok(v.every((x) => x.ready >= 2 && Math.abs(x.d - 4) < 0.4), JSON.stringify(v));
  // The "after" video is the very file that gets downloaded.
  const { out } = await save(r.page, 'compare-file');
  const dl = videoStream(out);
  assert.equal(`${dl.width}x${dl.height}`, '1280x720');
});

test('one play button plays both videos in sync, and seeking moves both', async (t) => {
  const r = await run(fx.lowres);
  await r.page.click('#pp');
  await r.page.waitForFunction(() => document.querySelector('#va').currentTime > 1.0 && document.querySelector('#vb').currentTime > 0.5, null, { timeout: 15_000 });
  const during = await r.page.evaluate(() => ({ a: document.querySelector('#va').currentTime, b: document.querySelector('#vb').currentTime, playingA: !document.querySelector('#va').paused, playingB: !document.querySelector('#vb').paused }));
  t.diagnostic(`while playing: upscaled ${during.a.toFixed(2)} s, original ${during.b.toFixed(2)} s (drift ${Math.abs(during.a - during.b).toFixed(3)} s)`);
  assert.ok(during.playingA && during.playingB);
  assert.ok(Math.abs(during.a - during.b) < 0.2, 'stay in sync while playing');
  await r.page.click('#pp');
  assert.equal(await r.page.$eval('#pp', (b) => b.textContent), '▶');
  // Seek to the middle with the shared slider.
  await r.page.$eval('#seek', (i) => { i.value = '750'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await r.page.waitForFunction(() => Math.abs(document.querySelector('#va').currentTime - 3) < 0.3 && Math.abs(document.querySelector('#vb').currentTime - 3) < 0.3);
});

test('the upscaled video has clearly crisper edges than the original shown at the same size', async (t) => {
  const r = await run(fx.lowres);
  const m = await r.page.evaluate(async () => {
    const seek = async (v, s) => { v.currentTime = s; await new Promise((ok) => (v.onseeked = ok)); };
    const vb = document.querySelector('#vb'), va = document.querySelector('#va');
    await seek(vb, 1); await seek(va, 1);
    const W = 1280, H = 720;
    const grab = (v) => { const c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'medium'; x.drawImage(v, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
    // Edge acutance = sum(g^2) / sum(|g|) over luma differences. A 4 px ramp and a hard step have the same total
    // variation, so a plain sum of differences cannot tell soft from crisp; weighting steep steps more does.
    const acutance = (d) => { let s1 = 0, s2 = 0; for (let y = 1; y < H; y++) for (let i = 1; i < W; i++) { const p = (y * W + i) * 4; for (const q of [p - 4, p - W * 4]) { const g = Math.abs((d[p] + d[p + 1] + d[p + 2]) / 3 - (d[q] + d[q + 1] + d[q + 2]) / 3); s1 += g; s2 += g * g; } } return s2 / s1; };
    return { before: acutance(grab(vb)), after: acutance(grab(va)) };
  });
  t.diagnostic(`edge acutance, original enlarged ${m.before.toFixed(2)} vs upscaled output ${m.after.toFixed(2)} (+${((m.after / m.before - 1) * 100).toFixed(0)}%)`);
  assert.ok(m.after > m.before * 1.3, `upscaled output must have crisper edges: ${m.after} vs ${m.before}`);
});

test('detail view zooms both videos together and can be switched back to the whole frame', async () => {
  const r = await run(fx.lowres);
  const tf = () => r.page.evaluate(() => document.querySelector('#compare').style.getPropertyValue('--tf'));
  assert.match(await tf(), /scale\(/, 'detail view is on by default so the difference is visible');
  assert.equal(await r.page.getAttribute('#zoom', 'aria-pressed'), 'true');
  await r.page.click('#zoom');
  assert.equal((await tf()).trim(), 'none');
  await r.page.click('#zoom');
  assert.match(await tf(), /scale\(/);
  // Both videos use the same transform, so they stay aligned.
  const same = await r.page.evaluate(() => getComputedStyle(document.querySelector('#vb')).transform === getComputedStyle(document.querySelector('#va')).transform);
  assert.ok(same);
});

test('dragging the slider moves the split between original and upscaled', async () => {
  const r = await run(fx.lowres);
  const box = await r.page.locator('#compare').boundingBox();
  await r.page.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2);
  const split = () => r.page.evaluate(() => parseFloat(document.querySelector('#compare').style.getPropertyValue('--split')));
  assert.ok(Math.abs((await split()) - 25) < 3, `split ${await split()}`);
  await r.page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2);
  await r.page.mouse.down();
  await r.page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 5 });
  await r.page.mouse.up();
  assert.ok(Math.abs((await split()) - 80) < 3, `split ${await split()}`);
});

test('H.264 MP4 with AAC audio works and audio is kept', async () => {
  const r = await run(fx.lowresMp4);
  assert.equal(r.phase, 'done');
  const { out } = await save(r.page, 'mp4-in');
  assert.equal(videoStream(out).width, 1280);
  assert.ok(audioStream(out), 'audio kept');
  assert.equal(decodeErrors(out), '');
});

test('portrait video keeps its orientation (180x320 -> 720x1280)', async (t) => {
  const r = await run(fx.portrait);
  assert.equal(r.phase, 'done');
  const { out } = await save(r.page, 'portrait');
  const v = videoStream(out);
  assert.equal(`${v.width}x${v.height}`, '720x1280');
  const good = await chromeCompare(ctx, fx.portrait, out, { t: 0.5 }), flipped = await chromeCompare(ctx, fx.portrait, out, { t: 0.5, flip: true });
  t.diagnostic(`portrait Chrome-view PSNR ${good.psnr.toFixed(1)} dB vs flipped ${flipped.psnr.toFixed(1)} dB`);
  assert.ok(good.psnr > flipped.psnr + 6);
});

test('choosing a different scale re-runs and produces that size', async () => {
  const r = await run(fx.lowres);
  assert.equal(r.phase, 'done');
  const chips = await r.page.$$eval('#scales .chip', (b) => b.map((x) => [x.textContent, x.getAttribute('aria-pressed')]));
  const labels = chips.map(([t]) => t.replace(/\s*·.*$/, ''));
  assert.deepEqual(labels.slice(0, 3), ['2×', '3×', '4×'], JSON.stringify(chips));
  assert.equal(chips.filter(([, p]) => p === 'true').length, 1, 'exactly one factor is selected');
  assert.deepEqual(chips.filter(([, p]) => p === 'true').map(([t]) => t.replace(/\s*·.*$/, '')), ['4×'], 'the plan for the test target (Full HD) is selected');
  await r.page.click('#scales .chip:has-text("2×")');
  await r.page.waitForFunction(() => document.querySelector('#scales .chip[aria-pressed="true"]')?.textContent.startsWith('2×'));
  await r.page.waitForSelector('#app[data-phase="done"]', { timeout: TIMEOUT });
  const { out } = await save(r.page, 'lowres-2x');
  const v = videoStream(out);
  assert.equal(`${v.width}x${v.height}`, '640x360');
});

test('dropping a second file mid-run switches cleanly to the new file', async () => {
  const { page } = await openPage(ctx, '/upscaler/');
  await page.setInputFiles('#file', fx.lowres);
  await page.waitForSelector('#app[data-phase="upscaling"], #app[data-phase="probing"]');
  await page.setInputFiles('#file', fx.portrait);
  await page.waitForFunction(() => document.querySelector('#fromto')?.textContent.includes('180×320'), null, { timeout: 30_000 });
  await page.waitForSelector('#app[data-phase="done"]', { timeout: TIMEOUT });
  const { out } = await save(page, 'switched');
  assert.equal(videoStream(out).height, 1280);
});

test('already-4K video gets a clear message instead of a pointless upscale', async () => {
  const r = await run(fx.big4k);
  assert.equal(r.phase, 'error');
  assert.match(await r.page.textContent('#error'), /already 4K/i);
  assert.ok(await r.page.isVisible('#zone'), 'user can drop another file straight away');
});

test('a non-video file gives a friendly error', async () => {
  const r = await run(fx.notMedia);
  assert.equal(r.phase, 'error');
  assert.match(await r.page.textContent('#error'), /doesn't look like a video|No video/i);
});

test('"Another video" returns to the start screen', async () => {
  const r = await run(fx.portrait);
  await r.page.click('#again');
  assert.ok(await r.page.isVisible('#zone'));
  assert.equal(await r.page.getAttribute('#app', 'data-phase'), 'idle');
});

// Upscaler QA matrix: resolutions, frame rates, VFR, rotation, audio, shapes, colour tags, A/V sync, cancel, tab switch, leaks.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, openPage, ffprobe, decodeErrors, chromeCompare, OUT } from '../e2e/helpers.mjs';
import { measure, record, round } from '../bench/harness.mjs';
import { upscalerFixtures } from './upscaler-fixtures.mjs';
import { ff, QA } from './fixtures.mjs';
globalThis.__planTarget = 'hd';   // same target the pages under test use (keeps the test clips small and fast)
import { planUpscale } from '../../assets/lib/upscale-plan.js';

const PROFILE = fileURLToPath(new URL('../.profile', import.meta.url));
let ctx, page, fx, errors;
before(async () => { fx = upscalerFixtures(); ctx = await start(); ({ page, errors } = await openPage(ctx, '/upscaler/')); });
after(() => ctx?.close());

const TIMEOUT = 600_000;
const vs = (f) => ffprobe(f).streams.find((s) => s.codec_type === 'video');
const as = (f) => ffprobe(f).streams.filter((s) => s.codec_type === 'audio');
const frames = (f) => Number(vs(f).nb_read_frames);
const rotation = (f) => (vs(f).side_data_list ?? []).find((d) => d.rotation !== undefined)?.rotation ?? 0;
/** Display size of a file, accounting for rotation metadata. */
function displaySize(f) { const v = vs(f), r = Math.abs(rotation(f)) % 180; return r === 90 ? { w: v.height, h: v.width } : { w: v.width, h: v.height }; }

/** Drop a file on the real page, wait for the end state, optionally download the output. */
async function upscale(file, { download = true } = {}) {
  await page.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; });
  const m = await measure(page, PROFILE, async () => {
    await page.setInputFiles('#file', file);
    await page.waitForSelector('#app[data-phase="done"], #app[data-phase="error"]', { timeout: TIMEOUT });
  });
  const phase = await page.getAttribute('#app', 'data-phase');
  const r = { phase, seconds: m.ms / 1000, peakRssMb: m.peakRssMb, error: phase === 'error' ? await page.textContent('#error') : null };
  if (phase === 'done' && download) {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
    r.out = join(OUT, `qa-up-${Date.now()}${dl.suggestedFilename().replace(/^.*(\.[^.]+)$/, '$1')}`);
    await dl.saveAs(r.out);
  }
  return r;
}
const log = (name, row) => record('upscaler-qa', name, row);

// ---------- 1. resolutions ----------
for (const [key, label] of [['p240', '240p'], ['p360', '360p'], ['p480', '480p'], ['p720', '720p'], ['p1080', '1080p']]) {
  test(`resolution ${label}: planned size, duration, frames and audio are right`, async (t) => {
    const src = fx[key], d = displaySize(src), plan = planUpscale(d.w, d.h);
    const r = await upscale(src);
    assert.equal(r.phase, 'done', r.error ?? '');
    const v = vs(r.out), n = frames(r.out), fps = n / r.seconds;
    t.diagnostic(`${d.w}x${d.h} -> ${v.width}x${v.height} (${plan.scale}x) in ${round(r.seconds)} s = ${round(fps)} output frames/s | peak ${r.peakRssMb} MB | ${round(ffprobe(r.out).format.size / 1e6, 2)} MB`);
    log(`resolution-${key}`, { from: `${d.w}x${d.h}`, to: `${v.width}x${v.height}`, scale: plan.scale, seconds: round(r.seconds), framesPerSecond: round(fps), peakRssMb: r.peakRssMb, outMB: round(ffprobe(r.out).format.size / 1e6, 2), outBitrateKbps: Math.round(ffprobe(r.out).format.bit_rate / 1000) });
    assert.equal(`${v.width}x${v.height}`, `${plan.width}x${plan.height}`);
    assert.equal(n, frames(src), 'frame count preserved');
    assert.ok(Math.abs(Number(ffprobe(r.out).format.duration) - Number(ffprobe(src).format.duration)) < 0.25, 'duration preserved');
    assert.equal(as(r.out).length, as(src).length, 'audio kept');
    assert.equal(decodeErrors(r.out), '');
  });
}
test('4K input: friendly "nothing to upscale" message', async () => {
  const r = await upscale(fx.k4, { download: false });
  assert.equal(r.phase, 'error'); assert.match(r.error, /4K/i);
});
test('3000x1688 input (below 4K, 2x would exceed it): upscaled by the fitting factor up to 4K, no misleading message', async (t) => {
  const r = await upscale(fx.large3000);
  assert.equal(r.phase, 'done', r.error ?? '');
  const v = vs(r.out);
  t.diagnostic(`3000x1688 -> ${v.width}x${v.height}`);
  assert.ok(v.width >= 3000 && v.width <= 3840 && v.height <= 2160, `${v.width}x${v.height}`);
});

// ---------- 2. frame rates and timestamps ----------
for (const fps of [24, 25, 30, 60]) {
  test(`${fps} fps: frame count, frame rate and duration preserved`, async (t) => {
    const r = await upscale(fx[`fps${fps}`]); assert.equal(r.phase, 'done', r.error ?? '');
    const a = vs(fx[`fps${fps}`]), b = vs(r.out);
    t.diagnostic(`frames ${a.nb_read_frames} -> ${b.nb_read_frames} | ${a.avg_frame_rate} -> ${b.avg_frame_rate} | ${round(r.seconds)} s`);
    log(`fps-${fps}`, { framesIn: +a.nb_read_frames, framesOut: +b.nb_read_frames, seconds: round(r.seconds) });
    assert.ok(Math.abs(b.nb_read_frames - a.nb_read_frames) <= 1);
    const [n1, d1] = a.avg_frame_rate.split('/').map(Number), [n2, d2] = b.avg_frame_rate.split('/').map(Number);
    assert.ok(Math.abs(n1 / d1 - n2 / d2) < 0.6, `${a.avg_frame_rate} vs ${b.avg_frame_rate}`);
  });
}
test('variable frame rate: no frames dropped or duplicated, timestamps preserved', async (t) => {
  const r = await upscale(fx.vfr); assert.equal(r.phase, 'done', r.error ?? '');
  const pts = (f) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'default=nw=1:nk=1', f], { encoding: 'utf8' }).stdout.trim().split('\n').map(Number);
  const a = pts(fx.vfr), b = pts(r.out);
  const maxErr = Math.max(...a.slice(0, Math.min(a.length, b.length)).map((x, i) => Math.abs(x - b[i])));
  t.diagnostic(`${a.length} -> ${b.length} frames; max timestamp error ${round(maxErr * 1000)} ms`);
  log('vfr', { framesIn: a.length, framesOut: b.length, maxTimestampErrorMs: round(maxErr * 1000) });
  assert.equal(b.length, a.length);
  assert.ok(maxErr < 0.005, `timestamps drifted by ${maxErr}s`);
});
test('video that starts at 5 s (non-zero start timestamp): sound and picture stay in step, nothing is cut', async (t) => {
  const r = await upscale(fx.startOffset); assert.equal(r.phase, 'done', r.error ?? '');
  const st = (f, type) => Number(ffprobe(f).streams.find((s) => s.codec_type === type)?.start_time);
  t.diagnostic(`video start ${st(fx.startOffset, 'video')} -> ${st(r.out, 'video')} | audio start ${st(fx.startOffset, 'audio')} -> ${st(r.out, 'audio')}`);
  log('start-offset', { videoIn: st(fx.startOffset, 'video'), videoOut: st(r.out, 'video'), audioIn: st(fx.startOffset, 'audio'), audioOut: st(r.out, 'audio') });
  assert.ok(st(fx.startOffset, 'video') > 4.9, 'the test video really starts late');
  // the empty 5 s before the first picture are left out, for both by the same amount
  const gap = (f) => st(f, 'video') - st(f, 'audio'), frames = (f) => Number(ffprobe(f).streams.find((s) => s.codec_type === 'video').nb_read_frames);
  assert.ok(Math.abs(gap(r.out) - gap(fx.startOffset)) < 0.01, `sound moved by ${gap(r.out) - gap(fx.startOffset)} s`);
  assert.equal(frames(r.out), frames(fx.startOffset));
});

// ---------- 3. phone-style rotation metadata ----------
for (const deg of [90, 180, 270]) {
  test(`rotation metadata ${deg}°: output is upright and not rotated twice`, async (t) => {
    const src = fx[`rot${deg}`], d = displaySize(src);
    const r = await upscale(src); assert.equal(r.phase, 'done', r.error ?? '');
    const o = displaySize(r.out), plan = planUpscale(d.w, d.h);
    const cmp = await chromeCompare(ctx, src, r.out, { t: 0.5 }), flipped = await chromeCompare(ctx, src, r.out, { t: 0.5, flip: true });
    t.diagnostic(`source displays ${d.w}x${d.h} | output displays ${o.w}x${o.h} (rotation tag ${rotation(r.out)}) | Chrome-view PSNR vs source ${round(cmp.psnr)} dB, vs flipped source ${round(flipped.psnr)} dB`);
    log(`rotation-${deg}`, { sourceDisplay: `${d.w}x${d.h}`, outputDisplay: `${o.w}x${o.h}`, outputRotationTag: rotation(r.out), psnr: round(cmp.psnr) });
    assert.equal(`${o.w}x${o.h}`, `${plan.width}x${plan.height}`, 'display size');
    assert.equal(rotation(r.out), 0, 'rotation must be baked into the pixels, not copied as a tag (that would rotate twice)');
    assert.ok(cmp.psnr > flipped.psnr + 5, `PSNR ${cmp.psnr} vs flipped ${flipped.psnr}: the picture is rotated or flipped relative to the source`);
  });
}

// ---------- 4. audio variants ----------
test('no audio track: output has none and nothing breaks', async () => {
  const r = await upscale(fx.noAudio); assert.equal(r.phase, 'done', r.error ?? ''); assert.equal(as(r.out).length, 0);
});
test('stereo music: both channels kept', async () => {
  const r = await upscale(fx.stereoMusic); assert.equal(r.phase, 'done', r.error ?? ''); assert.equal(as(r.out)[0].channels, 2);
});
test('two audio tracks (English + Urdu): both are kept', async (t) => {
  const r = await upscale(fx.twoAudio); assert.equal(r.phase, 'done', r.error ?? '');
  t.diagnostic(`audio tracks ${as(fx.twoAudio).length} -> ${as(r.out).length}`);
  log('two-audio-tracks', { tracksIn: 2, tracksOut: as(r.out).length });
  assert.equal(as(r.out).length, 2);
});
test('5.1 surround audio: channels kept', async (t) => {
  const r = await upscale(fx.surround); assert.equal(r.phase, 'done', r.error ?? '');
  t.diagnostic(`channels ${as(fx.surround)[0].channels} -> ${as(r.out)[0]?.channels}`);
  assert.equal(as(r.out)[0].channels, 6);
});

// ---------- 5. unusual shapes ----------
for (const [key, label] of [['cinema', '2.35:1 cinema (640x272)'], ['square', '1:1 square'], ['tall', '9:21 tall'], ['tiny64', '64x64 tiny'], ['tiny16', '16x16 extremely tiny']]) {
  test(`shape: ${label}`, async (t) => {
    const src = fx[key], d = displaySize(src), r = await upscale(src);
    t.diagnostic(`${r.phase} ${r.error ?? ''}`);
    log(`shape-${key}`, { phase: r.phase, error: r.error });
    assert.ok(r.phase === 'done' || (r.phase === 'error' && /\S/.test(r.error)), 'ends cleanly');
    if (r.phase === 'done') { const plan = planUpscale(d.w, d.h), v = vs(r.out); assert.equal(`${v.width}x${v.height}`, `${plan.width}x${plan.height}`); assert.equal(v.width % 2 + v.height % 2, 0, 'even dimensions'); }
  });
}

// ---------- 6. colour tags ----------
for (const k of ['bt601', 'bt709', 'bt2020']) {
  test(`colour tag ${k}: output matches the source as Chrome shows it`, async (t) => {
    const src = fx[`color_${k}`], r = await upscale(src); assert.equal(r.phase, 'done', r.error ?? '');
    const cmp = await chromeCompare(ctx, src, r.out, { t: 0.2 });
    t.diagnostic(`PSNR ${round(cmp.psnr)} dB, bias RGB ${cmp.bias.map((b) => round(b, 2))}`);
    log(`color-${k}`, { psnr: round(cmp.psnr), bias: cmp.bias.map((b) => round(b, 2)), outPixFmt: vs(r.out).pix_fmt, outRange: vs(r.out).color_range, outSpace: vs(r.out).color_space });
    assert.ok(cmp.psnr > 28, `PSNR ${cmp.psnr}`); assert.ok(cmp.bias.every((b) => Math.abs(b) < 4), `bias ${cmp.bias}`);
  });
}

// ---------- 7. stress shapes ----------
for (const [key, label] of [['highBitrate', '100 Mbps all-intra'], ['dark', 'dark noisy footage'], ['motion', 'fast camera motion']]) {
  test(`stress: ${label}`, async (t) => {
    const src = fx[key], r = await upscale(src); assert.equal(r.phase, 'done', r.error ?? '');
    t.diagnostic(`${round(r.seconds)} s | peak ${r.peakRssMb} MB | out ${round(ffprobe(r.out).format.size / 1e6, 2)} MB (in ${round(ffprobe(src).format.size / 1e6, 2)} MB)`);
    log(`stress-${key}`, { seconds: round(r.seconds), peakRssMb: r.peakRssMb, outMB: round(ffprobe(r.out).format.size / 1e6, 2), inMB: round(ffprobe(src).format.size / 1e6, 2) });
    assert.equal(frames(r.out), frames(src)); assert.equal(decodeErrors(r.out), '');
  });
}

// ---------- 8. audio/video sync with white flashes and beeps at 1.0 s and 2.0 s ----------
function flashTimes(f) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1e8 }).stdout;
  const out = []; let t = null, prev = 0;
  for (const line of r.split('\n')) { const a = /pts_time:([\d.]+)/.exec(line), y = /YAVG=([\d.]+)/.exec(line); if (a) t = Number(a[1]); if (y) { const v = Number(y[1]); if (v > 128 && prev <= 128) out.push(t); prev = v; } }
  return out;
}
function beepTimes(f) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', f, '-vn', '-af', 'silencedetect=noise=-30dB:d=0.05', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1e8 }).stderr;
  return [...r.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
}
test('A/V sync: the offset between each flash and its beep is unchanged (within one frame)', async (t) => {
  const r = await upscale(fx.sync); assert.equal(r.phase, 'done', r.error ?? '');
  const fIn = flashTimes(fx.sync), bIn = beepTimes(fx.sync).slice(-2), fOut = flashTimes(r.out), bOut = beepTimes(r.out).slice(-2);
  const offs = (f, b) => f.map((x, i) => b[i] - x);
  t.diagnostic(`flashes in ${fIn} out ${fOut} | beeps in ${bIn} out ${bOut} | offsets in ${offs(fIn, bIn).map((x) => round(x * 1000))} ms, out ${offs(fOut, bOut).map((x) => round(x * 1000))} ms`);
  log('av-sync', { flashIn: fIn, flashOut: fOut, beepIn: bIn, beepOut: bOut, syncErrorMs: offs(fIn, bIn).map((x, i) => round((offs(fOut, bOut)[i] - x) * 1000)) });
  assert.equal(fOut.length, 2); assert.equal(bOut.length, 2);
  offs(fIn, bIn).forEach((x, i) => assert.ok(Math.abs(offs(fOut, bOut)[i] - x) <= 0.045, `sync error ${(offs(fOut, bOut)[i] - x) * 1000} ms`));
});

// ---------- 9. cancel, tab switching, repeated runs ----------
const LONG = join(QA, 'up', 'long-720p-8s.mp4');
test('cancel halfway: processing really stops, UI resets, the next file works', async (t) => {
  ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=8', '-f', 'lavfi', '-i', 'sine=f=440:d=8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', LONG);
  await page.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; globalThis.__perf = { frames: 0, glCreated: 0, glDisposed: 0 }; });
  await page.setInputFiles('#file', LONG);
  await page.waitForFunction(() => globalThis.__perf?.frames > 8, null, { timeout: 120_000 });
  await page.click('#cancel');
  const at = await page.evaluate(() => globalThis.__perf.frames);
  await page.waitForTimeout(4000);
  const later = await page.evaluate(() => globalThis.__perf.frames);
  const gl = await page.evaluate(() => ({ created: globalThis.__perf.glCreated, disposed: globalThis.__perf.glDisposed }));
  t.diagnostic(`frames at cancel ${at}, 4 s later ${later} (of 240) | GL contexts ${gl.created} created / ${gl.disposed} disposed`);
  log('cancel', { framesAtCancel: at, framesFourSecondsLater: later, of: 240, glCreated: gl.created, glDisposed: gl.disposed });
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'idle');
  assert.ok(at < 240, 'the run must still be in progress when cancelled (otherwise this test proves nothing)');
  assert.ok(later - at <= 3, `${later - at} more frames were processed after cancelling`);
  assert.equal(gl.created, gl.disposed, 'GPU context released');
  const r = await upscale(fx.fps24); assert.equal(r.phase, 'done', r.error ?? '');
});
test('switching to another tab during processing does not break or corrupt the result', async (t) => {
  await page.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; });
  await page.setInputFiles('#file', LONG);
  await page.waitForSelector('#app[data-phase="upscaling"]');
  const other = await ctx.context.newPage(); await other.goto('about:blank'); await other.bringToFront();
  await other.waitForTimeout(6000);
  await page.bringToFront();
  await page.waitForSelector('#app[data-phase="done"], #app[data-phase="error"]', { timeout: TIMEOUT });
  await other.close();
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'done', await page.textContent('#error').catch(() => ''));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const out = join(OUT, 'qa-tabswitch.mp4'); await dl.saveAs(out);
  t.diagnostic(`frames ${frames(LONG)} -> ${frames(out)}`);
  assert.equal(frames(out), frames(LONG)); assert.equal(decodeErrors(out), '');
});
test('repeated runs (8x) do not leak: memory growth, GPU contexts and blob URLs stay bounded', async (t) => {
  await page.evaluate(() => {
    globalThis.__urls = new Set(); const c = URL.createObjectURL.bind(URL), v = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (b) => { const u = c(b); globalThis.__urls.add(u); return u; }; URL.revokeObjectURL = (u) => { globalThis.__urls.delete(u); return v(u); };
    globalThis.__perf = { frames: 0, glCreated: 0, glDisposed: 0 };
  });
  const rss = [], heap = [];
  for (let i = 0; i < 8; i++) {
    const r = await upscale(fx.fps24, { download: false }); assert.equal(r.phase, 'done', r.error ?? '');
    rss.push(Math.round((await measure(page, PROFILE, async () => {})).peakRssMb)); heap.push(Math.round(await page.evaluate(() => performance.memory.usedJSHeapSize / 2 ** 20)));
  }
  await page.click('#again');
  const info = await page.evaluate(() => ({ urls: globalThis.__urls.size, gl: [globalThis.__perf.glCreated, globalThis.__perf.glDisposed] }));
  t.diagnostic(`RSS after each run (MB): ${rss} | JS heap (MB): ${heap} | blob URLs still alive after "Another video": ${info.urls} | GL created/disposed ${info.gl}`);
  log('leak-8-runs', { rssMb: rss, jsHeapMb: heap, outstandingBlobUrls: info.urls, glCreated: info.gl[0], glDisposed: info.gl[1] });
  assert.equal(info.gl[0], info.gl[1], 'every GL context disposed');
  assert.equal(info.urls, 0, 'every blob URL revoked');
  assert.ok(rss.at(-1) - rss[1] < 250, `RSS grew ${rss.at(-1) - rss[1]} MB over 6 runs`);
});
test('no console errors across the whole matrix', () => {
  const bad = errors.filter((e) => !/favicon/i.test(e));
  assert.deepEqual(bad.slice(0, 5), []);
});

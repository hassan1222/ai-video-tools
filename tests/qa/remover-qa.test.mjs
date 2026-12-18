// Remover QA: EXIF rotation, existing transparency, unsupported/tiny/panorama/huge images, viewport mapping, random-operation fuzz.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, openPage, ffprobe, OUT } from '../e2e/helpers.mjs';
import { measure, record, round } from '../bench/harness.mjs';
import { buildScenes, W, H } from './remover-scenes.mjs';
import { ff, FX, QA } from './fixtures.mjs';

const PROFILE = fileURLToPath(new URL('../.profile', import.meta.url));
let ctx, scenes;
before(async () => { scenes = await buildScenes(); ctx = await start(); });
after(() => ctx?.close());
afterEach(async () => { for (const p of ctx.context.pages()) await p.close().catch(() => {}); });
const RM = join(QA, 'rm');
const log = (name, row) => record('remover-qa', name, row);
const scene = (n) => scenes.find((s) => s.name === n);

async function open(file) {
  const { page, errors } = await openPage(ctx, '/remover/');
  let crashed = false; page.on('crash', () => { crashed = true; });
  const m = await measure(page, PROFILE, async () => { await page.setInputFiles('#file', file); await page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]', { timeout: 600_000 }); });
  // The page removes the background by itself first; these tests measure clicks from a blank slate.
  if (await page.getAttribute('#app', 'data-phase').catch(() => '') === 'ready' && await page.isVisible('#fix-toggle').catch(() => false)) { await page.click('#fix-toggle'); await page.click('#clear'); }
  return { page, errors, seconds: m.ms / 1000, peakRssMb: m.peakRssMb, crashed: () => crashed, phase: await page.getAttribute('#app', 'data-phase').catch(() => 'crashed') };
}
async function clickFrac(page, fx, fy) { const b = await page.locator('#view').boundingBox(); await page.mouse.click(b.x + fx * b.width, b.y + fy * b.height); await page.waitForSelector('#app[data-phase="ready"]'); }
async function savePng(page, name) { const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const out = join(OUT, name); await dl.saveAs(out); return out; }
function decode(file) { const v = ffprobe(file).streams[0]; const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 2e9 }); return { w: v.width, h: v.height, pix_fmt: v.pix_fmt, data: r.stdout }; }
const a = (img, x, y) => img.data[(Math.round(y) * img.w + Math.round(x)) * 4 + 3];

// ---------- EXIF orientation ----------
function withExifOrientation(jpeg, orientation) {
  const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const len = Buffer.alloc(2); len.writeUInt16BE(body.length + 2);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), len, body, jpeg.subarray(2)]);
}
test('EXIF orientation 6 (phone photo): shown upright, clicks land on the right object, export is upright and portrait', async (t) => {
  const base = join(RM, '_cats-q2.jpg'), f = join(RM, 'cats-exif6.jpg');
  ff('-i', join(FX, 'cats.jpg'), '-q:v', '2', base); writeFileSync(f, withExifOrientation(readFileSync(base), 6));
  const r = await open(f);
  assert.equal(r.phase, 'ready');
  const dims = await r.page.evaluate(() => ({ w: document.querySelector('#view').width, h: document.querySelector('#view').height }));
  t.diagnostic(`canvas ${dims.w}x${dims.h} (stored 640x480; orientation 6 should display 480x640)`);
  assert.deepEqual([dims.w, dims.h], [480, 640]);
  // Orientation 6 = rotate 90° clockwise: stored point (x, y) appears at (H-1-y, x) = (479-y, x). Left cat body was at (120, 230).
  await clickFrac(r.page, (479 - 230) / 480, 120 / 640);
  const img = decode(await savePng(r.page, 'qa-exif6.png'));
  log('exif-orientation-6', { exportSize: `${img.w}x${img.h}`, alphaAtLeftCat: a(img, 479 - 230, 120) });
  assert.deepEqual([img.w, img.h], [480, 640], 'export is portrait');
  assert.equal(a(img, 479 - 230, 120), 255, 'the cat under the click is kept');
  assert.equal(a(img, 479 - 150, 450), 0, 'the right cat (stored at ~(450,150)) is not');
});

// ---------- existing transparency ----------
test('PNG that already has transparent areas: those areas stay transparent in the cut-out', async (t) => {
  const f = join(RM, 'sprite-alpha.png');
  ff('-f', 'lavfi', '-i', 'color=c=black@0.0:s=400x300,format=rgba', '-vf', "format=rgba,geq=r='230':g='60':b='60':a='if(lt(hypot(X-200,Y-150),90),255,0)'", '-frames:v', '1', f);
  const r = await open(f); assert.equal(r.phase, 'ready', await r.page.textContent('#error').catch(() => ''));
  await clickFrac(r.page, 0.1, 0.1);                       // click the transparent background
  const out = decode(await savePng(r.page, 'qa-alpha-bg.png'));
  t.diagnostic(`alpha at the transparent corner after selecting it: ${a(out, 20, 20)} (must be 0: nothing was there)`);
  log('existing-alpha', { alphaInTransparentRegion: a(out, 20, 20), alphaInsideSprite: a(out, 200, 150) });
  assert.equal(a(out, 20, 20), 0, 'transparent pixels must not become opaque');
});

// ---------- inputs the page may not handle ----------
test('SVG and other unsupported image types fail with a friendly message, not a crash', async () => {
  const f = join(RM, 'vector.svg'); writeFileSync(f, '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="40" fill="red"/></svg>');
  const r = await open(f);
  assert.ok(r.phase === 'ready' || (r.phase === 'error' && /\S/.test(await r.page.textContent('#error'))));
  assert.equal(r.crashed(), false);
});
for (const [name, w, h] of [['1x1', 1, 1], ['2x2', 2, 2], ['8x8', 8, 8], ['panorama 4000x100', 4000, 100], ['tall 100x4000', 100, 4000]]) {
  test(`unusual size ${name}: ends cleanly`, async (t) => {
    const f = join(RM, `size-${w}x${h}.png`); if (!existsSync(f)) (w < 4 || h < 4 ? ff('-f', 'lavfi', '-i', 'color=c=0xcc3030:s=16x16:d=1', '-vf', `scale=${w}:${h}`, '-frames:v', '1', f) : ff('-f', 'lavfi', '-i', `testsrc2=s=${w}x${h}:d=1`, '-frames:v', '1', f));
    const r = await open(f); const err = r.phase === 'error' ? await r.page.textContent('#error') : null;
    t.diagnostic(`${r.phase} ${err ?? ''} (${round(r.seconds)} s)`);
    log(`size-${name}`, { phase: r.phase, error: err, seconds: round(r.seconds) });
    assert.equal(r.crashed(), false);
    assert.ok(r.phase === 'ready' || /\S/.test(err ?? ''), 'either works or explains');
    if (r.phase === 'ready' && w >= 100 && h >= 100) { await clickFrac(r.page, 0.5, 0.5); const o = decode(await savePng(r.page, `qa-size-${name.replace(/\W+/g, '_')}.png`)); assert.deepEqual([o.w, o.h], [w, h]); }
  });
}
for (const [name, w, h] of [['8K (33 MP)', 7680, 4320], ['108 MP', 12000, 9000]]) {
  test(`huge photo ${name}: works or says so clearly; the tab never crashes`, async (t) => {
    const f = join(RM, `huge-${w}x${h}.png`); if (!existsSync(f)) ff('-i', scene('two').file, '-vf', `scale=${w}:${h}:flags=bilinear`, '-frames:v', '1', '-compression_level', '1', f);
    const r = await open(f); const err = r.phase === 'error' ? await r.page.textContent('#error') : null;
    let exportInfo = null;
    if (r.phase === 'ready') {
      const t0 = Date.now(); await clickFrac(r.page, 170 / W, 330 / H);
      const m = await measure(r.page, PROFILE, async () => savePng(r.page, `qa-huge-${w}.png`));
      const o = decode(m.value); exportInfo = { size: `${o.w}x${o.h}`, exportSeconds: round(m.ms / 1000), peakRssMb: m.peakRssMb, alphaAtObject: a(o, (170 / W) * o.w, (330 / H) * o.h) };
    }
    t.diagnostic(`${r.phase} ${err ?? ''} | open ${round(r.seconds)} s, peak ${r.peakRssMb} MB | ${JSON.stringify(exportInfo)}`);
    log(`huge-${name}`, { phase: r.phase, error: err, openSeconds: round(r.seconds), peakRssMb: r.peakRssMb, export: exportInfo });
    assert.equal(r.crashed(), false, 'the browser tab crashed');
    assert.ok(r.phase === 'ready' || /\S/.test(err ?? ''), 'must explain when it cannot handle a photo');
    if (exportInfo) { assert.equal(exportInfo.size, `${w}x${h}`); assert.equal(exportInfo.alphaAtObject, 255); }
  });
}

// ---------- coordinate mapping across viewports and pixel densities ----------
for (const [vw, vh, dpr] of [[1280, 720, 1], [390, 780, 3], [1920, 1080, 1.5], [800, 1100, 2]]) {
  test(`click mapping is correct at ${vw}x${vh} @${dpr}x`, async () => {
    const { page } = await openPage(ctx, '/remover/');
    const cdp = await ctx.context.newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: vw, height: vh, deviceScaleFactor: dpr, mobile: false });
    await page.setInputFiles('#file', scene('two').file); await page.waitForSelector('#app[data-phase="ready"]', { timeout: 300_000 });
    await page.click('#fix-toggle'); await page.click('#clear');
    const left = scene('two').objects[0].click;
    await clickFrac(page, left[0] / W, left[1] / H);
    const o = decode(await savePng(page, `qa-map-${vw}.png`));
    assert.equal(a(o, left[0], left[1]), 255, 'object under the click kept');
    const right = scene('two').objects[1].click;
    assert.equal(a(o, right[0], right[1]), 0, 'the other object removed');
  });
}

// ---------- seeded random-operation fuzz ----------
test('fuzz: 80 random clicks / undo / clear / mode switches / Ctrl+Z keep the UI consistent and exports valid', async (t) => {
  const { page, errors } = await openPage(ctx, '/remover/');
  await page.setInputFiles('#file', scene('two').file); await page.waitForSelector('#app[data-phase="ready"]', { timeout: 300_000 });
  await page.click('#fix-toggle'); await page.click('#clear');
  let seed = 20260101; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const count = async () => Number(/(\d+) object/.exec(await page.textContent('#summary'))?.[1] ?? 0);
  const log2 = []; let exports = 0, erasing = false;
  for (let i = 0; i < 80; i++) {
    const before = await count(), r = rnd(); let op;
    if (r < 0.45) { op = 'click'; const p = rnd() < 0.6 ? scene('two').objects[Math.floor(rnd() * 2)].click.map((v, k) => v + (rnd() - 0.5) * (k ? 120 : 60)) : [rnd() * W, rnd() * H]; await clickFrac(page, Math.min(1, Math.max(0, p[0] / W)), Math.min(1, Math.max(0, p[1] / H))); const c = await count(); assert.ok(erasing ? (c === before || c === before - 1) : (c === before || c === before + 1), `click: ${before} -> ${c}`); }
    else if (r < 0.6) { op = 'undo'; if (await page.isVisible('#undo')) { await page.click('#undo'); assert.equal(await count(), Math.max(0, before - 1)); } }
    else if (r < 0.68) { op = 'ctrl+z'; await page.keyboard.press('ControlOrMeta+z'); assert.equal(await count(), Math.max(0, before - 1)); }
    else if (r < 0.74) { op = 'clear'; if (await page.isVisible('#clear')) { await page.click('#clear'); assert.equal(await count(), 0); } }
    else if (r < 0.9) { op = 'switch-mode'; erasing = !erasing; await page.click(erasing ? '#mode-erase' : '#mode-add'); assert.equal(await count(), before); }
    else { op = 'close-open'; await page.click('#fix-done'); assert.ok(await page.isVisible('#knob') || before === 0); await page.click('#fix-toggle'); erasing = false; assert.equal(await count(), before); }
    const c = await count(); log2.push(`${op}:${c}`);
    assert.equal(await page.isDisabled('#save'), c === 0, `save button vs ${c} objects after ${op}`);
    assert.ok(await page.isVisible('#tools'), 'the edge tools stay open (you can always paint back)');
    if (i % 10 === 9 && c > 0) { const o = decode(await savePng(page, 'qa-fuzz.png')); exports++; let kept = 0; for (let k = 3; k < o.data.length; k += 4) if (o.data[k] > 127) kept++; assert.ok(kept > 100, `export after ${op} has ${kept} kept pixels with ${c} objects`); assert.deepEqual([o.w, o.h], [W, H]); }
  }
  t.diagnostic(`80 operations, ${exports} exports checked. Last 12: ${log2.slice(-12).join(' ')}`);
  log('fuzz-80-ops', { operations: 80, exportsChecked: exports, consoleErrors: errors.filter((e) => !/\[W:onnxruntime|favicon/i.test(e)).length });
  assert.deepEqual(errors.filter((e) => !/\[W:onnxruntime|favicon/i.test(e)), []);
});

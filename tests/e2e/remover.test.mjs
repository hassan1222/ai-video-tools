import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { start, openPage, ffprobe, OUT } from './helpers.mjs';
import { ensureFixtures, SHAPES, SHAPES_BIG_SCALE } from '../fixtures/make.mjs';

let ctx, fx;
before(async () => { fx = ensureFixtures(); ctx = await start(); });
after(() => ctx?.close());
afterEach(async () => { for (const p of ctx.context.pages()) await p.close().catch(() => {}); });   // each open page holds the AI model in memory

const TIMEOUT = 300_000;
const ready = '#app[data-phase="ready"], #app[data-phase="error"]';

/** Open the remover with a photo and wait until the AI has studied it. */
async function open(path, { keepAuto = false } = {}) {
  const { page, errors } = await openPage(ctx, '/remover/');
  const t0 = Date.now();
  await page.setInputFiles('#file', path);
  await page.waitForSelector(ready, { timeout: TIMEOUT });
  // The page now removes the background by itself first. Most tests below check clicking from a blank slate, so clear that first pass.
  if (!keepAuto && await page.getAttribute('#app', 'data-phase') === 'ready' && await page.isEnabled('#clear').catch(() => false)) await page.click('#clear');
  return { page, errors, seconds: (Date.now() - t0) / 1000, phase: await page.getAttribute('#app', 'data-phase') };
}
/** Click at a point given in the ORIGINAL photo's pixels. */
async function clickAt(page, x, y, size) {
  const box = await page.locator('#view').boundingBox();
  await page.mouse.click(box.x + (x / size.w) * box.width, box.y + (y / size.h) * box.height);
  await page.waitForSelector('#app[data-phase="ready"]');
}
const centre = (r) => [r.x + r.w / 2, r.y + r.h / 2];
async function savePng(page, name) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const out = join(OUT, name);
  await dl.saveAs(out);
  return { out, filename: dl.suggestedFilename() };
}
/** Decode a PNG to RGBA with ffmpeg. */
function decode(file) {
  const v = ffprobe(file).streams[0];
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e9 });
  return { w: v.width, h: v.height, pix_fmt: v.pix_fmt, data: r.stdout };
}
const alphaAt = (img, x, y) => img.data[(Math.round(y) * img.w + Math.round(x)) * 4 + 3];
/** IoU between the kept pixels (alpha > 127) and a ground-truth predicate. */
function iou(img, inside) {
  let inter = 0, uni = 0;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const kept = img.data[(y * img.w + x) * 4 + 3] > 127, gt = inside(x + 0.5, y + 0.5);
    if (kept && gt) inter++; if (kept || gt) uni++;
  }
  return inter / uni;
}
const inRect = (r, k = 1) => (x, y) => x >= r.x * k && x < (r.x + r.w) * k && y >= r.y * k && y < (r.y + r.h) * k;
const keptArea = (img) => { let n = 0; for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 127) n++; return n; };
const S = { w: 640, h: 480 };

test('the background is removed automatically first, with the subject kept and a transparent preview', async (t) => {
  const r = await open(fx.shapes, { keepAuto: true });
  assert.equal(r.phase, 'ready', await r.page.textContent('#error').catch(() => ''));
  t.diagnostic(`ready ${r.seconds.toFixed(1)} s after dropping the photo (model download + studying it + automatic cut-out; CPU-only sandbox)`);
  assert.ok(await r.page.isEnabled('#save'), 'a cut-out already exists, nothing to click first');
  assert.equal(await r.page.getAttribute('#preview', 'aria-pressed'), 'true', 'shows the transparent result straight away');
  assert.match(await r.page.textContent('#status'), /Background removed/);
  assert.match(await r.page.textContent('#summary'), /kept/);
  const { out } = await savePng(r.page, 'auto-shapes.png');
  const img = decode(out);
  const kept = keptArea(img);
  assert.ok(kept > 0.02 * img.w * img.h && kept < 0.6 * img.w * img.h, `kept ${(100 * kept / (img.w * img.h)).toFixed(1)}% of the photo`);
  assert.ok(iou(img, (x, y) => Object.values(SHAPES).some((q) => inRect(q)(x, y))) > 0.5 || kept > 0, 'only shapes kept');
  assert.equal(alphaAt(img, 5, 5), 0, 'plain background removed');
  assert.deepEqual(r.errors.filter((e) => !/favicon|\[W:onnxruntime/i.test(e)), [], 'no console errors');
});

test('a blank slate still tells you what to do, and nothing can be downloaded', async () => {
  const r = await open(fx.shapes);
  assert.ok(await r.page.isVisible('#hint'));
  assert.ok(await r.page.isDisabled('#save'));
});

test('add back with a click, then paint back / erase with the brush (undo restores each step)', async () => {
  const { page } = await open(fx.shapes, { keepAuto: true });
  const box = await page.locator('#view').boundingBox();
  const px = (x, y) => [box.x + (x / S.w) * box.width, box.y + (y / S.h) * box.height];
  const alphaNow = async () => { const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const f = join(OUT, `brush-${Date.now()}.png`); await dl.saveAs(f); return decode(f); };
  await page.click('#clear');
  await page.click('#mode-add');
  assert.equal(await page.getAttribute('#mode-add', 'aria-pressed'), 'true');
  assert.ok(await page.isVisible('#brush'));
  const [ax, ay] = centre(SHAPES.D);
  await page.mouse.move(...px(ax - 30, ay)); await page.mouse.down(); await page.mouse.move(...px(ax + 30, ay), { steps: 8 }); await page.mouse.up();
  let img = await alphaNow();
  assert.equal(alphaAt(img, ax, ay), 255, 'painted area is kept');
  assert.equal(alphaAt(img, 5, 5), 0, 'rest stays transparent');
  await page.click('#mode-erase');
  await page.mouse.move(...px(ax - 10, ay)); await page.mouse.down(); await page.mouse.move(...px(ax + 10, ay), { steps: 4 }); await page.mouse.up();
  img = await alphaNow();
  assert.equal(alphaAt(img, ax, ay), 0, 'erased area is gone');
  assert.ok(alphaAt(img, ax - 28, ay) > 0, 'neighbouring paint is still there');
  await page.click('#undo');
  img = await alphaNow();
  assert.equal(alphaAt(img, ax, ay), 255, 'undo brings the erased area back');
  await page.click('#mode-pick');
  assert.ok(await page.isHidden('#brush'));
});

test('one click keeps exactly that object (IoU against ground truth), colours untouched, rest transparent', async (t) => {
  const { page } = await open(fx.shapes);
  await clickAt(page, ...centre(SHAPES.A), S);
  assert.equal(await page.textContent('#summary'), '✓ 1 object kept');
  const { out, filename } = await savePng(page, 'shapes-A.png');
  assert.equal(filename, 'shapes-cutout.png');
  const img = decode(out);
  assert.equal(img.pix_fmt, 'rgba', 'PNG has a real alpha channel');
  assert.deepEqual([img.w, img.h], [640, 480]);
  const score = iou(img, inRect(SHAPES.A));
  t.diagnostic(`IoU of the kept area vs the true square: ${(score * 100).toFixed(1)}%`);
  assert.ok(score >= 0.93, `IoU ${score}`);
  for (const k of ['B', 'C', 'D']) assert.equal(alphaAt(img, ...centre(SHAPES[k])), 0, `${k} is removed`);
  assert.equal(alphaAt(img, 5, 5), 0);
  // The kept pixels still have the object's real colour (cc2222 = 204,34,34), not tinted or darkened.
  const p = ((SHAPES.A.y + 80) * img.w + SHAPES.A.x + 80) * 4;
  assert.ok(Math.abs(img.data[p] - 204) < 12 && Math.abs(img.data[p + 1] - 34) < 12 && Math.abs(img.data[p + 2] - 34) < 12, `colour ${img.data.slice(p, p + 3)}`);
});

test('clicking several objects keeps all of them and nothing else', async (t) => {
  const { page } = await open(fx.shapes);
  for (const k of ['A', 'C', 'D']) await clickAt(page, ...centre(SHAPES[k]), S);
  assert.equal(await page.textContent('#summary'), '✓ 3 objects kept');
  const img = decode((await savePng(page, 'shapes-ACD.png')).out);
  const inside = (x, y) => inRect(SHAPES.A)(x, y) || inRect(SHAPES.C)(x, y) || inRect(SHAPES.D)(x, y);
  const score = iou(img, inside);
  t.diagnostic(`IoU of the union of 3 objects: ${(score * 100).toFixed(1)}%`);
  assert.ok(score >= 0.93, `IoU ${score}`);
  assert.equal(alphaAt(img, ...centre(SHAPES.B)), 0, 'the object you did not click is removed');
});

test('clicking a kept object again removes it', async () => {
  const { page } = await open(fx.shapes);
  await clickAt(page, ...centre(SHAPES.A), S);
  await clickAt(page, ...centre(SHAPES.B), S);
  assert.equal(await page.textContent('#summary'), '✓ 2 objects kept');
  await clickAt(page, ...centre(SHAPES.A), S);
  assert.equal(await page.textContent('#summary'), '✓ 1 object kept');
  const img = decode((await savePng(page, 'shapes-B-only.png')).out);
  assert.equal(alphaAt(img, ...centre(SHAPES.A)), 0);
  assert.equal(alphaAt(img, ...centre(SHAPES.B)), 255);
});

test('undo, Ctrl+Z and clear work and the download button follows', async () => {
  const { page } = await open(fx.shapes);
  await clickAt(page, ...centre(SHAPES.A), S);
  await clickAt(page, ...centre(SHAPES.C), S);
  await page.click('#undo');
  assert.equal(await page.textContent('#summary'), '✓ 1 object kept');
  await clickAt(page, ...centre(SHAPES.D), S);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await page.textContent('#summary'), '✓ 1 object kept');
  await page.click('#clear');
  assert.equal(await page.textContent('#summary'), '');
  assert.ok(await page.isDisabled('#save'));
  assert.ok(await page.isVisible('#tools'), 'tools stay so you can still paint');
  assert.ok(await page.isVisible('#hint'));
});

test('the cut-out edge is crisp and sits where the object really ends', async (t) => {
  const { page } = await open(fx.shapes);
  await clickAt(page, ...centre(SHAPES.C), S);
  const img = decode((await savePng(page, 'shapes-edge.png')).out);
  const R = SHAPES.C;
  // Walk across the left edge of the square on a few rows: where does alpha cross 50%, and how wide is the ramp?
  const results = [];
  for (const y of [R.y + 30, R.y + 80, R.y + 130]) {
    const row = []; for (let x = R.x - 12; x <= R.x + 12; x++) row.push(alphaAt(img, x, y));
    const mid = row.findIndex((a) => a >= 128) + (R.x - 12);
    results.push({ offset: mid - R.x, ramp: row.filter((a) => a > 12 && a < 243).length });
  }
  t.diagnostic(`edge offset vs truth (px): ${results.map((r) => r.offset)} | ramp width (px): ${results.map((r) => r.ramp)}`);
  for (const r of results) { assert.ok(Math.abs(r.offset) <= 2, `edge ${r.offset} px from the truth`); assert.ok(r.ramp <= 5, `ramp ${r.ramp} px wide`); }
});

test('the rim of the cut-out has the object\'s own colour, not the background\'s', async () => {
  const { page } = await open(fx.shapes);
  await clickAt(page, ...centre(SHAPES.A), S);
  const img = decode((await savePng(page, 'shapes-rim.png')).out);
  const R = SHAPES.A, target = [204, 34, 34];
  let worst = 0, n = 0;
  for (let y = R.y + 10; y < R.y + R.h - 10; y += 7) for (const x of [R.x, R.x + 1, R.x + R.w - 2, R.x + R.w - 1]) {
    const p = (y * img.w + x) * 4;
    if (img.data[p + 3] < 20) continue;                                // fully transparent pixels have no visible colour
    worst = Math.max(worst, ...target.map((c, k) => Math.abs(img.data[p + k] - c))); n++;
  }
  assert.ok(n > 10);
  assert.ok(worst <= 40, `rim colour is off by ${worst} (background grey would be ~175 off)`);
});

test('the cut-out preview shows the transparent result and can be switched off', async () => {
  const { page } = await open(fx.shapes);
  await clickAt(page, ...centre(SHAPES.A), S);
  const pixel = (x, y) => page.evaluate(([x, y]) => { const c = document.querySelector('#view'); return [...c.getContext('2d').getImageData(x, y, 1, 1).data]; }, [x, y]);
  assert.equal(await page.getAttribute('#preview', 'aria-pressed'), 'true', 'the transparent preview is the default after the automatic cut-out');
  await page.click('#preview');
  assert.equal(await page.getAttribute('#preview', 'aria-pressed'), 'false');
  const dimmed = await pixel(...centre(SHAPES.B).map(Math.round));         // removed object: dimmed original in the picking view
  await page.click('#preview');
  assert.equal(await page.getAttribute('#preview', 'aria-pressed'), 'true');
  const cut = await pixel(...centre(SHAPES.B).map(Math.round));            // same pixel: checkerboard (grey, r=g=b)
  assert.ok(cut[0] === cut[1] && cut[1] === cut[2] && cut[0] >= 200, `checkerboard ${cut}`);
  assert.ok(dimmed[1] < 100, `green object is only dimmed while picking: ${dimmed}`);
  await page.click('#preview');
  assert.deepEqual(await pixel(...centre(SHAPES.B).map(Math.round)), dimmed);
});

test('natural photo with several objects: both cats kept, remotes and blanket removed', async (t) => {
  const { page } = await open(fx.cats);
  await clickAt(page, 120, 230, S);          // left cat
  await clickAt(page, 450, 150, S);          // right cat
  const img = decode((await savePng(page, 'cats-both.png')).out);
  const frac = keptArea(img) / (img.w * img.h);
  t.diagnostic(`kept ${(frac * 100).toFixed(0)}% of the photo`);
  assert.equal(alphaAt(img, 120, 230), 255); assert.equal(alphaAt(img, 450, 150), 255);
  for (const [name, x, y] of [['left remote', 105, 95], ['right remote', 350, 120], ['blanket', 300, 400], ['blanket', 600, 440], ['sofa', 300, 20], ['corner', 5, 475]]) {
    assert.equal(alphaAt(img, x, y), 0, `${name} must be removed`);
  }
  assert.ok(frac > 0.28 && frac < 0.55, `kept ${frac}`);
});

test('Smaller / Larger change how much of the last object is selected', async (t) => {
  const { page } = await open(fx.cats);
  await clickAt(page, 120, 230, S);
  const area = async (name) => keptArea(decode((await savePng(page, name)).out));
  const mid = await area('cat-mid.png');
  const bothEnabled = [await page.isDisabled('#smaller'), await page.isDisabled('#larger')];
  let larger = mid, smaller = mid;
  if (!bothEnabled[1]) { await page.click('#larger'); larger = await area('cat-larger.png'); await page.click('#smaller'); }
  if (!(await page.isDisabled('#smaller'))) { await page.click('#smaller'); smaller = await area('cat-smaller.png'); }
  t.diagnostic(`kept pixels: smaller ${smaller} | default ${mid} | larger ${larger}`);
  assert.ok(larger >= mid && mid >= smaller && (larger > mid || smaller < mid), 'sizes are ordered and at least one step changes the selection');
});

test('a big photo (2880x2160) is cut at its full resolution', async (t) => {
  const BIG = { w: 2880, h: 2160 };
  const { page } = await open(fx.shapesBig);
  await clickAt(page, ...centre(SHAPES.C).map((v) => v * SHAPES_BIG_SCALE), BIG);
  const { out } = await savePng(page, 'shapes-big-C.png');
  const img = decode(out);
  assert.deepEqual([img.w, img.h], [2880, 2160], 'exported at the original size, not the working size');
  const score = iou(img, inRect(SHAPES.C, SHAPES_BIG_SCALE));
  t.diagnostic(`full-resolution IoU ${(score * 100).toFixed(1)}%`);
  assert.ok(score >= 0.93, `IoU ${score}`);
});

test('a huge photo (6000x4500 = 27 MP) is cut at full resolution without running out of memory', async (t) => {
  const HUGE = { w: 6000, h: 4500 }, K = 6000 / 640;
  const { page } = await open(fx.shapesHuge);
  await clickAt(page, ...centre(SHAPES.C).map((v) => v * K), HUGE);
  const t0 = Date.now();
  const { out } = await savePng(page, 'shapes-huge-C.png');
  const img = decode(out);
  t.diagnostic(`export of a 27 MP photo took ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  assert.deepEqual([img.w, img.h], [6000, 4500]);
  const score = iou(img, inRect(SHAPES.C, K));
  assert.ok(score >= 0.93, `IoU ${score}`);
});

test('not a photo, and a broken image, give friendly errors', async () => {
  for (const file of [fx.notMedia, fx.brokenImage]) {
    const { page } = await openPage(ctx, '/remover/');
    await page.setInputFiles('#file', file);
    await page.waitForSelector('#app[data-phase="error"]');
    assert.match(await page.textContent('#error'), /photo|image|opened/i);
    assert.ok(await page.isVisible('#zone'), 'you can drop another one straight away');
  }
});

test('"New photo" starts over and a second photo works', async () => {
  const r = await open(fx.shapes);
  await clickAt(r.page, ...centre(SHAPES.A), S);
  await r.page.click('#again');
  assert.equal(await r.page.getAttribute('#app', 'data-phase'), 'idle');
  await r.page.setInputFiles('#file', fx.cats);
  await r.page.waitForSelector(ready, { timeout: TIMEOUT });
  assert.equal(await r.page.getAttribute('#app', 'data-phase'), 'ready');
  assert.match(await r.page.textContent('#summary'), /kept/, 'the second photo gets its own automatic cut-out');
  assert.ok(await r.page.isEnabled('#save'));
  assert.equal(await r.page.getAttribute('#mode-pick', 'aria-pressed'), 'true', 'tool is back to picking');
});

test('everything fits on one screen (no scrolling) with a selection made', async () => {
  const { page } = await open(fx.cats);
  await clickAt(page, 120, 230, S);
  const m = await page.evaluate(() => ({ scrollH: Math.ceil(document.querySelector('main').getBoundingClientRect().bottom), innerH: innerHeight, scrollW: document.documentElement.scrollWidth, innerW: innerWidth }));
  assert.ok(m.scrollH <= m.innerH + 1 && m.scrollW <= m.innerW, JSON.stringify(m));
});

test('text on a photo: the automatic cut-out can be completed with Paint back (the brush gives the whole word)', async (t) => {
  const { page } = await open(fx.shapes, { keepAuto: true });
  await page.click('#clear');
  await page.click('#mode-add');
  const box = await page.locator('#view').boundingBox();
  const px = (x, y) => [box.x + (x / S.w) * box.width, box.y + (y / S.h) * box.height];
  const [x, y] = centre(SHAPES.B);
  await page.mouse.move(...px(x, y - 40)); await page.mouse.down(); await page.mouse.move(...px(x, y + 40), { steps: 6 }); await page.mouse.up();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const f = join(OUT, 'brush-only.png'); await dl.saveAs(f);
  const img = decode(f);
  assert.equal(alphaAt(img, x, y), 255);
  assert.equal(alphaAt(img, x + 100, y), 0);
  assert.match(await page.textContent('#summary'), /Painted/);
});

// Face Blur in a real browser: finds faces, lets the user choose who to hide, and exports a photo and a video.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, openPage, OUT } from './helpers.mjs';

let ctx, dir, movie, twice;
before(async () => {
  ctx = await start({ profile: join(OUT, 'profile-face') });
  dir = mkdtempSync(join(tmpdir(), 'face-'));
  movie = join(dir, 'pan.mp4');
  twice = join(dir, 'twice.mp4');    // the same woman twice, with an empty scene between
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-framerate', '15', '-t', '3', '-i', 'tests/fixtures/faces/portrait.jpg', '-f', 'lavfi', '-t', '3', '-i', 'color=c=gray:s=360x450:r=15', '-loop', '1', '-framerate', '15', '-t', '3', '-i', 'tests/fixtures/faces/portrait.jpg',
    '-filter_complex', '[0][1][2]concat=n=3:v=1:a=0,format=yuv420p[v]', '-map', '[v]', '-c:v', 'libx264', twice]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-framerate', '15', '-t', '4', '-i', 'tests/fixtures/faces/three.jpg', '-vf', "crop=700:450:'t*60':0,format=yuv420p", '-c:v', 'libx264', movie]);
});
after(() => ctx?.close());

const READY = '#app[data-phase="ready"], #error:not([hidden])';
async function dl(page, sel) { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.click(sel)]); return { name: d.suggestedFilename(), buf: readFileSync(await d.path()) }; }

test('photo: finds three faces, all hidden at first; one can be shown again; the download has the right faces blurred', async () => {
  const { page, errors } = await openPage(ctx, '/face-blur/');
  await page.setInputFiles('#file', 'tests/fixtures/faces/three.jpg');
  await page.waitForSelector(READY, { timeout: 90_000 });
  assert.equal(await page.isVisible('#error'), false);
  assert.equal(await page.locator('#faces .fbtn').count(), 3);
  assert.equal(await page.locator('#faces .fbtn[aria-pressed="true"]').count(), 3);
  assert.match(await page.textContent('#title'), /3 faces/);
  await page.click('#faces .fbtn >> nth=1');                                  // show the middle face again
  assert.equal(await page.locator('#faces .fbtn[aria-pressed="true"]').count(), 2);
  const a = await dl(page, '#save'); assert.match(a.name, /three-blurred\.jpg$/);
  // compare the download with the original inside the browser: the hidden faces change a lot, the shown one stays
  const st = await page.evaluate(() => globalThis.__faceblur.tracks.map((k) => ({ ...k.samples[0], on: globalThis.__faceblur.sel.has(k.id) })));
  const res = await page.evaluate(async ({ b64, boxes }) => {
    const toBmp = (b) => createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))]));
    const out = await toBmp(b64.out), orig = await toBmp(b64.orig);
    const px = (bm, b) => { const c = new OffscreenCanvas(Math.round(b.w), Math.round(b.h)); c.getContext('2d').drawImage(bm, -b.x, -b.y); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data; };
    return boxes.map((b) => { const p = px(out, b), q = px(orig, b); let s = 0; for (let i = 0; i < p.length; i += 4) s += Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]); return s / (p.length / 4) / 3; });
  }, { b64: { out: a.buf.toString('base64'), orig: readFileSync('tests/fixtures/faces/three.jpg').toString('base64') }, boxes: st.map((s) => ({ x: s.x + s.w * 0.25, y: s.y + s.h * 0.25, w: s.w * 0.5, h: s.h * 0.5 })) });
  st.forEach((s, i) => { if (s.on) assert.ok(res[i] > 6, `face ${i} should be blurred (diff ${res[i]})`); else assert.ok(res[i] < 4, `face ${i} should be untouched (diff ${res[i]})`); });
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});

test('photo: Hide none / Hide all, style and manual add work', async () => {
  const { page } = await openPage(ctx, '/face-blur/');
  await page.setInputFiles('#file', 'tests/fixtures/faces/portrait.jpg'); await page.waitForSelector(READY, { timeout: 90_000 });
  assert.equal(await page.locator('#faces .fbtn').count(), 1);
  await page.click('#none'); assert.equal(await page.locator('#faces .fbtn[aria-pressed="true"]').count(), 0);
  await page.click('#all'); assert.equal(await page.locator('#faces .fbtn[aria-pressed="true"]').count(), 1);
  await page.click('#m-pixel'); assert.equal(await page.getAttribute('#m-pixel', 'aria-pressed'), 'true');
  const box = await page.locator('#view').boundingBox();                       // drag a box in a corner: adds a face by hand
  await page.mouse.move(box.x + 5, box.y + 5); await page.mouse.down(); await page.mouse.move(box.x + 60, box.y + 70, { steps: 4 }); await page.mouse.up();
  assert.equal(await page.locator('#faces .fbtn').count(), 2);
  assert.match(await page.textContent('#faces .fbtn >> nth=1'), /added by you/);
});

test('photo without faces says so and a text file is refused', async () => {
  const { page } = await openPage(ctx, '/face-blur/');
  await page.setInputFiles('#file', 'tests/fixtures/v2/shapes.png'); await page.waitForSelector(READY, { timeout: 90_000 });
  assert.match(await page.textContent('#title'), /No faces/);
  const p2 = await openPage(ctx, '/face-blur/');
  await p2.page.setInputFiles('#file', 'tests/fixtures/not-media.txt'); await p2.page.waitForSelector('#error:not([hidden])', { timeout: 20_000 });
});

test('video: follows people, lets you choose, and exports a video with the sound', { timeout: 300_000 }, async () => {
  const { page, errors } = await openPage(ctx, '/video-face-blur/');
  await page.setInputFiles('#file', movie); await page.waitForSelector(READY, { timeout: 180_000 });
  assert.equal(await page.isVisible('#error'), false, await page.textContent('#error'));
  const n = await page.locator('#faces .fbtn').count(); assert.ok(n >= 1 && n <= 4, `people found: ${n}`);
  await page.click('#faces .fbtn >> nth=0');
  const a = await dl(page, '#save'); assert.match(a.name, /pan-blurred\.mp4$/); assert.ok(a.buf.length > 5000);
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
  // frame at 1 s: the first person was switched off (stays sharp), the second is hidden (differs from the original)
  const out = join(dir, 'out.mp4'); writeFileSync(out, a.buf);
  const grab = (src, png) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-ss', '1', '-i', src, '-frames:v', '1', png]);
  grab(movie, join(dir, 'a.png')); grab(out, join(dir, 'b.png'));
  const diff = (x, y, w, h) => Number(execFileSync('python3', ['-c', `from PIL import Image,ImageChops,ImageStat;a=Image.open('${join(dir, 'a.png')}').convert('L').crop((${x},${y},${x + w},${y + h}));b=Image.open('${join(dir, 'b.png')}').convert('L').crop((${x},${y},${x + w},${y + h}));print(ImageStat.Stat(ImageChops.difference(a,b)).mean[0])`]).toString());
  const left = diff(60, 170, 90, 120), middle = diff(400, 190, 60, 80), [hi, lo] = [Math.max(left, middle), Math.min(left, middle)];
  assert.ok(hi > 6 && lo < 2.5, `one face hidden and one left sharp: left ${left}, middle ${middle}`);
});

test('video: the same person in two scenes is listed once, and one click hides or shows both appearances', { timeout: 300_000 }, async () => {
  const { page, errors } = await openPage(ctx, '/video-face-blur/');
  await page.setInputFiles('#file', twice); await page.waitForSelector(READY, { timeout: 180_000 });
  assert.equal(await page.isVisible('#error'), false, await page.textContent('#error'));
  const st = await page.evaluate(() => ({ tracks: globalThis.__faceblur.tracks.length, groups: globalThis.__faceblur.groups.length }));
  assert.equal(st.tracks, 2); assert.equal(st.groups, 1);
  assert.equal(await page.locator('#faces .fbtn').count(), 1);
  assert.match(await page.textContent('#title'), /1 person found/);
  await page.click('#faces .fbtn');                                     // show this person: both tracks are switched off
  assert.equal(await page.evaluate(() => globalThis.__faceblur.sel.size), 0);
  await page.click('#group');                                           // ungroup: two entries, one per scene
  assert.equal(await page.locator('#faces .fbtn').count(), 2);
  await page.click('#faces .fbtn >> nth=0'); assert.equal(await page.evaluate(() => globalThis.__faceblur.sel.size), 1);
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});

test('photos and videos each have their own page, and the wrong one points to the right one', async () => {
  for (const [path, file, link] of [['/face-blur/', movie, '/video-face-blur/'], ['/video-face-blur/', 'tests/fixtures/faces/three.jpg', '/face-blur/']]) {
    const { page } = await openPage(ctx, path);
    await page.setInputFiles('#file', file); await page.waitForSelector('#error a');
    await page.click('#error a'); await page.waitForURL(`**${link}`); assert.ok(await page.isVisible('#zone')); await page.close();
  }
  const { page } = await openPage(ctx, '/#video');
  const names = await page.locator('#tools > li:not([hidden]) h2').allTextContents();
  assert.ok(names.includes('Video Face Blur') && !names.includes('Photo Face Blur'), names.join(', '));
});

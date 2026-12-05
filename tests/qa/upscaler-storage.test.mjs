// The finished video is written to the browser's private file storage (OPFS) so big results do not sit in memory twice.
// It must be a valid playable video, and nothing may be left behind after "Another video", cancel or a failed run.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, openPage, ffprobe, OUT } from '../e2e/helpers.mjs';
import { clip, corrupt } from './big-fixtures.mjs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

let ctx, page;
before(async () => {
    ctx = await start(); ({ page } = await openPage(ctx, '/upscaler/'));
  // the shared test profile may hold files from earlier runs that were closed mid-result (the app purges those after 6 h)
  await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); await r.removeEntry('tmp-output', { recursive: true }).catch(() => {}); });
});
after(() => ctx?.close());
const left = () => page.evaluate(async () => { try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('tmp-output'); let n = 0; for await (const _ of d.entries()) n++; return n; } catch { return 0; } });
const finish = () => page.waitForSelector('#app[data-phase="done"], #app[data-phase="error"]', { timeout: 240_000 });

test('result is stored on disk, is a valid playable video, and is cleaned up on "Another video"', async () => {
  const f = clip(320, 240, 10);
  await page.setInputFiles('#file', f); await finish();
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'done');
  const info = await page.evaluate(() => globalThis.__lastResult);
  assert.equal(info.stored, true, 'OPFS should be used in Chromium');
  assert.equal(await left(), 1, 'one temp file while the result is on screen');
  // download it exactly as a user would and check it with ffprobe
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const out = join(OUT, 'storage-check.mp4'); await dl.saveAs(out);
  const v = ffprobe(out).streams.find((s) => s.codec_type === 'video');
  assert.equal(v.width, 1280); assert.equal(v.height, 960); assert.equal(Number(v.nb_read_frames), 300);
  await page.click('#again');
  await page.waitForTimeout(500);
  assert.equal(await left(), 0, 'temp file removed after "Another video"');
});

test('cancelling and failing runs leave no temp file behind', async () => {
  const f = clip(1280, 720, 10);
  await page.evaluate(() => { globalThis.__perf = { frames: 0, glCreated: 0, glDisposed: 0 }; });
  await page.setInputFiles('#file', f);
  await page.waitForFunction(() => globalThis.__perf?.frames > 5, null, { timeout: 120_000 });
  await page.click('#cancel'); await page.waitForTimeout(1500);
  assert.equal(await left(), 0, 'nothing left after cancel');
  await page.setInputFiles('#file', corrupt(clip(320, 240, 10), 'garbage-middle')); await finish();
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'error');
  assert.match(await page.textContent('#error'), /damaged/);
  await page.waitForTimeout(1500);
  assert.equal(await left(), 0, 'nothing left after a failed run');
});

test('the in-memory fallback still works (?disk=0)', async () => {
  const p = (await openPage(ctx, '/upscaler/?disk=0')).page;
  await p.setInputFiles('#file', clip(320, 240, 10)); await p.waitForSelector('#app[data-phase="done"], #app[data-phase="error"]', { timeout: 240_000 });
  assert.equal(await p.getAttribute('#app', 'data-phase'), 'done');
  assert.equal((await p.evaluate(() => globalThis.__lastResult)).stored, false);
});

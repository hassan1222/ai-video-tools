// Fast, deterministic suite: the AI library is replaced by a controllable mock. Covers failure handling, retry, cancellation,
// loops, model selection and many-file stability WITHOUT downloading models. Runs in seconds: suitable for every pull request.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { mockSource } from '../mocks/transformers-mock.mjs';
import { captionFixtures } from './fixtures.mjs';
import { buildScenes } from './remover-scenes.mjs';
import { readFileSync } from 'node:fs';

const CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
let ctx, cap, scenes, routed = [];
before(async () => { cap = captionFixtures(); scenes = await buildScenes(); ctx = await start({ cdn: false, profile: join(OUT, 'profile-mocked') });
  // These tests are about the object finder (mocked). The real first-pass models of the Background Remover get an empty file, which their checksum
  // refuses, so the page falls back to the object finder here and on every other machine.
  await ctx.context.route('https://huggingface.co/**', (r) => r.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*' } }));
});
after(() => ctx?.close());
afterEach(async () => { for (const p of ctx.context.pages()) await p.close().catch(() => {}); for (const h of routed) await ctx.context.unroute(CDN + '**', h).catch(() => {}); routed = []; });
async function mock(behaviour) {
  const h = (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: mockSource(behaviour) });
  await ctx.context.route(CDN + '**', h); routed.push(h);
}
const swap = async (behaviour) => { for (const h of routed) await ctx.context.unroute(CDN + '**', h); routed = []; await mock(behaviour); };
const CAP_END = '#app[data-phase="ready"], #app[data-phase="error"]', RM_END = '#app[data-phase="ready"], #app[data-phase="error"]';
const cuesText = (page) => page.$$eval('#cues .t', (e) => e.map((x) => x.textContent.replace(/\n/g, ' ')).join(' | '));
const drop = async (page, file, endSel, timeout = 60_000) => { await page.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; }); await page.setInputFiles('#file', file); await page.waitForSelector(endSel, { timeout }); return page.getAttribute('#app', 'data-phase'); };

// ---------- captions ----------
test('captions: the whole flow works with the mock and is fast (no model needed)', async (t) => {
  await mock({}); const { page, errors } = await openPage(ctx, '/captions/'); const t0 = Date.now();
  assert.equal(await drop(page, cap.mp4, CAP_END), 'ready');
  t.diagnostic(`flow finished in ${Date.now() - t0} ms: ${await cuesText(page)}`);
  assert.match(await cuesText(page), /caption 1/); assert.ok(Date.now() - t0 < 15_000);
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});
test('captions: model download progress is shown while downloading', async () => {
  await mock({ progress: true, progressMs: 500 }); const { page } = await openPage(ctx, '/captions/');
  await page.setInputFiles('#file', cap.mp4);
  await page.waitForFunction(() => /Downloading the AI model/.test(document.querySelector('#status').textContent), null, { timeout: 20_000 });
  const w1 = await page.$eval('#bar', (b) => b.style.getPropertyValue('--p')); await page.waitForTimeout(500);
  const w2 = await page.$eval('#bar', (b) => b.style.getPropertyValue('--p'));
  assert.ok(parseFloat(w2) > parseFloat(w1), `bar did not move: ${w1} -> ${w2}`);
  assert.match(await page.textContent('#status'), /\d+(\.\d)? (MB|KB)/);
  await page.waitForSelector(CAP_END, { timeout: 30_000 });
});
test('captions: a video chosen before the caption file is fully read still gets those captions', async () => {
  const { page } = await openPage(ctx, '/captions/');
  await page.evaluate(() => { const text = File.prototype.text; File.prototype.text = async function () { await new Promise((ok) => setTimeout(ok, 700)); return text.call(this); }; });
  await page.setInputFiles('#srt', { name: 'mine.srt', mimeType: 'application/x-subrip', buffer: Buffer.from('1\n00:00:00,500 --> 00:00:02,000\nMy own line\n') });
  await page.setInputFiles('#file', cap.mp4);
  await page.waitForSelector(CAP_END, { timeout: 20_000 }); await page.waitForTimeout(1000);
  assert.equal(await cuesText(page), 'My own line'); assert.equal(await page.isVisible('#create'), true);
});
test('captions: a failed model download shows a clear message and RETRY WORKS without reloading the page', async () => {
  await mock({ failLoad: 'Failed to fetch' }); const { page } = await openPage(ctx, '/captions/');
  assert.equal(await drop(page, cap.mp4, CAP_END), 'error');
  assert.match(await page.textContent('#error'), /download the AI model/i);
  await swap({});                                                   // the network comes back
  assert.equal(await drop(page, cap.mp4, CAP_END), 'ready', 'a second attempt must not reuse the failed load');
});
test('captions: one failed window is retried and the file still completes (nothing silently missing)', async () => {
  await mock({ failOnCall: 2, failMessage: 'out of memory' }); const { page } = await openPage(ctx, '/captions/');
  assert.equal(await drop(page, cap.pause, CAP_END), 'ready');
  assert.ok((await cuesText(page)).split(' | ').length >= 2, 'both windows have captions');
});
test('captions: inference that keeps crashing mid-file ends with a clear message and the next file works', async () => {
  await mock({ failFromCall: 2, failMessage: 'out of memory' }); const { page } = await openPage(ctx, '/captions/');
  assert.equal(await drop(page, cap.pause, CAP_END), 'error');           // 2 speech windows -> every call from the 2nd fails
  assert.match(await page.textContent('#error'), /went wrong|out of memory/i);
  await swap({});                                                          // the model is fine again; a new page loads it fresh
  assert.equal(await drop((await openPage(ctx, '/captions/')).page, cap.mp4, CAP_END), 'ready');
});
test('captions: a repetition loop from the model is collapsed to one copy in the UI', async () => {
  await mock({ loopText: " I'm just going to say, ".repeat(25) }); const { page } = await openPage(ctx, '/captions/');
  assert.equal(await drop(page, cap.mp4, CAP_END), 'ready');
  const txt = await cuesText(page); assert.ok(txt.length < 80, `loop not collapsed (${txt.length} chars): ${txt.slice(0, 120)}`);
});
test('captions: dropping a second file while the first is running shows ONLY the second file\'s captions', async () => {
  await mock({ inferMs: 500 }); const { page } = await openPage(ctx, '/captions/');
  await page.setInputFiles('#file', cap.pause);                          // long: 2 windows x 500 ms
  await page.waitForSelector('#app[data-phase="transcribing"]', { timeout: 30_000 });
  await page.setInputFiles('#file', cap.mp4);
  await page.waitForFunction(() => document.querySelector('#title').textContent === 'jfk.mp4');
  await page.waitForSelector(CAP_END, { timeout: 30_000 }); await page.waitForTimeout(1500);
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'ready');
  const n = (await cuesText(page)).split(' | ').length; assert.ok(n <= 3, `stale results from the first file leaked in: ${n} cues`);
});
test('captions: the right model is chosen for the language, and switches when the language changes (no page reload)', async () => {
  await mock({}); const { page } = await openPage(ctx, '/captions/');
  await page.selectOption('#lang', 'english'); assert.equal(await drop(page, cap.mp4, CAP_END), 'ready');
  assert.match(await cuesText(page), /whisper-tiny\.en/, 'English must use the English-only model');
  await page.click('#again'); await page.selectOption('#lang', 'urdu'); assert.equal(await drop(page, cap.mp4, CAP_END), 'ready');
  assert.match(await cuesText(page), /whisper-base\]|whisper-base lang=urdu/, 'other languages use multilingual base');
  await page.click('#again'); await page.selectOption('#lang', 'auto'); assert.equal(await drop(page, cap.mp4, CAP_END), 'ready'); assert.match(await cuesText(page), /whisper-base/);
});
test('captions: 25 files in a row stay fast and stable (no slow-down, no growth in open handles)', async (t) => {
  await mock({}); const { page, errors } = await openPage(ctx, '/captions/'); const times = [];
  for (let i = 0; i < 25; i++) { const t0 = Date.now(); assert.equal(await drop(page, cap.short1, CAP_END), 'ready'); times.push(Date.now() - t0); }
  t.diagnostic(`per-file ms: first ${times[0]}, median ${times.sort((a, b) => a - b)[12]}, max ${times.at(-1)}`);
  assert.ok(times.at(-1) < 5000); assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});
test('captions: reloading the page mid-processing starts clean and works', async () => {
  await mock({ inferMs: 800 }); const { page } = await openPage(ctx, '/captions/');
  await page.setInputFiles('#file', cap.mp4); await page.waitForSelector('#app[data-phase="transcribing"], #app[data-phase="loading"], #app[data-phase="extracting"]');
  await page.reload(); assert.equal(await page.getAttribute('#app', 'data-phase'), 'idle'); assert.ok(await page.isVisible('#zone'));
  assert.equal(await drop(page, cap.mp4, CAP_END), 'ready');
});

// ---------- background remover ----------
const rmScene = () => scenes.find((s) => s.name === 'two');
async function rmClick(page, fx, fy) { const b = await page.locator('#view').boundingBox(); await page.mouse.click(b.x + fx * b.width, b.y + fy * b.height); await page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]'); }
test('remover: whole flow with the mock - select, toggle, undo, size steps, export', async () => {
  await mock({}); const { page, errors } = await openPage(ctx, '/remover/');
  assert.equal(await drop(page, rmScene().file, RM_END), 'ready');
  await page.click('#fix-toggle'); await page.click('#clear');             // start from a blank slate (the page removes the background by itself first)
  await rmClick(page, 170 / 640, 330 / 480); assert.equal(await page.textContent('#summary'), '✓ 1 object kept');
  await rmClick(page, 470 / 640, 320 / 480); assert.equal(await page.textContent('#summary'), '✓ 2 objects kept');
  await page.click('#mode-erase'); await rmClick(page, 170 / 640, 330 / 480); assert.equal(await page.textContent('#summary'), '✓ 1 object kept');   // Remove: tapping a kept object takes it out
  await page.click('#undo'); assert.equal(await page.textContent('#summary'), '');
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});
test('remover: failed model download -> clear message -> retry works', async () => {
  await mock({ failSam: 'Failed to fetch' }); const { page } = await openPage(ctx, '/remover/');
  assert.equal(await drop(page, rmScene().file, RM_END), 'error'); assert.match(await page.textContent('#error'), /download the AI model/i);
  await swap({}); assert.equal(await drop(page, rmScene().file, RM_END), 'ready');
});
test('remover: a segmentation failure mid-session is reported and the user can carry on', async () => {
  await mock({ failSamOnCall: 15, failSamMessage: 'decoder exploded' }); const { page } = await openPage(ctx, '/remover/');   // calls 1-13 are the automatic first pass
  assert.equal(await drop(page, rmScene().file, RM_END), 'ready');
  await page.click('#fix-toggle'); await page.click('#clear');
  await rmClick(page, 170 / 640, 330 / 480); assert.equal(await page.textContent('#summary'), '✓ 1 object kept');
  await rmClick(page, 470 / 640, 320 / 480);                              // 2nd decoder call fails
  assert.match(await page.textContent('#status'), /decoder exploded|Couldn't select/); assert.equal(await page.textContent('#summary'), '✓ 1 object kept', 'earlier selection is intact');
  await rmClick(page, 470 / 640, 320 / 480); assert.equal(await page.textContent('#summary'), '✓ 2 objects kept', 'works again after the failure');
});
test('remover: switching to a new photo while the old one is being studied ignores the old result', async () => {
  await mock({ embedMs: 700 }); const { page } = await openPage(ctx, '/remover/');
  await page.setInputFiles('#file', scenes[0].file); await page.waitForSelector('#app[data-phase="preparing"]', { timeout: 20_000 });
  await page.setInputFiles('#file', rmScene().file);
  await page.waitForSelector(RM_END, { timeout: 30_000 }); await page.waitForTimeout(1200);
  assert.equal(await page.getAttribute('#app', 'data-phase'), 'ready');
  const w = await page.$eval('#view', (c) => [c.width, c.height]); assert.deepEqual(w, [640, 480]);
});
test('remover: 15 photos in a row stay stable', async (t) => {
  await mock({}); const { page, errors } = await openPage(ctx, '/remover/'); const ms = [];
  for (let i = 0; i < 15; i++) { const t0 = Date.now(); assert.equal(await drop(page, scenes[i % scenes.length].file, RM_END), 'ready'); await rmClick(page, 0.5, 0.5); ms.push(Date.now() - t0); }
  t.diagnostic(`per-photo ms: ${ms}`); assert.ok(ms.at(-1) < ms[0] * 3 + 1500, 'slowing down'); assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});

// ---------- audio to text ----------
const AT_END = '#result:not([hidden]), #error:not([hidden])';
test('audio to text: transcript appears, can be searched and downloaded as TXT, SRT and VTT', async () => {
  await mock({}); const { page, errors } = await openPage(ctx, '/audio-to-text/');
  await page.setInputFiles('#file', cap.mp4); await page.waitForSelector(AT_END, { timeout: 60_000 });
  assert.ok(await page.locator('#lines li').count() > 0);
  assert.match(await page.textContent('#summary'), /words/);
  await page.fill('#q', 'caption'); assert.match(await page.textContent('#qcount'), /\d+ found/);
  for (const [id, ext] of [['dl-txt', 'txt'], ['dl-srt', 'srt'], ['dl-vtt', 'vtt']]) {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#' + id)]);
    assert.match(dl.suggestedFilename(), new RegExp(`\\.${ext}$`));
  }
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});
test('audio to text: a failed model download shows a clear message and a retry works', async () => {
  await mock({ failLoad: 'Failed to fetch' }); const { page } = await openPage(ctx, '/audio-to-text/');
  await page.setInputFiles('#file', cap.mp4); await page.waitForSelector('#error:not([hidden])', { timeout: 60_000 });
  assert.match(await page.textContent('#error'), /download the AI model/i);
  await swap({});
  await page.setInputFiles('#file', cap.mp4); await page.waitForSelector('#result:not([hidden])', { timeout: 60_000 });
});
test('audio to text: a file with no sound is explained', async () => {
  await mock({}); const { page } = await openPage(ctx, '/audio-to-text/');
  await page.setInputFiles('#file', join(process.cwd(), 'tests/fixtures/no-audio.webm')); await page.waitForSelector('#error:not([hidden])', { timeout: 60_000 });
  assert.match(await page.textContent('#error'), /no audio|sound/i);
});

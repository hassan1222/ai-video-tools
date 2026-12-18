// Audio to Text with the REAL Whisper model (downloaded from Hugging Face on the first run, then cached).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { start, openPage, OUT } from '../e2e/helpers.mjs';

let ctx;
before(async () => { ctx = await start({ profile: join(OUT, 'profile-real') }); });
after(() => ctx?.close());

test('audio to text: the real model writes the JFK speech correctly', { timeout: 600_000 }, async (t) => {
  const { page, errors } = await openPage(ctx, '/audio-to-text/');
  await page.selectOption('#lang', 'english');
  const t0 = Date.now();
  await page.setInputFiles('#file', 'tests/fixtures/jfk.wav');
  await page.waitForSelector('#result:not([hidden]), #error:not([hidden])', { timeout: 540_000 });
  assert.equal(await page.isVisible('#error'), false, await page.textContent('#error'));
  const text = (await page.$$eval('#lines li span:not(.ts)', (e) => e.map((x) => x.textContent).join(' '))).toLowerCase();
  t.diagnostic(`${((Date.now() - t0) / 1000).toFixed(1)} s for an 11 s clip (includes model download on a first run): ${text}`);
  for (const w of ['ask not what your country can do for you', 'fellow americans']) assert.ok(text.includes(w), `missing "${w}" in: ${text}`);
  assert.match(await page.textContent('#summary'), /words/);
  await page.fill('#q', 'country'); assert.match(await page.textContent('#qcount'), /[1-9]\d* found/);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dl-srt')]);
  assert.match(readFileSync(await dl.path(), 'utf8'), /\d\d:\d\d:\d\d,\d{3} --> /);
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});

test('audio to text: a longer recording finishes with progress and a full transcript', { timeout: 900_000 }, async (t) => {
  const { page, errors } = await openPage(ctx, '/audio-to-text/');
  await page.selectOption('#lang', 'english');
  const t0 = Date.now();
  await page.setInputFiles('#file', 'tests/fixtures/long-speech.webm');
  await page.waitForFunction(() => /of \d+:\d\d done/.test(document.querySelector('#status').textContent) || !document.querySelector('#result').hidden, null, { timeout: 120_000 });
  await page.waitForSelector('#result:not([hidden]), #error:not([hidden])', { timeout: 800_000 });
  assert.equal(await page.isVisible('#error'), false);
  const n = await page.locator('#lines li').count();
  t.diagnostic(`${((Date.now() - t0) / 1000).toFixed(1)} s, ${n} lines, ${await page.textContent('#summary')}`);
  t.diagnostic(await page.$$eval('#lines li', (e) => e.map((x) => x.textContent).join(' / ')));
  assert.ok(n >= 2);
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});

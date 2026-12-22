// Site chrome and merged-tool flow: theme toggle, Tools menu, search, /subtitles/ redirect, tabs, audio-only files, no-speech case.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { mockSource } from '../mocks/transformers-mock.mjs';
import { captionFixtures } from './fixtures.mjs';

const CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
let ctx, cap, routed = [];
before(async () => { cap = captionFixtures(); ctx = await start({ cdn: false, profile: join(OUT, 'profile-chrome') }); });
after(() => ctx?.close());
afterEach(async () => { for (const p of ctx.context.pages()) await p.close().catch(() => {}); for (const h of routed) await ctx.context.unroute(CDN + '**', h).catch(() => {}); routed = []; });
async function mock(behaviour = {}) { const h = (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: mockSource(behaviour) }); await ctx.context.route(CDN + '**', h); routed.push(h); }

test('theme toggle: switches, and only a click writes to storage', async () => {
  const { page } = await openPage(ctx, '/');
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  const before = await page.evaluate(() => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  await page.click('#theme-btn, .themebtn');
  const after = await page.evaluate(() => document.documentElement.dataset.theme);
  assert.ok(after === 'light' || after === 'dark'); assert.notEqual(after, before);
  await page.reload(); assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), after);
});
test('Tools menu opens with a click and closes with Escape; search finds a tool', async () => {
  const { page } = await openPage(ctx, '/');
  await page.waitForLoadState('networkidle'); await page.waitForTimeout(500); await page.click('#tools-btn'); assert.equal(await page.getAttribute('#tools-btn', 'aria-expanded'), 'true');
  assert.ok(await page.locator('#tools-menu a[href*="captions"]').first().isVisible());
  await page.keyboard.press('Escape'); assert.equal(await page.getAttribute('#tools-btn', 'aria-expanded'), 'false');
  await page.keyboard.press('Control+k'); const dlg = page.locator('dialog[open]'); await dlg.waitFor();
  await dlg.locator('input').fill('upscal'); assert.ok(await dlg.locator('a[href*="upscaler"]').first().isVisible());
});
test('/subtitles/ redirects to /captions/ and keeps the query', async () => {
  const { page } = await openPage(ctx, '/subtitles/?x=1');
  await page.waitForURL(/\/captions\/\?x=1/); assert.match(page.url(), /\/captions\/\?x=1$/);
});
test('captions: ready state offers both tabs; the file tab downloads SRT; style tiles and More options work', async () => {
  await mock(); const { page } = await openPage(ctx, '/captions/');
  await page.setInputFiles('#file', cap.mp4); await page.waitForSelector('#app[data-phase="ready"]', { timeout: 30_000 });
  assert.ok(await page.locator('#tabarea').isVisible());
  await page.click('#tab-video'); await page.click('#tiles button >> nth=1'); assert.equal(await page.getAttribute('#tiles button >> nth=1', 'aria-pressed'), 'true');
  assert.ok(await page.locator('#styles').isVisible());
  await page.click('#tab-file'); const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dl-srt')]);
  assert.match(dl.suggestedFilename(), /\.srt$/);
});
test('captions: an audio-only file disables the video tab', async () => {
  await mock(); const { page } = await openPage(ctx, '/captions/');
  await page.setInputFiles('#file', cap.mp3);
  await page.waitForSelector('#app[data-phase="ready"]', { timeout: 30_000 });
  assert.equal(await page.isDisabled('#tab-video'), true);
});
test('the Tools menu can be scrolled to its last link on a laptop, a tablet and a phone', async () => {
  for (const [width, height] of [[1280, 720], [820, 1100], [390, 800]]) {
    const { page } = await openPage(ctx, '/'); await page.setViewportSize({ width, height }); await page.click('#tools-btn');
    const r = await page.evaluate(() => { const m = document.querySelector('#tools-menu'); m.scrollTop = 1e6; const b = m.querySelector('.mfoot a').getBoundingClientRect(); return { top: b.top, bottom: b.bottom, h: innerHeight }; });
    assert.ok(r.top > 0 && r.bottom <= r.h, `${width}x${height}: ${JSON.stringify(r)}`); await page.close();
  }
});

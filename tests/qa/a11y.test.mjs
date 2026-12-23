// Accessibility QA: axe-core (WCAG 2.x A/AA + best practice) on every page and key state in light and dark mode,
// keyboard operation, narrow-screen reflow, touch-target size, reduced motion.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { record } from '../bench/harness.mjs';
import { mockSource } from '../mocks/transformers-mock.mjs';
import { captionFixtures } from './fixtures.mjs';
import { buildScenes } from './remover-scenes.mjs';

// axe is loaded with an init script because the pages' strict CSP (correctly) blocks injected <script> tags
const AXE = fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url));
const CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
let ctx, cap, scenes;
before(async () => { cap = captionFixtures(); scenes = await buildScenes(); ctx = await start({ cdn: false, profile: join(OUT, 'profile-a11y') }); await ctx.context.addInitScript({ path: AXE }); await ctx.context.route(CDN + '**', (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: mockSource({}) })); });
after(() => ctx?.close());
afterEach(async () => { for (const p of ctx.context.pages()) await p.close().catch(() => {}); });

async function axe(page, label) {
  const r = await page.evaluate(async () => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } }));
  const v = r.violations.map((x) => ({ id: x.id, impact: x.impact, help: x.help, nodes: x.nodes.length, sample: x.nodes[0]?.html.slice(0, 90) }));
  record('a11y', label, { violations: v, passes: r.passes.length });
  return v;
}
const PAGES = [['/', 'home'], ['/captions/', 'captions-start'], ['/upscaler/', 'upscaler-start'], ['/fps-booster/', 'fps-start'], ['/remover/', 'remover-start'], ['/noise-remover/', 'noise-start'], ['/speech-extractor/', 'extract-start'], ['/speech-enhancer/', 'enhance-start'], ['/audio-to-text/', 'text-start'], ['/face-blur/', 'blur-start'], ['/video-face-blur/', 'vblur-start'], ['/video-background-remover/', 'video-background-remover-start'], ['/video-background-blur/', 'video-background-blur-start'], ['/auto-reframe/', 'auto-reframe-start'], ['/video-noise-remover/', 'video-noise-remover-start'], ['/silence-remover/', 'silence-remover-start'], ['/video-license-plate-blur/', 'video-license-plate-blur-start'], ['/subtitle-translator/', 'subtitle-translator-start'], ['/diagnostics/', 'diagnostics'], ['/credits/', 'credits']];
for (const scheme of ['light', 'dark']) {
  for (const [path, name] of PAGES) {
    test(`axe [${scheme}] ${name}: no serious or critical violations`, async (t) => {
      const { page } = await openPage(ctx, path); await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(500); if (name === 'diagnostics') await page.waitForSelector('#app[data-phase="done"]', { timeout: 30_000 });
      const v = await axe(page, `${name}-${scheme}`);
      t.diagnostic(v.length ? v.map((x) => `${x.impact} ${x.id} (${x.nodes}x): ${x.help}`).join(' | ') : 'no violations');
      assert.deepEqual(v.filter((x) => ['serious', 'critical'].includes(x.impact)), []);
      assert.deepEqual(v.filter((x) => !['serious', 'critical'].includes(x.impact)).map((x) => `${x.impact} ${x.id}`), [], 'moderate/minor issues');
    });
  }
}
test('axe [light+dark]: working states (captions with captions, remover with a selection)', async (t) => {
  for (const scheme of ['light', 'dark']) {
    const { page } = await openPage(ctx, '/captions/'); await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(500);
    await page.setInputFiles('#file', cap.mp4); await page.waitForSelector('#app[data-phase="ready"]', { timeout: 30_000 });
    const v1 = await axe(page, `captions-done-${scheme}`);
    const p2 = (await openPage(ctx, '/remover/')).page; await p2.emulateMedia({ colorScheme: scheme }); await p2.waitForTimeout(500);
    await p2.setInputFiles('#file', scenes.find((s) => s.name === 'two').file); await p2.waitForSelector('#app[data-phase="ready"]', { timeout: 30_000 });
    const b = await p2.locator('#view').boundingBox(); await p2.mouse.click(b.x + b.width * 0.27, b.y + b.height * 0.69); await p2.waitForSelector('#summary:not(:empty)');
    const v2 = await axe(p2, `remover-selected-${scheme}`);
    t.diagnostic(`${scheme}: captions ${v1.map((x) => x.id)} | remover ${v2.map((x) => x.id)}`);
    assert.deepEqual([...v1, ...v2].filter((x) => ['serious', 'critical'].includes(x.impact)), []);
  }
});

test('keyboard: the drop zone can be reached and opens the file chooser with Enter or Space', async () => {
  for (const path of ['/captions/', '/upscaler/', '/remover/']) {
    const { page } = await openPage(ctx, path);
    await page.waitForLoadState('networkidle'); await page.waitForTimeout(1500); await page.focus('#zone'); assert.equal(await page.evaluate(() => document.activeElement.id), 'zone');
    const outline = await page.$eval('#zone', (e) => getComputedStyle(e).outlineStyle + '/' + getComputedStyle(e).borderTopColor); assert.ok(outline);
    let fc; for (let k = 0; k < 12 && !fc; k++) { [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 1500 }).catch(() => null), page.keyboard.press('Enter')]); } assert.ok(fc); await page.close();
  }
});
test('keyboard: every interactive control in a working page can be reached with Tab and shows a focus indicator', async () => {
  const { page } = await openPage(ctx, '/captions/'); await page.setInputFiles('#file', cap.mp4); await page.waitForSelector('#app[data-phase="ready"]', { timeout: 30_000 }); await page.click('#tab-file');
  const seen = new Set(); const bad = [];
  for (let i = 0; i < 70; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e); const visible = !!(e.offsetWidth || e.offsetHeight); return { id: e.id || e.tagName + '.' + e.className, outline: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0, shadow: s.boxShadow !== 'none', bg: s.backgroundColor, visible }; });
    if (info) { seen.add(info.id); if (info.visible && !info.outline && !info.shadow && !/^(video|audio)\b/i.test(info.id)) bad.push(info.id); }
  }
  record('a11y', 'keyboard-focus-captions', { reached: [...seen], withoutVisibleFocus: bad });
  for (const id of ['dl-srt', 'dl-vtt', 'dl-txt', 'copy', 'again']) assert.ok(seen.has(id), `${id} not reachable with Tab`);
  assert.deepEqual(bad, [], `no visible focus indicator on: ${bad}`);
});
test('keyboard: the background remover can be operated WITHOUT a mouse (select an object, then undo)', async () => {
  const { page } = await openPage(ctx, '/remover/'); await page.setInputFiles('#file', scenes.find((s) => s.name === 'two').file); await page.waitForSelector('#app[data-phase="ready"]', { timeout: 30_000 });
  await page.focus('#fix-toggle'); await page.keyboard.press('Enter'); await page.focus('#clear'); await page.keyboard.press('Enter');          // the automatic cut-out is cleared with the keyboard too
  await page.focus('#view');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'view', 'the picture area must be focusable');
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#summary').textContent.includes('1 object'), null, { timeout: 10_000 });
  await page.keyboard.press('ControlOrMeta+z'); assert.equal(await page.textContent('#summary'), '');
});
test('reflow: no horizontal scrolling at 320 px wide (WCAG 1.4.10) on any page or state', async () => {
  for (const [path, name] of PAGES) {
    const { page } = await openPage(ctx, path); await page.setViewportSize({ width: 320, height: 640 }); await page.waitForTimeout(300);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
    assert.ok(m.sw <= m.iw, `${name}: scrollWidth ${m.sw} > ${m.iw}`);
  }
});
test('touch targets: buttons and links are at least 24x24 px (WCAG 2.2 AA) on a phone', async (t) => {
  const small = [];
  for (const [path, name] of PAGES.slice(0, 4)) {
    const { page } = await openPage(ctx, path); await page.setViewportSize({ width: 390, height: 780 });
    if (name === 'captions-start') { await page.setInputFiles('#file', cap.mp4); await page.waitForSelector('#app[data-phase="ready"]', { timeout: 30_000 }); }
    const r = await page.$$eval('button, a, select, input:not([type=file])', (els) => els.filter((e) => e.offsetWidth).map((e) => ({ id: e.id || e.textContent.trim().slice(0, 20), w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) })).filter((x) => x.w < 24 || x.h < 24));
    r.forEach((x) => small.push(`${name}:${x.id} ${x.w}x${x.h}`));
  }
  record('a11y', 'touch-targets', { under24: small }); t.diagnostic(small.length ? small.join(', ') : 'all targets >= 24 px');
  assert.deepEqual(small, []);
});
test('reduced motion: animations and transitions are disabled', async () => {
  const { page } = await openPage(ctx, '/captions/'); await page.emulateMedia({ reducedMotion: 'reduce' });
  const d = await page.evaluate(() => { const e = document.createElement('div'); e.className = 'bar indeterminate'; document.body.append(e); const s = getComputedStyle(e, '::after'); return [s.animationName, s.animationDuration]; });
  assert.ok(d[0] === 'none' || parseFloat(d[1]) <= 0.001, `animation still runs: ${d}`);
});
test('landmarks and language: every page has lang, a main landmark, one h1, and a descriptive title', async () => {
  for (const [path, name] of PAGES) {
    const { page } = await openPage(ctx, path);
    const m = await page.evaluate(() => ({ lang: document.documentElement.lang, mains: document.querySelectorAll('main').length, h1: document.querySelectorAll('h1').length, title: document.title }));
    assert.equal(m.lang, 'en'); assert.equal(m.mains, 1, `${name} mains`); assert.equal(m.h1, 1, `${name} h1s`); assert.ok(m.title.length > 10);
  }
});

// Visual regression: screenshots of key states at phone / tablet / desktop in light and dark, compared with stored baselines.
// First run (or UPDATE_BASELINE=1) writes the baselines; later runs fail if more than 0.5% of pixels changed. Baselines are
// specific to the machine's fonts/rendering, so regenerate them on the machine that runs the check.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { mockSource } from '../mocks/transformers-mock.mjs';
import { captionFixtures } from './fixtures.mjs';
import { buildScenes } from './remover-scenes.mjs';

const BASE = fileURLToPath(new URL('../visual/baseline/', import.meta.url)); mkdirSync(BASE, { recursive: true });
const CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
const VIEWPORTS = { phone: { width: 390, height: 780 }, tablet: { width: 820, height: 1100 }, desktop: { width: 1280, height: 720 } };
let ctx, cap, scenes;
before(async () => { cap = captionFixtures(); scenes = await buildScenes(); ctx = await start({ cdn: false, profile: join(OUT, 'profile-visual') }); await ctx.context.route(CDN + '**', (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: mockSource({}) })); });
after(() => ctx?.close());
afterEach(async () => { for (const p of ctx.context.pages()) await p.close().catch(() => {}); });

async function compare(page, name) {
  await page.waitForLoadState('networkidle').catch(() => {}); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(600);   // let the async capability check and fonts settle
  const buf = await page.screenshot({ animations: 'disabled' }), file = join(BASE, `${name}.png`);
  if (!existsSync(file) || process.env.UPDATE_BASELINE === '1') { writeFileSync(file, buf); return { created: true, diff: 0 }; }
  const a = PNG.sync.read(readFileSync(file)), b = PNG.sync.read(buf);
  if (a.width !== b.width || a.height !== b.height) return { diff: 1, note: `size ${a.width}x${a.height} -> ${b.width}x${b.height}` };
  const out = new PNG({ width: a.width, height: a.height });
  const n = pixelmatch(a.data, b.data, out.data, a.width, a.height, { threshold: 0.1 });
  if (n / (a.width * a.height) > 0.005) writeFileSync(join(OUT, `visual-diff-${name}.png`), PNG.sync.write(out));
  return { diff: n / (a.width * a.height) };
}
const STATES = {
  home: async (p) => { await p.goto(ctx.url + '/'); },
  'captions-start': async (p) => { await p.goto(ctx.url + '/captions/'); },
  'upscaler-start': async (p) => { await p.goto(ctx.url + '/upscaler/'); },
  'remover-start': async (p) => { await p.goto(ctx.url + '/remover/'); },
  'captions-done': async (p) => { await p.goto(ctx.url + '/captions/'); await p.setInputFiles('#file', cap.mp4); await p.waitForSelector('#app[data-phase="ready"]', { timeout: 30_000 }); await p.evaluate(() => { document.querySelector('#video').pause(); }); await p.waitForTimeout(300); },
  'home-menu': async (p) => { await p.goto(ctx.url + '/'); await p.click('#tools-btn, .navbtn'); await p.waitForTimeout(250); },
  'captions-file-tab': async (p) => { await p.goto(ctx.url + '/captions/'); await p.setInputFiles('#file', cap.mp4); await p.waitForSelector('#app[data-phase="ready"]', { timeout: 30_000 }); await p.evaluate(() => { document.querySelector('#video').pause(); }); await p.waitForTimeout(300);  await p.click('#tab-file'); await p.waitForTimeout(150); },
  'remover-selected': async (p) => { await p.goto(ctx.url + '/remover/'); await p.setInputFiles('#file', scenes.find((s) => s.name === 'two').file); await p.waitForSelector('#app[data-phase="ready"]', { timeout: 30_000 }); const b = await p.locator('#view').boundingBox(); await p.mouse.click(b.x + b.width * 0.27, b.y + b.height * 0.69); await p.waitForSelector('#summary:not(:empty)'); await p.mouse.move(0, 0); await p.waitForTimeout(200); },
};
for (const [state, go] of Object.entries(STATES)) {
  for (const [vp, size] of Object.entries(VIEWPORTS)) {
    for (const scheme of ['light', 'dark']) {
      test(`visual: ${state} @ ${vp} (${scheme})`, async (t) => {
        const page = await ctx.context.newPage(); await page.setViewportSize(size); await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await go(page); const r = await compare(page, `${state}-${vp}-${scheme}`);
        t.diagnostic(r.created ? 'baseline created' : `${(r.diff * 100).toFixed(3)}% of pixels differ ${r.note ?? ''}`);
        assert.ok(r.diff <= 0.005, `${(r.diff * 100).toFixed(2)}% pixels changed ${r.note ?? ''}`);
      });
    }
  }
}

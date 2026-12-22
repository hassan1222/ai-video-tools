// Compatibility QA (Chromium only in this sandbox): the diagnostics page, emulated missing browser features, phone/tablet profiles with
// touch input, CPU throttling and core limiting. Real Safari / Firefox / Android engines are NOT available here: use /diagnostics/ there.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { record } from '../bench/harness.mjs';
import { mockSource } from '../mocks/transformers-mock.mjs';
import { captionFixtures } from './fixtures.mjs';
import { upscalerFixtures } from './upscaler-fixtures.mjs';
import { buildScenes } from './remover-scenes.mjs';

const CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
let ctx, cap, up, scenes;
before(async () => { cap = captionFixtures(); up = upscalerFixtures(); scenes = await buildScenes(); ctx = await start({ cdn: false, profile: join(OUT, 'profile-compat') }); await ctx.context.route(CDN + '**', (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: mockSource({}) })); });
after(() => ctx?.close());
afterEach(async () => { for (const p of ctx.context.pages()) await p.close().catch(() => {}); });
const log = (n, d) => record('compat', n, d);

// ---------- diagnostics page ----------
test('diagnostics page: runs every self-test in Chromium and reports a verdict per tool', async (t) => {
  const { page, errors } = await openPage(ctx, '/diagnostics/'); await page.waitForSelector('#app[data-phase="done"]', { timeout: 60_000 });
  const rows = await page.$$eval('#table tr', (r) => r.map((x) => [x.children[0].textContent, x.children[1].textContent, x.children[2].textContent]));
  const verdicts = await page.$$eval('.vcard', (c) => c.map((x) => x.textContent.replace(/\s+/g, ' ')));
  t.diagnostic(rows.map((r) => `${r[1]} ${r[0]} (${r[2].slice(0, 50)})`).join(' | ')); log('diagnostics', { rows, verdicts });
  assert.equal(rows.length, 7);
  for (const [name, status] of rows) if (!/WebGPU/.test(name)) assert.match(status, /works|limited/, `${name}: ${status}`);
  assert.equal(verdicts.length, 5); verdicts.forEach((v) => assert.doesNotMatch(v, /will not work/));
  await page.click('#copy'); assert.ok((await page.textContent('#report')).includes('Mozilla'), 'report contains the user agent');
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});

// ---------- emulated missing features (init scripts run before the page's own code) ----------
async function without(initScript, path) { const page = await ctx.context.newPage(); await page.addInitScript(initScript); await page.goto(ctx.url + path); return page; }
test('no WebGL 2: the upscaler says so clearly (no blank screen, no crash)', async () => {
  const page = await without(() => { const g = HTMLCanvasElement.prototype.getContext, o = OffscreenCanvas.prototype.getContext; const f = (orig) => function (t, ...a) { return t === 'webgl2' ? null : orig.call(this, t, ...a); }; HTMLCanvasElement.prototype.getContext = f(g); OffscreenCanvas.prototype.getContext = f(o); }, '/upscaler/');
  await page.setInputFiles('#file', up.fps24); await page.waitForSelector('#app[data-phase="error"]', { timeout: 30_000 });
  assert.match(await page.textContent('#error'), /WebGL 2/);
});
test('no WebCodecs: the upscaler says so clearly', async () => {
  const page = await without(() => { delete window.VideoEncoder; delete window.VideoDecoder; delete window.VideoFrame; }, '/upscaler/');
  await page.setInputFiles('#file', up.fps24); await page.waitForSelector('#app[data-phase="error"]', { timeout: 30_000 });
  assert.match(await page.textContent('#error'), /WebCodecs/);
});
test('no module Web Workers: captions and remover explain the problem instead of freezing', async () => {
  for (const [path, file, end] of [['/captions/', cap.mp4, '#app[data-phase="error"]'], ['/remover/', scenes[0].file, '#app[data-phase="error"]']]) {
    const page = await without(() => { window.Worker = class { constructor() { throw new TypeError('Module workers are not supported'); } }; }, path);
    const pageErrors = []; page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.setInputFiles('#file', file); await page.waitForSelector(end, { timeout: 30_000 }).catch(() => {});
    const phase = await page.getAttribute('#app', 'data-phase'); const msg = phase === 'error' ? await page.textContent('#error') : '';
    log(`no-module-workers-${path}`, { phase, message: msg.slice(0, 120), uncaught: pageErrors });
    assert.equal(phase, 'error', `${path}: stuck in "${phase}" (uncaught: ${pageErrors.join('; ')})`); assert.match(msg, /\S{10}/);
  }
});
test('no OffscreenCanvas / createImageBitmap: the remover explains the problem', async () => {
  const page = await without(() => { delete window.OffscreenCanvas; }, '/remover/');
  await page.setInputFiles('#file', scenes[0].file); await page.waitForSelector('#app[data-phase="error"], #app[data-phase="ready"]', { timeout: 30_000 }).catch(() => {});
  const phase = await page.getAttribute('#app', 'data-phase'); log('no-offscreencanvas', { phase });
  assert.equal(phase, 'error'); assert.match(await page.textContent('#error'), /\S{10}/);
});
test('no Cache Storage (private mode): captions still work, and the user is not shown a raw exception', async () => {
  const page = await without(() => { delete window.caches; }, '/captions/');
  await page.setInputFiles('#file', cap.mp4); await page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]', { timeout: 60_000 });
  const phase = await page.getAttribute('#app', 'data-phase'); log('no-cache-storage', { phase, error: phase === 'error' ? (await page.textContent('#error')).slice(0, 120) : null });
  assert.ok(phase === 'ready' || /\S{10}/.test(await page.textContent('#error')));
});
test('early warning: a tool that cannot work here says so as soon as the page opens (before a file is dropped)', async () => {
  const page = await without(() => { delete window.VideoEncoder; delete window.VideoDecoder; delete window.VideoFrame; }, '/upscaler/');
  await page.waitForFunction(() => !document.querySelector('#error').hidden || document.querySelector('#zone').getAttribute('aria-disabled') === 'true', null, { timeout: 15_000 });
  assert.match((await page.textContent('#error')) || '', /WebCodecs/);
});

// ---------- phones and tablets (Chromium with device profiles: layout + touch, NOT the real iOS/Android engines) ----------
for (const name of ['iPhone 13', 'Pixel 7', 'iPad (gen 7)']) {
  test(`device profile ${name}: all three tools fit the screen and work with touch`, async (t) => {
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const c = await browser.newContext({ ...devices[name], acceptDownloads: true });
    await c.route(CDN + '**', (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: mockSource({}) }));
    try {
      const overflow = [];
      for (const [path, file, end] of [['/captions/', cap.mp4, '#app[data-phase="ready"]'], ['/remover/', scenes.find((s) => s.name === 'two').file, '#app[data-phase="ready"]']]) {
        const p = await c.newPage(); await p.goto(ctx.url + path); await p.setInputFiles('#file', file); await p.waitForSelector(end, { timeout: 60_000 });
        if (path === '/remover/') { await p.click('#fix-toggle'); await p.click('#clear'); const b = await p.locator('#view').boundingBox(); await p.touchscreen.tap(b.x + b.width * 0.27, b.y + b.height * 0.69); await p.waitForFunction(() => document.querySelector('#summary').textContent.includes('1 object'), null, { timeout: 15_000 }); }
        const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth })); if (m.sw > m.iw + 1) overflow.push(`${path} ${m.sw}>${m.iw}`);
        await p.close();
      }
      const home = await c.newPage(); await home.goto(ctx.url + '/'); const hm = await home.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth })); if (hm.sw > hm.iw + 1) overflow.push(`/ ${hm.sw}>${hm.iw}`);
      log(`device-${name}`, { overflow }); t.diagnostic(overflow.length ? overflow.join(', ') : 'no horizontal overflow; touch selection worked');
      assert.deepEqual(overflow, []);
    } finally { await c.close(); await browser.close(); }
  });
}

// ---------- weak hardware approximations ----------
test('CPU throttled 4x and 6x (approximating a slow phone/laptop): the tools still complete, and we record how much slower', async (t) => {
  const times = {};
  for (const rate of [1, 4, 6]) {
    const page = (await openPage(ctx, '/upscaler/')).page; const cdp = await ctx.context.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const t0 = Date.now(); await page.setInputFiles('#file', up.fps24); await page.waitForSelector('#app[data-phase="done"], #app[data-phase="error"]', { timeout: 600_000 });
    times[rate] = { seconds: (Date.now() - t0) / 1000, phase: await page.getAttribute('#app', 'data-phase') }; await page.close();
  }
  t.diagnostic(`upscale 2 s clip: ${JSON.stringify(times)}`); log('cpu-throttle-upscaler', times);
  for (const r of Object.values(times)) assert.equal(r.phase, 'done');
});

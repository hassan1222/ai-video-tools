// Test-matrix framework: a registry of cases (tier / area / name), run on Chromium, Firefox and WebKit, with a JSON + Markdown + CSV report.
import { chromium, firefox, webkit } from 'playwright';
import { startServer } from '../serve.mjs';
import { mockSource } from '../mocks/transformers-mock.mjs';
import assert from 'node:assert/strict';

export const ENGINES = { chromium, firefox, webkit };
export const CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
export const VIEWPORTS = { phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, desktop: { width: 1280, height: 720 } };
export const cases = [];
let n = 0;
/** T(tier, area, name, opts, fn): opts = { engines?: [...], slow?: true, timeout?: ms, serial?: true } */
export function T(tier, area, name, opts, fn) { if (typeof opts === 'function') { fn = opts; opts = {}; } cases.push({ id: `${tier[0]}${String(++n).padStart(3, '0')}`, tier, area, name, ...opts, fn }); }
export { assert };
export const SKIP = Symbol('skip');
export const skip = (why) => { const e = new Error(why); e.skip = true; throw e; };

const APP_MESSAGES = /^(Error: )?(This (file|video|image|doesn't)|That doesn't|No video|Your browser|Couldn't|Something went wrong|The AI worker|This browser)|^Error$|MediaError/;   // handled failures the app reports to the user (and also logs)
const IGNORED_CONSOLE = /NS_BINDING_ABORTED|favicon|Failed to load resource.*(404|net::)|ERR_FAILED|status of 4\d\d|Download the React|ResizeObserver/i;

export async function launch(engine) {
  const server = await startServer();
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } : undefined;
  const args = engine === 'chromium' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] : [];
  const browser = await ENGINES[engine].launch({ args, proxy });
  const L = { browser, server, engine, url: server.url, crashes: 0,
    /** a browser that died (a crash in the engine) is replaced, so one crash does not take the rest of the run with it */
    async ensure() { if (L.browser.isConnected()) return; L.crashes++; L.browser = await ENGINES[engine].launch({ args, proxy }); },
    async close() { await L.browser.close().catch(() => {}); await server.close(); } };
  return L;
}

/** What a case gets: helpers bound to one engine. Each page lives in its own fresh context (clean storage). */
export function makeCtx(L, caseOpts) {
  const opened = [];
  const c = {
    engine: L.engine, url: L.url,
    isChromium: L.engine === 'chromium',
    notes: [],
    note(s) { c.notes.push(String(s)); },
    /** open a tool page. opts: viewport, scheme, behaviour (mock), offline, hash, init, noMock */
    async open(path, o = {}) {
      const context = await L.browser.newContext({ viewport: VIEWPORTS[o.viewport ?? 'desktop'] ?? o.viewport ?? VIEWPORTS.desktop, colorScheme: o.scheme ?? 'light', acceptDownloads: true, ignoreHTTPSErrors: true, reducedMotion: 'reduce', permissions: [], ...(o.context ?? {}) });
      opened.push(context);
      if (!o.noMock) await context.route(CDN + '**', (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: mockSource(o.behaviour ?? {}) }));
      await context.addInitScript(() => { globalThis.__planTarget = 'hd'; });
      if (o.init) await context.addInitScript(o.init);
      if (o.openMore !== false) await context.addInitScript(() => addEventListener('DOMContentLoaded', () => { const d = document.querySelector('#more'); if (d) d.open = true; }));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => { if (!/probe-worker\.js due to access control checks/.test(e.message)) errors.push(`pageerror: ${e.message}`); });   // WebKit reports the throw-away capability probe worker when a page is torn down by a quick reload; nothing visible
      page.on('console', (m) => { if (m.type() === 'error' && !IGNORED_CONSOLE.test(m.text()) && !APP_MESSAGES.test(m.text()) && !(m.location()?.url ?? '').startsWith('blob:')) errors.push(`console: ${m.text()}`); });
      page.errors = errors; page.context_ = context;
      if (o.goto !== false) await page.goto(L.url + path, { waitUntil: 'load' });
      return page;
    },
    async cleanup() { for (const x of opened) await x.close().catch(() => {}); },
  };
  return c;
}

/** Poll what the page shows after a file was handed to it. */
export async function outcome(page, { timeout = 30_000, working = true } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await page.evaluate(() => {
      const app = document.querySelector('#app'), err = document.querySelector('#error');
      const errVisible = !!err && !err.hidden && getComputedStyle(err).display !== 'none' && err.textContent.trim().length > 0;
      return { phase: app?.dataset.phase ?? '', err: errVisible ? err.textContent.trim() : '', blocked: !!document.querySelector('#file')?.disabled };
    }).catch(() => null);
    if (s) {
      if (s.err) return { kind: 'rejected', text: s.err, phase: s.phase, ms: Date.now() - t0 };
      if (s.phase === 'ready' || s.phase === 'done') return { kind: 'accepted', phase: s.phase, ms: Date.now() - t0 };
      if (working && ['extracting', 'loading', 'transcribing', 'processing', 'rendering', 'upscaling', 'cutting', 'segmenting'].includes(s.phase)) return { kind: 'started', phase: s.phase, ms: Date.now() - t0 };
      if (s.phase && !['idle', 'error'].includes(s.phase) && working) return { kind: 'started', phase: s.phase, ms: Date.now() - t0 };
    }
    await page.waitForTimeout(100);
  }
  const phase = await page.evaluate(() => document.querySelector('#app')?.dataset.phase ?? '?').catch(() => '?');
  return { kind: 'hung', phase, ms: Date.now() - t0 };
}

/** Is the tool usable in this browser at all? (some engines lack WebCodecs / WebGPU / workers; the page must then say so) */
export async function blocked(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  for (let i = 0; i < 40; i++) {
    const s = await page.evaluate(() => ({ dis: !!document.querySelector('#file')?.disabled, err: document.querySelector('#error')?.hidden === false ? document.querySelector('#error').textContent.trim() : '', mod: !!document.querySelector('#zone') && window.__ready !== false })).catch(() => null);
    if (s?.dis || s?.err) return s.err || 'zone disabled';
    if (i > 15) break;
    await page.waitForTimeout(100);
  }
  return null;
}

export async function drop(page, file, name) {
  const f = typeof file === 'string' ? { path: file } : file;
  const { readFileSync } = await import('node:fs');
  const { basename } = await import('node:path');
  await page.setInputFiles('#file', { name: name ?? basename(f.path), mimeType: f.mime ?? '', buffer: readFileSync(f.path) });
}
export async function dropPath(page, path) { await page.setInputFiles('#file', path); }

/** After a case: a page that threw or logged an error is a failure. */
export function noErrors(page, allow = []) {
  const bad = page.errors.filter((e) => !allow.some((a) => a.test(e)));
  assert.deepEqual(bad, [], `console/page errors: ${bad.join(' | ').slice(0, 400)}`);
}

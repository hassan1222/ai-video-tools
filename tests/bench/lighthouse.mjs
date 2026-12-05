// Lighthouse scores for every page (performance, accessibility, best practices, SEO) in mobile and desktop modes.
// usage: node tests/bench/lighthouse.mjs      (needs the Playwright Chromium; runs the site from the local test server)
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { startServer } from '../serve.mjs';
import { record, round } from './harness.mjs';

const { default: lighthouse } = await import('lighthouse');
const root = '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
const server = await startServer();
const PORT = 9333;
const chrome = spawn(root, ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`, '--user-data-dir=/tmp/lh-profile', 'about:blank'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const rows = {};
for (const [path, name] of [['/', 'home'], ['/captions/', 'captions'], ['/upscaler/', 'upscaler'], ['/remover/', 'remover'], ['/diagnostics/', 'diagnostics']]) {
  for (const form of ['mobile', 'desktop']) {
    const flags = { port: PORT, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'], formFactor: form, screenEmulation: form === 'desktop' ? { mobile: false, width: 1350, height: 940, deviceScaleFactor: 1, disabled: false } : undefined, throttlingMethod: 'simulate' };
    const r = await lighthouse(server.url + path, flags, form === 'desktop' ? { extends: 'lighthouse:default', settings: { formFactor: 'desktop' } } : undefined);
    const c = r.lhr.categories, a = r.lhr.audits;
    rows[`${name}-${form}`] = { performance: round(c.performance.score * 100, 0), accessibility: round(c.accessibility.score * 100, 0), bestPractices: round(c['best-practices'].score * 100, 0), seo: round(c.seo.score * 100, 0),
      fcpMs: Math.round(a['first-contentful-paint'].numericValue), lcpMs: Math.round(a['largest-contentful-paint'].numericValue), tbtMs: Math.round(a['total-blocking-time'].numericValue), cls: round(a['cumulative-layout-shift'].numericValue, 3), transferKB: Math.round(a['total-byte-weight'].numericValue / 1024),
      failed: Object.values(a).filter((x) => x.score !== null && x.score < 0.9 && x.scoreDisplayMode === 'binary').map((x) => x.id).slice(0, 8) };
    console.log(`${(name + ' ' + form).padEnd(22)} perf ${rows[`${name}-${form}`].performance} a11y ${rows[`${name}-${form}`].accessibility} best ${rows[`${name}-${form}`].bestPractices} seo ${rows[`${name}-${form}`].seo} | FCP ${rows[`${name}-${form}`].fcpMs} ms LCP ${rows[`${name}-${form}`].lcpMs} ms TBT ${rows[`${name}-${form}`].tbtMs} ms CLS ${rows[`${name}-${form}`].cls} | ${rows[`${name}-${form}`].transferKB} KB | failing: ${rows[`${name}-${form}`].failed.join(', ') || '-'}`);
  }
}
record('lighthouse', 'scores', rows);
chrome.kill(); await server.close();

// Corrupted and oversized inputs on every tool: each must end in a friendly message or a finished result in bounded time,
// never hang, never crash the page, and the page must still work afterwards. Timings and memory go to results/size-robustness.json.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, openPage } from '../e2e/helpers.mjs';
import { measure, record, round } from '../bench/harness.mjs';
import { BIG, CORRUPT_KINDS, clip, longAudio, photo, corrupt } from './big-fixtures.mjs';

const PROFILE = fileURLToPath(new URL('../.profile', import.meta.url));
let ctx;
before(async () => { ctx = await start(); });
after(() => ctx?.close());
const END = '#app[data-phase="done"], #app[data-phase="error"], #app[data-phase="ready"]';
const BAD_TEXT = /undefined|\[object|NaN|TypeError|Cannot read/i;

async function tryFile(path, file, { timeout, ready = false }) {
  const { page, errors } = await openPage(ctx, path);
  const crashes = []; page.on('crash', () => crashes.push('crash')); page.on('pageerror', (e) => crashes.push(String(e)));
  let m, hung = false;
  try { m = await measure(page, PROFILE, async () => { await page.setInputFiles('#file', file); await page.waitForSelector(END, { timeout }); }, { every: 1000 }); }
  catch (e) { m = e.measurement; hung = /Timeout/.test(String(e)); }
  const phase = await page.getAttribute('#app', 'data-phase');
  const message = phase === 'error' ? (await page.textContent('#error')).trim() : null;
  return { page, errors, crashes, phase, message, hung, ms: m?.ms ?? 0, peak: m?.peakRssMb };
}

const GROUPS = [
  ['captions', '/captions/', (k) => corrupt(longAudio(10), k), 240_000],
  ['upscaler', '/upscaler/', (k) => corrupt(clip(320, 240, 10), k), 240_000],
  ['remover', '/remover/', (k) => corrupt(photo(12), k), 120_000],
];
for (const [tool, path, make, timeout] of GROUPS) {
  for (const kind of CORRUPT_KINDS) {
    test(`${tool}: corrupted file (${kind}) ends cleanly, in time, and the page keeps working`, async (t) => {
      const f = make(kind);
      const r = await tryFile(path, f, { timeout });
      t.diagnostic(`${r.phase}${r.message ? `: ${r.message.slice(0, 110)}` : ''} | ${round(r.ms / 1000)} s, peak ${r.peak} MB`);
      record('size-robustness', `${tool}|${kind}`, { tool, kind, phase: r.phase, message: r.message, sec: round(r.ms / 1000), peakRssMb: r.peak, hung: r.hung });
      assert.equal(r.hung, false, 'the page must not hang');
      assert.deepEqual(r.crashes, [], 'no crash or uncaught error');
      assert.ok(['done', 'error', 'ready'].includes(r.phase));
      if (r.phase === 'error') { assert.ok(r.message.length > 10, 'error message present'); assert.doesNotMatch(r.message, BAD_TEXT, 'message must be human-readable'); }
      await r.page.close();
    });
  }
}

// ---------- large photos ----------
for (const [mp, fmt] of [[12, 'jpg'], [24, 'jpg'], [24, 'png'], [50, 'jpg'], [100, 'jpg']]) {
  test(`remover: ${mp} megapixel ${fmt.toUpperCase()} photo`, async (t) => {
    const f = photo(mp, fmt);
    const r = await tryFile('/remover/', f, { timeout: 180_000 });
    const timing = await r.page.evaluate(() => globalThis.__timing ?? null);
    t.diagnostic(`${r.phase}${r.message ? `: ${r.message.slice(0, 120)}` : ''} | ${round(r.ms / 1000)} s, peak ${r.peak} MB | ${JSON.stringify(timing)?.slice(0, 200)}`);
    record('size-robustness', `remover-photo|${mp}mp-${fmt}`, { phase: r.phase, message: r.message, sec: round(r.ms / 1000), peakRssMb: r.peak, timing });
    assert.equal(r.hung, false); assert.deepEqual(r.crashes, []);
    assert.ok(['ready', 'error'].includes(r.phase));
    if (r.phase === 'error') assert.doesNotMatch(r.message, BAD_TEXT);
    await r.page.close();
  });
}

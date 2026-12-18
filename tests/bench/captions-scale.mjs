// Size-scaling benchmark for captions: node tests/bench/captions-scale.mjs <file> [workers] [label]
// Drops the file on the real page, records wall time, stage split, worker count, peak memory and the transcript.
import { writeFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, openPage } from '../e2e/helpers.mjs';
import { measure, record, round } from './harness.mjs';

const [file, workers = '', label = ''] = process.argv.slice(2);
const PROFILE = fileURLToPath(new URL('../.profile', import.meta.url));
const ctx = await start();
const { page } = await openPage(ctx, `/captions/${workers ? `?workers=${workers}` : ''}`);
const size = statSync(file).size;
let m, err = null;
try {
  m = await measure(page, PROFILE, async () => {
    await page.setInputFiles('#file', file);
    await page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]', { timeout: 4 * 3600_000 });
  }, { every: 1000 });
} catch (e) { err = e; m = e.measurement; }
const phase = await page.getAttribute('#app', 'data-phase');
const timing = await page.evaluate(() => globalThis.__timing ?? null);
const cues = phase === 'ready' ? await page.$$eval('#cues .t', (e) => e.map((x) => x.textContent.replace(/\n/g, ' '))) : [];
const text = cues.join(' ');
const out = { file: basename(file), mb: round(size / 1e6), workers: workers || 'auto', phase, wallSec: round(m.ms / 1000), ...timing, audioSec: timing?.audioSec && round(timing.audioSec),
  rtf: timing ? round(timing.transcribeSec / timing.audioSec, 3) : null, words: text.split(/\s+/).filter(Boolean).length, cues: cues.length, peakRssMb: m.peakRssMb, peakHeapMb: m.peakHeapMb, error: phase === 'error' ? await page.textContent('#error') : err?.message };
console.log(JSON.stringify(out));
record('scale-captions', `${basename(file)}|w=${workers || 'auto'}${label}`, out);
writeFileSync(join(fileURLToPath(new URL('./results/', import.meta.url)), `scale-${basename(file)}-w${workers || 'auto'}${label}.txt`), text);
await ctx.close(); process.exit(0);

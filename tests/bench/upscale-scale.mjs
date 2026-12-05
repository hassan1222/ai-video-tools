// Size-scaling benchmark for the upscaler: node tests/bench/upscale-scale.mjs <file> [disk=1|0]
// Real page, real file: wall time, fps, share of time in the GPU step vs decode+encode, peak browser memory, output size.
import { statSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, openPage, ffprobe } from '../e2e/helpers.mjs';
import { measure, record, round } from './harness.mjs';

const [file, disk = '1'] = process.argv.slice(2);
const PROFILE = fileURLToPath(new URL('../.profile', import.meta.url));
const info = ffprobe(file); const v = info.streams.find((s) => s.codec_type === 'video');
const ctx = await start(); const { page } = await openPage(ctx, `/upscaler/${disk === '0' ? '?disk=0' : ''}`);
let m, err;
try {
  m = await measure(page, PROFILE, async () => {
    await page.setInputFiles('#file', file);
    await page.waitForSelector('#app[data-phase="done"], #app[data-phase="error"]', { timeout: 6 * 3600_000 });
  }, { every: 1000 });
} catch (e) { err = e; m = e.measurement; }
const phase = await page.getAttribute('#app', 'data-phase');
const perf = await page.evaluate(() => ({ frames: globalThis.__perf?.frames, processMs: globalThis.__perf?.processMs, res: globalThis.__lastResult }));
const wall = m.ms / 1000;
const out = { file: basename(file), mb: round(statSync(file).size / 1e6), src: `${v.width}x${v.height}`, srcSec: round(Number(info.format.duration)), disk, phase, wallSec: round(wall), frames: perf.frames,
  fps: round(perf.frames / wall), xRealtime: round(Number(info.format.duration) / wall, 2), gpuStepShare: perf.processMs ? round((perf.processMs / 1000) / wall, 2) : null,
  out: perf.res && `${perf.res.width}x${perf.res.height} ${perf.res.codec}`, outMb: perf.res && round(perf.res.bytes / 1e6), stored: perf.res?.stored, peakRssMb: m.peakRssMb, peakHeapMb: m.peakHeapMb, error: phase === 'error' ? await page.textContent('#error') : err?.message };
console.log(JSON.stringify(out));
record('scale-upscaler', `${basename(file)}|disk=${disk}`, out);
await ctx.close(); process.exit(0);

// Remover quality vs ground truth (IoU + boundary F-score) and the time breakdown by stage.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { record, round, systemInfo } from './harness.mjs';
import { iou, boundaryF } from '../qa/metrics.mjs';
import { buildScenes, W, H } from '../qa/remover-scenes.mjs';

const scenes = await buildScenes();
const ctx = await start();
const decodeAlpha = (f) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e9 }).stdout; return Uint8Array.from({ length: r.length / 4 }, (_, i) => r[i * 4 + 3]); };
const rows = [], timings = {};
const { page, errors } = await openPage(ctx, '/remover/');
for (const sc of scenes) {
  await page.evaluate(() => { globalThis.__timing = []; document.querySelector('#app').dataset.phase = 'idle'; });
  await page.setInputFiles('#file', sc.file);
  await page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]', { timeout: 300000 });
  if (await page.getAttribute('#app', 'data-phase') === 'error') { console.log(sc.name, 'ERROR', await page.textContent('#error')); continue; }
  if (await page.isVisible('#fix-toggle')) { await page.click('#fix-toggle'); await page.click('#clear'); }      // start from a blank slate: this measures clicks
  const box = await page.locator('#view').boundingBox();
  const union = new Uint8Array(W * H);
  for (const o of sc.objects) {
    const m = readFileSync(o.mask); m.forEach((v, i) => { if (v) union[i] = 1; });
    await page.mouse.click(box.x + (o.click[0] / W) * box.width, box.y + (o.click[1] / H) * box.height);
    await page.waitForSelector('#app[data-phase="ready"]');
  }
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const out = join(OUT, `rm-${sc.name}.png`); await dl.saveAs(out);
  const pred = decodeAlpha(out), pb = pred.map((a) => (a > 127 ? 1 : 0));
  const bf = boundaryF(pb, union, W, H, 2), bf1 = boundaryF(pb, union, W, H, 1);
  const t = await page.evaluate(() => globalThis.__timing);
  rows.push({ name: sc.name, desc: sc.desc, objects: sc.objects.length, iou: iou(pb, union), boundaryF2: bf.f, boundaryF1: bf1.f, precision: bf.precision, recall: bf.recall });
  timings[sc.name] = t;
  console.log(`${sc.name.padEnd(12)} IoU ${(100 * rows.at(-1).iou).toFixed(1).padStart(5)}%  boundary-F(2px) ${(100 * bf.f).toFixed(1).padStart(5)}%  (P ${(100 * bf.precision).toFixed(0)}% R ${(100 * bf.recall).toFixed(0)}%)  — ${sc.desc}`);
}
const first = Object.values(timings)[0] ?? [];
const sum = (name) => { const v = Object.values(timings).flat().filter((e) => e.name === name).map((e) => e.ms); return v.length ? round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
const stages = [...new Set(Object.values(timings).flat().map((e) => e.name))];
console.log('\nMean time per stage across scenes (ms):');
const table = Object.fromEntries(stages.map((n) => [n, sum(n)]));
for (const [n, v] of Object.entries(table)) console.log('  ' + n.padEnd(52), String(v).padStart(8));
record('remover-quality', 'groundTruth', { rows, stageMsMean: table, meanIoU: round(100 * rows.reduce((a, r) => a + r.iou, 0) / rows.length), consoleErrors: errors.filter((e) => !/\[W:onnxruntime|favicon/i.test(e)) });
await ctx.close();

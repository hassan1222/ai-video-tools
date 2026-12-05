// For the hard scenes: does stepping Smaller / Larger through SAM's 3 candidate masks find the object? Best IoU over the 3 steps.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { record } from './harness.mjs';
import { iou, boundaryF } from '../qa/metrics.mjs';
import { buildScenes, W, H } from '../qa/remover-scenes.mjs';

const scenes = await buildScenes(); const ctx = await start(); const { page } = await openPage(ctx, '/remover/');
const decodeAlpha = (f) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e9 }).stdout; return Uint8Array.from({ length: r.length / 4 }, (_, i) => (r[i * 4 + 3] > 127 ? 1 : 0)); };
const out = {};
for (const sc of scenes) {
  await page.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; });
  await page.setInputFiles('#file', sc.file); await page.waitForSelector('#app[data-phase="ready"]', { timeout: 300000 });
  const box = await page.locator('#view').boundingBox(); const gt = new Uint8Array(W * H);
  for (const o of sc.objects) { readFileSync(o.mask).forEach((v, i) => { if (v) gt[i] = 1; }); await page.mouse.click(box.x + (o.click[0] / W) * box.width, box.y + (o.click[1] / H) * box.height); await page.waitForSelector('#app[data-phase="ready"]'); }
  const scores = [];
  // walk to the smallest, then record each size up to the largest
  while (await page.isEnabled('#smaller')) await page.click('#smaller');
  for (let k = 0; k < 3; k++) {
    const f = join(OUT, `steps-${sc.name}-${k}.png`); const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); await dl.saveAs(f);
    const pred = decodeAlpha(f); scores.push({ step: ['smallest', 'middle', 'largest'][k], iou: +(100 * iou(pred, gt)).toFixed(1), boundaryF: +(100 * boundaryF(pred, gt, W, H, 2).f).toFixed(1) });
    if (await page.isEnabled('#larger')) await page.click('#larger'); else break;
  }
  const best = scores.reduce((a, b) => (b.iou > a.iou ? b : a));
  out[sc.name] = { scores, best: best.step, bestIoU: best.iou };
  console.log(sc.name.padEnd(12), scores.map((s) => `${s.step}: IoU ${s.iou}%`).join('  |  '), '  -> best', best.step);
}
record('remover-quality', 'bestOfThreeSizes', out);
await ctx.close();

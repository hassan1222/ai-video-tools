// Face Blur on real videos: how many people are found, how long scanning and exporting take, and whether the output is correct.
// Usage: node tests/bench/face-blur-bench.mjs <video> [video...]
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { join } from 'node:path';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const ctx = await start({ profile: join(OUT, 'profile-facebench') });
for (const file of process.argv.slice(2)) {
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
  const { page, errors } = await openPage(ctx, '/face-blur/'); page.setDefaultTimeout(0);
  const t0 = Date.now();
  await page.setInputFiles('#file', file);
  await page.waitForSelector('#app[data-phase="ready"], #error:not([hidden])', { timeout: 0 });
  const scan = (Date.now() - t0) / 1000;
  if (await page.isVisible('#error')) { console.log(file, 'ERROR', await page.textContent('#error')); continue; }
  const people = await page.evaluate(() => globalThis.__faceblur.tracks.map((k) => ({ from: +k.first.toFixed(1), to: +k.last.toFixed(1), n: k.samples.length })));
  const groups = await page.evaluate(() => globalThis.__faceblur.groups.map((g) => g.ids.length));
  console.log(`${file.split('/').pop()}: ${dur.toFixed(0)} s video, scan ${scan.toFixed(0)} s (${(dur / scan).toFixed(1)}x real time), ${people.length} tracks -> ${groups.length} groups (tracks per group: ${groups.slice(0, 20)})`, JSON.stringify(people.slice(0, 12)));
  const t1 = Date.now();
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 0 }), page.click('#save')]);
  const out = await d.path(); const exp = (Date.now() - t1) / 1000;
  const vd = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]).toString());
  const audio = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', out]).toString().trim();
  console.log(`  export ${exp.toFixed(0)} s (${(dur / exp).toFixed(1)}x real time), output ${(statSync(out).size / 1e6).toFixed(0)} MB, ${vd.toFixed(1)} s, audio ${audio || 'none'}, errors ${JSON.stringify(errors.filter((e) => !/favicon/.test(e)))}`);
  writeFileSync(`/tmp/aud/real/out-${file.split('/').pop()}`, readFileSync(out));
  await page.close();
}
await ctx.close();

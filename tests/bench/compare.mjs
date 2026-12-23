// Compare the latest benchmark results with the stored baseline and fail when something got worse.
// usage: node tests/bench/compare.mjs [--update]     (--update stores the current results as the new baseline;
// accuracy and picture quality only, because speed and memory depend on the machine. Add --speed to store those too.)
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('.', import.meta.url)), RES = join(DIR, 'results'), BASE = join(DIR, 'baseline');
mkdirSync(BASE, { recursive: true });
const SPEED = /^(realTimeFactor|peakRssMb)$/;
if (process.argv.includes('--update')) {
  for (const f of ['wer', 'upscale-quality', 'remover-quality']) {
    const d = JSON.parse(readFileSync(join(RES, `${f}.json`), 'utf8'));
    writeFileSync(join(BASE, `${f}.json`), JSON.stringify(d, (k, v) => (SPEED.test(k) && !process.argv.includes('--speed') ? undefined : v), 2));
  }
  console.log('baseline updated'); process.exit(0);
}

// path inside results/<file>.json -> rule. "lowerIsBetter": regression if value rises by more than tol (relative); "higherIsBetter": drops by more than tol (absolute)
const RULES = [
  ['wer', '*.corpusWER', 'lowerAbs', 2, 'word error rate (points)'], ['wer', '*.realTimeFactor', 'lowerRel', 0.3, 'transcription speed'], ['wer', '*.peakRssMb', 'lowerRel', 0.3, 'peak memory'],
  ['upscale-quality', 'groundTruth2x.summary.*.psnr', 'higherAbs', 0.5, 'PSNR (dB)'], ['upscale-quality', 'groundTruth2x.summary.*.ssim', 'higherAbs', 0.01, 'SSIM'],
  ['remover-quality', 'groundTruth.meanIoU', 'higherAbs', 2, 'mean IoU (points)'],
];
const get = (o, path) => { const parts = path.split('.'); const walk = (x, i) => (i === parts.length ? [[[], x]] : parts[i] === '*' ? Object.entries(x ?? {}).flatMap(([k, v]) => walk(v, i + 1).map(([p, val]) => [[k, ...p], val])) : walk(x?.[parts[i]], i + 1)); return walk(o, 0); };
let failures = 0, checked = 0;
for (const [file, path, kind, tol, label] of RULES) {
  const cur = join(RES, `${file}.json`), base = join(BASE, `${file}.json`);
  if (!existsSync(cur) || !existsSync(base)) continue;
  const a = JSON.parse(readFileSync(cur, 'utf8')), b = JSON.parse(readFileSync(base, 'utf8'));
  for (const [key, now] of get(a, path)) {
    const was = get(b, path).find(([k]) => k.join('.') === key.join('.'))?.[1];
    if (typeof now !== 'number' || typeof was !== 'number') continue;
    checked++;
    const bad = kind === 'lowerAbs' ? now > was + tol : kind === 'lowerRel' ? now > was * (1 + tol) : now < was - tol;
    if (bad) { failures++; console.log(`REGRESSION ${file} ${key.join('.')}: ${label} ${was} -> ${now}`); }
  }
}
console.log(`${checked} metrics compared, ${failures} regression(s)`);
if (!checked) console.log('Nothing to compare: the results or tests/bench/baseline are missing.');
process.exit(failures || !checked ? 1 : 0);

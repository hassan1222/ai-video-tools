// Runs every QA suite one after another (never in parallel: timings and memory numbers must not disturb each other),
// records pass/fail/duration per suite to tests/bench/results/suites.json.
// usage: node tests/qa/run-all.mjs [suite-name ...]     e.g.  node tests/qa/run-all.mjs unit mocked csp
import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const OUT = join(ROOT, 'tests/bench/results'); mkdirSync(OUT, { recursive: true });
const T = (f) => ['node', '--test', '--test-concurrency=1', '--test-timeout=1800000', f];
const SUITES = {
  unit: ['node', '--test', 'tests/unit/*.test.js'],
  mocked: T('tests/qa/mocked.test.mjs'),
  csp: T('tests/qa/csp.test.mjs'),
  e2e: ['node', '--test', '--test-concurrency=1', '--test-timeout=900000', 'tests/e2e/captions.test.mjs', 'tests/e2e/upscaler.test.mjs', 'tests/e2e/remover.test.mjs', 'tests/e2e/upscaler-4k.test.mjs'],
  'captions-qa': T('tests/qa/captions-qa.test.mjs'),
  'upscaler-qa': T('tests/qa/upscaler-qa.test.mjs'),
  'remover-qa': T('tests/qa/remover-qa.test.mjs'),
  privacy: T('tests/qa/privacy-security.test.mjs'),
  supply: T('tests/qa/supply-chain.test.mjs'),
  a11y: T('tests/qa/a11y.test.mjs'),
  'subtitles-qa': T('tests/qa/subtitles-qa.test.mjs'),
  'subtitles-robust': T('tests/qa/subtitles-robust.test.mjs'),
  'subtitles-anim': T('tests/qa/subtitles-anim.test.mjs'),
  compat: T('tests/qa/compat.test.mjs'),
  visual: T('tests/qa/visual.test.mjs'),
};
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SUITES);
const file = join(OUT, 'suites.json'), all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
for (const name of wanted) {
  const cmd = SUITES[name]; if (!cmd) { console.log('unknown suite', name); continue; }
  const t0 = Date.now();
  const r = spawnSync(cmd[0], cmd.slice(1), { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9, shell: cmd.some((x) => x.includes('*')) });
  const out = (r.stdout ?? '') + (r.stderr ?? ''), n = (k) => Number(new RegExp(`^# ${k} (\\d+)`, 'm').exec(out)?.[1] ?? 0);
  const sum = ['tests', 'pass', 'fail'].map((k) => [...out.matchAll(new RegExp(`^# ${k} (\\d+)`, 'gm'))].reduce((a, m) => a + Number(m[1]), 0));
  const failed = [...out.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]);
  all[name] = { tests: sum[0], pass: sum[1], fail: sum[2], seconds: Math.round((Date.now() - t0) / 1000), failed, at: new Date().toISOString() };
  console.log(`${name.padEnd(12)} ${String(sum[1]).padStart(4)}/${String(sum[0]).padEnd(4)} passed  ${all[name].seconds}s${failed.length ? '  FAILED: ' + failed.slice(0, 4).join(' | ') : ''}`);
  writeFileSync(file, JSON.stringify(all, null, 2));
}

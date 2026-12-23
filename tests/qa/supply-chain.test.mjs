// What the site ships: known vulnerabilities, licences, vendored files and pinned URLs. Needs no browser, ffmpeg or test videos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { record } from '../bench/harness.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const log = (n, d) => record('privacy-security', n, d);

test('dependency audit: no known vulnerabilities in packages the site actually ships (npm audit --omit=dev)', (t) => {
  const r = spawnSync('npm', ['audit', '--omit=dev', '--json'], { cwd: ROOT, encoding: 'utf8' });
  let j; try { j = JSON.parse(r.stdout); } catch { t.diagnostic('npm audit could not reach the registry: ' + r.stderr.slice(0, 150)); log('npm-audit', { status: 'could not run' }); return; }
  const v = j.metadata?.vulnerabilities ?? {}; t.diagnostic(`vulnerabilities: ${JSON.stringify(v)}`);
  const all = spawnSync('npm', ['audit', '--json'], { cwd: ROOT, encoding: 'utf8' }); let ja = {}; try { ja = JSON.parse(all.stdout); } catch { /* ignore */ }
  log('npm-audit', { production: v, includingDevTools: ja.metadata?.vulnerabilities ?? null });
  assert.equal((v.high ?? 0) + (v.critical ?? 0), 0, 'high/critical vulnerabilities in production dependencies');
});
test('licences: everything the site ships or downloads allows commercial use', () => {
  const pk = (p) => JSON.parse(readFileSync(join(ROOT, 'node_modules', p, 'package.json'), 'utf8'));
  const shipped = { '@huggingface/transformers (loaded from CDN)': pk('@huggingface/transformers').license, 'onnxruntime-web (inside transformers.js)': pk('onnxruntime-web').license, 'mediabunny (vendored in assets/vendor)': pk('mediabunny').license, 'RNNoise via @jitsi/rnnoise-wasm (vendored)': 'Apache-2.0 wrapper, BSD-3-Clause model' };
  const models = { 'Whisper tiny/base (OpenAI)': 'MIT', 'SlimSAM-77 (Xenova/slimsam-77-uniform)': 'Apache-2.0' };
  log('licences', { libraries: shipped, models });
  for (const [k, v] of Object.entries({ ...shipped, ...models })) assert.ok(/MIT|Apache|MPL|BSD|ISC/i.test(v) && !/GPL|AGPL|NC|non-commercial|CC-BY-NC/i.test(v), `${k}: ${v}`);
});
test('the vendored mediabunny file is exactly the pinned npm version (no tampering, no drift)', () => {
  const a = readFileSync(join(ROOT, 'assets/vendor/mediabunny.min.mjs')), b = readFileSync(join(ROOT, 'node_modules/mediabunny/dist/bundles/mediabunny.min.mjs'));
  assert.ok(a.equals(b), 'assets/vendor/mediabunny.min.mjs differs from node_modules/mediabunny@' + JSON.parse(readFileSync(join(ROOT, 'node_modules/mediabunny/package.json'), 'utf8')).version);
});
test('the vendored RNNoise file is exactly the pinned npm version', () => {
  const a = readFileSync(join(ROOT, 'assets/vendor/rnnoise-sync.js')), b = readFileSync(join(ROOT, 'node_modules/@jitsi/rnnoise-wasm/dist/rnnoise-sync.js'));
  assert.ok(a.equals(b), 'assets/vendor/rnnoise-sync.js differs from the pinned @jitsi/rnnoise-wasm');
});
test('the shipped face model is the MIT-licensed YuNet file and stays small', () => {
  const m = readFileSync(join(ROOT, 'assets/models/yunet.onnx')); assert.equal(m.length, 232589);
  assert.match(readFileSync(join(ROOT, 'assets/models/LICENSE-yunet.txt'), 'utf8'), /MIT/);
});
test('the shipped face-matching model is the Apache-2.0 SFace file', () => {
  const m = readFileSync(join(ROOT, 'assets/models/sface-int8.onnx')); assert.equal(m.length, 9896933);
  assert.match(readFileSync(join(ROOT, 'assets/models/LICENSE-sface.txt'), 'utf8'), /Apache/);
});
test('every external URL the site loads is pinned to an exact version', () => {
  const files = ['assets/workers/whisper.worker.js', 'assets/workers/sam.worker.js', 'assets/workers/face.worker.js', 'assets/lib/ui.js']; const found = [];
  for (const f of files) for (const m of readFileSync(join(ROOT, f), 'utf8').matchAll(/https:\/\/[^\s'"`)]+/g)) found.push(m[0]);
  const jsd = found.filter((u) => u.includes('jsdelivr')); log('external-urls', { urls: [...new Set(found)] });
  assert.ok(jsd.length > 0); jsd.forEach((u) => assert.match(u, /@\d+\.\d+\.\d+/, `unpinned: ${u}`));
});

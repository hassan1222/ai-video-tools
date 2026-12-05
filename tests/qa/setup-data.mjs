// Downloads the open test data the QA suites need (public images + LibriSpeech sample with transcripts) and unpacks it.
// usage: node tests/qa/setup-data.mjs     (needs: curl, python3 with pyarrow, ffmpeg)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const V3 = fileURLToPath(new URL('../fixtures/v3/', import.meta.url)); mkdirSync(V3, { recursive: true });
const HF = 'https://huggingface.co/datasets';
const get = (url, out) => { if (!existsSync(out)) execFileSync('curl', ['-sSfL', '--max-time', '120', '-o', out, url], { stdio: 'inherit' }); };
for (const n of ['cats.jpg', 'tiger.jpg', 'city-streets.jpg', 'football-match.jpg', 'astronaut.png', 'butterfly.jpg', 'bread_small.png']) get(`${HF}/Xenova/transformers.js-docs/resolve/main/${n}`, join(V3, n));
const V2 = fileURLToPath(new URL('../fixtures/v2/', import.meta.url)); mkdirSync(V2, { recursive: true });
get(`${HF}/Xenova/transformers.js-docs/resolve/main/jfk.wav`, join(V2, 'jfk.wav'));
const parquet = join(V3, 'ls.parquet');
get(`${HF}/hf-internal-testing/librispeech_asr_dummy/resolve/main/clean/validation-00000-of-00001.parquet`, parquet);
const out = join(V3, 'librispeech');
if (!existsSync(out) || readdirSync(out).length < 100) execFileSync('python3', ['-I', fileURLToPath(new URL('./extract_ls.py', import.meta.url)), parquet, out], { stdio: 'inherit' });
console.log('QA data ready:', readdirSync(out).filter((f) => f.endsWith('.flac')).length, 'speech clips');

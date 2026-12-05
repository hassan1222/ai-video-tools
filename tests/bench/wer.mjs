// WER benchmark on real transcribed speech (LibriSpeech dev-clean sample, 73 clips). Runs the REAL app pipeline in the page.
// usage: node tests/bench/wer.mjs --label tiny --model Xenova/whisper-tiny [--device wasm] [--dtype q8] [--limit 73]
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, openPage } from '../e2e/helpers.mjs';
import { measure, record, round, systemInfo } from './harness.mjs';
import { wer } from '../qa/metrics.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const language = arg('language', null), label = arg('label', 'tiny'), model = arg('model', language ? null : 'Xenova/whisper-tiny'), device = arg('device', 'wasm'), dtype = arg('dtype', undefined), limit = Number(arg('limit', 73)), step = Number(arg('step', 1));
const FX = join(fileURLToPath(new URL('../fixtures/v3/librispeech', import.meta.url)));
const PROFILE = fileURLToPath(new URL('../.profile', import.meta.url));

const ids = readdirSync(FX).filter((f) => f.endsWith('.flac')).sort().filter((_, i) => i % step === 0).slice(0, limit).map((f) => f.replace('.flac', ''));
const ctx = await start();
await ctx.context.route('**/__fx/**', (route) => route.fulfill({ path: join(FX, new URL(route.request().url()).pathname.replace('/__fx/', '')) }));
const { page } = await openPage(ctx, '/');
const info = await systemInfo(page);

console.log(`[${label}] ${model ?? 'production default for language=' + language} on ${device}${dtype ? '/' + dtype : ''}: ${ids.length} clips`);
const m = await measure(page, PROFILE, async () => {
  const tLoad = Date.now();
  await page.evaluate(async ({ model, device, dtype, language }) => {
    const { Transcriber } = await import('/assets/lib/transcriber.js');
    window.__lang = language ?? 'auto';
    window.__tr = new Transcriber(new URL('/assets/workers/whisper.worker.js', location.href));
    await window.__tr.load(model ? { model, device, dtype } : { language });
  }, { model, device, dtype, language });
  const loadMs = Date.now() - tLoad;
  const rows = [];
  for (const id of ids) {
    const ref = readFileSync(join(FX, `${id}.txt`), 'utf8');
    const r = await page.evaluate(async (id) => {
      const { extractAudio } = await import('/assets/lib/audio-extract.js');
      const { buildCues } = await import('/assets/lib/captions-format.js');
      const blob = await (await fetch(`/__fx/${id}.flac`)).blob();
      const t0 = performance.now();
      const samples = await extractAudio(new File([blob], `${id}.flac`, { type: 'audio/flac' }));
      const t1 = performance.now();
      const segs = await window.__tr.transcribe(samples, { language: window.__lang ?? 'auto' });
      const t2 = performance.now();
      return { text: buildCues(segs).map((c) => c.text.replace(/\n/g, ' ')).join(' '), audioSec: samples.length / 16000, extractMs: t1 - t0, asrMs: t2 - t1 };
    }, id);
    rows.push({ id, ...r, ...wer(ref, r.text) });
    if (rows.length % 10 === 0) console.log(`  ${rows.length}/${ids.length} clips, running corpus WER ${(100 * rows.reduce((a, x) => a + x.S + x.D + x.I, 0) / rows.reduce((a, x) => a + x.N, 0)).toFixed(1)}%`);
  }
  return { rows, loadMs };
});

const { rows, loadMs } = m.value;
const N = rows.reduce((a, r) => a + r.N, 0), S = rows.reduce((a, r) => a + r.S, 0), D = rows.reduce((a, r) => a + r.D, 0), I = rows.reduce((a, r) => a + r.I, 0);
const audio = rows.reduce((a, r) => a + r.audioSec, 0), asr = rows.reduce((a, r) => a + r.asrMs, 0) / 1000;
const worst = [...rows].sort((a, b) => b.wer - a.wer).slice(0, 3).map((r) => ({ id: r.id, wer: round(r.wer * 100), text: r.text.slice(0, 90) }));
const summary = {
  model: model ?? `production default (language=${language})`, device, dtype: dtype ?? 'default', clips: rows.length, audioSeconds: round(audio, 0), words: N,
  corpusWER: round((100 * (S + D + I)) / N, 2), substitutions: S, deletions: D, insertions: I,
  meanClipWER: round((100 * rows.reduce((a, r) => a + r.wer, 0)) / rows.length, 2),
  clipsOver20pct: rows.filter((r) => r.wer > 0.2).length,
  modelLoadSeconds: round(loadMs / 1000), transcribeSeconds: round(asr), realTimeFactor: round(asr / audio, 3),
  peakRssMb: m.peakRssMb, worst, system: info,
};
record('wer', label, summary);
console.log(JSON.stringify({ ...summary, system: undefined }, null, 2));
await ctx.close();

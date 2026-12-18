// Speed and quality of the audio tools in a real browser. Usage: node tests/bench/audio-bench.mjs [minutes=60]
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { startServer } from '../serve.mjs';

const minutes = Number(process.argv[2] || 60), dir = '/tmp/aud';
execFileSync('mkdir', ['-p', dir]);
const src = `${dir}/noisy.wav`, big = `${dir}/big-${minutes}.wav`;
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', 'tests/fixtures/jfk.wav', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.08:sample_rate=16000', '-filter_complex', 'amix=inputs=2:duration=first:normalize=0', src]);
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-stream_loop', String(Math.ceil((minutes * 60) / 11)), '-i', src, '-t', String(minutes * 60), big]);
const srv = await startServer(), browser = await chromium.launch(), out = [];
const quietRms = (buf) => { const n = (buf.length - 44) / 2, win = 4800; let best = 1; for (let i = 0; i + win < n; i += win) { let s = 0; for (let j = 0; j < win; j++) { const v = buf.readInt16LE(44 + 2 * (i + j)) / 32768; s += v * v; } best = Math.min(best, Math.sqrt(s / win)); } return 20 * Math.log10(best || 1e-9); };
for (const [tool, file] of [['noise-remover', src], ['noise-remover', big], ['speech-extractor', big], ['speech-enhancer', big]]) {
  const page = await browser.newPage(); await page.goto(`${srv.url}/${tool}/`);
  const t0 = Date.now(); await page.setInputFiles('#file', file);
  await page.waitForSelector('#result:not([hidden]), #error:not([hidden])', { timeout: 900000 });
  const secs = (Date.now() - t0) / 1000;
  const err = await page.isVisible('#error') ? await page.textContent('#error') : '';
  let extra = '';
  if (!err && file === src && tool === 'noise-remover') { const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const b = readFileSync(await dl.path()); extra = ` quietest-100ms ${quietRms(b).toFixed(1)} dBFS (input ${quietRms(readFileSync(src)).toFixed(1)})`; }
  const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
  console.log(`${tool} ${file === src ? '11 s' : minutes + ' min'}: ${secs.toFixed(1)} s${err ? ' ERROR ' + err : ''}${extra} heap ${(heap / 1e6).toFixed(0)} MB`);
  await page.close();
}
await browser.close(); await srv.close();

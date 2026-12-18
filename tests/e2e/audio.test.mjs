// The three AI audio tools in a real browser: noise remover, speech extractor, speech enhancer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../serve.mjs';

let srv, browser, noisy, silent;
before(async () => {
  srv = await startServer(); browser = await chromium.launch();
  const d = mkdtempSync(join(tmpdir(), 'aud-'));
  noisy = join(d, 'noisy.wav'); silent = join(d, 'silent.wav');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', 'tests/fixtures/jfk.wav', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.08:sample_rate=16000', '-filter_complex', 'amix=inputs=2:duration=first:normalize=0', noisy]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '3', silent]);
});
after(async () => { await browser.close(); await srv.close(); });

async function open(path) {
  const page = await browser.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${srv.url}/${path}/`); return { page, errors };
}
const wavInfo = (buf) => ({ riff: buf.toString('ascii', 0, 4), rate: buf.readUInt32LE(24), ch: buf.readUInt16LE(22), bits: buf.readUInt16LE(34), samples: (buf.length - 44) / 2 });
async function download(page) { const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const p = await dl.path(); return { name: dl.suggestedFilename(), buf: (await import('node:fs')).readFileSync(p) }; }

test('noise remover: cleans a noisy voice and downloads a WAV; strength changes instantly', async () => {
  const { page, errors } = await open('noise-remover');
  await page.setInputFiles('#file', noisy);
  await page.waitForSelector('#result:not([hidden])', { timeout: 60000 });
  assert.equal(await page.isDisabled('#save'), false);
  const a = await download(page);
  assert.match(a.name, /noisy-cleaned\.wav$/);
  const info = wavInfo(a.buf); assert.deepEqual([info.riff, info.rate, info.ch, info.bits], ['RIFF', 48000, 1, 16]);
  assert.ok(Math.abs(info.samples / 48000 - 11) < 0.5, `duration ${info.samples / 48000}`);
  await page.click('#s-strong'); await page.waitForTimeout(1500);
  const b = await download(page);
  assert.notDeepEqual(a.buf.subarray(48000), b.buf.subarray(48000), 'strong differs from balanced');
  await page.click('#again'); assert.equal(await page.isVisible('#zone'), true);
  assert.deepEqual(errors, []);
});

test('speech enhancer: switches change the result', async () => {
  const { page, errors } = await open('speech-enhancer');
  await page.setInputFiles('#file', noisy);
  await page.waitForSelector('#result:not([hidden])', { timeout: 60000 });
  const a = await download(page);
  await page.uncheck('#opt-volume'); await page.waitForTimeout(1500);
  const b = await download(page);
  assert.notDeepEqual(a.buf.subarray(48000), b.buf.subarray(48000));
  assert.deepEqual(errors, []);
});

test('speech extractor: keeps the speech, drops silence, gives a CSV', async () => {
  const { page, errors } = await open('speech-extractor');
  await page.setInputFiles('#file', noisy);
  await page.waitForSelector('#result:not([hidden])', { timeout: 60000 });
  const a = await download(page);
  assert.match(a.name, /speech-only\.wav$/);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save-csv')]);
  const csv = (await import('node:fs')).readFileSync(await dl.path(), 'utf8'); assert.match(csv, /start/i);
  await page.fill('#pause', '0'); await page.dispatchEvent('#pause', 'input'); await page.waitForTimeout(800);
  const b = await download(page); assert.ok(b.buf.length < a.buf.length, 'less pause means a shorter file');
  assert.deepEqual(errors, []);
});

test('speech extractor: a silent file says no speech found', async () => {
  const { page } = await open('speech-extractor');
  await page.setInputFiles('#file', silent);
  await page.waitForSelector('#result:not([hidden])', { timeout: 60000 });
  assert.match(await page.textContent('#title'), /No speech/);
  assert.equal(await page.isDisabled('#save'), true);
});

test('a text file is refused with a clear message', async () => {
  const { page } = await open('noise-remover');
  await page.setInputFiles('#file', 'tests/fixtures/not-media.txt');
  await page.waitForSelector('#error:not([hidden])', { timeout: 20000 });
  assert.ok((await page.textContent('#error')).length > 10);
});

// Burn-in subtitles: the automatic (AI) path, corrupted videos and subtitle files, silent videos, speed, storage cleanup.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { record, round } from '../bench/harness.mjs';
import { captionFixtures, JFK_TEXT } from './fixtures.mjs';
import { clip, corrupt, CORRUPT_KINDS } from './big-fixtures.mjs';
import { flat, gray, changed, info, burn, resetPage } from './sub-helpers.mjs';
import { wer } from './metrics.mjs';

let ctx, page, fx;
before(async () => { fx = captionFixtures(); ctx = await start(); ({ page } = await openPage(ctx, '/subtitles/')); });
after(() => ctx?.close());
const log = (n, d) => record('subtitles-robust', n, d);
const fresh = async () => { await page.goto(page.url()); await page.waitForSelector('#app[data-phase="idle"]'); };
const phaseOf = () => page.getAttribute('#app', 'data-phase');
const settle = (timeout = 120_000) => page.waitForSelector('#app[data-phase="ready"], #app[data-phase="error"]', { timeout });
const opfsFiles = () => page.evaluate(async () => { const r = await navigator.storage.getDirectory(); const out = []; for await (const [n, h] of r.entries()) { if (h.kind === 'directory') for await (const [m] of h.entries()) out.push(`${n}/${m}`); else out.push(n); } return out; });

test('automatic path: drop only the video, speech is transcribed, captions land on the speech and match the words', async (t) => {
  await fresh();
  const t0 = Date.now();
  await page.setInputFiles('#file', fx.mp4);
  await settle(300_000);
  assert.equal(await phaseOf(), 'ready', await page.textContent('#status'));
  const text = (await page.$$eval('#cues .t', (e) => e.map((x) => x.textContent.replace(/\n/g, ' ')).join(' ')));
  const w = wer(JFK_TEXT, text).wer ?? wer(JFK_TEXT, text); t.diagnostic(`WER ${round(w)} in ${round((Date.now() - t0) / 1000)} s: ${text}`);
  log('ai-path', { wer: w, seconds: (Date.now() - t0) / 1000, text });
  assert.ok(w < 0.2, `WER ${w}`);
  await page.click('#create');
  await page.waitForFunction(() => document.querySelector('#app').dataset.phase !== 'rendering', null, { timeout: 120_000 });
  assert.equal(await phaseOf(), 'done');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const out = join(OUT, 'ai-subtitled.mp4'); await dl.saveAs(out);
  const a = info(fx.mp4), b = info(out);
  assert.equal(b.frames, a.frames); assert.equal(b.audio.length, a.audio.length);
  const mid = Math.round(b.frames / 2);
  const c = changed(gray(out, mid, b.w, b.h), gray(fx.mp4, mid, b.w, b.h), b.w, b.h, 60, Math.round(b.h * 0.5));
  assert.ok(c.n > 30, `a caption is visible mid-speech (${c.n} px)`);
});

test('silent video (no speech): friendly message, Create disabled, own subtitle file still works', async () => {
  await fresh();
  const src = flat(640, 360, 4, 30, { name: 'silent-sine.mp4' });   // a tone, no speech
  await page.setInputFiles('#file', src);
  await settle(120_000);
  const ph = await phaseOf();
  const msg = (await page.textContent('#status') + ' ' + await page.textContent('#note')).trim();
  log('no-speech', { phase: ph, msg });
  assert.ok(ph === 'ready' || ph === 'error');
  if (ph === 'ready') assert.ok(await page.isDisabled('#create') || (await page.$$('#cues .t')).length === 0, 'nothing to burn in');
  assert.ok(!/undefined|NaN|\[object/.test(msg), msg);
  await page.setInputFiles('#srt', (await import('./sub-helpers.mjs')).srtFile('own-after-silent.srt', [[0.5, 2, 'Added by hand']]));
  await page.waitForSelector('#app[data-phase="ready"]', { timeout: 20_000 });
  assert.ok(await page.isEnabled('#create'), 'Create is enabled once there are subtitles');
});

for (const kind of CORRUPT_KINDS) {
  test(`corrupted video (${kind}): friendly error, no hang, no temp files left`, async () => {
    await fresh();
    const bad = corrupt(clip(320, 240, 10), kind);
    const f = (await import('./sub-helpers.mjs')).srtFile(`bad-${kind}.srt`, [[0.5, 2, 'Hello']]);
    await page.setInputFiles('#srt', f);
    const t0 = Date.now();
    await page.setInputFiles('#file', bad);
    await settle(90_000);
    let ph = await phaseOf(), msg = '';
    if (ph === 'ready') {   // header looked fine (e.g. truncated): rendering must also end cleanly
      await page.click('#create');
      await page.waitForFunction(() => document.querySelector('#app').dataset.phase !== 'rendering', null, { timeout: 120_000 });
      ph = await phaseOf();
    }
    msg = (await page.textContent('#status')).trim() + ' ' + ((await page.isVisible('#error')) ? (await page.textContent('#error')).trim() : '');
    log(`corrupt-${kind}`, { phase: ph, seconds: (Date.now() - t0) / 1000, msg: msg.slice(0, 160) });
    assert.ok(['error', 'ready', 'done'].includes(ph), `ended in ${ph}`);
    if (ph === 'ready' || ph === 'error') { assert.ok(msg.length > 10 && !/Check them, then create/.test(msg), `has a real explanation: ${msg}`); assert.ok(!/undefined|NaN|\[object|at \w+ \(/.test(msg), msg); }
    await resetPage(page);
    assert.deepEqual((await opfsFiles()).filter((n) => /tmp-output/.test(n)), [], 'no temporary output left behind');
  });
}

test('corrupted subtitle files: junk, binary, empty and huge files give a message and never break the page', async () => {
  await fresh();
  const src = flat(640, 360, 3, 30, { name: 'for-bad-srt.mp4' });
  await page.setInputFiles('#srt', (await import('./sub-helpers.mjs')).srtFile('seed.srt', [[0.5, 2, 'seed']]));
  await page.setInputFiles('#file', src); await settle(60_000);
  const bins = { empty: Buffer.alloc(0), junk: Buffer.from('hello there\nnot a subtitle file\n'), binary: Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 37) & 255)), huge: Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nx\n\n'.repeat(60_000)) };
  for (const [k, b] of Object.entries(bins)) {
    const p = join(OUT, `bad-${k}.srt`); writeFileSync(p, b);
    await page.setInputFiles('#srt', p);
    await page.waitForTimeout(600);
    const note = (await page.textContent('#status')).trim();
    log(`bad-srt-${k}`, { note: note.slice(0, 100) });
    assert.ok(!/undefined|NaN|\[object/.test(note), `${k}: ${note}`);
    if (k !== 'huge') assert.match(note, /doesn't contain any subtitles/, `${k} is rejected with a clear message`);
    assert.ok(await page.isVisible('#create') || await page.isVisible('#status'), `${k}: page still usable`);
  }
});

test('storage: after rendering and leaving the result, no temporary files remain', async () => {
  await resetPage(page);
  const r = await burn(page, { video: flat(640, 360, 3, 30, { name: 'storage.mp4' }), cues: [[0.5, 2, 'Storage']], name: 'storage' });
  assert.equal(r.phase, 'done');
  await page.click('#again');
  await page.waitForTimeout(500);
  assert.deepEqual((await opfsFiles()).filter((n) => /tmp-output/.test(n)), []);
});

test('speed matrix: render time for several sizes (recorded)', async (t) => {
  const rows = [];
  for (const [w, h, sec] of [[640, 360, 10], [1280, 720, 10], [1920, 1080, 10], [3840, 2160, 3]]) {
    await resetPage(page);
    const src = flat(w, h, sec, 30, { name: `speed-${w}x${h}-${sec}s.mp4` });
    const cues = Array.from({ length: sec }, (_, i) => [i, i + 0.8, `Caption number ${i}`]);
    const r = await burn(page, { video: src, cues, name: `speed-${w}`, wait: 600_000 });
    assert.equal(r.phase, 'done', r.message);
    const fps = (sec * 30) / r.seconds; rows.push(`${w}x${h} ${sec}s: ${round(r.seconds)} s (${round(fps)} fps, ${round(sec / r.seconds)}x realtime)`);
    log(`speed-${w}x${h}`, { seconds: r.seconds, fps, sec });
  }
  t.diagnostic(rows.join(' | '));
});

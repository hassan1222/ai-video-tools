// The default plan aims for real 4K (3840x2160), not Full HD. Other e2e suites use the faster "hd" plan to keep clips small.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { start, openPage, ffprobe, decodeErrors, OUT } from './helpers.mjs';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

let ctx;
before(async () => { ctx = await start({ planTarget: '4k' }); });
after(() => ctx?.close());

const DIR = join(ROOT, 'tests/fixtures/v3/k4'); mkdirSync(DIR, { recursive: true });
const clip = (name, size) => {
  const f = join(DIR, name);
  if (!existsSync(f)) {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=8:duration=1`, '-c:v', 'libvpx-vp9', '-b:v', '600k', '-pix_fmt', 'yuv420p', f]);
    assert.equal(r.status, 0, String(r.stderr));
  }
  return f;
};
const videoStream = (f) => ffprobe(f).streams.find((s) => s.codec_type === 'video');
async function run(path) {
  const { page, errors } = await openPage(ctx, '/upscaler/');
  await page.setInputFiles('#file', path);
  await page.waitForSelector('#app[data-phase="done"], #app[data-phase="error"]', { timeout: 280_000 });
  const phase = await page.getAttribute('#app', 'data-phase');
  let out = null;
  if (phase === 'done') { const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); out = join(OUT, `k4-${Date.now()}.mp4`); await dl.saveAs(out); }
  return { page, errors, phase, out };
}

for (const [name, size, want] of [['360p.webm', '640x360', '3840x2160'], ['720p.webm', '1280x720', '3840x2160'], ['portrait.webm', '360x640', '2160x3840']]) {
  test(`${size} input becomes real 4K (${want}) by default`, async () => {
    const r = await run(clip(name, size));
    assert.equal(r.phase, 'done', await r.page.textContent('#error').catch(() => ''));
    const v = videoStream(r.out);
    assert.equal(`${v.width}x${v.height}`, want);
    assert.equal(decodeErrors(r.out), '');
    assert.match(await r.page.textContent('#fromto'), new RegExp(want.replace('x', '×')));
    await r.page.close();
  });
}

// AI FPS Booster in a real browser with the real model. The clips are cut from a 60 fps original, so the frames the AI draws can be
// compared with the frames that were really there.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, openPage, OUT, ffprobe, decodeErrors, chromeCompare } from './helpers.mjs';

let ctx, dir; const f = (n) => join(dir, n), ff = (...a) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...a]);
const X264 = ['-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p'];
before(async () => {
  ctx = await start({ profile: join(OUT, 'profile-fps') });
  dir = mkdtempSync(join(tmpdir(), 'fps-'));
  // 2 s at 60 fps: a photo pans one way while a second one crosses it the other way
  ff('-loop', '1', '-framerate', '60', '-t', '2', '-i', 'tests/fixtures/faces/three.jpg', '-loop', '1', '-framerate', '60', '-t', '2', '-i', 'tests/fixtures/faces/portrait.jpg', '-f', 'lavfi', '-t', '2', '-i', 'sine=440:r=48000',
    '-filter_complex', "[0]scale=1100:-2,crop=640:360:'t*120':60[b];[1]scale=130:-2[p];[b][p]overlay=x='440-t*170':y='60+t*30',format=yuv420p[v]", '-map', '[v]', '-map', '2:a', ...X264, '-c:a', 'aac', f('true60.mp4'));
  ff('-i', f('true60.mp4'), '-vf', "select='not(mod(n,2))',setpts=N/30/TB", '-r', '30', ...X264, '-c:a', 'copy', f('clip30.mp4'));
  ff('-loop', '1', '-framerate', '30', '-t', '0.5', '-i', 'tests/fixtures/faces/football.jpg', '-loop', '1', '-framerate', '30', '-t', '0.5', '-i', 'tests/fixtures/faces/woman-with-afro.jpg',
    '-filter_complex', "[0]scale=640:360,setsar=1,crop=600:340:'t*30':0[a];[1]scale=640:360,setsar=1,crop=600:340:'t*30':0[b];[a][b]concat=n=2:v=1:a=0,format=yuv420p[v]", '-map', '[v]', ...X264, f('cut.mp4'));
  ff('-display_rotation', '90', '-i', f('clip30.mp4'), '-t', '0.5', '-c', 'copy', f('phone.mp4'));
  ff('-f', 'lavfi', '-i', 'testsrc=s=320x180:r=120:d=0.5', ...X264, f('fast.mp4'));
});
after(() => ctx?.close());

const END = '#app[data-phase="done"], #error:not([hidden])';
async function boost(file, target, path = '/fps-booster/') {
  const { page, errors } = await openPage(ctx, path);
  await page.setInputFiles('#file', file); await page.waitForSelector('#app[data-phase="choose"], #error:not([hidden])');
  assert.equal(await page.isVisible('#error'), false, await page.textContent('#error'));
  if (target) await page.click(`#rates [data-fps="${target}"]`);
  await page.click('#go'); await page.waitForSelector(END, { timeout: 400_000 });
  assert.equal(await page.isVisible('#error'), false, await page.textContent('#error'));
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const out = join(OUT, d.suggestedFilename()); await d.saveAs(out);
  return { page, errors, out, name: d.suggestedFilename(), r: await page.evaluate(() => globalThis.__lastResult), v: ffprobe(out).streams };
}
/** PSNR of the odd frames only (the ones that were missing from the 30 fps clip) against the 60 fps original. */
function newFramesPsnr(file, ref) {
  const pick = "select='mod(n,2)',setpts=N/30/TB,format=gbrp";
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-i', ref, '-lavfi', `[0:v]${pick}[a];[1:v]${pick}[b];[a][b]psnr`, '-f', 'null', '-'], { encoding: 'utf8' });
  return Number(/average:([\d.]+)/.exec(r.stderr)?.[1]);
}

test('30 to 60 fps: right count, same length, sound kept, and the new frames match the real ones far better than blending', async (t) => {
  const { page, errors, out, name, r, v } = await boost(f('clip30.mp4'));
  const vid = v.find((s) => s.codec_type === 'video');
  assert.match(name, /^clip30-60fps\.(mp4|webm)$/); assert.equal(decodeErrors(out), '');
  assert.equal(Number(vid.nb_read_frames), 120); assert.equal(r.made, 59); assert.equal(r.cuts, 0);
  assert.equal(`${vid.width}x${vid.height}`, '640x360'); assert.ok(v.some((s) => s.codec_type === 'audio')); assert.ok(r.audioKept);
  ff('-i', f('clip30.mp4'), '-vf', "minterpolate=fps=60:mi_mode=blend", ...X264, f('blend.mp4'));
  const ai = newFramesPsnr(out, f('true60.mp4')), blend = newFramesPsnr(f('blend.mp4'), f('true60.mp4'));
  t.diagnostic(`new frames vs the real ones: AI ${ai} dB, blending ${blend} dB; ${r.device}, ${r.seconds.toFixed(1)} s`);
  assert.ok(ai > 27, `AI frames ${ai} dB`); assert.ok(ai > blend + 4, `AI ${ai} vs blending ${blend}`);
  const now = () => page.evaluate(() => { const [a, b] = ['#va', '#vb'].map((q) => document.querySelector(q)); return { rate: [a.playbackRate, b.playbackRate], paused: a.paused, muted: a.muted, pressed: document.querySelector('#slow').getAttribute('aria-pressed') }; });
  await page.waitForFunction(() => document.querySelector('#va').currentTime > 0.05);                 // plays by itself, in slow motion
  assert.deepEqual(await now(), { rate: [0.25, 0.25], paused: false, muted: true, pressed: 'true' });
  await page.click('#slow'); assert.deepEqual(await now(), { rate: [1, 1], paused: false, muted: false, pressed: 'false' }); await page.click('#slow');
  await page.click('#pp'); await page.screenshot({ path: join(OUT, 'fps-done.png') });
  await page.click('#rates [data-fps="90"]'); assert.ok(await page.isVisible('#go'), 'another rate can be made from the same video');
  await page.close();
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
});

test('30 to 90 fps triples the frames', async () => {
  ff('-i', f('clip30.mp4'), '-t', '0.6', ...X264, '-c:a', 'aac', f('short.mp4'));
  const { page, r, v } = await boost(f('short.mp4'), 90);
  assert.equal(Number(v.find((s) => s.codec_type === 'video').nb_read_frames), 54); assert.equal(r.made, 34); await page.close();
});

test('a scene cut is held, not melted together', async () => {
  const { page, r } = await boost(f('cut.mp4')); assert.equal(r.cuts, 1); await page.close();
});

test('a phone video with rotation comes out upright', async () => {
  const { page, r } = await boost(f('phone.mp4')); assert.ok(r.height > r.width, `${r.width}x${r.height}`); await page.close();
});

test('wide colour (BT.2020, as newer phones record it) keeps its colours', async (t) => {
  ff('-f', 'lavfi', '-i', 'color=c=0xc03030:s=320x180:r=30:d=1.5,drawbox=x=160:w=160:h=180:c=0x30a040:t=fill', '-vf',
    'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv,colorspace=all=bt2020:format=yuv420p,setparams=color_primaries=bt2020:color_trc=bt2020-10:colorspace=bt2020nc', ...X264, f('wide.mp4'));
  const { out } = await boost(f('wide.mp4')); const c = await chromeCompare(ctx, f('wide.mp4'), out, { t: 0.5, points: [[0.25, 0.5], [0.75, 0.5]] });
  t.diagnostic(`${c.src.join(' / ')} -> ${c.out.join(' / ')}`);
  c.src.forEach((rgb, i) => rgb.forEach((v, k) => assert.ok(Math.abs(v - c.out[i][k]) <= 8, `${rgb} became ${c.out[i]}`)));
});
test('cancel goes back to the choice; a fast video and a wrong file get a clear message', async () => {
  const { page } = await openPage(ctx, '/fps-booster/');
  await page.setInputFiles('#file', f('clip30.mp4')); await page.waitForSelector('#app[data-phase="choose"]'); await page.click('#go'); await page.waitForTimeout(1500);
  await page.click('#cancel'); await page.waitForSelector('#app[data-phase="choose"]'); assert.ok(await page.isVisible('#go'));
  await page.click('#other');
  await page.setInputFiles('#file', f('fast.mp4')); await page.waitForSelector('#error:not([hidden])'); assert.match(await page.textContent('#error'), /already plays at 120 fps/);
  writeFileSync(f('fake.mp4'), 'this is not a video'); await page.setInputFiles('#file', f('fake.mp4')); await page.waitForFunction(() => /look like a video/.test(document.querySelector('#error').textContent));
  await page.close();
});

// Auto Reframe (moving the box by hand), Video Background Remover and Blur, in a real browser with the real models.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, openPage, OUT, ffprobe, decodeErrors } from './helpers.mjs';

const W = 960, H = 540; let ctx, clip;
before(async () => {
  ctx = await start({ profile: join(OUT, 'profile-person') }); clip = join(mkdtempSync(join(tmpdir(), 'person-')), 'person.mp4');
  // a person on the right, drifting slowly, in front of a plain wall; a blue block on the far left marks that side
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0xb8b8b0:s=${W}x${H}:r=12:d=1.5`, '-loop', '1', '-t', '1.5', '-r', '12', '-i', 'tests/fixtures/faces/woman-with-afro.jpg', '-filter_complex',
    `[1]scale=-2:${H}[p];[0][p]overlay=x='${W}-overlay_w+20-t*20':y=0,drawbox=x=0:y=0:w=60:h=${H}:c=blue:t=fill,format=yuv420p[v]`, '-map', '[v]', '-c:v', 'libx264', '-crf', '14', clip]);
});
after(() => ctx?.close());

async function ready(path) {
  const { page, errors } = await openPage(ctx, path); await page.waitForSelector('#app[data-phase="idle"]'); await page.setInputFiles('#file', clip);
  await page.waitForSelector('#app[data-phase="choose"]', { timeout: 120_000 }); await page.waitForFunction(() => Number(document.querySelector('#view').dataset.painted) > 0); return { page, errors };
}
async function make(page) {
  await page.click('#go'); await page.waitForSelector('#app[data-phase="done"], #app[data-phase="failed"]', { timeout: 400_000 }); assert.equal(await page.getAttribute('#app', 'data-phase'), 'done', await page.textContent('#status'));
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); const out = join(OUT, d.suggestedFilename()); await d.saveAs(out); assert.equal(decodeErrors(out), ''); return out;
}
const colour = (file, x, y) => [...execFileSync('ffmpeg', ['-v', 'error', '-ss', '0.7', '-i', file, '-frames:v', '1', '-vf', `crop=8:8:${x}:${y},scale=1:1:flags=area,format=rgb24`, '-f', 'rawvideo', '-'])];
const near = (a, b, d = 40) => a.every((v, i) => Math.abs(v - b[i]) <= d);

test('auto reframe: the green box can be dragged, stays there in the result, and can be put back', async () => {
  const { page, errors } = await ready('/auto-reframe/'), pos = () => page.evaluate(() => Number(document.querySelector('#boxpos').value));
  const auto = await pos(); assert.ok(auto > 600, `starts on the person: ${auto}`);
  const b = await page.locator('#view').boundingBox(), c = 302 / W, grab = b.x + b.width * ((auto / 1000) * (1 - c) + c / 2), y = b.y + b.height / 2;
  await page.mouse.move(grab, y); await page.mouse.down(); await page.waitForTimeout(150); assert.ok(Math.abs((await pos()) - auto) <= 2, 'taking hold of it does not move it');
  await page.mouse.move(b.x + b.width / 2, y, { steps: 5 }); await page.waitForFunction(() => Math.abs(Number(document.querySelector('#boxpos').value) - 500) < 12);
  await page.mouse.move(b.x - 200, y, { steps: 5 }); await page.mouse.up(); await page.waitForFunction(() => document.querySelector('#boxpos').value === '0');    // stops at the edge
  const out = await make(page), v = ffprobe(out).streams.find((s) => s.codec_type === 'video'); assert.equal(`${v.width}x${v.height}`, '302x540'); assert.ok(near(colour(out, 20, 200), [0, 0, 255]), `${colour(out, 20, 200)}`);
  await page.click('#box-reset'); await page.waitForFunction((a) => Math.abs(Number(document.querySelector('#boxpos').value) - a) <= 2, auto);
  await page.click('#stay [data-val="still"]'); await page.focus('#boxpos'); await page.keyboard.press('Home'); await page.waitForFunction(() => document.querySelector('#boxpos').value === '0'); assert.match(await page.textContent('#summary'), /stays where you put it/);
  await page.click('#shape [data-val="16:9"]'); await page.waitForFunction(() => document.querySelector('#box-card').hidden);                     // nothing to move
  assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []); await page.close();
});

test('background remover: the person stays whole and the rest becomes the new colour', async () => {
  const { page } = await ready('/video-background-remover/'), out = await make(page);
  for (const [x, y] of [[20, 200], [200, 100], [300, 450]]) assert.ok(near(colour(out, x, y), [0, 177, 64], 30), `background at ${x},${y}: ${colour(out, x, y)}`);
  const face = colour(out, 760, 230), was = colour(clip, 760, 230); assert.ok(near(face, was, 25), `person ${was} became ${face}`); await page.close();
});

test('background blur: the person stays sharp and the edge behind is soft', async () => {
  const { page } = await ready('/video-background-blur/'), out = await make(page);
  const step = (f) => { const a = colour(f, 48, 250), b = colour(f, 66, 250); return Math.hypot(...a.map((v, i) => v - b[i])); };            // across the edge of the blue block
  assert.ok(step(out) < step(clip) * 0.6, `${step(clip)} -> ${step(out)}`); assert.ok(near(colour(out, 760, 230), colour(clip, 760, 230), 25)); await page.close();
});

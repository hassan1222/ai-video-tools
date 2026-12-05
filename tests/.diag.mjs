import { chromium } from 'playwright';
import { startServer } from '/home/user/ai-tools/tests/serve.mjs';
import { writeFileSync } from 'node:fs';
const srv = await startServer();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.goto(srv.url + '/upscaler/');
await page.setInputFiles('#file', '/home/user/ai-tools/tests/fixtures/lowres.webm');
await page.waitForSelector('#app[data-phase="upscaling"]');
const res = await page.evaluate(async () => {
  const { probeVideo, previewFrame } = await import('/assets/lib/video-upscale.js');
  const { GLUpscaler } = await import('/assets/lib/gl-upscaler.js');
  const blob = await (await fetch('/tests/fixtures/lowres.webm').catch(() => null))?.blob();
  return null;
}).catch(() => null);
// Fetching fixtures via the site server is blocked (/tests is 403), so pass the bytes in directly.
import { readFileSync } from 'node:fs';
const bytes = [...readFileSync('/home/user/ai-tools/tests/fixtures/lowres.webm')];
const out = await page.evaluate(async (bytes) => {
  const file = new File([new Uint8Array(bytes)], 'x.webm', { type: 'video/webm' });
  const { probeVideo, previewFrame } = await import('/assets/lib/video-upscale.js');
  const { GLUpscaler } = await import('/assets/lib/gl-upscaler.js');
  const probe = await probeVideo(file);
  const frame = await previewFrame(probe.track, 1);
  const toPng = async (canvas) => { const b = await canvas.convertToBlob({ type: 'image/png' }); return [...new Uint8Array(await b.arrayBuffer())]; };
  const png = {};
  const src = new OffscreenCanvas(frame.width, frame.height); src.getContext('2d').drawImage(frame, 0, 0);
  png.src = await toPng(src);
  for (const [name, amount] of [['s0', 0], ['s45', 0.45], ['s75', 0.75]]) {
    const g = new GLUpscaler(1280, 720, amount);
    g.draw(frame, frame.width, frame.height);
    const c = new OffscreenCanvas(1280, 720); c.getContext('2d').drawImage(g.canvas, 0, 0);
    png[name] = await toPng(c);
  }
  return png;
}, bytes);
for (const [k, v] of Object.entries(out)) writeFileSync(`/tmp/diag_${k}.png`, Buffer.from(v));
await browser.close(); await srv.close();
console.log('saved', Object.keys(out));

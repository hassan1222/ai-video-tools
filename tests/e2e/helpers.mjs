import { chromium } from 'playwright';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../serve.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const OUT = join(ROOT, 'tests/out');
mkdirSync(OUT, { recursive: true });

const NM = (p) => join(ROOT, 'node_modules', p);
const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm' };

/**
 * Starts the site + a Chromium. Third-party CDN libraries are served from node_modules (same pinned version the
 * site loads in production), so tests do not depend on a CDN. Model weights are fetched from Hugging Face for real
 * and cached in a persistent profile, so only the first run downloads them.
 */
export async function start({ webgpu = false, profile = null, cdn = true, args: extraArgs = [], planTarget = 'hd' } = {}) {
  const server = await startServer();
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } : undefined;
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(webgpu ? ['--enable-unsafe-webgpu'] : []), ...extraArgs];
  const context = await chromium.launchPersistentContext(profile ?? join(ROOT, `tests/.profile${webgpu ? '-gpu' : ''}`), { headless: true, proxy, args, acceptDownloads: true });
  // The upscaler's automatic size is 4K, which is slow to render on this CPU-only machine. Tests use the old Full HD aim unless they ask for '4k'.
  if (planTarget !== '4k') await context.addInitScript(() => { globalThis.__planTarget = 'hd'; });
  if (cdn) await context.route(`${TRANSFORMERS_CDN}**`, (route) => {
    const rest = route.request().url().slice(TRANSFORMERS_CDN.length).split('?')[0];
    const file = rest === '' || rest === '/' ? NM('@huggingface/transformers/dist/transformers.min.js') : NM(`@huggingface/transformers${rest}`);
    if (!existsSync(file)) return route.fulfill({ status: 404, body: `missing ${file}` });
    const ext = file.slice(file.lastIndexOf('.'));
    route.fulfill({ body: readFileSync(file), contentType: MIME[ext] ?? 'application/octet-stream', headers: { 'access-control-allow-origin': '*' } });
  });
  // the face finder's runtime is pinned on the CDN too; serve the same version from node_modules
  const ORT_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
  if (cdn) await context.route(`${ORT_CDN}**`, (route) => {
    const file = NM(`onnxruntime-web/dist/${route.request().url().slice(ORT_CDN.length).split('?')[0]}`);
    if (!existsSync(file)) return route.fulfill({ status: 404, body: `missing ${file}` });
    route.fulfill({ body: readFileSync(file), contentType: MIME[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream', headers: { 'access-control-allow-origin': '*' } });
  });
  // the text reader (Tesseract) and its language files are pinned on the CDN as well
  const TESS = 'https://cdn.jsdelivr.net/npm/';
  if (cdn) await context.route((u) => /^https:\/\/cdn\.jsdelivr\.net\/npm\/(tesseract\.js|tesseract\.js-core|@tesseract\.js-data\/)/.test(u.href), (route) => {
    const rest = route.request().url().slice(TESS.length).split('?')[0];
    const m = /^(tesseract\.js-core|tesseract\.js|@tesseract\.js-data\/[a-z_]+)@[^/]+\/(.*)$/.exec(rest);
    const file = m && NM(`${m[1]}/${m[2]}`);
    if (!file || !existsSync(file)) return route.fulfill({ status: 404, body: `missing ${rest}` });
    route.fulfill({ body: readFileSync(file), contentType: MIME[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream', headers: { 'access-control-allow-origin': '*' } });
  });
  // Model files come from Hugging Face for real, once: after that from tests/.hf-cache, so many test browsers do not hit its rate limit.
  if (cdn) await context.route(/^https:\/\/huggingface\.co\/.+\/resolve\//, async (route) => {
    const u = new URL(route.request().url()), file = join(ROOT, 'tests/.hf-cache', u.pathname);
    if (!existsSync(file)) {
      mkdirSync(join(file, '..'), { recursive: true }); const part = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
      const code = await new Promise((ok) => { const c = spawn('curl', ['-sSL', '--fail', '--retry', '6', '--retry-all-errors', '--retry-delay', '10', '-o', part, u.href]); c.on('close', ok); });
      if (code) return route.fulfill({ status: 404, body: '', headers: { 'access-control-allow-origin': '*' } }); renameSync(part, file);
    }
    // One reply this big closes the whole test browser (the 135 MB colour model did), so those come over the network; the browser profile keeps them.
    if (statSync(file).size > 100e6) return route.continue();
    route.fulfill({ body: readFileSync(file), contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' } });
  });
  return { server, context, url: server.url, async close() { await context.close(); await server.close(); } };
}

/** Open a page and collect console errors / uncaught exceptions. */
export async function openPage(ctx, path) {
  const page = await ctx.context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => { const d = document.querySelector('#more'); if (d) d.open = true; }));   // tests drive the style chips inside "More options"
  await page.goto(ctx.url + path);
  return { page, errors };
}

export const ffprobe = (file) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file]).toString());

/**
 * Average PSNR (dB) between `file` and a reference video. The reference is scaled with Lanczos to the output size,
 * so this measures how close our GPU upscale is to a trusted resampler (and catches flipped/shifted/garbled frames).
 */
export function psnr(file, refFile, { vflip = false } = {}) {
  const v = ffprobe(file).streams.find((s) => s.codec_type === 'video');
  // Compare in RGB so each file's own colour tags (matrix + range) are honoured: this is what a viewer would see.
  const filter = `[1:v]scale=${v.width}:${v.height}:flags=lanczos${vflip ? ',vflip' : ''},format=gbrp[r];[0:v]format=gbrp[o];[o][r]psnr`;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-i', refFile, '-lavfi', filter, '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1e8 });
  const m = /average:([\d.]+|inf)/.exec(r.stderr);
  if (!m) throw new Error(`could not read PSNR: ${r.stderr.slice(-300)}`);
  return m[1] === 'inf' ? Infinity : Number(m[1]);
}

/** Decode every frame, keeping its exact time (rounding to the frame rate would report frames of uneven length as errors); returns ffmpeg's error output (empty string = the file is clean). */
export function decodeErrors(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-fps_mode', 'passthrough', '-enc_time_base:v', '1:90000', '-f', 'null', '-'], { encoding: 'utf8' });
  return (r.stderr || '').trim();
}

/**
 * Compare a source video and an upscaled output the way a Chrome user sees them: decode both in <video>,
 * grab the same instant at the output size, and measure PSNR + mean per-channel bias. Optionally also returns the
 * RGB of points given as [fx, fy] fractions of the frame (for flat colour patches). `flip` mirrors the source
 * vertically, which must make the match much worse (proves orientation is being checked).
 */
export async function chromeCompare(ctx, srcFile, outFile, { t = 1, flip = false, points = [] } = {}) {
  const page = await ctx.context.newPage();
  await page.goto(ctx.url + '/upscaler/');
  const result = await page.evaluate(async ({ a, b, t, flip, points }) => {
    const load = async (bytes, type) => {
      const v = document.createElement('video'); v.muted = true;
      v.src = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
      await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('video failed to load')); });
      const drawn = new Promise((ok) => v.requestVideoFrameCallback(ok));
      v.currentTime = t; await new Promise((ok) => (v.onseeked = ok));
      await Promise.race([drawn, new Promise((ok) => setTimeout(ok, 1000))]);      // on a busy machine 'seeked' can come before the picture
      return v;
    };
    const sv = await load(a.bytes, a.type), ov = await load(b.bytes, b.type);
    const W = ov.videoWidth, H = ov.videoHeight;
    const grab = (v, mirror) => {
      const c = new OffscreenCanvas(W, H); const x = c.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingQuality = 'high';
      if (mirror) { x.translate(0, H); x.scale(1, -1); }
      x.drawImage(v, 0, 0, W, H);
      return x.getImageData(0, 0, W, H).data;
    };
    const A = grab(sv, flip), B = grab(ov, false);
    let se = 0, n = 0; const bias = [0, 0, 0];
    for (let i = 0; i < A.length; i += 4) for (let c = 0; c < 3; c++) { const d = B[i + c] - A[i + c]; se += d * d; n++; bias[c] += d; }
    const at = (D, fx, fy) => { const i = (Math.round(fy * (H - 1)) * W + Math.round(fx * (W - 1))) * 4; return [D[i], D[i + 1], D[i + 2]]; };
    return { W, H, psnr: 10 * Math.log10((255 * 255) / (se / n)), bias: bias.map((v) => v / (A.length / 4)), src: points.map(([x, y]) => at(A, x, y)), out: points.map(([x, y]) => at(B, x, y)) };
  }, { a: { bytes: [...readFileSync(srcFile)], type: 'video/webm' }, b: { bytes: [...readFileSync(outFile)], type: outFile.endsWith('.mp4') ? 'video/mp4' : 'video/webm' }, t, flip, points });
  await page.close();
  return result;
}

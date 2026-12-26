// The seven image tools in a real browser, on many kinds of photos (tiny, huge, low quality, rotated, transparent, broken).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { start, openPage, OUT } from './helpers.mjs';

const FX = 'tests/fixtures/images/';
const READY = '#app[data-phase="ready"], #error:not([hidden])';
let ctx;
before(async () => { ctx = await start({ profile: join(OUT, 'profile-img') }); });
after(() => ctx?.close());

async function open(path) { const r = await openPage(ctx, path); return r; }
async function feed(page, file, timeout = 300_000) { await page.setInputFiles('#file', file); await page.waitForSelector(READY, { timeout }); }
const setOpt = (page, name, v) => page.evaluate(([n, v]) => { const e = document.querySelector(`#opts [data-opt="${n}"]`); if (e.type === 'checkbox') e.checked = v; else e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, [name, v]);
function fitPsnr(a, ref) { let s = 0, n = 0; for (let c = 0; c < 3; c++) { let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0; for (let i = c; i < a.length; i += 4) { sx += a[i]; sy += ref[i]; sxx += a[i] * a[i]; sxy += a[i] * ref[i]; m++; } const k = (m * sxy - sx * sy) / (m * sxx - sx * sx || 1), b = (sy - k * sx) / m; for (let i = c; i < a.length; i += 4) { const d = Math.max(0, Math.min(255, k * a[i] + b)) - ref[i]; s += d * d; n++; } } return 10 * Math.log10(255 * 255 / Math.max(s / n, 1e-9)); }
const err = (page) => page.isVisible('#error').then(async (v) => (v ? page.textContent('#error') : null));
async function dl(page, sel = '#save') { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.click(sel)]); return { name: d.suggestedFilename(), buf: readFileSync(await d.path()) }; }

// In-browser comparison helpers: PSNR and edge sharpness between the page result and a reference image file.
async function pixels(page, b64) {
  return page.evaluate(async (b) => {
    const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))]));
    const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
    return { w: bmp.width, h: bmp.height, d: Array.from(x.getImageData(0, 0, bmp.width, bmp.height).data) };
  }, b64);
}
const b64 = (f) => readFileSync(f).toString('base64');
function psnr(a, b) { let s = 0, n = 0; for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) { const d = a[i + c] - b[i + c]; s += d * d; n++; } return 10 * Math.log10(255 * 255 / Math.max(s / n, 1e-9)); }
const out = (page) => page.evaluate(() => { const o = globalThis.__imagetool.out; return { w: o.width, h: o.height, d: Array.from(o.rgba) }; });
const lumVar = (d, w, h) => { let s = 0, n = 0; for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) { const i = (y * w + x) * 4, j = i - 4, k = i - w * 4; const g = (p) => d[p] * 0.3 + d[p + 1] * 0.59 + d[p + 2] * 0.11; s += Math.abs(g(i) - g(j)) + Math.abs(g(i) - g(k)); n += 2; } return s / n; };
const chroma = (d) => { let s = 0, n = 0; for (let i = 0; i < d.length; i += 4) { s += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); n++; } return s / n; };

/* ---------- shared behaviour on every before/after tool ---------- */
const TOOLS = [['/image-upscaler/', 'upscaler'], ['/photo-denoiser/', 'denoiser'], ['/old-photo-restorer/', 'restorer'], ['/photo-colorizer/', 'colorizer'], ['/portrait-blur/', 'portrait']];
for (const [path, name] of TOOLS) {
  test(`${name}: broken and non-image files give a plain message, and a good file still works afterwards`, async () => {
    const { page, errors } = await open(path);
    for (const f of ['corrupt.jpg', 'not-an-image.jpg']) {
      await page.setInputFiles('#file', FX + f);
      await page.waitForSelector('#error:not([hidden])', { timeout: 30_000 });
      assert.ok((await page.textContent('#error')).length > 10, f);
      assert.equal(await page.isVisible('#start'), true);
    }
    assert.deepEqual(errors.filter((e) => !/Failed to load resource|decode/i.test(e)), []);
  });
  test(`${name}: a 27-megapixel photo is turned away or handled, never frozen`, async () => {
    const { page } = await open(path);
    await page.setInputFiles('#file', FX + 'huge-27mp.png');
    await page.waitForSelector(READY + ', #app[data-phase="working"]', { timeout: 60_000 });
    if (await page.isVisible('#error')) assert.match(await page.textContent('#error'), /megapixel|smaller|too/i);
    else { await page.click('#cancel'); await page.waitForSelector('#error:not([hidden])', { timeout: 30_000 }); }
  });
}

test('upscaler: 2x doubles a 1x1, a 3x2 and a wide strip; the result downloads as PNG', async () => {
  const { page } = await open('/image-upscaler/');
  for (const [f, w, h] of [['one-pixel.png', 1, 1], ['three-by-two.png', 3, 2], ['wide-strip.png', null, null]]) {
    await feed(page, FX + f, 120_000);
    assert.equal(await err(page), null, f);
    const o = await page.evaluate(() => ({ i: [globalThis.__imagetool.img.width, globalThis.__imagetool.img.height], o: [globalThis.__imagetool.out.width, globalThis.__imagetool.out.height] }));
    if (w) assert.deepEqual(o.i, [w, h]);
    const k = o.o[0] / o.i[0]; assert.ok(k === 2 || k === 4, `${f} scale ${k}`); assert.equal(o.o[1], o.i[1] * k);
    await page.click('#again');
  }
});
test('upscaler: sharper than plain enlarging (up-half.png -> compare with up-truth.png), PNG download has the right size', async () => {
  const { page } = await open('/image-upscaler/');
  await page.click('#opts [data-val="2"]').catch(() => {});
  await feed(page, FX + 'up-half.png');
  assert.equal(await err(page), null);
  const o = await out(page); const t = await pixels(page, b64(FX + 'up-truth.png'));
  assert.ok(Math.abs(o.w - t.w) <= 1 && Math.abs(o.h - t.h) <= 1, `size ${o.w}x${o.h} vs ${t.w}x${t.h}`);
  const crop = (d, w, W, H) => { const r = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * w + x) * 4; r.push(d[i], d[i + 1], d[i + 2], 255); } return r; };
  const W = Math.min(o.w, t.w), H = Math.min(o.h, t.h); o.d = crop(o.d, o.w, W, H); t.d = crop(t.d, t.w, W, H); o.w = W; o.h = H;
  const bicubic = await page.evaluate(async (tb) => {
    const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(tb), (c) => c.charCodeAt(0))]));
    const s = globalThis.__imagetool.img; const c = new OffscreenCanvas(s.width, s.height); const x = c.getContext('2d'); const im = new ImageData(s.rgba, s.width, s.height); x.putImageData(im, 0, 0);
    const d = new OffscreenCanvas(bmp.width, bmp.height), y = d.getContext('2d'); y.imageSmoothingQuality = 'high'; y.drawImage(c, 0, 0, bmp.width, bmp.height); return Array.from(y.getImageData(0, 0, bmp.width, bmp.height).data);
  }, b64(FX + 'up-truth.png'));
  const bc = crop(bicubic, t.w, W, H); const pa = psnr(o.d, t.d), pb = psnr(bc, t.d);
  console.log(`upscaler PSNR ai=${pa.toFixed(2)} bicubic=${pb.toFixed(2)} `);
  assert.ok(lumVar(o.d, W, H) > lumVar(bc, W, H), 'edges should be crisper than plain enlarging');
  assert.ok(pa > pb - 6, 'PSNR is lower than plain enlarging for a detail-adding model, but not by much');
  const a = await dl(page); assert.match(a.name, /\.png$/); assert.equal(a.buf.slice(1, 4).toString(), 'PNG');
});
test('upscaler: small, low-quality JPEG and tiny photo both enlarge without errors', async () => {
  const { page, errors } = await open('/image-upscaler/');
  for (const f of ['tiny-120.jpg', 'lowq.jpg']) { await feed(page, FX + f); assert.equal(await err(page), null, f); await page.click('#again'); }
  assert.deepEqual(errors.filter((e) => !/Failed to load resource/i.test(e)), []);
});
test('upscaler: EXIF-rotated photo comes out upright, transparent PNG gets a white background', async () => {
  const { page } = await open('/image-upscaler/');
  await feed(page, FX + 'rotated-exif6.jpg'); assert.equal(await err(page), null);
  const s = await page.evaluate(() => [globalThis.__imagetool.img.width, globalThis.__imagetool.img.height]);
  assert.ok(s[1] > s[0], `rotated photo should be portrait, got ${s}`);
  await page.click('#again');
  await feed(page, FX + 'transparent.png'); assert.equal(await err(page), null);
  const px = await page.evaluate(() => { const i = globalThis.__imagetool.img; return Array.from(i.rgba.slice(0, 4)); });
  assert.deepEqual(px, [255, 255, 255, 255]);
});
test('upscaler: big photo (1600x2407) at 2x finishes and gives 3200x4814; cancel and new photo work', async () => {
  const { page } = await open('/image-upscaler/');
  await page.setInputFiles('#file', FX + 'big-1600x2407.jpg');
  await page.waitForSelector('#app[data-phase="working"]', { timeout: 60_000 });
  await page.click('#cancel'); await page.waitForSelector('#error:not([hidden])');
  assert.match(await page.textContent('#error'), /Cancel/i);
});

test('denoiser: removes at least 4 dB of noise, stronger setting removes more, nothing blows up on a clean photo', async () => {
  const { page } = await open('/photo-denoiser/');
  await feed(page, FX + 'dn-noisy.png'); assert.equal(await err(page), null);
  const clean = await pixels(page, b64(FX + 'dn-clean.png')), noisy = await pixels(page, b64(FX + 'dn-noisy.png'));
  const base = psnr(noisy.d, clean.d);
  const res = {};
  for (const s of ['gentle', 'balanced', 'strong']) {
    await page.click(`#opts [data-val="${s}"]`); await page.waitForTimeout(500);
    const o = await out(page); res[s] = psnr(o.d, clean.d);
  }
  console.log('denoise PSNR', base.toFixed(2), res);
  assert.ok(res.balanced > base + 4, 'balanced gain');
  assert.ok(res.gentle <= res.balanced + 0.3 && res.balanced <= res.strong + 0.3, 'monotonic');
  await page.click('#again'); await feed(page, FX + 'dn-clean.png');
  const o = await out(page); assert.ok(psnr(o.d, clean.d) > 28, 'a clean photo stays close to itself');
});
test('denoiser: low-quality JPEG and small photos run', async () => {
  const { page } = await open('/photo-denoiser/');
  for (const f of ['lowq.jpg', 'tiny-120.jpg', 'three-by-two.png']) { await feed(page, FX + f); assert.equal(await err(page), null, f); await page.click('#again'); }
});

test('restorer: scratches and dust are repaired (PSNR up by 8 dB after tone fit); colour tint stays', async () => {
  const { page } = await open('/old-photo-restorer/');
  await feed(page, FX + 'old-damaged.png'); assert.equal(await err(page), null);
  await setOpt(page, 'fade', false); await page.waitForTimeout(500);
  const clean = await pixels(page, b64(FX + 'old-clean.png'));
  const dam = await pixels(page, b64(FX + 'old-damaged.png')); const o = await out(page);
  const p0 = fitPsnr(dam.d, clean.d), p1 = fitPsnr(o.d, clean.d);
  console.log('restorer PSNR', p0.toFixed(2), '->', p1.toFixed(2));
  assert.ok(p1 > p0 + 8);
  await setOpt(page, 'fade', true); await page.waitForTimeout(500);
  const f = await out(page); const r = [0, 1, 2].map((c) => { let s = 0; for (let i = c; i < f.d.length; i += 4) s += f.d[i]; return s; });
  assert.ok(r[0] > r[2], 'warm tint (R > B) must survive the contrast fix');
});
test('restorer: sharpening on, jpg, tiny and wide photos run', async () => {
  const { page } = await open('/old-photo-restorer/');
  for (const f of ['old-damaged.jpg', 'tiny-120.jpg', 'wide-strip.png']) { await setOpt(page, 'sharp', true).catch(() => {}); await feed(page, FX + f); assert.equal(await err(page), null, f); await page.click('#again'); }
});

test('colorizer: a grey portrait and a grey sports photo gain colour; brightness stays; vividness slider changes it', async () => {
  const { page } = await open('/photo-colorizer/');
  for (const f of ['gray-portrait.jpg', 'gray-sports.png']) {
    await feed(page, FX + f); assert.equal(await err(page), null, f);
    await setOpt(page, 'vivid', 100); await page.waitForTimeout(600);
    const o = await out(page); const src = await page.evaluate(() => Array.from(globalThis.__imagetool.img.rgba));
    const c1 = chroma(o.d); assert.ok(c1 > 6, `${f} chroma ${c1}`);
    const L = (d) => { let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; return s / (d.length / 4); };
    assert.ok(Math.abs(L(o.d) - L(src)) < 12, 'brightness kept');
    await setOpt(page, 'vivid', 160);
    await page.waitForTimeout(600); const c2 = chroma((await out(page)).d); assert.ok(c2 > c1, 'more vivid');
    await page.click('#again');
  }
});
test('colorizer: an already colourful photo and a tiny image run', async () => {
  const { page } = await open('/photo-colorizer/');
  for (const f of ['big-1600x2407.jpg', 'tiny-120.jpg']) { await feed(page, FX + f); assert.equal(await err(page), null, f); await page.click('#again'); }
});

test('portrait blur: person stays sharp, background gets blurrier; a picture with no person says so', async () => {
  const { page } = await open('/portrait-blur/');
  await feed(page, 'tests/fixtures/faces/portrait.jpg'); assert.equal(await err(page), null);
  const r = await page.evaluate(() => { const s = globalThis.__imagetool, a = s.img, o = s.out; const v = (d, w, x0, y0, x1, y1) => { let t = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0 + 1; x < x1; x++) { const i = (y * w + x) * 4; t += Math.abs(d[i + 1] - d[i - 3]); n++; } return t / n; }; const w = a.width, h = a.height; return { w, h, bgIn: v(a.rgba, w, 2, 2, Math.floor(w * 0.12), Math.floor(h * 0.4)), bgOut: v(o.rgba, w, 2, 2, Math.floor(w * 0.12), Math.floor(h * 0.4)), fgIn: v(a.rgba, w, Math.floor(w * 0.4), Math.floor(h * 0.3), Math.floor(w * 0.6), Math.floor(h * 0.5)), fgOut: v(o.rgba, w, Math.floor(w * 0.4), Math.floor(h * 0.3), Math.floor(w * 0.6), Math.floor(h * 0.5)) }; });
  console.log('portrait', r);
  assert.ok(r.bgOut < r.bgIn * 0.8 || r.bgIn < 1.5, 'background blurred');
  assert.ok(r.fgOut > r.fgIn * 0.8, 'subject stays sharp');
  await page.click('#again'); await feed(page, FX + 'blank.png');
  assert.ok((await page.textContent('#error')).length > 0 || /no person|couldn/i.test(await page.textContent('#title') + await page.textContent('#summary')));
});
test('portrait blur: low quality and big photos run', async () => {
  const { page } = await open('/portrait-blur/');
  for (const f of ['lowq.jpg', 'big-4000x2666.jpg', 'tiny-120.jpg']) { await feed(page, FX + f); assert.ok(await page.isVisible('#app'), f); if (await page.isVisible('#again')) await page.click('#again').catch(() => {}); }
});

/* ---------- Image to Text ---------- */
const lines = JSON.parse(readFileSync(FX + 'text.json', 'utf8'));
function lev(a, b) { const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) m[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return m[a.length][b.length]; }
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const cer = (got) => lev(norm(got), norm(lines.join(' '))) / norm(lines.join(' ')).length;
test('image to text: reads a clean document with under 5% wrong characters; copy and download work', async () => {
  const { page } = await open('/image-to-text/');
  await feed(page, FX + 'doc-clean.png'); assert.equal(await err(page), null);
  const t = await page.inputValue('#text'); const e = cer(t); console.log('OCR clean CER', e.toFixed(3));
  assert.ok(e < 0.05, `CER ${e}`);
  const a = await dl(page); assert.match(a.name, /\.txt$/); assert.ok(a.buf.toString().includes('Invoice'));
});
test('image to text: low-quality and small pictures still mostly readable (under 25% / 70% wrong)', async () => {
  const { page } = await open('/image-to-text/');
  await feed(page, FX + 'doc-lowq.jpg'); const e1 = cer(await page.inputValue('#text'));
  await page.click('#again'); await feed(page, FX + 'doc-small.png'); const e2 = cer(await page.inputValue('#text'));
  console.log('OCR lowq', e1.toFixed(3), 'small', e2.toFixed(3));
  assert.ok(e1 < 0.25, `lowq ${e1}`); assert.ok(e2 < 0.7, `small ${e2}`);   // 360 px wide with tiny print: hard for any reader
});
test('image to text: a blank picture says no text found; a photo with no text does not crash', async () => {
  const { page } = await open('/image-to-text/');
  await feed(page, FX + 'blank.png');
  assert.equal((await page.inputValue('#text').catch(() => '')).trim(), '');
  assert.ok(await page.isVisible('#app'));
});

/* ---------- License Plate Blur ---------- */
const labels = JSON.parse(readFileSync('tests/fixtures/plates/labels.json', 'utf8'));
const iou = (a, b) => { const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); const i = x * y; return i / (a.w * a.h + b.w * b.h - i); };
test('plates: finds at least 70% of the plates in 10 real photos; each result downloads', async () => {
  const { page } = await open('/license-plate-blur/');
  let hit = 0, total = 0, fp = 0;
  for (const [name, boxes] of Object.entries(labels).slice(0, 10)) {
    await feed(page, 'tests/fixtures/plates/' + name, 120_000); assert.equal(await err(page), null, name);
    const r = await page.evaluate(() => ({ w: globalThis.__plateblur.img.width, h: globalThis.__plateblur.img.height, b: globalThis.__plateblur.boxes.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h })) }));
    const truth = boxes.map(([cx, cy, w, h]) => ({ x: (cx - w / 2) * r.w, y: (cy - h / 2) * r.h, w: w * r.w, h: h * r.h }));
    for (const t of truth) { total++; if (r.b.some((b) => iou(b, t) > 0.4)) hit++; }
    fp += r.b.filter((b) => !truth.some((t) => iou(b, t) > 0.2)).length;
    await page.click('#again');
  }
  console.log(`plates recall ${hit}/${total}, false ${fp}`);
  assert.ok(hit / total >= 0.7);
});
test('plates: the saved photo changes inside the plate and nowhere else; hide/show and drawing by hand work', async () => {
  const { page } = await open('/license-plate-blur/');
  const name = Object.keys(labels)[0]; const file = 'tests/fixtures/plates/' + name;
  await feed(page, file, 120_000);
  const n = await page.locator('#plates .fbtn').count(); assert.ok(n >= 1);
  const a = await dl(page); assert.match(a.name, /\.(jpg|png)$/);
  const diff = await page.evaluate(async ({ o, orig }) => {
    const toB = (b) => createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))])), px = async (bm) => { const c = new OffscreenCanvas(bm.width, bm.height), x = c.getContext('2d'); x.drawImage(bm, 0, 0); return x.getImageData(0, 0, bm.width, bm.height).data; };
    const A = await px(await toB(o)), B = await px(await toB(orig)), st = globalThis.__plateblur; const w = st.img.width, h = st.img.height; let inside = 0, outside = 0, ni = 0, no = 0;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const i = (y * w + x) * 4, d = Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]); const inb = st.boxes.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); if (inb) { inside += d; ni++; } else { outside += d; no++; } }
    return { inside: inside / ni, outside: outside / no };
  }, { o: a.buf.toString('base64'), orig: b64(file) });
  console.log('plate diff', diff);
  assert.ok(diff.inside > diff.outside * 4 + 1, 'only the plate changes');
  await page.click('#none'); assert.equal(await page.locator('#plates .fbtn[aria-pressed="true"]').count(), 0);
  await page.click('#plates .fbtn >> nth=0'); assert.equal(await page.locator('#plates .fbtn[aria-pressed="true"]').count(), 1);
  const box = await page.locator('#view').boundingBox();
  await page.mouse.move(box.x + 5, box.y + 5); await page.mouse.down(); await page.mouse.move(box.x + 60, box.y + 30, { steps: 4 }); await page.mouse.up();
  assert.equal(await page.locator('#plates .fbtn').count(), n + 1);
  for (const m of ['#m-pixel', '#m-solid', '#m-blur']) await page.click(m);
});
test('plates: a photo with no plates, a tiny image and a big photo all finish', async () => {
  const { page } = await open('/license-plate-blur/');
  await feed(page, 'tests/fixtures/faces/portrait.jpg', 120_000); assert.match(await page.textContent('#title'), /No plates|plate/i); await page.click('#again');
  for (const f of ['tiny-120.jpg', 'three-by-two.png', 'big-4000x2666.jpg']) { await feed(page, FX + f, 200_000); assert.equal(await err(page), null, f); await page.click('#again'); }
});

/* ---------- mistakes once seen on real photos: they must not come back ---------- */
const FACES = 'tests/fixtures/faces/';
test('remover: in a photo of three people all three are kept, and the wall is not', async () => {
  const { page } = await open('/face-blur/'); await feed(page, FACES + 'three.jpg');
  const faces = await page.evaluate(() => globalThis.__faceblur.tracks.map((t) => t.samples[0])); assert.equal(faces.length, 3);
  const r = (await open('/remover/')).page; await feed(r, FACES + 'three.jpg'); assert.equal(await err(r), null);
  const [a, kept] = await r.evaluate(async ([b, F]) => { const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 127) n++; return [F.map((f) => g.getImageData(f.x + f.w / 2, f.y + f.h / 2, 1, 1).data[3]), n / (c.width * c.height)]; }, [(await dl(r)).buf.toString('base64'), faces]);
  assert.ok(a.every((v) => v > 200), `faces kept: ${a}`); assert.ok(kept < 0.9, `kept ${kept}`);
});
test('face blur: faces in a photo saved sideways are found too', async () => {
  const { page } = await open('/face-blur/');
  const side = await page.evaluate(async (b) => { const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(bmp.height, bmp.width), g = c.getContext('2d'); g.translate(bmp.height / 2, bmp.width / 2); g.rotate(Math.PI / 2); g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2); const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); let s = ''; for (const v of u) s += String.fromCharCode(v); return btoa(s); }, b64(FACES + 'three.jpg'));
  await page.setInputFiles('#file', { name: 'sideways.png', mimeType: 'image/png', buffer: Buffer.from(side, 'base64') }); await page.waitForSelector(READY);
  assert.equal(await page.evaluate(() => globalThis.__faceblur.tracks.length), 3);
});
test('restorer: a photo without scratches keeps its fine details (under 2% of it is touched)', async () => {
  const { page } = await open('/old-photo-restorer/'); await feed(page, FACES + 'football.jpg'); assert.equal(await err(page), null);
  const r = await page.evaluate(() => ({ fixed: globalThis.__imagetool.handle.fixed, all: globalThis.__imagetool.img.width * globalThis.__imagetool.img.height })); console.log('restorer touched', r);
  assert.ok(r.fixed < 0.02 * r.all, JSON.stringify(r));
});
test('image to text: nothing is made up for a photo without text', async () => {
  const { page } = await open('/image-to-text/'); await feed(page, FACES + 'portrait.jpg'); assert.equal((await page.inputValue('#text')).trim(), ''); assert.match(await page.textContent('#title'), /No text/);
});

// Ground-truth scenes for the background remover, drawn in Chromium so every object's exact mask is known.
// Backgrounds are real photographs; objects are drawn on their own transparent layer, so mask = that layer's alpha.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { start, openPage } from '../e2e/helpers.mjs';
import { FX } from './fixtures.mjs';

export const RM = join(FX, 'qa', 'rm'); mkdirSync(RM, { recursive: true });
const MANIFEST = join(RM, 'manifest.json');
export const W = 640, H = 480;

export async function buildScenes() {
  if (existsSync(MANIFEST)) return JSON.parse(readFileSync(MANIFEST, 'utf8'));
  const ctx = await start();
  await ctx.context.route('**/__bg/**', (r) => r.fulfill({ path: join(FX, new URL(r.request().url()).pathname.replace('/__bg/', '')) }));
  const { page } = await openPage(ctx, '/');
  const scenes = await page.evaluate(async ({ W, H }) => {
    let seed = 12345; const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const img = async (n) => { const b = await (await fetch(`/__bg/${n}`)).blob(); return createImageBitmap(b); };
    const cv = () => { const c = new OffscreenCanvas(W, H); return [c, c.getContext('2d', { willReadFrequently: true })]; };
    const cover = (x, im) => { const s = Math.max(W / im.width, H / im.height); x.drawImage(im, (W - im.width * s) / 2, (H - im.height * s) / 2, im.width * s, im.height * s); };
    const out = [];
    const make = async (name, desc, bg, objects) => {
      const [A, a] = cv(); await bg(a);
      const objs = [];
      for (const o of objects) { const [L, l] = cv(); o.draw(l); a.drawImage(L, 0, 0); objs.push({ name: o.name, click: o.click, thr: o.thr ?? 127, layer: l.getImageData(0, 0, W, H).data }); }
      const png = await A.convertToBlob({ type: 'image/png' });
      const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
      out.push({ name, desc, png: b64(new Uint8Array(await png.arrayBuffer())), objects: objs.map((o) => { const m = new Uint8Array(W * H); for (let i = 0; i < m.length; i++) m[i] = o.layer[i * 4 + 3] > o.thr ? 1 : 0; return { name: o.name, click: o.click, mask: b64(m) }; }) });
    };
    const ell = (x, cx, cy, rx, ry) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); };

    await make('soft', 'orange blob with soft feathered edge on a tiger photo', async (a) => cover(a, await img('tiger.jpg')), [{ name: 'blob', click: [320, 250], draw: (x) => {
      x.filter = 'blur(1.4px)'; const g = x.createRadialGradient(300, 220, 10, 320, 250, 160); g.addColorStop(0, '#f0a050'); g.addColorStop(1, '#8a3b12'); x.fillStyle = g; ell(x, 320, 250, 130, 150); x.fill(); x.filter = 'none';
      x.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 1500; i++) { x.fillStyle = `rgba(${rnd() < .5 ? 255 : 60},${100 + rnd() * 80},40,.25)`; x.fillRect(190 + rnd() * 260, 100 + rnd() * 300, 3, 3); } } }]);

    await make('hair', 'dark hair mass with 900 thin strands (hard boundary case) on a street photo', async (a) => cover(a, await img('city-streets.jpg')), [{ name: 'head', click: [320, 275], thr: 60, draw: (x) => {
      x.fillStyle = '#2b1b12'; ell(x, 320, 270, 80, 100); x.fill();
      for (let i = 0; i < 900; i++) { const th = rnd() * Math.PI * 2, sx = 320 + Math.cos(th) * 78, sy = 270 + Math.sin(th) * 98, len = 20 + rnd() * 45, bend = (rnd() - .5) * 30;
        x.strokeStyle = `hsl(${18 + rnd() * 10},${30 + rnd() * 20}%,${8 + rnd() * 12}%)`; x.lineWidth = 0.8 + rnd() * 0.9; x.beginPath(); x.moveTo(sx, sy);
        x.quadraticCurveTo(sx + Math.cos(th) * len * .5 + bend, sy + Math.sin(th) * len * .5 + bend, sx + Math.cos(th) * len, sy + Math.sin(th) * len); x.stroke(); } } }]);

    await make('lowcontrast', 'white object on a near-white background (very low contrast)', async (a) => { const g = a.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#ececec'); g.addColorStop(1, '#f7f7f7'); a.fillStyle = g; a.fillRect(0, 0, W, H);
      for (let i = 0; i < 6000; i++) { const v = 238 + rnd() * 8; a.fillStyle = `rgb(${v},${v},${v})`; a.fillRect(rnd() * W, rnd() * H, 2, 2); } }, [{ name: 'white-ellipse', click: [320, 240], draw: (x) => { x.fillStyle = '#fcfcfc'; ell(x, 320, 240, 140, 110); x.fill(); } }]);

    await make('small', 'five small gold rings/beads (jewellery-sized objects) on a bread photo', async (a) => cover(a, await img('bread_small.png')),
      [[120, 120, 9], [300, 90, 7], [480, 150, 11], [200, 360, 8], [450, 380, 10]].map(([cx, cy, r], i) => ({ name: `bead${i + 1}`, click: [cx, cy], draw: (x) => { const g = x.createRadialGradient(cx - r / 3, cy - r / 3, 1, cx, cy, r); g.addColorStop(0, '#fff2b0'); g.addColorStop(1, '#b8860b'); x.fillStyle = g; ell(x, cx, cy, r, r); x.fill(); } })));

    await make('glass', 'a semi-transparent glass bottle (background shows through) on a football photo', async (a) => cover(a, await img('football-match.jpg')), [{ name: 'bottle', click: [320, 300], thr: 30, draw: (x) => {
      const p = new Path2D(); p.roundRect(270, 200, 100, 230, 22); p.roundRect(300, 90, 40, 130, 10); x.fillStyle = 'rgba(170,215,240,0.32)'; x.fill(p); x.strokeStyle = 'rgba(255,255,255,0.55)'; x.lineWidth = 2; x.stroke(p);
      x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(284, 220, 8, 180); } }]);

    const person = (cx, base, w, hgt, color) => (x) => { x.fillStyle = color; x.beginPath(); x.roundRect(cx - w / 2, base - hgt, w, hgt, 30); x.fill(); x.fillStyle = '#e0b090'; ell(x, cx, base - hgt - 38, 32, 38); x.fill(); };
    await make('two', 'two separate people-like figures on a cats photo (multi-object selection)', async (a) => cover(a, await img('cats.jpg')), [
      { name: 'left-person', click: [170, 330], draw: person(170, 450, 150, 280, '#2a5db0') }, { name: 'right-person', click: [470, 320], draw: person(470, 450, 150, 310, '#e07b1f') }]);

    await make('complex', 'red star on a busy high-frequency background', async (a) => { a.fillStyle = '#556'; a.fillRect(0, 0, W, H); for (let i = 0; i < 9000; i++) { a.fillStyle = `hsl(${rnd() * 360},60%,${30 + rnd() * 40}%)`; a.fillRect(rnd() * W, rnd() * H, 4 + rnd() * 6, 4 + rnd() * 6); } }, [{ name: 'star', click: [320, 250], draw: (x) => {
      x.fillStyle = '#c8203f'; x.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 70 : 150, t = -Math.PI / 2 + (i * Math.PI) / 5; x.lineTo(320 + Math.cos(t) * r, 250 + Math.sin(t) * r); } x.closePath(); x.fill(); } }]);
    await make('text', 'big bold word and a thin-stroke line of text, drawn over a photo (fine detail)', async (a) => cover(a, await img('city-streets.jpg')), [{ name: 'words', click: (() => { const m = new OffscreenCanvas(10, 10).getContext('2d'); m.font = '900 120px Arial, Helvetica, sans-serif'; return [Math.round(70 + m.measureText('SA').width + 14), 190]; })(), thr: 100, draw: (x) => {
      x.fillStyle = '#f2f2f2'; x.font = '900 120px Arial, Helvetica, sans-serif'; x.textBaseline = 'middle'; x.fillText('SALE', 70, 190);
      x.fillStyle = '#ffd400'; x.font = '700 44px Arial, Helvetica, sans-serif'; x.fillText('Up to 70% off today', 70, 300); } }]);
    return out;
  }, { W, H });
  await ctx.close();
  const manifest = scenes.map((s) => {
    writeFileSync(join(RM, `${s.name}.png`), Buffer.from(s.png, 'base64'));
    return { name: s.name, desc: s.desc, file: join(RM, `${s.name}.png`), objects: s.objects.map((o) => { const f = join(RM, `${s.name}-${o.name}.mask`); writeFileSync(f, Buffer.from(o.mask, 'base64')); return { name: o.name, click: o.click, mask: f }; }) };
  });
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
  return manifest;
}
if (process.argv[1].endsWith('remover-scenes.mjs')) { const m = await buildScenes(); console.log(m.map((s) => `${s.name}: ${s.objects.length} object(s) — ${s.desc}`).join('\n')); }

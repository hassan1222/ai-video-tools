import { videoToolPage } from '../assets/lib/video-tool-page.js';
import { openVideo, scanFrames, frameAt, blurVideo } from '../assets/lib/blur-video.js';
import { openFastPool } from '../assets/lib/fast-pool.js';
import { findPlates } from '../assets/lib/image-ai.js';
import { buildTracks, coverAt, grow, rangesOf } from '../assets/lib/face-track.js';
import { leave, greyOf, followAll } from '../assets/lib/plate-track.js';
import { hide } from '../assets/lib/face-blur-draw.js';

const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
let mode = 'blur';
const s = videoToolPage({
  page: 'vplates', needs: 'videoai', suffix: 'plates-hidden', working: 'Hiding the plates…',
  analyse: async (s, { signal, progress }) => {
    const pool = await openFastPool('plates', { signal, forceCpu: s.cpu, probe: () => ({ images: { data: new Float32Array(3 * 640 * 640).map((_, i) => (i * 37) % 255), dims: [1, 3, 640, 640] } }), onProgress: (p, cached) => progress(cached ? 'Starting the AI model…' : 'Getting the AI model (36 MB)…', cached || p >= 1 ? null : p) });
    const stop = () => pool.dispose(); signal.addEventListener('abort', stop, { once: true });
    let video = null;
    try {
      video = await openVideo(s.file); const step = video.duration <= 120 ? 0.1 : video.duration <= 600 ? 0.2 : 0.4, frames = [], greys = [], small = video.duration / step > 600 ? 360 : 480, busy = new Set(); s.data.step = step;
      await scanFrames(video, { step, long: 1280, signal, onProgress: (p) => progress('Looking for number plates…', Math.min(p, 0.99)),
        onFrame: async (canvas, t, k) => {
          const { width, height } = canvas, rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data, f = { t, faces: [] }; frames.push(f); greys.push(greyOf(rgba, width, height, small));
          const job = findPlates(pool, { rgba, width, height, threshold: 0.15 }).then((b) => { f.faces = b.map((x) => ({ x: x.x / k, y: x.y / k, w: x.w / k, h: x.h / k, score: x.score })); }).finally(() => busy.delete(job)); busy.add(job); job.catch(() => {});
          if (busy.size > pool.lanes) await Promise.race(busy);
        } });
      await Promise.all(busy);
      let tracks = buildTracks(frames, { maxGap: Math.max(1, step * 4), reach: 2 }).filter((k) => Math.max(...k.samples.map((x) => x.score)) >= 0.45 && (k.samples.length >= 2 || frames.length < 4));     // seen twice, and clearly at least once
      tracks = followAll(tracks, greys, frames.map((f) => f.t));
      for (const k of tracks) { const b = k.samples.reduce((a, c) => (c.score * c.w > a.score * a.w ? c : a)); k.thumb = crop(await frameAt(video, b.t, Math.min(1280, video.width)), b, video.width); }
      for (const k of tracks) k.path = leave(k, video.width, video.height);
      s.data.tracks = tracks.sort((a, b) => a.first - b.first); s.data.on = new Set(tracks.map((k) => k.id)); s.data.next = 100000; list(s);
    } finally { signal.removeEventListener('abort', stop); pool.dispose(); video?.input.dispose?.(); }
  },
  preview: async (s, ctx, video, t) => {
    const { width: w, height: h } = ctx.canvas, k = w / s.video.width; ctx.drawImage(video, 0, 0, w, h);
    for (const { tr, b } of seen(s, t)) { const on = s.data.on.has(tr.id), g = scale(b, k, w, h); if (on) hide(ctx, g, style(s)); ctx.lineWidth = Math.max(2, w / 500); ctx.strokeStyle = on ? '#2fd27a' : '#fff'; ctx.setLineDash(on ? [] : [8, 6]); ctx.strokeRect(g.x, g.y, g.w, g.h); }
    if (s.data.drag) { const d = s.data.drag; ctx.setLineDash([6, 6]); ctx.strokeStyle = '#2fd27a'; ctx.strokeRect(d.x * k, d.y * k, d.w * k, d.h * k); } ctx.setLineDash([]);
  },
  run: (s, opts) => {
    const chosen = s.data.tracks.filter((k) => s.data.on.has(k.id)), st = style(s), W = s.video.width, H = s.video.height;
    return blurVideo(s.file, (ctx, t, w, h) => { for (const tr of chosen) { const b = area(tr, t); if (b) hide(ctx, grow({ x: b.x * w / W, y: b.y * h / H, w: b.w * w / W, h: b.h * h / H }, w, h, tr.fixed ? 0 : 0.12), st); } }, opts);
  },
  ready: (s) => {
    const n = s.data.tracks.length, on = s.data.on.size; s.el.count.textContent = n ? `${on} of ${n} hidden` : '';
    return { title: n ? `${n} ${n === 1 ? 'plate' : 'plates'} found` : 'No plates found', summary: n ? 'All are hidden. Click one to show it again.' : 'Drag on the picture to hide an area by hand.', hint: 'Click a plate to hide or show it. Drag on the picture to hide something that was missed.', disabled: !on };
  },
  done: (s) => `${s.data.on.size} hidden`,
});
const style = (s) => ({ mode, strength: Number(s.el.strength.value), shape: 'rect' });
const area = (tr, t) => (tr.fixed ? tr.samples[0] : coverAt(tr.path, t, 0.3));
const seen = (s, t) => s.data.tracks.map((tr) => ({ tr, b: area(tr, t) })).filter((x) => x.b);
const scale = (b, k, w, h) => grow({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k }, w, h, 0.12);
function crop(img, b, width) { const c = document.createElement('canvas'); c.width = 64; c.height = 40; if (!img) return c; const k = img.width / width, z = Math.min(64 / (b.w * k), 40 / (b.h * k)); c.getContext('2d').drawImage(img, b.x * k, b.y * k, b.w * k, b.h * k, (64 - b.w * k * z) / 2, (40 - b.h * k * z) / 2, b.w * k * z, b.h * k * z); return c; }
function list(s) {
  s.el.plates.replaceChildren(...s.data.tracks.map((tr, i) => {
    const li = document.createElement('li'), b = Object.assign(document.createElement('button'), { type: 'button', className: 'fbtn' }), c = document.createElement('canvas'), r = rangesOf((tr.path ?? tr).samples), tx = document.createElement('span');
    c.width = 64; c.height = 40; if (tr.thumb) c.getContext('2d').drawImage(tr.thumb, 0, 0);
    tx.append(Object.assign(document.createElement('b'), { textContent: tr.fixed ? `Area ${i + 1}` : `Plate ${i + 1}` }), Object.assign(document.createElement('small'), { className: 'mo', textContent: tr.fixed ? 'whole video' : `${clock(r[0][0])}–${clock(Math.max(r.at(-1)[1], r[0][0] + 1))}` }));
    b.setAttribute('aria-pressed', String(s.data.on.has(tr.id))); b.append(c, tx, Object.assign(document.createElement('i'), { className: 'tick' })); b.onclick = () => toggle(tr.id); li.append(b); return li;
  }));
}
function toggle(id) { s.data.on.has(id) ? s.data.on.delete(id) : s.data.on.add(id); list(s); s.update(); }
s.el.all.onclick = () => { s.data.on = new Set(s.data.tracks.map((k) => k.id)); list(s); s.update(); };
s.el.none.onclick = () => { s.data.on.clear(); list(s); s.update(); };
s.chips('mode', (v) => { mode = v; });
s.el.strength.addEventListener('input', () => s.update());
/* click a plate, or drag to add an area */
let from = null; const point = (e) => { const r = s.el.view.getBoundingClientRect(), k = s.video.width / r.width; return { x: Math.min(s.video.width, Math.max(0, (e.clientX - r.left) * k)), y: Math.min(s.video.height, Math.max(0, (e.clientY - r.top) * k)) }; };
s.el.view.addEventListener('pointerdown', (e) => { if (s.el.app.dataset.phase !== 'choose') return; from = point(e); s.el.view.setPointerCapture(e.pointerId); });
s.el.view.addEventListener('pointermove', (e) => { if (!from) return; const p = point(e), b = { x: Math.min(p.x, from.x), y: Math.min(p.y, from.y), w: Math.abs(p.x - from.x), h: Math.abs(p.y - from.y) }; s.data.drag = Math.max(b.w, b.h) > s.video.width * 0.015 ? b : null; s.repaint(); });
s.el.view.addEventListener('pointerup', (e) => {
  if (!from) return; const d = s.data.drag, p = point(e); from = null; s.data.drag = null;
  if (d && d.w > 4 && d.h > 4) { const id = s.data.next++, c = document.createElement('canvas'), k = s.el.view.width / s.video.width; c.width = 64; c.height = 40; const src = new OffscreenCanvas(s.el.view.width, s.el.view.height); src.getContext('2d').drawImage(s.el.vb, 0, 0, src.width, src.height); c.getContext('2d').drawImage(crop(src, d, s.video.width), 0, 0); s.data.tracks.push({ id, fixed: true, samples: [{ t: 0, ...d }], first: 0, last: s.video.duration, thumb: c }); s.data.on.add(id); list(s); s.update(); return; }
  const hit = seen(s, s.el.vb.currentTime).find(({ b }) => p.x >= b.x - b.w * 0.2 && p.x <= b.x + b.w * 1.2 && p.y >= b.y - b.h * 0.2 && p.y <= b.y + b.h * 1.2); if (hit) toggle(hit.tr.id); else s.repaint();
});
s.el.view.addEventListener('pointercancel', () => { from = null; s.data.drag = null; s.repaint(); });

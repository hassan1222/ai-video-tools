// Looks through a video for Auto Reframe: every frame for scene changes, four times a second for faces (or a body when there is no face).
import { CanvasSink } from '../vendor/mediabunny.min.mjs';
import { openVideo } from './blur-video.js';
import { startOf } from './video-render.js';
import { FaceFinder } from './face-engine.js';
import { buildTracks, grow } from './face-track.js';
import { openModel } from './image-ai.js';
import { newScene } from './reframe-plan.js';

/** Middle of the person in a small body mask, or null. */
export function bodyCentre(mask, w, h) { let n = 0, x = 0, y = 0; for (let i = 0; i < mask.length; i++) if (mask[i] > 0.6) { n++; x += i % w; y += Math.floor(i / w); } return n > mask.length * 0.015 ? { x: (x / n + 0.5) / w, y: (y / n + 0.5) / h } : null; }

export async function lookThrough(file, { signal, onProgress }) {
  const video = await openVideo(file), finder = new FaceFinder(); let body = null, bodyFailed = false;
  try {
    const start = await startOf(video), k = Math.min(1, 640 / Math.max(video.width, video.height)), w = Math.max(2, Math.round(video.width * k)), h = Math.max(2, Math.round(video.height * k));
    const sink = new CanvasSink(video.track, { width: w, height: h, fit: 'fill' }), tiny = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true });
    const looks = [], cuts = [], recent = [], thumbs = []; let before = null, nextLook = -1;
    for await (const { canvas, timestamp: t } of sink.canvases()) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      tiny.drawImage(canvas, 0, 0, 32, 18); const px = tiny.getImageData(0, 0, 32, 18).data;
      if (before) { let d = 0; for (let i = 0; i < px.length; i++) if (i % 4 < 3) d += Math.abs(px[i] - before[i]); d /= 255 * 32 * 18 * 3; if (newScene(d, recent)) { cuts.push(t); nextLook = t; recent.length = 0; } else { recent.push(d); if (recent.length > 9) recent.shift(); } }
      before = px;
      if (t < nextLook - 1e-3) continue; nextLook = t + 0.25;
      const faces = await finder.detect(canvas), look = { t, faces: faces.map((f) => ({ x: f.x / k, y: f.y / k, w: f.w / k, h: f.h / k, score: f.score })), body: null }; looks.push(look);
      for (const f of faces) { const size = f.w * f.h * f.score, g = grow(f, w, h, 0.25), c = new OffscreenCanvas(48, 48), m = Math.max(g.w, g.h); if (looks.length < 4000) { c.getContext('2d').drawImage(canvas, g.x + g.w / 2 - m / 2, g.y + g.h / 2 - m / 2, m, m, 0, 0, 48, 48); thumbs.push({ t, x: f.x / k, y: f.y / k, size, c }); } }
      if (!faces.length && !bodyFailed) {
        try {
          body ??= await openModel('selfie', { workers: 1, signal });
          const S = 256, c = new OffscreenCanvas(S, S).getContext('2d', { willReadFrequently: true }); c.imageSmoothingQuality = 'high'; c.drawImage(canvas, 0, 0, S, S); const d = c.getImageData(0, 0, S, S).data, n = S * S, x = new Float32Array(3 * n);
          for (let i = 0; i < n; i++) { x[i] = d[i * 4] / 255; x[n + i] = d[i * 4 + 1] / 255; x[2 * n + i] = d[i * 4 + 2] / 255; }
          const r = await body.run({ [body.inputs[0]]: { data: x, dims: [1, 3, S, S] } }), m = bodyCentre(r[body.outputs[0]].data, S, S); look.body = m && { x: m.x * video.width, y: m.y * video.height };
        } catch (e) { if (signal.aborted) throw e; console.warn('Body finder not used:', e); bodyFailed = true; }
      }
      onProgress?.(Math.min(1, (t - start) / video.duration));
    }
    const tracks = buildTracks(looks.map((l) => ({ t: l.t, faces: l.faces })), { maxGap: 1.5 }).filter((tr) => tr.samples.length >= 3), id = new Map();
    for (const tr of tracks) for (const p of tr.samples) id.set(`${p.t}|${p.x}|${p.y}`, tr.id);
    for (const l of looks) l.faces = l.faces.map((f) => ({ ...f, id: id.get(`${l.t}|${f.x}|${f.y}`) })).filter((f) => f.id);      // a face seen once or twice is probably a mistake
    const people = tracks.map((tr) => ({ id: tr.id, seconds: tr.samples.length * 0.25, thumb: thumbs.filter((q) => id.get(`${q.t}|${q.x}|${q.y}`) === tr.id).sort((a, b) => b.size - a.size)[0]?.c })).sort((a, b) => b.seconds - a.seconds).slice(0, 8);
    return { looks, cuts, people, start };
  } finally { finder.terminate(); body?.dispose(); video.input.dispose?.(); }
}

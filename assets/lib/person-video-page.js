// Video Background Remover and Video Background Blur: the same person cut-out with different backgrounds.
import { videoToolPage } from './video-tool-page.js';
import { convertVideo, redraw, even } from './video-render.js';
import { Matte, Painter } from './matte.js';

export function personVideoPage({ page, suffix, working, initial, ready, done, wire }) {
  let matte = null, opening = null;
  const model = async () => matte ?? await opening ?? matte;                 // after a cancel the model is starting again: wait for it
  const s = videoToolPage({
    page, suffix, working, needs: 'videoai',
    reset: () => { matte?.dispose(); matte = opening = null; },
    analyse: async (s, { signal, progress }) => {
      const m = await Matte.open({ signal, forceCpu: s.cpu, onProgress: (p, cached) => progress(cached ? 'Starting the AI model…' : 'Getting the AI model (26 MB)…', cached || p >= 1 ? null : p) });
      if (signal.aborted) { m.dispose(); throw new DOMException('Cancelled', 'AbortError'); } matte = m; s.data.seen = {};
    },
    preview: async (s, ctx, video, t) => {
      const { width: w, height: h } = ctx.canvas, frame = new OffscreenCanvas(w, h); frame.getContext('2d').drawImage(video, 0, 0, w, h);
      if (s.data.seen.t !== t) { const m = await model(); if (!m) return; const look = await m.look(frame, w, h); s.data.seen = { t, look, frame }; }             // changing only the background needs no new look
      ctx.clearRect(0, 0, w, h); new Painter(w, h).paint(ctx, s.data.seen.frame, s.data.seen.look, s.bg);
      let sum = 0; const a = s.data.seen.look.a; for (let i = 0; i < a.length; i += 7) sum += a[i]; s.el.hint.textContent = sum / (a.length / 7) < 0.01 ? 'No person was found in this frame. Move the slider to one with a person.' : 'Move the slider to check other moments.';
    },
    run: (s, opts) => convertVideo(s.file, async (video, { signal }) => {
      const width = even(video.width), height = even(video.height), painter = new Painter(width, height), bg = { ...s.bg }, m = await model();
      if (!m || signal.aborted) throw new DOMException('Cancelled', 'AbortError'); signal.addEventListener('abort', () => { m.dispose(); if (matte === m) { matte = null; reopen(s); } }, { once: true });
      const r = await redraw(video, { width, height, lanes: m.lanes, alpha: bg.mode === 'none', look: (c) => m.look(c, width, height), draw: (ctx, frame, { data, prev, next }) => (bg.mode === 'none' ? painter.straight(frame, data, prev, next) : painter.paint(ctx, frame, data, bg, prev, next)) });
      return { ...r, extra: () => ({ device: m.device, background: bg.mode }) };
    }, opts),
    ready, done,
  });
  // Cancelling stops the model at once, so start a fresh one (it is already downloaded).
  const reopen = (s) => { const file = s.file; const mine = (opening = Matte.open({ forceCpu: s.cpu }).then((m) => { if (s.file !== file || opening !== mine) { m.dispose(); return null; } matte = m; s.data.seen = {}; setTimeout(s.repaint); return m; }).catch((e) => { console.warn(e); return null; })); };
  s.bg = initial; wire(s); return s;
}

import { videoToolPage } from '../assets/lib/video-tool-page.js';
import { convertVideo, redraw, startOf } from '../assets/lib/video-render.js';
import { lookThrough } from '../assets/lib/reframe-scan.js';
import { cropSize, targets, cameraPath, at } from '../assets/lib/reframe-plan.js';

const SHAPES = { '9:16': [9, 16], '4:5': [4, 5], '1:1': [1, 1], '16:9': [16, 9] };
let shape = '9:16', follow = null;
const plan = (s) => {
  const { width: W, height: H } = s.video, c = cropSize(W, H, ...SHAPES[shape]), p = targets(s.data.looks, s.data.cuts, follow);
  const px = cameraPath(p, 'x', c.w, W), py = cameraPath(p, 'y', c.h, H); return { ...c, pos: (t) => ({ x: at(px, s.data.cuts, t), y: at(py, s.data.cuts, t) }) };
};
const s = videoToolPage({
  page: 'reframe', suffix: 'reframed', working: 'Reframing the video…',
  reset: () => { follow = null; },
  analyse: async (s, { signal, progress }) => { Object.assign(s.data, await lookThrough(s.file, { signal, onProgress: (p) => progress('Looking for people…', p) })); people(s); },
  preview: async (s, ctx, video, t) => {
    const { width: w, height: h } = ctx.canvas, k = w / s.video.width, c = plan(s), p = c.pos(t + s.data.start);
    ctx.drawImage(video, 0, 0, w, h); ctx.fillStyle = 'rgba(0,0,0,.62)'; const x = p.x * k, y = p.y * k, cw = c.w * k, ch = c.h * k;
    ctx.fillRect(0, 0, w, y); ctx.fillRect(0, y + ch, w, h - y - ch); ctx.fillRect(0, y, x, ch); ctx.fillRect(x + cw, y, w - x - cw, ch); ctx.strokeStyle = '#2fd27a'; ctx.lineWidth = Math.max(2, w / 300); ctx.strokeRect(x, y, cw, ch);
  },
  run: (s, opts) => { const c = plan(s); return convertVideo(s.file, async (video) => ({ ...(await redraw(video, { width: c.w, height: c.h, draw: (ctx, frame, { t }) => { const p = c.pos(t); ctx.drawImage(frame, p.x, p.y, c.w, c.h, 0, 0, c.w, c.h); } })), extra: () => ({ width: c.w, height: c.h }) }), opts); },
  ready: (s) => {
    const c = plan(s), n = s.data.people.length, same = c.w >= s.video.width - 2 && c.h >= s.video.height - 2;
    return { title: same ? 'Already this shape' : 'Choose the shape', summary: same ? `This video is ${shape} already. Pick another shape.` : n ? 'The green box follows the person.' : s.data.looks.some((l) => l.body) ? 'The green box follows the person.' : 'No person was found, so the middle of the picture is kept.', hint: `New size: ${c.w}×${c.h}. Move the slider to check other moments.`, disabled: same };
  },
  done: (s, r) => `${shape} · ${r.width}×${r.height}`,
});
s.chips('shape', (v) => { shape = v; });
function people(s) {
  const list = s.data.people; s.el['who-card'].hidden = list.length < 2;
  s.el.who.replaceChildren(...[{ id: null, name: 'Automatic', note: 'the main person in each scene' }, ...list.map((p, i) => ({ ...p, name: `Person ${i + 1}`, note: `on screen ${Math.max(1, Math.round(p.seconds))} s` }))].map((p) => {
    const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.className = 'fbtn'; b.setAttribute('aria-pressed', String(p.id === follow));
    const c = document.createElement('canvas'); c.width = c.height = 48; if (p.thumb) c.getContext('2d').drawImage(p.thumb, 0, 0, 48, 48);
    const sp = document.createElement('span'); sp.append(Object.assign(document.createElement('b'), { textContent: p.name }), Object.assign(document.createElement('small'), { className: 'mo', textContent: p.note }));
    b.append(c, sp); b.onclick = () => { follow = p.id; people(s); s.update(); }; li.append(b); return li;
  }));
}

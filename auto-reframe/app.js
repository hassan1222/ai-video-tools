import { videoToolPage } from '../assets/lib/video-tool-page.js';
import { convertVideo, redraw, startOf } from '../assets/lib/video-render.js';
import { lookThrough } from '../assets/lib/reframe-scan.js';
import { cropSize, targets, cameraPath, at, byHand } from '../assets/lib/reframe-plan.js';

const SHAPES = { '9:16': [9, 16], '4:5': [4, 5], '1:1': [1, 1], '16:9': [16, 9] };
let shape = '9:16', follow = null;
let still = false, hand = { x: null, y: null };              // how the box was moved by hand, per direction (see byHand)
const plan = (s) => {
  const { width: W, height: H } = s.video, c = cropSize(W, H, ...SHAPES[shape]), p = targets(s.data.looks, s.data.cuts, follow);
  const px = cameraPath(p, 'x', c.w, W), py = cameraPath(p, 'y', c.h, H); return { ...c, auto: (t) => ({ x: at(px, s.data.cuts, t), y: at(py, s.data.cuts, t) }), pos(t) { const a = this.auto(t); return { x: byHand(a.x, c.w, W, hand.x), y: byHand(a.y, c.h, H, hand.y) }; } };
};
const s = videoToolPage({
  page: 'reframe', suffix: 'reframed', working: 'Reframing the video…',
  reset: (s) => { follow = null; still = false; hand = { x: null, y: null }; press(s); },
  analyse: async (s, { signal, progress }) => { Object.assign(s.data, await lookThrough(s.file, { signal, onProgress: (p) => progress('Looking for people…', p) })); people(s); },
  preview: async (s, ctx, video, t) => {
    const { width: w, height: h } = ctx.canvas, k = w / s.video.width, c = plan(s), p = c.pos(t + s.data.start);
    ctx.drawImage(video, 0, 0, w, h); ctx.fillStyle = 'rgba(0,0,0,.62)'; const x = p.x * k, y = p.y * k, cw = c.w * k, ch = c.h * k;
    ctx.fillRect(0, 0, w, y); ctx.fillRect(0, y + ch, w, h - y - ch); ctx.fillRect(0, y, x, ch); ctx.fillRect(x + cw, y, w - x - cw, ch); ctx.strokeStyle = '#2fd27a'; ctx.lineWidth = Math.max(2, w / 300); ctx.strokeRect(x, y, cw, ch);
    const axis = free(s, c); if (axis) grip(ctx, x + cw / 2, y + ch - Math.max(16, w / 34) * 1.3, Math.max(16, w / 34), axis); paintSlide(s, c, p);
  },
  run: (s, opts) => { const c = plan(s); return convertVideo(s.file, async (video) => ({ ...(await redraw(video, { width: c.w, height: c.h, draw: (ctx, frame, { t }) => { const p = c.pos(t); ctx.drawImage(frame, p.x, p.y, c.w, c.h, 0, 0, c.w, c.h); } })), extra: () => ({ width: c.w, height: c.h }) }), opts); },
  ready: (s) => {
    const c = plan(s), n = s.data.people.length, same = c.w >= s.video.width - 2 && c.h >= s.video.height - 2;
    return { title: same ? 'Already this shape' : 'Choose the shape', summary: same ? `This video is ${shape} already. Pick another shape.` : n ? said() : s.data.looks.some((l) => l.body) ? said() : 'No person was found. Drag the green box to the part you want to keep.', hint: `New size: ${c.w}×${c.h}. Move the slider to check other moments.`, disabled: same };
  },
  done: (s, r) => `${shape} · ${r.width}×${r.height}`,
});
s.chips('shape', (v) => { shape = v; });

/* ---------- moving the box by hand ---------- */
const said = () => (still ? 'The green box stays where you put it.' : hand.x || hand.y ? 'The green box follows the person, moved to where you dragged it.' : 'The green box follows the person. Drag it to move it.');
/** The direction in which the box can move: 'x', 'y' or null (it already fills the picture). */
function free(s, c = plan(s)) { return s.video.width - c.w > 2 ? 'x' : s.video.height - c.h > 2 ? 'y' : null; }
const now = () => s.el.vb.currentTime + s.data.start;
/** Puts the box's left (or top) edge at v, in source pixels, for the moment on screen. */
function moveTo(v) {
  const c = plan(s), axis = free(s, c); if (!axis) return; const size = axis === 'x' ? c.w : c.h, full = axis === 'x' ? s.video.width : s.video.height;
  v = Math.min(full - size, Math.max(0, v)); hand[axis] = still ? { centre: (v + size / 2) / full } : { shift: (v - c.auto(now())[axis]) / full };
  s.el.summary.textContent = s.data.people.length || s.data.looks.some((l) => l.body) ? said() : 'The green box stays where you put it.'; s.el['box-reset'].hidden = false; s.repaint();
}
function grip(ctx, x, y, r, axis) {
  ctx.save(); ctx.translate(x, y); if (axis === 'y') ctx.rotate(Math.PI / 2); ctx.fillStyle = '#2fd27a'; ctx.beginPath(); ctx.roundRect(-r * 1.5, -r * 0.8, r * 3, r * 1.6, r * 0.8); ctx.fill();
  ctx.fillStyle = '#06280f'; for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(d * r * 1.05, 0); ctx.lineTo(d * r * 0.4, -r * 0.42); ctx.lineTo(d * r * 0.4, r * 0.42); ctx.fill(); } ctx.restore();
}
function paintSlide(s, c, p) {
  const axis = free(s, c), room = axis === 'x' ? s.video.width - c.w : s.video.height - c.h; s.el['box-card'].hidden = !axis; s.el.view.dataset.move = axis ?? ''; s.el.stay.hidden = !(s.data.people.length || s.data.looks.some((l) => l.body));
  if (!axis) return; s.el.boxpos.setAttribute('aria-label', axis === 'x' ? 'Move the box left or right' : 'Move the box up or down'); s.el['box-a'].textContent = axis === 'x' ? 'Left' : 'Top'; s.el['box-b'].textContent = axis === 'x' ? 'Right' : 'Bottom';
  if (document.activeElement !== s.el.boxpos || !sliding) s.el.boxpos.value = String(Math.round((1000 * p[axis]) / room));
}
function press(s) { s.el['box-reset'].hidden = !(hand.x || hand.y || still); s.el.stay.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.val === 'still') === still))); }
let sliding = false, drag = null;
s.el.boxpos.addEventListener('input', () => { if (s.el.app.dataset.phase === 'done') s.update(); sliding = true; const c = plan(s); moveTo((Number(s.el.boxpos.value) / 1000) * (free(s, c) === 'x' ? s.video.width - c.w : s.video.height - c.h)); });
s.el.boxpos.addEventListener('change', () => { sliding = false; });
s.chips('stay', (v) => {
  const c = plan(s), p = c.pos(now()), k = v === 'still'; if (k === still) return; still = k;                       // the box does not jump when this is switched
  hand = k ? { x: { centre: (p.x + c.w / 2) / s.video.width }, y: { centre: (p.y + c.h / 2) / s.video.height } } : { x: null, y: null }; press(s);
});
s.el['box-reset'].onclick = () => { hand = { x: null, y: null }; still = false; press(s); s.update(); };
const spot = (e) => { const b = s.el.view.getBoundingClientRect(); return { x: ((e.clientX - b.left) / b.width) * s.video.width, y: ((e.clientY - b.top) / b.height) * s.video.height }; };
s.el.view.addEventListener('pointerdown', (e) => {
  if (s.el.app.dataset.phase !== 'choose' || e.button) return; const c = plan(s), axis = free(s, c); if (!axis) return;
  const q = spot(e)[axis], edge = c.pos(now())[axis], size = axis === 'x' ? c.w : c.h, inside = q >= edge && q <= edge + size; drag = { axis, grab: inside ? q - edge : size / 2 };      // a press outside the box brings it there
  s.el.view.setPointerCapture(e.pointerId); s.el.view.classList.add('dragging'); if (!inside) moveTo(q - drag.grab); e.preventDefault();
});
s.el.view.addEventListener('pointermove', (e) => { if (drag) moveTo(spot(e)[drag.axis] - drag.grab); });
for (const n of ['pointerup', 'pointercancel']) s.el.view.addEventListener(n, () => { drag = null; s.el.view.classList.remove('dragging'); });

function people(s) {
  const list = s.data.people; s.el['who-card'].hidden = list.length < 2;
  s.el.who.replaceChildren(...[{ id: null, name: 'Automatic', note: 'the main person in each scene' }, ...list.map((p, i) => ({ ...p, name: `Person ${i + 1}`, note: `on screen ${Math.max(1, Math.round(p.seconds))} s` }))].map((p) => {
    const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.className = 'fbtn'; b.setAttribute('aria-pressed', String(p.id === follow));
    const c = document.createElement('canvas'); c.width = c.height = 48; if (p.thumb) c.getContext('2d').drawImage(p.thumb, 0, 0, 48, 48);
    const sp = document.createElement('span'); sp.append(Object.assign(document.createElement('b'), { textContent: p.name }), Object.assign(document.createElement('small'), { className: 'mo', textContent: p.note }));
    b.append(c, sp); b.onclick = () => { follow = p.id; still = false; hand = { x: null, y: null }; press(s); people(s); s.update(); }; li.append(b); return li;
  }));
}

import { renderChrome, $, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { openImage, toCanvas, ImageError } from '../assets/lib/image-io.js';
import { openModel, findPlatesDeep } from '../assets/lib/image-ai.js';
import { hide } from '../assets/lib/face-blur-draw.js';
import { formatBytes } from '../assets/lib/upscale-plan.js';

renderChrome('plates');
const el = Object.fromEntries(['app', 'start', 'work', 'error', 'bar', 'status', 'title', 'summary', 'cancel', 'result', 'view', 'plates', 'count', 'all', 'none', 'strength', 'save', 'again', 'zone', 'file', 'file-line', 'hint'].map((k) => [k, document.getElementById(k)]));
const ctx = el.view.getContext('2d');
const state = { file: null, img: null, base: null, boxes: [], sel: new Set(), mode: 'blur', runId: 0, abort: null, pool: null, next: 1 };
globalThis.__plateblur = state;   // test hook

const setStatus = (html, f) => { el.status.innerHTML = html; el.bar.hidden = f === undefined; el.bar.classList.toggle('indeterminate', f === null); if (typeof f === 'number') setProgress(el.bar, f); };
const showError = (msg) => { el.error.textContent = msg; show(el.error, true); show(el.start, true); show(el.work, false); el.app.dataset.phase = 'idle'; };
const style = () => ({ mode: state.mode, strength: Number(el.strength.value), shape: 'rect' });
const pad = (b, w, h) => { const px = b.w * 0.12, py = b.h * 0.25, x = Math.max(0, b.x - px), y = Math.max(0, b.y - py); return { x, y, w: Math.min(w - x, b.w + 2 * px), h: Math.min(h - y, b.h + 2 * py) }; };

function applyHides(c, w, h) { for (const b of state.boxes) if (state.sel.has(b.id)) hide(c, pad(b, w, h), style()); }
function paint() {
  const w = el.view.width, h = el.view.height; ctx.drawImage(state.base, 0, 0);
  applyHides(ctx, w, h);
  ctx.lineWidth = Math.max(2, w / 400);
  for (const b of state.boxes) {
    const on = state.sel.has(b.id), g = pad(b, w, h);
    ctx.strokeStyle = on ? '#2fd27a' : '#ffffff'; ctx.setLineDash(on ? [] : [8, 6]); ctx.strokeRect(g.x, g.y, g.w, g.h);
  }
  ctx.setLineDash([]);
}
function refreshList() {
  const n = state.sel.size;
  el.plates.innerHTML = state.boxes.map((b, i) => `<li><button type="button" class="fbtn" data-id="${b.id}" aria-pressed="${state.sel.has(b.id)}"><canvas width="64" height="40" aria-hidden="true"></canvas><span><b>Plate ${i + 1}</b><small class="mo">${b.manual ? 'added by you' : 'found'}</small></span><i class="tick" aria-hidden="true"></i></button></li>`).join('');
  el.plates.querySelectorAll('button').forEach((btn, i) => { const b = state.boxes[i], c = btn.querySelector('canvas').getContext('2d'), s = Math.min(64 / b.w, 40 / b.h); c.drawImage(state.base, b.x, b.y, b.w, b.h, (64 - b.w * s) / 2, (40 - b.h * s) / 2, b.w * s, b.h * s); });
  el.count.textContent = state.boxes.length ? `${n} of ${state.boxes.length} hidden` : '';
  el.title.textContent = state.boxes.length ? `${state.boxes.length} ${state.boxes.length === 1 ? 'plate' : 'plates'} found` : 'No plates found';
  el.summary.textContent = state.boxes.length ? (n === state.boxes.length ? 'All are hidden. Click a plate to show it again.' : `${n} of ${state.boxes.length} hidden.`) : 'Drag on the photo to add one by hand.';
}
const toggle = (id) => { state.sel.has(id) ? state.sel.delete(id) : state.sel.add(id); refreshList(); paint(); };
el.plates.addEventListener('click', (e) => { const b = e.target.closest('.fbtn'); if (b) toggle(Number(b.dataset.id)); });
el.all.onclick = () => { state.sel = new Set(state.boxes.map((b) => b.id)); refreshList(); paint(); };
el.none.onclick = () => { state.sel.clear(); refreshList(); paint(); };
for (const m of ['blur', 'pixel', 'solid']) $('#m-' + m).onclick = () => { state.mode = m; for (const x of ['blur', 'pixel', 'solid']) $('#m-' + x).setAttribute('aria-pressed', String(x === m)); paint(); };
el.strength.addEventListener('input', paint);

/* click a box to switch it; drag to add one we missed */
let drag = null;
const at = (e) => { const r = el.view.getBoundingClientRect(), k = el.view.width / r.width; return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, k }; };
el.view.addEventListener('pointerdown', (e) => { if (!state.base) return; drag = { ...at(e), moved: false }; el.view.setPointerCapture(e.pointerId); });
el.view.addEventListener('pointermove', (e) => {
  if (!drag) return; const p = at(e);
  if (Math.hypot(p.x - drag.x, p.y - drag.y) > 10 * p.k) { drag.moved = true; paint(); ctx.strokeStyle = '#2fd27a'; ctx.lineWidth = Math.max(2, el.view.width / 400); ctx.setLineDash([6, 6]); ctx.strokeRect(Math.min(drag.x, p.x), Math.min(drag.y, p.y), Math.abs(p.x - drag.x), Math.abs(p.y - drag.y)); ctx.setLineDash([]); }
});
el.view.addEventListener('pointerup', (e) => {
  if (!drag) return; const d = drag; drag = null; const p = at(e);
  if (d.moved) {
    const w = Math.abs(p.x - d.x), h = Math.abs(p.y - d.y); if (w < 6 || h < 4) return paint();
    const id = 1000 + state.next++; state.boxes.push({ id, x: Math.min(d.x, p.x), y: Math.min(d.y, p.y), w, h, score: 1, manual: true }); state.sel.add(id); refreshList(); paint(); return;
  }
  const hit = state.boxes.filter((b) => { const g = pad(b, el.view.width, el.view.height); return p.x >= g.x && p.x <= g.x + g.w && p.y >= g.y && p.y <= g.y + g.h; }).sort((a, b) => a.w * a.h - b.w * b.h)[0];
  if (hit) toggle(hit.id);
});

async function start(file) {
  const runId = ++state.runId, stale = () => runId !== state.runId; state.abort?.abort(); state.abort = new AbortController();
  show(el.error, false);
  if (!(file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name))) return showError('That is not a photo. Try a JPG, PNG or WebP picture.');
  let img; try { img = await openImage(file); } catch (e) { return showError(e instanceof ImageError ? e.message : `Couldn't open this photo: ${e?.message || e}`); }
  state.file = file; state.img = img; state.boxes = []; state.sel = new Set(); state.next = 1;
  el['file-line'].textContent = `${file.name} · ${img.width} × ${img.height} · ${formatBytes(file.size)}`;
  show(el.start, false); show(el.work, true); show(el.result, false); show(el.cancel, true); show(el.title, false); el.summary.textContent = ''; el.app.dataset.phase = 'working';
  state.base = toCanvas(img, document.createElement('canvas')); el.view.width = img.width; el.view.height = img.height; ctx.drawImage(state.base, 0, 0);
  try {
    if (!state.pool) { setStatus('Getting the plate finder ready…', null); state.pool = await openModel('platephoto', { signal: state.abort.signal, onDownload: (f, cached) => { if (!stale() && !cached) setStatus(`Downloading the plate finder (first time only) <b>${Math.round(f * 100)}%</b>`, f); } }); }
    if (stale()) return;
    setStatus('Looking for license plates…', null);
    const found = await findPlatesDeep(state.pool, { ...img, onProgress: (f) => { if (!stale()) setStatus(`Looking for license plates… <b>${Math.round(f * 100)}%</b>`, f); } });
    if (stale()) return;
    state.boxes = found.sort((a, b) => a.x - b.x).map((b, i) => ({ ...b, id: i + 1 })); state.sel = new Set(state.boxes.map((b) => b.id));
    show(el.cancel, false); show(el.result, true); show(el.title, true); setStatus(''); el.bar.hidden = true; el.app.dataset.phase = 'ready';
    refreshList(); paint();
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return;
    console.error(err); state.pool?.dispose(); state.pool = null;
    const msg = String(err?.message || err);
    showError(err?.name === 'ModelError' ? err.message : /dynamically imported|Failed to fetch|NetworkError|importScripts|wasm/i.test(msg) ? "Couldn't load the plate finder. It needs an internet connection the first time. Check your connection and try again." : `Something went wrong: ${msg}`);
  }
}

el.save.onclick = async () => {
  const c = document.createElement('canvas'); c.width = state.img.width; c.height = state.img.height; const g = c.getContext('2d');
  g.drawImage(state.base, 0, 0); applyHides(g, c.width, c.height);
  const jpeg = /jpe?g/i.test(state.file.type) || /\.jpe?g$/i.test(state.file.name);
  const blob = await new Promise((ok) => c.toBlob(ok, jpeg ? 'image/jpeg' : 'image/png', 0.95));
  if (!blob) return showError('The picture is too large for this browser to save. Try a smaller photo.');
  download(blob, `${baseName(state.file.name)}-plates-hidden.${jpeg ? 'jpg' : 'png'}`);
};
const reset = () => { state.runId++; state.abort?.abort(); state.base = null; show(el.work, false); show(el.start, true); show(el.error, false); el.file.value = ''; el.app.dataset.phase = 'idle'; };
el.again.onclick = reset;
el.cancel.onclick = () => { state.runId++; state.abort?.abort(); state.pool?.dispose(); state.pool = null; showError('Cancelled. Choose a photo to start again.'); };
acceptFiles({ zone: el.zone, input: el.file, accept: ['image/*'], onFile: start });
window.addEventListener('pagehide', () => state.pool?.dispose());

import { renderChrome, $, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { Segmenter } from '../assets/lib/segmenter.js';
import { Selection } from '../assets/lib/selection.js';
import { workingSize, applyAlpha, resizeAlpha, resizeRGBA, decontaminate } from '../assets/lib/mask.js';
import { formatBytes } from '../assets/lib/upscale-plan.js';

renderChrome('remover');

const el = {
  app: $('#app'), start: $('#start'), work: $('#work'), error: $('#error'), stage: $('#stage'), view: $('#view'), hint: $('#hint'),
  bar: $('#bar'), status: $('#status'), tools: $('#tools'), smaller: $('#smaller'), larger: $('#larger'), undo: $('#undo'), clear: $('#clear'),
  preview: $('#preview'), summary: $('#summary'), save: $('#save'),
};
const ctx = el.view.getContext('2d');

const MODEL_SIZE = 1024;          // SAM studies the picture at this size
const DIM = 0.25;                 // how much of the un-kept area stays visible while picking
const state = { file: null, bitmap: null, work: null, sel: null, runId: 0, busy: false, showCut: false };
let segmenter = null;
const phase = (p) => { el.app.dataset.phase = p; };

function getSegmenter() {
  if (!segmenter) segmenter = new Segmenter(new URL('../assets/workers/sam.worker.js', import.meta.url));
  return segmenter;
}
// Begin fetching the AI model as soon as the user shows intent (opens the picker or drags a file in).
const warm = () => getSegmenter().load().catch(() => {});
$('#zone').addEventListener('click', warm, { once: true });
window.addEventListener('dragenter', warm, { once: true });

function showError(msg) {
  el.error.textContent = msg;
  show(el.error, true); show(el.start, true); show(el.work, false);
  el.app.classList.remove('working');
  phase('error');
}
function setStatus(html, fraction) {
  el.status.innerHTML = html;
  el.bar.hidden = fraction === undefined;
  el.bar.classList.toggle('indeterminate', fraction === null);
  if (typeof fraction === 'number') setProgress(el.bar, fraction);
}

/* ---------- drawing ---------- */
function render() {
  const { work, sel } = state;
  if (!work) return;
  const { width: w, height: h, rgba } = work;
  const alpha = sel?.alpha() ?? null;
  const out = ctx.createImageData(w, h);
  const o = out.data;
  const cut = state.showCut && alpha;
  const fg = cut ? sel.foreground() : rgba;
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const a = alpha ? alpha[i] / 255 : 1;
    if (cut) {
      const x = i % w, y = (i / w) | 0;
      const bg = (((x >> 4) + (y >> 4)) & 1) ? 235 : 205;           // checkerboard shows what is transparent
      o[p] = fg[p] * a + bg * (1 - a); o[p + 1] = fg[p + 1] * a + bg * (1 - a); o[p + 2] = fg[p + 2] * a + bg * (1 - a);
    } else {
      const f = alpha ? a + (1 - a) * DIM : 1;                      // kept area full colour, the rest dimmed
      o[p] = rgba[p] * f; o[p + 1] = rgba[p + 1] * f; o[p + 2] = rgba[p + 2] * f;
    }
    o[p + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
}

function refreshUI() {
  const n = state.sel?.size ?? 0;
  show(el.tools, n > 0);
  show(el.hint, n === 0 && el.app.dataset.phase === 'ready');
  el.save.disabled = n === 0;
  el.smaller.disabled = !state.sel?.canStep(-1);
  el.larger.disabled = !state.sel?.canStep(+1);
  el.summary.textContent = n ? `✓ ${n} object${n > 1 ? 's' : ''} kept` : '';
  if (el.app.dataset.phase === 'ready') {
    setStatus(n ? 'Click another object to add it, or click a kept object to remove it.' : 'Click an object to keep it. Everything else will be removed.');
  }
}

/* ---------- picking objects ---------- */
function canvasPoint(e) {
  const r = el.view.getBoundingClientRect();
  return [((e.clientX - r.left) * el.view.width) / r.width, ((e.clientY - r.top) * el.view.height) / r.height];
}

async function pick(e) {
  if (state.busy || el.app.dataset.phase !== 'ready') return;
  const [x, y] = canvasPoint(e);
  const { sel, work } = state;
  const hit = sel.indexAt(x, y);
  if (hit >= 0) { sel.remove(hit); render(); refreshUI(); return; }        // clicking a kept object removes it

  state.busy = true; phase('segmenting'); el.stage.classList.add('busy');
  setStatus('Selecting…', null);
  const runId = state.runId;
  try {
    const res = await segmenter.segment([[(x * work.model.width) / work.width, (y * work.model.height) / work.height, 1]]);
    if (runId !== state.runId) return;
    const G = 256 * 256;
    const candidates = [0, 1, 2].map((k) => res.masks.subarray(k * G, (k + 1) * G));
    sel.add({ x, y, candidates, scores: Array.from(res.scores), validW: res.reshaped.width / 4, validH: res.reshaped.height / 4 });
    render();
  } catch (err) {
    if (runId === state.runId) { console.error(err); setStatus(`Couldn't select that: ${err.message}`); }
  } finally {
    if (runId === state.runId) { state.busy = false; el.stage.classList.remove('busy'); phase('ready'); refreshUI(); }
  }
}
el.view.addEventListener('pointerup', (e) => { if (e.button === 0 || e.pointerType !== 'mouse') pick(e); });

const change = (fn) => () => { if (state.busy || !state.sel) return; fn(state.sel); render(); refreshUI(); };
el.undo.onclick = change((s) => s.undo());
el.clear.onclick = change((s) => s.clear());
el.smaller.onclick = change((s) => s.step(-1));
el.larger.onclick = change((s) => s.step(+1));
el.preview.onclick = () => { state.showCut = !state.showCut; el.preview.setAttribute('aria-pressed', String(state.showCut)); render(); };
window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && state.sel) { e.preventDefault(); el.undo.onclick(); } });

/* ---------- loading a photo ---------- */
async function start(file, supported) {
  const runId = ++state.runId;
  const stale = () => runId !== state.runId;
  show(el.error, false);
  if (!supported && !file.type.startsWith('image/')) return showError("That doesn't look like a photo. Try a JPG, PNG or WebP.");

  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { return showError("This image couldn't be opened. Try a JPG, PNG or WebP."); }
  if (stale()) return;

  state.file = file; state.bitmap = bitmap; state.busy = true; state.showCut = false;
  el.preview.setAttribute('aria-pressed', 'false');
  const ws = workingSize(bitmap.width, bitmap.height);
  const draw = (w, h) => { const c = new OffscreenCanvas(w, h); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bitmap, 0, 0, w, h); return x.getImageData(0, 0, w, h); };
  const wd = draw(ws.width, ws.height);
  const k = MODEL_SIZE / Math.max(bitmap.width, bitmap.height);
  const model = { width: Math.max(1, Math.round(bitmap.width * k)), height: Math.max(1, Math.round(bitmap.height * k)) };
  state.work = { width: ws.width, height: ws.height, rgba: wd.data, model };
  state.sel = new Selection(ws.width, ws.height, wd.data);

  el.view.width = ws.width; el.view.height = ws.height;
  el.stage.style.setProperty('--ar', `${ws.width} / ${ws.height}`);
  el.summary.textContent = '';
  show(el.start, false); show(el.work, true); show(el.tools, false); show(el.hint, false);
  el.save.disabled = true;
  el.app.classList.add('working');
  render();

  phase('preparing');
  setStatus('Preparing the photo…', null);
  const seg = getSegmenter();
  const files = {};
  seg.onDownload = (d) => {
    files[d.file] = [d.loaded, d.total];
    const [l, t] = Object.values(files).reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]);
    if (el.app.dataset.phase === 'preparing') setStatus(`Downloading the AI model <b>(first time only)</b> · ${formatBytes(l)} / ${formatBytes(t)}`, l / t);
  };
  try {
    await seg.load();
    if (stale()) return;
    setStatus('Studying the photo…', null);
    const t0 = performance.now();
    await seg.embed(draw(model.width, model.height).data, model.width, model.height);
    if (stale()) return;
    state.prepSeconds = (performance.now() - t0) / 1000;
    state.busy = false;
    phase('ready');
    refreshUI();
  } catch (err) {
    if (stale()) return;
    console.error(err);
    const msg = String(err?.message || err);
    showError(/fetch|network|load failed|could not locate|import/i.test(msg)
      ? "Couldn't download the AI model. It needs an internet connection the first time (about 14 MB, then it is cached). Check your connection and try again. If this page is inside a preview or embedded frame that blocks downloads, open the site in a normal browser tab."
      : `Something went wrong: ${msg}`);
  }
}

/* ---------- export at the photo's full resolution ---------- */
async function exportPng() {
  const { bitmap, work, sel } = state;
  const alpha = sel.alpha();
  if (!alpha) return null;
  const { width: W, height: H } = bitmap;
  const c = new OffscreenCanvas(W, H);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bitmap, 0, 0);
  const img = x.getImageData(0, 0, W, H);
  const full = resizeAlpha(alpha, work.width, work.height, W, H);
  const BIG = 12e6;                                   // above ~12 megapixels the full-size cleanup would need >1 GB of memory
  let clean;
  if (W * H <= BIG) {
    clean = decontaminate(img.data, full, W, H, { radius: Math.max(3, Math.round(Math.max(W, H) * 0.01)), erode: Math.max(1, Math.round(Math.max(W, H) * 0.004)) });
  } else {
    // Clean the edge colours at working resolution, then use them only where the cut-out is not fully solid.
    const fgSmall = resizeRGBA(sel.foreground(), work.width, work.height, W, H);
    clean = new Uint8ClampedArray(img.data);
    for (let i = 0; i < full.length; i++) if (full[i] > 0 && full[i] < 255) { clean[i * 4] = fgSmall[i * 4]; clean[i * 4 + 1] = fgSmall[i * 4 + 1]; clean[i * 4 + 2] = fgSmall[i * 4 + 2]; }
  }
  x.putImageData(new ImageData(applyAlpha(clean, full), W, H), 0, 0);
  return c.convertToBlob({ type: 'image/png' });
}
el.save.onclick = async () => {
  if (state.busy || !state.sel?.size) return;
  el.save.disabled = true; setStatus('Saving…', null);
  try { download(await exportPng(), `${baseName(state.file.name)}-cutout.png`); }
  finally { el.save.disabled = false; refreshUI(); }
};
$('#again').onclick = () => {
  state.runId++; state.busy = false;
  show(el.work, false); show(el.start, true); show(el.error, false);
  el.app.classList.remove('working'); el.stage.classList.remove('busy');
  phase('idle');
};

acceptFiles({ zone: $('#zone'), input: $('#file'), accept: ['image/*'], onFile: start });

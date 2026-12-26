import { renderChrome, $, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { Segmenter } from '../assets/lib/segmenter.js';
import { Selection } from '../assets/lib/selection.js';
import { Cutout, share } from '../assets/lib/cutout.js';
import { AUTO_POINTS, chooseSubjects } from '../assets/lib/auto-subject.js';
import { workingSize, applyAlpha, resizeAlpha, resizeRGBA, decontaminate } from '../assets/lib/mask.js';
import { formatBytes } from '../assets/lib/upscale-plan.js';
import { preflight, applyPreflight } from '../assets/lib/preflight.js';

renderChrome('remover');

const el = {
  app: $('#app'), start: $('#start'), work: $('#work'), error: $('#error'), stage: $('#stage'), view: $('#view'), hint: $('#hint'),
  bar: $('#bar'), status: $('#status'), tools: $('#tools'), undo: $('#undo'), clear: $('#clear'),
  madd: $('#mode-add'), merase: $('#mode-erase'), brush: $('#brush'),
  summary: $('#summary'), save: $('#save'), title: $('#result-title'), fixToggle: $('#fix-toggle'), fixDone: $('#fix-done'),
  cmp: $('#cmp'), knob: $('#knob'),
};
const ctx = el.view.getContext('2d');

const MODEL_SIZE = 1024;          // SAM studies the picture at this size
const state = { file: null, bitmap: null, work: null, sel: null, runId: 0, busy: false, mode: 'pick', auto: false, fixing: false, split: 0.5 };
let segmenter = null;             // finds the object under a click; only loaded when somebody clicks
const cutout = new Cutout();       // makes the first cut-out by itself
const phase = (p) => { el.app.dataset.phase = p; };
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SMALL_DEVICE = /iPhone|iPad|Android/i.test(navigator.userAgent) || (navigator.deviceMemory ?? 8) <= 4;      // phones: a smaller look at the photo, to save memory
const MAX_PIXELS = 100_000_000;     // ~100 megapixels: beyond this the browser tab runs out of memory (see tests/qa/remover-qa.test.mjs)
/** Stage timings (ms) for profiling: window.__timing holds {name, ms} entries. */
const T = (name, since) => { (globalThis.__timing ??= []).push({ name, ms: Math.round((performance.now() - since) * 10) / 10 }); };

function getSegmenter() {
  if (!segmenter) segmenter = new Segmenter(new URL('../assets/workers/sam.worker.js', import.meta.url));
  return segmenter;
}
// Begin fetching the AI model as soon as the user shows intent (opens the picker or drags a file in).
const warm = () => { try { cutout.load().catch(() => {}); } catch { /* reported when a file is dropped */ } };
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
  const tRefine = performance.now();
  const alpha = sel?.alpha() ?? null;
  if (alpha) T('refine (upsample+guided filter)', tRefine);
  const out = ctx.createImageData(w, h);
  const o = out.data;
  const cut = !!alpha;
  const cutX = state.fixing ? 0 : Math.round(state.split * w);            // left of the slider shows the original, right shows the cut-out
  const tFg = performance.now();
  const fg = cut ? sel.foreground() : rgba;
  if (cut) T('edge colour clean-up (preview)', tFg);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const a = alpha ? alpha[i] / 255 : 1;
    const x = i % w;
    if (cut && x >= cutX) {
      const y = (i / w) | 0;
      const bg = (((x >> 4) + (y >> 4)) & 1) ? 235 : 205;           // checkerboard shows what is transparent
      o[p] = fg[p] * a + bg * (1 - a); o[p + 1] = fg[p + 1] * a + bg * (1 - a); o[p + 2] = fg[p + 2] * a + bg * (1 - a);
    } else {
      o[p] = rgba[p]; o[p + 1] = rgba[p + 1]; o[p + 2] = rgba[p + 2];
    }
    o[p + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  drawCrosshair();
}

function refreshUI() {
  const n = state.sel?.size ?? 0, has = !!state.sel?.hasContent, ready = el.app.dataset.phase === 'ready';
  show(el.tools, ready && state.fixing);
  show(el.fixToggle, ready); el.fixToggle.setAttribute('aria-expanded', String(state.fixing));
  show(el.fixToggle, ready && !state.fixing);
  show(el.hint, !has && ready);
  show(el.title, ready && has);
  show(el.cmp, ready && has && !state.fixing);
  el.stage.classList.toggle('comparing', ready && has && !state.fixing);
  el.save.disabled = !has;
  const auto = !!state.sel?.objects.some((o) => o.base), more = n - auto, objects = `${more} object${more > 1 ? 's' : ''}`;
  el.summary.textContent = has ? (auto ? (more ? `✓ Main subject and ${objects} kept` : '✓ Main subject kept') : n ? `✓ ${objects} kept` : '✓ Painted selection') : '';
  if (ready) {
    const notice = state.notice; state.notice = null;                       // show a failure message once, instead of overwriting it at once
    setStatus(notice ? esc(notice) : has ? '' : state.fixing ? 'Paint over anything you want to keep.' : 'Click the object you want to keep. Everything else will be removed.');
  }
}
function setSplit(f) {
  state.split = Math.min(1, Math.max(0, f));
  el.cmp.style.setProperty('--split', `${state.split * 100}%`);
  el.knob.setAttribute('aria-valuenow', String(Math.round(state.split * 100)));
  render();
}

/* ---------- picking objects ---------- */
function canvasPoint(e) {
  const r = el.view.getBoundingClientRect();
  return [((e.clientX - r.left) * el.view.width) / r.width, ((e.clientY - r.top) * el.view.height) / r.height];
}

async function pick(e) { const [x, y] = canvasPoint(e); return pickAt(x, y); }
async function pickAt(x, y) {
  if (state.busy || el.app.dataset.phase !== 'ready') return;
  const { sel, work } = state;
  const hit = sel.indexAt(x, y);
  const cutting = state.mode === 'erase' && hit >= 0 && sel.objects[hit].base;      // tap one thing in the automatic cut-out: only that thing goes
  if (state.mode === 'erase' && !cutting) { if (hit >= 0) { sel.remove(hit); render(); refreshUI(); } return; }   // tap a kept object to remove it
  if (!cutting && hit >= 0 || (sel.hasContent && !state.fixing)) return;                // already kept; outside "Fix the edges" a click only compares

  state.busy = true; phase('segmenting'); el.stage.classList.add('busy');
  setStatus('Selecting…', null);
  const runId = state.runId;
  try {
    await study(runId);
    if (runId !== state.runId) return;
    setStatus('Selecting…', null);
    const tSeg = performance.now();
    const res = await segmenter.segment([[(x * work.model.width) / work.width, (y * work.model.height) / work.height, 1]]);
    T('segment (worker round trip)', tSeg);
    if (res.ms) (globalThis.__timing ??= []).push({ name: '  of which worker: decoder inference', ms: Math.round(res.ms.decoder) });
    if (runId !== state.runId) return;
    const G = 256 * 256;
    const candidates = [0, 1, 2].map((k) => res.masks.subarray(k * G, (k + 1) * G));
    sel[cutting ? 'cut' : 'add']({ x, y, candidates, scores: Array.from(res.scores), validW: res.reshaped.width / 4, validH: res.reshaped.height / 4 });
    render();
  } catch (err) {
    if (runId === state.runId) { console.error(err); state.studied = null; state.notice = /fetch|network|load failed|could not locate|import/i.test(String(err?.message)) ? "Couldn't download the object finder. Check your connection, or paint with the brush." : `Couldn't select that: ${err.message}`; }
  } finally {
    if (runId === state.runId) { state.busy = false; el.stage.classList.remove('busy'); phase('ready'); refreshUI(); }
  }
}
el.view.addEventListener('pointerup', (e) => { if (state.mode === 'pick' && !state.drag && (e.button === 0 || e.pointerType !== 'mouse')) pick(e); });

/* ---------- before/after slider: drag the knob, or drag anywhere on the photo ---------- */
function dragTo(e) { const r = el.view.getBoundingClientRect(); setSplit((e.clientX - r.left) / r.width); }
function startDrag(e) {
  if (!state.sel?.hasContent || state.fixing || state.busy || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId);
  state.drag = true; dragTo(e);
}
for (const t of [el.view, el.knob]) {
  t.addEventListener('pointerdown', startDrag);
  t.addEventListener('pointermove', (e) => { if (state.drag) dragTo(e); });
  t.addEventListener('pointerup', () => { setTimeout(() => { state.drag = false; }); });
  t.addEventListener('pointercancel', () => { state.drag = false; });
}
el.knob.addEventListener('keydown', (e) => {
  const d = { ArrowLeft: -0.05, ArrowDown: -0.05, ArrowRight: 0.05, ArrowUp: 0.05 }[e.key];
  if (d) { e.preventDefault(); setSplit(state.split + d); } else if (e.key === 'Home') { e.preventDefault(); setSplit(0); } else if (e.key === 'End') { e.preventDefault(); setSplit(1); }
});

/* ---------- brush: paint back / erase ---------- */
const brushRadius = () => (Math.max(state.work.width, state.work.height) * Number(el.brush.value)) / 400;
let stroking = null;
function dab(e) {
  const [x, y] = canvasPoint(e), r = brushRadius(), prev = stroking.last;
  const steps = prev ? Math.max(1, Math.ceil(Math.hypot(x - prev[0], y - prev[1]) / (r * 0.3))) : 1;
  for (let i = 1; i <= steps; i++) state.sel.paint(state.mode, prev ? prev[0] + ((x - prev[0]) * i) / steps : x, prev ? prev[1] + ((y - prev[1]) * i) / steps : y, r);
  stroking.last = [x, y];
  render();
}
el.view.addEventListener('pointerdown', (e) => {
  if (!state.fixing || state.mode === 'pick' || state.busy || el.app.dataset.phase !== 'ready' || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault(); el.view.setPointerCapture?.(e.pointerId);
  stroking = { last: null, moved: false, first: canvasPoint(e), down: canvasPoint(e) }; dab(e);
});
el.view.addEventListener('pointermove', (e) => { if (!stroking) return; if (!stroking.moved) { const [x, y] = canvasPoint(e), r = el.view.getBoundingClientRect(); stroking.moved = Math.hypot((x - stroking.down[0]) * r.width / el.view.width, (y - stroking.down[1]) * r.height / el.view.height) > 5; } dab(e); });
const endStroke = (e) => {
  if (!stroking) return;
  const s = stroking; stroking = null; state.sel.endStroke();
  if (e?.type === 'pointerup' && !s.moved) { state.sel.undo(); state.mode !== 'pick' && pickAt(...s.first); }   // a tap (no dragging) picks the whole object instead of painting a dot
  render(); refreshUI();
};
el.view.addEventListener('pointerup', endStroke); el.view.addEventListener('pointercancel', endStroke);

function setMode(m) {
  state.mode = m;
  for (const [k, b] of [['add', el.madd], ['erase', el.merase]]) b.setAttribute('aria-pressed', String(k === m));
  el.view.style.cursor = m === 'pick' ? '' : 'crosshair';
  el.view.style.touchAction = m === 'pick' ? '' : 'none';
  render(); refreshUI();
}
function openFix(on) {
  state.fixing = on; state.drag = false; el.work.classList.toggle('fixing', on);
  setMode(on ? 'add' : 'pick');
  if (on && state.work) study(state.runId).catch(() => { state.studied = null; });        // get ready for clicks while the person looks at the picture
  if (on) el.madd.focus?.(); else el.fixToggle.focus?.();
}
el.madd.onclick = () => setMode('add'); el.merase.onclick = () => setMode('erase');
el.fixToggle.onclick = () => openFix(true); el.fixDone.onclick = () => openFix(false);
globalThis.__brush = (mode, x, y, r) => { state.sel.paint(mode, x, y, r); state.sel.endStroke(); render(); refreshUI(); };   // test hook

// Keyboard: focus the picture, move the crosshair with the arrow keys (Shift = bigger steps), Enter or Space picks.
const kb = { on: false, x: 0, y: 0 };
function drawCrosshair() {
  if (!kb.on || !state.work) return;
  const w = state.work.width, h = state.work.height, r = Math.max(8, Math.round(Math.max(w, h) / 60));
  ctx.save(); ctx.lineWidth = Math.max(2, r / 5);
  for (const [color, extra] of [['#000', 2], ['#fff', 0]]) { ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, r / 5) + extra; ctx.beginPath(); ctx.moveTo(kb.x - r, kb.y); ctx.lineTo(kb.x + r, kb.y); ctx.moveTo(kb.x, kb.y - r); ctx.lineTo(kb.x, kb.y + r); ctx.stroke(); }
  ctx.restore();
}
el.view.addEventListener('focus', () => { if (!state.work) return; kb.on = true; if (!kb.x && !kb.y) { kb.x = state.work.width / 2; kb.y = state.work.height / 2; } render(); });
el.view.addEventListener('blur', () => { kb.on = false; render(); });
el.view.addEventListener('keydown', (e) => {
  if (!state.work) return;
  const step = Math.max(2, Math.round(Math.max(state.work.width, state.work.height) / 60)) * (e.shiftKey ? 5 : 1);
  const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (move) { e.preventDefault(); kb.x = Math.min(state.work.width - 1, Math.max(0, kb.x + move[0])); kb.y = Math.min(state.work.height - 1, Math.max(0, kb.y + move[1])); render(); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickAt(kb.x, kb.y); }
});

const change = (fn) => () => { if (state.busy || !state.sel) return; fn(state.sel); render(); refreshUI(); };
el.undo.onclick = change((s) => s.undo());
el.clear.onclick = change((s) => s.clear());
window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && state.sel) { e.preventDefault(); el.undo.onclick(); } });

/* ---------- the object finder: needed for clicks, and when the automatic cut-out finds nothing ---------- */
function study(runId) {
  if (!state.studied && el.app.dataset.phase !== 'preparing') cutout.dispose();     // the first pass is done: free about 1 GB before the object finder needs it. The next photo starts it again from the browser's copy
  return (state.studied ??= (async () => {
    const seg = getSegmenter(), files = {}, stale = () => runId !== state.runId;
    seg.onDownload = (d) => {
      files[d.file] = [d.loaded, d.total];
      const [l, t] = Object.values(files).reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]);
      if (!stale() && ['preparing', 'segmenting'].includes(el.app.dataset.phase)) setStatus(`Downloading the object finder <b>(first time only)</b> · ${formatBytes(l)} / ${formatBytes(t)}`, l / t);
    };
    await seg.load(); if (stale()) return;
    if (el.app.dataset.phase !== 'ready') setStatus('Studying the photo…', null);
    const { model } = state.work, t0 = performance.now();
    await seg.embed(state.draw(model.width, model.height), model.width, model.height);
    T('embed (image encoder inference)', t0);
  })());
}

/* ---------- automatic first pass: remove the background ---------- */
async function autoRemove(stale, runId) {
  if (segmenter) { segmenter.terminate(); segmenter = null; state.studied = null; }      // left from the photo before: make room for the first pass
  state.autoDone = false;
  const t0 = performance.now(), { work } = state; 
  try {
    await cutout.load((f) => { if (!stale() && el.app.dataset.phase === 'preparing') setStatus(`Downloading the AI models <b>(first time only)</b> · ${Math.round(f * 100)}%`, f); });
    if (stale()) return;
    setStatus('Removing the background…', null);
    const white = (w, h) => { const px = state.draw(w, h); for (let i = 0; i < px.length; i += 4) { const a = px[i + 3]; if (a < 255) for (let c = 0; c < 3; c++) px[i + c] = (px[i + c] * a + 255 * (255 - a)) / 255; } return px; };   // see-through parts look white
    const { prob } = await cutout.cut(white, work.width, work.height, { small: SMALL_DEVICE });
    if (stale()) return;
    if (share(prob) > 0.003) state.sel.addBase(prob);
  } catch (err) { if (stale()) return; console.warn('The automatic cut-out did not work, trying the object finder:', err?.message || err); }
  if (!state.sel.size) {
    const picks = [];
    await study(runId); if (stale()) return;                    // throws when this cannot be downloaded either
    setStatus('Removing the background…', null);
    try {
      for (const [fx, fy] of AUTO_POINTS) {
        const res = await segmenter.segment([[fx * work.model.width, fy * work.model.height, 1]]);
        if (stale()) return;
        const G = 256 * 256;
        picks.push({ x: fx * work.width, y: fy * work.height, candidates: [0, 1, 2].map((k) => res.masks.slice(k * G, (k + 1) * G)), scores: Array.from(res.scores), validW: res.reshaped.width / 4, validH: res.reshaped.height / 4 });
      }
      for (const i of chooseSubjects(picks)) state.sel.add(picks[i]);
    } catch (err) { console.error(err); }
  }
  T('auto remove background', t0);
  state.autoDone = state.sel.size > 0;
  if (!state.autoDone) state.notice = "Couldn't spot a clear main subject. Click the object you want to keep.";
  render();
}

/* ---------- loading a photo ---------- */
async function start(file, supported) {
  const runId = ++state.runId;
  const stale = () => runId !== state.runId;
  show(el.error, false);
  if (!supported && !file.type.startsWith('image/')) return showError("That doesn't look like a photo. Try a JPG, PNG or WebP.");

  let bitmap;
  const tDecode = performance.now();
  try { bitmap = await createImageBitmap(file); }
  catch { return showError("This image couldn't be opened (it may be damaged, too large for this device, or not a JPG, PNG or WebP)."); }
  if (stale()) return;

  if (bitmap.width * bitmap.height > MAX_PIXELS) {
    const bw = bitmap.width, bh = bitmap.height, mp = Math.round((bw * bh) / 1e6);
    bitmap.close?.();
    return showError(`This photo is very large (${bw}×${bh}, about ${mp} megapixels). The most this tool can open is about 100 megapixels. Please use a smaller version of the photo.`);
  }
  state.file = file; state.bitmap = bitmap; state.busy = true; state.mode = 'pick'; state.autoDone = false; state.fixing = false; el.work.classList.remove('fixing'); state.drag = false; el.cmp.style.setProperty('--split', '50%'); state.split = 0.5;
  if (typeof OffscreenCanvas === 'undefined') { bitmap.close?.(); return showError("This browser is too old to edit photos here (it lacks OffscreenCanvas). Try the latest Chrome, Edge, Firefox or Safari."); }
  const ws = workingSize(bitmap.width, bitmap.height);
  const draw = (w, h) => { const c = new OffscreenCanvas(w, h); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bitmap, 0, 0, w, h); return x.getImageData(0, 0, w, h); };
  state.draw = (w, h) => draw(w, h).data; state.studied = null;
  T('decode photo', tDecode);
  const tPrep = performance.now();
  const wd = draw(ws.width, ws.height);
  const k = MODEL_SIZE / Math.max(bitmap.width, bitmap.height);
  const model = { width: Math.max(1, Math.round(bitmap.width * k)), height: Math.max(1, Math.round(bitmap.height * k)) };
  state.work = { width: ws.width, height: ws.height, rgba: wd.data, model };
  state.sel = new Selection(ws.width, ws.height, wd.data);
  for (const [k, b] of [['add', el.madd], ['erase', el.merase]]) b.setAttribute('aria-pressed', String(k === 'add'));
  el.view.style.cursor = ''; el.view.style.touchAction = '';
  T('resize to working size', tPrep);

  el.view.width = ws.width; el.view.height = ws.height;
  el.stage.style.setProperty('--ar', `${ws.width} / ${ws.height}`);
  el.summary.textContent = '';
  show(el.start, false); show(el.work, true); show(el.tools, false); show(el.hint, false); show(el.cmp, false); show(el.fixToggle, false); show(el.title, false);
  el.save.disabled = true;
  el.app.classList.add('working');
  render();

  phase('preparing');
  setStatus('Preparing the photo…', null);
  try {
    const t0 = performance.now();
    await autoRemove(stale, runId);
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
      ? "Couldn't download the AI model. It needs an internet connection the first time (about 80 MB, then it is cached). Check your connection and try again. If this page is inside a preview or embedded frame that blocks downloads, open the site in a normal browser tab."
      : `Something went wrong: ${msg}`);
  }
}

/* ---------- export at the photo's full resolution ---------- */
async function exportPng() {
  const tExport = performance.now();
  const { bitmap, work, sel } = state;
  const alpha = sel.alpha();
  if (!alpha) return null;
  const { width: W, height: H } = bitmap;
  const c = new OffscreenCanvas(W, H);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bitmap, 0, 0);
  const img = x.getImageData(0, 0, W, H);
  const full = resizeAlpha(alpha, work.width, work.height, W, H);
  for (let i = 0; i < full.length; i++) if (img.data[i * 4 + 3] < full[i]) full[i] = img.data[i * 4 + 3];   // never more opaque than the original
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
  const tEnc = performance.now();
  const blob = await c.convertToBlob({ type: 'image/png' });
  T('export: PNG encode', tEnc); T('export: total', tExport);
  return blob;
}
el.save.onclick = async () => {
  if (state.busy || !state.sel?.hasContent) return;
  el.save.disabled = true; setStatus('Saving…', null);
  try { download(await exportPng(), `${baseName(state.file.name)}-cutout.png`); }
  finally { el.save.disabled = false; refreshUI(); }
};
$('#again').onclick = () => {
  state.runId++; state.busy = false; state.fixing = false; state.mode = 'pick'; el.work.classList.remove('fixing');
  show(el.work, false); show(el.start, true); show(el.error, false);
  el.app.classList.remove('working'); el.stage.classList.remove('busy');
  phase('idle');
};

acceptFiles({ zone: $('#zone'), input: $('#file'), accept: ['image/*'], onFile: start });

preflight('remover').then((r) => applyPreflight(r, { zone: $('#zone'), input: $('#file'), error: el.error, note: $('#note') }));

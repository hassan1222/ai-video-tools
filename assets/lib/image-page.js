// The page logic shared by the before/after photo tools (Image Upscaler, Photo Denoiser, Old Photo Restorer, Photo Colorizer, Portrait Blur):
// drop a photo -> the model runs once -> drag the line to compare -> options update the result -> download.
import { renderChrome, $, acceptFiles, download, baseName, show, setProgress } from './ui.js';
import { openImage, toCanvas, toBlob, ImageError } from './image-io.js';
import { openModel } from './image-ai.js';
import { openFastPool } from './fast-pool.js';
import { formatBytes, formatDuration } from './upscale-plan.js';

const nice = (s) => (s < 60 ? `${Math.max(1, Math.round(s))} seconds` : formatDuration(s));
const mp = (w, h) => `${((w * h) / 1e6).toFixed(w * h < 1e7 ? 1 : 0)} megapixels`;

/**
 * cfg = {
 *   id, working: 'Enlarging',
 *   model: 'esrgan'|…,                       or open({signal, onDownload}) -> anything with dispose(), when one model is not enough
 *   probe: () => feeds                        a small test input: with it the graphics chip is used when it gives the right answers
 *   check(img, opts) -> string|null           why this photo cannot be used (plain words)
 *   run({img, opts, pool, onProgress, signal}) -> handle        (the slow part)
 *   render(handle, opts) -> {rgba,width,height}                 (fast: runs again when a setting changes)
 *   rerun: ['scale']                          option names whose change needs `run` again
 *   title(handle, opts), summary(handle, opts), suffix(opts)
 * }
 * Options are read from controls inside #opts: button.chip[data-opt][data-val] (one of several), input[type=checkbox|range][data-opt].
 */
export function initImagePage(cfg) {
  renderChrome(cfg.id);
  const el = Object.fromEntries(['app', 'start', 'work', 'error', 'bar', 'status', 'title', 'summary', 'save', 'again', 'zone', 'file', 'file-line', 'cancel', 'result', 'ba', 'ba-in', 'before', 'after', 'split', 'zoom', 'hint', 'opts', 'size-note'].map((k) => [k, document.getElementById(k) ?? document.createElement('div')]));
  const state = { file: null, img: null, handle: null, out: null, runId: 0, abort: null, pool: null, ranOpts: null, opts: {}, ready: false, t0: 0 };
  globalThis.__imagetool = state;   // test hook

  const readOpts = () => {
    const o = {};
    el.opts.querySelectorAll('[data-opt]').forEach((c) => {
      const n = c.dataset.opt;
      if (c.matches('button.chip')) { if (c.getAttribute('aria-pressed') === 'true') o[n] = c.dataset.val; }
      else if (c.type === 'checkbox') o[n] = c.checked;
      else if (c.type === 'range') o[n] = Number(c.value);
    });
    return o;
  };
  const same = (a, b, keys) => keys.every((k) => a[k] === b[k]);
  const setStatus = (html, f) => { el.status.innerHTML = html; el.bar.hidden = f === undefined; el.bar.classList.toggle('indeterminate', f === null); if (typeof f === 'number') setProgress(el.bar, f); };
  const showError = (msg) => { el.error.textContent = msg; show(el.error, true); show(el.start, true); show(el.work, false); el.app.dataset.phase = 'idle'; };

  /* ---- compare slider ---- */
  const setSplit = (pct) => { const v = Math.max(0, Math.min(100, pct)); el.ba.style.setProperty('--split', `${v}%`); el.split.value = String(Math.round(v)); };
  const dragTo = (e) => { const r = el['ba-in'].getBoundingClientRect(); setSplit(((e.clientX - r.left) / r.width) * 100); };
  el.ba.addEventListener('pointerdown', (e) => { if (!state.out || el.ba.dataset.zoom === '1') return; el.ba.setPointerCapture(e.pointerId); dragTo(e); });
  el.ba.addEventListener('pointermove', (e) => { if (el.ba.hasPointerCapture?.(e.pointerId)) dragTo(e); });
  el.split.addEventListener('input', () => setSplit(Number(el.split.value)));
  el.zoom.onclick = () => {
    const on = el.ba.dataset.zoom !== '1'; el.ba.dataset.zoom = on ? '1' : '0'; el.zoom.setAttribute('aria-pressed', String(on));
    el.zoom.textContent = on ? 'Fit to screen' : 'Zoom to 100%';
    el['ba-in'].style.setProperty('--w', state.out ? `${state.out.width}px` : 'auto');
  };

  function paint() {
    const { img, out } = state; if (!out) return;
    toCanvas(img, el.before); toCanvas(out, el.after);
    el['ba-in'].style.setProperty('--ar', `${out.width} / ${out.height}`); el['ba-in'].style.setProperty('--arn', String(out.width / out.height));
    el['ba-in'].style.setProperty('--w', el.ba.dataset.zoom === '1' ? `${out.width}px` : 'auto');
  }
  let raf = 0;
  function rerender() {
    if (!state.handle) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      state.out = cfg.render(state.handle, state.opts); paint();
      el.summary.textContent = cfg.summary?.(state.handle, state.opts, state) ?? '';
    });
  }

  /* ---- options ---- */
  el.opts.addEventListener('click', (e) => {
    const b = e.target.closest('button.chip[data-opt]'); if (!b) return;
    el.opts.querySelectorAll(`button.chip[data-opt="${b.dataset.opt}"]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    changed();
  });
  el.opts.addEventListener('input', (e) => { if (e.target.matches('input[data-opt]')) changed(e.target.type === 'range'); });
  el.opts.addEventListener('change', (e) => { if (e.target.matches('input[data-opt]')) changed(); });
  function changed(live) {
    if (!state.ready) return;
    if (live && state.img.width * state.img.height > (cfg.liveMax ?? 3e6)) return;   // big photos update when the slider is let go
    const prev = state.ranOpts, next = readOpts(); state.opts = next;
    if (cfg.rerun?.length && !same(prev, next, cfg.rerun)) { if (!live) process(false); return; }
    rerender();
  }

  /* ---- running ---- */
  async function ensurePool(runId) {
    if (state.pool) return state.pool;
    setStatus(`Getting the ${cfg.modelLabel || 'model'} ready…`, null);
    const pool = await (cfg.open ?? (cfg.probe ? ({ signal, onDownload }) => openFastPool(cfg.model, { probe: cfg.probe, signal, onProgress: onDownload }) : (o) => openModel(cfg.model, o)))({
      signal: state.abort.signal,
      onDownload: (f, cached) => { if (runId === state.runId && !cached) setStatus(`Downloading the ${cfg.modelLabel || 'model'} (first time only) <b>${Math.round(f * 100)}%</b>`, f); },
    });
    if (runId !== state.runId) { pool.dispose(); throw Object.assign(new Error('stale'), { name: 'AbortError' }); }
    return (state.pool = pool);
  }

  async function process(fresh) {
    const runId = ++state.runId; state.abort?.abort(); state.abort = new AbortController();
    state.opts = readOpts(); state.ready = false;
    show(el.error, false); show(el.result, false); show(el.cancel, true); el.save.disabled = true; el.app.dataset.phase = 'working';
    el.title.hidden = true; el.summary.textContent = '';
    try {
      const pool = (cfg.needsModel?.(state.opts) ?? true) ? await ensurePool(runId) : null;
      state.t0 = performance.now();
      const handle = await cfg.run({
        img: state.img, opts: state.opts, pool, signal: state.abort.signal, prev: fresh ? null : state.handle,
        onProgress: (f) => {
          if (runId !== state.runId) return;
          const el_s = (performance.now() - state.t0) / 1000, left = f > 0.03 && f < 1 ? (el_s / f) * (1 - f) : null;
          setStatus(`${cfg.working} <b>${Math.round(f * 100)}%</b>${left && el_s > 4 ? ` · about ${nice(left)} left` : ''}`, f);
        },
      });
      if (runId !== state.runId) return;
      state.handle = handle; state.ranOpts = { ...state.opts };
      state.out = cfg.render(handle, state.opts); paint();
      setStatus(''); el.bar.hidden = true; show(el.cancel, false); show(el.result, true);
      el.title.hidden = false; el.title.textContent = cfg.title(handle, state.opts);
      el.summary.textContent = cfg.summary?.(handle, state.opts, state) ?? '';
      el.save.disabled = false; state.ready = true; el.app.dataset.phase = 'ready'; setSplit(50);
    } catch (err) {
      if (runId !== state.runId || err?.name === 'AbortError') return;
      console.error(err);
      state.pool?.dispose(); state.pool = null;
      const msg = String(err?.message || err);
      showError(err?.name === 'ModelError' || err instanceof ImageError ? err.message
        : /memory|alloc|Array buffer|too large/i.test(msg) ? "This photo needs more memory than this device can spare. Try a smaller photo, or close other tabs and try again."
        : /dynamically imported|Failed to fetch|NetworkError|importScripts|wasm/i.test(msg) ? `Couldn't load the ${cfg.modelLabel || 'model'}. It needs an internet connection the first time. Check your connection and try again.`
        : `Something went wrong: ${msg}`);
    }
  }

  async function start(file) {
    show(el.error, false);
    if (!(file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name))) return showError('That is not a photo. Try a JPG, PNG or WebP picture.');
    let img;
    try { img = await openImage(file, { maxPixels: cfg.maxPixels }); } catch (e) { return showError(e instanceof ImageError ? e.message : `Couldn't open this photo: ${e?.message || e}`); }
    state.opts = readOpts();
    const why = cfg.check?.(img, state.opts); if (why) return showError(why);
    cfg.onOpen?.(img, el);
    state.opts = readOpts();
    state.file = file; state.img = img; state.handle = null; state.out = null;
    el['file-line'].textContent = `${file.name} · ${img.width} × ${img.height} · ${formatBytes(file.size)}`;
    show(el.start, false); show(el.work, true);
    el.ba.dataset.zoom = '0'; el.zoom.setAttribute('aria-pressed', 'false'); el.zoom.textContent = 'Zoom to 100%';
    const pxs = img.width * img.height; el['size-note'].textContent = pxs > 6e6 && cfg.slowNote ? cfg.slowNote(img) : '';
    await process(true);
  }

  acceptFiles({ zone: el.zone, input: el.file, accept: ['image/*'], onFile: (f) => start(f) });
  el.cancel.onclick = () => { state.runId++; state.abort?.abort(); state.pool?.dispose(); state.pool = null; show(el.cancel, false); showError('Cancelled. Choose a photo to start again.'); };
  el.again.onclick = () => { state.runId++; state.abort?.abort(); state.handle = state.out = null; state.ready = false; show(el.work, false); show(el.start, true); show(el.error, false); el.file.value = ''; el.app.dataset.phase = 'idle'; el.zone.focus(); };
  el.save.onclick = async () => {
    if (!state.out) return; el.save.disabled = true;
    try { download(await toBlob(state.out, 'image/png'), `${baseName(state.file.name)}-${cfg.suffix(state.opts)}.png`); }
    catch (e) { showError(e?.message || 'The picture could not be saved.'); }
    finally { el.save.disabled = false; }
  };
  window.addEventListener('pagehide', () => state.pool?.dispose());
  return state;
}

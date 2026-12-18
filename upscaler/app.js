import { renderChrome, $, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { probeVideo, upscaleVideo } from '../assets/lib/video-upscale.js';
import { planUpscale, qualityLabel, formatDuration, formatBytes, etaSeconds, noUpscaleMessage } from '../assets/lib/upscale-plan.js';
import { MediaError, looksLikeMedia } from '../assets/lib/audio-extract.js';
import { preflight, applyPreflight } from '../assets/lib/preflight.js';

renderChrome('upscaler');

const el = {
  app: $('#app'), start: $('#start'), work: $('#work'), error: $('#error'), compare: $('#compare'),
  vb: $('#vb'), va: $('#va'), paneAfter: $('#pane-after'), handle: $('#handle'), tagBefore: $('#tag-before'), tagAfter: $('#tag-after'),
  fromto: $('#fromto'), scales: $('#scales'), bar: $('#bar'), status: $('#status'), box: $('#progress-box'),
  pbar: $('#pbar'), pp: $('#pp'), seek: $('#seek'), time: $('#time'), zoom: $('#zoom'), done: $('#done'), doneText: $('#done-text'),
};

const state = { file: null, job: null, runId: 0, result: null, origUrl: null, resultUrl: null, focus: { x: 0.5, y: 0.5 }, outW: 0, comparing: false, origOk: true };
const phase = (p) => { el.app.dataset.phase = p; };

function showError(msg) {
  el.error.textContent = msg;
  show(el.error, true); show(el.start, true); show(el.work, false);
  el.app.classList.remove('working');
  resetCompare();
  phase('error');
}

/* ---------- original / compare modes ---------- */
// Before the upscale finishes only the ORIGINAL is shown. The slider, the upscaled video and the shared controls
// appear together once the whole output file exists.
function resetCompare() {
  state.comparing = false;
  el.va.pause(); el.vb.pause();
  el.compare.dataset.mode = 'original';
  el.compare.style.removeProperty('--tf');
  show(el.paneAfter, false); show(el.handle, false); show(el.tagAfter, false); show(el.pbar, false);
  el.tagBefore.textContent = 'Original';
  el.vb.controls = true;
  if (state.resultUrl) { URL.revokeObjectURL(state.resultUrl); state.resultUrl = null; }
  el.va.removeAttribute('src'); el.va.load();
  el.pp.textContent = '▶';
}

function setSplit(pct) { el.compare.style.setProperty('--split', `${Math.max(0, Math.min(100, pct))}%`); }
function dragTo(e) { const r = el.compare.getBoundingClientRect(); setSplit(((e.clientX - r.left) / r.width) * 100); }
el.compare.addEventListener('pointerdown', (e) => { if (!state.comparing) return; el.compare.setPointerCapture(e.pointerId); dragTo(e); });
el.compare.addEventListener('pointermove', (e) => { if (state.comparing && el.compare.hasPointerCapture(e.pointerId)) dragTo(e); });

// Find the cropW x cropH window with the most edges, so the detail view lands on real detail instead of flat colour.
function busiestCrop(frame, srcW, srcH, cropW, cropH) {
  const k = Math.max(1, Math.floor(Math.max(srcW, srcH) / 200));              // analyse a small copy
  const w = Math.max(1, Math.floor(srcW / k)), h = Math.max(1, Math.floor(srcH / k));
  const c = new OffscreenCanvas(w, h);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(frame, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const e = new Float32Array(w * h);                                           // per-pixel edge strength
  for (let j = 1; j < h; j++) for (let i = 1; i < w; i++) {
    const p = (j * w + i) * 4, a = p - 4, b = p - w * 4;
    e[j * w + i] = Math.abs(d[p] - d[a]) + Math.abs(d[p + 1] - d[a + 1]) + Math.abs(d[p] - d[b]) + Math.abs(d[p + 1] - d[b + 1]);
  }
  const cw = Math.max(1, Math.round(cropW / k)), ch = Math.max(1, Math.round(cropH / k));
  const step = Math.max(1, Math.round(Math.min(cw, ch) / 4));
  let best = { score: -1, x: Math.floor((w - cw) / 2), y: Math.floor((h - ch) / 2) };
  for (let y0 = 0; y0 + ch <= h; y0 += step) for (let x0 = 0; x0 + cw <= w; x0 += step) {
    let sum = 0;
    for (let j = y0; j < y0 + ch; j += 2) for (let i = x0; i < x0 + cw; i += 2) sum += e[j * w + i];
    if (sum > best.score) best = { score: sum, x: x0, y: y0 };
  }
  return { sx: Math.min(srcW - cropW, best.x * k), sy: Math.min(srcH - cropH, best.y * k) };
}

// Detail view: scale BOTH videos so output pixels map 1:1 to screen pixels, centred on the busiest area.
// Fit view: the whole frame. Squeezing a big frame into a small box hides the upscale, which is why detail view exists.
function applyZoom() {
  if (!state.comparing) return;
  const on = el.zoom.getAttribute('aria-pressed') === 'true';
  const bw = el.compare.clientWidth, bh = el.compare.clientHeight;
  const z = on ? Math.min(4, Math.max(1.5, state.outW / Math.max(1, bw))) : 1;
  if (z === 1) { el.compare.style.setProperty('--tf', 'none'); return; }
  const tx = Math.min(0, Math.max(bw - bw * z, bw / 2 - state.focus.x * bw * z));
  const ty = Math.min(0, Math.max(bh - bh * z, bh / 2 - state.focus.y * bh * z));
  el.compare.style.setProperty('--tf', `translate(${tx}px, ${ty}px) scale(${z})`);
}
window.addEventListener('resize', applyZoom);
el.zoom.onclick = () => { el.zoom.setAttribute('aria-pressed', String(el.zoom.getAttribute('aria-pressed') !== 'true')); applyZoom(); };

const when = (target, event) => new Promise((ok) => target.addEventListener(event, ok, { once: true }));
async function ready(video) { if (video.readyState < 2) await Promise.race([when(video, 'loadeddata'), when(video, 'error')]); }
async function seekBoth(t) {
  await Promise.all([el.vb, el.va].map(async (v) => { v.currentTime = t; if (v.seeking) await when(v, 'seeked'); }));
}

async function showComparison(result, duration) {
  state.resultUrl = URL.createObjectURL(result.blob);
  el.va.src = state.resultUrl;
  await ready(el.va);
  if (el.va.error) throw new Error("The upscaled video was created, but this browser can't play it back here. You can still download it.");
  state.outW = result.width;
  // Pick the area with the most detail (from the original, at a representative moment) for the detail view.
  state.origOk = !el.vb.error && el.vb.readyState >= 2;
  if (state.origOk) {
    await seekBoth(Math.min(1, duration / 2));
    const w = el.vb.videoWidth, h = el.vb.videoHeight;
    const { sx, sy } = busiestCrop(el.vb, w, h, Math.round(w / 2), Math.round(h / 2));
    state.focus = { x: (sx + w / 4) / w, y: (sy + h / 4) / h };
    await seekBoth(0);
  }
  el.vb.controls = false;
  el.vb.muted = true; el.va.muted = false;
  state.comparing = true;
  el.compare.dataset.mode = state.origOk ? 'compare' : 'result';
  show(el.paneAfter, true); show(el.tagAfter, true); show(el.pbar, true);
  show(el.handle, state.origOk);
  el.tagBefore.hidden = !state.origOk;
  el.tagBefore.textContent = `Original ${qualityLabel(el.vb.videoWidth || 0, el.vb.videoHeight || 0)}`;
  el.tagAfter.textContent = `Upscaled ${qualityLabel(result.width, result.height)}`;
  setSplit(state.origOk ? 50 : 0);
  el.seek.value = 0;
  paintTime();
  applyZoom();
}

/* ---------- shared playback: one control bar drives both videos ---------- */
const fmt = (t) => formatDuration(Math.max(0, t));
function paintTime() {
  const d = el.va.duration || 0;
  el.time.textContent = `${fmt(el.va.currentTime)} / ${fmt(d)}`;
  if (d && document.activeElement !== el.seek) el.seek.value = String(Math.round((el.va.currentTime / d) * 1000));
}
async function play() {
  if (el.va.ended) await seekBoth(0);
  await Promise.all([el.va.play(), state.origOk ? el.vb.play() : null].filter(Boolean));
  el.pp.textContent = '⏸'; el.pp.setAttribute('aria-label', 'Pause');
}
function pause() { el.va.pause(); el.vb.pause(); el.pp.textContent = '▶'; el.pp.setAttribute('aria-label', 'Play'); }
el.pp.onclick = () => (el.va.paused ? play().catch(() => {}) : pause());
el.seek.oninput = () => { const t = (Number(el.seek.value) / 1000) * (el.va.duration || 0); el.va.currentTime = t; if (state.origOk) el.vb.currentTime = t; paintTime(); };
el.va.addEventListener('ended', () => { el.vb.pause(); el.pp.textContent = '▶'; el.pp.setAttribute('aria-label', 'Play'); });
(function loop() {
  if (state.comparing && !el.va.paused) {
    paintTime();
    // The upscaled video is the clock; keep the original within ~1 frame of it.
    if (state.origOk && Math.abs(el.vb.currentTime - el.va.currentTime) > 0.06) el.vb.currentTime = el.va.currentTime;
  }
  requestAnimationFrame(loop);
})();

function renderScales(plan, onPick) {
  el.scales.replaceChildren(...plan.options.map((s) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = Number.isInteger(s) ? `${s}×` : `${Math.round(s * 10) / 10}×`;
    if (s === plan.options.at(-1) && plan.options.length > 1) { b.textContent += ' · max'; b.title = 'The biggest size that fits in 4K'; }
    b.setAttribute('aria-pressed', String(s === plan.scale));
    b.addEventListener('click', () => s !== plan.scale && onPick(s));
    return b;
  }));
}

/* ---------- main flow ---------- */
async function start(file, supported, forcedScale) {
  state.job?.cancel()?.catch?.(() => {});
  const runId = ++state.runId;
  const stale = () => runId !== state.runId;
  show(el.error, false);
  if (!supported) return showError("That doesn't look like a video file. Try MP4, MOV or WebM.");

  // Same file again (changing the scale)? keep the original video as is.
  if (state.file !== file) {
    if (state.origUrl) URL.revokeObjectURL(state.origUrl);
    state.origUrl = URL.createObjectURL(file);
    // only point the player at data that looks like media (some browser media back-ends crash on anything else)
    if (looksLikeMedia(new Uint8Array(await file.slice(0, 200).arrayBuffer()))) el.vb.src = state.origUrl; else el.vb.removeAttribute('src');
  }
  state.result?.dispose?.(); state.file = file; state.result = null;
  resetCompare();
  show(el.start, false); show(el.work, true); show(el.done, false); show(el.box, true);
  el.app.classList.add('working');
  phase('probing');
  el.bar.classList.add('indeterminate');
  el.status.textContent = 'Reading video…';

  try {
    const probe = await probeVideo(file);
    if (stale()) { probe.input.dispose?.(); return; }
    const plan = planUpscale(probe.width, probe.height, forcedScale);
    probe.input.dispose?.();
    if (!plan.ok) return showError(noUpscaleMessage(probe.width, probe.height));

    el.compare.style.setProperty('--ar', `${probe.width} / ${probe.height}`);
    el.fromto.innerHTML = `${probe.width}×${probe.height} → ${plan.width}×${plan.height} <span>· ${formatDuration(probe.duration)}</span>`;
    renderScales(plan, (s) => start(file, true, s));

    phase('upscaling');
    el.bar.classList.remove('indeterminate'); setProgress(el.bar, 0);
    const job = (state.job = upscaleVideo(file, {
      scale: plan.scale,
      disk: new URLSearchParams(location.search).get('disk') !== '0',   // '?disk=0' keeps the result in memory (benchmarks)
      onProgress: ({ progress, time, elapsed }) => {
        if (stale()) return;
        setProgress(el.bar, progress);
        const eta = etaSeconds(elapsed, progress);
        const speed = elapsed > 0.5 ? time / elapsed : 0;
        el.status.innerHTML = `Upscaling… <b>${Math.round(progress * 100)}%</b>${eta != null ? ` · about ${formatDuration(eta)} left` : ''}${speed ? ` · ${speed.toFixed(1)}× real time` : ''}`;
      },
    }));
    const result = await job.promise;
    if (stale()) return;
    state.result = result;
    globalThis.__lastResult = { bytes: result.blob.size, stored: result.stored, seconds: result.seconds, width: result.width, height: result.height, codec: result.codec, duration: result.duration };

    el.status.textContent = 'Loading the before/after comparison…';
    let note = '';
    try { await showComparison(result, probe.duration); } catch (e) { console.warn(e); note = ` · ${e.message}`; }
    if (stale()) return;
    setProgress(el.bar, 1);
    show(el.box, false); show(el.done, true);
    el.doneText.textContent = `✓ Done in ${formatDuration(result.seconds)} · ${result.width}×${result.height} ${result.container.toUpperCase()} · ${formatBytes(result.blob.size)}${result.audioKept ? '' : ' · audio could not be kept'}${note}`;
    $('#save').textContent = `⬇ Download ${qualityLabel(result.width, result.height)} ${result.container.toUpperCase()}`;
    phase('done');
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return;
    console.error(err);
    showError(err instanceof MediaError ? err.message
      : /decoder|decode|bitstream|corrupt|invalid data|malformed/i.test(String(err?.message || err)) ? 'This video seems to be damaged: it stops being readable partway through. Try another copy of it, or re-export it from the app that made it.'
      : `Something went wrong: ${err?.message || err}`);
  }
}

$('#save').onclick = () => state.result && download(state.result.blob, `${baseName(state.file.name)}-${state.result.height}p.${state.result.container}`);
$('#cancel').onclick = () => $('#again').onclick();
$('#again').onclick = () => {
  state.job?.cancel()?.catch?.(() => {}); state.runId++;
  resetCompare();
  state.result?.dispose?.(); state.result = null;
  if (state.origUrl) { URL.revokeObjectURL(state.origUrl); state.origUrl = null; el.vb.removeAttribute('src'); }
  show(el.work, false); show(el.start, true); show(el.error, false);
  el.app.classList.remove('working');
  phase('idle');
};

acceptFiles({ zone: $('#zone'), input: $('#file'), accept: ['video/*'], onFile: (f, ok) => start(f, ok) });

preflight('upscaler').then((r) => applyPreflight(r, { zone: $('#zone'), input: $('#file'), error: el.error, note: $('#note') }));
addEventListener('pagehide', () => { try { state.result?.dispose?.(); } catch { /* best effort: leftovers are purged on the next visit */ } });

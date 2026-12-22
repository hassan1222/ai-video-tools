import { renderChrome, $, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { probeFps, boostFps } from '../assets/lib/fps-video.js';
import { planFps } from '../assets/lib/fps-plan.js';
import { formatDuration, formatBytes, etaSeconds } from '../assets/lib/upscale-plan.js';
import { MediaError, looksLikeMedia } from '../assets/lib/audio-extract.js';
import { ModelError } from '../assets/lib/model-store.js';
import { preflight, applyPreflight } from '../assets/lib/preflight.js';

renderChrome('fps');
const el = Object.fromEntries(['app', 'start', 'work', 'error', 'note', 'compare', 'vb', 'va', 'pane-after', 'handle', 'tag-before', 'tag-after', 'fromto', 'rates', 'choose', 'choose-text', 'go', 'other', 'progress-box', 'bar', 'status', 'cancel', 'pbar', 'pp', 'seek', 'time', 'slow', 'done', 'done-text', 'save', 'again', 'zone', 'file'].map((k) => [k, document.getElementById(k)]));
const state = { file: null, src: null, target: 0, made: 0, job: null, result: null, runId: 0, origUrl: null, resultUrl: null, comparing: false };
const query = new URLSearchParams(location.search);
const phase = (p) => { el.app.dataset.phase = p; };
const rate = (f) => `${Math.round(f * 100) / 100} fps`;

function stopJob() { state.job?.cancel()?.catch?.(() => {}); state.job = null; }
function dropResult() {
  state.comparing = false; state.made = 0;
  el.va.pause(); el.vb.pause(); el.vb.playbackRate = 1; el.vb.controls = true;
  el.compare.dataset.mode = 'original';
  for (const k of ['pane-after', 'handle', 'tag-after', 'pbar', 'done']) show(el[k], false);
  el['tag-before'].textContent = 'Original';
  if (state.resultUrl) { URL.revokeObjectURL(state.resultUrl); state.resultUrl = null; el.va.removeAttribute('src'); el.va.load(); }
  state.result?.dispose?.(); state.result = null;
}
function reset() {
  state.runId++; stopJob(); dropResult();
  if (state.origUrl) { URL.revokeObjectURL(state.origUrl); state.origUrl = null; el.vb.removeAttribute('src'); el.vb.load(); }
  state.file = null; show(el.work, false); show(el.start, true); show(el.error, false); el.app.classList.remove('working'); phase('idle');
}
function showError(msg) { reset(); el.error.textContent = msg; show(el.error, true); phase('error'); }
const explain = (err) => (err instanceof MediaError || err instanceof ModelError ? err.message
  : /dynamically imported|Failed to fetch|NetworkError|importScripts/i.test(String(err?.message || err)) ? "Couldn't load the AI engine. It needs an internet connection the first time. Check your connection and try again."
  : /decoder|decode|bitstream|corrupt|invalid data|malformed/i.test(String(err?.message || err)) ? 'This video seems to be damaged: it stops being readable partway through. Try another copy of it.'
  : `Something went wrong: ${err?.message || err}`);

/* ---------- choose ---------- */
function paintChoice() {
  const plan = planFps(state.src.fps, state.target); state.target = plan.target;
  el.fromto.textContent = `${rate(state.src.fps)} → ${rate(plan.fps)} `;
  el.fromto.append(Object.assign(document.createElement('span'), { textContent: `· ${state.src.width}×${state.src.height} · ${formatDuration(state.src.duration)}` }));
  el.rates.replaceChildren(...plan.options.map((t) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = `${t} fps`; b.dataset.fps = t;
    b.setAttribute('aria-pressed', String(t === plan.target)); b.onclick = () => { state.target = t; paintChoice(); };
    return b;
  }));
  show(el.choose, state.target !== state.made);                       // a finished video stays on screen until another rate is picked
  el['choose-text'].textContent = plan.target > 60 ? `You need a ${plan.target} Hz screen to see all ${plan.target} frames.` : '60 fps suits most screens and social apps.';
}

async function open(file, ok) {
  reset(); const runId = state.runId, stale = () => runId !== state.runId;
  if (!ok || file.type.startsWith('image/') || file.type.startsWith('audio/')) return showError("That doesn't look like a video file. Try MP4, MOV or WebM.");
  phase('probing');
  try {
    if (!looksLikeMedia(new Uint8Array(await file.slice(0, 200).arrayBuffer()))) throw new MediaError('not-media', "This doesn't look like a video file. Try MP4, MOV or WebM.");
    const { input, track, ...src } = await probeFps(file); input.dispose?.();
    if (stale()) return;
    if (!planFps(src.fps).ok) return showError(`This video already plays at ${Math.round(src.fps)} fps, so there is nothing to add.`);
    state.file = file; state.src = src; state.target = 0; state.origUrl = URL.createObjectURL(file); el.vb.src = state.origUrl;
    el.compare.style.setProperty('--ar', `${src.width} / ${src.height}`);
    show(el.start, false); show(el.work, true); show(el['progress-box'], false); el.app.classList.add('working');
    paintChoice(); phase('choose');
  } catch (err) { if (!stale()) { console.warn(err); showError(explain(err)); } }
}

/* ---------- run ---------- */
async function run() {
  const runId = ++state.runId, stale = () => runId !== state.runId; stopJob(); dropResult();
  show(el.choose, false); show(el['progress-box'], true); phase('working');
  el.rates.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  el.bar.classList.add('indeterminate'); el.status.textContent = 'Starting…';
  const job = (state.job = boostFps(state.file, {
    target: state.target, disk: query.get('disk') !== '0', forceCpu: query.get('cpu') === '1',      // '?cpu=1' skips the graphics chip (tests, troubleshooting)
    onStage: (s, p) => { if (stale()) return; el.status.textContent = s === 'model' ? (p > 0 && p < 1 ? `Getting the AI model (11 MB)… ${Math.round(p * 100)}%` : 'Starting the AI model…') : 'Drawing new frames…'; },
    onProgress: ({ progress, elapsed }) => {
      if (stale()) return; el.bar.classList.remove('indeterminate'); setProgress(el.bar, progress);
      const eta = etaSeconds(elapsed, progress);
      el.status.innerHTML = `Drawing new frames… <b>${Math.round(progress * 100)}%</b>${eta != null ? ` · about ${formatDuration(eta)} left` : ''}`;
    },
  }));
  try {
    const r = await job.promise; if (stale()) { r.dispose?.(); return; }
    state.result = r; state.made = state.target;
    globalThis.__lastResult = { ...r, blob: undefined, bytes: r.blob.size };   // test hook
    let note = ''; try { await showComparison(r); } catch (e) { console.warn(e); note = ' · this browser can\'t play it here, but you can download it'; }
    if (stale()) return;
    show(el['progress-box'], false); show(el.done, true); paintChoice();
    el['done-text'].textContent = `✓ Done in ${formatDuration(r.seconds)} · ${r.made.toLocaleString('en')} new frames · ${formatBytes(r.blob.size)}${r.audioKept ? '' : ' · audio could not be kept'}${note}`;
    el.save.textContent = `⬇ Download ${r.target} fps ${r.container.toUpperCase()}`;
    phase('done');
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return;
    console.error(err); showError(explain(err));
  }
}
function cancel() { state.runId++; stopJob(); dropResult(); show(el['progress-box'], false); paintChoice(); phase('choose'); }

/* ---------- before / after, one control bar for both ---------- */
const when = (t, ...events) => new Promise((ok) => { for (const e of events) t.addEventListener(e, ok, { once: true }); });
async function showComparison(r) {
  state.resultUrl = URL.createObjectURL(r.blob); el.va.src = state.resultUrl;
  if (el.va.readyState < 2) await when(el.va, 'loadeddata', 'error');
  if (el.va.error) throw new Error('playback failed');
  const orig = !el.vb.error && el.vb.readyState >= 2;
  state.comparing = true; el.vb.controls = false; el.vb.muted = true; el.vb.currentTime = 0;
  el.compare.dataset.mode = orig ? 'compare' : 'result'; el.compare.style.setProperty('--split', orig ? '50%' : '0%');
  for (const k of ['pane-after', 'tag-after', 'pbar']) show(el[k], true); show(el.handle, orig);
  el['tag-before'].textContent = rate(r.sourceFps); el['tag-after'].textContent = rate(r.fps);
  el.slow.setAttribute('aria-pressed', 'false'); el.va.playbackRate = 1; el.seek.value = 0; paintTime();
}
const dragTo = (e) => { const b = el.compare.getBoundingClientRect(); el.compare.style.setProperty('--split', `${Math.max(0, Math.min(100, ((e.clientX - b.left) / b.width) * 100))}%`); };
el.compare.addEventListener('pointerdown', (e) => { if (el.compare.dataset.mode !== 'compare') return; el.compare.setPointerCapture(e.pointerId); dragTo(e); });
el.compare.addEventListener('pointermove', (e) => { if (el.compare.hasPointerCapture(e.pointerId)) dragTo(e); });
function paintTime() { const d = el.va.duration || 0; el.time.textContent = `${formatDuration(el.va.currentTime)} / ${formatDuration(d)}`; if (d && document.activeElement !== el.seek) el.seek.value = String(Math.round((el.va.currentTime / d) * 1000)); }
const icon = (playing) => { el.pp.textContent = playing ? '⏸' : '▶'; el.pp.setAttribute('aria-label', playing ? 'Pause' : 'Play'); };
el.pp.onclick = async () => {
  if (!el.va.paused) { el.va.pause(); el.vb.pause(); icon(false); return; }
  if (el.va.ended) { el.va.currentTime = 0; el.vb.currentTime = 0; }
  try { await Promise.all([el.va.play(), el.vb.play()]); icon(true); requestAnimationFrame(loop); } catch { icon(!el.va.paused); }
};
el.va.addEventListener('ended', () => { el.vb.pause(); icon(false); paintTime(); });
el.seek.oninput = () => { const t = (Number(el.seek.value) / 1000) * (el.va.duration || 0); el.va.currentTime = t; el.vb.currentTime = t; paintTime(); };
el.slow.onclick = () => { const on = el.slow.getAttribute('aria-pressed') !== 'true'; el.slow.setAttribute('aria-pressed', String(on)); el.va.playbackRate = el.vb.playbackRate = on ? 0.25 : 1; };
function loop() {
  if (!state.comparing || el.va.paused) return;
  paintTime(); if (Math.abs(el.vb.currentTime - el.va.currentTime) > 0.08) el.vb.currentTime = el.va.currentTime;    // the new video is the clock
  requestAnimationFrame(loop);
}

el.go.onclick = run; el.cancel.onclick = cancel; el.other.onclick = reset; el.again.onclick = reset;
el.save.onclick = () => state.result && download(state.result.blob, `${baseName(state.file.name)}-${state.result.target}fps.${state.result.container}`);
acceptFiles({ zone: el.zone, input: el.file, accept: ['video/*'], onFile: open });
preflight('fps').then((r) => applyPreflight(r, { zone: el.zone, input: el.file, error: el.error, note: el.note }));
addEventListener('pagehide', () => { try { state.result?.dispose?.(); } catch { /* leftovers are cleared on the next visit */ } });

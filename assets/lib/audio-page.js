// The page logic shared by Noise Remover, Speech Enhancer and Speech Extractor:
// drop a file -> it is processed once -> waveforms, a before/after player, settings that update the result, download.
import { renderChrome, $, acceptFiles, download, baseName, show, setProgress } from './ui.js';
import { processFile, mixWav, sliceWav, NoiseWorker } from './audio-engine.js';
import { segmentsFromVad, keptSeconds, formatClock, toCsv } from './speech-segments.js';
import { formatBytes } from './upscale-plan.js';

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#888';

/** Draw bars for `peaks` (0..1). `segs` (optional) marks ranges to keep; everything else is drawn faint. */
export function drawWave(canvas, peaks, { color = '--ac', segs = null, duration = 1 } = {}) {
  const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth || 600, h = canvas.clientHeight || 64;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  const n = peaks.length, bw = w / n, on = cssVar(color), off = cssVar('--mu');
  const peakMax = Math.max(0.05, ...peaks);
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * duration, keep = !segs || segs.some((s) => t >= s.start && t < s.end);
    g.globalAlpha = keep ? 1 : 0.3; g.fillStyle = keep ? on : off;
    const a = Math.max(2, (peaks[i] / peakMax) * (h - 4)); g.fillRect(i * bw + 0.5, (h - a) / 2, Math.max(1, bw - 1.5), a);
  }
}

export function initAudioPage(cfg) {
  renderChrome(cfg.id);
  const el = Object.fromEntries(['app', 'start', 'work', 'error', 'bar', 'status', 'title', 'summary', 'save', 'again', 'zone', 'file', 'note', 'wave-in', 'wave-out', 'play', 'time', 'file-line', 'aud-a', 'aud-b', 'ab-a', 'ab-b', 'cancel', 'result', 'save-csv', 'pause', 'pause-val', 'stat-orig', 'stat-kept', 'stat-cut', 'playhead']
    .map((k) => [k, document.getElementById(k) ?? document.createElement(k.startsWith('aud') ? 'audio' : 'div')]));   // tools that lack a control get a harmless stand-in
  const state = { file: null, result: null, runId: 0, abort: null, urls: [], mixId: 0, active: 'b', worker: null };
  const phase = (p) => { el.app.dataset.phase = p; };
  const revoke = () => { state.urls.forEach((u) => URL.revokeObjectURL(u)); state.urls = []; };
  const url = (blob) => { const u = URL.createObjectURL(blob); state.urls.push(u); return u; };
  const setStatus = (html, fraction) => { el.status.innerHTML = html; el.bar.hidden = fraction === undefined; el.bar.classList.toggle('indeterminate', fraction === null); if (typeof fraction === 'number') setProgress(el.bar, fraction); };

  function showError(msg) { el.error.textContent = msg; show(el.error, true); show(el.start, true); show(el.work, false); phase('error'); }
  const worker = () => (state.worker ??= new NoiseWorker());
  const warm = () => { try { worker(); } catch { /* reported when a file is dropped */ } };
  el.zone.addEventListener('click', warm, { once: true }); window.addEventListener('dragenter', warm, { once: true });

  async function start(file, supported) {
    const runId = ++state.runId; revoke(); state.result = null;
    show(el.error, false);
    if (!supported && !file.type.startsWith('audio/') && !file.type.startsWith('video/')) return showError("That doesn't look like an audio or video file. Try MP3, WAV, M4A, FLAC, OGG or MP4.");
    state.file = file; state.abort = new AbortController();
    show(el.start, false); show(el.work, true); show(el.result, false); show(el.cancel, true);
    el.save.disabled = true; el['file-line'].textContent = `${file.name} · ${formatBytes(file.size)}`; el.title.hidden = true; el.summary.textContent = '';
    phase('working'); setStatus('Reading the audio…', null);
    let w; try { w = worker(); } catch (e) { return showError(`This browser can't run the audio engine (${e?.message || e}). Try the latest Chrome, Edge, Firefox or Safari.`); }
    state.worker = null;                                                                    // one worker per file (it is stopped when the file is done)
    try {
      const r = await processFile(file, { signal: state.abort.signal, worker: w, onProgress: (f) => { if (runId === state.runId) setStatus(`${cfg.working} <b>${Math.round(f * 100)}%</b>`, f); } });
      if (runId !== state.runId) return;
      state.result = r; await finish(); phase('ready');
    } catch (err) {
      if (runId !== state.runId) return;
      if (err?.name === 'AbortError') return;
      console.error(err);
      showError(err?.code === 'no-audio' || /no audio/i.test(err?.message) ? 'This file has no sound to work with. Try a file that has audio.' : err?.message?.length < 220 ? err.message : `Something went wrong: ${err?.message}`);
    } finally { show(el.cancel, false); }
  }

  /** (Re)build the output from the current settings and show it. */
  async function finish() {
    const r = state.result, id = ++state.mixId;
    setStatus('Preparing the result…', null);
    if (cfg.type === 'extract') {
      const segs = segmentsFromVad(r.vad, { pad: Number(el.pause.value), duration: r.duration });
      if (id !== state.mixId) return;
      state.segs = segs; const blob = sliceWav(r, segs); state.blob = blob;
      drawWave(el['wave-in'], r.peaksIn, { segs, duration: r.duration });
      el['stat-orig'].textContent = formatClock(r.duration); el['stat-kept'].textContent = formatClock(keptSeconds(segs)); el['stat-cut'].textContent = formatClock(r.duration - keptSeconds(segs));
      el['pause-val'].textContent = `${Number(el.pause.value).toFixed(1)} s`;
      const none = !segs.length;
      el.title.textContent = none ? 'No speech found' : 'Speech extracted'; el.title.hidden = false;
      el.summary.textContent = none ? 'The file has no clear speech, so there is nothing to keep.' : `${file_name()} · kept ${formatClock(keptSeconds(segs))} of ${formatClock(r.duration)}`;
      el.save.disabled = none; el['save-csv'].disabled = none;
      if (!none) { revoke(); el['aud-b'].src = url(blob); }
      setStatus(''); el.bar.hidden = true; show(el.result, true);
      return;
    }
    const opts = cfg.options(el, r);
    const { blob, peaks } = await mixWav(r, opts);
    if (id !== state.mixId) return;
    state.blob = blob;
    drawWave(el['wave-in'], r.peaksIn, { color: '--mu', duration: r.duration });
    drawWave(el['wave-out'], peaks, { duration: r.duration });
    el.title.textContent = cfg.done; el.title.hidden = false; el.summary.textContent = `${file_name()} · ${formatClock(r.duration)} · nothing left your device`;
    el.save.disabled = false;
    const keepT = el['aud-b'].currentTime || 0, wasPlaying = !el['aud-b'].paused;
    el['aud-b'].src = url(blob); el['aud-b'].currentTime = keepT; if (wasPlaying) el['aud-b'].play().catch(() => {});
    if (!el['aud-a'].src) { el['aud-a'].src = url(state.file); el['aud-a'].onerror = () => { el['ab-a'].disabled = true; setAB('b'); }; }
    setStatus(''); el.bar.hidden = true; show(el.result, true);
    el.save.textContent = `⬇ Download WAV (${formatBytes(blob.size)})`;
  }
  const file_name = () => state.file?.name ?? '';

  /* ---- before / after player ---- */
  function setAB(which) {
    state.active = which;
    if (el['aud-a'].tagName === 'AUDIO') el['aud-a'].muted = which !== 'a';
    el['aud-b'].muted = which !== 'b';
    el['ab-a']?.setAttribute('aria-pressed', String(which === 'a')); el['ab-b']?.setAttribute('aria-pressed', String(which === 'b'));
  }
  const cur = () => (state.active === 'a' && !el['ab-a']?.disabled ? el['aud-a'] : el['aud-b']);
  const total = () => state.result?.duration ?? 0;
  el.play.onclick = () => {
    const b = el['aud-b'], a = el['aud-a'];
    if (b.paused) { if (cfg.type !== 'extract') { a.currentTime = b.currentTime; a.play().catch(() => {}); } b.play().catch(() => {}); } else { a.pause(); b.pause(); }
  };
  el['aud-b'].addEventListener('play', () => { el.play.setAttribute('aria-label', 'Pause'); el.play.dataset.on = '1'; });
  el['aud-b'].addEventListener('pause', () => { el.play.setAttribute('aria-label', 'Play'); delete el.play.dataset.on; });
  el['aud-b'].addEventListener('timeupdate', () => {
    const t = el['aud-b'].currentTime, d = cfg.type === 'extract' ? keptSeconds(state.segs ?? []) : total();
    el.time.textContent = `${formatClock(t)} / ${formatClock(d)}`; el.playhead?.style.setProperty('--pos', `${d ? (t / d) * 100 : 0}%`);
    if (state.active === 'a' && Math.abs(el['aud-a'].currentTime - t) > 0.3) el['aud-a'].currentTime = t;
  });
  el['aud-b'].addEventListener('ended', () => el['aud-a'].pause());
  const seek = (e) => { const r = e.currentTarget.getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), d = cfg.type === 'extract' ? keptSeconds(state.segs ?? []) : total(); el['aud-b'].currentTime = f * d; el['aud-a'].currentTime = f * d; };
  for (const id of ['wave-in', 'wave-out']) el[id]?.addEventListener('click', seek);
  el['ab-a']?.addEventListener('click', () => setAB('a')); el['ab-b']?.addEventListener('click', () => setAB('b'));
  setAB('b');

  /* ---- settings ---- */
  const redo = () => { if (state.result) finish().catch((e) => { console.error(e); showError(`Something went wrong: ${e?.message}`); }); };
  let timer; const redoSoon = () => { clearTimeout(timer); timer = setTimeout(redo, 200); };
  cfg.wire?.(el, redoSoon);
  el.pause?.addEventListener('input', () => { el['pause-val'].textContent = `${Number(el.pause.value).toFixed(1)} s`; redoSoon(); });

  el.save.onclick = () => { if (state.blob) download(state.blob, `${baseName(state.file.name)}-${cfg.suffix}.wav`); };
  el['save-csv']?.addEventListener('click', () => { if (state.segs?.length) download(new Blob([toCsv(state.segs)], { type: 'text/csv' }), `${baseName(state.file.name)}-speech-times.csv`); });
  el.cancel.onclick = () => { state.runId++; state.abort?.abort(); reset(); };
  el.again.onclick = () => { state.runId++; state.abort?.abort(); reset(); };
  function reset() { state.result = null; state.blob = null; el['aud-a'].pause(); el['aud-b'].pause(); revoke(); el['aud-a'].removeAttribute('src'); el['aud-b'].removeAttribute('src'); if (el['ab-a']) el['ab-a'].disabled = false; show(el.work, false); show(el.start, true); show(el.error, false); phase('idle'); setAB('b'); }

  acceptFiles({ zone: el.zone, input: el.file, accept: ['audio/*', 'video/*'], onFile: start });
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') { el.error.textContent = 'This browser is too old to run this tool. Try the latest Chrome, Edge, Firefox or Safari.'; el.error.hidden = false; el.zone.setAttribute('aria-disabled', 'true'); el.file.disabled = true; el.zone.classList.add('disabled'); }
  globalThis.__audio = { state };   // test hook
}

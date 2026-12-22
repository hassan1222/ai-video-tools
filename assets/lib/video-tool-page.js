// The page logic shared by the newer video tools (see src/layouts/VideoTool.astro):
// drop a video -> the tool may look through it -> choose options, with a preview -> make the video -> compare and download.
import { renderChrome, acceptFiles, download, baseName, show, setProgress } from './ui.js';
import { openVideo } from './blur-video.js';
import { MediaError, looksLikeMedia } from './audio-extract.js';
import { ModelError } from './model-store.js';
import { formatBytes, formatDuration, etaSeconds } from './upscale-plan.js';
import { preflight, applyPreflight } from './preflight.js';

const clock = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const when = (t, ...events) => new Promise((ok) => { for (const e of events) t.addEventListener(e, ok, { once: true }); });

export function explain(err) {
  const m = String(err?.message || err);
  if (err instanceof MediaError || err instanceof ModelError) return err.message;
  if (err?.code === 'no-audio' || m === 'no audio') return 'This video has no sound, and this tool works on the sound.';
  if (/dynamically imported|Failed to fetch|NetworkError|importScripts/i.test(m)) return "Couldn't load the AI engine. It needs an internet connection the first time. Check your connection and try again.";
  if (/decoder|decode|decoding|bitstream|corrupt|invalid data|malformed/i.test(m)) return 'This video seems to be damaged: it stops being readable partway through. Try another copy of it, or re-export it from the app that made it.';
  if (/memory|allocation/i.test(m)) return 'This device ran out of memory. Close other tabs, or try a shorter or smaller video.';
  return `Something went wrong: ${m}`;
}

/**
 * @param cfg.page tool id; cfg.suffix added to the file name; cfg.working text while the video is made
 * @param cfg.analyse async (s, { signal, progress(text, fraction) }) runs after the file is opened (optional)
 * @param cfg.preview async (s, ctx, videoElement, t) paints the preview (optional)
 * @param cfg.run (s, { onProgress, disk }) => { promise, cancel() }
 * @param cfg.ready (s) => ({ title, summary, hint, disabled }) wording for the choose step
 * @param cfg.done (s, result) => string
 * s = { file, video: { width, height, duration }, el, data } ; put anything you need on s.data
 */
export function videoToolPage(cfg) {
  renderChrome(cfg.page);
  const el = Object.fromEntries([...document.querySelectorAll('#app [id]')].map((e) => [e.id, e])); el.app = document.getElementById('app');
  const query = new URLSearchParams(location.search);
  const s = { el, file: null, video: null, data: {}, result: null, changed: false, cpu: query.get('cpu') === '1' };
  let runId = 0, abort = null, job = null, urlA = null, urlB = null, painting = false, again = false;
  const phase = (p) => { el.app.dataset.phase = p; };
  const setStatus = (text, f) => { el.status.textContent = text; show(el.bar, f !== undefined); el.bar.classList.toggle('indeterminate', f === null); if (typeof f === 'number') setProgress(el.bar, f); };
  const withEta = (text, f, t0) => { const eta = f > 0.02 ? etaSeconds((performance.now() - t0) / 1000, f) : null; return `${text} ${Math.round(f * 100)}%${eta != null ? ` · about ${formatDuration(eta)} left` : ''}`; };

  function dropResult() { s.result?.dispose?.(); s.result = null; el.va.pause(); if (urlB) { URL.revokeObjectURL(urlB); urlB = null; el.va.removeAttribute('src'); el.va.load(); } show(el.ab, false); show(el.save, false); }
  function view(which) {                                   // 'edit' = choosing, 'a' = original, 'b' = result
    show(el.va, which === 'b'); const canvas = which === 'edit' && !!cfg.preview; if (el.view) { show(el.view, canvas); show(el.vctl, canvas); } show(el.vb, which !== 'b' && !canvas);
    el['show-a'].setAttribute('aria-pressed', String(which === 'a')); el['show-b'].setAttribute('aria-pressed', String(which === 'b'));
  }
  function reset() {
    runId++; abort?.abort(); job?.cancel()?.catch?.(() => {}); job = null; dropResult(); cfg.reset?.(s); s.data = {}; s.file = null; s.video = null;
    el.vb.pause(); if (urlA) { URL.revokeObjectURL(urlA); urlA = null; el.vb.removeAttribute('src'); el.vb.load(); }
    show(el.work, false); show(el.start, true); show(el.error, false); phase('idle');
  }
  function fail(err) { reset(); el.error.textContent = typeof err === 'string' ? err : explain(err); show(el.error, true); phase('error'); }

  /* ---- choose ---- */
  function choose() {
    const r = cfg.ready?.(s) ?? {}; el.title.textContent = r.title ?? 'Ready'; show(el.title, true); el.summary.textContent = r.summary ?? ''; el.hint.textContent = r.hint ?? '';
    setStatus(''); show(el.cancel, false); show(el.opts, true); show(el.btns, true); show(el.go, true); el.go.disabled = !!r.disabled; view('edit'); phase('choose'); s.repaint();
  }
  /** Call when an option changed: updates the wording and the preview, and offers to make the video again. */
  s.update = () => { if (el.app.dataset.phase === 'done') dropResult(); if (['choose', 'done'].includes(el.app.dataset.phase)) choose(); };
  s.repaint = async () => {
    if (!cfg.preview || el.view.hidden) return; if (painting) { again = true; return; }
    painting = true; const id = runId;
    try { do { again = false; await cfg.preview(s, el.view.getContext('2d'), el.vb, el.vb.currentTime); } while (again && id === runId); el.view.dataset.painted = String(Number(el.view.dataset.painted ?? 0) + 1); }
    catch (e) { if (id === runId && e?.name !== 'AbortError') { console.error(e); setStatus(explain(e)); } } finally { painting = false; }
  };
  const paintTime = () => { if (el.time) { el.time.textContent = `${clock(el.vb.currentTime)} / ${clock(s.video?.duration ?? 0)}`; if (document.activeElement !== el.seek) el.seek.value = String(Math.round(1000 * el.vb.currentTime / (s.video?.duration || 1))); } };
  el.seek?.addEventListener('input', () => { el.vb.currentTime = Math.min((Number(el.seek.value) / 1000) * s.video.duration, Math.max(0, s.video.duration - 0.05)); });
  el.vb.addEventListener('seeked', () => { paintTime(); if (el.app.dataset.phase === 'choose') s.repaint(); });

  async function open(file, ok) {
    reset(); const id = ++runId, stale = () => id !== runId, signal = (abort = new AbortController()).signal;
    if (!file.size) return fail('This file is empty (0 bytes). Try another copy of the video.');
    if (!ok || /^(image|audio)\//.test(file.type)) return fail("That doesn't look like a video file. Try MP4, MOV or WebM.");
    phase('probing');
    try {
      if (!looksLikeMedia(new Uint8Array(await file.slice(0, 200).arrayBuffer()))) throw new MediaError('not-media', "This doesn't look like a video file. Try MP4, MOV or WebM.");
      const { input, track, ...info } = await openVideo(file); input.dispose?.(); if (stale()) return;
      if (!(info.duration > 0)) throw new MediaError('no-frames', 'This video has no pictures in it. Try another copy of it.');
      s.file = file; s.video = info; el['file-line'].textContent = `${file.name} · ${info.width}×${info.height} · ${formatDuration(info.duration)} · ${formatBytes(file.size)}`;
      urlA = URL.createObjectURL(file); el.vb.src = urlA; show(el.start, false); show(el.work, true); show(el.title, false); show(el.opts, false); show(el.btns, false); show(el.cancel, true); el.summary.textContent = ''; el.hint.textContent = ''; el.cancel.onclick = reset;
      view('a'); setStatus('Reading the video…', null); phase('working');
      if (el.vb.readyState < 2) await when(el.vb, 'loadeddata', 'error'); if (stale()) return;
      if (el.vb.error && cfg.preview) throw new MediaError('unsupported-codec', "This browser can't play this video. Try Chrome or Edge.");
      if (el.view) { const k = Math.min(1, 1280 / Math.max(info.width, info.height)); el.view.width = Math.max(2, Math.round(info.width * k)); el.view.height = Math.max(2, Math.round(info.height * k)); }
      let t0 = performance.now(), label = '';
      await cfg.analyse?.(s, { signal, progress: (text, f) => { if (stale()) return; if (text !== label) { label = text; t0 = performance.now(); } setStatus(f == null ? text : withEta(text, f, t0), f ?? null); } });
      if (stale()) return; paintTime(); choose();
    } catch (err) { if (stale() || err?.name === 'AbortError') return; console.warn(err); fail(err); }
  }

  /* ---- make ---- */
  el.go.onclick = async () => {
    dropResult(); const id = ++runId, stale = () => id !== runId, t0 = performance.now();
    el.vb.pause(); show(el.opts, false); show(el.btns, false); show(el.title, false); el.summary.textContent = ''; show(el.cancel, true); view(cfg.preview ? 'edit' : 'a'); if (el.vctl) show(el.vctl, false); setStatus(cfg.working, 0); phase('working');
    el.cancel.onclick = () => { runId++; job?.cancel()?.catch?.(() => {}); job = null; choose(); };
    try {
      job = cfg.run(s, { disk: query.get('disk') !== '0', onProgress: ({ progress }) => { if (!stale()) setStatus(withEta(cfg.working, progress, t0), progress); } });
      const r = await job.promise; if (stale()) { r.dispose?.(); return; }
      s.result = r; globalThis.__lastResult = { ...r, blob: undefined, bytes: r.blob.size };   // test hook
      urlB = URL.createObjectURL(r.blob); el.va.src = urlB; if (el.va.readyState < 2) await when(el.va, 'loadeddata', 'error'); if (stale()) return;
      choose(); el.title.textContent = 'Your video is ready'; el.summary.textContent = `${cfg.done?.(s, r) ?? ''}${cfg.done ? ' · ' : ''}${formatBytes(r.blob.size)} · made in ${formatDuration(r.seconds)}${r.audioKept ? '' : ' · sound could not be kept'}`;
      show(el.go, false); show(el.save, true); el.save.textContent = `⬇ Download ${r.container.toUpperCase()}`; show(el.ab, true); view(el.va.error ? 'a' : 'b');
      el.hint.textContent = el.va.error ? "This browser can't play the result here, but you can download it." : 'Change an option on the right to make it again.'; phase('done');
    } catch (err) {
      if (stale() || err?.name === 'AbortError') return;
      console.error(err); choose(); setStatus(explain(err)); phase('failed');
    }
  };
  const swap = (which) => { const from = which === 'a' ? el.va : el.vb, to = which === 'a' ? el.vb : el.va, play = !from.paused; from.pause(); if (!cfg.newLength) to.currentTime = from.currentTime; view(which); if (play) to.play().catch(() => {}); };
  el['show-a'].onclick = () => swap('a'); el['show-b'].onclick = () => swap('b');
  el.save.onclick = () => s.result && download(s.result.blob, `${baseName(s.file.name)}-${cfg.suffix}.${s.result.container}`);
  el.again.onclick = reset; el.cancel.onclick = reset;
  acceptFiles({ zone: el.zone, input: el.file, accept: ['video/*'], onFile: open });
  preflight(cfg.needs ?? 'video').then((r) => applyPreflight(r, { zone: el.zone, input: el.file, error: el.error, note: el.note }));
  addEventListener('pagehide', () => { try { s.result?.dispose?.(); } catch { /* cleared on the next visit */ } });
  /** Turns a group of chips (data-val) into a choice. */
  s.chips = (id, onPick) => el[id].addEventListener('click', (e) => { const b = e.target.closest('.chip'); if (!b) return; el[id].querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b))); onPick(b.dataset.val); s.update(); });
  globalThis.__tool = s;      // test hook
  return s;
}

import { renderChrome, $, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { preflight, applyPreflight } from '../assets/lib/preflight.js';
import { explain } from '../assets/lib/video-errors.js';
import { extractAudio, MediaError, looksLikeMedia } from '../assets/lib/audio-extract.js';
import { Transcriber } from '../assets/lib/transcriber.js';
import { buildCues, activeCue, srtTime, toSrt, toVtt, toTxt } from '../assets/lib/captions-format.js';
import { parseSubtitles } from '../assets/lib/subtitle-parse.js';
import { drawCaption, DEFAULT_STYLE } from '../assets/lib/subtitle-render.js';
import { burnSubtitles } from '../assets/lib/burn-in.js';
import { formatBytes, formatDuration, etaSeconds } from '../assets/lib/upscale-plan.js';

renderChrome('captions');

const LANGS = ['Auto-detect:auto', 'English:english', 'Spanish:spanish', 'French:french', 'German:german', 'Portuguese:portuguese', 'Italian:italian',
  'Dutch:dutch', 'Russian:russian', 'Turkish:turkish', 'Arabic:arabic', 'Hindi:hindi', 'Urdu:urdu', 'Chinese:chinese', 'Japanese:japanese',
  'Korean:korean', 'Indonesian:indonesian', 'Polish:polish', 'Ukrainian:ukrainian'];
$('#lang').innerHTML = LANGS.map((l) => { const [n, v] = l.split(':'); return `<option value="${v}">${n}</option>`; }).join('');

const el = { app: $('#app'), start: $('#start'), work: $('#work'), error: $('#error'), video: $('#video'), ov: $('#ov'), player: $('#subplayer'), bar: $('#bar'), status: $('#status'),
  cues: $('#cues'), actions: $('#actions'), done: $('#done'), doneText: $('#done-text'), title: $('#title'), create: $('#create'), cancel: $('#cancel'), note: $('#note'), styles: $('#styles'),
  cap: $('#cap'), count: $('#count'), heading: $('#heading'), tabarea: $('#tabarea'), tiles: $('#tiles'), burnNote: $('#burnnote'), steps: [...document.querySelectorAll('#stepper li:not(.ln)')] };

const state = { audio: false, burnBlock: null, file: null, cues: [], imported: null, runId: 0, abort: null, job: null, url: null, resultUrl: null, result: null, style: { ...DEFAULT_STYLE }, lastPaint: '' };
let transcriber = null;
globalThis.__cues = () => state.cues.map((c) => ({ start: c.start, end: c.end, text: c.text }));   // read-only view for tests
/* the 3-step bar and the heading follow the phase */
const STEP = { idle: 0, error: 0, extracting: 1, loading: 1, transcribing: 1, ready: 1, rendering: 2, done: 2 };
const HEADING = { extracting: 'Writing your captions…', loading: 'Writing your captions…', transcribing: 'Writing your captions…', ready: 'Your captions are ready', rendering: 'Creating your video…', done: 'Your video is ready' };
const phase = (p) => {
  el.app.dataset.phase = p;
  const at = STEP[p] ?? 0;
  el.steps.forEach((li, i) => { li.classList.toggle('done', i < at || p === 'done'); if (i === at && p !== 'done') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
  if (HEADING[p]) el.heading.textContent = HEADING[p];
  const hasLines = usable().length > 0;
  show(el.tabarea, p === 'rendering' || p === 'done' || (p === 'ready' && hasLines));
  show($('#own3'), p === 'ready' && !hasLines);
};
function selectTab(which) {
  if (which === 'video' && (state.audio || state.burnBlock)) which = 'file';
  for (const t of ['video', 'file']) {
    $(`#tab-${t}`).setAttribute('aria-selected', String(t === which));
    show($(`#panel-${t}`), t === which);
  }
}
$('#tab-video').addEventListener('click', () => selectTab('video'));
$('#tab-file').addEventListener('click', () => selectTab('file'));
function applyBurnAvailability() {
  const off = state.audio || !!state.burnBlock;
  const tab = $('#tab-video');
  tab.disabled = off;
  tab.title = state.audio ? 'This is an audio file, so there is no picture to put captions on.' : (state.burnBlock || '');
  el.burnNote.textContent = state.audio ? 'This is an audio file, so there is no picture to put captions on. You can download the caption file.' : (state.burnBlock || '');
  show(el.burnNote, off);
  selectTab(off ? 'file' : 'video');
}
const usable = () => state.cues.filter((c) => c.text.trim());

function getTranscriber() {
  if (!transcriber) { const w = Number(new URLSearchParams(location.search).get('workers')); transcriber = new Transcriber(new URL('../assets/workers/whisper.worker.js', import.meta.url), w >= 1 ? { maxWorkers: w } : {}); }
  return transcriber;
}
const warm = () => { if (state.imported) return; try { getTranscriber().load({ language: $('#lang').value }).catch(() => {}); } catch { /* reported when a file is dropped */ } };
$('#zone').addEventListener('click', warm, { once: true });
window.addEventListener('dragenter', warm, { once: true });

function showError(msg) {
  el.error.textContent = msg; show(el.error, true); show(el.start, true); show(el.work, false);
  el.app.classList.remove('working'); phase('error');
}
function setStatus(html, fraction) {
  el.status.innerHTML = html;
  el.bar.classList.toggle('indeterminate', fraction == null);
  if (fraction != null) setProgress(el.bar, fraction);
}
const friendly = explain;

/* ---------- live preview: the SAME drawing code that is used for the exported video ---------- */
const ovCtx = el.ov.getContext('2d');
function sizePreview() {
  const vw = el.video.videoWidth || 1280, vh = el.video.videoHeight || 720, k = Math.min(1, 1280 / Math.max(vw, vh));
  el.ov.width = Math.round(vw * k); el.ov.height = Math.round(vh * k);
  el.player.style.setProperty('--ar', `${vw} / ${vh}`);
  state.lastPaint = '';
  paint();
}
/** Scroll only the caption list (never the page) so the active line stays visible without fighting the user's scrolling. */
function keepInView(li) {
  const box = el.cues; if (!box || box.scrollHeight <= box.clientHeight) return;
  const top = li.offsetTop, bottom = top + li.offsetHeight;
  if (top < box.scrollTop) box.scrollTop = top; else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
}
function paint() {
  if (el.app.dataset.phase === 'done') { if (state.lastPaint !== 'done') { ovCtx.clearRect(0, 0, el.ov.width, el.ov.height); state.lastPaint = 'done'; } return; }
  const c = activeCue(state.cues, el.video.currentTime);
  const capText = c ? c.text.trim() : ''; if (el.cap.textContent !== capText) el.cap.textContent = capText;
  const animated = c && state.style.anim !== 'none';
  const key = `${c ? state.cues.indexOf(c) + c.text : ''}|${state.style.size}${state.style.position}${state.style.look}${state.style.anim}|${el.ov.width}|${animated ? Math.floor((el.video.currentTime - c.start) * 60) : ''}`;
  if (key === state.lastPaint) return;
  state.lastPaint = key;
  ovCtx.clearRect(0, 0, el.ov.width, el.ov.height);
  if (c) drawCaption(ovCtx, c.text, el.ov.width, el.ov.height, state.style, el.video.currentTime - c.start, c.end - c.start);
  const now = c ? state.cues.indexOf(c) : -1;
  if (now === state.nowIdx && (now < 0 || state.nowEl?.isConnected)) return;      // the list only changes when the active line changes (no DOM work on every frame)
  state.nowIdx = now;
  el.cues.querySelectorAll('li.now').forEach((li) => li.classList.remove('now'));
  const li = now >= 0 ? el.cues.querySelector(`li[data-i="${now}"]`) : null; state.nowEl = li;
  if (li) { li.classList.add('now'); if (!el.video.paused && !li.contains(document.activeElement)) keepInView(li); }
}
el.video.addEventListener('loadedmetadata', sizePreview);
['timeupdate', 'seeked', 'play', 'pause', 'loadeddata'].forEach((e) => el.video.addEventListener(e, paint));
/* While the finger or wheel is scrolling the page, or the preview is off screen, the word-by-word animation is not redrawn every frame:
   the page stays smooth to scroll, and the caption still updates a few times a second through the video's own events. */
let scrolling = false, scrollTimer = 0, onScreen = true;
addEventListener('scroll', () => { scrolling = true; clearTimeout(scrollTimer); scrollTimer = setTimeout(() => { scrolling = false; }, 160); }, { passive: true });
try { new IntersectionObserver((e) => { onScreen = e[0].isIntersecting; }).observe(el.video); } catch { /* old browsers: always draw */ }
(function loop() { if (!el.video.paused && !scrolling && onScreen) paint(); requestAnimationFrame(loop); })();

el.styles.addEventListener('click', (e) => {
  const b = e.target.closest('.chip'); if (!b) return;
  const group = b.closest('.chips'); state.style[group.dataset.key] = b.dataset.v;
  group.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  paint();
});

/* ---------- subtitle list ---------- */
function renderCues(autoscroll) {
  el.count.textContent = state.cues.length ? `${state.cues.length} ${state.cues.length === 1 ? 'caption' : 'captions'} · click a line to fix a typo` : '';
  if (!state.cues.length) { el.cues.innerHTML = '<li><span class="empty">Captions will appear here as they are written…</span></li>'; return; }
  const nearBottom = el.cues.scrollTop + el.cues.clientHeight >= el.cues.scrollHeight - 40;
  el.cues.innerHTML = '';
  state.cues.forEach((c, i) => {
    const li = document.createElement('li'); li.dataset.i = i;
    const t = document.createElement('button'); t.className = 'ts'; t.type = 'button'; t.title = 'Play from here';
    const time = document.createElement('time'); time.textContent = srtTime(c.start).slice(3, 8).replace(',', '.'); t.append(time);
    t.addEventListener('click', () => { el.video.currentTime = c.start + 0.01; el.video.play().catch(() => {}); });
    const text = document.createElement('div'); text.className = 't'; text.contentEditable = 'plaintext-only'; text.spellcheck = false; text.textContent = c.text;
    text.addEventListener('input', () => { c.text = text.textContent; state.lastPaint = ''; paint(); updateCreate(); });
    li.append(t, text); el.cues.append(li);
  });
  if (autoscroll && nearBottom) el.cues.scrollTop = el.cues.scrollHeight;
}
function updateCreate() { el.create.disabled = !(usable().length && ['ready', 'done'].includes(el.app.dataset.phase)); }

/* ---------- own subtitle file ---------- */
async function readOwn(file) {
  if (!file) return;
  let cues = [];
  try { cues = parseSubtitles(await file.text()); } catch { /* handled below */ }
  if (!cues.length) {
    const msg = "That file doesn't contain any subtitles I can read. Use an .srt or .vtt file.";
    if (el.app.dataset.phase === 'idle' || el.app.dataset.phase === 'error') { el.note.textContent = msg; show(el.note, true); } else setStatus(msg, 1);
    return;
  }
  if (el.work.hidden) {
    state.imported = cues; state.importedName = file.name;
    el.note.textContent = `✓ ${cues.length} subtitle ${cues.length === 1 ? 'line' : 'lines'} loaded from ${file.name}. Now drop your video.`; show(el.note, true); show(el.error, false);
    return;
  }
  state.abort?.abort(); state.runId++;                  // replacing the subtitles ends a transcription that is still running
  state.cues = cues; state.lastPaint = ''; renderCues(false);
  phase('ready'); setStatus(`<b>${cues.length} ${cues.length === 1 ? 'line' : 'lines'}</b> loaded from ${file.name.replace(/[<>&]/g, '')}. Check them, then choose what to do.`, 1);
  show(el.cancel, false); updateCreate(); paint();
}
/** Reading a caption file takes a moment. A video chosen meanwhile waits for it (see start), so the captions are never missed. */
function loadOwn(file) { return (state.importing = readOwn(file).catch(console.error)); }
const pickOwn = () => { const i = $('#srt'); i.value = ''; i.click(); };
$('#own').onclick = pickOwn; $('#own2').onclick = pickOwn; $('#own3').onclick = pickOwn;
$('#srt').addEventListener('change', (e) => loadOwn(e.target.files[0]));

/* ---------- the main flow ---------- */
function setVideo(url) { el.video.src = url; el.video.load(); }
async function start(file, supported) {
  const pick = (state.pick = {}); await state.importing; if (pick !== state.pick) return;      // a newer video was chosen while the captions were read
  state.abort?.abort(); state.job?.cancel()?.catch?.(() => {});
  const runId = ++state.runId;
  const abort = (state.abort = new AbortController());
  const stale = () => runId !== state.runId;
  show(el.error, false);
  if (!supported) return showError("That doesn't look like a video or audio file. Try MP4, MOV, WebM, MP3 or WAV.");
  state.audio = file.type.startsWith('audio/') || (!file.type.startsWith('video/') && !/\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(file.name));

  state.result?.dispose?.(); state.result = null;
  if (state.resultUrl) { URL.revokeObjectURL(state.resultUrl); state.resultUrl = null; }
  state.file = file; state.cues = state.imported ? state.imported.map((c) => ({ ...c })) : [];
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = URL.createObjectURL(file);
  // Only point the player at data that looks like media: some browser media back-ends crash on anything else.
  if (looksLikeMedia(new Uint8Array(await file.slice(0, 200).arrayBuffer()))) setVideo(state.url); else { el.video.removeAttribute('src'); el.video.load(); }
  if (stale()) return;
  el.title.textContent = file.name; state.lastPaint = '';
  show(el.start, false); show(el.work, true); show(el.done, false); show(el.actions, true); show(el.cancel, false);
  el.app.classList.add('working'); renderCues(); el.create.disabled = true; applyBurnAvailability();

  if (state.imported) { phase('ready'); setStatus(`<b>${state.cues.length} lines</b> from your caption file. Check them, then choose what to do.`, 1); renderCues(false); updateCreate(); return; }

  let tr;
  try { tr = getTranscriber(); } catch (e) { return showError(`This browser can't run the AI worker (${e?.message || e}). Try the latest Chrome, Edge, Firefox or Safari, or use your own subtitle file.`); }
  const files = {};
  tr.onDownload = (d) => {
    files[d.file] = [d.loaded, d.total];
    const [l, t] = Object.values(files).reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]);
    if (el.app.dataset.phase === 'loading') setStatus(`Downloading the AI model <b>(first time only)</b> · ${formatBytes(l)} / ${formatBytes(t)}`, l / t);
  };
  try {
    phase('extracting'); setStatus('Reading audio…', null);
    const modelReady = tr.load({ language: $('#lang').value }); modelReady.catch(() => {});
    const samples = await extractAudio(file, (p) => !stale() && setStatus(`Reading audio… <b>${Math.round(p * 100)}%</b>`, p));
    if (stale()) return;
    if (!samples.length) throw new MediaError('no-audio', 'No audio was found in this video, so there is nothing to subtitle. You can use your own subtitle file instead.');
    phase('loading'); setStatus('Loading the AI model…', null);
    await modelReady; if (stale()) return;
    phase('transcribing');
    const t0 = performance.now();
    const task = $('#translate').checked ? 'translate' : 'transcribe';
    const update = (p) => { const eta = etaSeconds((performance.now() - t0) / 1000, p); setStatus(`Writing subtitles… <b>${Math.round(p * 100)}%</b>${eta != null ? ` · about ${formatDuration(eta)} left` : ''}`, p); };
    update(0);
    const segments = await tr.transcribe(samples, { language: $('#lang').value, task, signal: abort.signal, onProgress: (p) => !stale() && update(p),
      onSegments: (segs) => { if (stale()) return; state.cues = buildCues(segs); renderCues(true); paint(); } });
    if (stale()) return;
    state.cues = buildCues(segments); renderCues(false);
    phase('ready'); state.lastPaint = ''; paint(); updateCreate();
    setStatus(state.cues.length ? `<b>${state.cues.length} lines</b> written. Check them (click a line to edit), then choose what to do.` : 'No speech was found. You can use your own subtitle file instead.', 1);
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return;
    console.error(err);
    const msg = String(err?.message || err);
    if (err instanceof MediaError) showError(err.message);
    else if (/fetch|network|load failed|could not locate|import/i.test(msg)) showError("Couldn't download the AI model. It needs an internet connection the first time (about 40 MB, then it is cached). Check your connection and try again, or use your own subtitle file.");
    else showError(friendly(err));
  }
}

/* ---------- create the video ---------- */
el.create.onclick = async () => {
  const cues = usable(); if (!cues.length || !state.file) return;
  const runId = ++state.runId; const stale = () => runId !== state.runId;
  el.video.pause(); phase('rendering'); show(el.actions, false); show(el.cancel, true); show(el.done, false);
  el.bar.classList.remove('indeterminate'); setProgress(el.bar, 0); setStatus('Burning in the subtitles…', 0);
  globalThis.__perf = { frames: 0 };
  const job = (state.job = burnSubtitles(state.file, cues.map((c) => ({ start: c.start, end: c.end, text: c.text })), { ...state.style }, {
    disk: new URLSearchParams(location.search).get('disk') !== '0',
    onProgress: ({ progress, time, elapsed }) => {
      if (stale()) return;
      setProgress(el.bar, progress);
      const eta = etaSeconds(elapsed, progress), speed = elapsed > 0.5 ? time / elapsed : 0;
      el.status.innerHTML = `Burning in the subtitles… <b>${Math.round(progress * 100)}%</b>${eta != null ? ` · about ${formatDuration(eta)} left` : ''}${speed ? ` · ${speed.toFixed(1)}× real time` : ''}`;
    },
  }));
  try {
    const r = await job.promise; if (stale()) { r.dispose?.(); return; }
    state.result = r;
    globalThis.__lastResult = { bytes: r.blob.size, stored: r.stored, seconds: r.seconds, width: r.width, height: r.height, codec: r.codec, duration: r.duration };
    state.resultUrl = URL.createObjectURL(r.blob); setVideo(state.resultUrl);
    phase('done'); show(el.cancel, false); show(el.done, true); setStatus('', 1); state.lastPaint = ''; paint();
    el.doneText.textContent = `✓ Done in ${formatDuration(r.seconds)} · ${r.width}×${r.height} ${r.container.toUpperCase()} · ${formatBytes(r.blob.size)}${r.audioKept ? '' : ' · audio could not be kept'}`;
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return;
    console.error(err);
    phase('ready'); show(el.cancel, false); show(el.actions, true); setStatus(friendly(err), 1); updateCreate();
  }
};
el.cancel.onclick = () => {
  state.runId++; state.job?.cancel()?.catch?.(() => {});
  phase('ready'); show(el.cancel, false); show(el.actions, true); setStatus('Cancelled. Your subtitles are still here.', 1); updateCreate();
};
$('#save').onclick = () => state.result && download(state.result.blob, `${baseName(state.file.name)}-subtitled.${state.result.container}`);
$('#edit').onclick = () => {
  state.result?.dispose?.(); state.result = null;
  if (state.resultUrl) { URL.revokeObjectURL(state.resultUrl); state.resultUrl = null; }
  setVideo(state.url); phase('ready'); show(el.done, false); show(el.actions, true); setStatus('Edit the subtitles or the style, then create the video again.', 1); state.lastPaint = ''; updateCreate();
};
$('#again').onclick = () => {
  state.abort?.abort(); state.runId++; state.job?.cancel()?.catch?.(() => {});
  el.video.pause(); state.result?.dispose?.(); state.result = null;
  if (state.resultUrl) { URL.revokeObjectURL(state.resultUrl); state.resultUrl = null; }
  if (state.url) { URL.revokeObjectURL(state.url); state.url = null; el.video.removeAttribute('src'); }
  state.imported = null; show(el.note, false);
  show(el.work, false); show(el.start, true); show(el.error, false); show(el.done, false); show(el.cancel, false);
  el.app.classList.remove('working'); phase('idle');
};

acceptFiles({ zone: $('#zone'), input: $('#file'), accept: ['video/*', 'audio/*'], onFile: (f, ok) => {
  if (/\.(srt|vtt)$/i.test(f.name)) return loadOwn(f);              // a subtitle file dropped anywhere is used as the subtitles
  start(f, ok);
} });
/* The AI part decides whether the page works at all. Putting captions on the video needs more (WebCodecs); without it the caption file still works. */
preflight('captions').then((r) => applyPreflight(r, { zone: $('#zone'), input: $('#file'), error: el.error, note: el.note }));
preflight('subtitles').then((r) => { state.burnBlock = r.ok ? null : r.message; if (!el.work.hidden) applyBurnAvailability(); });

/* ---------- caption file downloads ---------- */
const stem = () => baseName(state.file?.name ?? 'captions');
const lines = () => usable();
$('#dl-srt').onclick = () => download(new Blob([toSrt(lines())], { type: 'application/x-subrip' }), `${stem()}.srt`);
$('#dl-vtt').onclick = () => download(new Blob([toVtt(lines())], { type: 'text/vtt' }), `${stem()}.vtt`);
$('#dl-txt').onclick = () => download(new Blob([toTxt(lines())], { type: 'text/plain' }), `${stem()}.txt`);
$('#copy').onclick = async (e) => {
  try { await navigator.clipboard.writeText(toTxt(lines())); e.target.textContent = 'Copied ✓'; } catch { e.target.textContent = 'Copy blocked by the browser'; }
  setTimeout(() => (e.target.textContent = 'Copy'), 1500);
};

/* ---------- style tiles: one click for the usual looks. They drive the same style the "More options" chips show. ---------- */
const syncControls = () => {
  el.styles.querySelectorAll('.chips').forEach((g) => g.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(state.style[g.dataset.key] === c.dataset.v))));
  el.tiles.querySelectorAll('.tile').forEach((t) => t.setAttribute('aria-pressed', String(state.style.look === 'outline' && state.style.anim === t.dataset.anim)));
};
el.tiles.addEventListener('click', (e) => {
  const t = e.target.closest('.tile'); if (!t) return;
  state.style.anim = t.dataset.anim; state.style.look = 'outline'; syncControls(); paint();
});
el.styles.addEventListener('click', syncControls);
addEventListener('pagehide', () => { try { state.result?.dispose?.(); } catch { /* best effort: leftovers are purged on the next visit */ } });

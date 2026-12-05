import { renderChrome, $, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { preflight, applyPreflight } from '../assets/lib/preflight.js';
import { extractAudio, MediaError } from '../assets/lib/audio-extract.js';
import { Transcriber } from '../assets/lib/transcriber.js';
import { buildCues, activeCue, toSrt, toVtt, toTxt, srtTime } from '../assets/lib/captions-format.js';
import { formatBytes, formatDuration, etaSeconds } from '../assets/lib/upscale-plan.js';

renderChrome('captions');

const LANGS = ['Auto-detect:auto', 'English:english', 'Spanish:spanish', 'French:french', 'German:german', 'Portuguese:portuguese', 'Italian:italian',
  'Dutch:dutch', 'Russian:russian', 'Turkish:turkish', 'Arabic:arabic', 'Hindi:hindi', 'Urdu:urdu', 'Chinese:chinese', 'Japanese:japanese',
  'Korean:korean', 'Indonesian:indonesian', 'Polish:polish', 'Ukrainian:ukrainian'];
$('#lang').innerHTML = LANGS.map((l) => { const [n, v] = l.split(':'); return `<option value="${v}">${n}</option>`; }).join('');

const el = { app: $('#app'), start: $('#start'), work: $('#work'), error: $('#error'), video: $('#video'), cap: $('#cap'),
  bar: $('#bar'), status: $('#status'), cues: $('#cues'), actions: $('#actions'), title: $('#title') };

const state = { file: null, cues: [], runId: 0, abort: null, url: null };
let transcriber = null;

const phase = (p) => { el.app.dataset.phase = p; };
function getTranscriber() {
  if (!transcriber) { const w = Number(new URLSearchParams(location.search).get('workers')); transcriber = new Transcriber(new URL('../assets/workers/whisper.worker.js', import.meta.url), w >= 1 ? { maxWorkers: w } : {}); }
  return transcriber;
}
// Start fetching the AI model as soon as the user shows intent (opens the picker / drags a file in).
const warm = () => { try { getTranscriber().load({ language: $('#lang').value }).catch(() => {}); } catch { /* reported when a file is dropped */ } };
$('#zone').addEventListener('click', warm, { once: true });
window.addEventListener('dragenter', warm, { once: true });

function showError(msg) {
  el.error.textContent = msg;
  show(el.error, true);
  show(el.start, true);
  show(el.work, false);
  el.app.classList.remove('working');
  phase('error');
}

function setStatus(html, fraction) {
  el.status.innerHTML = html;
  el.bar.classList.toggle('indeterminate', fraction == null);
  if (fraction != null) setProgress(el.bar, fraction);
}

/* ---------- caption list + overlay ---------- */
function renderCues(autoscroll) {
  if (!state.cues.length) {
    el.cues.innerHTML = '<li><span class="empty">Captions will appear here as they are created…</span></li>';
    return;
  }
  const nearBottom = el.cues.scrollTop + el.cues.clientHeight >= el.cues.scrollHeight - 40;
  el.cues.innerHTML = '';
  state.cues.forEach((c, i) => {
    const li = document.createElement('li');
    li.dataset.i = i;
    const t = document.createElement('button');
    t.className = 'ts';
    t.type = 'button';
    t.title = 'Play from here';
    const time = document.createElement('time');
    time.textContent = srtTime(c.start).slice(3, 8).replace(',', '.');
    t.append(time);
    t.addEventListener('click', () => { el.video.currentTime = c.start + 0.01; el.video.play().catch(() => {}); });
    const text = document.createElement('div');
    text.className = 't';
    text.contentEditable = 'plaintext-only';
    text.spellcheck = false;
    text.textContent = c.text;
    text.addEventListener('input', () => { c.text = text.textContent; paintOverlay(); });
    li.append(t, text);
    el.cues.append(li);
  });
  if (autoscroll && nearBottom) el.cues.scrollTop = el.cues.scrollHeight;
}

function paintOverlay() {
  const c = activeCue(state.cues, el.video.currentTime);
  el.cap.replaceChildren();
  if (c && c.text.trim()) { const s = document.createElement('span'); s.textContent = c.text; el.cap.append(s); }
  const now = c ? state.cues.indexOf(c) : -1;
  el.cues.querySelectorAll('li.now').forEach((li) => li.classList.remove('now'));
  const li = now >= 0 ? el.cues.querySelector(`li[data-i="${now}"]`) : null;
  if (li) {
    li.classList.add('now');
    if (!el.video.paused && !li.contains(document.activeElement)) li.scrollIntoView({ block: 'nearest' });
  }
}
['timeupdate', 'seeked', 'play', 'pause', 'loadeddata'].forEach((e) => el.video.addEventListener(e, paintOverlay));
(function loop() { if (!el.video.paused) paintOverlay(); requestAnimationFrame(loop); })();

/* ---------- the main flow ---------- */
async function start(file, supported) {
  state.abort?.abort();
  const runId = ++state.runId;
  const abort = (state.abort = new AbortController());
  const stale = () => runId !== state.runId;

  show(el.error, false);
  if (!supported) return showError("That doesn't look like a video or audio file. Try MP4, MOV, WebM, MP3 or WAV.");

  state.file = file;
  state.cues = [];
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = URL.createObjectURL(file);
  el.video.src = state.url;
  el.cap.replaceChildren();
  el.title.textContent = file.name;
  show(el.start, false);
  show(el.work, true);
  show(el.actions, false);
  el.app.classList.add('working');
  renderCues();

  let tr;
  try { tr = getTranscriber(); }
  catch (e) { return showError(`This browser can't run the AI worker (${e?.message || e}). Try the latest Chrome, Edge, Firefox or Safari.`); }
  const files = {};
  tr.onDownload = (d) => {
    files[d.file] = [d.loaded, d.total];
    const [l, t] = Object.values(files).reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]);
    if (phase.current === 'loading') setStatus(`Downloading the AI model <b>(first time only)</b> · ${formatBytes(l)} / ${formatBytes(t)}`, l / t);
  };

  try {
    const tStart = performance.now();
    phase('extracting'); phase.current = 'extracting';
    setStatus('Reading audio…', null);
    const modelReady = tr.load({ language: $('#lang').value });   // load the model while the audio is being read
    modelReady.catch(() => {});
    const samples = await extractAudio(file, (p) => !stale() && setStatus(`Reading audio… <b>${Math.round(p * 100)}%</b>`, p));
    if (stale()) return;
    if (!samples.length) throw new MediaError('no-audio', 'No audio was found in this file.');
    const duration = samples.length / 16000;

    phase('loading'); phase.current = 'loading';
    setStatus('Loading the AI model…', null);
    await modelReady;
    if (stale()) return;

    phase('transcribing'); phase.current = 'transcribing';
    const t0 = performance.now();
    const lang = $('#lang').value;
    const task = $('#translate').checked ? 'translate' : 'transcribe';
    const update = (p) => {
      const eta = etaSeconds((performance.now() - t0) / 1000, p);
      setStatus(`Writing captions… <b>${Math.round(p * 100)}%</b>${eta != null ? ` · about ${formatDuration(eta)} left` : ''}`, p);
    };
    update(0);
    const segments = await tr.transcribe(samples, {
      language: lang, task, signal: abort.signal,
      onProgress: (p) => !stale() && update(p),
      onSegments: (segs) => { if (stale()) return; state.cues = buildCues(segs); renderCues(true); },
    });
    if (stale()) return;
    state.cues = buildCues(segments);
    renderCues(false);
    phase('done'); phase.current = 'done';
    const took = (performance.now() - t0) / 1000;
    globalThis.__timing = { audioSec: duration, transcribeSec: took, workers: tr.workersUsed, extractSec: (t0 - tStart) / 1000 };
    if (!state.cues.length) setStatus('No speech was found in this video.', 1);
    else {
      setStatus(`<b>Done</b> · ${state.cues.length} lines · ${formatDuration(duration)} of audio in ${formatDuration(took)} · click any line to edit`, 1);
      show(el.actions, true);
    }
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return;
    console.error(err);
    const msg = String(err?.message || err);
    if (err instanceof MediaError) showError(err.message);
    else if (/fetch|network|load failed|could not locate|import/i.test(msg)) {
      showError("Couldn't download the AI model. It needs an internet connection the first time (about 40 MB, then it is cached). Check your connection and try again. If this page is inside a preview or embedded frame that blocks downloads, open the site in a normal browser tab.");
    } else showError(`Something went wrong: ${msg}`);
  }
}
phase.current = 'idle';

/* ---------- downloads ---------- */
const stem = () => baseName(state.file?.name ?? 'captions');
$('#dl-srt').onclick = () => download(new Blob([toSrt(state.cues)], { type: 'application/x-subrip' }), `${stem()}.srt`);
$('#dl-vtt').onclick = () => download(new Blob([toVtt(state.cues)], { type: 'text/vtt' }), `${stem()}.vtt`);
$('#dl-txt').onclick = () => download(new Blob([toTxt(state.cues)], { type: 'text/plain' }), `${stem()}.txt`);
$('#copy').onclick = async (e) => {
  await navigator.clipboard.writeText(toTxt(state.cues));
  e.target.textContent = 'Copied ✓';
  setTimeout(() => (e.target.textContent = 'Copy'), 1500);
};
$('#again').onclick = () => {
  state.abort?.abort(); state.runId++;
  el.video.pause();
  show(el.work, false); show(el.start, true); show(el.error, false);
  el.app.classList.remove('working');
  phase('idle'); phase.current = 'idle';
};

acceptFiles({ zone: $('#zone'), input: $('#file'), accept: ['video/*', 'audio/*'], onFile: start });

preflight('captions').then((r) => applyPreflight(r, { zone: $('#zone'), input: $('#file'), error: el.error, note: $('#note') }));

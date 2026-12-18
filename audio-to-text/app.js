import { $, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { extractAudio, MediaError, looksLikeMedia } from '../assets/lib/audio-extract.js';
import { Transcriber } from '../assets/lib/transcriber.js';
import { buildCues, toSrt, toVtt, toTxt } from '../assets/lib/captions-format.js';
import { formatBytes, formatDuration, etaSeconds } from '../assets/lib/upscale-plan.js';

const LANGS = ['Auto-detect:auto', 'English:english', 'Spanish:spanish', 'French:french', 'German:german', 'Portuguese:portuguese', 'Italian:italian',
  'Dutch:dutch', 'Russian:russian', 'Turkish:turkish', 'Arabic:arabic', 'Hindi:hindi', 'Urdu:urdu', 'Chinese:chinese', 'Japanese:japanese',
  'Korean:korean', 'Indonesian:indonesian', 'Polish:polish', 'Ukrainian:ukrainian'];
$('#lang').innerHTML = LANGS.map((l) => { const [n, v] = l.split(':'); return `<option value="${v}">${n}</option>`; }).join('');

const el = { app: $('#app'), start: $('#start'), work: $('#work'), error: $('#error'), note: $('#note'), bar: $('#bar'), status: $('#status'), lines: $('#lines'), result: $('#result'),
  title: $('#title'), summary: $('#summary'), cancel: $('#cancel'), aud: $('#aud'), q: $('#q'), qcount: $('#qcount') };
const state = { file: null, cues: [], runId: 0, abort: null, url: null, active: -1 };
let transcriber = null;
globalThis.__cues = () => state.cues.map((c) => ({ start: c.start, end: c.end, text: c.text }));

const clock = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(x).padStart(2, '0')}`; };
const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const usable = () => state.cues.filter((c) => c.text.trim());

function getTranscriber() {
  if (!transcriber) { const w = Number(new URLSearchParams(location.search).get('workers')); transcriber = new Transcriber(new URL('../assets/workers/whisper.worker.js', import.meta.url), w >= 1 ? { maxWorkers: w } : {}); }
  return transcriber;
}
const warm = () => { try { getTranscriber().load({ language: $('#lang').value }).catch(() => {}); } catch { /* reported when a file is dropped */ } };
$('#zone').addEventListener('click', warm, { once: true });
window.addEventListener('dragenter', warm, { once: true });

function showError(msg) { el.error.textContent = msg; show(el.error, true); show(el.start, true); show(el.work, false); el.app.dataset.phase = 'idle'; }
function setStatus(html, fraction) {
  el.status.innerHTML = html;
  el.bar.classList.toggle('indeterminate', fraction == null);
  if (fraction != null) setProgress(el.bar, fraction);
}
function render() {
  const q = el.q.value.trim().toLowerCase(); let hits = 0;
  el.lines.innerHTML = usable().map((c, i) => {
    const text = esc(c.text.replace(/\n/g, ' '));
    const hit = q && c.text.toLowerCase().includes(q); if (hit) hits++;
    return `<li data-i="${i}"${hit ? ' class="hit"' : ''}><button type="button" class="ts" data-t="${c.start}">${clock(c.start)}</button><span>${text}</span></li>`;
  }).join('');
  el.qcount.textContent = q ? `${hits} found` : '';
  el.lines.scrollTop = el.lines.scrollHeight;
}
el.q.addEventListener('input', () => { render(); el.lines.scrollTop = 0; const h = el.lines.querySelector('.hit'); h?.scrollIntoView({ block: 'nearest' }); });
el.lines.addEventListener('click', (e) => { const b = e.target.closest('.ts'); if (b && el.aud.src) { el.aud.currentTime = Number(b.dataset.t); el.aud.play().catch(() => {}); } });

async function start(file, ok) {
  show(el.error, false); show(el.note, false);
  if (!ok) return showError('This is not an audio or video file. Try an MP3, WAV, M4A, MP4 or MOV file.');
  const runId = ++state.runId; const stale = () => runId !== state.runId;
  state.abort?.abort(); const abort = (state.abort = new AbortController());
  state.file = file; state.cues = [];
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = URL.createObjectURL(file);
  if (looksLikeMedia(new Uint8Array(await file.slice(0, 200).arrayBuffer()))) el.aud.src = state.url; else el.aud.removeAttribute('src');
  $('#file-line').textContent = `${file.name} · ${formatBytes(file.size)}`;
  show(el.start, false); show(el.work, true); show(el.result, false); show(el.cancel, true); show(el.title, true);
  el.title.textContent = 'Writing the transcript…'; el.summary.textContent = ''; render();
  el.app.dataset.phase = 'working';
  let tr; try { tr = getTranscriber(); } catch (e) { return showError(`This browser can't run the AI worker (${e?.message || e}). Try the latest Chrome, Edge, Firefox or Safari.`); }
  const files = {};
  tr.onDownload = (d) => {
    files[d.file] = [d.loaded, d.total];
    const [l, t] = Object.values(files).reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]);
    if (el.app.dataset.phase === 'loading') setStatus(`Downloading the AI model <b>(first time only)</b> · ${formatBytes(l)} / ${formatBytes(t)}`, l / t);
  };
  try {
    setStatus('Reading audio…', null);
    const modelReady = tr.load({ language: $('#lang').value }); modelReady.catch(() => {});
    const samples = await extractAudio(file, (p) => !stale() && setStatus(`Reading audio… <b>${Math.round(p * 100)}%</b>`, p));
    if (stale()) return;
    if (!samples.length) throw new MediaError('no-audio', 'No audio was found in this file, so there is nothing to write down.');
    el.app.dataset.phase = 'loading'; setStatus('Loading the AI model…', null);
    await modelReady; if (stale()) return;
    el.app.dataset.phase = 'working';
    const total = samples.length / 16000; const t0 = performance.now();
    const update = (p) => { const eta = etaSeconds((performance.now() - t0) / 1000, p); setStatus(`${clock(total * p)} of ${clock(total)} done${eta != null ? ` · about ${formatDuration(eta)} left` : ''}`, p); };
    update(0);
    const segments = await tr.transcribe(samples, { language: $('#lang').value, signal: abort.signal, onProgress: (p) => !stale() && update(p),
      onSegments: (segs) => { if (stale()) return; state.cues = buildCues(segs); render(); } });
    if (stale()) return;
    state.cues = buildCues(segments); render();
    el.app.dataset.phase = 'done'; show(el.cancel, false); show(el.result, true);
    const words = usable().reduce((n, c) => n + c.text.split(/\s+/).filter(Boolean).length, 0);
    el.title.textContent = usable().length ? 'Transcript ready' : 'No speech found';
    el.summary.textContent = usable().length ? `${words.toLocaleString()} words · ${clock(total)}` : 'No speech was found in this file.';
    setStatus('', 1);
    for (const id of ['dl-txt', 'copy', 'dl-srt', 'dl-vtt']) $('#' + id).disabled = !usable().length;
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return;
    console.error(err);
    const msg = String(err?.message || err);
    if (err instanceof MediaError) showError(err.message);
    else if (/fetch|network|load failed|could not locate|import/i.test(msg)) showError("Couldn't download the AI model. It needs an internet connection the first time (about 40 MB, then it is cached). Check your connection and try again.");
    else showError(`Something went wrong: ${msg}`);
  }
}
acceptFiles({ zone: $('#zone'), input: $('#file'), accept: ['audio/*', 'video/*'], onFile: start });
el.cancel.onclick = () => { state.runId++; state.abort?.abort(); show(el.work, false); show(el.start, true); el.app.dataset.phase = 'idle'; };
$('#again').onclick = () => { state.runId++; state.abort?.abort(); el.aud.pause(); show(el.work, false); show(el.start, true); el.app.dataset.phase = 'idle'; };
const stem = () => baseName(state.file?.name || 'transcript');
$('#dl-txt').onclick = () => download(new Blob([toTxt(usable())], { type: 'text/plain' }), `${stem()}.txt`);
$('#dl-srt').onclick = () => download(new Blob([toSrt(usable())], { type: 'application/x-subrip' }), `${stem()}.srt`);
$('#dl-vtt').onclick = () => download(new Blob([toVtt(usable())], { type: 'text/vtt' }), `${stem()}.vtt`);
$('#copy').onclick = async () => { try { await navigator.clipboard.writeText(toTxt(usable())); $('#copy').textContent = 'Copied'; } catch { $('#copy').textContent = 'Copy failed'; } setTimeout(() => ($('#copy').textContent = 'Copy text'), 1800); };

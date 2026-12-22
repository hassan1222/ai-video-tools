import { renderChrome, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { preflight, applyPreflight } from '../assets/lib/preflight.js';
import { extractAudio, MediaError, looksLikeMedia } from '../assets/lib/audio-extract.js';
import { Transcriber } from '../assets/lib/transcriber.js';
import { buildCues, activeCue, srtTime, toSrt, toVtt, toTxt } from '../assets/lib/captions-format.js';
import { parseSubtitles } from '../assets/lib/subtitle-parse.js';
import { drawCaption, DEFAULT_STYLE } from '../assets/lib/subtitle-render.js';
import { burnSubtitles } from '../assets/lib/burn-in.js';
import { formatBytes, formatDuration, etaSeconds } from '../assets/lib/upscale-plan.js';
import { LANGS, langName, guessLanguage } from '../assets/lib/translate-plan.js';
import { translateCues } from '../assets/lib/translator.js';
import { Input, BlobSource, ALL_FORMATS } from '../assets/vendor/mediabunny.min.mjs';
import { explain } from '../assets/lib/video-errors.js';

renderChrome('subtr');
const el = Object.fromEntries([...document.querySelectorAll('#app [id]')].map((e) => [e.id, e])); el.app = document.getElementById('app');
const STYLE = { ...DEFAULT_STYLE, anim: 'none' }, query = new URLSearchParams(location.search);
const state = { file: null, kind: null, cues: null, heard: null, out: null, lang: null, url: null, runId: 0, abort: null, job: null, results: [] };
globalThis.__subtr = state;   // test hook
const phase = (p) => { el.app.dataset.phase = p; };
const setStatus = (text, f) => { el.status.textContent = text; show(el.bar, f !== undefined); el.bar.classList.toggle('indeterminate', f === null); if (typeof f === 'number') setProgress(el.bar, f); };
el.from.append(new Option('Detect automatically', 'auto'), ...LANGS.map((l) => new Option(l.name, l.id)));
el.to.append(...LANGS.filter((l) => l.to).map((l) => new Option(l.name, l.id))); el.to.value = 'es';
try { const v = localStorage.getItem('translate-to'); if (v && [...el.to.options].some((o) => o.value === v)) el.to.value = v; } catch { /* storage is off */ }

function reset() {
  state.runId++; state.abort?.abort(); state.job?.cancel()?.catch?.(() => {}); state.job = null; state.results.forEach((r) => r.dispose?.()); state.results = [];
  el.video.pause(); if (state.url) { URL.revokeObjectURL(state.url); state.url = null; el.video.removeAttribute('src'); el.video.load(); }
  Object.assign(state, { file: null, kind: null, cues: null, heard: null, out: null, lang: null }); el.cues.replaceChildren(); show(el.work, false); show(el.start, true); show(el.error, false); phase('idle');
}
function fail(e) { reset(); el.error.textContent = typeof e === 'string' ? e : explain(e); show(el.error, true); phase('error'); }
function choose(message = '') {
  const video = state.kind !== 'captions'; el['from-what'].textContent = `Language of the ${video ? 'speech' : 'captions'}`; show(el.opts, true); show(el.btns, true); show(el.cancel, false); show(el.title, true); show(el.out, false);
  el.title.textContent = 'Choose the languages'; el.summary.textContent = video && !state.cues ? 'The speech is written down first, then translated.' : state.cues ? `${state.cues.length} ${state.cues.length === 1 ? 'caption' : 'captions'} to translate.` : ''; setStatus(message); el.go.textContent = 'Translate'; phase('choose');
}
/* ---- list and preview ---- */
function renderCues() {
  const list = state.out ?? state.cues ?? [], frag = document.createDocumentFragment();
  list.forEach((c, i) => {
    const li = document.createElement('li'); li.dataset.i = i; const b = Object.assign(document.createElement('button'), { className: 'ts', type: 'button', title: 'Go to this moment' }); b.append(Object.assign(document.createElement('time'), { textContent: srtTime(c.start).slice(c.start >= 3600 ? 0 : 3, 8) })); b.onclick = () => { if (state.url) el.video.currentTime = c.start + 0.01; };
    const box = document.createElement('div'), t = document.createElement('div'); t.className = 't'; t.dir = 'auto'; t.textContent = state.out && !c.done ? '…' : c.text;
    if (state.out) { box.append(Object.assign(document.createElement('small'), { className: 'src', textContent: c.source, dir: 'auto' })); if (el.app.dataset.phase === 'done') { t.contentEditable = 'plaintext-only'; t.spellcheck = false; t.setAttribute('role', 'textbox'); t.setAttribute('aria-label', `Translation of caption ${i + 1}`); t.addEventListener('input', () => { c.text = t.textContent; paint(); }); } }
    box.append(t); li.append(b, box); frag.append(li);
  });
  el.cues.replaceChildren(frag);
}
const ctx = el.ov.getContext('2d');
function paint() {
  if (state.kind !== 'video') return; const w = el.video.videoWidth, h = el.video.videoHeight; if (!w) return; const k = Math.min(1, 1280 / Math.max(w, h)), W = Math.round(w * k), H = Math.round(h * k); if (el.ov.width !== W || el.ov.height !== H) { el.ov.width = W; el.ov.height = H; }
  ctx.clearRect(0, 0, W, H); const c = state.out && activeCue(state.out.filter((x) => x.done), el.video.currentTime); if (c) drawCaption(ctx, c.text, W, H, STYLE);
}
for (const e of ['timeupdate', 'seeked', 'loadeddata']) el.video.addEventListener(e, paint);

/* ---- open ---- */
async function open(file) {
  reset(); const id = ++state.runId, stale = () => id !== state.runId;
  if (!file.size) return fail('This file is empty (0 bytes). Try another file.');
  try {
    const captions = /\.(srt|vtt)$/i.test(file.name) || file.type === 'text/vtt' || file.type === 'application/x-subrip';
    if (captions) {
      if (file.size > 20e6) return fail('That caption file is far too big to be captions (over 20 MB).');
      const cues = parseSubtitles(decodeText(await file.arrayBuffer())); if (stale()) return; if (!cues.length) return fail('No captions were found in this file. It needs to be an SRT or VTT file with times in it.');
      state.kind = 'captions'; state.cues = cues;
    } else {
      if (file.type.startsWith('image/')) return fail("That's a picture. Try a video, or an SRT or VTT caption file.");
      if (!looksLikeMedia(new Uint8Array(await file.slice(0, 200).arrayBuffer()))) return fail("This doesn't look like a video or a caption file. Try MP4, MOV, WebM, SRT or VTT."); if (stale()) return;
      state.kind = file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file.name) ? 'audio' : 'video';
      if (state.kind === 'video') {
        // Look inside now, so a broken file is not first noticed after the languages are chosen.
        const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS }); let sound;
        try { sound = await input.getPrimaryAudioTrack(); } catch (e) { console.warn(e); throw new MediaError('unreadable', "This file couldn't be opened as a video. It may be damaged, or not a video at all. Try MP4, MOV or WebM."); } finally { input.dispose?.(); }
        if (stale()) return; if (!sound) throw new MediaError('no-audio', 'This video has no sound, so there are no words to translate.');
        state.url = URL.createObjectURL(file); el.video.src = state.url; }
    }
    state.file = file; el['file-line'].textContent = `${file.name} · ${formatBytes(file.size)}`; show(el.player, state.kind === 'video'); show(el.start, false); show(el.work, true); show(el.cues, !!state.cues);
    if (state.cues) { const g = guessLanguage(state.cues.map((c) => c.text).join(' ')); el.from.value = g ?? 'auto'; renderCues(); } else el.from.value = 'auto';
    choose();
  } catch (e) { if (!stale()) { console.warn(e); fail(e); } }
}
/** Caption files come in several text encodings. */
function decodeText(buf) {
  const b = new Uint8Array(buf); if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf); if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

/* ---- work ---- */
let transcriber = null;
el.go.onclick = async () => {
  const id = ++state.runId, stale = () => id !== state.runId, abort = (state.abort = new AbortController()), to = el.to.value; let from = el.from.value;
  if (from === to) return setStatus(`Both languages are ${langName(to)}. Choose another one.`);
  try { localStorage.setItem('translate-to', to); } catch { /* storage is off */ }
  show(el.opts, false); show(el.btns, false); show(el.out, false); show(el.title, false); el.summary.textContent = ''; show(el.cancel, true); phase('working'); let t0 = performance.now();
  el.cancel.onclick = () => { state.runId++; abort.abort(); state.out = null; renderCues(); choose(); };
  const pct = (text, p) => { const eta = p > 0.02 ? etaSeconds((performance.now() - t0) / 1000, p) : null; setStatus(`${text} ${Math.round(p * 100)}%${eta != null ? ` · about ${formatDuration(eta)} left` : ''}`, p); };
  try {
    if (state.kind !== 'captions' && (!state.cues || state.heard !== from)) {
      setStatus('Reading the sound…', null); const samples = await extractAudio(state.file, (p) => !stale() && setStatus(`Reading the sound… ${Math.round(p * 100)}%`, p)); if (stale()) return;
      if (!samples.length) throw new MediaError('no-audio', 'This video has no sound, so there are no words to translate.');
      const language = LANGS.find((l) => l.id === from)?.speech ?? 'auto'; transcriber ??= new Transcriber(new URL('../assets/workers/whisper.worker.js', import.meta.url)); const files = {};
      transcriber.onDownload = (d) => { files[d.file] = d; const v = Object.values(files), l = v.reduce((n, x) => n + x.loaded, 0), t = v.reduce((n, x) => n + x.total, 0); if (!stale()) setStatus(`Getting the speech model (first time only) · ${formatBytes(l)} / ${formatBytes(t)}`, l / t); };
      setStatus('Starting the speech model…', null); await transcriber.load({ language }); if (stale()) return;
      t0 = performance.now(); pct('Writing down the speech…', 0);
      const segs = await transcriber.transcribe(samples, { language, signal: abort.signal, onProgress: (p) => !stale() && pct('Writing down the speech…', p) }); if (stale()) return;
      state.cues = buildCues(segs); state.heard = from; if (!state.cues.length) { state.cues = null; throw new MediaError('no-speech', 'No speech was found in this file, so there is nothing to translate.'); }
      show(el.cues, true); renderCues();
    }
    if (from === 'auto') { from = guessLanguage(state.cues.map((c) => c.text).join(' ')); if (!from) return choose("The language couldn't be recognised. Please choose it in the list."); if (from === to) { el.from.value = from; if (state.heard) state.heard = from; return choose(`This is already in ${langName(to)}. Choose another language to translate to.`); } el.from.value = from; if (state.heard) state.heard = from; }
    state.out = state.cues.map((c) => ({ ...c, source: c.text, done: false })); renderCues(); setStatus('Starting the translation model…', null); t0 = null;
    const rows = [...el.cues.children], out = await translateCues(state.cues, { from, to, signal: abort.signal,
      onDownload: ({ loaded, total, step, steps }) => { if (!stale()) setStatus(`Getting the translation model${steps > 1 ? ` ${step} of ${steps}` : ''} (first time only) · ${formatBytes(loaded)} / ${formatBytes(total)}`, loaded / total); },
      onProgress: (p) => { if (stale()) return; t0 ??= performance.now(); pct(`Translating to ${langName(to)}…`, p); },
      onText: (o) => { if (stale()) return; o.forEach((c, i) => { if (c.done && !state.out[i].done) { state.out[i] = c; rows[i].querySelector('.t').textContent = c.text; } }); paint(); } });
    if (stale()) return; state.out = out.map((c) => ({ ...c, done: true })); state.lang = to; phase('done'); renderCues(); paint();
    setStatus(''); show(el.cancel, false); show(el.title, true); el.title.textContent = `Translated to ${langName(to)}`; el.summary.textContent = 'Click a line to change it. Machine translation makes mistakes, so read it through.'; show(el.out, true); show(el.burn, state.kind === 'video'); show(el.opts, true); show(el.btns, true); el.go.textContent = 'Translate again';
  } catch (e) {
    if (stale() || e?.name === 'AbortError') return; console.error(e); state.out = null; renderCues();
    if (e instanceof MediaError && !state.cues) return fail(e);
    choose(/fetch|network|load failed|could not locate|import/i.test(String(e?.message || e)) ? "Couldn't download the AI model. It needs an internet connection the first time. Check your connection and try again." : explain(e));
  }
};
const usable = () => state.out.filter((c) => c.text.trim()), name = (ext) => `${baseName(state.file.name)}-${state.lang}.${ext}`;
el.srt.onclick = () => download(new Blob([toSrt(usable())], { type: 'application/x-subrip' }), name('srt'));
el.vtt.onclick = () => download(new Blob([toVtt(usable())], { type: 'text/vtt' }), name('vtt'));
el.txt.onclick = () => download(new Blob([toTxt(usable())], { type: 'text/plain' }), name('txt'));
el.burn.onclick = async () => {
  const id = ++state.runId, stale = () => id !== state.runId; el.video.pause(); show(el.out, false); show(el.opts, false); show(el.btns, false); show(el.cancel, true); phase('working'); setStatus('Putting the captions on the video… 0%', 0);
  const back = (text) => { show(el.cancel, false); show(el.out, true); show(el.opts, true); show(el.btns, true); phase('done'); setStatus(text); }; el.cancel.onclick = () => { state.runId++; state.job?.cancel()?.catch?.(() => {}); back(''); };
  try {
    state.job = burnSubtitles(state.file, usable().map(({ start, end, text }) => ({ start, end, text })), STYLE, { disk: query.get('disk') !== '0', onProgress: ({ progress, elapsed }) => { if (stale()) return; const eta = etaSeconds(elapsed, progress); setStatus(`Putting the captions on the video… ${Math.round(progress * 100)}%${eta != null ? ` · about ${formatDuration(eta)} left` : ''}`, progress); } });
    const r = await state.job.promise; if (stale()) { r.dispose?.(); return; } state.results.push(r); globalThis.__lastResult = { ...r, blob: undefined, bytes: r.blob.size };
    download(r.blob, name(r.container)); back(`Done. ${formatBytes(r.blob.size)}${r.audioKept ? '' : ' (sound could not be kept)'}`);
  } catch (e) { if (stale() || e?.name === 'AbortError') return; console.error(e); back(explain(e)); }
};
el.again.onclick = reset;
acceptFiles({ zone: el.zone, input: el.file, accept: ['video/*', 'audio/*', 'text/*'], onFile: open });
preflight('captions').then((r) => applyPreflight(r, { zone: el.zone, input: el.file, error: el.error, note: el.note }));
addEventListener('pagehide', () => state.results.forEach((r) => { try { r.dispose?.(); } catch { /* cleared on the next visit */ } }));

import { renderChrome, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { openImage, toCanvas, ImageError } from '../assets/lib/image-io.js';
import { readText, closeReader, LANGS } from '../assets/lib/ocr.js';
import { formatBytes } from '../assets/lib/upscale-plan.js';

renderChrome('ocr');
const el = Object.fromEntries(['app', 'start', 'work', 'error', 'bar', 'status', 'title', 'summary', 'cancel', 'result', 'view', 'text', 'count', 'copy', 'save', 'again', 'zone', 'file', 'file-line', 'lang', 'lang0', 'hint'].map((k) => [k, document.getElementById(k)]));
const ctx = el.view.getContext('2d');
const state = { file: null, img: null, base: null, runId: 0, abort: null, result: null, lang: 'eng' };
globalThis.__ocr = state;   // test hook

const setStatus = (html, f) => { el.status.innerHTML = html; el.bar.hidden = f === undefined; el.bar.classList.toggle('indeterminate', f === null); if (typeof f === 'number') setProgress(el.bar, f); };
const showError = (msg) => { el.error.textContent = msg; show(el.error, true); show(el.start, true); show(el.work, false); el.app.dataset.phase = 'idle'; };

function paint() {
  ctx.drawImage(state.base, 0, 0);
  if (!state.result) return;
  ctx.lineWidth = Math.max(2, el.view.width / 350); ctx.strokeStyle = '#2fd27a'; ctx.fillStyle = 'rgba(47,210,122,.16)';
  for (const l of state.result.lines) { ctx.fillRect(l.x0, l.y0, l.x1 - l.x0, l.y1 - l.y0); ctx.strokeRect(l.x0, l.y0, l.x1 - l.x0, l.y1 - l.y0); }
}
const counts = () => { const t = el.text.value.trim(); el.count.textContent = t ? `${t.split(/\s+/).length} words` : ''; };
el.text.addEventListener('input', counts);

async function run(runId) {
  const stale = () => runId !== state.runId; state.abort?.abort(); state.abort = new AbortController();
  show(el.result, false); show(el.cancel, true); show(el.title, false); el.summary.textContent = ''; el.app.dataset.phase = 'working'; state.result = null; paint();
  setStatus('Getting the text reader ready…', null);
  try {
    const r = await readText(state.base, {
      lang: state.lang, signal: state.abort.signal,
      onStatus: (m) => { if (stale()) return; const p = Math.round((m.progress || 0) * 100);
        if (m.status === 'recognizing text') setStatus(`Reading the text <b>${p}%</b>`, m.progress);
        else if (m.status === 'downloading') setStatus(`Downloading the text reader (first time only) <b>${p}%</b>`, m.progress);
        else if (/loading language/.test(m.status) || /loading .*traineddata/.test(m.status)) setStatus(`Downloading the ${LANGS[state.lang]} language file (first time only) <b>${p}%</b>`, m.progress);
        else setStatus('Getting the text reader ready…', null); },
    });
    if (stale()) return;
    state.result = r; el.text.value = r.text; counts(); paint();
    show(el.cancel, false); show(el.result, true); show(el.title, true); setStatus(''); el.bar.hidden = true; el.app.dataset.phase = 'ready';
    el.title.textContent = r.text ? 'Text found' : 'No text found';
    el.summary.textContent = r.text ? `${r.lines.length} ${r.lines.length === 1 ? 'line' : 'lines'} read. Fix anything that is wrong, then copy.` : 'We could not find any text. Try a sharper or larger picture, or choose the right language.';
    el.copy.disabled = el.save.disabled = !r.text;
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return;
    console.error(err); const msg = String(err?.message || err);
    showError(err?.name === 'ModelError' ? err.message : /network|Failed to load|Failed to fetch|NetworkError|importScripts|traineddata|\b404\b/i.test(msg) ? "Couldn't load the text reader. It needs an internet connection the first time. Check your connection and try again." : `Something went wrong: ${msg}`);
  }
}

async function start(file) {
  const runId = ++state.runId; show(el.error, false);
  if (!(file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name))) return showError('That is not a picture. Try a JPG, PNG or WebP image.');
  let img; try { img = await openImage(file, { maxPixels: 60e6 }); } catch (e) { return showError(e instanceof ImageError ? e.message : `Couldn't open this picture: ${e?.message || e}`); }
  state.file = file; state.img = img; state.lang = el.lang0.value; el.lang.value = state.lang;
  el['file-line'].textContent = `${file.name} · ${img.width} × ${img.height} · ${formatBytes(file.size)}`;
  state.base = toCanvas(img, document.createElement('canvas')); el.view.width = img.width; el.view.height = img.height;
  show(el.start, false); show(el.work, true);
  await run(runId);
}
el.lang.addEventListener('change', () => { state.lang = el.lang.value; el.lang0.value = state.lang; if (state.img) run(++state.runId); });

el.copy.onclick = async () => {
  const t = el.text.value;
  try { await navigator.clipboard.writeText(t); }
  catch { el.text.focus(); el.text.select(); try { document.execCommand('copy'); } catch { /* the text is selected, so Ctrl+C works */ } }
  el.copy.textContent = 'Copied'; setTimeout(() => { el.copy.textContent = 'Copy all text'; }, 1800);
};
el.save.onclick = () => download(new Blob([el.text.value], { type: 'text/plain;charset=utf-8' }), `${baseName(state.file.name)}.txt`);
el.again.onclick = () => { state.runId++; state.abort?.abort(); state.base = state.result = null; show(el.work, false); show(el.start, true); show(el.error, false); el.file.value = ''; el.app.dataset.phase = 'idle'; };
el.cancel.onclick = () => { state.runId++; state.abort?.abort(); showError('Cancelled. Choose a picture to start again.'); };
acceptFiles({ zone: el.zone, input: el.file, accept: ['image/*'], onFile: start });
window.addEventListener('pagehide', closeReader);

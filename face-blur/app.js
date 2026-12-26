import { renderChrome, $, acceptFiles, download, baseName, show, setProgress } from '../assets/lib/ui.js';
import { FaceFinder } from '../assets/lib/face-engine.js';
import { buildTracks, dropFlicker, coverAt, grow, groupTracks, rangesOf } from '../assets/lib/face-track.js';
import { unturned, overlap } from '../assets/lib/face-turn.js';
import { meanEmbedding } from '../assets/lib/face-align.js';
import { hide } from '../assets/lib/face-blur-draw.js';
import { openVideo, scanFrames, frameAt, blurVideo } from '../assets/lib/blur-video.js';
import { MediaError } from '../assets/lib/audio-extract.js';
import { preflight, applyPreflight } from '../assets/lib/preflight.js';
import { explain } from '../assets/lib/video-errors.js';
import { formatBytes, formatDuration, etaSeconds } from '../assets/lib/upscale-plan.js';

const VIDEO_PAGE = document.body.dataset.page === 'vblur';     // one program, two pages: photos in Image, videos in Video
renderChrome(VIDEO_PAGE ? 'vblur' : 'blur');
const el = Object.fromEntries(['app', 'start', 'work', 'error', 'note', 'bar', 'status', 'title', 'summary', 'cancel', 'result', 'view', 'faces', 'count', 'all', 'none', 'strength', 'save', 'again', 'zone', 'file', 'file-line', 'vctl', 'play', 'seek', 'time', 'hint', 'group', 'grouprow'].map((k) => [k, document.getElementById(k)]));
const ctx = el.view.getContext('2d');
const clock = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const state = { kind: null, file: null, tracks: [], sel: new Set(), mode: 'blur', runId: 0, abort: null, job: null, base: null, video: null, vel: null, url: null, t: 0, finder: null, nextManual: 1, groups: [], groupOn: true };
globalThis.__faceblur = state;   // test hook

const finder = () => (state.finder ??= new FaceFinder());
const warm = () => { try { finder(); } catch { /* reported on drop */ } };
el.zone.addEventListener('click', warm, { once: true }); window.addEventListener('dragenter', warm, { once: true });

const setStatus = (html, f) => { el.status.innerHTML = html; el.bar.hidden = f === undefined; el.bar.classList.toggle('indeterminate', f === null); if (typeof f === 'number') setProgress(el.bar, f); };
function showError(msg) { el.error.textContent = msg; show(el.error, true); show(el.start, true); show(el.work, false); el.app.dataset.phase = 'idle'; }
const style = () => ({ mode: state.mode, strength: Number(el.strength.value) });

/* ---- drawing ---- */
const visible = (t) => state.tracks.map((k) => ({ k, b: state.kind === 'image' ? k.samples[0] : coverAt(k, t) })).filter((x) => x.b);
function applyHides(c, w, h, t, sx = 1) {
  for (const { k, b } of visible(t)) if (state.sel.has(k.id)) hide(c, grow({ x: b.x * sx, y: b.y * sx, w: b.w * sx, h: b.h * sx }, w, h), style());
}
function paint() {
  const w = el.view.width, h = el.view.height;
  if (state.kind === 'image') ctx.drawImage(state.base, 0, 0, w, h); else ctx.drawImage(state.vel, 0, 0, w, h);
  const sx = w / (state.kind === 'image' ? state.base.width : state.video.width);
  applyHides(ctx, w, h, state.t, sx);
  ctx.lineWidth = Math.max(2, w / 400);
  for (const { k, b } of visible(state.t)) {
    const on = state.sel.has(k.id), g = grow({ x: b.x * sx, y: b.y * sx, w: b.w * sx, h: b.h * sx }, w, h);
    ctx.strokeStyle = on ? '#2fd27a' : '#ffffff'; ctx.setLineDash(on ? [] : [8, 6]);
    ctx.beginPath(); ctx.ellipse(g.x + g.w / 2, g.y + g.h / 2, g.w / 2, g.h / 2, 0, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.setLineDash([]);
}
const units = () => (state.kind === 'video' && state.groupOn && state.groups.length ? state.groups : state.tracks.map((k) => ({ ids: [k.id], thumb: k.thumb, samples: k.samples, manual: k.manual })));
const unitOf = (id) => units().find((u) => u.ids.includes(id));
const ranges = (u) => { const r = rangesOf(u.samples).map(([a, b]) => `${clock(a)}–${clock(Math.max(b, a + 1))}`); return r.length > 2 ? `${r.slice(0, 2).join(', ')} +${r.length - 2} more` : r.join(', '); };
function refreshList() {
  const us = units(), pressed = (u) => { const n = u.ids.filter((id) => state.sel.has(id)).length; return n === u.ids.length ? 'true' : n ? 'mixed' : 'false'; };
  el.faces.innerHTML = us.map((u, i) => `<li><button type="button" class="fbtn" data-i="${i}" aria-pressed="${pressed(u)}"><canvas width="48" height="48" aria-hidden="true"></canvas><span><b>${state.kind === 'video' && state.groupOn ? 'Person' : 'Face'} ${i + 1}</b><small class="mo">${state.kind === 'video' ? ranges(u) : (u.manual ? 'added by you' : 'found')}</small></span><i class="tick" aria-hidden="true"></i></button></li>`).join('');
  el.faces.querySelectorAll('button').forEach((b, i) => { const c = b.querySelector('canvas'); if (us[i].thumb) c.getContext('2d').drawImage(us[i].thumb, 0, 0, 48, 48); });
  const n = us.filter((u) => pressed(u) !== 'false').length; el.count.textContent = us.length ? `${n} of ${us.length}` : '';
  el.save.disabled = !state.tracks.length;
  show(el.grouprow, state.kind === 'video' && state.groups.length > 0 && state.groups.length < state.tracks.length);
  el.group.setAttribute('aria-pressed', String(state.groupOn));
  const grouped = state.kind === 'video' && state.groupOn && state.groups.length, total = us.length;
  if (!el.title.hidden && total) el.title.textContent = `${total} ${grouped ? (total === 1 ? 'person' : 'people') : (total === 1 ? 'face' : 'faces')} found`;
}
function toggleIds(ids, on) { const all = ids.every((id) => state.sel.has(id)), next = on ?? !all; for (const id of ids) next ? state.sel.add(id) : state.sel.delete(id); refreshList(); paint(); }
el.faces.addEventListener('click', (e) => { const b = e.target.closest('.fbtn'); if (b) toggleIds(units()[Number(b.dataset.i)].ids); });
el.group.onclick = () => { state.groupOn = !state.groupOn; refreshList(); };
el.all.onclick = () => { state.sel = new Set(state.tracks.map((k) => k.id)); refreshList(); paint(); };
el.none.onclick = () => { state.sel.clear(); refreshList(); paint(); };
for (const m of ['blur', 'pixel', 'solid']) $('#m-' + m).onclick = () => { state.mode = m; for (const x of ['blur', 'pixel', 'solid']) $('#m-' + x).setAttribute('aria-pressed', String(x === m)); paint(); };
el.strength.addEventListener('input', paint);

const thumb = (src, b) => { const c = document.createElement('canvas'); c.width = c.height = 48; const g = grow(b, src.width, src.height, 0.25), s = Math.max(g.w, g.h); c.getContext('2d').drawImage(src, g.x + g.w / 2 - s / 2, g.y + g.h / 2 - s / 2, s, s, 0, 0, 48, 48); return c; };

/* ---- pointer: click a face to switch it, drag on a photo to add one we missed ---- */
let drag = null;
const at = (e) => { const r = el.view.getBoundingClientRect(), w = state.kind === 'image' ? state.base.width : state.video.width; const k = w / r.width; return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }; };
el.view.addEventListener('pointerdown', (e) => { if (!state.kind) return; drag = { ...at(e), moved: false }; el.view.setPointerCapture(e.pointerId); });
el.view.addEventListener('pointermove', (e) => {
  if (!drag) return; const p = at(e);
  if (state.kind === 'image' && Math.hypot(p.x - drag.x, p.y - drag.y) > 12 * (state.base.width / el.view.getBoundingClientRect().width)) { drag.moved = true; drag.to = p; paint(); const sx = el.view.width / state.base.width; ctx.strokeStyle = '#2fd27a'; ctx.setLineDash([6, 6]); ctx.strokeRect(Math.min(drag.x, p.x) * sx, Math.min(drag.y, p.y) * sx, Math.abs(p.x - drag.x) * sx, Math.abs(p.y - drag.y) * sx); }
});
el.view.addEventListener('pointerup', (e) => {
  if (!drag) return; const d = drag; drag = null; const p = at(e);
  if (d.moved && state.kind === 'image') {
    const b = { x: Math.min(d.x, p.x), y: Math.min(d.y, p.y), w: Math.abs(p.x - d.x), h: Math.abs(p.y - d.y), score: 1 };
    const id = 1000 + state.nextManual++; const k = { id, samples: [{ t: 0, ...b }], first: 0, last: 0, manual: true, thumb: thumb(state.base, b) };
    state.tracks.push(k); state.sel.add(id); refreshList(); paint(); return;
  }
  const hit = visible(state.t).filter(({ b }) => { const g = grow(b, 1e9, 1e9); return p.x >= g.x && p.x <= g.x + g.w && p.y >= g.y && p.y <= g.y + g.h; }).sort((a, b) => a.b.w * a.b.h - b.b.w * b.b.h)[0];
  if (hit) toggleIds(unitOf(hit.k.id)?.ids ?? [hit.k.id]);
});

/* ---- start ---- */
async function start(file, ok) {
  const runId = ++state.runId; const stale = () => runId !== state.runId;
  show(el.error, false); state.abort?.abort(); state.abort = new AbortController();
  state.job?.cancel(); state.video?.input?.dispose?.(); state.video = null;
  if (state.url) URL.revokeObjectURL(state.url);
  const isImg = file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name);
  const isVid = file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|mkv)$/i.test(file.name);
  if (VIDEO_PAGE ? !isVid : !isImg) {
    if (!isImg && !isVid) return showError(VIDEO_PAGE ? 'That is not a video. Try MP4, MOV or WebM.' : 'That is not a photo. Try JPG, PNG or WebP.');
    showError(VIDEO_PAGE ? 'That is a photo. For photos, use ' : 'That is a video. For videos, use ');
    el.error.append(Object.assign(document.createElement('a'), { href: VIDEO_PAGE ? '../face-blur/' : '../video-face-blur/', textContent: VIDEO_PAGE ? 'Photo Face Blur' : 'Video Face Blur' }), '.');
    return;
  }
  state.file = file; state.kind = isImg ? 'image' : 'video'; state.tracks = []; state.groups = []; state.sel = new Set(); state.t = 0; state.nextManual = 1; state.groupOn = true;
  el['file-line'].textContent = `${file.name} · ${formatBytes(file.size)}`;
  show(el.start, false); show(el.work, true); show(el.result, false); show(el.cancel, true); show(el.title, false); show(el.vctl, false); el.summary.textContent = ''; el.hint.textContent = '';
  el.app.dataset.phase = 'working'; setStatus('Looking for faces…', null);
  let f; try { f = finder(); } catch (e) { return showError(`This browser can't run the face finder (${e?.message || e}). Try the latest Chrome, Edge, Firefox or Safari.`); }
  try {
    if (isImg) await scanImage(file, f, stale); else await scanVideo(file, f, stale, state.abort.signal);
    if (stale()) return;
    show(el.cancel, false); show(el.result, true); show(el.title, true); setStatus('');
    el.bar.hidden = true; el.app.dataset.phase = 'ready';
    const n = state.tracks.length;
    el.title.textContent = n ? `${n} ${n === 1 ? 'face' : 'faces'} found` : 'No faces found';   // refreshList() words it as people when faces are grouped
    el.summary.textContent = n ? 'All are hidden. Click a face, or choose below, to show it again.' : (isImg ? 'Drag on the photo to add one by hand.' : 'No faces were found in this video.');
    el.hint.textContent = isImg ? 'Click a face to hide or show it. Drag on the photo to add a face we missed.' : 'Click a face to hide or show it. Use the slider to look through the video.';
    refreshList(); paint();
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return;
    console.error(err);
    showError(explain(err, 'the face finder'));
  }
}

async function scanImage(file, f, stale) {
  let bmp; try { bmp = await createImageBitmap(file); } catch { throw new MediaError('bad-image', "This image couldn't be opened. It may be damaged, or in a format this browser can't read."); }
  if (bmp.width * bmp.height > 120e6) throw new MediaError('too-big', 'This photo is too large (over 120 megapixels). Try a smaller one.');
  state.base = bmp; el.view.width = bmp.width; el.view.height = bmp.height; el.view.classList.remove('vid');
  const faces = await f.detect(await createImageBitmap(bmp));
  // People lying down, and photos saved sideways: also look at the photo turned a quarter to each side. Only clear faces count there.
  for (const turn of [1, -1]) {
    if (stale()) return; const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'), g = ((c.width = Math.round(bmp.height * k)), (c.height = Math.round(bmp.width * k)), c.getContext('2d'));
    g.translate(c.width / 2, c.height / 2); g.rotate((turn * Math.PI) / 2); g.scale(k, k); g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    faces.push(...unturned(await f.detect(c, 0.8), turn, c.width, c.height, k).filter((b) => !faces.some((o) => overlap(o, b) > 0.2)));
  }
  if (stale()) return;
  state.tracks = faces.sort((a, b) => a.x - b.x).map((b, i) => ({ id: i + 1, samples: [{ t: 0, ...b }], first: 0, last: 0, thumb: thumb(bmp, b) }));
  state.sel = new Set(state.tracks.map((k) => k.id));
}

async function scanVideo(file, f, stale, signal) {
  const video = (state.video = await openVideo(file)); if (stale()) return;
  state.url = URL.createObjectURL(file);
  const vel = (state.vel = document.createElement('video')); vel.muted = true; vel.playsInline = true; vel.preload = 'auto'; vel.src = state.url;
  await new Promise((ok, fail) => { vel.onloadeddata = ok; vel.onerror = () => fail(new MediaError('unsupported-codec', "This browser can't play this video. It may be damaged, or in a format this browser doesn't know. Try another copy of it, or use Chrome or Edge.")); });
  const long = Math.min(1280, Math.max(video.width, video.height)); const k = long / Math.max(video.width, video.height);
  el.view.width = Math.round(video.width * k); el.view.height = Math.round(video.height * k); el.view.classList.add('vid');
  const step = video.duration <= 600 ? 0.2 : 0.5, frames = []; const t0 = performance.now();
  await scanFrames(video, { step, signal,
    onFrame: async (canvas, t, s) => { const faces = await f.detect(canvas); frames.push({ t, faces: faces.map((b) => ({ x: b.x / s, y: b.y / s, w: b.w / s, h: b.h / s, score: b.score, kps: b.kps?.map((v) => v / s) })) }); },
    onProgress: (p) => { if (stale()) return; const eta = etaSeconds((performance.now() - t0) / 1000, p); setStatus(`Looking for faces… <b>${Math.round(p * 100)}%</b>${eta != null ? ` · about ${formatDuration(eta)} left` : ''}`, p); } });
  if (stale()) return;
  const tracks = dropFlicker(buildTracks(frames, { maxGap: Math.max(1.5, step * 4) }), 3);
  for (const k2 of tracks) {   // a picture of each person: the sighting that was clearest and biggest
    const best = k2.samples.reduce((a, b) => (b.score * b.w * b.h > a.score * a.w * a.h ? b : a));
    const img = await frameAt(video, best.t, Math.min(video.width, 960)); if (img) k2.thumb = thumb(img, { x: best.x * img.width / video.width, y: best.y * img.width / video.width, w: best.w * img.width / video.width, h: best.h * img.width / video.width });
  }
  state.tracks = tracks.sort((a, b) => a.first - b.first); state.sel = new Set(state.tracks.map((x) => x.id));
  await groupPeople(video, f, stale);
  show(el.vctl, true); await seekTo(0);
}

/** Work out which tracks are the same person: a face fingerprint from the clearest sighting(s) of each track. */
async function groupPeople(video, f, stale) {
  state.groups = [];
  const t0 = performance.now(); let done = 0; const todo = state.tracks.length;
  for (const k of state.tracks) {
    if (stale()) return;
    const span = k.last - k.first, want = span >= 3 ? 2 : 1;
    const picks = [...k.samples].filter((b) => b.kps && Math.min(b.w, b.h) * (960 / video.width) >= 28 && b.score >= 0.7).sort((a, b) => b.score * b.w * b.h - a.score * a.w * a.h);
    const chosen = []; for (const p of picks) { if (chosen.every((c) => Math.abs(c.t - p.t) >= 1)) chosen.push(p); if (chosen.length >= want) break; }
    const embs = [];
    for (const p of chosen) {
      const img = await frameAt(video, p.t, Math.min(video.width, 960)); if (!img) continue;
      const r = img.width / video.width;
      try { embs.push(await f.embed(img, p.kps.map((v) => v * r))); } catch (e) { console.warn('fingerprint failed', e); embs.length = 0; break; }
    }
    if (embs.length) { k.emb = meanEmbedding(embs); k.embCount = embs.length; }
    done++; const eta = etaSeconds((performance.now() - t0) / 1000, done / todo);
    setStatus(`Matching the same person… <b>${Math.round((done / todo) * 100)}%</b>${eta != null ? ` · about ${formatDuration(eta)} left` : ''}`, done / todo);
  }
  const groups = groupTracks(state.tracks, { threshold: 0.65 });
  const byId = new Map(state.tracks.map((k) => [k.id, k]));
  state.groups = groups.map((g) => { const ks = g.ids.map((id) => byId.get(id)), best = ks.filter((k) => k.thumb).sort((a, b) => Math.max(...b.samples.map((x) => x.score * x.w * x.h)) - Math.max(...a.samples.map((x) => x.score * x.w * x.h)))[0]; return { ids: g.ids, samples: g.samples, thumb: best?.thumb }; }).sort((a, b) => a.samples[0].t - b.samples[0].t);
}

/* ---- video preview ---- */
function seekTo(t) {
  return new Promise((ok) => { const v = state.vel; const done = () => { v.removeEventListener('seeked', done); state.t = v.currentTime; paint(); updateTime(); ok(); }; v.addEventListener('seeked', done); v.currentTime = Math.min(Math.max(0, t), Math.max(0, state.video.duration - 0.05)); });
}
const updateTime = () => { const d = state.video?.duration ?? 0; el.time.textContent = `${clock(state.t)} / ${clock(d)}`; if (!seeking) el.seek.value = d ? String(Math.round((state.t / d) * 1000)) : '0'; };
let seeking = false;
el.seek.addEventListener('input', () => { seeking = true; seekTo((Number(el.seek.value) / 1000) * state.video.duration).finally(() => { seeking = false; }); });
function loop() { if (state.vel && !state.vel.paused && !state.vel.ended) { state.t = state.vel.currentTime; paint(); updateTime(); requestAnimationFrame(loop); } else { el.play.removeAttribute('data-on'); } }
el.play.onclick = () => { const v = state.vel; if (!v) return; if (v.paused) { v.play().then(() => { el.play.dataset.on = '1'; el.play.setAttribute('aria-label', 'Pause'); requestAnimationFrame(loop); }).catch(() => {}); } else { v.pause(); el.play.setAttribute('aria-label', 'Play'); } };

/* ---- save ---- */
el.save.onclick = async () => {
  if (state.kind === 'image') {
    const c = document.createElement('canvas'); c.width = state.base.width; c.height = state.base.height; const g = c.getContext('2d');
    g.drawImage(state.base, 0, 0); applyHides(g, c.width, c.height, 0, 1);
    const jpeg = /jpe?g/i.test(state.file.type) || /\.jpe?g$/i.test(state.file.name);
    const blob = await new Promise((ok) => c.toBlob(ok, jpeg ? 'image/jpeg' : 'image/png', 0.95));
    download(blob, `${baseName(state.file.name)}-blurred.${jpeg ? 'jpg' : 'png'}`); return;
  }
  const runId = ++state.runId; const stale = () => runId !== state.runId;
  state.vel.pause(); show(el.result, false); show(el.cancel, true); el.app.dataset.phase = 'working'; setStatus('Blurring the faces… <b>0%</b>', 0);
  const chosen = state.tracks.filter((k) => state.sel.has(k.id)), st = style();
  const job = (state.job = blurVideo(state.file, (c, t, w, h) => { for (const k of chosen) { const b = coverAt(k, t); if (b) hide(c, grow(b, w, h), st); } }, {
    disk: new URLSearchParams(location.search).get('disk') !== '0',
    onProgress: ({ progress, elapsed }) => { if (stale()) return; const eta = etaSeconds(elapsed, progress); setStatus(`Blurring the faces… <b>${Math.round(progress * 100)}%</b>${eta != null ? ` · about ${formatDuration(eta)} left` : ''}`, progress); } }));
  el.cancel.onclick = () => { state.runId++; job.cancel(); show(el.cancel, false); show(el.result, true); el.app.dataset.phase = 'ready'; setStatus(''); el.bar.hidden = true; };
  try {
    const r = await job.promise; if (stale()) { r.dispose?.(); return; }
    show(el.cancel, false); show(el.result, true); el.app.dataset.phase = 'ready'; el.bar.hidden = true;
    setStatus(`Done. ${formatBytes(r.blob.size)}${r.audioKept ? '' : ' (sound could not be kept)'}`);
    el.cancel.onclick = reset; download(r.blob, `${baseName(state.file.name)}-blurred.${r.container}`); setTimeout(() => r.dispose?.(), 60_000);
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return;
    console.error(err); show(el.cancel, false); show(el.result, true); el.app.dataset.phase = 'ready'; el.bar.hidden = true;
    el.cancel.onclick = reset; setStatus(`<span class="err">${explain(err)}</span>`);
  }
};
const reset = () => { state.runId++; state.abort?.abort(); state.job?.cancel(); state.vel?.pause(); state.video?.input?.dispose?.(); state.video = null; state.vel = null; state.kind = null; state.tracks = []; show(el.work, false); show(el.start, true); show(el.error, false); el.app.dataset.phase = 'idle'; };
el.again.onclick = reset;
el.cancel.onclick = reset;
acceptFiles({ zone: el.zone, input: el.file, accept: [VIDEO_PAGE ? 'video/*' : 'image/*'], onFile: start });
if (VIDEO_PAGE) preflight('video').then((r) => applyPreflight(r, { zone: el.zone, input: el.file, error: el.error, note: document.querySelector('#note') }));   // photos work in every browser

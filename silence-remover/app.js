import { videoToolPage } from '../assets/lib/video-tool-page.js';
import { processFile } from '../assets/lib/audio-engine.js';
import { cutSilence } from '../assets/lib/audio-video.js';
import { planKeep, total, partAfter } from '../assets/lib/silence.js';
import { formatClock } from '../assets/lib/speech-segments.js';
import { Input, BlobSource, ALL_FORMATS } from '../assets/vendor/mediabunny.min.mjs';

const s = videoToolPage({
  page: 'silence', suffix: 'no-silence', working: 'Cutting out the silence…', newLength: true,
  analyse: async (s, { signal, progress }) => {
    progress('Listening for speech…', null);
    const input = new Input({ source: new BlobSource(s.file), formats: ALL_FORMATS });
    try { const a = await input.getPrimaryAudioTrack(); s.data.offset = a ? Math.max(0, await a.getFirstTimestamp()) : 0; } finally { input.dispose?.(); }
    const r = await processFile(s.file, { signal, onProgress: (p) => progress('Listening for speech…', p) }); s.data.vad = r.vad;
  },
  run: (s, opts) => { const keep = plan(s), job = cutSilence(s.file, keep, opts); return { cancel: job.cancel, promise: job.promise.then((r) => ({ ...r, kept: total(keep), cuts: keep.length })) }; },
  ready: (s) => {
    const keep = (s.data.keep = plan(s)), left = total(keep), all = s.video.duration, cut = all - left;
    s.el['stat-orig'].textContent = formatClock(all); s.el['stat-kept'].textContent = formatClock(left); s.el['stat-cut'].textContent = formatClock(cut); draw(s, keep);
    if (!keep.length) return { title: 'No speech found', summary: 'There is no clear talking in this video, so there is nothing to keep.', disabled: true };
    if (cut < 0.1) return { title: 'Nothing to cut', summary: 'There are no pauses this long. Choose a shorter pause below.', disabled: true };
    return { title: `${formatClock(cut)} of silence found`, summary: `Your video goes from ${formatClock(all)} to ${formatClock(left)}.`, hint: 'Press play: the pauses are already skipped, so you hear how it will sound.' };
  },
  done: (s, r) => `${formatClock(s.video.duration)} → ${formatClock(r.kept)}`,
});
const plan = (s) => planKeep(s.data.vad, { minPause: Number(s.el.pause.value), pad: Number(s.el.pad.value), offset: s.data.offset, duration: s.video.duration });
function draw(s, keep) {
  const c = s.el.map, x = c.getContext('2d'), css = getComputedStyle(document.documentElement); c.width = 600; c.height = 28;
  x.fillStyle = css.getPropertyValue('--ln') || '#ccc'; x.fillRect(0, 0, 600, 28); x.fillStyle = css.getPropertyValue('--ac') || '#2fd27a'; for (const k of keep) x.fillRect(600 * k.start / s.video.duration, 0, Math.max(1, 600 * (k.end - k.start) / s.video.duration), 28);
}
for (const id of ['pause', 'pad']) s.el[id].addEventListener('input', () => { s.el[`${id}-val`].textContent = `${Number(s.el[id].value).toFixed(2).replace(/0$/, '')} s`; s.update(); });
/* live preview: jump over the pauses while the original plays */
(function loop() { const v = s.el.vb; if (!v.paused && s.el.app.dataset.phase === 'choose' && s.data.keep?.length) { const p = partAfter(s.data.keep, v.currentTime); if (!p) v.pause(); else if (v.currentTime < p.start - 0.03) v.currentTime = p.start; } requestAnimationFrame(loop); })();

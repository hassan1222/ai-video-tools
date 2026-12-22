import { videoToolPage } from '../assets/lib/video-tool-page.js';
import { processFile } from '../assets/lib/audio-engine.js';
import { replaceSound } from '../assets/lib/audio-video.js';

const s = videoToolPage({
  page: 'vnoise', suffix: 'clean-sound', working: 'Putting the clean sound into the video…',
  analyse: async (s, { signal, progress }) => { progress('Cleaning the sound…', null); s.data.clean = await processFile(s.file, { signal, onProgress: (p) => progress('Cleaning the sound…', p) }); },
  run: (s, opts) => replaceSound(s.file, s.data.clean, { wet: Number(s.el.wet.value) / 100 }, opts),
  ready: () => ({ title: 'Sound cleaned', summary: 'The picture is copied as it is, so it loses no quality.', hint: 'Make the video, then switch between Original and Result to hear the difference.' }),
  done: () => 'Noise removed, picture untouched',
});
s.el.wet.addEventListener('input', () => { s.el['wet-val'].textContent = `${s.el.wet.value}%`; s.update(); });

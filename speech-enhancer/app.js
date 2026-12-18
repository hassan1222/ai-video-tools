import { initAudioPage } from '../assets/lib/audio-page.js';

const on = (id) => document.getElementById(id).checked;
initAudioPage({
  id: 'enhance', suffix: 'enhanced', working: 'Enhancing the voice…', done: 'Voice enhanced',
  options: () => ({ wet: on('opt-noise') ? 1 : 0, gate: false, clarity: on('opt-clarity'), normalize: on('opt-volume') }),
  wire(el, redo) { for (const id of ['opt-noise', 'opt-clarity', 'opt-volume']) document.getElementById(id).addEventListener('change', redo); },
});

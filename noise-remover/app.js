import { initAudioPage } from '../assets/lib/audio-page.js';

const WET = { gentle: 0.6, balanced: 0.85, strong: 1 };
let strength = 'balanced';
initAudioPage({
  id: 'noise', suffix: 'cleaned', working: 'Removing noise…', done: 'Noise removed',
  options: () => ({ wet: WET[strength], gate: strength === 'strong' }),
  wire(el, redo) {
    for (const k of Object.keys(WET)) el[`s-${k}`] = document.getElementById(`s-${k}`);
    for (const k of Object.keys(WET)) el[`s-${k}`].addEventListener('click', () => { strength = k; for (const j of Object.keys(WET)) el[`s-${j}`].setAttribute('aria-pressed', String(j === k)); redo(); });
  },
});

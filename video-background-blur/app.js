import { personVideoPage } from '../assets/lib/person-video-page.js';

personVideoPage({
  page: 'vblurbg', suffix: 'background-blur', working: 'Blurring the background…', initial: { mode: 'blur', strength: 5 },
  ready: () => ({ title: 'Set the blur', summary: 'People stay sharp. Everything behind them is blurred.' }),
  done: () => 'Background blurred',
  wire: (s) => s.el.strength.addEventListener('input', () => { s.bg = { mode: 'blur', strength: Number(s.el.strength.value) }; s.update(); }),
});

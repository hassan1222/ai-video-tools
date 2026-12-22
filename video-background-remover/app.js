import { personVideoPage } from '../assets/lib/person-video-page.js';

const NAMES = { color: 'New colour behind the person', image: 'New picture behind the person', none: 'Transparent background' };
let picture = null;
personVideoPage({
  page: 'vbg', suffix: 'no-background', working: 'Removing the background…', initial: { mode: 'color', color: '#00b140' },
  ready: (s) => ({ title: 'Choose a background', summary: 'The AI keeps people and removes the rest.', disabled: s.bg.mode === 'image' && !s.bg.image }),
  done: (s, r) => NAMES[r.background],
  wire: (s) => {
    const mode = (m) => { s.bg = m === 'image' ? { mode: 'image', image: picture } : m === 'none' ? { mode: 'none' } : { mode: 'color', color: s.el.color.value }; s.el['row-color'].hidden = m !== 'color'; s.el['row-image'].hidden = m !== 'image'; s.el['row-none'].hidden = m !== 'none'; s.el.view.classList.toggle('checker', m === 'none'); s.el.va.classList.toggle('checker', m === 'none'); };
    s.chips('mode', mode);
    s.el.swatches.addEventListener('click', (e) => { const b = e.target.closest('[data-color]'); if (b) { s.el.color.value = b.dataset.color; mode('color'); s.update(); } });
    s.el.color.addEventListener('input', () => { mode('color'); s.update(); });
    s.el.pick.onclick = () => s.el.bgfile.click();
    s.el.bgfile.addEventListener('change', async () => {
      const f = s.el.bgfile.files[0]; s.el.bgfile.value = ''; if (!f) return;
      try { picture = await createImageBitmap(f); s.el.picname.textContent = f.name; } catch { s.el.picname.textContent = "That picture couldn't be opened. Try a JPG, PNG or WebP."; return; }
      mode('image'); s.update();
    });
  },
});

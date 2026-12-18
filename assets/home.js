import { renderChrome } from './lib/ui.js';

renderChrome('home', './');

// Category filter. #video, #image and #audio in the address open the list already filtered.
const chips = [...document.querySelectorAll('.fchip')], rows = [...document.querySelectorAll('#tools > li')], count = document.getElementById('count');
function apply(f) {
  chips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.f === f)));
  let ready = 0;
  rows.forEach((r) => { const show = f === 'all' || r.dataset.cat === f; r.hidden = !show; if (show && r.querySelector('a')) ready++; });
  count.textContent = `${rows.filter((r) => !r.hidden).length} tools · ${ready} ready`;
}
const fromHash = () => { const h = location.hash.slice(1); return ['video', 'image', 'audio'].includes(h) ? h : 'all'; };
chips.forEach((c) => c.addEventListener('click', () => { apply(c.dataset.f); history.replaceState(null, '', c.dataset.f === 'all' ? location.pathname : `#${c.dataset.f}`); }));
addEventListener('hashchange', () => apply(fromHash()));
apply(fromHash());

// Shared UI helpers: page chrome (header, Tools menu, search, footer), file intake (click, drag anywhere, paste), downloads.
import { SITE_NAME, TOOLS, CATEGORIES, CAT_LABEL, icon } from './tools.js';
export { SITE_NAME };

const LOGO_DARK = '<svg class="lg lg-dark" width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="21" height="21" rx="6" stroke="#f4f4f1" stroke-width="1.6"/><g transform="translate(1.1 0)" stroke-linecap="square"><path d="M5.6 17.5 9.1 7.5l3.5 10M6.9 14h4.4" stroke="#f4f4f1" stroke-width="2.1"/><path d="M16 7.5v10" stroke="#2fd27a" stroke-width="2.7"/></g></svg>';
const LOGO_LIGHT = '<svg class="lg lg-light" width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="0.5" y="0.5" width="23" height="23" rx="6" fill="#0b0b0b" stroke="#2f2f2f"/><g transform="translate(1.1 0)"><path d="M5.6 17.5 9.1 7.5l3.5 10M6.9 14h4.4" stroke="#f4f4f1" stroke-width="1.9" stroke-linecap="square"/><path d="M16 7.5v10" stroke="#2fd27a" stroke-width="2.4" stroke-linecap="square"/></g></svg>';
const svg = (d, w = 16, sw = 1.7) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  chevron: svg('<path d="M6 9l6 6 6-6"/>', 12, 2),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>', 15, 1.8),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', 17, 1.6),
  moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>', 17, 1.6),
  arrow: svg('<path d="M5 12h14M13 6l6 6-6 6"/>', 14, 2),
  up: svg('<path d="M12 19V5M6 11l6-6 6 6"/>', 14, 2),
};
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const WORDMARK = 'All Free <mark>AI</mark> Tools';

/** The header, breadcrumb and footer as HTML strings. The site build writes them into every page, so they are there before any script runs. */
export function chromeParts(active, base = '../') {
  const href = (t) => `${base}${t.href}`;
  const tool = (t) => t.ready
    ? `<a class="mi" href="${href(t)}" ${active === t.id ? 'aria-current="page"' : ''}><span class="mi-ic">${icon(t.icon, 18)}</span><span class="mi-tx"><b>${esc(t.long)}</b><small>${esc(t.desc)}</small></span></a>`
    : `<span class="mi soon" aria-disabled="true"><span class="mi-ic">${icon(t.icon, 18)}</span><span class="mi-tx"><b>${esc(t.long)}</b><small>Coming soon</small></span></span>`;
  const col = ([id, label]) => `<div class="mcol"><div class="mo">${label}</div>${TOOLS.filter((t) => t.cat === id).map(tool).join('')}</div>`;
  const catLink = ([id, label]) => `<a href="${base}index.html#${id}">${label}</a>`;
  const top = `
    <a class="skip" href="#app">Skip to content</a>
    <header class="site"><div class="hin">
      <a class="brand" href="${base}index.html" aria-label="${SITE_NAME} home">${LOGO_DARK}${LOGO_LIGHT}<span class="wm">${WORDMARK}</span></a>
      <nav class="main" aria-label="Main">
        <div class="menu-wrap">
          <button class="navbtn" id="tools-btn" type="button" aria-expanded="false" aria-controls="tools-menu">Tools ${ICONS.chevron}</button>
          <div class="mega" id="tools-menu" hidden>
            <div class="mgrid">${CATEGORIES.map(col).join('')}</div>
            <div class="mfoot"><span><i class="dot"></i>Everything runs on your device. Nothing is uploaded.</span><a href="${base}index.html">View all tools ${ICONS.arrow}</a></div>
          </div>
        </div>
        <span class="cats">${CATEGORIES.map(catLink).join('')}</span>
      </nav>
      <span class="grow"></span>
      <button class="searchbtn" id="search-btn" type="button"  aria-haspopup="dialog">${ICONS.search}<span class="lbl">Search tools</span><kbd aria-hidden="true">⌘K</kbd></button>
      <button class="themebtn" id="theme-btn" type="button" aria-label="Switch theme"><span class="i-sun">${ICONS.sun}</span><span class="i-moon">${ICONS.moon}</span></button>
    </div></header>
    <dialog class="search" id="search-dlg" aria-label="Search tools">
      <form method="dialog" class="sform">${ICONS.search}<input id="search-in" type="search" placeholder="Search tools" aria-label="Search tools" autocomplete="off"><button class="closex" value="x" aria-label="Close">Esc</button></form>
      <ul id="search-list" class="slist"></ul>
    </dialog>`;

  const tl = TOOLS.find((t) => t.id === active);
  let crumbs = '';
  if (tl) {
    const cat = CATEGORIES.find((c) => c[0] === tl.cat);
    crumbs = `<nav class="crumbs" aria-label="Breadcrumb"><div class="wrap"><a href="${base}index.html">Home</a><span aria-hidden="true">/</span><a href="${base}index.html#${cat[0]}">${cat[1]}</a><span aria-hidden="true">/</span><span aria-current="page">${esc(tl.name)}</span></div></nav>`;
  }

  const fcol = ([id, label]) => `<div><div class="mo">${label}</div>${TOOLS.filter((t) => t.cat === id).map((t) => t.ready ? `<a href="${href(t)}">${esc(t.name)}</a>` : `<span class="soon">${esc(t.name)}</span>`).join('')}</div>`;
  const foot = `
    <footer class="site">
      <div class="fin">
        <div class="fgrid">
          <div class="fabout"><div class="fbig">Your files stay <mark>yours</mark>.</div><p>Free AI tools for video, image and audio. They run in your browser, so nothing is uploaded.</p></div>
          ${CATEGORIES.map(fcol).join('')}
          <div><div class="mo">About</div><a href="${base}privacy/">Privacy</a><a href="${base}credits/">Credits</a><a href="${base}diagnostics/">Compatibility check</a></div>
        </div>
        <ul class="pills"><li class="mo">No uploads</li><li class="mo">No sign-up</li><li class="mo">Free</li><li class="mo">Works offline once loaded</li></ul>
        <div class="fbar"><span>© ${new Date().getFullYear()} ${SITE_NAME}</span><span class="fl"><a href="${base}privacy/">Privacy</a><a href="#top" id="to-top">Back to top ${ICONS.up}</a></span></div>
      </div>
      <div class="bigmark" aria-hidden="true"></div>
    </footer>`;
  return { top, crumbs, foot };
}

/** Makes the header work: theme button, Tools menu, search, back to top. Draws the chrome first only if the page did not come with it. */
export function renderChrome(active, base = document.body.dataset.base || '../') {
  const b = document.body;
  if (b.dataset.wired) return;
  b.dataset.wired = '1';
  if (!document.querySelector('header.site')) {
    const p = chromeParts(active, base);
    b.insertAdjacentHTML('afterbegin', p.top);
    if (p.crumbs) document.querySelector('header.site').insertAdjacentHTML('afterend', p.crumbs);
    b.insertAdjacentHTML('beforeend', p.foot);
  }
  initTheme(); initMenu(); initSearch(base);
  document.getElementById('to-top')?.addEventListener('click', (e) => { e.preventDefault(); window.scrollTo({ top: 0 }); });
}

/* ---- theme: follows the system until the visitor picks one (kept in this browser only) ---- */
function effectiveTheme() { return document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); }
function initTheme() {
  const b = document.getElementById('theme-btn');
  const label = () => b.setAttribute('aria-label', effectiveTheme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  label();
  b.addEventListener('click', () => {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* private mode: the choice just lasts for this visit */ }
    label();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', label);
}

/* ---- Tools menu: opens on click (and on hover for mouse users), closes on Esc / outside click ---- */
function initMenu() {
  const btn = document.getElementById('tools-btn'), menu = document.getElementById('tools-menu'), wrap = btn.parentElement;
  let timer, byHover = false;
  const set = (on) => { clearTimeout(timer); menu.hidden = !on; btn.setAttribute('aria-expanded', String(on)); };
  btn.addEventListener('click', () => { const open = menu.hidden || byHover; byHover = false; set(open); });
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    wrap.addEventListener('mouseenter', () => { clearTimeout(timer); if (menu.hidden) byHover = true; set(true); });
    wrap.addEventListener('mouseleave', () => { timer = setTimeout(() => { byHover = false; set(false); }, 160); });
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { set(false); btn.focus(); } });
  document.addEventListener('click', (e) => { if (!menu.hidden && !wrap.contains(e.target)) set(false); });
  wrap.addEventListener('focusout', (e) => { if (!wrap.contains(e.relatedTarget)) set(false); });
}

/* ---- search: a small dialog that filters the tool list ---- */
function initSearch(base) {
  const dlg = document.getElementById('search-dlg'), input = document.getElementById('search-in'), list = document.getElementById('search-list');
  const paint = () => {
    const q = input.value.trim().toLowerCase();
    const hits = TOOLS.filter((t) => !q || `${t.name} ${t.long} ${t.desc} ${CAT_LABEL[t.cat]}`.toLowerCase().includes(q));
    list.innerHTML = hits.length ? hits.map((t) => t.ready
      ? `<li><a href="${base}${t.href}"><span class="mi-ic">${icon(t.icon, 18)}</span><span class="mi-tx"><b>${esc(t.long)}</b><small>${esc(t.desc)}</small></span></a></li>`
      : `<li class="soon"><span class="mi-ic">${icon(t.icon, 18)}</span><span class="mi-tx"><b>${esc(t.long)}</b><small>Coming soon</small></span></li>`).join('')
      : '<li class="none">No tool matches that yet.</li>';
  };
  const open = () => { if (typeof dlg.showModal !== 'function') { location.href = `${base}index.html`; return; } input.value = ''; paint(); dlg.showModal(); input.focus(); };
  document.getElementById('search-btn').addEventListener('click', open);
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); dlg.open ? dlg.close() : open(); } });
  input.addEventListener('input', paint);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const a = list.querySelector('a'); if (a) { e.preventDefault(); location.href = a.href; } } });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}

export const $ = (sel, root = document) => root.querySelector(sel);

/** Accept a file from: the drop zone click, dropping anywhere on the page, or Ctrl+V. */
export function acceptFiles({ zone, input, accept, onFile }) {
  const ok = (f) => !accept || accept.some((a) => (a.endsWith('/*') ? f.type.startsWith(a.slice(0, -1)) : f.type === a) || f.name.toLowerCase().match(/\.(mp4|m4v|mov|webm|mkv|avi|mp3|wav|m4a|ogg|flac|aac|jpe?g|png|webp|gif|bmp|avif)$/));
  const take = (f) => { if (f) onFile(f, ok(f)); };
  input.addEventListener('change', () => { take(input.files[0]); input.value = ''; });
  let depth = 0;
  const over = (on) => document.body.classList.toggle('dragging', on);
  window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; over(true); });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) over(false); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => { e.preventDefault(); depth = 0; over(false); take(e.dataTransfer?.files?.[0]); });
  window.addEventListener('paste', (e) => take(e.clipboardData?.files?.[0]));
  zone?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const baseName = (name) => name.replace(/\.[^.]+$/, '') || 'video';

export function show(el, on = true) { el.hidden = !on; }

export function setProgress(bar, fraction) {
  bar.style.setProperty('--p', `${Math.round(Math.max(0, Math.min(1, fraction)) * 1000) / 10}%`);
  bar.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
}

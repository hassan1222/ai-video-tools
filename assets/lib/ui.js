// Shared UI helpers: page chrome, file intake (click, drag anywhere, paste), downloads.
export const SITE_NAME = 'AI Video Tools'; // change here to rename the whole site

export function renderChrome(active, base = '../') {
  const link = (id, href, label) => `<a href="${base}${href}" ${active === id ? 'aria-current="page"' : ''}>${label}</a>`;
  document.body.insertAdjacentHTML('afterbegin', `
    <header class="site"><div class="wrap">
      <a class="logo" href="${base}index.html">${SITE_NAME}</a>
      <nav>${link('captions', 'captions/', '<span class="long">Auto Captions</span><span class="short">Captions</span>')}${link('subtitles', 'subtitles/', '<span class="long">Burn-in Subtitles</span><span class="short">Subtitles</span>')}${link('upscaler', 'upscaler/', '<span class="long">Video Upscaler</span><span class="short">Upscaler</span>')}${link('remover', 'remover/', '<span class="long">Background Remover</span><span class="short">Remover</span>')}</nav>
    </div></header>`);
  document.body.insertAdjacentHTML('beforeend', `<footer class="site"><div class="wrap">🔒 Runs on your device. Your files are never uploaded.</div></footer>`);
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

import { defineConfig } from 'astro/config';

// Plain pages with no framework scripts: the tools are the existing browser code in assets/ and */app.js (copied into dist by scripts/copy-static.mjs).
export default defineConfig({
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'never' },
  compressHTML: true,
  devToolbar: { enabled: false },
});

// Copies the browser code that is served as-is (not processed by Astro) into dist/.
import { cpSync, mkdirSync } from 'node:fs';
const copy = (from, to = from) => { mkdirSync(`dist/${to.split('/').slice(0, -1).join('/')}`, { recursive: true }); cpSync(from, `dist/${to}`, { recursive: true }); };
for (const p of ['assets', 'captions/app.js', 'upscaler/app.js', 'remover/app.js', 'face-blur/app.js', 'audio-to-text/app.js', 'noise-remover/app.js', 'speech-extractor/app.js', 'speech-enhancer/app.js', 'diagnostics/app.js', 'subtitles']) copy(p);
console.log('copied static files into dist/');

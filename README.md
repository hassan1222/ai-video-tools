# All Free AI Tools

Free tools that run **entirely in the browser** (no server, no upload):

| Tool | Path | What it does |
|---|---|---|
| Captions & Subtitles | `/captions/` | Drop a video/audio file → Whisper writes the captions → edit → either burn them into the video (size, position, look, animation, live preview) or download SRT / VTT / TXT. `/subtitles/` redirects here. |
| Video Upscaler | `/upscaler/` | Drop a video → best scale picked automatically → GPU upscale to real 4K (3840×2160 where the source allows), sharpened for visible detail, audio kept → before/after video slider → download |
| AI FPS Booster | `/fps-booster/` | Drop a video → pick 60, 90 or 120 fps → AI (RIFE) draws the in-between frames, audio kept → before/after slider with slow motion → download |
| Video Background Remover | `/video-background-remover/` | Drop a video → AI (PP-MattingV2) cuts people out → colour, picture or transparent (WebM) → download |
| Video Background Blur | `/video-background-blur/` | Same cut-out, everything behind the people is blurred |
| Auto Reframe | `/auto-reframe/` | Wide video → 9:16, 4:5, 1:1 or 16:9; the frame follows the person, and the box can be dragged, cuts are respected |
| Subtitle Translator | `/subtitle-translator/` | SRT/VTT or a talking video → captions in 18 languages (OPUS-MT) → SRT, VTT, TXT or on the video |
| Video Noise Remover | `/video-noise-remover/` | RNNoise cleans the sound; the picture is copied, not re-encoded |
| Silence Remover | `/silence-remover/` | Finds talking, cuts the pauses out of picture and sound |
| Video License Plate Blur | `/video-license-plate-blur/` | Finds and follows number plates → choose which to hide → download |
| Video Face Blur | `/video-face-blur/` | Drop a video → every person is found, followed and listed once → choose who to blur → download with sound |
| Photo Face Blur | `/face-blur/` | The same for photos (one program, `face-blur/app.js`, serves both pages) |
| Background Remover | `/remover/` | Drop a photo → the background is removed automatically → click to bring objects back (or remove them), or use the Paint back / Erase brush for text and fine detail → download PNG |

It is a static site: host the folder on GitHub Pages, Cloudflare Pages or anything else. Change the site name in
`assets/lib/tools.js` (`SITE_NAME`).

## Build

The pages are built with Astro (`npm run build` writes the site to `dist/`). Header, footer, page tags, FAQ, sitemap and robots.txt are written into the HTML at build time, so they are there before any script runs. The tools themselves are the plain browser code in `assets/` and `*/app.js`, copied unchanged. Set `SITE_URL` when building to change the public address used in canonical links and the sitemap (default in `src/site.mjs`). Tests serve `dist/`, so run `npm run build` first.

## Run it on your own computer

No install and no build step. The site is plain files, but browsers will not run its scripts from a double-clicked
file, so serve the folder with any static web server. For example, with Python installed:

```bash
python -m http.server 8080
```

Then open http://localhost:8080 . The first use of captions and the background remover downloads an AI model
(about 40 MB and 80 MB) from the internet and caches it, so an internet connection is needed the first time.

## How it works

- **Captions**: audio is streamed out of the file (mediabunny) as 16 kHz mono, cut into ≤30 s windows at the quietest
  moment, trimmed to the actual speech (so timestamps are accurate and silence never produces invented text), and
  transcribed in a Web Worker with Whisper (transformers.js). WebGPU + `whisper-base` when a GPU is available,
  otherwise quantised `whisper-tiny` on the CPU (WASM). Models download once from Hugging Face and are cached.
- **Upscaler**: demux/decode/encode with WebCodecs (mediabunny); each frame is resampled on the GPU (WebGL2,
  Lanczos‑3 + halo‑limited sharpening). Output is H.264 MP4 when the browser can encode it, otherwise VP9/WebM.
  Audio is passed through untouched.
- **FPS booster**: RIFE 4.25 lite (MIT, 11 MB, `assets/models/rife-motion.onnx`) looks at a small copy of each pair of frames and returns
  the motion between them, not a picture. WebGL then moves the full-size frames along that motion, so the output stays sharp and the AI
  step costs the same for 720p and 4K. WebGPU when it passes a self-test, otherwise several CPU workers. Scene cuts are detected (motion
  that explains nothing) and held instead of morphed. `scripts/models/make-rife-motion.py` rebuilds the model file.

- **Background remover**: the first cut-out is a vote of three models (`assets/lib/cutout.js`): ISNet finds the subject, PP-MattingV2
  finds people exactly, MediaPipe Selfie tells people from things. When the photo is not about people, ISNet decides alone. SlimSAM
  (Segment Anything, Apache-2.0, ~14 MB quantised) is loaded when "Fix the edges" is opened: a click adds a whole object or takes
  one out. It is also the backup when the first cut-out finds nothing. SAM's rough 256×256
  mask is smoothed (logits are interpolated, not the hard mask), snapped to the photo's real edges with a guided
  filter, and edge pixels are recoloured from the object's interior so there is no background-coloured fringe. The PNG is
  exported at the photo's original resolution (very large photos clean colours at working resolution to bound memory).
  RMBG (the usual one-click remover) was deliberately not used: its licence is non-commercial.

## Tests

```bash
npm install
npx playwright install chromium   # once; needs ffmpeg + curl on PATH for fixtures
npm test                          # unit (node:test) + end-to-end (real Chromium, real models)
E2E_WEBGPU=1 npm run test:e2e     # also exercise the WebGPU Whisper path (software-emulated if no GPU)
npm run serve                     # http://127.0.0.1:8080
```

Fixtures are generated with ffmpeg (plus one public-domain 11 s speech clip downloaded from Hugging Face).

## Known limitations (measured, not guessed)

- **The upscaler is not a neural network.** It is a high-quality GPU resampler. Per-frame AI upscaling
  (Real-ESRGAN etc.) takes seconds per frame in a browser, so it is not practical for video here.
- **Output colour tagging**: Chrome encodes canvas frames as *full-range, sRGB-transfer-tagged* BT.709. Decoded in
  Chrome the result matches the source (≈38 dB PSNR, <1.2 levels colour bias). ffmpeg's view of the same file is
  ≈31.6 dB for a typical H.264 source, and saturated blues can read up to ~13/255 darker. Other players
  (QuickTime, VLC, phones) are untested.
- Sources whose container does not carry colour tags (e.g. ffmpeg-made WebM) may be decoded by Chrome with a
  different matrix than other tools use; the output then inherits what Chrome saw.
- Output is built in memory (`BufferTarget`): very large 4K outputs can exhaust RAM.
- Rotation-metadata videos (phone portrait clips) are not covered by a test.
- Whisper language auto-detection is per window; for mixed-language files pick the language explicitly.
- **Background remover**: preparing a photo took ~10 s on this 4-core CPU sandbox (WASM only; WebGPU is not used yet), and
  each click ~0.4 s. Edges are good but not perfect on hair, fur and glass. SAM's first pick is its most confident
  guess, so a part of an object (e.g. a dark fluffy tail) can be left out: use **+ Larger**. There is no "remove this part"
  (negative point) tool yet. Accuracy on flat shapes is ~100% IoU; on the natural two-cat photo it was checked visually
  and with point assertions, not against a hand-made ground-truth mask.
- Speed numbers were measured on a CPU-only sandbox (software WebGL, software H.264). Real GPUs should be much faster
  but that has not been measured.

## Notes on the latest changes
- **Missed subtitles**: each 30 s window of speech that fails or comes back short is retried (a crashed worker is replaced), and stretches of audible speech with no subtitle are re-transcribed in small windows (`assets/lib/transcriber.js`, tests in `tests/unit/transcriber-recovery.test.js`). Verified on the reported 60 s video here: 19 cues, longest empty stretch 1.5 s. The original gap could not be reproduced without that user's GPU, so the fix is covered by simulated failures, not by their hardware.
- **Whole-line highlight**: Animation → *Whole line* highlights the full caption at once (with a short pop-in), as an alternative to the word-by-word highlight.
- **Upscaler**: the automatic plan now aims at 4K (the test-suite uses an `hd` plan to keep clips small), the sharpening is stronger and scales with the zoom factor. Before/after in *Fit* view looks alike by nature; the *Detail* view (default) magnifies the same crop.
- **Remover**: an automatic first pass picks the main subject(s) (`assets/lib/auto-subject.js`); then you can add things back by clicking or painting. A colour-based edge refinement for text was tried and removed because it made small objects worse in the ground-truth benchmark. Text is therefore completed with the brush.

# Testing guide

Everything is run with plain Node (no test framework to install beyond Playwright). Suites run **one at a time** so that timing and
memory numbers do not disturb each other.

```bash
npm install && npx playwright install chromium     # once. Also needs ffmpeg and (for the data download) curl + python3 with pyarrow
npm run qa:setup                                    # downloads the open test data (photos, 73 LibriSpeech clips with transcripts)
npm run test:unit                                   # seconds: pure logic + property-based tests
npm run test:mocked                                 # ~1 min: whole UI with a mocked AI library (no model downloads)
npm run qa                                          # every suite, one after another; records results to tests/bench/results/
node tests/qa/report.mjs                            # builds docs/QA-REPORT.generated.md from the recorded results
```

## Where each area of the QA plan is tested

| Plan area | Suite | What it checks |
|---|---|---|
| Functional correctness | `tests/unit`, `tests/e2e/*` | 115+ unit tests, real-browser end-to-end tests with real models |
| Property-based testing | `tests/unit/properties.test.js` | hundreds of random inputs per rule (caption times, upscale limits, selection masks, WAV parsing…) |
| Captions accuracy | `tests/bench/wer.mjs`, `tests/qa/captions-qa.test.mjs` | WER on real speech; 12 audio/video formats; noise, music, clipping, quiet, fast, overlapping voices; silence/noise-only; very short audio; pauses; speech through a 30 s chunk boundary; audio that starts late |
| Upscaler quality | `tests/bench/upscale-quality.mjs`, `upscale-codec.mjs` | PSNR + SSIM vs ground-truth photos, sharpness sweep, encode loss |
| Upscaler matrix | `tests/qa/upscaler-qa.test.mjs` | 240p–4K, 24–60 fps, variable frame rate, rotation metadata, multiple/no audio tracks, odd shapes, colour tags, A/V sync (flash + beep), cancel, tab switching, 8-run leak check |
| Remover accuracy | `tests/bench/remover-quality.mjs` | IoU + boundary F-score on 7 scenes with exact masks (soft edge, hair strands, low contrast, small objects, glass, two people, busy background) and time per stage |
| Remover edge cases | `tests/qa/remover-qa.test.mjs` | EXIF rotation, PNG transparency, SVG, 1×1…108 MP, viewport/DPR click mapping, 80-step random-operation fuzz |
| Reliability | `tests/qa/mocked.test.mjs` | download failure + retry, inference crash, loops, cancellation, model switching, 25-file stability |
| Privacy | `tests/qa/privacy-security.test.mjs`, `supply-chain.test.mjs`, `csp.test.mjs` | every network request recorded, no uploads, storage audit, CSP blocks exfiltration (page and worker) |
| Security | same | XSS via file names and error messages, malformed/truncated/hostile files, `npm audit`, licences, pinned URLs |
| Accessibility | `tests/qa/a11y.test.mjs` | axe-core WCAG 2.2 AA in light + dark, keyboard operation, reflow at 320 px, touch targets, reduced motion |
| Visual regression | `tests/qa/visual.test.mjs` | screenshots at phone/tablet/desktop × light/dark vs baselines |
| Performance | `tests/bench/*` + `lighthouse.mjs` | Lighthouse scores, load timings, per-stage timings, peak memory |
| Compatibility | `diagnostics/` page + `assets/lib/device-capabilities.js` | see below |

## Burn-in subtitles
`tests/unit/subtitle-*.test.js` (parser, layout, properties), `tests/qa/subtitles-qa.test.mjs` (frame-accurate timing, untouched frames ~70 dB PSNR, positions/sizes/looks, 12 video kinds, cue edge cases, scripts, flow) and `tests/qa/subtitles-robust.test.mjs` (real AI path, silent video, 9 corruption kinds, bad subtitle files, storage cleanup, speed matrix). Run with `node tests/qa/run-all.mjs subtitles-qa subtitles-robust`.

Animated captions: `tests/unit/subtitle-anim.test.js` (word timing properties, animation states, drawing) and `tests/qa/subtitles-anim.test.mjs` (the look of each animation frame by frame, captions present on every cue and absent in gaps across the WHOLE video for small 320x240, medium 720p and the 900 MB 10-minute 1080p file, all looks x positions, live preview while playing, AI transcription of a 3 minute video, damaged videos with every animation).

## What this sandbox could NOT test

* **Other browsers.** Only Chromium is available here (Firefox/WebKit downloads are blocked). Safari, iPhone, Firefox and Android were **not tested**.
  Open `/diagnostics/` on each device and browser you care about, press **Copy report**, and keep the results: it runs real
  WebGL 2 / WebCodecs / worker / cache tests and states per tool whether it will work.
* **Real GPUs.** The test machine renders with software WebGL (SwiftShader) and has no WebGPU adapter, so all speeds are CPU-only. The WebGPU captions
  path was verified for correctness (software-emulated) but not for speed.
* **Low-end hardware.** 4 GB RAM / dual-core devices were not available. Memory numbers (peak browser memory per tool) are in the report so
  you can judge what a given device needs.
* **Other players for colour.** Output colour was checked in Chrome and ffmpeg only (VLC, QuickTime, Windows Media Player and phone players were not available).
* **Accents and other languages.** The speech benchmark is English (LibriSpeech, mostly American accents). Urdu/Indian/Pakistani English accuracy was not measured.
* **VMAF.** ffmpeg here has no libvmaf; PSNR and SSIM were used.
* **Real hair/fur ground truth.** The remover benchmark uses drawn objects with exact masks. Real photos with hand-made mattes were not available.
* **30–120 minute media.** Long-file behaviour is extrapolated from measured memory and speed, not run end to end.

Large-file and corrupted-file measurements: see [PERFORMANCE.md](PERFORMANCE.md).

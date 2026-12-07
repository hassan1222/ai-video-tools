# Performance and large files (measured)

Test machine: 4-core Xeon, 15.7 GB RAM, **no GPU** (software WebGL, no WebGPU), Chromium. Numbers on a real laptop/desktop GPU
will be better for the upscaler; captions speed depends on CPU cores. Re-run with `node tests/bench/captions-scale.mjs <file> [workers]`
and `node tests/bench/upscale-scale.mjs <file>`; raw results are in `tests/bench/results/scale-*.json`.

## Captions (English model, CPU)
| Input | Size | Audio | 1 worker | **Default (2 workers)** | Peak memory |
|---|---|---|---|---|---|
| audio | 5.5 MB | 10 min | 164 s | **90 s** (3 workers: 67 s) | 2.4 GB → 3.8 GB (5.5 GB with 3) |
| audio | 33 MB | 60 min | ~16 min (est.) | **8.4 min** | 4.1 GB |
| audio (mp3) | 22 MB | 30 min | - | **4.4 min** | 3.9 GB |
| video 1080p | **907 MB** | 10 min | - | **89 s** (audio read in 3.4 s) | 3.9 GB |
| video 720p | **918 MB** | 30 min | - | **4.4 min** | 4.3 GB |

* Long audio is split across workers (single-threaded WASM, because GitHub Pages cannot send the headers multi-threading needs). Results are identical to the single-worker run (same word count).
* Each extra worker costs about 1.5 GB, so the default is 2 workers (3 only with 8+ cores and 8 GB+), 1 on phones/small machines.
* File size does not matter (the file is streamed); only the length of the audio does.

## Upscaler (software WebGL here; 95-99 % of the time is the GPU step, so a real GPU is far faster)
| Source → output | Before (single-pass shader) | After (two-pass shader) |
|---|---|---|
| 640x360 → 1080p, 20 s | 133 s | **52 s** |
| 1280x720 → 1440p, 10 s | 119 s | **51 s** |
| 1920x1080 → 4K, 5 s | 132 s | **58 s** |

* The Lanczos filter is separable: rows and columns are resampled in two passes (12 taps instead of 36, weights computed once per pixel). The picture is the same (57-66 dB PSNR vs the single-pass result), 2.7-3.6x faster per frame. Falls back to the single-pass shader where float render targets are missing.
* The finished video is written to the browser's private file storage (OPFS) instead of being held in memory twice, and deleted when the result is dismissed, cancelled or fails. Falls back to memory where OPFS writing is unavailable.

## Background remover
Photo size barely matters: 12 MP 11.2 s, 24 MP 11.2 s, 50 MP 11.2 s, 100 MP 10.3 s (peak 2.6-3.0 GB). About 8 s of that is the AI image encoder on one CPU thread; each click afterwards takes ~170 ms.

## Burn-in subtitles (software WebGL not involved; 2D canvas + WebCodecs, 4-core CPU sandbox, no GPU)
Measured with a 30 fps video and one caption per second (tests/qa/subtitles-robust.test.mjs):

| Video | Length | Time | Speed |
|---|---|---|---|
| 640x360 | 10 s | 0.6 s | ~526 fps |
| 1280x720 | 10 s | 1.4 s | ~219 fps |
| 1920x1080 | 10 s | 2.3 s | ~131 fps |
| 3840x2160 | 3 s | 3.5 s | ~26 fps |

Animated captions (word highlight / pop / fade) cost no measurable extra time. Word timings are shared out across each line by word length (the AI model gives line timings, not exact word timings), so the highlight is smooth and close, not frame-exact per word. Large file: the 10 minute 1080p 12 Mbit video (~900 MB) with 60 cues and word highlight took 152 s (3.9x real time) on this CPU-only sandbox; a 3 minute video was transcribed in 38 s (56 cues, longest gap without subtitles 5 s) and burned in correctly.

Automatic captions for an 11 s speech clip took 8.5 s (WER 0). Corrupted videos end in under 0.4 s with a plain-language message and leave no temporary files.

## Corrupted files
27 cases (truncated, header-only, zero-byte, zero-filled, garbage in the middle, random bytes, wrong extension, flipped header) on all three tools: no hangs, no crashes, a readable message or a finished result each time (`tests/qa/size-robustness.test.mjs`).

## Not measured / ideas
* Real GPUs, WebGPU Whisper, phones. Cross-origin isolation (a service-worker trick) could enable multi-threaded WASM, which would speed up both captions and the remover's encoder, but it changes how the page loads and needs separate testing.

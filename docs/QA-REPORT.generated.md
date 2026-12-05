# QA report

Generated 2026-12-05 from recorded runs in `tests/bench/results/`. Every number below was measured, none typed by hand.

## Test machine

Intel(R) Xeon(R) Processor @ 2.30GHz, 4 cores, 15.7 GB RAM, linux 6.18.44-fc-v1252. Browser: Chrome/158.0.8127.36. WebGL renderer: **ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)** (software), WebGPU adapter: no adapter.

> This machine has **no GPU**: all speed numbers are CPU-only. Real devices with a GPU should be faster, but that was not measured.

## Test suites

| Suite | Passed | Failed | Time |
|---|---|---|---|
| upscaler-qa | 31/36 | **5**: variable frame rate: no frames dropped or duplicated, timestamps preserved; rotation metadata 90°: output is upright and not rotated twice; rotation metadata 180°: output is upright and not rotated twice | 325 s |
| remover-qa | 14/15 | **1**: unusual size 1x1: ends cleanly | 153 s |
| privacy | 28/29 | **1**: XSS [remover]: hostile file names are shown as text, never executed, and the download name is safe | 181 s |
| a11y | 3/18 | **15**: axe [light] home: no serious or critical violations; axe [light] captions-start: no serious or critical violations; axe [light] upscaler-start: no serious or critical violations | 7 s |
| visual | 36/36 | 0 | 12 s |
| captions-qa | 35/38 | **3**: difficult audio: very quiet: -40 dB; audio that starts 3 s after the video starts: captions land on the media timeline (not 3 s early); language selection and translate-to-English paths run without error | 207 s |

## Captions accuracy (real speech: LibriSpeech sample with verified transcripts)

Word error rate = (substitutions + deletions + insertions) / words. CPU, quantised models, 37 clips (~4 min of speech) unless noted.

| Configuration | WER | S | D | I | Clips >20% WER | Speed (x real time) | Peak browser memory |
|---|---|---|---|---|---|---|---|
| tiny-q8 (Xenova/whisper-tiny) | **83.5%** | 117 | 20 | 327 | 24/37 | 0.44 | 1638 MB |
| base-q8 (Xenova/whisper-base) | **15.8%** | 55 | 18 | 15 | 15/37 | 0.68 | 2595 MB |
| tiny.en-q8 (Xenova/whisper-tiny.en) | **11.3%** | 46 | 8 | 9 | 8/37 | 0.36 | 1625 MB |
| base.en-q8 (Xenova/whisper-base.en) | **12.2%** | 50 | 8 | 10 | 9/37 | 0.68 | 2354 MB |
| prod-english (production default (language=english)) | **15.8%** | 55 | 18 | 15 | 15/37 | 0.68 | 2388 MB |
| prod-auto (production default (language=auto)) | **15.8%** | 55 | 18 | 15 | 15/37 | 0.66 | 2383 MB |
| prod-english-fixed (production default (language=english)) | **11.3%** | 46 | 8 | 9 | 8/37 | 0.35 | 1631 MB |

### Captions: formats and difficult audio (same 11 s speech clip unless noted)

| Case | Result | WER | Notes |
|---|---|---|---|
| format-mp3 | done | 0% | MP3 |
| format-m4a | done | 0% | AAC (m4a) |
| format-flac | done | 0% | FLAC |
| format-ogg | done | 0% | Vorbis OGG |
| format-opus | done | 0% | Opus OGG |
| format-wav48st | done | 0% | WAV 48 kHz stereo |
| format-wav44 | done | 0% | WAV 44.1 kHz |
| format-wav8k | done | 9.1% | WAV 8 kHz (phone quality) |
| format-wav24 | done | 0% | WAV 24-bit |
| format-mp4 | done | 0% | MP4 (H.264+AAC) |
| format-mov | done | 0% | MOV (H.264+AAC) |
| format-mkv | done | 0% | MKV (VP9+Opus) |
| hard-noise20 | done | 9.1% | And so my fellow America asked not what your country can do for you, a |
| hard-noise10 | done | 0% | And so my fellow Americans ask not what your country can do for you, a |
| hard-noise5 | done | 0% | And so my fellow Americans ask not what your country can do for you, a |
| hard-hum | done | 0% | And so my fellow Americans ask not what your country can do for you, a |
| hard-music | done | 0% | And so my fellow Americans ask not what your country can do for you, a |
| hard-clipped | done | 9.1% | And so my fellow Americans asked not what your country can do for you, |
| hard-quiet30 | done | 0% | And so my fellow Americans ask not what your country can do for you, a |
| hard-quiet40 | done | 0% | And so my fellow Americans ask not what your country can do for you, a |
| hard-quiet50 | done | 9.1% | And so my fellow America asked not what your country can do for you, a |
| hard-fast15 | done | 0% | And so my fellow Americans ask not what your country can do for you, a |
| hard-fast20 | done | 0% | And so my fellow Americans ask not what your country can do for you, a |
| hard-overlap | done | 9.1% | And so my fellow Americans, and not what your country can do for you,  |
| nospeech-silence30 | done | 0 invented words |  |
| nospeech-trafficNoise | done | 0 invented words |  |
| nospeech-fanNoise | done | 0 invented words |  |
| nospeech-musicOnly | done | 0 invented words |  |
| short-0.05 | done |  |  |
| short-0.2 | done |  |  |
| short-1 | done |  | Mr. Quill. |
| short-2 | done |  | Mr. Quilter is the Apostle. |
| short-3 | done |  | Mr. Quilter is the apostle of the middle class. |
| pause |  |  |  |
| leading-silence |  |  |  |
| continuous-boundary |  | 13.2% |  |
| audio-starts-late | done |  |  |
| language-paths | done |  | And so my fellow Americans ask not what your country can do for you, a |

## Upscaler quality vs ground truth (5 real photos, 2x)

| Method | PSNR (dB) | SSIM |
|---|---|---|
| browser bilinear | 26.98 | 0.8679 |
| browser smooth-high | 27.29 | 0.8765 |
| GPU Lanczos sharp=0 | 28.02 | 0.8955 |
| GPU Lanczos sharp=0.15 | 28.14 | 0.8988 |
| GPU Lanczos sharp=0.3 | 28.19 | 0.9008 |
| GPU Lanczos sharp=0.45 | 28.19 | 0.9019 |
| GPU Lanczos sharp=0.6 | 28.16 | 0.9021 |
| GPU Lanczos sharp=0.8 | 28.09 | 0.9020 |
| GPU Lanczos sharp=1 | 27.99 | 0.9011 |
| END-TO-END default (with H.264) | 27.71 | 0.8736 |

## Upscaler matrix

| Case | Measured |
|---|---|
| resolution-p240 | from=426x240, to=1704x960, scale=4, seconds=3, framesPerSecond=4.1, peakRssMb=793, outMB=0.24, outBitrateKbps=1913 |
| resolution-p360 | from=640x360, to=1920x1080, scale=3, seconds=3.4, framesPerSecond=3.5, peakRssMb=867, outMB=0.31, outBitrateKbps=2482 |
| resolution-p480 | from=854x480, to=2562x1440, scale=3, seconds=5.6, framesPerSecond=2.1, peakRssMb=1031, outMB=0.52, outBitrateKbps=4168 |
| resolution-p720 | from=1280x720, to=2560x1440, scale=2, seconds=3.4, framesPerSecond=1.8, peakRssMb=1014, outMB=0.28, outBitrateKbps=2264 |
| resolution-p1080 | from=1920x1080, to=3840x2160, scale=2, seconds=4, framesPerSecond=0.7, peakRssMb=1314, outMB=0.31, outBitrateKbps=2499 |
| fps-24 | framesIn=48, framesOut=48, seconds=5.2 |
| fps-25 | framesIn=50, framesOut=50, seconds=5.7 |
| fps-30 | framesIn=60, framesOut=60, seconds=6.8 |
| fps-60 | framesIn=120, framesOut=120, seconds=12.2 |
| vfr | framesIn=90, framesOut=90, maxTimestampErrorMs=0 |
| start-offset | videoIn=0, videoOut=0, audioIn=4.976009, audioOut=4.976009 |
| rotation-90 | sourceDisplay=180x320, outputDisplay=720x1280, outputRotationTag=0, psnr=24.4 |
| rotation-180 | sourceDisplay=320x180, outputDisplay=1280x720, outputRotationTag=0, psnr=24.4 |
| rotation-270 | sourceDisplay=180x320, outputDisplay=720x1280, outputRotationTag=0, psnr=24.4 |
| two-audio-tracks | tracksIn=2, tracksOut=2 |
| shape-cinema | phase=done, error=null |
| shape-square | phase=done, error=null |
| shape-tall | phase=done, error=null |
| shape-tiny64 | phase=done, error=null |
| shape-tiny16 | phase=done, error=null |
| color-bt601 | psnr=32.5, bias=[-0.31,0.33,-0.24], outPixFmt=yuvj420p, outRange=pc, outSpace=bt709 |
| color-bt709 | psnr=32.9, bias=[-0.57,0.39,-0.34], outPixFmt=yuvj420p, outRange=pc, outSpace=bt709 |
| color-bt2020 | psnr=32.5, bias=[-0.43,0.54,0.04], outPixFmt=yuvj420p, outRange=pc, outSpace=bt709 |
| stress-highBitrate | seconds=11.6, peakRssMb=1221, outMB=1.22, inMB=1.14 |
| stress-dark | seconds=5.6, peakRssMb=1123, outMB=0.67, inMB=1.37 |
| stress-motion | seconds=7.1, peakRssMb=1114, outMB=1.04, inMB=0.24 |
| av-sync | flashIn=[1,2], flashOut=[1,2], beepIn=[2.00533,3.2], beepOut=[2.00533,3.2], syncErrorMs=[0,0] |
| cancel | framesAtCancel=17, framesFourSecondsLater=17, of=240, glCreated=1, glDisposed=1 |
| leak-8-runs | rssMb=[1257,1262,1272,1288,1297,1301,1304,1302], jsHeapMb=[10,10,10,10,10,10,10,10], outstandingBlobUrls=0, glCreated=8, glDisposed=8 |

## Background remover accuracy (exact ground-truth masks)

| Scene | IoU | Boundary F (2 px) | Precision | Recall | What it is |
|---|---|---|---|---|---|
| soft | 99.0% | 100.0% | 100% | 100% | orange blob with soft feathered edge on a tiger photo |
| hair | 43.1% | 1.8% | 29% | 1% | dark hair mass with 900 thin strands (hard boundary case) on a street photo |
| lowcontrast | 99.4% | 100.0% | 100% | 100% | white object on a near-white background (very low contrast) |
| small | 95.3% | 100.0% | 100% | 100% | five small gold rings/beads (jewellery-sized objects) on a bread photo |
| glass | 1.0% | 0.0% | 0% | 0% | a semi-transparent glass bottle (background shows through) on a football photo |
| two | 91.7% | 90.3% | 100% | 82% | two separate people-like figures on a cats photo (multi-object selection) |
| complex | 98.2% | 96.3% | 99% | 93% | red star on a busy high-frequency background |

Mean IoU **75.4%**.

### Where the time goes (mean ms)

| Stage | ms |
|---|---|
| decode photo | 7.4 |
| resize to working size | 1.9 |
| model load (download+init) | 352.7 |
| resize to 1024 px for the model | 6.5 |
| embed (image encoder inference) | 7185.8 |
| of which worker: preprocess (resize+normalise) | 100.4 |
| of which worker: encoder inference | 7076 |
| segment (worker round trip) | 172.8 |
| of which worker: decoder inference | 172.1 |
| refine (upsample+guided filter) | 32.1 |
| export: PNG encode | 4.8 |
| export: total | 35.1 |

## Remover edge cases

| Case | Measured |
|---|---|
| exif-orientation-6 | exportSize=480x640, alphaAtLeftCat=255 |
| existing-alpha | alphaInTransparentRegion=0, alphaInsideSprite=0 |
| size-2x2 | phase=ready, error=null, seconds=9.8 |
| size-8x8 | phase=ready, error=null, seconds=9.8 |
| size-panorama 4000x100 | phase=ready, error=null, seconds=10.3 |
| size-tall 100x4000 | phase=ready, error=null, seconds=10.4 |
| huge-8K (33 MP) | phase=ready, error=null, openSeconds=10.9, peakRssMb=2531, export={"size":"7680x4320","exportSeconds":2.7,"peakRssMb":2895,"alphaAtObject":255} |
| huge-108 MP | phase=error, error=This photo is very large (12000×9000, about 108 megapixels). The most this tool can open is about 100 megapixels. Please use a smaller version of the photo., ope |
| fuzz-80-ops | operations=80, exportsChecked=6, consoleErrors=0 |
| size-1x1 | phase=ready, error=null, seconds=11.4 |

## Privacy and security

| Check | Measured |
|---|---|
| network-captions | requests=21, hosts={"127.0.0.1":2,"cdn.jsdelivr.net":3,"huggingface.co":14,"us.aws.cdn.hf.co":2}, methods=["GET"], bodySendingCalls=0, unexpectedHosts=[], leaksOfFilename=0 |
| network-upscaler | requests=0, hosts={}, methods=[], bodySendingCalls=0, unexpectedHosts=[], leaksOfFilename=0 |
| network-remover | requests=12, hosts={"127.0.0.1":1,"cdn.jsdelivr.net":3,"huggingface.co":6,"us.aws.cdn.hf.co":2}, methods=["GET"], bodySendingCalls=0, unexpectedHosts=[], leaksOfFilename=0 |
| storage-audit | localStorage=[], sessionStorage=[], caches={"transformers-cache":11}, idb=[], opfs=[], serviceWorkers=0, markerInStorage=false, usageMB=89 |
| xss-captions | suggestedFilename=a_txt.4pm.srt |
| xss-upscaler | suggestedFilename=a_txt.4pm-720p.mp4 |
| malformed-captions-zero_bytes | phase=error, message=This file couldn't be read. Is it a video or audio file? Try MP4, MOV, WebM, MP3 or WAV., crashed=false, uncaught=[] |
| malformed-captions-random_bytes_mp4 | phase=error, message=This file couldn't be read. Is it a video or audio file? Try MP4, MOV, WebM, MP3 or WAV., crashed=false, uncaught=[] |
| malformed-captions-random_bytes_wav | phase=error, message=This file couldn't be read. Is it a video or audio file? Try MP4, MOV, WebM, MP3 or WAV., crashed=false, uncaught=[] |
| malformed-captions-truncated_MP4_30_ | phase=error, message=This file couldn't be read. Is it a video or audio file? Try MP4, MOV, WebM, MP3 or WAV., crashed=false, uncaught=[] |
| malformed-captions-truncated_MP4_moov_missing_ | phase=error, message=This file couldn't be read. Is it a video or audio file? Try MP4, MOV, WebM, MP3 or WAV., crashed=false, uncaught=[] |
| malformed-captions-text_file_named_mp4 | phase=error, message=This file couldn't be read. Is it a video or audio file? Try MP4, MOV, WebM, MP3 or WAV., crashed=false, uncaught=[] |
| malformed-upscaler-zero_bytes | phase=error, message=This doesn't look like a video file. Try MP4, MOV or WebM., crashed=false, uncaught=[] |
| malformed-upscaler-random_bytes_mp4 | phase=error, message=This doesn't look like a video file. Try MP4, MOV or WebM., crashed=false, uncaught=[] |
| malformed-upscaler-random_bytes_wav | phase=error, message=This doesn't look like a video file. Try MP4, MOV or WebM., crashed=false, uncaught=[] |
| malformed-upscaler-truncated_MP4_30_ | phase=error, message=This doesn't look like a video file. Try MP4, MOV or WebM., crashed=false, uncaught=[] |
| malformed-upscaler-truncated_MP4_moov_missing_ | phase=error, message=This doesn't look like a video file. Try MP4, MOV or WebM., crashed=false, uncaught=[] |
| malformed-upscaler-text_file_named_mp4 | phase=error, message=This doesn't look like a video file. Try MP4, MOV or WebM., crashed=false, uncaught=[] |
| malformed-remover-zero_bytes | phase=error, message=This image couldn't be opened (it may be damaged, too large for this device, or not a JPG, PNG or WebP)., crashed=false, uncaught=[] |
| malformed-remover-random_bytes_png | phase=error, message=This image couldn't be opened (it may be damaged, too large for this device, or not a JPG, PNG or WebP)., crashed=false, uncaught=[] |
| malformed-remover-truncated_JPEG_30_ | phase=error, message=This image couldn't be opened (it may be damaged, too large for this device, or not a JPG, PNG or WebP)., crashed=false, uncaught=[] |
| malformed-remover-PNG_claiming_60000x60000 | phase=error, message=This image couldn't be opened (it may be damaged, too large for this device, or not a JPG, PNG or WebP)., crashed=false, uncaught=[] |
| malformed-remover-text_file_named_jpg | phase=error, message=This image couldn't be opened (it may be damaged, too large for this device, or not a JPG, PNG or WebP)., crashed=false, uncaught=[] |
| npm-audit | production={"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}, includingDevTools={"info":0,"low":0,"moderate":0,"high":3,"critical":0,"total":3} |
| licences | libraries={"@huggingface/transformers (loaded from CDN)":"Apache-2.0","onnxruntime-web (inside transformers.js)":"MIT","mediabunny (vendored in assets/vendor)":"MPL-2.0"}, models={"Whisper tiny/base ( |
| external-urls | urls=["https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1"] |
| xss-remover | suggestedFilename=a_txt.4pm-cutout.png |

## Lighthouse

| Page | Perf | A11y | Best practice | SEO | FCP ms | LCP ms | TBT ms | KB |
|---|---|---|---|---|---|---|---|---|
| home-mobile | 99 | 100 | 96 | 100 | 753 | 753 | 0 | 20 |
| home-desktop | 99 | 100 | 96 | 100 | 754 | 754 | 0 | 20 |
| captions-mobile | 99 | 100 | 96 | 100 | 755 | 755 | 0 | 798 |
| captions-desktop | 99 | 100 | 96 | 100 | 753 | 753 | 0 | 798 |
| upscaler-mobile | 99 | 100 | 96 | 100 | 760 | 760 | 0 | 799 |
| upscaler-desktop | 99 | 100 | 96 | 100 | 752 | 752 | 0 | 799 |
| remover-mobile | 100 | 100 | 96 | 100 | 752 | 752 | 0 | 55 |
| remover-desktop | 99 | 100 | 96 | 100 | 755 | 755 | 0 | 55 |
| diagnostics-mobile | 68 | 92 | 92 | 100 | 753 | 753 | 512 | 39 |
| diagnostics-desktop | 77 | 92 | 92 | 100 | 754 | 754 | 267 | 39 |
| at |  |  |  |  |  |  |  |  |


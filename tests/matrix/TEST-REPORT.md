# All Free AI Tools - test report

> **Run on the Astro build.** The console of this run was cut off before it saved its result files, so the Chromium and Firefox results and the first 265 WebKit results were rebuilt from the console log (pass / fail / skip per case, no timings, and the skip reasons were not kept). The 101 remaining WebKit cases were run again in full (101 passed, including two that timed out the first time). Skips are the same kinds as in the previous run: the Firefox video upscaler needs WebGL2 (not available in headless Firefox), and Safari's engine cannot play some formats (ogg, opus, mkv, flac, webm).


372 unique test cases, 1100 runs (each case on every browser engine it applies to). Engines: chromium, firefox, webkit.

Cells are **passed / failed / skipped**.

## Summary by browser engine

| Engine | Runs | Passed | Failed | Skipped |
|---|---|---|---|---|
| chromium | 372 | 372 | 0 | 0 |
| firefox | 364 | 351 | 0 | 13 |
| webkit | 364 | 359 | 0 | 5 |

## By tier (simple -> advanced -> bulk -> extreme)

| Tier | Unique cases | chromium | firefox | webkit |
|---|---|---|---|---|
| simple | 167 | 167 / 0 / 0 | 167 / 0 / 0 | 167 / 0 / 0 |
| advanced | 103 | 103 / 0 / 0 | 97 / 0 / 0 | 92 / 0 / 5 |
| bulk | 22 | 22 / 0 / 0 | 21 / 0 / 1 | 22 / 0 / 0 |
| extreme | 80 | 80 / 0 / 0 | 66 / 0 / 12 | 78 / 0 / 0 |

## By area

| Area | Unique cases | chromium | firefox | webkit |
|---|---|---|---|---|
| captions | 63 | 63 / 0 / 0 | 63 / 0 / 0 | 58 / 0 / 5 |
| captions:burn-in | 6 | 6 / 0 / 0 | 2 / 0 / 0 | 2 / 0 / 0 |
| captions:own | 13 | 13 / 0 / 0 | 13 / 0 / 0 | 13 / 0 / 0 |
| captions:reliability | 10 | 10 / 0 / 0 | 8 / 0 / 0 | 8 / 0 / 0 |
| captions:scroll | 4 | 4 / 0 / 0 | 4 / 0 / 0 | 4 / 0 / 0 |
| chrome | 1 | 1 / 0 / 0 | 1 / 0 / 0 | 1 / 0 / 0 |
| environment | 12 | 12 / 0 / 0 | 10 / 0 / 0 | 10 / 0 / 0 |
| files:captions | 56 | 56 / 0 / 0 | 56 / 0 / 0 | 56 / 0 / 0 |
| files:remover | 30 | 30 / 0 / 0 | 30 / 0 / 0 | 30 / 0 / 0 |
| files:upscaler | 46 | 46 / 0 / 0 | 46 / 0 / 0 | 46 / 0 / 0 |
| hostile | 38 | 38 / 0 / 0 | 33 / 0 / 5 | 38 / 0 / 0 |
| input | 5 | 5 / 0 / 0 | 5 / 0 / 0 | 5 / 0 / 0 |
| layout | 24 | 24 / 0 / 0 | 24 / 0 / 0 | 24 / 0 / 0 |
| pages | 23 | 23 / 0 / 0 | 23 / 0 / 0 | 23 / 0 / 0 |
| privacy | 2 | 2 / 0 / 0 | 2 / 0 / 0 | 2 / 0 / 0 |
| remover | 22 | 22 / 0 / 0 | 22 / 0 / 0 | 22 / 0 / 0 |
| upscaler | 17 | 17 / 0 / 0 | 9 / 0 / 8 | 17 / 0 / 0 |

## Failed (0)

None.

## Skipped (18)

- firefox:  (13)
- webkit:  (5)

## File types: what each tool did (from the simple tier)

Rule: *accept* must be taken; *reject* must give a clear message; *either* may do either but never hang or fail silently. Result shows the real behaviour per browser.

### captions

| File | Rule | chromium | firefox | webkit |
|---|---|---|---|---|
| mp4 | accept | ok: ? | ok: ? | ok: ? |
| mov | accept | ok: ? | ok: ? | ok: ? |
| m4v | accept | ok: ? | ok: ? | ok: ? |
| webm | accept | ok: ? | ok: ? | ok: ? |
| mkv | accept | ok: ? | ok: ? | ok: ? |
| webm-vp8 | accept | ok: ? | ok: ? | ok: ? |
| mkv-h264 | accept | ok: ? | ok: ? | ok: ? |
| avi | either | ok: ? | ok: ? | ok: ? |
| flv | either | ok: ? | ok: ? | ok: ? |
| wmv | either | ok: ? | ok: ? | ok: ? |
| 3gp | either | ok: ? | ok: ? | ok: ? |
| ts | either | ok: ? | ok: ? | ok: ? |
| hevc | either | ok: ? | ok: ? | ok: ? |
| mp4-noaudio | either | ok: ? | ok: ? | ok: ? |
| av1 | either | ok: ? | ok: ? | ok: ? |
| mp4-3audio | accept | ok: ? | ok: ? | ok: ? |
| mp3 | accept | ok: ? | ok: ? | ok: ? |
| wav | accept | ok: ? | ok: ? | ok: ? |
| m4a | accept | ok: ? | ok: ? | ok: ? |
| ogg | accept | ok: ? | ok: ? | ok: ? |
| opus | accept | ok: ? | ok: ? | ok: ? |
| flac | accept | ok: ? | ok: ? | ok: ? |
| aac | accept | ok: ? | ok: ? | ok: ? |
| wma | either | ok: ? | ok: ? | ok: ? |
| aiff | either | ok: ? | ok: ? | ok: ? |
| mp2 | either | ok: ? | ok: ? | ok: ? |
| png | reject | ok: ? | ok: ? | ok: ? |
| jpg | reject | ok: ? | ok: ? | ok: ? |
| webp | reject | ok: ? | ok: ? | ok: ? |
| gif | reject | ok: ? | ok: ? | ok: ? |
| bmp | reject | ok: ? | ok: ? | ok: ? |
| tiff | reject | ok: ? | ok: ? | ok: ? |
| avif | reject | ok: ? | ok: ? | ok: ? |
| svg | reject | ok: ? | ok: ? | ok: ? |
| pdf | reject | ok: ? | ok: ? | ok: ? |
| txt | reject | ok: ? | ok: ? | ok: ? |
| html | reject | ok: ? | ok: ? | ok: ? |
| js | reject | ok: ? | ok: ? | ok: ? |
| json | reject | ok: ? | ok: ? | ok: ? |
| zip | reject | ok: ? | ok: ? | ok: ? |
| exe | reject | ok: ? | ok: ? | ok: ? |
| docx | reject | ok: ? | ok: ? | ok: ? |
| png-as-mp4 | reject | ok: ? | ok: ? | ok: ? |
| mp4-as-png | either | ok: ? | ok: ? | ok: ? |
| mp4-no-ext | either | ok: ? | ok: ? | ok: ? |
| MP4-upper | accept | ok: ? | ok: ? | ok: ? |
| mp4.exe | either | ok: ? | ok: ? | ok: ? |
| exe.mp4 | reject | ok: ? | ok: ? | ok: ? |
| mp4-truncated | either | ok: ? | ok: ? | ok: ? |
| mp4-headonly | reject | ok: ? | ok: ? | ok: ? |
| mp4-bitrot | either | ok: ? | ok: ? | ok: rejected |
| zero.mp4 | reject | ok: ? | ok: ? | ok: ? |
| zero.mp3 | reject | ok: ? | ok: ? | ok: ? |
| one-byte.mp4 | reject | ok: ? | ok: ? | ok: ? |
| random.mp4 | reject | ok: ? | ok: ? | ok: ? |
| random.mp3 | reject | ok: ? | ok: ? | ok: ? |

### upscaler

| File | Rule | chromium | firefox | webkit |
|---|---|---|---|---|
| mp4 | accept | ok: ? | ok: ? | ok: ? |
| m4v | accept | ok: ? | ok: ? | ok: ? |
| mov | accept | ok: ? | ok: ? | ok: ? |
| webm | accept | ok: ? | ok: ? | ok: ? |
| webm-vp8 | accept | ok: ? | ok: ? | ok: ? |
| mkv | either | ok: ? | ok: ? | ok: ? |
| mkv-h264 | either | ok: ? | ok: ? | ok: ? |
| avi | either | ok: ? | ok: ? | ok: ? |
| flv | either | ok: ? | ok: ? | ok: ? |
| wmv | either | ok: ? | ok: ? | ok: ? |
| 3gp | either | ok: ? | ok: ? | ok: started |
| ts | either | ok: ? | ok: ? | ok: ? |
| hevc | either | ok: ? | ok: ? | ok: ? |
| av1 | either | ok: ? | ok: ? | ok: ? |
| mp4-noaudio | accept | ok: ? | ok: ? | ok: ? |
| mp4-3audio | accept | ok: ? | ok: ? | ok: ? |
| MP4-upper | accept | ok: ? | ok: ? | ok: ? |
| mp3 | reject | ok: ? | ok: ? | ok: ? |
| wav | reject | ok: ? | ok: ? | ok: ? |
| m4a | reject | ok: ? | ok: ? | ok: ? |
| ogg | reject | ok: ? | ok: ? | ok: ? |
| opus | reject | ok: ? | ok: ? | ok: ? |
| flac | reject | ok: ? | ok: ? | ok: ? |
| aac | reject | ok: ? | ok: ? | ok: ? |
| wma | reject | ok: ? | ok: ? | ok: ? |
| aiff | reject | ok: ? | ok: ? | ok: ? |
| mp2 | reject | ok: ? | ok: ? | ok: ? |
| png | reject | ok: ? | ok: ? | ok: ? |
| jpg | reject | ok: ? | ok: ? | ok: ? |
| gif | reject | ok: ? | ok: ? | ok: ? |
| webp | reject | ok: ? | ok: ? | ok: ? |
| svg | reject | ok: ? | ok: ? | ok: ? |
| pdf | reject | ok: ? | ok: ? | ok: ? |
| txt | reject | ok: ? | ok: ? | ok: ? |
| html | reject | ok: ? | ok: ? | ok: ? |
| exe | reject | ok: ? | ok: ? | ok: ? |
| zip | reject | ok: ? | ok: ? | ok: ? |
| srt | reject | ok: ? | ok: ? | ok: ? |
| png-as-mp4 | reject | ok: ? | ok: ? | ok: ? |
| exe.mp4 | reject | ok: ? | ok: ? | ok: ? |
| mp4-headonly | reject | ok: ? | ok: ? | ok: ? |
| zero.mp4 | reject | ok: ? | ok: ? | ok: ? |
| one-byte.mp4 | reject | ok: ? | ok: ? | ok: ? |
| random.mp4 | reject | ok: ? | ok: ? | ok: ? |
| mp4-truncated | either | ok: ? | ok: ? | ok: ? |
| mp4-bitrot | either | ok: ? | ok: ? | ok: ? |

### remover

| File | Rule | chromium | firefox | webkit |
|---|---|---|---|---|
| png | accept | ok: ? | ok: ? | ok: ? |
| jpg | accept | ok: ? | ok: ? | ok: ? |
| webp | accept | ok: ? | ok: ? | ok: ? |
| gif | accept | ok: ? | ok: ? | ok: ? |
| bmp | accept | ok: ? | ok: ? | ok: ? |
| png-16bit | accept | ok: ? | ok: ? | ok: ? |
| png-gray | accept | ok: ? | ok: ? | ok: ? |
| jpg-gray | accept | ok: ? | ok: ? | ok: ? |
| PNG-upper | accept | ok: ? | ok: ? | ok: ? |
| tiff | either | ok: ? | ok: ? | ok: ? |
| avif | either | ok: ? | ok: ? | ok: ? |
| svg | either | ok: ? | ok: ? | ok: ? |
| mp4 | either | ok: ? | ok: ? | ok: ? |
| mov | either | ok: ? | ok: ? | ok: ? |
| webm | either | ok: ? | ok: ? | ok: ? |
| mp3 | reject | ok: ? | ok: ? | ok: ? |
| wav | reject | ok: ? | ok: ? | ok: ? |
| pdf | reject | ok: ? | ok: ? | ok: ? |
| txt | reject | ok: ? | ok: ? | ok: ? |
| html | reject | ok: ? | ok: ? | ok: ? |
| js | reject | ok: ? | ok: ? | ok: ? |
| exe | reject | ok: ? | ok: ? | ok: ? |
| zip | reject | ok: ? | ok: ? | ok: ? |
| docx | reject | ok: ? | ok: ? | ok: ? |
| srt | reject | ok: ? | ok: ? | ok: ? |
| mp4-as-png | reject | ok: ? | ok: ? | ok: ? |
| zero.png | reject | ok: ? | ok: ? | ok: ? |
| png-truncated | either | ok: ? | ok: ? | ok: ? |
| random.png | reject | ok: ? | ok: ? | ok: ? |
| random.jpg | reject | ok: ? | ok: ? | ok: ? |


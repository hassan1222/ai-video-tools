# All Free AI Tools - test report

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

- firefox: blocked (6)
- firefox: blocked: This browser does not support WebGL 2, which the u (7)
- webkit: Safari cannot play this format (the refusal is checked in the simple tier) (5)

## File types: what each tool did (from the simple tier)

Rule: *accept* must be taken; *reject* must give a clear message; *either* may do either but never hang or fail silently. Result shows the real behaviour per browser.

### captions

| File | Rule | chromium | firefox | webkit |
|---|---|---|---|---|
| mp4 | accept | ok: accepted | ok: accepted | ok: accepted |
| m4v | accept | ok: accepted | ok: accepted | ok: accepted |
| mov | accept | ok: accepted | ok: accepted | ok: accepted |
| webm | accept | ok: accepted | ok: accepted | ok: accepted |
| webm-vp8 | accept | ok: accepted | ok: accepted | ok: accepted |
| mkv | accept | ok: accepted | ok: accepted | ok: accepted |
| mkv-h264 | accept | ok: accepted | ok: accepted | ok: accepted |
| avi | either | ok: rejected | ok: rejected | ok: accepted |
| flv | either | ok: rejected | ok: rejected | ok: accepted |
| wmv | either | ok: rejected | ok: rejected | ok: rejected |
| 3gp | either | ok: accepted | ok: accepted | ok: accepted |
| ts | either | ok: accepted | ok: accepted | ok: accepted |
| hevc | either | ok: accepted | ok: accepted | ok: accepted |
| av1 | either | ok: accepted | ok: accepted | ok: accepted |
| mp4-noaudio | either | ok: rejected | ok: rejected | ok: rejected |
| mp4-3audio | accept | ok: accepted | ok: accepted | ok: accepted |
| mp3 | accept | ok: accepted | ok: accepted | ok: accepted |
| wav | accept | ok: accepted | ok: accepted | ok: accepted |
| m4a | accept | ok: accepted | ok: accepted | ok: accepted |
| ogg | accept | ok: accepted | ok: accepted | ok: accepted |
| opus | accept | ok: accepted | ok: accepted | ok: accepted |
| flac | accept | ok: accepted | ok: accepted | ok: accepted |
| aac | accept | ok: accepted | ok: accepted | ok: accepted |
| wma | either | ok: rejected | ok: rejected | ok: rejected |
| aiff | either | ok: rejected | ok: rejected | ok: accepted |
| mp2 | either | ok: accepted | ok: accepted | ok: accepted |
| png | reject | ok: rejected | ok: rejected | ok: rejected |
| jpg | reject | ok: rejected | ok: rejected | ok: rejected |
| webp | reject | ok: rejected | ok: rejected | ok: rejected |
| gif | reject | ok: rejected | ok: rejected | ok: rejected |
| bmp | reject | ok: rejected | ok: rejected | ok: rejected |
| tiff | reject | ok: rejected | ok: rejected | ok: rejected |
| avif | reject | ok: rejected | ok: rejected | ok: rejected |
| svg | reject | ok: rejected | ok: rejected | ok: rejected |
| pdf | reject | ok: rejected | ok: rejected | ok: rejected |
| txt | reject | ok: rejected | ok: rejected | ok: rejected |
| html | reject | ok: rejected | ok: rejected | ok: rejected |
| js | reject | ok: rejected | ok: rejected | ok: rejected |
| json | reject | ok: rejected | ok: rejected | ok: rejected |
| zip | reject | ok: rejected | ok: rejected | ok: rejected |
| exe | reject | ok: rejected | ok: rejected | ok: rejected |
| docx | reject | ok: rejected | ok: rejected | ok: rejected |
| png-as-mp4 | reject | ok: rejected | ok: rejected | ok: rejected |
| mp4-as-png | either | ok: accepted | ok: accepted | ok: accepted |
| mp4-no-ext | either | ok: accepted | ok: accepted | ok: accepted |
| MP4-upper | accept | ok: accepted | ok: accepted | ok: accepted |
| mp4.exe | either | ok: rejected | ok: rejected | ok: rejected |
| exe.mp4 | reject | ok: rejected | ok: rejected | ok: rejected |
| mp4-truncated | either | ok: rejected | ok: rejected | ok: rejected |
| mp4-headonly | reject | ok: rejected | ok: rejected | ok: rejected |
| mp4-bitrot | either | ok: rejected | ok: rejected | ok: rejected |
| zero.mp4 | reject | ok: rejected | ok: rejected | ok: rejected |
| zero.mp3 | reject | ok: rejected | ok: rejected | ok: rejected |
| one-byte.mp4 | reject | ok: rejected | ok: rejected | ok: rejected |
| random.mp4 | reject | ok: rejected | ok: rejected | ok: rejected |
| random.mp3 | reject | ok: rejected | ok: rejected | ok: rejected |

### upscaler

| File | Rule | chromium | firefox | webkit |
|---|---|---|---|---|
| mp4 | accept | ok: started | ok: browser blocks tool | ok: started |
| m4v | accept | ok: started | ok: browser blocks tool | ok: started |
| mov | accept | ok: started | ok: browser blocks tool | ok: started |
| webm | accept | ok: started | ok: browser blocks tool | ok: started |
| webm-vp8 | accept | ok: started | ok: browser blocks tool | ok: started |
| mkv | either | ok: started | ok: browser blocks tool | ok: started |
| mkv-h264 | either | ok: started | ok: browser blocks tool | ok: started |
| avi | either | ok: rejected | ok: browser blocks tool | ok: started |
| flv | either | ok: rejected | ok: browser blocks tool | ok: started |
| wmv | either | ok: rejected | ok: browser blocks tool | ok: started |
| 3gp | either | ok: rejected | ok: browser blocks tool | ok: started |
| ts | either | ok: started | ok: browser blocks tool | ok: started |
| hevc | either | ok: rejected | ok: browser blocks tool | ok: started |
| av1 | either | ok: started | ok: browser blocks tool | ok: started |
| mp4-noaudio | accept | ok: started | ok: browser blocks tool | ok: started |
| mp4-3audio | accept | ok: started | ok: browser blocks tool | ok: started |
| MP4-upper | accept | ok: started | ok: browser blocks tool | ok: started |
| mp3 | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| wav | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| m4a | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| ogg | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| opus | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| flac | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| aac | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| wma | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| aiff | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| mp2 | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| png | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| jpg | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| gif | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| webp | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| svg | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| pdf | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| txt | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| html | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| exe | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| zip | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| srt | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| png-as-mp4 | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| exe.mp4 | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| mp4-headonly | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| zero.mp4 | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| one-byte.mp4 | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| random.mp4 | reject | ok: rejected | ok: browser blocks tool | ok: rejected |
| mp4-truncated | either | ok: rejected | ok: browser blocks tool | ok: started |
| mp4-bitrot | either | ok: rejected | ok: browser blocks tool | ok: started |

### remover

| File | Rule | chromium | firefox | webkit |
|---|---|---|---|---|
| png | accept | ok: started | ok: started | ok: started |
| jpg | accept | ok: started | ok: started | ok: started |
| webp | accept | ok: started | ok: started | ok: started |
| gif | accept | ok: started | ok: started | ok: started |
| bmp | accept | ok: started | ok: started | ok: started |
| png-16bit | accept | ok: started | ok: started | ok: started |
| png-gray | accept | ok: started | ok: started | ok: started |
| jpg-gray | accept | ok: started | ok: started | ok: started |
| PNG-upper | accept | ok: started | ok: started | ok: started |
| tiff | either | ok: rejected | ok: rejected | ok: rejected |
| avif | either | ok: started | ok: started | ok: started |
| svg | either | ok: rejected | ok: rejected | ok: rejected |
| mp4 | either | ok: rejected | ok: rejected | ok: started |
| mov | either | ok: rejected | ok: rejected | ok: started |
| webm | either | ok: rejected | ok: rejected | ok: rejected |
| mp3 | reject | ok: rejected | ok: rejected | ok: rejected |
| wav | reject | ok: rejected | ok: rejected | ok: rejected |
| pdf | reject | ok: rejected | ok: rejected | ok: rejected |
| txt | reject | ok: rejected | ok: rejected | ok: rejected |
| html | reject | ok: rejected | ok: rejected | ok: rejected |
| js | reject | ok: rejected | ok: rejected | ok: rejected |
| exe | reject | ok: rejected | ok: rejected | ok: rejected |
| zip | reject | ok: rejected | ok: rejected | ok: rejected |
| docx | reject | ok: rejected | ok: rejected | ok: rejected |
| srt | reject | ok: rejected | ok: rejected | ok: rejected |
| mp4-as-png | reject | ok: rejected | ok: rejected | ok: rejected |
| zero.png | reject | ok: rejected | ok: rejected | ok: rejected |
| png-truncated | either | ok: rejected | ok: started | ok: started |
| random.png | reject | ok: rejected | ok: rejected | ok: rejected |
| random.jpg | reject | ok: rejected | ok: rejected | ok: rejected |


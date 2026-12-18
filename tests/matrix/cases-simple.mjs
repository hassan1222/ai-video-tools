// TIER 1 - SIMPLE: every page loads cleanly; every kind of file is accepted or rejected the right way, in every tool.
import { T, assert, outcome, blocked, drop, noErrors, VIEWPORTS } from './lib.mjs';
import { build } from './fixtures.mjs';

const F = build();
const PAGES = { home: '/', captions: '/captions/', upscaler: '/upscaler/', remover: '/remover/', noise: '/noise-remover/', extractor: '/speech-extractor/', enhancer: '/speech-enhancer/', audiotext: '/audio-to-text/', faceblur: '/face-blur/', privacy: '/privacy/', diagnostics: '/diagnostics/' };

// ---- page loads: 6 pages x 2 themes ----
for (const [name, path] of Object.entries(PAGES)) for (const scheme of ['light', 'dark']) {
  T('simple', 'pages', `${name} loads with no errors (${scheme})`, async (c) => {
    const p = await c.open(path, { scheme });
    await p.waitForLoadState('networkidle'); await p.waitForTimeout(300);
    assert.ok((await p.title()).length > 8, 'has a title');
    assert.ok(await p.locator('header.site').isVisible(), 'header visible');
    assert.ok(await p.locator('footer').count(), 'footer present');
    assert.ok(await p.locator('main').count(), 'main landmark');
    assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
    noErrors(p);
  });
}
T('simple', 'pages', 'brand fonts are really loaded', async (c) => {
  const p = await c.open('/'); await p.waitForLoadState('networkidle');
  const n = await p.evaluate(async () => { const r = await Promise.all(['800 20px Archivo', '400 16px "Inter Tight"', '400 12px "JetBrains Mono"'].map((f) => document.fonts.load(f))); return r.map((x) => x.length); });
  assert.ok(n.every((x) => x > 0), `font faces found: ${n}`);
});
T('simple', 'pages', 'home lists the eight working tools as links and the unfinished ones as non-links', async (c) => {
  const p = await c.open('/');
  assert.equal(await p.locator('ul#tools a.trow').count(), 8);
  assert.ok(await p.locator('.trow.soon').count() >= 2);
  assert.equal(await p.locator('.trow.soon a').count(), 0);
});
T('simple', 'pages', '/subtitles/ redirects to /captions/', async (c) => {
  const p = await c.open('/subtitles/', { goto: false }); await p.goto(c.url + '/subtitles/'); await p.waitForURL(/\/captions\//, { timeout: 8000 });
  assert.match(p.url(), /\/captions\/$/);
});
T('simple', 'pages', '/subtitles/?x=1#h keeps query and hash', async (c) => {
  const p = await c.open('/', { goto: false }); await p.goto(c.url + '/subtitles/?x=1#h'); await p.waitForURL(/\/captions\//, { timeout: 8000 });
  assert.match(p.url(), /\/captions\/\?x=1#h$/);
});
T('simple', 'pages', 'unknown path gives 404 without crashing the browser', async (c) => {
  const p = await c.open('/', { goto: false }); const r = await p.goto(c.url + '/nope/'); assert.equal(r.status(), 404);
});
for (const [name, path] of Object.entries(PAGES)) for (const vp of ['phone', 'tablet', 'desktop']) {
  T('simple', 'layout', `${name} has no horizontal scroll at ${vp}`, async (c) => {
    const p = await c.open(path, { viewport: vp }); await p.waitForLoadState('networkidle');
    const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
    assert.ok(m.sw <= m.iw + 1, `scrollWidth ${m.sw} > ${m.iw}`);
  });
}

// ---- file acceptance tables ----
// accept: must work. reject: must show a clear message. either: both are fine, but never a hang, silence or crash.
const CAP = { // captions: video or audio
  mp4: 'accept', m4v: 'accept', mov: 'accept', webm: 'accept', 'webm-vp8': 'accept', mkv: 'accept', 'mkv-h264': 'accept', avi: 'either', flv: 'either', wmv: 'either', '3gp': 'either', mpg: 'either', ts: 'either', hevc: 'either', av1: 'either',
  'mp4-noaudio': 'either', 'mp4-3audio': 'accept',
  mp3: 'accept', wav: 'accept', m4a: 'accept', ogg: 'accept', opus: 'accept', flac: 'accept', aac: 'accept', wma: 'either', aiff: 'either', mp2: 'either',
  png: 'reject', jpg: 'reject', webp: 'reject', gif: 'reject', bmp: 'reject', tiff: 'reject', avif: 'reject', svg: 'reject',
  pdf: 'reject', txt: 'reject', html: 'reject', js: 'reject', json: 'reject', zip: 'reject', exe: 'reject', docx: 'reject',
  'png-as-mp4': 'reject', 'mp4-as-png': 'either', 'mp4-no-ext': 'either', 'MP4-upper': 'accept', 'mp4.exe': 'either', 'exe.mp4': 'reject',
  'mp4-truncated': 'either', 'mp4-headonly': 'reject', 'mp4-bitrot': 'either', 'zero.mp4': 'reject', 'zero.mp3': 'reject', 'one-byte.mp4': 'reject', 'random.mp4': 'reject', 'random.mp3': 'reject',
};
const UP = { // upscaler: video only
  mp4: 'accept', m4v: 'accept', mov: 'accept', webm: 'accept', 'webm-vp8': 'accept', mkv: 'either', 'mkv-h264': 'either', avi: 'either', flv: 'either', wmv: 'either', '3gp': 'either', mpg: 'either', ts: 'either', hevc: 'either', av1: 'either',
  'mp4-noaudio': 'accept', 'mp4-3audio': 'accept', 'MP4-upper': 'accept',
  mp3: 'reject', wav: 'reject', m4a: 'reject', ogg: 'reject', opus: 'reject', flac: 'reject', aac: 'reject', wma: 'reject', aiff: 'reject', mp2: 'reject',
  png: 'reject', jpg: 'reject', gif: 'reject', webp: 'reject', svg: 'reject', pdf: 'reject', txt: 'reject', html: 'reject', exe: 'reject', zip: 'reject', srt: 'reject',
  'png-as-mp4': 'reject', 'exe.mp4': 'reject', 'mp4-headonly': 'reject', 'zero.mp4': 'reject', 'one-byte.mp4': 'reject', 'random.mp4': 'reject', 'mp4-truncated': 'either', 'mp4-bitrot': 'either',
};
const RM = { // remover: images only
  png: 'accept', jpg: 'accept', webp: 'accept', gif: 'accept', bmp: 'accept', 'png-16bit': 'accept', 'png-gray': 'accept', 'jpg-gray': 'accept', 'PNG-upper': 'accept', tiff: 'either', avif: 'either', svg: 'either',
  mp4: 'either', mov: 'either', webm: 'either', /* Safari shows a video as an image (first frame) */ mp3: 'reject', wav: 'reject', pdf: 'reject', txt: 'reject', html: 'reject', js: 'reject', exe: 'reject', zip: 'reject', docx: 'reject', srt: 'reject',
  'mp4-as-png': 'reject', 'zero.png': 'reject', 'png-truncated': 'either', 'random.png': 'reject', 'random.jpg': 'reject',
};
const TABLES = { captions: CAP, upscaler: UP, remover: RM };
for (const [tool, table] of Object.entries(TABLES)) for (const [id, want] of Object.entries(table)) {
  if (!F[id]) continue;
  T('simple', `files:${tool}`, `${id} -> ${want}`, { timeout: 90_000 }, async (c) => {
    // Safari cannot play Ogg/Opus/WebM-VP8/Matroska: for those the right behaviour is a clear refusal
    const want_ = c.engine === 'webkit' && /^(ogg|opus|webm-vp8|mkv|mkv-h264|flac)$/.test(id) && want === 'accept' ? 'either' : want;
    const p = await c.open(`/${tool}/`);
    const why = await blocked(p);
    if (why) { c.note(`browser blocks this tool: "${why.slice(0, 90)}"`); assert.ok(why.length > 15, 'blocked pages must explain why'); return; }
    await drop(p, F[id]);
    const o = await outcome(p, { timeout: 40_000, working: want_ === 'accept' ? tool !== 'captions' : want_ === 'either' && tool !== 'captions' });
    c.note(`${o.kind}${o.text ? ': ' + o.text.slice(0, 80) : ''} (${o.ms} ms)`);
    assert.notEqual(o.kind, 'hung', `nothing happened after dropping ${id} (phase ${o.phase})`);
    if (want_ === 'accept') assert.ok(['accepted', 'started'].includes(o.kind), `should accept ${id} but: ${o.text}`);
    if (want_ === 'reject') { assert.equal(o.kind, 'rejected', `should reject ${id}`); assert.ok(o.text.length > 15, 'message is clear'); }
    noErrors(p, [/decode|Decoding|demux|media|codec|Unsupported|NotSupported|EncodingError|corrupt|load/i]);
  });
}

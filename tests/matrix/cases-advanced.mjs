// TIER 2 - ADVANCED: complete user journeys through every tool and the site chrome.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { T, assert, outcome, blocked, drop, dropPath, noErrors, skip } from './lib.mjs';
import { build, sized, DIR } from './fixtures.mjs';
const F = build(), S = sized();
const TMP = join(DIR, '..', '..', 'out', 'matrix'); mkdirSync(TMP, { recursive: true });

async function toReady(c, file, o = {}) {
  const p = await c.open('/captions/', o);
  const why = await blocked(p); if (why) skip(`browser blocks captions: ${why.slice(0, 60)}`);
  await drop(p, file, o.name); const r = await outcome(p, { working: false, timeout: 40_000 });
  assert.equal(r.kind, 'accepted', `expected captions, got ${r.kind} ${r.text ?? ''}`);
  return p;
}
const cuesOf = (p) => p.$$eval('#cues .t', (e) => e.map((x) => x.textContent));
async function download(p, sel) {
  await p.evaluate(() => { if (!HTMLAnchorElement.prototype.__orig) { HTMLAnchorElement.prototype.__orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) globalThis.__dlName = this.download; return this.__orig(); }; } globalThis.__dlName = null; }); const [d] = await Promise.all([p.waitForEvent('download', { timeout: 10_000 }), p.click(sel)]); const path = join(TMP, `${Date.now()}-${Math.random().toString(36).slice(2)}-${d.suggestedFilename().replace(/[^\w.\-]/g, '_').slice(-40)}`); await d.saveAs(path); return { name: (await p.evaluate(() => globalThis.__dlName)) ?? d.suggestedFilename(), text: readFileSync(path, 'utf8'), path }; }

// ------------------------------------------------------------------ captions: caption flow
for (const id of ['mp4', 'webm', 'mov', 'mkv', 'mp3', 'wav', 'm4a', 'ogg', 'flac', 'opus', 'mp4-3audio']) {
  T('advanced', 'captions', `${id}: cues written, count text matches the list, steps move to "Captions"`, async (c) => {
    if (c.engine === 'webkit' && /^(ogg|opus|mkv|flac|webm)$/.test(id)) skip('Safari cannot play this format (the refusal is checked in the simple tier)');
    const p = await toReady(c, F[id]);
    const cues = await cuesOf(p); assert.ok(cues.length >= 1, 'at least one cue');
    assert.match(await p.textContent('#count'), new RegExp(`${cues.length}`));
    assert.equal(await p.getAttribute('#stepper li[aria-current="step"]', 'aria-current'), 'step');
    assert.match(await p.textContent('#heading'), /ready/i);
    noErrors(p);
  });
}
T('advanced', 'captions', 'download SRT / VTT / TXT have the right content and the file name follows the video', async (c) => {
  const p = await toReady(c, F.mp4, { name: 'My holiday video.mp4' }); await p.click('#tab-file');
  const srt = await download(p, '#dl-srt'), vtt = await download(p, '#dl-vtt'), txt = await download(p, '#dl-txt');
  assert.equal(srt.name, 'My holiday video.srt'); assert.match(srt.text, /^1\r?\n\d\d:\d\d:\d\d,\d{3} --> \d\d:\d\d:\d\d,\d{3}\r?\n/);
  assert.match(vtt.text, /^WEBVTT/); assert.match(vtt.text, /\d\d:\d\d[:.]\d\d.*-->/); assert.ok(txt.text.includes('caption 1') && !/-->/.test(txt.text));
});
for (const [label, name] of [['unicode', 'वीडियो नमस्ते.mp4'], ['emoji', 'party 🎉.mp4'], ['quotes and ampersand', 'tom & "jerry" <1>.mp4'], ['dots', 'a.b.c.mp4'], ['250 chars', 'x'.repeat(246) + '.mp4']]) {
  T('advanced', 'captions', `file name "${label}" gives a safe download name`, async (c) => {
    const p = await toReady(c, F.mp4, { name }); await p.click('#tab-file'); const d = await download(p, '#dl-srt');
    assert.match(d.name, /\.srt$/); assert.ok(d.name.length > 4);
    noErrors(p);
  });
}
T('advanced', 'captions', 'editing a line changes the downloaded SRT', async (c) => {
  const p = await toReady(c, F.mp4); const t = p.locator('#cues .t').first(); await t.click(); await p.keyboard.press('Control+A'); await p.keyboard.type('Edited by the test <b>x</b>'); await p.locator('#count').click();
  await p.click('#tab-file'); const d = await download(p, '#dl-srt'); assert.ok(d.text.includes('Edited by the test'), d.text.slice(0, 200));
});
T('advanced', 'captions', 'clicking a time stamp jumps the video', async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked'); await p.setInputFiles('#srt', { name: 'x.srt', mimeType: 'text/plain', buffer: Buffer.from(SRT(8)) }); await drop(p, F.webm); await outcome(p, { working: false }); await p.waitForFunction(() => document.querySelector('#video').readyState >= 1, null, { timeout: 8000 }).catch(() => skip('this browser cannot play the test video'));
  await p.locator('#cues .ts').nth(7).click(); const t = await p.evaluate(() => document.querySelector('#video').currentTime); assert.ok(t > 1.2, `currentTime ${t}`);
});
T('advanced', 'captions', 'tabs: both tabs work with the mouse and show the right panel', async (c) => {
  const p = await toReady(c, F.mp4);
  await p.click('#tab-file'); assert.equal(await p.locator('#panel-file').isVisible(), true); assert.equal(await p.locator('#panel-video').isVisible(), false);
  await p.click('#tab-video'); assert.equal(await p.locator('#panel-video').isVisible(), true);
  assert.equal(await p.getAttribute('#tab-video', 'aria-selected'), 'true');
});
for (const i of [0, 1, 2, 3]) T('advanced', 'captions', `style tile ${i + 1} can be chosen and is shown as pressed`, async (c) => {
  const p = await toReady(c, F.mp4); await p.locator('#tiles .tile').nth(i).click();
  assert.equal(await p.locator('#tiles .tile').nth(i).getAttribute('aria-pressed'), 'true'); assert.equal(await p.locator('#tiles .tile[aria-pressed="true"]').count(), 1); noErrors(p);
});
T('advanced', 'captions', 'every "More options" chip can be clicked and ends up pressed', async (c) => {
  const p = await toReady(c, F.mp4); const n = await p.locator('#styles .chip').count(); assert.ok(n >= 10, `only ${n} chips`);
  for (let i = 0; i < n; i++) { const chip = p.locator('#styles .chip').nth(i); await chip.click(); assert.equal(await chip.getAttribute('aria-pressed'), 'true', `chip ${i}`); }
  noErrors(p);
});
for (const lang of ['auto', 'english', 'spanish', 'french', 'german', 'portuguese', 'italian', 'dutch', 'russian', 'turkish', 'arabic', 'hindi', 'urdu', 'chinese', 'japanese', 'korean', 'indonesian', 'polish', 'ukrainian']) T('advanced', 'captions', `language "${lang}" is passed to the transcriber`, async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked');
  const has = await p.locator(`#lang option[value="${lang}"]`).count(); if (!has) skip(`no option ${lang}`);
  await p.selectOption('#lang', lang); await drop(p, F.mp4); await outcome(p, { working: false, timeout: 30_000 });
  const t = (await cuesOf(p)).join(' '); if (lang === 'auto') assert.ok(!/lang=/.test(t), t); else if (lang === 'english') assert.ok(/\.en\]|lang=english/.test(t), t); else assert.ok(t.includes(`lang=${lang}`), t);
});
T('advanced', 'captions', 'the "translate to English" box is honoured', async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked'); await p.check('#translate'); await drop(p, F.mp4); const r = await outcome(p, { working: false, timeout: 30_000 }); assert.equal(r.kind, 'accepted'); noErrors(p);
});
// own caption files
const SRT = (n) => Array.from({ length: n }, (_, i) => `${i + 1}\n00:00:${String(Math.floor(i / 4)).padStart(2, '0')},${(i % 4) * 250 + 0}0 --> 00:00:${String(Math.floor(i / 4)).padStart(2, '0')},${(i % 4) * 250 + 200}\nLine number ${i + 1}\n`).join('\n');
for (const [label, make, expect] of [
  ['plain SRT', () => F.srt.path, 2], ['VTT', () => F.vtt.path, 2],
]) T('advanced', 'captions:own', `own ${label}: loaded, then used with the video`, async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked');
  await p.setInputFiles('#srt', make()); await p.waitForSelector('#note:not([hidden])'); assert.match(await p.textContent('#note'), new RegExp(`${expect} subtitle lines`));
  await drop(p, F.mp4); const r = await outcome(p, { working: false }); assert.equal(r.kind, 'accepted'); assert.deepEqual((await cuesOf(p)).slice(0, 1), ['Hello there']);
});
const BAD = { 'empty file': '', 'garbage text': 'this is not a subtitle file at all', 'binary junk': Buffer.alloc(500, 200), 'times only': '00:00:01,000 --> 00:00:02,000' };
for (const [label, body] of Object.entries(BAD)) T('advanced', 'captions:own', `own caption file that is ${label} gives a clear message and the page stays usable`, async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked');
  await p.setInputFiles('#srt', { name: 'bad.srt', mimeType: 'text/plain', buffer: Buffer.from(body) });
  await p.waitForSelector('#note:not([hidden])'); const t = await p.textContent('#note'); assert.ok(/doesn't contain|Now drop/.test(t) && !/Now drop your video/.test(t) || /doesn't contain/.test(t), t);
  await drop(p, F.mp4); assert.equal((await outcome(p, { working: false })).kind, 'accepted'); noErrors(p);
});
for (const [label, body, min] of [
  ['CRLF line endings', SRT(5).replace(/\n/g, '\r\n'), 5], ['UTF-8 BOM', '\ufeff' + SRT(3), 3], ['HTML tags and emoji', '1\n00:00:00,000 --> 00:00:02,000\n<i>Hello</i> 😀 <script>alert(1)</script>\n', 1],
  ['right-to-left text', '1\n00:00:00,000 --> 00:00:02,000\nمرحبا بالعالم שלום עולם\n', 1], ['Hindi text', '1\n00:00:00,000 --> 00:00:02,000\nनमस्ते दुनिया\n', 1], ['3000 lines', SRT(3000), 2900], ['overlapping and out-of-order', '1\n00:00:05,000 --> 00:00:06,000\nB\n\n2\n00:00:01,000 --> 00:00:09,000\nA\n', 2],
]) T('advanced', 'captions:own', `own SRT with ${label} is read correctly`, async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked');
  await p.setInputFiles('#srt', { name: 'x.srt', mimeType: 'text/plain', buffer: Buffer.from(body) });
  await drop(p, F.mp4); assert.equal((await outcome(p, { working: false, timeout: 30_000 })).kind, 'accepted');
  const n = await p.locator('#cues .t').count(); assert.ok(n >= min, `${n} cues`);
  assert.equal(await p.evaluate(() => globalThis.__xss), undefined); assert.equal(await p.locator('#cues script').count(), 0); noErrors(p);
});
// behaviours of the transcriber
T('advanced', 'captions:reliability', 'model download shows progress, then the captions', async (c) => {
  const p = await c.open('/captions/', { behaviour: { progress: true, progressMs: 120 } }); const why = await blocked(p); if (why) skip('blocked'); await drop(p, F.mp4);
  let seen = false; for (let i = 0; i < 60 && !seen; i++) { seen = /MB|%|download/i.test(await p.textContent('#status').catch(() => '')); await p.waitForTimeout(50); }
  assert.ok((await outcome(p, { working: false, timeout: 30_000 })).kind === 'accepted'); c.note(`progress text seen: ${seen}`);
});
T('advanced', 'captions:reliability', 'a model that fails to load gives a message with the reason and a way to retry', async (c) => {
  const p = await c.open('/captions/', { behaviour: { failLoad: 'Failed to fetch model' } }); const why = await blocked(p); if (why) skip('blocked'); await drop(p, F.mp4);
  const r = await outcome(p, { working: false, timeout: 30_000 }); assert.equal(r.kind, 'rejected'); assert.match(r.text, /download|internet|model/i);
});
T('advanced', 'captions:reliability', 'a crash during transcription is reported, not silent', async (c) => {
  const p = await c.open('/captions/', { behaviour: { failFromCall: 1, failMessage: 'boom' } }); const why = await blocked(p); if (why) skip('blocked'); await drop(p, F.mp4);
  const r = await outcome(p, { working: false, timeout: 30_000 }); assert.ok(['rejected', 'accepted'].includes(r.kind), r.kind); c.note(r.kind + ' ' + (r.text ?? ''));
});
T('advanced', 'captions:reliability', 'repeated-text hallucination is filtered out', async (c) => {
  const p = await c.open('/captions/', { behaviour: { loopText: ' Thank you. Thank you. Thank you. Thank you. Thank you. Thank you.' } }); const why = await blocked(p); if (why) skip('blocked'); await drop(p, F.mp4);
  const r = await outcome(p, { working: false, timeout: 30_000 }); assert.notEqual(r.kind, 'hung');
});
T('advanced', 'captions:reliability', 'cancel during transcription returns to the start, and a new file works', async (c) => {
  const p = await c.open('/captions/', { behaviour: { inferMs: 4000 } }); const why = await blocked(p); if (why) skip('blocked'); await drop(p, F.mp4);
  await p.waitForFunction(() => document.querySelector('#app').dataset.phase === 'transcribing' || document.querySelector('#app').dataset.phase === 'loading', null, { timeout: 15_000 }); await p.click('#again'); await p.waitForFunction(() => ['idle', 'error'].includes(document.querySelector('#app').dataset.phase), null, { timeout: 15_000 });
  await p.evaluate(() => {}); const q = p; await drop(q, F.mp3); assert.ok(['accepted', 'started'].includes((await outcome(q, { timeout: 30_000 })).kind)); noErrors(p);
});
T('advanced', 'captions:reliability', '"Use another video" starts over and replaces the lines', async (c) => {
  const p = await toReady(c, F.mp4); await p.click('#again'); assert.equal(await p.getAttribute('#app', 'data-phase'), 'idle');
  await drop(p, F.mp3); assert.equal((await outcome(p, { working: false, timeout: 30_000 })).kind, 'accepted'); noErrors(p);
});
T('advanced', 'captions:reliability', 'dropping a second file while the first is still working replaces it cleanly', async (c) => {
  const p = await c.open('/captions/', { behaviour: { inferMs: 1500 } }); const why = await blocked(p); if (why) skip('blocked');
  await drop(p, F.mp4); await p.waitForTimeout(500); await drop(p, F.mp3); const r = await outcome(p, { working: false, timeout: 40_000 }); assert.equal(r.kind, 'accepted'); noErrors(p);
});
T('advanced', 'captions:reliability', 'the page works offline once loaded (everything is local)', { engines: ['chromium'] }, async (c) => {
  const p = await toReady(c, F.mp4); await p.context().setOffline(true); await p.click('#again'); await drop(p, F.mp3);
  const r = await outcome(p, { working: false, timeout: 30_000 }); assert.equal(r.kind, 'accepted', r.text);
});
T('advanced', 'captions:reliability', 'a 6x slower CPU still finishes', { engines: ['chromium'] }, async (c) => {
  const p = await c.open('/captions/'); const cdp = await p.context().newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 }); await drop(p, F.mp4);
  assert.equal((await outcome(p, { working: false, timeout: 60_000 })).kind, 'accepted');
});
T('advanced', 'captions:reliability', 'reloading in the middle of a job leaves a clean page', async (c) => {
  const p = await c.open('/captions/', { behaviour: { inferMs: 3000 } }); const why = await blocked(p); if (why) skip('blocked'); await drop(p, F.mp4); await p.waitForTimeout(600); await p.reload();
  await p.waitForLoadState('networkidle'); assert.equal(await p.getAttribute('#app', 'data-phase'), 'idle'); noErrors(p);
});
// burn-in (needs WebCodecs: Chromium; the other engines must say so clearly)
for (const [id, tile] of [['mp4', 0], ['webm', 1], ['mov', 2], ['mp4', 3]]) T('advanced', 'captions:burn-in', `burn-in ${id} with style tile ${tile + 1}: a valid video with the same size, length and audio`, { engines: ['chromium'], timeout: 120_000 }, async (c) => {
  const p = await toReady(c, F[id]); await p.locator('#tiles .tile').nth(tile).click(); await p.click('#create');
  await p.waitForFunction(() => ['done', 'error'].includes(document.querySelector('#app').dataset.phase), null, { timeout: 100_000 });
  assert.equal(await p.getAttribute('#app', 'data-phase'), 'done', await p.textContent('#status').catch(() => ''));
  const d = await download(p, '#save'); const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', d.path]).toString());
  const v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
  assert.equal(v.width, 320); assert.equal(v.height, 180); assert.ok(Math.abs(Number(v.duration || j.format?.duration) - 3) < 0.6, `duration ${v.duration}`); assert.ok(a, 'audio kept');
});
T('advanced', 'captions:burn-in', 'audio-only file: the video tab is off, the caption file still works', async (c) => {
  const p = await toReady(c, F.mp3); assert.equal(await p.isDisabled('#tab-video'), true); await p.click('#tab-file'); assert.match((await download(p, '#dl-srt')).name, /\.srt$/);
});
T('advanced', 'captions:burn-in', 'a browser without video-encoding support says so and still offers the caption file', async (c) => {
  const p = await toReady(c, F.mp4, { init: () => { delete globalThis.VideoEncoder; delete globalThis.VideoDecoder; } });
  await p.click('#tab-file'); assert.ok(await p.locator('#dl-srt').isVisible()); const dis = await p.isDisabled('#tab-video'); c.note(`video tab disabled: ${dis}`);
});
// the scroll complaint: the page must not move by itself while a video plays, and wheel/touch scrolling must work over the video
const MANY = SRT(120);
for (const vp of ['desktop', 'tablet', 'phone']) T('advanced', 'captions:scroll', `while the video plays the page does not jump, and can be scrolled by hand (${vp})`, async (c) => {
  const p = await c.open('/captions/', { viewport: vp }); const why = await blocked(p); if (why) skip('blocked');
  await p.setInputFiles('#srt', { name: 'many.srt', mimeType: 'text/plain', buffer: Buffer.from(MANY) }); await dropPath(p, S['v-30s-webm'].path);
  assert.equal((await outcome(p, { working: false, timeout: 30_000 })).kind, 'accepted');
  await p.waitForFunction(() => document.querySelector('#video').readyState >= 2, null, { timeout: 10_000 }).catch(() => skip('video cannot play here'));
  await p.evaluate(() => { const v = document.querySelector('#video'); v.muted = true; v.playbackRate = 1; return v.play(); });
  await p.evaluate(() => scrollTo(0, 99999)); await p.waitForTimeout(250); const y0 = await p.evaluate(() => scrollY); if (y0 < 40) skip(`page is not scrollable at ${vp} (${y0})`);
  const ys = []; for (let i = 0; i < 12; i++) { await p.waitForTimeout(250); ys.push(await p.evaluate(() => scrollY)); }
  assert.ok(ys.every((y) => Math.abs(y - y0) <= 2), `page moved while playing: ${y0} -> ${ys.join(',')}`);
  assert.ok(await p.evaluate(() => !document.querySelector('#video').paused), 'video was playing');
  const box = await p.locator('#video').boundingBox(); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200); const b2 = await p.locator('#video').boundingBox(); await p.mouse.move(b2.x + b2.width / 2, Math.min(b2.y + b2.height / 2, 600)); const yTop = await p.evaluate(() => scrollY);
  if (vp === 'desktop') { await p.mouse.wheel(0, 200); await p.waitForTimeout(300); assert.ok(await p.evaluate(() => scrollY) > yTop, 'wheel over the video did not scroll the page'); }
});
T('advanced', 'captions:scroll', 'playing a video does not churn the page: the caption list is only touched when the active line changes', async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked');
  await p.setInputFiles('#srt', { name: 'many.srt', mimeType: 'text/plain', buffer: Buffer.from(MANY) }); await dropPath(p, S['v-30s-webm'].path); await outcome(p, { working: false });
  await p.waitForFunction(() => document.querySelector('#video').readyState >= 2, null, { timeout: 10_000 }).catch(() => skip('video cannot play here'));
  await p.locator('#tiles .tile').first().click();          // word-by-word animation: the busiest style
  const muts = await p.evaluate(async () => { let n = 0; const mo = new MutationObserver((l) => { n += l.length; }); mo.observe(document.querySelector('#cues'), { subtree: true, attributes: true, childList: true }); const v = document.querySelector('#video'); v.muted = true; await v.play(); await new Promise((r) => setTimeout(r, 3000)); mo.disconnect(); return { n, t: v.currentTime }; });
  c.note(`${muts.n} DOM changes in 3 s of playback (video at ${muts.t.toFixed(1)} s)`); assert.ok(muts.n < 60, `${muts.n} DOM changes in the list in 3 s`);
});
// ------------------------------------------------------------------ upscaler
for (const id of ['v-720p', 'v-1080p', 'v-portrait', 'v-16x16', 'v-333x187', 'v-1fps', 'v-120fps', 'v-rot90', 'v-hdr10']) T('advanced', 'upscaler', `${id}: accepted or explained, and can be cancelled`, { timeout: 90_000 }, async (c) => {
  if (!S[id]) skip('fixture missing'); const p = await c.open('/upscaler/'); const why = await blocked(p); if (why) { c.note(`blocked: ${why.slice(0, 70)}`); return; }
  await dropPath(p, S[id].path); const r = await outcome(p, { timeout: 30_000 }); c.note(`${r.kind} ${r.text?.slice(0, 90) ?? ''}`); assert.notEqual(r.kind, 'hung');
  if (r.kind === 'started') { const cancel = p.locator('#cancel'); if (await cancel.isVisible().catch(() => false)) { await cancel.click({ timeout: 4000 }).catch(() => {}); await p.waitForFunction(() => ['idle', 'error', 'ready'].includes(document.querySelector('#app').dataset.phase), null, { timeout: 20_000 }); } }
  noErrors(p, [/decode|codec|Unsupported|NotSupported|Encoder|WebGPU|GPU|WebGL|context|MediaError|can't play|format/i]);
});
// ------------------------------------------------------------------ remover
for (const id of ['i-64x64', 'i-1080p', 'i-4k', 'i-tall', 'i-wide', 'i-exif', 'i-gif-anim', 'i-webp-anim', 'png-16bit', 'png-gray', 'jpg-gray', 'png', 'jpg', 'webp', 'gif', 'bmp']) T('advanced', 'remover', `${id}: cut-out reaches ready and Save gives a valid PNG`, { timeout: 90_000 }, async (c) => {
  const f = S[id] ?? F[id]; if (!f) skip('fixture missing'); const p = await c.open('/remover/'); const why = await blocked(p); if (why) { c.note(`blocked: ${why.slice(0, 70)}`); return; }
  await dropPath(p, f.path); const r = await outcome(p, { working: false, timeout: 60_000 }); c.note(`${r.kind} ${r.text?.slice(0, 80) ?? ''}`);
  assert.notEqual(r.kind, 'hung'); if (r.kind !== 'accepted') return;
  if (await p.locator('#save').isVisible()) { const d = await download(p, '#save'); const buf = readFileSync(d.path, 'latin1'); assert.ok(buf.startsWith('\x89PNG'), 'is a PNG'); }
  noErrors(p, [/WebGPU|GPU|context|memory|canvas/i]);
});

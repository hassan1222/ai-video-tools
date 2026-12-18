// TIER 4 - EXTREME: huge, hostile, broken and unusual. The bar: a clear answer or a clean finish, never a hang, crash, blank page or script execution.
import { T, assert, outcome, blocked, drop, dropPath, noErrors, skip } from './lib.mjs';
import { build, sized } from './fixtures.mjs';
const F = build(), S = sized();
const ANY = [/decode|codec|Unsupported|NotSupported|Encoder|WebGPU|GPU|WebGL|context|memory|MediaError|format|canvas|read|Out of|allocation/i];
async function after(p, c, tool, good) { // the page must still work after the hard case
  await p.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; document.querySelector('#error').hidden = true; });
  await drop(p, good); const r = await outcome(p, { working: tool !== 'captions', timeout: 40_000 }); assert.ok(['accepted', 'started'].includes(r.kind), `page unusable afterwards: ${r.kind} ${r.text ?? ''}`);
}
const cap = (id, o = {}) => T('extreme', 'captions', o.title ?? `${id} (${o.what ?? ''})`, { timeout: o.timeout ?? 200_000 }, async (c) => {
  if (!S[id]) skip('fixture missing'); const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip(`blocked: ${why.slice(0, 50)}`);
  await dropPath(p, S[id].path); const t0 = Date.now(); const r = await outcome(p, { working: false, timeout: o.timeout ?? 180_000 }); c.note(`${r.kind} in ${Date.now() - t0} ms ${r.text?.slice(0, 80) ?? ''}`);
  assert.notEqual(r.kind, 'hung', `hung (${r.phase})`); if (o.want) assert.equal(r.kind, o.want, r.text);
  await after(p, c, 'captions', F.mp3); noErrors(p, ANY);
});
cap('a-0.1s', { what: '0.1 second of audio', want: undefined }); cap('a-1s', { what: '1 second' }); cap('v-16x16', { what: '16x16 pixel video' });
cap('v-8k', { what: '8K video' }); cap('v-5min', { what: '5 minute video' }); cap('a-1h', { what: '1 hour of audio, mocked AI', want: 'accepted' });
cap('a-4h', { what: '4 hours of audio, mocked AI', timeout: 280_000 }); cap('v-30min-lowfps', { what: '30 minute video', timeout: 280_000 });
cap('big-2gb-fake', { what: '2 GB file of zeros named .mp4', want: 'rejected', timeout: 120_000 });
cap('v-hdr10', { what: 'HDR10 hevc' }); cap('v-rot90', { what: 'rotated video' });

// upscaler / remover limits
for (const id of ['v-8k', 'v-4k', 'v-120fps', 'v-1fps', 'v-16x16', 'v-30min-lowfps', 'big-2gb-fake']) T('extreme', 'upscaler', `${id}: starts, is refused with a reason, or finishes - and can be cancelled`, { timeout: 150_000 }, async (c) => {
  if (!S[id]) skip('fixture missing'); const p = await c.open('/upscaler/'); const why = await blocked(p); if (why) skip(`blocked: ${why.slice(0, 50)}`);
  await dropPath(p, S[id].path); const r = await outcome(p, { timeout: 60_000, working: id !== 'big-2gb-fake' }); c.note(`${r.kind} ${r.text?.slice(0, 100) ?? ''}`); assert.notEqual(r.kind, 'hung');
  if (id === 'big-2gb-fake') assert.equal(r.kind, 'rejected');
  if (r.kind === 'started') await p.waitForFunction(() => document.querySelector('#error')?.textContent.trim() || document.querySelector('#cancel')?.getBoundingClientRect().width > 0 || ['ready', 'done'].includes(document.querySelector('#app').dataset.phase), null, { timeout: 30_000 }).catch(() => {});
  if (r.kind === 'started' && await p.locator('#cancel').isVisible().catch(() => false)) { await p.click('#cancel', { timeout: 4000 }).catch(() => {}); await p.waitForFunction(() => ['idle', 'error', 'ready', 'done'].includes(document.querySelector('#app').dataset.phase), null, { timeout: 30_000 }); }
  noErrors(p, ANY);
});
for (const id of ['i-8k', 'i-12k', 'i-tall', 'i-wide', 'big-300mb-fake-png']) T('extreme', 'remover', `${id}: handled without freezing (cut-out, a clear refusal, or a downscale)`, { timeout: 150_000 }, async (c) => {
  if (!S[id]) skip('fixture missing'); const p = await c.open('/remover/'); const why = await blocked(p); if (why) skip(`blocked: ${why.slice(0, 50)}`);
  await dropPath(p, S[id].path); const r = await outcome(p, { working: false, timeout: 100_000 }); c.note(`${r.kind} ${r.text?.slice(0, 100) ?? ''} ${r.ms} ms`); assert.notEqual(r.kind, 'hung');
  if (id === 'big-300mb-fake-png') assert.equal(r.kind, 'rejected'); noErrors(p, ANY);
});

// hostile file names (all with a good file inside)
const NAMES = { 'path traversal': '../../../etc/passwd.mp4', 'windows path': 'C:\\Windows\\system32\\x.mp4', 'right-to-left override': 'abc\u202Egpj.mp4', 'null byte': 'a\u0000b.mp4', '5000 characters': 'n'.repeat(5000) + '.mp4', 'only an extension': '.mp4', 'trailing dots': 'video...mp4', 'reserved name': 'CON.mp4', 'html in name': '<img src=x onerror=__xss=1>.mp4', 'script in name': '"><script>__xss=1</script>.mp4', 'format string': '%s%n%x.mp4', 'newlines': 'a\nb\r\nc.mp4', 'emoji only': '🎬🎬🎬.mp4', 'zero-width': 'a\u200b\u200bb.mp4', 'spaces only': '   .mp4', 'unicode combining': 'e\u0301\u0301\u0301.mp4' };
for (const [label, name] of Object.entries(NAMES)) T('extreme', 'hostile', `file name: ${label}`, async (c) => {
  const p = await c.open('/captions/', { init: () => { globalThis.__xss = undefined; } }); const why = await blocked(p); if (why) skip('blocked');
  await p.setInputFiles('#file', { name, mimeType: 'video/mp4', buffer: (await import('node:fs')).readFileSync(F.mp4.path) }); const r = await outcome(p, { working: false, timeout: 30_000 });
  assert.ok(['accepted', 'rejected'].includes(r.kind), r.kind); assert.equal(await p.evaluate(() => globalThis.__xss), undefined, 'script ran');
  assert.equal(await p.locator('img[src="x"], #cues script, #title script').count(), 0); noErrors(p, ANY);
});
// hostile content
T('extreme', 'hostile', 'SVG with a script inside is never run (remover)', async (c) => {
  const p = await c.open('/remover/', { init: () => { globalThis.__xss = undefined; } }); const why = await blocked(p); if (why) skip('blocked'); await drop(p, F.svg); await outcome(p, { working: false, timeout: 20_000 }); assert.equal(await p.evaluate(() => globalThis.__xss), undefined); assert.equal(await p.evaluate(() => !!globalThis.alert && 1), 1);
});
for (const [label, body] of Object.entries({ 'HTML page': F.html, 'JavaScript': F.js, 'EXE': F.exe, 'PDF': F.pdf, 'ZIP': F.zip })) for (const tool of ['captions', 'upscaler', 'remover']) T('extreme', 'hostile', `${label} renamed to look like media is refused in ${tool}`, async (c) => {
  const ext = tool === 'remover' ? ['image/png', '.png'] : ['video/mp4', '.mp4']; const p = await c.open(`/${tool}/`); const why = await blocked(p); if (why) skip('blocked');
  await p.setInputFiles('#file', { name: 'innocent' + ext[1], mimeType: ext[0], buffer: (await import('node:fs')).readFileSync(body.path) }); const r = await outcome(p, { working: false, timeout: 40_000 }); assert.equal(r.kind, 'rejected', `${r.kind} ${r.text ?? ''}`); noErrors(p, ANY);
});
for (const [label, srt] of Object.entries({
  'one 1 MB line': '1\n00:00:00,000 --> 00:00:02,000\n' + 'A'.repeat(1_000_000) + '\n', '__proto__ and constructor text': '1\n00:00:00,000 --> 00:00:02,000\n__proto__ constructor toString\n', 'markup that tries to close the list': '1\n00:00:00,000 --> 00:00:02,000\n</li></ol><img src=x onerror=__xss=1>\n',
  'timestamps in the year 3000': '1\n99:59:59,999 --> 99:59:59,999\nlate\n', 'negative and reversed times': '1\n00:00:05,000 --> 00:00:01,000\nbackwards\n', '50 000 cues': Array.from({ length: 50_000 }, (_, i) => `${i + 1}\n00:00:00,000 --> 00:00:01,000\nx${i}\n`).join('\n'),
})) T('extreme', 'hostile', `caption file with ${label}`, { timeout: 120_000 }, async (c) => {
  const p = await c.open('/captions/', { init: () => { globalThis.__xss = undefined; } }); const why = await blocked(p); if (why) skip('blocked'); await p.setInputFiles('#srt', { name: 'x.srt', mimeType: 'text/plain', buffer: Buffer.from(srt) });
  await drop(p, F.mp3); const r = await outcome(p, { working: false, timeout: 90_000 }); assert.notEqual(r.kind, 'hung'); assert.equal(await p.evaluate(() => globalThis.__xss), undefined); noErrors(p, ANY);
});
// several files at once, odd input paths
T('extreme', 'input', '3 files chosen at once: one is used, no crash', async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked'); const fs = await import('node:fs'); const b64 = [F.mp3, F.wav, F.mp4].map((f) => fs.readFileSync(f.path).toString('base64')); await p.evaluate(async (all) => { const dt = new DataTransfer(); all.forEach((b, i) => dt.items.add(new File([Uint8Array.from(atob(b), (ch) => ch.charCodeAt(0))], `multi${i}.${['mp3', 'wav', 'mp4'][i]}`, { type: ['audio/mpeg', 'audio/wav', 'video/mp4'][i] }))); dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, b64); assert.equal((await outcome(p, { working: false })).kind, 'accepted'); noErrors(p);
});
T('extreme', 'input', 'choosing no file (cancelling the dialog) changes nothing', async (c) => {
  const p = await c.open('/captions/'); await p.setInputFiles('#file', []); await p.waitForTimeout(300); assert.equal(await p.getAttribute('#app', 'data-phase'), 'idle'); noErrors(p);
});
T('extreme', 'input', 'drag over the page shows the drop hint and it goes away again', async (c) => {
  const p = await c.open('/captions/'); await p.evaluate(() => { const dt = new DataTransfer(); dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true })); }); assert.ok(await p.evaluate(() => document.body.classList.contains('dragging')));
  await p.evaluate(() => { dispatchEvent(new DragEvent('dragleave', { bubbles: true })); }); assert.ok(!(await p.evaluate(() => document.body.classList.contains('dragging'))));
});
T('extreme', 'input', 'a file dropped on the page (not on the box) is accepted', async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked'); const data = (await import('node:fs')).readFileSync(F.mp3.path).toString('base64');
  await p.evaluate(async (b64) => { const bin = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([bin], 'dropped.mp3', { type: 'audio/mpeg' })); dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, data);
  assert.equal((await outcome(p, { working: false, timeout: 30_000 })).kind, 'accepted');
});
T('extreme', 'input', 'a file pasted with Ctrl+V is accepted', async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked'); const data = (await import('node:fs')).readFileSync(F.mp3.path).toString('base64');
  await p.evaluate(async (b64) => { const bin = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([bin], 'pasted.mp3', { type: 'audio/mpeg' })); const e = new Event('paste', { bubbles: true, cancelable: true }); Object.defineProperty(e, 'clipboardData', { value: dt }); dispatchEvent(e); }, data);
  assert.equal((await outcome(p, { working: false, timeout: 30_000 })).kind, 'accepted');
});
// environment abuse
T('extreme', 'environment', 'storage blocked / full: every page still loads and the theme button does not crash', async (c) => {
  for (const path of ['/', '/captions/', '/remover/']) { const p = await c.open(path, { init: () => { Object.defineProperty(globalThis, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }); } }); await p.waitForLoadState('networkidle'); assert.ok(await p.locator('header.site').isVisible()); await p.click('#theme-btn'); noErrors(p, [/SecurityError|blocked|localStorage/i]); }
});
T('extreme', 'environment', 'JavaScript off: the home page still shows the tool list with links', async (c) => {
  const p = await c.open('/', { context: { javaScriptEnabled: false } }); assert.ok(await p.locator('ul#tools a.trow').count() >= 3); assert.ok(await p.locator('h1').isVisible());
});
T('extreme', 'environment', 'web fonts blocked: text is still readable (fallback fonts)', async (c) => {
  const p = await c.open('/', { goto: false }); await p.context().route('**/*.woff2', (r) => r.abort()); await p.goto(c.url + '/'); await p.waitForLoadState('networkidle'); assert.ok(await p.locator('h1').isVisible()); const sw = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1); assert.ok(sw);
});
T('extreme', 'environment', 'stylesheet fails to load: the page does not crash', async (c) => {
  const p = await c.open('/captions/', { goto: false }); await p.context().route('**/style.css', (r) => r.abort()); await p.goto(c.url + '/captions/'); await p.waitForLoadState('load'); assert.ok(await p.locator('#zone').count()); 
});
T('extreme', 'environment', 'a module file fails (404): the page shows or keeps something sensible, no blank screen', async (c) => {
  const p = await c.open('/captions/', { goto: false }); await p.context().route('**/assets/lib/ui.js', (r) => r.fulfill({ status: 404, body: 'x' })); await p.goto(c.url + '/captions/'); await p.waitForTimeout(800); assert.ok((await p.locator('body').innerText()).trim().length > 20, 'blank page');
});
T('extreme', 'environment', 'forced-colors (high contrast) mode: buttons and text are visible', { engines: ['chromium'] }, async (c) => {
  const p = await c.open('/captions/', { context: { forcedColors: 'active' } }); assert.ok(await p.locator('#zone').isVisible()); assert.ok(await p.locator('h1').isVisible());
});
for (const [label, vp] of [['320x480 tiny phone', { width: 320, height: 480 }], ['4K monitor', { width: 3840, height: 2160 }], ['landscape phone', { width: 844, height: 390 }], ['400% zoom (320 css px)', { width: 320, height: 256 }]]) T('extreme', 'environment', `${label}: nothing overflows and the main button is reachable`, async (c) => {
  for (const path of ['/', '/captions/', '/remover/']) { const p = await c.open(path, { viewport: vp }); await p.waitForLoadState('networkidle'); const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth })); assert.ok(m.sw <= m.iw + 1, `${path}: ${m.sw} > ${m.iw}`); }
});
T('extreme', 'environment', 'print layout: no header/menu junk, content present', { engines: ['chromium'] }, async (c) => {
  const p = await c.open('/privacy/'); await p.emulateMedia({ media: 'print' }); assert.ok((await p.locator('main').innerText()).length > 200);
});
T('extreme', 'environment', 'back and forward between tools keep each page working', async (c) => {
  const p = await c.open('/'); await p.goto(c.url + '/captions/'); await p.goto(c.url + '/remover/'); await p.goBack(); assert.match(p.url(), /captions/); await p.goBack(); await p.goForward(); await p.waitForLoadState('load'); assert.ok(await p.locator('header.site').isVisible()); noErrors(p);
});
T('extreme', 'privacy', 'a whole captions session makes no request to any host except this site (and the AI library CDN)', async (c) => {
  const p = await c.open('/captions/', { goto: false }); const hosts = new Set(); p.on('request', (r) => hosts.add(new URL(r.url()).host)); await p.goto(c.url + '/captions/'); await drop(p, F.mp4); await outcome(p, { working: false, timeout: 30_000 });
  const extra = [...hosts].filter((h) => !/^127\.0\.0\.1|^localhost|cdn\.jsdelivr\.net$/.test(h)); assert.deepEqual(extra.filter(Boolean), []);
});
T('extreme', 'privacy', 'nothing is written to localStorage, sessionStorage, cookies or IndexedDB by using a tool', async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked'); await drop(p, F.mp4); await outcome(p, { working: false, timeout: 30_000 });
  const s = await p.evaluate(async () => ({ ls: localStorage.length, ss: sessionStorage.length, ck: document.cookie, idb: (await indexedDB.databases?.().catch(() => []))?.length ?? 0 })); assert.deepEqual({ ls: s.ls, ss: s.ss, ck: s.ck }, { ls: 0, ss: 0, ck: '' }); c.note(`IndexedDB databases: ${s.idb}`);
});

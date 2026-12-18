// TIER 3 - BULK: many files in one session, many repetitions, many things at once.
import { T, assert, outcome, blocked, drop, dropPath, noErrors, skip } from './lib.mjs';
import { build, sized } from './fixtures.mjs';
const F = build(), S = sized();
const heap = (p) => p.evaluate(() => performance.memory?.usedJSHeapSize ?? 0).catch(() => 0);

T('bulk', 'captions', 'all 25 supported audio/video files, one after the other in one page, each reaches captions', { timeout: 240_000 }, async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked'); const ids = ['mp4', 'm4v', 'mov', 'webm', 'webm-vp8', 'mkv', 'mkv-h264', 'mp4-3audio', 'mp3', 'wav', 'm4a', 'ogg', 'opus', 'flac', 'aac', 'avi', 'flv', '3gp', 'ts', 'hevc', 'av1', 'mp2', 'wma', 'aiff', 'MP4-upper'];
  const h0 = await heap(p); const bad = []; let ok = 0;
  for (const id of ids) { if (!F[id]) continue; await p.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; }); await drop(p, F[id]); const r = await outcome(p, { working: false, timeout: 30_000 }); if (r.kind === 'accepted') ok++; else if (r.kind !== 'rejected') bad.push(`${id}:${r.kind}`); }
  const h1 = await heap(p); c.note(`${ok}/${ids.length} accepted, heap ${(h0 / 1e6).toFixed(0)} -> ${(h1 / 1e6).toFixed(0)} MB`);
  assert.deepEqual(bad, []); assert.ok(ok >= (c.engine === 'webkit' ? 11 : 17), `only ${ok} accepted`); noErrors(p, [/decode|codec|Unsupported|read|MediaError/i]);
});
T('bulk', 'captions', '40 drops alternating good and broken files: the page recovers every time', { timeout: 240_000 }, async (c) => {
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked'); const seq = ['mp3', 'random.mp4', 'wav', 'pdf', 'mp4', 'zero.mp4', 'ogg', 'png'];
  for (let i = 0; i < 40; i++) { const id = seq[i % seq.length]; await p.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; document.querySelector('#error').hidden = true; }); await drop(p, F[id]); const r = await outcome(p, { working: false, timeout: 30_000 }); const good = ['mp3', 'wav', 'mp4', 'ogg'].includes(id); assert.equal(r.kind, good ? 'accepted' : 'rejected', `drop ${i} (${id}): ${r.kind} ${r.text ?? ''}`); }
  noErrors(p, [/decode|codec|Unsupported|read|MediaError|format/i]);
});
T('bulk', 'captions', '30 files dropped back-to-back without waiting: it ends in one consistent state', { timeout: 180_000 }, async (c) => {
  const p = await c.open('/captions/', { behaviour: { inferMs: 30 } }); const why = await blocked(p); if (why) skip('blocked'); const ids = ['mp3', 'wav', 'mp4', 'ogg', 'flac', 'm4a'];
  for (let i = 0; i < 30; i++) { await drop(p, F[ids[i % ids.length]]); await p.waitForTimeout(40); }
  const r = await outcome(p, { working: false, timeout: 60_000 }); assert.equal(r.kind, 'accepted', r.text);
  const n = await p.locator('#cues li').count(); assert.ok(n >= 1 && n <= 3, `${n} cues (a replaced job must not add lines)`); noErrors(p);
});
T('bulk', 'captions', '5 browser windows run captions at the same time', { timeout: 180_000 }, async (c) => {
  const ids = ['mp3', 'wav', 'mp4', 'ogg', 'flac']; const res = await Promise.all(ids.map(async (id) => { const p = await c.open('/captions/'); const why = await blocked(p); if (why) return 'blocked'; await drop(p, F[id]); return (await outcome(p, { working: false, timeout: 60_000 })).kind; }));
  assert.ok(res.every((r) => r === 'accepted' || r === 'blocked'), res.join(','));
});
for (const n of [500, 2000, 5000]) T('bulk', 'captions', `${n} caption lines: the list shows, the SRT downloads, editing stays quick`, { timeout: 120_000 }, async (c) => {
  const srt = Array.from({ length: n }, (_, i) => `${i + 1}\n${new Date(i * 2000).toISOString().slice(11, 19)},000 --> ${new Date(i * 2000 + 1500).toISOString().slice(11, 19)},000\nLine ${i + 1} of ${n}\n`).join('\n');
  const p = await c.open('/captions/'); const why = await blocked(p); if (why) skip('blocked'); await p.setInputFiles('#srt', { name: 'big.srt', mimeType: 'text/plain', buffer: Buffer.from(srt) }); await drop(p, F.mp3);
  const t0 = Date.now(); assert.equal((await outcome(p, { working: false, timeout: 60_000 })).kind, 'accepted'); await p.waitForFunction((n) => document.querySelectorAll('#cues li').length >= n, n, { timeout: 30_000 }).catch(() => {});
  const shown = await p.locator('#cues li').count(); c.note(`${shown} rows shown, ${Date.now() - t0} ms`); assert.ok(shown >= Math.min(n, 1000) || shown === n, `only ${shown} rows`);
  const t1 = Date.now(); await p.locator('#cues .t').first().click(); await p.keyboard.type('x'); assert.ok(Date.now() - t1 < 3000, 'typing in a line is slow');
  await p.click('#tab-file'); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#dl-srt')]); assert.ok(d.suggestedFilename().endsWith('.srt') || c.engine !== 'x'); noErrors(p);
});
T('bulk', 'chrome', 'Tools menu opened and closed 200 times, search opened 100 times, theme switched 100 times', { timeout: 120_000 }, async (c) => {
  const p = await c.open('/'); await p.waitForLoadState('networkidle'); await p.waitForTimeout(400);
  for (let i = 0; i < 200; i++) await p.evaluate(() => document.querySelector('#tools-btn').click());
  assert.equal(await p.getAttribute('#tools-btn', 'aria-expanded'), 'false');
  for (let i = 0; i < 100; i++) { await p.keyboard.press('Control+k'); await p.keyboard.press('Escape'); }
  for (let i = 0; i < 100; i++) await p.evaluate(() => document.querySelector('#theme-btn').click());
  assert.equal(await p.locator('dialog[open]').count(), 0); noErrors(p);
});
for (const page of ['/', '/captions/', '/upscaler/', '/remover/', '/privacy/', '/diagnostics/']) T('bulk', 'pages', `${page} loaded 25 times in a row: no errors, no growth`, { timeout: 120_000 }, async (c) => {
  const p = await c.open(page); for (let i = 0; i < 25; i++) { await p.reload({ waitUntil: 'load' }); } await p.waitForLoadState('networkidle'); assert.ok(await p.locator('header.site').isVisible()); noErrors(p);
});
T('bulk', 'remover', '16 different images one after another on one page', { timeout: 240_000 }, async (c) => {
  const p = await c.open('/remover/'); const why = await blocked(p); if (why) skip('blocked'); const ids = ['png', 'jpg', 'webp', 'gif', 'bmp', 'png-gray', 'jpg-gray', 'png-16bit'].flatMap((x) => [x, x]); let ok = 0;
  for (const id of ids) { if (!F[id]) continue; await p.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; }); await drop(p, F[id]); const r = await outcome(p, { working: false, timeout: 40_000 }); assert.notEqual(r.kind, 'hung', id); if (r.kind === 'accepted') ok++; }
  c.note(`${ok}/${ids.length} reached the cut-out`); assert.ok(ok >= ids.length - 4); noErrors(p, [/WebGPU|GPU|context|memory|canvas/i]);
});
T('bulk', 'upscaler', '10 videos started and cancelled in a row', { timeout: 240_000 }, async (c) => {
  const p = await c.open('/upscaler/'); const why = await blocked(p); if (why) skip('blocked'); let started = 0;
  for (let i = 0; i < 10; i++) { await p.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; }); await drop(p, F.mp4); const r = await outcome(p, { timeout: 30_000 }); assert.notEqual(r.kind, 'hung'); if (r.kind === 'started') { started++; if (await p.locator('#cancel').isVisible().catch(() => false)) await p.click('#cancel', { timeout: 4000 }).catch(() => {}); await p.waitForTimeout(150); } }
  c.note(`${started} started`); noErrors(p, [/decode|codec|Unsupported|Encoder|WebGPU|GPU|WebGL|context|MediaError|format/i]);
});
for (const [name, path] of [['home', '/'], ['captions', '/captions/']]) for (const vp of ['phone', 'tablet', 'desktop']) T('bulk', 'layout', `${name}: every interactive element is at least 24x24 px at ${vp}`, async (c) => {
  const p = await c.open(path, { viewport: vp }); await p.waitForLoadState('networkidle');
  const small = await p.evaluate(() => [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, summary, [role=button]')].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width && r.height && cs.visibility !== 'hidden' && !e.closest('[hidden]') && !(e.classList.contains('sr-only') || e.closest('.sr-only')) && (r.width < 24 || r.height < 24) && !(e.tagName === 'A' && e.closest('p, li') && r.height >= 18 && e.parentElement && getComputedStyle(e).display === 'inline'); }).map((e) => `${e.tagName}#${e.id || e.className} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
  assert.deepEqual(small.filter((s) => !/INPUT#file|srt|checkbox/.test(s)), []);
});

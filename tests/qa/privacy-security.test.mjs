// Privacy + security QA: prove no user data leaves the browser, nothing sensitive is stored, filenames/errors can't inject code,
// malformed files are survived, dependencies are audited, and a Content-Security-Policy can be enforced.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, copyFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, openPage, OUT } from '../e2e/helpers.mjs';
import { record } from '../bench/harness.mjs';
import { captionFixtures, QA, ff, FX } from './fixtures.mjs';
import { upscalerFixtures } from './upscaler-fixtures.mjs';
import { buildScenes } from './remover-scenes.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
let ctx, cap, up, scenes;
before(async () => { cap = captionFixtures(); up = upscalerFixtures(); scenes = await buildScenes(); ctx = await start(); });
after(() => ctx?.close());
afterEach(async () => { for (const p of ctx.context.pages()) await p.close().catch(() => {}); });
const log = (n, d) => record('privacy-security', n, d);
const ALLOWED_HOSTS = [/^127\.0\.0\.1$/, /^localhost$/, /^cdn\.jsdelivr\.net$/, /(^|\.)huggingface\.co$/, /(^|\.)hf\.co$/];
const MARK = 'PRIVATE-MARKER-7f3a91';

/** Copy a fixture to a file whose NAME contains a unique marker, so any leak of the name is detectable. */
function marked(src, ext) { const f = join(OUT, `${MARK}-clip${ext}`); copyFileSync(src, f); return f; }

/** Open a tool page with full request recording and a hook that logs any attempt to send a body. */
async function recorded(path) {
  const { page, errors } = await openPage(ctx, path);
  return { page, errors };
}
function attachRecorder(page) {
  const reqs = [];
  page.on('request', (r) => reqs.push({ url: r.url(), method: r.method(), post: r.postData() ?? null, type: r.resourceType(), headers: r.headers() }));
  return reqs;
}
const bodySenders = () => { globalThis.__sent = []; const sb = navigator.sendBeacon?.bind(navigator); navigator.sendBeacon = (...a) => { globalThis.__sent.push(['sendBeacon', a[0]]); return sb ? sb(...a) : true; };
  const f = window.fetch.bind(window); window.fetch = (u, o) => { if (o?.body) globalThis.__sent.push(['fetch-body', String(u)]); return f(u, o); };
  const xs = XMLHttpRequest.prototype.send; XMLHttpRequest.prototype.send = function (b) { if (b) globalThis.__sent.push(['xhr-body', this.responseURL]); return xs.call(this, b); };
  const WS = window.WebSocket; window.WebSocket = function (...a) { globalThis.__sent.push(['websocket', String(a[0])]); return new WS(...a); }; };

async function workflow(tool, page) {
  if (tool === 'captions') { await page.setInputFiles('#file', marked(cap.mp4, '.mp4')); await page.waitForSelector('#app[data-phase="ready"]', { timeout: 300_000 }); await page.click('#tab-file'); const [d] = await Promise.all([page.waitForEvent('download'), page.click('#dl-srt')]); await d.path(); }
  if (tool === 'upscaler') { await page.setInputFiles('#file', marked(up.fps24, '.mp4')); await page.waitForSelector('#app[data-phase="done"]', { timeout: 300_000 }); const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); await d.path(); }
  if (tool === 'remover') { const sc = scenes.find((s) => s.name === 'two'); await page.setInputFiles('#file', marked(sc.file, '.png')); await page.waitForSelector('#app[data-phase="ready"]', { timeout: 300_000 }); const b = await page.locator('#view').boundingBox(); await page.mouse.click(b.x + b.width * 0.26, b.y + b.height * 0.69); await page.waitForSelector('#app[data-phase="ready"]'); const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); await d.path(); }
}

// ---------- 1. network audit ----------
for (const tool of ['captions', 'upscaler', 'remover']) {
  test(`network audit [${tool}]: only the site, the pinned library CDN and model hosts are contacted; nothing is uploaded`, async (t) => {
    const { page, errors } = await recorded(`/${tool}/`);
    const reqs = attachRecorder(page);
    await page.evaluate(bodySenders);
    await workflow(tool, page);
    const hosts = {}; for (const r of reqs) { const h = new URL(r.url).hostname || r.url.split(':')[0]; hosts[h] = (hosts[h] ?? 0) + 1; }
    const methods = [...new Set(reqs.map((r) => r.method))];
    const sent = await page.evaluate(() => globalThis.__sent);
    const bad = reqs.filter((r) => { const u = new URL(r.url); return !['http:', 'https:'].includes(u.protocol) ? false : !ALLOWED_HOSTS.some((re) => re.test(u.hostname)); });
    const leaks = reqs.filter((r) => r.url.includes(MARK) || JSON.stringify(r.headers).includes(MARK) || (r.post ?? '').includes(MARK));
    t.diagnostic(`${reqs.length} requests | hosts ${JSON.stringify(hosts)} | methods ${methods} | body-sending API calls ${sent.length}`);
    log(`network-${tool}`, { requests: reqs.length, hosts, methods, bodySendingCalls: sent.length, unexpectedHosts: bad.map((b) => b.url), leaksOfFilename: leaks.length });
    assert.deepEqual(bad.map((b) => b.url), [], 'unexpected third-party hosts');
    assert.ok(methods.every((m) => ['GET', 'HEAD', 'OPTIONS'].includes(m)), `non-GET methods used: ${methods}`);
    assert.equal(reqs.filter((r) => r.post).length, 0, 'a request carried a body');
    assert.deepEqual(sent, [], 'a body-sending API (fetch body / XHR / beacon / WebSocket) was called');
    assert.equal(leaks.length, 0, 'the private file name appeared in a request');
    assert.deepEqual(errors.filter((e) => !/\[W:onnxruntime|favicon/i.test(e)), []);
  });
}

// ---------- 2. storage audit ----------
test('storage audit: after using all three tools nothing from the user\'s files is stored (only model files in Cache Storage)', async (t) => {
  const { page } = await recorded('/captions/'); await workflow('captions', page);
  const p2 = (await recorded('/upscaler/')).page; await workflow('upscaler', p2);
  const p3 = (await recorded('/remover/')).page; await workflow('remover', p3);
  // The upscaler keeps its finished video in private on-device storage (OPFS) while it is on screen. Leaving the result must delete it.
  const during = await p2.evaluate(async () => { try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('tmp-output'); let n = 0; for await (const _ of d.entries()) n++; return n; } catch { return 0; } });
  await p2.click('#again'); await p2.waitForTimeout(800);
  const dump = await p3.evaluate(async (MARK) => {
    const out = { localStorage: Object.keys(localStorage), sessionStorage: Object.keys(sessionStorage), caches: {}, idb: [], opfs: [], serviceWorkers: (await navigator.serviceWorker?.getRegistrations?.() ?? []).length };
    for (const name of await caches.keys()) { const c = await caches.open(name); const keys = await c.keys(); out.caches[name] = keys.map((k) => k.url); }
    out.idb = ((await indexedDB.databases?.()) ?? []).map((d) => d.name);
    try { const root = await navigator.storage.getDirectory(); for await (const [n] of root.entries()) out.opfs.push(n); out.opfsTmpFiles = 0; try { const d = await root.getDirectoryHandle('tmp-output'); for await (const _ of d.entries()) out.opfsTmpFiles++; } catch { /* none */ } } catch { /* unsupported */ }
    out.markerInStorage = JSON.stringify([out.localStorage, out.sessionStorage, out.idb, out.opfs]).includes(MARK) || JSON.stringify(out.caches).includes(MARK);
    const est = await navigator.storage.estimate(); out.usageMB = Math.round(est.usage / 1048576);
    return out;
  }, MARK);
  const cacheUrls = Object.values(dump.caches).flat();
  t.diagnostic(`localStorage ${dump.localStorage.length} keys | caches ${JSON.stringify(Object.fromEntries(Object.entries(dump.caches).map(([k, v]) => [k, v.length])))} | IndexedDB ${dump.idb} | OPFS ${dump.opfs.length} | storage used ~${dump.usageMB} MB`);
  log('storage-audit', { ...dump, caches: Object.fromEntries(Object.entries(dump.caches).map(([k, v]) => [k, v.length])) });
  assert.equal(dump.markerInStorage, false); assert.deepEqual(dump.localStorage, []); assert.deepEqual(dump.sessionStorage, []); assert.ok(during >= 1, 'the result is held in on-device storage while shown'); assert.ok(dump.opfs.every((n) => n === 'tmp-output'), `unexpected OPFS entries: ${dump.opfs}`); assert.equal(dump.opfsTmpFiles, 0, 'the temporary video is deleted when the result is dismissed');
  assert.equal(dump.serviceWorkers, 0);
  assert.ok(cacheUrls.every((u) => /huggingface\.co|hf\.co/.test(new URL(u).hostname)), `unexpected cache entries: ${cacheUrls.filter((u) => !/huggingface|hf\.co/.test(u))}`);
});

// ---------- 3. XSS through file names and error messages ----------
const PAYLOADS = ['"><img src=x onerror=window.__xss=1>.mp4', '<svg onload=window.__xss=1>.mp4', "'-alert(1)-'.mp4", '../../../etc/passwd.mp4', 'a‮txt.4pm.mp4'];
for (const tool of ['captions', 'upscaler', 'remover']) {
  test(`XSS [${tool}]: hostile file names are shown as text, never executed, and the download name is safe`, async () => {
    const { page } = await recorded(`/${tool}/`);
    const src = tool === 'captions' ? cap.mp4 : tool === 'upscaler' ? up.fps24 : scenes.find((s) => s.name === 'two').file;
    const ext = tool === 'remover' ? '.png' : '.mp4';
    for (const payload of PAYLOADS) {
      const safe = join(OUT, `xss-${Buffer.from(payload).toString('hex').slice(0, 16)}${ext}`); copyFileSync(src, safe);
      await page.evaluate(() => { document.querySelector('#app').dataset.phase = 'idle'; });
      // setInputFiles can only use real paths, so rename inside the page via DataTransfer
      await page.setInputFiles('#file', { name: payload.replace(/\.mp4$/, ext), mimeType: tool === 'remover' ? 'image/png' : 'video/mp4', buffer: readFileSync(safe) });
      await page.waitForSelector(tool === "upscaler" ? "#app[data-phase=\"done\"], #app[data-phase=\"error\"]" : "#app[data-phase=\"ready\"], #app[data-phase=\"error\"]", { timeout: 300_000 });
      assert.equal(await page.evaluate(() => globalThis.__xss), undefined, `script ran for ${payload}`);
      assert.equal(await page.$$eval('img[src="x"], svg[onload]', (e) => e.length), 0, `HTML injected for ${payload}`);
    }
    if (tool === 'remover') { const b = await page.locator('#view').boundingBox(); await page.mouse.click(b.x + b.width * 0.26, b.y + b.height * 0.69); await page.waitForSelector('#app[data-phase="ready"]'); await page.waitForFunction(() => !document.querySelector('#save').disabled); }   // Download is disabled until something is selected
    const dlBtn = tool === 'captions' ? '#dl-srt' : '#save';
    if (tool === 'captions') await page.click('#tab-file');
    const [d] = await Promise.all([page.waitForEvent('download'), page.click(dlBtn)]);
    const name = d.suggestedFilename(); log(`xss-${tool}`, { suggestedFilename: name });
    assert.ok(!/[\\/\u0000-\u001f]/.test(name), `unsafe characters in download name: ${JSON.stringify(name)}`);
  });
}
test('XSS: an error message containing HTML is shown as text (stubbed model throws an HTML payload)', async () => {
  await ctx.context.route('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1', (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: `export const env = {}; export const SamModel = { from_pretrained: async () => { throw new Error('<img src=x onerror=window.__xss=1>'); } }; export const AutoProcessor = { from_pretrained: async () => ({}) };` }), { times: 1 });
  const { page } = await openPage(ctx, '/remover/');
  await page.setInputFiles('#file', scenes.find((s) => s.name === 'two').file);
  await page.waitForSelector('#app[data-phase="error"], #app[data-phase="ready"]', { timeout: 120_000 });
  assert.equal(await page.evaluate(() => globalThis.__xss), undefined);
  assert.equal(await page.$$eval('#error img, #status img', (e) => e.length), 0);
  await ctx.context.unroute('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1').catch(() => {});
});

// ---------- 4. malformed, truncated and hostile files ----------
function truncated(src, frac, name) { const b = readFileSync(src); const f = join(OUT, name); writeFileSync(f, b.subarray(0, Math.floor(b.length * frac))); return f; }
function randomBytes(n, name, header = Buffer.alloc(0)) { const f = join(OUT, name); const b = Buffer.alloc(n); let s = 99; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; b[i] = s >> 16; } writeFileSync(f, Buffer.concat([header, b])); return f; }
const pngBomb = () => { const f = join(OUT, 'png-bomb.png'); const sig = Buffer.from('89504e470d0a1a0a', 'hex'); const ihdr = Buffer.alloc(25); ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4); ihdr.writeUInt32BE(60000, 8); ihdr.writeUInt32BE(60000, 12); ihdr[16] = 8; ihdr[17] = 6; writeFileSync(f, Buffer.concat([sig, ihdr])); return f; };
const BAD = (tool) => tool === 'remover'
  ? [['zero bytes', () => { const f = join(OUT, 'zero.png'); writeFileSync(f, ''); return f; }], ['random bytes .png', () => randomBytes(5000, 'rand.png')], ['truncated JPEG (30%)', () => truncated(join(FX, 'cats.jpg'), 0.3, 'trunc.jpg')], ['PNG claiming 60000x60000', pngBomb], ['text file named .jpg', () => { const f = join(OUT, 'text.jpg'); writeFileSync(f, 'hello'.repeat(500)); return f; }]]
  : [['zero bytes', () => { const f = join(OUT, 'zero.mp4'); writeFileSync(f, ''); return f; }], ['random bytes .mp4', () => randomBytes(20000, 'rand.mp4')], ['random bytes .wav', () => randomBytes(20000, 'rand.wav', Buffer.from('RIFF\u0000\u0000\u0000\u0000WAVEfmt ', 'binary'))], ['truncated MP4 (30%)', () => truncated(tool === 'captions' ? cap.mp4 : up.fps24, 0.3, 'trunc.mp4')], ['truncated MP4 (moov missing)', () => truncated(tool === 'captions' ? cap.mp4 : up.fps24, 0.97, 'trunc97.mp4')], ['text file named .mp4', () => { const f = join(OUT, 'text.mp4'); writeFileSync(f, 'hello'.repeat(500)); return f; }]];
for (const tool of ['captions', 'upscaler', 'remover']) {
  for (const [label, make] of BAD(tool)) {
    test(`malformed [${tool}]: ${label} ends with a clear message, no crash, no uncaught error`, async (t) => {
      const { page, errors } = await recorded(`/${tool}/`);
      let crashed = false; page.on('crash', () => { crashed = true; }); const uncaught = []; page.on('pageerror', (e) => uncaught.push(e.message));
      await page.setInputFiles('#file', make());
      await page.waitForSelector('#app[data-phase="error"], #app[data-phase="done"], #app[data-phase="ready"]', { timeout: 180_000 });
      const phase = await page.getAttribute('#app', 'data-phase'); const msg = phase === 'error' ? await page.textContent('#error') : '';
      t.diagnostic(`${phase}${msg ? ': ' + msg.slice(0, 110) : ''}`);
      log(`malformed-${tool}-${label.replace(/\W+/g, '_')}`, { phase, message: msg.slice(0, 160), crashed, uncaught });
      assert.equal(crashed, false); assert.deepEqual(uncaught, [], 'uncaught exception');
      assert.ok(phase !== 'error' || /\S/.test(msg), 'empty error message');
      assert.ok(await page.isVisible('#zone') || phase !== 'error', 'user can try another file');
    });
  }
}

// ---------- 5. dependencies and licences ----------
test('dependency audit: no known vulnerabilities in packages the site actually ships (npm audit --omit=dev)', (t) => {
  const r = spawnSync('npm', ['audit', '--omit=dev', '--json'], { cwd: ROOT, encoding: 'utf8' });
  let j; try { j = JSON.parse(r.stdout); } catch { t.diagnostic('npm audit could not reach the registry: ' + r.stderr.slice(0, 150)); log('npm-audit', { status: 'could not run' }); return; }
  const v = j.metadata?.vulnerabilities ?? {}; t.diagnostic(`vulnerabilities: ${JSON.stringify(v)}`);
  const all = spawnSync('npm', ['audit', '--json'], { cwd: ROOT, encoding: 'utf8' }); let ja = {}; try { ja = JSON.parse(all.stdout); } catch { /* ignore */ }
  log('npm-audit', { production: v, includingDevTools: ja.metadata?.vulnerabilities ?? null });
  assert.equal((v.high ?? 0) + (v.critical ?? 0), 0, 'high/critical vulnerabilities in production dependencies');
});
test('licences: everything the site ships or downloads allows commercial use', () => {
  const pk = (p) => JSON.parse(readFileSync(join(ROOT, 'node_modules', p, 'package.json'), 'utf8'));
  const shipped = { '@huggingface/transformers (loaded from CDN)': pk('@huggingface/transformers').license, 'onnxruntime-web (inside transformers.js)': pk('onnxruntime-web').license, 'mediabunny (vendored in assets/vendor)': pk('mediabunny').license, 'RNNoise via @jitsi/rnnoise-wasm (vendored)': 'Apache-2.0 wrapper, BSD-3-Clause model' };
  const models = { 'Whisper tiny/base (OpenAI)': 'MIT', 'SlimSAM-77 (Xenova/slimsam-77-uniform)': 'Apache-2.0' };
  log('licences', { libraries: shipped, models });
  for (const [k, v] of Object.entries({ ...shipped, ...models })) assert.ok(/MIT|Apache|MPL|BSD|ISC/i.test(v) && !/GPL|AGPL|NC|non-commercial|CC-BY-NC/i.test(v), `${k}: ${v}`);
});
test('the vendored mediabunny file is exactly the pinned npm version (no tampering, no drift)', () => {
  const a = readFileSync(join(ROOT, 'assets/vendor/mediabunny.min.mjs')), b = readFileSync(join(ROOT, 'node_modules/mediabunny/dist/bundles/mediabunny.min.mjs'));
  assert.ok(a.equals(b), 'assets/vendor/mediabunny.min.mjs differs from node_modules/mediabunny@' + JSON.parse(readFileSync(join(ROOT, 'node_modules/mediabunny/package.json'), 'utf8')).version);
});
test('the vendored RNNoise file is exactly the pinned npm version', () => {
  const a = readFileSync(join(ROOT, 'assets/vendor/rnnoise-sync.js')), b = readFileSync(join(ROOT, 'node_modules/@jitsi/rnnoise-wasm/dist/rnnoise-sync.js'));
  assert.ok(a.equals(b), 'assets/vendor/rnnoise-sync.js differs from the pinned @jitsi/rnnoise-wasm');
});
test('the shipped face model is the MIT-licensed YuNet file and stays small', () => {
  const m = readFileSync(join(ROOT, 'assets/models/yunet.onnx')); assert.equal(m.length, 232589);
  assert.match(readFileSync(join(ROOT, 'assets/models/LICENSE-yunet.txt'), 'utf8'), /MIT/);
});
test('the shipped face-matching model is the Apache-2.0 SFace file', () => {
  const m = readFileSync(join(ROOT, 'assets/models/sface-int8.onnx')); assert.equal(m.length, 9896933);
  assert.match(readFileSync(join(ROOT, 'assets/models/LICENSE-sface.txt'), 'utf8'), /Apache/);
});
test('every external URL the site loads is pinned to an exact version', () => {
  const files = ['assets/workers/whisper.worker.js', 'assets/workers/sam.worker.js', 'assets/workers/face.worker.js', 'assets/lib/ui.js']; const found = [];
  for (const f of files) for (const m of readFileSync(join(ROOT, f), 'utf8').matchAll(/https:\/\/[^\s'"`)]+/g)) found.push(m[0]);
  const jsd = found.filter((u) => u.includes('jsdelivr')); log('external-urls', { urls: [...new Set(found)] });
  assert.ok(jsd.length > 0); jsd.forEach((u) => assert.match(u, /@\d+\.\d+\.\d+/, `unpinned: ${u}`));
});

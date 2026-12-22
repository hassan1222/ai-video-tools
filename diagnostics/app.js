import { renderChrome, $ } from '../assets/lib/ui.js';
import { detectCapabilities, assessSupport } from '../assets/lib/device-capabilities.js';
import { GLUpscaler } from '../assets/lib/gl-upscaler.js';

renderChrome('diagnostics');
const app = $('#app'), tbody = $('#table tbody');
const icon = { pass: ['✓ works', 'ok'], fail: ['✗ no', 'no'], warn: ['! limited', 'warn'] };
let report = {};

const tests = {
  async 'WebGL 2 renders a frame correctly'() {
    const px = new OffscreenCanvas(2, 2); const x = px.getContext('2d'); x.fillStyle = '#ff0000'; x.fillRect(0, 0, 2, 2);
    const gl = new GLUpscaler(4, 4, 0); const out = gl.draw(px, 2, 2); const c = new OffscreenCanvas(4, 4).getContext('2d', { willReadFrequently: true }); c.drawImage(out, 0, 0); const d = c.getImageData(1, 1, 1, 1).data; gl.dispose();
    return d[0] > 200 && d[1] < 60 ? ['pass', 'red in, red out'] : ['fail', `got ${[...d]}`];
  },
  async 'Video encode + decode round trip (WebCodecs)'() {
    if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') return ['fail', 'WebCodecs video missing'];
    const results = [];
    for (const [name, enc, dec] of [['VP9', { codec: 'vp09.00.10.08' }, { codec: 'vp09.00.10.08' }], ['H.264', { codec: 'avc1.42001f', avc: { format: 'annexb' } }, { codec: 'avc1.42001f' }], ['AV1', { codec: 'av01.0.04M.08' }, { codec: 'av01.0.04M.08' }]]) {
      try {
        const cfg = { ...enc, width: 128, height: 72, bitrate: 500_000, framerate: 10 };
        if (!(await VideoEncoder.isConfigSupported(cfg)).supported || !(await VideoDecoder.isConfigSupported(dec)).supported) { results.push(`${name}: not supported`); continue; }
        const chunks = []; let err = null;
        const e = new VideoEncoder({ output: (c) => chunks.push(c), error: (x) => { err = x; } }); e.configure(cfg);
        const cv = new OffscreenCanvas(128, 72), cx = cv.getContext('2d');
        for (let i = 0; i < 6; i++) { cx.fillStyle = `hsl(${i * 40},70%,50%)`; cx.fillRect(0, 0, 128, 72); const f = new VideoFrame(cv, { timestamp: i * 100000 }); e.encode(f, { keyFrame: i === 0 }); f.close(); }
        await e.flush(); e.close(); if (err) throw err;
        let n = 0; const d = new VideoDecoder({ output: (f) => { n++; f.close(); }, error: (x) => { err = x; } }); d.configure(dec);
        for (const c of chunks) d.decode(c); await d.flush(); d.close(); if (err) throw err;
        results.push(n === 6 ? `${name}: ok` : `${name}: ${n}/6 frames`);
      } catch (e) { results.push(`${name}: ${e.message?.slice(0, 40) ?? 'error'}`); }
    }
    const ok = results.filter((r) => r.endsWith(': ok')).length;
    return [ok ? (results.some((r) => r.startsWith('H.264: ok')) ? 'pass' : 'warn') : 'fail', results.join(' · ')];
  },
  async 'Module Web Worker'() {
    const url = URL.createObjectURL(new Blob(['self.onmessage = (e) => postMessage(e.data * 2);'], { type: 'text/javascript' }));
    try { const w = new Worker(url, { type: 'module' }); const r = await new Promise((ok, no) => { w.onmessage = (e) => ok(e.data); w.onerror = (e) => no(new Error(e.message || 'worker error')); w.postMessage(21); setTimeout(() => no(new Error('timeout')), 4000); }); w.terminate(); return r === 42 ? ['pass', 'echo ok'] : ['fail', `got ${r}`]; }
    catch (e) { return ['fail', e.message]; } finally { URL.revokeObjectURL(url); }
  },
  async 'WebAssembly (and SIMD for faster AI)'() { const caps = report.caps; return caps.wasm.supported ? [caps.wasm.simd ? 'pass' : 'warn', `SIMD ${caps.wasm.simd ? 'yes' : 'no'}, threads ${caps.wasm.threads ? 'yes' : 'no (single-threaded)'}`] : ['fail', 'not available']; },
  async 'Save images (canvas → PNG)'() { try { const c = new OffscreenCanvas(8, 8); const g = c.getContext('2d'); g.fillStyle = '#5546f0'; g.fillRect(0, 0, 8, 8); const b = await c.convertToBlob({ type: 'image/png' }); return b.size > 20 ? ['pass', `${b.size} bytes`] : ['fail', 'empty']; } catch (e) { return ['fail', e.message]; } },
  async 'Model cache (Cache Storage)'() { try { const c = await caches.open('diag-test'); await c.put('/x', new Response('ok')); const t = await (await c.match('/x')).text(); await caches.delete('diag-test'); return t === 'ok' ? ['pass', 'read/write ok'] : ['fail', 'mismatch']; } catch (e) { return ['fail', e.message]; } },
  async 'WebGPU (faster captions)'() { const g = report.caps.webgpu; return g.adapter ? ['pass', g.info || 'adapter present'] : ['warn', 'not available: captions run on the CPU']; },
};

async function run() {
  app.dataset.phase = 'running'; tbody.replaceChildren(); report = {};
  report.caps = await detectCapabilities();
  report.verdicts = assessSupport(report.caps);
  const v = $('#verdicts'); v.replaceChildren();
  for (const [tool, label] of [['captions', 'Auto Captions'], ['upscaler', 'Video Upscaler'], ['fps', 'FPS Booster'], ['remover', 'Background Remover'], ['subtitles', 'Burn-in Subtitles']]) {
    const x = report.verdicts[tool], card = document.createElement('div'); card.className = 'vcard';
    card.innerHTML = `<h2></h2><div class="${x.ok ? 'ok' : 'no'}"></div>`;
    card.querySelector('h2').textContent = label; card.querySelector('div').textContent = x.ok ? (x.warnings.length ? '! works, with limits' : '✓ should work') : '✗ will not work here';
    for (const t of [...x.reasons.slice(0, 1), ...x.warnings.slice(0, 2)]) { const p = document.createElement('p'); p.textContent = t; card.append(p); }
    v.append(card);
  }
  report.tests = {};
  for (const [name, fn] of Object.entries(tests)) {
    let r; try { r = await fn(); } catch (e) { r = ['fail', String(e.message || e)]; }
    report.tests[name] = { status: r[0], detail: r[1] };
    const tr = document.createElement('tr'); const [txt, cls] = icon[r[0]];
    tr.innerHTML = '<th></th><td></td><td class="v"></td>'; tr.children[0].textContent = name; tr.children[1].textContent = txt; tr.children[1].className = cls; tr.children[2].textContent = r[1]; tbody.append(tr);
  }
  const c = report.caps;
  report.summary = `${c.userAgent}\nCores ${c.memory.cores} · memory ${c.memory.deviceMemoryGB ?? '?'} GB · WebGL2 ${c.webgl2} · WebGPU ${c.webgpu.adapter} · isolated ${c.wasm.threads}\n` + Object.entries(report.tests).map(([k, t]) => `${t.status.toUpperCase().padEnd(4)} ${k}: ${t.detail}`).join('\n') + '\n' + Object.entries(report.verdicts).map(([k, x]) => `${k}: ${x.ok ? 'OK' : 'BLOCKED - ' + x.reasons[0]}${x.warnings.length ? ' | ' + x.warnings.join(' / ') : ''}`).join('\n');
  app.dataset.phase = 'done';
}
$('#copy').onclick = async () => { const text = JSON.stringify(report, null, 2); const pre = $('#report'); pre.hidden = false; pre.textContent = report.summary + '\n\n' + text; try { await navigator.clipboard.writeText(report.summary + '\n\n' + text); $('#copy').textContent = 'Copied ✓'; } catch { $('#copy').textContent = 'Select the text below and copy it'; } setTimeout(() => ($('#copy').textContent = 'Copy report'), 2500); };
$('#rerun').onclick = run;
run();

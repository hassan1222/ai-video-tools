// Benchmark harness: machine info, memory sampling (JS heap + real browser process RSS), JSON results.
// Memory numbers are ESTIMATES: performance.memory is non-standard and excludes GPU/WASM-external memory; RSS is
// whole-process-tree resident memory as the OS sees it.
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RESULTS = join(fileURLToPath(new URL('.', import.meta.url)), 'results');
mkdirSync(RESULTS, { recursive: true });

/** Resident memory (MB) of the Chromium process tree that uses the given profile directory. */
export function browserRssMb(profileDir) {
  let table;
  try { table = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,args='], { encoding: 'utf8', maxBuffer: 1e7 }).split('\n'); } catch { return NaN; }
  const procs = table.map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map((m) => ({ pid: +m[1], ppid: +m[2], rss: +m[3], args: m[4] }));
  const roots = procs.filter((p) => p.args.includes(`--user-data-dir=${profileDir}`) && !p.args.includes('--type='));
  const keep = new Set(roots.map((p) => p.pid));
  let grew = true;
  while (grew) { grew = false; for (const p of procs) if (!keep.has(p.pid) && keep.has(p.ppid)) { keep.add(p.pid); grew = true; } }
  return procs.filter((p) => keep.has(p.pid)).reduce((n, p) => n + p.rss, 0) / 1024;
}

export async function systemInfo(page) {
  const browser = await page.evaluate(async () => {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    let gpu = null; try { const a = await navigator.gpu?.requestAdapter(); gpu = a ? 'adapter present' : 'no adapter'; } catch { gpu = 'error'; }
    return { userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency, deviceMemoryGB: navigator.deviceMemory ?? null,
      webgl2: !!gl, glRenderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null, webgpu: gpu, webCodecs: typeof VideoEncoder !== 'undefined', crossOriginIsolated };
  });
  return { host: { cpu: os.cpus()[0]?.model, cores: os.cpus().length, ramGB: +(os.totalmem() / 2 ** 30).toFixed(1), platform: `${os.platform()} ${os.release()}`, node: process.version }, browser };
}

/**
 * Run `fn` while sampling memory every `every` ms. Returns { value, ms, peakRssMb, startRssMb, peakHeapMb, samples }.
 */
export async function measure(page, profileDir, fn, { every = 250 } = {}) {
  const samples = [];
  const t0 = Date.now();
  const startRss = browserRssMb(profileDir);
  let stop = false;
  const loop = (async () => {
    while (!stop) {
      const heap = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize / 2 ** 20 : null)).catch(() => null);
      samples.push({ t: Date.now() - t0, rssMb: browserRssMb(profileDir), heapMb: heap });
      await new Promise((r) => setTimeout(r, every));
    }
  })();
  let value, error;
  try { value = await fn(); } catch (e) { error = e; }
  stop = true; await loop;
  const ms = Date.now() - t0;
  const rss = samples.map((s) => s.rssMb).filter(Number.isFinite), heap = samples.map((s) => s.heapMb).filter(Number.isFinite);
  const out = { value, ms, startRssMb: Math.round(startRss), peakRssMb: Math.round(Math.max(startRss, ...rss)), peakHeapMb: heap.length ? Math.round(Math.max(...heap)) : null, samples };
  if (error) throw Object.assign(error, { measurement: out });
  return out;
}

/** Append a named result to results/<run>.json. */
export function record(run, name, data) {
  const file = join(RESULTS, `${run}.json`);
  const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  all[name] = { ...data, samples: undefined, at: new Date().toISOString() };
  writeFileSync(file, JSON.stringify(all, null, 2));
  return all[name];
}
export const round = (n, d = 1) => (Number.isFinite(n) ? +n.toFixed(d) : n);

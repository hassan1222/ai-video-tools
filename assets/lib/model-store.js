// Downloads a model file once, checks it is exactly the file we expect (SHA-256), and keeps it in the browser's cache
// so it is not downloaded again. Nothing is sent anywhere except the model host the page's security policy allows.
const CACHE = 'aft-models-v1';

export class ModelError extends Error { constructor(msg, code) { super(msg); this.name = 'ModelError'; this.code = code; } }

export async function sha256Hex(buf) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** @param {{url:string, sha256:string, size?:number, label?:string}} spec  @returns {Promise<ArrayBuffer>} */
export async function getModelBytes(spec, { onProgress, signal } = {}) {
  let cache = null; try { cache = await caches.open(CACHE); } catch { /* private mode: just download every time */ }
  if (cache) {
    const hit = await cache.match(spec.url).catch(() => null);
    if (hit) {
      const buf = await hit.arrayBuffer();
      if (await sha256Hex(buf) === spec.sha256) { onProgress?.(1, true); return buf; }
      await cache.delete(spec.url);                                  // damaged copy: download again
    }
  }
  let res;
  try { res = await fetch(spec.url, { signal, cache: 'no-store' }); }
  catch (e) { if (e?.name === 'AbortError') throw e; throw new ModelError(`Couldn't download the ${spec.label || 'model'}. It needs an internet connection the first time. Check your connection and try again.`, 'network'); }
  if (!res.ok) throw new ModelError(`Couldn't download the ${spec.label || 'model'} (error ${res.status}). Try again in a minute.`, 'http');
  const total = Number(res.headers.get('content-length')) || spec.size || 0;
  const reader = res.body.getReader(), parts = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    parts.push(value); got += value.length; if (total) onProgress?.(Math.min(1, got / total), false);
  }
  const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  if (await sha256Hex(out.buffer) !== spec.sha256) throw new ModelError(`The downloaded ${spec.label || 'model'} did not match what was expected, so it was not used. Try again.`, 'hash');
  if (cache) { try { await cache.put(spec.url, new Response(out.slice().buffer)); } catch { /* storage full or blocked: fine */ } }
  onProgress?.(1, false);
  return out.buffer;
}

/** Remove every downloaded model (used by tests and the diagnostics page). */
export async function clearModels() { try { return await caches.delete(CACHE); } catch { return false; } }

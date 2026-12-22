// Translates captions with models that run in this browser.
import { createWorker } from './worker.js';
import { route, groupCues, sentences, isPlain, shareOut, tidy } from './translate-plan.js';

class Lane {
  constructor(factory) { this.w = factory(new URL('../workers/translate.worker.js', import.meta.url)); this.wait = new Map(); this.n = 0; this.w.onmessage = ({ data: m }) => { if (m.type === 'download') return this.onDownload?.(m); const p = this.wait.get(m.id); this.wait.delete(m.id); if (m.type === 'error') p?.no(new Error(m.message)); else p?.ok(m.text); }; this.w.onerror = (e) => this.stop(new Error(e.message || 'The translation worker stopped.')); }
  ask(msg) { if (this.dead) return Promise.reject(this.dead); const id = ++this.n; return new Promise((ok, no) => { this.wait.set(id, { ok, no }); this.w.postMessage({ ...msg, id }); }); }
  stop(err = new DOMException('Cancelled', 'AbortError')) { this.dead = err; this.w.terminate(); for (const p of this.wait.values()) p.no(err); this.wait.clear(); }
}
/** Two at once on ordinary computers; each holds its own copy of the model (about 400 MB while it runs). */
export const laneCount = (nav = globalThis.navigator) => (/Android|iPhone|iPad|Mobile/i.test(nav?.userAgent ?? '') || (nav?.hardwareConcurrency ?? 2) < 4 || (nav?.deviceMemory ?? 8) < 4 ? 1 : 2);

/**
 * @param cues [{ start, end, text }]
 * @param o.onDownload ({ loaded, total, step, steps }), o.onProgress (0..1), o.onText (translated cues so far; only in the last step)
 * @returns the same captions with `text` translated and `source` = the original text
 */
export async function translateCues(cues, { from, to, onDownload, onProgress, onText, signal, factory = createWorker } = {}) {
  const steps = route(from, to), groups = groupCues(cues), out = cues.map((c) => ({ ...c, source: c.text }));
  if (!steps.length || !cues.length) return out;
  let texts = groups.map((g) => g.map((i) => cues[i].text.replace(/\s+/g, ' ').trim()).join(' ')); const lanes = Array.from({ length: Math.min(laneCount(), groups.length) }, () => new Lane(factory)), stop = () => lanes.forEach((l) => l.stop());
  signal?.addEventListener('abort', stop, { once: true });
  try {
    for (let s = 0; s < steps.length; s++) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const files = {}; lanes[0].onDownload = (d) => { files[d.file] = d; const v = Object.values(files); onDownload?.({ loaded: v.reduce((n, x) => n + x.loaded, 0), total: v.reduce((n, x) => n + x.total, 0), step: s + 1, steps: steps.length }); };
      await lanes[0].ask({ type: 'load', model: steps[s] }); await Promise.all(lanes.slice(1).map((l) => l.ask({ type: 'load', model: steps[s] })));     // the first one downloads, the others read it from the browser's store
      const next = [], memo = new Map(); let k = 0, done = 0;
      const one = (lane, src) => { if (isPlain(src)) return src; if (!memo.has(src)) memo.set(src, lane.ask({ type: 'run', text: steps[s].prefix + src }).then((t) => tidy(t, src))); return memo.get(src); };
      await Promise.all(lanes.map(async (lane) => {
        while (k < texts.length) {
          const g = k++, parts = []; for (const src of sentences(texts[g])) parts.push(await one(lane, src));
          next[g] = parts.join(to === 'zh' && s === steps.length - 1 ? '' : ' ');
          if (s === steps.length - 1) { const share = shareOut(next[g], groups[g].map((i) => cues[i].text.length)); groups[g].forEach((i, n) => { out[i].text = share[n]; out[i].done = true; }); onText?.(out); }
          onProgress?.((s + ++done / texts.length) / steps.length);
        }
      }));
      texts = next;
    }
    return out;
  } finally { signal?.removeEventListener('abort', stop); lanes.forEach((l) => l.stop()); }
}

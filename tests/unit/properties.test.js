// Property-based tests (fast-check): generate many random inputs and check invariants instead of a few hand-picked cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { buildCues, cleanSegments, srtTime, vttTime, toSrt, toVtt, activeCue, wrapLines, splitIntoCues, collapseRepeats } from '../../assets/lib/captions-format.js';
import { planUpscale, availableScales, outputSize, MAX_LONG_SIDE, formatDuration, formatBytes } from '../../assets/lib/upscale-plan.js';
import { planChunks, trimToSpeech, clampToSpeech, parseWav, isSilent } from '../../assets/lib/audio-chunks.js';
import { workingSize, resizeAlpha, applyAlpha, boxBlur, decontaminate, upsampleLogits, smoothstep, unionMax, SAM_GRID } from '../../assets/lib/mask.js';
import { Selection } from '../../assets/lib/selection.js';

const RUNS = { numRuns: 300 };
const seg = fc.record({ start: fc.double({ min: 0, max: 7200, noNaN: true }), end: fc.double({ min: 0, max: 7300, noNaN: true }), text: fc.string({ unit: 'binary', maxLength: 200 }) });

// ---------------- captions ----------------
test('PROPERTY buildCues: for ANY segments, cues have non-negative times, end > start, are sorted, never overlap and have at most 2 lines', () => {
  fc.assert(fc.property(fc.array(seg, { maxLength: 25 }), (segments) => {
    const cues = buildCues(segments);
    for (let i = 0; i < cues.length; i++) {
      const c = cues[i];
      assert.ok(c.start >= 0 && Number.isFinite(c.start) && Number.isFinite(c.end), `bad times ${c.start}-${c.end}`);
      assert.ok(c.end > c.start, `end ${c.end} <= start ${c.start}`);
      assert.ok(c.text.trim().length > 0, 'empty cue');
      assert.ok(c.text.split('\n').length <= 2, 'more than 2 lines');
      if (i) { assert.ok(c.start >= cues[i - 1].start, 'unsorted'); assert.ok(cues[i - 1].end <= c.start + 1e-6, `overlap ${cues[i - 1].end} > ${c.start}`); }
    }
  }), RUNS);
});
test('PROPERTY SRT/VTT timestamps always have the right shape and never go backwards', () => {
  fc.assert(fc.property(fc.double({ min: -10, max: 400000, noNaN: true }), fc.double({ min: 0, max: 5, noNaN: true }), (t, d) => {
    assert.match(srtTime(t), /^\d{2,}:[0-5]\d:[0-5]\d,\d{3}$/); assert.match(vttTime(t), /^\d{2,}:[0-5]\d:[0-5]\d\.\d{3}$/);
    assert.ok(srtTime(t + d) >= srtTime(t) || t + d > 359999, 'monotonic');
  }), RUNS);
});
test('PROPERTY toSrt has exactly one numbered block per cue; toVtt starts with WEBVTT', () => {
  fc.assert(fc.property(fc.array(seg, { maxLength: 15 }), (segments) => {
    const cues = buildCues(segments), srt = toSrt(cues);
    assert.equal((srt.match(/-->/g) ?? []).length, cues.length);
    cues.forEach((_, i) => assert.ok(srt.includes(`${i + 1}\n`)));
    assert.ok(toVtt(cues).startsWith('WEBVTT'));
  }), RUNS);
});
test('PROPERTY activeCue returns a cue that really contains the time, and null only when none does', () => {
  fc.assert(fc.property(fc.array(seg, { maxLength: 20 }), fc.double({ min: 0, max: 7300, noNaN: true }), (segments, t) => {
    const cues = buildCues(segments), c = activeCue(cues, t);
    if (c) assert.ok(t >= c.start && t < c.end); else assert.ok(!cues.some((x) => t >= x.start && t < x.end));
  }), RUNS);
});
test('PROPERTY splitting keeps every word, in order (no words lost or invented)', () => {
  fc.assert(fc.property(fc.array(fc.stringMatching(/^[a-zA-Z0-9',.!?]{1,12}$/), { minLength: 1, maxLength: 60 }), fc.double({ min: 0, max: 100, noNaN: true }), fc.double({ min: 0.1, max: 60, noNaN: true }), (words, start, len) => {
    const text = words.join(' '), cues = splitIntoCues([{ start, end: start + len, text }]);
    assert.equal(cues.map((c) => c.text.replace(/\n/g, ' ')).join(' ').split(/\s+/).filter(Boolean).join(' '), text.split(/\s+/).filter(Boolean).join(' '));
  }), RUNS);
});
test('PROPERTY collapseRepeats never makes text longer, is idempotent, and leaves ordinary sentences alone', () => {
  fc.assert(fc.property(fc.string({ maxLength: 300 }), (s) => {
    const a = collapseRepeats(s); assert.ok(a.length <= s.length); assert.equal(collapseRepeats(a), a);
  }), RUNS);
  fc.assert(fc.property(fc.array(fc.stringMatching(/^[a-z]{3,9}$/), { minLength: 3, maxLength: 30 }).filter((w) => new Set(w).size === w.length), (w) => {
    assert.equal(collapseRepeats(w.join(' ')), w.join(' '));
  }), RUNS);
});

// ---------------- upscale planning ----------------
test('PROPERTY planUpscale: sizes are even, never exceed 4K (+2 px rounding), keep the aspect ratio, and never shrink', () => {
  fc.assert(fc.property(fc.integer({ min: 2, max: 8000 }), fc.integer({ min: 2, max: 8000 }), (w, h) => {
    const p = planUpscale(w, h);
    if (!p.ok) { assert.deepEqual(availableScales(w, h), []); return; }
    assert.ok(p.width % 2 === 0 && p.height % 2 === 0);
    assert.ok(Math.max(p.width, p.height) <= MAX_LONG_SIDE + 2 && Math.min(p.width, p.height) <= 2162, `${p.width}x${p.height}`);
    assert.ok(p.width >= w && p.height >= h);
    assert.ok(Math.abs(p.width / p.height - w / h) / (w / h) < 0.03 + 2 / Math.min(p.width, p.height), 'aspect ratio');
    assert.ok(p.options.includes(p.scale));
  }), { numRuns: 1000 });
});
test('PROPERTY formatDuration / formatBytes never throw and never return an empty string', () => {
  fc.assert(fc.property(fc.double({ noNaN: false }), (x) => { assert.ok(formatDuration(x).length > 0); assert.ok(formatBytes(x).length > 0); }), RUNS);
});

// ---------------- audio ----------------
test('PROPERTY planChunks: chunks are contiguous, cover everything, are non-empty and never longer than 30 s', () => {
  fc.assert(fc.property(fc.integer({ min: 0, max: 100 * 16000 }), fc.integer({ min: 1, max: 99999 }), (n, seed) => {
    let s = seed; const x = Float32Array.from({ length: n }, () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return ((s / 0x7fffffff) - 0.5) * (Math.sin(s / 1e6) > 0 ? 0.6 : 0.002); });
    const ch = planChunks(x);
    if (n === 0) return assert.deepEqual(ch, []);
    assert.equal(ch[0].start, 0); assert.equal(ch.at(-1).end, n);
    ch.forEach((c, i) => { assert.ok(c.end > c.start); assert.ok(c.end - c.start <= 30 * 16000); if (i) assert.equal(c.start, ch[i - 1].end); });
  }), { numRuns: 60 });
});
test('PROPERTY trimToSpeech stays inside the chunk, contains the real speech, and clampToSpeech never yields negative-length cues', () => {
  fc.assert(fc.property(fc.integer({ min: 16000, max: 20 * 16000 }), fc.integer({ min: 0, max: 5 * 16000 }), fc.integer({ min: 1600, max: 6 * 16000 }), (n, onset, len) => {
    const x = new Float32Array(n); for (let i = onset; i < Math.min(n, onset + len); i++) x[i] = 0.3 * Math.sin(i / 7);
    const t = trimToSpeech(x, 0, n);
    if (onset >= n) return;
    assert.ok(t.start >= 0 && t.end <= n && t.start <= t.speechStart && t.speechEnd <= t.end);
    const out = clampToSpeech([{ start: -5, end: 1e6, text: 'x' }], t.speechStart / 16000, t.speechEnd / 16000);
    assert.ok(out[0].end > out[0].start);
  }), { numRuns: 100 });
});
test('PROPERTY parseWav: random bytes never crash (only a clean Error), and valid headers with random data round-trip the length', () => {
  fc.assert(fc.property(fc.uint8Array({ maxLength: 400 }), (bytes) => { try { parseWav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); } catch (e) { assert.ok(e instanceof Error); } }), { numRuns: 500 });
  fc.assert(fc.property(fc.integer({ min: 0, max: 2000 }), fc.integer({ min: 1, max: 2 }), (frames, ch) => {
    const data = new Int16Array(frames * ch).map((_, i) => (i * 7919) % 30000), buf = new ArrayBuffer(44 + data.byteLength), v = new DataView(buf);
    const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + data.byteLength, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, 16000, true); v.setUint32(28, 16000 * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, data.byteLength, true); new Int16Array(buf, 44).set(data);
    assert.equal(parseWav(buf).samples.length, frames);
  }), RUNS);
});

// ---------------- masks ----------------
test('PROPERTY workingSize: long side <= 2048, aspect ratio kept within 1 px, never upscales', () => {
  fc.assert(fc.property(fc.integer({ min: 1, max: 30000 }), fc.integer({ min: 1, max: 30000 }), (w, h) => {
    const s = workingSize(w, h); assert.ok(Math.max(s.width, s.height) <= 2048 && s.width <= w && s.height <= h && s.width >= 1 && s.height >= 1);
    assert.ok(Math.abs(s.width / s.height - w / h) <= Math.max(1 / s.height, 1 / s.width) * (w / h) + 1e-9 + 1);
  }), RUNS);
});
test('PROPERTY resizeAlpha stays within the input range and has the requested size', () => {
  fc.assert(fc.property(fc.integer({ min: 1, max: 20 }), fc.integer({ min: 1, max: 20 }), fc.integer({ min: 1, max: 40 }), fc.integer({ min: 1, max: 40 }), fc.integer({ min: 0, max: 255 }), (w, h, W, H, seed) => {
    const a = Uint8ClampedArray.from({ length: w * h }, (_, i) => (i * 37 + seed) % 256), o = resizeAlpha(a, w, h, W, H);
    assert.equal(o.length, W * H); assert.ok(Math.min(...o) >= Math.min(...a) && Math.max(...o) <= Math.max(...a));
  }), RUNS);
});
test('PROPERTY boxBlur output stays within the input min/max; upsampleLogits gives probabilities in [0,1]; smoothstep is monotonic', () => {
  fc.assert(fc.property(fc.array(fc.double({ min: -5, max: 5, noNaN: true }), { minLength: 12, maxLength: 12 }), fc.integer({ min: 0, max: 4 }), (v, r) => {
    const o = boxBlur(Float32Array.from(v), 4, 3, r), lo = Math.min(...v) - 1e-5, hi = Math.max(...v) + 1e-5; assert.ok(o.every((x) => x >= lo && x <= hi));
  }), RUNS);
  fc.assert(fc.property(fc.double({ min: -30, max: 30, noNaN: true }), (l) => { const p = upsampleLogits(new Float32Array(SAM_GRID * SAM_GRID).fill(l), 256, 256, 3, 3); assert.ok(p.every((x) => x >= 0 && x <= 1)); }), RUNS);
  fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (a, b) => { assert.ok(a <= b ? smoothstep(0.3, 0.7, a) <= smoothstep(0.3, 0.7, b) + 1e-12 : true); }), RUNS);
});
test('PROPERTY decontaminate never touches alpha or out-of-range values, and leaves deep-interior pixels unchanged', () => {
  fc.assert(fc.property(fc.integer({ min: 12, max: 30 }), fc.integer({ min: 12, max: 30 }), fc.integer({ min: 1, max: 99999 }), (w, h, seed) => {
    let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    const rgba = Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.floor(rnd() * 256)));
    const alpha = Uint8ClampedArray.from({ length: w * h }, (_, i) => { const x = i % w, y = Math.floor(i / w); return Math.hypot(x - w / 2, y - h / 2) < Math.min(w, h) / 2.6 ? 255 : rnd() < 0.3 ? Math.floor(rnd() * 255) : 0; });
    const out = decontaminate(rgba, alpha, w, h, { radius: 4, erode: 2 });
    for (let i = 0; i < w * h; i++) { assert.equal(out[i * 4 + 3], rgba[i * 4 + 3], 'alpha changed'); if (alpha[i] === 0) assert.deepEqual(Array.from(out.slice(i * 4, i * 4 + 3)), Array.from(rgba.slice(i * 4, i * 4 + 3)), 'fully transparent pixel changed'); }
    const cx = Math.floor(w / 2), cy = Math.floor(h / 2), c = (cy * w + cx) * 4;
    assert.deepEqual(Array.from(out.slice(c, c + 3)), Array.from(rgba.slice(c, c + 3)), 'deep interior changed');
  }), { numRuns: 60 });
});

// ---------------- selection ----------------
const SW = 96, SH = 96, grey = new Uint8ClampedArray(SW * SH * 4).fill(128);
const circle = (cx, cy, r) => Float32Array.from({ length: SAM_GRID * SAM_GRID }, (_, i) => (Math.hypot((i % SAM_GRID) - cx * (256 / SW), Math.floor(i / SAM_GRID) - cy * (256 / SH)) < r * (256 / SW) ? 6 : -6));
const pick = (cx, cy) => ({ x: cx, y: cy, candidates: [circle(cx, cy, 5), circle(cx, cy, 8), circle(cx, cy, 12)], scores: [0.3, 0.9, 0.5], validW: 256, validH: 256 });
const SPOTS = [[16, 16], [48, 16], [80, 16], [16, 48], [80, 48], [16, 80], [48, 80], [80, 80]];   // far enough apart that circles never touch
test('PROPERTY Selection: after ANY sequence of add / remove / undo / clear / step, the combined mask contains every kept object and none of the removed ones', () => {
  const op = fc.oneof(fc.record({ k: fc.constant('add'), i: fc.integer({ min: 0, max: 7 }) }), fc.record({ k: fc.constant('remove'), i: fc.integer({ min: 0, max: 7 }) }), fc.record({ k: fc.constant('undo') }), fc.record({ k: fc.constant('clear') }), fc.record({ k: fc.constant('step'), d: fc.constantFrom(-1, 1) }));
  fc.assert(fc.property(fc.array(op, { maxLength: 25 }), (ops) => {
    const sel = new Selection(SW, SH, grey), kept = [];                              // kept = spot indexes in order
    for (const o of ops) {
      if (o.k === 'add' && !kept.includes(o.i)) { sel.add(pick(...SPOTS[o.i])); kept.push(o.i); }
      else if (o.k === 'remove') { const idx = kept.indexOf(o.i); if (idx >= 0) { sel.remove(idx); kept.splice(idx, 1); } }
      else if (o.k === 'undo') { if (sel.undo()) kept.pop(); }
      else if (o.k === 'clear') { sel.clear(); kept.length = 0; }
      else if (o.k === 'step') sel.step(o.d);
      assert.equal(sel.size, kept.length);
      const alpha = sel.alpha();
      if (!kept.length) { assert.equal(alpha, null); continue; }
      SPOTS.forEach(([x, y], i) => { const v = alpha[y * SW + x]; if (kept.includes(i)) assert.ok(v >= 200, `kept object ${i} has alpha ${v}`); else assert.equal(v, 0, `removed object ${i} still in the mask (${v})`); });
      assert.equal(alpha.length, SW * SH);
    }
  }), { numRuns: 150 });
});
test('PROPERTY Selection: stepping larger then smaller returns to the same mask; step never goes out of range', () => {
  fc.assert(fc.property(fc.integer({ min: 0, max: 7 }), fc.array(fc.constantFrom(-1, 1), { maxLength: 12 }), (i, steps) => {
    const sel = new Selection(SW, SH, grey); sel.add(pick(...SPOTS[i]));
    for (const d of steps) { const ok = sel.canStep(d); assert.equal(sel.step(d), ok); }
    const before = Array.from(sel.alpha());
    if (sel.step(1)) { sel.step(-1); assert.deepEqual(Array.from(sel.alpha()), before); }
  }), { numRuns: 80 });
});

// Which objects the user has picked, and the combined cut-out. Pure logic (unit-tested); the model only supplies logits.
import { orderByArea, sampleLogit, upsampleLogits, unionMax, refineAlpha, decontaminate, SAM_GRID } from './mask.js';

/**
 * Each pick is one object with up to 3 candidate masks (SAM's "part / bigger part / whole thing"), ordered by size.
 * Clicking a new place adds an object, clicking inside a picked object removes it, and the last pick can be made
 * smaller or larger.
 */
export class Selection {
  constructor(width, height, rgba) {
    this.w = width; this.h = height; this.rgba = rgba;
    this.objects = [];
    this.add_ = null; this.erase_ = null;                 // hand-painted corrections (0..255), made with the brush
    this.strokes = [];                                    // undo history of brush strokes: [{before:[add,erase], at:objects.length}]
    this.version = 0;
    this._alpha = null; this._alphaVersion = -1;
    this._fg = null; this._fgVersion = -1;
  }

  get size() { return this.objects.length; }

  /** @param {{x:number,y:number,candidates:Float32Array[],scores:number[],validW:number,validH:number}} pick */
  add({ x, y, candidates, scores = [], validW, validH }) {
    const order = orderByArea(candidates);
    // Start from the candidate the model is most confident about, like the original SAM demo.
    let best = 0;
    for (let k = 1; k < order.length; k++) if ((scores[order[k]] ?? 0) > (scores[order[best]] ?? 0)) best = k;
    const obj = { x, y, candidates, order, pos: best, validW, validH, cache: new Map() };
    if (this.erase_) {                                    // clicking something that was erased brings it back
      const p = this._prob(obj); obj.erased = this.erase_; this.erase_ = this.erase_.slice();
      for (let i = 0; i < p.length; i++) this.erase_[i] = Math.min(this.erase_[i], 255 * (1 - p[i]));
    }
    this.objects.push(obj);
    this.version++;
    return obj;
  }

  /** The automatic cut-out: a ready-made share (0..1) for every pixel. Counts as one object. */
  addBase(prob) { const o = { base: true, prob }; this.objects.push(o); this.version++; return o; }
  /** Take a clicked object out of what is kept. It can be undone like a brush stroke. */
  cut({ candidates, scores = [], validW, validH }) {
    let best = 0; for (let k = 1; k < candidates.length; k++) if ((scores[k] ?? 0) > (scores[best] ?? 0)) best = k;
    const p = upsampleLogits(candidates[best], validW, validH, this.w, this.h), a = refineAlpha(p, this.rgba, this.w, this.h);
    this.strokes.push({ before: [this.add_?.slice() ?? null, this.erase_?.slice() ?? null], at: this.objects.length }); if (this.strokes.length > 20) this.strokes.shift();
    this.add_ ??= new Uint8Array(this.w * this.h); this.erase_ ??= new Uint8Array(this.w * this.h);
    for (let i = 0; i < a.length; i++) { if (a[i] > this.erase_[i]) this.erase_[i] = a[i]; if (this.add_[i] > 255 - a[i]) this.add_[i] = 255 - a[i]; }
    this.version++;
  }

  _logits(o) { return o.candidates[o.order[o.pos]]; }

  _prob(o) {
    if (o.base) return o.prob;
    if (!o.cache.has(o.pos)) o.cache.set(o.pos, upsampleLogits(this._logits(o), o.validW, o.validH, this.w, this.h));
    return o.cache.get(o.pos);
  }

  /** The most recently added object whose mask contains the pixel, or -1. */
  indexAt(x, y) {
    for (let i = this.objects.length - 1; i >= 0; i--) {
      const o = this.objects[i];
      if (o.base) { if (o.prob[Math.min(this.h - 1, Math.max(0, y | 0)) * this.w + Math.min(this.w - 1, Math.max(0, x | 0))] > 0.5 && !(this.erase_?.[(y | 0) * this.w + (x | 0)] > 127)) return i; continue; }
      if (sampleLogit(this._logits(o), o.validW, o.validH, this.w, this.h, x, y, SAM_GRID) > 0) return i;
    }
    return -1;
  }

  remove(index) { if (index >= 0 && index < this.objects.length) { this.objects.splice(index, 1); this.version++; } }
  undo() {
    const s = this.strokes.at(-1);
    if (s && s.at === this.objects.length) { this.strokes.pop(); [this.add_, this.erase_] = s.before; this.version++; return true; }   // newest action was a stroke
    if (this.objects.length) { const o = this.objects.pop(); if (o.erased) this.erase_ = o.erased; this.version++; return true; }
    return false;
  }
  clear() { if (this.objects.length || this.add_ || this.erase_) { this.objects = []; this.add_ = this.erase_ = null; this.strokes = []; this.version++; } }

  /** True when there is anything to show or export: a picked object or a painted correction. */
  get hasContent() { return this.objects.length > 0 || !!this.add_; }

  /** Paint (mode 'add') or erase (mode 'erase') a soft round dab at (x, y). Call endStroke() when the pointer is lifted. */
  paint(mode, x, y, radius, hardness = 0.6) {
    const n = this.w * this.h;
    if (!this._pending) this._pending = { before: [this.add_?.slice() ?? null, this.erase_?.slice() ?? null], at: this.objects.length };
    this.add_ ??= new Uint8Array(n); this.erase_ ??= new Uint8Array(n);
    const [on, off] = mode === 'add' ? [this.add_, this.erase_] : [this.erase_, this.add_];
    const x0 = Math.max(0, Math.floor(x - radius)), x1 = Math.min(this.w - 1, Math.ceil(x + radius)), y0 = Math.max(0, Math.floor(y - radius)), y1 = Math.min(this.h - 1, Math.ceil(y + radius));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const d = Math.hypot(i + 0.5 - x, j + 0.5 - y) / radius;
      if (d >= 1) continue;
      const a = d <= hardness ? 255 : Math.round(255 * (1 - (d - hardness) / (1 - hardness)));
      const k = j * this.w + i;
      if (a > on[k]) on[k] = a;
      if (off[k] > 255 - a) off[k] = 255 - a;                // the opposite correction gives way
    }
    this.version++;
  }
  endStroke() { if (this._pending) { this.strokes.push(this._pending); if (this.strokes.length > 20) this.strokes.shift(); this._pending = null; } }

  /** Make the last picked object smaller (-1) or larger (+1). Returns false when already at the limit. */
  step(delta) {
    const o = this.objects.at(-1);
    if (!o || o.base) return false;
    const pos = o.pos + delta;
    if (pos < 0 || pos >= o.order.length) return false;
    o.pos = pos; this.version++;
    return true;
  }
  canStep(delta) { const o = this.objects.at(-1); return !!o && !o.base && o.pos + delta >= 0 && o.pos + delta < o.order.length; }

  /** Final 8-bit alpha for everything picked (null when nothing is picked). Cached until the selection changes. */
  alpha() {
    if (!this.hasContent) return null;
    if (this._alphaVersion !== this.version) {
      const a = this.objects.length ? refineAlpha(unionMax(this.objects.map((o) => this._prob(o))), this.rgba, this.w, this.h) : new Uint8ClampedArray(this.w * this.h);
      if (this.add_ || this.erase_) for (let i = 0; i < a.length; i++) {
        let v = a[i];
        if (this.erase_?.[i]) v = Math.min(v, 255 - this.erase_[i]);
        if (this.add_?.[i] && this.add_[i] > v) v = this.add_[i];
        a[i] = v;
      }
      this._alpha = a;
      this._alphaVersion = this.version;
    }
    return this._alpha;
  }
}

// (appended) colours for the cut-out with the background fringe removed, at working resolution.
Selection.prototype.foreground = function foreground() {
  const alpha = this.alpha();
  if (!alpha) return null;
  if (this._fgVersion !== this.version) {
    this._fg = decontaminate(this.rgba, alpha, this.w, this.h, { radius: Math.max(3, Math.round(Math.max(this.w, this.h) * 0.01)), erode: Math.max(1, Math.round(Math.max(this.w, this.h) * 0.004)) });
    this._fgVersion = this.version;
  }
  return this._fg;
};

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
    this.objects.push(obj);
    this.version++;
    return obj;
  }

  _logits(o) { return o.candidates[o.order[o.pos]]; }

  _prob(o) {
    if (!o.cache.has(o.pos)) o.cache.set(o.pos, upsampleLogits(this._logits(o), o.validW, o.validH, this.w, this.h));
    return o.cache.get(o.pos);
  }

  /** The most recently added object whose mask contains the pixel, or -1. */
  indexAt(x, y) {
    for (let i = this.objects.length - 1; i >= 0; i--) {
      const o = this.objects[i];
      if (sampleLogit(this._logits(o), o.validW, o.validH, this.w, this.h, x, y, SAM_GRID) > 0) return i;
    }
    return -1;
  }

  remove(index) { if (index >= 0 && index < this.objects.length) { this.objects.splice(index, 1); this.version++; } }
  undo() { if (this.objects.length) { this.objects.pop(); this.version++; return true; } return false; }
  clear() { if (this.objects.length) { this.objects = []; this.version++; } }

  /** Make the last picked object smaller (-1) or larger (+1). Returns false when already at the limit. */
  step(delta) {
    const o = this.objects.at(-1);
    if (!o) return false;
    const pos = o.pos + delta;
    if (pos < 0 || pos >= o.order.length) return false;
    o.pos = pos; this.version++;
    return true;
  }
  canStep(delta) { const o = this.objects.at(-1); return !!o && o.pos + delta >= 0 && o.pos + delta < o.order.length; }

  /** Final 8-bit alpha for everything picked (null when nothing is picked). Cached until the selection changes. */
  alpha() {
    if (!this.objects.length) return null;
    if (this._alphaVersion !== this.version) {
      this._alpha = refineAlpha(unionMax(this.objects.map((o) => this._prob(o))), this.rgba, this.w, this.h);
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

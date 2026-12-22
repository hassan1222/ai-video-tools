// Turns "faces seen at certain times" into "people": one track per face that keeps appearing. Pure functions (unit tested).
import { iou } from './face-detect.js';
import { cosine, normalize } from './face-align.js';

const centre = (b) => [b.x + b.w / 2, b.y + b.h / 2];
const near = (a, b, reach = 0.75) => { const [ax, ay] = centre(a), [bx, by] = centre(b); return Math.hypot(ax - bx, ay - by) < reach * Math.max(a.w, a.h, b.w, b.h); };

/**
 * @param {{t:number, faces:{x,y,w,h,score}[]}[]} frames in time order
 * @param {{maxGap?:number}} opts a face that is missing for longer than maxGap seconds starts a new track when it comes back
 *   `reach`: how far (in box sizes) the box may jump between two looks
 * @returns {{id:number, samples:{t,x,y,w,h,score}[], first:number, last:number}[]}
 */
export function buildTracks(frames, { maxGap = 1.5, reach = 0.75 } = {}) {
  const tracks = []; let nextId = 1;
  for (const { t, faces } of frames) {
    const open = tracks.filter((k) => t - k.last <= maxGap), used = new Set();
    const pairs = [];
    faces.forEach((f, fi) => open.forEach((k) => {
      const last = k.samples[k.samples.length - 1], o = iou(last, f);
      if (o > 0.15 || near(last, f, reach)) pairs.push({ fi, k, s: o + (near(last, f) ? 0.2 : 0) - 1e-4 * Math.hypot(centre(last)[0] - centre(f)[0], centre(last)[1] - centre(f)[1]) / Math.max(f.w, f.h, 1) });
    }));
    pairs.sort((a, b) => b.s - a.s);
    const taken = new Set();
    for (const p of pairs) {
      if (used.has(p.fi) || taken.has(p.k)) continue;
      used.add(p.fi); taken.add(p.k);
      p.k.samples.push({ t, ...faces[p.fi] }); p.k.last = t;
    }
    faces.forEach((f, fi) => { if (!used.has(fi)) tracks.push({ id: nextId++, samples: [{ t, ...f }], first: t, last: t }); });
  }
  return tracks;
}

/** Drop tracks that are probably false alarms: seen only once or twice in a video. */
export function dropFlicker(tracks, minSamples = 3) { return tracks.filter((k) => k.samples.length >= minSamples); }

/** The face's box at time t (smoothly moved between detections). Null when the face is not on screen. `hold` keeps it a little past the last sighting. */
export function boxAt(track, t, hold = 0.4) {
  const s = track.samples;
  if (t < track.first - hold || t > track.last + hold) return null;
  if (t <= s[0].t) return s[0];
  if (t >= s[s.length - 1].t) return s[s.length - 1];
  let lo = 0, hi = s.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m].t <= t) lo = m; else hi = m; }
  const a = s[lo], b = s[hi], f = (t - a.t) / (b.t - a.t || 1);
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, w: a.w + (b.w - a.w) * f, h: a.h + (b.h - a.h) * f };
}

/** The area to hide at time t: the smooth position joined with the two sightings around it, so a head that turns or moves between looks is still covered. */
export function coverAt(track, t, hold = 0.4) {
  const m = boxAt(track, t, hold); if (!m) return null;
  const s = track.samples; if (t <= s[0].t || t >= s[s.length - 1].t) return m;
  let lo = 0, hi = s.length - 1;
  while (hi - lo > 1) { const k = (lo + hi) >> 1; if (s[k].t <= t) lo = k; else hi = k; }
  const parts = [m, s[lo], s[hi]], x = Math.min(...parts.map((p) => p.x)), y = Math.min(...parts.map((p) => p.y));
  return { x, y, w: Math.max(...parts.map((p) => p.x + p.w)) - x, h: Math.max(...parts.map((p) => p.y + p.h)) - y };
}

/** Make a box a bit bigger so the whole head (and a moving face) is covered. */
export function grow(b, w, h, by = 0.4) {
  const dx = b.w * by, dy = b.h * by * 1.2;
  const x = Math.max(0, b.x - dx), y = Math.max(0, b.y - dy), x2 = Math.min(w, b.x + b.w + dx), y2 = Math.min(h, b.y + b.h + dy);
  return { x, y, w: x2 - x, h: y2 - y };
}

/** True when the two sets of sightings show a face at the same moment, so they cannot be one person. */
function coexist(a, b, tol) {
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    const d = a[i].t - b[j].t;
    if (Math.abs(d) <= tol) return true;
    if (d < 0) i++; else j++;
  }
  return false;
}

/**
 * Put tracks of the same person together. Tracks need `emb` (a unit-length face fingerprint); tracks without one stay alone.
 * Two tracks are never joined if they are on screen at the same time. Returns groups: { ids: trackIds, emb, samples }.
 */
export function groupTracks(tracks, { threshold = 0.65, tol = 0.25 } = {}) {
  let groups = tracks.map((k) => ({ ids: [k.id], emb: k.emb ?? null, n: k.embCount ?? (k.emb ? 1 : 0), samples: [...k.samples].sort((a, b) => a.t - b.t) }));
  for (;;) {
    let best = null;
    for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      const a = groups[i], b = groups[j]; if (!a.emb || !b.emb) continue;
      const c = cosine(a.emb, b.emb); if (c < threshold || (best && c <= best.c)) continue;
      if (coexist(a.samples, b.samples, tol)) continue;
      best = { i, j, c };
    }
    if (!best) break;
    const a = groups[best.i], b = groups[best.j];
    const emb = normalize(a.emb.map((x, k) => x * a.n + b.emb[k] * b.n));
    const merged = { ids: [...a.ids, ...b.ids], emb, n: a.n + b.n, samples: [...a.samples, ...b.samples].sort((x, y) => x.t - y.t) };
    groups = groups.filter((_, k) => k !== best.i && k !== best.j); groups.push(merged);
  }
  return groups.map((g) => ({ ids: g.ids, emb: g.emb, samples: g.samples }));
}

/** Time ranges where a group is on screen (sightings closer than `gap` seconds are one range). */
export function rangesOf(samples, gap = 1.5) {
  const out = [];
  for (const s of samples) { const r = out[out.length - 1]; if (r && s.t - r[1] <= gap) r[1] = Math.max(r[1], s.t); else out.push([s.t, s.t]); }
  return out;
}

// Automatic subject detection for the background remover. The AI is asked about a grid of spots in the photo; this decides which of
// the answers are "the thing the photo is about" (pure logic, unit-tested; the model only supplies masks).
import { SAM_GRID } from './mask.js';

/** Spots to ask about, as fractions of the picture: a 3x3 grid, middle first. */
export const AUTO_POINTS = [[0.5, 0.5], [0.5, 0.3], [0.5, 0.7], [0.3, 0.5], [0.7, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7], [0.15, 0.5], [0.85, 0.5], [0.5, 0.15], [0.5, 0.85]];

/** Facts about one candidate mask over the valid part of the 256-grid. */
export function maskStats(logits, validW, validH) {
  const gw = Math.min(SAM_GRID, Math.max(1, Math.round(validW))), gh = Math.min(SAM_GRID, Math.max(1, Math.round(validH)));
  let n = 0, sx = 0, sy = 0, edge = 0, edgeCells = 0;
  const side = [0, 0, 0, 0];                                // how many cells of the top / bottom / left / right edge are inside the mask
  const bits = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const on = logits[y * SAM_GRID + x] > 0, border = x === 0 || y === 0 || x === gw - 1 || y === gh - 1;
    if (border) edgeCells++;
    if (on) { n++; sx += x; sy += y; bits[y * gw + x] = 1; if (border) edge++; if (y === 0) side[0]++; if (y === gh - 1) side[1]++; if (x === 0) side[2]++; if (x === gw - 1) side[3]++; }
  }
  const sides = [side[0] / gw, side[1] / gw, side[2] / gh, side[3] / gh].filter((f) => f > 0.25).length;
  const area = n / (gw * gh);
  return { sides, area, cx: n ? sx / n / gw : 0.5, cy: n ? sy / n / gh : 0.5, border: edgeCells ? edge / edgeCells : 0, bits, gw, gh, n };
}

const overlap = (a, b) => { let i = 0; for (let k = 0; k < a.bits.length; k++) if (a.bits[k] && b.bits[k]) i++; return i / Math.max(1, Math.min(a.n, b.n)); };

/**
 * @param picks [{candidates:Float32Array[], scores:number[], validW, validH}] one per asked spot
 * @returns indexes of picks to keep, best first (empty when nothing looks like a clear subject)
 */
export function chooseSubjects(picks, { minArea = 0.012, maxArea = 0.85, minScore = 0.6, maxBorder = 0.3 } = {}) {
  const info = [];
  picks.forEach((p, index) => {
    // For each spot take the best-scoring candidate that could be a subject (not the whole photo, not the backdrop that wraps around it).
    let best = null;
    p.candidates.forEach((m, k) => {
      const st = maskStats(m, p.validW, p.validH), score = p.scores[k] ?? 0;
      if (score < minScore || st.area < minArea || st.area > maxArea || st.border > maxBorder || st.sides >= 3) return;
      if (!best || score > best.score) best = { index, k, st, score };
    });
    if (!best) return;
    const centre = 1 - Math.min(1, Math.hypot(best.st.cx - 0.5, best.st.cy - 0.5) / 0.7);
    best.rank = best.score * (0.55 + 0.45 * centre) * (0.6 + 0.4 * Math.min(1, best.st.area / 0.15));
    info.push(best);
  });
  info.sort((a, b) => b.rank - a.rank || a.index - b.index);
  const chosen = [];
  for (const c of info) {
    if (chosen.some((k) => overlap(k.st, c.st) > 0.5)) continue;                       // the same object seen from another spot
    if (chosen.length && (c.score < 0.88 || c.st.area < 0.03)) continue;                // extra objects must be clear and not tiny
    chosen.push(c);
    if (chosen.length >= 3) break;
  }
  return chosen.map((c) => c.index);   // (the candidate to show first is picked by Selection.add: the most confident one)
}

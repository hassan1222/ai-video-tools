// Draws one subtitle onto a 2D canvas. The SAME code draws the live preview and every frame of the exported video,
// so what you see in the preview is what is burned in. Layout (`layoutCaption`) is pure and unit-tested.

export const FONT_STACK = 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", "Noto Sans", "Noto Sans Arabic", "Noto Sans CJK SC", Arial, sans-serif';

export const SIZES = { small: 0.045, medium: 0.06, large: 0.08 };       // font size as a fraction of the reference height
export const POSITIONS = ['bottom', 'middle', 'top'];
export const LOOKS = ['outline', 'yellow', 'box'];
export const DEFAULT_STYLE = { size: 'medium', position: 'bottom', look: 'outline' };

/** Font size in px for a frame. Reference = the shorter of the height and 3/4 of the width, so portrait video is not tiny and wide video not huge. */
export function fontPx(w, h, size = 'medium') {
  return Math.max(12, Math.round(Math.min(h, w * 0.75) * (SIZES[size] ?? SIZES.medium)));
}

const NO_SPACE_SCRIPT = /[぀-ヿ㐀-鿿가-힯฀-๿]/;   // Japanese, Chinese, Korean, Thai: no spaces between words
export const isRtl = (t) => /[֐-ࣿיִ-﷿ﹰ-﻿]/.test(t);

/** Greedy word wrap with a measuring function. Breaks inside a word only when a single word is wider than the line (or for scripts without spaces). */
export function wrapText(measure, text, maxWidth) {
  const flat = text.replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (!flat) return [];
  const tokens = NO_SPACE_SCRIPT.test(flat) ? Array.from(flat) : flat.split(' ');
  const joiner = NO_SPACE_SCRIPT.test(flat) ? '' : ' ';
  const lines = []; let cur = '';
  const push = () => { if (cur) lines.push(cur.trim()); cur = ''; };
  for (const tok of tokens) {
    const next = cur ? cur + joiner + tok : tok;
    if (measure(next) <= maxWidth) { cur = next; continue; }
    push();
    if (measure(tok) <= maxWidth) { cur = tok; continue; }
    // one very long word: split it by characters
    for (const ch of Array.from(tok)) { const t2 = cur + ch; if (measure(t2) <= maxWidth || !cur) cur = t2; else { push(); cur = ch; } }
  }
  push();
  return lines;
}

/**
 * Where to put the text. Returns { px, lines, lineHeight, x, baselines[], boxes[] }.
 * Three or more lines shrink the text a little (down to 70 %) before giving up, so long captions still fit.
 */
export function layoutCaption(measureAt, text, w, h, style = DEFAULT_STYLE) {
  const maxWidth = w * 0.9;
  let px = fontPx(w, h, style.size), lines = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    lines = wrapText((t) => measureAt(px, t), text, maxWidth);
    if (lines.length <= 2 || px <= fontPx(w, h, style.size) * 0.7) break;
    px = Math.max(10, Math.round(px * 0.9));
  }
  const lineHeight = Math.round(px * 1.25);
  const blockH = lineHeight * lines.length;
  const margin = Math.round(h * 0.07);
  const top = style.position === 'top' ? margin : style.position === 'middle' ? Math.round((h - blockH) / 2) : h - margin - blockH;
  const baselines = lines.map((_, i) => top + Math.round(lineHeight * i + px * 1.0));
  const pad = Math.round(px * 0.25);
  const boxes = lines.map((l, i) => { const lw = measureAt(px, l); return { x: Math.round(w / 2 - lw / 2 - pad), y: top + lineHeight * i, w: Math.round(lw + pad * 2), h: lineHeight }; });
  return { px, lines, lineHeight, x: w / 2, baselines, boxes, top, blockH };
}

/** Draw the caption. `ctx` is a 2D context of a w x h canvas. Draws nothing for empty text. */
export function drawCaption(ctx, text, w, h, style = DEFAULT_STYLE) {
  if (!text || !text.trim()) return;
  const measureAt = (px, t) => { ctx.font = `700 ${px}px ${FONT_STACK}`; return ctx.measureText(t).width; };
  const L = layoutCaption(measureAt, text, w, h, style);
  if (!L.lines.length) return;
  ctx.save();
  ctx.font = `700 ${L.px}px ${FONT_STACK}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'; ctx.miterLimit = 2;
  if (style.look === 'box') {
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    for (const b of L.boxes) { const r = Math.round(L.px * 0.2); ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, r); ctx.fill(); }
    ctx.fillStyle = '#fff';
  } else {
    ctx.fillStyle = style.look === 'yellow' ? '#ffe14a' : '#fff';
    ctx.strokeStyle = '#000'; ctx.lineWidth = Math.max(2, L.px * 0.16);
  }
  L.lines.forEach((line, i) => {
    ctx.direction = isRtl(line) ? 'rtl' : 'ltr';
    if (style.look !== 'box') ctx.strokeText(line, L.x, L.baselines[i]);
    ctx.fillText(line, L.x, L.baselines[i]);
  });
  ctx.restore();
}

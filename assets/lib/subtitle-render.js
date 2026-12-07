// Draws one subtitle onto a 2D canvas. The SAME code draws the live preview and every frame of the exported video,
// so what you see in the preview is what is burned in. Layout (`layoutCaption`) is pure and unit-tested.

export const FONT_STACK = 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", "Noto Sans", "Noto Sans Arabic", "Noto Sans CJK SC", Arial, sans-serif';

export const SIZES = { small: 0.045, medium: 0.06, large: 0.08 };       // font size as a fraction of the reference height
export const POSITIONS = ['bottom', 'middle', 'top'];
export const LOOKS = ['outline', 'yellow', 'box'];
export const ANIMS = ['none', 'highlight', 'line', 'pop', 'fade'];
export const DEFAULT_STYLE = { size: 'medium', position: 'bottom', look: 'outline', anim: 'highlight' };
export const HIGHLIGHT = { outline: '#ffd400', box: '#ffd400', yellow: '#43e0ff' };   // colour of the word being spoken, per look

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

const isSpace = (ch) => /\s/.test(ch);
/** Words of one laid-out line with their character positions: [{ text, from, to }] (UTF-16 offsets into the line). Scripts without spaces: one word per character. */
export function wordSpans(line) {
  const out = [];
  if (NO_SPACE_SCRIPT.test(line)) { let i = 0; for (const ch of line) { if (!isSpace(ch)) out.push({ text: ch, from: i, to: i + ch.length }); i += ch.length; } return out; }
  for (const m of line.matchAll(/\S+/g)) out.push({ text: m[0], from: m.index, to: m.index + m[0].length });
  return out;
}

/**
 * When each word is spoken, relative to the start of the cue. Words are not timed individually by the AI, so the cue's time is shared
 * out by word length, with a little extra after a comma and more after a full stop. Always covers 0..duration without gaps.
 */
export function wordTimings(words, duration) {
  if (!words.length) return [];
  const d = Math.max(0.001, Number(duration) || 0.001);
  const wt = words.map((w) => Math.max(1, Array.from(w).length) + (/[.!?…。！？]["')\]]?$/.test(w) ? 3 : /[,;:，、]["')\]]?$/.test(w) ? 1.5 : 0));
  const sum = wt.reduce((a, b) => a + b, 0); let t = 0;
  return wt.map((x, i) => { const start = t; t = i === wt.length - 1 ? d : t + d * x / sum; return { start, end: t }; });
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOutBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
/** What every word looks like at time t (seconds into the cue). Pure, so the animation can be unit-tested. */
export function frameState(anim, timings, t, dur) {
  let alpha = 1, rise = 0;
  if (anim === 'fade') { const a = clamp01(t / 0.2), b = clamp01((dur - t) / 0.15); alpha = Math.min(a, b); rise = (1 - a) * 0.3; }
  const words = timings.map((w, i) => {
    if (anim === 'highlight') { const hi = t >= w.start && (t < w.end || i === timings.length - 1); return { visible: true, hi, scale: hi ? 1 + 0.12 * clamp01((t - w.start) / 0.08) : 1 }; }
    if (anim === 'line') return { visible: true, hi: true, scale: 0.88 + 0.12 * easeOutBack(clamp01(t / 0.18)) };   // the whole text lights up at once and settles with a small bounce
    if (anim === 'pop') { const age = t - w.start; return { visible: age >= 0, hi: false, scale: age >= 0 && age < 0.2 ? 0.55 + 0.45 * easeOutBack(age / 0.2) : 1 }; }
    return { visible: true, hi: false, scale: 1 };
  });
  return { alpha, rise, words };
}

const layouts = new Map();
/** Layout plus the position of every word, cached per text and size (the same caption is drawn for many frames). */
function layoutWithWords(ctx, text, w, h, style) {
  const key = `${w}x${h}|${style.size}|${style.position}|${text}`;
  let hit = layouts.get(key); if (hit) return hit;
  const measureAt = (px, t) => { ctx.font = `700 ${px}px ${FONT_STACK}`; return ctx.measureText(t).width; };
  const L = layoutCaption(measureAt, text, w, h, style);
  const words = [];
  L.lines.forEach((line, li) => {
    const lw = measureAt(L.px, line), x0 = L.x - lw / 2;
    for (const sp of wordSpans(line)) { const before = measureAt(L.px, line.slice(0, sp.from)), ww = measureAt(L.px, sp.text); words.push({ text: sp.text, line: li, cx: x0 + before + ww / 2 }); }
  });
  hit = { L, words };
  if (layouts.size > 400) layouts.clear();
  layouts.set(key, hit);
  return hit;
}

/**
 * Draw the caption. `ctx` is a 2D context of a w x h canvas. Draws nothing for empty text.
 * `t` / `dur`: seconds into the cue and the cue's length, used by the animations (style.anim). Without them the caption is drawn static.
 */
export function drawCaption(ctx, text, w, h, style = DEFAULT_STYLE, t = null, dur = null) {
  if (!text || !text.trim()) return;
  const { L, words } = layoutWithWords(ctx, text, w, h, style);
  if (!L.lines.length) return;
  let anim = t == null ? 'none' : (style.anim ?? 'none');
  const rtl = isRtl(text);
  if (rtl) anim = anim === 'pop' ? 'fade' : anim === 'highlight' ? 'none' : anim;       // joined scripts cannot be split into separately animated words (the whole-line colour change still works)
  const st = anim === 'none' ? null : frameState(anim, wordTimings(words.map((x) => x.text), dur ?? 1), t, dur ?? 1);
  if (st && st.alpha <= 0) return;
  ctx.save();
  ctx.font = `700 ${L.px}px ${FONT_STACK}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'; ctx.miterLimit = 2;
  if (st) { ctx.globalAlpha = st.alpha; ctx.translate(0, L.px * st.rise); }
  const box = style.look === 'box';
  const base = box ? '#fff' : style.look === 'yellow' ? '#ffe14a' : '#fff';
  const perWord = st && !rtl && (anim === 'highlight' || anim === 'pop' || anim === 'line');
  if (box) {
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    L.boxes.forEach((b, li) => {
      if (perWord && anim === 'pop' && !words.some((x, i) => x.line === li && st.words[i].visible)) return;   // a line's box appears with its first word
      const r = Math.round(L.px * 0.2); ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, r); ctx.fill();
    });
  } else { ctx.strokeStyle = '#000'; ctx.lineWidth = Math.max(2, L.px * 0.16); }
  if (!perWord) {
    ctx.fillStyle = anim === 'line' ? HIGHLIGHT[style.look] ?? HIGHLIGHT.outline : base;
    L.lines.forEach((line, i) => {
      ctx.direction = isRtl(line) ? 'rtl' : 'ltr';
      if (!box) ctx.strokeText(line, L.x, L.baselines[i]);
      ctx.fillText(line, L.x, L.baselines[i]);
    });
  } else {
    const draw = (stroke) => words.forEach((wd, i) => {
      const s = st.words[i]; if (!s.visible) return;
      const y = L.baselines[wd.line];
      ctx.save(); ctx.translate(wd.cx, y - L.px * 0.3); ctx.scale(s.scale, s.scale);
      if (stroke) ctx.strokeText(wd.text, 0, L.px * 0.3);
      else { ctx.fillStyle = s.hi ? HIGHLIGHT[style.look] ?? HIGHLIGHT.outline : base; ctx.fillText(wd.text, 0, L.px * 0.3); }
      ctx.restore();
    });
    if (!box) draw(true);      // all outlines first, so a neighbour's outline never covers a letter
    draw(false);
  }
  ctx.restore();
}

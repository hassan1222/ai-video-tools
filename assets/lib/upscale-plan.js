// Pure planning + formatting helpers for the upscaler.

export const MAX_LONG_SIDE = 3840;  // 4K UHD
export const MAX_SHORT_SIDE = 2160;
export const SCALES = [2, 3, 4];
const TARGET_SHORT_SIDE = 1080;     // auto mode aims for at least Full HD

const even = (n) => Math.max(2, Math.round(n / 2) * 2); // video encoders need even dimensions

export function outputSize(width, height, scale) {
  return { width: even(width * scale), height: even(height * scale) };
}

function fits(width, height, scale) {
  const o = outputSize(width, height, scale);
  return Math.max(o.width, o.height) <= MAX_LONG_SIDE + 2 && Math.min(o.width, o.height) <= MAX_SHORT_SIDE + 2;
}

export const MAX_SCALE = 8;         // beyond this a picture is mostly guesswork; very small sources stop here
export const MIN_FIT_SCALE = 1.1;   // smaller gains are not worth re-encoding

/** The biggest scale that still fits inside 4K UHD (3840x2160, or 2160x3840 for portrait). Not a whole number in general: 1280x720 -> 3, 854x480 -> 4.5. */
export function fitScale(width, height) {
  let s = Math.min(MAX_LONG_SIDE / Math.max(width, height), MAX_SHORT_SIDE / Math.min(width, height), MAX_SCALE);
  s = Math.floor(s * 100 + 1e-6) / 100;
  while (s >= MIN_FIT_SCALE && !fits(width, height, s)) s = Math.round((s - 0.01) * 100) / 100;
  return s >= MIN_FIT_SCALE ? s : null;
}

/** Scales that stay within 4K for this source: 2x, 3x, 4x where they fit, plus the largest one that fits ("4K"). */
export function availableScales(width, height) {
  const out = SCALES.filter((s) => fits(width, height, s));
  const max = fitScale(width, height);
  if (max && !out.includes(max) && max > (out.at(-1) ?? 0)) out.push(max);
  return out;
}

/**
 * Pick the scale automatically. By default the biggest that fits in 4K: people who pick an upscaler want 4K, and a 720p video that
 * stops at 1440p looks like a half-hearted result. `target: 'hd'` (used by the test-suite to keep clips small and fast) aims for
 * Full HD instead. Returns null if nothing fits (already 4K or larger).
 */
export function chooseScale(width, height, { target = globalThis.__planTarget ?? '4k' } = {}) {
  const options = availableScales(width, height);
  if (!options.length) return null;
  if (target !== 'hd') return options.at(-1);
  const whole = options.filter((s) => SCALES.includes(s));
  const short = Math.min(width, height);
  return (whole.find((s) => short * s >= TARGET_SHORT_SIDE) ?? whole.at(-1)) ?? options.at(-1);
}

export function planUpscale(width, height, scale) {
  const options = availableScales(width, height);
  if (!options.length) return { ok: false, reason: 'already-large', options };
  const chosen = scale && options.includes(scale) ? scale : chooseScale(width, height);
  return { ok: true, scale: chosen, options, ...outputSize(width, height, chosen) };
}

/** Sharpening that grows with the scale factor (more upscaling = softer source = more help needed). The sharpen radius follows the scale too (see GLUpscaler). */
export const sharpnessFor = (scale) => (scale <= 2 ? 0.8 : scale <= 3 ? 0.75 : scale <= 4 ? 1.0 : scale <= 5 ? 1.2 : 1.4);   // measured on real photos shrunk and enlarged again (tests/bench/upscale-enhance.mjs)

export function qualityLabel(width, height) {
  const long = Math.max(width, height);
  if (long >= 3800) return '4K';
  if (long >= 2500) return '2.5K';
  if (long >= 1900) return 'Full HD';
  if (long >= 1200) return 'HD';
  return `${Math.min(width, height)}p`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '–';
  const s = Math.round(seconds);
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '–';
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
  if (bytes < 1e9) return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
  return `${(bytes / 1e9).toFixed(2)} GB`;
}

/** Estimated seconds remaining from elapsed wall time and 0..1 progress. null until there is enough signal. */
export function etaSeconds(elapsedSec, progress) {
  if (!(progress > 0.02) || progress >= 1) return null;
  return (elapsedSec / progress) * (1 - progress);
}

/** Why a video cannot be upscaled, in plain words (the old wording called a 3000 px wide video "already 4K"). */
export function noUpscaleMessage(width, height) {
  if (Math.max(width, height) >= 3800) return `This video is already 4K (${width}×${height}), the largest size this tool makes, so there is nothing to upscale.`;
  return `This video is ${width}×${height}. Even 2× would be bigger than 4K (3840×2160), the largest size this tool makes, so it cannot be upscaled.`;
}

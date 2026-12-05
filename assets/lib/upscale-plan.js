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

/** Scales (from 2x, 3x, 4x) that stay within 4K for this source. */
export function availableScales(width, height) {
  return SCALES.filter((s) => fits(width, height, s));
}

/**
 * Pick the scale automatically: the smallest one that reaches Full HD on the short side,
 * or 2x for sources that are already HD, never exceeding 4K. Returns null if nothing fits (already 4K+).
 */
export function chooseScale(width, height) {
  const options = availableScales(width, height);
  if (!options.length) return null;
  const short = Math.min(width, height);
  const reach = options.find((s) => short * s >= TARGET_SHORT_SIDE);
  return reach ?? options[options.length - 1];
}

export function planUpscale(width, height, scale) {
  const options = availableScales(width, height);
  if (!options.length) return { ok: false, reason: 'already-large', options };
  const chosen = scale && options.includes(scale) ? scale : chooseScale(width, height);
  return { ok: true, scale: chosen, options, ...outputSize(width, height, chosen) };
}

/** Light sharpening that grows with the scale factor (more upscaling = softer source = more help needed). */
export const sharpnessFor = (scale) => ({ 2: 0.45, 3: 0.6, 4: 0.75 }[scale] ?? 0.5);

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

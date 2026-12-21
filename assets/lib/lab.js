// sRGB <-> CIE Lab (D65). Used by the colorizer: the model gives colour (a, b); the photo's own lightness (L) is kept.
const WX = 0.95047, WY = 1, WZ = 1.08883, E = 216 / 24389, K = 24389 / 27;
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const f = (t) => (t > E ? Math.cbrt(t) : (K * t + 16) / 116);
const finv = (t) => { const t3 = t * t * t; return t3 > E ? t3 : (116 * t - 16) / K; };

/** r,g,b 0..255 -> [L 0..100, a, b] */
export function rgbToLab(r, g, b) {
  const R = lin(r / 255), G = lin(g / 255), B = lin(b / 255);
  const x = f((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / WX), y = f((0.2126729 * R + 0.7151522 * G + 0.072175 * B) / WY), z = f((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / WZ);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** [L,a,b] -> [r,g,b] 0..255 (clamped) */
export function labToRgb(L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const X = finv(fx) * WX, Y = (L > K * E ? fy ** 3 : L / K) * WY, Z = finv(fz) * WZ;
  const R = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, G = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, B = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
  const c = (v) => Math.max(0, Math.min(255, Math.round(gam(Math.max(0, Math.min(1, v))) * 255)));
  return [c(R), c(G), c(B)];
}

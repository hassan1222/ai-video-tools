// Small audio helpers shared by the audio tools: resampling, sample formats, WAV header, filters, waveform peaks.
// Everything works on mono Float32 audio in the range -1..1 and is written to be run in pieces (streaming), so long files stay light.

/** Streaming linear resampler. Feed it consecutive pieces of one signal; it keeps its position between pieces. */
export class LinearResampler {
  constructor(inRate, outRate) { this.inRate = inRate; this.outRate = outRate; this.step = inRate / outRate; this.pos = 0; this.prev = 0; }
  process(x) {
    if (this.inRate === this.outRate) return x;
    const n = x.length; if (!n) return new Float32Array(0);
    const out = new Float32Array(Math.ceil((n - this.pos) / this.step) + 2);
    let k = 0, p = this.pos;
    while (Math.floor(p) + 1 <= n - 1) {
      const i = Math.floor(p), f = p - i, a = i < 0 ? this.prev : x[i];
      out[k++] = a + (x[i + 1] - a) * f; p += this.step;
    }
    this.pos = p - n; this.prev = x[n - 1];
    return out.subarray(0, k);
  }
}

export const clamp1 = (v) => (v > 1 ? 1 : v < -1 ? -1 : v);
export function float32ToInt16(f) { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = clamp1(f[i]); o[i] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767); } return o; }
export function int16ToFloat32(s) { const o = new Float32Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s[i] / 32768; return o; }

/** 44-byte header of a 16-bit mono PCM WAV file with `samples` samples. */
export function wavHeader(samples, rate = 48000, channels = 1) {
  const dataBytes = samples * 2 * channels, b = new ArrayBuffer(44), v = new DataView(b);
  const s = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2 * channels, true); v.setUint16(32, 2 * channels, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, dataBytes, true);
  return new Uint8Array(b);
}
/** A WAV Blob from pieces of 16-bit samples. Blobs are held by the browser, which can keep them out of the page's memory. */
export const wavBlob = (parts, samples, rate = 48000) => new Blob([wavHeader(samples, rate), ...parts], { type: 'audio/wav' });

/** Second-order filter (RBJ cookbook). type: 'highpass' | 'peaking'. State is kept between calls so pieces join without clicks. */
export class Biquad {
  constructor(type, rate, freq, q = 0.707, gainDb = 0) {
    const w = (2 * Math.PI * freq) / rate, cw = Math.cos(w), sw = Math.sin(w), al = sw / (2 * q), A = 10 ** (gainDb / 40);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
    else { b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A; }
    this.b = [b0 / a0, b1 / a0, b2 / a0]; this.a = [a1 / a0, a2 / a0]; this.z1 = 0; this.z2 = 0;
  }
  process(x) {
    const [b0, b1, b2] = this.b, [a1, a2] = this.a; let z1 = this.z1, z2 = this.z2;
    for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; }
    this.z1 = z1; this.z2 = z2; return x;
  }
}

/** Waveform summary: the biggest absolute value in each of `buckets` equal slices (collected piece by piece). */
export class PeakMeter {
  constructor(totalSamples, buckets = 600) { this.n = buckets; this.per = Math.max(1, totalSamples / buckets); this.peaks = new Float32Array(buckets); this.at = 0; }
  add(x) { for (let i = 0; i < x.length; i++) { const b = Math.min(this.n - 1, Math.floor((this.at + i) / this.per)), a = Math.abs(x[i]); if (a > this.peaks[b]) this.peaks[b] = a; } this.at += x.length; }
}

export const rmsOf = (x) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, x.length)); };
export const dbOf = (v) => 20 * Math.log10(Math.max(v, 1e-9));

// Draws an in-between frame at full size: both neighbours are moved along the motion the AI found on a small copy, then blended.
import { MediaError } from './audio-extract.js';

const VS = `#version 300 es
out vec2 p; void main() { vec2 c = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); p = vec2(c.x, 1.0 - c.y); gl_Position = vec4(c * 2.0 - 1.0, 0, 1); }`;
const FS = `#version 300 es
precision highp float; in vec2 p; out vec4 o;
uniform sampler2D a, b, flow, share; uniform bool mid;
void main() {
  if (!mid) { o = vec4(texture(a, p).rgb, 1); return; }
  vec4 f = texture(flow, p);
  o = vec4(mix(texture(b, p + f.zw).rgb, texture(a, p + f.xy).rgb, texture(share, p).r), 1);
}`;

export class GLWarp {
  /** @param slots how many source frames can wait on the graphics chip at once */
  constructor(width, height, mw, mh, slots) {
    this.canvas = new OffscreenCanvas(width, height); Object.assign(this, { mw, mh });
    const gl = (this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true }));
    if (!gl) throw new MediaError('no-webgl', 'Your browser does not support WebGL 2, which the FPS booster needs. Try the latest Chrome or Edge.');
    if (Math.max(width, height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new MediaError('too-big', 'This video is larger than this device can handle.');
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(`shader: ${gl.getProgramInfoLog(pr)}`);
    gl.useProgram(pr); gl.bindVertexArray(gl.createVertexArray());
    ['a', 'b', 'flow', 'share'].forEach((n, i) => gl.uniform1i(gl.getUniformLocation(pr, n), i));
    this.mid = gl.getUniformLocation(pr, 'mid');
    const tex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    gl.activeTexture(gl.TEXTURE4);              // uploads happen here, away from the four units used for drawing
    this.frames = Array.from({ length: slots }, tex); this.flow = tex(); this.share = tex();
    this.f4 = new Float32Array(mw * mh * 4); this.viewport = [width, height];
  }
  /** Keep source frame number i (it replaces frame i - slots). */
  upload(i, source) { const { gl } = this; gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.frames[i % this.frames.length]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source); }
  /** Draw source frame i, or the moment between i and i+1 when `motion` is given. Returns the canvas (overwritten by the next call). */
  draw(i, motion) {
    const { gl, mw, mh, f4 } = this, n = mw * mh, bind = (u, t) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); };
    if (motion) {
      for (let k = 0; k < n; k++) { f4[k * 4] = motion[k] / mw; f4[k * 4 + 1] = motion[n + k] / mh; f4[k * 4 + 2] = motion[2 * n + k] / mw; f4[k * 4 + 3] = motion[3 * n + k] / mh; }
      bind(4, this.flow); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, mw, mh, 0, gl.RGBA, gl.FLOAT, f4);
      bind(4, this.share); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, mw, mh, 0, gl.RED, gl.FLOAT, motion.subarray(4 * n, 5 * n));
    }
    bind(0, this.frames[i % this.frames.length]); bind(1, this.frames[(i + (motion ? 1 : 0)) % this.frames.length]); bind(2, this.flow); bind(3, this.share);
    gl.uniform1i(this.mid, motion ? 1 : 0); gl.viewport(0, 0, ...this.viewport); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (gl.isContextLost()) throw new MediaError('gpu-lost', 'The graphics chip stopped responding. Close other heavy tabs and try again.');
    return this.canvas;
  }
  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

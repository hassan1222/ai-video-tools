// GPU video-frame upscaler (WebGL2): Lanczos-3 resample followed by a halo-limited sharpen.
// Runs entirely on the GPU, so it is fast enough to process faster than real time.

const VERT = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

// Pass 1: 6x6-tap Lanczos-3 resample. Row 0 of the source texture is the top of the image.
const LANCZOS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uSrcSize;
uniform vec2 uOutSize;
out vec4 o;
float lz(float x) {
  x = abs(x);
  if (x < 1e-4) return 1.0;
  if (x >= 3.0) return 0.0;
  float px = 3.14159265 * x;
  return 3.0 * sin(px) * sin(px / 3.0) / (px * px);
}
void main() {
  vec2 outPx = vec2(gl_FragCoord.x, uOutSize.y - gl_FragCoord.y); // top-left origin, pixel centres
  vec2 src = outPx / uOutSize * uSrcSize - 0.5;
  vec2 base = floor(src);
  vec2 f = src - base;
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  ivec2 hi = ivec2(uSrcSize) - 1;
  for (int j = -2; j <= 3; j++) {
    float wy = lz(float(j) - f.y);
    for (int i = -2; i <= 3; i++) {
      float w = lz(float(i) - f.x) * wy;
      ivec2 q = clamp(ivec2(base) + ivec2(i, j), ivec2(0), hi);
      acc += w * texelFetch(uSrc, q, 0);
      wsum += w;
    }
  }
  o = vec4(clamp(acc.rgb / wsum, 0.0, 1.0), 1.0);
}`;

// Fast path: Lanczos-3 is separable, so resample rows then columns (6 + 6 taps and 12 weight evaluations per pixel instead of
// 36 taps and 72). The intermediate image is kept in 16-bit float so the result matches the single-pass version.
const LZ_FN = `
float lz(float x) {
  x = abs(x);
  if (x < 1e-4) return 1.0;
  if (x >= 3.0) return 0.0;
  float px = 3.14159265 * x;
  return 3.0 * sin(px) * sin(px / 3.0) / (px * px);
}`;
const LANCZOS_H = `#version 300 es
precision highp float;
uniform sampler2D hSrc;
uniform vec2 hSize;
uniform float hOutW;
out vec4 o;
${LZ_FN}
void main() {
  float sx = (gl_FragCoord.x) / hOutW * hSize.x - 0.5;     // output column centre -> source x
  float bx = floor(sx), fx = sx - bx;
  int row = int(gl_FragCoord.y);                               // intermediate row r holds source row r
  int hiX = int(hSize.x) - 1;
  vec4 acc = vec4(0.0); float ws = 0.0;
  for (int i = -2; i <= 3; i++) {
    float w = lz(float(i) - fx);
    acc += w * texelFetch(hSrc, ivec2(clamp(int(bx) + i, 0, hiX), row), 0);
    ws += w;
  }
  o = acc / ws;
}`;
const LANCZOS_V = `#version 300 es
precision highp float;
uniform sampler2D vMid;
uniform float vSrcH;
uniform float vOutH;
out vec4 o;
${LZ_FN}
void main() {
  float oy = vOutH - gl_FragCoord.y;                           // top-left origin, pixel centre
  float sy = oy / vOutH * vSrcH - 0.5;
  float by = floor(sy), fy = sy - by;
  int x = int(gl_FragCoord.x);
  int hiY = int(vSrcH) - 1;
  vec4 acc = vec4(0.0); float ws = 0.0;
  for (int j = -2; j <= 3; j++) {
    float w = lz(float(j) - fy);
    acc += w * texelFetch(vMid, ivec2(x, clamp(int(by) + j, 0, hiY)), 0);
    ws += w;
  }
  o = vec4(clamp(acc.rgb / ws, 0.0, 1.0), 1.0);
}`;

// Pass 2: unsharp mask whose result is clamped to the local min/max, which removes ringing halos.
const SHARPEN = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uAmount;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 hi = textureSize(uTex, 0) - 1;
  vec3 c = texelFetch(uTex, p, 0).rgb;
  vec3 n = texelFetch(uTex, clamp(p + ivec2(0, 1), ivec2(0), hi), 0).rgb;
  vec3 s = texelFetch(uTex, clamp(p + ivec2(0, -1), ivec2(0), hi), 0).rgb;
  vec3 e = texelFetch(uTex, clamp(p + ivec2(1, 0), ivec2(0), hi), 0).rgb;
  vec3 w = texelFetch(uTex, clamp(p + ivec2(-1, 0), ivec2(0), hi), 0).rgb;
  vec3 lo = min(min(min(n, s), min(e, w)), c);
  vec3 up = max(max(max(n, s), max(e, w)), c);
  vec3 blur = (n + s + e + w) * 0.125 + c * 0.5;
  o = vec4(clamp(c + (c - blur) * uAmount * 4.0, lo, up), 1.0);
}`;

// Pass 2 (v2): sharpening that knows how much the picture was enlarged. A 1-pixel unsharp mask (v1) does nothing on a 4x enlargement
// because every edge is already ~4 px wide. Here the blur radius grows with the scale, so edges are really steepened, and the result is
// held between the local minimum and maximum (plus a small allowance) so no bright or dark halos appear. Flat areas and noise are left alone
// by a soft threshold on the detail strength.
const SHARPEN2 = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uAmount;
uniform int uRad;
uniform float uSlack;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 hi = textureSize(uTex, 0) - 1;
  int r = uRad;
  vec3 c  = texelFetch(uTex, p, 0).rgb;
  vec3 n  = texelFetch(uTex, clamp(p + ivec2(0, r), ivec2(0), hi), 0).rgb;
  vec3 s  = texelFetch(uTex, clamp(p + ivec2(0, -r), ivec2(0), hi), 0).rgb;
  vec3 e  = texelFetch(uTex, clamp(p + ivec2(r, 0), ivec2(0), hi), 0).rgb;
  vec3 w  = texelFetch(uTex, clamp(p + ivec2(-r, 0), ivec2(0), hi), 0).rgb;
  vec3 ne = texelFetch(uTex, clamp(p + ivec2(r, r), ivec2(0), hi), 0).rgb;
  vec3 nw = texelFetch(uTex, clamp(p + ivec2(-r, r), ivec2(0), hi), 0).rgb;
  vec3 se = texelFetch(uTex, clamp(p + ivec2(r, -r), ivec2(0), hi), 0).rgb;
  vec3 sw = texelFetch(uTex, clamp(p + ivec2(-r, -r), ivec2(0), hi), 0).rgb;
  vec3 lo = min(min(min(min(n, s), min(e, w)), min(min(ne, nw), min(se, sw))), c);
  vec3 up = max(max(max(max(n, s), max(e, w)), max(max(ne, nw), max(se, sw))), c);
  vec3 blur = (c * 4.0 + (n + s + e + w) * 2.0 + (ne + nw + se + sw)) / 16.0;
  vec3 d = c - blur;
  float strength = dot(abs(d), vec3(0.333));
  float gate = smoothstep(0.004, 0.03, strength);               // leave flat areas and fine noise alone
  vec3 sharp = c + d * uAmount * gate;
  vec3 slack = (up - lo) * uSlack;
  o = vec4(clamp(sharp, lo - slack, up + slack), 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('Shader error: ' + gl.getShaderInfoLog(sh));
  return sh;
}
function program(gl, frag) {
  const pr = gl.createProgram();
  gl.attachShader(pr, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(pr, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.bindAttribLocation(pr, 0, 'p');
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('Link error: ' + gl.getProgramInfoLog(pr));
  return pr;
}

export function webglAvailable() {
  try { return !!new OffscreenCanvas(1, 1).getContext('webgl2'); } catch { return false; }
}

export class GLUpscaler {
  /** @param {number} width output width @param {number} height output height @param {number} sharpness 0..1 */
  constructor(width, height, sharpness = 0.5, { separable = true, enhance = 2, scale = 2 } = {}) {
    this.enhance = enhance; this.scale = scale;
    this.width = width;
    this.height = height;
    this.sharpness = sharpness;
    this.canvas = new OffscreenCanvas(width, height);
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.pLanczos = program(gl, LANCZOS);
    this.pSharpen = program(gl, enhance === 2 ? SHARPEN2 : SHARPEN);
    // The fast path needs to render to float textures; where that is missing, use the single-pass shader.
    this.separable = !!(separable && gl.getExtension('EXT_color_buffer_float'));
    if (this.separable) { this.pH = program(gl, LANCZOS_H); this.pV = program(gl, LANCZOS_V); }
    this.loc = {};

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // one oversized triangle
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const tex = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.srcTex = tex();
    this.midTex = tex();
    gl.bindTexture(gl.TEXTURE_2D, this.midTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.midTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  _ensureHTex(srcH) {
    const gl = this.gl;
    if (this.hTex && this.hH === srcH) return;
    if (!this.hTex) {
      this.hTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.hTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.fboH = gl.createFramebuffer();
    }
    gl.bindTexture(gl.TEXTURE_2D, this.hTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, this.width, srcH, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboH);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.hTex, 0);
    this.hH = srcH;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
  }

  /**
   * Upscale one frame. `source` is any texImage2D source (VideoFrame, canvas, ImageBitmap...).
   * Returns the internal canvas, which is overwritten by the next call.
   */
  draw(source, srcWidth, srcHeight) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);

    const u = (pr, name) => (this.loc[name] ??= gl.getUniformLocation(pr, name));
    if (this.separable) {
      this._ensureHTex(srcHeight);
      // pass A: resample columns (output width x source height) into the float intermediate
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboH);
      gl.viewport(0, 0, this.width, srcHeight);
      gl.useProgram(this.pH);
      gl.uniform1i(u(this.pH, 'hSrc'), 0);
      gl.uniform2f(u(this.pH, 'hSize'), srcWidth, srcHeight);
      gl.uniform1f(u(this.pH, 'hOutW'), this.width);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // pass B: resample rows into the 8-bit image that the sharpen pass reads
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.viewport(0, 0, this.width, this.height);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.hTex);
      gl.useProgram(this.pV);
      gl.uniform1i(u(this.pV, 'vMid'), 1);
      gl.uniform1f(u(this.pV, 'vSrcH'), srcHeight);
      gl.uniform1f(u(this.pV, 'vOutH'), this.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE0);
    } else {
      gl.viewport(0, 0, this.width, this.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.useProgram(this.pLanczos);
      gl.uniform1i(u(this.pLanczos, 'uSrc'), 0);
      gl.uniform2f(u(this.pLanczos, 'uSrcSize'), srcWidth, srcHeight);
      gl.uniform2f(u(this.pLanczos, 'uOutSize'), this.width, this.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, this.midTex);
    gl.useProgram(this.pSharpen);
    gl.uniform1i(u(this.pSharpen, 'uTex'), 0);
    gl.uniform1f(u(this.pSharpen, 'uAmount'), this.sharpness);
    if (this.enhance === 2) {
      gl.uniform1i(u(this.pSharpen, 'uRad'), Math.max(1, Math.round(this.scale * 0.5)));
      gl.uniform1f(u(this.pSharpen, 'uSlack'), 0.12);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

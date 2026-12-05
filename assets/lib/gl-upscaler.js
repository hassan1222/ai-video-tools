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
  constructor(width, height, sharpness = 0.5) {
    this.width = width;
    this.height = height;
    this.sharpness = sharpness;
    this.canvas = new OffscreenCanvas(width, height);
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.pLanczos = program(gl, LANCZOS);
    this.pSharpen = program(gl, SHARPEN);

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

  /**
   * Upscale one frame. `source` is any texImage2D source (VideoFrame, canvas, ImageBitmap...).
   * Returns the internal canvas, which is overwritten by the next call.
   */
  draw(source, srcWidth, srcHeight) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);

    gl.viewport(0, 0, this.width, this.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.useProgram(this.pLanczos);
    gl.uniform1i(gl.getUniformLocation(this.pLanczos, 'uSrc'), 0);
    gl.uniform2f(gl.getUniformLocation(this.pLanczos, 'uSrcSize'), srcWidth, srcHeight);
    gl.uniform2f(gl.getUniformLocation(this.pLanczos, 'uOutSize'), this.width, this.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, this.midTex);
    gl.useProgram(this.pSharpen);
    gl.uniform1i(gl.getUniformLocation(this.pSharpen, 'uTex'), 0);
    gl.uniform1f(gl.getUniformLocation(this.pSharpen, 'uAmount'), this.sharpness);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

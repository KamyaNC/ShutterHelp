// GPU grading: draws a video (or canvas) through the look's 3D LUT with WebGL2.
// One instance renders the live preview; a second, offscreen one renders the saved
// photo at full resolution, so the preview and the photo use the exact same LUT.

const VERT = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 v_uv;
uniform sampler2D u_src;
uniform sampler3D u_lut;
uniform float u_size;
uniform bool u_mirror;
out vec4 o;
void main() {
  vec2 uv = vec2(u_mirror ? 1.0 - v_uv.x : v_uv.x, 1.0 - v_uv.y);
  vec3 c = texture(u_src, uv).rgb;
  // Sample texel centres so 0 and 1 land exactly on the first and last LUT entries.
  vec3 lc = c * ((u_size - 1.0) / u_size) + 0.5 / u_size;
  o = vec4(texture(u_lut, lc).rgb, 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
  return s;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {{supported: boolean, setLut(lut: Uint8Array, size: number): void,
 *   draw(source: HTMLVideoElement|HTMLCanvasElement, opts?: {mirror?: boolean}): boolean,
 *   toBlob(source: HTMLCanvasElement, opts?: {mirror?: boolean, quality?: number}): Promise<Blob>}}
 */
export function createGradeRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return { supported: false, setLut() {}, draw: () => false, toBlob: () => Promise.reject(new Error('no webgl2')) };

  let program;
  try {
    program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('link');
  } catch {
    return { supported: false, setLut() {}, draw: () => false, toBlob: () => Promise.reject(new Error('shader')) };
  }
  gl.useProgram(program);
  const loc = (n) => gl.getUniformLocation(program, n);
  gl.uniform1i(loc('u_src'), 0);
  gl.uniform1i(loc('u_lut'), 1);
  const uSize = loc('u_size');
  const uMirror = loc('u_mirror');

  const src = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, src);
  for (const [k, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ]) gl.texParameteri(gl.TEXTURE_2D, k, v);

  const lutTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_3D, lutTex);
  for (const [k, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE],
  ]) gl.texParameteri(gl.TEXTURE_3D, k, v);
  let hasLut = false;

  const setLut = (lut, size) => {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lutTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, size, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
    gl.uniform1f(uSize, size);
    hasLut = true;
  };

  const draw = (source, { mirror = false } = {}) => {
    const w = source.videoWidth || source.width;
    const h = source.videoHeight || source.height;
    if (!w || !h || !hasLut) return false;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.uniform1i(uMirror, mirror ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  };

  const toBlob = (source, { mirror = false, quality = 0.93 } = {}) =>
    new Promise((resolve, reject) => {
      if (!draw(source, { mirror })) return reject(new Error('Nothing to draw'));
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Capture failed'))), 'image/jpeg', quality);
    });

  return { supported: true, setLut, draw, toBlob };
}

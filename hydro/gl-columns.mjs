// WebGL2 projection of SPH particles: each particle adds m F(R/h) / h^2 (the exact line-of-sight integral of its
// Wendland C2 kernel, tabulated in optics.mjs) to a half-float target at screen resolution, then a second pass
// maps a chosen channel to colour. Mirrors projectColumns() in optics.mjs, which is the tested CPU reference.
import {COLUMN} from './optics.mjs';

const ACC_VS = `#version 300 es
in vec2 corner; in vec3 pos; in vec4 prop; // prop: display h, u, from star B, initial mass fraction
uniform vec3 e1, e2; uniform float extent, mass;
out vec2 q; out vec4 w;
void main(){
  float h = prop.x;
  vec2 c = vec2(dot(e1,pos), dot(e2,pos));
  q = corner * 2.0;                       // offset in units of h, |q| <= 2 inside the support
  vec2 p = (c + corner * 2.0 * h) / extent;
  float k = mass / (h * h);
  w = vec4(k, k * prop.y, k * prop.z, k * prop.w);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const ACC_FS = `#version 300 es
precision highp float;
in vec2 q; in vec4 w; uniform sampler2D table; out vec4 o;
void main(){
  float s = length(q);
  if (s >= 2.0) discard;
  float F = texture(table, vec2(s * 0.5 * (255.0/256.0) + 0.5/256.0, 0.5)).r;
  o = w * F;
}`;
const MAP_VS = `#version 300 es
const vec2 v[3] = vec2[3](vec2(-1,-1), vec2(3,-1), vec2(-1,3));
out vec2 uv;
void main(){ uv = v[gl_VertexID] * 0.5 + 0.5; gl_Position = vec4(v[gl_VertexID], 0, 1); }`;
// mode 0: log column density; 1: log mass-weighted value (channel 1 / channel 0, e.g. temperature);
// 2: fraction (channel / channel 0) in [0,1]; 3: external texture value (photosphere log T_eff), linear in range.
const MAP_FS = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D acc, lut, ext; uniform int mode, chan; uniform vec2 range; uniform float contrast, faint;
out vec4 o;
void main(){
  vec4 a = texture(acc, uv);
  float col = a.r, v = 0.0, mask = 1.0;
  if (mode == 0) v = (log(max(col, 1e-30)) / log(10.0) - range.x) / (range.y - range.x);
  else if (mode == 3) { v = (texture(ext, uv).r - range.x) / (range.y - range.x); mask = texture(ext, uv).r > 0.0 ? 1.0 : 0.0; }
  else {
    float num = chan == 1 ? a.g : chan == 2 ? a.b : a.a;
    float ratio = col > 0.0 ? num / col : 0.0;
    v = mode == 1 ? (log(max(ratio, 1e-30)) / log(10.0) - range.x) / (range.y - range.x) : ratio;
    mask = clamp((log(max(col, 1e-30)) / log(10.0) - faint) * 1.5, 0.0, 1.0);
  }
  v = clamp(mode == 0 ? pow(clamp(v,0.0,1.0), 1.0/contrast) : v, 0.0, 1.0);
  vec3 c = texture(lut, vec2(v * (255.0/256.0) + 0.5/256.0, 0.5)).rgb;
  vec3 bg = vec3(0.027, 0.059, 0.110);
  o = vec4(mix(bg, c, mode == 0 ? step(1e-30, col) * clamp(v*8.0,0.0,1.0) + (1.0 - step(1e-30,col))*0.0 : mask), 1.0);
}`;

function compile(gl, vs, fs) {
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));
  const loc = {};
  const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(prog, i); loc[u.name] = gl.getUniformLocation(prog, u.name); }
  return {prog, loc};
}

/** Returns null when WebGL2 with renderable half-float targets is unavailable. */
export function makeGLColumns() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false});
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
  let acc, map;
  try { acc = compile(gl, ACC_VS, ACC_FS); map = compile(gl, MAP_VS, MAP_FS); } catch (e) { console.warn(e); return null; }
  const tex = (w, h, internal, format, type, data, filter = gl.LINEAR) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const table = tex(256, 1, gl.R32F, gl.RED, gl.FLOAT, new Float32Array(COLUMN), gl.NEAREST);
  // R32F is not filterable everywhere; the table is fine enough that nearest sampling is used.
  const luts = new Map();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const cl = gl.getAttribLocation(acc.prog, 'corner');
  gl.enableVertexAttribArray(cl); gl.vertexAttribPointer(cl, 2, gl.FLOAT, false, 0, 0);
  const inst = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, inst);
  const pl = gl.getAttribLocation(acc.prog, 'pos'), ql = gl.getAttribLocation(acc.prog, 'prop');
  gl.enableVertexAttribArray(pl); gl.vertexAttribPointer(pl, 3, gl.FLOAT, false, 28, 0); gl.vertexAttribDivisor(pl, 1);
  gl.enableVertexAttribArray(ql); gl.vertexAttribPointer(ql, 4, gl.FLOAT, false, 28, 12); gl.vertexAttribDivisor(ql, 1);
  gl.bindVertexArray(null);
  let fbo = null, target = null, size = 0, instances = new Float32Array(0), ext = null, extSide = 0;
  function ensure(s) {
    if (s === size) return;
    size = s; canvas.width = canvas.height = s;
    if (target) gl.deleteTexture(target);
    target = tex(s, s, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null);
    if (!fbo) fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('Half-float target unavailable');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function lut(name, rgb) {
    if (!luts.has(name)) luts.set(name, tex(256, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, rgb, gl.LINEAR));
    return luts.get(name);
  }
  return {
    canvas,
    /** p: {x,y,z,h,u}; origin/tag per particle; hscale converts solver h to display h. */
    accumulate(p, view, {extent, mass, hscale, origin, tag, side}) {
      ensure(Math.max(64, Math.min(1536, side | 0)));
      const n = p.x.length;
      if (instances.length !== 7 * n) instances = new Float32Array(7 * n);
      for (let i = 0; i < n; i++) {
        const o = 7 * i;
        instances[o] = p.x[i]; instances[o + 1] = p.y[i]; instances[o + 2] = p.z[i];
        instances[o + 3] = p.h[i] * hscale; instances[o + 4] = p.u[i]; instances[o + 5] = origin[i]; instances[o + 6] = tag[i];
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, size, size);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(acc.prog);
      gl.uniform3fv(acc.loc.e1, view.e1); gl.uniform3fv(acc.loc.e2, view.e2);
      gl.uniform1f(acc.loc.extent, extent); gl.uniform1f(acc.loc.mass, mass);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, table); gl.uniform1i(acc.loc.table, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, instances, gl.DYNAMIC_DRAW);
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    /** Upload a side x side log10 map (0 = empty) for mode 3. */
    external(values, side) {
      if (!ext || extSide !== side) { if (ext) gl.deleteTexture(ext); ext = tex(side, side, gl.R16F, gl.RED, gl.FLOAT, null); extSide = side; }
      gl.bindTexture(gl.TEXTURE_2D, ext);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, side, side, gl.RED, gl.FLOAT, values);
    },
    /** Draw one colour map of the accumulated columns into the GL canvas, ready for drawImage. */
    map({mode, chan = 1, range, contrast = 1, faint = -3, lutName, lutRGBA}) {
      gl.viewport(0, 0, size, size);
      gl.useProgram(map.prog);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, target); gl.uniform1i(map.loc.acc, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lut(lutName, lutRGBA)); gl.uniform1i(map.loc.lut, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, ext || target); gl.uniform1i(map.loc.ext, 2);
      gl.uniform1i(map.loc.mode, mode); gl.uniform1i(map.loc.chan, chan);
      gl.uniform2f(map.loc.range, range[0], range[1]); gl.uniform1f(map.loc.contrast, contrast); gl.uniform1f(map.loc.faint, faint);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

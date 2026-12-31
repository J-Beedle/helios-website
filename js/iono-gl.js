/* The maps of the ionosphere on the LEO view's globe, drawn by the graphics card (2026-12-31). js/iono-layer.js says what and when; the maps are js/iono-data.js's; the ground's light is
 * js/globe-light.js's and the coastline js/weather-gl.js's.
 *
 *   IonoGL.create(onRestored) → { draw(o) → canvas | null, dead }
 *
 * What lies on the ground, in one pass over the disc: the ground made darker, and the color of the quantity as dense as the scale says. Over it the coastline.
 *   - The values are interpolated, not the colors. A smooth field (the electrons) follows a curve that goes through the number of every cell (WeatherGL.through). D-RAP's map has true edges,
 *     so there the value is the straight line between the cells, as in the Mac app.
 *   - A cell without a number is left clear. For the curve it takes the mean of its neighbors, and is not drawn.
 *   - Two maps may be drawn at once, the old one going and the new one coming.
 */
(function (root) {
  "use strict";
  const GROUND = () => `#version 300 es
  precision highp float;
  uniform highp sampler2D was, now;                       // r: the value; g: 1 where there is one; b: 1 where no data went in
  uniform sampler2D ramp;                                 // the scale's colors, with how dense they lie
  uniform vec3 disc; uniform float height;                // the globe's middle and radius on this canvas (px, y down), and the canvas's height
  uniform vec3 right, down, toward, sun;                  // the camera's axes and the Sun, fixed to the Earth
  uniform vec4 first; uniform vec2 cells;                 // the first cell's longitude and latitude and the steps [°]; how many there are
  uniform vec4 range;                                     // the scale's ends, 1 where it is a logarithm's, and how strong the color is
  uniform vec4 how;                                       // part: how far the new map has come; 1 where the curve is smooth; a value up to which nothing is drawn; how dense cells without data are
  uniform float dim;
  out vec4 color;
  const float PI = 3.14159265358979;
  ${root.GlobeLight.GLSL}
  vec3 smoothed(highp sampler2D t, vec2 p) {              // a cubic B-spline, by four samples
    vec2 i = floor(p - 0.5), f = p - 0.5 - i, f2 = f * f, f3 = f2 * f;
    vec2 a = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, b = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, d = f3 / 6.0, c = 1.0 - a - b - d;
    vec2 g = a + b, h = c + d, u = (i + 0.5 - 1.0 + b / g) / cells, v = (i + 0.5 + 1.0 + d / h) / cells;
    return ((textureLod(t, u, 0.0) * g.x + textureLod(t, vec2(v.x, u.y), 0.0) * h.x) * g.y + (textureLod(t, vec2(u.x, v.y), 0.0) * g.x + textureLod(t, v, 0.0) * h.x) * h.y).rgb;
  }
  vec4 inked(highp sampler2D t, vec2 p) {
    vec3 v = textureLod(t, p / cells, 0.0).rgb;
    float x = how.y > 0.0 ? smoothed(t, p).r : v.r, own = texelFetch(t, ivec2(mod(floor(p.x), cells.x), clamp(floor(p.y), 0.0, cells.y - 1.0)), 0).b;
    float there = smoothstep(0.4, 0.6, v.g) * step(how.z, x);
    x = range.z > 0.0 ? log(max(x, 1e-9) / range.x) / log(range.y / range.x) : (x - range.x) / (range.y - range.x);
    vec4 k = textureLod(ramp, vec2(clamp(x, 0.0, 1.0) * 255.0 / 256.0 + 0.5 / 256.0, 0.5), 0.0);
    float a = k.a * there * mix(1.0, how.w, own);
    return vec4(k.rgb * a, a);
  }
  void main() {
    vec2 q = (vec2(gl_FragCoord.x, height - gl_FragCoord.y) - disc.xy) / disc.z;
    float far = length(q);
    if (far > 1.0) { color = vec4(0.0); return; }
    float w = sqrt(1.0 - far * far);
    vec3 n = q.x * right + q.y * down + w * toward;
    float lat = asin(clamp(n.z, -1.0, 1.0)) * 180.0 / PI, lon = atan(n.y, n.x) * 180.0 / PI, limb = smoothstep(0.0, 0.3, w);
    vec2 p = vec2(mod((lon - first.x) / first.z, cells.x), (lat - first.y) / first.w) + 0.5;
    vec4 c = mix(inked(was, p), inked(now, p), how.x) * range.w * mix(0.5, 1.0, limb);
    float ground = dim * mix(0.4, 1.0, lit(dot(n, sun))) * mix(0.5, 1.0, limb);   // (by night the ground is dark already)
    color = (c + vec4(0.0, 0.0, 0.0, ground) * (1.0 - c.a)) * clamp((1.0 - far) * disc.z + 0.5, 0.0, 1.0);
  }`;
  const NAMES = ["was", "now", "ramp", "disc", "height", "right", "down", "toward", "sun", "first", "cells", "range", "how", "dim"];

  /** The cells without a number filled with the mean of their neighbors, ring by ring: a curve through a hole would spread it over the whole map. */
  function filled(v, nx, ny) {
    let out = v, left = v.reduce((n, x) => n + !Number.isFinite(x), 0);
    if (!left || left === v.length) return left ? new Float32Array(v.length) : v;
    while (left) {
      const from = out; out = Float32Array.from(from);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        if (Number.isFinite(from[j * nx + i])) continue;
        let s = 0, n = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = j + b < 0 || j + b >= ny ? NaN : from[(j + b) * nx + (i + a + nx) % nx]; if (Number.isFinite(x)) { s += x; n++; } }
        if (n) { out[j * nx + i] = s / n; left--; }
      }
    }
    return out;
  }
  /** What the card gets of a map: the value (divided by `per`: it holds no number above 65,504), whether there is one, and whether no data went in. */
  function texels(g, quantity, per, curve) {
    const v = g.values[quantity], full = filled(Float32Array.from(v, x => x / per), g.nx, g.ny), r = curve ? root.WeatherGL.through(full, g.nx, g.ny) : full, out = new Float32Array(4 * v.length);
    for (let i = 0; i < v.length; i++) { out[4 * i] = r[i]; out[4 * i + 1] = Number.isFinite(v[i]) ? 1 : 0; out[4 * i + 2] = g.flag && !g.flag[i] ? 1 : 0; out[4 * i + 3] = 1; }
    return out;
  }

  function create(onRestored) {
    const W = root.WeatherGL; if (!root.GlobeLight || !W) return null;
    const cv = document.createElement("canvas"), kept = new Map();   // "the map's id and quantity", or the scale's table → its texture
    let gl = null, P = null, S = null, full = null, dead = false;
    function start() {
      gl = cv.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
      if (!gl) { dead = true; return false; }
      P = W.program(gl, W.FULL, GROUND(), NAMES, { at: 0 });
      if (!P) { if (gl.isContextLost()) gl = null; else dead = true; return false; }
      S = W.shoreline(gl); gl.useProgram(P.p); ["was", "now", "ramp"].forEach((k, i) => gl.uniform1i(P.at[k], i));
      full = gl.createVertexArray(); gl.bindVertexArray(full); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      return true;
    }
    cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); gl = P = S = full = null; kept.clear(); });
    cv.addEventListener("webglcontextrestored", () => { if (onRestored) onRestored(); });
    function put(unit, key, make) {
      let t = kept.get(key); gl.activeTexture(gl.TEXTURE0 + unit);
      if (!t) t = make(); else kept.delete(key);
      kept.set(key, t); gl.bindTexture(gl.TEXTURE_2D, t);          // (the one used last stands last)
      if (kept.size > 10) { const old = kept.keys().next().value; gl.deleteTexture(kept.get(old)); kept.delete(old); }
    }
    return {
      get canvas() { return cv; }, get dead() { return dead; },
      /** w × h px of the canvas, the globe's middle at (x, y) and r in radius there, px of it to one of the page; V: the view's axes and the Sun, fixed to the Earth. dim: how much darker the ground is made.
       *  map, was: a grid of js/iono-data.js and the one before it, or null; part: how far the new one has come (0 to 1). quantity, scale: { lo, hi, log, table: 256 × RGBA, per, curve, clear }.
       *  strength: of the color; own: how dense cells without data are (1: as the others). shore: { data, strength } or null. */
      draw({ w, h, x, y, r, px, V, map, was, part = 1, quantity, scale, strength = 1, own = 1, dim = 0, shore }) {
        if (dead || (gl && gl.isContextLost()) || (!gl && !start())) return null;
        if (cv.width < w || cv.height < h) { cv.width = Math.max(cv.width, w); cv.height = Math.max(cv.height, h); }
        gl.viewport(0, cv.height - h, w, h); gl.useProgram(P.p); gl.bindVertexArray(full);
        const U = P.at, old = was && was.nx === map.nx && was.ny === map.ny && was.lat0 === map.lat0 && was.lon0 === map.lon0 ? was : null;
        for (const [k, g] of [[0, old || map], [1, map]]) put(k, `${g.source} ${g.time} ${quantity}`, () => W.texture(gl, g.nx, g.ny, gl.RGBA16F, gl.RGBA, gl.FLOAT, texels(g, quantity, scale.per, scale.curve)));
        put(2, scale.table, () => W.texture(gl, 256, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, scale.table, { wrap: gl.CLAMP_TO_EDGE }));
        gl.uniform3f(U.disc, x, y, r); gl.uniform1f(U.height, cv.height); gl.uniform1f(U.dim, dim);
        gl.uniform3fv(U.right, V.right); gl.uniform3fv(U.down, V.down); gl.uniform3fv(U.toward, V.toward); gl.uniform3fv(U.sun, V.sun);
        gl.uniform4f(U.first, map.lon0, map.lat0, map.dlon, map.dlat); gl.uniform2f(U.cells, map.nx, map.ny);
        gl.uniform4f(U.range, scale.lo / scale.per, scale.hi / scale.per, scale.log ? 1 : 0, strength); gl.uniform4f(U.how, old ? part : 1, scale.curve ? 1 : 0, scale.clear === undefined ? -1e9 : scale.clear, own);
        gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (shore && S) S({ cv, full, w, h, x, y, r, px, V, shore });
        return cv;
      },
    };
  }
  root.IonoGL = { create, filled, texels };
})(typeof window === "undefined" ? globalThis : window);

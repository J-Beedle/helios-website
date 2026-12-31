/* The weather on the LEO view's globe, drawn by the graphics card (2026-12-30). js/weather-layer.js says what and when; the data are js/weather-data.js's.
 *
 *   WeatherGL.ground(onRestored) → { draw(o) → canvas | null }
 *     What lies on the ground, in one pass over the disc: the ground made darker, a color for a quantity, the lines of equal pressure, and the clouds; and over the colors
 *     the coastline. js/hsoview.js draws it over the map and under the aurora.
 *   WeatherGL.wind(canvas, onRestored) → { frame(o), still(o), clear(), stats }
 *     The wind as particles with trails, on a canvas of its own over the globe.
 *
 * The trails
 *   - A particle is a place on the ground. It moves with the wind there, along the ground, so nothing special happens at the poles, at 180° or at the edge of the globe.
 *   - A trail is the last PAST places of its particle, kept on the globe and not on the screen: while the globe is turned or zoomed they turn with it. They lie in a
 *     texture of which one row is written every STEP seconds, and the card makes a ribbon of them.
 *   - They are spread evenly over the part of the globe that is seen, by its area on the screen. One lives two to five seconds and comes up elsewhere, so that they do not
 *     gather where the wind flows together.
 *   - The speed on the screen is proportional to the wind's, by the same factor at every height. It grows more slowly than the globe does when the view zooms in. A trail
 *     covers the last second and a half, but at most LONG px: in a jet stream the ground would be all trails.
 *   - Where the reader asked for less motion, still(o) draws lines along the wind instead, each with a head. They do not move.
 *
 * Without WebGL 2 create gives null: the card says so.
 */
(function (root) {
  "use strict";
  const DEG = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const PAST = 32, STEP = 0.046, ACROSS = 1024, MOST = 12288;   // points of a trail, seconds between two of them; particles in a row of the texture, and at most
  /** Pixels a second for 1 m/s on a globe of 450 px in radius: there the picture runs about 32,000 times as fast as the wind. */
  const PACE = 2.3, LONG = 104, paceAt = (r) => PACE * (r / 450) ** 0.4;

  function program(gl, vertex, fragment, names, attributes = {}) {
    const p = gl.createProgram();
    for (const [kind, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const s = gl.createShader(kind); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    for (const [name, at] of Object.entries(attributes)) gl.bindAttribLocation(p, at, name);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.warn("[weather] not drawn by the graphics card:", gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s))); return null; }
    return { p, at: Object.fromEntries(names.map(k => [k, gl.getUniformLocation(p, k)])) };
  }
  function texture(gl, w, h, inside, format, type, data, { wrap = gl.REPEAT, filter = gl.LINEAR, small = false } = {}) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, inside, w, h, 0, format, type, data);
    if (small) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, small ? gl.LINEAR_MIPMAP_LINEAR : filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    return t;
  }

  // ───────────────────────── what lies on the ground ─────────────────────────
  const FULL = `#version 300 es
  in vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }`;
  const GROUND = () => `#version 300 es
  precision highp float;
  uniform highp sampler2D colorA, colorB, lineA, lineB;   // the model's values at the hour before and the hour after: u and v, or one value
  uniform sampler2D cloudA, cloudB, seen, ramp;           // low, middle and high cloud (0 to 1); the satellites' cloud; the scale of colors
  uniform vec3 disc;                                      // the globe's middle and radius on this canvas (px, y down)
  uniform float height, px;                               // px: pixels here to one of the page
  uniform vec3 right, down, toward, sun;                  // the camera's axes and the Sun, fixed to the Earth
  uniform vec2 grid, band;                                // the model's columns and rows; the satellites' picture: its northern edge and its height [°]
  uniform vec3 part;                                      // how far from the first hour to the second: the color's, the clouds', the lines'
  uniform vec4 range;                                     // the scale's ends, 1 where it is a logarithm's, and how strong the color is
  uniform float kind, dim, clouds, seenOn, lines;         // kind: 0 no color, 1 from u and v, 2 from a value
  out vec4 color;
  const float PI = 3.14159265358979;
  ${root.GlobeLight.GLSL}
  /** The grid smoothly between its points (a cubic B-spline, by four samples): at 1° its own squares would show. */
  vec4 smoothed(highp sampler2D t, vec2 p) {
    vec2 i = floor(p - 0.5), f = p - 0.5 - i, f2 = f * f, f3 = f2 * f;
    vec2 a = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, b = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, d = f3 / 6.0, c = 1.0 - a - b - d;
    vec2 g = a + b, h = c + d, u = (i + 0.5 - 1.0 + b / g) / grid, v = (i + 0.5 + 1.0 + d / h) / grid;
    return (textureLod(t, u, 0.0) * g.x + textureLod(t, vec2(v.x, u.y), 0.0) * h.x) * g.y + (textureLod(t, vec2(u.x, v.y), 0.0) * g.x + textureLod(t, v, 0.0) * h.x) * h.y;
  }
  void main() {
    vec2 q = (vec2(gl_FragCoord.x, height - gl_FragCoord.y) - disc.xy) / disc.z;
    float far = length(q);
    if (far > 1.0) { color = vec4(0.0); return; }
    float w = sqrt(1.0 - far * far);
    vec3 n = q.x * right + q.y * down + w * toward;
    float lat = asin(clamp(n.z, -1.0, 1.0)), lon = atan(n.y, n.x), day = dot(n, sun), l = lit(day);
    vec2 cell = vec2(mod(lon / (2.0 * PI), 1.0) * grid.x + 0.5, (0.5 - lat / PI) * (grid.y - 1.0) + 0.5);
    float ground = dim * mix(0.4, 1.0, l);                // (by night the ground is dark already)
    float edge = clamp((1.0 - far) * disc.z + 0.5, 0.0, 1.0), limb = smoothstep(0.0, 0.34, w);   // (toward the edge the air is thicker: what lies on the ground gives way to it)
    vec4 c = vec4(0.0, 0.0, 0.0, ground * mix(0.5, 1.0, limb));
    if (kind > 0.0) {
      vec4 A = smoothed(colorA, cell), B = smoothed(colorB, cell);
      vec2 v = (range.z > 0.0 ? mix(exp2(A), exp2(B), part.x) : mix(A, B, part.x)).rg;   // (a quantity on a logarithm's scale comes as its logarithm: a heavy shower in one place keeps its strength)
      float x = kind < 1.5 ? length(v) : v.r;
      x = range.z > 0.0 ? log(max(x, 1e-12) / range.x) / log(range.y / range.x) : (x - range.x) / (range.y - range.x);
      vec4 k = textureLod(ramp, vec2(clamp(x, 0.0, 1.0) * 255.0 / 256.0 + 0.5 / 256.0, 0.5), 0.0);
      float a = k.a * range.w * mix(0.35, 1.0, limb);
      c = vec4(k.rgb * a, a) + c * (1.0 - a);
    }
    if (clouds > 0.0) {
      float a;
      if (seenOn > 0.0) {
        float y = (band.x - lat * 180.0 / PI) / band.y, size = float(textureSize(seen, 0).x) / (2.0 * PI) / (disc.z * sqrt(max(w, 0.05)));
        a = y < 0.0 || y > 1.0 ? 0.0 : 0.86 * pow(textureLod(seen, vec2(lon / (2.0 * PI) + 0.5, y), max(0.0, log2(size))).r, 1.15) * smoothstep(0.0, 0.03, min(y, 1.0 - y));
      } else {
        vec3 f = clamp(mix(smoothed(cloudA, cell), smoothed(cloudB, cell), part.y).rgb, 0.0, 1.0);
        a = 1.0 - (1.0 - 0.60 * pow(f.r, 1.9)) * (1.0 - 0.66 * pow(f.g, 1.6)) * (1.0 - 0.46 * pow(f.b, 1.8));      // (the lower, the thicker)
      }
      float t = exp(-(day / 0.08) * (day / 0.08));
      vec3 k = mix(vec3(0.27, 0.31, 0.38), vec3(0.97, 0.98, 1.0), l) * vec3(1.0, 1.0 - 0.10 * t, 1.0 - 0.20 * t);
      a *= clouds * mix(0.78, 1.0, l) * mix(0.3, 1.0, limb);
      c = vec4(k * a, a) + c * (1.0 - a);
    }
    if (lines > 0.0) {                                    // one every 4 hPa, thin at any slope; none where they would lie closer than they can be told apart
      float p = mix(smoothed(lineA, cell).r, smoothed(lineB, cell).r, part.z) / 4.0, slope = max(length(vec2(dFdx(p), dFdy(p))), 1e-7), away = abs(fract(p - 0.5) - 0.5) / slope;
      float a = lines * (1.0 - smoothstep(0.1, 0.4 * px + 0.75, away)) * smoothstep(4.0, 10.0, 1.0 / (slope * px)) * limb;
      c = vec4(vec3(0.93, 0.95, 1.0) * a, a) + c * (1.0 - a);
    }
    color = c * edge;
  }`;
  /** A piece of the coastline, from a to b, as a thin ribbon. The pieces go into a picture of their own first, where the strongest of them counts at each point: laid over each other
   *  where they meet, they would make a string of beads of the coast. SHORE lays that picture down. */
  const COAST = `#version 300 es
  precision highp float;
  in vec3 a, b;
  uniform vec3 disc, right, down, toward; uniform vec2 size; uniform float px;
  out vec2 across;
  void main() {
    float s = float(gl_VertexID / 2), side = float(gl_VertexID % 2) * 2.0 - 1.0, w = min(dot(a, toward), dot(b, toward));
    vec2 p = disc.xy + disc.z * vec2(dot(a, right), dot(a, down)), q = disc.xy + disc.z * vec2(dot(b, right), dot(b, down)), d = q - p; float l = length(d);
    d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
    across = vec2(side * (0.45 * px + 0.75), smoothstep(0.02, 0.3, w));
    vec2 at = (mix(p, q, s) + (s * 2.0 - 1.0) * 0.25 * px * d + vec2(-d.y, d.x) * across.x) / size * 2.0 - 1.0;
    gl_Position = w > 0.0 ? vec4(at.x, -at.y, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
  const COAST_INK = `#version 300 es
  precision highp float;
  in vec2 across; uniform float px, strength; out vec4 color;
  void main() { color = vec4(clamp(0.45 * px + 0.5 - abs(across.x), 0.0, 1.0) * across.y * strength); }`;
  const SHORE = `#version 300 es
  precision highp float;
  uniform sampler2D coast; uniform float lift; out vec4 color;
  void main() { float a = texelFetch(coast, ivec2(gl_FragCoord.x, gl_FragCoord.y - lift), 0).r; color = vec4(vec3(0.86, 0.90, 0.98) * a, a); }`;

  // ── near the poles, and at the peaks ──
  /** The model's columns crowd together toward the poles: 1° of longitude is 1.9 km at 89°, while its rows stay 111 km apart, and a field drawn from them has spikes that all point at the
   *  pole. For drawing, each row beyond 60° is therefore averaged along itself, the more the nearer the pole, until its points say no more than the rows do (a box as wide as a row's distance less
   *  a column's, twice; at 60° it is one column and changes nothing). `pair`: the winds u and v, whose directions turn with the longitude: they are averaged as directions in space.
   *  → new grids; the numbers at the pointer are the model's own. */
  function evenly(fields, nx, ny) {
    const out = fields.map(f => Float32Array.from(f)), pair = fields.length === 2, a = new Float64Array(nx), b = new Float64Array(nx), sum = new Float64Array(nx + 1), co = new Float64Array(nx), si = new Float64Array(nx);
    for (let i = 0; i < nx; i++) { co[i] = Math.cos(2 * Math.PI * i / nx); si[i] = Math.sin(2 * Math.PI * i / nx); }
    const upTo = (x) => { const k = Math.floor(x), t = Math.floor(k / nx), i = k - t * nx; return t * sum[nx] + sum[i] + (x - k) * (sum[i + 1] - sum[i]); };   // the sum of a row to the place x of it
    const box = (v, wide) => { for (let i = 0; i < nx; i++) sum[i + 1] = sum[i] + v[i]; for (let i = 0; i < nx; i++) v[i] = (upTo(i + 0.5 + wide / 2) - upTo(i + 0.5 - wide / 2)) / wide; };
    for (let j = 0; j < ny; j++) {
      const lat = Math.PI * (0.5 - j / (ny - 1)), wide = Math.min(nx, 1 / Math.max(Math.cos(lat), 1e-6) - 1), north = lat > 0 ? 1 : -1, o = j * nx;
      if (wide <= 1) continue;
      for (let i = 0; i < nx; i++) {                        // (seen from above a pole, east is (−sin, cos) and outward (cos, sin))
        if (pair) { const u = fields[0][o + i], v = fields[1][o + i]; a[i] = -si[i] * u - north * co[i] * v; b[i] = co[i] * u - north * si[i] * v; } else a[i] = fields[0][o + i];
      }
      box(a, wide); box(a, wide); if (pair) { box(b, wide); box(b, wide); }
      for (let i = 0; i < nx; i++) {
        if (pair) { out[0][o + i] = -si[i] * a[i] + co[i] * b[i]; out[1][o + i] = -north * (co[i] * a[i] + si[i] * b[i]); } else out[0][o + i] = a[i];
      }
    }
    return out;
  }
  /** The numbers from which the shader's smooth curve (a cubic B-spline) goes through every value of the grid. Drawn from the values themselves the curve passes under each peak: the
   *  strongest wind of 2026-12-31 at the ground, 26.6 m/s, had the color of 23. A row closes on itself; beyond a pole the shader repeats the last row. */
  function through(f, nx, ny) {
    const out = new Float32Array(f.length), Z = Math.sqrt(3) - 2, row = new Float64Array(nx), c = new Float64Array(ny), v = new Float64Array(f.length);
    for (let j = 0; j < ny; j++) {                          // v = (c₋₁ + 4 c₀ + c₊₁) / 6, solved for c by one run each way
      const o = j * nx; let s = 0, z = 1;
      for (let k = 0; k < 28; k++) { s += z * f[o + (nx - k) % nx]; z *= Z; }
      row[0] = s; for (let i = 1; i < nx; i++) row[i] = f[o + i] + Z * row[i - 1];
      s = 0; z = 1; for (let k = 0; k < 28; k++) { s += z * row[(nx - 1 + k) % nx]; z *= Z; }
      let last = -Z * s; v[o + nx - 1] = 6 * last; for (let i = nx - 2; i >= 0; i--) { last = Z * (last - row[i]); v[o + i] = 6 * last; }
    }
    const end = 1 / 6, mid = 4 / 6;                         // the columns: three numbers a line, 5/6 at both ends
    for (let j = 0; j < ny; j++) c[j] = end / ((j === 0 || j === ny - 1 ? 5 / 6 : mid) - (j ? end * c[j - 1] : 0));
    for (let i = 0; i < nx; i++) {
      let d = 0;
      for (let j = 0; j < ny; j++) { d = (v[j * nx + i] - (j ? end * d : 0)) * c[j] / end; v[j * nx + i] = d; }
      for (let j = ny - 2; j >= 0; j--) v[j * nx + i] -= c[j] * v[(j + 1) * nx + i];
    }
    for (let k = 0; k < out.length; k++) out[k] = v[k];
    return out;
  }

  /** The coastline over what lies on the ground, for any canvas of WebGL 2 (js/iono-gl.js has one too). → draw({ cv, full: the vertex array of one triangle over all of it, w, h, x, y, r, px, V,
   *  shore: { data, strength } }), with the numbers of ground(…).draw, or null where the graphics card does not take it. */
  function shoreline(gl) {
    const C = program(gl, COAST, COAST_INK, ["disc", "right", "down", "toward", "size", "px", "strength"], { a: 0, b: 1 }), L = program(gl, FULL, SHORE, ["coast", "lift"], { at: 0 });
    let coast = null, sheet = null;                         // coast: { vao, n }; sheet: the coast's own picture
    if (!C || !L) return null;
    return ({ cv, full, w, h, x, y, r, px, V, shore }) => {
      if (!coast || coast.data !== shore.data) {
        coast = { vao: gl.createVertexArray(), n: shore.data.length / 6, data: shore.data };
        gl.bindVertexArray(coast.vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, shore.data, gl.STATIC_DRAW);
        for (const k of [0, 1]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 3, gl.FLOAT, false, 24, 12 * k); gl.vertexAttribDivisor(k, 1); }
      }
      gl.activeTexture(gl.TEXTURE8);
      if (!sheet || sheet.w !== cv.width || sheet.h !== cv.height) {
        if (sheet) { gl.deleteTexture(sheet.t); gl.deleteFramebuffer(sheet.to); }
        sheet = { w: cv.width, h: cv.height, t: texture(gl, cv.width, cv.height, gl.R8, gl.RED, gl.UNSIGNED_BYTE, null, { wrap: gl.CLAMP_TO_EDGE, filter: gl.NEAREST }), to: gl.createFramebuffer() };
        gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.to); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet.t, 0);
      }
      gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.to); gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(C.p); gl.bindVertexArray(coast.vao);
      const Q = C.at; gl.uniform3f(Q.disc, x, y, r); gl.uniform3fv(Q.right, V.right); gl.uniform3fv(Q.down, V.down); gl.uniform3fv(Q.toward, V.toward); gl.uniform2f(Q.size, w, h); gl.uniform1f(Q.px, px); gl.uniform1f(Q.strength, shore.strength);
      gl.enable(gl.BLEND); gl.blendEquation(gl.MAX);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, coast.n);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, cv.height - h, w, h); gl.bindTexture(gl.TEXTURE_2D, sheet.t);
      gl.useProgram(L.p); gl.uniform1i(L.at.coast, 8); gl.uniform1f(L.at.lift, cv.height - h); gl.bindVertexArray(full);
      gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
  }

  const GROUND_NAMES = ["colorA", "colorB", "lineA", "lineB", "cloudA", "cloudB", "seen", "ramp", "disc", "height", "px", "right", "down", "toward", "sun", "grid", "band", "part", "range", "kind", "dim", "clouds", "seenOn", "lines"];

  function ground(onRestored) {
    if (!root.GlobeLight) return null;
    const cv = document.createElement("canvas");
    let gl = null, P = null, S = null, dead = false, tick = 0, disc = null;
    const kept = new Map();                                 // the array a texture is made of → { t, used }
    function start() {
      gl = cv.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
      if (!gl) { dead = true; return false; }
      P = program(gl, FULL, GROUND(), GROUND_NAMES, { at: 0 });
      if (!P) { if (gl.isContextLost()) gl = null; else dead = true; return false; }   // (a lost context comes back, and it is started again then)
      S = shoreline(gl);
      gl.useProgram(P.p);
      disc = gl.createVertexArray(); gl.bindVertexArray(disc);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      ["colorA", "colorB", "lineA", "lineB", "cloudA", "cloudB", "seen", "ramp"].forEach((k, i) => gl.uniform1i(P.at[k], i));
      kept.set("none", { t: texture(gl, 1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)), used: Infinity });
      return true;
    }
    cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); gl = P = S = null; kept.clear(); });
    cv.addEventListener("webglcontextrestored", () => { if (onRestored) onRestored(); });
    /** The texture made of `key`, made once; the eighteen used last stay on the card. */
    function put(unit, key, make) {
      let e = key ? kept.get(key) : kept.get("none");
      gl.activeTexture(gl.TEXTURE0 + unit);
      if (!e) {
        e = { t: make(), used: 0 }; kept.set(key, e);
        if (kept.size > 18) { let old = null; for (const [k, x] of kept) if (x !== e && x.used < tick && (!old || x.used < kept.get(old).used)) old = k; if (old) { gl.deleteTexture(kept.get(old).t); kept.delete(old); } }
      }
      if (e.used !== Infinity) e.used = tick;
      gl.bindTexture(gl.TEXTURE_2D, e.t);
    }
    const logOf = (v, lo) => Float32Array.from(v, x => Math.log2(Math.max(x, lo / 2)));
    /** Made ready for the curve; a field with holes in it stays as it is, for one hole would spread over all of it. */
    const ready = (fs, nx, ny) => (fs.every(f => !f.includes(NaN)) ? evenly(fs, nx, ny).map(f => through(f, nx, ny)) : fs);
    const one = (v, nx, ny, lo) => () => texture(gl, nx, ny, gl.R16F, gl.RED, gl.FLOAT, ready([lo ? logOf(v, lo) : v], nx, ny)[0]);
    const two = (u, v, nx, ny) => () => { [u, v] = ready([u, v], nx, ny); const o = new Float32Array(2 * u.length); for (let i = 0; i < u.length; i++) { o[2 * i] = u[i]; o[2 * i + 1] = v[i]; } return texture(gl, nx, ny, gl.RG16F, gl.RG, gl.FLOAT, o); };
    const three = (a, b, c, nx, ny) => () => { [a, b, c] = [a, b, c].map(f => evenly([f], nx, ny)[0]); const o = new Uint8Array(4 * a.length); for (let i = 0; i < a.length; i++) { o[4 * i] = clamp(2.55 * a[i], 0, 255); o[4 * i + 1] = clamp(2.55 * b[i], 0, 255); o[4 * i + 2] = clamp(2.55 * c[i], 0, 255); } return texture(gl, nx, ny, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, o); };
    return {
      get canvas() { return cv; }, get dead() { return dead; },
      /** w × h px of the canvas, the globe's middle at (x, y) and r in radius there, px of it to one of the page; V: the view's axes and the Sun, fixed to the Earth.
       *  nx, ny: the model's grid; dim: how much darker the ground is made.
       *  color: { pairs: [[u0, u1], [v0, v1]] or [[a0, a1]], part, scale: { lo, hi, log, table: 256 × RGBA }, strength } or null.
       *  clouds: { pairs: three [first, second], part, strength } or { seen: { data, width, height, north, south }, strength } or null.
       *  lines: { pairs: [[p0, p1]] of Pa / 100 − 1,012, part, strength } or null. The second of a pair may be null.
       *  shore: { data: the coastline's pieces, six numbers each, strength } or null. */
      draw({ w, h, x, y, r, px, V, nx, ny, dim = 0, color, clouds, lines, shore }) {
        if (dead || (gl && gl.isContextLost()) || (!gl && !start())) return null;
        tick++;
        if (cv.width < w || cv.height < h) { cv.width = Math.max(cv.width, w); cv.height = Math.max(cv.height, h); }
        gl.viewport(0, cv.height - h, w, h); gl.useProgram(P.p); gl.bindVertexArray(disc);
        const U = P.at, seen = clouds && clouds.seen;
        gl.uniform3f(U.disc, x, y, r); gl.uniform1f(U.height, cv.height); gl.uniform1f(U.px, px); gl.uniform2f(U.grid, nx, ny);
        gl.uniform3fv(U.right, V.right); gl.uniform3fv(U.down, V.down); gl.uniform3fv(U.toward, V.toward); gl.uniform3fv(U.sun, V.sun);
        const K = color && color.pairs;
        for (const k of [0, 1]) put(k, K && (K[0][k] || K[0][0]), K && (K.length === 2 ? two(K[0][k] || K[0][0], K[1][k] || K[1][0], nx, ny) : one(K[0][k] || K[0][0], nx, ny, color.scale.log && color.scale.lo)));
        for (const k of [0, 1]) { const v = lines && (lines.pairs[0][k] || lines.pairs[0][0]); put(2 + k, v, v && one(v, nx, ny)); }
        for (const k of [0, 1]) { const f = clouds && !seen && clouds.pairs.map(p => p[k] || p[0]); put(4 + k, f && f[0], f && three(...f, nx, ny)); }
        put(6, seen && seen.data, () => texture(gl, seen.width, seen.height, gl.R8, gl.RED, gl.UNSIGNED_BYTE, seen.data, { small: true }));
        put(7, color && color.scale.table, () => texture(gl, 256, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, color.scale.table, { wrap: gl.CLAMP_TO_EDGE }));
        gl.uniform3f(U.part, color ? color.part : 0, clouds && !seen ? clouds.part : 0, lines ? lines.part : 0);
        if (color) gl.uniform4f(U.range, color.scale.lo, color.scale.hi, color.scale.log ? 1 : 0, color.strength);
        if (seen) gl.uniform2f(U.band, seen.north, seen.north - seen.south);
        gl.uniform1f(U.kind, K ? K.length === 2 ? 1 : 2 : 0); gl.uniform1f(U.dim, dim); gl.uniform1f(U.clouds, clouds ? clouds.strength : 0); gl.uniform1f(U.seenOn, seen ? 1 : 0); gl.uniform1f(U.lines, lines ? lines.strength : 0);
        gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (shore && S) S({ cv, full: disc, w, h, x, y, r, px, V, shore });
        return cv;
      },
    };
  }

  // ───────────────────────── the wind ─────────────────────────
  const RIBBON = `#version 300 es
  precision highp float; precision highp int;
  in vec4 now;                                              // where the particle is, and the wind's speed there [m/s]
  in vec2 its;                                              // how many places it has behind it; its strength
  uniform highp sampler2D past;
  uniform vec3 right, down, toward;
  uniform vec4 disc;                                        // the globe's middle and radius (px of the canvas), and px to one of the page
  uniform vec2 size;
  uniform int head, heads;                                  // the row written last; 1: a line has a head (still lines)
  uniform float since;                                      // the time since then, 0 to 1 of a step
  out vec2 across; out vec2 way; out float speed;
  vec4 place(int k) {
    k = min(k, int(its.x));
    return k <= 0 ? now : texelFetch(past, ivec2(gl_InstanceID % ${ACROSS}, (gl_InstanceID / ${ACROSS}) * ${PAST} + (head - k + 1 + ${2 * PAST}) % ${PAST}), 0);
  }
  vec2 on(vec3 p) { return disc.xy + disc.z * vec2(dot(p, right), dot(p, down)); }
  void main() {
    int i = gl_VertexID / 2, k = heads > 0 ? (i < 3 ? (i + 1) / 2 * 3 : i + 1) : i;          // a head: 0 at its tip, 3 and 3 at its foot, then the line
    float side = float(gl_VertexID % 2) * 2.0 - 1.0;
    vec4 a = place(k), b = place(max(k - 1, 0)), c = place(k + 1);
    vec2 d = on(b.xyz) - on(c.xyz);
    float l = length(d), w = dot(a.xyz, toward), n = max(min(its.x, ${PAST - 1}.0), 1.0), t = k == 0 ? 0.0 : clamp((float(k) - 1.0 + since) / n, 0.0, 1.0);
    d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
    speed = a.w;
    float thick = heads > 0 ? (i == 0 ? 0.1 : i == 1 ? 2.3 : 0.55) : mix(0.42, 0.66, smoothstep(4.0, 45.0, speed));
    float half_ = thick * disc.w, wide = half_ + 0.75;
    across = vec2(side * wide, half_);
    way = vec2(pow(1.0 - t, heads > 0 ? 0.8 : 1.35) * its.y * smoothstep(0.03, 0.32, w), 0.0);
    if (w < 0.0) { way.x = 0.0; }
    vec2 q = (on(a.xyz) + vec2(-d.y, d.x) * side * wide) / size * 2.0 - 1.0;
    gl_Position = vec4(q.x, -q.y, 0.0, 1.0);
  }`;
  const INK = `#version 300 es
  precision highp float;
  in vec2 across; in vec2 way; in float speed;
  uniform sampler2D ramp;
  uniform vec4 ink;                                         // white trails: how strong slow and fast wind is, and at which speed it is fast; w: 1 where the trails have the scale's colors
  uniform float top;                                        // the scale's upper end [m/s]
  out vec4 color;
  void main() {
    float a = clamp(across.y + 0.5 - abs(across.x), 0.0, 1.0) * way.x * mix(ink.x, ink.y, smoothstep(0.0, ink.z, speed));
    vec3 c = ink.w > 0.0 ? textureLod(ramp, vec2(clamp(speed / top, 0.0, 1.0) * 255.0 / 256.0 + 0.5 / 256.0, 0.5), 0.0).rgb : vec3(0.95, 0.97, 1.0);
    color = vec4(c * a, a);
  }`;
  const WIND_NAMES = ["past", "ramp", "right", "down", "toward", "disc", "size", "head", "heads", "since", "ink", "top"];

  function wind(cv, onRestored) {
    let gl = null, P = null, dead = false, buffer = null, past = null, ramp = null, rampOf = null;
    const X = new Float32Array(3 * MOST), S = new Float32Array(MOST), AGE = new Float32Array(MOST), LIFE = new Float32Array(MOST), HAS = new Uint8Array(MOST), row = new Float32Array(4 * ACROSS), each = new Float32Array(6 * MOST);
    let n = 0, head = 0, since = 0, F = null, areaKey = "", area = 0, stillKey = "", stillAt = null, lines = 0, thin = 1, slow = 0;
    const stats = { frames: 0, n: 0, lines: 0, cpu: 0, thin: 1 };
    function start() {
      gl = cv.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
      if (!gl) { dead = true; return false; }
      P = program(gl, RIBBON, INK, WIND_NAMES, { now: 0, its: 1 });
      if (!P) { if (gl.isContextLost()) gl = null; else dead = true; return false; }   // (a lost context comes back, and it is started again then)
      gl.useProgram(P.p); gl.uniform1i(P.at.past, 0); gl.uniform1i(P.at.ramp, 1);
      buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, each.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(0, 1);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16); gl.vertexAttribDivisor(1, 1);
      gl.activeTexture(gl.TEXTURE0);
      past = texture(gl, ACROSS, Math.ceil(MOST / ACROSS) * PAST, gl.RGBA32F, gl.RGBA, gl.FLOAT, null, { wrap: gl.CLAMP_TO_EDGE, filter: gl.NEAREST });
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      ramp = rampOf = null; n = 0; stillKey = "";
      return true;
    }
    cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); gl = P = null; });
    cv.addEventListener("webglcontextrestored", () => { if (onRestored) onRestored(); });

    // ── the wind at a place: the four points around it, at both hours, turned into a direction in space ──
    let wx = 0, wy = 0, wz = 0;                             // of the place asked last, m/s
    /** F: { nx, ny, u: [first, second or null], v: the same, part }. → the speed. */
    function at(x, y, z) {
      const { nx, ny, u, v, part } = F, flat = Math.hypot(x, y), lon = Math.atan2(y, x), per = (ny - 1) / Math.PI;
      const fy = clamp((Math.PI / 2 - Math.atan2(z, flat)) * per, 0, ny - 1), j = Math.min(ny - 2, fy | 0), ty = fy - j, fx = (lon < 0 ? lon + 2 * Math.PI : lon) * nx / (2 * Math.PI), i0 = fx | 0, tx = fx - i0, i = i0 % nx, k = (i + 1) % nx;
      const a = (1 - tx) * (1 - ty), b = tx * (1 - ty), c = (1 - tx) * ty, d = tx * ty, A = j * nx, B = A + nx;
      let e = u[0][A + i] * a + u[0][A + k] * b + u[0][B + i] * c + u[0][B + k] * d, m = v[0][A + i] * a + v[0][A + k] * b + v[0][B + i] * c + v[0][B + k] * d;
      if (u[1] && part > 0) {
        e += (u[1][A + i] * a + u[1][A + k] * b + u[1][B + i] * c + u[1][B + k] * d - e) * part;
        m += (v[1][A + i] * a + v[1][A + k] * b + v[1][B + i] * c + v[1][B + k] * d - m) * part;
      }
      const co = Math.cos(lon), si = Math.sin(lon);         // east: (−sin, cos, 0); north: (−z cos, −z sin, flat)
      wx = -si * e - z * co * m; wy = co * e - z * si * m; wz = flat * m;
      return Math.sqrt(e * e + m * m);
    }
    /** One step of h radians a (m/s) along the wind from the place o in the array A; the speed there. */
    function step(A, o, h) {
      const s = at(A[o], A[o + 1], A[o + 2]), x = A[o] + wx * h, y = A[o + 1] + wy * h, z = A[o + 2] + wz * h, l = 1 / Math.sqrt(x * x + y * y + z * z);
      A[o] = x * l; A[o + 1] = y * l; A[o + 2] = z * l;
      return s;
    }
    /** The part of the figure with globe on it: [x0, y0, x1, y1] and its area, px². */
    function seen(V) {
      const [ex, ey] = V.e, r = V.r, x0 = Math.max(0, ex - r), y0 = Math.max(V.top || 0, ey - r), x1 = Math.min(V.W, ex + r), y1 = Math.min(V.H - (V.foot || 0), ey + r), key = [x0, y0, x1, y1, r].map(Math.round).join();
      if (key !== areaKey) {
        areaKey = key; let hit = 0;
        for (let i = 0; i < 32; i++) for (let j = 0; j < 32; j++) { const u = (x0 + (i + 0.5) / 32 * (x1 - x0) - ex) / r, v = (y0 + (j + 0.5) / 32 * (y1 - y0) - ey) / r; if (u * u + v * v < 0.97) hit++; }
        area = x1 > x0 && y1 > y0 ? hit / 1024 * (x1 - x0) * (y1 - y0) : 0;
      }
      return [x0, y0, x1, y1];
    }
    function born(i, V, box, random = Math.random) {
      let u = 0, v = 0, q = 2;
      for (let k = 0; k < 24 && q > 0.985; k++) { u = (box[0] + random() * (box[2] - box[0]) - V.e[0]) / V.r; v = (box[1] + random() * (box[3] - box[1]) - V.e[1]) / V.r; q = u * u + v * v; }
      if (q > 0.985) { u = v = 0; q = 0; }
      const w = Math.sqrt(1 - q);
      for (const k of [0, 1, 2]) X[3 * i + k] = u * V.right[k] + v * V.down[k] + w * V.toward[k];
      AGE[i] = 0; LIFE[i] = 2 + random() * 3.2; HAS[i] = 0; S[i] = 0;
    }
    /** All particles by dt seconds on. */
    function move(V, dt, box) {
      const [ex, ey] = V.e, r = V.r, [r0, r1, r2] = V.right, [d0, d1, d2] = V.down, [t0, t1, t2] = V.toward, h = paceAt(r) / r * dt, x0 = box[0] - 30, y0 = box[1] - 30, x1 = box[2] + 30, y1 = box[3] + 30;
      for (let i = 0, o = 0; i < n; i++, o += 3) {
        AGE[i] += dt;
        const x = X[o], y = X[o + 1], z = X[o + 2], px = ex + r * (x * r0 + y * r1 + z * r2), py = ey + r * (x * d0 + y * d1 + z * d2);
        if (AGE[i] > LIFE[i] || x * t0 + y * t1 + z * t2 < 0.03 || px < x0 || px > x1 || py < y0 || py > y1) born(i, V, box);
        S[i] = step(X, o, h);
      }
      since += dt / STEP;
      while (since >= 1) { since -= 1; keep(); }
    }
    /** Writes where all are now as the newest row of their past. */
    function keep() {
      head = (head + 1) % PAST;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, past);
      for (let b = 0; b * ACROSS < n; b++) {
        const m = Math.min(ACROSS, n - b * ACROSS);
        for (let k = 0, i = b * ACROSS; k < m; k++, i++) { row[4 * k] = X[3 * i]; row[4 * k + 1] = X[3 * i + 1]; row[4 * k + 2] = X[3 * i + 2]; row[4 * k + 3] = S[i]; if (HAS[i] < PAST - 1) HAS[i]++; }
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, b * PAST + head, m, 1, gl.RGBA, gl.FLOAT, row);
      }
    }
    function ready(o) {
      if (dead || (gl && gl.isContextLost()) || (!gl && !start())) return false;
      const { V, dpr } = o, W = Math.round(V.W * dpr), H = Math.round(V.H * dpr);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; stillKey = ""; }
      F = o.wind;
      if (o.scale && rampOf !== o.scale) { gl.activeTexture(gl.TEXTURE1); if (ramp) gl.deleteTexture(ramp); ramp = texture(gl, 256, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, o.scale.table, { wrap: gl.CLAMP_TO_EDGE }); rampOf = o.scale; }
      return true;
    }
    function paint(o, count, still) {
      const { V, dpr } = o, U = P.at;
      gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (!count) return;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, past);
      gl.uniform3fv(U.right, V.right); gl.uniform3fv(U.down, V.down); gl.uniform3fv(U.toward, V.toward);
      gl.uniform4f(U.disc, V.e[0] * dpr, V.e[1] * dpr, V.r * dpr, dpr); gl.uniform2f(U.size, cv.width, cv.height);
      gl.uniform1i(U.head, head); gl.uniform1i(U.heads, still ? 1 : 0); gl.uniform1f(U.since, still ? 0 : since);
      const [a, b, fast] = o.ink; gl.uniform4f(U.ink, a, b, fast, o.colored ? 1 : 0); gl.uniform1f(U.top, o.scale ? o.scale.hi : 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, each.subarray(0, 6 * count));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * (still ? PAST - 1 : PAST), count);
    }

    return {
      get dead() { return dead; }, stats,
      /** One frame of the moving wind. o: { V: the view (its middle e, radius r, W, H and axes fixed to the Earth; top, foot: px of the figure that other things cover), dpr, dt: seconds since the
       *  last, wind: { nx, ny, u, v, part }, per: px² a particle, ink: [slow, fast, the speed that is fast], colored, scale, late: the seconds from one
       *  frame to the next from which the card is too slow }. */
      frame(o) {
        if (!ready(o)) return false;
        const t = performance.now(), { V } = o, box = seen(V), want = clamp(Math.round(area / o.per * thin), 0, MOST), dt = clamp(o.dt, 0, 0.05);
        if (stillKey) { stillKey = ""; n = 0; }
        const fresh = !n && want > 0;
        while (n < want) { born(n, V, box); AGE[n] = Math.random() * LIFE[n] * 0.7; n++; }
        n = want;
        if (fresh) for (let k = 0; k < PAST; k++) move(V, STEP, box);     // it opens with its trails, not with dots
        move(V, dt, box);
        const most = LONG / (paceAt(V.r) * STEP);           // (m/s times pieces of a trail)
        const px = paceAt(V.r) * STEP;
        for (let i = 0, p = 0; i < n; i++) {
          each[p++] = X[3 * i]; each[p++] = X[3 * i + 1]; each[p++] = X[3 * i + 2]; each[p++] = S[i]; each[p++] = Math.min(HAS[i], most / S[i]);
          each[p++] = Math.min(1, AGE[i] / 0.35, Math.max(0, LIFE[i] - AGE[i]) / 0.7) * clamp((HAS[i] * S[i] * px - 1) / 9, 0, 1);   // (a trail of a pixel or two would be a dot)
        }
        paint(o, n, false);
        // a card that cannot keep up draws fewer of them
        if (o.dt > 0 && o.dt < 0.2) { slow = o.dt > (o.late || 0.0225) ? slow + 1 : Math.max(0, slow - 2); if (slow > 90 && thin > 0.3) { thin *= 0.75; slow = 0; } }
        stats.frames++; stats.n = n; stats.lines = 0; stats.thin = thin; stats.cpu += (performance.now() - t - stats.cpu) * 0.05;
        return true;
      },
      /** Lines along the wind that stand still, about `gap` px apart, for the view and the hour given; the same ones again for a view that only turned (`turning`). */
      still(o) {
        if (!ready(o)) return false;
        const { V } = o, key = [V.right, V.toward].flat().map(v => v.toFixed(3)).join() + `|${V.r.toFixed(1)}|${V.e.map(Math.round)}|${V.W}|${V.H}|${F.part.toFixed(2)}`;
        if (stillAt !== F.u[0] || (stillKey !== key && !(o.turning && stillKey))) {
          stillKey = key; stillAt = F.u[0]; n = 0; lines = trace(V, o.gap);
        }
        stats.frames++; stats.n = 0; stats.lines = lines;
        paint(o, lines, true);
        return true;
      },
      clear() { n = 0; stillKey = ""; thin = 1; slow = 0; if (gl && !gl.isContextLost()) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } },
      /** For the checks: the places now and the past of one particle. */
      get places() { return { n, X, S, HAS, AGE }; },
    };
    /** Lines along the wind, one after the other, each begun where no other is near. → how many. */
    function trace(V, gap) {
      const box = seen(V), cell = gap / 2, cols = Math.ceil(V.W / cell) + 2, taken = new Uint8Array(cols * (Math.ceil(V.H / cell) + 2)), r = V.r, all = new Float32Array(4 * ACROSS * PAST * Math.ceil(MOST / ACROSS));
      let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const dot = (a, b, o) => a[0] * b[o] + a[1] * b[o + 1] + a[2] * b[o + 2], on = (A, o) => [V.e[0] + r * dot(V.right, A, o), V.e[1] + r * dot(V.down, A, o)], slot = ([x, y]) => clamp(Math.floor(y / cell) + 1, 0, taken.length / cols - 1) * cols + clamp(Math.floor(x / cell) + 1, 0, cols - 1);
      const free = (k) => !taken[k] && !taken[k - 1] && !taken[k + 1] && !taken[k - cols] && !taken[k + cols], starts = [];
      for (let y = box[1]; y < box[3]; y += gap) for (let x = box[0]; x < box[2]; x += gap) starts.push([x + random() * gap, y + random() * gap, random()]);
      starts.sort((a, b) => a[2] - b[2]);
      const one = new Float32Array(3 * PAST), sp = new Float32Array(PAST);
      let m = 0;
      for (const [x, y] of starts) {
        const u = (x - V.e[0]) / r, v = (y - V.e[1]) / r, q = u * u + v * v;
        if (q > 0.96 || m >= MOST || !free(slot([x, y]))) continue;
        const w = Math.sqrt(1 - q); for (const k of [0, 1, 2]) one[k] = u * V.right[k] + v * V.down[k] + w * V.toward[k];
        const s0 = at(one[0], one[1], one[2]), long = clamp(14 + 1.5 * s0, 16, 96), h = long / (PAST - 1) / r / Math.max(s0, 0.5);
        sp[0] = s0; let k = 1;
        const mine = new Set([slot([x, y])]);
        for (; k < PAST; k++) {
          for (const c of [0, 1, 2]) one[3 * k + c] = one[3 * k - 3 + c];
          sp[k] = step(one, 3 * k, h);
          const c = slot(on(one, 3 * k));
          if (dot(V.toward, one, 3 * k) < 0.1 || (!mine.has(c) && taken[c])) break;
          mine.add(c);
        }
        if (k < 9) continue;                                // (too short to say anything)
        for (const c of mine) taken[c] = 1;
        // the head is the last place, its past the ones before it
        const b = Math.floor(m / ACROSS) * PAST, col = m % ACROSS, p = 6 * m, z = k - 1;
        each.set(one.subarray(3 * z, 3 * z + 3), p); each[p + 3] = sp[z]; each[p + 4] = z; each[p + 5] = 1;
        for (let i = 1; i <= z; i++) { const o = 4 * ((b + ((PAST - i + 1) % PAST)) * ACROSS + col); all[o] = one[3 * (z - i)]; all[o + 1] = one[3 * (z - i) + 1]; all[o + 2] = one[3 * (z - i) + 2]; all[o + 3] = sp[z - i]; }
        m++;
      }
      head = 0;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, past);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ACROSS, Math.ceil(MOST / ACROSS) * PAST, gl.RGBA, gl.FLOAT, all);
      return m;
    }
  }

  /** The coastline's file (tools/coastline.js) as pieces, two directions in space each. Throws where it is another file. */
  function coastOf(buffer) {
    const b = new Uint8Array(buffer), out = []; let p = 4, n = 0;
    if (b.length < 8 || String.fromCharCode(...b.subarray(0, 4)) !== "NEC2") throw new Error("not a coastline");
    const next = () => { let v = 0, k = 1, c; do { if (p >= b.length) throw new Error("the coastline ends too early"); c = b[p++]; v += (c & 127) * k; k *= 128; } while (c & 128); return v; }, step = () => { const v = next(); return v % 2 ? -(v + 1) / 2 : v / 2; };
    while (p < b.length) {
      let x = 0, y = 0, was = null; n = next();
      for (let i = 0; i < n; i++) { x += step(); y += step(); const la = y / 100 * DEG, lo = x / 100 * DEG, c = Math.cos(la), at = [c * Math.cos(lo), c * Math.sin(lo), Math.sin(la)]; if (was) out.push(...was, ...at); was = at; }
    }
    return Float32Array.from(out);
  }

  root.WeatherGL = { program, texture, shoreline, FULL, ground, wind, evenly, through, coastOf, PAST, STEP, MOST, PACE, paceAt };
})(typeof window === "undefined" ? globalThis : window);

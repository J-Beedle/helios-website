/* The part of the home page's two HSO views (js/gfx/pullback.js, js/gfx/fleet.js) that the GPU draws, under their own
 * 2-D canvas: the Earth lit by the Sun with the auroral oval on it, the Sun, the solar wind streaming outward and the
 * Sun's field in it (the Parker spiral, for 400 km/s and a turn of 27.27 days seen from the Earth).
 *
 * The streaks and the spiral's lines are at fixed places in space at each moment, on scales a factor of two apart. As
 * the view pulls back the finer ones fade and the coarser ones come in, so the wind can be followed from the bow
 * shock to the Sun without a jump. The streaks' speed is set for the eye.
 *
 * HX.space(over) puts a canvas under `over` and returns the view, or null where WebGL 2 is missing. */
(function () {
  "use strict";
  const HX = window.HX;
  const VERT = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
  const FRAG = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uMap, uSunMap;
uniform vec2 uSize, uEarth;      // the canvas and the Earth's place on it [CSS px]
uniform float uDpr, uK, uD;      // device pixels per CSS pixel; CSS px per Earth radius; the Sun's distance [CSS px]
uniform mat3 uGeo;               // the view's right, down, toward → Earth-fixed
uniform vec3 uSunDir, uPole, uMid;   // toward the Sun, the northern magnetic pole and magnetic midnight, in the view's axes
uniform vec4 uOval;              // the oval's poleward edge at noon and midnight, its equatorward edge at noon and midnight [colatitude, rad]
uniform vec4 uShow;              // how much is seen of: the Earth, the aurora, the wind, the spiral
uniform vec3 uSunC;              // the Sun's middle and its drawn radius [CSS px]
uniform vec2 uTurn;              // the Sun's turn as drawn, and the spiral's [rad]
uniform vec3 uWind;              // how far the streaks have come [R_E], log2 of the scale, seconds
uniform vec3 uShock;             // the bow shock: its nose [R_E], its flaring, the wind's Mach number
uniform vec4 uQuiet;             // the words' box
out vec4 outC;
const float PI = 3.14159265;
const vec3 AURORA = vec3(0.353, 1.0, 0.647), IMF = vec3(0.961, 0.784, 0.373), WIND = vec3(0.80, 0.86, 1.0);
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 px = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr, d = px - uEarth;
  vec3 c = vec3(0.012, 0.018, 0.040);
  vec2 qd = max(max(uQuiet.xy - px, px - uQuiet.zw), 0.0); float open = smoothstep(0.0, 90.0, length(qd));

  // ── the wind and the field it carries, outward from the Sun ──
  if (uShow.z + uShow.w > 0.003) {
    vec2 s = d + vec2(uD, 0.0); float r = length(s), th = atan(s.y, s.x);
    float X = -d.x / uK, rho = abs(d.y) / uK, clear = 1.0;
    if (X < uShock.x) {                                        // nothing of it inside the bow shock (Jelínek et al. 2012, with the Mach cone down the tail)
      float xb = -30.0, lim = 2.0 * sqrt(max(uShock.x * (uShock.x - max(X, xb)), 0.0)) / uShock.y;
      if (X < xb) lim += (xb - X) / sqrt(uShock.z * uShock.z - 1.0) + 9.0 * (1.0 - exp((X - xb) / 30.0));
      lim = min(lim, 170.0);
      clear = smoothstep(0.0, 3.0, (rho - lim) * uK);
    }
    clear *= smoothstep(uSunC.z * 1.5, uSunC.z * 4.0 + 40.0, r) * mix(0.42, 1.0, open);
    if (uShow.z > 0.0 && clear > 0.0) {
      float glow = 0.0, f = fract(uWind.y);
      for (int j = 0; j < 3; j++) {                            // three sizes of lane, a factor of two apart
        float oct = floor(uWind.y) - float(j), cell = 7.5 * exp2(f + float(j) - 1.0), w = j == 0 ? f : j == 1 ? 1.0 : 1.0 - f;   // CSS px across a lane
        float lane = th * uD / cell, n = floor(lane), h0 = hash(vec2(n, oct + 41.0)), wide = cell * r / uD;
        float along = (r - uWind.x * uK) / (cell * 13.0) + h0 * 37.0, m = floor(along), u = along - m, pick = hash(vec2(n + 17.0 * m, oct * 3.0 + m));
        float off = (lane - n - 0.5 - 0.5 * (h0 - 0.5)) * wide;
        float len = 0.25 + 0.5 * fract(pick * 71.0), body = smoothstep(0.0, len, u) * smoothstep(len + 1.5 / (cell * 13.0), len, u);
        glow += w * step(0.62, pick) * body * exp(-off * off * 2.6) * (0.35 + 0.65 * fract(pick * 13.0)) * smoothstep(2.0, 6.0, wide);
      }
      c += WIND * glow * 0.42 * clear * uShow.z;
    }
    if (uShow.w > 0.0 && clear > 0.0) {
      float turn = 1.0695 * r / uD, q = th - turn + uTurn.y, bend = r / sqrt(1.0 + turn * turn), full = 2.0 * PI * uD / 1.464, lev = max(log2(full / 150.0), 3.0), f = fract(lev), a = 0.0;
      for (int j = 0; j < 2; j++) {                            // twice as many lines come in where there is room for them
        float N = exp2(floor(lev) + float(j)), gap = 2.0 * PI * bend / N, y = abs(fract(q / (2.0 * PI) * N + 0.5) - 0.5) * gap;
        a = max(a, (j == 0 ? 1.0 : smoothstep(0.35, 1.0, f)) * clamp(0.5 * uDpr + 0.5 - y * uDpr, 0.0, 1.0) * smoothstep(5.0, 16.0, gap));
      }
      c = mix(c, IMF, a * 0.36 * clear * uShow.w);
    }
  }

  // ── the Sun, from SDO's map ──
  if (uSunC.z > 0.0) {
    vec2 e = (px - uSunC.xy) / uSunC.z; float er = length(e), aa = clamp((1.0 - er) * uSunC.z * uDpr + 0.5, 0.0, 1.0);
    if (er < 9.0) {
      float ray = 0.75 + 0.5 * noise(vec2(atan(e.y, e.x) * 3.0 + 9.0, 1.7));
      c += vec3(1.0, 0.66, 0.30) * (0.50 * exp(-(er - 1.0) * 4.2) * ray + 0.16 * exp(-(er - 1.0) * 1.1)) * (1.0 - aa) * smoothstep(9.0, 5.0, er);
      if (aa > 0.0) {
        vec2 q = e / max(er, 1.0); vec3 v = vec3(q.x, -q.y, sqrt(max(0.0, 1.0 - dot(q, q))));      // from above its north pole
        float lat = asin(clamp(v.z * 0.34 + v.y * 0.94, -1.0, 1.0)), lon = atan(v.z * 0.94 - v.y * 0.34, v.x) + uTurn.x;   // tipped toward the eye, so that its belts of active regions show
        float lod = log2(float(textureSize(uSunMap, 0).x) / (2.0 * PI * uSunC.z * uDpr));
        vec3 m = textureLod(uSunMap, vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI), max(lod, 0.0)).rgb;
        c = mix(c, pow(m, vec3(0.8)) * 1.25 * mix(1.0, 1.25, pow(1.0 - v.z, 2.0)) + vec3(0.13, 0.05, 0.0), aa);
      }
    }
  }

  // ── the Earth ──
  vec2 e = d / uK; float er = length(e);
  if (uShow.x > 0.0 && er < 1.6) {
    float aa = clamp((1.0 - er) * uK * uDpr + 0.5, 0.0, 1.0); vec2 q = e / max(er, 1.0);
    vec3 v = vec3(q, sqrt(max(0.0, 1.0 - dot(q, q)))); float mu = dot(v, uSunDir);
    vec3 s = c;
    s += vec3(0.30, 0.56, 1.0) * (exp(-(er - 1.0) * 14.0) * (0.10 + 0.55 * smoothstep(-0.30, 0.6, mu)) + exp(-(er - 1.0) * 60.0) * 0.18) * (1.0 - aa) * smoothstep(1.6, 1.3, er);
    if (aa > 0.0) {
      vec3 g = uGeo * v; vec2 uv = vec2(atan(g.y, g.x) / (2.0 * PI) + 0.5, acos(clamp(g.z, -1.0, 1.0)) / PI);
      float lod = log2(float(textureSize(uMap, 0).x) / (2.0 * PI * uK * uDpr));
      vec3 land = textureLod(uMap, uv, max(lod, 0.0)).rgb;
      float lit = smoothstep(-0.10, 0.26, mu), lum = dot(land, vec3(0.3, 0.5, 0.2)), dry = smoothstep(0.06, 0.16, land.g - 0.55 * land.b + 0.02);
      vec3 day = (land * 1.55 + vec3(0.010, 0.038, 0.075)) * (0.30 + 0.95 * clamp(mu, 0.0, 1.0));
      vec3 night = vec3(0.022, 0.036, 0.084) + vec3(0.21, 0.29, 0.46) * mix(lum * 0.55, 0.045 + lum * 0.62, dry);        // moonlit, so that the ground under the cameras can be made out
      float rim = pow(1.0 - v.z, 3.0);
      vec3 b = mix(night, day, lit) + vec3(0.25, 0.50, 1.0) * rim * (0.08 + 0.42 * lit);
      // the aurora: a band about the magnetic pole between the oval's two edges, with slow curtains along it
      if (uShow.y > 0.0) {
        float up = dot(v, uPole), co = acos(clamp(up, -1.0, 1.0)); vec3 across = v - up * uPole; float al = max(length(across), 1e-4), cm = dot(across, uMid) / al, lt = atan(dot(across, cross(uPole, uMid)), dot(across, uMid));
        float w = 0.5 + 0.5 * cm, top = mix(uOval.x, uOval.y, w), low = mix(uOval.z, uOval.w, w), y = (co - top) / (low - top), t = uWind.z;
        float ray = 0.55 + 0.45 * noise(vec2(lt * 34.0 + 0.5 * t, y * 1.3)) + 0.35 * (noise(vec2(lt * 9.0 - 0.22 * t, 5.0 + 0.1 * t)) - 0.5);
        float band = smoothstep(-0.45, 0.42, y) * smoothstep(1.55, 0.70, y), wisp = exp(-pow((y - 0.42 - 0.22 * (noise(vec2(lt * 5.0, 0.13 * t)) - 0.5)) * 5.5, 2.0));
        b += AURORA * (band * 0.30 + wisp * 0.42) * ray * mix(0.30, 1.0, w * w) * (1.0 - 0.8 * lit) * uShow.y;
      }
      s = mix(s, b, aa);
    }
    c = mix(c, s, uShow.x);
  }
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  outC = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
  const UNIFORMS = ["uMap", "uSunMap", "uSize", "uEarth", "uDpr", "uK", "uD", "uGeo", "uSunDir", "uPole", "uMid", "uOval", "uShow", "uSunC", "uTurn", "uWind", "uShock", "uQuiet"];

  HX.space = function (over) {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false });
    if (!gl) return null;
    const V = { canvas, gl, lost: false }, keep = [null, null];
    let U, tex;
    const build = () => {
      const p = gl.createProgram(), sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s; };
      sh(gl.VERTEX_SHADER, VERT); const fs = sh(gl.FRAGMENT_SHADER, FRAG); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.warn("Helios figures: the GPU picture is off.", gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(p)); return false; }
      gl.useProgram(p); U = Object.fromEntries(UNIFORMS.map(n => [n, gl.getUniformLocation(p, n)]));
      gl.uniform1i(U.uMap, 0); gl.uniform1i(U.uSunMap, 1); gl.bindVertexArray(gl.createVertexArray());
      tex = [0, 1].map(i => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255])); return t; });
      return true;
    };
    if (!build()) return null;
    /** An equirectangular map: unit 0 the Earth, 1 the Sun. */
    V.setMap = (unit, src) => {
      keep[unit] = src; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex[unit]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    V.resize = (w, h, dpr) => { const W = Math.round(w * dpr), H = Math.round(h * dpr); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; } V.w = w; V.h = h; V.dpr = dpr; };
    V.draw = (o) => {
      if (V.lost) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(U.uSize, V.w, V.h); gl.uniform2f(U.uEarth, o.earth[0], o.earth[1]); gl.uniform1f(U.uDpr, canvas.width / V.w); gl.uniform1f(U.uK, o.k); gl.uniform1f(U.uD, o.k * 23455);
      gl.uniformMatrix3fv(U.uGeo, false, o.geo); gl.uniform3f(U.uSunDir, ...o.sunDir); gl.uniform3f(U.uPole, ...o.pole); gl.uniform3f(U.uMid, ...o.mid); gl.uniform4f(U.uOval, ...o.oval);
      gl.uniform4f(U.uShow, ...o.show); gl.uniform3f(U.uSunC, ...(o.sun ?? [0, 0, 0])); gl.uniform2f(U.uTurn, ...(o.turn ?? [0, 0])); gl.uniform3f(U.uWind, o.wind, Math.log2(o.k) + 32, o.time);
      gl.uniform3f(U.uShock, o.shock.R, o.shock.lam, o.shock.mach); gl.uniform4f(U.uQuiet, ...o.quiet);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); V.lost = true; });
    canvas.addEventListener("webglcontextrestored", () => { if (!build()) return; V.lost = false; keep.forEach((s, i) => s && V.setMap(i, s)); if (V.onrestore) V.onrestore(); });
    Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
    over.parentNode.insertBefore(canvas, over); Object.assign(over.style, { position: "absolute", inset: "0" });
    return V;
  };
  HX.space.load = HX.picture;
  /** The elements of the home page's orbits, asked for once for all figures that draw them. */
  let orbits = null;
  HX.space.orbits = () => (orbits = orbits || fetch("assets/data/home-orbits.json").then(r => r.json()).catch((e) => { orbits = null; throw e; }));
})();

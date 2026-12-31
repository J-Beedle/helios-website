/* The Earth's globe drawn by the graphics card, for every view: a frame of it takes the processor 20 ms at a third of a megapixel, and while the zoom goes
 * from the LEO to the Magnetosphere view the globe grows and turns at once. The light on it is js/globe-light.js's, written there for the card as well
 * (GlobeLight.GLSL): day and night, the warm band at the terminator, the air at the limb and off it, and the city lights.
 *
 * In the LEO view that is the whole picture; the Magnetosphere, Moon and L1 views have a small globe with the plain light of hsoview.js globeImage(), and it
 * takes on the other as it grows (`near`), so that the two are one globe at the change.
 *
 * Without WebGL 2, or until the map is on the card, draw() gives null and the caller draws it itself. Where the browser takes the card away (an iPhone does so to a page that was not
 * seen for a while) all that was on it is gone: create({ onLost, onRestored }) hears of it, and of the moment from which prepare() may be asked again.
 */
(function (root) {
  "use strict";
  const VERTEX = `#version 300 es
  in vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }`;
  const FRAGMENT = () => { const L = root.GlobeLight, f = (v) => v.toFixed(5); return `#version 300 es
  precision highp float;
  uniform sampler2D map, lamps;
  uniform vec3 disc;                       // the globe's middle and radius on this canvas (px, y down)
  uniform float height, near, lampsOn, haloOn;
  uniform vec3 right, down, toward;        // the camera's axes (GSE)
  uniform vec3 axis, prime, east;          // the Earth's (GSE): its pole, the Greenwich meridian, 90° E
  uniform vec2 size, lampSize;             // the maps' (px)
  out vec4 color;
  const float PI = 3.14159265358979;
  ${L.GLSL}
  void main() {
    vec2 q = (vec2(gl_FragCoord.x, height - gl_FragCoord.y) - disc.xy) / disc.z;
    float far = length(q);
    vec2 sun = vec2(right.x, down.x);      // the Sun is along +X
    vec4 off = vec4(0.0);                  // the air off the limb, seen against the sky
    if (haloOn > 0.0 && far > 0.97 && far < ${f(L.REACH)}) { vec4 h = halo(dot(q, sun) / far, far); off = vec4(h.rgb * h.a, h.a); }
    if (far > 1.0) { color = off; return; }
    float w = sqrt(1.0 - far * far);
    vec3 n = q.x * right + q.y * down + w * toward;
    float s = clamp(dot(n, axis), -1.0, 1.0), lon = atan(dot(n, east), dot(n, prime));
    // a pixel covers 1/r of the globe one way and 1/(r w) the other; the map's copy with about that many pixels
    float px = 1.0 / (2.0 * PI) / (disc.z * sqrt(max(w, 0.05)));
    vec2 at = vec2(lon / (2.0 * PI) + 0.5, 0.5 - asin(s) / PI);
    vec3 m = textureLod(map, at, max(0.0, log2(size.x * px))).rgb, c = near < 1.0 ? plain(m, n.x, w) : vec3(0.0);
    if (near > 0.0) {
      vec3 lamp = lampsOn > 0.0 && n.x < 0.25 ? ${f(L.LAMP_GAIN)} * textureLod(lamps, at, max(0.0, log2(lampSize.x * px))).r * vec3(${L.LAMP.map(f).join(", ")}) : vec3(0.0);
      c = mix(c, shaded(m, lamp, n.x, w), near);
    }
    float a = clamp((1.0 - far) * disc.z + 0.5, 0.0, 1.0);
    color = vec4(min(c, 1.0) * a, a) + off * (1.0 - a);
  }`; };
  const NAMES = ["map", "lamps", "disc", "height", "near", "lampsOn", "haloOn", "right", "down", "toward", "axis", "prime", "east", "size", "lampSize"];

  function create({ onLost, onRestored } = {}) {
    const cv = document.createElement("canvas");
    let gl = null, at = null, map = null, lampMap = null, tex = [null, null], dead = !root.GlobeLight;   // tex: the map's texture and the lights'
    function start() {
      gl = cv.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
      if (!gl) { dead = true; return false; }
      if (gl.isContextLost()) { gl = null; return false; }
      const p = gl.createProgram();
      for (const [kind, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT()]]) { const s = gl.createShader(kind); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
      gl.bindAttribLocation(p, 0, "at");
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { dead = !gl.isContextLost(); if (dead) console.warn("[globe] not drawn by the graphics card:", gl.getProgramInfoLog(p)); gl = null; return false; }
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      at = Object.fromEntries(NAMES.map(k => [k, gl.getUniformLocation(p, k)]));
      gl.uniform1i(at.map, 0); gl.uniform1i(at.lamps, 1);
      put(1, { w: 1, h: 1 }, gl.R8, gl.RED, new Uint8Array(1));   // (dark until the lights are in)
      return true;
    }
    cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); gl = map = lampMap = null; tex = [null, null]; if (onLost) onLost(); });   // (the next prepare() starts again)
    cv.addEventListener("webglcontextrestored", () => { if (onRestored) onRestored(); });
    /** A map on the card as texture `k`, with smaller copies of it. */
    function put(k, T, inside, format, px) {
      if (tex[k]) gl.deleteTexture(tex[k]);
      tex[k] = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, tex[k]);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, inside, T.w, T.h, 0, format, gl.UNSIGNED_BYTE, px);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }
    return {
      /** Puts the Earth's map, { w, h, d: RGBA }, and its city lights', { w, h, d: a byte a pixel } or null, on the card: 4096 px take some 20 ms, so while
       *  nothing moves. Whether anything was put. */
      prepare(T, L) {
        if (dead || !T || (gl && gl.isContextLost())) return false;
        if (!gl && !start()) return false;
        const fits = (M) => M && M.w <= gl.getParameter(gl.MAX_TEXTURE_SIZE);
        let any = false;
        if (map !== T && fits(T)) { put(0, T, gl.RGBA8, gl.RGBA, new Uint8Array(T.d.buffer, T.d.byteOffset, T.d.byteLength)); map = T; any = true; }
        if (L && lampMap !== L && fits(L)) { put(1, L, gl.R8, gl.RED, L.d); lampMap = L; any = true; }
        return any;
      },
      /** Whether prepare() has nothing to do: the maps are on the card, or cannot be. */
      has: (T, L) => dead || !T || (map === T && (!L || lampMap === L)),
      get canvas() { return cv; },
      get ready() { return !!(gl && map && !gl.isContextLost()); },
      /** The globe on a canvas of w × h px (as large as asked for or larger: the part asked for is at its top left), its middle at (x, y), r px in radius.
       *  b: the camera's axes, F: the Earth's (hsoview.js earthFrame); near: how much of the LEO view's light it has (0 to 1); lamps: with city lights;
       *  halo: with the air off its limb. Good until the next call. */
      draw({ w, h, x, y, r, b, F, near = 1, lamps = false, halo = false }) {
        if (!this.ready) return null;
        if (cv.width < w || cv.height < h) { cv.width = Math.max(cv.width, w); cv.height = Math.max(cv.height, h); }   // (it only grows: a new size is a new buffer)
        const on = lamps && !!lampMap;
        gl.viewport(0, cv.height - h, w, h);
        gl.disable(gl.BLEND);
        gl.uniform3f(at.disc, x, y, r); gl.uniform1f(at.height, cv.height); gl.uniform1f(at.near, near); gl.uniform1f(at.lampsOn, on ? 1 : 0); gl.uniform1f(at.haloOn, halo ? 1 : 0);
        gl.uniform2f(at.size, map.w, map.h); if (on) gl.uniform2f(at.lampSize, lampMap.w, lampMap.h);
        gl.uniform3fv(at.right, b.right); gl.uniform3fv(at.down, b.down); gl.uniform3fv(at.toward, b.toward);
        gl.uniform3fv(at.axis, F.axis); gl.uniform3fv(at.prime, F.prime); gl.uniform3fv(at.east, F.east);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return cv;
      },
    };
  }
  root.GlobeGL = { create };
})(window);

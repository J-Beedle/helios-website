/* The LEO view's all-sky mosaic drawn per screen pixel on the GPU — WebGL2's twin of Helios's Metal pass
 * (MMSTrackerMac/Hero/LEOGlobeGPU.swift, `leo_globe_fragment`'s sky part, and `SkyMosaic.sample` / `sampleBlended`,
 * its CPU twin, which js/skymosaic.js ports).
 *
 * For every pixel of the globe's disc: the point of the sphere it shows (Earth-fixed), then each camera whose disc
 * holds the point competes — read through its lookup (384 × 384 cells over the tangent plane at its station, each the
 * frame position of its ground point) and its image, bilinearly. Blended seams: per layer an online weighted mean,
 * weights exp(−γ/τ) × the edge fade, layers laid one over another by their coverage (clear skies on top). Sharp seams:
 * within a layer the camera that sees the point highest draws it, its rim antialiased over one screen pixel.
 *
 * Differences from the Metal pass, none of which changes a pixel's value by design:
 *   - the lookups are 16-bit unsigned (the app's own `Lookup.uv` encoding, 0xFFFF = none) read with four texelFetch
 *     and weighted as linear filtering with zero beyond the edge would weight them (WebGL2 cannot filter 16-bit
 *     integer textures);
 *   - the output is the mosaic alone, premultiplied, for the page to lay over its 2-D canvas (the app mixes it into
 *     the globe's own color).
 * Slots are kept per image serial and per lookup id, so a picture is sent to the GPU once (LEOGlobeGPU.SkySlots).
 */
(function (root) {
  "use strict";
  const MAX_CAMS = 32, CAM_VEC4 = 6;

  const VS = `#version 300 es
  in vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const FS = `#version 300 es
  precision highp float; precision highp int;
  precision highp sampler2DArray; precision highp usampler2DArray;
  uniform vec4 uGeom;            // x, y: the sphere's center [device px, y down]; z: its radius [px]; w: the target's height [px]
  uniform vec3 uRight, uDown, uToward;   // the view's axes, Earth-fixed (GEO)
  uniform ivec4 uSky;            // x: cameras; y: viewing correction on; z: seams blended; w: lookup size
  layout(std140) uniform Cams { vec4 cam[${MAX_CAMS * CAM_VEC4}]; };
  uniform sampler2DArray uImg;   // RGBA16F, one image per slice (premultiplied by alpha 1 where drawn, 0 where not)
  uniform usampler2DArray uLut;  // RG16UI, the lookups (0xFFFF = none)
  uniform sampler2D uTables;     // R32F 92 × 4: the viewing-correction factor per degree of elevation, per network
  out vec4 frag;

  // one camera: s (zenith, w cos edge), e (east, w 1/sin edge), n (north, w R/(R+h)), img (x,y share of slice, z scale,
  // w palette 0 gray 1 heat 2 color), misc (x image slice, y lookup slice, z correction table, w layer),
  // look (x stretch q, y crossfade tau, z edge fade, w disc edge [rad])
  vec4 K(int i, int k) { return cam[i * ${CAM_VEC4} + k]; }

  vec3 lut(int slot, vec2 t) {
    float N = float(uSky.w);
    vec2 f = t * N - 0.5;
    ivec2 i0 = ivec2(floor(f));
    vec2 w = f - vec2(i0);
    vec3 acc = vec3(0.0);
    for (int dy = 0; dy < 2; dy++) for (int dx = 0; dx < 2; dx++) {
      ivec2 q = i0 + ivec2(dx, dy);
      if (q.x < 0 || q.y < 0 || q.x >= uSky.w || q.y >= uSky.w) continue;
      uvec2 v = texelFetch(uLut, ivec3(q, slot), 0).xy;
      if (v.x == 65535u || v.y == 65535u) continue;
      float ww = (dx == 1 ? w.x : 1.0 - w.x) * (dy == 1 ? w.y : 1.0 - w.y);
      acc += ww * vec3(vec2(v) / 65534.0, 1.0);
    }
    return acc;
  }

  vec3 skyColor(vec3 val, int i, float cg) {
    vec4 img = K(i, 3), n = K(i, 2), misc = K(i, 4), look = K(i, 5);
    float sc = img.z;
    if (uSky.y == 1) {
      float el = atan(cg - n.w, sqrt(max(0.0, 1.0 - cg * cg))) * 57.29577951308232;
      float x = clamp(el, 0.0, 90.0);
      int t = min(89, int(x));
      int row = int(misc.z);
      sc /= mix(texelFetch(uTables, ivec2(t, row), 0).r, texelFetch(uTables, ivec2(t + 1, row), 0).r, x - float(t));
    }
    vec3 x = val * sc;
    if (look.x > 0.0) {
      float q = look.x, a = log(q + sqrt(q * q + 1.0));
      vec3 y = x * q;
      x = log(y + sqrt(y * y + 1.0)) / a;       // asinh, sign kept for y >= 0 (counts above dark can dip below 0)
      x = mix(-log(-y + sqrt(y * y + 1.0)) / a, x, step(0.0, y));
    }
    if (img.w < 0.5) return vec3(clamp(x.r, 0.0, 1.0));
    if (img.w < 1.5) { float h = clamp(x.r, 0.0, 1.0); return clamp(vec3(1.5 * h, 2.0 * h - 1.0, 4.0 * h - 3.0), 0.0, 1.0); }
    return clamp(x, 0.0, 1.0);
  }

  void main() {
    vec2 p = vec2(gl_FragCoord.x, uGeom.w - gl_FragCoord.y);
    vec2 d = (p - uGeom.xy) / uGeom.z;
    float rr = dot(d, d);
    if (rr > 1.0) { frag = vec4(0.0); return; }
    float cover = clamp((1.0 - sqrt(rr)) * uGeom.z + 0.5, 0.0, 1.0);
    float depth = sqrt(max(0.0, 1.0 - rr));
    vec3 n = normalize(uRight * d.x + uDown * d.y + uToward * depth);
    vec3 dnx = dFdx(n), dny = dFdy(n);
    vec4 outc = vec4(0.0);                      // premultiplied, layers laid lowest first
    int count = uSky.x;
    if (count > 0 && uSky.z == 1) {
      float m = -1e30, S = 0.0, A = 0.0, layer = -1.0;
      vec3 V = vec3(0.0);
      for (int i = 0; i < ${MAX_CAMS}; i++) {
        if (i >= count) break;
        vec4 s = K(i, 0), e = K(i, 1), nn = K(i, 2), img = K(i, 3), misc = K(i, 4), look = K(i, 5);
        if (misc.w != layer) {
          if (S > 0.0) outc = vec4(V / S * A, A) + outc * (1.0 - A);
          layer = misc.w; m = -1e30; S = 0.0; A = 0.0; V = vec3(0.0);
        }
        float cg = dot(n, s.xyz);
        if (cg < s.w) continue;
        vec2 q = vec2(dot(n, e.xyz), dot(n, nn.xyz)) * e.w;
        vec3 l = lut(int(misc.y), vec2(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5));
        if (l.z <= 0.25) continue;
        vec2 fuv = (l.xy / l.z) * img.xy;
        vec4 v = texture(uImg, vec3(fuv, misc.x));
        if (v.a < 0.5) continue;
        float g = acos(min(cg, 1.0));
        float fade = smoothstep(0.0, 1.0, (look.w - g) / look.z);
        if (fade <= 0.0) continue;
        vec3 col = skyColor(v.rgb / v.a, i, cg);
        float ex = -g / look.y;
        if (ex > m) { float r = exp(m - ex); S *= r; V *= r; m = ex; }
        float w = exp(ex - m) * fade;
        S += w; V += w * col; A = max(A, fade);
      }
      if (S > 0.0) outc = vec4(V / S * A, A) + outc * (1.0 - A);
    } else if (count > 0) {
      float best = -2.0, layer = -1.0, aa = 0.0;
      vec3 pick = vec3(0.0);
      for (int i = 0; i < ${MAX_CAMS}; i++) {
        if (i >= count) break;
        vec4 s = K(i, 0), e = K(i, 1), nn = K(i, 2), img = K(i, 3), misc = K(i, 4);
        if (misc.w != layer) {
          if (best > -2.0) outc = vec4(pick * aa, aa) + outc * (1.0 - aa);
          layer = misc.w; best = -2.0;
        }
        float cg = dot(n, s.xyz);
        if (cg < s.w || cg <= best) continue;
        vec2 q = vec2(dot(n, e.xyz), dot(n, nn.xyz)) * e.w;
        vec3 l = lut(int(misc.y), vec2(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5));
        if (l.z <= 0.25) continue;
        vec2 fuv = (l.xy / l.z) * img.xy;
        vec4 v = texture(uImg, vec3(fuv, misc.x));
        if (v.a < 0.5) continue;
        best = cg;
        pick = skyColor(v.rgb / v.a, i, cg);
        float dc = abs(dot(dnx, s.xyz)) + abs(dot(dny, s.xyz));
        aa = clamp((cg - s.w) / max(dc, 1e-7), 0.0, 1.0);
      }
      if (best > -2.0) outc = vec4(pick * aa, aa) + outc * (1.0 - aa);
    }
    frag = outc * cover;
  }`;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(log); }
    return s;
  }

  /** A renderer on its own canvas, or null where WebGL2 cannot be had (the page then draws no sky picture, and
   *  `LeoSkyGL.failure` says why, for the legend).
   *  A lost context (the GPU reset, or the browser reclaiming it) draws nothing until it is restored; then the program,
   *  buffers and textures are made again, every slot is sent again, and `opts.onRestored()` asks for a frame. */
  function create(opts = {}) {
    const canvas = (typeof document !== "undefined") ? document.createElement("canvas") : null;
    if (!canvas) return null;
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    if (!gl) {
      // WebGL 1 on a canvas of its own (dropped at once) tells "WebGL is off" from "WebGL2 is missing"
      const g1 = document.createElement("canvas").getContext("webgl"), lose = g1 && g1.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
      api.failure = g1 ? "This browser offers WebGL 1 but not WebGL2." : "This browser has WebGL turned off.";
      console.warn("LEO sky: no WebGL2 context.", api.failure);
      return null;
    }
    const camData = new Float32Array(MAX_CAMS * CAM_VEC4 * 4);
    // ── slots (LEOGlobeGPU.SkySlots): textures arrays whose slices are kept by image serial / lookup id ──
    const imgSlots = { tex: null, w: 0, h: 0, n: 0, keys: [] }, lutSlots = { tex: null, N: 0, n: 0, keys: [] };
    let tablesTex = null, tablesKey = null, lastUsed = Date.now();
    let prog = null, loc = null, vao = null, ubo = null, lost = false;
    /** The program, the triangle and the uniform buffer; the textures are made when first wanted. → false on failure. */
    function init() {
      try {
        prog = gl.createProgram();
        gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
        gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      } catch (e) {
        console.warn("LEO sky: WebGL2 program failed", e);
        const first = String((e && e.message) || e).split("\n").map(l => l.trim()).find(Boolean) || "no log";
        api.failure = `The sky shader failed in this browser: ${first.length > 90 ? first.slice(0, 89) + "…" : first}`;
        prog = null; return false;
      }
      const U = (n) => gl.getUniformLocation(prog, n);
      loc = { geom: U("uGeom"), right: U("uRight"), down: U("uDown"), toward: U("uToward"), sky: U("uSky"),
              img: U("uImg"), lut: U("uLut"), tables: U("uTables") };
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const aPos = gl.getAttribLocation(prog, "aPos");
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      ubo = gl.createBuffer();
      gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
      gl.bufferData(gl.UNIFORM_BUFFER, camData.byteLength, gl.DYNAMIC_DRAW);
      gl.uniformBlockBinding(prog, gl.getUniformBlockIndex(prog, "Cams"), 0);
      return true;
    }
    /** Forgets every GPU object (they died with the context): the slots and tables are sent again when next drawn. */
    function forget() {
      Object.assign(imgSlots, { tex: null, w: 0, h: 0, n: 0, keys: [] });
      Object.assign(lutSlots, { tex: null, N: 0, n: 0, keys: [] });
      tablesTex = null; tablesKey = null; imgScale.clear();
    }
    if (!init()) return null;
    api.failure = null;
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; forget(); }, false);
    canvas.addEventListener("webglcontextrestored", () => { forget(); lost = !init(); if (!lost && opts.onRestored) opts.onRestored(); }, false);
    function ensureImages(w, h, n) {
      if (imgSlots.tex && imgSlots.w >= w && imgSlots.h >= h && imgSlots.n >= n) return false;
      if (imgSlots.tex) gl.deleteTexture(imgSlots.tex);
      const W = Math.max(w, imgSlots.tex ? imgSlots.w : 0), H = Math.max(h, imgSlots.tex ? imgSlots.h : 0), Nn = Math.max(n, 4);
      imgSlots.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, imgSlots.tex);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA16F, W, H, Nn);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      Object.assign(imgSlots, { w: W, h: H, n: Nn, keys: new Array(Nn).fill(null) });
      return true;
    }
    function ensureLuts(N, n) {
      if (lutSlots.tex && lutSlots.N === N && lutSlots.n >= n) return false;
      if (lutSlots.tex) gl.deleteTexture(lutSlots.tex);
      const Nn = Math.max(n, 4);
      lutSlots.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, lutSlots.tex);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RG16UI, N, N, Nn);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      Object.assign(lutSlots, { N, n: Nn, keys: new Array(Nn).fill(null) });
      return true;
    }
    /** The image as half-float RGBA within its slice (one more row and column of zeros, so the right and bottom
     *  edges fade to nothing instead of reading a stale neighbor), and the power of two it was scaled by to fit a
     *  half float (1 unless a value is past 65504). */
    function uploadImage(img, slot) {
      const w = img.width, h = img.height, uw = Math.min(imgSlots.w, w + 1), uh = Math.min(imgSlots.h, h + 1);
      const src = img.rgba, buf = new Float32Array(4 * uw * uh);
      let big = 0;
      for (let i = 0; i < src.length; i++) { const v = Math.abs(src[i]); if (isFinite(v) && v > big) big = v; }
      let scale = 1;
      while (big * scale > 65504) scale *= 0.5;
      for (let y = 0; y < h && y < uh; y++) for (let x = 0; x < w && x < uw; x++) {
        const o = 4 * (y * w + x), d = 4 * (y * uw + x), a = src[o + 3];
        if (a > 0) for (let k = 0; k < 3; k++) { const v = src[o + k]; buf[d + k] = isFinite(v) ? v * scale : 0; }
        buf[d + 3] = a > 0 ? a : 0;
      }
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, imgSlots.tex);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, slot, uw, uh, 1, gl.RGBA, gl.FLOAT, buf);
      return scale;
    }
    function uploadLut(l, slot) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, lutSlots.tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, slot, l.size, l.size, 1, gl.RG_INTEGER, gl.UNSIGNED_SHORT, l.uv);
    }
    const imgScale = new Map();
    /** Puts each camera's image and lookup in a slot (new ones only) → [imageSlot, lutSlot] per camera. */
    function place(cams) {
      const maxW = Math.max(1, ...cams.map(c => c.image.width + 1)), maxH = Math.max(1, ...cams.map(c => c.image.height + 1));
      if (ensureImages(maxW, maxH, cams.length)) imgScale.clear();
      const N = cams.length ? cams[0].lookup.size : 384;
      ensureLuts(N, cams.length);
      const wantImg = new Set(cams.map(c => c.image.serial)), wantLut = new Set(cams.map(c => c.lookup.id));
      // free the slots nobody needs now
      imgSlots.keys = imgSlots.keys.map(k => (wantImg.has(k) ? k : null));
      lutSlots.keys = lutSlots.keys.map(k => (wantLut.has(k) ? k : null));
      return cams.map((c) => {
        let si = imgSlots.keys.indexOf(c.image.serial);
        if (si < 0) { si = imgSlots.keys.indexOf(null); imgSlots.keys[si] = c.image.serial; imgScale.set(c.image.serial, uploadImage(c.image, si)); }
        let li = lutSlots.keys.indexOf(c.lookup.id);
        if (li < 0) { li = lutSlots.keys.indexOf(null); lutSlots.keys[li] = c.lookup.id; uploadLut(c.lookup, li); }
        return [si, li];
      });
    }
    function tables(t) {
      if (!t || t === tablesKey) return;
      tablesKey = t;
      if (!tablesTex) tablesTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tablesTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 92, t.length / 92, 0, gl.RED, gl.FLOAT, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }

    /**
     * Draws the mosaic: `o` = { W, H (device px), cx, cy, r (the drawing sphere's center and radius, device px, y down),
     * right, down, toward (unit vectors, Earth-fixed), blend, correct, tables (Float32Array 92 × networks),
     * cams: [{ image {width, height, rgba, serial}, lookup {id, size, uv}, k: the six vec4 of the camera (see the
     * shader; image/lookup slots and the half-float scale are filled in here) }] } — the cameras already in layer
     * order, lowest first. Returns the canvas, or null while the context is lost.
     */
    function draw(o) {
      if (lost || gl.isContextLost() || !prog) return null;
      lastUsed = Date.now();
      if (canvas.width !== o.W || canvas.height !== o.H) { canvas.width = o.W; canvas.height = o.H; }
      gl.viewport(0, 0, o.W, o.H);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const cams = o.cams.slice(0, MAX_CAMS);
      if (!cams.length) return canvas;
      const slots = place(cams);
      camData.fill(0);
      cams.forEach((c, i) => {
        const base = i * CAM_VEC4 * 4;
        for (let k = 0; k < CAM_VEC4; k++) for (let j = 0; j < 4; j++) camData[base + 4 * k + j] = c.k[k][j];
        camData[base + 4 * 3 + 0] = c.image.width / imgSlots.w;          // img.xy: the image's share of its slice
        camData[base + 4 * 3 + 1] = c.image.height / imgSlots.h;
        camData[base + 4 * 3 + 2] = c.k[3][2] / (imgScale.get(c.image.serial) || 1);
        camData[base + 4 * 4 + 0] = slots[i][0];
        camData[base + 4 * 4 + 1] = slots[i][1];
      });
      tables(o.tables);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, camData);
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
      gl.uniform4f(loc.geom, o.cx, o.cy, o.r, o.H);
      gl.uniform3fv(loc.right, o.right); gl.uniform3fv(loc.down, o.down); gl.uniform3fv(loc.toward, o.toward);
      gl.uniform4i(loc.sky, cams.length, o.correct ? 1 : 0, o.blend ? 1 : 0, lutSlots.N);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, imgSlots.tex); gl.uniform1i(loc.img, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, lutSlots.tex); gl.uniform1i(loc.lut, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tablesTex); gl.uniform1i(loc.tables, 2);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return canvas;
    }
    /** Lets the GPU memory go (the app releases its slots 10 s after the last mosaic). */
    function release() {
      if (!lost) {
        if (imgSlots.tex) gl.deleteTexture(imgSlots.tex);
        if (lutSlots.tex) gl.deleteTexture(lutSlots.tex);
      }
      imgSlots.tex = null; lutSlots.tex = null; imgScale.clear();
    }
    setInterval(() => { if (imgSlots.tex && Date.now() - lastUsed > 10000) release(); }, 5000);
    return { draw, release, canvas, gl, MAX_CAMS, lost: () => lost || gl.isContextLost() };
  }

  const api = { create, MAX_CAMS, failure: null };   // failure: why the last create() gave null (a plain sentence)
  root.LeoSkyGL = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

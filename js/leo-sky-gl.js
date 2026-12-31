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
  const MAX_CAMS = 32, CAM_VEC4 = 19;
  // How far a pixel's light has aurora's color goes with its alpha, and the alpha weighs its color between two pixels: until 2026-12-26 it went to 2, and halfway
  // between a pixel at 1 and one at 2 the second had two thirds of the color. At a sixteenth it has 52 %, and the steps of a half float are 1/64 of the whole.
  const FREE = 16;

  const VS = `#version 300 es
  in vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const FS = `#version 300 es
  precision highp float; precision highp int;
  precision highp sampler2DArray; precision highp usampler2DArray;
  uniform vec4 uGeom;            // x, y: the sphere's center [device px, y down]; z: its radius [px]; w: the target's height [px]
  uniform vec3 uRight, uDown, uToward;   // the view's axes, Earth-fixed (GEO)
  uniform ivec4 uSky;            // x: cameras; y: viewing correction on; z: seams blended; w: lookup size
  const float MOON_NEAR = 0.209440, MOON_FAR = 0.610865;   // 12 and 35 deg from the Moon (SkyMosaic.MOON_GLARE)
  const float MOON_LOW = 0.436332;                         // 25 deg nearer the Moon at 10 deg of elevation, none from 30 (SkyMosaic.MOON_LOW)
  const float LOW_NEAR = 0.104720, LOW_FAR = 0.279253;     // 6 and 16 deg of elevation (SkyMosaic.LOW_FADE)
  const float GHOST_FADE = 0.104720;                       // 6 deg about a reflection of the Moon (SkyMosaic.GHOST_FADE)
  uniform int uLight;            // 1: only the light (each camera's dark-sky level out, the rest added to the globe)
  layout(std140) uniform Cams { vec4 cam[${MAX_CAMS * CAM_VEC4}]; };
  uniform sampler2DArray uImg;   // RGBA16F, one image per slice (premultiplied by alpha: 1 where drawn, up to 1/${FREE} more where the light has aurora's color, 0 where not)
  uniform usampler2DArray uLut;  // RG16UI, the lookups (0xFFFF = none)
  uniform sampler2D uTables;     // R32F 92 × 4: the viewing-correction factor per degree of elevation, per network
  out vec4 frag;

  // one camera: s (zenith, w cos edge), e (east, w 1/sin edge), n (north, w R/(R+h)), img (x,y share of slice, z scale,
  // w palette 0 gray 1 heat 2 color), misc (x image slice, y lookup slice, z correction table, w layer),
  // look (x stretch q, y crossfade tau, z edge fade, w disc edge [rad]), axis (xyz: the Moon's
  // direction in the station's sky, east, north, up, or the zenith; w: the glare's strength, 0 with no Moon), dark (nine rows:
  // the dark-sky curve's 12 nodes per channel, in scaled units, SkyMosaic.skyLevels), gain (x: the brightness it is drawn at,
  // y: how good its sky is, less in twilight, z: where a calibration's circle ends, its radius as a share of the frame, 0 for none, w: what light that
  // nobody has judged stays under, 0 for a camera with a cloud verdict: see judged), ghost (two rows: where the lens shows the Moon again, xyz, and the radius left out
  // [rad], 0 for none, SkyMosaic.ghosts)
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

  // the line of sight to this point (q: the point about the station): east, north, up in the station's sky
  vec3 sight(int i, vec2 q, float cg) {
    float sn = max(length(q), 1e-6), el = atan(cg - K(i, 2).w, sn);
    return vec3(cos(el) * q / sn, sin(el));
  }
  float apart(vec3 a, vec3 b) { return acos(clamp(dot(a, b), -1.0, 1.0)); }
  // how much of the light there is drawn (SkyMosaic.worth and spared). x: none in the Moon's glare, which reaches farther low in the
  // sky, nor where the lens shows the Moon again; and less and less below 16 deg of elevation (y), where one of a camera's pixels
  // covers a hundred km of the map and the horizon's own lights are
  vec2 worth(int i, vec3 dir) {
    float el = asin(clamp(dir.z, -1.0, 1.0)), w = K(i, 6).w;
    float a = apart(dir, K(i, 6).xyz) - MOON_LOW * (1.0 - smoothstep(0.174533, 0.523599, el));
    float m = 1.0 - w * (1.0 - smoothstep(MOON_NEAR, MOON_FAR, a));
    for (int j = 17; j < 19; j++) { vec4 g = K(i, j); if (g.w > 0.0) m *= 1.0 - w * (1.0 - smoothstep(g.w, g.w + GHOST_FADE, apart(dir, g.xyz))); }
    return vec2(m, smoothstep(LOW_NEAR, LOW_FAR, el));
  }
  // how much is drawn near the end of the circle a REGO calibration covers (uv: the place in the frame): it ends in the middle of the sky it
  // sees (GILL's at 13 deg of elevation to the northwest), and the light stopped there in a sawtooth
  // How far a picture still counts near its own end: the calibration's circle, and, only the light, the frame's sides. TREx's color frames
  // are 553 x 480, so the circle of the sky is cut above and below, and a bright storm ended there on a hard dark mound (2023-04-24 04:10 UT)
  float rimAt(int i, vec2 uv) {
    float R = K(i, 16).z, r = R > 0.0 ? smoothstep(0.0, 0.03, R - length(uv - 0.5)) : 1.0;
    if (uLight == 1) { vec2 b = min(uv, 1.0 - uv); r *= smoothstep(0.0, 0.05, min(b.x, b.y)); }
    return r;
  }
  float node(int i, int c, int j) { return K(i, 7 + 3 * c + j / 4)[j % 4]; }
  // the dark sky at that angle, per channel (the curve's last node: 150 deg from the Moon, 84 from the zenith)
  vec3 darkAt(int i, float a) {
    float f = min(a / (K(i, 6).w > 0.0 ? 2.617994 : 1.466077) * 11.0, 10.999);
    int j = int(f); float t = f - float(j);
    return vec3(mix(node(i, 0, j), node(i, 0, j + 1), t), mix(node(i, 1, j), node(i, 1, j + 1), t), mix(node(i, 2, j), node(i, 2, j + 1), t));
  }

  // REGO's red: gist_heat
  vec3 heat(float x) { return clamp(vec3(1.5 * x, 2.0 * x - 1.0, 4.0 * x - 3.0), 0.0, 1.0); }
  vec3 skyColor(vec3 val, int i, float cg, vec3 dark) {
    vec4 img = K(i, 3), n = K(i, 2), misc = K(i, 4), look = K(i, 5);
    float sc = 1.0;
    if (uSky.y == 1) {
      float el = atan(cg - n.w, sqrt(max(0.0, 1.0 - cg * cg))) * 57.29577951308232;
      float x = clamp(el, 0.0, 90.0);
      int t = min(89, int(x));
      int row = int(misc.z);
      sc /= mix(texelFetch(uTables, ivec2(t, row), 0).r, texelFetch(uTables, ivec2(t + 1, row), 0).r, x - float(t));
    }
    vec3 x = val * img.z;
    if (uLight == 1) x = max(vec3(0.0), x - dark);
    x *= sc;
    if (look.x > 0.0) {
      float q = look.x, a = log(q + sqrt(q * q + 1.0));
      vec3 y = x * q;
      x = log(y + sqrt(y * y + 1.0)) / a;       // asinh, sign kept for y >= 0 (counts above dark can dip below 0)
      x = mix(-log(-y + sqrt(y * y + 1.0)) / a, x, step(0.0, y));
    }
    x = clamp(x, 0.0, 1.0);
    if (img.w < 0.5) return vec3(x.r);
    // (REGO's palette comes after the cap: see tint)
    if (img.w < 1.5) return vec3(x.r);
    return x;
  }

  // A camera's light as it is drawn there, before anything is blended. Without UCalgary's verdict it stays under the cap (SkyMosaic.UNJUDGED_TOP), pressed
  // and not cut off, by its strongest channel, so that form and hue stay (SkyMosaic.underCap): all of a white-light camera's, and of a color camera's
  // what has not aurora's color. Where it has (SkyMosaic.auroraSpots), the picture's alpha is up to 1/${FREE} over 1. A REGO camera's is one brightness, before its palette:
  // its cap is lower, so that the red it is drawn in stays under the same share (SkyMosaic.UNJUDGED_RED).
  vec3 judged(vec3 c, int i, float alpha) {
    float cap = K(i, 16).w;
    if (cap <= 0.0) return c;
    return mix(c / (1.0 + max(c.r, max(c.g, c.b)) * (1.0 / cap - 1.0)), c, clamp((alpha - 1.0) * ${FREE}.0, 0.0, 1.0));
  }
  // The alpha of the drawn pixels at a place in a picture (v: the sample there). Where the picture ends, the sample's alpha is lower than theirs: the pixels that
  // are not drawn are in it. A light free of the cap read as one under it there, and a dark line ran along the end of the picture (SkyMosaic.bilinearRGBA in the Mac app)
  float drawnAlpha(int i, vec3 at, float a) {
    if (K(i, 16).w <= 0.0) return a;
    ivec2 size = textureSize(uImg, 0).xy;
    vec2 f = at.xy * vec2(size) - 0.5;
    ivec2 i0 = ivec2(floor(f));
    vec2 w = f - vec2(i0), sum = vec2(0.0);
    for (int dy = 0; dy < 2; dy++) for (int dx = 0; dx < 2; dx++) {
      float t = texelFetch(uImg, ivec3(clamp(i0 + ivec2(dx, dy), ivec2(0), size - 1), int(at.z)), 0).a;
      if (t > 0.0) sum += (dx == 1 ? w.x : 1.0 - w.x) * (dy == 1 ? w.y : 1.0 - w.y) * vec2(t, 1.0);
    }
    return sum.x / max(sum.y, 1e-6);
  }
  // REGO's brightness in its palette, for the whole pictures, where each camera is colored by itself. (Only the light: the palette comes last, once the cameras are
  // blended, so that a fainter red is a darker one)
  vec3 tint(vec3 c, int i) { float w = K(i, 3).w; return w > 0.5 && w < 1.5 ? heat(c.r) : c; }

  // Only the light: a layer laid over what is under it. A: how far it reaches here (its cameras' edges), L: its light, cover: how
  // much of this sky it shows. What it does not show of it (the Moon's glare, the low sky) is left to the layer below.
  vec4 lay(vec4 under, float A, vec3 L, float cover) { return vec4(A * L + under.rgb * (1.0 - A * cover), A + under.a * (1.0 - A)); }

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
      // S: the weights' sum, V: the pictures' by weight, A: how far the layer reaches here (its cameras' edges).
      // Only the light: M: how much of their light the Moon leaves, by weight; E: how much of this sky the cameras show together. Low
      // between two stations each shows a part of its light, and the two parts add up to at most the whole: with one part drawn, the
      // light had a dark gap between every two stations (until 2026-12-21)
      float m = -1e30, S = 0.0, A = 0.0, M = 0.0, E = 0.0, layer = -1.0;
      vec3 V = vec3(0.0);
      for (int i = 0; i < ${MAX_CAMS}; i++) {
        if (i >= count) break;
        vec4 s = K(i, 0), e = K(i, 1), nn = K(i, 2), img = K(i, 3), misc = K(i, 4), look = K(i, 5);
        if (misc.w != layer) {
          if (S > 0.0) outc = uLight == 1 ? lay(outc, A, V / S * min(1.0, E * S / max(M, 1e-6)), min(M / S, E)) : vec4(V / S * A, A) + outc * (1.0 - A);
          layer = misc.w; m = -1e30; S = 0.0; A = 0.0; M = 0.0; E = 0.0; V = vec3(0.0);
        }
        float cg = dot(n, s.xyz);
        if (cg < s.w) continue;
        vec2 q = vec2(dot(n, e.xyz), dot(n, nn.xyz)) * e.w;
        vec3 l = lut(int(misc.y), vec2(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5));
        if (l.z <= 0.25) continue;
        vec2 fuv = (l.xy / l.z) * img.xy;
        vec4 v = texture(uImg, vec3(fuv, misc.x));
        if (v.a < 0.5) continue;
        float alpha = drawnAlpha(i, vec3(fuv, misc.x), v.a);
        float g = acos(min(cg, 1.0));
        float rim = rimAt(i, l.xy / l.z), fade = smoothstep(0.0, 1.0, (look.w - g) / look.z) * rim;
        if (fade <= 0.0) continue;
        vec3 col;
        float ex = -g / look.y, moon = 1.0;
        if (uLight == 1) {
          // where a camera's light is drawn fainter or not at all (the Moon, twilight), a neighbor that sees that sky better draws it. The
          // eighth power: the weights fall by e every 45 km from a station, so with the square a camera drawn at a tenth still outweighed
          // its neighbor for 100 km around it and left a hole there. (Not by the elevation, k.y: that falls with the distance as the weights
          // do, and with its eighth power two neighbors met in a seam 20 km wide, through the brightest arc of 2026-09-12, instead of 100.)
          vec3 dir = sight(i, vec2(dot(n, e.xyz), dot(n, nn.xyz)), cg);
          vec2 k = worth(i, dir), gain = K(i, 16).xy;
          moon = k.x; ex += 8.0 * log(k.x * gain.x * gain.y + 0.001); E += k.x * k.y * rim;
          col = moon * judged(gain.x * skyColor(v.rgb / v.a, i, cg, darkAt(i, apart(dir, K(i, 6).xyz))), i, alpha);
        } else col = tint(judged(skyColor(v.rgb / v.a, i, cg, vec3(0.0)), i, alpha), i);
        if (ex > m) { float r = exp(m - ex); S *= r; V *= r; M *= r; m = ex; }
        float w = exp(ex - m) * fade;
        S += w; V += w * col; M += w * moon; A = max(A, fade);
      }
      if (S > 0.0) outc = uLight == 1 ? lay(outc, A, V / S * min(1.0, E * S / max(M, 1e-6)), min(M / S, E)) : vec4(V / S * A, A) + outc * (1.0 - A);
    } else if (count > 0) {
      float best = -2.0, layer = -1.0, aa = 0.0, shows = 1.0, had = 0.0;     // had: how good the sky of the camera picked so far is here, shows: how much of it
      vec3 pick = vec3(0.0);
      for (int i = 0; i < ${MAX_CAMS}; i++) {
        if (i >= count) break;
        vec4 s = K(i, 0), e = K(i, 1), nn = K(i, 2), img = K(i, 3), misc = K(i, 4);
        if (misc.w != layer) {
          if (best > -2.0) outc = uLight == 1 ? lay(outc, aa, pick, shows) : vec4(pick * aa, aa) + outc * (1.0 - aa);
          layer = misc.w; best = -2.0;
        }
        float cg = dot(n, s.xyz);
        if (cg < s.w || (uLight == 0 && cg <= best)) continue;
        vec2 q = vec2(dot(n, e.xyz), dot(n, nn.xyz)) * e.w;
        vec3 l = lut(int(misc.y), vec2(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5));
        if (l.z <= 0.25) continue;
        vec2 fuv = (l.xy / l.z) * img.xy;
        vec4 v = texture(uImg, vec3(fuv, misc.x));
        if (v.a < 0.5) continue;
        float alpha = drawnAlpha(i, vec3(fuv, misc.x), v.a);
        if (uLight == 1) {
          // the camera that sees the point highest among those that draw a third of their light there, else the one that draws most
          vec3 dir = sight(i, vec2(dot(n, e.xyz), dot(n, nn.xyz)), cg);
          vec2 k = worth(i, dir), gain = K(i, 16).xy;
          float good = k.x * k.y * gain.x * gain.y;
          if (best > -2.0 && !(good >= 0.33 ? had < 0.33 || cg > best : had < 0.33 && good > had)) continue;
          had = good; shows = k.x * k.y * rimAt(i, l.xy / l.z);
          pick = shows * judged(gain.x * skyColor(v.rgb / v.a, i, cg, darkAt(i, apart(dir, K(i, 6).xyz))), i, alpha);
        } else pick = tint(judged(skyColor(v.rgb / v.a, i, cg, vec3(0.0)), i, alpha), i);
        best = cg;
        float dc = abs(dot(dnx, s.xyz)) + abs(dot(dny, s.xyz));
        aa = clamp((cg - s.w) / max(dc, 1e-7), 0.0, 1.0);
      }
      if (best > -2.0) outc = uLight == 1 ? lay(outc, aa, pick, shows) : vec4(pick * aa, aa) + outc * (1.0 - aa);
    }
    if (uLight == 1) {
      // light added to the globe: the darker the sky, the more of the map shows. Where a camera sees, a faint veil says so.
      vec3 c = clamp(outc.rgb, 0.0, 1.0);
      if (count > 0 && K(0, 3).w > 0.5 && K(0, 3).w < 1.5) c = heat(c.r);
      float L = max(c.r, max(c.g, c.b)), veil = 0.05 * min(1.0, outc.a) * (1.0 - L);
      frag = vec4(c + veil, L + veil) * cover;
      return;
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
      loc = { geom: U("uGeom"), right: U("uRight"), down: U("uDown"), toward: U("uToward"), sky: U("uSky"), light: U("uLight"),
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
    /** Slices for n cameras: 8, 16 or 32. Grown one by one, every camera that arrived sent all the others' pictures again. */
    const capacity = (n) => (n <= 8 ? 8 : n <= 16 ? 16 : MAX_CAMS);
    function ensureImages(w, h, n) {
      if (imgSlots.tex && imgSlots.w >= w && imgSlots.h >= h && imgSlots.n >= n) return false;
      if (imgSlots.tex) gl.deleteTexture(imgSlots.tex);
      const W = Math.max(w, imgSlots.tex ? imgSlots.w : 0), H = Math.max(h, imgSlots.tex ? imgSlots.h : 0), Nn = capacity(n);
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
      const Nn = capacity(n);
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
      const src = img.rgba, free = img.free, buf = new Float32Array(4 * uw * uh);
      let big = 0;
      for (let i = 0; i < src.length; i++) { const v = Math.abs(src[i]); if (isFinite(v) && v > big) big = v; }
      let scale = 1;
      while (big * scale * (free ? 1 + 1 / FREE : 1) > 65504) scale *= 0.5;
      for (let y = 0; y < h && y < uh; y++) for (let x = 0; x < w && x < uw; x++) {
        const o = 4 * (y * w + x), d = 4 * (y * uw + x), a = src[o + 3];
        if (a > 0) for (let k = 0; k < 3; k++) { const v = src[o + k]; buf[d + k] = isFinite(v) ? v * scale * (free ? 1 + free[o / 4] / FREE : 1) : 0; }
        buf[d + 3] = a > 0 ? (free ? 1 + free[o / 4] / FREE : 1) : 0;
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
      for (const k of [...imgScale.keys()]) if (!wantImg.has(k)) imgScale.delete(k);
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
     * right, down, toward (unit vectors, Earth-fixed), blend, correct, light, tables (Float32Array 92 × networks),
     * cams: [{ image {width, height, rgba, serial}, lookup {id, size, uv}, k: the nineteen vec4 of the camera (see the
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
      gl.uniform1i(loc.light, o.light ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, imgSlots.tex); gl.uniform1i(loc.img, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, lutSlots.tex); gl.uniform1i(loc.lut, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tablesTex); gl.uniform1i(loc.tables, 2);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return canvas;
    }
    /** Lets the GPU memory go (the app releases its slots 10 s after the last mosaic). On a phone and an iPad the canvas goes with it, and all of it at once when the page is left. */
    const HAND = root.HsoDevice && root.HsoDevice.hand;
    function release() {
      if (!lost) {
        if (imgSlots.tex) gl.deleteTexture(imgSlots.tex);
        if (lutSlots.tex) gl.deleteTexture(lutSlots.tex);
      }
      imgSlots.tex = null; lutSlots.tex = null; imgScale.clear();
      if (HAND) canvas.width = canvas.height = 1;
    }
    setInterval(() => { if ((imgSlots.tex || (HAND && canvas.width > 1)) && Date.now() - lastUsed > 10000) release(); }, 5000);
    if (HAND) document.addEventListener("visibilitychange", () => { if (document.hidden && imgSlots.tex) release(); });
    return { draw, release, canvas, gl, MAX_CAMS, lost: () => lost || gl.isContextLost() };
  }

  const api = { create, MAX_CAMS, failure: null };   // failure: why the last create() gave null (a plain sentence)
  root.LeoSkyGL = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

/* The two magnetosphere figures of the home page (the hero and the reconnection figure) drawn on the GPU.
 *
 * The physics stays where it was, in js/gfx/meridian.js: one flux function Ψ(x, z), whose contours are the field
 * lines, and the solar wind's travel time τ(x, z). This file only turns the two into a picture, pixel by pixel, in a
 * fragment shader:
 *
 * - A field line is a contour of Ψ − W(t), found at every pixel from Ψ itself. So a line has no points to jump
 *   between, and no two can cross. Its color is a function of Ψ too: gold until it has reached the nose, violet once
 *   it is open, blue where it is closed.
 * - The solar wind's streaks and its denser and thinner parts are a pattern on (ρ₀, τ − t): ρ₀ is a parcel's distance
 *   from the Sun–Earth line far upstream and τ − t is constant along its path. A pattern of the two is carried by the
 *   flow exactly, so it slows and closes up at the bow shock, turns, and speeds up again around the flanks, together
 *   with the field lines.
 * - In the magnetosheath the brightness follows the Rankine–Hugoniot jump of the density at the shock. On the lines
 *   opened most recently a little of that plasma comes in along the magnetopause (the mantle). The warm plasma sheet
 *   is on closed lines only.
 *
 * What moves the picture is a handful of numbers a frame, so the script's own work is small. Names, spacecraft and
 * arrowheads are drawn over it by the figure, on its own 2-D canvas.
 *
 * HX.magView(over) puts a canvas under `over` and returns the view, or null where WebGL 2 is missing.
 */
(function () {
  "use strict";
  const HX = window.HX, { clamp, smooth, M } = HX;

  const VERT = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

  const FRAG = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uTab, uTau, uFluxA, uFluxB, uMap, uBelt;
uniform vec2 uSize, uEarth;      // the canvas and the Earth's place on it, CSS pixels
uniform float uDpr, uK, uS;      // device pixels per CSS pixel; CSS pixels per Earth radius; the boundaries' size
uniform vec4 uGrid;              // the flux grid: x0, spacing, columns, rows (z ≥ 0)
uniform float uMix;              // between the two flux pictures
uniform vec4 uTauDim;            // the travel-time table: angle samples, depth samples, largest angle, τ at the nose
uniform vec2 uRho;               // the exponent of the mass flux's share, 1/G; X_REF
uniform vec4 uPsi;               // Ψ at the day side's X-point and at the tail's; the flux between lines; Ψ per R_E of τ
uniform vec4 uShell;             // Ψ of the shells inside which lines are at rest: day (< 0), night (> 0); Ψ at the near-Earth X-line; the plasma sheet's thickness
uniform float uPhase;            // the lines' phase, in lines
uniform float uWind;             // how far the solar wind has come [R_E]
uniform float uGust;             // how much its density varies
uniform vec4 uTail;              // the tail: x where the plasma sheet's glow begins, x of the near-Earth X-line, how far it has formed, how fast it reconnects
uniform vec4 uBlob;              // the plasmoid: x of its middle, half its length, its strength, the pulse at the nose
uniform vec4 uQuiet, uQuietB;    // two boxes of words: left, top, right, bottom
uniform vec2 uHush;              // how far the lines, and the streaks, step back under the words
uniform mat3 uGeo;               // view → Earth-fixed
uniform vec4 uOval;              // the oval's poleward edge at noon and midnight, its equatorward edge at noon and midnight [colatitude, rad]
uniform vec4 uGlow;              // the aurora's brightness by day and by night; how much of the picture has faded in; belts
uniform float uFine;             // 1 where there is room for fine streaks
uniform vec4 uCap;               // the polar cap from above: its middle [CSS px], its radius, the colatitude at its edge [rad]; radius 0 for none
uniform vec3 uBreak;             // the substorm's aurora: its brightness, how far poleward it has grown (0 to 1), its middle [h of local time from midnight]
out vec4 outC;

const float PI = 3.14159265;
const vec3 IMF = vec3(0.961, 0.784, 0.373), CLOSED = vec3(0.588, 0.784, 1.0), OPEN = vec3(0.745, 0.627, 1.0), LOOSE = vec3(1.0, 0.69, 0.47);
const vec3 SHOCK = vec3(0.62, 0.878, 1.0), PAUSE = vec3(0.804, 0.871, 1.0), WIND = vec3(1.0, 0.94, 0.8), AURORA = vec3(0.353, 1.0, 0.647);

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec4 tab(float th, int row) {
  float n = float(textureSize(uTab, 0).x - 1), f = clamp(th / PI, 0.0, 1.0) * n; int i = min(int(f), int(n) - 1);
  return mix(texelFetch(uTab, ivec2(i, row), 0), texelFetch(uTab, ivec2(i + 1, row), 0), f - float(i));
}
float tauAt(float th, float w) {                              // the sheath's travel time, on the model's own coordinates
  vec2 f = vec2(clamp(th / uTauDim.z, 0.0, 1.0) * (uTauDim.x - 1.0), clamp(w, 0.0, 1.0) * (uTauDim.y - 1.0));
  ivec2 i = ivec2(min(f, uTauDim.xy - 1.001)); vec2 u = f - vec2(i);
  return mix(mix(texelFetch(uTau, i, 0).r, texelFetch(uTau, i + ivec2(1, 0), 0).r, u.x),
             mix(texelFetch(uTau, i + ivec2(0, 1), 0).r, texelFetch(uTau, i + ivec2(1, 1), 0).r, u.x), u.y);
}
float cubic(sampler2D t, vec2 f) {                            // a cubic B-spline: the contours of it are smooth curves
  ivec2 n = textureSize(t, 0) - 1, i = ivec2(floor(f)); vec2 u = f - vec2(i), v = 1.0 - u;
  vec2 w0 = v * v * v / 6.0, w1 = (4.0 - 6.0 * u * u + 3.0 * u * u * u) / 6.0, w2 = (4.0 - 6.0 * v * v + 3.0 * v * v * v) / 6.0, w3 = u * u * u / 6.0;
  float s = 0.0;
  for (int k = -1; k <= 2; k++) {
    float wy = k == -1 ? w0.y : k == 0 ? w1.y : k == 1 ? w2.y : w3.y; int y = abs(i.y + k);   // the sheet z = 0 is a mirror
    y = min(y, n.y);
    s += wy * (w0.x * texelFetch(t, ivec2(clamp(i.x - 1, 0, n.x), y), 0).r + w1.x * texelFetch(t, ivec2(clamp(i.x, 0, n.x), y), 0).r
             + w2.x * texelFetch(t, ivec2(clamp(i.x + 1, 0, n.x), y), 0).r + w3.x * texelFetch(t, ivec2(clamp(i.x + 2, 0, n.x), y), 0).r);
  }
  return s;
}
float dipole(float x, float z) {                              // Meridian's dip0
  float r = length(vec2(x, z)), e = 0.3 * r * smoothstep(2.5, 7.0, r);
  return -x * sqrt(x * x + e * e) / max(r * r * r, 1e-3);
}
/** How far a pixel is under a box of words, 0 to 1, over a soft edge. */
float beneath(vec2 p, vec4 b, float soft) {
  vec2 d = abs(p - 0.5 * (b.xy + b.zw)) - 0.5 * (b.zw - b.xy);
  return 1.0 - smoothstep(-0.35 * soft, soft, length(max(d, 0.0)) + min(max(d.x, d.y), 0.0));
}
/** How much of a line of half-width hw [px] covers this pixel, where f counts lines and g is |∇f| per device pixel. */
float line(float f, float g, float hw) { return clamp(hw + 0.5 - abs(fract(f + 0.5) - 0.5) / max(g, 1e-6), 0.0, 1.0); }
/** The solar wind's density, upstream value 1, by τ − t: soft and slow. The figure's own copy sets the boundaries by it. */
float gust(float u) { return 1.0 + uGust * (0.62 * sin(u * 0.1257) + 0.38 * sin(u * 0.2094 + 1.3)); }
/** Streaks: one parcel to a row and a length L, each a tail that ends in a bright head. */
float streaks(float rho, float u, float side, vec2 px, float dr, float L, float len, float hw, float share, float seed) {
  float q = rho / dr, i = floor(q), id = i * side + seed * 57.0, c = 0.25 + 0.5 * hash(vec2(id, seed));
  float across = clamp(hw + 0.5 - abs(q - i - c) * dr / px.x, 0.0, 1.0);
  if (across <= 0.0) return 0.0;
  float a = u / L + hash(vec2(id, seed + 3.0)) * 7.0, j = floor(a), pos = (a - j) * L, k = hash(vec2(id + 0.5, j + seed));
  float ln = len * (0.55 + 0.9 * hash(vec2(j, id))), edge = max(px.y, 0.02);
  return across * step(k, share) * pow(clamp(pos / ln, 0.0, 1.0), 1.6) * clamp((ln - pos) / edge + 0.5, 0.0, 1.0) * (0.35 + 0.65 * hash(vec2(j + 9.0, id)));
}

/** The aurora at a colatitude: a band between the oval's two edges, given at noon and at midnight, and the substorm's
 *  part of it, which starts at the equatorward edge before midnight and grows poleward. cp is +1 at midnight and -1 at
 *  noon, dusk > 0 on the dusk side. */
float aurora(float co, float cp, float dusk) {
  float m = 0.5 + 0.5 * cp, hi = mix(uOval.x, uOval.y, m), lo = mix(uOval.z, uOval.w, m), mid = 0.5 * (hi + lo), wid = max(0.5 * (lo - hi), 0.012);
  float band = exp(-(co - mid) * (co - mid) / (0.81 * wid * wid)) * mix(uGlow.x, uGlow.y, smoothstep(-0.7, 0.8, cp));
  float lt = atan(dusk, cp) * 12.0 / PI - uBreak.z, top = lo - (lo - hi + 0.02) * (0.25 + 0.75 * uBreak.y);        // hours before midnight
  float bulge = smoothstep(top - 0.012, top + 0.012, co) * smoothstep(lo + 0.02, lo - 0.012, co) * exp(-lt * lt / (1.6 + 9.0 * uBreak.y));
  return band + uBreak.x * bulge;
}
/** The belts' colors, Helios's own: dark violet, magenta, orange, pale yellow. */
vec3 belt(float v) {
  vec3 a = vec3(0.047, 0.031, 0.157), b = vec3(0.408, 0.133, 0.533), c = vec3(0.816, 0.282, 0.361), d = vec3(0.965, 0.620, 0.235), e = vec3(0.988, 0.933, 0.745);
  return v < 0.35 ? mix(a, b, v / 0.35) : v < 0.6 ? mix(b, c, (v - 0.35) / 0.25) : v < 0.82 ? mix(c, d, (v - 0.6) / 0.22) : mix(d, e, (v - 0.82) / 0.18);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr, d0 = uEarth - px;
  float ks = uK * uS, one = 1.0 / (ks * uDpr);               // R_E in a device pixel
  vec2 p = d0 / ks; float x = p.x, z = p.y, az = abs(z), r = length(p), th = atan(az, x), side = z < 0.0 ? -1.0 : 1.0;
  vec4 B = tab(th, 0), J = tab(th, 1);                       // r and arc length of the magnetopause and of the shock; the jump, slopes
  // signed distances to the two boundaries [CSS px], inside negative
  float dMP = (r - B.x) * J.y * ks, dBS = (r - B.z) * J.z * ks;
  float inMP = clamp(0.5 - dMP * uDpr, 0.0, 1.0), inBS = clamp(0.5 - dBS * uDpr, 0.0, 1.0);

  // ── the words: what moves behind them steps back ──
  float under = max(beneath(px, uQuiet, clamp(0.09 * uSize.x, 34.0, 130.0)), beneath(px, uQuietB, 46.0));
  float keepL = 1.0 - uHush.x * under, keepS = 1.0 - uHush.y * under;

  // ── the flux and the flow here ──
  bool outside = dMP > 0.0;
  float w = clamp((r * r - B.x * B.x) / max(B.z * B.z - B.x * B.x, 1e-6), 0.0, 1.0);
  float tau, rho, psi, swept = 0.0;
  if (outside) {
    if (dBS >= 0.0) { tau = uRho.y - x; rho = az; } else { tau = tauAt(th, w); rho = sqrt(pow(w, uRho.x)) * B.z * sin(th); }
    swept = tau - uTauDim.w;
    psi = uPsi.x + uPsi.w * swept;
  } else {
    vec2 g = vec2((x - uGrid.x) / uGrid.y, az / uGrid.y);
    float f = cubic(uFluxA, g); if (uMix > 0.0) f = mix(f, cubic(uFluxB, g), uMix);
    psi = dipole(x, z) + f; tau = 0.0; rho = 0.0;
  }
  float n = (psi - uPsi.x) / uPsi.z, u = tau - uWind;
  vec2 dn = vec2(dFdx(n), dFdy(n)); float gn = min(length(dn), 9.0);

  // ── empty space ──
  float across = px.x / uSize.x;
  vec3 c = mix(vec3(0.050, 0.076, 0.150), vec3(0.012, 0.018, 0.036), smoothstep(0.0, 0.62, across));
  c += vec3(0.10, 0.066, 0.03) * exp(-3.4 * length(vec2(across + 0.06, (px.y / uSize.y - 0.5) * 0.7)));
  {
    vec2 sc = px / 19.0, si = floor(sc), so = vec2(hash(si), hash(si + 7.7)); float sm = hash(si + 3.1);
    float sd = length((sc - si - 0.15 - 0.7 * so) * 19.0);
    float star = step(0.52, sm) * (0.10 + 0.5 * pow(hash(si + 5.3), 3.0)) * exp(-sd * sd / (0.18 + 0.32 * pow(hash(si + 1.9), 4.0)));
    c += vec3(0.86, 0.91, 1.0) * star * mix(1.0, 0.4, inBS) * mix(1.0, 0.3, inMP) * keepS;
  }

  // ── the solar wind and the magnetosheath ──
  if (outside || inMP < 1.0) {
    float sheath = inBS, spread = min(1.0, (rho + 0.6) / (az + 0.6));
    float dens = gust(u);
    // the sheath's plasma: the shock's jump, most at the nose, thinned beside the magnetopause
    float jump = J.x * mix(0.62, 1.0, sqrt(w)) * (0.78 + 0.42 * exp(-th * th * 1.5));
    float gu = length(vec2(dFdx(u), dFdy(u))), fine = 1.0 - smoothstep(0.35, 1.2, gu);
    float cloud = noise(vec2(rho * side * 0.62 + 40.0, u * 0.34)) * 0.62 + noise(vec2(rho * side * 1.7 + 11.0, u * 0.9)) * 0.38 * fine + 0.19 * (1.0 - fine);
    float body = mix(0.30 * dens * (0.45 + 1.1 * cloud), jump * dens * (0.50 + 1.0 * cloud), sheath);
    vec3 hue = mix(vec3(0.034, 0.038, 0.050), vec3(0.036, 0.066, 0.094), sheath);
    c += hue * body * mix(1.0, keepS, 0.65);
    c += vec3(0.05, 0.08, 0.10) * sheath * exp(dBS / (0.8 * ks)) * J.x * 0.34 * mix(1.0, keepS, 0.6);   // just behind the shock
    // streaks of plasma: sparse and long upstream, short and close behind the shock
    vec2 gp = vec2(max(length(vec2(dFdx(rho), dFdy(rho))), 1e-5), gu);
    float s = streaks(rho, u, side, gp, 0.62, 15.0, 1.9, 0.42 * uDpr, 0.8, 1.0) + 0.8 * streaks(rho, u, side, gp, 0.95, 23.0, 2.9, 0.55 * uDpr, 0.8, 2.0)
            + uFine * 0.55 * streaks(rho, u, side, gp, 0.41, 11.0, 1.2, 0.36 * uDpr, 0.75, 4.0);
    s *= 1.0 - smoothstep(0.30, 0.85, gu);                    // where the flow all but stops, at the magnetopause, they would be dust
    c += WIND * s * dens * mix(0.52, 0.60, sheath) * mix(1.0, spread, 0.7) * keepS * (1.0 - inMP) * uGlow.z;
  }

  // ── inside the magnetosphere ──
  if (inMP > 0.0) {
    float day = smoothstep(uPsi.x + 0.6 * uPsi.z, uPsi.x - 0.6 * uPsi.z, psi), night = smoothstep(uPsi.y - 0.5 * uPsi.z, uPsi.y + 0.9 * uPsi.z, psi);
    float beyond = uTail.z * smoothstep(uTail.y + 0.4, uTail.y - 0.6, x);   // tailward of the X-line
    vec3 lobe = mix(vec3(0.054, 0.088, 0.196), vec3(0.027, 0.045, 0.108), smoothstep(4.0, 34.0, r));
    vec3 inner = mix(vec3(0.078, 0.132, 0.262), vec3(0.036, 0.062, 0.138), smoothstep(3.0, 26.0, r));
    vec3 m = mix(lobe, inner, max(day, night * (1.0 - 0.5 * beyond)) * 0.8);
    // sheath plasma on the lines opened last: down the cusps and along the magnetopause
    float newly = max(n, 0.0);
    m += vec3(0.055, 0.100, 0.150) * exp(-newly / 3.4) * smoothstep(-0.5, 0.4, n) * (1.0 - night) * smoothstep(1.0, 3.5, r);
    // the plasma sheet: on closed lines from its inner edge (L ≈ 7) to the lobes, brightest at the neutral sheet;
    // tailward of the X-line it is what the X-line has let go
    float ax = x - uTail.y, half0 = (0.9 + 0.045 * max(0.0, -x - 8.0)) * uShell.w * (1.0 - 0.45 * uTail.z * exp(-ax * ax / 12.0));
    float inEdge = smoothstep(uTail.x, uTail.x - 7.0, x) * mix(smoothstep(0.215, 0.165, psi), 1.0, beyond);
    float core = exp(-az * az / (3.6 * half0 * half0)), wide = exp(-az * az / (21.0 * half0 * half0));
    float grain = 0.80 + 0.40 * noise(vec2(x * 0.22 + 3.0, (psi - uPsi.w * uWind) * 90.0));
    m += vec3(0.235, 0.118, 0.060) * (0.62 * core + 0.42 * wide) / sqrt(uShell.w) * grain * night * inEdge;
    float bx = (x - uBlob.x) / uBlob.y;
    m += vec3(0.30, 0.135, 0.055) * uBlob.z * exp(-bx * bx * 2.0 - az * az / (5.3 * half0 * half0)) * night;
    // the X-line: the plasma it heats leaves both ways along the sheet
    if (uTail.z > 0.0) {
      float jet = exp(-az * az / pow(0.42 + 0.05 * abs(ax), 2.0)) * exp(-abs(ax) / 8.5);
      float flow = 0.62 + 0.7 * noise(vec2(abs(ax) * 0.75 - uWind * 1.2, az * 2.2 + 5.0 * step(0.0, ax)));
      m += vec3(0.62, 0.36, 0.17) * jet * flow * uTail.w * smoothstep(uTail.x + 1.0, uTail.x - 4.0, x);
      m += vec3(1.0, 0.80, 0.52) * (0.20 * uTail.z + 0.48 * uTail.w) * exp(-(ax * ax * 0.55 + az * az * 2.4));
    }
    // the outer radiation belt (AE-8, log flux)
    vec2 bt = vec2(x / 16.0 + 0.5, 0.5 - z / 8.0);
    float b0 = abs(x) < 7.9 && az < 3.9 ? texture(uBelt, bt).r : 0.0;
    m += belt(b0 * 0.84) * smoothstep(0.1, 0.9, b0) * smoothstep(7.9, 6.2, r * r * r / max(x * x, 1e-3)) * 0.30 * uGlow.w;
    c = mix(c, m * mix(1.0, keepS, 0.35), inMP);
  }

  // ── field lines ──
  {
    float hw = 0.50 * uDpr, crowd = 1.0 - smoothstep(0.10, 0.34, gn), show = uGlow.z * keepL;
    // moving lines: they enter at the day side's shell and leave at the night side's
    float f = n - uPhase, live = outside ? 1.0 : smoothstep(uShell.x, uShell.x + 1.6 * uPsi.z, psi) * (1.0 - smoothstep(uShell.y - 1.6 * uPsi.z, uShell.y, psi));
    float cov = line(f, gn, hw), halo = exp(-pow((abs(fract(f + 0.5) - 0.5)) / max(gn, 1e-6) / (3.4 * uDpr), 2.0));
    vec3 col; float a;
    if (outside) { col = mix(IMF, OPEN, smoothstep(0.02, 0.75, n)); a = mix(0.72, 0.60, smoothstep(0.0, 0.8, n)); }
    else {
      float dayC = smoothstep(uPsi.x + 0.35 * uPsi.z, uPsi.x - 0.35 * uPsi.z, psi), nightC = smoothstep(uPsi.y - 0.35 * uPsi.z, uPsi.y + 0.35 * uPsi.z, psi);
      // cut loose by the near-Earth X-line: more flux than it has, on its tailward side
      float loose = uTail.z * smoothstep(uTail.y + 0.3, uTail.y - 0.3, x) * smoothstep(uShell.z - 0.3 * uPsi.z, uShell.z + 0.3 * uPsi.z, psi);
      col = mix(mix(OPEN, CLOSED, max(dayC, nightC)), LOOSE, loose);
      a = mix(0.56, 0.68, max(dayC, nightC));
      a *= mix(mix(0.12, 0.42, max(dayC, nightC)), 1.0, smoothstep(1.2, 5.0, r));   // where they gather at the poles
    }
    a *= live * crowd * show;
    c += col * halo * 0.085 * a; c = mix(c, col, cov * a);
    // lines at rest, close to the Earth
    if (!outside) {
      float L = 1.0 / max(abs(psi), 1e-4), q = log(L / 1.6) / log(1.42), gq = min(length(vec2(dFdx(q), dFdy(q))), 9.0);
      float rest = (psi < 0.0 ? smoothstep(uShell.x + 0.02, uShell.x - 0.004, psi) : smoothstep(uShell.y - 0.03, uShell.y + 0.01, psi)) * step(1.45, L) * (1.0 - smoothstep(0.10, 0.3, gq));
      c = mix(c, CLOSED, line(q, gq, 0.44 * uDpr) * 0.30 * rest * show * smoothstep(1.0, 2.0, r));
    }
  }

  // ── the boundaries ──
  {
    float show = mix(1.0, keepL, 0.55);
    float bs = clamp(0.55 * uDpr + 0.5 - abs(dBS) * uDpr, 0.0, 1.0), dash = B.w * ks / 9.5 + 0.25;
    bs *= clamp(2.0 + (0.29 - abs(fract(dash) - 0.5)) * 9.5 * uDpr, 0.0, 1.0);
    c += SHOCK * exp(-dBS * dBS / 25.0) * 0.05 * show; c = mix(c, SHOCK, bs * 0.5 * show);
    c += PAUSE * (exp(-dMP * dMP / 42.0) * 0.10 + 0.05 * exp(-abs(dMP) / 16.0)) * show;
    c = mix(c, PAUSE, clamp(0.72 * uDpr + 0.5 - abs(dMP) * uDpr, 0.0, 1.0) * 0.80 * show);
    // reconnection at the nose: always there, a little brighter as each line opens
    vec2 nose = vec2((r - B.x) * 1.5, z * 0.75); float nz = exp(-dot(nose, nose) * 1.3) * smoothstep(0.6, 0.2, th);
    c += vec3(1.0, 0.87, 0.64) * nz * (0.16 + 0.42 * uBlob.w) * show;
  }

  // ── the Earth ──
  vec2 e = -d0 / uK; float er = length(e);                   // the body does not breathe with the boundaries
  if (er < 1.45) {
    float aa = clamp((1.0 - er) * uK * uDpr + 0.5, 0.0, 1.0), sun = -e.x / max(er, 1e-3);
    c += vec3(0.30, 0.56, 1.0) * exp(-(er - 1.0) * 9.0) * smoothstep(-0.35, 0.75, sun) * 0.55 * (1.0 - aa);
    if (aa > 0.0) {
      vec2 q = e / max(er, 1.0); vec3 v = vec3(q, sqrt(max(0.0, 1.0 - dot(q, q)))), g = uGeo * v;   // the view's right, down, toward
      vec2 uv = vec2(atan(g.y, g.x) / (2.0 * PI) + 0.5, acos(clamp(g.z, -1.0, 1.0)) / PI);
      float lod = log2(float(textureSize(uMap, 0).x) / (2.0 * PI * uK * uDpr));
      vec3 land = textureLod(uMap, uv, max(lod, 0.0)).rgb;
      float mu = -v.x, lit = smoothstep(-0.12, 0.30, mu) * (0.45 + 0.55 * clamp(mu, 0.0, 1.0));      // the Sun is to the left
      vec3 s = (land * 1.45 + vec3(0.012, 0.045, 0.115)) * lit * 1.25 + land * vec3(0.02, 0.03, 0.06) + vec3(0.006, 0.010, 0.026);
      float rim = pow(1.0 - v.z, 3.0);
      s += vec3(0.25, 0.50, 1.0) * rim * (0.75 * lit + 0.05);
      // the aurora: a band about the magnetic poles between the oval's two edges
      s += AURORA * aurora(acos(clamp(abs(v.y), 0.0, 1.0)), v.x / max(length(v.xz), 1e-4), v.z) * (0.9 + 0.8 * rim) * 0.85;
      c = mix(c, s * mix(1.0, keepL, 0.7), aa);
    }
  }
  // ── the northern polar cap from above, the Sun to the left ──
  if (uCap.z > 0.0) {
    vec2 q = (px - uCap.xy) / uCap.z; float qr = length(q), aa = clamp((1.0 - qr) * uCap.z * uDpr + 0.5, 0.0, 1.0);
    c *= 1.0 - 0.5 * smoothstep(1.5, 1.0, qr);
    if (aa > 0.0) {
      float sn = sin(uCap.w), co = asin(min(qr * sn, 1.0)), cz = cos(co), mu = -q.x * sn;
      vec3 v = vec3(q.x * sn, -cz, q.y * sn), g = uGeo * v;                                       // right, down, toward: the dusk side is the near one
      vec2 uv = vec2(atan(g.y, g.x) / (2.0 * PI) + 0.5, acos(clamp(g.z, -1.0, 1.0)) / PI);
      float lod = log2(float(textureSize(uMap, 0).x) * sn / (2.0 * PI * uCap.z * uDpr));
      vec3 land = textureLod(uMap, uv, max(lod, 0.0)).rgb; float lit = smoothstep(-0.10, 0.34, mu);
      vec3 s = (land * 0.62 + vec3(0.010, 0.030, 0.070)) * (0.16 + 0.62 * lit) + vec3(0.006, 0.010, 0.024);
      s += vec3(0.62, 0.52, 0.86) * 0.17 * smoothstep(mix(uOval.x, uOval.y, 0.5 + 0.5 * q.x / max(qr, 1e-3)) + 0.004, 0.0, co);   // the open field's feet
      s += AURORA * aurora(co, q.x / max(qr, 1e-3), q.y) * 0.9;
      s = mix(s, vec3(0.45, 0.58, 0.78), 0.5 * smoothstep(1.0 - 2.2 / uCap.z, 1.0 - 0.6 / uCap.z, qr));
      c = mix(c, s, aa * uGlow.z);
    }
  }
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;                // against banding in the dark blues
  outC = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

  const UNIFORMS = ["uTab", "uTau", "uFluxA", "uFluxB", "uMap", "uBelt", "uSize", "uEarth", "uDpr", "uK", "uS", "uGrid", "uMix", "uTauDim", "uRho", "uPsi", "uShell",
                    "uPhase", "uWind", "uGust", "uTail", "uBlob", "uQuiet", "uQuietB", "uCap", "uBreak", "uHush", "uGeo", "uOval", "uGlow", "uFine"];
  const NOWHERE = [-9e3, -9e3, -8e3, -8e3], NT = 1536, NTH = 720, NW = 65;

  /** The solar wind's density where τ − t is u, as the shader has it. */
  const gust = (u, amp) => 1 + amp * (0.62 * Math.sin(u * 0.1257) + 0.38 * Math.sin(u * 0.2094 + 1.3));

  function magView(over) {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
    if (!gl) return null;
    const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const V = { canvas, gl, ok: false, model: null, lost: false };
    let prog, U, tex;
    const build = () => {
      prog = gl.createProgram();
      const vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, FRAG);
      gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        if (!gl.isContextLost()) console.warn("Helios figures: the GPU picture is off.", gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(prog));
        return false;
      }
      gl.useProgram(prog);
      U = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)]));
      ["uTab", "uTau", "uFluxA", "uFluxB", "uMap", "uBelt"].forEach((n, i) => gl.uniform1i(U[n], i));
      gl.bindVertexArray(gl.createVertexArray());
      tex = [0, 1, 2, 3, 4, 5].map((i) => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
        const f = i < 4 ? gl.NEAREST : gl.LINEAR;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (i > 3) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
        return t;
      });
      return true;
    };
    V.ok = build();
    if (!V.ok) return null;
    const sizes = {};
    const floats = (unit, w, h, data, one) => {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex[unit]);
      if (sizes[unit] === w + "x" + h) { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, one ? gl.RED : gl.RGBA, gl.FLOAT, data); return; }
      sizes[unit] = w + "x" + h;
      gl.texImage2D(gl.TEXTURE_2D, 0, one ? gl.R32F : gl.RGBA32F, w, h, 0, one ? gl.RED : gl.RGBA, gl.FLOAT, data);
    };
    const keep = {};                                          // what the textures hold, to fill them again after a lost context

    /** The model's boundaries and travel times, once for each model. */
    V.setModel = (E) => {
      const t = new Float32Array(2 * NT * 4), th = (i) => Math.PI * i / (NT - 1), far = 4000, rm = [], rb = [];
      const near = (r) => (isFinite(r) ? Math.min(r, far) : far);   // no boundary on a ray straight down the tail
      for (let i = 0; i < NT; i++) { rm.push(near(E.rMP(th(i)))); rb.push(near(E.rBS(th(i)))); }
      let sm = 0, sb = 0;
      for (let i = 0; i < NT; i++) {
        const a = Math.max(0, i - 1), b = Math.min(NT - 1, i + 1), step = (R) => Math.hypot(R[i] * Math.cos(th(i)) - R[a] * Math.cos(th(a)), R[i] * Math.sin(th(i)) - R[a] * Math.sin(th(a)));
        if (i) { sm += Math.min(step(rm), 50); sb += Math.min(step(rb), 50); }
        const slope = (R) => { if (R[b] > 400) return 1; const dr = (R[b] - R[a]) / (th(b) - th(a)); return R[i] / Math.hypot(R[i], dr); };
        const tx = rb[b] * Math.cos(th(b)) - rb[a] * Math.cos(th(a)), tz = rb[b] * Math.sin(th(b)) - rb[a] * Math.sin(th(a));
        const cn = Math.abs(tz) / (Math.hypot(tx, tz) || 1);
        t.set([rm[i], sm, rb[i], sb], 4 * i);
        t.set([M.rh((E.cfg.mach ?? E.cfg.bs.mach) * cn), slope(rm), slope(rb), 0], 4 * (NT + i));
      }
      const G = E.cfg.depletion ?? 0.55, tau = new Float32Array(NTH * NW);
      let thMax = Math.PI;
      for (let i = NT - 1; i > 0 && !isFinite(E.rMP(th(i))); i--) thMax = th(i - 1);
      thMax -= 4e-3;
      for (let i = 0; i < NTH; i++) {
        const q = thMax * i / (NTH - 1), a = E.rMP(q), b = near(E.rBS(q));
        for (let j = 0; j < NW; j++) {
          const w = j / (NW - 1), r = Math.sqrt(a * a + (b * b - a * a) * w) * (1 - 1e-7);
          tau[j * NTH + i] = j === NW - 1 ? 60 - b * Math.cos(q) : E.tauAt(r * Math.cos(q), r * Math.sin(q));
        }
      }
      V.model = E;
      keep.tab = t; keep.tau = tau; keep.dim = [NTH, NW, thMax, E.tauX]; keep.rho = [1 / G, E.cfg.xRef ?? 60];
      floats(0, NT, 2, t); floats(1, NTH, NW, tau, true);
    };
    /** A picture of the flux: Ψ less the dipole's on the grid's northern half. */
    V.fluxOf = (E, reuse = null) => {
      const { nx, nzh, psi, xOf, h } = E, N = nx * (nzh + 1), from = nzh * nx, F = reuse || { data: new Float32Array(N), dip: new Float32Array(N), x0: E.grid.x0, h, nx, nz: nzh + 1 };
      if (!reuse) for (let q = 0; q < N; q++) { const x = xOf(q % nx), z = (q / nx | 0) * h; F.dip[q] = Math.hypot(x, z) < 1.2 ? NaN : E.dipole(x, z); }
      for (let q = 0; q < N; q++) { const d = F.dip[q]; F.data[q] = d === d ? psi[from + q] - d : 0; }
      return F;
    };
    V.setFlux = (F, second = false) => {
      keep[second ? "b" : "a"] = F;
      floats(second ? 3 : 2, F.nx, F.nz, F.data, true);
    };
    const picture = (unit, src, mip) => {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex[unit]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
      if (mip) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); }
    };
    V.setMap = (src) => { keep.map = src; picture(4, src, true); };
    V.setBelts = (src) => { keep.belt = src; picture(5, src, false); };

    V.resize = (w, h, dpr) => {
      const W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      V.w = w; V.h = h; V.dpr = dpr;
    };
    V.draw = (o) => {
      if (V.lost || !keep.a || !keep.tab) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      const F = keep.a;
      gl.uniform2f(U.uSize, V.w, V.h); gl.uniform2f(U.uEarth, o.earth[0], o.earth[1]);
      gl.uniform1f(U.uDpr, canvas.width / V.w); gl.uniform1f(U.uK, o.k); gl.uniform1f(U.uS, o.size ?? 1);
      gl.uniform4f(U.uGrid, F.x0, F.h, F.nx, F.nz); gl.uniform1f(U.uMix, keep.b ? o.mix ?? 0 : 0);
      gl.uniform4f(U.uTauDim, ...keep.dim); gl.uniform2f(U.uRho, ...keep.rho);
      gl.uniform4f(U.uPsi, o.psiXd, o.psiXn, o.dPsi, o.e0); gl.uniform4f(U.uShell, o.shell[0], o.shell[1], o.psiX ?? 9, o.thin ?? 1);
      gl.uniform1f(U.uPhase, o.phase); gl.uniform1f(U.uWind, o.wind); gl.uniform1f(U.uGust, o.gust ?? 0);
      gl.uniform4f(U.uTail, ...o.tail); gl.uniform4f(U.uBlob, ...o.blob);
      gl.uniform4f(U.uQuiet, ...o.quiet); gl.uniform4f(U.uQuietB, ...(o.quietB ?? NOWHERE));
      gl.uniform4f(U.uCap, ...(o.cap ?? [0, 0, 0, 1])); gl.uniform3f(U.uBreak, ...(o.breakup ?? [0, 0, 1])); gl.uniform2f(U.uHush, ...o.hush);
      gl.uniformMatrix3fv(U.uGeo, false, o.geo);
      gl.uniform4f(U.uOval, ...o.oval); gl.uniform4f(U.uGlow, ...o.glow); gl.uniform1f(U.uFine, o.fine ?? 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); V.lost = true; });
    canvas.addEventListener("webglcontextrestored", () => {
      if (!build()) return;
      V.lost = false; for (const k in sizes) delete sizes[k];
      if (keep.tab) { floats(0, NT, 2, keep.tab); floats(1, NTH, NW, keep.tau, true); }
      if (keep.a) V.setFlux(keep.a); if (keep.b) V.setFlux(keep.b, true);
      if (keep.map) V.setMap(keep.map); if (keep.belt) V.setBelts(keep.belt);
      if (V.onrestore) V.onrestore();
    });
    Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
    over.parentNode.insertBefore(canvas, over);
    Object.assign(over.style, { position: "absolute", inset: "0" });
    return V;
  }

  /** The turn from the picture's axes (right, down, toward) to the Earth-fixed frame, column by column, for a view and
   *  an axis and prime meridian given in the same frame. */
  magView.geo = (view, axis, prime, turn) => {
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const e0 = cr(axis, prime), c = Math.cos(turn), s = Math.sin(turn), P = prime.map((v, i) => v * c + e0[i] * s), Ea = cr(axis, P);
    return new Float32Array([view.right, view.down, view.toward].flatMap((v) => [dot(v, P), dot(v, Ea), dot(v, axis)]));
  };
  magView.gust = gust;

  /** The box the figure's words fill, in the canvas's CSS pixels: [left, top, right, bottom], and each line of it. */
  magView.words = (canvas, sel) => {
    const host = canvas.closest("section"), at = canvas.getBoundingClientRect(), out = [];
    if (!host) return { box: [0, 0, 0, 0], list: out };
    for (const el of host.querySelectorAll(sel)) {
      const range = document.createRange(); range.selectNodeContents(el);
      for (const r of range.getClientRects()) if (r.width > 2 && r.height > 2) out.push([r.left - at.left, r.top - at.top, r.right - at.left, r.bottom - at.top]);
    }
    const box = out.length ? out.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) : [-9, -9, -8, -8];
    return { box, list: out };
  };
  /** True where a box [left, top, right, bottom] is clear of every line of words, by `gap` pixels. */
  magView.clear = (b, list, gap = 6) => !list.some((r) => b[0] < r[2] + gap && b[2] > r[0] - gap && b[1] < r[3] + gap && b[3] > r[1] - gap);

  /** How far a point is under the words, 0 to 1: full on a line of them, gone `soft` pixels from it. */
  magView.under = (list, soft = 26) => (x, y) => {
    let d = Infinity;
    for (const r of list) d = Math.min(d, Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - y, 0, y - r[3])));
    return 1 - smooth(0, soft, d);
  };

  const FONT = (o) => `${o.weight || 500} ${o.size || 12}px ${o.mono ? '"IBM Plex Mono", ui-monospace, Menlo, monospace' : '"Inter", "Helvetica Neue", Arial, sans-serif'}`;
  /** The box a name would fill: [left, top, right, bottom]. */
  magView.labelBox = (ctx, str, x, y, o = {}) => {
    ctx.font = FONT(o);
    const w = ctx.measureText(str).width, h = (o.size || 12) * 0.62, l = o.align === "center" ? x - w / 2 : o.align === "right" ? x - w : x;
    return [l, y - h, l + w, y + h];
  };
  /** A name on the picture, with a dark edge, so that a line behind it stops short of the letters as on a map. */
  magView.label = (ctx, str, x, y, o = {}) => {
    ctx.font = FONT(o); ctx.textAlign = o.align || "left"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    const a = ctx.globalAlpha;
    ctx.strokeStyle = "rgb(8,13,28)";
    ctx.globalAlpha = a * 0.42; ctx.lineWidth = 9; ctx.strokeText(str, x, y);
    ctx.globalAlpha = a * 0.7; ctx.lineWidth = 4.4; ctx.strokeText(str, x, y);
    ctx.globalAlpha = a; ctx.fillStyle = o.color; ctx.fillText(str, x, y);
  };

  /** A Kepler orbit in the picture's plane: perigee and apogee [R_E], the angle of apogee from the Sun's direction
   *  [deg, north positive] and the sense it is flown in. at(h) is the place [x, z] after h hours, from perigee. */
  magView.orbit = (rp, ra, apogee, sense = 1) => {
    const a = (rp + ra) / 2, e = (ra - rp) / (ra + rp), period = 1.4066 * Math.pow(a, 1.5), w = apogee * Math.PI / 180, cw = Math.cos(w), sw = Math.sin(w);   // 84.4 min for an orbit at the surface
    const place = (E) => { const u = -a * (Math.cos(E) - e), v = sense * a * Math.sqrt(1 - e * e) * Math.sin(E); return [u * cw - v * sw, u * sw + v * cw]; };
    return { period, place, at(h) {
      const Mn = 2 * Math.PI * (h / period - Math.floor(h / period));
      let E = Mn + e * Math.sin(Mn);
      for (let i = 0; i < 6; i++) E -= (E - e * Math.sin(E) - Mn) / (1 - e * Math.cos(E));
      return place(E);
    } };
  };

  /** The Earth's picture and the outer belt's map, given to the view when they are in. Resolves with the view. */
  magView.pictures = (view) => {
    HX.picture("assets/img/belts-electron-max.png").then((im) => { view.setBelts(im); if (view.onrestore) view.onrestore(); }).catch(() => {});   // the figure stands without it
    return HX.picture("assets/img/earth-equirect.jpg").then((im) => { view.setMap(im); return view; });
  };

  /** Fewer pixels where the frames run long: a laptop or a phone that cannot hold 60 a second gets a coarser picture
   *  under names that stay sharp. Call it with each frame's dt [s]; true when the size has changed. */
  magView.pace = (view, start) => {
    const P = { dpr: start, slow: 0, seen: 0 };
    P.tick = (dt) => {
      if (!(dt > 0) || P.dpr <= 1) return false;
      P.seen++;
      if (P.seen < 30) return false;                          // the page's own start is not the figure's pace
      P.slow = clamp(P.slow + (dt > 1 / 42 ? 1 : -0.7), 0, 40);
      if (P.slow < 40) return false;
      P.slow = 0; P.seen = 0; P.dpr = Math.max(1, P.dpr * 0.72);
      view.resize(view.w, view.h, P.dpr);
      return true;
    };
    return P;
  };

  HX.magView = magView;
})();

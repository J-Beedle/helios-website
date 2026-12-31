/* The LEO view's globe, lit apart from its map (Helios's LEOGlobeShading, the same numbers): day and night, the warm band at the
 * terminator, the air at the limb and the halo off it, and the city lights on the night side. The map is laid on the disc once for a
 * camera; the light, which changes smoothly, is worked out on a coarse grid and drawn over it. So a globe that stands still while the
 * clock runs costs a few drawings a frame, and only its light is worked out again.
 *
 * window.GlobeLight = { lit, GLSL, create() → { apply(o) → canvas, halo(…), lights(o) → canvas | null, quickMap(o) → canvas, want(), get ready, get map } }.
 * js/hsoview.js leoGlobe draws with it where the picture needs the map's tiles, and in a browser without WebGL 2. Everywhere else the graphics card draws
 * the globe (js/globe-gl.js), with the light as it is written here once more for the card (GLSL). */
(function (root) {
  "use strict";
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const NIGHT = 0.16;                                        // the night side keeps this much of the day map
  /** The light at a point whose normal makes cos `c` with the Sun: 0 with the Sun 5.7° down, 1 with it 14.5° up. */
  const lit = (c) => clamp((c + 0.10) / 0.35, 0, 1);
  /** The air's share at the limb, eased out below the horizon, and how warm it is (0 blue, 0.75 at sunset). */
  const airWeight = (c) => (c >= -0.0825 ? lit(c) : 0.05 * smooth(-0.18, -0.0825, c)), airWarmth = (c) => 0.75 * (1 - smooth(-0.05, 0.30, c));
  const AIR = [0.35, 0.55, 1], WARM = [1, 0.55, 0.30], LAMP = [1, 0.80, 0.52], LAMP_GAIN = 1.2;
  const REACH = 1.12;                                        // how far out the halo goes, in radii
  /** The same light in the graphics card's language (js/globe-gl.js), from the same numbers. c: the cosine with the Sun; w: how far the point faces the camera (1 in
   *  the middle of the disc, 0 at its limb); q: the distance from the disc's middle, in radii. */
  const f = (v) => v.toFixed(5), v3 = (a) => `vec3(${a.map(f).join(", ")})`;
  const GLSL = `
  float lit(float c) { return clamp((c + 0.10) / 0.35, 0.0, 1.0); }
  float airWeight(float c) { return c >= -0.0825 ? lit(c) : 0.05 * smoothstep(-0.18, -0.0825, c); }
  float airWarmth(float c) { return 0.75 * (1.0 - smoothstep(-0.05, 0.30, c)); }
  vec3 shaded(vec3 map, vec3 lamp, float c, float w) {       // apply()
    float l = lit(c), t = exp(-(c / 0.08) * (c / 0.08));
    vec3 ground = map * (${f(NIGHT)} + ${f(1 - NIGHT)} * l) * vec3(1.0, 1.0 - 0.12 * t, 1.0 - 0.26 * t);
    vec3 air = 0.35 * (1.0 - w) * (1.0 - w) * airWeight(c) * mix(${v3(AIR)}, ${v3(WARM)}, airWarmth(c));
    return ground + air + lamp * (1.0 - l) * (1.0 - l);
  }
  vec3 plain(vec3 map, float c, float w) {                   // hsoview.js globeImage(), the small globe of the other views
    float l = lit(c);
    return map * (${f(NIGHT)} + ${f(1 - NIGHT)} * l) + (l > 0.05 ? 0.35 * (1.0 - w) * (1.0 - w) * l * ${v3(AIR)} : vec3(0.0));
  }
  vec4 halo(float c, float q) {                              // halo(): color and strength
    float h = max(0.0, q - 1.0), warm = airWarmth(c) * smoothstep(-0.3, 0.0, c) * 0.6;
    float a = (0.30 * exp(-h / 0.034) + 0.16 * exp(-h / 0.010)) * (1.0 - smoothstep(${f(0.6 * (REACH - 1))}, ${f(REACH - 1)}, h)) * (0.16 + 0.84 * smoothstep(-0.18, 0.30, c));
    return vec4(mix(vec3(0.44, 0.72, 1.0), ${v3(WARM)}, warm), a);
  }`;

  function create(o) {
    const canvas = () => document.createElement("canvas"), shade = canvas(), air = canvas(), dark = canvas(), out = canvas(), lamps = canvas(), night = canvas(), ring = canvas();
    let maps = null, asked = "", applied = "", ringKey = "";
    const ALL = "assets/img/earth-lights.jpg", HALF = "assets/img/earth-lights-2k.jpg";
    /** NASA's Black Marble 2016 as one channel of light (assets/img/earth-lights.jpg), with two smaller copies. fine: false where the globe is too small on the screen to
     *  show more than the map of half its size (assets/img/earth-lights-2k.jpg, the mean of each four pixels); the whole one takes its place when it is asked for. */
    function want(fine = true) {
      const src = fine ? ALL : HALF;
      if (asked === ALL || asked === src) return;
      asked = src;
      const idle = window.requestIdleCallback ? (f) => window.requestIdleCallback(f, { timeout: 1500 }) : (f) => setTimeout(f, 200);   // once the view stands: reading the map takes a moment
      o.mapOf(src, { wait: Infinity, gray: true, keep: false }).then((T) => idle(() => {
        if (asked !== src) return;
        const px = T.d, top = { w: T.w, h: T.h, d: new Uint8Array(T.w * T.h) };
        for (let i = 0; i < top.d.length; i++) top.d[i] = px[4 * i];
        const half = (m) => { const w = m.w >> 1, h = m.h >> 1, d = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 2 * y * m.w + 2 * x; d[y * w + x] = (m.d[i] + m.d[i + 1] + m.d[i + m.w] + m.d[i + m.w + 1] + 2) >> 2; } return { w, h, d }; };
        const mid = half(top); maps = [top, mid, half(mid)];
        lampKey = applied = "";
        if (o.onReady) o.onReady();
      }), (e) => console.warn("[leo] no city lights:", e.message));
    }
    let lampKey = "";
    /** The lights on the disc, black between them: `box` [x0, y0, w, h] of the figure at `res` px a point, the globe r about e, b the
     *  camera's axes and F the Earth's. Null until the map is in. */
    function lights({ box: [x0, y0, w, h], res, e, r, b, F, key }) {
      if (!maps) return null;
      if (key && key === lampKey) return lamps;
      lampKey = key;
      const cw = Math.max(1, Math.round(w * res)), ch = Math.max(1, Math.round(h * res)), rad = maps[0].w / (2 * Math.PI) / (r * res);   // map pixels to one here
      const T = maps[rad > 2.6 ? 2 : rad > 1.3 ? 1 : 0], td = T.d, tw = T.w, th = T.h, TAU = 2 * Math.PI;
      if (lamps.width !== cw || lamps.height !== ch) { lamps.width = cw; lamps.height = ch; }
      const g = lamps.getContext("2d"), img = g.createImageData(cw, ch), d = img.data, u32 = new Uint32Array(d.buffer);
      u32.fill(0xff000000);
      // the camera's axes in the Earth's own
      const [R, D, V] = [b.right, b.down, b.toward].map(a => [F.prime, F.east, F.axis].map(q => a[0] * q[0] + a[1] * q[1] + a[2] * q[2]));
      for (let y = 0; y < ch; y++) {
        const v = (y0 + (y + 0.5) / res - e[1]) / r;
        for (let x = 0; x < cw; x++) {
          const u = (x0 + (x + 0.5) / res - e[0]) / r, rr = u * u + v * v;
          if (rr > 1) continue;
          const wz = Math.sqrt(1 - rr), px = u * R[0] + v * D[0] + wz * V[0], py = u * R[1] + v * D[1] + wz * V[1], pz = u * R[2] + v * D[2] + wz * V[2];
          const fx = (Math.atan2(py, px) / TAU + 0.5) * tw - 0.5, fy = (0.5 - Math.asin(pz > 1 ? 1 : pz < -1 ? -1 : pz) / Math.PI) * th - 0.5;
          const xf = Math.floor(fx), yf = fy < 0 ? 0 : fy > th - 2 ? th - 2 : Math.floor(fy), xa = (xf + tw) % tw, xb = (xf + 1 + tw) % tw, k = yf * tw;
          const p = td[k + xa], q = td[k + xb], s = td[k + tw + xa], t = td[k + tw + xb];
          if (!(p | q | s | t)) continue;
          const tx = fx - xf, ty = clamp(fy - yf, 0, 1), l = ((p * (1 - tx) + q * tx) * (1 - ty) + (s * (1 - tx) + t * tx) * ty) * LAMP_GAIN, i = 4 * (y * cw + x);
          d[i] = l * LAMP[0]; d[i + 1] = l * LAMP[1]; d[i + 2] = l * LAMP[2];
        }
      }
      g.putImageData(img, 0, 0);
      return lamps;
    }
    /** The map on the disc for a frame in which the globe moves: the nearest map pixel, drawn into `cv` (hsoview.js globeWindow draws it at rest). */
    function quickMap({ cv, box: [x0, y0, w, h], res, e, r, b, F, T }) {
      const cw = Math.max(1, Math.round(w * res)), ch = Math.max(1, Math.round(h * res)), tw = T.w, th = T.h, ka = tw / (2 * Math.PI), kb = th / Math.PI, rp = r * res;
      if (T.u32 === undefined) T.u32 = new Uint32Array(T.d.buffer, T.d.byteOffset, T.d.length >> 2);
      if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
      const g = cv.getContext("2d"), img = g.createImageData(cw, ch), out32 = new Uint32Array(img.data.buffer), t32 = T.u32;
      const [R, D, V] = [b.right, b.down, b.toward].map(a => [F.prime, F.east, F.axis].map(q => a[0] * q[0] + a[1] * q[1] + a[2] * q[2]));
      const r0 = R[0], r1 = R[1], r2 = R[2], v0 = V[0], v1 = V[1], v2 = V[2], edge = Math.max(0, 1 - 1 / rp) ** 2;
      for (let y = 0; y < ch; y++) {
        const v = (y0 + (y + 0.5) / res - e[1]) / r, dx = v * D[0], dy = v * D[1], dz = v * D[2], m = 1 - v * v;
        if (m <= 0) continue;
        const half = Math.sqrt(m) * r, a = Math.max(0, Math.floor((e[0] - half - x0) * res)), z = Math.min(cw, Math.ceil((e[0] + half - x0) * res));   // the row's part on the disc
        for (let x = a; x < z; x++) {
          const u = (x0 + (x + 0.5) / res - e[0]) / r, q = m - u * u;
          if (q < 0) continue;
          const wz = Math.sqrt(q), pz = u * r2 + dz + wz * v2;
          let i = ((Math.atan2(u * r1 + dy + wz * v1, u * r0 + dx + wz * v0) + Math.PI) * ka) | 0, j = ((Math.PI / 2 - Math.asin(pz > 1 ? 1 : pz < -1 ? -1 : pz)) * kb) | 0;
          if (i >= tw) i = tw - 1;
          if (j >= th) j = th - 1;
          const px = t32[j * tw + i];
          out32[y * cw + x] = 1 - q > edge ? (px & 0xffffff) | (Math.round(255 * clamp((1 - Math.sqrt(1 - q)) * rp + 0.5, 0, 1)) << 24) : px;
        }
      }
      g.putImageData(img, 0, 0);
      return cv;
    }
    /** The three coarse grids over the box: what the map is multiplied by, the air added to it, and how much of the lights shows. */
    function grids([x0, y0, w, h], e, r, sun, cells, withLamps) {
      const f = Math.min(1, Math.sqrt(cells / (w * h))), gw = Math.max(2, Math.ceil(w * f)), gh = Math.max(2, Math.ceil(h * f)), sx = w / gw, sy = h / gh;
      const made = [shade, air, dark].map(c => { if (c.width !== gw || c.height !== gh) { c.width = gw; c.height = gh; } const g = c.getContext("2d"); return { g, im: g.createImageData(gw, gh) }; });
      const [A, B, C] = made.map(m => m.im.data);
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        let u = (x0 + (x + 0.5) * sx - e[0]) / r, v = (y0 + (y + 0.5) * sy - e[1]) / r;
        const q = Math.sqrt(u * u + v * v);
        if (q > 1) { u /= q; v /= q; }                       // past the limb, the limb's own light: the grid is drawn smoothed
        const wz = q >= 1 ? 0 : Math.sqrt(1 - q * q), c = u * sun[0] + v * sun[1] + wz * sun[2], l = lit(c), s = NIGHT + (1 - NIGHT) * l, i = 4 * (y * gw + x);
        const tw = Math.abs(c) < 0.24 ? Math.exp(-(c / 0.08) * (c / 0.08)) : 0;
        A[i] = 255 * s; A[i + 1] = 255 * s * (1 - 0.12 * tw); A[i + 2] = 255 * s * (1 - 0.26 * tw); A[i + 3] = 255;
        const a = 89.25 * (1 - wz) * (1 - wz) * airWeight(c), k = airWarmth(c);
        for (let j = 0; j < 3; j++) B[i + j] = a * (AIR[j] + (WARM[j] - AIR[j]) * k);
        B[i + 3] = 255;
        C[i + 3] = 255 * (1 - l) * (1 - l);
      }
      made.forEach((m, k) => { if (k < 2 || withLamps) m.g.putImageData(m.im, 0, 0); });
    }
    /** The map in `base` (its own size, transparent off the disc) with the light on it. sun: the Sun's direction on the camera's axes
     *  (right, down, toward). lamps: lights()'s canvas or null. key: what the picture depends on besides the Sun. */
    function apply({ base, box, e, r, sun, lamps: lp, quick, key }) {
      const k = `${key}|${lp ? lampKey : "-"}|${sun.map(v => Math.round(v * 700)).join()}`;     // the Sun by a twelfth of a degree
      if (key && k === applied) return out;
      applied = key ? k : "";
      const W = base.width, H = base.height;
      grids(box, e, r, sun, quick ? 9000 : 40000, !!lp);
      if (out.width !== W || out.height !== H) { out.width = W; out.height = H; }
      const g = out.getContext("2d");
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      g.globalCompositeOperation = "copy"; g.drawImage(base, 0, 0);
      g.globalCompositeOperation = "multiply"; g.drawImage(shade, 0, 0, W, H);
      g.globalCompositeOperation = "lighter"; g.drawImage(air, 0, 0, W, H);
      if (lp) {
        if (night.width !== lp.width || night.height !== lp.height) { night.width = lp.width; night.height = lp.height; }
        const n = night.getContext("2d");
        n.globalCompositeOperation = "copy"; n.drawImage(lp, 0, 0);
        n.globalCompositeOperation = "destination-in"; n.drawImage(dark, 0, 0, night.width, night.height);
        g.drawImage(night, 0, 0, W, H);
      }
      g.globalCompositeOperation = "destination-in"; g.drawImage(base, 0, 0);
      g.globalCompositeOperation = "source-over";
      return out;
    }
    /** The lit air seen edge-on, off the disc: bright on the day side, warm at the terminator, a trace on the night side. */
    function halo(ctx, e, r, sun, quick) {
      const N = quick ? 200 : 420, reach = REACH, k = `${N}|${sun.map(v => v.toFixed(2)).join()}`;
      if (k !== ringKey) {
        ringKey = k; ring.width = ring.height = N;
        const g = ring.getContext("2d"), im = g.createImageData(N, N), d = im.data;
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const u = ((x + 0.5) / N * 2 - 1) * reach, v = ((y + 0.5) / N * 2 - 1) * reach, q = Math.sqrt(u * u + v * v);
          if (q < 0.97 || q > reach) continue;
          const c = (u * sun[0] + v * sun[1]) / q, h = Math.max(0, q - 1), warm = airWarmth(c) * smooth(-0.3, 0, c) * 0.6, i = 4 * (y * N + x);
          const a = (0.30 * Math.exp(-h / 0.034) + 0.16 * Math.exp(-h / 0.010)) * (1 - smooth(0.6 * (reach - 1), reach - 1, h)) * (0.16 + 0.84 * smooth(-0.18, 0.30, c));
          for (let j = 0; j < 3; j++) d[i + j] = 255 * ([0.44, 0.72, 1][j] * (1 - warm) + WARM[j] * warm);
          d[i + 3] = 255 * a;
        }
        g.putImageData(im, 0, 0);
      }
      ctx.drawImage(ring, e[0] - reach * r, e[1] - reach * r, 2 * reach * r, 2 * reach * r);
    }
    return { apply, halo, lights, quickMap, want, get ready() { return !!maps; }, /** The lights' map, { w, h, d: a byte a pixel }, null until it is in. */ get map() { return maps ? maps[0] : null; }, grids, get parts() { return { shade, air, dark }; } };
  }
  /** The disc's rim, `day` strong where the Sun lights it and `night` opposite: sun as in apply(). */
  function rim(ctx, e, r, sun, css, day, night, width) {
    const n = Math.hypot(sun[0], sun[1]) || 1e-6, ux = sun[0] / n, uy = sun[1] / n, g = ctx.createLinearGradient(e[0] - ux * r, e[1] - uy * r, e[0] + ux * r, e[1] + uy * r);
    for (let i = 0; i <= 8; i++) { const c = (i / 4 - 1) * n; g.addColorStop(i / 8, css(night + (day - night) * smooth(-0.18, 0.3, c))); }
    ctx.beginPath(); ctx.arc(e[0], e[1], r, 0, 2 * Math.PI); ctx.lineWidth = width; ctx.strokeStyle = g; ctx.setLineDash([]); ctx.stroke();
  }
  root.GlobeLight = { create, lit, rim, airWeight, airWarmth, NIGHT, REACH, LAMP, LAMP_GAIN, GLSL };
})(typeof window === "undefined" ? globalThis : window);

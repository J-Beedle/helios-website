/* The sky of a place, drawn from the aurora forecast (js/now-globe.js, the card of a place): half the horizon around the way to
 * the aurora, from the ground to 72° up. It is a drawing, not a picture, and the card says so.
 *
 * The light at each point of the sky is the forecast's chance along that line of sight, between 100 and 300 km up: green low
 * and red high, as oxygen glows. The stars (Helios's own list), the Moon with its phase, the Sun and the twilight stand where
 * they are at that place and time (js/aurora-now.js).
 *
 * Over it lies the weather of that hour as it is forecast or reported (js/now-globe.js says which): low and middle cloud as a gray layer
 * that covers the share of the sky it is given, high cloud as thin streaks that stars and aurora show through, fog from the ground up, and
 * snow or rain. Where each cloud stands is made up, for no forecast says it. Without a forecast none is drawn, and the card says so.
 */
(function (root) {
  "use strict";
  const A = root.AURORA_NOW, DEG = Math.PI / 180, TOP = 72;
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // height [km], share of the green line there, share of the red: a rayed aurora's profile, for the drawing only
  const HTS = [[104, 0.55, 0], [112, 1, 0], [122, 0.95, 0], [136, 0.7, 0.03], [155, 0.42, 0.1], [180, 0.2, 0.2], [215, 0.07, 0.3], [260, 0.01, 0.3], [300, 0, 0.2]];
  let small = null;

  // ───────────────────────── the weather ─────────────────────────
  const N = 128, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const chance = (seed) => { let s = seed; return () => (s = s * 16807 % 2147483647) / 2147483647; };   // (the same clouds each time)
  const lattice = (() => { const r = chance(4711); return Float32Array.from({ length: N * N }, r); })();
  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), i0 = i & (N - 1), i1 = (i + 1) & (N - 1), j0 = (j & (N - 1)) * N, j1 = ((j + 1) & (N - 1)) * N;
    const p = lattice[j0 + i0], q = lattice[j0 + i1], r = lattice[j1 + i0], s = lattice[j1 + i1];
    return p + (q - p) * a + (r - p + (p - q - r + s) * a) * b;
  }
  /** n sizes of lumps laid over each other. foot: how much of the field one pixel spans; lumps smaller than that are left out, so that the far cloud is smooth. */
  function rough(x, y, n, foot = 0) {
    let v = 0, k = 0.5, sum = 0, f = foot * 1.5;
    for (let o = 0; o < n; o++) { const see = clamp(1.5 - f, 0, 1); v += k * (0.5 + (see && (noise(x, y) - 0.5) * see)); sum += k; x = x * 2.03 + 17.3; y = y * 2.03 + 9.1; k *= 0.52; f *= 2.03; }
    return v / sum;
  }
  /** The value under which a share of a field lies: so much of the sky is covered as was said. */
  const under = (F, share) => { const s = Float32Array.from(F).sort(); return s[clamp(Math.round(share * (s.length - 1)), 0, s.length - 1)]; };
  /** The cloud over a sky of w × h px as a picture, seen from below: two flat layers, the lower one with gaps where less than all of the sky is covered. day: 0 at night, 1 by day. */
  let made = { key: "", cv: null };
  function clouds(w, h, { near = 0, high = 0, fog = false }, day) {
    const key = [w, h, near.toFixed(2), high.toFixed(2), fog, day.toFixed(1)].join("|");
    if (made.key === key) return made.cv;
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const g = cv.getContext("2d"), im = g.createImageData(w, h), d = im.data, low = new Float32Array(w * h), lit = new Float32Array(w * h), thin = new Float32Array(w * h), mist = new Float32Array(w * h), SIZE = 1.9;
    for (let y = 0; y < h; y++) {
      const e = (h - y - 0.5) / h * TOP * DEG, over = (q) => 1 / Math.tan(Math.max(q, 0.05)), far = over(e), up = over(e + 3.2 * DEG), foot = SIZE * TOP * DEG / h / Math.sin(Math.max(e, 0.05)) ** 2;
      for (let x = 0; x < w; x++) {
        const a = ((x + 0.5) / w - 0.5) * Math.PI, sa = Math.sin(a), ca = Math.cos(a), i = y * w + x;
        low[i] = rough(40 + far * sa * SIZE, 20 + far * ca * SIZE, 5, foot * 0.6);
        lit[i] = low[i] - rough(40 + up * sa * SIZE, 20 + up * ca * SIZE, 4, foot * 0.6);
        if (high > 0.03) { const bend = noise(3 + a * 0.9, 8 + e * 1.4) * 1.6; thin[i] = rough(7 + a * 1.5 + e * 1.1, 3 + e * 6.2 - a * 0.7 + bend, 4); }
        if (fog) mist[i] = rough(60 + a * 0.9, 5 + e * 5, 3);
      }
    }
    const edge = under(low, 1 - near), whole = near > 0.96, veil = under(thin, 1 - high), mix = (a, b, f) => a + (b - a) * f;
    const DARK = [mix(48, 128, day), mix(53, 138, day), mix(63, 152, day)], PALE = [mix(138, 232, day), mix(145, 236, day), mix(158, 242, day)], MIST = [mix(138, 214, day), mix(144, 219, day), mix(155, 226, day)];
    for (let i = 0; i < w * h; i++) {
      const y = Math.floor(i / w) / h, body = near < 0.03 ? 0 : whole ? 1 : smooth(edge - 0.012, edge + 0.05, low[i]);
      const tone = clamp((whole ? 0.34 + (low[i] - 0.5) * 1.5 : 0.42 + (low[i] - edge) * 0.5) + lit[i] * 2.1 - y * 0.12, 0, 1), streak = high > 0.03 ? smooth(veil - 0.06, veil + 0.2, thin[i]) * 0.5 : 0;
      const m = fog ? clamp(0.62 + 0.55 * y + (mist[i] - 0.5) * 0.6, 0.45, 1) : 0, A1 = body * 0.97, A2 = streak * (1 - A1), a = A1 + A2, all = a + m * (1 - a), k = 4 * i;
      for (let c = 0; c < 3; c++) {
        const cloud = a ? (mix(DARK[c], PALE[c], tone) * A1 + PALE[c] * 0.94 * A2) / a : 0, fogged = MIST[c] * (0.7 + 0.3 * y + (mist[i] - 0.5) * 0.45);
        d[k + c] = m ? (fogged * m + cloud * a * (1 - m)) / (m + a * (1 - m)) : cloud;   // (the fog lies before the cloud)
      }
      d[k + 3] = 255 * all;
    }
    g.putImageData(im, 0, 0);
    made = { key, cv };
    return cv;
  }
  /** What falls: flakes, or streaks a little aslant. much: 0 to 1. */
  function falling(g, w, h, what, much) {
    const r = chance(what === "snow" ? 90210 : 31337), n = Math.round(w * h / 22000 * (what === "snow" ? 62 + 70 * much : 46 + 60 * much));
    g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip(); g.lineCap = "round";
    for (let i = 0; i < n; i++) {
      const x = r() * (w + 12) - 6, y = r() * h, k = r();
      if (what === "snow") { g.beginPath(); g.arc(x, y, 0.7 + 1.15 * k * k, 0, 7); g.fillStyle = `rgba(246,248,253,${(0.5 + 0.5 * k).toFixed(2)})`; g.fill(); }
      else { const l = 6 + 6 * k; g.beginPath(); g.moveTo(x, y); g.lineTo(x - l * 0.26, y + l); g.strokeStyle = `rgba(196,214,238,${(0.4 + 0.4 * k).toFixed(2)})`; g.lineWidth = 0.7 + 0.5 * k; g.stroke(); }
    }
    g.restore();
  }

  /** o: { lat, lon, ms, F (js/aurora-now.js's field, or null), id (of the forecast), toward (degrees east of north), geo (the
   *  frame GEO → GSE, rows), stars (ArrayBuffer: GSE, 10 bytes a star), sky: the weather { near: the share of the sky with low and middle cloud, high: with
   *  high cloud, fog, falls: "snow", "rain" or null, mm: in an hour }, or null where nobody has said, when: the time that stands on it, or "" }. */
  function draw(cv, o) {
    const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(root.devicePixelRatio || 1, 2);
    if (!W || !H) return;
    const { lat, lon, ms, F } = o, az0 = o.toward * DEG, key = [W, H, dpr, lat, lon, o.id, Math.floor(ms / 120e3), Math.round(o.toward), !!o.stars, o.sky ? [o.sky.near.toFixed(2), o.sky.high.toFixed(2), o.sky.fog, o.sky.falls, (o.sky.mm || 0).toFixed(1)] : "none", o.when || ""].join("|");
    if (cv.dataset.key === key) return;
    cv.dataset.key = key; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const g = cv.getContext("2d"), base = H - 16, sunH = A.sunHeight(lat, lon, ms), turn = (d) => Math.atan2(Math.sin(d), Math.cos(d));
    const sx = (az) => W / 2 + turn(az - az0) / Math.PI * W, sy = (e) => base - e / TOP * base;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // the air: night, twilight, day
    const day = clamp((sunH + 6) / 10, 0, 1), tw = clamp((sunH + 16) / 12, 0, 1), mix = (a, b, f) => a.map((v, i) => Math.round(v + (b[i] - v) * f)), rgb = (c) => `rgb(${c.join()})`;
    const air = g.createLinearGradient(0, 0, 0, base);
    air.addColorStop(0, rgb(mix(mix([5, 7, 14], [16, 28, 56], tw), [66, 104, 152], day))); air.addColorStop(1, rgb(mix(mix([10, 14, 24], [70, 78, 104], tw), [150, 176, 204], day)));
    g.fillStyle = air; g.fillRect(0, 0, W, base);
    if (o.stars && o.geo && sunH < -4) {
      const sv = new DataView(o.stars), n = o.stars.byteLength / 10, M = o.geo, la = lat * DEG, lo = lon * DEG, fade = clamp((-4 - sunH) / 10, 0, 1);
      for (let i = 0; i < n; i++) {
        const k = i * 10, V = sv.getUint8(k + 6) / 25 - 2;
        if (V > 4.6) continue;
        const x = sv.getInt16(k, true) / 32767, y = sv.getInt16(k + 2, true) / 32767, z = sv.getInt16(k + 4, true) / 32767;
        const a = M[0] * x + M[3] * y + M[6] * z, b = M[1] * x + M[4] * y + M[7] * z, c = M[2] * x + M[5] * y + M[8] * z;
        const up = a * Math.cos(la) * Math.cos(lo) + b * Math.cos(la) * Math.sin(lo) + c * Math.sin(la);
        if (up < 0.01) continue;
        const e = Math.asin(Math.min(1, up)) / DEG;
        if (e > TOP) continue;
        const no = -a * Math.sin(la) * Math.cos(lo) - b * Math.sin(la) * Math.sin(lo) + c * Math.cos(la), ea = -a * Math.sin(lo) + b * Math.cos(lo), px = sx(Math.atan2(ea, no));
        g.globalAlpha = fade * clamp(1.05 - V * 0.17, 0.2, 1) * clamp(e / 6, 0.25, 1); g.fillStyle = `rgb(${sv.getUint8(k + 7)},${sv.getUint8(k + 8)},${sv.getUint8(k + 9)})`;
        g.beginPath(); g.arc(px, sy(e), clamp(1.7 - V * 0.27, 0.45, 2) * 0.66, 0, 7); g.fill();
      }
      g.globalAlpha = 1;
    }
    if (F) {
      const nx = 120, ny = 48, c = small || (small = document.createElement("canvas")); c.width = nx; c.height = ny;
      const cg = c.getContext("2d"), im = cg.createImageData(nx, ny), d = im.data;
      for (let j = 0; j < ny; j++) {
        const e = (ny - j - 0.5) / ny * TOP * DEG, lay = HTS.map(([h, a, b]) => { const q = Math.cos(e) * A.RE / (A.RE + h), s = Math.sqrt(1 - q * q); return [Math.acos(q) - e, a / s, b / s]; });
        for (let i = 0; i < nx; i++) {
          const az = o.toward + ((i + 0.5) / nx - 0.5) * 180; let G = 0, Q = 0;
          for (const [gam, a, b] of lay) { const p = A.along(lat, lon, az, gam), v = A.sample(F, p[0], p[1]) / 100; G += v * a; Q += v * b; }
          const gr = G / (G + 6), rd = Q / (Q + 2.6), k = 4 * (j * nx + i);
          d[k] = 255 * clamp(0.12 * gr * gr + 0.86 * rd * rd, 0, 1); d[k + 1] = 255 * clamp(0.96 * gr, 0, 1); d[k + 2] = 255 * clamp(0.40 * gr + 0.16 * rd, 0, 1); d[k + 3] = 255;
        }
      }
      cg.putImageData(im, 0, 0);
      g.save(); g.globalCompositeOperation = "screen"; g.globalAlpha = 0.92 * (1 - 0.94 * clamp((sunH + 12) / 8, 0, 1)); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(c, 0, 0, W, base); g.restore();
    }
    const disc = (az, e, r, fill, lit) => {
      if (e < -1 || e > TOP) return;
      const x = sx(az), y = sy(e), k = 1 - 2 * lit;
      g.save(); g.beginPath(); g.rect(0, 0, W, base); g.clip();
      const gl = g.createRadialGradient(x, y, r, x, y, r * 5); gl.addColorStop(0, `rgba(${fill},${0.3 * lit})`); gl.addColorStop(1, `rgba(${fill},0)`); g.fillStyle = gl; g.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = "rgba(40,44,54,0.9)"; g.fill();
      g.beginPath(); g.arc(x, y, r, -Math.PI / 2, Math.PI / 2); g.ellipse(x, y, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0); g.fillStyle = `rgb(${fill})`; g.fill(); g.restore();
    };
    { const m = A.moonAt(lat, lon, ms), s = A.moonOver(ms); disc(A.bearing(lat, lon, s.lat, s.lon) * DEG, m.height, 4.5, "240,238,226", m.lit); }
    if (sunH > -0.8) { const s = A.sunOver(ms); disc(A.bearing(lat, lon, s.lat, s.lon) * DEG, sunH, 5, "255,236,170", 1); }
    if (o.sky) {
      const { near, high, fog, falls, mm } = o.sky;
      if (near >= 0.03 || high >= 0.03 || fog) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(clouds(Math.round(W), Math.round(base), o.sky, clamp((sunH + 7) / 11, 0, 1)), 0, 0, W, base); }
      if (falls) falling(g, W, base, falls, clamp((mm || 0) / 2, 0, 1));
    }
    // the ground, and the directions
    g.fillStyle = "#07080b"; g.fillRect(0, base, W, H - base); g.fillStyle = "rgba(240,240,250,0.3)"; g.fillRect(0, base, W, 0.8);
    g.textBaseline = "middle";
    // (at its left end what this is, at its right the time, where that is not the card's)
    g.font = `400 9px ${FONT}`; g.textAlign = "left"; g.fillStyle = "#8d8d96"; g.fillText("drawing", 7, base + 8.5); g.textAlign = "right"; if (o.when) g.fillText(o.when, W - 7, base + 8.5);
    const from = 7 + g.measureText("drawing").width + 10, to = W - 7 - (o.when ? g.measureText(o.when).width + 10 : 6); g.font = `600 9.5px ${FONT}`; g.textAlign = "center";
    for (let k = 0; k < 8; k++) { const x = sx(k * Math.PI / 4); if (Math.abs(turn(k * Math.PI / 4 - az0)) > 1.45 || x - 7 < from || x + 7 > to) continue; g.fillStyle = k % 2 ? "#9a9aa2" : "#d6d6de"; g.fillText(["N", "NE", "E", "SE", "S", "SW", "W", "NW"][k], x, base + 8.5); }
  }
  root.SKY_FROM = { draw };
})(window);

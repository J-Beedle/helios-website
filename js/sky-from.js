/* The sky of a place, drawn from the aurora forecast (js/now-globe.js, the card of a place): half the horizon around the way to
 * the aurora, from the ground to 72° up. It is a drawing, not a picture, and the card says so.
 *
 * The light at each point of the sky is the forecast's chance along that line of sight, between 100 and 300 km up: green low
 * and red high, as oxygen glows. The stars (Helios's own list), the Moon with its phase, the Sun and the twilight stand where
 * they are at that place and time (js/aurora-now.js). Cloud is not in it.
 */
(function (root) {
  "use strict";
  const A = root.AURORA_NOW, DEG = Math.PI / 180, TOP = 72;
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // height [km], share of the green line there, share of the red: a rayed aurora's profile, for the drawing only
  const HTS = [[104, 0.55, 0], [112, 1, 0], [122, 0.95, 0], [136, 0.7, 0.03], [155, 0.42, 0.1], [180, 0.2, 0.2], [215, 0.07, 0.3], [260, 0.01, 0.3], [300, 0, 0.2]];
  let small = null;
  /** o: { lat, lon, ms, F (js/aurora-now.js's field, or null), id (of the forecast), toward (degrees east of north), geo (the
   *  frame GEO → GSE, rows), stars (ArrayBuffer: GSE, 10 bytes a star), over (whether the aurora is overhead) }. */
  function draw(cv, o) {
    const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(root.devicePixelRatio || 1, 2);
    if (!W || !H) return;
    const { lat, lon, ms, F } = o, az0 = o.toward * DEG, key = [W, H, dpr, lat, lon, o.id, Math.floor(ms / 120e3), Math.round(o.toward), !!o.stars].join("|");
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
    // the ground, and the directions
    g.fillStyle = "#07080b"; g.fillRect(0, base, W, H - base); g.fillStyle = "rgba(240,240,250,0.3)"; g.fillRect(0, base, W, 0.8);
    g.font = `600 9.5px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "center";
    for (let k = 0; k < 8; k++) { if (Math.abs(turn(k * Math.PI / 4 - az0)) > 1.45) continue; g.fillStyle = k % 2 ? "#9a9aa2" : "#d6d6de"; g.fillText(["N", "NE", "E", "SE", "S", "SW", "W", "NW"][k], sx(k * Math.PI / 4), base + 8.5); }
    g.textAlign = "left"; g.font = `500 9px ${FONT}`;
    for (const e of [30, 60]) { g.fillStyle = "rgba(240,240,250,0.45)"; g.fillRect(0, sy(e), 5, 0.8); g.fillStyle = "rgba(240,240,250,0.7)"; g.fillText(`${e}°`, 8, sy(e)); }
  }
  root.SKY_FROM = { draw };
})(window);

/* What the models, Artemis and worlds figures share: a planet drawn from its own map and lit from the Sun's real
 * direction, and names that stay legible where lines pass behind them.
 *
 * window.HXB = { load, sphere, say, width }
 */
(function () {
  "use strict";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  /** An equirectangular map (180° W at its left edge) as { levels: [{ w, h, d }, …] }, each half the one before, so a
   *  small globe is drawn from a small map and does not sparkle. */
  function load(src) {
    return new Promise((ok, fail) => {
      const im = new Image();
      im.onload = () => {
        const levels = [];
        let from = im, w = im.width, h = im.height;
        while (w >= 32) {
          const c = document.createElement("canvas"); c.width = w; c.height = h;
          const x = c.getContext("2d", { willReadFrequently: true });
          x.imageSmoothingQuality = "high"; x.drawImage(from, 0, 0, w, h);
          levels.push({ w, h, d: x.getImageData(0, 0, w, h).data });
          from = c; w >>= 1; h >>= 1;
        }
        ok({ levels });
      };
      im.onerror = () => fail(new Error("no picture at " + src));
      im.src = src;
    });
  }

  /** A globe of radius R (CSS px) drawn into cv at `dpr`, with room round it for the air. o:
   *  tex (load), R, dpr, view { right, down, toward }, axis, prime (the body's, unit vectors), sun (unit vector),
   *  night (the light kept on the night side, 0–1), air ([r, g, b] or null), gain. All directions are in one frame.
   *  Returns the half-width of the picture in CSS px: draw it at (x − half, y − half, 2·half, 2·half). */
  function sphere(cv, o) {
    const dpr = o.dpr || 1, R = o.R * dpr, pad = o.air ? Math.max(2, 0.14 * R) : 1.5, size = 2 * Math.ceil(R + pad), c = size / 2;
    if (cv.width !== size || cv.height !== size) { cv.width = size; cv.height = size; }
    const ctx = cv.getContext("2d"), img = ctx.createImageData(size, size), px = img.data;
    const { right, down, toward } = o.view, ax = o.axis, pr = o.prime, ea = cross(ax, pr), sun = o.sun, night = o.night ?? 0.05, gain = o.gain ?? 1, air = o.air;
    let L = o.tex.levels[0];
    for (const q of o.tex.levels) if (q.w >= Math.min(2.6 * Math.PI * R, o.tex.levels[0].w)) L = q;
    const tw = L.w, th = L.h, td = L.d, sR = dot(sun, right), sD = dot(sun, down), sT = dot(sun, toward);
    const aR = dot(ax, right), aD = dot(ax, down), aT = dot(ax, toward), pR = dot(pr, right), pD = dot(pr, down), pT = dot(pr, toward), eR = dot(ea, right), eD = dot(ea, down), eT = dot(ea, toward);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = (x + 0.5 - c) / R, v = (y + 0.5 - c) / R, r = Math.hypot(u, v), edge = clamp((1 - r) * R + 0.5, 0, 1), k = 4 * (y * size + x);
      let a = 0, cr = 0, cg = 0, cb = 0;
      if (edge > 0) {
        const s = r > 0.9995 ? 0.9995 / r : 1, uu = u * s, vv = v * s, w = Math.sqrt(1 - uu * uu - vv * vv);
        const lat = Math.asin(clamp(uu * aR + vv * aD + w * aT, -1, 1)), lon = Math.atan2(uu * eR + vv * eD + w * eT, uu * pR + vv * pD + w * pT);
        const fx = (lon + Math.PI) / (2 * Math.PI) * tw - 0.5, fy = clamp((Math.PI / 2 - lat) / Math.PI * th - 0.5, 0, th - 1.001);
        const x0 = Math.floor(fx), y0 = fy | 0, ux = fx - x0, uy = fy - y0, xa = ((x0 % tw) + tw) % tw, xb = (xa + 1) % tw;
        const i0 = 4 * (y0 * tw + xa), i1 = 4 * (y0 * tw + xb), i2 = i0 + 4 * tw, i3 = i1 + 4 * tw, w0 = (1 - ux) * (1 - uy), w1 = ux * (1 - uy), w2 = (1 - ux) * uy, w3 = ux * uy;
        const mu = uu * sR + vv * sD + w * sT;
        // an airless body keeps its brightness to the limb (Lommel–Seeliger); one with air darkens and glows there
        const day = air ? smooth(-0.08, 0.3, mu) * (0.62 + 0.38 * Math.max(0, mu)) : (mu > 0 ? Math.min(1, 1.9 * mu / (mu + w + 0.15)) : 0);
        const li = (night + (1 - night) * day) * gain;
        cr = (td[i0] * w0 + td[i1] * w1 + td[i2] * w2 + td[i3] * w3) * li; cg = (td[i0 + 1] * w0 + td[i1 + 1] * w1 + td[i2 + 1] * w2 + td[i3 + 1] * w3) * li; cb = (td[i0 + 2] * w0 + td[i1 + 2] * w1 + td[i2 + 2] * w2 + td[i3 + 2] * w3) * li;
        if (air) {                                                // sunlight scattered by the air: a veil over the day side, thick at the limb
          const veil = 0.17 * day; cr += (air[0] - cr) * veil; cg += (air[1] - cg) * veil; cb += (air[2] - cb) * veil;
          const rim = Math.pow(1 - w, 3) * smooth(-0.15, 0.45, mu) * 0.75; cr += (air[0] - cr) * rim; cg += (air[1] - cg) * rim; cb += (air[2] - cb) * rim; }
        a = edge;
      }
      if (air && a < 1) {                                          // the air past the limb, on the day side
        const mu = (u * sR + v * sD) / Math.max(r, 1e-6), g = Math.pow(clamp(1 - (r - 1) * R / pad, 0, 1), 2.5) * 0.55 * smooth(-0.25, 0.5, mu + 0.35 * Math.max(0, sT)), t = a + g * (1 - a);
        if (t > 0) { cr = (cr * a + air[0] * g * (1 - a)) / t; cg = (cg * a + air[1] * g * (1 - a)) / t; cb = (cb * a + air[2] * g * (1 - a)) / t; }
        a = t;
      }
      px[k] = cr; px[k + 1] = cg; px[k + 2] = cb; px[k + 3] = 255 * a;
    }
    ctx.putImageData(img, 0, 0);
    return c / dpr;
  }

  // ── names ──
  const runs = (str) => {
    const out = [], re = /([_^])(\{([^}]*)\}|[^\s·,;:)(]+)/g;
    let last = 0, m;
    while ((m = re.exec(str))) { if (m.index > last) out.push([str.slice(last, m.index), 0]); out.push([m[3] !== undefined ? m[3] : m[2], m[1] === "_" ? 1 : -1]); last = re.lastIndex; }
    if (last < str.length) out.push([str.slice(last), 0]);
    return out;
  };
  const font = (o, k) => `${o.weight || 500} ${(k ? 0.72 : 1) * (o.size || 12)}px ${o.mono ? window.FK.MONO : window.FK.SANS}`;
  function width(ctx, str, o = {}) { let w = 0; for (const [t, k] of runs(String(str))) { ctx.font = font(o, k); w += ctx.measureText(t).width; } return w; }
  /** FK.text with a dark edge round the letters, so a line that passes behind a name does not cut through it.
   *  Returns the box it covers, [x0, y0, x1, y1]. */
  function say(ctx, str, x, y, o = {}) {
    const parts = runs(String(str)), size = o.size || 12, w = width(ctx, str, o), x0 = o.align === "center" ? x - w / 2 : o.align === "right" ? x - w : x;
    ctx.save(); ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.lineJoin = "round"; ctx.setLineDash([]);
    for (const pass of [0, 1]) {
      let cx = x0;
      for (const [t, k] of parts) {
        ctx.font = font(o, k);
        if (pass) { ctx.fillStyle = o.color || window.FK.C.text; ctx.fillText(t, cx, y + k * size * 0.32); }
        else if (o.halo !== 0) { ctx.strokeStyle = o.edge || "rgba(3,5,11,0.78)"; ctx.lineWidth = o.halo || 3.6; ctx.strokeText(t, cx, y + k * size * 0.32); }
        cx += ctx.measureText(t).width;
      }
    }
    ctx.restore();
    return [x0, y - size * 0.62, x0 + w, y + size * 0.62];
  }

  window.HXB = { load, sphere, say, width };
})();

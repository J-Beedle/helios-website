/* The aurora on the present's globe (app.html?t=now, js/now-globe.js): OVATION's forecast as light, the line from which that
 * aurora can be seen, the towns, and the mark of the place asked about. js/hsoview.js draws the globe and calls `under` before
 * the cameras' pictures and `over` after the cameras' marks; where the aurora is and who can see it is js/aurora-now.js's.
 *
 *   NowLight.create(host) → { layer: { under, hold, over, onPin }, forecast(ms), typical(V), drawn(), had }
 *     host.scene()     js/hsoview.js's scene            host.grid()   NOAA's grid (AURORA_NOW.ovation), or null
 *     host.now()       the present [ms]                 host.shown()  the time the globe shows [ms]
 *     host.phone()     a narrow screen: fewer towns     host.calm()   the reader asked for less motion
 *     host.covers()    the page's own boxes over the globe, [x, y, w, h] in the figure's px: names keep off them
 *     host.place()     the place asked about { lat, lon }, or null
 *     host.placeName()  its name { text, left: the name stands at the left of its mark }
 *     host.seat(q, seen, V)  where that place stands on the figure, once a frame: its card hangs beside it
 *
 * What the light says
 *   - The forecast (30 to 90 minutes ahead) stands for the present alone. For any other time of the strip, and where there is no
 *     forecast, the oval of Starkov (1994) that is typical for that time's Kp stands in, as light of the same kind. Its brightness
 *     follows Kp: it is a drawing, not a chance, and the key beside the globe says which of the two is shown. From G1 on it has
 *     a dashed line too, 8° from its own edge, with a name of its own: by Kp alone, a rougher guide than the forecast's.
 *   - The light is NOAA's grid smoothed. The line and the towns in sight go by the grid itself, as the card of a place does.
 *   - By day aurora cannot be seen, so its light is a fifth as bright there.
 */
(function (root) {
  "use strict";
  const A = root.AURORA_NOW, MIN = 60e3, H = 3600e3, DEG = Math.PI / 180, TAU = 2 * Math.PI;
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  /** The light for a chance, one entry a percent; the key beside the globe is painted with the same (js/aurora-now.js, light). */
  const LIGHT = Array.from({ length: 101 }, (_, p) => A.light(p));
  const EASE = 1400;                                           // a new forecast comes in over the last [ms]
  const LAST = 90 * MIN, OLD = 3 * H;                          // how far from the present a forecast still stands, and until what age

  /** The statistical oval as a field of light: brightest midway between its edges and toward midnight, gone just outside them.
   *  starkov(k, mlt, kp): js/hsoview.js's edges. V: the view, for the frames of its time, ms. */
  function statistical(V, ms, kp, starkov) {
    const sm = V.sm, geo = V.geo, peak = 7 + 5.5 * clamp(kp, 0, 9), { inner, outer } = A.ring(kp, starkov);
    const field = A.field((lon, j) => {
      const lat = j - 90, a = lat * DEG, b = lon * DEG, c = Math.cos(a), g = [c * Math.cos(b), c * Math.sin(b), Math.sin(a)];
      const gse = [0, 1, 2].map(k => geo[k * 3] * g[0] + geo[k * 3 + 1] * g[1] + geo[k * 3 + 2] * g[2]);
      const p = [0, 1, 2].map(k => sm[k] * gse[0] + sm[k + 3] * gse[1] + sm[k + 6] * gse[2]);
      if ((p[2] < 0) !== (lat < 0)) return 0;                  // each side of the globe has its own oval
      const colat = Math.acos(clamp(Math.abs(p[2]), 0, 1)) / DEG, mlt = (Math.atan2(p[1], p[0]) / DEG / 15 + 36) % 24, i = Math.round(mlt * 4) % 96;
      const middle = (inner[i] + outer[i]) / 2, half = Math.max((outer[i] - inner[i]) / 2, 1.5), off = Math.abs(colat - middle) / (half + 0.8);
      const night = (1 + Math.cos(mlt * 15 * DEG)) / 2;        // 1 at midnight, 0 at noon
      return off >= 1.25 ? 0 : peak * (0.4 + 0.6 * night) * Math.pow(Math.cos(off / 1.25 * Math.PI / 2), 1.2);
    });
    const out = { F: field, edge: {}, sight: {}, typical: true };
    // in a storm it, too, has a line from which it can be seen, 8° from its edge toward the equator
    if (kp >= A.SEEN_KP) for (const s of [1, -1]) { out.edge[s] = A.ovalEdge(ms, kp, starkov, s); out.sight[s] = A.sightLine(out.edge[s]); }
    return out;
  }

  /** A field as light on a shell 110 km over the ground, painted into a canvas of its own: thicker, so brighter, toward the
   *  globe's edge, and standing over it. Painted again only where the view or the field has changed. */
  function painter() {
    const cv = document.createElement("canvas");
    let painted = "";
    return function (V, field, id) {
      const res = V.moving ? 0.34 : 0.7, a = 1 + A.H_KM / A.RE, rim = V.r * a + 2;   // coarser while the globe moves
      const x0 = Math.max(0, Math.floor(V.e[0] - rim)), y0 = Math.max(0, Math.floor(V.e[1] - rim));
      const x1 = Math.min(V.W, Math.ceil(V.e[0] + rim)), y1 = Math.min(V.H, Math.ceil(V.e[1] + rim));
      const w = Math.max(1, Math.round((x1 - x0) * res)), h = Math.max(1, Math.round((y1 - y0) * res));
      const key = [id, x0, y0, w, h, V.r.toFixed(1), ...V.toward.concat(V.right).map(v => v.toFixed(4)), V.sun[1].toFixed(2)].join("|");
      if (painted !== key) {
        painted = key;
        if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
        const g = cv.getContext("2d"), image = g.createImageData(w, h), d = image.data, a2 = a * a, S = V.sun;
        const lowest = { 1: Math.sin((field[1].lowest - 0.5) * DEG), "-1": Math.sin((field[-1].lowest - 0.5) * DEG) };   // nothing nearer the equator
        const [rx, ry] = V.right, [dx, dy, dz] = V.down, [tx, ty, tz] = V.toward;
        let chance = 0;
        /** The light's opacity on the shell at (u, v) of the disc and depth z, in radii of the ground; `chance` keeps the highest. */
        const lit = (u, v, z) => {
          const pz = (dz * v + tz * z) / a, sg = pz < 0 ? -1 : 1;
          if (pz * sg < lowest[sg]) return 0;
          const px = (rx * u + dx * v + tx * z) / a, py = (ry * u + dy * v + ty * z) / a;
          const c = A.sample(field, Math.asin(pz) / DEG, Math.atan2(py, px) / DEG);
          if (c <= 1.5) return 0;
          if (c > chance) chance = c;
          const k = Math.min(99.99, c), i = k | 0, day = px * S[0] + py * S[1] + pz * S[2];
          return (LIGHT[i][3] + (LIGHT[i + 1][3] - LIGHT[i][3]) * (k - i)) * (day > 0.06 ? 0.2 : day > -0.1 ? 0.2 + 0.8 * (0.06 - day) / 0.16 : 1);
        };
        for (let y = 0; y < h; y++) {
          const v = (y0 + (y + 0.5) / res - V.e[1]) / V.r;
          for (let x = 0; x < w; x++) {
            const u = (x0 + (x + 0.5) / res - V.e[0]) / V.r, rr = u * u + v * v;
            if (rr >= a2) continue;
            const z = Math.sqrt(a2 - rr);
            chance = 0;
            let al = lit(u, v, z);
            if (rr > 1) al = 1 - (1 - al) * (1 - lit(u, v, -z));   // over the edge the far side of the shell shows too
            if (al <= 0.003) continue;
            al = Math.min(0.95, al * (0.86 + 0.14 * Math.min(a / z, 3)));
            const o = 4 * (y * w + x), color = LIGHT[Math.min(100, Math.round(chance))];
            d[o] = color[0]; d[o + 1] = color[1]; d[o + 2] = color[2]; d[o + 3] = 255 * al;
          }
        }
        g.putImageData(image, 0, 0);
      }
      return { cv, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    };
  }

  function create(host) {
    // ───────────────────────── the field shown ─────────────────────────
    let held = null, was = null, came = 0, reachAt = -Infinity;   // NOAA's forecast ready to draw, the one before it, when it came
    /** NOAA's newest grid made ready; and, as the Earth turns, from where it can be seen again every five minutes. */
    function take() {
      const g = host.grid(), now = host.now();
      if (g && (!held || held.g !== g)) { was = held; held = Object.assign(A.forecast(g), { id: `f${g.at}` }); came = performance.now(); reachAt = -Infinity; }
      if (held && Math.abs(now - reachAt) > 5 * MIN) { held.reach = A.reach(held, now); reachAt = now; }
    }
    /** The forecast where it may stand: for a time near the present, and not once it is old. */
    function forecast(ms = host.now()) { take(); return held && host.now() - held.obs < OLD && Math.abs(ms - host.now()) <= LAST ? held : null; }
    const kept = new Map();                                    // statistical fields by Kp (in thirds) and quarter of an hour
    function stand(V) {
      const scene = host.scene(), kp = scene.ovalAt(V.time).kp, id = `s${Math.round(kp * 3)}|${Math.round(V.time / 900)}`;
      if (!kept.size) {                                        // the first (30 ms) after the globe's own first frame, not in it
        kept.set("", null);
        setTimeout(() => host.scene().redraw(), 0);
        return null;
      }
      if (!kept.has(id)) {
        kept.set(id, Object.assign(statistical(V, host.shown(), kp, scene.starkov), { id }));
        if (kept.size > 40) kept.delete(kept.keys().next().value);
      }
      return kept.get(id);
    }

    // ───────────────────────── under the cameras' pictures ─────────────────────────
    const paint = [painter(), painter()];
    let drawn = null;                                          // what stands on the globe: a forecast, or the statistical field
    function put(ctx, slot, V, X, alpha) {
      if (alpha <= 0) return;
      const g = paint[slot](V, X.F, X.id);
      ctx.save();
      ctx.globalAlpha = alpha; ctx.globalCompositeOperation = "screen"; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(g.cv, g.x, g.y, g.w, g.h);
      ctx.restore();
    }
    /** on: the Aurora card has the oval switched on. */
    function under(ctx, V, on) {
      const f = forecast(host.shown());
      drawn = f || (on ? stand(V) : null);
      if (!on || !drawn) return;
      const u = f && !host.calm() ? clamp((performance.now() - came) / EASE, 0, 1) : 1;
      if (u < 1) {
        if (was) put(ctx, 1, V, was, 1 - u);
        requestAnimationFrame(() => host.scene().redraw());
      }
      put(ctx, 0, V, drawn, u);
    }

    // ───────────────────────── over the cameras' marks ─────────────────────────
    const meets = (taken, r) => taken.some(t => r[0] < t[0] + t[2] && r[0] + r[2] > t[0] && r[1] < t[1] + t[3] && r[1] + r[3] > t[1]);
    /** Words on the globe: twice over a dark shadow, so they can be read on bright light. */
    function word(ctx, s, x, y, { size, color, align = "left", weight = 500 }) {
      ctx.save();
      ctx.font = `${weight} ${size}px ${FONT}`; ctx.textAlign = align; ctx.textBaseline = "middle"; ctx.fillStyle = color;
      ctx.shadowColor = "rgba(0,0,0,0.95)"; ctx.shadowBlur = 4;
      ctx.fillText(s, x, y); ctx.fillText(s, x, y);
      ctx.restore();
    }
    /** The dashed line from which the aurora can be seen, where the sky is dark enough, named once where it runs level near the middle.
     *  sight: |latitude| by degree of longitude (js/aurora-now.js, sightLine); typical: that of the oval typical for a Kp. */
    function sightLine(ctx, V, taken, sight, dark, typical) {
      const s = V.lat < 0 ? -1 : 1, name = typical ? "may be seen from about here, by Kp alone" : "may be seen from here under a clear sky", size = host.phone() ? 11 : V.W > 1650 ? 14 : 12;
      ctx.font = `600 ${size}px ${FONT}`;
      const wide = ctx.measureText(name).width, points = [], spots = [];
      for (let i = 0; i <= 360; i++) {
        const lat = s * sight[i % 360], q = isFinite(lat) ? V.at(lat, i) : null;
        if (!q || q[2] < 0.02 || !dark(lat, i)) { points.push(null); continue; }
        points.push(q);
        // a place for the name: under the line, on the figure, clear of what stands there
        const before = points.length > 8 ? points[points.length - 9] : null, box = [q[0] - wide / 2 - 4, q[1] + s * 14 - 8, wide + 8, 16];
        if (!before || q[2] < 0.2 || box[0] < 6 || box[0] + box[2] > V.W - 6 || meets(taken, box)) continue;
        const slope = Math.abs((q[1] - before[1]) / (q[0] - before[0] || 1e-6));
        spots.push({ q, box, cost: Math.abs(q[0] - V.e[0]) / V.r + 2 * Math.min(slope, 3) });
      }
      spots.sort((a, b) => a.cost - b.cost);
      // off the line itself where that is possible, else on it: the line stands open behind its name. Beside an open card it may go without one
      const on = (box) => points.some(q => q && q[0] > box[0] && q[0] < box[0] + box[2] && q[1] > box[1] && q[1] < box[1] + box[3]);
      const best = spots.find(x => !on(x.box)) || (host.place() ? null : spots[0]);
      const trace = () => {
        ctx.beginPath();
        let pen = false;
        for (const q of points) { if (!q) pen = false; else if (pen) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); pen = true; } }
      };
      ctx.save();
      if (best) { const [x, y, w, h] = best.box; ctx.beginPath(); ctx.rect(0, 0, V.W, V.H); ctx.rect(x - 4, y - 2, w + 8, h + 4); ctx.clip("evenodd"); }
      ctx.lineCap = ctx.lineJoin = "round"; ctx.setLineDash([7, 6]);
      trace(); ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 3.4; ctx.stroke();
      trace(); ctx.strokeStyle = "rgba(242,242,250,0.95)"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.restore();
      if (best) {
        const [x, y, w, h] = best.box;                         // on a small dark ground: under it can be ice, a city or a bright oval
        ctx.beginPath(); ctx.roundRect(x - 2, y - 1, w + 4, h + 2, 5); ctx.fillStyle = "rgba(5,5,7,0.66)"; ctx.fill();
        word(ctx, name, best.q[0], best.q[1] + s * 14, { size, color: "#f2f2fa", align: "center", weight: 600 });
        taken.push(best.box);
      }
      let last = null;                                         // the towns' names keep off the line
      for (const q of points) if (q && (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 9)) { taken.push([q[0] - 4, q[1] - 4, 8, 8]); last = q; }
    }
    /** Towns, so a reader knows where the line runs: white in the dark within sight of the aurora, gray elsewhere (a lighter gray
     *  over ground in daylight, which can be ice). In sight by the forecast as the Aurora part lists them, by the typical oval inside its line. */
    function towns(ctx, V, taken, sight, dark) {
      const phone = host.phone(), most = phone ? 9 : 22, rank = V.zoom > 2.4 ? 3 : V.zoom > 1.5 || !phone ? 2 : 1, size = V.W > 1650 ? 12.6 : 10.5;
      const inSight = ([name, lat, lon]) => !!sight && (drawn.near ? drawn.near.has(name) : Math.abs(lat) >= sight[((Math.round(lon) % 360) + 360) % 360]) && dark(lat, lon);
      const p = host.place(), here = (t) => !!p && A.km(p.lat, p.lon, t[1], t[2]) < 60;   // (the place asked about has a mark and a name of its own)
      const list = A.TOWNS.filter(t => (t[1] < 0) === (V.lat < 0) && t[3] <= rank && !here(t)).map(t => ({ t, q: V.at(t[1], t[2]) }))
        .filter(({ q }) => q[2] > 0.2 && q[0] > 4 && q[0] < V.W - 4 && q[1] > 4 && q[1] < V.H - 4)
        .map(x => ({ ...x, white: inSight(x.t) }))
        .sort((a, b) => b.white - a.white || a.t[3] - b.t[3] || b.q[2] - a.q[2]);
      let count = 0;
      for (const { t: [name, lat, lon], q, white } of list) {
        if (count >= most) break;
        ctx.font = `500 ${size}px ${FONT}`;
        const w = ctx.measureText(name).width;
        for (const [align, x, left] of [["left", q[0] + 6, q[0] - 3], ["right", q[0] - 6, q[0] - w - 9]]) {
          const box = [left, q[1] - 7, w + 12, 14];
          if (meets(taken, box) || box[0] < 4 || box[0] + box[2] > V.W - 4) continue;
          ctx.beginPath(); ctx.arc(q[0], q[1], 1.7, 0, TAU); ctx.fillStyle = white ? "#fff" : "rgba(220,220,230,0.65)"; ctx.fill();
          word(ctx, name, x, q[1], { size, color: white ? "rgba(255,255,255,0.96)" : V.sunElev(lat, lon) > -2 ? "rgba(236,236,242,0.92)" : "rgba(220,220,230,0.68)", align });
          taken.push(box); count++;
          break;
        }
      }
    }
    /** The mark of the place asked about: a pin that stands on it (rings are the cameras' and the cloud's), with its name. */
    const PIN = 17, HEAD = 5.4;
    function mark(ctx, q, { text, left }, size) {
      const [x, y] = q, cy = y - PIN + HEAD, a = Math.asin(HEAD / (PIN - HEAD));   // the head's circle, and the two tangents from the place to it
      ctx.save();
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, cy, HEAD, Math.PI - a, a); ctx.closePath();
      ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(0,0,0,0.75)"; ctx.lineWidth = 3.4; ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.fill();
      ctx.beginPath(); ctx.arc(x, cy, 2, 0, TAU); ctx.fillStyle = "#131317"; ctx.fill();
      ctx.restore();
      word(ctx, text, left ? x - 9 : x + 9, cy, { size, color: "#fff", align: left ? "right" : "left", weight: 600 });
    }
    /** The pin and its name as boxes, for the other names to keep off. */
    function pinBoxes(ctx, q, { text, left }, size) {
      ctx.font = `600 ${size}px ${FONT}`;
      const w = ctx.measureText(text).width + 6, y = q[1] - PIN + HEAD - 9;
      return [[q[0] - 8, q[1] - PIN - 2, 16, PIN + 4], [left ? q[0] - 8 - w : q[0] + 8, y, w, 18]];
    }
    /** The aurora's edge as drawn, a point every four degrees of longitude on the side in front. */
    function edgePoints(V) {
      const s = V.lat < 0 ? -1 : 1, E = drawn && drawn.edge && drawn.edge[s], out = [];
      if (E) for (let i = 0; i < 360; i += 4) { const q = isFinite(E[i]) ? V.at(s * E[i], i) : null; if (q && q[2] > 0.05) out.push(q); }
      return out;
    }
    /** taken: the boxes [x, y, w, h] of what is drawn there already (the cameras' marks); what is added here joins them. While the view changes into
     *  another (V.passing) what stands over the globe is not measured again, and the card of the place waits. */
    let covered = [], pinned = null;                           // pinned: where the mark stood last
    /** Whether (x, y) is on that mark: its head and its point, a little wider than drawn. */
    const onPin = (x, y) => !!pinned && !!host.place() && Math.abs(x - pinned[0]) <= HEAD + 4 && y >= pinned[1] - PIN - 4 && y <= pinned[1] + 4;
    /** The place asked about, as it stands on the figure: { p, at, seen, name, size }. */
    const asked = (V) => { const p = host.place(), at = p ? V.at(p.lat, p.lon) : null, seen = !!at && at[2] > 0.02; return { p, at, seen, name: seen ? host.placeName() : null, size: V.W > 1650 ? 14 : 12 }; };
    /** Before the cameras' names are written: the room of the pin and its name. */
    function hold(ctx, V, taken) { const x = asked(V); if (x.seen) taken.push(...pinBoxes(ctx, x.at, x.name, x.size)); }
    function over(ctx, V, taken, on) {
      if (!V.passing) covered = host.covers();
      taken.push(...covered);
      const shown = host.shown(), f = forecast(shown), dark = A.darkAt(f ? [shown, f.at] : [shown]);
      const sight = on && drawn ? drawn.sight[V.lat < 0 ? -1 : 1] : null;
      const { p, at, seen, name, size } = asked(V);
      pinned = seen ? at : null;
      if (sight) sightLine(ctx, V, taken, sight, dark, !!drawn.typical);
      towns(ctx, V, taken, sight, dark);
      if (seen) mark(ctx, at, name, size);
      if (p && !V.passing) host.seat(at, seen, V);
    }
    return { layer: { under, hold, over, onPin }, forecast, typical: stand, drawn: () => drawn, edgePoints, /** A forecast has come, whether or not it still stands. */ get had() { return !!held; } };
  }
  /** The key of the light, painted into a canvas: 0 to 100 %, marked at 10, 50 and 90. big: larger letters across a room. */
  function key(big = 1) {
    const w = 124, h = 19, d = Math.min(root.devicePixelRatio || 1, 2) * big, cv = document.createElement("canvas"), c = cv.getContext("2d");
    cv.width = w * d; cv.height = h * d; cv.style.width = `${w * big}px`; cv.style.height = `${h * big}px`; c.scale(d, d);
    c.fillStyle = "#0a0c12"; c.fillRect(0, 0, w, 7);
    const run = c.createLinearGradient(0, 0, w, 0);
    for (let p = 0; p <= 100; p += 4) run.addColorStop(p / 100, `rgba(${LIGHT[p].join()})`);
    c.fillStyle = run; c.fillRect(0, 0, w, 7);
    c.font = `500 9.5px ${FONT}`; c.textBaseline = "alphabetic"; c.textAlign = "center";
    for (const p of [10, 50, 90]) {
      const x = p / 100 * (w - 1);
      c.fillStyle = "rgba(240,240,250,0.7)"; c.fillRect(x - 0.5, 0, 1, 9);
      c.fillStyle = "#cdcdd5"; c.fillText(`${p} %`, p === 90 ? x - 2 : x, 18);
    }
    return cv;
  }
  root.NowLight = { create, key };
})(window);

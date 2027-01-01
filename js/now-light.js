/* The aurora on the present's globe (app.html?t=now, js/now-globe.js): OVATION's forecast as light, the line from which that
 * aurora can be seen, the towns, and the mark of the place asked about. js/hsoview.js draws the globe and calls `under` before
 * the cameras' pictures and `over` after the cameras' marks; where the aurora is and who can see it is js/aurora-now.js's.
 *
 *   NowLight.create(host) → { layer: { under, hold, over, onPin, says }, forecast(ms), typical(V), drawn(), names, had }
 *     host.scene()     js/hsoview.js's scene            host.grid()   NOAA's grid (AURORA_NOW.ovation), or null
 *     host.now()       the present [ms]                 host.shown()  the time the globe shows [ms]
 *     host.phone()     a narrow screen: fewer towns     host.calm()   the reader asked for less motion
 *     host.covers()    the page's own boxes over the globe, [x, y, w, h] in the figure's px: names keep off them
 *     host.place()     the place asked about { lat, lon }, or null
 *     host.ahead(s)    where NOAA's Kp forecast takes the aurora farther (js/aurora-now.js, aheadLine), s: 1 north, −1 south; or null
 *     host.placeName()  its name { text, left: the name stands at the left of its mark }
 *     host.seat(q, seen, V)  where that place stands on the figure, once a frame: its card hangs beside it
 *
 * What the light says
 *   - The forecast (30 to 90 minutes ahead) stands for the present alone. For any other time of the strip, and where there is no
 *     forecast, the oval of Starkov (1994) that is typical for that time's Kp stands in, as light of the same kind. Its brightness
 *     follows Kp: it is a drawing, not a chance, and the key beside the globe says which of the two is shown. From G1 on it has
 *     the lines too, with names of their own: by Kp alone, a rougher guide than the forecast's.
 *   - Solid line: where the aurora ends toward the equator, the 18 % of the forecast's chance or the edge of the typical oval. It answers "how far down
 *     is the aurora forecast", so it is the strongest. Dashed: from where that aurora may be seen, 8° farther. Dotted: from where it may be seen in the
 *     three hours for which NOAA forecasts the highest Kp of the next three days, by the typical oval for it; only from G1 on, and only where that is
 *     farther than now. The solid line's name says how far it comes down; how far the
 *     aurora may be seen is in the sentence at the left.
 *   - The light is NOAA's grid smoothed. The towns in sight and the card of a place go by the grid itself. The lines are drawn smooth, at most
 *     0.45° of the ground from where the grid's cells put them (js/aurora-now.js, smooth): the corners were those of the cells.
 *   - The dashes and the dots lie on the ground, counted from Greenwich. They ride with the globe instead of running along the line.
 *   - The names (of the lines, the towns, the cameras) are js/globe-names.js's: each keeps its place on the ground and its side of it while the
 *     globe moves. A line's name has about five words; pointing at the line says the rest (js/now-words.js, lineSays).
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
    const out = { F: field, edge: {}, outline: {}, sight: {}, line: {}, typical: true, kp };
    // in a storm it, too, has an outline, and a line from which it can be seen, 8° farther toward the equator
    if (kp >= A.SEEN_KP) for (const s of [1, -1]) { out.outline[s] = out.edge[s] = A.ovalEdge(ms, kp, starkov, s); out.sight[s] = A.sightLine(out.edge[s]); out.line[s] = { over: out.outline[s], sight: out.sight[s] }; }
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
      // (light on a dark ground. Over the colors of the weather or of the ionosphere it covers them instead: added up, green and the color of a storm's wind make a yellowish white that the scale has only for a surer aurora)
      const S = host.scene(), over = [S.weather, S.iono].some(x => x && x.colored);
      ctx.globalAlpha = alpha; ctx.globalCompositeOperation = over ? "source-over" : "screen"; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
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

    // ───────────────────────── over the cameras' marks: the lines ─────────────────────────
    const again = () => host.scene().redraw(), names = root.GlobeNames.create({ calm: host.calm, redraw: again });
    const STROKE = { over: { width: 2.1, color: "#b4f3cb", under: 4.4 }, sight: { dash: 7, gap: 6, width: 1.3, color: "rgba(242,242,250,0.88)", under: 3.2 }, ahead: { dot: true, gap: 5.6, width: 2.2, color: "rgba(242,242,250,0.8)", under: 0 } };
    const FINE = 2, N = 360 * FINE, LIMB = 0.02;               // points a degree; the depth from which a line is drawn
    let timed = -Infinity, wasTime = NaN;                      // when the time shown was last moved
    const jumps = () => performance.now() - timed < 300;
    /** One line as it is drawn: two points a degree on a curve through its degrees, the length along it from the meridian of Greenwich, and the stretches where it is dark. New data comes
     *  in over EASE, and the line glides there, and its name with it. Where the time is moved, it is at its new place at once. */
    function track() {
      const lat = new Float64Array(N).fill(NaN), on = new Uint8Array(N);
      let to = null, from = null, t0 = 0, made = "", runs = [], length = 1;
      const T = { lat, on, words: null, get length() { return length; } };
      const point = (la, lo) => { const c = Math.cos(la * DEG); return [c * Math.cos(lo * DEG), c * Math.sin(lo * DEG), Math.sin(la * DEG)]; };
      /** drawn: |latitude| by degree of longitude; s: the side of the globe; dark(lat, lon), which changes with `when`. */
      T.set = (drawn, s, dark, when) => {
        if (drawn !== to) { from = to && !jumps() && !host.calm() ? Float64Array.from(lat) : null; to = drawn; t0 = performance.now(); made = ""; }
        if (made === when && !from) return;
        const u = from ? clamp((performance.now() - t0) / EASE, 0, 1) : 1, mix = u * u * (3 - 2 * u);
        for (let i = 0; i < N; i++) {
          const k = i >> 1, b = drawn[k];
          let v = b;
          if (i & 1) { const a = drawn[(k + 359) % 360], c = drawn[(k + 1) % 360], d = drawn[(k + 2) % 360]; v = (b + c) / 2; if (isFinite(a) && isFinite(d)) v += (b + c - a - d) / 16; }
          lat[i] = mix < 1 && isFinite(from[i]) && isFinite(v) ? from[i] + (v - from[i]) * mix : v;
          on[i] = isFinite(lat[i]) && dark(s * lat[i], i / FINE) ? 1 : 0;
        }
        // the stretches, each with its ends where it gets light
        const P = Array.from(lat, (v, i) => (isFinite(v) ? point(s * v, i / FINE) : null)), S = [0];
        for (let i = 0; i < N; i++) { const p = P[i], q = P[(i + 1) % N]; S.push(S[i] + (p && q ? Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / DEG : 0.5 / FINE)); }
        length = S[N];
        const first = Math.max(0, on.indexOf(0)), end = (i, j) => {   // (between a point in the light and one in the dark)
          let lo = 0, hi = 1; const at = (f) => [lat[i] + (lat[j] - lat[i]) * f, (i + (j > i ? f : -f)) / FINE];
          for (let k = 0; k < 5; k++) { const f = (lo + hi) / 2, [a, o] = at(f); if (dark(s * a, o)) hi = f; else lo = f; }
          return { f: hi, p: point(s * at(hi)[0], at(hi)[1]) };
        };
        runs = [];
        let run = null;
        for (let k = 0; k <= N; k++) {
          const i = (first + k) % N, base = first + k >= N ? length : 0, j = (i + N - 1) % N;
          if (on[i]) {
            if (!run) { runs.push(run = { p: [], s: [] }); if (k && P[j] && i) { const e = end(j, i); run.p.push(...e.p); run.s.push(base + S[j] + (S[i] - S[j]) * e.f); } }
            run.p.push(...P[i]); run.s.push(base + S[i]);
          } else if (run) { if (P[i] && i) { const e = end(i, j); run.p.push(...e.p); run.s.push(base + S[i] - (S[i] - S[j]) * e.f); } run = null; }
        }
        made = when;
        if (mix < 1) requestAnimationFrame(again); else from = null;
      };
      /** Its parts on the front of the globe, on the figure: [{ x, y, s (the length along it) }]. */
      T.seen = (V) => {
        const out = [], [ex, ey] = V.e, r = V.r, [rx, ry, rz] = V.right, [dx, dy, dz] = V.down, [tx, ty, tz] = V.toward;
        for (const { p, s } of runs) {
          let part = null, X0 = 0, Y0 = 0, z0 = -1;
          for (let j = 0, k = 0; j < s.length; j++, k += 3) {
            const a = p[k], b = p[k + 1], c = p[k + 2], z = a * tx + b * ty + c * tz, x = ex + r * (a * rx + b * ry + c * rz), y = ey + r * (a * dx + b * dy + c * dz), f = (LIMB - z0) / (z - z0);
            if (z >= LIMB) {
              if (!part) { out.push(part = { x: [], y: [], s: [] }); if (j) { part.x.push(X0 + (x - X0) * f); part.y.push(Y0 + (y - Y0) * f); part.s.push(s[j - 1] + (s[j] - s[j - 1]) * f); } }
              part.x.push(x); part.y.push(y); part.s.push(s[j]);
            } else if (part) { part.x.push(X0 + (x - X0) * f); part.y.push(Y0 + (y - Y0) * f); part.s.push(s[j - 1] + (s[j] - s[j - 1]) * f); part = null; }
            X0 = x; Y0 = y; z0 = z;
          }
        }
        return out;
      };
      return T;
    }
    /** The parts of a line as a path. The dashes and the dots lie on the ground: the n-th is at one length along the line, whatever part of it is in sight. Where the globe is drawn larger
     *  they grow, and before they are twice as long a gap opens in the middle of each, so that they stay about as long as they were. */
    function pathOf(k, parts, length, V, big) {
      const p = new Path2D(), px = V.r * DEG;                    // (px of a degree of ground in the middle of the globe)
      if (!k.gap) { for (const { x, y } of parts) for (let i = 0; i < x.length; i++) if (i) p.lineTo(x[i], y[i]); else p.moveTo(x[i], y[i]); return p; }
      const one = ((k.dash || 0) + k.gap) * big, much = length / 64 * px / one, n = Math.max(-5, Math.floor(Math.log2(much))), more = clamp(much / 2 ** n - 1, 0, 1), P = length / 64 / 2 ** n;
      const g = k.gap * big / px / 2, g2 = g * more, marks = k.dot ? [[0, 1], [P / 2, more]] : g2 * px < 0.35 ? [[g, P - g]] : [[g, P / 2 - g2], [P / 2 + g2, P - g]];
      for (const { x, y, s } of parts) {
        const last = s.length - 1;
        let j = 0;
        const at = (v) => { while (j < last - 1 && s[j + 1] < v) j++; const f = clamp((v - s[j]) / (s[j + 1] - s[j] || 1), 0, 1); return [x[j] + (x[j + 1] - x[j]) * f, y[j] + (y[j + 1] - y[j]) * f]; };
        if (last > 0) for (let q = Math.floor(s[0] / P) * P; q < s[last]; q += P) for (const [a, b] of marks) {
          if (k.dot) { const v = q + a, w = k.width * big / 2 * b; if (v >= s[0] && v <= s[last] && w > 0.15) { const c = at(v); p.moveTo(c[0] + w, c[1]); p.arc(c[0], c[1], w, 0, TAU); } continue; }
          const from = Math.max(q + a, s[0]), to = Math.min(q + b, s[last]);
          if (to <= from) continue;
          p.moveTo(...at(from));
          while (j < last && s[j + 1] < to) { j++; p.lineTo(x[j], y[j]); }
          p.lineTo(...at(to));
        }
      }
      return p;
    }
    /** What there is to draw of them now: [{ what: "over" (the aurora's own edge), "sight" (from where it may be seen) or "ahead" (from where it may be in the hours of NOAA's highest Kp),
     *  line: |latitude| by degree of longitude, as the words go by it (of the forecast's edge NOAA's own cells: js/aurora-now.js, said); drawn: the same, smooth; dark(lat, lon), when: changes with it; say: what js/now-words.js's lineName needs of it }] */
    function linesNow(V, on, dark, when) {
      const s = V.lat < 0 ? -1 : 1, list = [];
      if (!on || !drawn) return list;
      const typical = !!drawn.typical, say = { typical, kp: drawn.kp }, smooth = drawn.line[s] || {};
      if (drawn.outline[s]) list.push({ what: "over", line: typical ? drawn.outline[s] : drawn.said[s], drawn: smooth.over, dark, when, say });
      if (drawn.sight[s]) list.push({ what: "sight", line: drawn.sight[s], drawn: smooth.sight, dark, when, say });
      // farther than now, at the present alone: another time of the strip has its own oval
      const next = Math.abs(host.shown() - host.now()) <= LAST ? host.ahead(s) : null;
      if (next) { const low = drawn.sight[s] ? A.lowestIn(drawn.sight[s], s, dark) : null; if (low === null || next.low <= low - 1) list.push({ what: "ahead", line: next.sight, drawn: next.sight, dark: next.dark, when: String(next.t), say: { t: next.t, kp: next.kp } }); }
      return list;
    }
    const tracks = new Map();
    let lines = [], edge = [];                                 // the lines drawn last; the small boxes along them
    /** Works out where they run. */
    function lay(V, list) {
      const s = V.lat < 0 ? -1 : 1;
      for (const L of list) {
        L.key = `${L.what}${s}`; L.s = s;
        if (!tracks.has(L.key)) tracks.set(L.key, track());
        const T = L.track = tracks.get(L.key);
        T.set(L.drawn, s, L.dark, L.when);
        const of = `${L.when}|${JSON.stringify(L.say)}|${Math.floor(Date.now() / 900e3)}`;   // (the last: "today" and "tonight" in a name go by the clock)
        if (!T.words || T.words.of !== of || T.words.line !== L.line) { const low = A.lowestIn(L.line, s, L.dark), say = { ...L.say, what: L.what, low, south: s < 0 }; T.words = { of, line: L.line, name: low === null ? "" : root.NowWords.lineName(say), whole: low === null ? "" : root.NowWords.lineSays(say) }; }
        L.parts = T.seen(V);
      }
      lines = list;
      edge = [];
      for (const L of list) for (const { x, y } of L.parts) for (let i = 1, off = 0; i < x.length; i++) {   // a box every 8 px
        const d = Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
        for (; off < d; off += 8) { const px = x[i - 1] + (x[i] - x[i - 1]) * off / d, py = y[i - 1] + (y[i] - y[i - 1]) * off / d; if (px > -9 && px < V.W + 9 && py > -9 && py < V.H + 9) edge.push([px - 4, py - 4, 8, 8, L]); }
        off -= d;
      }
    }
    const PLATE = [6, 9, 5, "rgba(5,5,7,0.66)"];               // under a line's name can be ice, a city or a bright oval
    /** The names of the lines, one each. Its place is a point of the line at a whole degree of longitude. The first is the strongest, and its name finds its place first. */
    function lineWants(V, list, sig) {
      const size = host.phone() ? 11 : V.W > 1650 ? 14 : 12, near = 1.2 / (V.r * DEG);
      return list.filter(L => L.track.words.name).map((L) => {
        const T = L.track, s = L.s, q = { key: L.key, line: L.what, text: T.words.name, font: `600 ${size}px ${FONT}`, size, color: "#f2f2fa", plate: PLATE, room: 4, high: 16, least: 0.25, sig: `${sig}|${L.what}` };
        // the line at that longitude now. It goes there by a pixel a frame at most; while the time is moved the name stays on its ground, and goes where the line has left it
        q.follow = (at) => {
          const i = Math.round((((at[1] % 360) + 360) % 360) * FINE) % N, la = Math.abs(at[0]), off = T.lat[i] - la;
          if (!T.on[i] || Math.abs(off) > (jumps() ? 0.6 : 2.5)) return null;
          if (jumps() || !off) return at;
          if (Math.abs(off) > near && !host.calm()) requestAnimationFrame(again);
          return [s * (la + (host.calm() ? off : clamp(off, -near, near))), at[1]];
        };
        // its places: on the line's side toward the equator (under it, over it on the far side of the pole, or beside it), best where the line runs level, near the middle, and where the
        // globe is seen face on. On the poleward side of its own line a name would lie in the light
        q.seats = () => {
          const wide = names.width(q), pole = V.at(90 * s, 0), out = [], pts = [], theirs = edge.filter(b => b[4] !== L), solid = theirs.filter(b => b[4].what === "over"), room = list.filter(o => o !== L).map(o => names.boxOf(o.key)).filter(Boolean);
          for (const { x, y } of L.parts) for (let i = 0; i < x.length; i += 2) pts.push([Math.atan2(y[i] - pole[1], x[i] - pole[0]), Math.hypot(x[i] - pole[0], y[i] - pole[1])]);
          const inside = (x, y) => { const a = Math.atan2(y - pole[1], x - pole[0]); let far = NaN, off = 0.2; for (const [b, d] of pts) { const c = Math.abs(((b - a + 3 * Math.PI) % TAU) - Math.PI); if (c < off) { off = c; far = d; } } return Math.hypot(x - pole[0], y - pole[1]) < far; };
          for (let i = 0; i < 360; i++) {
            const k = i * FINE, la = T.lat[k]; if (!T.on[k] || !T.on[(k + 4 * FINE) % N] || !T.on[(k + N - 4 * FINE) % N]) continue;
            const p = V.at(s * la, i); if (p[2] < 0.25) continue;
            const lower = V.at(s * (la - 2), i), dx = lower[0] - p[0], dy = lower[1] - p[1], tilt = Math.abs(dx) / (Math.hypot(dx, dy) || 1), beside = tilt > 0.8;
            const ox = beside ? Math.sign(dx) * (wide / 2 + 13) : 0, oy = beside ? 0 : Math.sign(dy) * 14, x = p[0] + ox, y = p[1] + oy, box = [x - wide / 2 - 4, y - 8, wide + 8, 16];
            if (Math.hypot(x - V.e[0], y - V.e[1]) > V.r || inside(x, y) || names.meets(solid, ...box)) continue;   // (on the solid line it would read as that one's name)
            const on = names.meets(edge, ...box);
            // (rather off the lines than on them, which stand open behind it. Beside an open card a name may be left out)
            out.push({ id: `${i}${beside ? "b" : ""}${Math.sign(beside ? dx : dy)}`, at: [s * la, i], dx: ox, dy: oy, never: on && !!host.place(), cost: Math.abs(x - V.e[0]) / V.r + (beside ? 1.6 : 2 * tilt) + 1.2 * (1 - p[2]) + (dy < 0 ? 0.6 : 0) + (on ? 0.5 : 0) + (names.meets(theirs, x - wide / 2, y - 15, wide, 30) ? 0.6 : 0)   // (so close to another line it could be that one's name)
              + (names.meets(room, box[0], box[1] - 12, box[2], box[3] + 24) ? 0.35 : 0) + (names.meets(room, box[0] - 36, box[1] - 8, box[2] + 72, box[3] + 16) ? 0.9 : 0) });   // (end to end in one row two names read as one sentence)
          }
          return out;
        };
        return q;
      });
    }
    /** Draws them, open where a name stands on them; the gap opens and closes as the name comes and goes. */
    function draw(ctx, V, list) {
      const big = V.W > 1650 ? 1.25 : 1, open = names.shown().map(n => ({ box: n.line ? [n.box[0] - 4, n.box[1] - 2, n.box[2] + 8, n.box[3] + 4] : n.box, a: n.alpha })).filter(n => n.a > 0 && names.meets(edge, ...n.box));
      const clip = (box) => { ctx.beginPath(); ctx.rect(0, 0, V.W, V.H); ctx.rect(...box); ctx.clip("evenodd"); };
      const paths = list.slice().reverse().map(L => ({ k: STROKE[L.what], p: pathOf(STROKE[L.what], L.parts, L.track.length, V, big) }));
      const paint = () => {
        ctx.lineCap = ctx.lineJoin = "round"; ctx.setLineDash([]);
        for (const { k, p } of paths) {
          if (k.dot) { ctx.fillStyle = k.color; ctx.fill(p); continue; }
          if (k.under) { ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = k.under * big; ctx.stroke(p); }
          ctx.strokeStyle = k.color; ctx.lineWidth = k.width * big; ctx.stroke(p);
        }
      };
      ctx.save(); for (const n of open) clip(n.box); paint(); ctx.restore();
      for (const n of open) if (n.a < 1) { ctx.save(); ctx.beginPath(); ctx.rect(...n.box); ctx.clip(); ctx.globalAlpha *= 1 - n.a; paint(); ctx.restore(); }
    }
    /** What a line says in full, where the pointer is on it or on its name; "" elsewhere. */
    function says(x, y) {
      const n = names.shown().find(n => n.line && n.stays && x > n.box[0] && x < n.box[0] + n.box[2] && y > n.box[1] && y < n.box[1] + n.box[3]);
      const hit = n ? lines.find(L => L.key === n.key) : (edge.find(b => x > b[0] - 2 && x < b[0] + 10 && y > b[1] - 2 && y < b[1] + 10) || [])[4];
      return hit && hit.track.words ? hit.track.words.whole : "";
    }

    // ───────────────────────── the towns, the cameras' codes and the place asked about ─────────────────────────
    /** Towns, so a reader knows where the line runs: white in the dark within sight of the aurora, gray elsewhere (a lighter gray
     *  over ground in daylight, which can be ice). In sight by the forecast as the Aurora part lists them, by the typical oval inside its line.
     *  A name keeps off the lines. One of the best known towns that finds no such place stands on a line, which is open behind it. */
    function townWants(V, sight, dark) {
      const phone = host.phone(), cap = { left: phone ? 9 : 22 }, rank = V.zoom > 2.4 ? 3 : V.zoom > 1.5 || !phone ? 2 : 1, size = V.W > 1650 ? 12.6 : 10.5, font = `500 ${size}px ${FONT}`;
      const inSight = ([name, lat, lon]) => !!sight && (drawn.near ? drawn.near.has(name) : Math.abs(lat) >= sight[((Math.round(lon) % 360) + 360) % 360]) && dark(lat, lon);
      const p = host.place(), here = (t) => !!p && A.km(p.lat, p.lon, t[1], t[2]) < 60;   // (the place asked about has a mark and a name of its own)
      return A.TOWNS.filter(t => (t[1] < 0) === (V.lat < 0) && t[3] <= rank && !here(t)).map(t => ({ t, q: V.at(t[1], t[2]), has: names.has(`town ${t[0]}`) }))
        .filter(({ q, has }) => q[2] > (has ? 0.15 : 0.2) && q[0] > 4 && q[0] < V.W - 4 && q[1] > 4 && q[1] < V.H - 4)
        .map(x => ({ ...x, white: inSight(x.t) }))
        .sort((a, b) => b.white - a.white || a.t[3] - b.t[3] || b.has - a.has || b.q[2] - a.q[2])
        .map(({ t: [name, lat, lon, rank1], q: at, white }) => {
          const q = { key: `town ${name}`, text: name, font, size, color: white ? "rgba(255,255,255,0.96)" : V.sunElev(lat, lon) > -2 ? "rgba(236,236,242,0.92)" : "rgba(220,220,230,0.68)", at: [lat, lon], rides: true, cap, mark: 3 };
          q.dot = (ctx, x, y) => { ctx.beginPath(); ctx.arc(x, y, 1.7, 0, TAU); ctx.fillStyle = white ? "#fff" : "rgba(220,220,230,0.65)"; ctx.fill(); };
          q.seats = () => { const w = names.width(q); return [1, -1].map(side => { const on = names.meets(edge, side > 0 ? at[0] - 3 : at[0] - w - 9, at[1] - 7, w + 12, 14); return { id: side, at: q.at, dx: side * (6 + w / 2), dy: 0, never: on && rank1 !== 1, cost: (side > 0 ? 0 : 0.1) + (on ? 1 : 0) }; }); };
          return q;
        });
    }
    /** The codes of the cameras. codes (js/hsoview.js): [{ code, text, lat, lon, lift, off: how far it stands from the mark, font, size, bright, soon }], the first the strongest. */
    const codeWants = (codes) => codes.map((c) => {
      // (the name of an area, js/nature-layer.js: at any of its places that is free, without a ground under it)
      if (c.bare) return { key: c.key, text: c.text, font: c.font, size: c.size, color: c.color, least: 0.3, room: 5, high: 15, rides: true, cap: c.cap, seats: () => c.places.map(p => ({ id: p.id, at: [p.lat, p.lon], dx: p.dx, dy: p.dy, cost: p.cost })) };
      const q = { key: c.key || `camera ${c.code}`, text: c.text, font: c.font, size: c.size, color: c.color || (c.bright ? "rgba(255,255,255,0.92)" : "rgba(255,255,255,0.55)"), plate: [2.5, 6, 3, "rgba(5,5,7,0.62)"], shadow: 3, at: [c.lat, c.lon, c.lift], least: 0.02, room: 0.5, high: 10, rides: true, soon: c.soon };
      q.seats = () => { const w = names.width(q) / 2; return [[c.off + w, 0], [-c.off - w, 0], [0, -c.off - 4.5], [0, c.off + 4.5]].map(([dx, dy], i) => ({ id: i, at: q.at, dx, dy, cost: i * 0.1 })); };
      return q;
    });
    /** The mark of the place asked about: a pin that stands on it (rings are the cameras' and the cloud's), with its name. */
    const PIN = 17, HEAD = 5.4;
    function mark(ctx, [x, y]) {
      const cy = y - PIN + HEAD, a = Math.asin(HEAD / (PIN - HEAD));   // the head's circle, and the two tangents from the place to it
      ctx.save();
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, cy, HEAD, Math.PI - a, a); ctx.closePath();
      ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(0,0,0,0.75)"; ctx.lineWidth = 3.4; ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.fill();
      ctx.beginPath(); ctx.arc(x, cy, 2, 0, TAU); ctx.fillStyle = "#131317"; ctx.fill();
      ctx.restore();
    }
    function placeWant(V, p, { text, left }) {
      const size = V.W > 1650 ? 14 : 12, q = { key: `place ${p.lat},${p.lon}`, text, font: `600 ${size}px ${FONT}`, size, color: "#fff", at: [p.lat, p.lon], least: 0.02, high: 18, must: true, soon: true };
      q.seats = () => [{ id: left ? "left" : "right", at: q.at, dx: (left ? -1 : 1) * (9 + names.width(q) / 2), dy: HEAD - PIN, cost: 0 }];
      return q;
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
    /** The place asked about, as it stands on the figure: { p, at, seen }. */
    const asked = (V) => { const p = host.place(), at = p ? V.at(p.lat, p.lon) : null; return { p, at, seen: !!at && at[2] > 0.02 }; };
    /** Once the cameras' marks stand: the place asked about with its name, and the cameras' codes. */
    function hold(ctx, V, taken, codes = []) {
      if (!V.passing) covered = host.covers();
      if (Math.abs(V.time - wasTime) > 45) timed = performance.now();
      wasTime = V.time;
      names.begin(ctx, V, covered);
      const { p, at, seen } = asked(V);
      if (seen) { taken.push([at[0] - 8, at[1] - PIN - 2, 16, PIN + 4]); const n = host.placeName(); if (n.text) names.seat([placeWant(V, p, n)], taken); }
      names.seat(codeWants(codes), taken);
    }
    /** later: names of other layers, in the form of the cameras' codes, for the room that is left once the lines and the towns have theirs. */
    function over(ctx, V, taken, on, later = []) {
      const shown = host.shown(), f = forecast(shown), dark = A.darkAt(f ? [shown, f.at] : [shown]), sight = on && drawn ? drawn.sight[V.lat < 0 ? -1 : 1] : null, { p, at, seen } = asked(V);
      const list = linesNow(V, on, dark, `${Math.round(shown / 2e4)}|${f ? f.at : 0}`);
      lay(V, list);
      names.seat(lineWants(V, list, `${covered.map(b => b.map(v => Math.round(v / 8)).join()).join(";")}|${drawn ? drawn.id : ""}|${!!p}`), taken);
      names.seat(townWants(V, sight, dark), taken);
      if (later.length) names.seat(codeWants(later), taken);
      names.end();
      taken.push(...covered);
      draw(ctx, V, list);
      if (seen) mark(ctx, at);
      names.draw();
      pinned = seen ? at : null;
      if (p && !V.passing) host.seat(at, seen, V);
    }
    return { layer: { under, hold, over, onPin, says, names: names.shown }, forecast, typical: stand, drawn: () => drawn, edgePoints, names: names.shown, lines: () => lines.map(L => L.what),
      named: () => names.shown().filter(n => n.line && n.stays).map(n => ({ what: n.line, text: n.text, box: n.box })), towns: () => names.shown().filter(n => n.stays && /^town /.test(n.key)).map(n => n.text),
      /** A forecast has come, whether or not it still stands. */ get had() { return !!held; } };
  }
  /** The key of the light, painted into a canvas: 0 to 100 %, marked at 10, 50 and 90. big: larger letters across a room. bare: only its colors, for a line of words. */
  function key(big = 1, bare = false) {
    const w = bare ? 34 : 124, h = bare ? 6 : 19, d = Math.min(root.devicePixelRatio || 1, 2) * big, cv = document.createElement("canvas"), c = cv.getContext("2d");
    cv.width = w * d; cv.height = h * d; cv.style.width = `${w * big}px`; cv.style.height = `${h * big}px`; c.scale(d, d);
    c.fillStyle = "#0a0c12"; c.fillRect(0, 0, w, 7);
    const run = c.createLinearGradient(0, 0, w, 0);
    for (let p = 0; p <= 100; p += 4) run.addColorStop(p / 100, `rgba(${LIGHT[p].join()})`);
    c.fillStyle = run; c.fillRect(0, 0, w, 7);
    if (bare) return cv;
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

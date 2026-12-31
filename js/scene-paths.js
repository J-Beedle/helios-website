/* The lines of Helios Live's near-Earth view (js/hsoview.js), and MMS as one mark or four.
 *   Lines    A line is cut a little outside the canvas before it is stroked. Zoomed in 60 times, the dashed bow shock is several hundred thousand
 *            pixels long, nearly all of it out of sight, and a browser works out every dash: 170 ms a frame on a 2024 laptop. The dashes stay
 *            where they were: each piece begins on a whole number of dash periods from the line's own start.
 *   Tracks   A craft's rows as one smooth curve in time (cubic Hermite). The mark and the dashed orbit are the same function, so the mark is on the
 *            line at every zoom and at every moment.
 *   MMS      When the four are drawn apart, and when their orbits are: the rules of Helios's MMSConstellationLayout, in pixels.
 * Nothing here knows the page. tools/paths_check.js has the checks. */
(function () {
  "use strict";
  const MARGIN = 40;                                        // px about the canvas; more than any line's width
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  /** The box lines are cut at, for a W × H canvas. */
  const boxOf = (W, H) => [-MARGIN, -MARGIN, W + MARGIN, H + MARGIN];

  /** The length of a quadratic curve (Gauss and Legendre, five points on each half). */
  const GX = [0, 0.5384693101056831, -0.5384693101056831, 0.906179845938664, -0.906179845938664], GW = [0.5688888888888889, 0.47862867049936647, 0.47862867049936647, 0.23692688505618908, 0.23692688505618908];
  function quadLength(ax, ay, cx, cy, bx, by) {
    const px = cx - ax, py = cy - ay, qx = bx - cx - px, qy = by - cy - py, qq = qx * qx + qy * qy;
    if (qq > 0.04 * (px * px + py * py)) {                  // it bends: the parabola's own arc length (the sum below misses a hairpin)
      const k = (px * qx + py * qy) / qq, h = Math.abs(px * qy - py * qx) / qq, F = (w) => w * Math.hypot(w, h) + (h > 0 ? h * h * Math.asinh(w / h) : 0);
      return Math.sqrt(qq) * (F(k + 1) - F(k));
    }
    let s = 0;
    for (const h of [0.25, 0.75]) for (let i = 0; i < 5; i++) { const t = h + GX[i] / 4, u = 1 - t; s += GW[i] * Math.hypot(u * (cx - ax) + t * (bx - cx), u * (cy - ay) + t * (by - cy)); }
    return s / 2;
  }

  /**
   * A pen that puts on `ctx` only what is in the box. period: the length of the line's dash pattern [px], 0 for a solid line.
   * move, line and quad take the places of moveTo, lineTo and quadraticCurveTo. What lies in the box goes on as it is. `along`, where given: how far
   * along the line the point is [px]; else the lengths are added up.
   */
  function pen(ctx, box, period = 0) {
    const [x0, y0, x1, y1] = box;
    let ax = 0, ay = 0, s = 0, down = false, any = false;
    const apart = (a, b, c, d, e, f) => Math.max(a, c, e) < x0 || Math.min(a, c, e) > x1 || Math.max(b, d, f) < y0 || Math.min(b, d, f) > y1;
    const within = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
    const N = {
      move(x, y, along = 0) { ax = x; ay = y; s = along; down = false; any = true; },
      line(x, y, along) {
        if (!any) return N.move(x, y, along);
        const dx = x - ax, dy = y - ay, L = Math.hypot(dx, dy), end = along === undefined ? s + L : along;
        let t0 = 0, t1 = 1, on = true;                      // Liang and Barsky's clipping
        for (let i = 0; i < 4 && on; i++) {
          const p = i === 0 ? -dx : i === 1 ? dx : i === 2 ? -dy : dy, q = i === 0 ? ax - x0 : i === 1 ? x1 - ax : i === 2 ? ay - y0 : y1 - ay;
          if (p === 0) { if (q < 0) on = false; } else if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p);
        }
        if (on && t0 <= t1) {
          if (!down || t0 > 0) {
            // it comes in here: the piece begins where a period does, up to one period before (out of sight: a straight line comes into the box once)
            const at = s + (end - s) * t0, back = period && at > 0 && L > 0 ? (at - Math.floor(at / period) * period) / L : 0;
            ctx.moveTo(ax + (t0 - back) * dx, ay + (t0 - back) * dy);
          }
          if (t1 === 1) ctx.lineTo(x, y); else ctx.lineTo(ax + t1 * dx, ay + t1 * dy);
          down = t1 === 1;
        } else down = false;
        ax = x; ay = y; s = end;
      },
      quad(cx, cy, x, y) {
        if (!any) N.move(cx, cy);
        if (down || (s === 0 && within(ax, ay))) if (within(ax, ay) && within(cx, cy) && within(x, y)) {
          if (!down) ctx.moveTo(ax, ay);
          ctx.quadraticCurveTo(cx, cy, x, y);
          if (period) s += quadLength(ax, ay, cx, cy, x, y);
          ax = x; ay = y; down = true; return;
        }
        if (apart(ax, ay, cx, cy, x, y)) { if (period) s += quadLength(ax, ay, cx, cy, x, y); ax = x; ay = y; down = false; return; }
        if (!(Math.hypot(ax - 2 * cx + x, ay - 2 * cy + y) >= 0.4)) { const end = period ? s + quadLength(ax, ay, cx, cy, x, y) : 0; N.line(x, y); s = end; return; }        // (a place that is no number ends here too; within 0.1 px of its chord, but for the dashes as long as it is)
        const px = (ax + cx) / 2, py = (ay + cy) / 2, qx = (cx + x) / 2, qy = (cy + y) / 2;
        N.quad(px, py, (px + qx) / 2, (py + qy) / 2); N.quad(qx, qy, x, y);
      },
    };
    return N;
  }

  /** A closed shape's points [[x, y], …], cut at the box (Sutherland and Hodgman). For a fill: it can run along the box's edge, which is out of sight. */
  function area(pts, box) {
    let out = pts;
    for (let e = 0; e < 4 && out.length; e++) {
      const k = e >> 1, lim = box[e < 2 ? e * 2 : (e - 2) * 2 + 1], sign = e % 2 ? -1 : 1, ax = k, inside = (p) => sign * (p[ax] - lim) >= 0;
      if (out.every(inside)) continue;
      const was = out; out = [];
      for (let i = 0; i < was.length; i++) {
        const a = was[(i + was.length - 1) % was.length], b = was[i], ia = inside(a), ib = inside(b);
        if (ia !== ib) { const f = (lim - a[ax]) / (b[ax] - a[ax]), q = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; q[ax] = lim; out.push(q); }
        if (ib) out.push(b);
      }
    }
    return out;
  }

  // ───────────────────────── tracks ─────────────────────────
  /** Whether two places are too far around the center (the Earth's; for a loop about the Moon the Moon's) for a curve from one to the other: more than TURN. Of two rows alone
   *  the curve is the straight line, and at a low perigee, with rows ten minutes apart, that ran up to 99 km below the ground (#12). At 30° it is at most 3.4 % of the
   *  distance too near, 225 km at the ground: under every orbit here it stays above. Rows a minute apart are 6° at the most, over two missing ones 17°. */
  const TURN = Math.PI / 6, NEAR = Math.cos(TURN);
  const wide = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < NEAR * Math.hypot(a[0], a[1], a[2]) * Math.hypot(b[0], b[1], b[2]);
  /** Rows of positions as a curve in time. t: s, in order; p: [[x, y, z], …] or a flat array; hole: two rows further apart than this [s], or too far around the center
   *  (wide), have a hole between them, where there is no curve. The velocity at a row is that of the polynomial through the five rows about it, none from beyond a hole. */
  function track(t, p, hole = Infinity) {
    const n = t.length, flat = n > 0 && typeof p[0] === "number", X = [0, 1, 2].map(k => Float64Array.from({ length: n }, (_, i) => (flat ? p[3 * i + k] : p[i][k]))), V = X.map(() => new Float64Array(n)), row = (i) => [X[0][i], X[1][i], X[2][i]];
    const ends = new Int32Array(n);                         // for each row the last row of its run
    for (let i = n - 1; i >= 0; i--) ends[i] = i === n - 1 || t[i + 1] - t[i] > hole || wide(row(i), row(i + 1)) ? i : ends[i + 1];
    for (let a = 0; a < n; a = ends[a] + 1) {
      const b = ends[a], m = Math.min(5, b - a + 1);
      if (m < 2) continue;
      for (let i = a; i <= b; i++) {
        const f = clamp(i - (m >> 1), a, b - m + 1);
        for (let j = f; j < f + m; j++) {                   // the weight of row j in the slope at row i
          let w = 0;
          if (j === i) { for (let k = f; k < f + m; k++) if (k !== i) w += 1 / (t[i] - t[k]); }
          else { w = 1; for (let k = f; k < f + m; k++) if (k !== j) w *= (k === i ? 1 : t[i] - t[k]) / (t[j] - t[k]); }
          for (let k = 0; k < 3; k++) V[k][i] += w * X[k][j];
        }
      }
    }
    const T = { t, n, hole, X, V, ends };
    /** The row before t (0 before the second row, n − 2 after the last but one). */
    T.before = (x) => { let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= x) lo = m; else hi = m; } return lo; };
    /** Whether there is a position at x: between two rows that belong together, or on a row. */
    T.has = (x) => n > 0 && x >= t[0] && x <= t[n - 1] && (n === 1 || (() => { const i = T.before(x); return x === t[i] || x === t[i + 1] || ends[i] > i; })());
    /** The place at x: at the ends the first and the last row's; in a hole on the straight line across it (has() tells). */
    T.at = (x) => {
      if (!n) return null;
      if (n === 1 || x <= t[0]) return [X[0][0], X[1][0], X[2][0]];
      if (x >= t[n - 1]) return [X[0][n - 1], X[1][n - 1], X[2][n - 1]];
      const i = T.before(x), h = t[i + 1] - t[i], u = (x - t[i]) / h;
      if (ends[i] === i) return [0, 1, 2].map(k => X[k][i] + (X[k][i + 1] - X[k][i]) * u);
      return [0, 1, 2].map(k => hermite(X[k][i], V[k][i] * h, X[k][i + 1], V[k][i + 1] * h, u));
    };
    let seen = null;
    /** As seen along a basis { right, down }, for a scale of 1: places, velocities, and the length along the line to each row. Kept until the view turns. */
    T.seen = (b) => {
      const R = b.right, D = b.down;
      if (seen && seen.key.every((v, i) => v === (i < 3 ? R[i] : D[i - 3]))) return seen;
      const x = new Float64Array(n), y = new Float64Array(n), u = new Float64Array(n), v = new Float64Array(n), s = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        x[i] = X[0][i] * R[0] + X[1][i] * R[1] + X[2][i] * R[2]; y[i] = X[0][i] * D[0] + X[1][i] * D[1] + X[2][i] * D[2];
        u[i] = V[0][i] * R[0] + V[1][i] * R[1] + V[2][i] * R[2]; v[i] = V[0][i] * D[0] + V[1][i] * D[1] + V[2][i] * D[2];
        if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
      }
      return (seen = { key: [...R, ...D], x, y, u, v, s });
    };
    return T;
  }
  const hermite = (a, da, b, db, u) => { const w = 1 - u; return w * w * ((1 + 2 * u) * a + u * da) + u * u * ((3 - 2 * u) * b - w * db); };

  /**
   * The track between two times, put on ctx: within 0.1 px of its curve at any scale, and only what is in the box. view: { right, down, scale, x, y },
   * x and y the place [px] of the origin. Returns the dash offset the line is to be stroked with, so that the dashes stand still while its ends move.
   */
  function put(ctx, T, from, to, view, box, period = 0) {
    const a = Math.max(from, T.t[0]), b = Math.min(to, T.t[T.n - 1]);
    if (T.n < 2 || !(b > a)) return 0;
    const Q = T.seen(view), k = view.scale, t = T.t, N = pen(ctx, box, period), i0 = T.before(a), i1 = T.before(b);
    const place = (i, x) => { const h = t[i + 1] - t[i], u = (x - t[i]) / h; return T.ends[i] === i ? [Q.x[i] + (Q.x[i + 1] - Q.x[i]) * u, Q.y[i] + (Q.y[i + 1] - Q.y[i]) * u] : [hermite(Q.x[i], Q.u[i] * h, Q.x[i + 1], Q.u[i + 1] * h, u), hermite(Q.y[i], Q.v[i] * h, Q.y[i + 1], Q.v[i + 1] * h, u)]; };
    const far = (i, x) => (Q.s[i] + (Q.s[i + 1] - Q.s[i]) * (x - t[i]) / (t[i + 1] - t[i])) * k, first = far(i0, a);
    let zero = first, up = true, lx = 0, ly = 0;
    for (let i = i0; i <= i1; i++) {
      if (T.ends[i] === i) { up = true; continue; }         // a hole
      const h = t[i + 1] - t[i], ta = Math.max(a, t[i]), tb = Math.min(b, t[i + 1]);
      if (!(tb > ta)) continue;
      if (up) { const q = place(i, ta); lx = view.x + q[0] * k; ly = view.y + q[1] * k; zero = far(i, ta); N.move(lx, ly); up = false; }   // (after a hole the lengths begin anew: a piece that begins on a whole period would reach into the hole)
      const ex = view.x + Q.x[i + 1] * k, ey = view.y + Q.y[i + 1] * k, sx = view.x + Q.x[i] * k, sy = view.y + Q.y[i] * k, dev = h * Math.hypot(Q.u[i + 1] - Q.u[i], Q.v[i + 1] - Q.v[i]) / 8 * k;
      const out = Math.max(sx, ex) + dev < box[0] || Math.min(sx, ex) - dev > box[2] || Math.max(sy, ey) + dev < box[1] || Math.min(sy, ey) - dev > box[3];
      const steps = out ? 1 : Math.max(1, Math.min(200, Math.ceil(Math.sqrt(dev / 0.1))));
      if (steps === 1 && i < i1 && T.ends[i + 1] !== i + 1 && !out && Math.hypot(ex - lx, ey - ly) < 0.5) continue;   // (rows closer together than half a px: the next one. An orbit seen from its side turns back at its end, and stopped short of it by as much)
      for (let j = 1; j <= steps; j++) { const x = ta + (tb - ta) * j / steps, q = place(i, x); lx = view.x + q[0] * k; ly = view.y + q[1] * k; N.line(lx, ly, far(i, x) - zero); }
    }
    return period ? ((first % period) + period) % period : 0;
  }
  /** The place on the track between two times that is nearest (x, y) on the figure: { t, d [px], q }; null where there is none. */
  function nearest(T, from, to, view, x, y) {
    const a = Math.max(from, T.t[0]), b = Math.min(to, T.t[T.n - 1]);
    if (!T.n || !(b >= a)) return null;
    const Q = T.seen(view), k = view.scale;
    let best = -1, d2 = Infinity;
    for (let i = 0; i < T.n; i++) { if (T.t[i] < a || T.t[i] > b) continue; const dx = view.x + Q.x[i] * k - x, dy = view.y + Q.y[i] * k - y, d = dx * dx + dy * dy; if (d < d2) { d2 = d; best = i; } }
    if (best < 0) return null;
    const R = view.right, D = view.down, on = (s) => { const p = T.at(s); return [view.x + (p[0] * R[0] + p[1] * R[1] + p[2] * R[2]) * k, view.y + (p[0] * D[0] + p[1] * D[1] + p[2] * D[2]) * k]; }, off = (s) => { const q = on(s); return Math.hypot(q[0] - x, q[1] - y); };
    let lo = best > 0 && T.ends[best - 1] !== best - 1 ? Math.max(a, T.t[best - 1]) : T.t[best], hi = T.ends[best] !== best ? Math.min(b, T.t[best + 1]) : T.t[best];
    for (let i = 0; i < 24; i++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (off(m1) < off(m2)) hi = m2; else lo = m1; }
    const at = (lo + hi) / 2;
    return { t: at, d: off(at), q: on(at) };
  }
  /** Where to take points of a curve f(u) on the figure, u from 0 to 1: n0 pieces, halved where they are in the box and more than 0.1 px from their chords. */
  function fractions(f, n0, box) {
    const out = [0];
    const go = (u, a, v, b, depth) => {
      const m = (u + v) / 2, q = f(m), dev = Math.hypot(q[0] - (a[0] + b[0]) / 2, q[1] - (a[1] + b[1]) / 2);
      const off = Math.max(a[0], b[0]) + dev < box[0] || Math.min(a[0], b[0]) - dev > box[2] || Math.max(a[1], b[1]) + dev < box[1] || Math.min(a[1], b[1]) - dev > box[3];
      if (off || dev < 0.1 || depth > 12) { out.push(v); return; }
      go(u, a, m, q, depth + 1); go(m, q, v, b, depth + 1);
    };
    for (let i = 0, a = f(0); i < n0; i++) { const b = f((i + 1) / n0); go(i / n0, a, (i + 1) / n0, b, 0); a = b; }
    return out;
  }
  /** How far apart two rows of an ephemeris can be before there is a hole between them [s]: three times the usual step; 36 minutes with too few rows to tell. */
  function gap(t) {
    const d = []; for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]);
    return 3 * (d.length < 8 ? 720 : d.sort((x, y) => x - y)[d.length >> 1]);
  }

  // ───────────────────────── MMS1 to MMS4 (Helios's MMSConstellationLayout) ─────────────────────────
  const MMS = {
    split: 9, merge: 6,                                     // px between the farthest two: above, four marks; below, one (its own diameter; where the four dots are one blob)
    pathSplit: 2, pathMerge: 1.25,                          // px between their orbits, across them
    touch: 7, part: 8.5,                                    // px: closer than `touch`, dots have one name and one click; they have their own again above `part`
    /** The farthest two of the points [px]; NaN for fewer than two. */
    spread(q) { let m = q.length > 1 ? 0 : NaN; for (let i = 0; i < q.length; i++) for (let j = i + 1; j < q.length; j++) m = Math.max(m, Math.hypot(q[i][0] - q[j][0], q[i][1] - q[j][1])); return m; },
    /** On above `on`, off below `off`, else as it was. */
    turned: (v, was, on, off) => (Number.isFinite(v) ? (was ? v >= off : v > on) : false),
    /** The probes whose dots touch, as groups: marks [{ n, q }] → [[n, …], …], each in order. joined: a Set of the pairs that were together at the last call, kept here. */
    groups(marks, joined = new Set()) {
      const up = marks.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i]; return i; };
      for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
        const key = `${marks[i].n}${marks[j].n}`, d = Math.hypot(marks[i].q[0] - marks[j].q[0], marks[i].q[1] - marks[j].q[1]);
        if (d < (joined.has(key) ? MMS.part : MMS.touch)) { joined.add(key); const a = root(i), b = root(j); up[Math.max(a, b)] = Math.min(a, b); } else joined.delete(key);
      }
      const of = new Map(); marks.forEach((m, i) => { const r = root(i); if (!of.has(r)) of.set(r, []); of.get(r).push(m.n); });
      return [...of.values()];
    },
    /** One orbit against another: at up to 160 of T's rows, the way from the nearest point of the reference (its whole track, for a probe that trails by hours
     *  is where the first one was hours before) and the reference's direction there; and by how much T trails it [s, the median]. Rows whose nearest point is an end of the
     *  reference are left out. */
    offsets(T, ref) {
      const pick = []; for (let i = 0, last = -Infinity; i < ref.n; i++) if (ref.t[i] - last >= 119) { pick.push(i); last = ref.t[i]; }
      const out = [], lags = [], m = Math.min(160, T.n), [X, Y, Z] = ref.X;
      if (pick.length < 2 || T.n < 2) return { list: out, lag: 0 };
      for (let k = 0; k < m; k++) {
        const r = Math.round(k * (T.n - 1) / Math.max(m - 1, 1)), px = T.X[0][r], py = T.X[1][r], pz = T.X[2][r];
        let d2 = Infinity, seg = 0, f = 0;
        for (let i = 0; i + 1 < pick.length; i++) {
          const a = pick[i], b = pick[i + 1];
          if (ref.ends[a] < b) continue;                    // (across a hole there is no orbit)
          const x = X[b] - X[a], y = Y[b] - Y[a], z = Z[b] - Z[a], l = x * x + y * y + z * z, g = l > 0 ? clamp(((px - X[a]) * x + (py - Y[a]) * y + (pz - Z[a]) * z) / l, 0, 1) : 0;
          const u = px - X[a] - g * x, v = py - Y[a] - g * y, w = pz - Z[a] - g * z, d = u * u + v * v + w * w;
          if (d < d2) { d2 = d; seg = i; f = g; }
        }
        const a = pick[seg], b = pick[seg + 1];
        if (!Number.isFinite(d2) || (f <= 0 && (seg === 0 || ref.ends[pick[seg - 1]] < a)) || (f >= 1 && (seg === pick.length - 2 || ref.ends[b] === b))) continue;
        // from the curve itself, not from the chord between its rows
        let lo = ref.t[a], hi = ref.t[b]; const dist = (s) => { const q = ref.at(s); return (q[0] - px) ** 2 + (q[1] - py) ** 2 + (q[2] - pz) ** 2; };
        for (let i = 0; i < 18; i++) { const u = lo + (hi - lo) / 3, v = hi - (hi - lo) / 3; if (dist(u) < dist(v)) hi = v; else lo = u; }
        const at = (lo + hi) / 2, q = ref.at(at), e = [X[b] - X[a], Y[b] - Y[a], Z[b] - Z[a]], l = Math.hypot(...e);
        if (!(l > 0)) continue;
        out.push([px - q[0], py - q[1], pz - q[2], e[0] / l, e[1] / l, e[2] / l]); lags.push(T.t[r] - at);
      }
      lags.sort((p, q) => p - q);
      return { list: out, lag: lags.length ? lags[lags.length >> 1] : 0 };
    },
    /** How far apart the two orbits are on the figure [px]: what nine tenths of the offsets do not pass, across the reference's line. NaN where nothing was measured. */
    apart(list, view) {
      if (!list.length) return NaN;
      const R = view.right, D = view.down, d = list.map(([x, y, z, u, v, w]) => {
        const sx = R[0] * x + R[1] * y + R[2] * z, sy = D[0] * x + D[1] * y + D[2] * z, ux = R[0] * u + R[1] * v + R[2] * w, uy = D[0] * u + D[1] * v + D[2] * w, l = Math.hypot(ux, uy);
        return (l > 1e-9 ? Math.abs(sx * uy - sy * ux) / l : Math.hypot(sx, sy)) * view.scale;
      }).sort((p, q) => p - q);
      return d[Math.round(0.9 * (d.length - 1))];
    },
    /** Dots that lie on each other in the small formation figure, set side by side, `gap` px apart: places [[x, y], …] → new ones. Each goes the way it is off the others. */
    beside(q, gap) {
      const p = q.map(v => v.slice());
      for (let k = 0; k < 60; k++) {
        let moved = false;
        for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
          let x = p[j][0] - p[i][0], y = p[j][1] - p[i][1], l = Math.hypot(x, y);
          if (l >= gap - 0.01) continue;
          if (l < 1e-6) { x = Math.cos(2.4 * j); y = Math.sin(2.4 * j); l = 1; p[j] = p[i].slice(); }
          const s = (gap - Math.hypot(p[j][0] - p[i][0], p[j][1] - p[i][1])) / 2 / l;
          p[i] = [p[i][0] - x * s, p[i][1] - y * s]; p[j] = [p[j][0] + x * s, p[j][1] + y * s]; moved = true;
        }
        if (!moved) break;
      }
      return p;
    },
  };

  const api = { MARGIN, boxOf, pen, area, track, wide, put, nearest, fractions, gap, quadLength, MMS };
  if (typeof window !== "undefined") window.ScenePaths = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

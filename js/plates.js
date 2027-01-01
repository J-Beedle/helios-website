/* The tectonic plates on the LEO view's globe (2026-12-31): the boundaries of Bird's model PB2002 (2003) as lines, teeth where one plate goes under another, and the plates' names.
 * js/nature-layer.js loads this file and assets/data/plates.json (tools/plates.py) when they are first drawn, and has the switch and the words.
 *
 *   Plates.of(file) → the plates for a globe: {
 *     paint(ctx, V)          the lines on the ground. V: the view (js/hsoview.js, leoView)
 *     names(V)               the plates with room for their name at this size: [{ code, text, width, size, font, places: [{ id, lat, lon, dx, dy, cost }] }]
 *     near(lat, lon)         the nearest boundary: { km, plates: [name, name], or null where the file's names are not proven }
 *     lines, plates, drawn   for the checks
 *   }
 *   Plates.COLOR
 *
 * The teeth stand on the plate that stays above. They are so far apart, in degrees along the line, that they have GAP px or more between them; that distance doubles and halves as the globe is zoomed,
 * so they stay where they are while it turns. A tooth is drawn on the ground and is narrower toward the edge of the globe.
 * The way over the figure is kept until the view changes: at rest, and while the time runs, nothing is worked out again.
 *
 * Where a name can stand: at the places that the file has for its plate. From close by these are often off the figure, so the points of a grid on the ground are looked at too, about 150 px from each other:
 * the boundary nearest to a point says how much room it has there, and by its side which plate that is. A point is worked out once, and only while the globe rests.
 */
(function (root) {
  "use strict";
  const DEG = Math.PI / 180, TAU = 2 * Math.PI, COLOR = "#e9b9a6", DARK = "rgba(8,6,8,0.5)", GAP = 17, LONGEST = 2.05, CLOSE = 14;   // (CLOSE: from so many px to a degree on the grid is looked at)
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, angle = (a, b) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b)) / DEG;
  const vec = (lat, lon) => { const c = Math.cos(lat * DEG); return [c * Math.cos(lon * DEG), c * Math.sin(lon * DEG), Math.sin(lat * DEG)]; };
  const bad = (what) => Object.assign(new Error(what), { why: "bad" }), num = Number.isFinite;

  /** The file as lines and names. What is not as it should be throws: half a map would be a wrong one. */
  function read(j) {
    if (!j || !Array.isArray(j.lines) || !Array.isArray(j.plates) || !j.lines.length) throw bad("no tectonic plates");
    const plates = j.plates.map(([code, name, places]) => {
      if (typeof code !== "string" || typeof name !== "string" || !places.length || !places.every(p => p.length === 3 && p.every(num) && Math.abs(p[1]) <= 90)) throw bad("a plate that cannot be read");
      return { code, name, places: places.map(([lon, lat, room]) => ({ lat, lon, room, v: vec(lat, lon) })) };
    }), named = Object.fromEntries(plates.map(p => [p.code, p.name]));
    const lines = j.lines.map(([a, b, side, steps]) => {
      if (!named[a] || !named[b] || !["", "L", "R", "?"].includes(side) || steps.length < 4 || steps.length % 2 || !steps.every(num)) throw bad("a boundary that cannot be read");
      const n = steps.length / 2, v = new Float32Array(3 * n), far = new Float32Array(n), at = []; let x = 0, y = 0, was = null, mid = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        x += steps[2 * i]; y += steps[2 * i + 1]; if (Math.abs(y) > 9000) throw bad("a boundary that leaves the globe");
        const p = vec(y / 100, x / 100); v.set(p, 3 * i); at.push([x / 100, y / 100]); mid = mid.map((m, k) => m + p[k]);
        if (was) { const d = angle(was, p); if (d > LONGEST) throw bad("a boundary with a gap"); far[i] = far[i - 1] + d; }
        was = p;
      }
      mid = unit(mid);
      return { a, b, proven: side !== "?", side: side === "L" ? 1 : side === "R" ? -1 : 0, n, v, far, at, mid, reach: Math.max(...at.map((_, i) => angle(mid, v.subarray(3 * i, 3 * i + 3)))) * DEG };
    });
    return { plates, named, lines };
  }

  function of(file) {
    const { plates, named, lines } = read(file), teeth = new Map();
    let kept = null;

    /** The teeth at a distance of `apart` degrees from each other: nine numbers each, its middle on the line, the direction along it, and the one toward the plate above. */
    function teethOf(apart) {
      if (teeth.has(apart)) return teeth.get(apart);
      const all = lines.map((l) => {
        if (!l.side) return null;
        const whole = l.far[l.n - 1], k = Math.max(1, Math.round(whole / apart)), out = new Float32Array(9 * k); let i = 1;
        for (let t = 0; t < k; t++) {
          const s = (t + 0.5) * whole / k; while (i < l.n - 1 && l.far[i] < s) i++;
          const a = l.v.subarray(3 * i - 3, 3 * i), b = l.v.subarray(3 * i, 3 * i + 3), f = (s - l.far[i - 1]) / (l.far[i] - l.far[i - 1] || 1), p = unit([0, 1, 2].map(q => a[q] + (b[q] - a[q]) * f));
          // (along the line as it runs over the width of a tooth, not by the one short piece under it)
          const w = Math.min(apart * 0.22, whole / 2), back = along(l, Math.max(0, s - w)), on = along(l, Math.min(whole, s + w)), way = unit(on.map((v, q) => v - back[q])), left = unit(cross(p, way));
          out.set(p, 9 * t); out.set(unit(cross(left, p)), 9 * t + 3); out.set(left.map(v => v * l.side), 9 * t + 6);
        }
        return out;
      });
      if (teeth.size > 12) teeth.clear();
      teeth.set(apart, all);
      return all;
    }
    /** The place `s` degrees along a line. */
    function along(l, s) {
      let lo = 0, hi = l.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (l.far[m] <= s) lo = m; else hi = m; }
      const f = (s - l.far[lo]) / (l.far[hi] - l.far[lo] || 1); return unit([0, 1, 2].map(q => l.v[3 * lo + q] + (l.v[3 * hi + q] - l.v[3 * lo + q]) * f));
    }
    /** How far apart the teeth are at this size of the globe [degrees]. */
    const apartAt = (r, big) => 0.125 * 2 ** Math.max(0, Math.ceil(Math.log2(GAP * big / (r * DEG) / 0.125)));

    /** The way of the lines over the figure, cut at the edge of the globe and a little outside the figure. */
    function build(V, big) {
      const P = { plain: new Path2D(), zone: new Path2D(), teeth: new Path2D(), lines: 0, pieces: 0, n: 0 }, { e, r, W, H } = V, [a0, a1, a2] = V.right, [b0, b1, b2] = V.down, [c0, c1, c2] = V.toward, M = 24;
      const apart = apartAt(r, big), T = teethOf(apart), half = 3.5 * big / r, high = 6 * big / r;
      const project = (v) => [e[0] + r * dot(v, V.right), e[1] + r * dot(v, V.down)];
      for (let k = 0; k < lines.length; k++) {
        const l = lines[k], front = Math.acos(Math.max(-1, Math.min(1, dot(l.mid, V.toward)))); if (front - l.reach > Math.PI / 2) continue;   // all of it on the far side
        const q = project(l.mid), R = r * 2 * Math.sin(Math.min(l.reach, Math.PI) / 2) + M; if (q[0] + R < 0 || q[0] - R > W || q[1] + R < 0 || q[1] - R > H) continue;   // or off the figure
        const path = l.side ? P.zone : P.plain, v = l.v; let px = 0, py = 0, pd = -1, pen = false, any = false;
        for (let i = 0; i < l.n; i++) {
          const x = v[3 * i], y = v[3 * i + 1], z = v[3 * i + 2], d = x * c0 + y * c1 + z * c2, sx = e[0] + r * (x * a0 + y * a1 + z * a2), sy = e[1] + r * (x * b0 + y * b1 + z * b2);
          if (i && (d > 0 || pd > 0) && !(Math.max(px, sx) < -M || Math.min(px, sx) > W + M || Math.max(py, sy) < -M || Math.min(py, sy) > H + M)) {
            const t = pd / (pd - d);                        // (where it goes over the edge of the globe)
            if (!pen) { if (pd > 0) path.moveTo(px, py); else path.moveTo(px + (sx - px) * t, py + (sy - py) * t); }
            if (d > 0) path.lineTo(sx, sy); else path.lineTo(px + (sx - px) * t, py + (sy - py) * t);
            pen = d > 0; any = true; P.pieces++;
          } else pen = false;
          px = sx; py = sy; pd = d;
        }
        if (any) P.lines++;
        const t = T[k]; if (!t) continue;
        for (let i = 0; i < t.length; i += 9) {
          if (t[i] * c0 + t[i + 1] * c1 + t[i + 2] * c2 < 0.06) continue;
          const at = (s, u) => [e[0] + r * ((t[i] + s * t[i + 3] + u * t[i + 6]) * a0 + (t[i + 1] + s * t[i + 4] + u * t[i + 7]) * a1 + (t[i + 2] + s * t[i + 5] + u * t[i + 8]) * a2), e[1] + r * ((t[i] + s * t[i + 3] + u * t[i + 6]) * b0 + (t[i + 1] + s * t[i + 4] + u * t[i + 7]) * b1 + (t[i + 2] + s * t[i + 5] + u * t[i + 8]) * b2)];
          const p = at(-half, 0); if (p[0] < -M || p[0] > W + M || p[1] < -M || p[1] > H + M) continue;
          P.teeth.moveTo(...p); P.teeth.lineTo(...at(half, 0)); P.teeth.lineTo(...at(0, high)); P.teeth.closePath(); P.n++;
        }
      }
      return P;
    }
    function paint(ctx, V) {
      const big = V.W > 1650 ? 1.25 : 1, key = [V.e[0].toFixed(2), V.e[1].toFixed(2), V.r.toFixed(2), V.W, V.H, ...[...V.toward, ...V.right].map(v => v.toFixed(5))].join("|");
      if (!kept || kept.key !== key) kept = { key, ...build(V, big) };
      ctx.save(); ctx.lineJoin = "bevel"; ctx.lineCap = "butt"; ctx.setLineDash([]);
      ctx.strokeStyle = DARK; ctx.lineWidth = 3.2 * big; ctx.stroke(kept.plain); ctx.lineWidth = 3.6 * big; ctx.stroke(kept.zone); ctx.lineWidth = 2 * big; ctx.stroke(kept.teeth);
      ctx.strokeStyle = ctx.fillStyle = COLOR; ctx.globalAlpha *= 0.8; ctx.lineWidth = 1.15 * big; ctx.stroke(kept.plain); ctx.lineWidth = 1.5 * big; ctx.stroke(kept.zone); ctx.fill(kept.teeth);
      ctx.restore();
    }

    // ── the names ──
    let ruler = null; const widths = new Map();
    function width(text, font) {
      const key = `${font}|${text}`; let w = widths.get(key);
      if (w === undefined) { ruler = ruler || root.document.createElement("canvas").getContext("2d"); ruler.font = font; widths.set(key, w = ruler.measureText(text).width); }
      return w;
    }
    /** A name needs a plate with room for it at its place, so the large plates have theirs from far away and the small ones from close by. */
    function names(V) {
      const size = V.W > 1650 ? 13 : 11, font = `italic 500 ${size}px ${FONT}`, out = [];
      for (const p of plates) {
        const text = `${p.name} plate`, wide = width(text, font), places = [];
        p.places.forEach((s, i) => {
          const d = dot(s.v, V.toward), room = s.room * DEG * V.r; if (d < 0.3 || room < wide * 0.56 + 4) return;
          const x = V.e[0] + V.r * dot(s.v, V.right), y = V.e[1] + V.r * dot(s.v, V.down); if (x < 4 || x > V.W - 4 || y < 4 || y > V.H - 4) return;
          for (const [k, dy] of room > wide * 0.56 + 22 ? [[0, 0], [1, -17], [2, 17]] : [[0, 0]]) places.push({ id: `${i}.${k}`, lat: s.lat, lon: s.lon, dx: 0, dy, cost: 1.3 * (1 - d) + 0.04 * i + 0.05 * k });
        });
        out.push({ code: p.code, text, width: wide, size, font, places, room: p.places[0].room });
      }
      if (V.r * DEG > CLOSE) {
        const by = Object.fromEntries(out.map(p => [p.code, p]));
        for (const g of grid(V)) {
          const p = by[g.code], room = g.room * DEG * V.r; if (!p || room < p.width * 0.56 + 4) continue;
          p.places.push({ id: g.id, lat: g.lat, lon: g.lon, dx: 0, dy: 0, cost: 0.4 + Math.hypot(g.x - V.W / 2, g.y - V.H * 0.42) / V.H + Math.max(0, 60 - room) / 200 });
        }
      }
      return out.filter(p => p.places.length).sort((a, b) => b.room - a.room);
    }
    const points = new Map();
    /** The points of the grid in front: [{ id, lat, lon, x, y, code, room [degrees] }]. Those not looked at yet wait until the globe rests. */
    function grid(V) {
      const step = 0.25 * 2 ** Math.max(0, Math.ceil(Math.log2(110 / (V.r * DEG) / 0.25))), reach = Math.asin(Math.min(1, Math.hypot(V.W, V.H) / 2 / V.r)) / DEG + step, out = [];
      for (let row = Math.ceil((V.lat - reach) / step); row <= (V.lat + reach) / step; row++) {
        const lat = (row + 0.5) * step; if (Math.abs(lat) > 88) continue;
        const n = Math.max(1, Math.round(360 * Math.cos(lat * DEG) / step)), wide = Math.min(180, reach / Math.max(0.02, Math.cos(lat * DEG))), from = Math.ceil((V.lon - wide) / 360 * n), to = Math.min(from + n - 1, Math.floor((V.lon + wide) / 360 * n));
        for (let col = from; col <= to; col++) {
          const lon = ((col / n * 360 + 540) % 360 + 360) % 360 - 180, [x, y, d] = V.at(lat, lon); if (d < 0.3 || x < 30 || x > V.W - 30 || y < 10 || y > V.H - 10) continue;
          const id = `${step} ${row} ${((col % n) + n) % n}`; let g = points.get(id);
          if (!g) { if (V.moving) continue; if (points.size > 4000) points.clear(); const q = nearest(vec(lat, lon)); points.set(id, g = { code: q.beside, room: q.d }); }
          if (g.code) out.push({ id, lat, lon, x, y, ...g });
        }
      }
      return out;
    }

    /** The boundary nearest to a point: { d: how far [degrees], l: the line, beside: the plate on whose side of it the point lies; null where the nearest is the line's end, which has no sides }. */
    function nearest(p) {
      const order = lines.map(l => [Math.acos(Math.max(-1, Math.min(1, dot(p, l.mid)))) - l.reach, l]).sort((a, b) => a[0] - b[0]); let d = Infinity, L = null, beside = null, corner = 0;
      for (const [least, l] of order) {
        if (least > d) break;                               // (no line further on can be nearer)
        const v = l.v;
        for (let i = 3; i < v.length; i += 3) {
          const ax = v[i - 3], ay = v[i - 2], az = v[i - 1], bx = v[i], by = v[i + 1], bz = v[i + 2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const s = Math.hypot(nx, ny, nz) || 1; nx /= s; ny /= s; nz /= s;
          const within = (ny * az - nz * ay) * p[0] + (nz * ax - nx * az) * p[1] + (nx * ay - ny * ax) * p[2] >= 0 && (by * nz - bz * ny) * p[0] + (bz * nx - bx * nz) * p[1] + (bx * ny - by * nx) * p[2] >= 0, side = nx * p[0] + ny * p[1] + nz * p[2];
          const da = (p[0] - ax) ** 2 + (p[1] - ay) ** 2 + (p[2] - az) ** 2, db = (p[0] - bx) ** 2 + (p[1] - by) ** 2 + (p[2] - bz) ** 2;
          const q = within ? Math.abs(Math.asin(Math.max(-1, Math.min(1, side)))) : 2 * Math.asin(Math.min(1, Math.sqrt(Math.min(da, db)) / 2));
          if (q < d) { d = q; L = l; corner = within ? -1 : i / 3 - (da < db ? 1 : 0); beside = within && l.proven ? (side > 0 ? l.a : l.b) : null; }
        }
      }
      if (corner > 0 && corner < L.n - 1 && L.proven) {     // (at a corner: the side by both pieces that meet there)
        const at = (k) => L.v.subarray(3 * k, 3 * k + 3), n = unit(cross(at(corner - 1), at(corner))), m = unit(cross(at(corner), at(corner + 1)));
        beside = dot(n, p) + dot(m, p) > 0 ? L.a : L.b;
      }
      return { d: d / DEG, l: L, beside };
    }
    /** The same for a place, in kilometers over the ground. */
    function near(lat, lon) { const { d, l } = nearest(vec(lat, lon)); return { km: d * DEG * 6371.2, plates: l.proven ? [named[l.a], named[l.b]] : null }; }
    return { paint, names, near, nearest: (lat, lon) => nearest(vec(lat, lon)), lines, plates, teethOf, apartAt, get drawn() { return kept && { lines: kept.lines, pieces: kept.pieces, teeth: kept.n }; } };
  }

  root.Plates = { of, COLOR };
  if (typeof module !== "undefined" && module.exports) module.exports = root.Plates;
})(typeof window !== "undefined" ? window : globalThis);

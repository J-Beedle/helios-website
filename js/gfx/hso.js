/* What the home page's two views of the fleet share (js/gfx/pullback.js and js/gfx/fleet.js): Helios's own look for its
 * HSO views, seen from the north with the Sun to the left (js/hsoview.js, after HeroOrbitCanvas.swift): the colors of
 * the missions, the gold magnetopause and the dashed bow shock of the equatorial plane, dashed orbits, names in mono.
 * And the orbits themselves: Kepler's, from elements (assets/data/home-orbits.json). */
(function () {
  "use strict";
  const HX = window.HX, { TAU, clamp, smooth, M } = HX;
  const rgb = (h) => [h >> 16, h >> 8 & 255, h & 255], css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const COLOR = Object.fromEntries(Object.entries({ MMS: 0xF0F3FA, "THEMIS A": 0xFF74C4, "THEMIS D": 0xC59CFF, "THEMIS E": 0x6FE0FF, Moon: 0xB8B8B8, "ARTEMIS P1": 0xC59CFF, "ARTEMIS P2": 0xC59CFF,
    l1: 0xFFC44D, "GOES-18": 0x34D27B, "GOES-19": 0x34D27B, Arase: 0xFF9E3D, Cluster: 0x7FE3A1, "TRACERS 1": 0x4FD8E8, "TRACERS 2": 0x4FD8E8, SDO: 0xFFE27A, RBSP: 0xFF7FA8, Geotail: 0x9FB3C8,
    Mercury: 0x9AA6B8, Venus: 0xE8C97A, Earth: 0x6FB4FF, Mars: 0xE07A55, "Parker SP": 0xFFB066, "Solar Orbiter": 0xB07CFF, "STEREO-A": 0xE5533A,
    themis: 0x6CF0A8, rego: 0xFF6E6E, trexRGB: 0x7CC8FF, smile: 0xC8A2FF, pause: 0xFFC44D, shock: 0x6E9CC0, shockName: 0x34D27B, sheath: 0x5B8CFF }).map(([k, v]) => [k, rgb(v)]));
  const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace';

  const MU_E = 398600.4418 / 6371.2 ** 3 * 86400 ** 2, MU_M = 4902.8 / 6371.2 ** 3 * 86400 ** 2, MU_S = 0.01720209895 ** 2;   // R_E³/d², R_E³/d², AU³/d²
  /** A Kepler orbit from its elements [a, e, i, node, peri, M0]: at(d) the place d days after the epoch, loop(n) its shape. */
  function orbit(el, mu) {
    const [a, e, i, O, w, M0] = el, n = Math.sqrt(mu / (a * a * a)), b = a * Math.sqrt(Math.max(0, 1 - e * e)), cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(w), sw = Math.sin(w);
    const P = [cO * cw - sO * ci * sw, sO * cw + cO * ci * sw, si * sw], Q = [-cO * sw - sO * ci * cw, -sO * sw + cO * ci * cw, si * cw];
    const place = (E) => { const x = a * (Math.cos(E) - e), y = b * Math.sin(E); return [P[0] * x + Q[0] * y, P[1] * x + Q[1] * y, P[2] * x + Q[2] * y]; };
    const anomaly = (d) => { let m = (M0 + n * d) % TAU, E = m + e * Math.sin(m); for (let k = 0; k < 7; k++) E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E)); return E; };
    return { period: TAU / n, place, anomaly, at: (d) => place(anomaly(d)) };
  }
  /** The Sun's geocentric ecliptic longitude [rad] on the equinox of J2000, `day` days after 2000-01-01 12:00 (the
   *  Astronomical Almanac's low-precision formula), and the frames that hang on it. */
  const sunLon = (day) => { const g = (357.528 + 0.9856003 * day) * Math.PI / 180; return (280.460 + 0.9856474 * day + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g) - 1.397 * day / 36525) * Math.PI / 180; };
  /** Earth-fixed to GSE, row by row. */
  function geoToGSE(day) {
    const l = sunLon(day) + 1.397 * day / 36525 * Math.PI / 180, eps = 23.439 * Math.PI / 180, th = (280.46061837 + 360.98564736629 * day) % 360 * Math.PI / 180;
    const cl = Math.cos(l), sl = Math.sin(l), ce = Math.cos(eps), se = Math.sin(eps), ct = Math.cos(th), st = Math.sin(th);
    return [cl * ct + sl * ce * st, -cl * st + sl * ce * ct, sl * se, -sl * ct + cl * ce * st, sl * st + cl * ce * ct, cl * se, -se * st, -se * ct, ce];
  }
  /** Ecliptic (J2000) to GSE for the Sun at longitude l: the Sun on +x. */
  const eclToGSE = (l) => { const c = Math.cos(l), s = Math.sin(l); return (v) => [c * v[0] + s * v[1], -s * v[0] + c * v[1], v[2]]; };

  /** The two boundaries in the equatorial plane, [x, y] in Earth radii: Lin et al. (2010) and Jelínek et al. (2012). */
  function boundaries(sw, tail = 150) {
    const dusk = M.linMeridian(sw, 1, tail, 0), dawn = M.linMeridian(sw, -1, tail, Math.PI), B = M.jelinek(sw.pd, sw.mach || 8), one = [];
    for (let k = 0; k <= 260; k++) { const x = B.R - (B.R + tail) * Math.pow(k / 260, 2.2), rho = M.bsRho(x, B); one.push([x, rho ?? 0]); }
    return { mp: dawn.slice().reverse().concat(dusk.slice(1)), bs: one.map(([x, y]) => [x, -y]).reverse().concat(one.slice(1)), B, nose: dusk[0][0] };
  }

  const trace = (ctx, pts) => { ctx.beginPath(); for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); };
  /** The magnetosphere's two fills and its outlines through screen points, as Helios has them; `glow` is how much of the
   *  magnetopause's soft edge is drawn, less where the whole of it is small. */
  function fillBoundaries(ctx, mp, bs, a) {
    trace(ctx, bs); ctx.closePath(); ctx.fillStyle = `rgba(28,50,70,${0.42 * a})`; ctx.fill();
    trace(ctx, mp); ctx.closePath(); ctx.fillStyle = `rgba(8,15,34,${0.88 * a})`; ctx.fill();
  }
  function strokeBoundaries(ctx, mp, bs, a, glow = 1) {
    ctx.setLineDash([5, 4]); ctx.lineWidth = 1.1; ctx.strokeStyle = css(COLOR.shock, 0.85 * a);
    for (const r of runs(ctx, bs)) { ctx.lineDashOffset = r.from % 9; ctx.stroke(r.path); }
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
    trace(ctx, mp); ctx.lineJoin = "round";
    if (glow > 0.02) {
      ctx.lineWidth = 7; ctx.strokeStyle = css(COLOR.pause, 0.09 * a * glow); ctx.stroke();
      ctx.lineWidth = 3.6; ctx.strokeStyle = css(COLOR.pause, 0.14 * a * glow); ctx.stroke();
    }
    ctx.lineWidth = 0.9 + 0.7 * glow; ctx.strokeStyle = css([255, 208, 108], 0.92 * a); ctx.stroke();
  }
  /** The lines step back behind the words: a soft patch over each line of words, made when the page is laid out (at half
   *  size, it has no edge to be sharp), taken out of what is drawn so far. */
  function hushMap(words, W, H, soft = 11) {
    const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = Math.ceil(W / 2); c.height = Math.ceil(H / 2);
    g.shadowColor = "#000"; g.shadowBlur = soft; g.shadowOffsetX = 4 * c.width;
    for (const r of words) if (r[3] > 0 && r[1] < H) g.fillRect(r[0] / 2 - 4 - 4 * c.width, r[1] / 2 - 1, (r[2] - r[0]) / 2 + 8, (r[3] - r[1]) / 2 + 2);
    return c;
  }
  function hush(ctx, map, W, H, a = 0.74) {
    if (!map || !map.width || !map.height) return;
    ctx.save(); ctx.globalCompositeOperation = "destination-out"; ctx.globalAlpha = a; ctx.drawImage(map, 0, 0, W, H); ctx.restore();
  }
  /** A name along a curve at its point i, on the side `off` pixels away. */
  function along(ctx, str, pts, i, off, o) {
    const p = pts[clamp(i - 3, 0, pts.length - 1)], q = pts[clamp(i + 3, 0, pts.length - 1)];
    let t = Math.atan2(q[1] - p[1], q[0] - p[0]); if (Math.cos(t) < 0) t += Math.PI;
    ctx.save(); ctx.translate(pts[i][0], pts[i][1]); ctx.rotate(t);
    ctx.font = `500 ${o.size || 10.5}px ${MONO}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = css(o.color, o.alpha); ctx.fillText(str, 0, off); ctx.restore();
  }
  /** Points along a line on the picture, close enough together that no name can stand across it unseen (marks of Names.draw). */
  function dots(pts, W, H, step = 7) {
    const out = [];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step);
      if (Math.max(p[0], q[0]) < 0 || Math.min(p[0], q[0]) > W || Math.max(p[1], q[1]) < 0 || Math.min(p[1], q[1]) > H) continue;
      for (let j = 0; j < n; j++) { const x = p[0] + (q[0] - p[0]) * j / n, y = p[1] + (q[1] - p[1]) * j / n; if (x > 0 && x < W && y > 0 && y < H) out.push([x, y, 1]); }
    }
    return out;
  }
  /** A box of a width and height about a point of the picture. */
  const boxAt = (p, w, h = 16) => [p[0] - w / 2, p[1] - h / 2, p[0] + w / 2, p[1] + h / 2];

  /** An orbit's dashed line through screen points; `gone(i)` leaves out the pieces behind the Earth. The dashes keep
   *  their places on the orbit while the view changes scale (`k`, pixels to a unit of length): as they grow past twice
   *  their length each one parts into two. */
  function drawOrbit(ctx, pts, color, a, k = 0, gone = null) {
    if (a < 0.01) return;
    ctx.lineWidth = 0.95;
    const l = k ? Math.log2(k) : 0, f = l - Math.floor(l), u = 2.6 * Math.pow(2, f), part = smooth(0.45, 1, f);
    for (const r of runs(ctx, pts, gone)) {
      if (part < 0.99) { ctx.setLineDash([u, u]); ctx.lineDashOffset = r.from % (2 * u); ctx.strokeStyle = css(color, a * (1 - part)); ctx.stroke(r.path); }
      if (part > 0.01) { ctx.setLineDash([u / 2, u / 2]); ctx.lineDashOffset = r.from % u; ctx.strokeStyle = css(color, a * part); ctx.stroke(r.path); }
    }
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
  }
  /** The stretches of a line that cross the picture, each with the length of line before it, so that its dashes fall
   *  where the whole line's would: the dashes far outside cost as much as those in sight. */
  function runs(ctx, pts, gone = null) {
    const m = ctx.getTransform().a, W = ctx.canvas.width / m + 20, H = ctx.canvas.height / m + 20, out = [];
    let run = null, len = 0;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], step = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if ((p[0] < -20 && q[0] < -20) || (p[1] < -20 && q[1] < -20) || (p[0] > W && q[0] > W) || (p[1] > H && q[1] > H) || (gone && (gone(i) || gone(i - 1)))) run = null;
      else { if (!run) { run = { path: new Path2D(), from: len }; run.path.moveTo(p[0], p[1]); out.push(run); } run.path.lineTo(q[0], q[1]); }
      len += step;
    }
    return out;
  }
  /** The last stretch of a craft's path, brightening toward it. */
  function drawTrail(ctx, pts, color, a, w = 1.5) {
    ctx.lineCap = "round";
    for (let i = 1; i < pts.length; i++) { ctx.strokeStyle = css(color, 0.75 * a * Math.pow(i / (pts.length - 1), 1.6)); ctx.lineWidth = w * (0.55 + 0.45 * i / pts.length); ctx.beginPath(); ctx.moveTo(pts[i - 1][0], pts[i - 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke(); }
    ctx.lineCap = "butt";
  }
  function drawCraft(ctx, p, color, a, r = 2.5) {
    if (a < 0.01) return;
    ctx.fillStyle = css(color, 0.16 * a); ctx.beginPath(); ctx.arc(p[0], p[1], r * 2.5, 0, TAU); ctx.fill();
    ctx.fillStyle = "rgba(4,7,16," + 0.8 * a + ")"; ctx.beginPath(); ctx.arc(p[0], p[1], r + 1, 0, TAU); ctx.fill();
    ctx.fillStyle = css(color, a); ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, TAU); ctx.fill();
  }

  /** The names of a figure. Each one's strength follows what is asked of it over a third of a second, so a name that
   *  meets the page's words or another name fades and does not blink. One that has come to lie over another name or
   *  craft is off at once, and the last of a fade is too weak to read: no ghost of a name stands over another. ask() them in order of importance, then draw().
   *  o.slots: where a name may stand about its mark, right, left, above and below it, or "R", farther out to the right.
   *  look: { font(size, weight), put(ctx, str, x, y, color, a) }, for a figure with other lettering than this one's. */
  function Names(size = 11.5, look = null) {
    const kept = new Map(); let asked = [];
    const over = (b, r, g) => b[0] < r[2] + g && b[2] > r[0] - g && b[1] < r[3] + g && b[3] > r[1] - g;
    return {
      size,
      ask(str, x, y, color, a, o = {}) { asked.push({ str, x, y, color, a, o }); },
      draw(ctx, dt, words, bounds, now = false, marks = [], still = []) {   // marks: [x, y, radius] of what no name may lie on, its own mark aside; still: boxes of names and bodies already in the picture
        const taken = [], seen = new Set();
        for (const n of asked) {
          const sz = n.o.size || size; ctx.font = look ? look.font(sz, n.o.weight || 500) : `${n.o.weight || 500} ${sz}px ${MONO}`;
          const key = n.o.key || n.str, w = ctx.measureText(n.str).width, h = sz * 0.66;
          let best = null;
          const slots = n.o.slots || ["r", "l", "a", "b"], k = kept.get(key) || { a: 0, slot: null }, shown = k.slot && k.a > 0.04, order = shown ? [k.slot, ...slots.filter(s => s !== k.slot)] : slots, gap = n.o.gap ?? 9;
          for (const s of order) {
            const x = s === "R" ? n.x + 4 * gap : s[0] === "r" ? n.x + gap * (s[1] ? 0.7 : 1) : s[0] === "l" ? n.x - gap * (s[1] ? 0.7 : 1) - w : n.x - w / 2, y = s === "a" ? n.y - gap - 3 : s === "b" ? n.y + gap + 4 : s[1] === "a" ? n.y - gap : s[1] === "b" ? n.y + gap + 1 : n.y, b = [x - 2, y - h, x + w + 2, y + h];
            const inside = b[0] > bounds[0] && b[2] < bounds[2] && b[1] > bounds[1] && b[3] < bounds[3], keep = shown && s === k.slot, g = keep ? 3 : 9;   // one that is not there yet wants more room than one that is
            const hit = (l, g) => l.some(r => over(b, r, g));
            const on = marks.some(m => Math.hypot(m[0] - n.x, m[1] - n.y) > (n.o.own ?? 0.5) && m[0] > b[0] - m[2] && m[0] < b[2] + m[2] && m[1] > b[1] - m[2] && m[1] < b[3] + m[2]);
            // a name comes in only where no other name is still on its way out
            const free = keep || ![...kept].some(([other, q]) => other !== key && q.a > 0.05 && q.box && over(b, q.box, 4));
            if (inside && free && !on && !hit(words, 10) && !hit(taken, g) && !hit(still, g)) { best = { s, x, y, b }; break; }
          }
          // a name changes sides only while it cannot be seen
          const go = best && (k.slot === best.s || k.a < 0.04 || k.slot === null), want = go ? n.a : 0;
          if (go) { k.slot = best.s; k.dx = best.x - n.x; k.dy = best.y - n.y; if (n.a > 0.05) taken.push(best.b); }
          const lies = !want && k.a > 0 && k.dx !== undefined, b0 = lies && [n.x + k.dx - 2, n.y + k.dy - h, n.x + k.dx + w + 2, n.y + k.dy + h];
          const ghost = lies && (taken.some(r => over(b0, r, 0)) || still.some(r => over(b0, r, 0)) || marks.some(m => Math.hypot(m[0] - n.x, m[1] - n.y) > (n.o.own ?? 0.5) && m[0] > b0[0] - m[2] && m[0] < b0[2] + m[2] && m[1] > b0[1] - m[2] && m[1] < b0[3] + m[2]));
          k.a = now || ghost ? want : k.a + clamp(want - k.a, -dt * 6, dt * 3);
          kept.set(key, k); seen.add(key);
          if (k.a > 0.01 && k.dx !== undefined) {
            const x = n.x + k.dx, y = n.y + k.dy, a = k.a * k.a * (3 - 2 * k.a); k.box = [x - 2, y - h, x + w + 2, y + h];
            if (look) { look.put(ctx, n.str, x, y, n.color, a, sz); continue; }
            ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
            ctx.strokeStyle = `rgba(5,8,18,${0.6 * a})`; ctx.lineWidth = 3.4; ctx.strokeText(n.str, x, y);
            ctx.fillStyle = css(n.color, a); ctx.fillText(n.str, x, y);
          } else k.box = null;
        }
        for (const [key, k] of kept) if (!seen.has(key)) { k.a = 0; k.box = null; }
        asked = [];
      },
    };
  }

  /** The radiation belts' cut through the equator, from the meridian map the Models page draws: AE-8 depends on L and
   *  on the field alone, so its middle row turned about the axis is the whole plane. The colors are the app's for electrons
   *  (BeltColors.ramp in Helios). */
  async function belts() {
    const im = await HX.picture("assets/img/belts-electron-max.png");
    const c = document.createElement("canvas"), n = im.width; c.width = c.height = n;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0);
    const row = g.getImageData(0, im.height / 2 | 0, n, 1).data, d = g.createImageData(n, n);
    const stops = [[0, 0x0B3D2E], [0.3, 0x12784A], [0.55, 0x2FBF5F], [0.8, 0x9BE15D], [1, 0xF2FFD0]].map(([u, h]) => [u, rgb(h)]);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const rho = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2); if (rho >= 1) continue;
      const f = n / 2 + rho * n / 2, i = Math.min(n - 2, f | 0), v = Math.pow((row[4 * i] * (1 - f + i) + row[4 * i + 4] * (f - i)) / 255, 1.35), q = 4 * (y * n + x);
      let j = 0; while (j < 3 && v > stops[j + 1][0]) j++;
      const [u0, c0] = stops[j], [u1, c1] = stops[j + 1], u = (v - u0) / (u1 - u0);
      for (let k = 0; k < 3; k++) d.data[q + k] = c0[k] + (c1[k] - c0[k]) * u;
      d.data[q + 3] = v > 0 ? 255 * smooth(0.0, 0.9, v) * smooth(1, 0.82, rho) : 0;
    }
    g.clearRect(0, 0, n, n); g.putImageData(d, 0, 0);
    if (window.createImageBitmap) { try { return await createImageBitmap(c); } catch (e) { /* the canvas itself then */ } }
    return c;                                                  // ±8 Earth radii across
  }

  // ───────────────────────── small vector work ─────────────────────────
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (v) => { const n = Math.hypot(...v) || 1; return v.map(q => q / n); };
  const mul = (G, v) => [G[0] * v[0] + G[1] * v[1] + G[2] * v[2], G[3] * v[0] + G[4] * v[1] + G[5] * v[2], G[6] * v[0] + G[7] * v[1] + G[8] * v[2]];
  /** IGRF-14's dipole at the end of 2026, Earth-fixed: its northern pole at 80.9° N, 72.8° W. */
  const POLE = [Math.cos(80.85 * Math.PI / 180) * Math.cos(-72.8 * Math.PI / 180), Math.cos(80.85 * Math.PI / 180) * Math.sin(-72.8 * Math.PI / 180), Math.sin(80.85 * Math.PI / 180)];
  /** An orbit with its shape sampled, for drawing. */
  const path = (o, n = 180) => ({ at: o.at, period: o.period, loop: Array.from({ length: n + 1 }, (_, i) => o.place(TAU * i / n)) });
  const stars = (data) => Array.from({ length: data.stars.length / 4 }, (_, i) => data.stars.slice(4 * i, 4 * i + 4));

  /** Helios's stars, seen through a 55° lens, so they turn with the camera and stay when it backs away. V is the view's
   *  right, down and toward; ecl turns the ecliptic into its frame; hide is the Earth's disc. */
  function sky(ctx, list, V, ecl, cx, cy, W, H, hide) {
    const f = H / 2 / Math.tan(27.5 * Math.PI / 180);
    for (const s of list) {
      const g = ecl(s), z = -dot(g, V[2]); if (z < 0.2) continue;
      const x = cx + dot(g, V[0]) / z * f, y = cy + dot(g, V[1]) / z * f; if (x < 0 || y < 0 || x > W || y > H || Math.hypot(x - hide[0], y - hide[1]) < hide[2]) continue;
      const b = Math.pow(10, -0.16 * (s[3] + 0.5)), q = clamp(1.75 * b + 0.55, 0.7, 1.9); ctx.fillStyle = `rgba(226,234,255,${clamp(1.1 * b, 0.16, 0.85)})`; ctx.fillRect(x - q / 2, y - q / 2, q, q);
    }
  }
  /** The boundaries' names, along them, where they are clear of the page's words (L: W, H, words) and of `more` boxes.
   *  dim(name, boxes) may weaken one. Returns the boxes the names fill, a few along each. */
  function curveNames(ctx, mp, bs, a, at, k, L, more = [], dim = null) {
    const filled = []; if (a < 0.02) return filled;
    const list = L.words.concat(more), clear = (p) => p[0] > 40 && p[0] < L.W - 40 && p[1] > 90 && p[1] < (L.bottom ?? L.H) - 40 && HX.magView.clear(boxAt(p, 90, 60), list, 12);
    const best = (pts, from, to) => { let b = -1, d = 1e9; const aim = (from + to) / 2; for (let i = 4; i < pts.length - 4; i++) { const th = Math.atan2(pts[i][1] - at[1], at[0] - pts[i][0]) * 180 / Math.PI; if (th > from && th < to && Math.abs(th - aim) < d && clear(pts[i])) { d = Math.abs(th - aim); b = i; } } return b; };
    const write = (str, pts, i, off, color) => {
      const p = pts[clamp(i - 3, 0, pts.length - 1)], q = pts[clamp(i + 3, 0, pts.length - 1)]; let t = Math.atan2(q[1] - p[1], q[0] - p[0]); if (Math.cos(t) < 0) t += Math.PI;
      const half = 3.15 * str.length, boxes = [-1, -0.5, 0, 0.5, 1].map(u => boxAt([pts[i][0] - off * Math.sin(t) + u * half * Math.cos(t), pts[i][1] + off * Math.cos(t) + u * half * Math.sin(t)], 20, 20)), al = a * (dim ? dim(str, boxes) : 1);
      if (al > 0.02) { along(ctx, str, pts, i, off, { color, alpha: al }); filled.push(...boxes); }
    };
    const one = (pts, from, to, str, off, color) => { const i = best(pts, from, to); if (i > 0) write(str, pts, i, off, color); };
    one(bs, -75, -28, "bow shock", -11, COLOR.shockName); one(mp, -80, -20, "magnetopause", 13, COLOR.pause);
    // the magnetosheath's name lies midway between the two boundaries
    const i = best(mp, 12, 60); if (i < 0) return filled;
    let w = 1e9; for (const q of bs) w = Math.min(w, Math.hypot(q[0] - mp[i][0], q[1] - mp[i][1]));
    if (w > 17) write("magnetosheath", mp, i, w / 2, COLOR.sheath);
    return filled;
  }
  /** The belts' disc: u and w are its two directions on the screen, k pixels to an Earth radius. */
  function drawBelts(ctx, map, u, w, x, y, k, a) {
    const s = 16 * k / map.width; ctx.save(); ctx.transform(u[0] * s, u[1] * s, w[0] * s, w[1] * s, x, y);
    ctx.globalAlpha = a; ctx.globalCompositeOperation = "lighter"; ctx.drawImage(map, -map.width / 2, -map.width / 2); ctx.restore();
  }
  /** Clears what lies over the Earth, which is on the GPU's canvas below. */
  function earthWindow(ctx, x, y, k) {
    if (k < 1.2) return;
    const g = ctx.createRadialGradient(x, y, k * 1.01, x, y, k * 1.5); g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.35, "rgba(0,0,0,0.5)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save(); ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, k * 1.5, 0, TAU); ctx.fill(); ctx.restore();
  }

  HX.hso = { dots, dot, cross, unit, mul, POLE, path, stars, sky, curveNames, drawBelts, earthWindow, COLOR, css, MONO, MU_E, MU_M, MU_S, orbit, sunLon, geoToGSE, eclToGSE, boundaries, fillBoundaries, strokeBoundaries, hushMap, hush, along, boxAt, drawOrbit, drawTrail, drawCraft, Names, belts, trace };
})();

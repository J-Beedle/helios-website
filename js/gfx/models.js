/* The models page's figures, second generation. The models are the same ones (Shue et al. 1998, Jelínek et al. 2012,
 * IGRF + T89 as traced by Helios, AE-8/AP-8 as computed by Helios, Starkov's oval); what is new is what moves.
 *
 * - Boundaries: the solar wind flows through the figure and answers the sliders: straight to the shock, the
 *   Rankine–Hugoniot jump there, round the magnetopause (js/gfx/meridian.js), with its field draped over the nose
 *   and pointing the way the Bz slider says.
 * - Field lines: choosing a Kp moves each line to its new shape, beside the dipole line from the same footpoint.
 * - Radiation belts: the orbits that cross them, to scale, and trapped particles bouncing between their mirror
 *   points on dipole field lines (slowed down: a 1 MeV electron at L = 4 bounces about three times a second).
 * - The oval: Starkov's boundaries on the turning Earth, seen from above the geomagnetic pole, with places that
 *   light up while they are under it.
 */
(function () {
  "use strict";
  const HX = window.HX, { TAU, DEG, clamp, lerp, smooth, rgba, PAL, M, rng, curve } = HX;
  const $ = (s) => document.querySelector(s);
  const T = (...a) => window.FK.text(...a);
  const path = (ctx, pts, P) => { ctx.beginPath(); pts.forEach((q, i) => { const s = P(q[0], q[1]); i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); }); };
  const lazy = (sel, fn) => { const el = $(sel); if (!el) return; const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); fn(el); } }, { rootMargin: "60% 0px" }); io.observe(el); };

  // ───────────────── boundaries: Shue et al. (1998) and Jelínek et al. (2012), with the flow ─────────────────
  function boundaries(canvas) {
    const pd = $("#in-pd"), bz = $("#in-bz"), GEO = 6.62, gc = [127, 212, 173];
    const shuePts = (r0, al, n = 400) => { const out = []; for (let k = 0; k <= n; k++) { const th = 2.98 * k / n, r = M.shueR(th, r0, al); out.push([r * Math.cos(th), r * Math.sin(th)]); } return out; };
    const bsPts = (B) => { const out = []; for (let i = 0; i <= 500; i++) { const th = Math.PI * 0.985 * i / 500, r = M.bsRadius(th, B); out.push([r * Math.cos(th), r * Math.sin(th)]); if (r * Math.cos(th) < -220) break; } return out; };
    const both = (pts) => pts.slice().reverse().map(q => [q[0], -q[1]]).concat(pts);
    const ref = M.shue(2, 0), refMP = both(shuePts(ref.r0, ref.alpha)), refBS = both(bsPts(M.jelinek(2)));
    let flow = null, flowKey = "", pending = 0, st;
    /** The flow for the sliders' solar wind: rebuilt a moment after they stop moving. */
    function build(p, b, zTop, xLeft, xRight) {
      const mp = M.shue(p, b), grid = { x0: Math.max(-70, Math.floor(xRight) - 2), x1: Math.min(Math.ceil(xLeft) + 1, 26), zmax: Math.min(40, Math.ceil(zTop) + 1), h: 0.32 };
      const E = HX.Meridian({ mp: shuePts(mp.r0, mp.alpha), bs: M.jelinek(p), grid, closed: true, q0: 0.22, rIn: 0.5, rCut: 0.5, thetaD: 13, thetaN: 19, dPsi: 0.02, dx: 9 });
      const r = rng(0xB0B0), n = 220, streaks = [];
      for (let s = 0; s < 200; s++) {
        const rho0 = 0.15 + (zTop + 2) * r(), sg = r() < 0.5 ? -1 : 1, pth = E.streamline(rho0, xLeft + 2, xRight - 2);
        const tA = pth[0][2], tB = pth[pth.length - 1][2], pts = new Float32Array(n * 2), wt = new Float32Array(n);
        let j = 0;
        for (let i = 0; i < n; i++) {
          const tt = tA + (tB - tA) * i / (n - 1);
          while (j < pth.length - 2 && pth[j + 1][2] < tt) j++;
          const f = clamp((tt - pth[j][2]) / Math.max(pth[j + 1][2] - pth[j][2], 1e-9), 0, 1);
          pts[2 * i] = pth[j][0] + (pth[j + 1][0] - pth[j][0]) * f; pts[2 * i + 1] = sg * (pth[j][1] + (pth[j + 1][1] - pth[j][1]) * f);
          wt[i] = Math.min(1, (rho0 + 0.6) / (Math.abs(pts[2 * i + 1]) + 0.6));
        }
        streaks.push({ pts, wt, span: tB - tA, phase: r(), alpha: 0.25 + 0.55 * r(), trail: 0.3 + 0.2 * r(), n });
      }
      return { E, streaks, grid };
    }
    st = HX.stage(canvas, { stillAt: 6.2, draw(ctx, w, h, t) {
      const p = Math.pow(10, +pd.value), b = +bz.value;
      $("#out-pd").textContent = p.toFixed(p < 1 ? 2 : 1) + " nPa";
      $("#out-bz").textContent = (b > 0 ? "+" : b < 0 ? "−" : "") + Math.abs(b).toFixed(1) + " nT";
      const wide = w > 900, k = wide ? Math.min(h / 36, w / 64) : Math.min(h / 70, w / 40);
      const cx = w * (wide ? 0.64 : 0.62), cy = h * (wide ? 0.5 : 0.17), P = (x, z) => [cx - x * k, cy - z * k];
      const zTop = Math.max(cy, h - cy) / k, xLeft = cx / k, xRight = -(w - cx) / k;
      ctx.clearRect(0, 0, w, h);
      window.FK.stars(ctx, w, h, 200, 7);
      const sun = ctx.createRadialGradient(-w * 0.1, cy, 0, -w * 0.1, cy, w * 0.5);
      sun.addColorStop(0, "rgba(255,190,110,0.16)"); sun.addColorStop(1, "rgba(255,190,110,0)");
      ctx.fillStyle = sun; ctx.fillRect(0, 0, w, h);
      const mp = M.shue(p, b), B = M.jelinek(p), mpAll = both(shuePts(mp.r0, mp.alpha)), bsAll = both(bsPts(B));
      const key = [p.toFixed(3), b.toFixed(1), Math.round(zTop), Math.round(xLeft)].join();
      if (key !== flowKey) { flowKey = key; clearTimeout(pending); pending = setTimeout(() => { flow = build(p, b, zTop, xLeft, xRight); flow.key = key; st.redraw(); }, flow ? 90 : 10); }
      ctx.setLineDash([3, 5]); ctx.lineWidth = 1; ctx.strokeStyle = "rgba(255,255,255,0.2)";
      path(ctx, refMP, P); ctx.stroke(); path(ctx, refBS, P); ctx.stroke(); ctx.setLineDash([]);
      path(ctx, bsAll, P); ctx.fillStyle = rgba(PAL.shock, 0.07); ctx.fill();
      path(ctx, mpAll, P);
      const fill = ctx.createRadialGradient(cx, cy, 0, cx, cy, k * 30);
      fill.addColorStop(0, "rgba(27,49,99,0.92)"); fill.addColorStop(1, "rgba(11,21,48,0.88)");
      ctx.fillStyle = fill; ctx.fill();
      if (flow) {
        const live = flow.key === key ? 1 : 0.35, V = 5;         // while the sliders move, the last flow is shown faintly
        // the wind's field, draped: where the parcels that left together are now
        const dx = 9, E = flow.E, c = ((t * V) % dx + dx) % dx;
        ctx.save(); ctx.lineJoin = "round";
        const draw = (pts) => { const n = pts.length >> 1, f = new Float32Array(pts.length); for (let q = 0; q < n; q++) { f[2 * q] = cx - pts[2 * q] * k; f[2 * q + 1] = cy - pts[2 * q + 1] * k; } curve(ctx, f, true); };
        const arc = (x, z) => { const thk = Math.atan2(Math.abs(z), x), sg = z < 0 ? -1 : 1, out = []; for (let q = 1; q <= 24; q++) { const th = thk * (1 - q / 24), rr = E.rMP(th); out.push(rr * Math.cos(th), sg * rr * Math.sin(th)); } return out; };
        const strength = clamp(0.35 + Math.abs(b) / 6, 0.35, 1), heads = [];
        ctx.beginPath();
        for (const l of E.isochrones(c - E.tauX, dx, -E.tauX, 60 - flow.grid.x0 + 40 * dx - E.tauX)) {
          const q = l.pts, m = q.length;
          let pts = q;
          if (l.b === "M") pts = Array.from(pts).concat(arc(q[m - 2], q[m - 1]));
          if (l.a === "M") { const a = arc(q[0], q[1]), r2 = []; for (let i = a.length - 2; i >= 0; i -= 2) r2.push(a[i], a[i + 1]); pts = r2.concat(Array.from(pts)); }
          draw(pts);
        }
        for (let n = -8; n <= 8; n++) {                           // upstream of the grid the lines are straight
          const x = 60 - (c + n * dx);
          if (x > flow.grid.x1 && x < xLeft + 1) { const q = P(x, 0); ctx.moveTo(q[0], 0); ctx.lineTo(q[0], h); }
          if (x > B.R + 1.5 && x < xLeft + 1) heads.push(x);
        }
        ctx.lineWidth = 1.1; ctx.strokeStyle = rgba(PAL.imf, 0.78 * live * strength); ctx.stroke();
        if (Math.abs(b) > 0.25) for (const x of heads) for (const z of [zTop * 0.6, -zTop * 0.62]) HX.arrow(ctx, P(x, z), 0, b < 0 ? 1 : -1, 4.2, rgba(PAL.imf, 0.9 * live));
        ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
        for (const sk of flow.streaks) {
          const tt = (t * V + sk.phase * sk.span) % sk.span, n = sk.n, kf = tt / sk.span * (n - 1), len = Math.max(2, sk.trail * V / sk.span * (n - 1));
          if (kf < 0.5) continue;
          HX.trace(ctx, sk.pts, n, kf - len, kf, cx, cy, -k, -k);
          ctx.lineWidth = 1; ctx.strokeStyle = `rgba(255,240,205,${sk.alpha * sk.wt[Math.round(kf)] * 0.7 * live})`; ctx.stroke();
        }
        ctx.restore();
      }
      ctx.lineWidth = 1.6; ctx.strokeStyle = rgba(PAL.mp, 0.9); path(ctx, mpAll, P); ctx.stroke();
      ctx.setLineDash([6, 4]); ctx.lineWidth = 1.2; ctx.strokeStyle = rgba(PAL.shock, 0.75); path(ctx, bsAll, P); ctx.stroke(); ctx.setLineDash([]);
      // the dipole's inner field lines, for scale
      ctx.lineWidth = 1; ctx.strokeStyle = rgba(PAL.closed, 0.3);
      for (const Ls of [2, 4]) for (const sd of [1, -1]) { ctx.beginPath(); const lf = Math.acos(Math.sqrt(1 / Ls)); for (let i = 0; i <= 60; i++) { const la = -lf + 2 * lf * i / 60, r = Ls * Math.cos(la) ** 2, q = P(sd * r * Math.cos(la), r * Math.sin(la)); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); } ctx.stroke(); }
      window.FK.earth(ctx, cx, cy, Math.max(3, k));
      // geosynchronous orbit, 6.6 Rₑ: a strong enough push brings the magnetopause inside it
      const out = mp.r0 < GEO, col = out ? [255, 176, 96] : gc;
      ctx.setLineDash([4, 4]); ctx.lineWidth = 1.2; ctx.strokeStyle = rgba(col, 0.85);
      ctx.beginPath(); ctx.arc(cx, cy, GEO * k, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      const gl = out ? "Geosynchronous orbit: its day side is outside the magnetopause" : "Geosynchronous orbit 6.6 R_E";
      if (wide) { const g = P(-GEO * Math.SQRT1_2, GEO * Math.SQRT1_2); T(ctx, gl, g[0] + 6, g[1] - 8, { size: 12, color: rgba(col, 0.95) }); }
      else { const g = P(0, GEO); T(ctx, out ? "Geosynchronous: outside by day" : "Geosynchronous 6.6 R_E", g[0], g[1] - 9, { size: 11, align: "center", color: rgba(col, 0.95) }); }
      const m0 = P(mp.r0, 0), b0 = P(B.R, 0);
      ctx.fillStyle = rgba(PAL.accent); [m0, b0].forEach(s => { ctx.beginPath(); ctx.arc(s[0], s[1], 3, 0, TAU); ctx.fill(); });
      if (wide) {
        T(ctx, `Magnetopause ${mp.r0.toFixed(1)} R_E`, m0[0] + 12, m0[1] - 16, { size: 13 });
        T(ctx, `Bow shock ${B.R.toFixed(1)} R_E`, b0[0] - 12, b0[1] + 18, { size: 13, align: "right", color: PAL.muted });
        const tm = 1.2, rm = (M.shueR(tm, mp.r0, mp.alpha) + M.bsRadius(tm, B)) / 2, sh = P(rm * Math.cos(tm), -rm * Math.sin(tm));
        T(ctx, "Magnetosheath", sh[0], sh[1], { size: 11.5, align: "center", color: rgba(PAL.shock, 0.8) });
        window.FK.scaleBar(ctx, w - 190, h - 88, k, 10, "10 R_E");
      } else T(ctx, `Magnetopause ${mp.r0.toFixed(1)} R_E · bow shock ${B.R.toFixed(1)} R_E`, 20, cy + GEO * k + 30, { size: 12 });
      T(ctx, "← Sun", 22, h - 26, { size: 12, color: PAL.sun });
    } });
    [pd, bz].forEach(i => i.addEventListener("input", st.redraw));
  }

  // ───────────────── field lines: IGRF + T89 at each Kp, moving from one to the next ─────────────────
  /** A traced line as n points evenly along its length, from its northern foot (x, z pairs). The foot is the end
   *  with the higher z for a closed line and the end nearer the Earth for an open one, whose other end is 60 Rₑ down
   *  the tail. Until 2026-12-18 the higher end was taken for both. An open line's far end is higher than its foot in
   *  every set but one: Kp 5+'s 73° line ends at z = 0.61 Rₑ. So that one line ran tail-first where the others ran
   *  foot-first, and on every move to or from Kp 5+ it turned end over end through the Earth. */
  function evenLine(pts, open, n) {
    const a = pts[0], b = pts[pts.length - 1];
    const footLast = open ? Math.hypot(b[0], b[1]) < Math.hypot(a[0], a[1]) : b[1] > a[1];
    const p = footLast ? pts.slice().reverse() : pts, d = [0];
    for (let i = 1; i < p.length; i++) d.push(d[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    const out = new Float32Array(2 * n); let j = 0;
    for (let i = 0; i < n; i++) { const s = d[d.length - 1] * i / (n - 1); while (j < d.length - 2 && d[j + 1] < s) j++; const f = (s - d[j]) / Math.max(d[j + 1] - d[j], 1e-9); out[2 * i] = p[j][0] + (p[j + 1][0] - p[j][0]) * f; out[2 * i + 1] = p[j][1] + (p[j + 1][1] - p[j][1]) * f; }
    return out;
  }

  /** The lines on show and how each gets to the Kp chosen. `sets[key]`: that Kp's lines { id, lat, noon, open, drop,
   *  e (evenLine) }. A line of the same kind at both ends of a move glides from the shape it has now; one that
   *  changes kind (closed ↔ open, or left out) fades out as a ghost where it is while the new one fades in. A move
   *  starts from what is drawn at that moment, so a second choice made before the first has finished does not snap
   *  (until 2026-12-18 each move started from the last Kp's finished picture). */
  function lineMover(sets, first, n) {
    const ids = []; for (const key of Object.keys(sets)) for (const l of sets[key]) if (!ids.includes(l.id)) ids.push(l.id);
    const of = (key, id) => { const l = sets[key].find(q => q.id === id); return l && !l.drop ? l : null; };
    const lines = ids.map(id => { const l = of(first, id); return { id, tgt: l, from: l ? Float32Array.from(l.e) : new Float32Array(2 * n), a0: l ? 1 : 0, cur: l ? Float32Array.from(l.e) : new Float32Array(2 * n), a: l ? 1 : 0, ghosts: [] }; });
    /** What is drawn at u (0 at the start of the move, 1 at its end): each line's `cur` and `a`, each ghost's `a`. */
    function at(u) {
      for (const s of lines) {
        for (const g of s.ghosts) g.a = g.a0 * (1 - u);
        if (!s.tgt) { s.a = 0; continue; }
        const e = s.tgt.e, f = s.from, c = s.cur;
        for (let q = 0; q < 2 * n; q++) c[q] = f[q] + (e[q] - f[q]) * u;
        s.a = s.a0 + (1 - s.a0) * u;
      }
      return lines;
    }
    /** Starts the move to `key` from what `at(u)` draws now. */
    function to(key, u) {
      at(u);
      for (const s of lines) {
        const next = of(key, s.id), ghosts = s.ghosts.filter(g => g.a > 0.01).map(g => ({ e: g.e, open: g.open, noon: g.noon, lat: g.lat, a0: g.a, a: g.a }));
        if (s.tgt && s.a > 0.01 && next && next.open === s.tgt.open) { s.from.set(s.cur); s.a0 = s.a; }           // it glides on
        else {
          if (s.tgt && s.a > 0.01) ghosts.push({ e: Float32Array.from(s.cur), open: s.tgt.open, noon: s.tgt.noon, lat: s.tgt.lat, a0: s.a, a: s.a });
          if (next) s.from.set(next.e);
          s.a0 = 0; s.a = 0;
        }
        s.tgt = next; s.ghosts = ghosts;
      }
    }
    return { lines, at, to };
  }

  /** The gold marks for the closed night-side lines drawn ({ x: the farthest point down the tail, lat, a: opacity }):
   *  the farthest line carries the mark; while it fades in or out, the next one shows through by what is left. */
  function farMarks(cands) {
    const out = []; let left = 1;
    for (const m of cands.slice().sort((p, q) => p.x - q.x)) {
      const a = left * m.a;
      if (a > 0.02) out.push({ x: m.x, lat: m.lat, a });
      left *= 1 - m.a;
      if (left < 0.02) break;
    }
    return out;
  }

  async function fieldLines(canvas) {
    const data = await fetch("assets/data/t89-kp.json").then(r => r.json()), N = 90, KEYS = ["kp0", "kp1", "kp2", "kp3", "kp4", "kp5"];
    const sets = {};
    for (const key of KEYS) {
      // (At Kp 5+ T89's 76° noon line comes back inside the 73° one: outside its range there, and left out.)
      let reach = 0;
      sets[key] = data.lines[key].map(l => ({ id: (l.noon ? "d" : "n") + l.lat, lat: l.lat, noon: l.noon, open: l.open, e: evenLine(l.p, l.open, N), drop: false }));
      for (const l of sets[key].filter(q => q.noon && !q.open).sort((a, b) => a.lat - b.lat)) { let x = -1e9; for (let i = 0; i < N; i++) x = Math.max(x, l.e[2 * i]); if (x < reach) l.drop = true; else reach = x; }
    }
    let kp = "kp2", t0 = -9, intro = true, st;
    const mover = lineMover(sets, kp, N), scr = new Float32Array(2 * N), DUR = 700, marks = [];
    const ease = (now) => { const u0 = clamp((now - t0) / DUR, 0, 1); return u0 * u0 * (3 - 2 * u0); };
    const dipLines = new Map();
    const dip = (lat, noon) => { const key = lat + (noon ? "d" : "n"); if (dipLines.has(key)) return dipLines.get(key); const L = 1 / Math.cos(lat * DEG) ** 2, out = [], sd = noon ? 1 : -1; for (let i = 0; i <= 80; i++) { const la = lat * DEG * (1 - 2 * i / 80), r = L * Math.cos(la) ** 2; if (r > 60) continue; out.push([sd * r * Math.cos(la), r * Math.sin(la)]); } dipLines.set(key, out); return out; };
    const reach = (e) => { let x = 0; for (let q = 0; q < N; q++) x = Math.min(x, e[2 * q]); return x; };
    const go = (k) => { if (k === kp) return; const now = performance.now(); mover.to(k, ease(now)); kp = k; t0 = now; document.querySelectorAll("#seg-kp button").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.kp === k))); st.redraw(); };
    st = HX.stage(canvas, { animate: false, draw(ctx, w, h) {
      const k = Math.min(w / 58, h / 30), cx = w * 0.27, cy = h * 0.5, P = (x, z) => [cx - x * k, cy - z * k];
      ctx.clearRect(0, 0, w, h);
      window.FK.stars(ctx, w, h, 120, 3);
      const now = performance.now(), u = ease(now), lines = mover.at(u);
      // the dipole's line from each footpoint, for comparison
      ctx.setLineDash([2, 4]); ctx.lineWidth = 1; ctx.strokeStyle = "rgba(255,255,255,0.16)";
      for (const l of sets[kp]) { if (l.lat > 76) continue; const d = dip(l.lat, l.noon); if (d.length > 2) { path(ctx, d, P); ctx.stroke(); } }
      ctx.setLineDash([]);
      ctx.lineJoin = "round"; ctx.lineWidth = 1.25;
      const one = (e, alpha, open) => {
        if (alpha <= 0.01) return;
        ctx.strokeStyle = rgba(open ? PAL.open : PAL.closed, (open ? 0.72 : 0.88) * alpha);
        for (const flip of open ? [1, -1] : [1]) { for (let q = 0; q < N; q++) { scr[2 * q] = cx - e[2 * q] * k; scr[2 * q + 1] = cy - flip * e[2 * q + 1] * k; } ctx.beginPath(); curve(ctx, scr, true); ctx.stroke(); }
      };
      marks.length = 0;
      for (const s of lines) {
        for (const g of s.ghosts) { one(g.e, g.a, g.open); if (!g.open && !g.noon && g.a > 0.01) marks.push({ x: reach(g.e), lat: g.lat, a: g.a }); }
        if (!s.tgt) continue;
        one(s.cur, s.a, s.tgt.open);
        if (!s.tgt.open && !s.tgt.noon && s.a > 0.01) marks.push({ x: reach(s.cur), lat: s.tgt.lat, a: s.a });
      }
      window.FK.earth(ctx, cx, cy, Math.max(3, k));
      for (const m of farMarks(marks)) {                         // how far the last closed line on the night side reaches
        const q = P(m.x, 0);
        ctx.fillStyle = rgba(PAL.accent, m.a); ctx.beginPath(); ctx.arc(q[0], q[1], 3, 0, TAU); ctx.fill();
        // two marks' labels can fall on the same spot (both held inside the frame): only the stronger one is written,
        // and it is gone by the time they are equal
        const la = clamp(2 * m.a - 1, 0, 1);
        if (la > 0.02) T(ctx, `${m.lat}° reaches ${(-m.x).toFixed(1)} R_E`, Math.min(q[0], w - 150), q[1] + 16, { size: 11.5, mono: true, color: rgba(PAL.accent, 0.95 * la), align: "center" });
      }
      T(ctx, "← Sun", 16, 22, { size: 12, color: PAL.sun });
      window.FK.scaleBar(ctx, w - 30 - 10 * k, h - 28, k, 10, "10 R_E");
      if (now - t0 < DUR) requestAnimationFrame(st.redraw);
    } });
    document.querySelectorAll("#seg-kp button").forEach(b => b.addEventListener("click", () => { intro = false; go(b.dataset.kp); }));
    // once, on arrival: quiet to disturbed and back to Kp 2
    if (!st.reduce) [["kp0", 500], ["kp5", 1500], ["kp2", 3300]].forEach(([k, ms]) => setTimeout(() => { if (intro) go(k); }, ms));
  }

  // ───────────────── radiation belts: AE-8 / AP-8, the orbits through them and the particles in them ─────────────────
  async function belts(canvas) {
    const scale = await fetch("assets/data/belts.json").then(r => r.json()), imgs = {}, raw = {};
    const stops = [[0, [12, 8, 40]], [0.35, [104, 34, 136]], [0.6, [208, 72, 92]], [0.82, [246, 158, 60]], [1, [252, 238, 190]]], lut = [];
    for (let i = 0; i < 256; i++) { const u = i / 255; let j = 0; while (j < stops.length - 2 && u > stops[j + 1][0]) j++; const [u0, c0] = stops[j], [u1, c1] = stops[j + 1], f = (u - u0) / (u1 - u0); lut.push(c0.map((c, n) => Math.round(c + (c1[n] - c) * f))); }
    await Promise.all(Object.entries(scale).map(([key, s]) => new Promise(ok => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
        const x = c.getContext("2d"); x.drawImage(im, 0, 0);
        const d = x.getImageData(0, 0, c.width, c.height);
        raw[key] = { w: c.width, h: c.height, v: Uint8Array.from({ length: c.width * c.height }, (_, i) => d.data[4 * i]) };
        for (let i = 0; i < d.data.length; i += 4) { const v = d.data[i]; if (v === 0) { d.data[i + 3] = 0; continue; } const c3 = lut[v]; d.data[i] = c3[0]; d.data[i + 1] = c3[1]; d.data[i + 2] = c3[2]; d.data[i + 3] = Math.min(255, 50 + v * 1.4); }
        x.putImageData(d, 0, 0); imgs[key] = c; ok();
      };
      im.src = s.img;
    })));
    let species = "electron", solar = "max", parts = null, partsKey = "";
    /** Trapped particles for this map: more of them where the flux is higher, each with its own mirror latitude. */
    function seed(key, s) {
      const R = raw[key], r = rng(0xBE17 + key.length * 77 + (key.includes("min") ? 5 : 0)), out = [], row = Math.floor(R.h / 2);
      const fluxAt = (L) => { const x = Math.round((0.5 + L / (2 * s.halfWidth)) * (R.w - 1)); return x >= 0 && x < R.w ? R.v[row * R.w + x] / 255 : 0; };
      let guard = 0;
      while (out.length < 46 && guard++ < 6000) {
        const L = 1.15 + 6.6 * r(), f = fluxAt(L);
        if (r() > f * f) continue;
        const lamMax = Math.acos(Math.sqrt(1 / L)) - 0.06, lm = Math.min(lamMax, (8 + 34 * r()) * DEG);   // the mirror latitude, above the atmosphere
        out.push({ L, lm, side: r() < 0.5 ? 1 : -1, ph: r() * TAU, w: (species === "electron" ? 1.9 : 0.8) * 4 / L });
      }
      return out;
    }
    HX.stage(canvas, { stillAt: 3.1, draw(ctx, w, h, t) {
      const key = `${species}-${solar}`, s = scale[key];
      const k = Math.min((w - 70) / (2 * s.halfWidth + 0.4), (h - 56) / (2 * s.halfHeight + 0.6)), cx = (w - 40) / 2, cy = h / 2 + 2;
      ctx.clearRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(imgs[key], cx - s.halfWidth * k, cy - s.halfHeight * k, 2 * s.halfWidth * k, 2 * s.halfHeight * k);
      ctx.lineWidth = 1; ctx.strokeStyle = "rgba(255,255,255,0.2)";
      for (const L of [2, 4, 6]) for (const side of [1, -1]) {
        ctx.beginPath(); const lf = Math.acos(1 / Math.sqrt(L));
        for (let i = 0; i <= 120; i++) { const lat = -lf + 2 * lf * i / 120, r = L * Math.cos(lat) ** 2, X = cx + side * r * Math.cos(lat) * k, Y = cy - r * Math.sin(lat) * k; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
        ctx.stroke();
      }
      for (const L of [2, 4, 6]) T(ctx, `L = ${L}`, cx - L * k - 4, cy + 12, { size: 10.5, mono: true, color: PAL.faint, align: "right" });
      // trapped particles, each bouncing along its field line between its mirror points
      if (partsKey !== key) { parts = seed(key, s); partsKey = key; }
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      const pc = species === "electron" ? [210, 225, 255] : [255, 214, 170];
      for (const p of parts) {
        for (let q = 0; q < 6; q++) {
          const la = p.lm * Math.sin(p.ph + p.w * (t - q * 0.035)), r = p.L * Math.cos(la) ** 2;
          ctx.fillStyle = rgba(pc, 0.9 * (1 - q / 6) ** 1.5); ctx.beginPath(); ctx.arc(cx + p.side * r * Math.cos(la) * k, cy - r * Math.sin(la) * k, q ? 1 : 1.5, 0, TAU); ctx.fill();
        }
      }
      ctx.restore();
      window.FK.earth(ctx, cx, cy, k);
      // the orbits that cross the belts, to scale, on the day side's equator
      const orbits = [[1.066, "ISS", 22], [4.16, "GPS", 34], [6.62, "Geosynchronous", 22]];
      for (const [r, name, drop] of orbits) {
        const X = cx + r * k;
        ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X, cy); ctx.lineTo(X, cy + drop - 7); ctx.stroke();
        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(X, cy, 2.4, 0, TAU); ctx.fill();
        T(ctx, name, X, cy + drop, { size: 10.5, mono: true, color: "rgba(244,245,247,0.85)", align: name === "ISS" ? "left" : "center" });
      }
      const lab = (txt, L, up) => T(ctx, txt, cx + L * k * 0.83, cy - up, { size: 11, color: "rgba(244,245,247,0.8)", align: "center" });
      if (species === "electron") { lab("inner belt", 1.75, 0.92 * k); lab("outer belt", 5.5, 2.2 * k); T(ctx, "slot", cx + 2.75 * k, cy - 0.5 * k, { size: 10.5, color: "rgba(244,245,247,0.6)", align: "center" }); }
      else lab("the proton belt", 2.2, 1.15 * k);
      // the color bar
      const bx = w - 30, by = 44, bh = h - 88;
      for (let i = 0; i < bh; i++) { const c3 = lut[Math.round(255 * (1 - i / bh))]; ctx.fillStyle = `rgb(${c3[0]},${c3[1]},${c3[2]})`; ctx.fillRect(bx, by + i, 8, 1.2); }
      for (let e = s.lo; e <= s.hi; e++) { const y = by + bh * (1 - (e - s.lo) / (s.hi - s.lo)); T(ctx, `10^${e}`, bx - 6, clamp(y, by + 4, by + bh - 4), { size: 10.5, mono: true, color: PAL.muted, align: "right" }); }
      $("#belts-readout").innerHTML = `<b>${species === "electron" ? "Electrons" : "Protons"} &gt; ${s.energy_MeV} MeV</b> · ${solar === "max" ? "solar maximum" : "solar minimum"} · cm<sup>−2</sup> s<sup>−1</sup>`;
    } });
    document.querySelectorAll("#seg-species button, #seg-solar button").forEach(b => b.addEventListener("click", () => {
      b.parentElement.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
      if (b.dataset.species) species = b.dataset.species; else solar = b.dataset.solar;
    }));
  }

  // ───────────────── the auroral oval on the turning Earth: Starkov (1994), Sigernes et al. (2011) ─────────────────
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit3 = (a) => { const n = Math.hypot(a[0], a[1], a[2]); return [a[0] / n, a[1] / n, a[2] / n]; };
  /** Earth's axis and prime meridian in GSE at time ms (the Sun's longitude, the obliquity, sidereal time). */
  function earthAxes(ms) {
    const d = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5, g = (357.529 + 0.98560028 * d) * DEG, q = 280.459 + 0.98564736 * d;
    const lam = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG, eps = (23.439 - 3.6e-7 * d) * DEG, gmst = ((280.46061837 + 360.98564736629 * d) % 360) * DEG;
    const ecl = ([x, y, z]) => [x, y * Math.cos(eps) + z * Math.sin(eps), -y * Math.sin(eps) + z * Math.cos(eps)], gse = ([x, y, z]) => [x * Math.cos(lam) + y * Math.sin(lam), -x * Math.sin(lam) + y * Math.cos(lam), z];
    return { axis: gse(ecl([0, 0, 1])), prime: gse(ecl([Math.cos(gmst), Math.sin(gmst), 0])) };
  }
  /** The picture axes for the view from above (latDeg, lonDeg), fixed to the Earth, in geographic coordinates
   *  (x through 0° E on the equator, z the north pole): { m (toward the viewer), e1 (the picture's x), e2 (its y,
   *  down) }, with e1 × e2 = −m as on a screen. */
  function poleBasis(latDeg, lonDeg) {
    const la = latDeg * DEG, lo = lonDeg * DEG, m = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    const e1 = unit3(cross3([0, 0, 1], m));
    return { m, e1, e2: cross3(e1, m) };
  }
  /** The oval figure's frame at time ms: from above the geomagnetic pole (basis: poleBasis), the Sun's side up.
   *  → { axis, prime, east (Earth's, in GSE), m, noon, dusk, right (the view's, in GSE; down is −noon), sun (m·x̂),
   *  rot [a, b, c, d] }. The pole stays at the center as the Earth turns, so the Earth-fixed picture (polarEarth)
   *  only turns in its plane: a picture point (x, y) is drawn at (a·x + c·y, b·x + d·y). */
  function ovalFrame(ms, basis) {
    const A = earthAxes(ms), axis = A.axis, prime = A.prime, east = cross3(axis, prime);
    const gse = (g) => [0, 1, 2].map(i => g[0] * prime[i] + g[1] * east[i] + g[2] * axis[i]);
    const m = gse(basis.m), noon = unit3([1 - m[0] * m[0], -m[0] * m[1], -m[0] * m[2]]), dusk = cross3(m, noon), right = cross3(noon, m);
    const e1 = gse(basis.e1), e2 = gse(basis.e2);
    return { axis, prime, east, m, noon, dusk, right, sun: m[0], rot: [dot3(e1, right), -dot3(e1, noon), dot3(e2, right), -dot3(e2, noon)] };
  }
  /** How much of the night covers the screen point (u, v) of the globe (the disc's radius is 1, v runs down, the
   *  Sun's side is up) when the viewer's direction makes `sun` = m·x̂ with the Sun's: 1 − max(night, the day's
   *  share), the day's share as HX.globe draws it. The point's own Sun component is −v·√(1 − sun²) + w·sun. */
  function nightAlpha(u, v, sun, night) {
    const w = Math.sqrt(Math.max(0, 1 - u * u - v * v));
    return 1 - Math.max(night, smooth(-0.1, 0.2, -v * Math.sqrt(1 - sun * sun) + w * sun));
  }
  /** The Earth from above the pole of `basis`, with no day or night, `size` pixels across, into cv: the texture
   *  (equirectangular ImageData) sampled between its pixels, and the limb's shading as HX.globe gives it. */
  function polarEarth(cv, tex, size, basis) {
    if (cv.width !== size) cv.width = cv.height = size;
    const ctx = cv.getContext("2d"), img = ctx.createImageData(size, size), o = img.data, tw = tex.width, th = tex.height, td = tex.data;
    const [m0, m1, m2] = basis.m, [a0, a1, a2] = basis.e1, [b0, b1, b2] = basis.e2;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size * 2 - 1, v = (y + 0.5) / size * 2 - 1, rr = u * u + v * v;
      if (rr > 1) continue;
      const w = Math.sqrt(1 - rr), px = u * a0 + v * b0 + w * m0, py = u * a1 + v * b1 + w * m1, pz = u * a2 + v * b2 + w * m2;
      const fx = (Math.atan2(py, px) + Math.PI) / TAU * tw - 0.5, fy = clamp((Math.PI / 2 - Math.asin(clamp(pz, -1, 1))) / Math.PI * th - 0.5, 0, th - 1);
      const x0 = Math.floor(fx), y0 = Math.min(th - 2, Math.floor(fy)), ux = fx - x0, uy = fy - y0;
      const xa = ((x0 % tw) + tw) % tw, xb = (xa + 1) % tw, k00 = 4 * (y0 * tw + xa), k10 = 4 * (y0 * tw + xb), k01 = k00 + 4 * tw, k11 = k10 + 4 * tw;
      const w00 = (1 - ux) * (1 - uy), w10 = ux * (1 - uy), w01 = (1 - ux) * uy, w11 = ux * uy, light = 0.8 + 0.2 * w, k = 4 * (y * size + x);
      o[k] = (td[k00] * w00 + td[k10] * w10 + td[k01] * w01 + td[k11] * w11) * light + (1 - light) * 5;
      o[k + 1] = (td[k00 + 1] * w00 + td[k10 + 1] * w10 + td[k01 + 1] * w01 + td[k11 + 1] * w11) * light + (1 - light) * 9;
      o[k + 2] = (td[k00 + 2] * w00 + td[k10 + 2] * w10 + td[k01 + 2] * w01 + td[k11 + 2] * w11) * light + (1 - light) * 24;
      o[k + 3] = 255 * smooth(1.0, 0.985, Math.sqrt(rr));
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }

  /* The oval figure. Until 2026-12-18 each five minutes of its day redrew the whole globe pixel by pixel (HX.globe,
   * 900 px across, about seven times a second): the Earth turned in steps and each step held the page up. Now the
   * Earth is drawn once, Earth-fixed, and each frame turns that picture (ovalFrame) and lays the night over it
   * (nightAlpha), with time running continuously. */
  async function oval(canvas) {
    const tex = await window.FK.pixels("assets/img/earth-equirect.jpg"), kpIn = $("#in-kp-oval"), earthCv = document.createElement("canvas"), nightCv = document.createElement("canvas");
    const BASIS = poleBasis(80.8, -72.7);                       // the geomagnetic (dipole) north pole, IGRF-14 at 2025
    const PLACES = [["Fairbanks", 64.84, -147.72], ["Yellowknife", 62.45, -114.37], ["Churchill", 58.77, -94.17], ["Reykjavík", 64.15, -21.94], ["Tromsø", 69.65, 18.96],
                    ["Edinburgh", 55.95, -3.19], ["Oslo", 59.91, 10.75], ["Minneapolis", 44.98, -93.27], ["Seattle", 47.61, -122.33], ["Yakutsk", 62.03, 129.73], ["Norilsk", 69.35, 88.2], ["Moscow", 55.76, 37.62]]
      .map(([name, lat, lon]) => ({ name, g: [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)] }));
    const DAY0 = Date.UTC(2026, 2, 20, 0);                      // an equinox, so the terminator runs through the pole
    const NIGHT = 0.22, NN = 160, EDGE = 97;
    let earthSize = 0, nightSun = 9, nightImg = null, eKey = "", lastKp = "", lastRead = "";
    // Starkov's three boundaries at each quarter hour of MLT, as colatitudes and as points on the canvas: made again
    // only when Kp or the canvas changes
    const col = [new Float32Array(EDGE), new Float32Array(EDGE), new Float32Array(EDGE)], pts = [new Float32Array(2 * EDGE), new Float32Array(2 * EDGE), new Float32Array(2 * EDGE)];
    const trace = (ctx, e, back) => { for (let i = 0; i < EDGE; i++) { const j = back ? EDGE - 1 - i : i; i ? ctx.lineTo(e[2 * j], e[2 * j + 1]) : ctx.moveTo(e[2 * j], e[2 * j + 1]); } };
    const st = HX.stage(canvas, { stillAt: 12, draw(ctx, w, h, t) {
      const kp = +kpIn.value, al = M.starkovAL(kp), kpText = kp.toFixed(1);
      if (kpText !== lastKp) { $("#out-kp-oval").textContent = kpText; lastKp = kpText; }
      const ut = (t * 0.6) % 24, F = ovalFrame(DAY0 + ut * 3.6e6, BASIS);
      const half = Math.min(w, h) / 2 - 6, cx = w / 2, cy = h / 2, R = half / Math.sin(54 * DEG);          // the frame reaches 54° of magnetic colatitude
      ctx.clearRect(0, 0, w, h);
      // the Earth, drawn once for the canvas's size (in steps of 128 px, so dragging the window's edge does not redraw it)
      const size = Math.min(1024, Math.ceil(2 * R * Math.min(st.dpr, 1.5) / 128) * 128);
      if (size !== earthSize) { polarEarth(earthCv, tex, size, BASIS); earthSize = size; }
      // the night: it moves only as the pole nods toward and away from the Sun through the day
      if (Math.abs(F.sun - nightSun) > 0.002) {
        if (!nightImg) { nightCv.width = nightCv.height = NN; nightImg = nightCv.getContext("2d").createImageData(NN, NN); for (let i = 0; i < NN * NN; i++) { nightImg.data[4 * i] = 5; nightImg.data[4 * i + 1] = 9; nightImg.data[4 * i + 2] = 24; } }
        for (let y = 0; y < NN; y++) for (let x = 0; x < NN; x++) nightImg.data[4 * (y * NN + x) + 3] = 255 * nightAlpha((x + 0.5) / NN * 2 - 1, (y + 0.5) / NN * 2 - 1, F.sun, NIGHT);
        nightCv.getContext("2d").putImageData(nightImg, 0, 0); nightSun = F.sun;
      }
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, half, 0, TAU); ctx.clip();
      ctx.save(); ctx.translate(cx, cy); ctx.transform(F.rot[0], F.rot[1], F.rot[2], F.rot[3], 0, 0); ctx.imageSmoothingEnabled = true;
      ctx.drawImage(earthCv, -R, -R, 2 * R, 2 * R); ctx.restore();
      ctx.drawImage(nightCv, cx - R, cy - R, 2 * R, 2 * R);
      ctx.fillStyle = "rgba(3,6,14,0.3)"; ctx.fillRect(0, 0, w, h);
      // magnetic colatitude circles
      ctx.lineWidth = 1;
      for (const c of [10, 20, 30, 40, 50]) { ctx.strokeStyle = "rgba(255,255,255,0.13)"; ctx.beginPath(); ctx.arc(cx, cy, R * Math.sin(c * DEG), 0, TAU); ctx.stroke(); if (c < 50) T(ctx, `${90 - c}°`, cx + 4, cy - R * Math.sin(c * DEG) + 9, { size: 10, mono: true, color: "rgba(255,255,255,0.4)" }); }
      const key = al + "|" + w + "|" + h;
      if (key !== eKey) {
        for (let mm = 0; mm < 3; mm++) for (let i = 0; i < EDGE; i++) { const c = M.starkov(mm, i / 4, al), a = (i / 4 - 12) / 24 * TAU, r = R * Math.sin(c * DEG); col[mm][i] = c; pts[mm][2 * i] = cx - r * Math.sin(a); pts[mm][2 * i + 1] = cy - r * Math.cos(a); }
        eKey = key;
      }
      const [pole, eq, dif] = pts;
      const band = (outer, inner, fill) => { ctx.beginPath(); trace(ctx, outer, false); ctx.closePath(); trace(ctx, inner, true); ctx.closePath(); ctx.fillStyle = fill; ctx.fill("evenodd"); };
      ctx.globalCompositeOperation = "lighter";
      band(dif, eq, "rgba(70,200,130,0.16)");
      band(eq, pole, "rgba(80,255,150,0.34)");
      // the oval's shimmer: brightest toward midnight
      for (let i = 0; i < 96; i += 1) {
        const mlt = i / 4, night = 0.5 + 0.5 * Math.cos(mlt * Math.PI / 12), a = st.reduce ? 0.5 : 0.5 + 0.5 * Math.sin(mlt * 2.3 + t * 2.1) * Math.sin(t * 0.9 + i * 0.41);
        const c0 = col[0][i], c = c0 + (col[1][i] - c0) * (0.3 + 0.4 * a), ang = (mlt - 12) / 24 * TAU, r = R * Math.sin(c * DEG);
        ctx.fillStyle = rgba(PAL.aurora, 0.11 * (0.25 + 0.75 * night) * a); ctx.beginPath(); ctx.arc(cx - r * Math.sin(ang), cy - r * Math.cos(ang), R * 0.045, 0, TAU); ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
      const ln = (e, color) => { ctx.beginPath(); trace(ctx, e, false); ctx.strokeStyle = color; ctx.lineWidth = 1.2; ctx.stroke(); };
      ln(pole, "rgba(200,255,220,0.8)"); ln(eq, "rgba(150,245,190,0.8)"); ln(dif, "rgba(150,220,185,0.35)");
      // places, lit while they are under the oval
      const { prime, east, axis, right, noon, dusk, m } = F;
      for (const { name, g } of PLACES) {
        const p0 = g[0] * prime[0] + g[1] * east[0] + g[2] * axis[0], p1 = g[0] * prime[1] + g[1] * east[1] + g[2] * axis[1], p2 = g[0] * prime[2] + g[1] * east[2] + g[2] * axis[2];
        const zz = p0 * m[0] + p1 * m[1] + p2 * m[2];
        if (zz <= 0.1) continue;
        const pn = p0 * noon[0] + p1 * noon[1] + p2 * noon[2], X = cx + R * (p0 * right[0] + p1 * right[1] + p2 * right[2]), Y = cy - R * pn;
        if (Math.hypot(X - cx, Y - cy) > half - 8) continue;
        const colat = Math.acos(clamp(zz, -1, 1)) / DEG, mlt = ((Math.atan2(p0 * dusk[0] + p1 * dusk[1] + p2 * dusk[2], pn) / TAU * 24 + 12) % 24 + 24) % 24;
        const under = colat >= M.starkov(0, mlt, al) && colat <= M.starkov(1, mlt, al), nearby = !under && colat <= M.starkov(2, mlt, al) && colat > M.starkov(1, mlt, al);
        ctx.fillStyle = under ? "#eafff2" : "rgba(244,245,247,0.75)"; ctx.beginPath(); ctx.arc(X, Y, under ? 3 : 2, 0, TAU); ctx.fill();
        if (under) { ctx.strokeStyle = rgba(PAL.aurora, 0.9); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X, Y, 6, 0, TAU); ctx.stroke(); }
        T(ctx, name, X + 8, Y, { size: 10.5, weight: under ? 600 : 500, color: under ? "#eafff2" : nearby ? "rgba(200,240,215,0.85)" : "rgba(244,245,247,0.6)" });
      }
      ctx.restore();
      ctx.strokeStyle = "rgba(255,255,255,0.18)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, half, 0, TAU); ctx.stroke();
      T(ctx, "12 MLT · the Sun", cx, cy - half + 36, { size: 10.5, mono: true, color: PAL.sun, align: "center" });   // under the read-out
      T(ctx, "00", cx, cy + half - 10, { size: 10.5, mono: true, color: PAL.muted, align: "center" });
      T(ctx, "18", cx - half + 12, cy, { size: 10.5, mono: true, color: PAL.muted, align: "center" });
      T(ctx, "06", cx + half - 12, cy, { size: 10.5, mono: true, color: PAL.muted, align: "center" });
      // the read-out steps in five minutes, and the page is written to only when it changes
      const hh = Math.floor(ut), mm = Math.floor((ut - hh) * 12) * 5;
      const read = `Kp <b>${kpText}</b> → |AL| ≈ <b>${Math.round(clamp(al, 10, 780))} nT</b> · <b>${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} UT</b>`;
      if (read !== lastRead) { $("#oval-readout").innerHTML = read; lastRead = read; }
    } });
    kpIn.addEventListener("input", st.redraw);
  }

  // the parts with no page in them, for tools/models_gfx_check.js (polarEarth needs a canvas: checked in a browser)
  window.HXModels = { evenLine, lineMover, farMarks, earthAxes, poleBasis, ovalFrame, nightAlpha, polarEarth };

  window.FK.fontsReady().then(() => {
    const b = $("#fig-boundaries2"); if (b) boundaries(b);
    lazy("#fig-t89b", (el) => fieldLines(el).catch(console.error));
    lazy("#fig-belts2", (el) => belts(el).catch(console.error));
    lazy("#fig-oval2", (el) => oval(el).catch(console.error));
  });
})();

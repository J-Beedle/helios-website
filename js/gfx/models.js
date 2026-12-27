/* The models page's figures, second generation. The models are the same ones (Shue et al. 1998, Jelínek et al. 2012,
 * IGRF + T89 as traced by Helios, AE-8/AP-8 as computed by Helios, Starkov's oval); what is new is what moves.
 *
 * - Boundaries: the solar wind flows through the figure and answers the sliders: straight to the shock, the
 *   Rankine–Hugoniot jump there, round the magnetopause (windFlow, the flow of js/gfx/meridian.js without its grid,
 *   light enough to be worked out for every frame while a slider moves), with its field draped over the nose and
 *   pointing the way the Bz slider says. Inside, the dipole's field lines, confined in the magnetopause.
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
  const B_ = window.HXB, say = (...a) => B_.say(...a);
  const path = (ctx, pts, P) => { ctx.beginPath(); pts.forEach((q, i) => { const s = P(q[0], q[1]); i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); }); };
  const lazy = (sel, fn) => { const el = $(sel); if (!el) return; const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); fn(el); } }, { rootMargin: "60% 0px" }); io.observe(el); };

  // ───────────────── the solar wind round the magnetosphere, light enough to work out again for every frame ─────────────────
  /** The flow of js/gfx/meridian.js without its grid: straight to the bow shock, the Rankine–Hugoniot jump there,
   *  then round the magnetopause on streamlines that share the mass flux (with its depletion layer), at the same
   *  speeds. It follows the parcels themselves, so a field line is the set of parcels that left together, and no
   *  contour has to be traced. set(mp, B, xEnd) works it out; τ is the solar wind's travel in R_E from x = 60. */
  function windFlow(rhoMax, nRho = 64) {
    const X0 = 60, G = 0.55, Q0 = 0.22, QF = 0.9, NT = 420, END = Math.PI * 0.985, TH = (i) => END * i / NT, MAX = 420;
    const rmp = new Float64Array(NT + 1), rbs = new Float64Array(NT + 1), rho = new Float64Array(NT + 1), vmp = new Float64Array(NT + 1), vbs = new Float64Array(NT + 1);
    const rho0 = Float64Array.from({ length: nRho }, (_, k) => 0.02 + rhoMax * Math.pow((k + 0.5) / nRho, 1.8));
    // one row a streamline (row 0: along the axis to the nose, then the magnetopause itself), its samples x, z, τ
    const X = new Float32Array((nRho + 1) * MAX), Z = new Float32Array((nRho + 1) * MAX), T0 = new Float32Array((nRho + 1) * MAX), len = new Int32Array(nRho + 1);
    const F = { X0, rho0, tauX: 0, version: 0 };
    let xEnd = -30, iEnd = NT;
    const tab = (a, th) => { const f = clamp(th / END * NT, 0, NT - 1e-9), i = f | 0; return a[i] + (f - i) * (a[i + 1] - a[i]); };
    const rAt = (th, m) => { const a = tab(rmp, th), b = tab(rbs, th); return Math.sqrt(a * a + Math.pow(m, G) * (b * b - a * a)); };
    const speed = (th, m) => { const a = tab(vmp, th); return a + (tab(vbs, th) - a) * Math.pow(clamp(m, 0, 1), 0.7); };
    const thetaOfRho = (r) => { let lo = 0, hi = iEnd; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (rho[mid] < r) lo = mid; else hi = mid; } return TH(lo + clamp((r - rho[lo]) / Math.max(rho[hi] - rho[lo], 1e-12), 0, 1)); };
    F.set = (mp, B, end) => {
      xEnd = end; iEnd = NT;
      for (let i = 0; i <= NT; i++) { const th = TH(i); rmp[i] = M.shueR(th, mp.r0, mp.alpha); if (iEnd === NT) { rbs[i] = M.bsRadius(th, B); if (rbs[i] * Math.cos(th) < end - 25 || !isFinite(rbs[i])) iEnd = i; } else rbs[i] = rbs[i - 1] * 1.02; rho[i] = rbs[i] * Math.sin(th); }
      for (let i = 0; i <= NT; i++) {
        const a = Math.max(0, i - 1), b = Math.min(NT, i + 1), tx = rbs[b] * Math.cos(TH(b)) - rbs[a] * Math.cos(TH(a)), tz = rbs[b] * Math.sin(TH(b)) - rbs[a] * Math.sin(TH(a));
        const cn = Math.abs(tz) / Math.max(1e-9, Math.hypot(tx, tz)), jump = M.rh(B.mach * cn);
        vbs[i] = Math.sqrt((1 - cn * cn) + cn * cn / (jump * jump));
        vmp[i] = vbs[i] * (Q0 + (QF - Q0) * (1 - Math.exp(-Math.pow(TH(i), 1.5))));
      }
      // row 0: the axis from the shock in, then along the magnetopause
      let n = 0, t = X0 - rbs[0];
      const put = (row, x, z, tt) => { if (n < MAX) { const q = row * MAX + n++; X[q] = x; Z[q] = z; T0[q] = tt; } };
      put(0, rbs[0], 0, t);
      for (let k = 80; k > 0; k--) { const mb = k / 80, ma = (k - 1) / 80, rb = rAt(0, mb * mb), ra = rAt(0, ma * ma); t += (rb - ra) / speed(0, (ma * ma + mb * mb) / 2); put(0, ra, 0, t); }
      F.tauX = t; F.nose = n - 1;
      for (let i = 1, px = rmp[0], pz = 0; i <= NT && n < MAX; i++) { const th = TH(i), x = rmp[i] * Math.cos(th), z = rmp[i] * Math.sin(th); t += Math.hypot(x - px, z - pz) / ((vmp[i] + vmp[i - 1]) / 2); put(0, x, z, t); px = x; pz = z; if (x < end) break; }
      len[0] = n;
      for (let k = 0; k < nRho; k++) {
        const r0 = rho0[k], ts = thetaOfRho(r0), rs = tab(rbs, ts); let px = rs * Math.cos(ts), pz = r0, pth = ts, pm = 1, rb = r0;
        n = 0; t = X0 - px; put(k + 1, px, pz, t);
        while (n < MAX && px > end) {
          rb = rb * 1.022 + 0.008; if (rb >= rho[iEnd]) break;
          const th = thetaOfRho(rb), m = (r0 / rb) * (r0 / rb), r = rAt(th, m), x = r * Math.cos(th), z = r * Math.sin(th);
          t += Math.hypot(x - px, z - pz) / speed((th + pth) / 2, (m + pm) / 2); put(k + 1, x, z, t); px = x; pz = z; pth = th; pm = m;
        }
        len[k + 1] = n;
      }
      F.version++;
    };
    /** Where row k's parcel is at travel time τ: out = [x, z]; false past the end of its row. */
    F.at = (k, tau, out) => {
      const b = k * MAX, n = len[k];
      if (tau <= T0[b]) { out[0] = X0 - tau; out[1] = k ? rho0[k - 1] : 0; return true; }
      if (tau > T0[b + n - 1]) return false;
      let lo = 0, hi = n - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T0[b + mid] < tau) lo = mid; else hi = mid; }
      const u = (tau - T0[b + lo]) / Math.max(1e-9, T0[b + hi] - T0[b + lo]);
      out[0] = X[b + lo] + u * (X[b + hi] - X[b + lo]); out[1] = Z[b + lo] + u * (Z[b + hi] - Z[b + lo]);
      return true;
    };
    /** …and the parcel that was r0 from the axis, between two rows. */
    const p = [0, 0], q = [0, 0];
    F.parcel = (r0, tau, out) => {
      const f = clamp(nRho * Math.pow(Math.max(0, r0 - 0.02) / rhoMax, 1 / 1.8) + 0.5, 1, nRho - 1e-6), k = f | 0;
      if (!F.at(k, tau, p) || !F.at(Math.min(nRho, k + 1), tau, q)) return false;
      const u = clamp((r0 - rho0[k - 1]) / Math.max(1e-9, rho0[Math.min(nRho - 1, k)] - rho0[k - 1]), 0, 1);
      out[0] = p[0] + u * (q[0] - p[0]); out[1] = p[1] + u * (q[1] - p[1]);
      return true;
    };
    /** The field line whose parcels have traveled τ, north of the axis, from the nose outward: [x, z, …]. Past the
     *  nose it lies along the magnetopause up to where its kink has got to. */
    F.line = (tau) => {
      const out = [], v = [0, 0];
      if (tau > F.tauX) { for (let i = F.nose; i < len[0] && T0[i] < tau; i++) out.push(X[i], Z[i]); if (F.at(0, tau, v)) out.push(v[0], v[1]); }
      else if (F.at(0, tau, v)) out.push(v[0], v[1]);
      for (let k = 1; k <= nRho; k++) if (F.at(k, tau, v)) out.push(v[0], v[1]);
      return out;
    };
    /** τ at a point outside the magnetopause, for the check against meridian.js. */
    F.nearest = (x, z) => { let best = 1e9, t = 0; for (let k = 0; k <= nRho; k++) for (let i = 0; i < len[k]; i++) { const d = (X[k * MAX + i] - x) ** 2 + (Z[k * MAX + i] - z) ** 2; if (d < best) { best = d; t = T0[k * MAX + i]; } } return [t, Math.sqrt(best)]; };
    F.sample = (k, i) => { const b = k * MAX + i; return i < len[k] ? [X[b], Z[b], T0[b]] : null; };
    return F;
  }

  // ───────────────── the dipole's field inside the magnetopause ─────────────────
  const J_N = 4000, J_U = 40;
  let J0 = null, J1 = null;
  const besselTables = () => { J0 = new Float64Array(J_N + 2); J1 = new Float64Array(J_N + 2); const n = 64; for (let i = 0; i <= J_N + 1; i++) { const u = J_U * i / J_N; let a = 0, b = 0; for (let q = 0; q < n; q++) { const th = Math.PI * (q + 0.5) / n, s = u * Math.sin(th); a += Math.cos(s); b += Math.cos(th - s); } J0[i] = a / n; J1[i] = b / n; } };
  /** A dipole at zero tilt inside a magnetopause of revolution (Shue's): the field of the currents on the boundary is
   *  curl-free inside it, so it is a sum of the harmonics e^{x/c}·J₁(ρ/c)·sin φ, with the amounts that leave no field
   *  through the boundary (least squares over 70 points of it). In the noon–midnight plane, for Bz of the Earth's
   *  equator = 1. Returns { B(x, z) → [bx, bz], leak: the largest share of the field through the boundary }. */
  const HARM = [0.09, 0.14, 0.2, 0.3, 0.45, 0.7, 1.1, 1.7, 2.8, 4.5];
  function confinedDipole(mp) {
    if (!J0) besselTables();
    const n = HARM.length, k = HARM.map(c => 1 / (c * mp.r0)), r0 = mp.r0, pts = [], NP = 70;
    const jj = (t, u) => { const f = Math.min(u, J_U) / J_U * J_N, i = f | 0; return t[i] + (f - i) * (t[i + 1] - t[i]); };
    for (let i = 0; i < NP; i++) {
      const th = 0.02 + 2.45 * i / (NP - 1), d = 1e-4, r = M.shueR(th, r0, mp.alpha), r1 = M.shueR(th + d, r0, mp.alpha), r2 = M.shueR(th - d, r0, mp.alpha);
      const tx = r1 * Math.cos(th + d) - r2 * Math.cos(th - d), tz = r1 * Math.sin(th + d) - r2 * Math.sin(th - d), L = Math.hypot(tx, tz);
      pts.push([r * Math.cos(th), r * Math.sin(th), tz / L, -tx / L]);
    }
    const A = Array.from({ length: n }, () => new Float64Array(n + 1)), row = new Float64Array(n);
    for (const [x, z, nx, nz] of pts) {
      const r = Math.hypot(x, z), r5 = r ** 5, bn = -3 * x * z / r5 * nx + (1 / r ** 3 - 3 * z * z / r5) * nz, w = (r ** 3 * Math.min(1, 3 * r0 / r)) ** 2;
      for (let j = 0; j < n; j++) { const u = k[j] * z, j1 = jj(J1, u); row[j] = -Math.exp(k[j] * (x - r0)) * k[j] * (j1 * nx + (jj(J0, u) - j1 / u) * nz); }
      for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += w * row[i] * row[j]; A[i][n] -= w * row[i] * bn; }
    }
    for (let i = 0; i < n; i++) A[i][i] *= 1 + 1e-9;
    for (let i = 0; i < n; i++) {
      let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
      const t = A[i]; A[i] = A[p]; A[p] = t;
      for (let j = i + 1; j < n; j++) { const f = A[j][i] / A[i][i]; for (let q = i; q <= n; q++) A[j][q] -= f * A[i][q]; }
    }
    const a = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) { let s = A[i][n]; for (let j = i + 1; j < n; j++) s -= A[i][j] * a[j]; a[i] = s / A[i][i]; }
    const B = (x, z) => {
      const az = Math.abs(z), sg = z < 0 ? -1 : 1, r2 = x * x + z * z, r = Math.sqrt(r2), r5 = r2 * r2 * r;
      let bx = -3 * x * az / r5, bz = 1 / (r2 * r) - 3 * z * z / r5;
      for (let i = 0; i < n; i++) { const u = k[i] * az, e = a[i] * k[i] * Math.exp(k[i] * (x - r0)); if (Math.abs(e) < 1e-9) continue; const j1 = jj(J1, u); bx -= e * j1; bz -= e * (jj(J0, u) - (u > 1e-6 ? j1 / u : 0.5)); }
      return [sg * bx, bz];
    };
    let leak = 0; for (const [x, z, nx, nz] of pts) if (x > -1.6 * r0) { const b = B(x, z); leak = Math.max(leak, Math.abs(b[0] * nx + b[1] * nz) / Math.hypot(b[0], b[1])); }
    return { B, leak };
  }
  /** One field line from its northern foot at magnetic colatitude `col` [rad] on the noon (side 1) or midnight (−1)
   *  meridian, to the equator or to x = xEnd: [x, z, …]. */
  function dipoleLine(B, col, side, xEnd) {
    let x = side * Math.sin(col), z = Math.cos(col);
    const out = [x, z], f = (px, pz) => { const b = B(px, pz), m = Math.hypot(b[0], b[1]) || 1; return [-b[0] / m, -b[1] / m]; };   // against the field: out of the northern foot
    for (let i = 0; i < 400; i++) {
      const ds = 0.05 + 0.055 * Math.hypot(x, z), a = f(x, z), b = f(x + a[0] * ds / 2, z + a[1] * ds / 2), c = f(x + b[0] * ds / 2, z + b[1] * ds / 2), d = f(x + c[0] * ds, z + c[1] * ds);
      const nx = x + ds * (a[0] + 2 * b[0] + 2 * c[0] + d[0]) / 6, nz = z + ds * (a[1] + 2 * b[1] + 2 * c[1] + d[1]) / 6;
      if (nz <= 0) { const u = z / Math.max(1e-9, z - nz); out.push(x + u * (nx - x), 0); return { pts: out, closed: true }; }
      out.push(nx, nz); x = nx; z = nz;
      if (x < xEnd) break;
    }
    return { pts: out, closed: false };
  }

  // ───────────────── boundaries: Shue et al. (1998) and Jelínek et al. (2012), with the flow ─────────────────
  /** The Earth on the noon–midnight plane, from dusk with the Sun to the left, at an equinox. */
  const EDGE_ON = { right: [-1, 0, 0], down: [0, 0, -1], toward: [0, 1, 0] };
  const SMALL_EARTH = "assets/img/earth-small.jpg", AIR = [120, 178, 255];
  const equinoxEarth = (cv, tex, R, dpr) => { const A = earthAxes(Date.UTC(2026, 2, 20, 13, 45)); return B_.sphere(cv, { tex, R, dpr, view: EDGE_ON, axis: A.axis, prime: A.prime, sun: [1, 0, 0], air: AIR, night: 0.09, gain: 1.35 }); };

  function boundaries(canvas) {
    const pd = $("#in-pd"), bz = $("#in-bz"), GEO = 6.62, gc = [127, 212, 173], hot = [255, 176, 96];
    const shuePts = (r0, al, xEnd, n = 260) => { const out = []; for (let k = 0; k <= n; k++) { const th = 2.98 * k / n, r = M.shueR(th, r0, al); out.push([r * Math.cos(th), r * Math.sin(th)]); if (r * Math.cos(th) < xEnd) break; } return out; };
    const bsPts = (B, xEnd) => { const out = []; for (let i = 0; i <= 320; i++) { const th = Math.PI * 0.985 * i / 320, r = M.bsRadius(th, B); out.push([r * Math.cos(th), r * Math.sin(th)]); if (r * Math.cos(th) < xEnd) break; } return out; };
    const both = (pts) => pts.slice().reverse().map(q => [q[0], -q[1]]).concat(pts);
    const target = { q: +pd.value, b: +bz.value }, cur = { ...target }, r = rng(0xB0B0), V = 5, SPAN = 150, DX = 9;
    // each streak: how far from the axis it left, when, and its place in the order they appear in as the pressure rises
    const streaks = Array.from({ length: 660 }, (_, i) => ({ u: r(), sg: r() < 0.5 ? -1 : 1, ph: r(), alpha: 0.3 + 0.55 * r(), trail: 0.3 + 0.2 * r(), rank: i }));
    let F = null, dipole = null, key = "", lines = [], mpAll = [], bsAll = [], mp, B, tex = null, st, veil = null, veilKey = "", capTop = 0;
    const earthCv = document.createElement("canvas"); let earthKey = "", earthHalf = 0;
    const readOut = () => {
      const p = Math.pow(10, target.q), b = target.b;
      $("#out-pd").textContent = p.toFixed(p < 1 ? 2 : 1) + " nPa";
      $("#out-bz").textContent = (b > 0 ? "+" : b < 0 ? "−" : "") + Math.abs(b).toFixed(1) + " nT";
    };
    const words = canvas.closest("section").querySelector(".copy"), cap = canvas.closest("section").querySelector('.caption[data-gfx="new"]');
    /** The page's words lie on this figure: the picture is quieter behind them. Made again only when they move. */
    function quiet(ctx, w, h) {
      const c = canvas.getBoundingClientRect(), bx = [words, cap].map(e => { const b = e && e.getBoundingClientRect(); return b && b.width && b.top < c.bottom - 4 ? [b.left - c.left, b.top - c.top, b.width, b.height] : null; });
      capTop = bx[1] ? bx[1][1] : h;
      const k2 = [w, h, ...bx.flat().map(v => Math.round((v || 0) / 2))].join();
      if (k2 !== veilKey) {
        veilKey = k2; veil = veil || document.createElement("canvas"); veil.width = Math.ceil(w / 4); veil.height = Math.ceil(h / 4);
        const x = veil.getContext("2d");
        bx.forEach((b, i) => { if (!b) return; x.shadowColor = `rgba(3,5,11,${i ? 0.74 : 0.6})`; x.shadowBlur = i ? 8 : 15; x.shadowOffsetX = 4000; x.fillRect(b[0] / 4 - 4000 - 2, b[1] / 4 - 1, b[2] / 4 + 4, b[3] / 4 + 2); });
      }
      ctx.imageSmoothingEnabled = true; ctx.drawImage(veil, 0, 0, w, h);
    }
    st = HX.stage(canvas, { stillAt: 6.2, draw(ctx, w, h, t, dt) {
      const live = dt > 0 && !st.reduce, ez = live ? 1 - Math.exp(-dt / 0.07) : 1;   // the picture follows the slider within a tenth of a second
      cur.q += (target.q - cur.q) * ez; cur.b += (target.b - cur.b) * ez;
      if (Math.abs(target.q - cur.q) < 5e-4) cur.q = target.q; if (Math.abs(target.b - cur.b) < 5e-3) cur.b = target.b;
      const p = Math.pow(10, cur.q), b = cur.b;
      const wide = w > 900, k = wide ? Math.min(h / 36, w / 64) : Math.min(h / 70, w / 40);
      const cx = w * (wide ? 0.64 : 0.62), cy = h * (wide ? 0.5 : 0.17), P = (x, z) => [cx - x * k, cy - z * k];
      const zTop = Math.max(cy, h - cy) / k, xLeft = cx / k, xRight = -(w - cx) / k;
      const now = [cur.q.toFixed(5), b.toFixed(3), w, h].join();
      if (now !== key) {
        key = now; mp = M.shue(p, b); B = M.jelinek(p);
        if (!F || F.top !== Math.ceil(zTop)) { F = windFlow(Math.ceil(zTop) + 3); F.top = Math.ceil(zTop); }
        F.set(mp, B, xRight - 2);
        mpAll = both(shuePts(mp.r0, mp.alpha, xRight - 4)); bsAll = both(bsPts(B, xRight - 4));
        dipole = confinedDipole(mp); lines = [];
        // equal steps of sin²(colatitude) are equal steps of magnetic flux: where the lines crowd, the field is strong
        for (const side of [1, -1]) for (let s2 = 0.375; s2 > 0; s2 -= 0.03) lines.push(dipoleLine(dipole.B, Math.asin(Math.sqrt(s2)), side, xRight - 3));
      }
      const pathOf = (a, sg) => { ctx.moveTo(cx - a[0] * k, cy - sg * a[1] * k); const n = a.length >> 1; for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(cx - a[2 * i] * k, cy - sg * a[2 * i + 1] * k, cx - (a[2 * i] + a[2 * i + 2]) / 2 * k, cy - sg * (a[2 * i + 1] + a[2 * i + 3]) / 2 * k); ctx.lineTo(cx - a[2 * n - 2] * k, cy - sg * a[2 * n - 1] * k); };
      ctx.clearRect(0, 0, w, h);
      window.FK.stars(ctx, w, h, 200, 7);
      const sun = ctx.createRadialGradient(-w * 0.1, cy, 0, -w * 0.1, cy, w * 0.5);
      sun.addColorStop(0, "rgba(255,190,110,0.16)"); sun.addColorStop(1, "rgba(255,190,110,0)");
      ctx.fillStyle = sun; ctx.fillRect(0, 0, w, h);
      // the sheath, brighter at the nose, where the shock is strongest
      path(ctx, bsAll, P);
      const sheath = ctx.createRadialGradient(cx - mp.r0 * k, cy, 0, cx - mp.r0 * k, cy, 26 * k);
      sheath.addColorStop(0, rgba(PAL.shock, 0.17)); sheath.addColorStop(0.4, rgba(PAL.shock, 0.085)); sheath.addColorStop(1, rgba(PAL.shock, 0.05));
      ctx.fillStyle = sheath; ctx.fill();
      path(ctx, mpAll, P);
      const fill = ctx.createRadialGradient(cx, cy, 0, cx, cy, k * 30);
      fill.addColorStop(0, "rgb(20,37,78)"); fill.addColorStop(0.45, "rgb(13,24,55)"); fill.addColorStop(1, "rgb(7,13,32)");
      ctx.fillStyle = fill; ctx.fill();
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      // the dipole's field, confined in the magnetopause
      ctx.save(); path(ctx, mpAll, P); ctx.clip();
      ctx.beginPath();
      for (const l of lines) { if (l.closed) { pathOf(l.pts, 1); pathOf(l.pts, -1); } else { pathOf(l.pts, 1); pathOf(l.pts, -1); } }
      ctx.lineWidth = 1; ctx.strokeStyle = rgba(PAL.closed, 0.36); ctx.stroke(); ctx.restore();
      // the boundaries at 2 nPa and Bz = 0, for comparison, while the sliders are somewhere else
      const away = clamp(Math.max(Math.abs(cur.q - 0.301) * 9, Math.abs(b) / 1.5), 0, 1);
      if (away > 0.02) {
        const ref = M.shue(2, 0);
        ctx.setLineDash([0.1, 5]); ctx.lineWidth = 1.7; ctx.strokeStyle = `rgba(255,255,255,${0.42 * away})`;
        path(ctx, both(shuePts(ref.r0, ref.alpha, xRight - 4)), P); ctx.stroke(); path(ctx, both(bsPts(M.jelinek(2), xRight - 4)), P); ctx.stroke(); ctx.setLineDash([]);
      }
      // the wind's field, draped: where the parcels that left together are now
      const c = ((t * V) % DX + DX) % DX, strength = clamp(0.2 + Math.abs(b) / 7, 0.2, 1);
      ctx.beginPath();
      for (let tau = c + Math.floor((60 - xLeft - 2) / DX) * DX; tau < 60 - xRight + 170; tau += DX) { const a = F.line(tau); if (a.length < 6) continue; let on = false; for (let i = 0; i < a.length && !on; i += 2) on = a[i] > xRight - 1 && Math.abs(a[i + 1]) < zTop + 1; if (!on) continue; pathOf(a, 1); pathOf(a, -1); }
      ctx.lineWidth = 1.15; ctx.strokeStyle = rgba(PAL.imf, 0.8 * strength); ctx.stroke();
      const head = clamp((Math.abs(b) - 0.2) / 1.5, 0, 1);
      if (head > 0.02) for (let tau = c + Math.floor((60 - xLeft - 2) / DX) * DX; 60 - tau > B.R + 1.5; tau += DX) for (const z of [zTop * 0.6, -zTop * 0.62]) HX.arrow(ctx, P(60 - tau, z), 0, b < 0 ? 1 : -1, 4.4, rgba(PAL.imf, 0.9 * head));
      // the wind itself: more of it for a higher pressure (at one speed, pressure is density)
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineWidth = 1.1;
      const shown = 290 * Math.sqrt(p / 2), a = [0, 0];
      for (const s of streaks) {
        const vis = clamp((shown - s.rank) / 14, 0, 1); if (vis <= 0) break;
        const r0 = 0.15 + (zTop + 2) * s.u, tau = 60 - xLeft - 3 + (t * V + s.ph * SPAN) % SPAN, L = s.trail * V;
        if (!F.parcel(r0, tau, a) || a[0] < xRight - 1) continue;
        const wt = Math.min(1, (r0 + 0.6) / (a[1] + 0.6)), hx = a[0], hz = a[1];
        ctx.beginPath(); ctx.moveTo(cx - hx * k, cy - s.sg * hz * k);
        const seg = 60 - tau > B.R ? 1 : 7;
        for (let q = 1; q <= seg; q++) { if (!F.parcel(r0, tau - L * q / seg, a)) break; ctx.lineTo(cx - a[0] * k, cy - s.sg * a[1] * k); }
        ctx.strokeStyle = `rgba(255,240,205,${(s.alpha * wt * 0.72 * vis).toFixed(3)})`; ctx.stroke();
      }
      ctx.restore();
      ctx.lineWidth = 1.7; ctx.strokeStyle = rgba(PAL.mp, 0.95); path(ctx, mpAll, P); ctx.stroke();
      ctx.setLineDash([6, 5]); ctx.lineWidth = 1.4; ctx.strokeStyle = rgba(PAL.shock, 0.85); path(ctx, bsAll, P); ctx.stroke(); ctx.setLineDash([]);
      // Earth
      if (tex) {
        const R = Math.max(4, k), ek = R.toFixed(1) + st.dpr;
        if (ek !== earthKey) { earthKey = ek; earthHalf = equinoxEarth(earthCv, tex, R, st.dpr); }
        ctx.drawImage(earthCv, cx - earthHalf, cy - earthHalf, 2 * earthHalf, 2 * earthHalf);
      }
      // geosynchronous distance, 6.6 Rₑ: a strong enough push brings the magnetopause inside it, and that part turns orange
      const cosOut = mp.r0 < GEO ? 2 / Math.pow(GEO / mp.r0, 1 / mp.alpha) - 1 : 1, half = Math.acos(clamp(cosOut, -1, 1));
      ctx.lineCap = "butt"; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.2; ctx.strokeStyle = rgba(gc, 0.8);
      ctx.beginPath(); ctx.arc(cx, cy, GEO * k, Math.PI + half, 3 * Math.PI - half); ctx.stroke(); ctx.setLineDash([]);
      if (half > 0.01) { ctx.lineWidth = 2.6; ctx.strokeStyle = rgba(hot); ctx.beginPath(); ctx.arc(cx, cy, GEO * k, Math.PI - half, Math.PI + half); ctx.stroke(); }
      quiet(ctx, w, h);
      const out = mp.r0 < GEO, gl = out ? "Geosynchronous orbit: its day side is outside the magnetopause" : "Geosynchronous orbit 6.6 R_E", col = out ? hot : gc;
      if (wide) { const g = P(-GEO * Math.SQRT1_2, GEO * Math.SQRT1_2); say(ctx, gl, g[0] + 8, g[1] - 10, { size: 12.5, color: rgba(col) }); }
      else { const g = P(0, GEO); say(ctx, out ? "Geosynchronous: outside by day" : "Geosynchronous 6.6 R_E", g[0], g[1] - 10, { size: 11.5, align: "center", color: rgba(col) }); }
      const m0 = P(mp.r0, 0), b0 = P(B.R, 0);
      ctx.fillStyle = rgba(PAL.accent); [m0, b0].forEach(s => { ctx.beginPath(); ctx.arc(s[0], s[1], 3.2, 0, TAU); ctx.fill(); });
      if (wide) {
        say(ctx, "Magnetopause", m0[0] + 12, m0[1] - 31, { size: 13 }); say(ctx, `${mp.r0.toFixed(1)} R_E`, m0[0] + 12, m0[1] - 14, { size: 13, weight: 600 });
        say(ctx, "Bow shock", b0[0] - 12, b0[1] - 31, { size: 13, align: "right", color: rgba(PAL.shock, 0.95) }); say(ctx, `${B.R.toFixed(1)} R_E`, b0[0] - 12, b0[1] - 14, { size: 13, weight: 600, align: "right", color: rgba(PAL.shock, 0.95) });
        const tm = 1.2, rm = (M.shueR(tm, mp.r0, mp.alpha) + M.bsRadius(tm, B)) / 2, sh = P(rm * Math.cos(tm), -rm * Math.sin(tm));
        say(ctx, "Magnetosheath", sh[0], sh[1], { size: 12, align: "center", color: rgba(PAL.shock, 0.9) });
        window.FK.scaleBar(ctx, w - 66 - 10 * k, Math.min(capTop - 44, h - 88), k, 10, "10 R_E");
        say(ctx, "← Sun", w * 0.42, 100, { size: 13, color: "rgb(255,214,150)" });
      } else {
        const str = `Magnetopause ${mp.r0.toFixed(1)} R_E · bow shock ${B.R.toFixed(1)} R_E`, o = { size: 12.5, halo: 5 }, under = w < 700 && words.offsetTop > cy + GEO * k + 44;
        if (under) say(ctx, str, 20, cy + GEO * k + 30, o); else say(ctx, str, w - 14, cy + GEO * k + 20, { ...o, align: "right" });   // a tablet, or a phone on its side: clear of the shade under the words
        if (w < 700) say(ctx, "← Sun", 16, 84, { size: 12, color: PAL.sun }); else say(ctx, "← Sun", b0[0] - 20, b0[1], { size: 12, align: "right", color: PAL.sun });
      }
    } });
    readOut();
    [pd, bz].forEach(i => i.addEventListener("input", () => { target.q = +pd.value; target.b = +bz.value; readOut(); st.redraw(); }));
    B_.load(SMALL_EARTH).then(q => { tex = q; st.redraw(); }).catch(console.error);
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
    // between the traced points the line is a cubic through them, so it stays round where they are far apart
    const m = p.map((q, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], h0 = i ? d[i] - d[i - 1] : 0, h1 = i < p.length - 1 ? d[i + 1] - d[i] : 0, f = (c) => { const s0 = h0 ? (q[c] - a[c]) / h0 : 0, s1 = h1 ? (b[c] - q[c]) / h1 : 0; return !h0 ? s1 : !h1 ? s0 : (s0 * h1 + s1 * h0) / (h0 + h1); }; return [f(0), f(1)]; });
    const out = new Float32Array(2 * n); let j = 0;
    for (let i = 0; i < n; i++) {
      const s = d[d.length - 1] * i / (n - 1); while (j < d.length - 2 && d[j + 1] < s) j++;
      const h = d[j + 1] - d[j], u = clamp((s - d[j]) / Math.max(h, 1e-9), 0, 1), u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = 3 * u2 - 2 * u3, h11 = u3 - u2;
      for (const c of [0, 1]) out[2 * i + c] = h00 * p[j][c] + h10 * h * m[j][c] + h01 * p[j + 1][c] + h11 * h * m[j + 1][c];
    }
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

  /** The gold mark stands on the night side's line from 67°, which is closed at every Kp and reaches farther with each (7.8 to 33.4 R_E). It stood on the
   *  last closed line: 69° at Kp 0, else 71°, whose length does not grow in step (it went back by 6 R_E from Kp 3 to 4). */
  const MARKED = 67;
  /** The marks for its shapes that are drawn ({ x: the farthest point down the tail, lat, a: opacity }): the farthest carries the mark; while one
   *  fades in or out, the next shows through by what is left. */
  function farMarks(cands) {
    const out = []; let left = 1;
    for (const m of cands.slice().sort((p, q) => p.x - q.x)) {
      const a = left * m.a;
      if (a > 0.02) out.push({ x: m.x, lat: m.lat, a, e: m.e, far: m.far });
      left *= 1 - m.a;
      if (left < 0.02) break;
    }
    return out;
  }

  async function fieldLines(canvas) {
    const [data, tex] = await Promise.all([fetch("assets/data/t89-kp.json").then(r => r.json()), B_.load(SMALL_EARTH)]), N = 150, KEYS = ["kp0", "kp1", "kp2", "kp3", "kp4", "kp5"];
    const sets = {}, earthCv = document.createElement("canvas"); let earthKey = "", earthHalf = 0;
    for (const key of KEYS) {
      // (At Kp 5+ T89's 76° noon line comes back inside the 73° one: outside its range there, and left out.)
      let reach = 0;
      sets[key] = data.lines[key].map(l => ({ id: (l.noon ? "d" : "n") + l.lat, lat: l.lat, noon: l.noon, open: l.open, e: evenLine(l.p, l.open, N), far: l.open ? 0 : -Math.min(...l.p.map(q => q[0])), drop: false }));
      for (const l of sets[key].filter(q => q.noon && !q.open).sort((a, b) => a.lat - b.lat)) { let x = -1e9; for (let i = 0; i < N; i++) x = Math.max(x, l.e[2 * i]); if (x < reach) l.drop = true; else reach = x; }
    }
    let kp = "kp2", t0 = -9e9, intro = true, st;
    const mover = lineMover(sets, kp, N), scr = new Float32Array(2 * N), marks = [];
    const dur = () => (st && st.reduce ? 1 : 800);
    const ease = (now) => { const u0 = clamp((now - t0) / dur(), 0, 1); return u0 * u0 * (3 - 2 * u0); };
    const dipLines = new Map();
    const dip = (lat, noon) => { const key = lat + (noon ? "d" : "n"); if (dipLines.has(key)) return dipLines.get(key); const L = 1 / Math.cos(lat * DEG) ** 2, out = [], sd = noon ? 1 : -1; for (let i = 0; i <= 120; i++) { const la = lat * DEG * (1 - 2 * i / 120), r = L * Math.cos(la) ** 2; if (r > 60) continue; out.push([sd * r * Math.cos(la), r * Math.sin(la)]); } dipLines.set(key, out); return out; };
    const reach = (e) => { let x = 0; for (let q = 0; q < N; q++) x = Math.min(x, e[2 * q]); return x; };
    const go = (k) => { if (k === kp) return; const now = performance.now(); mover.to(k, ease(now)); kp = k; t0 = now; document.querySelectorAll("#seg-kp button").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.kp === k))); st.redraw(); };
    st = HX.stage(canvas, { animate: false, draw(ctx, w, h) {
      const k = Math.min(w / 58, h / 30), cx = w * 0.27, cy = h * 0.5, P = (x, z) => [cx - x * k, cy - z * k];
      ctx.clearRect(0, 0, w, h);
      window.FK.stars(ctx, w, h, 120, 3);
      const now = performance.now(), u = ease(now), lines = mover.at(u);
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      // the dipole's line from each footpoint, for comparison
      ctx.setLineDash([0.1, 4]); ctx.lineWidth = 1.3; ctx.strokeStyle = "rgba(255,255,255,0.3)";
      for (const l of sets[kp]) { if (l.lat > 76) continue; const d = dip(l.lat, l.noon); if (d.length > 2) { path(ctx, d, P); ctx.stroke(); } }
      ctx.setLineDash([]);
      const one = (e, alpha, open, wide) => {
        if (alpha <= 0.01) return;
        ctx.lineWidth = wide || 1.35; ctx.strokeStyle = rgba(open ? PAL.open : PAL.closed, (open ? 0.78 : 0.88) * alpha);
        for (const flip of open ? [1, -1] : [1]) { for (let q = 0; q < N; q++) { scr[2 * q] = cx - e[2 * q] * k; scr[2 * q + 1] = cy - flip * e[2 * q + 1] * k; } ctx.beginPath(); curve(ctx, scr, true); ctx.stroke(); }
      };
      marks.length = 0;
      for (const s of lines) {
        for (const g of s.ghosts) { one(g.e, g.a, g.open); if (g.lat === MARKED && !g.open && !g.noon && g.a > 0.01) marks.push({ x: reach(g.e), lat: g.lat, a: g.a, e: g.e }); }
        if (!s.tgt) continue;
        one(s.cur, s.a, s.tgt.open);
        if (s.tgt.lat === MARKED && !s.tgt.open && !s.tgt.noon && s.a > 0.01) marks.push({ x: reach(s.cur) - (s.tgt.far + reach(s.tgt.e)) * u, lat: s.tgt.lat, a: s.a, e: s.cur, far: s.tgt.far });   // once it has settled, the traced value itself
      }
      const far = farMarks(marks);
      for (const m of far) one(m.e, 0.9 * m.a, false, 2.1);          // the line the gold mark stands on
      const R = Math.max(4, k), ek = R.toFixed(1) + st.dpr;
      if (ek !== earthKey) { earthKey = ek; earthHalf = equinoxEarth(earthCv, tex, R, st.dpr); }
      ctx.drawImage(earthCv, cx - earthHalf, cy - earthHalf, 2 * earthHalf, 2 * earthHalf);
      for (const m of far) {                                         // how far that line reaches
        const q = P(m.x, 0), off = q[0] > w - 8;
        if (off) HX.arrow(ctx, [w - 13, cy], 1, 0, 5.5, rgba(PAL.accent, m.a));
        else { ctx.fillStyle = rgba(PAL.accent, m.a); ctx.beginPath(); ctx.arc(q[0], q[1], 3.4, 0, TAU); ctx.fill(); }
        // two marks' labels can fall on the same spot (both held inside the frame): only the stronger one is written,
        // and it is gone by the time they are equal
        // The number is the traced one of the Kp chosen: while the lines glide between two Kps the model gives none,
        // so it goes at the start and comes back as they settle.
        if (m.far === undefined) continue;
        const la = clamp(2 * m.a - 1, 0, 1) * clamp((u - 0.7) / 0.3, 0, 1), str = `${m.lat}° reaches ${m.far.toFixed(1)} R_E`, tw = B_.width(ctx, str, { size: 12, weight: 600 }), beside = q[0] + 12 + tw < w - 14 && !lines.some(s => { const t = s.tgt && !s.tgt.open && !s.tgt.noon ? P(reach(s.cur), 0)[0] - q[0] : 0; return t > 8 && t < 44 + tw; });   // (nor over the tip of the next line, at Kp 0)
        // beside its mark, where no line runs; when the line leaves the frame, as a key in the corner the lines leave free
        if (la > 0.02) {
          ctx.save(); ctx.globalAlpha = la;
          if (!beside) { ctx.fillStyle = rgba(PAL.accent); ctx.beginPath(); ctx.arc(19, h - 17, 3.4, 0, TAU); ctx.fill(); }
          say(ctx, str, beside ? q[0] + 12 : 28, beside ? q[1] : h - 17, { size: 12, weight: 600, color: rgba(PAL.accent), halo: 5 }); ctx.restore();
        }
      }
      say(ctx, "← Sun", 16, 22, { size: 12, color: PAL.sun });
      bar(ctx, 16, h - 52, 10 * k, "10 R_E");
      if (now - t0 < dur()) requestAnimationFrame(st.redraw);
    } });
    document.querySelectorAll("#seg-kp button").forEach(b => b.addEventListener("click", () => { intro = false; go(b.dataset.kp); }));
    // once, on arrival: quiet to disturbed and back to Kp 2
    if (!st.reduce) [["kp0", 500], ["kp5", 1600], ["kp2", 3500]].forEach(([k, ms]) => setTimeout(() => { if (intro) go(k); }, ms));
  }
  /** A scale bar with a dark edge, so it reads over lines. */
  function bar(ctx, x, y, len, label) {
    ctx.save(); ctx.setLineDash([]); ctx.lineJoin = "round";
    for (const [lw, c] of [[4.5, "rgba(3,5,11,0.75)"], [1.2, "rgba(244,245,247,0.8)"]]) { ctx.lineWidth = lw; ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y); ctx.lineTo(x + len, y); ctx.lineTo(x + len, y - 4); ctx.stroke(); }
    say(ctx, label, x + len / 2, y + 12, { size: 11.5, color: "rgba(244,245,247,0.85)", align: "center" }); ctx.restore();
  }

  // ───────────────── radiation belts: AE-8 / AP-8, the orbits through them and the particles in them ─────────────────
  // The figure's own color scale; "app" gives Helios's (electrons green, protons blue).
  const BELT_COLORS = "site";
  const RAMPS = {
    site: { electron: [[0, [12, 8, 40]], [0.35, [104, 34, 136]], [0.6, [208, 72, 92]], [0.82, [246, 158, 60]], [1, [252, 238, 190]]] },
    app: { electron: [[0, [11, 61, 46]], [0.3, [18, 120, 74]], [0.55, [47, 191, 95]], [0.8, [155, 225, 93]], [1, [242, 255, 208]]], proton: [[0, [27, 31, 107]], [0.35, [52, 70, 200]], [0.65, [93, 139, 244]], [0.85, [169, 196, 255]], [1, [240, 244, 255]]] },
  };
  const rampLUT = (stops) => { const lut = []; for (let i = 0; i < 1024; i++) { const u = i / 1023; let j = 0; while (j < stops.length - 2 && u > stops[j + 1][0]) j++; const [u0, c0] = stops[j], [u1, c1] = stops[j + 1], f = (u - u0) / (u1 - u0); lut.push(c0.map((c, n) => c + (c1[n] - c) * f)); } return lut; };
  /** A belt map's values (0–255 on its log scale; 0 where the map has none: inside the Earth or past L = 8) with the
   *  cells beside its edge carried on outward, so that reading between cells near the edge does not mix in a 0. */
  function fillEdge(m, rounds = 5) {
    const v = Float32Array.from(m.v), W = m.w, H = m.h; let has = Uint8Array.from(m.v, q => (q ? 1 : 0));
    for (let n = 0; n < rounds; n++) {
      const next = Uint8Array.from(has);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x; if (has[i]) continue; let s = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const j = Y * W + X; if (has[j]) { s += v[j]; c++; } }
        if (c) { v[i] = s / c; next[i] = 1; }
      }
      has = next;
    }
    return { w: W, h: H, v };
  }
  /** A map read at (x, z) in R_E, between its cells. */
  function beltAt(m, s, x, z) {
    const fx = clamp((0.5 + x / (2 * s.halfWidth)) * m.w - 0.5, 0, m.w - 1.001), fy = clamp((0.5 - z / (2 * s.halfHeight)) * m.h - 0.5, 0, m.h - 1.001), i = fx | 0, j = fy | 0, u = fx - i, w = fy - j, k = j * m.w + i;
    return (m.v[k] * (1 - u) + m.v[k + 1] * u) * (1 - w) + (m.v[k + m.w] * (1 - u) + m.v[k + m.w + 1] * u) * w;
  }
  async function belts(canvas) {
    const [scale, tex] = await Promise.all([fetch("assets/data/belts.json").then(r => r.json()), B_.load(SMALL_EARTH)]), raw = {}, filled = {}, LMAX = 8;
    await Promise.all(Object.entries(scale).map(([key, s]) => new Promise((ok, fail) => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
        const x = c.getContext("2d"); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, c.width, c.height);
        raw[key] = { w: c.width, h: c.height, v: Uint8Array.from({ length: c.width * c.height }, (_, i) => d.data[4 * i]) }; ok();
      };
      im.onerror = () => fail(new Error(s.img)); im.src = s.img;
    })));
    const set = RAMPS[BELT_COLORS], LUT = { electron: rampLUT(set.electron), proton: rampLUT(set.proton || set.electron) };
    const pictures = new Map(), earthCv = document.createElement("canvas"); let earthKey = "", earthHalf = 0;
    /** The map at the screen's own resolution: read between its cells first, colored after, and ended on the field
     *  line L = 8 itself. The map is the same in its four quarters, so one is worked out. */
    function picture(key, k, dpr) {
      const id = key + k.toFixed(2) + dpr; if (pictures.has(id)) return pictures.get(id);
      const s = scale[key], m = filled[key] || (filled[key] = fillEdge(raw[key])), lut = LUT[key.split("-")[0]], q = k * dpr, W = Math.ceil(LMAX * q) + 2, H = Math.ceil(3.09 * q) + 2;
      const cv = document.createElement("canvas"); cv.width = 2 * W; cv.height = 2 * H;
      const ctx = cv.getContext("2d"), img = ctx.createImageData(2 * W, 2 * H), px = img.data;
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const x = (i + 0.5) / q, z = (j + 0.5) / q, r = Math.hypot(x, z), L = r * r * r / (x * x);
        if (L > LMAX * 1.2 || r < 0.9) continue;
        const gx = 3 * r / x - 2 * L / x, gz = 3 * r * z / (x * x); let a = clamp((LMAX - L) / Math.max(1e-6, Math.hypot(gx, gz)) * q + 0.5, 0, 1);
        if (a <= 0) continue;
        const v = beltAt(m, s, x, z), c = lut[clamp(Math.round(v / 255 * 1023), 0, 1023)]; a *= smooth(1, 14, v);   // under the scale's lowest value there is nothing to show
        for (const [X, Y] of [[W + i, H + j], [W - 1 - i, H + j], [W + i, H - 1 - j], [W - 1 - i, H - 1 - j]]) { const o = 4 * (Y * 2 * W + X); px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255 * a; }
      }
      ctx.putImageData(img, 0, 0);
      if (pictures.size > 8) pictures.clear();
      const out = { cv, hw: W / dpr, hh: H / dpr }; pictures.set(id, out); return out;
    }
    const equator = (key) => { const s = scale[key], R = raw[key], row = Math.floor(R.h / 2), f = (L) => { const x = Math.round((0.5 + L / (2 * s.halfWidth)) * (R.w - 1)); return x >= 0 && x < R.w ? R.v[row * R.w + x] : 0; }; let a = [0, 0], b = [0, 0], c = [999, 0]; for (let L = 1.1; L < 7.9; L += 0.02) { const v = f(L); if (L < 2.5 && v > a[0]) a = [v, L]; if (L > 3 && v > b[0]) b = [v, L]; } for (let L = a[1]; L < b[1]; L += 0.02) { const v = f(L); if (v < c[0]) c = [v, L]; } return { inner: a[1], outer: b[1], slot: c[1] }; };
    let species = "electron", solar = "max", now = null, prev = null, since = 0, st;
    /** Trapped particles for this map: more of them where the flux is higher, each with its own mirror latitude. */
    function seed(key, s, kind) {
      const R = raw[key], r = rng(0xBE17 + key.length * 77 + (key.includes("min") ? 5 : 0)), out = [], row = Math.floor(R.h / 2);
      const fluxAt = (L) => { const x = Math.round((0.5 + L / (2 * s.halfWidth)) * (R.w - 1)); return x >= 0 && x < R.w ? R.v[row * R.w + x] / 255 : 0; };
      let guard = 0;
      while (out.length < 46 && guard++ < 6000) {
        const L = 1.15 + 6.6 * r(), f = fluxAt(L);
        if (r() > f * f) continue;
        const lamMax = Math.acos(Math.sqrt(1 / L)) - 0.06, lm = Math.min(lamMax, (8 + 34 * r()) * DEG);   // the mirror latitude, above the atmosphere
        out.push({ L, lm, side: r() < 0.5 ? 1 : -1, ph: r() * TAU, w: (kind === "electron" ? 1.9 : 0.8) * 4 / L });
      }
      return out;
    }
    const pick = () => { const key = `${species}-${solar}`; if (now && now.key === key) return; prev = now; now = { key, kind: species, parts: seed(key, scale[key], species), at: equator(key) }; since = performance.now(); $("#belts-readout").innerHTML = `<b>${species === "electron" ? "Electrons" : "Protons"} &gt; ${scale[key].energy_MeV} MeV</b> · ${solar === "max" ? "solar maximum" : "solar minimum"} · cm<sup>−2</sup> s<sup>−1</sup>`; if (st) st.redraw(); };
    pick(); prev = null;
    st = HX.stage(canvas, { stillAt: 3.1, draw(ctx, w, h, t) {
      const s = scale[now.key], k = Math.min((w - 74) / (2 * LMAX + 0.3), (h - 64) / 7.7), cx = (w - 44) / 2, cy = h / 2 + 4, narrow = w < 520;
      const u = prev && !st.reduce ? clamp((performance.now() - since) / 420, 0, 1) : 1, mix = u * u * (3 - 2 * u);
      ctx.clearRect(0, 0, w, h); ctx.imageSmoothingEnabled = true; ctx.lineJoin = "round"; ctx.lineCap = "round";
      const put = (key) => { const p = picture(key, k, st.dpr); ctx.drawImage(p.cv, cx - p.hw, cy - p.hh, 2 * p.hw, 2 * p.hh); };
      if (mix < 1) { put(prev.key); ctx.globalAlpha = mix; } put(now.key); ctx.globalAlpha = 1;
      ctx.lineWidth = 1.1; ctx.strokeStyle = "rgba(255,255,255,0.34)";
      for (const L of [2, 4, 6]) for (const side of [1, -1]) {
        ctx.beginPath(); const lf = Math.acos(1 / Math.sqrt(L));
        for (let i = 0; i <= 120; i++) { const lat = -lf + 2 * lf * i / 120, r = L * Math.cos(lat) ** 2, X = cx + side * r * Math.cos(lat) * k, Y = cy - r * Math.sin(lat) * k; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
        ctx.stroke();
      }
      // trapped particles, each bouncing along its field line between its mirror points
      const swarm = (g, alpha) => {
        const pc = g.kind === "electron" ? [222, 234, 255] : [255, 226, 190];
        for (const p of g.parts) {
          const at = (dt) => { const la = p.lm * Math.sin(p.ph + p.w * (t - dt)), r = p.L * Math.cos(la) ** 2; return [cx + p.side * r * Math.cos(la) * k, cy - r * Math.sin(la) * k]; };
          let a = at(0);
          ctx.lineCap = "butt"; for (let q = 1; q <= 7; q++) { const b = at(q * 0.033); ctx.strokeStyle = rgba(pc, 0.85 * alpha * (1 - q / 8) ** 1.6); ctx.lineWidth = 2.1 - 0.2 * q; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); a = b; }
          a = at(0); ctx.fillStyle = rgba([12, 8, 30], 0.55 * alpha); ctx.beginPath(); ctx.arc(a[0], a[1], 2.7, 0, TAU); ctx.fill();
          ctx.fillStyle = rgba([255, 255, 255], alpha); ctx.beginPath(); ctx.arc(a[0], a[1], 1.7, 0, TAU); ctx.fill();
        }
      };
      if (mix < 1) swarm(prev, 1 - mix); swarm(now, mix);
      const ek = k.toFixed(1) + st.dpr; if (ek !== earthKey) { earthKey = ek; earthHalf = equinoxEarth(earthCv, tex, k, st.dpr); }
      ctx.drawImage(earthCv, cx - earthHalf, cy - earthHalf, 2 * earthHalf, 2 * earthHalf);
      for (const L of [2, 4, 6]) say(ctx, narrow ? `L=${L}` : `L = ${L}`, cx - L * k - 5, cy, { size: narrow ? 10 : 11.5, mono: true, color: "#fff", align: "right", edge: "rgba(3,5,11,0.6)", halo: 3.4 });
      const lead = (X, y0, y1, a) => { for (const [lw, c] of [[3, `rgba(3,5,11,${0.4 * a})`], [1.1, `rgba(255,255,255,${0.75 * a})`]]) { ctx.lineWidth = lw; ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(X, y0); ctx.lineTo(X, y1); ctx.stroke(); } };
      // the orbits that cross the belts, to scale, on the equator: their names below the map
      const low = cy + 3.1 * k + 13;
      for (const [r, name, drop, align] of [[1.066, "ISS", 0, "center"], [4.16, "GPS", 0, "center"], [6.62, "Geosynchronous", narrow ? 14 : 0, "center"]]) {
        const X = cx + r * k; lead(X, cy, low + drop - 9, 1);
        ctx.fillStyle = "#fff"; ctx.strokeStyle = "rgba(3,5,11,0.8)"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X, cy, 3, 0, TAU); ctx.fill(); ctx.stroke();
        say(ctx, name, X, low + drop, { size: narrow ? 11 : 12, color: "rgba(244,245,247,0.92)", align });
      }
      // the belts' names above it, each over the flux's own peak (or, for the slot, its lowest) on the equator
      const high = cy - 3.1 * k - 11, name = (g, a) => {
        if (a <= 0.01) return; ctx.save(); ctx.globalAlpha = a;
        const n = (txt, L, align, up = 0) => { const X = cx - L * k; lead(X, high - up + 9, cy - 0.32 * k, 0.8); say(ctx, txt, X + (align === "left" ? -6 : align === "right" ? 8 : 0), high - up, { size: narrow ? 11 : 12, color: "rgba(244,245,247,0.92)", align }); };
        if (g.kind === "electron") { n("inner belt", g.at.inner, "left"); n("slot", g.at.slot, "center", narrow ? 13 : 0); n("outer belt", g.at.outer, narrow ? "right" : "center"); } else n("the proton belt", g.at.inner, "center");
        ctx.restore();
      };
      if (mix < 1) name(prev, 1 - mix); name(now, mix);
      // the color bar
      const bx = w - 28, by = 44, bh = h - 88, lut = LUT[now.kind], g = ctx.createLinearGradient(0, by, 0, by + bh);
      for (let i = 0; i <= 20; i++) { const c = lut[Math.round(1023 * (1 - i / 20))]; g.addColorStop(i / 20, `rgb(${c.map(Math.round).join()})`); }
      ctx.fillStyle = g; ctx.fillRect(bx, by, 9, bh); ctx.lineWidth = 1; ctx.strokeStyle = "rgba(255,255,255,0.3)"; ctx.strokeRect(bx - 0.5, by - 0.5, 10, bh + 1);
      for (let e = s.lo; e <= s.hi; e++) { const y = by + bh * (1 - (e - s.lo) / (s.hi - s.lo)); ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.beginPath(); ctx.moveTo(bx - 4, y); ctx.lineTo(bx, y); ctx.stroke(); say(ctx, `10^${e}`, bx - 7, clamp(y, by + 4, by + bh - 4), { size: 11, mono: true, color: "rgba(244,245,247,0.8)", align: "right" }); }
      if (mix < 1) st.redraw();
    } });
    document.querySelectorAll("#seg-species button, #seg-solar button").forEach(b => b.addEventListener("click", () => {
      b.parentElement.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
      if (b.dataset.species) species = b.dataset.species; else solar = b.dataset.solar;
      pick();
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
  /* The oval figure. The Earth is a picture made once from above the geomagnetic pole (assets/img/earth-pole-day.webp
   * and -night.webp: NASA's Blue Marble and Black Marble, out to 56° of colatitude, on poleBasis's axes). Each frame
   * turns it (ovalFrame), lets the night picture through where it is night (nightAlpha) and lays the oval over it. */
  const POLE = Math.sin(56 * DEG);
  const picture = (src) => new Promise((ok, fail) => { const im = new Image(); im.onload = () => (im.decode ? im.decode().then(() => ok(im), () => ok(im)) : ok(im)); im.onerror = () => fail(new Error("no picture at " + src)); im.src = src; });
  /** Places' names that do not lie on each other: each keeps its side of its dot, or changes it, or waits (a: 0–1). */
  function placeNames(list, taken, dt, still, inside = () => true) {
    const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1], used = taken.slice();
    for (const p of list) used.push([p.x - 4, p.y - 4, p.x + 4, p.y + 4, p]);
    for (const p of list) {
      const box = (side) => (side > 0 ? [p.x + 7, p.y - 7, p.x + 11 + p.w, p.y + 7] : [p.x - 11 - p.w, p.y - 7, p.x - 7, p.y + 7]);
      const free = (side) => { const b = box(side); return inside(b[0], p.y) && inside(b[2], p.y) && !used.some(u => u[4] !== p && hit(b, u)); }, s = p.s;
      let want = 0;
      if (free(s.side)) { want = 1; used.push([...box(s.side), p]); } else if (free(-s.side)) { if (s.a < 0.03) { s.side = -s.side; want = 1; } used.push([...box(-s.side), p]); }
      s.a = still ? want : clamp(s.a + (want ? 1 : -1) * dt / 0.25, 0, 1);
    }
  }
  async function oval(canvas) {
    const [day, dark] = await Promise.all([picture("assets/img/earth-pole-day.webp"), picture("assets/img/earth-pole-night.webp")]), kpIn = $("#in-kp-oval"), nightCv = document.createElement("canvas"), darkCv = document.createElement("canvas"), glowCv = document.createElement("canvas");
    const BASIS = poleBasis(80.8, -72.7);                       // the geomagnetic (dipole) north pole, IGRF-14 at 2025
    const PLACES = [["Fairbanks", 64.84, -147.72], ["Reykjavík", 64.15, -21.94], ["Tromsø", 69.65, 18.96], ["Yellowknife", 62.45, -114.37], ["Churchill", 58.77, -94.17], ["Edinburgh", 55.95, -3.19],
                    ["Minneapolis", 44.98, -93.27], ["Seattle", 47.61, -122.33], ["Yakutsk", 62.03, 129.73], ["Norilsk", 69.35, 88.2], ["Moscow", 55.76, 37.62], ["Oslo", 59.91, 10.75]]
      .map(([name, lat, lon]) => ({ name, g: [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)], s: { side: 1, a: 0 } }));
    const FEW = PLACES.filter(p => !["Yellowknife", "Edinburgh", "Norilsk", "Oslo", "Minneapolis"].includes(p.name));   // what a phone's circle has room to name
    const DAY0 = Date.UTC(2026, 2, 20, 0);                      // an equinox, so the terminator runs through the pole
    const NIGHT = 0.03, NN = 200, EDGE = 193, GN = 340, BINS = 720;
    let nightSun = 9, nightImg = null, eKey = "", lastRead = "", target = +kpIn.value, kp = target, cells = null, gKey = "", glowImg = null, tick = 0;
    // Starkov's three boundaries round the clock, as colatitudes and as points on the canvas
    const col = [0, 1, 2].map(() => new Float32Array(EDGE)), pts = [0, 1, 2].map(() => new Float32Array(2 * EDGE)), arc = new Float32Array(BINS + 1), bright = new Float32Array(BINS + 1), arc2 = new Float32Array(BINS + 1), bright2 = new Float32Array(BINS + 1);
    const trace = (ctx, e, back) => { for (let i = 0; i < EDGE; i++) { const j = back ? EDGE - 1 - i : i; i ? ctx.lineTo(e[2 * j], e[2 * j + 1]) : ctx.moveTo(e[2 * j], e[2 * j + 1]); } };
    const waves = (() => { const r = rng(0xA0A0); return [2, 3, 5, 7, 11, 16, 23, 31].map(m => ({ m, w: (r() < 0.5 ? -1 : 1) * (0.25 + 0.75 * r()), p: r() * TAU })); })();
    const WAVES = waves.length, SUM = (i, t, from, to, slope) => { let s = 0, n = 0; for (let q = from; q < to; q++) { const v = waves[q], a = Math.pow(v.m, -slope); s += a * Math.sin(v.m * i / BINS * TAU + v.w * t * (0.6 + v.m * 0.02) + v.p); n += a; } return s / n; };
    /** The aurora's glow over the oval: bright between its edges, along a wavering arc, falling away through the
     *  diffuse aurora; strongest toward midnight. The edges are Starkov's; how it shimmers is an illustration. */
    function glow(R, half, t) {
      const key = R.toFixed(2) + half.toFixed(2);
      if (key !== gKey) {
        gKey = key; glowCv.width = glowCv.height = GN; glowImg = glowCv.getContext("2d").createImageData(GN, GN); cells = [];
        for (let y = 0; y < GN; y++) for (let x = 0; x < GN; x++) { const dx = ((x + 0.5) / GN * 2 - 1) * half, dy = ((y + 0.5) / GN * 2 - 1) * half, r = Math.hypot(dx, dy); if (r > half * 1.02) continue; const c = Math.asin(Math.min(1, r / R)) / DEG, mlt = ((Math.atan2(-dx, -dy) / TAU * 24 + 12) % 24 + 24) % 24; cells.push(4 * (y * GN + x), c, mlt); const i = 4 * (y * GN + x); glowImg.data[i] = 96; glowImg.data[i + 1] = 255; glowImg.data[i + 2] = 168; }
        cells = Float32Array.from(cells);
      }
      // two arcs along the oval, folding slowly, in patches that brighten and fade
      for (let i = 0; i <= BINS; i++) {
        arc[i] = 0.36 + 0.17 * SUM(i, t * 0.8, 0, WAVES, 0.55); arc2[i] = 0.72 + 0.15 * SUM(i + 131, t * 0.6, 1, WAVES, 0.5);
        const night = 0.3 + 0.7 * (0.5 + 0.5 * Math.cos(i / BINS * TAU));
        bright[i] = clamp(0.66 + 0.6 * SUM(i, t * 1.1, 0, 6, 0.35), 0.12, 1.2) * night; bright2[i] = clamp(0.5 + 0.6 * SUM(i + 317, t * 0.9, 0, 6, 0.35), 0.08, 1.1) * night;
      }
      const d = glowImg.data;
      for (let q = 0; q < cells.length; q += 3) {
        const c = cells[q + 1], f = cells[q + 2] / 24 * (EDGE - 1), i = Math.min(EDGE - 2, f | 0), u = f - i, c0 = col[0][i] + u * (col[0][i + 1] - col[0][i]), c2 = col[2][i] + u * (col[2][i + 1] - col[2][i]);
        if (c < c0 - 2.5 || c > c2 + 1) { d[cells[q] + 3] = 0; continue; }
        const c1 = col[1][i] + u * (col[1][i + 1] - col[1][i]), wd = Math.max(0.8, c1 - c0), b = cells[q + 2] / 24 * BINS, bi = b | 0, e = (c - c0) / wd, br = bright[bi];
        const inside = smooth(-0.12, 0.12, e) * smooth(1.14, 0.86, e), core = br * Math.exp(-(((e - arc[bi]) / 0.17) ** 2)) + 0.8 * bright2[bi] * Math.exp(-(((e - arc2[bi]) / 0.13) ** 2)), above = e < 0.5 ? Math.exp(-Math.pow(Math.max(0, c0 - c) / 0.9, 2)) * 0.1 : 0;
        const diffuse = e > 0.8 ? 0.24 * smooth(0.8, 1.05, e) * (1 - smooth(c1, Math.max(c1 + 0.6, c2), c)) : 0;
        d[cells[q] + 3] = 255 * clamp(inside * (0.17 + 0.16 * br + 0.62 * core) + above * br + diffuse * (0.45 + 0.4 * br), 0, 0.92);
      }
      glowCv.getContext("2d").putImageData(glowImg, 0, 0);
    }
    const readKp = () => { $("#out-kp-oval").textContent = target.toFixed(1); };
    const st = HX.stage(canvas, { stillAt: 12, draw(ctx, w, h, t, dt) {
      kp += (target - kp) * (dt > 0 && !st.reduce ? 1 - Math.exp(-dt / 0.09) : 1); if (Math.abs(target - kp) < 4e-3) kp = target;
      const al = M.starkovAL(kp), shownAL = M.starkovAL(target), ut = (t * 0.6) % 24, F = ovalFrame(DAY0 + ut * 3.6e6, BASIS);
      const topPad = 30, half = Math.min(w / 2 - 6, (h - topPad - 8) / 2), cx = w / 2, cy = topPad + half, R = half / Math.sin(54 * DEG);          // the frame reaches 54° of magnetic colatitude
      ctx.clearRect(0, 0, w, h); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high"; ctx.lineJoin = "round";
      if (Math.abs(F.sun - nightSun) > 0.002) {                  // the night moves only as the pole nods toward and away from the Sun through the day
        if (!nightImg) { nightCv.width = nightCv.height = NN; nightImg = nightCv.getContext("2d").createImageData(NN, NN); }
        for (let y = 0; y < NN; y++) for (let x = 0; x < NN; x++) nightImg.data[4 * (y * NN + x) + 3] = 255 * nightAlpha(((x + 0.5) / NN * 2 - 1) * POLE, ((y + 0.5) / NN * 2 - 1) * POLE, F.sun, NIGHT);
        nightCv.getContext("2d").putImageData(nightImg, 0, 0); nightSun = F.sun;
      }
      const E = R * POLE, turned = (c, im, x, y) => { c.save(); c.translate(x, y); c.transform(F.rot[0], F.rot[1], F.rot[2], F.rot[3], 0, 0); c.drawImage(im, -E, -E, 2 * E, 2 * E); c.restore(); };
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, half, 0, TAU); ctx.clip();
      turned(ctx, day, cx, cy); ctx.fillStyle = "rgba(4,8,20,0.34)"; ctx.fillRect(0, 0, w, h);
      const D = Math.ceil(2 * half * st.dpr); if (darkCv.width !== D) darkCv.width = darkCv.height = D;
      const dk = darkCv.getContext("2d"); dk.setTransform(D / (2 * half), 0, 0, D / (2 * half), 0, 0); dk.globalCompositeOperation = "source-over"; dk.imageSmoothingQuality = "high";
      dk.fillStyle = "rgb(4,7,17)"; dk.fillRect(0, 0, 2 * half, 2 * half); turned(dk, dark, half, half);
      dk.globalCompositeOperation = "destination-in"; dk.drawImage(nightCv, half - E, half - E, 2 * E, 2 * E);
      ctx.drawImage(darkCv, cx - half, cy - half, 2 * half, 2 * half);
      // magnetic latitude circles
      ctx.lineWidth = 1; for (const c of [10, 20, 30, 40, 50]) { ctx.strokeStyle = "rgba(255,255,255,0.17)"; ctx.beginPath(); ctx.arc(cx, cy, R * Math.sin(c * DEG), 0, TAU); ctx.stroke(); }
      const key = al.toFixed(3) + "|" + w + "|" + h;
      if (key !== eKey) { for (let mm = 0; mm < 3; mm++) for (let i = 0; i < EDGE; i++) { const mlt = i / (EDGE - 1) * 24, c = M.starkov(mm, mlt, al), a = (mlt - 12) / 24 * TAU, r = R * Math.sin(c * DEG); col[mm][i] = c; pts[mm][2 * i] = cx - r * Math.sin(a); pts[mm][2 * i + 1] = cy - r * Math.cos(a); } }
      if (key !== eKey || !(tick++ & 1) || st.reduce) glow(R, half, st.reduce ? 3 : t); eKey = key;
      ctx.globalCompositeOperation = "lighter"; ctx.drawImage(glowCv, cx - half, cy - half, 2 * half, 2 * half); ctx.globalCompositeOperation = "source-over";
      const [pole, eq, dif] = pts, ln = (e, color, lw) => { ctx.beginPath(); trace(ctx, e, false); ctx.closePath(); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.stroke(); };
      ln(pole, "rgba(205,255,224,0.85)", 1.3); ln(eq, "rgba(160,248,198,0.85)", 1.3); ctx.setLineDash([2, 4]); ln(dif, "rgba(160,230,195,0.6)", 1.1); ctx.setLineDash([]);
      const taken = [];
      for (const c of [10, 20, 30, 40]) { const q = R * Math.sin(c * DEG), a = 0.62; taken.push(say(ctx, `${90 - c}°`, cx + q * Math.sin(a), cy - q * Math.cos(a), { size: 10.5, mono: true, color: "rgba(255,255,255,0.62)", align: "center", halo: 3 })); }
      const clock = [["12 MLT · the Sun", cx, cy - half + 15, PAL.sun], ["00", cx, cy + half - 12, null], ["18", cx - half + 14, cy, null], ["06", cx + half - 14, cy, null]];
      for (const [s, x, y, c] of clock) taken.push(say(ctx, s, x, y, { size: 11, mono: true, color: c || "rgba(244,245,247,0.75)", align: "center" }));
      // places, ringed while they are under the oval
      const { prime, east, axis, right, noon, dusk, m } = F, seen = [];
      for (const q of w < 480 ? FEW : PLACES) {
        const g = q.g, p0 = g[0] * prime[0] + g[1] * east[0] + g[2] * axis[0], p1 = g[0] * prime[1] + g[1] * east[1] + g[2] * axis[1], p2 = g[0] * prime[2] + g[1] * east[2] + g[2] * axis[2];
        const zz = p0 * m[0] + p1 * m[1] + p2 * m[2], pn = p0 * noon[0] + p1 * noon[1] + p2 * noon[2], X = cx + R * (p0 * right[0] + p1 * right[1] + p2 * right[2]), Y = cy - R * pn;
        if (zz <= 0.1 || Math.hypot(X - cx, Y - cy) > half - 8) { q.s.a = 0; continue; }
        const colat = Math.acos(clamp(zz, -1, 1)) / DEG, mlt = ((Math.atan2(p0 * dusk[0] + p1 * dusk[1] + p2 * dusk[2], pn) / TAU * 24 + 12) % 24 + 24) % 24;
        const under = colat >= M.starkov(0, mlt, al) && colat <= M.starkov(1, mlt, al), nearby = !under && colat <= M.starkov(2, mlt, al) && colat > M.starkov(1, mlt, al);
        seen.push({ q, s: q.s, x: X, y: Y, under, nearby, w: B_.width(ctx, q.name, { size: 11.5, weight: 600 }) });
      }
      placeNames(seen.slice().sort((a, b) => b.under - a.under), taken, dt, st.reduce, (x, y) => Math.hypot(x - cx, y - cy) < half - 3);
      for (const p of seen) {                                    // a mark comes and goes with its name: none stands unnamed
        if (p.s.a < 0.01) continue;
        ctx.globalAlpha = p.s.a; ctx.fillStyle = "rgba(3,5,11,0.6)"; ctx.beginPath(); ctx.arc(p.x, p.y, p.under ? 4 : 3.4, 0, TAU); ctx.fill();
        ctx.fillStyle = p.under ? "#eafff2" : "rgba(244,245,247,0.9)"; ctx.beginPath(); ctx.arc(p.x, p.y, p.under ? 3 : 2.2, 0, TAU); ctx.fill();
        if (p.under) { ctx.strokeStyle = rgba(PAL.aurora); ctx.lineWidth = 1.7; ctx.beginPath(); ctx.arc(p.x, p.y, 6.5, 0, TAU); ctx.stroke(); }
        say(ctx, p.q.name, p.x + 10 * p.s.side, p.y, { size: 11.5, weight: p.under ? 600 : 500, align: p.s.side > 0 ? "left" : "right", color: p.under ? "#eafff2" : p.nearby ? "rgb(214,246,226)" : "rgba(244,245,247,0.9)", halo: 4.6, edge: "rgba(3,5,11,0.88)" }); ctx.globalAlpha = 1;
      }
      ctx.restore();
      ctx.strokeStyle = "rgba(255,255,255,0.24)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, half, 0, TAU); ctx.stroke();
      // the read-out steps in five minutes, and the page is written to only when it changes
      const hh = Math.floor(ut), mm = Math.floor((ut - hh) * 12) * 5;
      const read = `Kp <b>${target.toFixed(1)}</b> → |AL| ≈ <b>${Math.round(clamp(shownAL, 10, 780))} nT</b> · <b>${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} UT</b>`;
      if (read !== lastRead) { $("#oval-readout").innerHTML = read; lastRead = read; }
    } });
    readKp();
    kpIn.addEventListener("input", () => { target = +kpIn.value; readKp(); st.redraw(); });
  }

  // the parts with no page in them, for tools/models_gfx_check.js
  window.HXModels = { evenLine, lineMover, farMarks, earthAxes, poleBasis, ovalFrame, nightAlpha, windFlow, confinedDipole, dipoleLine, fillEdge, beltAt, placeNames };

  window.FK.fontsReady().then(() => {
    const b = $("#fig-boundaries2"); if (b) boundaries(b);
    lazy("#fig-t89b", (el) => fieldLines(el).catch(console.error));
    lazy("#fig-belts2", (el) => belts(el).catch(console.error));
    lazy("#fig-oval2", (el) => oval(el).catch(console.error));
  });
})();

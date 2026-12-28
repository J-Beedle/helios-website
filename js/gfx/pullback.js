/* "Explore spacecraft observations together": one pull-back through the views of Helios's HSO, from the all-sky
 * cameras of northern Canada to the inner solar system and back, drawn as you watch.
 *
 * Everything keeps its place in one frame (GSE, with the Earth at the middle) at one scale, so nothing has to be
 * dissolved into anything else: the camera only turns, from the Earth-fixed view over Canada to the one from the north
 * with the Sun to the left, and moves back. The orbits are the missions' own, as Kepler ellipses fitted to NASA's
 * SSCWeb positions of 20 to 23 December 2026 and JPL Horizons' elements (tools/home_orbits.py). The planets use JPL's
 * approximate elements. The boundaries are Lin et al. (2010) and Jelínek et al. (2012) for 2 nPa and an IMF Bz of
 * −3 nT; the belts AE-8; the field lines above the cameras IGRF-14 and T89 (tools/home_lines.js).
 *
 * The clock runs with the scale: 3 minutes to a second over Canada, a day and more to a second at the Sun. Each round
 * takes a whole number of days, so it ends over the same night it began with. */
(function () {
  "use strict";
  const HX = window.HX, { TAU, DEG, clamp, lerp, smooth, M } = HX, H = HX.hso, { COLOR, css } = H;
  const SW = { pd: 2, bz: -3, bt: 5, tilt: 0, mach: 8 }, KP = 2, AU = 23455;
  const EPOCH = Date.UTC(2026, 11, 22), DAY0 = (EPOCH - Date.UTC(2000, 0, 1, 12)) / 864e5, START = 2;       // hours after the epoch at the start of a round
  const LEO = { lat: 57 * DEG, lon: -102 * DEG };             // Helios's LEO view
  const SUN_R = 109.2;                                        // R_E

  // ───────────────────────── the path of the camera ─────────────────────────
  /** Views: seconds, how many Earth radii reach from the middle of the free part of the picture to its edge, and where
   *  the Earth stands in it (−1 to 1). Between them the scale follows a monotone curve in its logarithm. */
  const KEYS = [
    [0, 1.13, 0, 0], [1.6, 1.13, 0, 0],                                     // the cameras
    [7.2, 21, 0.22, -0.22], [9.4, 23, 0.22, -0.22],                         // the magnetosphere
    [12.2, 60, -0.42, -0.14], [13.3, 64, -0.42, -0.14],                     // the Moon
    [15.8, 138, 0.86, -0.04], [17.4, 146, 0.86, -0.04],                     // L1
    [21.6, 1.56 * AU, 0.64, 0], [25.4, 1.66 * AU, 0.60, 0],                 // the inner solar system: quickly there, little lies between
    [33.4, 1.13, 0, 0],
  ];
  const LOOP = 33.4, HZ = 60, NT = Math.round(LOOP * HZ);
  function table() {
    const n = KEYS.length, x = KEYS.map(q => q[0]), y = KEYS.map(q => Math.log(q[1])), d = [], m = [];
    for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
    for (let i = 0; i < n; i++) m.push(i === 0 || i === n - 1 || d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]));   // Fritsch & Carlson's monotone cubic, harmonic slopes
    const L = new Float64Array(NT), raw = new Float64Array(NT);
    for (let q = 0, i = 0; q < NT; q++) {
      const t = q / HZ; while (i < n - 2 && t > x[i + 1]) i++;
      const h = x[i + 1] - x[i], u = (t - x[i]) / h, u2 = u * u, u3 = u2 * u;
      raw[q] = (2 * u3 - 3 * u2 + 1) * y[i] + (u3 - 2 * u2 + u) * h * m[i] + (3 * u2 - 2 * u3) * y[i + 1] + (u3 - u2) * h * m[i + 1];
    }
    const W = 26, g = []; let sum = 0;                         // the corners of the curve's second derivative are rounded, around the loop's end too
    for (let j = -W; j <= W; j++) { const w = Math.exp(-0.5 * (j / 11) ** 2); g.push(w); sum += w; }
    for (let q = 0; q < NT; q++) { let v = 0; for (let j = -W; j <= W; j++) v += g[j + W] * raw[(q + j + NT) % NT]; L[q] = v / sum; }
    // hours to a second at each scale, and the hours run by each moment. The Sun's stretch makes the round whole days
    const R = [[Math.log(1.13), 0.05], [Math.log(8), 0.22], [Math.log(23), 0.7], [Math.log(64), 3.2], [Math.log(146), 7], [Math.log(4000), 20], [Math.log(1.6 * AU), 34]];
    const rate = (l) => { let i = 0; while (i < R.length - 2 && l > R[i + 1][0]) i++; const u = clamp((l - R[i][0]) / (R[i + 1][0] - R[i][0]), 0, 1); return Math.exp(lerp(Math.log(R[i][1]), Math.log(R[i + 1][1]), u)); };
    let near = 0, far = 0;
    const share = (l) => smooth(Math.log(1500), Math.log(20000), l);
    for (let q = 0; q < NT; q++) { const r = rate(L[q]) / HZ, s = share(L[q]); near += r * (1 - s); far += r * s; }
    const days = Math.max(1, Math.round((near + far) / 24)), c = (24 * days - near) / far, hours = new Float64Array(NT + 1), wind = new Float64Array(NT + 1);
    for (let q = 0; q < NT; q++) { const s = share(L[q]); hours[q + 1] = hours[q] + rate(L[q]) * (1 - s + c * s) / HZ; wind[q + 1] = wind[q] + Math.exp(L[q]) / HZ; }
    return { L, hours, wind, rate, days };
  }

  const { dot, cross, unit, mul } = H;
  const TOP = [[-1, 0, 0], [0, 1, 0], [0, 0, 1]];             // right, down, toward: from the north, the Sun to the left
  /** From one view to another by the one turn that joins them, s of the way. */
  function between(A, B, s) {
    if (s <= 0) return A; if (s >= 1) return B;
    const m = (i, j) => B[0][i] * A[0][j] + B[1][i] * A[1][j] + B[2][i] * A[2][j];      // the turn itself, B = m·A, in GSE
    const c = clamp((m(0, 0) + m(1, 1) + m(2, 2) - 1) / 2, -1, 1), w = Math.acos(c), ax = unit([m(2, 1) - m(1, 2), m(0, 2) - m(2, 0), m(1, 0) - m(0, 1)]), cs = Math.cos(w * s), sn = Math.sin(w * s);
    return A.map(v => { const x = cross(ax, v), k = dot(ax, v) * (1 - cs); return v.map((q, i) => q * cs + x[i] * sn + ax[i] * k); });
  }

  // JPL's approximate elements of the planets at J2000 (Standish): a [AU], e, i, L, longitude of perihelion, node [deg]; the mean motion [deg a day]
  const PLANETS = { Mercury: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 4.09233445], Venus: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 1.60213034],
    Mars: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.52402068] };
  const planet = ([a, e, i, L, w, O, n]) => H.orbit([a, e, i * DEG, O * DEG, (w - O) * DEG, (L - w + n * DAY0) * DEG], H.MU_S);

  class Pullback {
    constructor(canvas, view, data, belts) {
      this.canvas = canvas; this.view = view; this.J = data; this.belts = belts; this.T = table(); this.names = H.Names(11.5);
      canvas.parentNode.style.left = "0";                      // the movie before it was shifted under the words; this one finds its own place
      const E = (el, mu) => H.path(H.orbit(el, mu));
      this.near = Object.fromEntries(Object.entries(data.near).map(([k, v]) => [k, E(v.el, k === "Moon" ? H.MU_E + H.MU_M : H.MU_E)]));
      this.lunar = Object.fromEntries(Object.entries(data.lunar).map(([k, v]) => [k, E(v.el, H.MU_M)]));
      this.helio = Object.fromEntries(Object.entries(data.helio).map(([k, v]) => [k, E(v, H.MU_S)]));
      for (const k in PLANETS) this.helio[k] = H.path(planet(PLANETS[k]));
      this.B = H.boundaries(SW, 1500);
      const al = M.starkovAL(KP), at = (m, mlt) => M.starkov(m, mlt, al) * DEG;
      this.oval = [at(0, 12), at(0, 0), at(1, 12), at(1, 0)];
      this.stars = H.stars(data);
      const site = (la, lo) => [Math.cos(la * DEG) * Math.cos(lo * DEG), Math.cos(la * DEG) * Math.sin(lo * DEG), Math.sin(la * DEG)];
      this.cams = data.cams.map(([la, lo, net]) => ({ n: site(la, lo), color: COLOR[net] }));
      this.sunTurn = 0;
      view.onrestore = () => this.stage.redraw();
      this.stage = HX.stage(canvas, { stillAt: 8.8, maxDpr: 3, resize: (st) => this.resize(st), draw: (ctx, w, h, t, dt) => this.frame(ctx, t, dt) });
      window.addEventListener("load", () => this.measure());
      if (document.fonts) document.fonts.ready.then(() => this.measure());
    }

    resize(st) {
      this.st = st;
      this.pace = HX.magView.pace(this.view, Math.min(window.devicePixelRatio || 1, st.w < 700 ? 3 : 2, Math.max(1, Math.sqrt(6.2e6 / (st.w * st.h)))));
      this.view.resize(st.w, st.h, this.pace.dpr);
      this.measure();
    }

    /** The largest part of the picture free of words, beside them or above them. */
    measure() {
      if (!this.st) return;
      const { w: W, h: H_ } = this.st, copy = HX.magView.words(this.canvas, ".copy .eyebrow, .copy h2, .copy p, .copy .kind, .copy .btn, .copy .link"), b = copy.box, head = W < 700 ? 56 : 70;
      const left = [16, head, b[0] - 24, H_ - 20], above = [12, head, W - 12, b[1] - 16], least = (r) => Math.min(r[2] - r[0], r[3] - r[1]);
      let F = least(left) >= least(above) ? left : above, r = least(F) / 2 * 0.97, cy = (F[1] + F[3]) / 2;
      if (F === above && r < 0.4 * W) { r = Math.min(0.42 * W, 260); cy = Math.max((F[1] + F[3]) / 2, head + r * 0.98); }   // a phone: the lower part goes on behind the words, as it did
      this.L = { W, H: H_, F, r, cx: (F[0] + F[2]) / 2, cy, narrow: W < 700, words: copy.list, box: b, wide: (F[2] - F[0]) / 2 / r };
      const nx = F === above ? 20 : Math.max(24, Math.min(65, F[0] + 49)), ny = this.L.narrow ? 84 : F === above ? 118 : H_ - 44;
      Object.assign(this.L, { nx, ny, note: [nx - 4, ny - 42, nx + 160, ny + 10] });   // the scale bar and the date
      // the lines step back behind each line of words, and behind the words as a whole: a boundary that lies level there
      // would read as a rule under a sentence
      this.under = HX.magView.under(copy.list.concat([this.L.note])); this.quiet = H.hushMap(copy.list.concat([[nx, ny - 8, nx + 145, ny + 8]]), W, H_); this.behind = H.hushMap([b], W, H_, 22);
      this.stage.redraw();
    }

    /** The moment t of the round: the scale, the clock and where the Earth is. */
    at(t) {
      const T = this.T, q = ((t % LOOP) + LOOP) % LOOP * HZ, i = Math.floor(q), u = q - i, L = this.L, l = lerp(T.L[i % NT], T.L[(i + 1) % NT], u), v = (T.L[(i + 1) % NT] - T.L[(i + NT - 1) % NT]) * HZ / 2;
      let j = 0, ox = 0, oy = 0;
      if (l > Math.log(KEYS[1][1])) {                          // its place goes with the scale, the same on the way out and on the way in
        const K = [KEYS[1], KEYS[2], KEYS[4], KEYS[6], KEYS[8], KEYS[9]]; while (j < K.length - 2 && l > Math.log(K[j + 1][1])) j++;
        const s = smooth(Math.log(K[j][1]), Math.log(K[j + 1][1]), l); ox = lerp(K[j][2], K[j + 1][2], s); oy = lerp(K[j][3], K[j + 1][3], s);
      }
      const ext = Math.exp(l), wide = lerp(1, Math.min(L.wide, 1.35), smooth(0, 1, Math.abs(ox)));
      return { ext, l, v: Math.abs(v), k: L.r / ext, hours: START + lerp(T.hours[i], T.hours[i + 1], u), wind: lerp(T.wind[i], T.wind[i + 1], u) * 58 / L.r, x: L.cx + ox * L.r * wide, y: L.cy + oy * L.r, in: smooth(0, 0.9, q / HZ) * smooth(LOOP, LOOP - 0.9, q / HZ) };
    }

    frame(ctx, t, dt) {
      const L = this.L, view = this.view; if (!L || view.lost) return;
      if (this.pace.tick(dt)) this.stage.redraw();
      const still = this.stage && this.stage.reduce, C = this.at(t), { ext, l, k, hours } = C, d = hours / 24, day = DAY0 + d, G = H.geoToGSE(day), lon = H.sunLon(day), ecl = H.eclToGSE(lon);
      const win = (a, b, c, e) => smooth(Math.log(a), Math.log(b), l) * (e ? smooth(Math.log(e), Math.log(c), l) : 1);   // how much of a thing is seen at this scale: it comes between a and b, goes between c and e
      const say = still ? 1 : smooth(2.3, 1.1, C.v);           // names wait until the view has nearly come to rest
      const rest = still ? 1 : smooth(0.55, 0.18, C.v);        // the spiral's lines are seen only while the view rests: they would sweep across the picture as it zooms
      const la = LEO.lat, lo = LEO.lon, leo = [mul(G, [-Math.sin(lo), Math.cos(lo), 0]), mul(G, [Math.sin(la) * Math.cos(lo), Math.sin(la) * Math.sin(lo), -Math.cos(la)]), mul(G, [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)])];
      const V = between(leo, TOP, smooth(Math.log(1.3), Math.log(15), l)), flat = smooth(0.86, 0.995, dot(V[2], [0, 0, 1]));
      const field = flat * win(8000, 20000) * rest;            // …and only about the Sun: at L1 the wind carries them across the whole picture several times a second
      const P = (v) => [C.x + dot(v, V[0]) * k, C.y + dot(v, V[1]) * k, dot(v, V[2])], view3 = (v) => [dot(v, V[0]), dot(v, V[1]), dot(v, V[2])];
      const pole = mul(G, H.POLE), sunX = C.x - AU * k, sunR = Math.max(SUN_R * k, lerp(0, clamp(L.r * 0.065, 17, 27), win(2000, 9000)));

      const helioA = win(3500, 12000);
      view.draw({
        earth: [C.x, C.y], k, geo: new Float32Array(V.flatMap(b => [0, 1, 2].map(i => G[i] * b[0] + G[3 + i] * b[1] + G[6 + i] * b[2]))),
        sunDir: view3([1, 0, 0]), pole: view3(pole), mid: view3(unit([-1 + pole[0] * pole[0], pole[0] * pole[1], pole[0] * pole[2]])), oval: this.oval,
        show: [smooth(2.2, 4.2, k), win(0.5, 0.6, 16, 40), flat * win(9, 22) * lerp(0.95, 0.6, helioA), field], sun: [sunX, C.y, sunR > 0.5 && sunX > -9 * sunR ? sunR : 0],
        turn: [(day / 27.27 % 1) * TAU, (d / 27.27 % 1) * TAU], wind: C.wind, time: still ? 0 : t, shock: this.B.B, quiet: L.box,
      });

      ctx.clearRect(0, 0, L.W, L.H);
      H.sky(ctx, this.stars, V, ecl, L.cx, L.cy, L.W, L.H, [C.x, C.y, k > 1 ? k * 1.01 : 0]);
      const nm = this.names, ask = (str, p, color, a, o) => nm.ask(str, p[0], p[1], color, a * say, o);

      // ── the magnetosphere: boundaries, belts, and the Earth left clear in them ──
      const edge = win(3.5, 11, 300, 850); let lines = [], fixed = []; const marks = [];
      if (edge > 0.01) {
        const step = ext > 400 ? 6 : ext > 90 ? 2 : 1, line = (pts) => { const out = []; for (let i = 0; i < pts.length; i += step) { const [x, y] = pts[i]; if (x * k > -L.W * 1.6) out.push([C.x + (x * V[0][0] + y * V[0][1]) * k, C.y + (x * V[1][0] + y * V[1][1]) * k]); } return out; };
        const mp = line(this.B.mp), bs = line(this.B.bs);
        H.fillBoundaries(ctx, mp, bs, edge * flat);
        const bA = win(6, 13, 90, 170);
        if (bA > 0.01) {
          const u = unit(cross(pole, [1, 0, 0])), w = cross(pole, u);
          H.drawBelts(ctx, this.belts, [dot(u, V[0]), dot(u, V[1])], [dot(w, V[0]), dot(w, V[1])], C.x, C.y, k, 0.55 * bA);
        }
        H.earthWindow(ctx, C.x, C.y, k);
        H.strokeBoundaries(ctx, mp, bs, edge * flat, smooth(1.2, 6, k));
        if (edge * flat > 0.25) lines = H.dots(mp, L.W, L.H).concat(H.dots(bs, L.W, L.H));
        if (L.r > 150) fixed = H.curveNames(ctx, mp, bs, edge * flat * say * win(13, 19, 46, 62), [C.x, C.y], k, L, [L.note]);
      }

      // ── over Canada: the cameras' circles, the field lines above them, TRACERS ──
      const gA = win(0.5, 0.6, 5, 13);
      if (gA > 0.01) this.ground(ctx, P, V, G, C, gA, nm, say, k);

      // ── the spacecraft near the Earth ──
      const trail = this.T.rate(l) * 2.6 / 24, away = (p, r = k) => p[2] < 0 && Math.hypot(p[0] - C.x, p[1] - C.y) < r;
      const fly = (name, o, a, opt = {}) => {
        if (a < 0.01) return null;
        const f = opt.place || ((v) => P(ecl(v))), pts = o.loop.map(f), color = COLOR[name], u = opt.unit || k;
        H.drawOrbit(ctx, pts, color, (opt.path ?? 0.42) * a, u, opt.far ? null : (i) => away(pts[i]));
        const n = 12, span = Math.min(trail, o.period * 0.3), tr = [], p = f(o.at(d)), hid = !opt.far && away(p);
        for (let i = 0; i <= n; i++) tr.push(f(o.at(d - span * (1 - i / n))));
        if (!hid) { const w = a * (1 - 0.7 * this.under(p[0], p[1])); H.drawTrail(ctx, tr, color, w * (opt.trail ?? 1)); H.drawCraft(ctx, p, color, w, opt.r || 2.6); if (a > 0.3) marks.push([p[0], p[1], opt.r || 3]); }   // one that flies behind the words steps back
        return hid ? null : p;
      };
      const nearA = { MMS: win(7, 15, 90, 170), "THEMIS A": win(5, 12, 70, 130), "THEMIS D": win(5, 12, 70, 130), "THEMIS E": win(5, 12, 70, 130), Arase: win(2.6, 6, 34, 70), "GOES-18": win(3.6, 8, 42, 80), "GOES-19": win(3.6, 8, 42, 80), SDO: win(3.6, 8, 42, 80) };
      const put = {}; for (const k0 in nearA) put[k0] = fly(k0, this.near[k0], nearA[k0], { path: k0 === "MMS" ? 0.6 : 0.4 });
      if (put.MMS) ask("MMS", put.MMS, COLOR.MMS, win(9, 15, 70, 110), { weight: 600 });
      const nA = L.r > 150 ? win(8, 13, 36, 52) : 0;
      for (const c of ["THEMIS A", "THEMIS E", "THEMIS D", "SDO", "GOES-19", "GOES-18", "Arase"]) if (put[c]) ask(c, put[c], COLOR[c], nA);

      // ── the Moon and L1 ──
      const mA = win(17, 42, 700, 1500);
      if (mA > 0.01) {
        const m = this.near.Moon, mp = m.at(d), p = fly("Moon", m, mA, { path: 0.32, r: Math.max(4, 0.2725 * k), trail: 0.6 }), aA = win(30, 50, 130, 230);
        if (p) ask("Moon", p, COLOR.Moon, win(36, 50, 420, 700), { weight: 600, gap: 2.6 * k + 8 });
        for (const c of ["ARTEMIS P1", "ARTEMIS P2"]) {
          const o = this.lunar[c], q = fly(c, o, aA, { place: (v) => P(ecl(v.map((x, i) => x + mp[i]))), far: true, r: 1.9, trail: 0, path: 0.4 });
          if (q) ask(c, q, COLOR[c], aA * win(34, 50, 90, 120), { slots: c.endsWith("1") ? ["a", "l", "r"] : ["b", "l", "r"], gap: 13 });
        }
      }
      const lA = win(70, 118, 900, 2200);
      if (lA > 0.01) for (const c of ["Wind", "ACE", "IMAP", "SOLAR-1"]) {
        const p = P(this.J.l1[c]); H.drawCraft(ctx, p, COLOR.l1, lA, 2.5); if (lA > 0.3 && k > 0.5) marks.push([p[0], p[1], 3]);
        ask(c, p, COLOR.l1, lA * win(84, 118, 260, 420), { slots: { Wind: ["r", "a", "b", "l"], ACE: ["r", "b", "l"], IMAP: ["a", "r"], "SOLAR-1": ["b", "r"] }[c] });
      }
      if (!L.narrow) {
        const wA = win(84, 118, 420, 900); if (wA > 0.01) { ask("solar wind", [L.F[0] + 0.30 * (L.F[2] - L.F[0]), L.F[1] + 0.13 * (L.F[3] - L.F[1])], [214, 224, 246], 0.85 * wA, { slots: ["r"] }); }
        if (field > 0.01) ask("the Sun's magnetic field", [L.F[0] + 0.52 * (L.F[2] - L.F[0]), L.F[1] + 0.86 * (L.F[3] - L.F[1])], [245, 200, 95], 0.9 * field, { slots: ["r", "l"] });
      }
      if (lA > 0.01) ask("L1", P([236, 2, 0]), COLOR.l1, win(300, 460, 1000, 1700), { slots: ["b", "r"], gap: 13, weight: 600 });

      // ── the inner solar system, about the Sun ──
      const eA = win(170, 700);
      if (eA > 0.01 && AU * k < 4e5) {                          // the Earth's orbit: straight at first, then a circle
        const S = [sunX, C.y], R = AU * k, half = Math.min(Math.PI, 1.2 * Math.hypot(L.W, L.H) / R), pts = [];
        for (let i = 0; i <= 240; i++) { const a = half * (i / 120 - 1); pts.push([S[0] + R * Math.cos(a), S[1] + R * Math.sin(a)]); }
        H.drawOrbit(ctx, pts, COLOR.Earth, 0.42 * eA, half < 3 ? 0 : k);
      }
      if (helioA > 0.01) {
        const s0 = [AU, 0, 0], place = (v) => { const g = ecl(v); return P([g[0] * AU + s0[0], g[1] * AU, g[2] * AU]); }, u = k * AU, slots = ["r", "l", "a", "b"];
        for (const c of ["Mercury", "Venus", "Mars"]) { const p = fly(c, this.helio[c], helioA, { place, far: true, unit: u, r: 3, trail: 0.7, path: 0.36 }); ask(c, p, COLOR[c], win(9000, 20000), { slots }); }
        for (const c of ["Parker SP", "Solar Orbiter", "STEREO-A"]) { const p = fly(c, this.helio[c], helioA, { place, far: true, unit: u, r: 2.6, path: 0.5 }); ask(c, p, COLOR[c], win(9000, 20000), { slots }); }
        if (helioA > 0.3) marks.push([sunX, C.y, sunR]);
        ask("Sun", [sunX, C.y + sunR - 6], [255, 206, 130], win(9000, 20000), { slots: ["b"], weight: 600, gap: 12 });
      }
      const dotA = smooth(4.4, 2.6, k);
      if (dotA > 0.01) { H.drawCraft(ctx, [C.x, C.y], COLOR.Earth, dotA, 3.1); }
      ask("Earth", [C.x, C.y], COLOR.Earth, win(70, 100), { weight: 600, slots: ["b", "r"], gap: Math.max(10, 1.2 * k) });

      H.hush(ctx, this.quiet, L.W, L.H); H.hush(ctx, this.behind, L.W, L.H, 0.5);
      this.readout(ctx, C, still ? 1 : clamp(t * 1.5, 0, 1));
      nm.draw(ctx, dt || 0, L.words.concat([L.note]), [6, L.narrow ? 58 : 66, L.W - 6, L.H - 8], still || !dt, lines.concat(marks), fixed);
    }

    ground(ctx, P, V, G, C, a, nm, say, k) {
      const near = smooth(Math.log(4.5), Math.log(1.6), C.l) * a, reach = Math.sin(3.28 * DEG), low = Math.cos(3.28 * DEG);   // 15° above the horizon, at 110 km
      const lines = smooth(Math.log(1.2), Math.log(1.9), C.l) * smooth(Math.log(14), Math.log(6), C.l);
      if (lines > 0.01) {
        ctx.lineWidth = 1; ctx.lineJoin = "round";
        for (const l of this.J.lines) {
          const pts = l.pts.map(q => P(mul(G, q))), gone = (p) => p[2] < 0 && Math.hypot(p[0] - C.x, p[1] - C.y) < k;
          const S = []; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]; for (let j = 0; j < 4; j++) { const u = j / 4, u2 = u * u, u3 = u2 * u; S.push([0, 1, 2].map(m => 0.5 * (2 * p1[m] + (p2[m] - p0[m]) * u + (2 * p0[m] - 5 * p1[m] + 4 * p2[m] - p3[m]) * u2 + (3 * p1[m] - p0[m] - 3 * p2[m] + p3[m]) * u3))); } } S.push(pts[pts.length - 1]);
          for (const back of [true, false]) {                 // the half beyond the Earth is fainter
            ctx.beginPath(); let pen = false; for (const p of S) { if (gone(p) || p[2] < 0 !== back) { pen = false; continue; } if (pen) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); pen = true; }
            ctx.strokeStyle = css([150, 200, 255], (back ? 0.16 : 0.52) * lines); ctx.stroke();
          }
        }
      }
      let east = null;                                         // the camera farthest to the right, which the name stands beside
      if (near > 0.01) for (const c of this.cams) {
        const g = mul(G, c.n), t = dot(g, V[2]); if (t < 0.08) continue;
        const x = dot(g, V[0]), y = dot(g, V[1]), px = C.x + x * k, py = C.y + y * k, r = reach * k, w = near * smooth(0.08, 0.3, t);
        ctx.beginPath(); ctx.ellipse(C.x + x * k * low, C.y + y * k * low, r, r * t, Math.atan2(y, x) + Math.PI / 2, 0, TAU);
        ctx.fillStyle = css(c.color, 0.13 * w); ctx.fill(); ctx.lineWidth = 0.9; ctx.strokeStyle = css(c.color, 0.7 * w); ctx.stroke();
        const s = 1.9; ctx.fillStyle = css(c.color, w); ctx.fillRect(px - s, py - s, 2 * s, 2 * s);
        if (!east || px > east[0]) east = [px, py];
      }
      if (east) nm.ask("All-sky cameras", east[0], east[1], COLOR.themis, near * say, { slots: ["r"], gap: reach * k + 9 });
      const d = C.hours / 24, ecl = H.eclToGSE(H.sunLon(DAY0 + d)), tA = smooth(Math.log(7), Math.log(3.2), C.l) * C.in;
      if (tA > 0.01) {
        let named = false;
        for (const c of ["TRACERS 1", "TRACERS 2"]) {
          const o = this.near[c], f = (v) => P(ecl(v)), gone = (p) => p[2] < 0 && Math.hypot(p[0] - C.x, p[1] - C.y) < k, pts = o.loop.map(f);
          if (c.endsWith("1")) H.drawOrbit(ctx, pts, COLOR[c], 0.34 * tA, k, (i) => gone(pts[i]));
          const p = f(o.at(d)); if (gone(p)) continue;
          const tr = []; for (let i = 0; i <= 10; i++) tr.push(f(o.at(d - 0.006 * (1 - i / 10)))); if (!gone(tr[0])) H.drawTrail(ctx, tr, COLOR[c], tA);
          H.drawCraft(ctx, p, COLOR[c], tA, 2.6); if (!named) { nm.ask("TRACERS", p[0], p[1], COLOR[c], tA * say); named = true; }
        }
      }
    }

    /** A bar of a round length and the date, low at the left: how large the view is and how fast its clock runs. */
    readout(ctx, C, a) {
      const L = this.L, x = L.nx, y = L.ny;
      const units = [[1, "1 Earth radius"], [10, "10 Earth radii"], [100, "100 Earth radii"], [1000, "1,000 Earth radii"], [0.1 * AU, "0.1 AU"], [AU, "1 AU"]];
      let best = 0; for (let i = 0; i < units.length; i++) if (units[i][0] * C.k < (L.narrow ? 130 : 260)) best = i;
      if (units[best][0] * C.k > (L.narrow ? 130 : 260)) best = 0;
      const T = new Date(EPOCH + Math.round(C.hours * 60 / (C.ext > 60 ? 60 : 5)) * (C.ext > 60 ? 60 : 5) * 6e4), w = Math.min(units[best][0] * C.k, L.narrow ? 150 : 330), two = (v) => String(v).padStart(2, "0");
      ctx.font = `500 11px ${H.MONO}`; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      const put = (s, yy, al) => { ctx.lineJoin = "round"; ctx.strokeStyle = `rgba(5,8,18,${0.6 * a})`; ctx.lineWidth = 3.4; ctx.strokeText(s, x, yy); ctx.fillStyle = `rgba(244,245,247,${al * a})`; ctx.fillText(s, x, yy); };
      put(`${T.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][T.getUTCMonth()]} ${T.getUTCFullYear()}, ${two(T.getUTCHours())}:${two(T.getUTCMinutes())} UT`, y, 0.76);
      // the bar passes from one length to the next as it would grow too long or too short
      ctx.lineWidth = 1.2; ctx.strokeStyle = `rgba(244,245,247,${0.86 * a})`; ctx.beginPath(); ctx.moveTo(x, y - 23); ctx.lineTo(x, y - 17); ctx.lineTo(x + w, y - 17); ctx.lineTo(x + w, y - 23); ctx.stroke();
      put(units[best][1], y - 32, 0.76);
    }
  }

  const canvas = document.getElementById("fig-pullback");
  if (canvas) {
    let begun = false;
    const begin = async () => {
      if (begun) return; begun = true;
      const view = HX.space(canvas); if (!view) return;
      const big = canvas.clientWidth > 700 && canvas.clientHeight * Math.min(window.devicePixelRatio || 1, 2) > 1000;   // the globe is up to 700 points across: a finer map where the screen can show it
      const [data, belts, , earth, sun] = await Promise.all([HX.space.orbits(), H.belts(), window.FK.fontsReady(), HX.space.load("assets/img/earth-equirect.jpg"), HX.space.load("assets/img/sun-map-aia193.jpg")]);
      view.setMap(0, earth); view.setMap(1, sun);
      const fig = window.HeliosPullback = new Pullback(canvas, view, data, belts);
      // the finer map is asked for only once the figure itself is on the screen: it weighs four times the first one
      if (big && "IntersectionObserver" in window) {
        const io = new IntersectionObserver(es => {
          if (!es.some(e => e.isIntersecting)) return;
          io.disconnect();
          HX.space.load("assets/img/earth-equirect-4k.jpg").then(im => { view.setMap(0, im); fig.stage.redraw(); }).catch(() => { /* the first map stays */ });
        }, { threshold: 0.15 });
        io.observe(canvas);
      }
    };
    const go = () => begin().catch(e => console.error("Helios pull-back figure:", e));
    // it is built when its part of the page is a screen away
    if ("IntersectionObserver" in window) { const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: "120% 0px" }); io.observe(canvas); } else go();
  }
})();

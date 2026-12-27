/* The home page's opening figure: the noon–midnight plane seen from dusk, drawn on the GPU (js/gfx/magview.js).
 *
 * The conditions and the model are the ones of js/gfx/hero.js, which is still the figure where a browser has no
 * WebGL 2: 2 nPa, IMF Bz −3 nT, zero dipole tilt and Kp 3; Lin et al. (2010) with the Petrinec & Russell (1996)
 * tail; Jelínek et al. (2012); one flux function for the field and the flow (js/gfx/meridian.js); Starkov's oval.
 *
 * New here: the solar wind's density varies by about a fifth. The boundaries' size follows it as p_d^(−1/6.6), the
 * power both models give for a pressure change (Shue et al. 1998), when the denser or thinner wind reaches the nose.
 * And the spacecraft fly: each on a Kepler orbit of its mission's perigee, apogee and period, turned into this plane.
 * The clocks: a second here is about a minute of the solar wind, and a quarter of an hour of the orbits and of the
 * Earth's turn, which would hardly move otherwise.
 */
(function () {
  "use strict";
  const HX = window.HX, { TAU, DEG, clamp, smooth, rgba, PAL, M } = HX, MV = HX.magView;
  const SW = { pd: 2, bz: -3, bt: 5, tilt: 0, kp: 3, mach: 8 };
  // Earth's rotation axis and prime meridian in GSE at 11:00 UT on 20 March 2016, when the dipole tilt is zero, and
  // the view from dusk with GSM north up (from Helios's export of the Helio Wiki's hero figure)
  const AXIS = [0.002, 0.398, 0.917], PRIME = [0.957, -0.266, 0.114];
  const VIEW = { right: [-1, 0, 0], down: [0, -0.239, -0.971], toward: [0, 0.971, -0.239] };
  const V = 4.2, DX = 13, DPSI = 0.0125, GUST = 0.2;            // the wind on screen [R_E/s]; R_E between its drawn lines; flux between lines; the density's variation
  const HOURS = 0.25;                                          // hours of the orbits and of the Earth's turn to a second
  /** The missions, in Helios's colors: MMS1–4, THEMIS A, D and E, Cluster, the monitors at L1. */
  const MMS = [[235, 235, 235], [237, 120, 33], [18, 140, 102], [79, 168, 237]], THEMIS = [[255, 116, 196], [197, 156, 255], [111, 224, 255]];
  const CLUSTER = [127, 227, 161], L1 = [255, 196, 77], WHITE = [240, 243, 250];

  let inputs = null;
  const modelInputs = () => {
    if (!inputs) {
      const al = M.starkovAL(SW.kp), at = (m, mlt) => M.starkov(m, mlt, al);
      inputs = { thetaD: at(0, 12), thetaN: at(0, 0), oval: [at(0, 12), at(0, 0), at(1, 12), at(1, 0)].map(v => v * DEG), mp: M.linMeridian(SW), bs: M.jelinek(SW.pd, SW.mach) };
    }
    return inputs;
  };
  const scaleFor = (W, H) => Math.min(H / 44, W / 34);
  /** The model's grid covers what the canvas shows, wherever the Earth is put on it and however far the boundaries
   *  have been pushed in. The model is rebuilt only when the grid changes. */
  const gridFor = (W, H) => { const k = scaleFor(W, H) * 0.95; return { x0: Math.max(-70, -Math.ceil(0.42 * W / k) - 3), x1: 22, zmax: Math.min(36, Math.ceil(0.5 * H / k) + 2), h: k < 12.5 ? 0.4 : 0.25 }; };
  const gridKey = (g) => [g.x0, g.zmax, g.h].join();

  /** The latest model build: { key, done: Promise of the model (null if a newer grid replaced it), E once built }. It
   *  is solved in slices, so the page stays responsive. */
  let build = null;
  const MODEL_WAIT = 350;                                      // how long the first picture waits for it once the fonts are in [ms]
  const modelFor = (grid) => {
    const key = gridKey(grid);
    if (build && build.key === key) return build;
    const rec = { key, E: null }, stale = () => build !== rec;
    build = rec;
    rec.done = new Promise((resolve) => setTimeout(resolve, 0))
      .then(() => {
        if (stale()) return null;
        const I = modelInputs(), E = HX.Meridian({ mp: I.mp, bs: I.bs, grid, thetaD: I.thetaD, thetaN: I.thetaN, dPsi: DPSI, dx: DX });
        return E.solveInSlices(520, 40, stale).then((done) => done ? E : null);
      })
      .then((E) => {
        if (!E) return null;
        E.shell = [E.p.psiXd - 2 * DPSI, Math.min(E.dipole(-6.6, 0), E.at(-7, 0))];   // inside these the lines are at rest
        rec.E = E;
        return E;
      });
    rec.done.catch((e) => console.error("Helios hero field model:", e));
    return rec;
  };

  class Hero {
    constructor(canvas, view) {
      this.canvas = canvas; this.view = view; this.E = null; this.fade = 0;
      this.pace = null;
      // apogee toward the Sun and south of its direction for MMS (its first years), down the tail for THEMIS, and a
      // polar orbit for Cluster; the phases keep them apart
      this.craft = [
        { orbit: MV.orbit(1.2, 12, -31, -1), color: WHITE, name: "MMS", t0: 8.6, trail: 2.4, set: MMS.map((c, i) => ({ c, d: [[-4.6, -3.4], [4.4, -4.2], [-0.6, 0.4], [1.6, 5.4]][i] })) },
        ...[0, 1, 2].map((i) => ({ orbit: MV.orbit([1.6, 1.5, 1.4][i], [11.6, 11.9, 12.2][i], 178 + 3 * i, 1), color: THEMIS[i], t0: [9.2, 12.4, 15.4][i], trail: 1.8, path: i === 1, name: i === 1 ? "THEMIS" : null })),
        { orbit: MV.orbit(4, 19.6, 156, 1), color: CLUSTER, name: "Cluster", t0: 17.5, trail: 4.6, set: [[-5, -3], [4.6, -4.4], [-1, 5], [5.4, 3.8]].map(d => ({ c: CLUSTER, d })) },
      ];
      this.follow = HX.hso.Names(12.5, { font: (size, weight) => `${weight} ${size}px "Inter", "Helvetica Neue", Arial, sans-serif`,
        put: (ctx, str, x, y, color, a, size) => { ctx.save(); ctx.globalAlpha = a; MV.label(ctx, str, x, y, { size, color: rgba(color) }); ctx.restore(); } });
      view.onrestore = () => this.stage.redraw();
      this.stage = HX.stage(canvas, { stillAt: 21.3, maxDpr: 3, resize: (st) => this.resize(st), draw: (ctx, w, h, t, dt) => this.frame(ctx, t, dt) });
      window.addEventListener("load", () => this.measure());
      if (document.fonts) document.fonts.ready.then(() => this.measure());
    }

    /** Where the words are, and so where the Earth, the names and the quiet part of the picture go. */
    measure() {
      if (!this.st) return;
      const st = this.st, W = st.w, H = st.h, k = scaleFor(W, H), narrow = W < 700;
      const copy = MV.words(this.canvas, ".copy .eyebrow, .copy h1, .copy .lede, .copy .btn, .copy .link, .copy .hero-try"), rest = MV.words(this.canvas, ".hero-note .kind, .hero-note .link");
      const head = MV.words(this.canvas, ".copy h1").box;
      // the magnetopause's nose stands clear of the headline where the window has room for it
      const ex = narrow ? 0.58 * W : clamp(head[2] + 10.2 * k, 0.58 * W, 0.645 * W), earth = [ex, H * 0.5];
      this.L = { W, H, k, earth, narrow, wide: W >= 1100, quiet: copy.box, quietB: narrow ? undefined : rest.box, words: copy.list.concat(rest.list), P: (x, z, s = 1) => [earth[0] - x * k * s, earth[1] - z * k * s], xLeft: earth[0] / k, xRight: -(W - earth[0]) / k, zTop: earth[1] / k };
      this.under = MV.under(this.L.words);
      this.drawStatic();
      this.stage.redraw();
    }

    resize(st) {
      this.st = st;
      const most = st.w < 700 ? 3 : 2;
      this.pace = MV.pace(this.view, Math.min(window.devicePixelRatio || 1, most, Math.max(1, Math.sqrt(6.2e6 / (st.w * st.h)))));
      this.view.resize(st.w, st.h, this.pace.dpr);
      this.measure();
      const grid = gridFor(st.w, st.h), key = gridKey(grid);
      if (key === this.gridKey) return;
      this.gridKey = key;
      const m = modelFor(grid);
      if (m.E) { this.useModel(m.E); return; }                  // built while the page loaded: the first picture has the lines
      m.done.then((E) => { if (E && this.gridKey === key) { this.useModel(E); this.stage.redraw(); } }).catch(() => {});   // reported in modelFor
    }

    useModel(E) { this.view.setModel(E); this.view.setFlux(this.view.fluxOf(E)); this.E = E; }

    /** The orbits and the names of what stays in its place, drawn once. A name that would lie on the page's words or on
     *  another name is left out. The spacecraft's names go with them (fly). */
    drawStatic() {
      const L = this.L, P = L.P, st = this.st, s = L.k / 20, cv = this.stat || (this.stat = document.createElement("canvas"));
      cv.width = Math.round(st.w * st.dpr); cv.height = Math.round(st.h * st.dpr);
      const ctx = cv.getContext("2d");
      ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
      const quiet = L.narrow ? 0.72 : 0.6;
      for (const c of this.craft) {
        if (c.path === false) continue;
        const pts = [];
        for (let i = 0; i <= 240; i++) { const p = c.orbit.place(TAU * i / 240); pts.push(P(p[0], p[1])); }
        ctx.setLineDash([3, 3.4]); ctx.lineWidth = 0.9;
        for (let i = 0; i < 240; i += 8) {                     // in pieces, each as bright as its place allows
          const m = pts[i + 4], a = 0.4 * (1 - quiet * this.under(m[0], m[1])) * (c.set || c.path ? 1 : 0.45);
          ctx.strokeStyle = rgba(c.color, a); ctx.beginPath();
          for (let j = i; j <= i + 8; j++) ctx.lineTo(pts[j][0], pts[j][1]);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      const fs = clamp(12.5 * s, 11.5, 15), taken = L.narrow ? L.words.concat([L.quiet]) : L.words.slice();   // on a phone not between two lines of words either
      const put = (str, tries, o) => {
        for (const [x, y, align] of tries) {
          const opt = Object.assign({ size: fs, align }, o), b = MV.labelBox(ctx, str, x, y, opt);
          if (b[0] < 6 || b[2] > L.W - 6 || b[1] < (L.narrow ? 70 : 84) || b[3] > L.H - 8 || !MV.clear(b, taken, 9)) continue;
          MV.label(ctx, str, x, y, opt); taken.push(b);
          return;
        }
      };
      const I = modelInputs(), edge = (th, r) => [r * Math.cos(th), r * Math.sin(th)], mpAt = (th) => { let b = I.mp[0]; for (const p of I.mp) { if (Math.atan2(p[1], p[0]) > th) break; b = p; } return b; };
      const shock = (deg, out) => { const p = edge(deg * DEG, M.bsRadius(deg * DEG, I.bs)); return P(p[0] + out, p[1]); };
      const pause = (deg, dx, dz) => { const p = mpAt(deg * DEG); return P(p[0] + dx, p[1] + dz); };
      put("Bow shock", [66, 60, 54, 72].map(d => [...shock(d, 1.1), "right"]), { color: rgba(PAL.shock, 0.82) });
      put("Magnetopause", [[96, -1.0, 1.5], [100, -1.0, 1.5], [90, -1.0, 1.5]].map(q => [...pause(...q), "right"]).concat([[...pause(97, -1.6, -1.7), "left"]]), { color: "rgba(205,222,255,0.88)" });
      put("Earth", [[...P(0, 1.75), "center"], [...P(0, -1.85), "center"]], { color: "rgba(255,255,255,0.88)" });
      if (!L.narrow) {
        put("Plasma sheet", [[...P(Math.max(-19, L.xRight + 4), -2.7), "center"]], { color: "rgba(255,184,128,0.8)" });
        put("Solar wind", [[...P(29, Math.min(L.zTop - 6.5, 14.5)), "left"], [...P(L.xLeft - 4, 15.5), "left"]], { color: rgba(PAL.wind, 0.74) });
      }
      const y1 = L.narrow ? Math.max(106, L.H * 0.13) : L.H * 0.2, b = [16, y1 - 8, 74, y1 + 8];   // the way to L1, far off the picture's edge
      if (MV.clear(b, taken, 8)) {
        HX.arrow(ctx, [22, y1], -1, 0, 4, rgba(L1, 0.9));
        MV.label(ctx, "to L1", 33, y1, { size: fs * 0.94, color: rgba(L1, 0.88) }); taken.push(b);
      }
      this.fixed = taken.filter(r => !L.words.includes(r)).concat([[...P(1.2, 1.2), ...P(-1.2, -1.2)]]); this.fs = fs;
    }

    frame(ctx, t, dt) {
      const L = this.L, E = this.E, view = this.view, still = this.stage && this.stage.reduce;
      if (!L || view.lost) return;
      if (this.pace.tick(dt)) this.stage.redraw();
      ctx.clearRect(0, 0, L.W, L.H);
      if (!E) { this.names(ctx, 1); return; }
      this.fade = still ? 1 : Math.min(1, this.fade + (dt || 1 / 60) * 1.4);
      const wind = V * t, since = (wind / DX) % 1 * DX / V, rho = MV.gust(E.tauX - wind, GUST), size = Math.pow(rho, -1 / 6.6);
      const pulse = still ? 0.4 : smooth(0, 0.16, since) * Math.exp(-since / 0.75);   // a line has just reconnected at the nose
      const I = modelInputs(), hours = t * HOURS;
      view.draw({
        earth: L.earth, k: L.k, size, psiXd: E.p.psiXd, psiXn: E.p.psiXn, dPsi: DPSI, e0: E.p.e0, shell: E.shell,
        phase: (wind / DX) % 1, wind, gust: GUST, tail: [-5.2, -999, 0, 0], blob: [0, 1, 0, pulse],
        quiet: L.quiet, quietB: L.quietB, hush: L.narrow ? [0.62, 0.72] : [0.6, 0.72],
        geo: MV.geo(VIEW, AXIS, PRIME, still ? 0 : hours / 23.934 * TAU), oval: I.oval, glow: [0.35 + 0.45 * pulse, 0.62, this.fade, 1], fine: L.narrow ? 0 : 1,
      });
      // the Sun's field points south where the wind is undisturbed: arrowheads ride on the lines up to the shock
      for (let m = -9; m <= 1; m++) {
        const x = ((E.cfg.xRef ?? 60) - E.tauX - ((wind / DX) % 1 + m) * DX) * size;
        for (const z of [0.6 * L.zTop, -0.62 * L.zTop]) {
          const th = Math.atan2(Math.abs(z), x), gap = Math.hypot(x, z) - E.rBS(th) * size, q = L.P(x, z);
          const a = 0.92 * this.fade * smooth(0.5, 2.4, gap) * (1 - 0.7 * this.under(q[0], q[1]));
          if (q[0] > -8 && q[0] < L.W && a > 0.02) HX.arrow(ctx, q, 0, 1, 4.6 * L.k / 20, rgba(PAL.imf, a));
        }
      }
      this.names(ctx, this.fade);
      this.fly(ctx, hours, this.fade, still || !dt ? 0 : dt);
    }

    names(ctx, a) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = a; ctx.drawImage(this.stat, 0, 0); ctx.restore();
    }

    /** The spacecraft with the last hours of their paths behind them, each mission's name beside its own. */
    fly(ctx, hours, a, dt) {
      const L = this.L, s = clamp(L.k / 20, 0.62, 1.2), quiet = L.narrow ? 0.6 : 0.35, marks = [];
      ctx.lineCap = "round";
      for (const c of this.craft) {
        const at = (h) => { const p = c.orbit.at(h); return L.P(p[0], p[1]); }, h = c.t0 + hours, q = at(h), dim = a * (1 - quiet * this.under(q[0], q[1])), N = 14;
        for (let i = 0, p = at(h - c.trail); i < N; i++) {
          const n = at(h - c.trail * (1 - (i + 1) / N));
          ctx.strokeStyle = rgba(c.color, 0.62 * dim * ((i + 1) / N) ** 1.5); ctx.lineWidth = (0.7 + 0.8 * i / N) * s;
          ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(n[0], n[1]); ctx.stroke();
          p = n;
        }
        const set = c.set ? c.set.map(o => ({ c: o.c, p: [q[0] + o.d[0] * s, q[1] + o.d[1] * s] })) : [{ c: c.color, p: q }];
        if (c.set) {
          ctx.beginPath();
          for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) { ctx.moveTo(...set[i].p); ctx.lineTo(...set[j].p); }
          ctx.lineWidth = 0.6 * s; ctx.strokeStyle = rgba(c.color, 0.34 * dim); ctx.stroke();
        }
        marks.push([q[0], q[1], c.set ? 8 * s : 4 * s]);
        if (c.name) this.follow.ask(c.name, q[0], q[1], c.label || c.color, a, { size: this.fs, gap: (c.set ? 13 : 9) * s, slots: ["r", "l", "a", "b", "ra", "la", "rb", "lb"] });
        for (const o of set) {
          const r = (c.set ? 1.75 : 2.1) * s, g = ctx.createRadialGradient(o.p[0], o.p[1], 0, o.p[0], o.p[1], 3.6 * r);
          g.addColorStop(0, rgba(o.c, 0.5 * dim)); g.addColorStop(1, rgba(o.c, 0));
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(o.p[0], o.p[1], 3.6 * r, 0, TAU); ctx.fill();
          ctx.fillStyle = rgba(o.c, dim); ctx.beginPath(); ctx.arc(o.p[0], o.p[1], r, 0, TAU); ctx.fill();
        }
      }
      ctx.lineCap = "butt";
      this.follow.draw(ctx, dt, L.words, [6, L.narrow ? 70 : 84, L.W - 6, L.H - 8], !dt, marks, this.fixed);
    }
  }

  window.HeliosHero = {
    /** Starts building the field model for the canvas's present size. The page calls it before it waits for its
     *  fonts, so the model is ready for the first picture. */
    prepare(canvas) {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      return w && h ? modelFor(gridFor(w, h)) : null;
    },
    async start(canvas) {
      const m = this.prepare(canvas), view = MV(canvas);
      if (!view) return null;                                   // (js/gfx/switch.js has asked for WebGL 2 already)
      // On a slow phone the model can take over a second, and the Earth should not wait for it: past MODEL_WAIT the
      // figure starts without lines and they come in when the model is done.
      const model = m && Promise.race([m.done.catch(() => null), new Promise((r) => setTimeout(r, MODEL_WAIT))]);
      await Promise.all([MV.pictures(view), model]);
      return (this.figure = new Hero(canvas, view));
    },
    /** The model build under way or finished (a promise that never rejects), or null when none was asked for. The
     *  reconnection figure waits for it before it builds its own, so the two do not take turns. */
    building() { return build ? build.done.catch(() => null) : null; },
  };
})();

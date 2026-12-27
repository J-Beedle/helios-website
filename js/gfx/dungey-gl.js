/* The reconnection section's figure on the GPU: the loop of js/gfx/dungey.js, whose clockwork, flux function and state
 * it uses unchanged, drawn by js/gfx/magview.js. What it adds to the drawing:
 *
 * - The aurora can be followed. The northern polar cap is drawn from above in a corner of a wide window: the open
 *   field's feet (violet) spread as the lobes fill and shrink as the tail closes, since the same Ψ sets both. The
 *   oval's poleward edge is the open–closed boundary, and at breakup its night side brightens before midnight and
 *   grows poleward (Akasofu 1964).
 * - The lines change color smoothly as they reconnect, and nothing flashes: the X-line glows as it forms, brighter
 *   while it reconnects.
 */
(function () {
  "use strict";
  const HX = window.HX, D = HX.dungey, MV = HX.magView, { TAU, DEG, clamp, smooth, rgba, PAL } = HX;
  const { T, DX, DPSI, V, PHI_D } = D;

  class DungeyGL extends D.Figure {
    constructor(canvas, view) {
      super(canvas, null);
      this.view = view; this.F = null; this.x = { x: D.X_NEAR, psi: 0.12, on: 0, act: 0, open: 0.106 };
      view.onrestore = () => this.stage.redraw();
    }

    get maxDpr() { return 3; }

    layout(W, H) {
      const L = super.layout(W, H), narrow = W < 700;
      const copy = MV.words(this.canvas, ".copy .eyebrow, .copy h2, .copy p, .copy .btn, .copy .link");
      return Object.assign(L, { narrow, quiet: narrow ? [copy.box[0], copy.box[1] - 16, copy.box[2], copy.box[3]] : copy.box, words: copy.list, under: MV.under(copy.list),
        cap: W >= 1100 && H >= 640 ? { r: clamp(0.112 * H, 78, 128), edge: 38 * DEG } : null });
    }

    resize(st) {
      this.pace = MV.pace(this.view, Math.min(window.devicePixelRatio || 1, st.w < 700 ? 3 : 2, Math.max(1, Math.sqrt(6.2e6 / (st.w * st.h)))));
      this.view.resize(st.w, st.h, this.pace.dpr);
      super.resize(st);
      const L = this.L;
      if (L.cap) { L.cap.x = L.W - 64 - L.cap.r; L.cap.y = L.H - 52 - L.cap.r; }
    }

    drawStatic() {}
    makeStreaks() { return null; }                              // the shader's

    frame(ctx, t, dt) {
      const L = this.L, view = this.view, still = this.stage && this.stage.reduce, u = ((t % T) + T) % T, S = D.stateAt(u);
      if (!L || !view || view.lost) return;
      if (this.pace.tick(dt)) this.stage.redraw();
      ctx.clearRect(0, 0, L.W, L.H);
      const E = this.E;
      if (!E) return;
      if (this.shown !== E) { this.shown = E; this.F = view.fluxOf(E); view.setModel(E); this.x.on = 0; }
      this.fade = still ? 1 : Math.min(1, this.fade + (dt || 1 / 60) * 1.4);
      this.apply(S);
      // the field follows the changing boundary values by a few sweeps a frame
      E.relax(still ? 60 : 8, 1.86); E.compose();
      view.setFlux(view.fluxOf(E, this.F));
      // The near-Earth X-line, where the field has one. What is drawn of it follows with a lag of a tenth of a second,
      // so nothing comes or goes at once.
      const nX = this.nearX(), X = this.x, k = still ? 1 : 1 - Math.exp(-(dt || 1) / 0.12), strong = nX ? clamp(nX[2] / (0.5 * DPSI), 0, 1) : 0;
      if (nX) { if (X.on < 0.02) { X.x = nX[0]; X.psi = nX[1]; } X.x += k * (nX[0] - X.x); X.psi += k * (nX[1] - X.psi); }
      X.on += k * (strong - X.on); X.act += k * (S.act * strong - X.act);
      X.open += k * ((nX && S.phase >= 2 ? nX[1] : S.target) - X.open);
      // the lattice of drawn values rides up at the cap's convection rate; the lines of the solar wind and Earth's are one set
      const Win = PHI_D * t - S.d / 2, c0 = ((Win / DPSI) % 1 + 1) % 1, phase = ((c0 - S.psiXd / DPSI) % 1 + 1) % 1, since = phase * DX / V;
      const pulse = still ? 0.4 : smooth(0, 0.16, since) * Math.exp(-since / 0.75);
      const cut = ((((Win - X.psi) / DPSI) % 1) + 1) % 1, beat = still ? 0.6 : smooth(0, 0.12, cut) * Math.exp(-cut / 0.4);   // each line as the tail's X-line cuts it
      const rate = clamp(S.phiN / PHI_D / 2.7, 0, 1), xO = S.xc - S.sRel - D.L_P / 2;
      const day = Math.asin(Math.sqrt(-S.psiXd)), night = Math.asin(Math.sqrt(clamp(X.open, 0.01, 0.4)));
      const grown = smooth(D.marks[2] - 0.2, D.marks[2] + 3.2, u), wane = 1 - smooth(D.marks[3], T - 1.2, u);
      const breakup = [1.15 * Math.max(0.5 * smooth(D.marks[1] + 0.6, D.marks[2], u) * (1 - grown), smooth(D.marks[2] - 0.2, D.marks[2] + 0.8, u)) * wane, grown, 1];
      this.breakup = breakup;
      const cap = L.cap;
      view.draw({
        earth: L.earth, k: L.k, size: 1, psiXd: S.psiXd, psiXn: X.open, dPsi: DPSI, e0: E.p.e0, shell: [D.PSI_DS, D.PSI_NS], psiX: X.psi, thin: S.thin + 0.6 * S.thick,
        phase, wind: V * t, gust: 0, tail: [-5.2, X.x, X.on, X.act * (0.72 + 0.4 * beat)],
        blob: [xO, D.L_P * 0.52, S.phase === 1 ? S.cut : S.phase === 2 ? 1 : 0, pulse],
        quiet: L.quiet, quietB: this.panelBox, hush: L.narrow ? [0.8, 0.86] : [0.55, 0.66],
        geo: MV.geo(D.VIEW_GSE, D.AXIS, D.PRIME, still ? 0 : t * (D.CLOCK / 86164) * TAU),
        oval: [day, night, day + 2.2 * DEG, night + (3 + 1.5 * rate) * DEG], glow: [0.42 + 0.4 * pulse, 0.3 + 0.5 * rate, this.fade, 0.8], fine: L.narrow ? 0 : 1,
        breakup, cap: cap ? [cap.x, cap.y, cap.r, cap.edge] : undefined,
      });
      this.marks(ctx, t, S, phase, xO);
      this.drawPanel(ctx, u, S);
    }

    /** What rides on the picture: arrowheads for the Sun's field, and names. */
    marks(ctx, t, S, phase, xO) {
      const L = this.L, E = this.E, X = this.x, a = this.fade, s = Math.max(0.8, L.k / 16), fs = L.narrow ? 11.5 : 12.5;
      for (let m = -9; m <= 1; m++) {
        const x = 60 - E.tauX - (phase + m) * DX, z = L.zTop * (L.narrow ? 0.62 : 0.66), gap = Math.hypot(x, z) - E.rBS(Math.atan2(z, x)), q = L.P(x, z), al = 0.92 * a * smooth(0.5, 2.4, gap);
        if (q[0] > -8 && q[0] < L.W && al > 0.02) HX.arrow(ctx, q, 0, 1, 4.4 * s, rgba(PAL.imf, al));
      }
      const put = (str, x, z, color, al, align = "center") => {
        const q = L.P(x, z), o = { size: fs, align, color };
        if (al < 0.02) return;
        const b = MV.labelBox(ctx, str, q[0], q[1], o);
        if (b[0] < 6 || b[2] > L.W - 6 || !MV.clear(b, L.words, 8)) return;
        ctx.globalAlpha = al; MV.label(ctx, str, q[0], q[1], o); ctx.globalAlpha = 1;
      };
      if (!L.narrow) {
        for (const z of [12.6, -12.6]) put("Lobe", -15.5, z, rgba(PAL.open, 0.95), 0.9 * a);
        put("Plasma sheet", -12.5, -3.9, "rgba(255,184,128,0.85)", 0.9 * a);
      }
      put("X-line", X.x, -2.5, rgba([255, 214, 160], 0.95), a * smooth(0.5, 0.95, X.on));
      const show = S.phase === 1 ? smooth(0.6, 1, S.cut) : S.phase === 2 ? smooth(L.xRight + 2.5, L.xRight + 7, xO) : 0;
      put("Plasmoid", xO, -4.7, rgba(PAL.loose, 0.95), a * show);
      if (L.cap) {
        const c = L.cap, y = c.y - c.r - 34, F = D.GWB * (D.OPEN0 + S.d);
        const o = { size: 12, align: "center", color: "rgba(244,245,247,0.95)" };
        ctx.globalAlpha = a;
        MV.label(ctx, "The northern polar cap", c.x, y, o);
        MV.label(ctx, `open flux ${F.toFixed(2)} GWb`, c.x, y + 17, { ...o, size: 11.5, color: "rgba(244,245,247,0.82)" });
        ctx.globalAlpha = 1;
      }
    }

    /** Which phase is running, in words, and the loop as a line of four parts with the clock. */
    drawPanel(ctx, u, S) {
      const L = this.L, a = this.fade, ph = D.PHASES[S.phase], x1 = L.W - (L.wide ? 64 : 20), y0 = L.wide ? 112 : 80, m = D.marks;
      const bw = L.wide ? 270 : 150, bx = x1 - bw, by = y0 + (L.wide ? 46 : 20);
      this.panelBox = [x1 - (L.wide ? 440 : 170), y0 - 14, x1, by + (L.wide ? 24 : 8)];
      // a phase's words come in as it starts
      const at = u - m[S.phase], rise = this.stage.reduce ? 1 : smooth(0, 0.5, at) * smooth(0, 0.35, m[S.phase + 1] - u);
      ctx.globalAlpha = a * rise;
      MV.label(ctx, ph[0], x1, y0, { size: L.wide ? 16 : 14, weight: 600, align: "right", color: "rgba(244,245,247,0.96)" });
      if (L.wide) MV.label(ctx, ph[1], x1, y0 + 23, { size: 13, align: "right", color: "rgba(244,245,247,0.8)" });
      ctx.globalAlpha = a;
      for (let i = 0; i < 4; i++) {
        const l = bx + bw * m[i] / T + (i ? 1.5 : 0), r = bx + bw * m[i + 1] / T - (i < 3 ? 1.5 : 0), f = clamp((u - m[i]) / (m[i + 1] - m[i]), 0, 1);
        ctx.fillStyle = "rgba(244,245,247,0.22)"; ctx.fillRect(l, by, r - l, 2);
        ctx.fillStyle = "rgba(244,245,247,0.85)"; ctx.fillRect(l, by, (r - l) * f, 2);
      }
      if (L.wide) {
        const mins = Math.round(u * D.CLOCK / 60 / 5) * 5, hh = Math.floor(mins / 60), mm = String(mins % 60).padStart(2, "0");
        MV.label(ctx, `${hh} h ${mm} min`, x1, by + 17, { size: 11.5, mono: true, align: "right", color: "rgba(244,245,247,0.6)" });
      }
      ctx.globalAlpha = 1;
    }
  }

  const canvas = document.getElementById("fig-dungey"), view = canvas && MV(canvas);
  if (view) {
    Promise.all([window.FK.fontsReady(), MV.pictures(view)]).then(() => { window.HeliosDungey = new DungeyGL(canvas, view); }).catch(e => console.error("Helios reconnection figure:", e));
  }
})();

/* The fleet, drawn as you watch: Helios's magnetosphere view from the north, the Sun to the left, from 22:34 UT on
 * 11 July 2017, when MMS met the electron diffusion region in the magnetotail that Torbert et al. (2018) reported. Each
 * spacecraft flies the Kepler orbit nearest its own positions of those days (tools/home_orbits.py fits them to better
 * than 0.02 Earth radii); one second here is 20 minutes. The magnetopause (Lin et al. 2010) and the bow shock (Jelínek et
 * al. 2012) are for the solar wind OMNI has at 22:34 UT, 1.64 nPa and an IMF Bz of −0.5 nT, and for the dipole's tilt of
 * 22.6° at that minute. They stay as they are. */
(function () {
  "use strict";
  const HX = window.HX, { DEG, clamp, M } = HX, H = HX.hso, { COLOR, unit, mul } = H;
  const SW = { pd: 1.64, bz: -0.5, bt: 3, tilt: 22.6 * DEG, mach: 8.2 };
  const T0 = Date.UTC(2017, 6, 11, 22), DAY0 = (T0 - Date.UTC(2000, 0, 1, 12)) / 864e5, START = 34.05 / 60, RATE = 1 / 3;   // the orbits' epoch; 22:34:03 UT; hours to a second
  const SUNWARD = 14.6, TAILWARD = 26;                        // the bow shock's nose and MMS's apogee [Earth radii]
  const V = [[-1, 0, 0], [0, 1, 0], [0, 0, 1]];               // right, down, toward
  const NAMED = [["MMS", "MMS", 600], ["THEMIS E", "THEMIS E"], ["THEMIS D", "THEMIS D"], ["THEMIS A", "THEMIS A"], ["RBSP-A", "RBSP-A"], ["RBSP-B", "RBSP-B"], ["GOES-16", "GOES-16"], ["Arase", "Arase"], ["SDO", "SDO"], ["Geotail", "Geotail"]];
  const AROUND = ["r", "l", "a", "b", "rb", "lb", "ra", "la"];   // where a name may stand about its mark
  const colorOf = (n) => COLOR[n.startsWith("Cluster") ? "Cluster" : n.startsWith("RBSP") ? "RBSP" : n.startsWith("GOES") ? "GOES-18" : n];

  class Fleet {
    constructor(canvas, view, data) {
      this.canvas = canvas; this.view = view; this.names = H.Names(11.5); this.stars = H.stars(data);
      this.craft = Object.entries(data.event.near).map(([name, v]) => ({ name, color: colorOf(name), ...H.path(H.orbit(v.el, H.MU_E), 220) }));
      this.B = H.boundaries(SW, 200);
      const al = M.starkovAL(2), at = (m, mlt) => M.starkov(m, mlt, al) * DEG;
      this.oval = [at(0, 12), at(0, 0), at(1, 12), at(1, 0)];
      view.onrestore = () => this.stage.redraw();
      this.stage = HX.stage(canvas, { stillAt: 0, maxDpr: 3, resize: (st) => this.resize(st), draw: (ctx, w, h, t, dt) => this.frame(ctx, t, dt) });
      window.addEventListener("load", () => this.measure());
      if (document.fonts) document.fonts.ready.then(() => this.measure());
    }
    resize(st) {
      this.st = st;
      this.pace = HX.magView.pace(this.view, Math.min(window.devicePixelRatio || 1, st.w < 700 ? 3 : 2, Math.max(1, Math.sqrt(6.2e6 / (st.w * st.h)))));
      this.view.resize(st.w, st.h, this.pace.dpr);
      this.measure();
    }
    /** The view lies where Helios's picture of it lay before this one was drawn: the Earth at a third of the width, the
     *  tail behind the words, so that MMS's orbit runs on under them. On an upright screen it fills the width above the
     *  words and goes on under them. */
    measure() {
      if (!this.st) return;
      const { w: W, h: H_ } = this.st, copy = HX.magView.words(this.canvas, ".copy .eyebrow, .copy h2, .copy p, .copy .kind, .copy .btn, .copy .link"), rest = HX.magView.words(this.canvas, ".carousel .carousel-head .eyebrow");
      const b = copy.box, floor = rest.list.length ? rest.box[1] - 14 : H_, beside = b[0] > 0.3 * W, head = W < 700 ? 62 : 70;
      let k, x, y;
      if (beside) {
        const h = Math.min(window.innerHeight, 0.69 * W); k = Math.max(0.02956 * h, 14); x = Math.max(0.6284 * k / 0.02956 - 0.04 * W, SUNWARD * k + 8); y = Math.max(0.4811 * window.innerHeight, head + 11.4 * k);
      } else { k = 0.97 * W / (SUNWARD + TAILWARD); x = 0.015 * W + SUNWARD * k; y = head + 12.2 * k; }
      this.L = { W, H: H_, bottom: beside ? floor : H_, narrow: W < 700, k, x, y, words: copy.list.concat(rest.list), box: b };
      const nx = !beside || !rest.list.length ? 20 : rest.box[0], ny = !beside ? (W < 700 ? 74 : 84) : Math.min(this.L.bottom - 50, H_ - 44);
      Object.assign(this.L, { nx, ny, note: [nx - 4, ny - 9, nx + 160, ny + 9] });   // the date
      this.under = HX.magView.under(this.L.words.concat([this.L.note])); this.quiet = H.hushMap(copy.list.concat([this.L.note]), W, H_);
      const L = this.L, q = (pts) => pts.filter(p => p[0] * k > -W * 1.3).map(([x, y]) => [L.x - x * k, L.y + y * k]);
      this.mp = q(this.B.mp); this.bs = q(this.B.bs); this.faint = {}; this.edges = H.dots(this.mp, W, H_).concat(H.dots(this.bs, W, H_));
      this.stage.redraw();
    }
    frame(ctx, t, dt) {
      const L = this.L, view = this.view; if (!L || view.lost) return;
      if (this.pace.tick(dt)) this.stage.redraw();
      const still = this.stage && this.stage.reduce, hours = START + RATE * t, d = hours / 24, day = DAY0 + d, G = H.geoToGSE(day), ecl = H.eclToGSE(H.sunLon(day)), k = L.k, P = (v) => [L.x - v[0] * k, L.y + v[1] * k, v[2]], pole = mul(G, H.POLE), v3 = (v) => [-v[0], v[1], v[2]];
      view.draw({ earth: [L.x, L.y], k, geo: new Float32Array(V.flatMap(b => [0, 1, 2].map(i => G[i] * b[0] + G[3 + i] * b[1] + G[6 + i] * b[2]))), sunDir: [-1, 0, 0], pole: v3(pole), mid: v3(unit([-1 + pole[0] * pole[0], pole[0] * pole[1], pole[0] * pole[2]])), oval: this.oval,
        show: [1, 1, 0.95, 0], wind: 58 / k * t, time: still ? 0 : t, shock: this.B.B, quiet: L.box });
      ctx.clearRect(0, 0, L.W, L.H);
      H.sky(ctx, this.stars, V, ecl, L.x, L.y, L.W, L.H, [L.x, L.y, k * 1.01]);
      H.fillBoundaries(ctx, this.mp, this.bs, 1);
      H.earthWindow(ctx, L.x, L.y, k);
      H.strokeBoundaries(ctx, this.mp, this.bs, 1);
      let mms = [];
      const taken = [], marks = [], nm = this.names, at = {}, away = (p) => p[2] < 0 && Math.hypot(p[0] - L.x, p[1] - L.y) < k;
      for (const c of this.craft) {
        const pts = c.loop.map(v => P(ecl(v))); if (c.name === "MMS") mms = pts;
        H.drawOrbit(ctx, pts, c.color, c.name === "MMS" ? 0.62 : c.name.startsWith("Cluster") && c.name !== "Cluster 1" ? 0.2 : 0.42, 0, (i) => away(pts[i]));
      }
      for (const c of this.craft) {
        const p = P(ecl(c.at(d))), span = Math.min(1.1, c.period * 24 * 0.12) / 24, tr = []; at[c.name] = p; if (away(p)) continue;
        for (let i = 0; i <= 14; i++) tr.push(P(ecl(c.at(d - span * (1 - i / 14)))));
        const a = 1 - (c.name === "MMS" && !L.narrow ? 1 : 0.7) * this.under(p[0], p[1]);   // one that flies behind the words steps back; MMS is drawn there below
        H.drawTrail(ctx, tr, c.color, a); H.drawCraft(ctx, p, c.color, a, c.name === "MMS" ? 3 : 2.5);
        taken.push(H.boxAt(p, 8, 8)); marks.push([p[0], p[1], 3]);
      }
      H.hush(ctx, this.quiet, L.W, L.H, 0.5);
      // MMS's orbit goes on under the words: enough to be followed with the eye, too little to disturb the reading
      if (!L.narrow) H.drawOrbit(ctx, mms, COLOR.MMS, 0.95, 0, (i) => mms[i][0] < L.box[0] - 6 || mms[i][0] > L.box[2] + 6 || mms[i][1] < L.box[1] || mms[i][1] > L.box[3]);
      // MMS flies on behind the words, faint; its name goes with it wherever the words leave room for one, and stands nowhere else
      if (!L.narrow && at.MMS && this.under(at.MMS[0], at.MMS[1]) > 0) H.drawCraft(ctx, at.MMS, COLOR.MMS, 0.5 * this.under(at.MMS[0], at.MMS[1]), 3);
      // the boundaries' names keep their places and give way while a spacecraft passes over them
      const crossed = (str, boxes) => { const a = this.faint[str] ?? 1, hit = boxes.some(b => taken.some(r => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1])); return (this.faint[str] = still || !dt ? (hit ? 0 : 1) : clamp(a + (hit ? -5 : 2) * dt, 0, 1)); };
      const fixed = H.curveNames(ctx, this.mp, this.bs, 1, [L.x, L.y], k, L, [L.note], crossed).concat([H.boxAt([L.x, L.y], 2.1 * k, 2.1 * k)]);
      const four = [1, 2, 3, 4].map(i => at["Cluster " + i]), mid = [0, 1, 2].map(i => four.reduce((s, p) => s + p[i], 0) / 4), wide = Math.max(...four.map(p => Math.hypot(p[0] - mid[0], p[1] - mid[1])));
      nm.ask("Cluster", mid[0], mid[1], COLOR.Cluster, 1, { gap: 10 + wide });
      for (const [c, str, weight] of NAMED) if (at[c] && !away(at[c])) {
        const [px, py] = at[c], u = this.under(px, py);
        nm.ask(str, px, py, colorOf(c), 1 - 0.45 * u, { weight, gap: 10, slots: c === "MMS" && u > 0 && !L.narrow ? [...AROUND, "R"] : AROUND });   // a name goes with its mark: behind the words both step back
      }
      const T = new Date(T0 + Math.floor(hours * 12) * 3e5), two = (v) => String(v).padStart(2, "0"), date = `${T.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][T.getUTCMonth()]} ${T.getUTCFullYear()}, ${two(T.getUTCHours())}:${two(T.getUTCMinutes())} UT`;
      const x = L.nx, y = L.ny; ctx.font = `500 11px ${H.MONO}`; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(5,8,18,0.6)"; ctx.lineWidth = 3.4; ctx.strokeText(date, x, y); ctx.fillStyle = "rgba(244,245,247,0.74)"; ctx.fillText(date, x, y);
      nm.draw(ctx, dt || 0, L.words.concat([L.note]), [6, L.narrow ? 58 : 66, L.W - 6, L.bottom - 6], still || !dt, marks.concat(this.edges), fixed);
    }
  }

  const canvas = document.getElementById("fig-fleet");
  if (canvas) {
    let begun = false;
    const begin = async () => {
      if (begun) return; begun = true;
      const view = HX.space(canvas); if (!view) return;
      const [data, , earth] = await Promise.all([HX.space.orbits(), window.FK.fontsReady(), HX.space.load("assets/img/earth-equirect.jpg")]);
      view.setMap(0, earth);
      window.HeliosFleet = new Fleet(canvas, view, data);
    };
    const go = () => begin().catch(e => console.error("Helios fleet figure:", e));
    if ("IntersectionObserver" in window) { const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: "120% 0px" }); io.observe(canvas); } else go();
  }
})();

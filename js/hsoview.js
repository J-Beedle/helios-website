/* The demo's HSO view, drawn the way Helios draws its Magnetosphere rung (MMSTrackerMac/Hero/SITLOrbitView.swift,
 * HeroOrbitCanvas, and MMSTrackerCore's MagnetosphereModel): the same projection and framing, the Lin et al. (2010)
 * magnetopause with the Petrinec & Russell (1996) tail and the Jelínek et al. (2012) bow shock from OMNI at each
 * minute, the fleet from Helios's own ephemeris cache for the event, the star sky, and the app's markers, captions,
 * rulers and insets. The field topology is the demo's own, until the app has it.
 */
(function () {
  "use strict";

  const TAU = 2 * Math.PI, DEG = Math.PI / 180;
  const MONO = 'ui-monospace, "SF Mono", Menlo, "IBM Plex Mono", monospace';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rgba = (c, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
  const mul = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

  // the app's palette (DesignSystem.swift, FleetObject.swift)
  const DS = { well: 0x050506, screenAlt: 0x0B0B0E, elevated: 0x16161A, gold: 0xFFC44D, green: 0x34D27B, textBright: 0xE3E3EB,
               textSecondary: 0xAEAEB6, textSecondary2: 0x919199, textMuted: 0x6C6C74, accentLight: 0xB4B4C4, hairline: 0xF0F0FA };
  const CAT = { moon: 0xB8B8B8, artemis: 0xC59CFF, l1: 0xFFC44D, goes: 0x34D27B, arase: 0xFF9E3D, cluster: 0x7FE3A1,
                tracers: 0x4FD8E8, sdo: 0xFFE27A, rbsp: 0xFF7FA8, geotail: 0x9FB3C8 };
  const THEMIS = { A: 0xFF74C4, D: 0xC59CFF, E: 0x6FE0FF };
  const PROBE = { 1: 0xEBEBEB, 2: 0xED7821, 3: 0x128C66, 4: 0x4FA8ED };
  const PLANET = { Mercury: [0x9AA6B8, "☿"], Venus: [0xE8C97A, "♀"], Mars: [0xE07A55, "♂"], Jupiter: [0xD9A066, "♃"] };
  const HELIO = { Juno: 0xF2C572, MAVEN: 0xFF9C7A, "STEREO-A": 0xE5533A, "STEREO-B": 0xC9B8FF, "Parker SP": 0xFFB066, "Solar Orbiter": 0xB07CFF };   // HeroOrbitCanvas.helioColor (STEREO-A red, as its coronagraph)
  const NET = { themis: 0x6CF0A8, rego: 0xFF6E6E, trexRGB: 0x7CC8FF, smile: 0xC8A2FF };
  const NET_NAME = { themis: "THEMIS", rego: "REGO", trexRGB: "TREx", smile: "SMILE" };
  const NETS_ALL = ["themis", "rego", "trexRGB", "smile"];
  const GROUP_RISE = 34;

  // ───────────────────────── the boundaries (MagnetosphereModel.swift) ─────────────────────────
  const pressure = (p) => (isFinite(p) && p > 0 ? Math.max(p, 0.01) : 2.0);
  const aberration = (v) => Math.atan(29.78 / (isFinite(v) ? clamp(v, 200, 1200) : 400));
  const aberrate = (p, d) => { const c = Math.cos(d), s = Math.sin(d); return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c, p[2] || 0]; };
  const deaberrate = (p, d) => { const c = Math.cos(d), s = Math.sin(d); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]; };
  const shueR = (th, r0, al) => r0 * Math.pow(2 / Math.max(1 + Math.cos(th), 1e-9), al);

  function mach(v, n, b, T) {
    if (!(v > 0 && n > 0 && b > 0)) return 8;
    const vA = 21.8 * b / Math.sqrt(n), t = (isFinite(T) ? Math.max(T, 1e3) : 1e5) + 1.2e5;
    const cs = Math.sqrt(5 / 3 * 8254 * t) / 1000, m = v / Math.sqrt(vA * vA + cs * cs);
    return isFinite(m) ? clamp(m, 2, 30) : 8;
  }

  // Jelínek et al. (2012), an open paraboloid blended into the Mach cone past x = −30
  const paraRho = (x, R, lam) => Math.sqrt(4 * R * (R - x)) / lam;
  function bsRho(x, B) {
    const R = B.bsR0, lam = B.lam;
    if (x > R) return null;
    const xb = Math.min(-30, R - 1);
    if (!(x < xb)) return paraRho(x, R, lam);
    const m = Math.max(B.mach, 1.5), sM = 1 / Math.sqrt(m * m - 1);
    const rhoB = paraRho(xb, R, lam), sJ = 2 * R / (lam * Math.sqrt(4 * R * (R - xb))), L = 30;
    return rhoB + sM * (xb - x) + (sJ - sM) * L * (1 - Math.exp((x - xb) / L));
  }
  function bsRadius(th, B) {
    const R = B.bsR0, c = Math.cos(th), s = Math.sin(th);
    const d = c + Math.sqrt(c * c + B.lam * B.lam * s * s), rPar = d > 1e-9 ? 2 * R / d : Infinity;
    if (!isFinite(rPar) || !(rPar * c < Math.min(-30, R - 1))) return rPar;
    const f = (r) => r * s - (bsRho(r * c, B) ?? 0);
    let lo = 0, hi = 4000;
    if (!(f(hi) > 0)) return Infinity;
    for (let i = 0; i < 60; i++) { const mid = 0.5 * (lo + hi); if (f(mid) < 0) lo = mid; else hi = mid; }
    return 0.5 * (lo + hi);
  }
  function bsOutline(B, tail = 260, nF = 240, nT = 200) {
    const up = [];
    for (let i = 0; i <= nF; i++) { const th = Math.PI / 2 * i / nF, r = bsRadius(th, B); up.push([r * Math.cos(th), r * Math.sin(th)]); }
    const dxDay = (2 * B.bsR0 / B.lam) * (Math.PI / 2) / nF;
    const pw = clamp(Math.log(tail / Math.max(dxDay, 1e-6)) / Math.log(nT), 1, 3);
    for (let i = 1; i <= nT; i++) {
      const x = -tail * Math.pow(i / nT, pw), rho = bsRho(x, B);
      if (rho !== null) up.push([x, rho]);
    }
    return up.slice().reverse().map(([x, y]) => [x, -y]).concat(up);
  }

  // Petrinec & Russell (1996): the tail's flaring and its asymptotic radius
  const PR = {
    rT: (p) => 14.63 * Math.pow(p.pd / 2.1, -1 / 6),
    sin2(x, p) {
      const coef = p.bz >= 0 ? 0.00137 : 0.006644, amp = Math.min(2.98 * Math.pow(p.pd, -0.524) * (0.152 - coef * p.bz), 0.25);
      return clamp(amp * Math.exp(0.085 * x), 0, 1);
    },
    flare: (x, p) => (2 / 0.085) * (Math.asin(Math.sqrt(PR.sin2(0, p))) - Math.asin(Math.sqrt(PR.sin2(Math.min(0, x), p)))),
    asym(p) { const r = PR.rT(p) + (2 / 0.085) * Math.asin(Math.sqrt(PR.sin2(0, p))); return isFinite(r) ? clamp(r, 16, 44) : 28; },
  };
  function seam(x, rhoT, alpha, slope) {
    if (!(x < 0) || !isFinite(x) || !isFinite(slope)) return 0;
    const dm = -alpha - slope;
    return Math.abs(dm) > 1e-9 ? dm * x * Math.exp(x / clamp(rhoT, 6, 20)) : 0;
  }
  function tailRho(x, rhoT, rhoInf, alpha, pr) {
    let base, slope;
    if (pr) {
      base = Math.min(rhoT + PR.flare(x, pr), Math.max(PR.asym(pr), rhoT));
      slope = PR.flare(-1e-4, pr) / -1e-4;
    } else {
      base = rhoInf - (rhoInf - rhoT) / Math.pow(1 + Math.max(0, -x) / 45, 1.3);
      slope = -(rhoInf - rhoT) * 1.3 / 45;
    }
    return Math.max(base + seam(x, rhoT, alpha, slope), rhoT);
  }

  // Lin et al. (2010): the 3-D magnetopause, its dawn–dusk and north–south asymmetry and the cusps
  const LA = [12.544, -0.194, 0.305, 0.0573, 2.178, 0.0571, -0.999, 16.473, 0.00152, 0.382, 0.0431, -0.00763, -0.210, 0.0405,
              -4.430, -0.636, -2.600, 0.832, -5.328, 1.103, -0.907, 1.450];
  const Lin = {
    pm: (bt) => { const b = isFinite(bt) ? bt : 5; return 3.979e-4 * b * b; },
    ptot: (p) => pressure(p.pd + p.pm),
    r0: (p) => LA[0] * Math.pow(Lin.ptot(p), LA[1]) * (1 + LA[2] * (Math.exp(LA[3] * p.bz) - 1) / (Math.exp(LA[4] * p.bz) + 1)),
    radius(th, phi, p) {
      const a = LA, b0 = a[6] + a[7] * (Math.exp(a[8] * p.bz) - 1) / (Math.exp(a[9] * p.bz) + 1);
      const beta = b0 + a[10] * Math.cos(phi) + (a[11] + a[12] * p.tilt) * Math.sin(phi) + a[13] * Math.sin(phi) ** 2;
      const f = Math.pow(Math.max(Math.cos(th / 2) + a[5] * Math.sin(2 * th) * (1 - Math.exp(-th)), 1e-6), beta);
      const cncs = a[14] * Math.pow(Lin.ptot(p), a[15]);
      const dn = a[16] + a[17] * p.tilt + a[18] * p.tilt * p.tilt, ds = a[16] - a[17] * p.tilt + a[18] * p.tilt * p.tilt;
      const thN = a[19] + a[20] * p.tilt, thS = a[19] - a[20] * p.tilt;
      const xiN = Math.acos(clamp(Math.cos(th) * Math.cos(thN) + Math.sin(th) * Math.sin(thN) * Math.cos(phi - Math.PI / 2), -1, 1));
      const xiS = Math.acos(clamp(Math.cos(th) * Math.cos(thS) + Math.sin(th) * Math.sin(thS) * Math.cos(phi - 3 * Math.PI / 2), -1, 1));
      return Lin.r0(p) * f + cncs * Math.exp(dn * Math.pow(xiN, a[21])) + cncs * Math.exp(ds * Math.pow(xiS, a[21]));
    },
  };
  /** One edge of Lin's surface at azimuth phi, nose to terminator, then the tail (P&R) to 260 R_E. */
  function linEdge(phi, sign, B, tail = 260) {
    const prof = [], nF = 240, nT = 200;
    for (let i = 0; i <= nF; i++) { const th = Math.PI / 2 * i / nF, r = Lin.radius(th, phi, B.lin); prof.push([r * Math.cos(th), sign * r * Math.sin(th)]); }
    const last = prof[nF], prev = prof[nF - 1], rhoT = Math.abs(last[1]), dx = last[0] - prev[0];
    const alphaEff = Math.abs(dx) > 1e-9 ? -(Math.abs(last[1]) - Math.abs(prev[1])) / dx : 0;
    const pw = clamp(Math.log(tail / Math.max(rhoT * (Math.PI / 2) / nF, 1e-6)) / Math.log(nT), 1, 3);
    for (let i = 1; i <= nT; i++) { const x = -tail * Math.pow(i / nT, pw); prof.push([x, sign * tailRho(x, rhoT, B.rhoInf, alphaEff, B.pr)]); }
    return prof;
  }
  const linOutline = (phiA, phiB, B) => linEdge(phiA, 1, B).concat(linEdge(phiB, -1, B).reverse());
  // The stations of the boundaries' surfaces (js/scene-shell.js): every fifth of the profiles above
  const STATIONS = Array.from({ length: 89 }, (_, i) => i * 5);
  /** linEdge(phi, 1, B) at STATIONS alone, computed there alone. */
  function linStations(phi, B, tail = 260) {
    const nF = 240, nT = 200, at = (i) => { const th = Math.PI / 2 * i / nF, r = Lin.radius(th, phi, B.lin); return [r * Math.cos(th), r * Math.sin(th)]; };
    const last = at(nF), prev = at(nF - 1), rhoT = Math.abs(last[1]), dx = last[0] - prev[0], alphaEff = Math.abs(dx) > 1e-9 ? -(last[1] - prev[1]) / dx : 0;
    const pw = clamp(Math.log(tail / Math.max(rhoT * (Math.PI / 2) / nF, 1e-6)) / Math.log(nT), 1, 3);
    return STATIONS.map(i => { if (i <= nF) return at(i); const x = -tail * Math.pow((i - nF) / nT, pw); return [x, tailRho(x, rhoT, B.rhoInf, alphaEff, B.pr)]; });
  }

  /** Shue's and Jelínek's parameters, Lin's drivers and the P&R tail for one minute of OMNI. theta is the GSE → GSM
   *  angle, atan2(D_y, D_z) of the dipole in GSE: Lin et al. (2010) is a GSM model, so its azimuth φ is the GSE azimuth
   *  plus theta (MagnetosphereModel.swift's Lin2010, the 2026-11-08 audit). Written straight into GSE, the cusps and the
   *  north–south asymmetry sat up to 33° (4.5 R_E at the demo's moment) from the traced field lines. */
  function boundary(w, tilt, theta = 0) {
    const Dp = w.n > 0 && w.v > 0 ? 2e-6 * w.n * w.v * w.v : NaN;
    // (mpBz: OMNI's Bz of the row the plasma is from, js/omni.js; what is shown as the wind's Bz, and its color, is the field's)
    const dp = pressure(isFinite(Dp) ? Dp : 2.0), bz = isFinite(w.mpBz) ? w.mpBz : isFinite(w.bz) ? w.bz : 0;
    const B = {
      dp, bz, south: w.bz < 0, lam: 1.17, ab: aberration(w.v), mach: mach(w.v, w.n, w.bt, NaN),
      mpR0: (10.22 + 1.29 * Math.tanh(0.184 * (bz + 8.14))) * Math.pow(dp, -1 / 6.6),
      mpAlpha: Math.max((0.58 - 0.007 * bz) * (1 + 0.024 * Math.log(dp)), 0.05),
      bsR0: 15.02 * Math.pow(dp, -1 / 6.55),
      lin: { pd: dp, pm: Lin.pm(w.bt), bz, tilt, theta },
      pr: { pd: Math.max(dp, 0.1), bz },
    };
    B.rhoInf = PR.asym(B.pr);
    B.key = [B.dp, B.bz, +B.south, B.ab, B.mach, B.lin.pm, tilt, theta].join("|");   // (not rounded: what is drawn is the minute's own, whichever came before it)
    return B;
  }
  /** Where a GSE position sits against the boundaries (RegionLocator.swift). */
  function region(p, B) {
    const m = deaberrate(p, B.ab), r = len3(m);
    if (r <= 0.5) return ["—", DS.textSecondary];
    const th = Math.acos(clamp(m[0] / r, -1, 1)), rmp = shueR(th, B.mpR0, B.mpAlpha), rbs = bsRadius(th, B);
    if (r > rbs + 1) return ["Solar wind", 0x9FB0D0];
    if (r > rbs - 1) return ["Bow shock", 0x34D27B];
    if (r > rmp + 1) return ["Magnetosheath", 0x5B8CFF];
    if (r > rmp - 1) return ["Magnetopause", 0xFFC44D];
    const deg = th * 180 / Math.PI;
    if (r < 4.5) return ["Inner magnetosphere", 0x9FC0FF];
    if (deg < 60) return ["Dayside magnetosphere", 0x9FC0FF];
    if (deg > 120) {
      // the plasma sheet lies about the hinged neutral sheet, z_GSM = tan ψ · min(−x, 12), 4 R_E either side
      // (RegionLocator.swift; |z_GSE| > 4 read "lobe" for most of MMS's 2017 tail season)
      const th0 = B.lin.theta || 0, zGSM = m[1] * Math.sin(th0) + m[2] * Math.cos(th0);
      return [Math.abs(zGSM - Math.tan(B.lin.tilt || 0) * Math.min(-m[0], 12)) > 4 ? "Magnetotail lobe" : "Plasma sheet", 0xFF8C4D];
    }
    return ["Magnetosphere", 0x9FC0FF];
  }

  // ───────────────────────── the wind at a time ─────────────────────────
  /** A past moment's is OMNI's, by js/omni.js: its plasma and its field each from the nearest minute that has them, at most 30 minutes from the time asked for.
   *  Past that there is none, and what is drawn for the defaults says so (windLine, windWhy). The present's is NOAA's real-time wind (hso-now.js), which arrives
   *  in its own way: { t (s): the arrival of each minute at the bow shock's nose, sorted, v, n, bz, by, b }. A minute counts once it has arrived (its own half minute allowed: js/now-rules.js, HERE); what is
   *  still on its way is not the present's. The minute counted is the one whose middle is nearest, and a quantity it lacks is the last one before it, up to 30
   *  minutes back. All NaN where nothing has arrived. (hso-now.js, atNose: the same.) */
  function Winds(om) { return om.joined ? window.Omni.winds(om) : realTimeWinds(om); }
  function realTimeWinds(om) {
    const n = om.t.length, t = Array.from(om.t), HERE = 30;
    const fill = (src) => {
      const out = new Float64Array(n).fill(NaN);
      for (let i = 0, prev = -1; i < n; i++) { if (isFinite(src[i])) prev = i; if (prev >= 0 && t[i] - t[prev] <= 1800) out[i] = src[prev]; }
      return out;
    };
    const q = { v: fill(om.v), n: fill(om.n), bz: fill(om.bz), by: fill(om.by), bt: fill(om.b) };
    const idx = [];
    for (let i = 0; i < n; i++) if (isFinite(q.v[i]) || isFinite(q.bz[i])) idx.push(i);
    const ts = idx.map(i => t[i] + 30);                     // the sample is the minute's middle
    return {
      at(tt) {
        let lo = 0, hi = ts.length;                         // hi: the first that has not arrived by tt
        while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] - 30 <= tt + HERE) lo = m + 1; else hi = m; }
        if (!hi) return { v: NaN, n: NaN, bz: NaN, by: NaN, bt: NaN, t: tt };
        let k = hi - 1;
        while (k > 0 && Math.abs(ts[k - 1] - tt) <= Math.abs(ts[k] - tt)) k--;
        const i = idx[k];
        return { v: q.v[i], n: q.n[i], bz: q.bz[i], by: q.by[i], bt: q.bt[i], t: ts[k], gap: Math.abs(ts[k] - tt) };
      },
    };
  }

  function lerpTrack(ts, ps, t) {
    const n = ts.length;
    if (!n) return null;
    if (t <= ts[0]) return ps[0];
    if (t >= ts[n - 1]) return ps[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ts[m] <= t) lo = m; else hi = m; }
    const f = (t - ts[lo]) / (ts[hi] - ts[lo]);
    return [0, 1, 2].map(i => ps[lo][i] + (ps[hi][i] - ps[lo][i]) * f);
  }

  // ───────────────────────── the view ─────────────────────────
  /**
   * o: { root (the view's box), S (scene.json), stars (ArrayBuffer), orbit ({t, r} MMS1, MEC), omni,
   *      clock(t) → "HH:MM:SS", stamp(t) → the hover card's time, onMMS(n, t) (open probe n's data at the view's time),
   *      onOther(name, t) → true where the host opened that spacecraft's data, onRung(key) }
   */
  window.HSOView = function HSOView(o) {
    const root = o.root, cv = root.querySelector("canvas"), S = o.S;
    const card = root.querySelector(".hso-card"), toast = root.querySelector(".hso-toast"), swBox = root.querySelector(".hso-sw");
    let winds = Winds(o.omni);                              // replaced as new solar wind arrives (app.html?t=now, setWind)
    const show = { topo: false, mp: true, bs: true, lines: true, ref: false, lightDay: true, hpModel: true, bodies: true,
                   jBounds: true, jSheet: true, jTorus: true, jTubes: true, jOvals: true, jLines: true, belts: "off",
                   mBS: true, mMPB: true, mMaven: true, mMoons: true,     // the Mars rung's layers
                   hgMP: true, hgBS: true, hgEq: true, hgOrb: true,     // the Mercury rung's
                   cityLights: true,                                    // the LEO globe's night side
                   cme: true, cmeMode: "drag", cmeEarthOnly: false, cmeBands: true, cmeArrivals: true,   // CMEs (DONKI), Sun and L1 views
                   corona: false, coronaLasco: true, coronaStereo: true, coronaKcor: true, coronaCcor: true, coronaPunch: true, coronaDiff: false, coronaFollow: true };   // coronagraph pictures, Sun view

    // ── the missions switched off in View's Missions list (Helios's HSOMissionFilter, 2026-11-23). A mission that is off
    //    has no icon, label, orbit, click target, field line or footpoint in any view; with MMS off the formation inset
    //    and its TQF go too. The scene's inputs stay whole (MMS's track still frames the view and the L1 monitors still
    //    time the fronts): craft are left out where they are drawn. The Moon is no mission and stays. ──
    let hiddenM = new Set();
    const L1_MISSION = { ACE: "ace", Wind: "wind", DSCOVR: "dscovr", IMAP: "imap", "SOLAR-1": "solar1" };
    const HELIO_MISSION = { "Parker SP": "psp", "Solar Orbiter": "solo", "STEREO-A": "stereo", "STEREO-B": "stereo", MAVEN: "maven", Juno: "juno", BepiColombo: "bepi" };
    const OUTER_MISSION = { voyager1: "voyager", voyager2: "voyager", newHorizons: "newHorizons", pioneer10: "pioneer", pioneer11: "pioneer" };
    // before MMS's launch the scene has no MMS (hso-live.js framesOnly), nor while its positions have not come: it is drawn nowhere, as if switched off
    let hasMMS = false;                                     // (fit)
    const shows = (m) => !m || (!hiddenM.has(m) && (m !== "mms" || mmsHere()));
    /** A fleet object's mission: its category (the app's names), the L1 monitors one by one; the Moon is none. */
    const fleetMission = (f) => (f.cat === "moon" ? null : f.cat === "l1" ? L1_MISSION[f.id] ?? null : f.cat);
    const showsFleet = (f) => shows(fleetMission(f));
    // The missions the view on screen draws at its moment, switched on or not: View's Missions list offers only these.
    // Date-aware because a craft with no position at the moment is not in the scene (Geotail after 2022, Parker before
    // 2018); view-aware because each rung records its own craft, and only where they land on the figure. Collected
    // through each frame and announced ("hso-missions") when the set changes.
    let seen = new Set(), seenKey = null;
    const saw = (m) => { if (m) seen.add(m); };

    // ── the radiation belts (Helios's AE-8 / AP-8 cuts, as the site's Models page draws them: assets/data/belts.json and
    //    its 8-bit meridian maps, log flux between lo and hi): the noon–midnight cut and the equatorial cut on the
    //    centered dipole, in SM, turning with the dipole as the time bar runs. The view is orthographic, so each cut is
    //    one picture laid on its plane by an affine transform. AE-8/AP-8 MAX or MIN by whichever solar-cycle
    //    extreme is nearer (SILSO's smoothed sunspot maxima and minima), the rule Helios's AEP8.solarCondition uses. ──
    let beltData = null, beltAsked = false;
    const SOLAR_MAX = [1958.2, 1968.9, 1979.9, 1989.6, 2001.9, 2014.3, 2024.8], SOLAR_MIN = [1954.3, 1964.8, 1976.2, 1986.7, 1996.6, 2008.9, 2019.9, 2030.5];
    /** "max" or "min" for a decimal year: whichever extreme of the 13-month smoothed sunspot number is nearer. */
    const solarAt = (yr) => { const near = (a) => Math.min(...a.map(v => Math.abs(v - yr))); return near(SOLAR_MAX) <= near(SOLAR_MIN) ? "max" : "min"; };
    const beltRamp = (stops) => {                          // the app's scales: electrons green, protons blue
      const out = [];
      for (let i = 0; i < 256; i++) {
        const u = i / 255; let j = 0; while (j < stops.length - 2 && u > stops[j + 1][0]) j++;
        const [u0, a] = stops[j], [u1, b] = stops[j + 1], f = (u - u0) / (u1 - u0), at = (h, k) => (h >> k) & 255;
        out.push([16, 8, 0].map(k => Math.round(at(a, k) + (at(b, k) - at(a, k)) * f)));
      }
      return out;
    };
    const beltAlpha = Uint8Array.from({ length: 256 }, (_, i) => Math.round(255 * 0.82 * (i / 255) ** 1.35));   // the app's: the slot and the edges read, and the craft inside show
    const BELT_LUT = { electrons: beltRamp([[0, 0x0b3d2e], [0.3, 0x12784a], [0.55, 0x2fbf5f], [0.8, 0x9be15d], [1, 0xf2ffd0]]),
                       protons: beltRamp([[0, 0x1b1f6b], [0.35, 0x3446c8], [0.65, 0x5d8bf4], [0.85, 0xa9c4ff], [1, 0xf0f4ff]]) };
    function askBelts() {
      if (beltAsked || !o.belts) return;
      beltAsked = true;
      fetch(o.belts).then(r => r.json()).then((scale) => Promise.all(Object.entries(scale).map(([key, s]) => new Promise((ok) => {
        const im = new Image();
        im.onload = () => {
          const w = im.width, h = im.height, c = document.createElement("canvas"); c.width = w; c.height = h;
          const g = c.getContext("2d"); g.drawImage(im, 0, 0);
          const d = g.getImageData(0, 0, w, h), raw = Uint8Array.from({ length: w * h }, (_, i) => d.data[i * 4]);
          const lut = BELT_LUT[/^proton/.test(key) ? "protons" : "electrons"];
          const paint = (px, v) => { if (!v) { d.data[px + 3] = 0; return; } const c3 = lut[v]; d.data[px] = c3[0]; d.data[px + 1] = c3[1]; d.data[px + 2] = c3[2]; d.data[px + 3] = beltAlpha[v]; };
          for (let i = 0; i < w * h; i++) paint(i * 4, raw[i]);
          g.putImageData(d, 0, 0);
          // the equatorial cut: the meridian map's middle row turned about the dipole axis (AE-8/AP-8 do not depend on local time)
          const n = 2 * Math.round(w / 2), e = document.createElement("canvas"); e.width = n; e.height = n;
          const eg = e.getContext("2d"), mid = Math.floor(h / 2), half = w / 2, ed2 = eg.createImageData(n, n);
          for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            const rho = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2) * half, col = Math.round(half + rho), v = col < w ? raw[mid * w + col] : 0, p = (y * n + x) * 4;
            if (!v) continue;
            const c3 = lut[v]; ed2.data[p] = c3[0]; ed2.data[p + 1] = c3[1]; ed2.data[p + 2] = c3[2]; ed2.data[p + 3] = beltAlpha[v];
          }
          eg.putImageData(ed2, 0, 0);
          ok([key, Object.assign({ meridian: c, equator: e }, s)]);
        };
        im.onerror = () => ok([key, null]);
        im.src = s.img;
      })))).then((pairs) => { beltData = Object.fromEntries(pairs.filter(p => p[1])); request(); }).catch(() => {});
    }
    /** The belts' cuts at time t, laid on the dipole's planes; nothing until belts.json is in. */
    function drawBelts(ctx, P, SM, t) {
      if (show.belts === "off") return;
      askBelts();
      if (!beltData) return;
      const ms = epochMs(t), yr = isFinite(ms) ? 1970 + ms / (365.25 * 864e5) : 2016;
      const solar = solarAt(yr), s = beltData[`${show.belts}-${solar}`];
      if (!s) return;
      const O = P.earth;
      // As the app draws them: each cut fades as it turns edge on, the noon–midnight one hands over to the dawn–dusk one
      // as the view turns to look along the Sun line (the models do not depend on local time), and their quarters go down
      // from far to near, so a nearer plane lies over a farther one.
      const eased = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
      const X = mul(SM, [1, 0, 0]), Y = mul(SM, [0, 1, 0]), Z = mul(SM, [0, 0, 1]), T = P.basis.toward, seen = (n) => eased(0.2, 0.6, Math.abs(dot(n, T)));
      const dusk = eased(40, 50, Math.atan2(Math.abs(dot(X, T)), Math.abs(dot(Y, T))) / DEG);
      const quarters = [];
      for (const [img, U, V, hh, a] of [[s.equator, X, Y, s.halfWidth, seen(Z)], [s.meridian, X, Z, s.halfHeight, seen(Y) * (1 - dusk)], [s.meridian, Y, Z, s.halfHeight, seen(X) * dusk]])
        if (a > 0.01) for (const u of [1, -1]) for (const v of [1, -1]) quarters.push({ img, U, V, hh, a, u, v, depth: u * dot(U, T) + v * dot(V, T) });
      const at = (v) => { const q = P.pt(v); return [q[0] - O[0], q[1] - O[1]]; };
      for (const q of quarters.sort((a, b) => a.depth - b.depth)) {
        const U = at(q.U), V = at(q.V), hw = s.halfWidth, w = q.img.width, h = q.img.height, sx = 2 * hw / w, sz = 2 * q.hh / h;   // picture pixel (i, j) → plane point (−hw + i·sx, hh − j·sz)
        const i0 = q.u > 0 ? w / 2 : 0, j0 = q.v > 0 ? 0 : h / 2;
        ctx.save();
        ctx.transform(U[0] * sx, U[1] * sx, -V[0] * sz, -V[1] * sz, O[0] - U[0] * hw + V[0] * q.hh, O[1] - U[1] * hw + V[1] * q.hh);
        ctx.imageSmoothingEnabled = true; ctx.globalAlpha = q.a;
        ctx.drawImage(q.img, i0, j0, w / 2, h / 2, i0, j0, w / 2, h / 2);
        ctx.restore();
      }
      beltNote = `${show.belts === "electron" ? "Electrons" : "Protons"} > ${s.energy_MeV} MeV · ${show.belts === "electron" ? "AE-8" : "AP-8"} ${solar.toUpperCase()} · 10^${s.lo}–10^${s.hi} cm⁻² s⁻¹`;
    }
    let beltNote = "";
    // the field the lines are traced through (Helios's FieldLineOverlay.ModelChoice, without T01): "off", "igrf" (IGRF-14
    // alone) or "t89" (with Tsyganenko 1989 at the moment's Kp). Every cache is keyed by it.
    let fieldModel = "off";                                  // off until the View options pick a model (2026-11-12)
    /** The Kp that is drawn, { kp, kpFrom, kpWhat }. The present's is that of the minute on show, the oval's own (S.ovalAt: NOAA's, observed or forecast, else an assumed 2):
     *  lines, tracks, oval and their legends have one Kp. A past moment's lines have that of the moment loaded. */
    const kpShown = () => (S.kpSrcNow === undefined || !S.ovalAt || !o.epochMs ? { kp: S.kp ?? 2, kpFrom: S.kpSrc } : S.ovalAt(o.epochMs(time)));
    const kpField = () => (fieldModel === "igrf" ? -1 : kpShown().kp);
    /** The Earth's internal field alone has no open flux: a line that passes the trace's limit of 60 Rₑ closes farther out, or its end is not known. So it is not called open. */
    const pastLimit = () => fieldModel === "igrf";
    /** Whether a Kp is the default, for want of one: that of the lines, or the minute's own (S.ovalAt). */
    const kpGuessed = (x = kpShown()) => x.kpFrom === "assumed";
    const kpKind = (x) => (kpGuessed(x) ? "assumed " : x.kpWhat === "forecast" ? "forecast " : "");
    /** A Kp in words, an assumed one called so, and a forecast one: "Kp 4.3", "assumed Kp 2.0", "forecast Kp 3.7". */
    const kpText = (x = kpShown()) => `${kpKind(x)}Kp ${x.kp.toFixed(1)}`;
    /** The time a past moment's lines and feet have their Kp from: the moment loaded, wherever the time bar stands. null at the present, whose Kp is that of the minute on show. */
    const kpTime = () => (S.kpSrcNow !== undefined || !o.epochMs ? null : `${hhmmOf(o.epochMs(S.epoch))} UTC`);
    const kpAtTime = () => (kpGuessed() || !kpTime() ? "" : ` at ${kpTime()}`);
    /** The Kp the lines and the feet are traced with, in words: "Kp 3.3 at 06:00 UTC", "assumed Kp 2.0". */
    const kpTraced = () => kpText() + kpAtTime();
    /** The model a line was traced through, as js/fieldlines.js names it ("IGRF-14 + T89, Kp level 2"), its Kp said as in kpTraced. */
    const modelText = (m) => (m.includes(", Kp") ? m.replace(", Kp", `, ${kpKind(kpShown())}Kp`) + kpAtTime() : m);
    const view = { az: 0, tilt: 0 };
    let time = S.epoch, hover = null, rings = [], formDots = [], P = null, anim = null;

    // the stars, already in GSE: unit vector (int16 × 3), V as (V + 2) × 25, color
    let nStars = 0, stars = null;
    function setStars(buffer) {
      const n = buffer.byteLength / 10, sv = new DataView(buffer);
      stars = new Float32Array(n * 7);
      for (let i = 0; i < n; i++) {
        const b = i * 10;
        stars.set([sv.getInt16(b, true) / 32767, sv.getInt16(b + 2, true) / 32767, sv.getInt16(b + 4, true) / 32767,
                   sv.getUint8(b + 6) / 25 - 2, sv.getUint8(b + 7) / 255, sv.getUint8(b + 8) / 255, sv.getUint8(b + 9) / 255], i * 7);
      }
      nStars = n;
    }
    if (o.stars) setStars(o.stars);
    else if (S.starsLate) S.starsLate.then((b) => { if (b) { setStars(b); skyCache = null; request(); } });   // (without them the sky is dark, and nothing else is missing)

    // MMS: the full ±43 h track frames the view; the revolution that the time shown is in is drawn (turnAt)
    const MMS_HOLE = 300;                                  // s: rows further apart have a hole between them
    let MT = {}, MMS_OFF = {}, turns = null;                // MMS1–4's curves; MMS2–4's orbits against MMS1's; the times of its perigees and apogees
    let trackP, box, held = null, earthRE;  // held: the box the Magnetosphere view is still framed on, for a visitor who has zoomed or panned it
    /** From the craft in the scene, and again when more of them have come ("hso-fleet"). */
    function fit() {
    hasMMS = !S.mms.none && S.mms.t.length > 0 && !!o.orbit && o.orbit.t.length > 1;
    trackP = S.mms.p; mmsTracks();
    box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    for (const p of trackP) { box.minX = Math.min(box.minX, p[0]); box.maxX = Math.max(box.maxX, p[0]); box.minY = Math.min(box.minY, p[1]); box.maxY = Math.max(box.maxY, p[1]); }
    // the Earth's drawn radius: just inside the lowest perigee on the figure (drawEarth)
    let perigee = Math.min(...trackP.map(len3));
    for (const f of S.fleet) {
      if (f.cat === "moon" || f.cat === "l1") continue;
      const m = Math.min(...f.orbit.map(len3));
      if (m > 0.2) perigee = Math.min(perigee, m);
      if (len3(f.pos) > 0.2) perigee = Math.min(perigee, len3(f.pos));
    }
    earthRE = clamp(perigee - 0.30, 0.55, 1.0);
    }
    fit();
    /** Whether t lies in the span of the times (in order), from the first to the last. */
    const spans = (ts, t) => ts.length > 0 && t >= ts[0] && t <= ts[ts.length - 1];
    /** Whether t lies between two times that are more than s seconds apart: in a hole. */
    const inHole = (ts, t, s) => { let i = 0, hi = ts.length; while (i < hi) { const m = (i + hi) >> 1; if (ts[m] < t) i = m + 1; else hi = m; } return i > 0 && i < ts.length && ts[i] > t && ts[i] - ts[i - 1] > s; };
    // The mark of MMS and its dashed orbit are one curve in time, through MEC's rows of each probe (js/scene-paths.js). Until 2026-12-29 the orbit was other rows,
    // 4 minutes apart, and of the revolution up to 43 hours before: 40 times zoomed in, the mark stood beside its line.
    const O = o.orbit, orbitAt = (t) => {                   // (null where MMS has no position: in a hole, before its first row and after its last. Until 2026-12-28 it was held at those two for 150 s more)
      return !spans(O.t, t) || inHole(O.t, t, MMS_HOLE) ? null : MT[1].at(t);
    };
    /** Where probe n is at t; null where it has no position. */
    const probeAt = (n, t) => (n === 1 ? orbitAt(t) : MT[n] && orbitAt(t) && MT[n].has(t) ? MT[n].at(t) : null);
    /** The probes' curves from the scene's rows, and how far the orbits of MMS2–4 are from MMS1's. (A scene without the rows has MMS1's from its ±43 h track and its orbit.) */
    function mmsTracks() {
      MT = {}; MMS_OFF = {}; turns = null;
      if (!hasMMS) return;
      let R = S.mms.rows;
      if (!R || !R[1]) {
        const O = o.orbit, a = O.t[0], b = O.t[O.t.length - 1], t = [], p = [], far = (from, to) => S.mms.t.forEach((x, i) => { if (x > from && x < to) { t.push(x); p.push(S.mms.p[i]); } });
        far(-Infinity, a - 59); for (let i = 0; i < O.t.length; i++) { t.push(O.t[i]); p.push([O.r[3 * i], O.r[3 * i + 1], O.r[3 * i + 2]]); } far(b + 59, Infinity);
        R = { 1: { t, p } };
      }
      for (const n of [1, 2, 3, 4]) if (R[n]) MT[n] = ScenePaths.track(R[n].t, R[n].p, MMS_HOLE);
      for (const n of [2, 3, 4]) if (MT[n]) MMS_OFF[n] = ScenePaths.MMS.offsets(MT[n], MT[1]);
    }
    /** MMS1's revolution at t: from one perigee to the next, else from one apogee to the next, else as long about t; [first, last time], the whole track where it is shorter than that. */
    function turnAt(t) {
      const T = MT[1];
      if (!turns) {
        const r = Array.from({ length: T.n }, (_, i) => Math.hypot(T.X[0][i], T.X[1][i], T.X[2][i]));
        turns = [-1, 1].map((sign) => {                     // lowest, then highest: no row within 1.5 h is lower (higher)
          const out = [];
          for (let i = 1; i < T.n - 1; i++) {
            if (sign * (r[i] - r[i - 1]) < 0 || sign * (r[i + 1] - r[i]) > 0) continue;
            let best = true;
            for (let j = i - 1; best && j >= 0 && T.t[i] - T.t[j] < 5400; j--) best = sign * (r[j] - r[i]) <= 0;
            for (let j = i + 1; best && j < T.n && T.t[j] - T.t[i] < 5400; j++) best = sign * (r[j] - r[i]) <= 0;
            if (best && !(out.length && T.t[i] - out[out.length - 1] < 5400)) out.push(T.t[i]);
          }
          return out;
        });
      }
      for (const e of turns) { const k = e.findIndex(x => x > t); if (k > 0) return [e[k - 1], e[k]]; }
      // near an end of its positions neither is on both sides of t: as long a time about it as a revolution takes (all of them were two lines beside each other)
      const [lo, hi] = turns, first = T.t[0], last = T.t[T.n - 1], span = lo.length > 1 ? lo[1] - lo[0] : hi.length > 1 ? hi[1] - hi[0] : lo.length && hi.length ? 2 * Math.abs(hi[0] - lo[0]) : Infinity;
      if (!(span < last - first)) return [first, last];
      const a = clamp(t - span / 2, first, last - span);
      return [a, a + span];
    }
    /** What of MMS's orbit is drawn: the revolution of the moment loaded with all of the time bar on it, so that nothing changes while the bar plays; away from that
     *  bar (the present's strip of time is longer) the revolution of the time shown. A probe behind MMS1 on the same orbit is where MMS1 was `lag` seconds before:
     *  the line reaches there too. */
    function turnDrawn() {
      const m = S.epoch ?? 7200, lag = MM ? [2, 3, 4].filter(n => MM.p[n] && !MM.far.includes(n)).map(n => MMS_OFF[n].lag) : [], late = Math.max(0, ...lag), early = Math.min(0, ...lag);
      const of = ([a, b], t0, t1) => [Math.min(a, t0 - late), Math.max(b, t1 - early)], whole = of(turnAt(m), m - 7200, m + 7200);
      return time >= whole[0] + late && time <= whole[1] + early ? whole : of(turnAt(time), time, time);
    }
    // Whether the time shown is in the hours that positions of a craft are at hand for: the present's strip of time runs on past them. (In a gap of theirs orbitAt has none.)
    const mmsHere = (t = time) => hasMMS && spans(O.t, t);
    // (Until 2026-12-27 a craft stood at its last position for 15 minutes more, and went straight across the hours its positions are missing for.)
    const flying = (x, t = time) => { const L = x.timeline, q = L && L.t; return !q || !q.length || (t >= q[0] && t <= q[q.length - 1] && !(L.holes || []).some(([a, b]) => t > a && t < b)); };
    const inFlight = (list, t = time) => list.filter(x => flying(x, t));
    const calmQ = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null, calm = () => !!calmQ && calmQ.matches;
    /** The Earth's radius as drawn now [R_E]: it goes to a new one (a craft with a lower perigee has come) as the framing does.
     *  [zoom] With `scale`, px per R_E, and the views linked it grows from there to its true size, between 4× on the Magnetosphere view and the scale where the LEO
     *  view takes over, which draws it at that size: at the change the orbits, the field lines' ends and the scale are the same in both. */
    let earthFrom = null;
    const earthR = (scale) => {
      const ease = (u) => u * u * (3 - 2 * u), t = earthFrom ? (performance.now() - earthFrom.t0) / 450 : 1;
      let r = earthRE;
      if (t >= 1) earthFrom = null; else { request(); r = earthFrom.r + (earthRE - earthFrom.r) * ease(t); }
      if (scale === undefined || !show.zoomThrough || !P) return r;
      const a = 4 * own("mag").scale, b = own("leo").scale;
      return r + (1 - r) * ease(clamp(Math.log(scale / a) / Math.log(Math.max(1.01, b / a)), 0, 1));
    };

    // the frames from MEC: GEO and SM in GSE every 5 minutes
    const frameAt = (name, t) => {
      const F = S.frames, n = F.t.length;
      let i = 1, hi = n - 1;                               // the first sample at or after t, from the second on
      while (i < hi) { const m = (i + hi) >> 1; if (F.t[m] < t) i = m + 1; else hi = m; }
      const f = clamp((t - F.t[i - 1]) / (F.t[i] - F.t[i - 1]), 0, 1), a = F[name][i - 1], b = F[name][i];
      return a.map((v, k) => v + (b[k] - v) * f);
    };
    const tiltAt = (t) => Math.asin(clamp(frameAt("sm", t)[2], -1, 1));
    /** The GSE → GSM angle: the dipole (SM's Z axis, the frame's third column) seen in GSE's Y–Z plane. */
    const gsmAt = (t) => { const M = frameAt("sm", t); return Math.atan2(M[5], M[8]); };

    // ── the boundaries for the minute on screen, kept until the wind changes ──
    let G = null, settle = 0;                              // settle: when the first wind came to a view that had opened on an assumed one
    /** The boundaries go from the assumed wind's place (2 nPa, Bz 0) to the measured one's in half a second, and do not jump. */
    function settling(w) {
      const u = settle ? (performance.now() - settle) / 500 : 1;
      if (u >= 1 || !(w.n > 0 && w.v > 0)) { settle = 0; return w; }
      request();
      const e = u * u * (3 - 2 * u), v = 400 + (w.v - 400) * e, bz = isFinite(w.mpBz) ? w.mpBz : isFinite(w.bz) ? w.bz : 0;
      return { ...w, v, n: 2 * (2e-6 * w.n * w.v * w.v / 2) ** e / (2e-6 * v * v), mpBz: bz * e, bt: 5 + ((isFinite(w.bt) ? w.bt : 5) - 5) * e };
    }
    function geometry(t) {
      const w = winds.at(t), B = boundary(settling(w), tiltAt(w.t), gsmAt(w.t));
      if (G && G.B.key === B.key) { G.w = w; return G; }    // (the same numbers, from an older or another minute)
      // the loop the top view strokes is Lin's surface cut by the GSE X–Y plane: Lin's azimuths θ and θ + π
      const bs = bsOutline(B).map(p => aberrate(p, B.ab)), mp = linOutline(B.lin.theta, B.lin.theta + Math.PI, B).map(p => aberrate(p, B.ab));
      G = { B, w, bs, mp, wire: null };
      clipTopology();
      return G;
    }
    /** f(), with the boundaries where the wind puts them, also while the drawn ones are still on their way there. For the cards, which are written once: one that
     *  was open when the first wind came kept the region that the assumed wind had given. */
    const settled = (f) => { const s = settle; if (!s) return f(); settle = 0; G = null; try { return f(); } finally { settle = s; G = null; geometry(time); } };
    /** The magnetopause's outline one and two hours before t, each by the wind of its own minute: { alpha, pts }. An outline is worked out again when
     *  that wind changes, and not with the present one's: a gap now, filled from a neighbor, once held the earlier ones still for 80 s. */
    const EARLIER = [[-3600, 0.55], [-7200, 0.30]].map(([dt, alpha]) => ({ dt, alpha, key: "", pts: [] }));
    const earlier = (t) => EARLIER.filter((g) => {
      const w = winds.at(t + g.dt);
      if (w.joined ? !w.plasma || !w.field : !(w.gap < 5400)) return false;   // (none for an assumed wind)
      const B = boundary(w, tiltAt(w.t), gsmAt(w.t));
      if (B.key !== g.key) { g.key = B.key; g.pts = linOutline(B.lin.theta, B.lin.theta + Math.PI, B).map(p => aberrate(p, B.ab)); }
      return true;
    });
    /** What the wind drawn for rests on, in Omni.words()'s form: of a past moment, with what became of the request to OMNI (S.lacks, js/hso-live.js); of the
     *  present, why something of it is missing and what is assumed (S.windLacks: js/now-rules.js, assumed). `why`: the present's line without what is assumed. */
    function windSays() {
      const w = G.w;
      if (w.joined) return window.Omni.words(w, S.lacks ? S.lacks().wind : null);
      const x = S.windLacks ? S.windLacks(o.epochMs(time), w) : null, of = x && `an assumed ${x.of}`;
      return x ? { line: x.line, why: x.why, brief: `Assumed ${x.of}.`, drawn: ` The boundaries are drawn for ${of}.`, short: [`for ${of}`], none: S.waits && S.waits.wind ? "wait" : "", again: false }
        : { line: "", brief: "", drawn: "", short: [], none: "", again: false };
    }
    /** Whether the Now panel says it, with the wind's own row: of the present, while it is open. */
    function panelTells() {
      const row = !G.w.joined && frameEl.querySelector(".now-panel:not(.folded) .np-nowind");
      return !!row && !!row.offsetParent && Math.abs(o.epochMs(time) - Date.now()) < 120e3;
    }
    /** The view's own line on it, "" where there is nothing to say. With both boundaries off it is of the field lines, where those are drawn. */
    const windLine = () => (show.mp || show.bs ? (panelTells() ? "" : windSays().line) : rung === "mag" && show.lines && o.feet && fieldModel !== "off" && window.FieldLines ? feetLine("Field lines") : "");
    /** What the footprints rest on where the wind is assumed or old, for the Aurora card: they are those of the spacecraft inside its magnetopause. And the
     *  LEO view's line, with the reason before it. "" while the wind is there and fresh, or no spacecraft is inside. */
    const feetWhy = (what = "Footprints") => { const { short } = windSays(); return short.length && feetAt(time).craft.length ? `${what} are drawn for spacecraft inside the magnetopause ${short.map(x => (x.startsWith("for ") ? x : `for the ${x}`)).join(" and ")}.` : ""; };
    function feetLine(what) { const why = panelTells() ? "" : feetWhy(what), w = windSays(); return why && `${w.why || w.line.replace(w.drawn, "")} ${why}`; }
    /** The view's line on what it still waits for and on what did not come: the craft's positions (S.waits, S.lacks), and the wind; "" where nothing is missing. In
     *  a few words where the figure is as low as a phone's on its side. */
    function lateLine() {
      if (P.H < 420) return ((show.mp || show.bs) && !panelTells() && windSays().brief) || craftLine();
      // (the lines through T89 are on by a visitor's choice, and nothing else on the view says that their Kp is not a measured one)
      const traced = rung === "mag" && fieldModel === "t89" && (show.ref || (show.lines && (hasMMS || S.fleet.length || S.themis.length))) && S.kpSrcNow === undefined && kpGuessed() ? " The field lines are drawn for an assumed Kp of 2." : "";
      return (arrivals() + traced).trim();
    }
    function arrivals() {
      const line = windLine(), craft = craftLine(), { none = "", drawn = "" } = line && (show.mp || show.bs) ? windSays() : {};
      if (none === "wait" && craft.endsWith("not come yet.")) return `The solar wind and some spacecraft positions have not come yet.${drawn}`;
      if (none === "error" && craft.startsWith("No spacecraft")) return `No solar wind and no spacecraft positions: NASA's archives did not send them.${drawn}`;
      return [craft, line].filter(Boolean).join(" ") || otherTime();
    }
    /** The present, at another time of its strip: the wind is measured up to an hour ahead, most orbits are loaded for 13 hours either side. */
    function otherTime() {
      if (!S.nowMissing) return "";
      const ahead = (show.mp || show.bs) && G.w.gap > 3600 && time > G.w.t, craft = [...S.fleet, ...S.themis], away = craft.length > 0 && inFlight(craft).length < craft.length;
      return [ahead && "The solar wind of then is not known yet: the boundaries are drawn for the newest.", away && "Most orbits are loaded for 13 hours either side of the present."].filter(Boolean).join(" ");
    }
    /** Whether something of that line was asked for and did not come, so that asking again can bring it. */
    const missed = () => /did not /.test(craftLine()) || !!(windLine() && windSays().again);
    /** The craft's part of it alone. */
    function craftLine() {
      const w = S.waits || {}, no = S.lacks ? S.lacks() : {};
      return w.mms || w.craft ? "Some spacecraft positions have not come yet." : no.mms && !S.fleet.length && !S.themis.length ? "No spacecraft positions: NASA's archives did not send them."
        : no.craft ? "Some spacecraft positions are missing: NASA's SSCWeb did not send them." : no.mms ? "MMS's positions are missing: NASA's archives did not send them." : no.part ? "Some of MMS's positions are missing: CDAWeb did not send all of them." : "";
    }
    /** The same for the craft near the Sun, on the Sun's own view. */
    const sunCraftLine = () => (S.waits && S.waits.sun ? "Some spacecraft positions have not come yet." : S.lacks && S.lacks().sun ? "Some spacecraft positions are missing: CDAWeb did not send them." : "");
    /** What a region's name rests on where the wind is assumed or old, for a card: ["for an assumed 2 nPa and Bz 0"]; nothing while it is there and fresh. */
    const windWhy = () => windSays().short;
    function wireframe() {
      if (G.wire) return G.wire;
      const B = G.B, map = (p) => aberrate(p, B.ab), all = STATIONS.map((_, i) => i);
      // the magnetopause every 30° of Lin's own azimuth, and the bow shock, a surface of revolution, its one profile
      const bso = G.bs.length === 882 ? bsOutline(B).slice(441).filter((_, i) => i % 5 === 0) : null;
      G.wire = { mp: SceneShell.make(Array.from({ length: 12 }, (_, k) => linStations(k * Math.PI / 6, B)), -B.lin.theta, all, map, 6),
                 bs: bso ? SceneShell.make(Array.from({ length: 12 }, () => bso), 0, all, map, 6) : null };
      return G.wire;
    }
    /** A line through a mesh's points as a smooth curve (each point pulls it, the middles lie on it): the mesh is coarse, its lines are not. */
    function curve(ctx, pts, dash) {
      const N = penOf(ctx, dash), n = pts.length, q = pts.map(p => P.pt(p)), ring = n > 4 && Math.hypot(q[0][0] - q[n - 1][0], q[0][1] - q[n - 1][1]) < 0.5, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const a = ring ? mid(q[0], q[1]) : q[0];
      N.move(a[0], a[1]);
      for (let i = 1; i < n - 1; i++) { const m = i < n - 2 || ring ? mid(q[i], q[i + 1]) : q[n - 1]; N.quad(q[i][0], q[i][1], m[0], m[1]); }
      if (ring) N.quad(q[0][0], q[0][1], a[0], a[1]); else if (n === 2) N.line(q[1][0], q[1][1]);
    }
    /** The station of a shell nearest x [R_E] down the tail, for the rings about it. */
    const stationAt = (S3, x) => { let best = 0, d = Infinity; for (let s = 0; s < S3.nS; s++) { const e = Math.abs(S3.pts[3 * s * S3.nA] - x); if (e < d) { d = e; best = s; } } return best; };
    /** A boundary as a surface once the view tilts: its meridians every 30° and three rings down the tail, the half toward
     *  the viewer clear and the far half faint, and its outline as seen from this side. `cut`: how much of the outline's
     *  strength is given to it. Returns the outline, for its name. */
    function drawShell(ctx, S3, color, a, dash, edge, vis, bold) {
      const f = SceneShell.facing(S3, P.basis.toward), runs = { near: [], far: [] };
      const add = (v) => { const r = SceneShell.split(S3, f, v); runs.near.push(...r.near); runs.far.push(...r.far); };
      for (let k = 0; k < S3.nA; k += S3.nA / 12) add(Array.from({ length: S3.nS }, (_, s) => [s, k]));
      for (const x of [-20, -70, -130]) { const s = stationAt(S3, x); add(Array.from({ length: S3.nA + 1 }, (_, k) => [s, k])); }
      for (const [k, w] of [["far", 0.45], ["near", 1.15]]) {
        ctx.beginPath();
        for (const run of runs[k]) curve(ctx, run, dash);
        stroke(ctx, tailShade(ctx, color, a * w * vis), 0.7, dash);
      }
      // a short closed run is the fold at a cusp's dimple, not the outline: as quiet as the meridians
      const limb = SceneShell.limb(S3, f), fold = (run) => run !== limb[0] && run.length < limb[0].length / 3;
      ctx.beginPath();
      for (const run of limb) if (fold(run)) curve(ctx, run, dash);
      stroke(ctx, tailShade(ctx, color, a * 1.15 * vis), 0.7, dash);
      const outline = (d) => { ctx.beginPath(); for (const run of limb) if (!fold(run)) curve(ctx, run, d); };
      if (bold < 1) { outline(dash); stroke(ctx, tailShade(ctx, color, a * 1.15 * vis), 0.7, dash); }
      if (bold > 0) for (const [w, b, d] of edge) { outline(d); stroke(ctx, tailShade(ctx, color, b * vis * bold), w, d); }
      return limb[0] || null;
    }

    // ── the field topology (the demo's own): traced lines, cut where they leave the drawn magnetopause ──
    let topo = null, topoSegs = null;
    function insideMP(p, B, tails) {
      const m = deaberrate(p, B.ab), r = len3(m);
      if (r < 1e-6) return true;
      const th = Math.acos(clamp(m[0] / r, -1, 1)), phi = Math.atan2(m[2], m[1]) + B.lin.theta;   // Lin's azimuth: GSE's plus θ
      if (th <= Math.PI / 2) return r < Lin.radius(th, phi, B.lin);
      const k = Math.round((((phi % TAU) + TAU) % TAU) / TAU * 72) % 72, e = tails[k];
      return Math.hypot(m[1], m[2]) < tailRho(m[0], e.rhoT, B.rhoInf, e.alpha, B.pr);
    }
    function clipTopology() {
      topoSegs = null;
      if (!topo || !G) return;
      const B = G.B, tails = [];
      for (let k = 0; k < 72; k++) {                      // each azimuth's terminator and slope, as linEdge finds them
        const phi = k / 72 * TAU, n = 240, r1 = Lin.radius(Math.PI / 2, phi, B.lin), th0 = Math.PI / 2 * (n - 1) / n, r0 = Lin.radius(th0, phi, B.lin);
        const dx = 0 - r0 * Math.cos(th0);
        tails.push({ rhoT: r1, alpha: Math.abs(dx) > 1e-9 ? -(r1 - r0 * Math.sin(th0)) / dx : 0 });
      }
      topoSegs = { closed: [], open: [] };
      for (const l of topo.lines) {
        const out = l.topology === "closed" ? topoSegs.closed : topoSegs.open, p = l.p;
        let run = [];
        for (let i = 0; i + 2 < p.length; i += 3) {
          const q = [p[i], p[i + 1], p[i + 2]];
          if (insideMP(q, B, tails)) run.push(q);
          else { if (run.length > 1) out.push(run); run = []; }
        }
        if (run.length > 1) out.push(run);
      }
    }

    // ── the zoom rungs (HeroZoom): the Magnetosphere fits MMS's track and the magnetosphere; Moon, L1 and Sun are boxes
    //    about their centers with a 4 % margin; LEO looks at the Earth through an Earth-fixed, north-up camera ──
    const AU = S.solar ? S.solar.au_RE : 23455;
    const RUNGS = {
      leo: { center: [0, 0, 0], extent: [1.30, 1.30] },
      mag: null,
      moon: { center: [0, 0, 0], extent: [68, 66] },
      l1: { center: [90, 0, 0], extent: [236, 95] },
      sun: { center: [AU, 0, 0], extent: [1.78 * AU, 1.78 * AU] },
      interstellar: { center: [AU, 0, 0], extent: [205 * AU, 205 * AU] },   // HeroZoom.interstellar: 205 AU to the frame's edge
      jupiter: { center: [0, 0, 0], extent: [30, 30] },     // HeroZoom.jupiterSystem: Jupiter radii, JSO; Callisto's orbit is 26.3
      mars: { center: [0, 0, 0], extent: [3.4, 3.4] },      // HeroZoom.mars: Mars radii, MSO; the shock's flanks, Phobos, MAVEN's apoapsis
      mercury: { center: [0, 0, 0], extent: [4.2, 4.2] },   // HeroZoom.mercury: Mercury radii, MSO; the bow shock's flanks
    };
    let rung = "mag", zoomFrom = null;
    // [zoom] Zooming through from view to view (js/zoomview.js, made further down; every hook of it here has this mark). `glide`: the change
    // being drawn; `passing`: views are only being passed, so that nothing is loaded and nobody is told. On a page without it, nothing
    let through = { on: false, glide: null, passing: false, stop: () => false, drawn() {}, drawWay() {}, edgeSign() {}, signUnder: () => null };
    const leoCam = { lat: 57, lon: -102, zoom: 1 };      // LEOCamera.earthHome; zoom 1…8 (LEOCamera.zoomRange), live page only
    // ── the present's globe (js/now-globe.js): where the globe stands on the figure, the layers drawn on it, and a camera
    //    that keeps the night side in front as the Earth turns, until the reader turns the globe ──
    let leoFrame = null, leoLayer = null, leoLook = null, leoTurn = null, leoHeld = null;   // leoHeld: the side let go of by a zoom into it, taken again with the whole globe
    /** The camera of the night view: over the meridian where it is midnight, `lat` north or south. look.at(): the time [s] whose midnight it is where that is not the one shown (js/now-globe.js, hold), or null. */
    function leoFollow() {
      if (!leoLook) return;
      const M = frameAt("geo", (leoLook.at && leoLook.at()) ?? time), night = () => { const v = Math.atan2(-M[1], -M[0]) / DEG; return leoMoving() ? v : Math.round(v * 4) / 4; };   // midnight: GEO's −X̂(GSE). At rest by the minute, so that a sharp globe is worked out once a minute
      const lon = leoLook.lon ?? night(), lat = leoLook.lat;
      if (!leoTurn) { leoCam.lat = lat; leoCam.lon = lon; }
      else {
        const u = clamp((performance.now() - leoTurn.t0) / 900, 0, 1), e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
        const dl = ((lon - leoTurn.lon) % 360 + 540) % 360 - 180;
        leoCam.lat = leoTurn.lat + (lat - leoTurn.lat) * e; leoCam.lon = ((leoTurn.lon + dl * e) + 540) % 360 - 180;
        if (u >= 1) leoTurn = null; else requestAnimationFrame(request);
      }
      if (leoLook.lon != null && !leoTurn) leoLook = null;   // a place on the ground, reached: the camera is the reader's again
    }
    /** The globe turns to `look`, eased, where it is in front. */
    function leoTurnTo(look, still) {
      leoTurn = look && !still && P && rung === "leo" && !calm() ? { t0: performance.now(), lat: leoCam.lat, lon: leoCam.lon } : null;
      leoLook = look; leoHeld = null;
    }
    /** [zoom] The present's globe keeps its night side in front. A zoom in on a place of it (`inOn`) lets go of that side; with the whole globe back it is taken
     *  again. Whether the camera is free to go to the place. */
    function leoLetGo(inOn) {
      if (leoLook && inOn && leoCam.zoom > 1.001) { leoHeld = leoLook; leoLook = leoTurn = null; if (leoLayer.turned) leoLayer.turned(false); }
      else if (leoHeld && leoCam.zoom < 1.001) { leoTurnTo(leoHeld); if (leoLayer.turned) leoLayer.turned(true); }
      return !leoLook;
    }
    const leoMoving = () => dragging || !!zooming || !!(drag && drag.moved) || !!through.glide || !!leoTurn || !!(leoLayer && leoLayer.moving && leoLayer.moving());
    function leoBasis() {
      leoFollow();
      const M = frameAt("geo", time), la = leoCam.lat * DEG, lo = leoCam.lon * DEG;
      const n = mul(M, [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]);
      const east = mul(M, [-Math.sin(lo), Math.cos(lo), 0]);
      const north = mul(M, [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)]);
      return { right: east, down: north.map(x => -x), toward: n };
    }
    // ── zoom (Helios's HeroSceneZoom, 2026-11-09): every view zooms about the pointer with the scroll wheel, a pinch or
    //    ⌘-scroll, and a two-finger swipe pans it once zoomed (until then the swipe does nothing, as in Helios). Each
    //    view keeps its own zoom; a chip under the view buttons says how far and goes back to the view's own framing.
    //    LEO zooms about the Earth: its camera is Earth-fixed and north up. ──
    const zoomFocus = {}, sceneF = {};                      // rung → offset of the frame's center (world units); rung → factor
    // LEO 1 to 8; Interstellar 0.5 to 40; the Jupiter rung 0.1 to 28 (±300 R_J in to the footprints); Mars 0.4 to 6 (out to
    // Deimos's orbit, in to MAVEN's periapsis); the rest the app's 0.5 to 60
    const ZOOM_RANGE = { leo: [1, 8], interstellar: [0.5, 40], jupiter: [0.1, 28], mars: [0.4, 6], mercury: [0.3, 6] };   // Mercury: MESSENGER's apoapsis to its periapsis
    // [zoom] (with the views linked the Sun view goes out to 0.35: Jupiter's whole orbit is on it there, so that one can zoom in on Jupiter,
    // and its scale is the Interstellar view's at 40)
    // The present's globe is larger than its screen at 1: it goes out until all of it is seen (the page's `whole`).
    const leoLow = () => { const f = leoFrame && P && leoFrame(P.W, P.H); return f && f.whole ? Math.min(1, f.whole.r / f.r) : 1; };
    const zoomRange = (r) => (r === "leo" ? [leoLow(), ZOOM_RANGE.leo[1]] : r === "sun" && show.zoomThrough ? [0.35, 60] : ZOOM_RANGE[r] || [0.5, 60]);
    const zoomOf = (r) => (r === "leo" ? leoCam.zoom : r === "interstellar" ? farZoom : r === "jupiter" ? jupZoom : r === "mars" ? marsZoom : r === "mercury" ? mercuryZoom : sceneF[r] ?? 1);
    function setZoomOf(r, f) {
      if (r === "leo") { leoCam.zoom = f; leoCache = null; } else if (r === "interstellar") farZoom = f;
      else if (r === "jupiter") jupZoom = f; else if (r === "mars") marsZoom = f; else if (r === "mercury") mercuryZoom = f; else sceneF[r] = f;
    }
    const zoomIdentity = (r) => Math.abs(zoomOf(r) - 1) < 1e-6 && !(zoomFocus[r] || [0, 0, 0]).some(v => v !== 0);
    /** `seat`: where the view stands on the figure (seatOf). */
    function framing(seat) {
      const b = baseFraming(seat, rung), d = rung === "leo" ? null : zoomFocus[rung];
      return { scale: b.scale * zoomOf(rung), c: d ? b.c.map((v, i) => v + d[i]) : b.c };
    }
    function baseFraming({ w: W, h: fh, r }, key) {
      const R = RUNGS[key];
      if (r) return { scale: r, c: R.center };
      if (R) return { scale: Math.min(W * 0.92 / (2 * R.extent[0]), fh * 0.92 / (2 * R.extent[1])), c: R.center };
      const m = 0.14, on = held || box;
      const minX = Math.min(16, 0, -2, on.minX), maxX = Math.max(16, 0, -2, on.maxX);
      const minY = Math.min(-15, on.minY), maxY = Math.max(15, on.maxY);
      const cy = (minY + maxY) / 2, maxAbsX = Math.max(Math.abs(minX), Math.abs(maxX), 1), spanY = Math.max(maxY - minY, 1);
      return { scale: Math.min(W * (1 - 2 * m) / (2 * maxAbsX), fh * (1 - 2 * m) / spanY), c: [0, cy, 0] };
    }
    /** How far the present's open panel, or its lines, reach in from the left [px], 0 where they are folded away or lie across the view. */
    function cardLeft(W) {
      const x0 = cv.getBoundingClientRect().left;
      let x = 0;
      for (const el of frameEl.querySelectorAll(".now-panel:not(.folded), .ng-rows")) if (el.offsetParent) { const r = el.getBoundingClientRect().right - x0; if (r < W * 0.5) x = Math.max(x, r); }
      return x;
    }
    /** Where view `k` stands on a figure W × H under a bar of `top` px: the part it fits in (w × h), its middle (ox, oy), and for the present's
     *  globe (leoFrame) its radius r. The zoom from view to view asks it of both views (js/zoomview.js). */
    function seatOf(k, W, H, top) {
      if (k === "leo" && leoFrame) {
        const f = leoFrame(W, H), g = f.whole, u = g && leoCam.zoom < 1 ? clamp((1 - leoCam.zoom) / Math.max(1e-6, 1 - g.r / f.r), 0, 1) : 0;   // zoomed out below 1 it moves to where all of it has room
        return { w: W, h: Math.max(100, H - top), ox: u ? f.x + (g.x - f.x) * u : f.x, oy: u ? f.y + (g.y - f.y) * u : f.y, r: f.r };
      }
      const room = roomOf(H), h = Math.max(100, H - top - (room.foot || (H < 420 ? 48 : 0)));   // a phone on its side: the scene stands above the time bar
      const left = room.left || (k === "l1" || (k === "moon" && W < 1500) ? cardLeft(W) : 0);   // L1's monitors would lie under the present's open panel: the view fits beside it. So would the Moon, but in a wide window
      const up = k === "leo" && W >= 600 && H > W * 1.1 && (window.HsoDevice || {}).hand ? Math.min(H * 0.08, 90) : 0;   // (an upright iPad: the cards at the globe's foot reach over less of it)
      return { w: W - left, h, ox: (W + left) / 2, oy: h / 2 + top - up };
    }
    /** On a phone and a tablet: whether one of the globe's names lies where a word `half` wide to each side would stand at w. (A small globe's names come up to its limb.) */
    const nameAt = (w, half) => !!HAND.hand && !!(leoLayer && leoLayer.names) && leoLayer.names().some(({ box: t }) => t && w[0] + half > t[0] && w[0] - half < t[0] + t[2] && w[1] + 7 > t[1] && w[1] - 7 < t[1] + t[3]);
    /** What the present's words take of the figure's foot and left side on a phone and a tablet (js/now-globe.js, frame.room). */
    const roomOf = (H) => (leoFrame && leoFrame.room ? leoFrame.room(H) : { foot: 0, left: 0 });
    /** [zoom] `cam`: given for the view zoomed out of or in from, while it is still drawn: its camera { scale, c, basis } and its sky's { basis, c }. */
    function project(W, H, top, cam = null) {
      const seat = seatOf(rung, W, H, top), { ox, oy } = seat;
      let { scale, c } = framing(seat), sky = null;
      const base = scale / zoomOf(rung);                     // the view's own framing, for zoom and pan between redraws
      if (zoomFrom) {                                       // a change of rung, eased over 0.45 s
        const u = calm() ? 1 : clamp((performance.now() - zoomFrom.t0) / (zoomFrom.ms || 450), 0, 1), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
        scale = Math.exp(Math.log(zoomFrom.scale) + (Math.log(scale) - Math.log(zoomFrom.scale)) * e);
        c = c.map((v, i) => zoomFrom.c[i] + (v - zoomFrom.c[i]) * e);
        if (u >= 1) zoomFrom = null; else request();
      }
      let scr, basis;
      if (rung === "leo") {
        basis = leoBasis();
        scr = (p) => [dot(p, basis.right), dot(p, basis.down), dot(p, basis.toward)];
      } else {
        const ca = Math.cos(view.az), sa = Math.sin(view.az), ct = Math.cos(view.tilt), st = Math.sin(view.tilt);
        scr = (p) => {
          const qx = p[0] - c[0], qy = p[1] - c[1], qz = (p[2] || 0) - c[2], x1 = qx * ca - qy * sa, y1 = qx * sa + qy * ca;
          return [-x1, y1 * ct - qz * st, y1 * st + qz * ct];
        };
        basis = { right: [-ca, sa, 0], down: [sa * ct, ca * ct, -st], toward: [sa * st, ca * st, ct] };
      }
      if (cam || through.glide) {                           // [zoom] to this view: the camera on its way
        // the sky stays as each view has it: turned and moved with the camera, the stars would sweep over the whole figure
        sky = cam ? cam.sky : { basis, c: [ox - dot(c, basis.right) * scale, oy - dot(c, basis.down) * scale] };
        ({ scale, c, basis } = cam || through.camera({ scale, c, basis, ox, oy }));
        scr = (p) => { const q = [p[0] - c[0], p[1] - c[1], (p[2] || 0) - c[2]]; return [dot(q, basis.right), dot(q, basis.down), dot(q, basis.toward)]; };
      }
      const pt = (p) => { const q = scr(p); return [ox + q[0] * scale, oy + q[1] * scale]; }, skyB = sky ? sky.basis : basis;
      const earth = pt([0, 0, 0]), skyC = rung === "sun" || rung === "interstellar" ? [ox, oy] : sky ? sky.c : earth;
      return {
        W, H, top, ox, oy, base, scale, c, pt, basis, earth, az: view.az, tilt: sky ? Math.acos(clamp(basis.toward[2], -1, 1)) : view.tilt, skyCam: { basis: skyB, c: skyC },
        skyBasis: rung === "interstellar" ? farSkyBasis(skyB) : rung === "jupiter" ? jupSkyBasis(skyB) : rung === "mars" ? marsSkyBasis(skyB) : rung === "mercury" ? mercurySkyBasis(skyB) : skyB,
        depth: (p) => scr(p)[2],
        onEarthDisc: (q) => (q[0] - earth[0]) ** 2 + (q[1] - earth[1]) ** 2 < scale * scale,
        hidden(p) { return scr(p)[2] < scr([0, 0, 0])[2] && this.onEarthDisc(pt(p)); },
        focal: H / 2 / Math.tan(55 * Math.PI / 360), skyC,
        sky(d) {                                            // a direction at infinity, through the star sky's pinhole camera
          const z = -dot(d, skyB.toward);
          return z > 1e-6 ? [skyC[0] + this.focal * dot(d, skyB.right) / z, skyC[1] + this.focal * dot(d, skyB.down) / z] : null;
        },
      };
    }

    // ── drawing helpers ──
    // Lines and shapes are cut a little outside the figure (js/scene-paths.js): zoomed in 60 times, the browser worked out every dash of a bow shock
    // several hundred thousand pixels long, 170 ms a frame.
    const boxNow = () => ScenePaths.boxOf(P.W, P.H), flatPt = (p) => P.pt([p[0], p[1], 0]);
    /** A pen for a line that is to be stroked with `dash`. */
    const penOf = (ctx, dash) => ScenePaths.pen(ctx, boxNow(), dash ? dash.reduce((a, b) => a + b, 0) : 0);
    /** A line through the points, to be stroked with `dash`. flat: the points are [x, y]. A null in `pts` is a break. */
    function path(ctx, pts, dash, flat) {
      const N = penOf(ctx, dash);
      ctx.beginPath();
      let on = false;
      for (const p of pts) { if (!p) { on = false; continue; } const q = flat ? flatPt(p) : P.pt(p); if (on) N.line(q[0], q[1]); else { N.move(q[0], q[1]); on = true; } }
    }
    /** Closed shapes, to be filled. */
    function shape(ctx, list, flat) {
      ctx.beginPath();
      for (const pts of list) {
        const q = ScenePaths.area(pts.map(flat ? flatPt : (p) => P.pt(p)), boxNow());
        q.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        if (q.length) ctx.closePath();
      }
    }
    /** A circle's outline, likewise only the part that can be on the figure. */
    function arcNear(ctx, x, y, r) {
      const cx = P.W / 2 - x, cy = P.H / 2 - y, d = Math.hypot(cx, cy), h = Math.hypot(P.W, P.H) / 2 + 40;
      ctx.beginPath();
      if (d + r <= h || r < h || d < 1) { ctx.arc(x, y, r, 0, TAU); return; }
      if (Math.abs(d - r) >= h) return;
      const mid = Math.atan2(cy, cx), a = Math.acos(clamp((d * d + r * r - h * h) / (2 * d * r), -1, 1));
      ctx.arc(x, y, r, mid - a, mid + a);
    }
    /** The down-tail fade every boundary layer takes: opaque sunward of x = −70, gone by −200. */
    function tailShade(ctx, color, a) {
      const p0 = P.pt([-70, 0, 0]), p1 = P.pt([-200, 0, 0]);
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], l2 = dx * dx + dy * dy;
      if (l2 < 1) return rgba(color, a);
      // where the whole figure is on one side of the fade it is one color, which fills it in a fraction of a gradient's time
      const at = [[-40, -40], [P.W + 40, -40], [-40, P.H + 40], [P.W + 40, P.H + 40]].map(([x, y]) => ((x - p0[0]) * dx + (y - p0[1]) * dy) / l2);
      if (Math.max(...at) <= 0) return rgba(color, a);
      if (Math.min(...at) >= 1) return rgba(color, 0);
      const g = ctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
      g.addColorStop(0, rgba(color, a)); g.addColorStop(1, rgba(color, 0));
      return g;
    }
    function stroke(ctx, style, width, dash, cap) {
      ctx.strokeStyle = style; ctx.lineWidth = width; ctx.setLineDash(dash || []);
      ctx.lineCap = cap || "butt"; ctx.lineJoin = cap === "round" ? "round" : "miter";
      ctx.stroke();
    }
    function text(ctx, s, x, y, font, color, align = "center", halo = false) {
      ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "middle";
      if (halo) { ctx.lineWidth = 2.6; ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(5,5,8,0.72)"; ctx.strokeText(s, x, y); }   // a name over a globe or lines, as js/scene-names.js draws them
      ctx.fillText(s, x, y);
    }
    function circle(ctx, x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = fill; ctx.fill(); }

    // ── the names on the scene, kept off each other (js/scene-names.js) ──
    const newNames = () => (window.SceneNames ? window.SceneNames(calm) : plainNames());
    let names = newNames(), namesLeft = null, namesOf = null;   // [zoom] (while one view changes into another, the one left has its own: of the change namesOf)
    /** Without js/scene-names.js: each name above its mark, where it falls. */
    function plainNames() {
      let items = [];
      const no = () => {};
      return { begin() { items = []; }, block: no, mark: no, take: no, free: () => true, placed: [], blocks: [], add(it) { items.push(it); }, width: (c, font, s) => { c.font = font; return c.measureText(s).width; },
        flush(c) {
          for (const it of items) {
            const x = it.q[0], y = it.q[1] - (it.r || 0) - 9;
            if (it.draw) it.draw(c, [x - it.size[0] / 2, y - it.size[1], x + it.size[0] / 2, y], 1);
            else it.rows.slice().reverse().forEach((r, i) => text(c, r.s, x, y - 11 * i, r.font, r.color));
          }
          return false;
        } };
    }
    // What stands over the scene, whose place no name takes: the title and the view buttons, the cards, the time bar, the
    // folded windows, and whatever else carries data-scene-clear. (The views one by one: in a low window their row has no box
    // of its own.) Measured again twice a second at most, and after a click.
    const OVER = ".hso-title, .hso-chips > *, .hso-row.rungs > *, .hso-zchip, .stage-fs, .hv-btn, .hso-time, .hs-card, .hso-far, .hso-jmoon, .hso-jup, .hso-mars, .hso-mercury, .now-panel, .ng-edge, #stage-dock > *, [data-scene-clear]";
    const frameEl = (root.closest && root.closest("#stage")) || root;
    let over = [], overAt = -1e9, barY = Infinity;          // barY: the time bar's top, px
    function overScene() {
      const now = performance.now();
      if (now - overAt < 450) return over;
      overAt = now;
      const c = cv.getBoundingClientRect(), was = over;
      over = [];
      for (const el of frameEl.querySelectorAll(OVER)) {
        const r = el.getBoundingClientRect();
        if (el.classList.contains("hso-time")) barY = r.height > 1 ? r.top - c.top : Infinity;
        if (r.width > 1 && r.height > 1) over.push([r.left - c.left - 5, r.top - c.top - 4, r.right - c.left + 5, r.bottom - c.top + 4]);
      }
      if (String(was) !== String(over)) request();
      return over;
    }
    frameEl.addEventListener("click", () => { setTimeout(() => { overAt = -1e9; request(); }, 60); });
    /** Before a frame's names: the canvas, the rulers' strips, and what stands over the scene. */
    function namesBegin() {
      noteTop = Infinity;
      names.begin(P.W, P.H, [34, 6, 6, 30]);
      for (const b of overScene()) names.block(b);
      const room = roomOf(P.H); names.block([room.left, P.H - room.foot - 78, 92 + room.left, P.H]);   // the axes, beside the present's column where it has one
    }
    /** After its marks: the names go down, and another frame follows while one still glides. */
    function namesEnd(ctx) { if (names.flush(ctx, performance.now())) request(); }
    const oneLine = (s, font, color, h = 11) => [{ s, font, color, h }];
    // ── the scene's own lines, on what is missing or assumed ──
    let noteTop = Infinity;                                // the top row's y of the highest one the view has so far
    /** A line of the view's own at its lower left, right of the ruler, in as many rows as it takes, the last at y. `right`: where the room ends; `again`: with "Ask again"
     *  behind it, in a row of its own where the last has no room for it; `low`: on a phone on its side too, which has no room for the others.
     *  Where a card lies over its place it is not drawn, as the card says it; with `move`, for what no card says, it goes above the card (-1) or below it (1: y is then
     *  the first row's), as long as it stays in its half of the view. Where that is no help, beside the present's column: right of what lies there. */
    function sceneNote(ctx, s, y, { right = P.W - 14, again = false, low = false, move = 0 } = {}) {
      if (P.H < 420 && !low) return;
      const foot = roomOf(P.H).foot;
      if (foot && move < 1) y = Math.min(y, P.H - foot - 34);   // a phone or a tablet: over the ruler's numbers
      const font = `9px ${MONO}`, wide = (r) => names.width(ctx, font, r), link = again && !asked ? askLink() : 0, y0 = y;
      let x, rows, end, own, tall, far;
      const from = (left) => { x = left; rows = inLines(ctx, font, s, right - x); end = x + wide(rows[rows.length - 1]); own = link > 0 && end + link > right; tall = 13 * (rows.length - 1) + (own ? 14 : 0); far = Math.max(...rows.map(r => x + wide(r)), link ? (own ? x - 5 : end + 3) + link : 0); };
      const under = (b) => b[0] < far && b[2] > x && b[1] < y + 6 && b[3] > y - tall - 6;
      from(56);
      if (move > 0) y += tall;
      for (let b; (b = overScene().filter(under)).length;) {
        y = move > 0 ? Math.max(...b.map(q => q[3])) + 7 + tall : Math.min(...b.map(q => q[1])) - 7;
        if (!move || (move > 0 ? y > P.H / 2 : y - tall < P.H / 2)) {
          const col = move < 0 && !foot && x === 56 ? overScene().filter(q => q[0] < 56 + 20 && q[2] < P.W / 2 && q[1] < y0 + 6 && q[3] > y0 - 20) : [];
          if (col.length) { y = y0; from(Math.max(...col.map(q => q[2])) + 7); if (!overScene().some(under)) break; }
          if (link) askBtn.hidden = true;
          return;
        }
      }
      const top = y - tall;
      if (rung === "leo" && HAND.hand) { ctx.fillStyle = "rgba(5,5,7,0.72)"; ctx.beginPath(); ctx.roundRect(x - 7, top - 9, far - x + 14, tall + 18, 6); ctx.fill(); }   // (read over land and cloud, on a tablet and a phone)
      rows.forEach((r, i) => text(ctx, r, x, top + 13 * i, font, "rgba(255,255,255,0.7)", "left"));
      if (link) { asked = true; askBtn.style.left = `${Math.round(own ? x - 5 : end + 3)}px`; askBtn.style.top = `${Math.round(y - askBtn.offsetHeight / 2)}px`; }
      names.block([x - 4, top - 7, far + 4, y + 7]);
      noteTop = Math.min(noteTop, top);
    }
    /** "Ask again", a button of the page's behind the first line of a frame that names what did not come: that is asked for once more (S.askAgain). It lies under the
     *  cards, as the line does. Returns its width. */
    let askBtn = null, asked = false;                      // asked: this frame has the link already
    function askLink() {
      if (!S.askAgain) return 0;
      if (!askBtn) {
        askBtn = Object.assign(document.createElement("button"), { type: "button", className: "hso-again", textContent: "Ask again", title: "Ask the archives once more for what did not come" });
        askBtn.addEventListener("click", () => { S.askAgain(); request(); });
        cv.after(askBtn);
      }
      askBtn.hidden = false;
      return askBtn.offsetWidth;
    }
    /** A text in lines no wider than `max`: broken at its middle dots or after a sentence where that is enough, at a space where not. */
    function inLines(ctx, font, s, max) {
      const out = [];
      for (let rest = s; rest;) {
        if (names.width(ctx, font, rest) <= max) { out.push(rest); break; }
        let cut = null;
        for (const re of [/ · |\. /g, / /g]) {
          for (const m of rest.matchAll(re)) { const head = rest.slice(0, m.index + (m[0] === ". " ? 1 : 0)); if (names.width(ctx, font, head) <= max) cut = [head, rest.slice(m.index + m[0].length)]; }
          if (cut) break;
        }
        if (!cut) { out.push(rest); break; }
        out.push(cut[0]); rest = cut[1];
      }
      return out;
    }

    /** The stars are kept in GSE at the page's moment. On the Interstellar rung the view's axes are the ecliptic of J2000
     *  turned to the upwind longitude, so the camera's axes are turned back into GSE: about the ecliptic pole, by the
     *  Sun's longitude seen from the Earth less the upwind longitude. */
    function farSkyBasis(b) {
      if (!window.Heliosphere || !o.epochMs) return b;
      const e = window.Heliosphere.planet("earth", o.epochMs(S.epoch)), th = Math.atan2(-e[1], -e[0]) - window.Heliosphere.FLOW.lon * DEG;
      const c = Math.cos(th), s = Math.sin(th), back = (v) => [v[0] * c + v[1] * s, -v[0] * s + v[1] * c, v[2]];
      return { right: back(b.right), down: back(b.down), toward: back(b.toward) };
    }

    // ── the star sky (StarSkyLayer: a 55° pinhole camera along the view; each star a Gaussian, added like light) ──
    let skyCache = null;
    const sprites = new Map();
    function sprite(c) {                                   // a Gaussian to 2.6 σ in the star's color, cached by color
      const key = c.map(v => Math.min(15, Math.floor(v * 16))).join(",");
      let s = sprites.get(key);
      if (s) return s;
      s = document.createElement("canvas"); s.width = s.height = 32;
      const g = s.getContext("2d"), img = g.createImageData(32, 32), sig = 16 / 2.6;
      const rgb = key.split(",").map(v => +v * 16 + 8);
      for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) {
        const dx = (i + 0.5 - 16) / sig, dy = (j + 0.5 - 16) / sig, q = dx * dx + dy * dy, k = 4 * (j * 32 + i);
        img.data[k] = rgb[0]; img.data[k + 1] = rgb[1]; img.data[k + 2] = rgb[2];
        img.data[k + 3] = q > 6.76 ? 0 : 255 * Math.exp(-0.5 * q);
      }
      g.putImageData(img, 0, 0);
      sprites.set(key, s);
      return s;
    }
    function drawStars(ctx, dpr) {
      const key = [P.W, P.H, dpr, P.skyBasis.toward.map(v => v.toFixed(4)).join(), P.skyBasis.right.map(v => v.toFixed(4)).join(), P.skyC[0].toFixed(1), P.skyC[1].toFixed(1)].join("|");
      const left = through.glide && rung === through.glide.from ? through.glide : null;     // [zoom] (the view left keeps its own until it is gone)
      let sky = left ? left.sky : skyCache;
      if (!sky || sky.key !== key) {
        const w = Math.round(P.W * dpr), h = Math.round(P.H * dpr);
        const c = sky && sky.cv.width === w && sky.cv.height === h ? sky.cv : document.createElement("canvas");
        c.width = w; c.height = h;
        const g = c.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.fillStyle = rgba(DS.well); g.fillRect(0, 0, P.W, P.H);
        g.globalCompositeOperation = "lighter";
        const b = P.skyBasis, fwd = [-b.toward[0], -b.toward[1], -b.toward[2]];
        for (let i = 0; i < nStars; i++) {
          const k = i * 7, d = [stars[k], stars[k + 1], stars[k + 2]], z = dot(d, fwd), mag = stars[k + 3];
          if (z < 0.05 || mag > 7.5) continue;
          const x = P.skyC[0] + P.focal * dot(d, b.right) / z, y = P.skyC[1] + P.focal * dot(d, b.down) / z;
          if (x < -8 || y < -8 || x > P.W + 8 || y > P.H + 8) continue;
          const rel = Math.pow(10, -0.4 * (mag - 7.5)), sz = 2 * 2.6 * 0.55 * (0.75 + 0.42 * Math.log10(Math.max(rel, 1)));
          g.globalAlpha = clamp(0.07 * Math.sqrt(rel), 0, 1);
          g.drawImage(sprite([stars[k + 4], stars[k + 5], stars[k + 6]]), x - sz / 2, y - sz / 2, sz, sz);
        }
        sky = { key, cv: c };
        if (left) left.sky = sky; else skyCache = sky;
      }
      ctx.drawImage(sky.cv, 0, 0, P.W, P.H);
    }
    function skySun() {
      const q = P.sky([1, 0, 0]);
      if (!q) return null;
      const r = Math.max(2.5, P.focal * Math.tan(0.004652)), m = r * 8;
      return q[0] > -m && q[0] < P.W + m && q[1] > -m && q[1] < P.H + m && !P.onEarthDisc(q) ? { q, r } : null;
    }
    function drawSkySun(ctx, s) {
      const [x, y] = s.q, glow = s.r * 8, g = ctx.createRadialGradient(x, y, s.r, x, y, glow);
      g.addColorStop(0, "rgba(255,241,234,0.6)"); g.addColorStop(0.3, "rgba(255,224,138,0.2)"); g.addColorStop(1, "rgba(255,224,138,0)");
      circle(ctx, x, y, glow, g); circle(ctx, x, y, s.r, "#fff");
    }
    function drawSkyPlanets(ctx) {
      for (const sp of S.planets) {
        const q = P.sky(sp.dir);
        if (!q || P.onEarthDisc(q) || q[0] < -40 || q[0] > P.W + 40 || q[1] < -40 || q[1] > P.H + 40) continue;
        const c = parseInt(sp.tint.slice(1), 16);
        circle(ctx, q[0], q[1], 6, rgba(c, 0.16)); circle(ctx, q[0], q[1], 2.2, rgba(c));
        names.mark(q[0], q[1], 4);
        names.add({ key: `sky-${sp.name}`, q, r: 5, sides: "RLBAESWT", prio: 20,
                    rows: [{ s: `${sp.glyph} ${sp.name}`, font: `600 9.5px ${MONO}`, color: rgba(c), h: 11 }, { s: `${sp.au.toFixed(2)} AU`, font: `8.5px ${MONO}`, color: rgba(c, 0.75), h: 11 }] });
      }
    }

    // ── the Earth: a lit globe turned for the instant, a glow and two rims (drawEarth, Globe3D) ──
    let tex = null;
    // Without its map a globe stays plain; how often a map is asked for: js/stage-wait.js, whose globe has the Earth's already
    const mapOf = (src, opts) => window.StageWait.pixels(src, opts), noMap = (e) => console.warn("[map]", e.message);
    mapOf("assets/img/earth-equirect.jpg").then((T) => { tex = T; request(); }, noMap);
    let moonTex = null;
    /** The Moon's map: at once, but on the present's globe only when a view with the Moon in it is drawn. */
    let moonAsked = false;
    const askMoon = () => { if (moonAsked) return; moonAsked = true; mapOf("assets/img/moon-equirect.jpg").then((T) => { moonTex = T; request(); }, noMap); };
    if (!window.NOW_GLOBE) askMoon();
    // The Sun as Helios builds it (SunModel.swift): a map of the whole surface at 13:07 from seven SDO/AIA 193 Å images,
    // the near side from the image of the moment and the far side from those of the rotation before, carried forward by
    // differential rotation (prepare_hso_sun.py); here it is turned to the view and drawn as a sphere.
    let sunMap = null, sunHit = null, helioHits = [];
    // live (o.sunDisc): no map of the whole surface, but SDO's images of the moment and of the rotation before it
    // ({ times: newest first, sources, ask, url, reach, discPx: the disc's radius in a 512-px render, label }), fetched the
    // first time the Sun rung is drawn and drawn as a globe by sunGlobe below. sunImgs: each exposure in hand under its
    // own time, { ms, url, im, mips }, newest first
    const sunImgs = [];
    let sunImgsAsked = false, sunImgSerial = 0;
    function askSunImages() {
      if (sunImgsAsked || !o.sunDisc || sunMap) return;
      sunImgsAsked = true;
      const D = o.sunDisc, near = (e, t) => e && e !== "failed" && Math.abs(e.ms - t) <= D.reach, taken = new Set();
      let next = 1, src = null;
      const picture = (e) => new Promise((res) => {           // the exposure's own render; two times with the same nearest exposure share it
        if (taken.has(e.id)) { res(); return; }
        taken.add(e.id);
        const f = { ms: e.ms, url: D.url(src, e.ms), im: null, mips: [] }, im = new Image();
        im.decoding = "async";
        const done = () => { f.im = im; sunImgs.push(f); sunImgs.sort((p, q) => q.ms - p.ms); sunImgSerial++; request(); res(); };
        im.onload = () => (im.decode ? im.decode().then(done, done) : done());
        im.onerror = () => res();
        im.src = f.url;
      });
      const rest = async () => { while (next < D.times.length) { const t = D.times[next++], e = await D.ask(src, t); if (near(e, t)) await picture(e); } };
      (async () => {                                          // the image of the moment first, two requests in flight at most
        let e = null;
        for (const s of D.times.length ? D.sources : []) { e = await D.ask(s, D.times[0]); if (near(e, D.times[0]) || e === "failed") { src = s; D.label = s.label; break; } }
        if (!src) return;                                     // no instrument has a picture near the moment: the Sun stays plain
        rest();
        if (near(e, D.times[0])) await picture(e);
        rest();
      })();
    }
    const helioRings = new Map();                           // one ring object per craft, so the hover test can compare them
    if (o.sun !== null) fetch(o.sun || "assets/data/hso/sun.json").then(r => r.json()).then(m => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement("canvas"); c.width = m.width; c.height = m.height;
        const g = c.getContext("2d"); g.drawImage(im, 0, 0);
        sunMap = Object.assign({ d: g.getImageData(0, 0, m.width, m.height).data }, m);
        request();
      };
      im.src = m.map;
    }).catch(() => {});
    /** The sphere's picture for one view (SunSphereCache + SunSurface.render): each pixel's surface normal turned into the
     *  Sun-fixed frame, the map sampled bilinearly, the limb law the newest image shows drawn back on, half again as bright
     *  as the images (SunDrawing.brightness); kept until the view or the size changes. */
    const sunCv = document.createElement("canvas");
    let sunKey = "";
    function sunSphere(size, b) {
      const key = [size, b.right.map(v => v.toFixed(4)).join(), b.down.map(v => v.toFixed(4)).join()].join("|");
      if (key === sunKey) return sunCv;
      sunKey = key;
      const M = sunMap, A = M.axes, W = M.width, H = M.height, law = M.law, k = M.brightness, half = size / 2;
      const rx = dot(b.right, A.meridian), ry = dot(b.right, A.west), rz = dot(b.right, A.pole);
      const dx_ = dot(b.down, A.meridian), dy_ = dot(b.down, A.west), dz_ = dot(b.down, A.pole);
      const tx_ = dot(b.toward, A.meridian), ty_ = dot(b.toward, A.west), tz_ = dot(b.toward, A.pole);
      sunCv.width = sunCv.height = size;
      const gc = sunCv.getContext("2d"), img = gc.createImageData(size, size), d = img.data, m = M.d;
      for (let py = 0; py < size; py++) {
        const dy = (py + 0.5 - half) / half;
        for (let px = 0; px < size; px++) {
          const dx = (px + 0.5 - half) / half, rr = dx * dx + dy * dy;
          const edge = clamp((1 - Math.sqrt(rr)) * half + 0.5, 0, 1);
          if (edge <= 0) continue;
          const mu = Math.sqrt(Math.max(0, 1 - rr));
          const nx = rx * dx + dx_ * dy + tx_ * mu, ny = ry * dx + dy_ * dy + ty_ * mu, nz = rz * dx + dz_ * dy + tz_ * mu;
          const fx = (Math.atan2(ny, nx) / TAU + 0.5) * W - 0.5, fy = (0.5 - Math.asin(clamp(nz, -1, 1)) / Math.PI) * H - 0.5;
          const x0 = Math.floor(fx), y0 = clamp(Math.floor(fy), 0, H - 2), a0 = ((x0 % W) + W) % W, a1 = (a0 + 1) % W;
          const tx = fx - x0, ty = clamp(fy - y0, 0, 1);
          const k00 = 4 * (y0 * W + a0), k10 = 4 * (y0 * W + a1), k01 = k00 + 4 * W, k11 = k10 + 4 * W;
          const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
          let lv = 0, p = 1;
          for (const c of law) { lv += c * p; p *= mu; }
          const o = 4 * (py * size + px), gain = k * lv;
          for (let ch = 0; ch < 3; ch++) d[o + ch] = (w00 * m[k00 + ch] + w10 * m[k10 + ch] + w01 * m[k01 + ch] + w11 * m[k11 + ch]) * gain;
          d[o + 3] = edge * 255;
        }
      }
      gc.putImageData(img, 0, 0);
      return sunCv;
    }
    // ── live: the Sun as a globe from SDO's images, as Helios builds it (SunSurface.swift) ──
    // Helioviewer sends no CORS header, so the images' pixels cannot be read here: no map of the surface. Instead each
    // image is laid on the view as a mesh of triangles (an affine drawImage each), and the images are blended on the
    // GPU through weight masks computed here. The near side comes from the image of the moment; the far side from the
    // six of the rotation before, each carried forward by differential rotation.
    // Geometry (checked 2026-11-27): the Sun's pole from Carrington's elements (i 7.25°, the node advancing 1.396°
    // a century) in the ecliptic of date gives B₀ within 0.003° of the IAU pole that Helios uses, and the pole,
    // meridian and west axes in GSE within 1e-4 of Helios's for the demo's instant. GSE: X toward the Sun (its
    // longitude from Meeus's low-precision series), Z the ecliptic pole.
    // A Helioviewer render (takeScreenshot, 512 px at 4.8″/px): solar north up, west right (the X8.7 flare of
    // 2024-05-14 17 UT from AR 13664 at S18 is on the right limb, below center); the disc 199.9 px in radius whatever
    // the date (measured on HMI renders 2025-01-04 and 2025-07-04: Helioviewer scales every image to 1 au), centered.
    const sunEcl = (ms) => {                                 // the Sun's ecliptic longitude (rad), Meeus low precision
      const n = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5, g = (357.529 + 0.98560028 * n) * DEG;
      return (280.459 + 0.98564736 * n + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG;
    };
    const sunPoleEcl = (ms) => {                             // the rotation pole, ecliptic of date
      const om = (73.6667 + 1.3958333 * (ms / 864e5 + 2440587.5 - 2396758) / 36525) * DEG, i = 7.25 * DEG;
      return [Math.sin(i) * Math.sin(om), -Math.sin(i) * Math.cos(om), Math.cos(i)];
    };
    /** Sidereal rotation (rad/day) at latitude φ: Snodgrass & Ulrich (1990), 14.713 − 2.396 sin²φ − 1.787 sin⁴φ °/day.
     *  (Helios uses Howard, Harvey & Forgach's 1990 magnetic-feature rate, ~0.4°/day slower. Carried to the newest
     *  image's view and correlated with it (2015-10-16, 2024-12-24, 2026-11-20), the images of 2.3 and 6.9 days before
     *  line up better at this rate: r 0.47 against 0.43 and 0.38 against 0.23 on 2024-12-24. They still sit ~1° short,
     *  as 193 Å loops stand above the surface the sphere maps them to.) */
    const sunRate = (phi) => { const s2 = Math.sin(phi) ** 2; return (14.713 - 2.396 * s2 - 1.787 * s2 * s2) * DEG; };
    /** 193 Å brightens toward the limb: I(μ)/I(1), a mean of what Helios fits per image (×1.4 by μ 0.1 in 2026,
     *  ×1.6 in 2015). Divided out of each triangle and drawn back at the view's μ. */
    const sunLimb = (mu) => 1 + 0.5 * Math.pow(1 - clamp(mu, 0, 1), 2.5);
    const SUN_BRIGHT = 1.5;                                  // SunDrawing.brightness
    /** The corona off the limb in Helioviewer's 193 Å renders (the median color in rings, 2024-12-24 12 UT). */
    const SUN_HALO_193 = [[1.0125, [195, 150, 88]], [1.0375, [188, 138, 72]], [1.0625, [170, 116, 52]], [1.0875, [153, 92, 33]], [1.1125, [137, 74, 19]],
                          [1.1375, [118, 56, 13]], [1.1625, [101, 40, 6]], [1.1875, [82, 23, 0]], [1.2125, [58, 16, 0]], [1.2375, [31, 9, 0]]];
    // SOHO EIT 195 Å before SDO (hso.js sunDisc): the same profile in EIT's green, brightness kept
    const SUN_HALO_EIT = SUN_HALO_193.map(([rr, c]) => { const l = Math.max(...c); return [rr, [0.5 * l, l, 0.2 * l]]; });
    /** An image at a scale near what the globe needs (a 512-px render, or one halved once or twice), so a small Sun is not
     *  sampled with gaps. */
    function sunMip(f, level) {
      if (!level) return f.im;
      if (!f.mips[level]) {
        const src = sunMip(f, level - 1), c = document.createElement("canvas"), n = 512 >> level;
        c.width = c.height = n;
        const g = c.getContext("2d");
        g.imageSmoothingQuality = "high";
        g.drawImage(src, 0, 0, n, n);
        f.mips[level] = c;
      }
      return f.mips[level];
    }
    /** A mean color of an image, averaged on the GPU (the pixels are never read: a part of the image halved down to one
     *  pixel, drawn stretched where it is needed). In the 128-px copy, where the disc's radius is 50 px about (64, 64):
     *  "north" and "south", a band 0.78–0.93 radii from the center over ±0.3 radii (latitudes ~50–70°, μ 0.4–0.6), the
     *  nearest the images see the poles fairly. */
    const SUN_MEAN_AT = { north: [49, 18, 30, 7], south: [49, 103, 30, 7] };
    function sunMean(f, which) {
      f.means = f.means || {};
      if (f.means[which]) return f.means[which];
      let src = sunMip(f, 2), [sx, sy, w, hh] = SUN_MEAN_AT[which];
      while (w > 1 || hh > 1) {
        const w2 = Math.max(1, w >> 1), h2 = Math.max(1, hh >> 1), c = document.createElement("canvas");
        c.width = w2; c.height = h2;
        const g = c.getContext("2d");
        g.imageSmoothingQuality = "high";
        g.drawImage(src, sx, sy, w, hh, 0, 0, w2, h2);
        src = c; sx = sy = 0; w = w2; hh = h2;
      }
      return (f.means[which] = src);
    }
    const globeCv = document.createElement("canvas"), globeLayer = document.createElement("canvas"), globeMasks = [];
    let globeKey = "", globeStat = null;
    /** The globe for one view: `size` px square, the view's axes `b` in GSE at `atMs`. Helios's map, per pixel of the
     *  view: every image that saw the point from μ 0.15 on, weighted by a smoothstep in μ over 0.5 and by 1/(1 + age/2
     *  days), each with its own limb brightening divided out; where no image saw it well (the polar caps), the mean of
     *  the newest image's band nearest that pole. The weights need only the geometry, so they are computed here into
     *  masks (≤ 128 px, smooth, drawn up); each image is laid on the view as a mesh (a 7.5° grid on a large Sun, 15°
     *  on a small one: each triangle by an affine drawImage) and multiplied by its mask on the GPU, and the products
     *  added. Then the view's limb brightening is put back, at 1.5× the images' levels. `only` (an image's index) is
     *  for checks. Null until an image has loaded. */
    function sunGlobe(size, b, atMs, only) {
      const fr = sunImgs.filter((f, k) => f.im && (only == null || k === only));
      if (!fr.length) return null;
      const T = isFinite(atMs) ? atMs : o.sunDisc.ms;
      const key = [size, sunImgSerial, only, Math.round(T / 3e5), b.right.map(v => v.toFixed(4)).join(), b.down.map(v => v.toFixed(4)).join()].join("|");
      if (key === globeKey) return globeCv;
      globeKey = key;
      const t0 = performance.now();
      // the frame the mesh is built in: e1 the solar equator's ascending node on the ecliptic, e2 = p × e1, p the pole
      const p = sunPoleEcl(T), om = Math.atan2(p[0], -p[1]), e1 = [Math.cos(om), Math.sin(om), 0];
      const e2 = [p[1] * e1[2] - p[2] * e1[1], p[2] * e1[0] - p[0] * e1[2], p[0] * e1[1] - p[1] * e1[0]];
      const inE = (v) => [dot(v, e1), dot(v, e2), dot(v, p)];
      const lam = sunEcl(T), cl = Math.cos(lam), sl = Math.sin(lam);
      const gse = (v) => inE([v[0] * cl - v[1] * sl, v[0] * sl + v[1] * cl, v[2]]);   // GSE → ecliptic → this frame
      const R = gse(b.right), D = gse(b.down), V = gse(b.toward);
      const half = size / 2, step = (size >= 320 ? 7.5 : size >= 140 ? 10 : 15) * DEG, NJ = Math.round(Math.PI / step), NI = 2 * NJ, NV = (NJ + 1) * NI;
      const grow = 1 + (1 - Math.cos(step / 2)) + 1.5 / half;   // the mesh past the limb by a chord's sag and 1.5 px, cut by the disc
      const discPx = o.sunDisc.discPx || 199.92, level = clamp(Math.floor(Math.log2(Math.max(1, discPx / Math.max(1, half)))), 0, 2), sc = 1 / (1 << level);
      const NZ = 256, rate = new Float64Array(NZ);           // the rotation rate by sin(latitude), for the masks
      for (let z = 0; z < NZ; z++) rate[z] = sunRate(Math.asin(z / (NZ - 1) * 2 - 1));
      // each image: the Sun → Earth line u, solar north on its sky N, west W = N × u; how long before T it was taken
      const imgs = fr.map((f) => {
        const l = sunEcl(f.ms), u = [-Math.cos(l), -Math.sin(l), 0], pu = dot(p, u);
        const n0 = [p[0] - pu * u[0], p[1] - pu * u[1], p[2] - pu * u[2]], nn = len3(n0), N = n0.map(x => x / nn);
        const W = [N[1] * u[2] - N[2] * u[1], N[2] * u[0] - N[0] * u[2], N[0] * u[1] - N[1] * u[0]];
        const days = (T - f.ms) / 864e5, cd = new Float64Array(NZ), sd = new Float64Array(NZ);
        for (let z = 0; z < NZ; z++) { cd[z] = Math.cos(rate[z] * days); sd[z] = Math.sin(rate[z] * days); }
        return { f, u: inE(u), N: inE(N), W: inE(W), days, age: 1 / (1 + Math.abs(days) / 2), src: sunMip(f, level), cd, sd,
                 x: new Float32Array(NV), y: new Float32Array(NV), mu: new Float32Array(NV), w: new Float32Array(NV) };
      });
      const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
      const weight = (mu, m) => (mu > 0.15 ? smooth((mu - 0.15) / 0.5) * m.age : 0);
      // the mesh's vertices: on the view (behind the limb: onto it), and in each image, where that piece of surface was
      // when the image was taken (its longitude less the rotation since); each image's share of the weight there
      const vx = new Float32Array(NV), vy = new Float32Array(NV), vz = new Float32Array(NV), rP = discPx * sc, cP = 256 * sc;
      for (let j = 0; j <= NJ; j++) {
        const phi = -Math.PI / 2 + j * step, cp = Math.cos(phi), sp = Math.sin(phi), w = sunRate(phi);
        for (let i = 0; i < NI; i++) {
          const a = i * step, n = [cp * Math.cos(a), cp * Math.sin(a), sp], q = j * NI + i;
          let x = dot(n, R), y = dot(n, D);
          const z = dot(n, V);
          if (z < 0) { const h = Math.hypot(x, y) || 1; x /= h; y /= h; }
          vx[q] = half + half * grow * x; vy[q] = half + half * grow * y; vz[q] = z;
          let sum = 0;
          for (const m of imgs) {
            const a2 = a - w * m.days, n2 = [cp * Math.cos(a2), cp * Math.sin(a2), sp];
            // in perspective, as from 1 au (R☉ / 1 au = 0.00465): SunPy's helioprojective frame to 1.4e-5 of the disc's radius;
            // taken as orthographic, a feature 45° from the center sat 0.19° too far out, up to 0.47 px of the 200-px disc
            const mu = dot(n2, m.u), rq = rP / (1 - 0.00465047 * mu);
            m.x[q] = cP + rq * dot(n2, m.W); m.y[q] = cP - rq * dot(n2, m.N); m.mu[q] = mu;
            sum += (m.w[q] = weight(m.mu[q], m));
          }
          if (sum > 0) for (const m of imgs) m.w[q] /= sum;
        }
      }
      // the masks, MK px square: for each image t·wₖ/Σw/L(μₖ), and for the caps' fill (1 − t) to the north and south,
      // t the trust (Helios: full once one view is 0.2 above μ 0.15). Points past the limb take the limb's values, so
      // a mask drawn up stays smooth to the edge.
      const MK = Math.min(size, 128), nM = imgs.length + 2;
      while (globeMasks.length < nM) globeMasks.push(document.createElement("canvas"));
      const md = imgs.map(() => new Uint8ClampedArray(MK * MK * 4)), cap = [new Uint8ClampedArray(MK * MK * 4), new Uint8ClampedArray(MK * MK * 4)];
      const wk = new Float64Array(imgs.length), muk = new Float64Array(imgs.length);
      for (let py = 0; py < MK; py++) for (let px = 0; px < MK; px++) {
        let x = (px + 0.5) / MK * 2 - 1, y = (py + 0.5) / MK * 2 - 1;
        const rr = x * x + y * y;
        if (rr > 1) { const h = Math.sqrt(rr); x /= h; y /= h; }
        const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
        const A = x * R[0] + y * D[0] + z * V[0], B = x * R[1] + y * D[1] + z * V[1], C = x * R[2] + y * D[2] + z * V[2];
        const zi = Math.round((clamp(C, -1, 1) + 1) / 2 * (NZ - 1)), o4 = 4 * (py * MK + px) + 3;
        let sum = 0, q2 = 0;
        for (let k = 0; k < imgs.length; k++) {
          const m = imgs[k], c = m.cd[zi], s = m.sd[zi];
          const mu = (A * c + B * s) * m.u[0] + (B * c - A * s) * m.u[1] + C * m.u[2];
          muk[k] = mu; wk[k] = weight(mu, m); sum += wk[k];
          if (mu > 0.15) q2 += (mu - 0.15) * (mu - 0.15);
        }
        const trust = smooth(Math.sqrt(q2) / 0.2);
        if (sum > 0) for (let k = 0; k < imgs.length; k++) md[k][o4] = 255 * trust * wk[k] / sum / sunLimb(muk[k]);
        const north = smooth((C + 0.15) / 0.3), rest = 255 * (1 - trust) * 0.8;   // (0.8: that band's limb brightening, ~1.1, out, and the poles' quieter corona)
        cap[0][o4] = rest * north; cap[1][o4] = rest * (1 - north);
      }
      const maskOf = (k, data) => { const c = globeMasks[k]; c.width = c.height = MK; c.getContext("2d").putImageData(new ImageData(data, MK, MK), 0, 0); return c; };
      // each image's layer: its triangles that carry weight, opaque, their clips grown ~0.8 px so neighbors overlap
      globeCv.width = globeCv.height = globeLayer.width = globeLayer.height = size;
      const g = globeCv.getContext("2d"), h = globeLayer.getContext("2d");
      g.imageSmoothingEnabled = h.imageSmoothingEnabled = true;
      let drawn = 0;
      const lay = (m, A, B, C) => {
        const s0x = m.x[A], s0y = m.y[A], ax = m.x[B] - s0x, ay = m.y[B] - s0y, bx = m.x[C] - s0x, by = m.y[C] - s0y;
        const det = ax * by - ay * bx;
        if (Math.abs(det) < 1e-4) return;
        const d0x = vx[A], d0y = vy[A], ux = vx[B] - d0x, uy = vy[B] - d0y, wx = vx[C] - d0x, wy = vy[C] - d0y;
        const dd = ux * wy - uy * wx;
        if (Math.abs(dd) < 1e-3) return;
        const m11 = (ux * by - wx * ay) / det, m12 = (wx * ax - ux * bx) / det, m21 = (uy * by - wy * ay) / det, m22 = (wy * ax - uy * bx) / det;
        const cx = (vx[A] + vx[B] + vx[C]) / 3, cy = (vy[A] + vy[B] + vy[C]) / 3;
        h.save();
        h.beginPath();
        for (const v of [A, B, C]) {
          const ex = vx[v] - cx, ey = vy[v] - cy, el = Math.hypot(ex, ey) || 1;
          h.lineTo(vx[v] + ex / el * 0.8, vy[v] + ey / el * 0.8);
        }
        h.clip();
        h.setTransform(m11, m21, m12, m22, d0x - m11 * s0x - m12 * s0y, d0y - m21 * s0x - m22 * s0y);
        const pad = 2 + 2 * Math.sqrt(Math.abs(det / dd)), lim = 512 * sc;
        const x0 = Math.max(0, Math.floor(Math.min(s0x, m.x[B], m.x[C]) - pad)), y0 = Math.max(0, Math.floor(Math.min(s0y, m.y[B], m.y[C]) - pad));
        const x1 = Math.min(lim, Math.ceil(Math.max(s0x, m.x[B], m.x[C]) + pad)), y1 = Math.min(lim, Math.ceil(Math.max(s0y, m.y[B], m.y[C]) + pad));
        if (x1 > x0 && y1 > y0) h.drawImage(m.src, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
        h.restore();
        drawn++;
      };
      // all of it on black, square, and cut to the disc only at the end: an edge pixel cut first would sum its black and
      // its layers to opaque while keeping a part of their color, a dark ring against the halo
      g.fillStyle = "#000"; g.fillRect(0, 0, size, size);
      g.globalCompositeOperation = "lighter";
      const addMasked = (k, data) => {                       // the layer × its mask, added to the globe
        h.globalCompositeOperation = "destination-in"; h.drawImage(maskOf(k, data), 0, 0, MK, MK, 0, 0, size, size);
        h.globalCompositeOperation = "source-over";
        g.drawImage(globeLayer, 0, 0);
      };
      imgs.forEach((m, k) => {
        h.clearRect(0, 0, size, size);
        const any = (A, B, C) => Math.max(vz[A], vz[B], vz[C]) > 0 && Math.max(m.w[A], m.w[B], m.w[C]) > 0.01;
        for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
          const a = j * NI + i, bb = j * NI + (i + 1) % NI, c = (j + 1) * NI + (i + 1) % NI, d = (j + 1) * NI + i;
          if (j > 0 && any(a, bb, c)) lay(m, a, bb, c);      // (at the south pole a and b are one point)
          if (j < NJ - 1 && any(a, c, d)) lay(m, a, c, d);   // (and at the north pole c and d)
        }
        addMasked(k, md[k]);
      });
      ["north", "south"].forEach((pole, k) => {               // the caps: the band's mean drawn stretched, masked
        h.globalCompositeOperation = "copy"; h.drawImage(sunMean(imgs[0].f, pole), 0, 0, 1, 1, 0, 0, size, size);
        addMasked(imgs.length + k, cap[k]);
      });
      // the view's limb brightening and the 1.5× brightness, G(ρ): the globe added onto itself through a radial mask,
      // G − 1 at most 1 in the first pass; where G > 2 the second adds the doubled globe again at (G − 2)/2
      const gain = (rho) => SUN_BRIGHT * sunLimb(Math.sqrt(Math.max(0, 1 - rho * rho)));
      for (let pass = 0; pass < 2; pass++) {
        const mask = (rho) => (pass ? (gain(rho) - 2) / 2 : gain(rho) - 1);
        h.globalCompositeOperation = "copy"; h.drawImage(globeCv, 0, 0);
        h.globalCompositeOperation = "destination-in";
        const rg = h.createRadialGradient(half, half, 0, half, half, half);
        for (let s = 0; s <= 20; s++) { const rho = Math.sin(s / 20 * Math.PI / 2); rg.addColorStop(rho, `rgba(0,0,0,${clamp(mask(rho), 0, 1).toFixed(3)})`); }
        h.fillStyle = rg; h.fillRect(0, 0, size, size);
        g.globalCompositeOperation = "lighter"; g.drawImage(globeLayer, 0, 0); g.globalCompositeOperation = "source-over";
        if (gain(1) <= 2) break;
      }
      h.globalCompositeOperation = "source-over";
      g.globalCompositeOperation = "destination-in"; g.beginPath(); g.arc(half, half, half, 0, TAU); g.fill();
      g.globalCompositeOperation = "source-over";
      globeStat = { ms: +(performance.now() - t0).toFixed(1), triangles: drawn, images: fr.length, stepDeg: step / DEG, level, size, maskPx: MK };
      return globeCv;
    }
    /** A textured sphere seen along `b`, lit from GSE +X (Globe3D.image): Lambertian with a soft terminator, a night side
     *  that keeps a little of the albedo, and a thin lit limb. */
    function globeImage(cvs, size, b, axis, prime, east, T, night) {
      cvs.width = cvs.height = size;
      const gc = cvs.getContext("2d"), img = gc.createImageData(size, size), d = img.data;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const u = (x + 0.5) / size * 2 - 1, v = (y + 0.5) / size * 2 - 1, rr = u * u + v * v;
        if (rr > 1) continue;
        const w = Math.sqrt(1 - rr);
        const n0 = u * b.right[0] + v * b.down[0] + w * b.toward[0], n1 = u * b.right[1] + v * b.down[1] + w * b.toward[1], n2 = u * b.right[2] + v * b.down[2] + w * b.toward[2];
        const lat = Math.asin(clamp(n0 * axis[0] + n1 * axis[1] + n2 * axis[2], -1, 1));
        const lon = Math.atan2(n0 * east[0] + n1 * east[1] + n2 * east[2], n0 * prime[0] + n1 * prime[1] + n2 * prime[2]);
        const sx = Math.min(T.w - 1, Math.floor((lon + Math.PI) / TAU * T.w)), sy = Math.min(T.h - 1, Math.floor((Math.PI / 2 - lat) / Math.PI * T.h));
        const k = 4 * (sy * T.w + sx), lit = clamp((n0 + 0.10) / 0.35, 0, 1), shade = night + (1 - night) * lit;
        let cr = T.d[k] / 255 * shade, cg = T.d[k + 1] / 255 * shade, cb = T.d[k + 2] / 255 * shade;
        if (lit > 0.05) { const air = 0.35 * (1 - w) * (1 - w) * lit; cr += air * 0.35; cg += air * 0.55; cb += air; }
        const o2 = 4 * (y * size + x);
        d[o2] = cr * 255; d[o2 + 1] = cg * 255; d[o2 + 2] = cb * 255;
        d[o2 + 3] = 255 * clamp((1 - Math.sqrt(rr)) * size / 2 + 0.5, 0, 1);
      }
      gc.putImageData(img, 0, 0);
      return cvs;
    }
    const earthCv = document.createElement("canvas"), moonCv = document.createElement("canvas");
    function earthFrame() { const M = frameAt("geo", time); return { axis: [M[2], M[5], M[8]], prime: [M[0], M[3], M[6]], east: [M[1], M[4], M[7]] }; }
    function drawEarth(ctx, dpr) {
      const e = P.earth, r = P.scale * earthR(P.scale), glowR = r * 1.7;
      // the air's glow and its two rims are brighter on the side the Sun lights: (sx, sy) is the Sun's direction on the figure
      const sx = P.basis.right[0], sy = P.basis.down[0], gx = e[0] + sx * r * 0.16, gy = e[1] + sy * r * 0.16;
      const g = ctx.createRadialGradient(gx, gy, r * 0.7, gx, gy, glowR);
      g.addColorStop(0, rgba(0x3a7bd5, 0.36)); g.addColorStop(0.55, rgba(0x3a7bd5, 0.11)); g.addColorStop(1, rgba(0x3a7bd5, 0));
      circle(ctx, gx, gy, glowR, g);
      const rim = (c, day, night) => { const l = ctx.createLinearGradient(e[0] + sx * r, e[1] + sy * r, e[0] - sx * r - 0.01, e[1] - sy * r); l.addColorStop(0, rgba(c, day)); l.addColorStop(1, rgba(c, night)); return l; };
      if (tex && r > 0.6) {
        const F = earthFrame();
        // [zoom] Zooming through, the Earth here and on LEO is one body, so it has LEO's finer map once that is in, and comes from the
        // graphics card, which blends the map's pixels at any size. Without the card it is at most 590 px across while the zoom moves
        // (it is computed afresh for every size), and shares LEO's while both views are drawn.
        const both = through.glide && through.glide.mix < 1 && (through.glide.from === "leo" || through.glide.to === "leo");
        if (r > 8) globeReady();
        if (r > 8 && cardGlobe(ctx, dpr, e, r, false)) { /* drawn */ }
        else if (both && globeLight) leoGlobe(ctx, dpr, e, r);
        else ctx.drawImage(globeImage(earthCv, clamp(Math.ceil(2 * r * dpr), 2, through.glide || (zooming && through.on) ? 590 : Infinity), P.basis, F.axis, F.prime, F.east, texFine && texFine.d ? texFine : tex, 0.16), e[0] - r, e[1] - r, 2 * r, 2 * r);
      } else circle(ctx, e[0], e[1], Math.max(r, 0.8), "#1d3b66");
      ctx.beginPath(); ctx.arc(e[0], e[1], r * 1.07, 0, TAU); stroke(ctx, rim(0x6fc0ff, 0.38, 0.12), 1.2);
      ctx.beginPath(); ctx.arc(e[0], e[1], r, 0, TAU); stroke(ctx, rim(0x9fd0ff, 0.6, 0.22), 0.7);
    }

    // ── MMS, THEMIS and the fleet ──
    const posAt = (o2, t) => { const T = curveOf(o2); return T ? T.at(t) : o2.pos; };
    /** A craft's rows as one curve in time: its mark and its orbit are both on it. null where it has none. */
    const curves = new WeakMap();
    function curveOf(x) {
      const R = x.path && x.path.t.length ? x.path : x.timeline;
      if (!R || !R.t.length) return null;
      if (!curves.has(R)) curves.set(R, ScenePaths.track(R.t, R.p, ScenePaths.gap(R.t)));
      return curves.get(R);
    }
    /** A craft's way about the Moon (or, where the Moon has no position, about the Earth) from l.a to l.b as points [time, place], the place null where there is none: in a
     *  hole of its rows or of the Moon's (#12). */
    function loopOf(l) {
      const L = ScenePaths.track(l.t, l.p, ScenePaths.gap(l.t)), n = Math.max(1, Math.ceil((l.b - l.a) / 180)), t = Array.from({ length: n + 1 }, (_, i) => l.a + (l.b - l.a) * i / n);
      for (let i = 0; i + 1 < L.n; i++) if (L.ends[i] === i) t.push(...[L.t[i], (L.t[i] + L.t[i + 1]) / 2, L.t[i + 1]].filter(x => x >= l.a && x <= l.b));
      return { L, at: t.sort((x, y) => x - y).map(x => [x, L.has(x) ? L.at(x) : null]) };
    }
    /** The view as js/scene-paths.js takes it. */
    const eye = () => ({ right: P.basis.right, down: P.basis.down, scale: P.scale, x: P.earth[0], y: P.earth[1] });
    /** A curve from one time to another, dashed. Its dashes stand still while its ends move. */
    function trail(ctx, T, from, to, style, width, dash, cap) {
      ctx.beginPath();
      const off = ScenePaths.put(ctx, T, from, to, eye(), boxNow(), dash.reduce((a, b) => a + b, 0));
      ctx.lineDashOffset = off; stroke(ctx, style, width, dash, cap); ctx.lineDashOffset = 0;
    }
    /** The circle through the Moon where it is now, in the plane of its way. (One circle for the whole time bar left the Moon beside it: 30 px, 60 times zoomed in.) */
    function moonRing(moon) {
      const u = posAt(moon, time), R = len3(u), a = moon.orbit[0], b = moon.orbit[24], cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
      if (!b) return moon.orbit;
      const n = cross(a, b), k = dot(n, u) / (R * R), m = n.map((v, i) => v - k * u[i]), v = cross(m, u), l = len3(v) / R;
      const at = (f) => { const c = Math.cos(TAU * f), s = Math.sin(TAU * f) / l; return [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s]; };
      return ScenePaths.fractions((f) => P.pt(at(f)), 96, boxNow()).map(at);
    }
    function frameReach() {
      const R = RUNGS[rung];
      return (R ? len3(R.center) + Math.max(...R.extent) : Math.max(P.W, P.H) / 2 / Math.max(P.scale, 1e-6)) * 1.10;
    }
    // the Magnetosphere rung keeps the Moon and ARTEMIS wherever they project, and it and the Moon rung keep the L1 monitors
    const lunar = (f) => rung === "mag" && (f.cat === "moon" || f.cat === "artemis");
    const sunward = (f) => (rung === "mag" || rung === "moon") && f.cat === "l1";
    const kept = (f, p, reach) => len3(p) <= reach || lunar(f) || sunward(f);
    function onCanvas(q) { return q[0] > -20 && q[0] < P.W + 20 && q[1] > -20 && q[1] < P.H + 20; }
    function fleetNow() {
      const reach = frameReach();
      return inFlight(S.fleet).map(f => ({ f, p: posAt(f, time) })).filter(({ f, p }) => kept(f, p, reach) && !((lunar(f) || sunward(f)) && P.hidden(p)))
        .map(x => Object.assign(x, { q: P.pt(x.p) })).filter(x => onCanvas(x.q));
    }
    const occluded = (ctx, pts, dash) => path(ctx, pts.map(p => (p && !P.hidden(p) ? p : null)), dash);

    const RING = 7.5;                                       // the clickable ring about a craft; names stand off it
    // MMS1–4, one mark while they are too close to tell apart on the figure, else four, by Helios's rules (js/scene-paths.js, MMS). In a string of pearls the four go
    // along one orbit, hours apart: four marks and one line. Where the marks and the orbits are apart each has its own line.
    const MMSL = ScenePaths.MMS;
    let mmsIs = { split: false, joined: new Set(), apart: {} }, MM = null;   // what the last frame had (the rules have a memory, so that nothing flickers), and this frame's
    /** MMS on this frame: where each is, whether they are drawn apart, which of them touch, and which have a line of their own. null without MMS. */
    function mmsNow() {
      const p = {}, q = {};
      if (!shows("mms") || !orbitAt(time)) { MM = null; return; }
      for (const n of [1, 2, 3, 4]) { const x = probeAt(n, time); if (x) { p[n] = x; q[n] = P.pt(x); } }
      const ns = Object.keys(p).map(Number), view = eye();
      mmsIs.split = MMSL.turned(MMSL.spread(Object.values(q)), mmsIs.split, MMSL.split, MMSL.merge);
      const groups = mmsIs.split ? MMSL.groups(ns.map(n => ({ n, q: q[n] })), mmsIs.joined) : [ns];
      // (one line while there is one mark, also where the orbits are 2 to 9 px apart: a second line there has no mark to belong to. Helios draws it)
      for (const n of [2, 3, 4]) mmsIs.apart[n] = mmsIs.split && !!MMS_OFF[n] && MMSL.turned(MMSL.apart(MMS_OFF[n].list, view), !!mmsIs.apart[n], MMSL.pathSplit, MMSL.pathMerge);
      const far = [2, 3, 4].filter(n => mmsIs.apart[n]);
      MM = { p, q, split: mmsIs.split, groups, far };
      seedsApart(MM.split);
    }
    /** A group's name: "MMS1", "MMS1–3", "MMS1, 3". All of those there are, or MMS1 alone: "MMS". */
    const groupOf = (g) => (g.length > 2 && g[g.length - 1] - g[0] === g.length - 1 ? `MMS${g[0]}–${g[g.length - 1]}` : `MMS${g.join(", ")}`);
    function drawMMSOrbits(ctx) {
      const [a, b] = turnDrawn(), dash = [7, 5];
      for (const n of MM.far.slice().reverse()) trail(ctx, MT[n], a, b, rgba(PROBE[n], 0.8), 0.9, dash, "round");
      trail(ctx, MT[1], a, b, MM.far.length ? rgba(PROBE[1], 0.8) : "rgba(255,255,255,0.85)", 0.9, dash, "round");
      if (MM.far.length && S.askOrbits) {                   // the rest of their orbits, once it would be seen
        const view = eye(), box = boxNow(), K = MT[1].seen(view), short = MM.far.filter(n => MT[n].t[0] > Math.max(a, MT[1].t[0]) + 600 || MT[n].t[MT[n].n - 1] < Math.min(b, MT[1].t[MT[1].n - 1]) - 600);
        const seen = (n) => { for (let i = 0; i < MT[1].n; i += 4) { const t = MT[1].t[i]; if (t < a || t > b || (t >= MT[n].t[0] && t <= MT[n].t[MT[n].n - 1])) continue; const x = view.x + K.x[i] * view.scale, y = view.y + K.y[i] * view.scale; if (x > box[0] && x < box[2] && y > box[1] && y < box[3]) return true; } return false; };
        if (short.some(seen)) S.askOrbits();
      }
      // the direction of travel, a quarter of the way round
      if (!(P.scale > 2.5)) return;
      const at = a + (b - a) / 4, u = P.pt(MT[1].at(at - 60)), v = P.pt(MT[1].at(at + 60)), l = Math.max(Math.hypot(v[0] - u[0], v[1] - u[1]), 0.001), ux = (v[0] - u[0]) / l, uy = (v[1] - u[1]) / l;
      ctx.beginPath();
      ctx.moveTo(...v); ctx.lineTo(v[0] - ux * 7 - uy * 4, v[1] - uy * 7 + ux * 4);
      ctx.moveTo(...v); ctx.lineTo(v[0] - ux * 7 + uy * 4, v[1] - uy * 7 - ux * 4);
      stroke(ctx, "rgba(255,255,255,0.6)", 1.4);
    }
    function drawMMS(ctx) {
      if (!MM) return;
      const name = (key, q, s, color, r) => { names.mark(q[0], q[1], r); if (onCanvas(q)) names.add({ key, q, r, gaps: [2, 14, 28], sides: "ERWLABST", prio: 100, must: true, leader: "rgba(232,236,243,0.5)", rows: oneLine(s, `700 10px ${MONO}`, color) }); };
      if (!MM.split) {
        const q = MM.q[1];
        circle(ctx, q[0], q[1], 4.5, rgba(DS.screenAlt));
        circle(ctx, q[0], q[1], 3, "#F0F3FA");
        name("MMS", q, "MMS", "#E8ECF3", RING);
        rings.push({ q, color: 0xF0F3FA, name: "MMS", kind: "mms", n: 1 });
        return;
      }
      for (const n of [4, 3, 2, 1]) if (MM.q[n]) { const q = MM.q[n]; circle(ctx, q[0], q[1], 3.5, rgba(DS.screenAlt)); circle(ctx, q[0], q[1], 2.3, rgba(PROBE[n])); }
      const mid = MM.groups.map(g => [0, 1].map(k => g.reduce((s, n) => s + MM.q[n][k], 0) / g.length)), room = (i) => Math.min(...mid.filter((_, j) => j !== i).map(m => Math.hypot(m[0] - mid[i][0], m[1] - mid[i][1])));
      MM.groups.forEach((g, i) => {
        const one = g.length === 1, wide = Math.max(0, ...g.map(n => Math.hypot(MM.q[n][0] - mid[i][0], MM.q[n][1] - mid[i][1]))), r = Math.max(clamp(room(i) / 2, 4.5, RING), wide + 3.5);
        name(`MMS${g[0]}`, mid[i], groupOf(g), one ? rgba(PROBE[g[0]]) : "#E8ECF3", r);
        rings.push({ q: mid[i], r, color: one ? PROBE[g[0]] : 0xF0F3FA, name: groupOf(g), kind: "mms", n: g[0], with: g.slice(1) });
      });
    }
    /** A constellation's own name, over it: above, below or beside its craft, farther out where that is taken. A close
     *  one (its craft within 12 px) has no letters, so its name stands at once beside the marks. */
    function groupName(key, s, qs, color, close) {
      const xs = qs.map(q => q[0]), ys = qs.map(q => q[1]), n = qs.length, cx = xs.reduce((a, b) => a + b, 0) / n, cy = ys.reduce((a, b) => a + b, 0) / n, half = s.length * 2.8 + 3;
      const up = close ? 16 : GROUP_RISE, x0 = Math.min(...xs) - 12 - half, x1 = Math.max(...xs) + 12 + half, y0 = Math.min(...ys), y1 = Math.max(...ys), at = [];
      for (const k of [0, 14, 30]) at.push([cx, y0 - up - k], [cx, y1 + up + k], [x1 + k, cy], [x0 - k, cy], [x1 + k, y0 - 14 - k], [x0 - k, y0 - 14 - k], [x1 + k, y1 + 14 + k], [x0 - k, y1 + 14 + k]);
      if (onCanvas([cx, cy])) names.add({ key, q: [cx, cy], r: RING, at, prio: 70, rows: oneLine(s, `600 9px ${MONO}`, color) });
    }
    const spread = (qs) => Math.max(...qs.map(q => q[0])) - Math.min(...qs.map(q => q[0])) + Math.max(...qs.map(q => q[1])) - Math.min(...qs.map(q => q[1]));
    function drawThemis(ctx) {
      const th = inFlight(S.themis).map(x => ({ id: x.id, q: P.pt(posAt(x, time)) }));
      if (!th.length || !shows("themis")) return;
      const close = spread(th.map(x => x.q)) < 12;
      for (const x of th) { circle(ctx, x.q[0], x.q[1], 3.5, rgba(DS.screenAlt)); circle(ctx, x.q[0], x.q[1], 2.3, rgba(THEMIS[x.id] ?? 0x888888)); names.mark(x.q[0], x.q[1], RING); }
      for (const x of th) {
        if (!close && onCanvas(x.q)) names.add({ key: `THEMIS-${x.id}`, q: x.q, r: RING, prio: 60, rows: oneLine(x.id, `600 9px ${MONO}`, rgba(THEMIS[x.id] ?? 0x888888, 0.95), 10) });
        rings.push({ q: x.q, color: THEMIS[x.id] ?? 0x888888, name: `THEMIS-${x.id}`, kind: "other" });
      }
      groupName("THEMIS", "THEMIS", th.map(x => x.q), "rgba(255,255,255,0.78)", close);
    }
    function drawFleet(ctx, list) {
      const reach = frameReach();
      const moon = inFlight(S.fleet).find(f => f.cat === "moon");
      if (moon && moon.orbit.length > 1 && kept(moon, posAt(moon, time), reach)) {
        (lunar(moon) ? occluded : path)(ctx, moonRing(moon), [4, 4]);
        stroke(ctx, "rgba(255,255,255,0.16)", 0.8, [4, 4]);
      }
      for (const f of inFlight(S.fleet)) {
        if (f.orbit.length < 2 || f.cat === "moon" || !showsFleet(f) || !kept(f, posAt(f, time), reach)) continue;
        const color = f.cat === "cluster" ? "rgba(158,158,158,0.38)" : rgba(CAT[f.cat], 0.45), T = curveOf(f);
        if (T && f.path && f.path.b > f.path.a && f.cat !== "artemis") { trail(ctx, T, f.path.a, f.path.b, color, 0.9, [3, 3]); continue; }
        // a de-drifted lunar loop rides the Moon while the time machine moves (FleetObject.orbitAnchor)
        let orb = f.orbit;
        if (f.anchor != null) {
          if (!moon) continue;                              // (the loop is about the Moon: where the Moon has no position it has none either)
          const m1 = posAt(moon, time);
          if (f.loop && f.loop.t.length > 1) {              // its curve about the Moon, a point every 3 minutes and at each end of a hole, none in it; and its own place now
            if (!curves.has(f.loop)) curves.set(f.loop, loopOf(f.loop));
            const { L, at } = curves.get(f.loop), own = posAt(f, time), here = [time, [0, 1, 2].map(k => own[k] - m1[k])], k = at.findIndex(x => x[0] >= time);
            orb = (k > 0 && L.has(time) ? [...at.slice(0, k), here, ...at.slice(k)] : at).map(([, p]) => p && [p[0] + m1[0], p[1] + m1[1], p[2] + m1[2]]);
          } else { const m0 = posAt(moon, f.anchor), d = [0, 1, 2].map(k => m1[k] - m0[k]); orb = orb.map(p => [p[0] + d[0], p[1] + d[1], p[2] + d[2]]); }
        } else if (T && f.path && f.path.b > f.path.a) {    // (ARTEMIS, and the Moon has no position at the moment loaded: its way about the Earth, not across a hole either)
          if (!curves.has(orb)) curves.set(orb, loopOf(f.path));
          orb = curves.get(orb).at.map(x => x[1]);
        }
        (lunar(f) ? occluded : path)(ctx, orb, [3, 3]);
        stroke(ctx, color, 0.9, [3, 3]);
      }
      const l1s = inFlight(S.fleet).filter(f => f.cat === "l1" && showsFleet(f) && len3(posAt(f, time)) <= reach);
      if (l1s.length) {                                     // the L1 monitors' schematic halo
        const cx = l1s.reduce((acc, f) => acc + posAt(f, time)[0], 0) / l1s.length;
        path(ctx, Array.from({ length: 97 }, (_, i) => [cx, 38 * Math.cos(TAU * i / 96), 24 * Math.sin(TAU * i / 96)]), [4, 4]);
        stroke(ctx, "rgba(255,255,255,0.15)", 0.8, [4, 4]);
      }
      const px = P.scale, cl = list.filter(x => x.f.cat === "cluster").map(x => x.q), clClose = cl.length > 1 && spread(cl) < 12;
      for (const { f, p, q } of list) {
        const c = CAT[f.cat];
        if (f.cat === "moon") {
          askMoon();
          if (moonTex) {                                    // lit from the Sun, its near side turned to the Earth
            const toE = p.map(x => -x / len3(p)), ax = [0, 0, 1], east = [ax[1] * toE[2] - ax[2] * toE[1], ax[2] * toE[0] - ax[0] * toE[2], ax[0] * toE[1] - ax[1] * toE[0]];
            ctx.drawImage(globeImage(moonCv, 20, P.basis, ax, toE, east, moonTex, 0.10), q[0] - 5, q[1] - 5, 10, 10);
          } else circle(ctx, q[0], q[1], 5, rgba(c));
          ctx.beginPath(); ctx.arc(q[0], q[1], 7, 0, TAU); stroke(ctx, rgba(c, 0.35), 1);
        } else {
          circle(ctx, q[0], q[1], 4, rgba(DS.screenAlt)); circle(ctx, q[0], q[1], 2.5, rgba(c));
          rings.push({ q, color: c, name: f.id, kind: "other" });
        }
        names.mark(q[0], q[1], RING);
        let cap = f.id;
        if (f.cat === "cluster") cap = clClose ? null : f.id.slice(-1);
        else if (f.cat === "goes" || f.cat === "arase" || f.cat === "sdo") cap = px >= 8 ? f.id : null;
        else if (f.cat === "artemis") cap = px < 6 ? null : (px < 14 || lunar(f) ? f.id.slice(-2) : f.id);
        else if (f.cat === "moon") cap = lunar(f) ? `Moon · ${len3(p).toFixed(0)} Rₑ` : "Moon";
        else if (f.cat === "l1") cap = sunward(f) ? `${f.id} · ${len3(p).toFixed(0)} Rₑ` : f.id;
        if (!cap || !onCanvas(q)) continue;
        // (the L1 monitors' names say more than their marks and stand alone: one farther out has a line to its mark)
        names.add({ key: f.id, q, r: RING, gaps: f.cat === "l1" || f.cat === "moon" ? [3, 16, 30] : [3], leader: rgba(c, 0.5),
                    prio: f.cat === "l1" ? 90 : f.cat === "moon" ? 80 : f.cat === "cluster" ? 55 : 50, rows: oneLine(cap, `600 9px ${MONO}`, rgba(c, 0.95), 10) });
      }
      if (cl.length > 1) groupName("CLUSTER", "CLUSTER", cl, rgba(CAT.cluster, 0.95), clClose);
    }

    /** From each L1 monitor in the frame to the bow shock's nose, with the solar wind's travel time (drawL1Propagation). */
    function drawL1Lags(ctx) {
      const v = G.w.v;
      if (!(v > 100)) return;
      const nose = aberrate([G.B.bsR0, 0, 0], G.B.ab), qn = P.pt(nose), reach = frameReach();
      for (const f of inFlight(S.fleet)) {
        if (f.cat !== "l1" || !showsFleet(f)) continue;
        const p = posAt(f, time);
        if (len3(p) > reach) continue;
        const q0 = P.pt(p);
        if (!onCanvas(q0)) continue;
        path(ctx, [p, nose], [2, 4]); stroke(ctx, rgba(DS.gold, 0.26), 0.8, [2, 4]);
        const lag = (p[0] - nose[0]) * 6371.2 / v / 60;
        // its time stands on the line, where it is free nearest the middle
        const on = (u, dy) => [q0[0] + (qn[0] - q0[0]) * u, q0[1] + (qn[1] - q0[1]) * u + dy];
        if (lag > 0) names.add({ key: `lag-${f.id}`, q: on(0.5, 0), r: 0, prio: 30, rows: oneLine(`→ ≈${Math.round(lag)} min`, `9px ${MONO}`, rgba(DS.gold, 0.85), 10),
                                 at: [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74].flatMap(u => [on(u, -7), on(u, 8)]) });
      }
    }

    // [zoom] While the view moves, the Sun keeps the globe it has: a new one takes Safari 65 ms, and it was made for every frame, also with the Sun
    // off the figure. Zooming, its size is taken again once it is twice too small or too large. A change of view keeps it, and sees it as the Sun
    // view does at rest (30 px of it are on the way).
    let sunMade = 0;
    function sunSize(want) {
      const keep = sunMade && (through.glide || (zooming && want < 2 * sunMade && want > sunMade / 2));
      return keep ? sunMade : (sunMade = want);
    }
    const sunAxes = () => (!through.glide ? P.basis : rung === through.glide.from ? through.glide.basisFrom : viewBasis());

    // ── the Sun rung: the inner solar system about the Sun, its planets, the Sun as SDO saw it ×15, and the Earth ──
    function drawHelio(ctx, dpr) {
      const world = (r) => [AU + r[0], r[1], r[2]], sunQ = P.pt([AU, 0, 0]);
      // [zoom] zooming through, the view is drawn closer in than its own range goes, and of the orbits only the parts on the figure are drawn.
      // (Each has a corner where its planet is, so that it runs through the planet at every scale.)
      path(ctx, Array.from({ length: 241 }, (_, i) => [AU + AU * Math.cos(TAU * i / 240), AU * Math.sin(TAU * i / 240), 0]));
      stroke(ctx, "rgba(255,255,255,0.16)", 0.8, [5, 5]);
      // the Sun's enlargement under zoom (Helios's CoronaFraming.sunFactor): ×15 out to 2× in, true size from 8× in, geometric between
      const zs = clamp(Math.log(Math.max(P.scale / P.base, 1e-6) / 2) / Math.log(4), 0, 1), sunX = Math.pow(15, 1 - zs);
      const r = Math.max(sunX * (695700 / 6371.2) * P.scale, 3);
      names.mark(sunQ[0], sunQ[1], r * 1.25 + 4);           // no name over the Sun
      // a planet's name, beyond it as seen from the Sun, else the nearest free place about it
      const caption = (str, q, color) => {
        const dx = q[0] - sunQ[0], dy = q[1] - sunQ[1], d = Math.hypot(dx, dy) || 1;
        names.mark(q[0], q[1], 5);
        if (onCanvas(q)) names.add({ key: `pl-${str}`, q, r: 4, at: [[q[0] + dx / d * 14, q[1] + dy / d * 14 - 10]], gaps: [4, 16, 30], sides: "ABRLEWST", leader: "rgba(255,255,255,0.3)", prio: 80, rows: oneLine(str, `600 9px ${MONO}`, color) });
      };
      for (const pl of S.solar.planets) {
        if (!PLANET[pl.name]) continue;
        const [tint, glyph] = PLANET[pl.name];
        path(ctx, pl.orbit.concat([pl.orbit[0]]).map(world), [3, 3]); stroke(ctx, rgba(tint, 0.30), 0.8, [3, 3]);
        const q = P.pt(world(pl.pos));
        if (pl.name === "Jupiter") through.edgeSign(ctx, { key: "jupiter", name: `${glyph} ${pl.name}`, color: rgba(tint), q, from: sunQ, au: len3(pl.pos) / AU, text: (str, x, y, color, align) => text(ctx, str, x, y, `600 9px ${MONO}`, color, align) });   // [zoom]
        if (q[0] < -26 || q[0] > P.W + 26 || q[1] < -26 || q[1] > P.H + 26) continue;
        const g = ctx.createRadialGradient(q[0], q[1], 1, q[0], q[1], 6);
        g.addColorStop(0, rgba(tint, 0.55)); g.addColorStop(1, rgba(tint, 0));
        circle(ctx, q[0], q[1], 6, g); circle(ctx, q[0], q[1], 2.5, rgba(tint));
        caption(`${glyph} ${pl.name}`, q, rgba(tint));
      }
      const corona = drawCoronaPictures(ctx, dpr);          // coronagraph pictures, under the Sun (js/corona.js)
      // the Sun: the corona as the newest image shows it off the limb (live: as Helioviewer's 193 Å renders show it,
      // SUN_HALO_193), out to 1.25 radii, its brightness as opacity (SunDrawing.drawHalo), then the sphere; the plain
      // disk in the band's color until the map or an image arrives
      const g = ctx.createRadialGradient(sunQ[0], sunQ[1], r, sunQ[0], sunQ[1], r * 1.25), halo = sunMap ? sunMap.halo : o.sunDisc ? (/EIT/.test(o.sunDisc.label) ? SUN_HALO_EIT : SUN_HALO_193) : null;
      if (halo) for (const [rr, c] of halo) {
        const m = Math.max(c[0], c[1], c[2], 1);
        g.addColorStop(clamp((rr - 1) / 0.25, 0, 1), `rgba(${Math.round(255 * c[0] / m)},${Math.round(255 * c[1] / m)},${Math.round(255 * c[2] / m)},${Math.min(1, 1.5 * m / 255)})`);
      } else { g.addColorStop(0, "rgba(201,166,72,0.68)"); g.addColorStop(0.4, "rgba(201,166,72,0.18)"); }
      g.addColorStop(1, "rgba(201,166,72,0)");
      circle(ctx, sunQ[0], sunQ[1], r * 1.25, g);
      if (!through.passing) askSunImages();                        // live: SDO's images as a globe turned to the view (sunGlobe)
      const past = 1.25 * r + 60, onFigure = sunQ[0] > -past && sunQ[0] < P.W + past && sunQ[1] > -past && sunQ[1] < P.H + past;   // (with its halo and its name)
      const globe = sunMap || !onFigure ? null : sunGlobe(sunSize(Math.min(1024, Math.ceil(2 * (through.glide ? 15 * (695700 / 6371.2) * P.base : r) * Math.max(dpr, 2)))), sunAxes(), epochMs(time));
      if (sunMap) ctx.drawImage(sunSphere(Math.min(1024, Math.ceil(2 * r * Math.max(dpr, 2))), P.basis), sunQ[0] - r, sunQ[1] - r, 2 * r, 2 * r);
      else if (globe) ctx.drawImage(globe, sunQ[0] - r, sunQ[1] - r, 2 * r, 2 * r);
      else circle(ctx, sunQ[0], sunQ[1], r, "rgb(255,249,108)");
      const sunCap = `☀ Sun ${sunX > 1.05 ? `×${sunX >= 9.95 ? sunX.toFixed(0) : sunX.toFixed(1)}` : "at true size"}${globe ? ` · ${o.sunDisc.label}` : ""}`, capY = sunQ[1] + r * 1.25 + 11;
      names.add({ key: "sun-cap", q: sunQ, r: 0, at: [0, 15].flatMap(k => [[sunQ[0], capY + k], [sunQ[0], 2 * sunQ[1] - capY - k]]), prio: 101, must: true, rows: oneLine(sunCap, `600 10px ${MONO}`, "#FFE08A") });   // over the fronts' lines, first of all names
      drawCoronaMarks(ctx, corona);                          // their edges and captions, and DONKI's cones inside 21.5 R☉
      sunHit = { q: sunQ, r: Math.max(r * 1.25, 12) };        // live: a click on the Sun opens SDO's images (o.sunClick)
      // Helios's heliocentric fleet on the day; a click on one opens its data window (o.onOther)
      helioHits = [];
      for (const h of S.solar.fleet) {
        const c = HELIO[h.name] ?? 0xC9B8FF, q = P.pt(world(h.pos));
        if (onCanvas(q)) saw(HELIO_MISSION[h.name]);
        if (!shows(HELIO_MISSION[h.name])) continue;
        if (h.loop && h.loop.length > 1) { path(ctx, h.loop.map(world), [3, 2]); stroke(ctx, rgba(c, 0.6), 0.8, [3, 2]); }
        if (q[0] < -20 || q[0] > P.W + 20 || q[1] < -20 || q[1] > P.H + 20) continue;
        if (!helioRings.has(h.name)) helioRings.set(h.name, { kind: "helio", name: h.name });
        const ring = helioRings.get(h.name), lit = hover && hover.ring === ring;
        helioHits.push({ q, ring });
        circle(ctx, q[0], q[1], 4, rgba(DS.screenAlt)); circle(ctx, q[0], q[1], 2.5, rgba(c));
        ctx.beginPath(); ctx.arc(q[0], q[1], 6.85, 0, TAU); stroke(ctx, rgba(c, lit ? 1 : 0.85), lit ? 1.8 : 1.3);
        names.mark(q[0], q[1], RING);
        // a craft inside the drawn Sun (Parker Solar Probe near perihelion, ~0.05 AU against the Sun drawn ×15): its name on
        // a line just outside the disc, straight out from the Sun first, so it is not written over the Sun
        const dS = Math.hypot(q[0] - sunQ[0], q[1] - sunQ[1]), rim = r * 1.25 + 12, at = [];
        if (dS < rim) {
          const a0 = dS > 1 ? Math.atan2(q[1] - sunQ[1], q[0] - sunQ[0]) : Math.PI / 4;
          for (const L of [rim + 10, rim + 24, rim + 44]) for (const t of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) at.push([sunQ[0] + Math.cos(a0 + t) * (L + 24), sunQ[1] + Math.sin(a0 + t) * (L + 10)]);
        }
        names.add({ key: `h-${h.name}`, q, r: RING, at, gaps: [3, 14, 28], sides: "BARLSTEW", leader: rgba(c, 0.6), prio: 60,
                    rows: [{ s: h.name, font: `600 9px ${MONO}`, color: rgba(c, 0.95), h: 10.5 }, { s: `${h.au.toFixed(2)} AU`, font: `8.5px ${MONO}`, color: rgba(c, 0.75), h: 10 }] });
      }
      // the Earth
      const e = P.earth, ge = ctx.createRadialGradient(e[0], e[1], 1, e[0], e[1], 8);
      ge.addColorStop(0, rgba(0x8fd0ff)); ge.addColorStop(1, rgba(0x8fd0ff, 0));
      circle(ctx, e[0], e[1], 4.5, ge); circle(ctx, e[0], e[1], 2.5, rgba(0x5b9cff));
      names.mark(e[0], e[1], 5);
      if (onCanvas(e)) names.add({ key: "earth", q: e, r: 4, gaps: [3, 14, 28], prio: 100, must: true, leader: rgba(0x8fd0ff, 0.5), rows: oneLine("Earth", `600 9px ${MONO}`, rgba(0x8fd0ff)) });
      drawCMEFronts(ctx, sunQ, r);
    }

    // ── coronagraph pictures (js/corona.js; Helios's CoronagraphLayer): each picture hung on the plane through the Sun
    //    that faces the spacecraft that took it, at true scale, drawn as light (its sky dark, so the scene shows through);
    //    PUNCH's wide field on the Thomson surface. A disc is not where a CME is: each lies somewhere along its observer's
    //    line of sight. Live page only (window.CORONA); off by default, and off it asks for nothing. ──
    let coronaModel = null, coronaKey = null, coronaLayer = null, coronaLayerKey = "", playRate = 600;
    // The Coronagraphs window (js/hso.js, 2026-12-17) shows the same pictures flat. While it is open every coronagraph
    // with pictures at the time is read, whichever the View panel has on, and whichever view is up.
    let coronaPanelOn = false, coronaPanelDiff = false;
    const CORONA_ALL = { lasco: true, stereo: true, kcor: true, ccor: true, punch: true };
    const coronaWant = (m, ms) => m.want({ ms, chans: CORONA.channels(coronaPanelOn ? CORONA_ALL : coronaOpts(), ms), difference: !!show.coronaDiff || coronaPanelDiff,
                                           playing, rate: playRate, follow: show.coronaFollow !== false });
    const coronaOpts = () => ({ lasco: show.coronaLasco !== false, stereo: show.coronaStereo !== false, kcor: show.coronaKcor !== false, ccor: show.coronaCcor !== false, punch: show.coronaPunch !== false });
    const craftPos = (name) => { const h = S.solar && S.solar.fleet ? S.solar.fleet.find(x => x.name === name) : null; return h ? h.pos : null; };
    const craftKnown = (ch) => !ch.craft || !!craftPos(ch.craft);
    const vAdd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], vMul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
    function coronaLoad() {
      if (!window.CORONA || !(show.corona || coronaPanelOn)) { if (coronaModel) coronaModel.clear(); return null; }
      if (!coronaModel) coronaModel = CORONA.model(() => { coronaKey = null; request(); if (coronaPanelOn) window.dispatchEvent(new CustomEvent("hso-corona-frames")); });
      return coronaModel;
    }
    /** Tells the View panel when its lines have changed. */
    function coronaTell(k) {
      if (through.passing) return;
      const key = !k ? `off|${!!show.corona}|${rung}` : k.m.lines(k.chans, k.ms, craftKnown).join("|") + "#" + k.hung.length;
      if (key === coronaKey) return;
      coronaKey = key;
      window.dispatchEvent(new CustomEvent("hso-corona"));
    }
    /** The discs (and PUNCH's bowl) as light, under the Sun; what was hung, for drawCoronaMarks. */
    function drawCoronaPictures(ctx, dpr) {
      const m = coronaLoad();
      if (!m) { coronaTell(null); return null; }
      const ms = epochMs(time), chans = CORONA.channels(coronaOpts(), ms), toward = P.basis.toward, RE = CORONA.RE_KM;
      if (!through.passing) coronaWant(m, ms);
      if (!show.corona) { coronaTell(null); return null; }   // read for the Coronagraphs window only: no discs
      const pt = (p) => P.pt([AU + p[0] / RE, p[1] / RE, p[2] / RE]);      // km from the Sun → the screen
      const hung = [];
      for (const ch of chans) {
        const sh = m.sheet(ch, ms, !!show.coronaDiff);
        if (!sh) continue;
        const o = CORONA.observerFor(ch, sh.frame.ms, ms, ch.craft ? craftPos(ch.craft) : null);
        if (!o) continue;
        const pic = CORONA.picture(ch, sh.frame.dsun);
        if (ch.wide) { drawBowl(ctx, dpr, sh, pic, o, pt); hung.push({ ch, sh, o, facing: 1 }); continue; }
        // +1 seen from the observer's side, −1 from behind (mirrored), 0 edge-on
        const b = CORONA.billboard(pic, o), n = b.size, facing = dot(o.dir, toward);
        const tl = pt(b.tl), tr = pt(vAdd(b.tl, vMul(b.right, n))), bl = pt(vAdd(b.tl, vMul(b.down, n)));
        if (Math.abs(facing) >= 0.05) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.transform((tr[0] - tl[0]) / n, (tr[1] - tl[1]) / n, (bl[0] - tl[0]) / n, (bl[1] - tl[1]) / n, tl[0], tl[1]);
          ctx.drawImage(sh.canvas, 0, 0, n, n);
          ctx.restore();
        }
        hung.push({ ch, sh, o, facing });
      }
      return { m, ms, chans, hung, pt };
    }
    /** PUNCH's picture on the Thomson surface, 1° to 45° from the Sun: a mesh of 22 rings by 36 spokes, each quad two
     *  triangles of the picture drawn with their own affine map (a canvas cannot texture a curved surface). Drawn into a
     *  layer, the triangles a little enlarged so no seam shows, then added to the scene as light; kept until the view,
     *  the size or the frame changes. Helios draws cells of 0.5° from the pixels' medians, which a page cannot read. */
    function drawBowl(ctx, dpr, sh, pic, o, pt) {
      const cw = Math.round(P.W * dpr), chh = Math.round(P.H * dpr), B = P.basis;
      const key = [sh.frame.key, sh.before, cw, chh, P.scale.toFixed(5), P.c.map(v => v.toFixed(2)).join(), B.right.map(v => v.toFixed(4)).join(), B.down.map(v => v.toFixed(4)).join(), Math.round(o.dir[0] * 1e4), Math.round(o.dir[1] * 1e4)].join("|");
      if (!coronaLayer) coronaLayer = document.createElement("canvas");
      if (key !== coronaLayerKey) {
        coronaLayerKey = key;
        if (coronaLayer.width !== cw || coronaLayer.height !== chh) { coronaLayer.width = cw; coronaLayer.height = chh; }
        const g = coronaLayer.getContext("2d"), src = sh.canvas;
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, chh); g.setTransform(dpr, 0, 0, dpr, 0, 0);
        const NR = 22, NS = 36, e0 = 1 * DEG, e1 = 45 * DEG, scr = [], tex = [], half = pic.size / 2;
        for (let i = 0; i <= NR; i++) {
          const e = e0 + (e1 - e0) * i / NR, rpx = e * 180 / Math.PI * 3600 * pic.factor / pic.scale;   // equidistant
          for (let j = 0; j <= NS; j++) {
            const phi = 2 * Math.PI * j / NS;
            scr.push(pt(CORONA.thomsonPoint(e, phi, o)));
            tex.push([half + rpx * Math.cos(phi), half - rpx * Math.sin(phi)]);
          }
        }
        const tri = (A, Bk, Ck) => {
          const [x0, y0] = scr[A], [x1, y1] = scr[Bk], [x2, y2] = scr[Ck], [u0, v0] = tex[A], [u1, v1] = tex[Bk], [u2, v2] = tex[Ck];
          const du1 = u1 - u0, dv1 = v1 - v0, du2 = u2 - u0, dv2 = v2 - v0, det = du1 * dv2 - du2 * dv1;
          if (Math.abs(det) < 1e-9) return;
          const dx1 = x1 - x0, dy1 = y1 - y0, dx2 = x2 - x0, dy2 = y2 - y0;
          const a = (dx1 * dv2 - dx2 * dv1) / det, c = (dx2 * du1 - dx1 * du2) / det, b = (dy1 * dv2 - dy2 * dv1) / det, d = (dy2 * du1 - dy1 * du2) / det;
          const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3;
          const grow = (x, y) => { const L = Math.hypot(x - cx, y - cy) || 1; return [x + (x - cx) / L * 0.6, y + (y - cy) / L * 0.6]; };
          const p0 = grow(x0, y0), p1 = grow(x1, y1), p2 = grow(x2, y2);
          g.save();
          g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.closePath(); g.clip();
          g.transform(a, b, c, d, x0 - a * u0 - c * v0, y0 - b * u0 - d * v0);
          g.drawImage(src, 0, 0);
          g.restore();
        };
        for (let i = 0; i < NR; i++) for (let j = 0; j < NS; j++) {
          const k00 = i * (NS + 1) + j, k01 = k00 + 1, k10 = k00 + NS + 1, k11 = k10 + 1;
          tri(k00, k10, k11); tri(k00, k11, k01);
        }
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.7;    // a backdrop: the discs and the shells' amber stay readable
      ctx.drawImage(coronaLayer, 0, 0);
      ctx.restore();
    }
    /** Each picture's edge (solid from the observer's side, dashed from behind) and caption, DONKI's cones inside 21.5 R☉
     *  (dotted: their fitted speed carried inward, an extrapolation), and one line when nothing is hung. */
    function drawCoronaMarks(ctx, k) {
      if (!k) return;
      const { m, ms, chans, hung, pt } = k;
      const line = (pts) => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); };
      // (a disc seen edge-on from above has its north point on the Sun)
      const capped = (key, cap, q, tint, way) => names.add({ key, q, r: 0, prio: 45, at: Array.from({ length: 24 }, (_, i) => [q[0], q[1] + way * (8 + 11 * i)]), rows: oneLine(cap, `600 9px ${MONO}`, rgba(tint, 0.95)) });
      for (const { ch, sh, o, facing } of hung) {
        const cap = CORONA.caption(ch, sh.frame.ms, ms, { difference: sh.before || false, facing: ch.wide ? null : facing });
        if (ch.wide) {
          const rim = Array.from({ length: 121 }, (_, i) => pt(CORONA.thomsonPoint(45 * DEG, 2 * Math.PI * i / 120, o)));
          line(rim); stroke(ctx, rgba(ch.tint, 0.6), 1);
          capped(`cor-${ch.key}`, cap, rim[30], ch.tint, -1);
          continue;
        }
        const ring = CORONA.ring(ch.field, o).map(pt);
        line(ring); stroke(ctx, rgba(ch.tint, 0.75), 1, facing < 0 ? [4, 3] : null);
        // the caption at the disc's north point (K-Cor's and CCOR-1's at the south, clear of their neighbors'); C2 shares C3's.
        // Discs seen edge-on put their north points together (COR1-A's and COR2-A's from above the ecliptic): a caption that
        // would cover one already written, the Sun, or a planet's or craft's name, moves a line further out.
        if (ch.key === "c2" && hung.some(h => h.ch.key === "c3")) continue;
        capped(`cor-${ch.key}`, cap, ring[ch.capAt || 18], ch.tint, (ch.capAt || 18) > 36 ? 1 : -1);
      }
      const cm = show.cme && window.CME ? cmeModel : null;
      if (cm && cm.cmes.length) {
        const toward = P.basis.toward, ptR = (r) => P.pt([AU + r[0], r[1], r[2]]);
        const runs = (rs) => { ctx.beginPath(); for (const run of rs) run.forEach((q, i) => { const s2 = ptR(q); if (i) ctx.lineTo(s2[0], s2[1]); else ctx.moveTo(s2[0], s2[1]); }); };
        for (const c of cm.cmes) {
          const f = CME.innerFront(c, ms, cmeMode());
          if (!f) continue;
          const tone = cmeTone(f), ol = f.outline(toward);
          if (f.aim === "away") { if (!show.cmeEarthOnly) { runs(ol.near); stroke(ctx, rgba(tone, 0.4), 0.8, [1.5, 3]); } continue; }
          runs(ol.far); stroke(ctx, rgba(tone, 0.35), 1, [1.5, 3]);
          runs(ol.limb.length ? [...ol.near, ol.limb] : ol.near); stroke(ctx, rgba(tone, 0.85), 1.3, [1.5, 3], "round");
          const nose = ptR(f.apex);
          circle(ctx, nose[0], nose[1], 2.5, rgba(tone, 0.9));
          names.add({ key: `in-${c.id}`, q: nose, r: 3, sides: "RLABEWST", prio: 44, rows: oneLine(CME.short(c.start), `500 8.5px ${MONO}`, rgba(tone, 0.85)) });
        }
      }
      if (!hung.length) {
        const ls = m.lines(chans, ms, craftKnown), say = m.busy || ls.some(l => /finding/.test(l)) ? "Coronagraphs: finding the frames…"
          : ls.every(l => /did not answer/.test(l)) ? "Coronagraphs: the image servers did not answer" : "Coronagraphs: no frame within 3 h of this time";
        sceneNote(ctx, say, P.H - 106);
      }
      coronaTell(k);
    }

    // ── CMEs from NASA CCMC's DONKI (js/cme.js; Helios's CMELayer): each CME's front on the Sun view, the shocks DONKI
    //    records at L1 and WSA–Enlil's arrivals at Earth on the L1 view. Live page only (window.CME). ──
    let cmeModel = null, cmeKey = null;
    const CME_WHITE = 0xFFFFFF, CME_AMBER = 0xFFC83D, CME_PALE = 0xFFE39A, CME_SHOCK = 0xFF7A5C;
    const cmeTone = (f) => (f.aim === "inCone" ? CME_AMBER : f.aim === "glancing" ? CME_PALE : CME_WHITE);
    const cmeMode = () => (show.cmeMode === "constantSpeed" ? "constantSpeed" : "drag");
    /** The months the scene needs, asked for as the time moves (two requests a month, kept in this browser). */
    function cmeLoad() {
      if (!window.CME || !show.cme) return null;
      if (!cmeModel) cmeModel = CME.model(() => { cmeKey = null; request(); });
      if (!through.passing) cmeModel.want(epochMs(time));
      return cmeModel;
    }
    const cmeShown = (m, ms) => CME.shown(CME.fronts(m.cmes, ms, cmeMode()), !!show.cmeEarthOnly);
    /** Tells the View panel when what it lists has changed (the status, the fronts, hourly for their distances). */
    function cmeTell(m, ms, ids) {
      if (through.passing) return;
      const key = [rung, show.cme, m ? m.status : "-", cmeMode(), show.cmeEarthOnly, Math.floor(ms / 3600e3), ids, m ? m.cmes.length + "/" + m.shocks.length : ""].join("|");
      if (key === cmeKey) return;
      cmeKey = key;
      window.dispatchEvent(new CustomEvent("hso-cme"));
    }
    /** The fronts in the order the CMEs card lists and numbers them: Earth inside the cone, then near Earth, then away,
     *  those past 1.2 AU (drawn faint) last. */
    const cmeOrder = (fronts) => {
      const all = CME.labelPriority(fronts), by = ["inCone", "glancing", "away"].flatMap(a => all.filter(f => f.aim === a));
      return by.filter(f => f.distance_AU <= CME.FULL_AU).concat(by.filter(f => !(f.distance_AU <= CME.FULL_AU)));
    };
    /** A front's two lines, as the scene and the card write them: what DONKI measured, and what it means for Earth. */
    const cmeLines = (f, ms) => [CME.shortLabel(f.cme) + (CME.sourceMismatch(f.cme) ? ` · ⚠ source ${Math.round(CME.sourceOffset(f.cme))}° off` : ""),
                                 f.earthInCone ? CME.earthLine(f, ms) : f.aim === "glancing" ? CME.glancingLine(f) : ""];
    // the CME picked in the card or on the scene, the one the pointer is on, the numbers and letters drawn (for a click),
    // and the predicted arrivals drawn, for the card
    let cmePick = "", cmeOver = "", cmeHits = [], cmeAt = [];
    const cmeRing = new Map();                             // one object a mark, so the pointer moving on it is not news
    function cmeMark(ctx, box, no, tone, lit, a) {
      const x = box[0] + 8, y = (box[1] + box[3]) / 2;
      ctx.globalAlpha = a;
      circle(ctx, x, y, 7.5, lit ? rgba(tone) : "rgba(10,10,14,0.9)");
      ctx.beginPath(); ctx.arc(x, y, 7.5, 0, TAU); stroke(ctx, rgba(tone, 0.95), lit ? 1.6 : 1.1);
      text(ctx, no, x, y + 0.5, `600 ${no.length > 1 ? 8.5 : 9.5}px ${MONO}`, lit ? "#14140f" : rgba(tone));
      ctx.globalAlpha = 1;
      return [x, y];
    }
    function cmeHit(q, r, id, title, key) {
      if (!cmeRing.has(key)) cmeRing.set(key, { kind: "cme" });
      cmeHits.push({ q, r, ring: Object.assign(cmeRing.get(key), { name: title, id }) });
    }

    /** The fronts in flight (CMELayer.drawFronts): a shell for each, the cap of DONKI's cone carried outward. Aimed at
     *  or near Earth: a dashed near rim, a dotted far rim, a faint fill (Earth inside the cone), the bands and an arrow
     *  from the Sun. Each front carries its number in the CMEs card, and each predicted arrival its letter. With four
     *  fronts or fewer their words stand beside the numbers. */
    function drawCMEFronts(ctx, sunQ, sunR) {
      const m = cmeLoad();
      cmeHits = []; cmeAt = [];
      if (!m) { cmeTell(null, epochMs(time), ""); return; }
      const ms = epochMs(time), AUr = S.solar.au_RE, toward = P.basis.toward;
      const pt = (r) => P.pt([AUr + r[0], r[1], r[2]]);
      const line = (pts) => { for (let i = 0; i < pts.length; i++) { const q = pt(pts[i]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); } };
      const fronts = cmeShown(m, ms);
      const keepR = sunR * 1.25 + 6;
      const drawn = fronts.map(f => ({ f, apex: pt(f.apex), depth: dot(f.axis, toward) })), byId = new Map(drawn.map(d => [d.f.id, d]));
      const listed = cmeOrder(fronts), near = listed.filter(f => f.distance_AU <= CME.FULL_AU), few = near.length <= 4;
      const labeled = new Set((few ? near : near.slice(0, 15)).map(f => f.id));
      // under the pointer or picked: drawn full, and while the pointer is on one the others step back
      const eyed = fronts.some(f => f.id === cmeOver) ? cmeOver : "", chosen = (f) => f.id === cmeOver || f.id === cmePick;
      // far shells first, so nearer ones paint over them
      for (const d of drawn.slice().sort((a, b) => a.depth - b.depth)) {
        const f = d.f, full = f.distance_AU <= CME.FULL_AU, earth = f.earthInCone && full, aimed = f.aim !== "away" && full, tone = cmeTone(f);
        // past 1.2 AU faint; unlabeled a little fainter; a shell heading away from the viewer a little fainter
        const lit = chosen(f), s = (lit ? 1 : CME.distanceFade(f.distance_AU) * (labeled.has(f.id) || aimed ? 1 : 0.55) * (0.8 + 0.2 * d.depth)) * (eyed && f.id !== eyed ? 0.4 : 1);
        const out = f.outline(toward);
        let seen = 1;                                       // how much of the front the figure shows whole: 1 all of it, 0 it outgrows the figure
        if (earth || lit) {
          // The fill says where the shell is while it can be seen whole. As its outline outgrows the figure the view is
          // inside it, and the fill would only tint the sky: it fades from 60 % of the figure to nothing at 100 %.
          let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
          for (const r of [...out.near, out.limb]) for (const v of r) { const q = pt(v); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
          const whole = 1 - clamp((Math.max((x1 - x0) / P.W, (y1 - y0) / P.H) - 0.6) / 0.4, 0, 1);
          seen = whole;
          if (whole > 0.01) {
            const over = show.corona ? 0.35 : 1, mesh = f.mesh(toward, 4, 20);
            for (const [quads, a] of [[mesh.far, 0.06], [mesh.near, 0.14]]) {
              ctx.beginPath();
              for (const q of quads) { line(q); ctx.closePath(); }
              ctx.fillStyle = rgba(tone, (lit ? a * 1.3 : a) * s * whole * over * (earth ? 1 : 0.6)); ctx.fill();     // faint over the coronagraphs' pictures
            }
          }
        }
        const nearPath = () => { ctx.beginPath(); for (const r of out.near) line(r); if (out.limb.length) line(out.limb); };
        if (!(labeled.has(f.id) || aimed || lit)) {         // neither labeled nor aimed: one thin rim and a dot at the nose
          nearPath(); stroke(ctx, rgba(tone, 0.5 * s), 0.8);
          circle(ctx, d.apex[0], d.apex[1], 1.5, rgba(tone, 0.7 * s));
          continue;
        }
        ctx.beginPath(); for (const r of out.far) line(r);
        stroke(ctx, rgba(tone, (aimed ? 0.4 : 0.25) * s), 1, [1.5, 3]);
        nearPath(); stroke(ctx, rgba(tone, (lit ? 1 : earth ? 0.6 + 0.4 * seen : aimed ? 0.85 : 0.6) * s), (earth ? 1.3 + 1.1 * seen : aimed ? 1.6 : 1.1) + (lit ? 0.8 : 0), earth ? [10, 3] : [6, 3], "round");
        // how far off the sketch may be (aimed shells only): the front early and late, and the cone's edge 11° out
        if (show.cmeBands && aimed) {
          for (const rk of f.bandAt(ms) || []) {
            if (!(rk > CME.START_KM)) continue;
            const e = f.moved(rk).outline(toward);
            ctx.beginPath(); for (const r of e.near) line(r); if (e.limb.length) line(e.limb);
            stroke(ctx, rgba(tone, 0.38 * s), 0.8);
          }
          ctx.beginPath(); line(f.widened(CME.EDGE_SPREAD_DEG).rim()); stroke(ctx, rgba(tone, 0.34 * s), 0.8, [1, 4]);
        }
        // the direction: Sun → nose with an arrowhead; ⊙ / ⊗ when the axis points nearly along the line of sight
        let vx = d.apex[0] - sunQ[0], vy = d.apex[1] - sunQ[1];
        const L = Math.hypot(vx, vy), [ax, ay] = d.apex;
        if (L > keepR + 14) {
          vx /= L; vy /= L;
          // the way out and the nose, where they are near the Sun: its name stands on the other side of it
          for (let g = keepR; g < Math.min(L, keepR + 90); g += 7) if (aimed || g > L - 12) names.mark(sunQ[0] + vx * g, sunQ[1] + vy * g, 2.5);
          if (aimed) { ctx.beginPath(); ctx.moveTo(sunQ[0] + vx * keepR, sunQ[1] + vy * keepR); ctx.lineTo(ax - vx * 6, ay - vy * 6); stroke(ctx, rgba(tone, 0.55 * s), 1); }
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - vx * 9 - vy * 4.5, ay - vy * 9 + vx * 4.5); ctx.lineTo(ax - vx * 9 + vy * 4.5, ay - vy * 9 - vx * 4.5); ctx.closePath();
          ctx.fillStyle = rgba(tone, 0.95 * s); ctx.fill();
        } else {
          names.mark(ax, ay, 6);                             // (the Sun's name goes to its other side)
          ctx.beginPath(); ctx.arc(ax, ay, 5, 0, TAU); stroke(ctx, rgba(tone, 0.9 * s), 1.2);
          if (d.depth > 0) circle(ctx, ax, ay, 1.5, rgba(tone, 0.9 * s));
          else { ctx.beginPath(); ctx.moveTo(ax - 3.5, ay - 3.5); ctx.lineTo(ax + 3.5, ay + 3.5); ctx.moveTo(ax - 3.5, ay + 3.5); ctx.lineTo(ax + 3.5, ay - 3.5); stroke(ctx, rgba(tone, 0.9 * s), 1); }
        }
      }
      // each front's number, beyond its nose the way it goes, else the next free place out, on a thin line to the nose. A nose
      // past the figure has its number where its way leaves the figure. Four fronts or fewer: their words too, where they fit.
      const xr = [48, P.W - 14], yr = [(P.top || 0) + 14, P.H - 44], within = (q) => q[0] >= xr[0] && q[0] <= xr[1] && q[1] >= yr[0] && q[1] <= yr[1];
      listed.forEach((f, i) => {
        const no = String(i + 1), tone = cmeTone(f), lit = chosen(f), inner = labeled.has(f.id);
        if (!inner && !lit) return;                          // a faint front past 1.2 AU: its number comes with the pointer, on it or on its row
        let q = byId.get(f.id).apex, dx = q[0] - sunQ[0], dy = q[1] - sunQ[1], off = 13, way = 1;
        const l = Math.hypot(dx, dy) || 1;
        dx /= l; dy /= l;
        if (!within(q)) {
          if (!within(sunQ)) return;
          const k = Math.min(dx > 0 ? (xr[1] - sunQ[0]) / dx : dx < 0 ? (xr[0] - sunQ[0]) / dx : 1e9, dy > 0 ? (yr[1] - sunQ[1]) / dy : dy < 0 ? (yr[0] - sunQ[1]) / dy : 1e9);
          q = [sunQ[0] + dx * k, sunQ[1] + dy * k]; off = 2; way = -1;
        }
        const at = l < sunR + 8 ? [1, -1].map(k => [sunQ[0] + k * (sunR + 16), sunQ[1]]) : [];   // coming or going along the line of sight: beside the Sun, off its name
        for (const g of [off, off + 13, off + 28, off + 44]) for (const t of [0, 0.6, -0.6, 1.2, -1.2, 2, -2]) at.push([q[0] + (dx * Math.cos(t) - dy * Math.sin(t)) * g * way, q[1] + (dx * Math.sin(t) + dy * Math.cos(t)) * g * way]);
        const [line1, line2] = cmeLines(f, ms), title = `${no} · ${CME.menuTitle(f)}`;
        const mark = (c, box, a) => { const p = cmeMark(c, box, no, tone, lit, a * (eyed && f.id !== eyed ? 0.55 : 1)); cmeHit(p, 11, f.id, title, `n-${f.id}`); return p; };
        const plain = { key: `cme-${f.id}`, q, r: 2, size: [16, 16], at, prio: lit ? 97 : inner ? 65 - i * 0.1 : 35 - i * 0.1, must: inner || lit, leader: rgba(tone, 0.55), draw: mark };
        if (!(few && inner)) { names.add(plain); return; }
        const F1 = `600 9px ${MONO}`, F2 = `500 8.5px ${MONO}`, w = 21 + Math.max(names.width(ctx, F1, line1), line2 ? names.width(ctx, F2, line2) : 0), h = line2 ? 25 : 17, words = [];
        const reach = w / 2 * Math.abs(dx) + h / 2 * Math.abs(dy) + 9, side = w / 2 * Math.abs(dy) + h / 2 * Math.abs(dx) + 9;
        // beyond the nose, beside it either way, inside it
        for (const k of [0, 16]) words.push([q[0] + dx * (reach + k) * way, q[1] + dy * (reach + k) * way], [q[0] - dy * (side + k), q[1] + dx * (side + k)], [q[0] + dy * (side + k), q[1] - dx * (side + k)], [q[0] - dx * (reach + k) * way, q[1] - dy * (reach + k) * way]);
        names.add(Object.assign({}, plain, { key: `cmew-${f.id}`, size: [w, h], at: words, must: false, or: plain, draw: (c, box, a) => {
          mark(c, box, a);
          const y = (box[1] + box[3]) / 2, x = box[0] + 21, dim = eyed && f.id !== eyed ? 0.55 : 1;
          c.globalAlpha = a * dim;
          text(c, line1, x, line2 ? y - 5.5 : y, F1, rgba(tone, 0.95), "left");
          if (line2) text(c, line2, x, y + 6.5, F2, rgba(tone, 0.85), "left");
          c.globalAlpha = 1;
          cmeHits.push({ box, ring: cmeRing.get(`n-${f.id}`) });
        } }));
      });
      // where WSA–Enlil says a drawn CME reaches a craft or Mars: a dashed ring in the CME's color, from 36 h before to
      // 6 h after, at most two a place
      if (show.cmeArrivals) {
        const places = new Map();
        for (const h of S.solar.fleet) if (shows(HELIO_MISSION[h.name])) places.set(h.name === "Parker SP" ? "Parker Solar Probe" : h.name, h.pos);
        const mars = S.solar.planets.find(p => p.name === "Mars");
        if (mars) places.set("Mars", mars.pos);
        const used = new Map();
        for (const f of fronts) for (const e of CME.enlilElsewhere(f.cme)) {
          const r = places.get(e.fleetName), dt = e.arrival - ms, k = used.get(e.fleetName) || 0;
          if (!r || dt > 36 * 3600e3 || dt < -6 * 3600e3 || k >= 2) continue;
          used.set(e.fleetName, k + 1);
          const q = pt(r), tone = cmeTone(f), rad = 11 + 4 * k, lit = chosen(f), no = String.fromCharCode(97 + cmeAt.length % 26);
          ctx.beginPath(); ctx.arc(q[0], q[1], rad, 0, TAU); stroke(ctx, rgba(tone, lit || dt >= 0 ? 0.9 : 0.5), lit ? 2 : 1.2, [3, 3]);
          const said = (at) => `WSA–Enlil: CME ${CME.short(f.cme.start)} predicted here ${at}${e.glancing ? " (glancing)" : ""}`, line = said(`${CME.short(e.arrival)} ${clockName()}`);
          cmeAt.push({ no, id: f.id, color: rgba(tone), place: e.fleetName, line, card: (own) => said(CME.when(e.arrival, own)) });
          if (!onCanvas(q)) continue;
          const at = [];
          for (const g of [rad + 9, rad + 22, rad + 38]) for (const t of [-0.8, -2.3, 0.8, 2.3, 0, Math.PI]) at.push([q[0] + Math.cos(t) * g, q[1] + Math.sin(t) * g]);
          names.add({ key: `arr-${e.fleetName}-${f.id}`, q, r: rad, size: [16, 16], at, prio: 63, must: true, leader: rgba(tone, 0.55),
                      draw: (c, box, a) => cmeHit(cmeMark(c, box, no, tone, lit, a * (eyed && f.id !== eyed ? 0.55 : 1)), 11, f.id, `${no} · ${e.fleetName}. ${line}`, `a-${e.fleetName}-${f.id}`) });
        }
      }
      // the legend's short form, bottom left; the View panel says the rest
      let msg;
      if (m.status === "idle" || m.status === "loading") msg = "CMEs: reading DONKI…";
      else if (m.status === "beforeCatalog") msg = "CMEs: none. DONKI's CME analyses begin in 2010.";
      else if (m.status === "unreachable" && !m.cmes.length) msg = "CMEs: DONKI unreachable";
      else if (!fronts.length) msg = !m.cmes.length ? `CMEs: no CME analyses for this period (DONKI ${m.span})`
        : show.cmeEarthOnly ? "CMEs: none aimed at or near Earth in flight at this instant (the others hidden)" : "CMEs: no DONKI CME front between 21.5 R☉ and 2 AU at this instant";
      else {
        const a = fronts.filter(f => f.aim !== "away").length;
        msg = `${fronts.length} CME front${fronts.length === 1 ? "" : "s"} (DONKI)` + (a ? ` · ${a} aimed at or near Earth, amber` : " · none aimed at Earth") + (show.cmeEarthOnly ? " · the others hidden" : "");
      }
      if (!through.passing) {
        const cardSays = m.status === "unreachable" && root.querySelector(".hs-card .hv-cme-status");   // a failed catalog is said once: in the open card, else here
        if (!(cardSays && cardSays.offsetParent)) sceneNote(ctx, msg, P.H - 90, { move: m.status === "unreachable" ? -1 : 0 });   // (a phone's folded cards lie there: over them)
      }
      cmeTell(m, ms, fronts.map(f => f.id).join(",") + cmeAt.map(a => a.no + a.line).join());
    }

    const cmeRel = (dt) => {
      const mn = Math.round(Math.abs(dt) / 60e3);
      if (mn < 1) return "now";
      const s = mn >= 60 ? `${Math.floor(mn / 60)} h ${String(mn % 60).padStart(2, "0")} min` : `${mn} min`;
      return dt > 0 ? "in " + s : s + " ago";
    };
    const cmeHM = (dt) => { const mn = Math.round(dt / 60e3); return mn >= 60 ? `${Math.floor(mn / 60)} h ${String(mn % 60).padStart(2, "0")} min` : `${mn} min`; };
    /** The L1 view's marks within ± 6 h (CMELayer.drawArrivals): a shock DONKI records at L1 as an orange ring at the
     *  craft that saw it (a time and a place; DONKI records no orientation), WSA–Enlil's predicted arrival as a dashed
     *  white ring at Earth. `craft`: fleetNow()'s entries. */
    function drawCMEArrivals(ctx, craft) {
      const m = cmeLoad();
      const ms = epochMs(time);
      if (!m) { cmeTell(null, ms, ""); return; }
      const marks = CME.arrivals(m.shocks, m.cmes, ms), stacks = new Map(), firstObs = marks.find(x => x.kind === "observed");
      for (const mk of marks) {
        const dt = mk.time - ms, near = Math.max(0.35, 1 - Math.abs(dt) / (6 * 3600e3)), observed = mk.kind === "observed", future = dt > 60e3;
        let x0 = [0, 0, 0], where = "Earth";
        if (observed) {
          x0 = [1.5e6 / 6371.2, 0, 0]; where = "nominal L1";
          for (const sc of mk.spacecraft) { const hit = craft.find(x => x.f.id.toLowerCase() === sc.toLowerCase()); if (hit) { x0 = hit.p; where = sc; break; } }
        }
        const c = P.pt(x0), color = observed ? CME_SHOCK : CME_WHITE;
        if (observed) {
          ctx.beginPath(); ctx.arc(c[0], c[1], 13, 0, TAU);
          if (!future) { ctx.fillStyle = rgba(color, 0.18 * near); ctx.fill(); }
          stroke(ctx, rgba(color, (future ? 0.6 : 0.95) * near), future ? 1.2 : 2.2);
          ctx.beginPath(); ctx.arc(c[0], c[1], 19, 0, TAU); stroke(ctx, rgba(color, 0.45 * near), 1);   // something passed here
        } else {
          ctx.beginPath(); ctx.arc(c[0], c[1], 17, 0, TAU); stroke(ctx, rgba(color, 0.75 * near), 1.4, [5, 4]);
        }
        let head, sub;
        if (observed) {
          head = `${future ? "Shock recorded at L1" : "Shock observed at L1"} · ${CME.stamp(mk.time)} ${clockName()} (${cmeRel(dt)})`;
          sub = `DONKI IPS · ${mk.source} · ring at ${where} · time and place only, no orientation`;
        } else {
          head = `WSA–Enlil prediction · ${CME.markWords(mk)} ${CME.stamp(mk.time)} ${clockName()} (${cmeRel(dt)})`;
          sub = mk.source.replace("WSA–Enlil prediction ", "") + " · model";
          if (firstObs) { const d = firstObs.time - mk.time; sub += ` · observed at L1 ${d >= 0 ? `${cmeHM(d)} later` : `${cmeHM(-d)} earlier`}`; }
        }
        const F1 = `600 9.5px ${MONO}`, F2 = `8.5px ${MONO}`, room = P.W - 24;   // in more lines on a phone, whole
        const L = [...inLines(ctx, F1, head, room).map(t => [t, F1, rgba(color, 0.95)]), ...inLines(ctx, F2, sub, room).map(t => [t, F2, "rgba(255,255,255,0.65)"])];
        const w = Math.max(...L.map(l => names.width(ctx, l[1], l[0]))) + 12, h = 28 + 12.5 * (L.length - 2);
        if (!stacks.has(where)) stacks.set(where, { x: c[0], foot: c[1] - (observed ? 34 : 81), list: [] });
        stacks.get(where).list.push({ L, w, h, dt });
      }
      // The captions stand in a stack above their mark; at Earth a little higher, clear of the names of the craft about it,
      // on a dark backing. Where the view is too low for all of them, those nearest in time are written.
      for (const { x: cx, foot, list } of stacks.values()) {
        const top = (P.top || 0) + 26, keep = new Set(); let sum = 0;
        for (const e of [...list].sort((a, b) => Math.abs(a.dt) - Math.abs(b.dt))) { if (keep.size && sum + e.h + 2 > Math.max(foot - top, 62)) break; keep.add(e); sum += e.h + 2; }
        let y = Math.max(foot, top + sum);
        // (past the marks that stand there, as ARTEMIS's near the Moon, if there is room above them)
        const wide = Math.max(...[...keep].map(e => e.w)), mid = clamp(cx, wide / 2 + 6, P.W - wide / 2 - 6);
        const on = (at) => craft.map(e => P.pt(e.p)).filter(q => Math.abs(q[0] - mid) < wide / 2 + 10 && q[1] > at - sum - 10 && q[1] < at + 10);
        let up = y, n = 0;
        for (let q; n < 8 && (q = on(up)).length; n++) up = Math.min(...q.map(p => p[1])) - 12;
        if (n < 8 && up - sum >= top) y = up;
        for (const { L, w, h } of list.filter(e => keep.has(e))) {
          const x = clamp(cx, w / 2 + 6, P.W - w / 2 - 6); y -= h + 2;
          ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, 5); ctx.fillStyle = "rgba(8,8,12,0.72)"; ctx.fill();
          names.block([x - w / 2, y, x + w / 2, y + h]);
          L.forEach((l, i) => text(ctx, l[0], x, y + 8 + 12.5 * i, l[1], l[2]));
        }
      }
      if (!through.passing && !marks.length && m.status === "unreachable") sceneNote(ctx, "Shocks: DONKI unreachable", P.H - (P.W < 600 ? 103 : 90), { move: -1 });
      cmeTell(m, ms, marks.map(x => x.kind + x.time).join(","));
    }

    // ── the Interstellar rung (Helios's InterstellarRung and InterstellarLayers): the Sun out to the Voyagers, about 205 AU
    //    from the center to the frame's edge. Its own fixed frame: the ecliptic of J2000 turned so the interstellar wind
    //    comes in from the left (Heliosphere.frame), because GSE turns with the Earth and would spin this picture once a
    //    year. The same world unit and the same place for the Sun as the Sun rung. Positions are bundled JPL Horizons
    //    tables (js/heliosphere.js); nothing is fetched but that one file. ──
    const HS = window.Heliosphere || null;
    const epochMs = (t) => (o.epochMs ? o.epochMs(t) : NaN);
    const FAR = { lightDay: 0xff8a70, wind: 0xc9a0ff, planet: 0x7f8ea8, model: 0x7fb8ff, shock: 0xa7c4e8, body: 0xc9ad8c, iso: 0x5fd3c6, kuiper: 0x9a8f7a };
    const FAR_AXES = [[[1, 0, 0], "+X", 0xc9a0ff], [[0, 1, 0], "+Y", 0x7fd6a0], [[0, 0, 1], "+Z", 0x8fb7ff]];
    let farZoom = 1, farWire = null, farCache = null, farMarks = [], farFailed = false, farMin = false, tiltBefore = null;
    const farCard = HS && o.epochMs ? Object.assign(document.createElement("div"), { className: "hso-far", hidden: true }) : null;
    if (farCard) {
      root.appendChild(farCard);
      farCard.addEventListener("pointerdown", (e) => e.stopPropagation());
      farCard.addEventListener("click", (e) => { if (e.target.closest(".hf-min")) { farMin = !farMin; farCard.dataset.html = ""; request(); } });
    }
    /** Sun-centered ecliptic J2000 (AU) → this rung's world (R_E, the Sun where the Sun rung has it). */
    const farWorld = (e) => { const f = HS.frame(e); return [AU + f[0] * AU, f[1] * AU, f[2] * AU]; };
    function farLoad() {
      if (!HS || HS.ready || farFailed) return;
      HS.load(o.heliosphere || "assets/data/heliosphere.json").then(() => request(), () => { farFailed = true; request(); });
    }
    /** The model's lines, once: rings about the upwind axis every 15° and meridians along it every 30°, in world points. */
    function farModel() {
      if (farWire) return farWire;
      const maxA = HS.maxAngle(), lines = [];
      for (let a = 15 * DEG; a <= maxA + 1e-9; a += 15 * DEG) lines.push(Array.from({ length: 97 }, (_, i) => HS.heliopausePoint(a, TAU * i / 96)));
      for (let m = 0; m < 12; m++) lines.push(Array.from({ length: 61 }, (_, i) => HS.heliopausePoint(maxA * i / 60, TAU * m / 12)));
      farWire = lines.map(l => l.map(p => (p ? farWorld(p) : null)));
      return farWire;
    }
    /** Everything the tables give for one minute: the craft with their paths, the bodies with theirs. */
    function farScene(ms) {
      const key = Math.round(ms / 60000);
      if (farCache && farCache.key === key && farCache.ready === HS.ready) return farCache;
      const sc = { key, ready: HS.ready, ms, earth: farWorld(HS.planet("earth", ms)), craft: [], bodies: [], planets: [] };
      for (const name of ["jupiter", "saturn", "uranus", "neptune"]) {
        sc.planets.push({ name: name[0].toUpperCase() + name.slice(1), orbit: HS.planetOrbit(name, ms).map(farWorld), w: farWorld(HS.planet(name, ms)) });
      }
      if (HS.ready) {
        for (const c of HS.craftAt(ms)) {
          const cov = HS.coverage(c.key);
          sc.craft.push(Object.assign(c, {
            w: farWorld(c.p), flown: HS.path(c.key, cov[0], ms).map(farWorld),
            ahead: HS.path(c.key, ms, ms + 15 * 365.25 * 864e5).map(farWorld),   // fifteen years: past every date the view names
            events: HS.EVENTS.filter(e => e.craft === c.key && e.au && e.t <= ms).map(e => ({ e, w: farWorld(HS.state(c.key, e.t).p) })),
          }));
        }
        for (const b of HS.BODIES) {
          const s = HS.state(b.key, ms), cov = HS.coverage(b.key), iso = b.kind === "interstellar";
          sc.bodies.push(Object.assign({}, b, {
            line: iso ? HS.path(b.key, cov[0], cov[1]).map(farWorld) : s ? HS.ellipse(s.p, s.v).map(farWorld) : [],
            w: s && !(b.found && ms < b.found) ? farWorld(s.p) : null, sun: s ? len3(s.p) : NaN,
          }));
        }
      }
      farCache = sc;
      return sc;
    }
    const lightTime = (s) => { const t = Math.round(s); return `${Math.floor(t / 3600)} h ${String(Math.floor(t % 3600 / 60)).padStart(2, "0")} m ${String(t % 60).padStart(2, "0")} s`; };
    /** A phone's figure is smaller than these views' cards: there each stands folded to its title when first shown, as the
     *  CMEs and Coronagraphs cards do. After that a card is as the person left it. */
    const folded = new Set();
    const foldCards = () => {
      if (folded.has(rung) || !["interstellar", "jupiter", "mars", "mercury"].includes(rung) || !root.clientWidth) return;
      folded.add(rung);
      const upright = document.body.classList.contains("ng") && root.clientWidth <= 900 && root.clientHeight > root.clientWidth;   // the present's lines take the lower third
      const phone = root.clientWidth < 700 || root.clientHeight < 480 || window.matchMedia("(max-width: 760px), (max-height: 520px)").matches;
      if (!phone && !upright) return;
      if (rung === "interstellar") { farMin = true; return; }
      const box = rung === "jupiter" ? jupBox : rung === "mars" ? marsBox : mercuryBox, el = box && box.querySelector(".hso-jup"), b = el && el.querySelector(".jb-min");
      if (el) { el.classList.add("min"); b.textContent = "+"; b.title = "Show"; }
    };
    const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10), utcMin = (ms) => `${utcDay(ms)} at ${new Date(ms).toISOString().slice(11, 16)} ${clockName()}`;
    function drawInterstellar(ctx) {
      const ms = epochMs(time);
      farMarks = [];
      if (!HS || !isFinite(ms)) return;
      if (!through.passing) farLoad();
      const sc0 = farScene(ms), sc = Object.assign({}, sc0, { craft: sc0.craft.filter(k => shows(OUTER_MISSION[k.key])) });
      for (const k of sc0.craft) saw(OUTER_MISSION[k.key]);
      const sun = [AU, 0, 0], sunQ = P.pt(sun), ptPerAU = P.scale * AU;
      const open = 1 - Math.abs(P.basis.toward[2]);        // how far the view is from straight down on the ecliptic
      const facing = (w) => (w[0] - AU) * P.basis.toward[0] + w[1] * P.basis.toward[1] + w[2] * P.basis.toward[2] > 0;
      const zoomedIn = P.scale / P.base > 2, line = (pts, close) => {
        if (zoomedIn) { path(ctx, close ? pts.concat([pts[0]]) : pts, [60]); return; }   // (60 px: a whole number of each dash pattern below)
        ctx.beginPath();
        let pen = false;
        for (const w of pts) { if (!w) { pen = false; continue; } const q = P.pt(w); if (pen) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); pen = true; } }
        if (close) ctx.closePath();
      };
      const ring = (c, rAU, u, v, n = 180) => Array.from({ length: n + 1 }, (_, k) => {
        const a = TAU * k / n, ca = Math.cos(a) * rAU * AU, sa = Math.sin(a) * rAU * AU;
        return [c[0] + u[0] * ca + v[0] * sa, c[1] + u[1] * ca + v[1] * sa, c[2] + u[2] * ca + v[2] * sa];
      });
      const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
      // labels placed against each other: the first free of right, left, below, above (InterstellarScene.Labels)
      // (the first asked for goes down first; a name also tries the corners about its mark, and a craft's stands farther out on a line)
      let asked = 0;
      const place = (rows, q, gap = 7, prefer = "RLBA", more) => {
        if (q[0] < -40 || q[1] < -40 || q[0] > P.W + 40 || q[1] > P.H + 40) return;
        const it = Object.assign({ key: `far-${rows[0].s}`, q, r: 0, gaps: [gap], sides: prefer + "EWST".slice(0, prefer.length === 4 ? 4 : 0), prio: 50 - asked++ * 0.1, rows: rows.map(r => ({ s: r.s, font: r.font, color: r.color, h: (r.size || 10) + 2 })) }, more);
        if (rows.length > 1) it.or = Object.assign({}, it, { key: it.key + "-alone", rows: it.rows.slice(0, 1) });   // no room for both rows: the name alone
        names.add(it);
      };
      const mono = (px, wt = "") => `${wt ? wt + " " : ""}${px}px ${MONO}`;

      // the ecliptic plane, as distance rings about the Sun, named on the downwind side
      for (const r of [50, 100, 150]) {
        line(ring(sun, r, X, Y)); stroke(ctx, "rgba(145,145,153,0.28)", 0.6);
        place([{ s: `${r} AU`, font: mono(9), color: "rgba(145,145,153,0.9)", size: 9 }], P.pt([AU - r * AU, 0, 0]), 3, "BA");
      }
      // the model heliopause and termination shock, behind everything inside them
      if (show.hpModel) {
        for (const near of [false, true]) {
          ctx.beginPath();
          for (const l of farModel()) for (let i = 1; i < l.length; i++) {
            const a = l[i - 1], b = l[i];
            if (!a || !b || (facing(a) && facing(b)) !== near) continue;
            const qa = P.pt(a), qb = P.pt(b);
            ctx.moveTo(qa[0], qa[1]); ctx.lineTo(qb[0], qb[1]);
          }
          stroke(ctx, rgba(FAR.model, near ? 0.55 : 0.2), 0.7);
        }
        const r = HS.MODEL.shock * ptPerAU;                   // a sphere, so a circle from any side
        circle(ctx, sunQ[0], sunQ[1], r, rgba(FAR.shock, 0.05));
        arcNear(ctx, sunQ[0], sunQ[1], r); stroke(ctx, rgba(FAR.shock, 0.5), 0.9, [3, 3]);
      }
      if (show.bodies) {                                     // the Kuiper belt's classical region, a band in the ecliptic
        ctx.beginPath();
        for (const rr of [HS.KUIPER.outer, HS.KUIPER.inner]) { const pts = ring(sun, rr, X, Y); pts.forEach((w, i) => { const q = P.pt(w); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); }
        ctx.fillStyle = rgba(FAR.kuiper, 0.14); ctx.fill("evenodd");
      }
      // the giant planets' orbits, for scale; inside Jupiter everything is one dot
      for (const pl of sc.planets) {
        line(pl.orbit, true); stroke(ctx, rgba(FAR.planet, 0.7), 0.7);
        const q = P.pt(pl.w);
        circle(ctx, q[0], q[1], 1.5, rgba(FAR.planet));
        if (ptPerAU >= 6 || pl.name === "Neptune") names.mark(q[0], q[1], 3);
        farMarks.push({ q, title: `${pl.name} · ${(len3([pl.w[0] - AU, pl.w[1], pl.w[2]]) / AU).toFixed(2)} AU from the Sun` });
        if (ptPerAU >= 6 || (pl.name === "Neptune" && ptPerAU * 30 >= 36)) place([{ s: pl.name, font: mono(9), color: rgba(FAR.planet), size: 9 }], q, 4);
      }
      if (show.bodies) {
        for (const b of sc.bodies) {
          const iso = b.kind === "interstellar";
          if (b.line.length > 2) { line(b.line, !iso); if (iso) stroke(ctx, rgba(FAR.iso, 0.4), 0.8, [2, 3]); else stroke(ctx, rgba(FAR.body, b.key === "pluto" ? 0.55 : 0.3), 0.6); }
          if (!b.w) continue;
          const q = P.pt(b.w);
          if (iso) { ctx.beginPath(); ctx.moveTo(q[0], q[1] - 3.5); ctx.lineTo(q[0] + 3.5, q[1]); ctx.lineTo(q[0], q[1] + 3.5); ctx.lineTo(q[0] - 3.5, q[1]); ctx.closePath(); ctx.fillStyle = rgba(FAR.iso); ctx.fill(); }
          else circle(ctx, q[0], q[1], 2.2, rgba(FAR.body));
          names.mark(q[0], q[1], 4);
          farMarks.push({ q, title: `${b.name} · ${b.sun.toFixed(2)} AU from the Sun` });
        }
      }
      if (show.lightDay) {
        // one light-day from Earth: a sphere, so its outline is a circle from any side; two great circles (the ecliptic's
        // plane, and the plane through the wind's longitude and the pole) make it read as a sphere once tilted
        const R = HS.LIGHT_DAY_AU, c = P.pt(sc.earth), rr = R * ptPerAU;
        arcNear(ctx, c[0], c[1], rr); stroke(ctx, rgba(FAR.lightDay, 0.9), 1.2, [7, 5]);
        if (open > 0.05) {
          const a = 0.35 * Math.min(1, (open - 0.05) / 0.25);
          for (const [u, v] of [[X, Y], [X, Z]]) { line(ring(sc.earth, R, u, v)); stroke(ctx, rgba(FAR.lightDay, a), 0.7, [2, 4]); }
        }
        for (let t = -0.6; t <= 0.6; t += 0.03) names.mark(c[0] + rr * Math.sin(t), c[1] - rr * Math.cos(t), 2);   // no name on its upper edge
        place([{ s: `One light-day from Earth · ${R.toFixed(1)} AU`, font: mono(10, 500), color: rgba(FAR.lightDay), size: 10 }], [c[0], c[1] - rr], 5, "AB");
      }
      // the interstellar wind, outside the sphere on the side it comes from
      {
        const up = HS.frame(HS.UPWIND), at = (r) => P.pt([AU + up[0] * r * AU, up[1] * r * AU, up[2] * r * AU]), tail = at(203), head = at(181);
        const dx = head[0] - tail[0], dy = head[1] - tail[1], l = Math.max(Math.hypot(dx, dy), 1e-3), ux = dx / l, uy = dy / l;
        ctx.beginPath(); ctx.moveTo(tail[0], tail[1]); ctx.lineTo(head[0], head[1]);
        ctx.moveTo(head[0] - 6 * ux + 3.5 * uy, head[1] - 6 * uy - 3.5 * ux); ctx.lineTo(head[0], head[1]); ctx.lineTo(head[0] - 6 * ux - 3.5 * uy, head[1] - 6 * uy + 3.5 * ux);
        stroke(ctx, rgba(FAR.wind), 1.3, null, "round");
        place([{ s: `Interstellar wind · ${HS.FLOW.speed.toFixed(1)} km/s`, font: mono(9), color: rgba(FAR.wind), size: 9 }], tail, 6, "LBAR");
      }
      // the Sun
      const gs = ctx.createRadialGradient(sunQ[0], sunQ[1], 1, sunQ[0], sunQ[1], 7);
      gs.addColorStop(0, rgba(0xffe9a8, 0.6)); gs.addColorStop(1, rgba(0xffe9a8, 0));
      circle(ctx, sunQ[0], sunQ[1], 7, gs); circle(ctx, sunQ[0], sunQ[1], 2.5, rgba(0xffe9a8));
      names.mark(sunQ[0], sunQ[1], 6);
      farMarks.push({ q: sunQ, title: "The Sun" });
      // the craft: the silent ones first, so the ones that still answer draw over them
      const order = sc.craft.slice().sort((a, b) => (b.silent ? 1 : 0) - (a.silent ? 1 : 0));
      for (const k of order) {
        line(k.flown); stroke(ctx, rgba(k.color, k.silent ? 0.55 : 0.95), k.silent ? 0.9 : 1.4);
        line(k.ahead); stroke(ctx, rgba(k.color, 0.45), 0.8, [1.5, 3.5]);
        const q = P.pt(k.w);
        if (open > 0.05) {                                  // a stalk to the ecliptic plane: how far above or below it the craft is
          const foot = P.pt([k.w[0], k.w[1], 0]);
          if (zoomedIn) path(ctx, [k.w, [k.w[0], k.w[1], 0]]); else { ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(foot[0], foot[1]); }
          stroke(ctx, rgba(k.color, 0.35), 0.7, [2, 2]);
          circle(ctx, foot[0], foot[1], 1.2, rgba(k.color, 0.5));
        }
        for (const ev of k.events) { const m = P.pt(ev.w); ctx.fillStyle = "rgba(255,255,255,0.92)"; ctx.fillRect(m[0] - 2.5, m[1] - 2.5, 5, 5); }
        if (!k.silent) {
          const g = ctx.createRadialGradient(q[0], q[1], 1, q[0], q[1], 8);
          g.addColorStop(0, rgba(k.color, 0.7)); g.addColorStop(1, rgba(k.color, 0));
          circle(ctx, q[0], q[1], 8, g);
        }
        circle(ctx, q[0], q[1], k.silent ? 2 : 3, rgba(k.color));
        names.mark(q[0], q[1], 5);
        farMarks.push({ q, title: `${k.name} · ${k.sun.toFixed(2)} AU from the Sun · ecliptic longitude ${k.lon.toFixed(1)}°, latitude ${k.lat >= 0 ? "+" : "−"}${Math.abs(k.lat).toFixed(1)}° · ${k.upwind.toFixed(0)}° from the upwind direction` });
      }
      // names after every marker is down, the ones that still answer first
      for (const k of order.slice().reverse()) {
        const at = P.pt(k.w), back = P.pt(k.flown.length > 1 ? k.flown[Math.max(0, k.flown.length - 6)] : k.w), dx = back[0] - at[0], dy = back[1] - at[1];
        const clear = Math.abs(dy) < 0.12 * Math.abs(dx) ? (dx > 0 ? "L" : "R") : dx > 0 ? (dy > 0 ? "E" : "S") : (dy > 0 ? "W" : "T");   // off the path it came by
        place([{ s: k.name, font: mono(10.5, 600), color: rgba(k.color), size: 10.5 },
               { s: k.silent ? `${k.sun.toFixed(1)} AU from the Sun · silent` : `${k.earth.toFixed(1)} AU from Earth · ${lightTime(k.light)}`, font: mono(9), color: rgba(k.color, 0.85), size: 9 }], at, 9, clear + "RLBA".replace(clear, "") + "EWST".replace(clear, ""),
              { prio: k.silent ? 70 : 90, gaps: [9, 24], leader: rgba(k.color, 0.5) });
      }
      if (show.bodies) {
        for (const b of sc.bodies) if (b.w) place([{ s: b.name, font: mono(9), color: rgba(b.kind === "interstellar" ? FAR.iso : FAR.body), size: 9 }], P.pt(b.w), 5);
        if (ptPerAU * HS.KUIPER.outer >= 60) place([{ s: "Kuiper belt", font: mono(9), color: rgba(FAR.kuiper), size: 9 }], P.pt([AU, -45 * AU, 0]), 2, "BA");
      }
      if (show.hpModel) {
        // each named on its own outline: the flank point that projects highest, and the top of the shock's circle
        let top = null;
        for (let m = 0; m < 24; m++) { const p = HS.heliopausePoint(Math.PI / 2, TAU * m / 24), q = p && P.pt(farWorld(p)); if (q && (!top || q[1] < top[1])) top = q; }
        if (top) place([{ s: "Heliopause (model)", font: mono(9), color: rgba(FAR.model), size: 9 }], top, 4, "ARLB", { gaps: [4, 16, 30] });
        place([{ s: "Termination shock (model)", font: mono(9), color: rgba(FAR.shock), size: 9 }], [sunQ[0], sunQ[1] - HS.MODEL.shock * ptPerAU], 4, "BARL");
      }
      // the measured crossings, named last: they give way to everything else
      for (const k of sc.craft) for (const ev of k.events) {
        place([{ s: `${ev.e.title} · ${new Date(ev.e.t).getUTCFullYear()} · ${ev.e.au.toFixed(1)} AU`, font: mono(8.5), color: "rgba(174,174,182,0.95)", size: 8.5 }], P.pt(ev.w), 6, "LRAB");
      }
      if (!HS.ready) text(ctx, farFailed ? "The trajectory tables could not be loaded." : "Loading the trajectories…", P.W / 2, (P.top || 0) + 30, mono(10), "rgba(255,255,255,0.6)");
      farCardUpdate(sc);
    }
    /** The rung's card: each craft's distances and light time, then what the marker and the model are, a fact a sentence. */
    function farCardUpdate(sc) {
      if (!farCard) return;
      const M = HS.MODEL, esc_ = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
      const rows = sc.craft.map(k => `<tr class="${k.silent ? "sil" : ""}"><th style="color:${rgba(k.color)}">${esc_(k.name)}</th><td>${k.sun.toFixed(2)} AU</td><td>${k.earth.toFixed(2)} AU</td><td>${k.silent ? "silent" : lightTime(k.light)}</td></tr>`).join("");
      const notes = [];
      if (show.lightDay) {
        notes.push(`One light-day is ${HS.LIGHT_DAY_AU.toFixed(2)} AU. Light takes 24 hours to cross it.`);
        notes.push("The dashed circle is a sphere of that radius around Earth.");
        for (const e of HS.EVENTS) if (e.kind === "lightDay" && shows(OUTER_MISSION[e.craft])) notes.push(`${HS.CRAFT.find(c => c.key === e.craft).name} ${e.t <= sc.ms ? "passed" : "passes"} one light-day from Earth on ${utcMin(e.t)}.`);
      }
      if (show.hpModel) {
        notes.push(`The heliopause drawn is a model: Parker's Rankine shape, ${M.nose.toFixed(1)} AU at the nose, set to pass through Voyager 1's crossing.`);
        notes.push(`Voyager 2 crossed ${(HS.heliopauseR(M.v2Crossing.angle * DEG) - M.v2Crossing.r).toFixed(0)} AU inside it. The real heliosphere is not symmetric.`);
        notes.push(`The termination shock drawn is a sphere of ${M.shock.toFixed(1)} AU, the mean of the two crossings.`);
        notes.push("The tail is left open. Nothing has measured it.");
      }
      notes.push("White squares mark where each Voyager crossed the two boundaries.");
      notes.push("The view is fixed to the ecliptic of J2000. The interstellar wind comes from the left.");
      const html = farMin ? `<p class="hf-h"><b>INTERSTELLAR</b><button class="hf-min" aria-label="Show the Interstellar card" title="Show the card">+</button></p>`
        : `<p class="hf-h"><b>INTERSTELLAR</b><span>${new Date(sc.ms).toISOString().slice(0, 16).replace("T", " ")} UTC</span><button class="hf-min" aria-label="Minimize the Interstellar card" title="Minimize">−</button></p>` +
          (rows ? `<table><thead><tr><th></th><td>from the Sun</td><td>from Earth</td><td>light time</td></tr></thead><tbody>${rows}</tbody></table>` : "") +
          notes.map(n => `<p>${esc_(n)}</p>`).join("") +
          `<p class="hf-f">Positions: JPL Horizons. Horizons extrapolates the Voyagers' paths from tracking data that ends in 1992. Both Voyagers are still in contact with Earth. Pioneer 10 and 11 no longer answer.</p>`;
      farCard.classList.toggle("min", farMin);
      if (farCard.dataset.html !== html) { farCard.innerHTML = html; farCard.dataset.html = html; }
    }

    // ── the Jupiter rung (Helios's JupiterRung): Jupiter at true size in JSO, +X to the Sun and to the left at rest, lengths
    //    in R_J. The Joy et al. 2002 magnetopause and bow shock at the Tao et al. 2005 wind (or a chosen pressure), the
    //    current sheet, the Io plasma torus, the Galilean moons with their flux tubes, Alfvén wings and footprints through
    //    JRM33 + Con2020, a moon's interaction in an inset, and Juno. The numbers are js/jupiter.js's. ──
    const JV = window.Jupiter || null;
    const JC = { bs: 0x6fb0e0, mp: 0x9fd6ff, mpWire: 0x8fd0ff, sheet: 0xD9A2FF, torus: 0xFF7A59, disc: 0x7FA8D8, juno: HELIO.Juno, earth: 0x5b9cff };
    let jupZoom = 1, jupFailed = false, jupMoon = "ganymede", jupFollows = true, jupPressure = null, jupHits = [], jupCache = null, jupGlobeKey = "";
    const jupTex = {}, jupGlobeCv = document.createElement("canvas"), jupMoonCv = document.createElement("canvas");
    const jupBox = JV && o.epochMs ? Object.assign(document.createElement("div"), { className: "hso-jupbox", hidden: true }) : null;
    let jupInsetCv = null;
    if (jupBox) {
      jupBox.innerHTML = `<div class="hso-jmoon"><p class="jm-h">${JV.MOONS.map(m => `<button data-moon="${m}">${JV.MOON[m].name}</button>`).join("")}<span></span>` +
        `<button class="jm-f"></button><button class="jb-min" data-min="inset" aria-label="Show or minimize the moon inset" title="Show">+</button></p><canvas width="340" height="241"></canvas><div class="jm-live"></div></div>` +
        `<div class="hso-jup"><p class="jc-h"><b>JUPITER · JSO</b><span class="jc-t"></span><button class="jb-min" data-min="card" aria-label="Show or minimize the Jupiter card" title="Minimize">−</button></p>` +
        `<div class="jc-a"></div><p class="jc-p"><select aria-label="Solar wind pressure at Jupiter" title="The solar wind's dynamic pressure sets the two boundaries."><option value="">Solar wind at Jupiter (Tao 2005 model)</option><option value="0.02">0.02 nPa, rarefied (10th percentile)</option><option value="0.071">0.071 nPa, median</option><option value="0.22">0.22 nPa, compressed (90th percentile)</option><option value="0.5">0.5 nPa, strongly compressed</option></select></p>` +
        `<div class="jc-b"></div><p class="jc-z"><button data-jzoom="1" title="Frame the Galilean moons (±30 R♃)">Moons</button><button data-jzoom="0.16" title="Frame the magnetopause and the bow shock">Magnetosphere</button></p>` +
        `<p class="jc-n">The blue outline is the magnetopause. The dashed outline outside it is the bow shock. The purple rings are the current sheet. The red glow is the Io plasma torus. ` +
        `Each moon's bright line is its Alfvén wing, along the magnetic field to Jupiter. A dot on Jupiter is where a wing lands. The cloud map is from December 2000, and the Great Red Spot has moved since.</p>` +
        `<p class="jc-f">Globe: Cassini ISS (NASA/JPL/SSI). Field: JRM33 with Con2020. Positions: JPL Horizons. Solar wind: Tao et al. 2005, from CDPP/AMDA.</p></div>`;
      root.appendChild(jupBox);
      jupInsetCv = jupBox.querySelector("canvas");
      // The inset and the card together are about 760 px tall. Where the view is shorter than both need, one is open at
      // a time: the card first, the inset when a moon is picked.
      const insetEl = jupBox.querySelector(".hso-jmoon"), cardEl = jupBox.querySelector(".hso-jup"), tight = () => root.clientHeight < 1000;
      const openOnly = (el) => { el.classList.remove("min"); if (tight()) (el === insetEl ? cardEl : insetEl).classList.add("min"); };
      jupBox.marks = () => { for (const m of jupBox.querySelectorAll(".jb-min")) { const shut = m.parentElement.parentElement.classList.contains("min"); m.textContent = shut ? "+" : "−"; m.title = shut ? "Show" : "Minimize"; } };
      jupBox.pick = (key) => { jupMoon = key; openOnly(insetEl); jupBox.marks(); };
      insetEl.classList.add("min");
      jupBox.addEventListener("pointerdown", (e) => e.stopPropagation());
      jupBox.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.moon) { jupMoon = b.dataset.moon; openOnly(insetEl); }
        else if (b.classList.contains("jm-f")) jupFollows = !jupFollows;
        else if (b.dataset.min) { const el = b.dataset.min === "inset" ? insetEl : cardEl; if (el.classList.contains("min")) openOnly(el); else el.classList.add("min"); }
        else if (b.dataset.jzoom) { jupZoom = +b.dataset.jzoom; delete zoomFocus.jupiter; zoomSync(); }
        jupBox.marks();
        request();
      });
      jupBox.querySelector("select").addEventListener("change", (e) => { jupPressure = e.target.value ? +e.target.value : null; request(); });
    }
    function jupLoad() {
      if (!JV || JV.ready || jupFailed) return;
      JV.load(o.jupiter || "assets/data/jupiter.json").then(() => request(), () => { jupFailed = true; request(); });
    }
    function texOf(key, src) {                              // an equirectangular map's pixels, fetched when first wanted
      if (key in jupTex) return jupTex[key];
      jupTex[key] = null;
      mapOf(src, { wait: 15000 }).then((T) => { jupTex[key] = T; jupGlobeKey = marsGlobeKey = mercuryGlobeKey = ""; request(); }, noMap);
      return null;
    }
    /** The stars are kept in GSE at the page's moment; this rung's axes are JSO. The camera's axes go to the ecliptic of
     *  J2000 through JSO's own axes, then about the pole by the Sun's longitude seen from the Earth. */
    function jupSkyBasis(b) {
      if (!JV || !o.epochMs) return b;
      const F = JV.jso(o.epochMs(time)), e = JV.planet("earth", o.epochMs(S.epoch)), th = Math.atan2(-e[1], -e[0]), c = Math.cos(th), s = Math.sin(th);
      const back = (v) => { const q = JV.vectorOf(F, v); return [q[0] * c + q[1] * s, -q[0] * s + q[1] * c, q[2]]; };
      return { right: back(b.right), down: back(b.down), toward: back(b.toward) };
    }
    /** A textured spheroid seen along B (the camera's axes in the body's own frame), lit from `sun` (PlanetGlobeCPU, term
     *  for term): the unit disc is the equatorial radius, `pr` the polar over the equatorial radius. */
    function spheroidImage(cvs, size, B, sun, T, pr, night, off, width) {
      cvs.width = cvs.height = size;
      const gc = cvs.getContext("2d"), img = gc.createImageData(size, size), d = img.data, half = size / 2, ipr = 1 / pr;
      const R = B.right, D = B.down, Tw = B.toward, tz = Tw[2] * ipr, A = Tw[0] * Tw[0] + Tw[1] * Tw[1] + tz * tz;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const dx = (x + 0.5 - half) / half, dy = (y + 0.5 - half) / half;
        const qx = R[0] * dx + D[0] * dy, qy = R[1] * dx + D[1] * dy, qz = R[2] * dx + D[2] * dy, qs = qz * ipr;
        const Bq = Tw[0] * qx + Tw[1] * qy + tz * qs, disc = Bq * Bq - A * (qx * qx + qy * qy + qs * qs - 1), g = disc / A;
        const cover = clamp((1 - Math.sqrt(Math.max(0, 1 - g))) * half + 0.5, 0, 1);
        if (!(cover > 0)) continue;
        const tt = (-Bq + Math.sqrt(Math.max(0, disc))) / A, px = qx + Tw[0] * tt, py = qy + Tw[1] * tt, pz = qz + Tw[2] * tt;
        const nz0 = pz / (pr * pr), nl = Math.hypot(px, py, nz0), pl = Math.hypot(px, py, pz);
        const lat = Math.asin(clamp(pz / pl, -1, 1)), lon = Math.atan2(py, px);
        const sx = Math.min(T.w - 1, Math.max(0, Math.floor((lon / TAU + 0.5) * T.w))), sy = Math.min(T.h - 1, Math.max(0, Math.floor((0.5 - lat / Math.PI) * T.h)));
        const k = 4 * (sy * T.w + sx), f = night + (1 - night) * clamp(((px * sun[0] + py * sun[1] + nz0 * sun[2]) / nl + off) / width, 0, 1), o2 = 4 * (y * size + x);
        d[o2] = T.d[k] * f; d[o2 + 1] = T.d[k + 1] * f; d[o2 + 2] = T.d[k + 2] * f; d[o2 + 3] = cover * 255;
      }
      gc.putImageData(img, 0, 0);
      return cvs;
    }
    function jupSceneAt(ms) {
      const key = [Math.round(ms / 1000), show.jSheet, show.jTorus, show.jTubes, jupPressure, JV.ready, JV.wind.state].join("|");
      if (!jupCache || jupCache.key !== key) jupCache = { key, sc: JV.scene(ms, { layers: { sheet: show.jSheet, torus: show.jTorus, tubes: show.jTubes }, pressure: jupPressure }) };
      return jupCache.sc;
    }
    const jupFade = (x) => clamp(1 - (x + 60) / -230, 0, 1);   // the boundaries fade from x = −60 to −290 R_J
    /** The scene without Juno when the Missions list has it off: no track, marker, feet, card line or pass by a moon. */
    function jupShown(sc) {
      if (sc && sc.juno) saw("juno");
      if (shows("juno") || !sc) return sc;
      return Object.assign({}, sc, { juno: null, moons: sc.moons.map(m => (m.visitor ? Object.assign({}, m, { visitor: null }) : m)) });
    }
    function drawJupiter(ctx, dpr) {
      jupHits = [];
      const ms = epochMs(time);
      if (!JV || !isFinite(ms)) return;
      if (!through.passing) { jupLoad(); JV.loadWind(epochMs(S.epoch), request); }
      const sc = jupShown(jupSceneAt(ms)), b = P.basis, c0 = P.earth, s = P.scale, pole = sc.pole, ratio = JV.RP / JV.RJ, kk = 1 - 1 / (ratio * ratio), b2j = sc.bodyToJso;
      const mono = (px, wt = "") => `${wt ? wt + " " : ""}${px}px ${MONO}`;
      const onGlobe = (q) => {                               // inside Jupiter's oblate outline on screen
        const sx = (q[0] - c0[0]) / s, sy = (q[1] - c0[1]) / s, w = [0, 1, 2].map(i => b.right[i] * sx + b.down[i] * sy);
        const dp = dot(b.toward, pole), wp = dot(w, pole), A = 1 - kk * dp * dp, B = dot(w, b.toward) - kk * wp * dp, C = dot(w, w) - kk * wp * wp - 1;
        return B * B - A * C >= 0;
      };
      const hidden = (p) => P.depth(p) < 0 && onGlobe(P.pt(p));
      const facing = (p) => { const k = (1 / (ratio * ratio) - 1) * dot(p, pole); return dot([p[0] + pole[0] * k, p[1] + pole[1] * k, p[2] + pole[2] * k], b.toward) > 0.02; };
      const trail = (pts, skip, close) => {
        ctx.beginPath();
        let pen = false;
        for (const p of pts) { if (skip && skip(p)) { pen = false; continue; } const q = P.pt(p); if (pen) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); pen = true; } }
        if (close) ctx.closePath();
      };
      const visible = (pts) => trail(pts, hidden), front = (pts) => trail(pts, (p) => !facing(p));
      const fade = (color, a) => {                           // a color that fades down the tail, as the boundaries do
        const p0 = P.pt([-60, 0, 0]), p1 = P.pt([-290, 0, 0]);
        if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 1) return rgba(color, a);
        const g = ctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
        g.addColorStop(0, rgba(color, a)); g.addColorStop(1, rgba(color, 0));
        return g;
      };
      const toJ = (pts) => pts.map(p => JV.apply(b2j, p));

      // the Sun and the Earth in the sky
      const sunQ = P.sky([1, 0, 0]);
      if (sunQ) {
        const r = Math.max(2, P.focal * Math.tan(0.004652 / Math.max(0.1, sc.sunDistance))), m = r * 8;
        if (sunQ[0] > -m && sunQ[0] < P.W + m && sunQ[1] > -m && sunQ[1] < P.H + m && !onGlobe(sunQ)) {
          drawSkySun(ctx, { q: sunQ, r });
          text(ctx, "☀ Sun", sunQ[0], sunQ[1] + Math.max(12, 3 * r) + 6, mono(10, 600), "#FFE08A");
        }
      }
      const eq = P.sky(sc.earthDir);
      if (eq && eq[0] > -40 && eq[0] < P.W + 40 && eq[1] > -40 && eq[1] < P.H + 40 && !onGlobe(eq)) {
        circle(ctx, eq[0], eq[1], 7, rgba(JC.earth, 0.14)); circle(ctx, eq[0], eq[1], 2.4, rgba(JC.earth));
        text(ctx, "⊕ Earth", eq[0] + 10, eq[1] - 5, mono(10, 600), rgba(JC.earth), "left");
        text(ctx, `${sc.earthDistance.toFixed(2)} AU · ${(sc.earthDistance * JV.AU_KM / JV.C_KM_S / 60).toFixed(1)} light-min`, eq[0] + 10, eq[1] + 7, mono(9), rgba(JC.earth, 0.6), "left");
      }
      // the magnetosheath and the magnetosphere, filled in JSO's equator
      if (show.jBounds) {
        ctx.beginPath();
        for (const loop of [sc.bs.loop, sc.mp.loop]) { loop.forEach((p, i) => { const q = P.pt(p); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); }
        ctx.fillStyle = fade(0x2a4a6e, 0.18); ctx.fill("evenodd");
        trail(sc.mp.loop, null, true); ctx.fillStyle = fade(0x14365f, 0.16); ctx.fill();
      }
      // Jupiter: the Cassini map on the 1-bar spheroid, turned by System III
      {
        const T = texOf("jupiter", "assets/img/jupiter-equirect.jpg"), r = s;
        if (T && r > 1.2) {
          const Mt = JV.transpose(b2j), B = { right: JV.apply(Mt, b.right), down: JV.apply(Mt, b.down), toward: JV.apply(Mt, b.toward) }, sun = JV.apply(Mt, [1, 0, 0]);
          const size = clamp(Math.ceil(2 * r * dpr), 4, 640), key = [size, B.right, B.down, sun].flat().map(v => (+v).toFixed(4)).join();
          if (key !== jupGlobeKey) { spheroidImage(jupGlobeCv, size, B, sun, T, ratio, 0.07, 0.05, 0.18); jupGlobeKey = key; }
          ctx.drawImage(jupGlobeCv, c0[0] - r, c0[1] - r, 2 * r, 2 * r);
        } else circle(ctx, c0[0], c0[1], Math.max(r, 1.5), rgba(PLANET.Jupiter[0]));
      }
      const st = show.jLines || show.jOvals ? JV.statics(10) : null;
      if ((show.jLines || show.jOvals) && !st) request();   // the fixed lines are still being traced
      if (show.jLines && st) for (const l of st.discLines) { visible(toJ(l)); stroke(ctx, rgba(JC.disc, 0.22), 0.7); }
      if (show.jSheet) {
        for (const r of sc.sheetRings) { visible(r); stroke(ctx, rgba(JC.sheet, 0.36), 0.8, [3, 3]); }
        for (const sp of sc.sheetSpokes) { visible(sp); stroke(ctx, rgba(JC.sheet, 0.18), 0.6); }
      }
      if (show.jTorus) {
        // each blob's 1/e ellipsoid projected: an ellipse L·(cos t, sin t) with L Lᵀ the sum over its three semi-axes; soft
        // edges in place of the app's blur
        const grads = new Map();
        for (const t of sc.torus) {
          if (hidden(t.c)) continue;
          const u = [dot(t.a, b.right), dot(t.a, b.down)], v = [dot(t.b, b.right), dot(t.b, b.down)], w = [dot(t.n, b.right), dot(t.n, b.down)];
          const m11 = u[0] * u[0] + v[0] * v[0] + w[0] * w[0], m12 = u[0] * u[1] + v[0] * v[1] + w[0] * w[1], m22 = u[1] * u[1] + v[1] * v[1] + w[1] * w[1];
          const l11 = Math.sqrt(Math.max(1e-6, m11)), l21 = m12 / l11, l22 = Math.sqrt(Math.max(1e-12, m22 - l21 * l21)), q = P.pt(t.c);
          let g = grads.get(t.alpha);
          if (!g) { g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.25); g.addColorStop(0, rgba(JC.torus, t.alpha * 1.25)); g.addColorStop(0.6, rgba(JC.torus, t.alpha * 0.8)); g.addColorStop(1, rgba(JC.torus, 0)); grads.set(t.alpha, g); }
          ctx.save(); ctx.transform(l11 * s, l21 * s, 0, l22 * s, q[0], q[1]);
          ctx.beginPath(); ctx.arc(0, 0, 1.25, 0, TAU); ctx.fillStyle = g; ctx.fill(); ctx.restore();
        }
      }
      if (show.jOvals && st) for (const m of JV.MOONS) for (const leg of [st.ovals[m].north, st.ovals[m].south]) if (leg.length > 3) { front(toJ(leg)); stroke(ctx, rgba(JV.MOON[m].color, 0.55), 0.9, [2, 2]); }
      if (show.jBounds) {
        visible(sc.bs.loop); stroke(ctx, fade(JC.bs, 0.5), 1, [5, 4]);
        for (const [w, a] of [[6, 0.10], [3, 0.22], [1.2, 0.85]]) { visible(sc.mp.loop); stroke(ctx, fade(JC.mp, a), w); }
        const vis = Math.abs(Math.sin(P.tilt));
        if (vis > 0.02) for (const [W_, col, a, dash] of [[sc.bs, JC.bs, 0.24 * vis, [4, 4]], [sc.mp, JC.mpWire, 0.30 * vis, null]]) {
          for (const m of W_.meridians) { visible(m); stroke(ctx, fade(col, a), 0.7, dash); }
          for (const r of W_.rings) { const f = jupFade(r.x); if (f > 0.02) { visible(r.pts); stroke(ctx, rgba(col, a * 0.7 * f), 0.7, dash); } }
        }
      }
      // the moons: orbit, flux tube, wings and footprints
      for (const m of sc.moons) {
        const col = m.info.color;
        if (m.orbit.length > 2) { visible(m.orbit); stroke(ctx, rgba(col, 0.32), 0.8); }
        if (!show.jTubes) continue;
        // a wing and its footprint need a flow slower than the Alfvén speed: they fade out as M_A nears 1 (Callisto near the
        // plasma sheet's center) and back in beyond it; the field line itself is there at any M_A, dimmed while it carries no wing
        const on = clamp((1 - m.machA) / 0.15, 0, 1);
        if (m.tube.length > 2) { const bare = !m.wingN.length && !m.wingS.length; visible(m.tube); stroke(ctx, rgba(col, bare ? 0.3 + 0.45 * on : 0.35), bare ? 1.0 : 0.7, bare ? [4, 3] : [2, 3]); }
        if (!(on > 0)) continue;
        for (const w of [m.wingN, m.wingS]) if (w.length > 2) { visible(w); stroke(ctx, rgba(col, 0.18 * on), 3.5); visible(w); stroke(ctx, rgba(col, 0.85 * on), 1.1); }
        for (const [f, hemi] of [[m.footN, "northern"], [m.footS, "southern"]]) if (f && facing(f)) {
          const q = P.pt(f), lw = JV.latWest(JV.apply(JV.transpose(b2j), f));
          circle(ctx, q[0], q[1], 4, rgba(col, 0.25 * on)); circle(ctx, q[0], q[1], 2, rgba(col, on));
          jupHits.push({ q, r: 6, soft: true, ring: { kind: "jup", name: m.info.name, title: `${m.info.name}'s ${hemi} footprint · latitude ${lw.lat.toFixed(1)}°, λIII ${lw.west.toFixed(1)}° W` } });
        }
      }
      if (sc.juno) {
        const k = sc.juno;
        if (k.orbit.length > 2) { visible(k.orbit); stroke(ctx, rgba(JC.juno, 0.35), 0.9); }
        if (k.track.length > 2) { visible(k.track); stroke(ctx, rgba(JC.juno, 0.8), 1.3); }
        for (const f of [k.footN, k.footS]) if (f && facing(f)) {
          const q = P.pt(f);
          ctx.beginPath(); ctx.moveTo(q[0] - 3, q[1] - 3); ctx.lineTo(q[0] + 3, q[1] + 3); ctx.moveTo(q[0] - 3, q[1] + 3); ctx.lineTo(q[0] + 3, q[1] - 3); stroke(ctx, rgba(JC.juno), 1.2);
        }
      }
      // names: the two rings' first, then the moons' and Juno's, then the boundaries'
      const taken = overScene().slice(), inset = 28, over = (x) => taken.some(t => x[0] < t[2] && x[2] > t[0] && x[1] < t[3] && x[3] > t[1]);
      if (jupBox && !jupBox.hidden) { const cr = cv.getBoundingClientRect(); for (const el of jupBox.children) { const r = el.getBoundingClientRect(); if (r.width) taken.push([r.left - cr.left, r.top - cr.top, r.right - cr.left, r.bottom - cr.top]); } }
      const turned = (str, x, y, ang, color, dy = 0) => { ctx.save(); ctx.translate(x, y); ctx.rotate(ang); text(ctx, str, 0, dy, mono(9), color); ctx.restore(); };
      const boxOf = (p, ang, halfW) => { const w = 2 * halfW, h = 16, bw = Math.abs(Math.cos(ang)) * w + Math.abs(Math.sin(ang)) * h, bh = Math.abs(Math.sin(ang)) * w + Math.abs(Math.cos(ang)) * h; return [p[0] - bw / 2, p[1] - bh / 2, p[0] + bw / 2, p[1] + bh / 2]; };
      const inFrame = (x) => x[0] > inset && x[2] < P.W - inset && x[1] > inset + 40 + (P.top || 0) && x[3] < P.H - inset;
      /** A near-equatorial ring's name, held in one place on screen as the view turns (labelOnRing): at the ring's lower
       *  right (`below`) or upper left, along the projected ellipse's long axis. */
      const labelOnRing = (pts, str, color, below) => {
        if (pts.length <= 8) return;
        const qs = pts.map(p => P.pt(p)), n = qs.length, c = [qs.reduce((a, q) => a + q[0], 0) / n, qs.reduce((a, q) => a + q[1], 0) / n];
        let sxx = 0, syy = 0, sxy = 0;
        for (const q of qs) { const dx = q[0] - c[0], dy = q[1] - c[1]; sxx += dx * dx / n; syy += dy * dy / n; sxy += dx * dy / n; }
        const mid = (sxx + syy) / 2, rad = Math.sqrt((sxx - syy) ** 2 / 4 + sxy * sxy), major = Math.sqrt(mid + rad), minor = Math.sqrt(Math.max(0, mid - rad));
        if (!(major * 1.414 > 14)) return;
        const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy) * clamp((1 - minor / Math.max(major, 1e-6) - 0.08) / 0.25, 0, 1);
        const u = [Math.cos(ang), Math.sin(ang)], v = [-Math.sin(ang), Math.cos(ang)], side = below ? 1 : -1, dir = [side * (0.55 * u[0] + 0.85 * v[0]), side * (0.55 * u[1] + 0.85 * v[1])];
        const halfW = str.length * 2.9 + 6, center = (q) => [q[0] + side * (halfW - 3) * u[0] + side * 8 * v[0], q[1] + side * (halfW - 3) * u[1] + side * 8 * v[1]];
        const order = qs.map((_, i) => i).sort((i, j) => ((qs[j][0] - c[0]) * dir[0] + (qs[j][1] - c[1]) * dir[1]) - ((qs[i][0] - c[0]) * dir[0] + (qs[i][1] - c[1]) * dir[1]));
        const k = order.find(i => { const x = boxOf(center(qs[i]), ang, halfW); return inFrame(x) && !hidden(pts[i]) && !onGlobe(qs[i]) && !over(x); });
        if (k === undefined) return;
        const p = center(qs[k]);
        turned(str, p[0], p[1], ang, color); taken.push(boxOf(p, ang, halfW));
      };
      /** Text along a projected outline, at a fraction of its length or the nearest free place (labelAlong). */
      const labelAlong = (pts, str, color, frac) => {
        const n = pts.length;
        if (n <= 8) return;
        const halfW = str.length * 2.9 + 6, want = clamp(Math.floor(frac * (n - 1)), 0, n - 1);
        const angle = (k) => { const a = P.pt(pts[k]), e = P.pt(pts[Math.min(n - 1, k + 3)]); let g = Math.atan2(e[1] - a[1], e[0] - a[0]); if (g > Math.PI / 2) g -= Math.PI; if (g < -Math.PI / 2) g += Math.PI; return g; };
        const ok = (k) => { const q = P.pt(pts[k]); return q[0] > inset && q[0] < P.W - inset && q[1] > inset + 40 + (P.top || 0) && q[1] < P.H - inset && !hidden(pts[k]) && !onGlobe(q) && !over(boxOf(q, angle(k), halfW)); };
        let i = ok(want) ? want : -1;
        for (let d = 1; i < 0 && d < n; d++) { if (want + d < n && ok(want + d)) i = want + d; else if (want - d >= 0 && ok(want - d)) i = want - d; }
        if (i < 0) return;
        const q = P.pt(pts[i]), g = angle(i);
        turned(str, q[0], q[1], g, color, -5); taken.push(boxOf(q, g, halfW));
      };
      if (show.jSheet) { const ring = sc.sheetRings.find(r => r.length > 30); if (ring) labelOnRing(ring, "current sheet", rgba(JC.sheet, 0.75), false); }
      if (show.jTorus && sc.torusLabel.length > 8) labelOnRing(sc.torusLabel, "Io plasma torus", rgba(JC.torus, 0.85), true);
      const marks = sc.moons.map(m => ({ q: P.pt(m.pos), name: m.info.name, color: m.info.color, behind: hidden(m.pos), r: Math.max(2.6, m.info.radius / JV.RJ * s),
        ring: { kind: "jup", name: m.info.name, title: `${m.info.name} · ${len3(m.pos).toFixed(2)} R♃ · λIII ${m.west.toFixed(0)}° W · show its plasma interaction in the inset`,
                act: () => { jupBox.pick(m.key); request(); } } }));
      if (sc.juno) marks.push({ q: P.pt(sc.juno.pos), name: "Juno", color: JC.juno, behind: hidden(sc.juno.pos), r: 2.3,
        ring: { kind: "jup", name: "Juno", title: `Juno · ${sc.juno.r.toFixed(2)} R♃ · λIII ${sc.juno.west.toFixed(0)}° W${sc.juno.mShell ? ` · M-shell ${sc.juno.mShell.toFixed(1)}` : ""}`,
                act: () => say("In Helios, this opens Juno's magnetometer, JADE and Waves data.") } });
      for (const m of marks) {
        if (m.behind) { ctx.beginPath(); ctx.arc(m.q[0], m.q[1], 5, 0, TAU); stroke(ctx, rgba(m.color, 0.55), 1, [2, 2]); }
        else {
          circle(ctx, m.q[0], m.q[1], m.r + 1.2, rgba(DS.screenAlt)); circle(ctx, m.q[0], m.q[1], m.r, rgba(m.color));
          ctx.beginPath(); ctx.arc(m.q[0], m.q[1], Math.max(7.5, m.r + 3), 0, TAU); stroke(ctx, rgba(m.color, hover && hover.ring === m.ring ? 1 : 0.85), hover && hover.ring === m.ring ? 2 : 1.3);
          jupHits.push({ q: m.q, r: 14, ring: m.ring });
        }
        taken.push([m.q[0] - m.r - 6, m.q[1] - m.r - 6, m.q[0] + m.r + 6, m.q[1] + m.r + 6]);
      }
      for (const m of marks) {
        const str = m.behind ? `${m.name} (behind Jupiter)` : m.name, font = m.behind ? mono(9, 600) : mono(10, 700);
        ctx.font = font;
        const w = ctx.measureText(str).width + 4, h = 13, d = Math.max(7.5, m.r + 3) + 5;
        const spots = [[d, 0, 1], [d - 1, 11, 1], [d - 1, -11, 1], [-d, 0, 0], [-d + 1, 11, 0], [-d + 1, -11, 0]];
        const boxAt = (sp) => [sp[2] ? m.q[0] + sp[0] : m.q[0] + sp[0] - w, m.q[1] + sp[1] - h / 2, sp[2] ? m.q[0] + sp[0] + w : m.q[0] + sp[0], m.q[1] + sp[1] + h / 2];
        const sp = spots.find(x => !over(boxAt(x)));
        if (!sp) continue;                                  // no free place (zoomed far out, the moons on top of each other): hovering still names it
        text(ctx, str, m.q[0] + sp[0], m.q[1] + sp[1], font, rgba(m.color, m.behind ? 0.7 : 1), sp[2] ? "left" : "right", true);
        taken.push(boxAt(sp));
      }
      if (show.jBounds) {
        if (!sc.mp.mid) sc.mp.mid = sc.mp.loop.map(m => { let best = null, bd = Infinity; for (const q of sc.bs.loop) { const d = (q[0] - m[0]) ** 2 + (q[1] - m[1]) ** 2 + (q[2] - m[2]) ** 2; if (d < bd) { bd = d; best = q; } } return best ? [(m[0] + best[0]) / 2, (m[1] + best[1]) / 2, (m[2] + best[2]) / 2] : m; });
        labelAlong(sc.mp.loop, "MAGNETOPAUSE", rgba(JC.mpWire, 0.9), 0.30);
        labelAlong(sc.bs.loop, "BOW SHOCK", rgba(0x34d27b, 0.85), 0.265);
        labelAlong(sc.mp.mid, "magnetosheath", rgba(0x5b8cff, 0.6), 0.74);
      }
      if (!JV.ready) text(ctx, jupFailed ? "The moons' and Juno's tables could not be loaded." : "Loading the moons and Juno…", P.W / 2, (P.top || 0) + 30, mono(10), "rgba(255,255,255,0.6)");
      jupCardUpdate(sc);
      jupInsetUpdate(sc, dpr);
    }
    /** The spin axis on the axes gizmo, dashed: 3.1° off +Z, what the globe and the torus turn about. */
    function drawJupPole(ctx) {
      if (!jupCache) return;
      const p = jupCache.sc.pole, ox = 46, oy = P.H - 34, L = 16 * 0.8;
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + dot(p, P.basis.right) * L, oy + dot(p, P.basis.down) * L); stroke(ctx, "rgba(255,255,255,0.35)", 0.8, [2, 2]);
    }
    const hms = (ms) => new Date(ms).toISOString().slice(11, 19);
    function jupCardUpdate(sc) {
      if (!jupBox) return;
      const set = (sel, html) => { const el = jupBox.querySelector(sel); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } };
      const lightMin = sc.earthDistance * JV.AU_KM / JV.C_KM_S / 60, cov = JV.coverage();
      set(".jc-t", `${new Date(sc.ms).toISOString().slice(0, 16).replace("T", " ")} UTC`);
      set(".jc-a", `<p>${sc.sunDistance.toFixed(2)} AU from the Sun. Earth is ${sc.earthDistance.toFixed(2)} AU away, ${lightMin.toFixed(0)} light-minutes.</p>` +
        `<p title="System III (1965) west longitudes. CML is the central meridian Earth sees now: Jupiter as it was one light time ago.">Sun ${Math.abs(sc.solarLatitude).toFixed(1)}° ${sc.solarLatitude >= 0 ? "N" : "S"} · subsolar λ<sub>III</sub> ${sc.subsolarWest.toFixed(0)}° · CML ${sc.cmlWest.toFixed(0)}°</p>`);
      let juno;
      if (sc.juno) juno = `<p style="color:${rgba(JC.juno)}" title="Juno's distance from Jupiter's center, its System III west longitude, and the farthest point of its JRM33 + Con2020 field line. The × marks on Jupiter are that line's feet.">Juno ${sc.juno.r.toFixed(2)} R<sub>J</sub> · λ<sub>III</sub> ${sc.juno.west.toFixed(0)}°${sc.juno.mShell ? ` · M ${sc.juno.mShell.toFixed(1)}` : ""}</p>`;
      else if (!cov) juno = "";
      else if (sc.ms < cov.juno[0]) juno = `<p class="jc-d">Juno reached Jupiter on 2016-07-05.</p>`;
      else if (sc.ms > cov.juno[1]) juno = `<p class="jc-d">JPL Horizons has no Juno trajectory after ${new Date(cov.juno[1]).toISOString().slice(0, 10)}.</p>`;
      else juno = "";
      const predicted = sc.juno && sc.ms > Date.UTC(2026, 8, 26) ? `<p class="jc-d">Juno's path after 2026-09-26 is JPL's prediction.</p>` : "";
      set(".jc-b", `<p title="The Tao et al. 2005 model carries the solar wind measured near Earth out to Jupiter. It is good to a day or two when Earth and Jupiter are on the same side of the Sun, and worse as they separate.">P<sub>dyn</sub> ${sc.pressure.toFixed(3)} nPa · ${String(sc.pressureNote).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>` +
        `<p title="Joy et al. 2002's surfaces at this pressure. The fit holds from 0.02 to 0.6 nPa. They are drawn 300 R♃ down the tail.">Magnetopause ${sc.standoff.mp.toFixed(0)} R<sub>J</sub> and bow shock ${sc.standoff.bs.toFixed(0)} R<sub>J</sub> at the nose (Joy et al. 2002)</p>` + juno + predicted);
    }
    /** A moon's plasma interaction in 3-D (JupiterMoonInset): the moon under its USGS map with its sub-Jovian side toward
     *  Jupiter, its Alfvén wings along u ± v_A·B̂, Ganymede's magnetopause and field lines, and Juno's pass. */
    function jupInsetUpdate(sc, dpr) {
      if (!jupBox) return;
      const box = jupBox.querySelector(".hso-jmoon"), now = sc.moons.find(m => m.key === jupMoon);
      for (const bt of box.querySelectorAll("[data-moon]")) { const on = bt.dataset.moon === jupMoon; bt.classList.toggle("on", on); bt.style.color = on ? rgba(JV.MOON[bt.dataset.moon].color) : ""; }
      const fb = box.querySelector(".jm-f"), ftxt = jupFollows ? "↻ follows the view" : "flow–B plane";
      if (fb.textContent !== ftxt) { fb.textContent = ftxt; fb.title = jupFollows ? "The sketch turns with the main view. Click to hold the plane of the flow and the field." : "The sketch holds the plane of the flow (right) and the field (up). Click to turn it with the main view."; }
      const live = box.querySelector(".jm-live");
      if (!now || box.classList.contains("min")) { if (!now && live.dataset.html !== "") { live.innerHTML = ""; live.dataset.html = ""; } return; }
      const gan = now.key === "ganymede", env = now.info, east = 360 - now.west, bF = gan ? JV.Ganymede.ambient(east) : now.bMoon, bm = len3(bF), bHat = bF.map(v => v / bm);
      const wg = JV.wings([1, 0, 0], bF, env), perp = [0, -bF[1], -bF[2]], pl = len3(perp), up = pl > 1e-9 ? perp.map(v => v / pl) : [0, 0, 1];
      const ax = JV.moonAxes(now.pos, sc.pole), inMoon = (v) => [dot(v, ax.x), dot(v, ax.y), dot(v, ax.z)];
      const B = jupFollows ? { right: inMoon(P.basis.right), down: inMoon(P.basis.down), toward: inMoon(P.basis.toward) }
        : { right: [1, 0, 0], down: up.map(v => -v), toward: [0, -up[2], up[1]] };   // toward = down × right, as the main view's axes are
      const W = 340, H = 241, cx = gan ? 0.8 : 0.6, sI = Math.min(W * 0.92 / (2 * (gan ? 6 : 4)), H * 0.92 / (2 * (gan ? 4.3 : 2.85)));
      const cvI = jupInsetCv;
      if (cvI.width !== Math.round(W * dpr)) { cvI.width = Math.round(W * dpr); cvI.height = Math.round(H * dpr); }
      const g = cvI.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      const pt = (p) => [W / 2 + ((p[0] - cx) * B.right[0] + p[1] * B.right[1] + p[2] * B.right[2]) * sI, H / 2 + ((p[0] - cx) * B.down[0] + p[1] * B.down[1] + p[2] * B.down[2]) * sI];
      const depth = (p) => dot(p, B.toward), o0 = pt([0, 0, 0]);
      const hid = (p) => { if (!(depth(p) < 0)) return false; const q = pt(p); return Math.hypot(q[0] - o0[0], q[1] - o0[1]) < sI; };
      const run = (pts, skipHidden = true) => { g.beginPath(); let pen = false; for (const p of pts) { if (skipHidden && hid(p)) { pen = false; continue; } const q = pt(p); if (pen) g.lineTo(q[0], q[1]); else { g.moveTo(q[0], q[1]); pen = true; } } };
      const col = env.color;
      // Alfvén wings stand only in a flow slower than the Alfvén speed. They fade out as M_A nears 1 and are not drawn above it
      // (Callisto near the center of the plasma sheet; Rabia et al. 2025).
      const wingOn = clamp((1 - wg.machA) / 0.15, 0, 1);
      /** One wing as a volume: every Alfvén characteristic that passes through the moon, so a round cylinder one moon
       *  radius across about the wing's own axis (Neubauer 1980; Volwerk et al. 2007, Fig. 2). Strips between its
       *  generators, brighter toward the limb as a clear tube is, fading with distance; then its two outline edges and
       *  three hoops, solid on the near side and dashed on the far side. Drawn over the moon, less what the moon hides. */
      const drawWing = (w, alpha) => {
        const seed = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], sw = dot(seed, w), e1r = seed.map((v, i) => v - w[i] * sw), el = len3(e1r), e1 = e1r.map(v => v / el);
        const e2 = [w[1] * e1[2] - w[2] * e1[1], w[2] * e1[0] - w[0] * e1[2], w[0] * e1[1] - w[1] * e1[0]];
        const nT = 60, sMax = 8, rho = (t) => [0, 1, 2].map(i => e1[i] * Math.cos(t) + e2[i] * Math.sin(t)), at = (t, d) => { const r = rho(t); return [0, 1, 2].map(i => r[i] + w[i] * d); };
        // where each generator comes out from behind the moon
        const from = (t) => { let d = 0; while (d < sMax && hid(at(t, d))) d += 0.1; return d; };
        const a0 = pt([0, 0, 0]), a1 = pt(w.map(v => v * sMax)), along = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
        const shade = (a) => {
          if (along < 2) return rgba(col, a * 0.5);
          const gr = g.createLinearGradient(a0[0], a0[1], a1[0], a1[1]);
          gr.addColorStop(0, rgba(col, a)); gr.addColorStop(0.75, rgba(col, a * 0.25)); gr.addColorStop(1, rgba(col, 0));
          return gr;
        };
        const strips = [];
        for (let k = 0; k < nT; k++) { const t0 = TAU * k / nT, t1 = TAU * (k + 1.06) / nT, f = dot(rho((t0 + t1) / 2), B.toward); strips.push({ t0, t1, f }); }
        strips.sort((p, q) => p.f - q.f);                     // the far side first
        for (const st of strips) {
          const d0 = from(st.t0), d1 = from(st.t1);
          if (d0 >= sMax || d1 >= sMax) continue;
          const q = [at(st.t0, d0), at(st.t0, sMax), at(st.t1, sMax), at(st.t1, d1)].map(pt);
          g.beginPath(); g.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) g.lineTo(q[i][0], q[i][1]); g.closePath();
          g.fillStyle = shade(alpha * (st.f < 0 ? 0.6 : 1) * (0.05 + 0.26 * Math.pow(1 - Math.abs(st.f), 1.6))); g.fill();
        }
        const ts = Math.atan2(-dot(e1, B.toward), dot(e2, B.toward));   // the outline: where the tube's side turns edge-on
        for (const t of [ts, ts + Math.PI]) { const d = from(t); if (d < sMax) { run([at(t, d), at(t, sMax)], false); line(shade(alpha * 0.9), 1.1); } }
        for (const d of [1.6, 3.2, 4.8]) for (const near of [false, true]) {
          g.beginPath();
          let pen = false;
          for (let k = 0; k <= 72; k++) {
            const t = TAU * k / 72, p3 = at(t, d);
            if ((dot(rho(t), B.toward) >= 0) !== near || hid(p3)) { pen = false; continue; }
            const q = pt(p3); if (pen) g.lineTo(q[0], q[1]); else { g.moveTo(q[0], q[1]); pen = true; }
          }
          line(rgba(col, alpha * (near ? 0.5 : 0.2) * (1 - d / 7)), 0.8, near ? null : [2, 3]);
        }
      };
      // the moon: its map's 0° meridian toward Jupiter (+Y), 90° E toward −X, the trailing side into the flow
      {
        const T = texOf(now.key, `assets/img/${now.key}-equirect.jpg`), bodyOf = (v) => [v[1], -v[0], v[2]], size = Math.max(8, Math.ceil(2 * sI * dpr));
        if (T) g.drawImage(spheroidImage(jupMoonCv, size, { right: bodyOf(B.right), down: bodyOf(B.down), toward: bodyOf(B.toward) }, bodyOf([ax.x[0], ax.y[0], ax.z[0]]), T, 1, 0.16, 0.02, 0.08), o0[0] - sI, o0[1] - sI, 2 * sI, 2 * sI);
        else { g.beginPath(); g.arc(o0[0], o0[1], sI, 0, TAU); g.fillStyle = rgba(col, 0.5); g.fill(); }
      }
      const line = (style, width, dash) => { g.strokeStyle = style; g.lineWidth = width; g.setLineDash(dash || []); g.stroke(); };
      if (gan) {
        for (let h = -3; h <= 3; h += 1.5) { run(JV.Ganymede.ring(east, h)); line(rgba(JC.mp, h === 0 ? 0.6 : 0.3), h === 0 ? 1.1 : 0.8); }
        const fine = [];
        for (let h = -4.2; h <= 4.2 + 1e-9; h += 0.2) fine.push(JV.Ganymede.ring(east, h, 4));
        for (const [k, w, a] of [[2, 1.4, 0.9], [0, 1.0, 0.4], [1, 0.8, 0.3], [3, 0.8, 0.3]]) { run(fine.map(r => r[k])); line(rgba(JC.mp, a), w); }
        const L = JV.ganymedeLines(east);
        for (const l of L.open) { run(l); line(rgba(0xF2C572, 0.5), 0.8); }
        for (const l of L.closed) { run(l); line(rgba(0x7FE0A0, 0.8), 0.9); }
        if (wingOn > 0) for (const [w, along] of [[wg.north, bHat.map(v => -v)], [wg.south, bHat]]) { const k = dot(w, along); if (k > 0.05) { run([along, w.map(v => v * 5.5 / k)]); line(rgba(col, 0.7 * wingOn), 1, [4, 3]); } }
      } else if (wingOn > 0) {
        // the wing that points away from the viewer first, so the nearer one lies over it
        for (const w of [wg.north, wg.south].sort((p, q) => dot(p, B.toward) - dot(q, B.toward))) drawWing(w, wingOn);
      }
      const tx = (str, x, y, font, color, align = "center") => { g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = "middle"; g.fillText(str, x, y); };
      const v = now.visitor;
      if (v) {
        run(v.track); line(rgba(JC.juno, 0.9), 1.3);
        if (v.now && !hid(v.now)) { const q = pt(v.now); g.beginPath(); g.arc(q[0], q[1], 3, 0, TAU); g.fillStyle = rgba(JC.juno); g.fill(); tx("Juno", q[0] + 6, q[1] - 7, `600 10px ${MONO}`, rgba(JC.juno), "left"); }
      }
      // which way is which: the flow, the field and Jupiter
      const named = [];
      for (const [vec, lab, c, a0] of [[[1, 0, 0], "flow", 0xffffff, 0.75], [bHat, "B", 0x8fb7ff, 1], [[0, 1, 0], "♃", 0xF2C572, 1]]) {
        const dx = dot(vec, B.right), dy = dot(vec, B.down), inP = Math.min(1, Math.hypot(dx, dy)), ox = 56, oy = H - 40;
        g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + dx * 20, oy + dy * 20); line(rgba(c, a0 * (0.35 + 0.6 * inP)), 1.2);
        // the name beyond the tip, set from the side it points to so it never runs off the frame
        const lp = [ox + dx * 24, oy + dy * 27];
        if (inP > 0.3 && !named.some(q => Math.hypot(q[0] - lp[0], q[1] - lp[1]) < 13)) { named.push(lp); tx(lab, lp[0], lp[1], `600 9px ${MONO}`, rgba(c, a0 * (0.4 + 0.5 * inP)), dx < -0.3 ? "right" : dx > 0.3 ? "left" : "center"); }
      }
      g.beginPath(); g.moveTo(W - 14 - sI, H - 14); g.lineTo(W - 14, H - 14); line("rgba(255,255,255,0.45)", 1.2);
      // the bar is one moon radius (Europa's would read "R_E", the Earth's, so the name is spelled out)
      {
        const str = `1 ${env.name} radius · ${(gan ? JV.GAN.radius : env.radius).toFixed(0)} km`;
        g.font = `9px ${MONO}`;
        const wd = g.measureText(str).width;
        g.fillStyle = "rgba(8,8,10,0.72)"; g.fillRect(W - 20 - wd, H - 32, wd + 12, 16);
        tx(str, W - 14, H - 24, `9px ${MONO}`, "rgba(255,255,255,0.6)", "right");
      }
      {
        const str = `${wg.machA < 1 ? `θA ${wg.thetaA.toFixed(0)}°` : `MA ${wg.machA.toFixed(1)}`} · |B| ${bm.toFixed(0)} nT · u ${env.flow} km/s`;
        g.font = `9px ${MONO}`;
        const wd = g.measureText(str).width;
        g.fillStyle = "rgba(8,8,10,0.72)"; g.fillRect(W - 14 - wd, 4, wd + 12, 16);   // a plate, so the wing's rings do not run through the numbers
        tx(str, W - 8, 12, `9px ${MONO}`, rgba(col, 0.9), "right");
      }
      if (!(wingOn > 0)) { tx("No Alfvén wings now", W / 2, H - 58, `600 10px ${MONO}`, rgba(col, 0.9)); tx(`the flow is faster than the Alfvén speed (MA ${wg.machA.toFixed(2)})`, W / 2, H - 45, `9px ${MONO}`, "rgba(255,255,255,0.55)"); }
      const view = jupFollows ? "Seen as the main view is." : "In the plane of the flow and the field.";
      const cap = {
        ganymede: `The blue cylinder is Kaweeyanun et al. 2020's magnetopause, ${JV.Ganymede.standoff.toFixed(2)} R<sub>G</sub> upstream. The lines are Kivelson et al. 2002's dipole in Jupiter's field, a vacuum sketch. Green lines close on Ganymede. Gold lines connect to Jupiter. Map: USGS Voyager and Galileo mosaic.`,
        io: "Io has no field of its own. Its ionosphere and the plasma it loads drive the strongest wings in the system. Map: USGS Galileo and Voyager color mosaic.",
        europa: "Europa's ocean answers Jupiter's turning field with an induced dipole, which is not drawn. The wings carry the interaction to the footprint. Map: USGS Voyager and Galileo mosaic.",
        callisto: "Callisto's wings come and go. They stand while the flow is slower than the Alfvén speed, which is when Callisto is above or below the plasma sheet. Near the sheet's center the field is weak, the flow is faster, and there are none. The density is held at its plasma-sheet average, so only the field changes this. Map: USGS Voyager and Galileo mosaic.",
      }[now.key];
      const rho = env.rho >= 100 ? env.rho.toFixed(0) : env.rho.toFixed(1);
      let html = `<p>λ<sub>III</sub> ${now.west.toFixed(0)}° · ${Math.abs(now.aboveSheet).toFixed(2)} R<sub>J</sub> ${now.aboveSheet >= 0 ? "above" : "below"} the current sheet</p>` +
        `<p title="${gan ? "B is Kaweeyanun et al. 2020's ambient field at Ganymede's longitude." : "B is JRM33 with Con2020 at the moon."} The mass density ρ and the flow past the moon u are Kivelson et al. 2004's typical values.">|B| ${bm.toFixed(0)} nT · ρ ${rho} amu cm⁻³ · v<sub>A</sub> ${wg.vA.toFixed(0)} km/s · u ${env.flow} km/s</p>`;
      if (v && v.closest) {
        html += `<p style="color:${rgba(JC.juno)}" title="Juno's height above the moon's surface. The line in the sketch is its path in the moon's frame.">Juno closest ${v.closest.alt.toFixed(0)} km at ${hms(v.closest.t)} (track ±1 h)</p>`;
        if (v.crossings.length) html += `<p style="color:${rgba(JC.juno, 0.8)}" title="Where Juno's path crosses the model magnetopause drawn here.">Model magnetopause: ${v.crossings.map(c => `${c.inbound ? "in" : "out"} ${hms(c.t)}`).join(" · ")}</p>`;
      }
      html += `<p title="MA is the flow speed over the Alfvén speed. Below 1 the moon has Alfvén wings, at θA = atan(MA) from the field (Neubauer 1980). A lead angle is how far downstream the footprint sits from the moon's own field line (Hue et al. 2023).">M<sub>A</sub> ${wg.machA.toFixed(2)} · ${wg.machA < 1 ? `θ<sub>A</sub> ${wg.thetaA.toFixed(0)}°` : "no wings"}${now.leadN !== null && now.leadS !== null ? ` · lead N ${now.leadN.toFixed(1)}° S ${now.leadS.toFixed(1)}°` : " · no footprint fit"}</p><p class="jm-c">${view} ${cap}</p>`;
      if (live.dataset.html !== html) { live.innerHTML = html; live.dataset.html = html; }
    }

    // ── the Mars rung (Helios's MarsRung): Mars at true size in MSO, +X to the Sun and to the left at rest, lengths in R_M.
    //    The bow shock and the magnetic pileup boundary (Gruesbeck et al. 2018 with Trotignon et al. 2006, Helios's
    //    default), Phobos and Deimos, MAVEN on its measured orbit, and the Sun and Earth in the sky. The globe is the Viking
    //    map turned by the IAU 2015 rotation model. The numbers are js/mars.js's. ──
    const MV = window.Mars || null;
    // MRO and the rovers in Helios's MarsScene colors (mroColor, roverColor)
    const MC = { bs: 0x6fb0e0, mpb: 0x9fd6ff, mpbWire: 0x8fd0ff, maven: HELIO.MAVEN, moon: 0xd8d2c8, earth: 0x5b9cff, mro: 0xB7E07A, tw: 0xFF6F91 };
    const MARS_KEY = "helios-live-mars-model";
    // HiRISE centers an open MRO window marks on the globe, by window (Helios's MarsSceneStore.showHiRISE)
    const marsSpots = new Map();
    let marsGen = 0, marsListening = false;                  // a table or a traverse came in: the scene is built again
    const marsBump = () => { marsGen++; marsCache = null; request(); };
    let marsZoom = 1, marsFailed = false, marsHits = [], marsCache = null, marsGlobeKey = "", marsModel = "gruesbeck2018";
    try { const k = localStorage.getItem(MARS_KEY); if (MV && MV.MODELS.some(m => m.id === k)) marsModel = k; } catch (e) { /* the default */ }
    const marsGlobeCv = document.createElement("canvas");
    // the card shares the Jupiter card's look (css/app.css .hso-jupbox, .hso-jup)
    const marsBox = MV && o.epochMs ? Object.assign(document.createElement("div"), { className: "hso-jupbox hso-marsbox", hidden: true }) : null;
    if (marsBox) {
      marsBox.innerHTML = `<div class="hso-jup hso-mars"><p class="jc-h"><b>MARS · MSO</b><span class="jc-t"></span><button class="jb-min" aria-label="Show or minimize the Mars card" title="Minimize">−</button></p>` +
        `<div class="jc-a"></div><div class="jc-m"></div>` +
        `<p class="jc-p"><select aria-label="Bow shock and pileup boundary model" title="The published fit that draws the bow shock and the pileup boundary">${MV.MODELS.map(m => `<option value="${m.id}"${m.id === marsModel ? " selected" : ""}>${m.name}</option>`).join("")}</select></p>` +
        `<div class="jc-b"></div><p class="jc-z"><button data-mzoom="1" title="Frame Mars and its boundaries (±3.4 Mars radii)">Mars</button><button data-mzoom="0.42" title="Frame Deimos's orbit">Deimos</button></p>` +
        `<p class="jc-n">The dashed outline is the bow shock. The blue rim inside it is the magnetic pileup boundary. The magnetosheath lies between them. ` +
        `MAVEN's line is its measured path over one orbit. MRO's and Tianwen-1's lines are their orbits at this moment. Perseverance and Curiosity sit where NASA last placed them on or before the sol. ` +
        `The gray rings are the orbits of Phobos and Deimos. The globe is the Viking map, turned to the moment by the IAU 2015 rotation model.</p>` +
        `<p class="jc-f">Globe: Viking MDIM 2.1 (USGS). MAVEN: SPICE positions in its key parameters, via CDAWeb. MRO, Phobos and Deimos: JPL Horizons, bundled with the page, because Horizons does not answer a web page directly. Tianwen-1: orbits derived from the Tianwen-1/MOMAG team's data files (USTC), bundled with the page. Rovers: NASA's MMGIS traverse maps.</p></div>`;
      root.appendChild(marsBox);
      marsBox.addEventListener("pointerdown", (e) => e.stopPropagation());
      marsBox.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.classList.contains("jb-min")) {
          const el = b.closest(".hso-mars"), shut = !el.classList.contains("min");
          el.classList.toggle("min", shut); b.textContent = shut ? "+" : "−"; b.title = shut ? "Show" : "Minimize";
        } else if (b.dataset.mzoom) { marsZoom = +b.dataset.mzoom; delete zoomFocus.mars; zoomSync(); }
        request();
      });
      marsBox.querySelector("select").addEventListener("change", (e) => {
        marsModel = e.target.value; marsCache = null;
        try { localStorage.setItem(MARS_KEY, marsModel); } catch (er) { /* this visit only */ }
        request();
      });
    }
    function marsLoad(ms) {
      if (!MV) return;
      // MRO's table (assets/data/mro/), once a visit, and the rovers' traverses (mars.nasa.gov, through the page's queue),
      // whenever one is due (js/mars.js loadTraverses)
      if (!marsListening) { MV.onChange(marsBump); marsListening = true; }
      if (o.mro) MV.loadMro(o.mro);
      if (o.tianwen) MV.loadTianwen(o.tianwen);
      // a rover's traverse once it has landed at the moment on screen, and is not off in View ▸ Missions
      if (o.marsJson) MV.loadTraverses(o.marsJson, { keys: Object.keys(MV.ROVERS).filter(k => ms >= MV.ROVERS[k].landing && shows(k)) });
      if (MV.ready || marsFailed) return;
      MV.load(o.mars || "assets/data/mars.json").then(() => { marsCache = null; request(); }, () => { marsFailed = true; request(); });
    }
    /** The stars are kept in GSE at the page's moment; this rung's axes are MSO. The camera's axes go to the ecliptic of
     *  J2000 through MSO's own axes, then about the pole by the Sun's longitude seen from the Earth (as jupSkyBasis). */
    function marsSkyBasis(b) {
      if (!MV || !o.epochMs) return b;
      const F = MV.mso(o.epochMs(time)), e = MV.planet("earth", o.epochMs(S.epoch)), th = Math.atan2(-e[1], -e[0]), c = Math.cos(th), s = Math.sin(th);
      const back = (v) => { const q = MV.vectorOf(F, v); return [q[0] * c + q[1] * s, -q[0] * s + q[1] * c, q[2]]; };
      return { right: back(b.right), down: back(b.down), toward: back(b.toward) };
    }
    function marsSceneAt(ms) {
      const key = [Math.round(ms / 1000), marsModel, MV.ready, MV.mavenState, marsGen].join("|");
      if (!marsCache || marsCache.key !== key) marsCache = { key, sc: MV.scene(ms, { model: marsModel }) };
      return marsCache.sc;
    }
    /** The globe (MarsGlobeCPU.image, term for term): the Viking map on the sphere, Lambert-lit from the Sun with a soft
     *  terminator over a 0.14 night floor, and a thin dusty limb on the day side. Only the part of the disc on the canvas
     *  is rendered, at up to the screen's resolution and 0.7 million pixels. */
    function marsGlobe(ctx, dpr, sc) {
      const T = texOf("mars", "assets/img/mars-equirect.jpg"), c0 = P.earth, r = P.scale;
      if (!T || r < 1.2) { circle(ctx, c0[0], c0[1], Math.max(r, 1.5), rgba(PLANET.Mars[0])); return; }
      const x0 = Math.max(0, Math.floor(c0[0] - r)), x1 = Math.min(P.W, Math.ceil(c0[0] + r)), y0 = Math.max(0, Math.floor(c0[1] - r)), y1 = Math.min(P.H, Math.ceil(c0[1] + r));
      if (x1 <= x0 || y1 <= y0) return;
      const k = Math.min(dpr, Math.sqrt(7e5 / ((x1 - x0) * (y1 - y0)))), w = Math.max(1, Math.round((x1 - x0) * k)), h = Math.max(1, Math.round((y1 - y0) * k));
      // the camera's axes and the Sun in the Mars-fixed frame: v_body[j] = Σᵢ m[i][j] v_MSO[i]
      const Mt = MV.transpose(sc.bodyToMso), b = P.basis, R = MV.apply(Mt, b.right), D = MV.apply(Mt, b.down), Tw = MV.apply(Mt, b.toward), sun = MV.apply(Mt, [1, 0, 0]);
      const key = [w, h, k, x0, y0, c0[0], c0[1], r, ...R, ...D, ...sun].map(v => (+v).toFixed(4)).join();
      if (key !== marsGlobeKey) {
        marsGlobeCv.width = w; marsGlobeCv.height = h;
        const g = marsGlobeCv.getContext("2d"), img = g.createImageData(w, h), d = img.data, tw = T.w, th = T.h, td = T.d, rk = r * k;
        for (let j = 0; j < h; j++) {
          const dy = (y0 + (j + 0.5) / k - c0[1]) / r;
          for (let i = 0; i < w; i++) {
            const dx = (x0 + (i + 0.5) / k - c0[0]) / r, rr = dx * dx + dy * dy, cover = clamp((1 - Math.sqrt(rr)) * rk + 0.5, 0, 1);
            if (!(cover > 0)) continue;
            const depth = Math.sqrt(Math.max(0, 1 - rr));
            let nx = R[0] * dx + D[0] * dy + Tw[0] * depth, ny = R[1] * dx + D[1] * dy + Tw[1] * depth, nz = R[2] * dx + D[2] * dy + Tw[2] * depth;
            const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
            // planetocentric latitude, east longitude; the map's 0° meridian at its center (bilinear)
            const fx = (Math.atan2(ny, nx) / TAU + 0.5) * tw - 0.5, fy = clamp((0.5 - Math.asin(clamp(nz, -1, 1)) / Math.PI) * th - 0.5, 0, th - 1.001);
            const xi = Math.floor(fx), yi = Math.floor(fy), ax = fx - xi, ay = fy - yi, a0 = ((xi % tw) + tw) % tw, a1 = (a0 + 1) % tw;
            const k00 = 4 * (yi * tw + a0), k10 = 4 * (yi * tw + a1), k01 = k00 + 4 * tw, k11 = k10 + 4 * tw;
            const w00 = (1 - ax) * (1 - ay), w10 = ax * (1 - ay), w01 = (1 - ax) * ay, w11 = ax * ay;
            const lit = clamp((nx * sun[0] + ny * sun[1] + nz * sun[2] + 0.06) / 0.26, 0, 1), f = 0.14 + 0.86 * lit, limb = 1 - depth, glow = 0.22 * limb * limb * limb * lit * 255, o2 = 4 * (j * w + i);
            d[o2] = (w00 * td[k00] + w10 * td[k10] + w01 * td[k01] + w11 * td[k11]) * f + glow;
            d[o2 + 1] = (w00 * td[k00 + 1] + w10 * td[k10 + 1] + w01 * td[k01 + 1] + w11 * td[k11 + 1]) * f + glow * 0.72;
            d[o2 + 2] = (w00 * td[k00 + 2] + w10 * td[k10 + 2] + w01 * td[k01 + 2] + w11 * td[k11 + 2]) * f + glow * 0.52;
            d[o2 + 3] = cover * 255;
          }
        }
        g.putImageData(img, 0, 0);
        marsGlobeKey = key;
      }
      ctx.drawImage(marsGlobeCv, x0, y0, w / k, h / k);
    }
    /** The scene without the craft the Missions list has off (Helios's HSOMissionFilter: no dot, orbit, ring or line). */
    const marsShown = (sc) => {
      if (!sc) return sc;
      if (sc.maven || (sc.mavenOrbit && sc.mavenOrbit.length)) saw("maven");
      if (sc.mro) saw("mro");
      if (sc.tianwen) saw("tianwen1");
      for (const r of sc.rovers) saw(r.key);
      const out = Object.assign({}, sc);
      if (!shows("maven")) Object.assign(out, { maven: null, mavenOrbit: [], mavenNote: "MAVEN is off in View ▸ Missions." });
      if (!shows("mro")) Object.assign(out, { mro: null, mroOrbit: [], mroNote: sc.mro ? "MRO is off in View ▸ Missions." : sc.mroNote });
      if (!shows("tianwen1")) Object.assign(out, { tianwen: null, tianwenOrbit: [], tianwenNote: sc.tianwen ? "Tianwen-1 is off in View ▸ Missions." : sc.tianwenNote });
      out.rovers = sc.rovers.filter(r => shows(r.key));
      return out;
    };
    function drawMars(ctx, dpr) {
      marsHits = [];
      const ms = epochMs(time);
      if (!MV || !isFinite(ms)) return;
      if (!through.passing) marsLoad(ms);
      // MAVEN's positions for the page's hours and half an orbit beyond them, through the page's queue (hso-live.js)
      if (o.mavenTrack && !through.passing) { const at = epochMs(S.epoch); MV.loadMaven(o.mavenTrack, at - 4.5 * 3600e3, at + 4.5 * 3600e3, () => { marsCache = null; request(); }); }
      const sc = marsShown(marsSceneAt(ms)), mono = (px, wt = "") => `${wt ? wt + " " : ""}${px}px ${MONO}`, hidden = (p) => P.hidden(p);
      const trail = (pts, close) => {
        ctx.beginPath();
        let pen = false;
        for (const p of pts) { if (hidden(p)) { pen = false; continue; } const q = P.pt(p); if (pen) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); pen = true; } }
        if (close) ctx.closePath();
      };
      const fadeA = (x) => clamp(1 - (x - sc.fade[0]) / (sc.fade[1] - sc.fade[0]), 0, 1);
      /** A polyline stroked with the down-tail fade in 3-D, a strength (in twelfths) to each run of segments, and cut
       *  where it passes behind Mars. Drawn over the globe: under it the near half of the pileup boundary vanished into
       *  the disc and seemed to go through the surface (the app's fadedStroke). */
      const fadedStroke = (pts, color, alpha, width, dash) => {
        let level = -1, open = false;
        const flush = () => { if (open && level > 0) stroke(ctx, rgba(color, alpha * level / 12), width, dash); open = false; };
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          if (hidden(a) || hidden(b)) { flush(); level = -1; continue; }
          const lv = Math.round(fadeA((a[0] + b[0]) / 2) * 12);
          if (lv !== level || !open) { flush(); level = lv; ctx.beginPath(); const q = P.pt(a); ctx.moveTo(q[0], q[1]); open = true; }
          const q = P.pt(b); ctx.lineTo(q[0], q[1]);
        }
        flush();
      };
      /** The fills' nested passes (the app's fillPasses): each fills everything sunward of `lo`; laid over each other they
       *  give `opacity` sunward of the fade and step down to nothing over eleven slabs. */
      const passes = (opacity) => {
        const n = 11, lo = Array.from({ length: n + 1 }, (_, k) => sc.fade[0] + (sc.fade[1] - sc.fade[0]) * k / n);
        const target = lo.map((_, k) => (k === 0 ? opacity : opacity * fadeA((lo[k] + lo[k - 1]) / 2))), a = new Array(n + 1).fill(0);
        a[n] = target[n];
        for (let k = n - 1; k >= 0; k--) a[k] = 1 - (1 - target[k]) / (1 - target[k + 1]);
        return lo.map((l, k) => ({ lo: l, alpha: a[k] }));
      };
      const sunward = (poly, lo) => {                       // a closed polygon clipped to x ≥ lo (Sutherland–Hodgman)
        const out = [];
        let prev = poly[poly.length - 1];
        for (const p of poly) {
          if ((p[0] >= lo) !== (prev[0] >= lo)) { const f = (lo - prev[0]) / (p[0] - prev[0]); out.push([0, 1, 2].map(i => prev[i] + (p[i] - prev[i]) * f)); }
          if (p[0] >= lo) out.push(p);
          prev = p;
        }
        return out;
      };
      const poly = (pts) => { pts.forEach((p, i) => { const q = P.pt(p); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); };

      // the Sun and the Earth in the sky (drawSkySun at 959.63″ / r, drawSkyEarth)
      const sunQ = P.sky([1, 0, 0]);
      if (sunQ) {
        const r = Math.max(2.5, P.focal * Math.tan(0.0046524 / Math.max(0.1, sc.sunDistance))), m = r * 8;
        if (sunQ[0] > -m && sunQ[0] < P.W + m && sunQ[1] > -m && sunQ[1] < P.H + m && !P.onEarthDisc(sunQ)) {
          drawSkySun(ctx, { q: sunQ, r });
          text(ctx, "☀ Sun", sunQ[0], sunQ[1] + Math.max(12, 3 * r) + 6, mono(10, 600), "#FFE08A");
        }
      }
      const eq = P.sky(sc.earthDir);
      if (eq && eq[0] > -40 && eq[0] < P.W + 40 && eq[1] > -40 && eq[1] < P.H + 40 && !P.onEarthDisc(eq)) {
        circle(ctx, eq[0], eq[1], 7, rgba(MC.earth, 0.14)); circle(ctx, eq[0], eq[1], 2.4, rgba(MC.earth));
        text(ctx, "⊕ Earth", eq[0] + 10, eq[1] - 5, mono(10, 600), rgba(MC.earth), "left");
        text(ctx, `${sc.earthDistance.toFixed(2)} AU · ${(sc.earthDistance * MV.AU_KM / MV.C_KM_S / 60).toFixed(1)} light-min`, eq[0] + 10, eq[1] + 7, mono(9), rgba(MC.earth, 0.6), "left");
      }
      // the magnetosheath and the pileup region, filled in the (aberrated) equatorial plane and faded down the tail
      if (show.mBS && show.mMPB) for (const ps of passes(0.20)) {
        if (!(ps.alpha > 0.002)) continue;
        ctx.beginPath(); poly(sunward(sc.bs.loop, ps.lo)); poly(sunward(sc.mpb.loop, ps.lo));
        ctx.fillStyle = rgba(0x2a4a6e, ps.alpha); ctx.fill("evenodd");
      }
      if (show.mMPB) for (const ps of passes(0.20)) {
        if (!(ps.alpha > 0.002)) continue;
        ctx.beginPath(); poly(sunward(sc.mpb.loop, ps.lo)); ctx.fillStyle = rgba(0x14365f, ps.alpha); ctx.fill();
      }
      marsGlobe(ctx, dpr, sc);
      // the outlines over the globe, then their meridians and rings as the view tilts
      if (show.mBS) fadedStroke(sc.bs.loop, MC.bs, 0.5, 1, [5, 4]);
      if (show.mMPB) for (const [wd, a] of [[6, 0.10], [3, 0.22], [1.2, 0.85]]) fadedStroke(sc.mpb.loop, MC.mpb, a, wd);
      const vis = Math.abs(Math.sin(P.tilt));
      if (vis > 0.02) for (const [W_, col, a, dash, on] of [[sc.bs, MC.bs, 0.24 * vis, [4, 4], show.mBS], [sc.mpb, MC.mpbWire, 0.30 * vis, null, show.mMPB]]) {
        if (!on) continue;
        for (const m of W_.meridians) fadedStroke(m, col, a, 0.7, dash);
        for (const rg of W_.rings) { const f = fadeA(rg.x); if (f > 0.02) { trail(rg.pts); stroke(ctx, rgba(col, a * 0.7 * f), 0.7, dash); } }
      }
      if (show.mMoons) for (const m of sc.moons) if (m.orbit.length > 2) { trail(m.orbit); stroke(ctx, rgba(MC.moon, 0.45), 0.9); }
      if (show.mMaven) for (const run of sc.mavenOrbit) { trail(run); stroke(ctx, rgba(MC.maven, 0.7), 1.2); }
      if (sc.tianwenOrbit.length > 2) { trail(sc.tianwenOrbit); stroke(ctx, rgba(MC.tw, 0.7), 1.1); }
      if (sc.mroOrbit.length > 2) { trail(sc.mroOrbit); stroke(ctx, rgba(MC.mro, 0.7), 1.0); }
      // an open MRO window's HiRISE centers, on the near side of the globe
      if (shows("mro")) for (const list of marsSpots.values()) for (const s of list) {
        const p = MV.surface(sc.bodyToMso, s.lat, s.lon);
        if (hidden(p)) continue;
        const q = P.pt(p);
        ctx.strokeStyle = rgba(MC.mro, 0.9); ctx.lineWidth = 1; ctx.setLineDash([]); ctx.strokeRect(q[0] - 3, q[1] - 3, 6, 6);
      }
      // names: the card's box first, then the moons and the craft, then the boundaries
      const taken = overScene().slice(), inset = 28, over = (x) => taken.some(t => x[0] < t[2] && x[2] > t[0] && x[1] < t[3] && x[3] > t[1]);
      if (marsBox && !marsBox.hidden) { const cr = cv.getBoundingClientRect(); for (const el of marsBox.children) { const rb = el.getBoundingClientRect(); if (rb.width) taken.push([rb.left - cr.left, rb.top - cr.top, rb.right - cr.left, rb.bottom - cr.top]); } }
      taken.push([0, P.H - 84, 150, P.H]);                  // the axes and the ruler's corner
      if (show.mMoons) for (const m of sc.moons) {
        if (!m.pos || hidden(m.pos)) continue;
        const q = P.pt(m.pos), wd = m.name.length * 6.4 + 4;
        circle(ctx, q[0], q[1], 3, rgba(MC.moon));
        marsHits.push({ q, r: 9, ring: { kind: "mars", name: m.name, title: `${m.name} · ${len3(m.pos).toFixed(2)} Rₘ, ${Math.round(m.km).toLocaleString("en-US")} km from Mars's center · JPL Horizons` } });
        // its name to the upper right, else the upper left; none where both are taken (hovering still names it)
        const box = [[q[0] + 7, q[1] - 14, q[0] + 7 + wd, q[1]], [q[0] - 7 - wd, q[1] - 14, q[0] - 7, q[1]]].find(x => !over(x));
        if (box) { text(ctx, m.name, box[0] === q[0] + 7 ? box[0] : box[2], q[1] - 7, `600 10px ${MONO}`, rgba(MC.moon), box[0] === q[0] + 7 ? "left" : "right"); taken.push(box); }
        taken.push([q[0] - 4, q[1] - 4, q[0] + 4, q[1] + 4]);
      }
      // the craft (MarsScene.drawOver): every dot first, then each name where it clears the dots and the names already
      // placed, as the orbiters pass within a few pixels of each other. A rover is drawn on the near side of the globe
      // only; an orbiter behind Mars is drawn where it is, faintly, so it is never just gone.
      const open = (name, what) => () => { if (!(o.onOther && o.onOther(name, time))) say(`In Helios, this opens ${what}.`); };
      const marks = [];
      for (const r of sc.rovers) {
        if (hidden(r.pos)) continue;
        const w = r.wp, where = `${Math.abs(w.lat).toFixed(2)}°${w.lat >= 0 ? "N" : "S"} ${w.lon.toFixed(2)}°E`;
        const at = `${where}${r.where ? `, ${r.where}` : ""}${r.edge ? ` · ${r.edge}` : ""}`;
        marks.push({ p: r.pos, name: r.name, color: r.color, behind: false,
                     title: `${r.name} · sol ${r.sol} · ${at} · open the raw images of sol ${r.sol}`, act: open(r.name, `${r.name}'s raw images of sol ${r.sol}`) });
      }
      if (sc.mro) {
        const behind = hidden(sc.mro.pos), alt = `${sc.mro.alt.toFixed(0)} km altitude (|r| − 3389.5 km)${sc.mro.said ? `, ${sc.mro.said.tag}` : ""}`;
        marks.push({ p: sc.mro.pos, name: "MRO", color: MC.mro, behind, title: behind ? `MRO (behind Mars) · ${alt}` : `MRO · ${alt} · open the HiRISE images it took this UTC day`,
                     act: behind ? null : open("MRO", "the HiRISE images MRO took this UTC day") });
      }
      if (sc.tianwen) {
        const behind = hidden(sc.tianwen.pos), alt = `${Math.round(sc.tianwen.alt).toLocaleString("en-US")} km altitude (|r| − 3389.5 km) · orbit derived from the MOMAG team's data files (USTC)${sc.tianwen.off ? `, ${sc.tianwen.off}` : ""}`;
        marks.push({ p: sc.tianwen.pos, name: "Tianwen-1", color: MC.tw, behind, title: behind ? `Tianwen-1 (behind Mars) · ${alt}` : `Tianwen-1 · ${alt}`, act: behind ? null : open("Tianwen-1", "Tianwen-1's MOMAG magnetic field") });
      }
      if (sc.maven) {
        const behind = hidden(sc.maven.pos), alt = sc.maven.alt != null ? `${sc.maven.alt.toFixed(0)} km above the areoid` : `${(sc.maven.r - MV.RM).toFixed(0)} km (|r| − 3389.5 km)`;
        marks.push({ p: sc.maven.pos, name: "MAVEN", color: MC.maven, behind, title: behind ? `MAVEN (behind Mars) · ${alt}` : `MAVEN · ${alt} · open its MAG, SWIA, SWEA and LPW data at this moment`,
                     act: behind ? null : open("MAVEN", "MAVEN's MAG, SWIA, SWEA and LPW data") });
      }
      for (const m of marks) {
        const q = m.q = P.pt(m.p);
        if (m.behind) { ctx.beginPath(); ctx.arc(q[0], q[1], 5, 0, TAU); stroke(ctx, rgba(m.color, 0.55), 1, [2, 2]); }
        else {
          const lit = hover && hover.ring && hover.ring.name === m.name;
          circle(ctx, q[0], q[1], 3.5, rgba(DS.screenAlt)); circle(ctx, q[0], q[1], 2.3, rgba(m.color));
          ctx.beginPath(); ctx.arc(q[0], q[1], 7.5, 0, TAU); stroke(ctx, rgba(m.color, lit ? 1 : 0.85), lit ? 2 : 1.3);
        }
        marsHits.push({ q, r: 14, ring: { kind: "mars", name: m.name, title: m.title, act: m.act } });
        taken.push([q[0] - 9, q[1] - 9, q[0] + 9, q[1] + 9]);
      }
      const tracks = [sc.tianwenOrbit, sc.mroOrbit, ...(show.mMaven ? sc.mavenOrbit : []), ...(show.mMoons ? sc.moons.map(m => m.orbit) : [])].filter(r => r.length > 2).map(r => r.map(p => P.pt(p)));
      const crossed = (b) => tracks.some(r => r.some((p, i) => { if (!i) return false; const a = r[i - 1]; for (let t = 0; t <= 1; t += 0.25) { const x = a[0] + (p[0] - a[0]) * t, y = a[1] + (p[1] - a[1]) * t; if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) return true; } return false; }));
      for (const m of marks) {
        const q = m.q, str = m.behind ? `${m.name} (behind Mars)` : m.name, font = m.behind ? mono(9, 600) : mono(10, 700);
        ctx.font = font;
        const wd = ctx.measureText(str).width + 4, ht = 13;
        // right of the ring, then below or above it, then the same on the left
        const spots = [[12, 0, 1], [11, 11, 1], [11, -11, 1], [-12, 0, 0], [-11, 11, 0], [-11, -11, 0]];
        const boxAt = (sp) => [sp[2] ? q[0] + sp[0] : q[0] + sp[0] - wd, q[1] + sp[1] - ht / 2, sp[2] ? q[0] + sp[0] + wd : q[0] + sp[0], q[1] + sp[1] + ht / 2];
        const sp = spots.find(x => !over(boxAt(x)) && !crossed(boxAt(x))) || spots.find(x => !over(boxAt(x))) || spots[1];
        text(ctx, str, q[0] + sp[0], q[1] + sp[1], font, rgba(m.color, m.behind ? 0.7 : 1), sp[2] ? "left" : "right", true);
        taken.push(boxAt(sp));
      }
      // the names along the outlines (labelAlong), each turned with its curve and kept clear of those already placed
      const boxOf = (p, ang, halfW) => { const w2 = 2 * halfW, h2 = 16, bw = Math.abs(Math.cos(ang)) * w2 + Math.abs(Math.sin(ang)) * h2, bh = Math.abs(Math.sin(ang)) * w2 + Math.abs(Math.cos(ang)) * h2; return [p[0] - bw / 2, p[1] - bh / 2, p[0] + bw / 2, p[1] + bh / 2]; };
      // a name is kept off the globe as well as off the others (seen edge-on, the outlines run across the disc)
      const offMars = (x) => { const e = P.earth; return Math.hypot(clamp(e[0], x[0], x[2]) - e[0], clamp(e[1], x[1], x[3]) - e[1]) > P.scale; };
      const labelAlong = (pts, str, color, frac) => {
        const n = pts.length;
        if (n <= 8) return;
        const halfW = str.length * 2.9 + 6, want = clamp(Math.floor(frac * (n - 1)), 0, n - 1);
        const angle = (k) => { const a = P.pt(pts[k]), e = P.pt(pts[Math.min(n - 1, k + 6)]); let g = Math.atan2(e[1] - a[1], e[0] - a[0]); if (g > Math.PI / 2) g -= Math.PI; if (g < -Math.PI / 2) g += Math.PI; return g; };
        const ok = (k) => { const q = P.pt(pts[k]); if (!(q[0] > inset && q[0] < P.W - inset && q[1] > inset + 40 + (P.top || 0) && q[1] < P.H - inset) || hidden(pts[k])) return false; const x = boxOf(q, angle(k), halfW); return offMars(x) && !over(x); };
        let i = ok(want) ? want : -1;
        for (let dd = 1; i < 0 && dd < n; dd++) { if (want + dd < n && ok(want + dd)) i = want + dd; else if (want - dd >= 0 && ok(want - dd)) i = want - dd; }
        if (i < 0) return;
        const q = P.pt(pts[i]), g = angle(i);
        ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(g); text(ctx, str, 0, -5, mono(9), color); ctx.restore();
        taken.push(boxOf(q, g, halfW));
      };
      if (show.mMPB) labelAlong(sc.mpb.loop, "PILEUP BOUNDARY", rgba(MC.mpbWire, 0.9), 0.30);
      if (show.mBS) labelAlong(sc.bs.loop, "BOW SHOCK", rgba(0x34d27b, 0.85), 0.265);
      if (show.mBS && show.mMPB) labelAlong(sc.sheathMid, "magnetosheath", rgba(0x5b8cff, 0.6), 0.74);
      if (show.mMPB && !hidden([-2.3, 0, 0])) {
        const q = P.pt([-2.3, 0, 0]), x = [q[0] - 56, q[1] - 7, q[0] + 56, q[1] + 7];
        if (offMars(x) && !over(x)) text(ctx, "induced magnetotail", q[0], q[1], mono(9), "rgba(255,255,255,0.32)");
      }
      if (!MV.ready) text(ctx, marsFailed ? "Phobos and Deimos could not be loaded." : "Loading Phobos and Deimos…", P.W / 2, (P.top || 0) + 30, mono(10), "rgba(255,255,255,0.6)");
      marsCardUpdate(sc);
    }
    function marsCardUpdate(sc) {
      if (!marsBox) return;
      const set = (sel, html) => { const el = marsBox.querySelector(sel); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } };
      const lightMin = sc.earthDistance * MV.AU_KM / MV.C_KM_S / 60, ss = sc.subsolar, cov = MV.coverage();
      set(".jc-t", `${new Date(sc.ms).toISOString().slice(0, 16).replace("T", " ")} UTC`);
      set(".jc-a", `<p>${sc.sunDistance.toFixed(3)} AU from the Sun. Earth is ${sc.earthDistance.toFixed(2)} AU away, ${lightMin.toFixed(1)} light-minutes.</p>` +
        `<p title="Ls is Mars's season: 0° is the northern spring equinox and 90° the northern summer solstice. The subsolar point is planetocentric, in east longitude.">Ls ${sc.ls.toFixed(0)}° · subsolar ${Math.abs(ss.lat).toFixed(1)}°${ss.lat >= 0 ? "N" : "S"} ${ss.lon.toFixed(1)}°E</p>`);
      let mv;
      if (sc.maven) mv = `<p style="color:${rgba(MC.maven)}" title="${sc.maven.alt != null ? "SPICE's altitude above the areoid, from MAVEN's key parameters." : "The distance from Mars's center less the 3389.5-km mean radius."} Click MAVEN for its data.">MAVEN ${sc.maven.alt != null ? `${sc.maven.alt.toFixed(0)} km above the areoid` : `${(sc.maven.r - MV.RM).toFixed(0)} km altitude (|r| − 3389.5 km)`}</p>`;
      else mv = `<p class="jc-d">${sc.mavenNote || ""}</p>`;
      if (sc.mro && sc.mro.said) mv += `<p class="jc-d" title="${sc.mro.said.tip}">${sc.mro.said.card}</p>`;
      else if (!sc.mro && sc.mroNote) mv += `<p class="jc-d">${sc.mroNote}</p>`;
      if (sc.tianwen) mv += `<p style="color:${rgba(MC.tw)}" title="The distance from Mars's center less the 3389.5-km mean radius. The orbit is derived for this page from the positions in the Tianwen-1/MOMAG team's data files (University of Science and Technology of China). It is not the team's product.">Tianwen-1 ${Math.round(sc.tianwen.alt).toLocaleString("en-US")} km altitude (|r| − 3389.5 km), from MOMAG data (USTC)${sc.tianwen.off ? `. ${sc.tianwen.off[0].toUpperCase()}${sc.tianwen.off.slice(1)}.` : ""}</p>`;
      else if (sc.tianwenNote) mv += `<p class="jc-d">${sc.tianwenNote}</p>`;
      // a rover whose route (NASA's MMGIS traverse) is not in yet, and what is wrong with one, each in its own line
      const coming = sc.rovers.filter(r => r.route === "loading");
      if (coming.length) mv += `<p class="jc-d">${coming.length > 1 ? "Loading the rovers' routes. Until then they are drawn at their landing sites." : `Loading ${coming[0].name}'s route. Until then it is drawn at its landing site.`}</p>`;
      for (const r of sc.rovers) if (r.trouble) mv += `<p class="jc-d">${r.trouble}</p>`;
      if (marsFailed) mv += `<p class="jc-d">Phobos and Deimos could not be loaded.</p>`;
      else if (cov && !sc.moonsCovered) mv += `<p class="jc-d">The page's Phobos and Deimos table runs from ${new Date(cov[0]).toISOString().slice(0, 10)} to ${new Date(cov[1]).toISOString().slice(0, 10)}.</p>`;
      set(".jc-m", mv);
      const m = sc.model, quad = m.bs.kind === "quadric";
      const why = quad ? `Bow shock: ${m.bsCite}, a 3-D fit to MAVEN's crossings. Past X = −2 R_M, where its crossings end, it is continued along its tangent. Pileup boundary: ${m.mpbCite}, drawn about the Sun line turned 4° for Mars's orbital motion.`
        : `Both from ${m.bsCite}, drawn about the Sun line turned 4° for Mars's orbital motion.`;
      set(".jc-b", `<p title="${why}">Bow shock ${sc.standoff.bs.toFixed(2)} R<sub>M</sub> and pileup boundary ${sc.standoff.mpb.toFixed(2)} R<sub>M</sub> at the nose</p>` +
        `<p class="jc-d">No solar wind pressure is used. The boundaries are averages over many crossings. Helios draws them the same way.</p>`);
    }

    // ── the Mercury rung (Helios's MercuryRung): Mercury at true size in MSO, +X to the Sun and to the left at rest, lengths
    //    in R☿ = 2440 km. The magnetopause and bow shock about the dipole 479 km north of the center, turned into the wind
    //    Mercury's orbital motion makes (KT14 with Winslow et al. 2013's shock, Helios's default), the magnetic equator,
    //    MESSENGER and BepiColombo, and the Sun and Earth in the sky. The globe is MESSENGER's MDIS mosaic turned by the
    //    IAU 2015 rotation model. The numbers are js/mercury.js's. ──
    const HG = window.Mercury || null;
    const HGC = { bs: 0x6fb0e0, mp: 0x9fd6ff, mpWire: 0x8fd0ff, messenger: 0xFFC857, bepi: 0x7FD3FF, equator: 0xff9e7a, earth: 0x5b9cff };
    const MERCURY_KEY = "helios-live-mercury-model";
    let mercuryZoom = 1, mercuryFailed = false, mercuryHits = [], mercuryCache = null, mercuryGlobeKey = "", mercuryModel = "kt14";
    try { const k = localStorage.getItem(MERCURY_KEY); if (HG && HG.MODELS.some(m => m.id === k)) mercuryModel = k; } catch (e) { /* the default */ }
    const mercuryGlobeCv = document.createElement("canvas");
    // the card shares the Jupiter card's look (css/app.css .hso-jupbox, .hso-jup)
    const mercuryBox = HG && o.epochMs ? Object.assign(document.createElement("div"), { className: "hso-jupbox hso-mercurybox", hidden: true }) : null;
    if (mercuryBox) {
      mercuryBox.innerHTML = `<div class="hso-jup hso-mercury"><p class="jc-h"><b>MERCURY · MSO</b><span class="jc-t"></span><button class="jb-min" aria-label="Show or minimize the Mercury card" title="Minimize">−</button></p>` +
        `<div class="jc-a"></div><div class="jc-m"></div>` +
        `<p class="jc-p"><select aria-label="Magnetopause and bow shock model" title="The published fits that draw the magnetopause and the bow shock">${HG.MODELS.map(m => `<option value="${m.id}"${m.id === mercuryModel ? " selected" : ""}>${m.name}</option>`).join("")}</select></p>` +
        `<div class="jc-b"></div><p class="jc-z"><button data-hgzoom="1" title="Frame Mercury and its boundaries (±4.2 Mercury radii)">Mercury</button><button data-hgzoom="0.4" title="Frame MESSENGER's and BepiColombo's orbits (±10 Mercury radii)">Orbits</button></p>` +
        `<p class="jc-n">The blue rim is the magnetopause. The dashed outline is the bow shock. The magnetosheath lies between them. ` +
        `Both are drawn about the dipole, 479 km north of Mercury's center. Both are turned into the wind that Mercury's orbital motion makes. ` +
        `The dotted line on the globe is the magnetic equator, 11.3° north. In orbit, MESSENGER's line is its measured path over one orbit. BepiColombo's line is its orbit at the moment. During a flyby, or before BepiColombo went into orbit on 2026-11-21, a line is the path over two days.</p>` +
        `<p class="jc-f">Globe: MESSENGER's MDIS mosaic (NASA/JHUAPL/Carnegie Institution of Washington, via USGS). MESSENGER in orbit: the PDS trajectory, via CDPP/AMDA. BepiColombo and MESSENGER's flybys: JPL Horizons, bundled with the page, because Horizons does not answer a web page directly.</p></div>`;
      root.appendChild(mercuryBox);
      mercuryBox.addEventListener("pointerdown", (e) => e.stopPropagation());
      mercuryBox.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.classList.contains("jb-min")) {
          const el = b.closest(".hso-mercury"), shut = !el.classList.contains("min");
          el.classList.toggle("min", shut); b.textContent = shut ? "+" : "−"; b.title = shut ? "Show" : "Minimize";
        } else if (b.dataset.hgzoom) { mercuryZoom = +b.dataset.hgzoom; delete zoomFocus.mercury; zoomSync(); }
        request();
      });
      mercuryBox.querySelector("select").addEventListener("change", (e) => {
        mercuryModel = e.target.value; mercuryCache = null;
        try { localStorage.setItem(MERCURY_KEY, mercuryModel); } catch (er) { /* this visit only */ }
        request();
      });
    }
    function mercuryLoad() {
      if (!HG || HG.ready || mercuryFailed) return;
      HG.load(o.mercury || "assets/data/mercury.json").then(() => { mercuryCache = null; request(); }, () => { mercuryFailed = true; request(); });
    }
    /** The stars are kept in GSE at the page's moment; this rung's axes are MSO (as marsSkyBasis). */
    function mercurySkyBasis(b) {
      if (!HG || !o.epochMs) return b;
      const F = HG.mso(o.epochMs(time)), e = HG.planet("earth", o.epochMs(S.epoch)), th = Math.atan2(-e[1], -e[0]), c = Math.cos(th), s = Math.sin(th);
      const back = (v) => { const q = HG.vectorOf(F, v); return [q[0] * c + q[1] * s, -q[0] * s + q[1] * c, q[2]]; };
      return { right: back(b.right), down: back(b.down), toward: back(b.toward) };
    }
    function mercurySceneAt(ms) {
      const key = [Math.round(ms / 1000), mercuryModel, HG.ready, HG.messengerState].join("|");
      if (!mercuryCache || mercuryCache.key !== key) mercuryCache = { key, sc: HG.scene(ms, { model: mercuryModel }) };
      return mercuryCache.sc;
    }
    /** The globe (PlanetGlobeCPU.image with Helios's Mercury style): the MDIS map on the sphere at the IAU radius, Lambert-lit
     *  from the Sun with a sharp terminator over a 0.10 night floor, and no limb glow (Mercury has no air). */
    function mercuryGlobe(ctx, dpr, sc) {
      const T = texOf("mercury", "assets/img/mercury-equirect.jpg"), c0 = P.earth, r = P.scale * HG.RM_IAU / HG.RM;
      if (!T || r < 1.2) { circle(ctx, c0[0], c0[1], Math.max(r, 1.5), rgba(PLANET.Mercury[0])); return; }
      const x0 = Math.max(0, Math.floor(c0[0] - r)), x1 = Math.min(P.W, Math.ceil(c0[0] + r)), y0 = Math.max(0, Math.floor(c0[1] - r)), y1 = Math.min(P.H, Math.ceil(c0[1] + r));
      if (x1 <= x0 || y1 <= y0) return;
      const k = Math.min(dpr, Math.sqrt(7e5 / ((x1 - x0) * (y1 - y0)))), w = Math.max(1, Math.round((x1 - x0) * k)), h = Math.max(1, Math.round((y1 - y0) * k));
      // the camera's axes and the Sun in the Mercury-fixed frame: v_body[j] = Σᵢ m[i][j] v_MSO[i]
      const Mt = HG.transpose(sc.bodyToMso), b = P.basis, R = HG.apply(Mt, b.right), D = HG.apply(Mt, b.down), Tw = HG.apply(Mt, b.toward), sun = HG.apply(Mt, [1, 0, 0]);
      const key = [w, h, k, x0, y0, c0[0], c0[1], r, ...R, ...D, ...sun].map(v => (+v).toFixed(4)).join();
      if (key !== mercuryGlobeKey) {
        mercuryGlobeCv.width = w; mercuryGlobeCv.height = h;
        const g = mercuryGlobeCv.getContext("2d"), img = g.createImageData(w, h), d = img.data, tw = T.w, th = T.h, td = T.d, rk = r * k;
        for (let j = 0; j < h; j++) {
          const dy = (y0 + (j + 0.5) / k - c0[1]) / r;
          for (let i = 0; i < w; i++) {
            const dx = (x0 + (i + 0.5) / k - c0[0]) / r, rr = dx * dx + dy * dy, cover = clamp((1 - Math.sqrt(rr)) * rk + 0.5, 0, 1);
            if (!(cover > 0)) continue;
            const depth = Math.sqrt(Math.max(0, 1 - rr));
            let nx = R[0] * dx + D[0] * dy + Tw[0] * depth, ny = R[1] * dx + D[1] * dy + Tw[1] * depth, nz = R[2] * dx + D[2] * dy + Tw[2] * depth;
            const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
            // planetocentric latitude, east longitude; the map's 0° meridian at its center (bilinear)
            const fx = (Math.atan2(ny, nx) / TAU + 0.5) * tw - 0.5, fy = clamp((0.5 - Math.asin(clamp(nz, -1, 1)) / Math.PI) * th - 0.5, 0, th - 1.001);
            const xi = Math.floor(fx), yi = Math.floor(fy), ax = fx - xi, ay = fy - yi, a0 = ((xi % tw) + tw) % tw, a1 = (a0 + 1) % tw;
            const k00 = 4 * (yi * tw + a0), k10 = 4 * (yi * tw + a1), k01 = k00 + 4 * tw, k11 = k10 + 4 * tw;
            const w00 = (1 - ax) * (1 - ay), w10 = ax * (1 - ay), w01 = (1 - ax) * ay, w11 = ax * ay;
            const lit = clamp((nx * sun[0] + ny * sun[1] + nz * sun[2] + 0.02) / 0.10, 0, 1), f = 0.10 + 0.90 * lit, o2 = 4 * (j * w + i);
            d[o2] = (w00 * td[k00] + w10 * td[k10] + w01 * td[k01] + w11 * td[k11]) * f;
            d[o2 + 1] = (w00 * td[k00 + 1] + w10 * td[k10 + 1] + w01 * td[k01 + 1] + w11 * td[k11 + 1]) * f;
            d[o2 + 2] = (w00 * td[k00 + 2] + w10 * td[k10 + 2] + w01 * td[k01 + 2] + w11 * td[k11 + 2]) * f;
            d[o2 + 3] = cover * 255;
          }
        }
        g.putImageData(img, 0, 0);
        mercuryGlobeKey = key;
      }
      ctx.drawImage(mercuryGlobeCv, x0, y0, w / k, h / k);
    }
    /** The scene without MESSENGER or BepiColombo where the Missions list has them off. */
    const mercuryShown = (sc) => {
      if (!sc) return sc;
      if (sc.messenger || sc.messengerPath.length) saw("messenger");
      if (sc.bepi || sc.bepiOrbit.length) saw("bepi");
      const out = Object.assign({}, sc);
      if (!shows("messenger")) Object.assign(out, { messenger: null, messengerPath: [], messengerNote: sc.messenger ? "MESSENGER is off in View ▸ Missions." : sc.messengerNote });
      if (!shows("bepi")) Object.assign(out, { bepi: null, bepiOrbit: [], mioNote: null, bepiNote: sc.bepi ? "BepiColombo is off in View ▸ Missions." : sc.bepiNote });
      return out;
    };
    function drawMercury(ctx, dpr) {
      mercuryHits = [];
      const ms = epochMs(time);
      if (!HG || !isFinite(ms)) return;
      if (!through.passing) mercuryLoad();
      // MESSENGER's PDS positions in orbit for the page's hours and most of an orbit beyond them, through the page's queue
      if (o.messengerTrack && !through.passing) { const at = epochMs(S.epoch); HG.loadMessenger(o.messengerTrack, at - 8 * 3600e3, at + 8 * 3600e3, () => { mercuryCache = null; request(); }); }
      const sc = mercuryShown(mercurySceneAt(ms)), mono = (px, wt = "") => `${wt ? wt + " " : ""}${px}px ${MONO}`, hidden = (p) => P.hidden(p);
      const trail = (pts) => {
        ctx.beginPath();
        let pen = false;
        for (const p of pts) { if (hidden(p)) { pen = false; continue; } const q = P.pt(p); if (pen) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); pen = true; } }
      };
      const fadeA = (x) => clamp(1 - (x - sc.fade[0]) / (sc.fade[1] - sc.fade[0]), 0, 1);
      /** A polyline stroked with the down-tail fade, a strength (in twelfths) to each run, cut where it passes behind Mercury. */
      const fadedStroke = (pts, color, alpha, width, dash) => {
        let level = -1, open = false;
        const flush = () => { if (open && level > 0) stroke(ctx, rgba(color, alpha * level / 12), width, dash); open = false; };
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          if (hidden(a) || hidden(b)) { flush(); level = -1; continue; }
          const lv = Math.round(fadeA((a[0] + b[0]) / 2) * 12);
          if (lv !== level || !open) { flush(); level = lv; ctx.beginPath(); const q = P.pt(a); ctx.moveTo(q[0], q[1]); open = true; }
          const q = P.pt(b); ctx.lineTo(q[0], q[1]);
        }
        flush();
      };
      /** The fills' nested passes (fillPasses): each fills everything sunward of `lo`; together they step down the tail. */
      const passes = (opacity) => {
        const n = 11, lo = Array.from({ length: n + 1 }, (_, k) => sc.fade[0] + (sc.fade[1] - sc.fade[0]) * k / n);
        const target = lo.map((_, k) => (k === 0 ? opacity : opacity * fadeA((lo[k] + lo[k - 1]) / 2))), a = new Array(n + 1).fill(0);
        a[n] = target[n];
        for (let k = n - 1; k >= 0; k--) a[k] = 1 - (1 - target[k]) / (1 - target[k + 1]);
        return lo.map((l, k) => ({ lo: l, alpha: a[k] }));
      };
      const sunward = (poly, lo) => {                       // a closed polygon clipped to x ≥ lo (Sutherland–Hodgman)
        const out = [];
        let prev = poly[poly.length - 1];
        for (const p of poly) {
          if ((p[0] >= lo) !== (prev[0] >= lo)) { const f = (lo - prev[0]) / (p[0] - prev[0]); out.push([0, 1, 2].map(i => prev[i] + (p[i] - prev[i]) * f)); }
          if (p[0] >= lo) out.push(p);
          prev = p;
        }
        return out;
      };
      const poly = (pts) => { pts.forEach((p, i) => { const q = P.pt(p); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); };

      // the Sun at its size from Mercury (959.63″ / r: 0.57° at aphelion, 0.87° at perihelion) and the Earth in the sky
      const sunQ = P.sky([1, 0, 0]);
      if (sunQ) {
        const r = Math.max(2.5, P.focal * Math.tan(0.0046524 / Math.max(0.1, sc.sunDistance))), m = r * 8;
        if (sunQ[0] > -m && sunQ[0] < P.W + m && sunQ[1] > -m && sunQ[1] < P.H + m && !P.onEarthDisc(sunQ)) {
          drawSkySun(ctx, { q: sunQ, r });
          text(ctx, "☀ Sun", sunQ[0], sunQ[1] + Math.max(12, 3 * r) + 6, mono(10, 600), "#FFE08A");
        }
      }
      const eq = P.sky(sc.earthDir);
      if (eq && eq[0] > -40 && eq[0] < P.W + 40 && eq[1] > -40 && eq[1] < P.H + 40 && !P.onEarthDisc(eq)) {
        circle(ctx, eq[0], eq[1], 7, rgba(HGC.earth, 0.14)); circle(ctx, eq[0], eq[1], 2.4, rgba(HGC.earth));
        text(ctx, "⊕ Earth", eq[0] + 10, eq[1] - 5, mono(10, 600), rgba(HGC.earth), "left");
        text(ctx, `${sc.earthDistance.toFixed(2)} AU · ${(sc.earthDistance * HG.AU_KM / HG.C_KM_S / 60).toFixed(1)} light-min`, eq[0] + 10, eq[1] + 7, mono(9), rgba(HGC.earth, 0.6), "left");
      }
      // the magnetosheath and the magnetosphere, filled in the plane through the dipole and faded down the tail
      if (show.hgBS && show.hgMP) for (const ps of passes(0.20)) {
        if (!(ps.alpha > 0.002)) continue;
        ctx.beginPath(); poly(sunward(sc.bs.loop, ps.lo)); poly(sunward(sc.mp.loop, ps.lo));
        ctx.fillStyle = rgba(0x2a4a6e, ps.alpha); ctx.fill("evenodd");
      }
      if (show.hgMP) for (const ps of passes(0.20)) {
        if (!(ps.alpha > 0.002)) continue;
        ctx.beginPath(); poly(sunward(sc.mp.loop, ps.lo)); ctx.fillStyle = rgba(0x14365f, ps.alpha); ctx.fill();
      }
      mercuryGlobe(ctx, dpr, sc);
      // the names placed so far: the card's box first (then the equator's, the craft's and the boundaries')
      const taken = overScene().slice(), inset = 28, over = (x) => taken.some(t => x[0] < t[2] && x[2] > t[0] && x[1] < t[3] && x[3] > t[1]);
      if (mercuryBox && !mercuryBox.hidden) { const cr = cv.getBoundingClientRect(); for (const el of mercuryBox.children) { const rb = el.getBoundingClientRect(); if (rb.width) taken.push([rb.left - cr.left, rb.top - cr.top, rb.right - cr.left, rb.bottom - cr.top]); } }
      taken.push([0, P.H - 84, 150, P.H]);                  // the axes and the ruler's corner
      // the magnetic equator, dotted on the visible face. A circle at z = Z_d projects with an axis ratio of |toward.z|:
      // seen down the spin axis (Top · XY) it lies on the limb and read as a dashed outline of the planet (a user's
      // report to Helios, 2026-11-05), so it fades in as the view leaves the axis
      const open = 1 - Math.abs(P.basis.toward[2]);
      if (show.hgEq && open > 0.1) {
        const a = 0.55 * Math.min(1, (open - 0.1) / 0.3), facing = (p) => dot(p, P.basis.toward) > 0.02;
        ctx.beginPath();
        let pen = false, tip = null;
        for (const p of sc.magEquator) {
          if (!facing(p)) { pen = false; continue; }
          const q = P.pt(p);
          if (pen) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); pen = true; }
          if (!tip || q[0] > tip[0]) tip = q;
        }
        stroke(ctx, rgba(HGC.equator, a), 0.9, [2, 3]);
        const lab = tip && [tip[0] + 6, tip[1] - 7, tip[0] + 152, tip[1] + 7];
        if (lab && lab[2] < P.W - 8 && !over(lab)) { text(ctx, "magnetic equator · 11.3° N", tip[0] + 6, tip[1], mono(9), rgba(HGC.equator, Math.min(1, a * 1.4)), "left"); taken.push(lab); }
      }
      // the outlines over the globe, then their meridians and rings as the view tilts
      if (show.hgBS) fadedStroke(sc.bs.loop, HGC.bs, 0.5, 1, [5, 4]);
      if (show.hgMP) for (const [wd, a] of [[6, 0.10], [3, 0.22], [1.2, 0.85]]) fadedStroke(sc.mp.loop, HGC.mp, a, wd);
      const vis = Math.abs(Math.sin(P.tilt));
      if (vis > 0.02) for (const [W_, col, a, dash, on] of [[sc.bs, HGC.bs, 0.24 * vis, [4, 4], show.hgBS], [sc.mp, HGC.mpWire, 0.30 * vis, null, show.hgMP]]) {
        if (!on) continue;
        for (const m of W_.meridians) fadedStroke(m, col, a, 0.7, dash);
        for (const rg of W_.rings) { const f = fadeA(rg.x); if (f > 0.02) { trail(rg.pts); stroke(ctx, rgba(col, a * 0.7 * f), 0.7, dash); } }
      }
      if (show.hgOrb) {
        for (const run of sc.messengerPath) { trail(run); stroke(ctx, rgba(HGC.messenger, 0.7), 1.2); }
        for (const run of sc.bepiOrbit) { trail(run); stroke(ctx, rgba(HGC.bepi, 0.7), 1.1); }
      }
      // the craft and their names, then the boundaries'
      const craft = [];
      if (sc.bepi) craft.push({ c: sc.bepi, name: sc.bepi.name, color: HGC.bepi,
        what: `${Math.round(sc.bepi.alt).toLocaleString("en-US")} km above the surface · JPL Horizons${sc.bepi.predicted ? ", ESA's predicted trajectory" : ""}`,
        act: () => say("BepiColombo's window is in the Helios app. ESA has not yet released BepiColombo's data from Mercury.") });
      if (sc.messenger) craft.push({ c: sc.messenger, name: "MESSENGER", color: HGC.messenger,
        what: `${Math.round(sc.messenger.alt).toLocaleString("en-US")} km above the surface · ${sc.messenger.source === "pds" ? "the PDS trajectory · open its MAG and FIPS data at this moment" : "JPL Horizons"}`,
        act: () => { if (!(o.onOther && o.onOther("MESSENGER", time))) say("In Helios, this opens MESSENGER's MAG and FIPS data."); } });
      for (const k of craft) {
        const p = k.c.pos, q = P.pt(p), behind = hidden(p);
        if (q[0] < -20 || q[0] > P.W + 20 || q[1] < -20 || q[1] > P.H + 20) continue;
        const ring = { kind: "mercury", name: k.name, title: behind ? `${k.name} (behind Mercury) · ${k.what}` : `${k.name} · ${k.what}`, act: behind ? null : k.act };
        if (behind) { ctx.beginPath(); ctx.arc(q[0], q[1], 5, 0, TAU); stroke(ctx, rgba(k.color, 0.55), 1, [2, 2]); }
        else {
          const lit = hover && hover.ring && hover.ring.name === k.name;
          circle(ctx, q[0], q[1], 3.5, rgba(DS.screenAlt)); circle(ctx, q[0], q[1], 2.3, rgba(k.color));
          ctx.beginPath(); ctx.arc(q[0], q[1], 7.5, 0, TAU); stroke(ctx, rgba(k.color, lit ? 1 : 0.85), lit ? 2 : 1.3);
        }
        mercuryHits.push({ q, r: 14, ring });
        taken.push([q[0] - 9, q[1] - 9, q[0] + 9, q[1] + 9]);
      }
      for (const k of craft) {
        const p = k.c.pos, q = P.pt(p), behind = hidden(p);
        if (q[0] < -20 || q[0] > P.W + 20 || q[1] < -20 || q[1] > P.H + 20) continue;
        const str = behind ? `${k.name} (behind Mercury)` : k.name, font = behind ? mono(9, 600) : mono(10, 700);
        ctx.font = font;
        const wd = ctx.measureText(str).width + 4, ht = 13;
        const spots = [[12, 0, 1], [11, 11, 1], [11, -11, 1], [-12, 0, 0], [-11, 11, 0], [-11, -11, 0]];
        const boxAt = (sp) => [sp[2] ? q[0] + sp[0] : q[0] + sp[0] - wd, q[1] + sp[1] - ht / 2, sp[2] ? q[0] + sp[0] + wd : q[0] + sp[0], q[1] + sp[1] + ht / 2];
        const sp = spots.find(x => !over(boxAt(x))) || spots[1];
        text(ctx, str, q[0] + sp[0], q[1] + sp[1], font, rgba(k.color, behind ? 0.7 : 1), sp[2] ? "left" : "right", true);
        taken.push(boxAt(sp));
      }
      // the names along the outlines, each turned with its curve and kept clear of those already placed and of the globe
      const boxOf = (p, ang, halfW) => { const w2 = 2 * halfW, h2 = 16, bw = Math.abs(Math.cos(ang)) * w2 + Math.abs(Math.sin(ang)) * h2, bh = Math.abs(Math.sin(ang)) * w2 + Math.abs(Math.cos(ang)) * h2; return [p[0] - bw / 2, p[1] - bh / 2, p[0] + bw / 2, p[1] + bh / 2]; };
      const offGlobe = (x) => { const e = P.earth; return Math.hypot(clamp(e[0], x[0], x[2]) - e[0], clamp(e[1], x[1], x[3]) - e[1]) > P.scale; };
      const labelAlong = (pts, str, color, frac) => {
        const n = pts.length;
        if (n <= 8) return;
        const halfW = str.length * 2.9 + 6, want = clamp(Math.floor(frac * (n - 1)), 0, n - 1);
        const angle = (k) => { const a = P.pt(pts[k]), e = P.pt(pts[Math.min(n - 1, k + 6)]); let g = Math.atan2(e[1] - a[1], e[0] - a[0]); if (g > Math.PI / 2) g -= Math.PI; if (g < -Math.PI / 2) g += Math.PI; return g; };
        const ok = (k) => { const q = P.pt(pts[k]); if (!(q[0] > inset && q[0] < P.W - inset && q[1] > inset + 40 + (P.top || 0) && q[1] < P.H - inset) || hidden(pts[k])) return false; const x = boxOf(q, angle(k), halfW); return offGlobe(x) && !over(x); };
        let i = ok(want) ? want : -1;
        for (let dd = 1; i < 0 && dd < n; dd++) { if (want + dd < n && ok(want + dd)) i = want + dd; else if (want - dd >= 0 && ok(want - dd)) i = want - dd; }
        if (i < 0) return;
        const q = P.pt(pts[i]), g = angle(i);
        ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(g); text(ctx, str, 0, -5, mono(9), color); ctx.restore();
        taken.push(boxOf(q, g, halfW));
      };
      if (show.hgMP) labelAlong(sc.mp.loop, "MAGNETOPAUSE", rgba(HGC.mpWire, 0.9), 0.30);
      if (show.hgBS) labelAlong(sc.bs.loop, "BOW SHOCK", rgba(0x34d27b, 0.85), 0.265);
      if (show.hgBS && show.hgMP) labelAlong(sc.sheathMid, "magnetosheath", rgba(0x5b8cff, 0.6), 0.74);
      const tail = [-2.6 * Math.cos(sc.chi), 2.6 * Math.sin(sc.chi), HG.ZD];
      if (show.hgMP && !hidden(tail)) {
        const q = P.pt(tail), x = [q[0] - 34, q[1] - 7, q[0] + 34, q[1] + 7];
        if (offGlobe(x) && !over(x)) text(ctx, "magnetotail", q[0], q[1], mono(9), "rgba(255,255,255,0.32)");
      }
      const tableWait = /^Loading BepiColombo/.test(sc.bepiNote || "") || /^Loading MESSENGER's flyby/.test(sc.messengerNote || "");
      if (!HG.ready && (mercuryFailed || tableWait)) text(ctx, mercuryFailed ? "The spacecraft table could not be loaded." : "Loading the spacecraft table…", P.W / 2, (P.top || 0) + 30, mono(10), "rgba(255,255,255,0.6)");
      mercuryCardUpdate(sc);
    }
    function mercuryCardUpdate(sc) {
      if (!mercuryBox) return;
      const set = (sel, html) => { const el = mercuryBox.querySelector(sel); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } };
      const lightMin = sc.earthDistance * HG.AU_KM / HG.C_KM_S / 60, ss = sc.subsolar;
      set(".jc-t", `${new Date(sc.ms).toISOString().slice(0, 16).replace("T", " ")} UTC`);
      set(".jc-a", `<p>${sc.sunDistance.toFixed(3)} AU from the Sun. Earth is ${sc.earthDistance.toFixed(2)} AU away, ${lightMin.toFixed(1)} light-minutes.</p>` +
        `<p title="TAA is Mercury's true anomaly: 0° at perihelion (0.31 AU) and 180° at aphelion (0.47 AU). The subsolar point is planetocentric, in east longitude.">TAA ${sc.taa.toFixed(0)}° · subsolar ${Math.abs(ss.lat).toFixed(1)}°${ss.lat >= 0 ? "N" : "S"} ${ss.lon.toFixed(1)}°E</p>`);
      const line = (name, c, src) => `<p title="The altitude is the distance from Mercury's center less 2,440 km. Position: ${src}.">${name} ${Math.round(c.alt).toLocaleString("en-US")} km above the surface${c.predicted ? " (predicted)" : ""}</p>`;
      let m = "";
      if (sc.messenger) m += line("MESSENGER", sc.messenger, sc.messenger.source === "pds" ? "the PDS trajectory, through CDPP/AMDA" : "JPL Horizons, from the page's table");
      else if (sc.messengerNote) m += `<p class="jc-d">${sc.messengerNote}</p>`;
      if (sc.bepi) m += line(sc.bepi.name, sc.bepi, sc.bepi.predicted ? `JPL Horizons, from the page's table. After ${sc.bepi.fit} it is ESA's predicted trajectory` : "JPL Horizons, from the page's table") + (sc.mioNote ? `<p class="jc-d">${sc.mioNote}</p>` : "");
      else if (sc.bepiNote) m += `<p class="jc-d">${sc.bepiNote}</p>`;
      if (mercuryFailed) m += `<p class="jc-d">The page's spacecraft table could not be loaded.</p>`;
      set(".jc-m", m);
      const md = sc.model, why = `Magnetopause: ${md.mpCite}. Bow shock: ${md.bsCite}. Both are surfaces of revolution about the dipole's axis, turned into the wind by Mercury's orbital motion.`;
      set(".jc-b", `<p title="${why}">Magnetopause ${sc.standoff.mp.toFixed(2)} R☿ and bow shock ${sc.standoff.bs.toFixed(2)} R☿ from the dipole at the nose</p>` +
        `<p title="The aberration is atan(v / 400 km/s), with v Mercury's speed across the Sun line (KT14's rule).">Aberration ${(sc.chi / DEG).toFixed(1)}° · Mercury moves ${sc.vt.toFixed(1)} km/s across the Sun line</p>` +
        `<p class="jc-d">No solar wind measurement is used. ${md.id === "kt14" ? "KT14 sets the magnetopause by Mercury's distance from the Sun." : "The boundaries are averages over many crossings."} Helios draws them the same way.</p>`);
    }

    // ── the LEO rung: the Earth at true size, Earth-fixed and north up, the all-sky imagers on it and the oval ──
    const STARKOV = [
      [[-0.07, -10.06, -4.44, -3.77, -6.61, 6.37, -4.48], [24.54, 19.83, 7.47, 7.90, 10.17, -1.10, 10.16],
       [-12.53, -9.33, -3.01, -4.73, -5.80, 0.34, -5.87], [2.15, 1.24, 0.25, 0.91, 1.19, -0.38, 0.98]],
      [[1.61, -9.59, -12.07, -6.56, -2.22, -23.98, -20.07], [23.21, 17.78, 17.49, 11.44, 1.50, 42.79, 36.67],
       [-10.97, -7.20, -7.96, -6.73, -0.58, -26.96, -24.20], [2.03, 0.96, 1.15, 1.31, 0.08, 5.56, 5.11]],
      [[3.44, -2.41, -0.74, -2.12, -1.68, 8.69, 8.61], [29.77, 7.89, 3.94, 3.24, -2.48, -20.73, -5.34],            // the diffuse aurora's edge
       [-16.38, -4.32, -3.09, -1.67, 1.58, 13.03, -1.36], [3.35, 0.87, 0.72, 0.31, -0.28, -2.14, 0.76]],
    ];
    const AL_LIMIT = [10, 780];                             // the |AL| the curves are used over [nT]
    function starkovColat(m, t, kp, alNT) {                 // Starkov (1994), Sigernes et al. (2011)'s coefficients
      const k = clamp(kp, 0, 9), al = alNT != null && isFinite(alNT) ? alNT : 18 - 12.3 * k + 27.2 * k * k - 2.0 * k * k * k;
      const x = Math.log10(clamp(Math.abs(al), ...AL_LIMIT)), p = [1, x, x * x, x * x * x], c = new Array(7).fill(0);
      for (let j = 0; j < 7; j++) for (let i = 0; i < 4; i++) c[j] += STARKOV[m][i][j] * p[i];
      return c[0] + c[1] * Math.cos(15 * (t + c[4]) * DEG) + c[2] * Math.cos(15 * (2 * t + c[5]) * DEG) + c[3] * Math.cos(15 * (3 * t + c[6]) * DEG);
    }
    // The view goes by the UTC minute on show, which the time bar carries away from the moment loaded and past 00 UT
    // (js/hso-live.js: S.stationsOn, S.ovalAt; a scene without them has one day's stations and one oval).
    const DAY = 864e5, hhmmOf = (ms) => new Date(ms).toISOString().slice(11, 16), dateOf = (ms) => new Date(ms).toISOString().slice(0, 10);
    /** The all-sky stations of the UTC day holding ms: { day, list, listed, nets, waiting, open }. */
    function stationsOn(ms) {
      if (through.passing && S.stationsHeld) return S.stationsHeld(ms);   // (as far as they are known: asks nothing)
      return S.stationsOn ? S.stationsOn(ms) : { day: S.asiDay ?? (o.epochMs ? Math.floor(ms / DAY) * DAY : null), list: S.asi, listed: S.asiListed || null, waiting: [], open: false,
                                                 nets: S.asiNets || NETS_ALL.filter(k => S.asi.some(s => (s.inService || s.nets).includes(k))) };
    }
    /** What sizes the oval at the minute on show: { al, kp, from, kpFrom }, and `used`: the |AL| the curves are drawn at where
     *  the model's limit applies, else null. */
    function ovalNow() {
      const x = S.ovalAt && o.epochMs ? S.ovalAt(o.epochMs(time)) : { al: S.al ?? null, kp: S.kp ?? 2, from: null, kpFrom: S.kpSrc };
      const u = x.al == null ? null : clamp(Math.abs(x.al), ...AL_LIMIT);
      return Object.assign({}, x, { used: u === null || u === Math.abs(x.al) ? null : u });
    }
    const nT = (v) => `${v < 0 ? "−" : ""}${Math.abs(v)} nT`;
    // as last drawn: the day's stations, and the pictures in the mosaic (site → network; null with no sky pictures on)
    let leoDay = null, skyShown = null;
    window.addEventListener("hso-stations", () => { if (rung === "leo") request(); });   // a day's listings came, or are due again
    // ── what comes after the view has opened (hso-live.js OPEN_BY): spacecraft, the solar wind, Kp and AL. The time and the way the view is turned stay. ──
    /** The spacecraft of the scene changed. The Magnetosphere view widens to MMS's orbit, once and eased; not under a visitor who has zoomed or panned it: it
     *  is framed on what it was until the zoom is given back (resetZoom). */
    function craftCame() {
      const was = held || box, r = earthR();
      fit(); newSeeds();
      const wider = ["minX", "maxX", "minY", "maxY"].some(k => box[k] !== was[k]);
      held = wider && P && !zoomIdentity("mag") ? was : null;
      if (P && !calm()) {
        if (wider && !held && rung === "mag") zoomFrom = { scale: P.scale, c: P.c, t0: performance.now() };
        if (Math.abs(earthRE - r) > 1e-6) earthFrom = { r, t0: performance.now() };
      }
      cardsAgain(); request();
    }
    window.addEventListener("hso-fleet", craftCame);
    /** A wind comes: from an assumed one the boundaries go to it, and do not jump (settling). */
    function windCame() { if (G && !(G.w.n > 0 && G.w.v > 0) && !calm() && !through.passing) settle = performance.now(); }
    window.addEventListener("hso-wind", () => {
      windCame(); winds = Winds(o.omni); G = null; cardsAgain(); request();
    });
    /** The two cards of the pointer, where one is open, on the new data. */
    function cardsAgain() {
      if (!P) return;
      if (!card.hidden && !card.classList.contains("st")) showCard(hoverAt && nearestOrbit(...hoverAt));
      if (craftCard && !craftCard.hidden && carded) showCraftCard(...carded);
    }
    const leoCv = document.createElement("canvas");
    let leoCache = null, stationMarks = [], dragging = false, legendLinks = [];   // legendLinks: the LEO legend's links, {x, y, w, h, url}
    // While zoom steps are arriving (a wheel, a pinch, the eased reset) the globe is drawn as it is while dragged: at
    // screen-point resolution, from the 4K map. The full-resolution picture, and the tiles, come 180 ms after the last
    // step. (Each step used to redraw up to 2 MP with the tile lookup: zooming stuttered, user report 2026-12-18.)
    let zooming = 0;
    const zoomQuick = (ms = 180) => {
      if (rung !== "leo" && !through.on) return;           // [zoom] (the Magnetosphere view's Earth gets as large)
      clearTimeout(zooming);
      zooming = setTimeout(() => { zooming = 0; request(); }, ms);
    };
    const UC_HOME = "https://data.phys.ucalgary.ca/", UC_LIVE = "https://aurorax.space/realtimeViewer";
    // The LEO globe's finer map (4096 × 2048: NASA Blue Marble: Next Generation, August 2004, its tones moved to the small
    // map's). Asked for the first time the LEO globe is drawn, and not on a small or low-memory device: decoded it is 33 MB. On a phone
    // it is asked for once the globe is zoomed in so far that the small map is stretched, with the finer map of the city lights: the whole globe,
    // up to 300 points in radius there (the sheet hidden), shows little more than the small one has. On a phone and an iPad it stays on the graphics card alone.
    const HAND = window.HsoDevice || {};
    let texFine = null, texFineAsked = false;
    /** Whether the screen shows more than the small maps have; r: the globe's radius in pixels of the canvas. */
    const finer = (r) => !((navigator.deviceMemory || 8) < 4 || (HAND.hand && HAND.saving())) && (HAND.phone ? r > 1.9 * 2048 / TAU : Math.max(screen.width, screen.height) >= 900);
    function askFineMap(r) {
      if (texFineAsked || !(HAND.phone ? finer(r) : true)) return;
      texFineAsked = true;
      if (!finer(r)) return;
      mapOf("assets/img/earth-equirect-4k.jpg", { tries: 3, wait: Infinity, keep: !HAND.hand }).then((T) => { texFine = T; leoCache = null; request(); }, noMap);
    }
    /** The graphics card has the maps: a phone and an iPad let their own copy of the fine one go. Lost with the card, it is asked for again. */
    const fineOnCard = () => { if (HAND.hand && texFine && globeGL.has(texFine)) texFine.d = null; };
    const fineLost = () => { if (texFine && !texFine.d) { texFine = null; texFineAsked = false; } };
    // Deep zoom: the same map at its full 1-arcminute grid (21600 × 10800, about 1.9 km a pixel), toned like the 4K map,
    // as 512 tiles of 675 px (11.25°) in assets/img/earth-tiles/RR-CC.jpg. Once the 4K map is magnified, the tiles under
    // the view are fetched (at most 6 at a time) and the globe is drawn from them; a pixel whose tiles have not come
    // yet takes the 4K map. At most 48 tiles are kept (about 87 MB decoded), the least recently used going first. At the
    // LEO view's 8× the window covers about 20 tiles.
    // (A phone keeps 24 and an iPad 36, and both let all of them go half a minute after they were last drawn from.)
    const DT = 675, DCOLS = 32, DROWS = 16, DW = DT * DCOLS, DH = DT * DROWS, DKEEP = HAND.phone ? 24 : HAND.hand ? 36 : 48, DMAX = HAND.phone ? 24 : 36;
    const detail = new Array(DCOLS * DROWS).fill(null), detailUsed = new Int32Array(DCOLS * DROWS);
    let detailAsked = new Set(), detailInFlight = 0, detailGen = 0, detailTick = 0, detailRest = 0;
    const dropDetail = () => { detail.fill(null); detailAsked.clear(); detailQueue.length = 0; leoCache = null; };
    const detailQueue = [], detailMissed = new Map();
    /** A tile that did not come, or could not be read, may be asked for again by the next drawing: three times in all. */
    const tileMissed = (k) => { const n = (detailMissed.get(k) || 0) + 1; detailMissed.set(k, n); if (n < 3) { detailAsked.delete(k); setTimeout(() => { leoCache = null; request(); }, 1500 * n); } };
    function pumpDetail() {
      while (detailInFlight < 6 && detailQueue.length) {
        const k = detailQueue.shift();
        if (detail[k]) continue;
        detailInFlight++;
        const im = new Image();
        im.onload = () => {
          detailInFlight--;
          try {
            const c = document.createElement("canvas"); c.width = DT; c.height = DT;
            const g = c.getContext("2d"); g.drawImage(im, 0, 0);
            detail[k] = g.getImageData(0, 0, DT, DT).data;
            detailUsed[k] = ++detailTick;
            const held = [];
            for (let i = 0; i < detail.length; i++) if (detail[i]) held.push(i);
            if (held.length > DKEEP) {
              held.sort((a, b) => detailUsed[a] - detailUsed[b]);
              for (const i of held.slice(0, held.length - DKEEP)) { detail[i] = null; detailAsked.delete(i); }
            }
            detailGen++; leoCache = null; request();
          } catch (e) { tileMissed(k); }                      // (as js/stage-wait.js pixels)
          pumpDetail();
        };
        im.onerror = () => { detailInFlight--; tileMissed(k); pumpDetail(); };
        im.src = `assets/img/earth-tiles/${String(Math.floor(k / DCOLS)).padStart(2, "0")}-${String(k % DCOLS).padStart(2, "0")}.jpg`;
      }
    }
    /** The tiles under the window, from a 25 × 25 grid of its points on the disc (none when more than DMAX: the view is
     *  wide enough for the 4K map). Asks for the missing ones; returns whether the tile map is to be used. */
    function wantDetail(x0, y0, w, h, e, r, b, axis, prime, east) {
      if (!finer(Infinity)) return false;                  // as the 4K map
      const need = new Set();
      for (let j = 0; j <= 24; j++) for (let i = 0; i <= 24; i++) {
        const u = (x0 + w * i / 24 - e[0]) / r, v = (y0 + h * j / 24 - e[1]) / r, rr = u * u + v * v;
        if (rr > 1) continue;
        const wz = Math.sqrt(1 - rr);
        const n0 = u * b.right[0] + v * b.down[0] + wz * b.toward[0], n1 = u * b.right[1] + v * b.down[1] + wz * b.toward[1], n2 = u * b.right[2] + v * b.down[2] + wz * b.toward[2];
        const lat = Math.asin(clamp(n0 * axis[0] + n1 * axis[1] + n2 * axis[2], -1, 1));
        const lon = Math.atan2(n0 * east[0] + n1 * east[1] + n2 * east[2], n0 * prime[0] + n1 * prime[1] + n2 * prime[2]);
        const row = clamp(Math.floor((Math.PI / 2 - lat) / Math.PI * DROWS), 0, DROWS - 1), col = clamp(Math.floor((lon + Math.PI) / TAU * DCOLS), 0, DCOLS - 1);
        need.add(row * DCOLS + col);
        if (need.size > DMAX) return false;
      }
      for (const k of need) {
        detailUsed[k] = ++detailTick;
        if (!detail[k] && !detailAsked.has(k)) { detailAsked.add(k); detailQueue.push(k); }
      }
      if (HAND.hand) { clearTimeout(detailRest); detailRest = setTimeout(dropDetail, 30e3); }   // (the present is drawn every 15 s)
      pumpDetail();
      return need.size > 0;
    }
    // The part of the LEO globe that is on the canvas, drawn at the screen's own pixels (globeImage draws the whole disc,
    // which a zoomed view would have to stretch). x0, y0, w, h: the window [CSS px]; res: canvas pixels per CSS px;
    // smooth: blend the four nearest map pixels (the map is magnified once zoomed in), else take the nearest.
    function globeWindow(cvs, x0, y0, w, h, res, e, r, b, axis, prime, east, T, night, smooth, D) {
      const cw = Math.max(1, Math.round(w * res)), ch = Math.max(1, Math.round(h * res));
      cvs.width = cw; cvs.height = ch;
      const gc = cvs.getContext("2d"), img = gc.createImageData(cw, ch), d = img.data, td = T.d, tw = T.w, th = T.h, rp = r * res;
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
        const u = (x0 + (x + 0.5) / res - e[0]) / r, v = (y0 + (y + 0.5) / res - e[1]) / r, rr = u * u + v * v;
        if (rr > 1) continue;
        const wz = Math.sqrt(1 - rr);
        const n0 = u * b.right[0] + v * b.down[0] + wz * b.toward[0], n1 = u * b.right[1] + v * b.down[1] + wz * b.toward[1], n2 = u * b.right[2] + v * b.down[2] + wz * b.toward[2];
        const lat = Math.asin(clamp(n0 * axis[0] + n1 * axis[1] + n2 * axis[2], -1, 1));
        const lon = Math.atan2(n0 * east[0] + n1 * east[1] + n2 * east[2], n0 * prime[0] + n1 * prime[1] + n2 * prime[2]);
        let mr, mg, mb, got = false;
        if (D) {
          // the tile map, its four nearest pixels blended (each may sit in another tile); else the 4K map below
          const gx = (lon + Math.PI) / TAU * DW - 0.5, gy = (Math.PI / 2 - lat) / Math.PI * DH - 0.5, xf = Math.floor(gx), yf = Math.floor(gy), tx = gx - xf, ty = gy - yf;
          const xa = ((xf % DW) + DW) % DW, xb = (xa + 1) % DW, ya = clamp(yf, 0, DH - 1), yb = clamp(yf + 1, 0, DH - 1);
          const ra = (ya / DT) | 0, rb = (yb / DT) | 0, ca = (xa / DT) | 0, cb2 = (xb / DT) | 0;
          const t00 = D[ra * DCOLS + ca], t10 = D[ra * DCOLS + cb2], t01 = D[rb * DCOLS + ca], t11 = D[rb * DCOLS + cb2];
          if (t00 && t10 && t01 && t11) {
            const ia = 4 * ((ya - ra * DT) * DT + (xa - ca * DT)), ib = 4 * ((ya - ra * DT) * DT + (xb - cb2 * DT));
            const ic = 4 * ((yb - rb * DT) * DT + (xa - ca * DT)), id = 4 * ((yb - rb * DT) * DT + (xb - cb2 * DT));
            const a = (1 - tx) * (1 - ty), bq = tx * (1 - ty), c = (1 - tx) * ty, dq = tx * ty;
            mr = t00[ia] * a + t10[ib] * bq + t01[ic] * c + t11[id] * dq;
            mg = t00[ia + 1] * a + t10[ib + 1] * bq + t01[ic + 1] * c + t11[id + 1] * dq;
            mb = t00[ia + 2] * a + t10[ib + 2] * bq + t01[ic + 2] * c + t11[id + 2] * dq;
            got = true;
          }
        }
        if (!got && smooth) {
          const fx = (lon + Math.PI) / TAU * tw - 0.5, fy = (Math.PI / 2 - lat) / Math.PI * th - 0.5, xf = Math.floor(fx), yf = Math.floor(fy), tx = fx - xf, ty = fy - yf;
          const xa = ((xf % tw) + tw) % tw, xb = (xa + 1) % tw, ya = clamp(yf, 0, th - 1), yb = clamp(yf + 1, 0, th - 1);   // longitude wraps, latitude clamps
          const k00 = 4 * (ya * tw + xa), k10 = 4 * (ya * tw + xb), k01 = 4 * (yb * tw + xa), k11 = 4 * (yb * tw + xb), a = (1 - tx) * (1 - ty), bq = tx * (1 - ty), c = (1 - tx) * ty, dq = tx * ty;
          mr = td[k00] * a + td[k10] * bq + td[k01] * c + td[k11] * dq; mg = td[k00 + 1] * a + td[k10 + 1] * bq + td[k01 + 1] * c + td[k11 + 1] * dq; mb = td[k00 + 2] * a + td[k10 + 2] * bq + td[k01 + 2] * c + td[k11 + 2] * dq;
        } else if (!got) {
          const k = 4 * (Math.min(th - 1, Math.floor((Math.PI / 2 - lat) / Math.PI * th)) * tw + Math.min(tw - 1, Math.floor((lon + Math.PI) / TAU * tw)));
          mr = td[k]; mg = td[k + 1]; mb = td[k + 2];
        }
        const lit = clamp((n0 + 0.10) / 0.35, 0, 1), shade = night + (1 - night) * lit;
        let cr = mr / 255 * shade, cg = mg / 255 * shade, cb = mb / 255 * shade;
        if (lit > 0.05 && night < 1) { const air = 0.35 * (1 - wz) * (1 - wz) * lit; cr += air * 0.35; cg += air * 0.55; cb += air; }
        const o2 = 4 * (y * cw + x);
        d[o2] = cr * 255; d[o2 + 1] = cg * 255; d[o2 + 2] = cb * 255;
        d[o2 + 3] = 255 * clamp((1 - Math.sqrt(rr)) * rp + 0.5, 0, 1);
      }
      gc.putImageData(img, 0, 0);
    }
    /** No sky pictures at a time that has none yet, or while the strip of time is being moved. */
    function skyRest() { skyNow = null; skyShown = null; return false; }
    /** What a layer needs to draw on the globe: its disc, the Earth-fixed axes of the view, and a place's point on it. */
    function leoView(e, r) {
      const M = frameAt("geo", time), B = earthFixed(P.basis);   // (while the view changes into another the camera is on its way: not leoCam's)
      return {
        W: P.W, H: P.H, e, r, time, zoom: leoCam.zoom, lat: Math.asin(clamp(B.toward[2], -1, 1)) / DEG, lon: Math.atan2(B.toward[1], B.toward[0]) / DEG, moving: leoMoving(), passing: through.passing,
        right: B.right, down: B.down, toward: B.toward,
        sun: [M[0], M[1], M[2]],                             // the Sun's direction in GEO (GSE's X̂ through the frame's transpose)
        sm: frameAt("sm", time), geo: M,
        at(lat, lon, lift = 1) {
          const a = lat * DEG, b = lon * DEG, c = Math.cos(a), p = [c * Math.cos(b), c * Math.sin(b), Math.sin(a)];
          return [e[0] + r * lift * dot(p, this.right), e[1] + r * lift * dot(p, this.down), dot(p, this.toward)];
        },
        sunElev(lat, lon) { const a = lat * DEG, b = lon * DEG, c = Math.cos(a); return Math.asin(clamp(c * Math.cos(b) * this.sun[0] + c * Math.sin(b) * this.sun[1] + Math.sin(a) * this.sun[2], -1, 1)) / DEG; },
      };
    }
    /** The place on the ground under a point of the figure, or null off the globe. */
    function groundAt(x, y) {
      if (!P || rung !== "leo") return null;
      const u = (x - P.earth[0]) / P.scale, v = (y - P.earth[1]) / P.scale, rr = u * u + v * v;
      if (rr >= 1) return null;
      const B = P.basis, w = Math.sqrt(1 - rr), M = frameAt("geo", time), p = [0, 1, 2].map(i => B.right[i] * u + B.down[i] * v + B.toward[i] * w);
      const g = [0, 1, 2].map(c => M[c] * p[0] + M[3 + c] * p[1] + M[6 + c] * p[2]);
      return { lat: Math.asin(clamp(g[2], -1, 1)) / DEG, lon: Math.atan2(g[1], g[0]) / DEG };
    }
    // the station card's: the footpoints each camera sees (drawFeet), and the card's last contents
    let feetNotes = new Map(), stationKey = "";
    // ── the Earth as a lit globe, one for every view: drawn by the graphics card (js/globe-gl.js) with the light of js/globe-light.js. At rest
    //    the LEO view draws it here instead where its picture needs the map's tiles; and so does every view in a browser without WebGL 2 ──
    const globeLight = window.GlobeLight ? GlobeLight.create({ onReady: request, mapOf }) : null;
    /** The Sun's direction (GSE +X) on the camera's axes: right, down, toward. */
    const sunOn = (b) => [b.right[0], b.down[0], b.toward[0]];
    /** The camera's axes in the Earth's own frame (GEO). */
    const earthFixed = (b) => { const M = frameAt("geo", time), fix = (v) => [0, 1, 2].map(j => M[j] * v[0] + M[3 + j] * v[1] + M[6 + j] * v[2]); return { right: fix(b.right), down: fix(b.down), toward: fix(b.toward) }; };
    const lampsOn = () => show.cityLights !== false;
    let globeGL = null, globeT = 0;                         // js/globe-gl.js; made with the zoom, further down
    let stationLift = 1;                                    // [zoom] how far from the Earth's center the stations' marks are drawn [R_E]
    /** The globe from the graphics card, r px about e, with the lit air off its limb where `leo` (the other views have a glow of their own about it).
     *  In those views it takes on LEO's city lights and warm terminator as it grows to LEO's size. False: not to be had. */
    function cardGlobe(ctx, dpr, e, r, leo) {
      if (!globeGL || !globeGL.ready) return false;
      const m = (leo ? GlobeLight.REACH : 1) * r + 1, x0 = Math.max(0, Math.floor(e[0] - m)), y0 = Math.max(0, Math.floor(e[1] - m)), w = Math.min(P.W, Math.ceil(e[0] + m)) - x0, h = Math.min(P.H, Math.ceil(e[1] + m)) - y0;
      if (w <= 0 || h <= 0) return true;                    // (nothing of it is on the figure)
      const res = Math.min(dpr, 2, Math.sqrt((leoMoving() || through.passing ? 2.5e6 : 6e6) / (w * h))), cw = Math.ceil(w * res), ch = Math.ceil(h * res), u = leo ? 1 : clamp((r - 60) / 160, 0, 1);
      const c = globeGL.draw({ w: cw, h: ch, x: (e[0] - x0) * res, y: (e[1] - y0) * res, r: r * res, b: P.basis, F: earthFrame(), near: u * u * (3 - 2 * u), lamps: lampsOn(), halo: !!leo });
      if (!c) return false;
      ctx.drawImage(c, 0, 0, cw, ch, x0, y0, cw / res, ch / res);
      return true;
    }
    /** The Earth's map goes to the graphics card: the small one at once, the 4K one and the city lights once nothing has moved for a while. */
    function globeReady() {
      if (!globeGL || !tex || globeT) return;
      if (!globeGL.ready) globeGL.prepare(tex);
      if (globeGL.has(texFine || tex, globeLight && globeLight.map)) return;
      globeT = setTimeout(() => { globeT = 0; if (through.passing || leoMoving()) globeReady(); else if (globeGL.prepare(texFine || tex, globeLight && globeLight.map)) { fineOnCard(); request(); } }, 600);
    }
    /** The LEO view's globe, r px about e. */
    function leoGlobe(ctx, dpr, e, r) {
      globeReady();
      // only the part of the disc on the canvas, at up to 2 MP (0.35 MP while the globe moves)
      const x0 = Math.max(0, Math.floor(e[0] - r - 1)), y0 = Math.max(0, Math.floor(e[1] - r - 1));
      const w = Math.min(P.W, Math.ceil(e[0] + r + 1)) - x0, h = Math.min(P.H, Math.ceil(e[1] + r + 1)) - y0;
      if (w <= 0 || h <= 0) return;
      const quick = leoMoving(), T = texFine && texFine.d ? texFine : tex, cap = quick ? 0.35e6 : 2e6;   // (0.6 MP in motion drew at 30 frames a second, 2026-12-18)
      const res = Math.min(quick ? 1 : Math.min(dpr, 2), Math.sqrt(cap / (w * h)));
      // the tile map once a 4K map pixel would cover more than about 1.3 screen pixels, and not while it moves
      const F = earthFrame(), sun = sunOn(P.basis);
      const useD = !quick && r * res > 1.3 * 4096 / TAU && wantDetail(x0, y0, w, h, e, r, P.basis, F.axis, F.prime, F.east);
      if (!useD && cardGlobe(ctx, dpr, e, r, true)) return;
      globeLight.halo(ctx, e, r, sun, quick);
      // The camera is fixed to the Earth: while the clock runs the map stays where it is on the disc, and only its light changes.
      const B = earthFixed(P.basis), box = [x0, y0, w, h];
      const key = [...box, r.toFixed(2), res.toFixed(3), T.w, quick ? 0 : 1, useD ? detailGen : -1, e[0].toFixed(2), e[1].toFixed(2), ...B.toward.concat(B.right).map(v => v.toFixed(5))].join("|");
      if (!leoCache || leoCache.key !== key) {
        if (quick) globeLight.quickMap({ cv: leoCv, box, res, e, r, b: P.basis, F, T });
        else globeWindow(leoCv, x0, y0, w, h, res, e, r, P.basis, F.axis, F.prime, F.east, T, 1, true, useD ? detail : null);
        leoCache = { key };
      }
      const lamps = lampsOn() ? globeLight.lights({ box, res: res * (quick ? 0.4 : 0.7), e, r, b: P.basis, F, key }) : null;
      ctx.drawImage(globeLight.apply({ base: leoCv, box, e, r, sun, lamps, quick, key }), x0, y0, w, h);
    }
    /** The magnetometers' key of a past moment: its place ("keyPlace") or itself ("drawKey"), clear of the Sun's mark at the limb. */
    function magKey(what) {
      const k = o.ground.key ? o.ground.key() : [12, 84]; if (!k) return null;
      const e = P.earth, r = P.scale, q = P.pt([1, 0, 0]), dx = q[0] - e[0], dy = q[1] - e[1], ln = Math.hypot(dx, dy), s = (d) => [e[0] + dx / ln * (r * 1.16 + d), e[1] + dy / ln * (r * 1.16 + d)];
      return ground[what](k[0], P.H - k[1], ln > r * 0.6 ? [s(-14), s(14)] : null);
    }
    function drawLEO(ctx, dpr) {
      const e = P.earth, r = P.scale, lift = 1 + 110 / 6371.2, ms = Math.min(o.epochMs ? o.epochMs(time) : 0, leoLayer ? leoLayer.newest() : Infinity);
      leoDay = stationsOn(ms);
      if (tex && globeLight) {
        if (!through.passing) { const px = r * Math.min(dpr, 2); askFineMap(px); if (lampsOn()) globeLight.want(!HAND.phone || finer(px)); }
        leoGlobe(ctx, dpr, e, r);
      } else circle(ctx, e[0], e[1], r, leoLayer ? "#0a1220" : "#1d3b66");   // until the map is here (the present looks at the night side)
      const at = o.epochMs ? o.epochMs(time) : 0;          // (the moment itself: the stations and their pictures stay those of the present where it lies ahead)
      if (ground) ground.begin({ ctx, dpr, W: P.W, H: P.H, ms: at, e, r, basis: P.basis, geo: frameAt("geo", time), zoom: leoCam.zoom, hovered: hover && hover.mag });   // GROUND
      if (air) air.begin(at);                              // GROUND
      if (weather) weather.begin(at);                      // WEATHER
      if (nature) nature.begin(at);                        // NATURE
      if (iono) iono.begin(at);                            // IONO
      // live: the all-sky mosaic over the map, under the oval and the marks (Helios lays it in the globe's own pass)
      // (the present: OVATION's forecast or the statistical oval as light, under the cameras' pictures)
      if (sats) sats.begin(at);                            // SATELLITES
      const layerView = (leoLayer || (weather && weather.on) || (nature && nature.on) || (iono && iono.on) || (sats && sats.on)) && leoView(e, r);
      if (weather && weather.on) weather.ground(ctx, layerView, dpr);   // WEATHER
      if (iono && iono.on) iono.ground(ctx, layerView, dpr);   // IONO
      if (nature && nature.on) nature.ground(ctx, layerView);   // NATURE: the tectonic plates' boundaries
      if (leoLayer) leoLayer.under(ctx, layerView, show.oval !== false);
      const mosaicOn = leoLayer && leoLayer.noSky() ? skyRest() : drawMosaic(ctx, dpr);
      if (weather && weather.on) ctx = weather.wind(layerView, dpr) || ctx;   // WEATHER: the trails move on a canvas of their own over all this; what follows lies on another over them
      if (globeLight) GlobeLight.rim(ctx, e, r, sunOn(P.basis), (a) => rgba(0x9fd0ff, a), 0.6, 0.26, 0.8);
      // the auroral oval at the minute's AL, or Kp, both hemispheres, in the dipole's own frame (off when the Aurora card
      // says Off or Observed)
      const SM = frameAt("sm", time), ov = ovalNow();
      if (show.oval !== false && !(leoLayer && leoLayer.forecast(time))) for (const sg of [1, -1]) {
        const edge = (m) => Array.from({ length: 97 }, (_, i) => {
          const t = i / 4, c = starkovColat(m, t, ov.kp, ov.al) * DEG, ph = (t - 12) * 15 * DEG;
          return mul(SM, [Math.sin(c) * Math.cos(ph), Math.sin(c) * Math.sin(ph), sg * Math.cos(c)]).map(v => v * lift);
        });
        // Helios's oval: a model, so faint white and not a camera's color. Its two edges, the diffuse aurora's edge dashed, and
        // the band between them, brighter toward its middle. With the sky pictures on, the lines alone: the pictures keep their color.
        // (the present draws that oval as light, js/now-light.js: its two edges alone, for its own dashed line means something else)
        const pole = edge(0), eq = edge(1), dif = leoLayer ? null : edge(2);
        if (!mosaicOn) for (let k = 0; k < 0.46; k += 0.05) {
          ctx.beginPath();
          for (let i = 0; i < pole.length - 1; i++) {
            const mixed = (a, b, f) => a.map((v, j) => v + (b[j] - v) * f), qd = [mixed(pole[i], eq[i], k), mixed(pole[i + 1], eq[i + 1], k), mixed(eq[i + 1], pole[i + 1], k), mixed(eq[i], pole[i], k)];
            if (qd.some(v => P.depth(v) < 0.02)) continue;
            qd.forEach((v, j) => { const q = P.pt(v); if (j) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
            ctx.closePath();
          }
          ctx.fillStyle = "rgba(255,255,255,0.0135)"; ctx.fill();
        }
        for (const [ed, a, dash] of [[pole, 0.5, []], [eq, 0.5, []], [dif, 0.28, [4, 3]]]) {
          if (!ed) continue;
          ctx.beginPath();
          let pen = false;
          for (const v of ed) { if (P.depth(v) < 0.02) { pen = false; continue; } const q = P.pt(v); if (pen) ctx.lineTo(...q); else { ctx.moveTo(...q); pen = true; } }
          stroke(ctx, `rgba(255,255,255,${a})`, 0.8, dash);
        }
      }
      // what is missing, one line over the other: above the magnetometers' key, and above the folded Aurora card on a narrow screen. (The present's globe has rows of its own.)
      const no = S.lacks ? S.lacks() : {}, w = S.waits || {}, cameras = no.cameras, tells = !leoLayer && !through.passing, magnets = tells && ground ? magKey("keyPlace") : null;
      // (on a phone on its side: beside the cards)
      const flat = P.H < 420, lineAt = Math.min(P.H - (P.W < 800 && !flat ? 132 : 90), magnets ? magnets.top - 10 : Infinity), right = Math.min(P.W - 14, ...(flat ? overScene().map(b => b[0] - 6).filter(x => x > P.W / 2) : []));
      const say = (s, again = false) => { if (tells) sceneNote(ctx, s, Math.min(lineAt, noteTop - 18), { right, again, low: again, move: -1 }); };
      // (a moment without an index: a storm would have the oval of a quiet day, so the view says so, as it does of an assumed wind; of the present, on a view in a tab of its own, with NOAA's reason)
      if (show.oval !== false && o.epochMs && ov.al == null && kpGuessed(ov)) {
        const past = S.kpSrcNow === undefined, why = !past ? ov.kpSaid || "No Kp for this time." : w.kp || w.mec ? "The Kp and AL of this time have not come yet." : no.kp ? (no.kp === "OMNI" ? "No Kp or AL: OMNI did not send them." : `No Kp: ${no.kp} did not send it.`) : "No Kp or AL for this time.";
        say(`${why} The oval is drawn for an assumed Kp of 2.`, past && !!no.kp);
      }
      if (o.feet && fieldModel !== "off") { const s = craftLine(); if (s) say(s, /did not /.test(s)); }   // (their feet)
      if (cameras === "failed") say("The list of sky cameras did not load.", true);
      if (mosaicOn) {
        // each camera of the line in view: its own field of view (5° elevation at 110 km, 6.68°; REGO 10° at 230 km,
        // 8.10°), a ring on the surface, as Helios draws them since the review of 2026-12-12
        // (fainter while the circles are small and overlap: at the opening zoom, 75 px across, they stood out more than the light in them)
        const M0 = frameAt("geo", time), at = (la, lo) => mul(M0, [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]), rim = 0.18 + 0.32 * clamp(P.scale * 13.4 * DEG / 75 - 1, 0, 1);
        for (const c of (skyNow && skyNow.cams) || []) {
          const g = c.net === "rego" ? SkyMosaic.gammaMax(10, 230) : SkyMosaic.gammaMax(5, 110), la = c.lat * DEG, lo = c.lon * DEG;
          ctx.beginPath();
          let pen = false;
          for (let k = 0; k <= 72; k++) {
            const az = k / 72 * TAU, la2 = Math.asin(Math.sin(la) * Math.cos(g) + Math.cos(la) * Math.sin(g) * Math.cos(az));
            const lo2 = lo + Math.atan2(Math.sin(az) * Math.sin(g) * Math.cos(la), Math.cos(g) - Math.sin(la) * Math.sin(la2)), v = at(la2, lo2);
            if (P.depth(v) < 0.02) { pen = false; continue; }
            const q = P.pt(v);
            if (pen) ctx.lineTo(...q); else { ctx.moveTo(...q); pen = true; }
          }
          stroke(ctx, rgba(NET[c.net] ?? NET.themis, rim), 0.8);
        }
      }
      // the all-sky imagers, as Helios's LEOStationMark: only sites with a camera in service, and once the day's listing is
      // in, only those with a keogram that UT day; while the day goes on, those with one the day before too (hso-live.js
      // stationsOfDay). Filled, with sky pictures on: a picture of a camera there is in the mosaic on show, and the mark has
      // that camera's color. (Until 2026-12-21 the keogram decided: on 2024-05-11 at 06:00 UT ten marks were filled and
      // seven cameras had a picture.) Filled, with them off: the Sun more than 10° below the horizon there
      // (GroundStationGeometry.imagerSunElevationDeg) AND the day's listing has the camera's keogram. Hollow otherwise, its
      // rim bright where it is dark enough. Else a site takes the color of the first of its cameras that ran (`nets`).
      const M = frameAt("geo", time), taken = [];
      stationMarks = [];
      // with the mosaic, on the surface where the mosaic is laid (Helios, 2026-12-12), and with the magnetometers, which stand on it (GROUND); else at 110 km
      const markLift = stationLift = mosaicOn || (ground && ground.on) ? 1 : lift, listed = leoDay.listed;
      const hovered = hover && hover.station;
      // (LENS: without them where a lens shows something else, but while the present's button Cameras is pressed: js/hso.js)
      for (const s of show.cams !== false || (leoLayer && leoLayer.codes && leoLayer.codes()) ? leoDay.list : []) {
        const p = mosaicOn && window.LeoSky ? LeoSky.position(s, s.nets.includes(skyNetFor(s)) ? skyNetFor(s) : s.nets[0], ms)
          : window.LeoSky && ms ? LeoSky.position(s, s.nets[0], ms) : s;
        const la = p.lat * DEG, lo = p.lon * DEG, n = mul(M, [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]);
        if (dot(n, P.basis.toward) <= 0.02) continue;
        const q = P.pt(n.map(v => v * markLift)), elev = Math.asin(clamp(n[0], -1, 1)) / DEG, dark = elev < -10;
        // have: the cameras with a keogram that UT day, of those whose listing answered; null when none of them did
        const nets = s.inService || s.nets, answered = listed ? nets.filter(k => listed[k]) : [];
        const have = answered.length ? answered.filter(k => s.keo && s.keo[k]) : null;
        const shown = skyShown && skyShown.get(s.code), first = shown || s.nets[0];
        stationMarks.push({ s, q, n, lat: p.lat, lon: p.lon, elev, dark, imaging: skyShown ? !!shown : dark && !!have && have.length > 0, have, nets,
                            color: NET[first] ?? NET.themis, tag: mosaicOn && skyModel ? skyModel.conditionOf(s.code) : null });
      }
      // each imaging camera's field of view, on the ground like the picture it outlines (LEOGlobe.drawFOV): faint, the rim
      // carrying the shape. While sky images are drawn none is (each camera shows its own footprint), but a hovered
      // station still shows its own.
      const imagesShown = mosaicOn;
      for (const m of stationMarks) {
        const hov = m.s.code === hovered;
        if (!(m.imaging || hov) || (imagesShown && !hov)) continue;
        const nets = m.have || m.nets, regoOnly = nets.length > 0 && nets.every(k => k === "rego");
        const g = window.SkyMosaic ? (regoOnly ? SkyMosaic.gammaMax(SkyMosaic.minElevationDeg("rego"), 230) : SkyMosaic.gammaMax(SkyMosaic.minElevationDeg("themis"), 110)) : 6.68 * DEG;
        const la = m.lat * DEG, lo = m.lon * DEG, at = (a, b) => mul(M, [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)]);
        ctx.beginPath();
        let pen = false;
        for (let k = 0; k <= 48; k++) {
          const az = k / 48 * TAU, la2 = Math.asin(Math.sin(la) * Math.cos(g) + Math.cos(la) * Math.sin(g) * Math.cos(az));
          const lo2 = lo + Math.atan2(Math.sin(az) * Math.sin(g) * Math.cos(la), Math.cos(g) - Math.sin(la) * Math.sin(la2)), v = at(la2, lo2);
          if (P.depth(v) < 0.02) { pen = false; continue; }
          const q = P.pt(v.map(c => c * markLift));
          if (pen) ctx.lineTo(...q); else { ctx.moveTo(...q); pen = true; }
        }
        ctx.fillStyle = rgba(m.color, m.imaging ? 0.05 : 0.03); ctx.fill(); stroke(ctx, rgba(m.color, m.imaging ? 0.30 : 0.18), 0.7);
      }
      // Over the pictures the marks are small, and their codes wait until a camera's circle (13.4° across) is 150 px wide or the
      // mark is hovered: at the opening zoom it is 75 px, and marks, codes and "cloudy" hid the arcs beneath them (2026-12-22).
      // On the present's larger globe from 125 px on, and while its button "Cameras" is pressed.
      const across = P.scale * 13.4 * DEG, named = leoLayer ? across >= 125 || !!(leoLayer.codes && leoLayer.codes()) : !imagesShown || across >= 150, small = imagesShown ? clamp(across * 0.03, 2.2, 4.2) : 4.2;
      // GROUND, under the camera marks: a ring at each camera for the sky by the nearest airport's report, and the magnetometers' arrows
      const ringed = air ? air.draw(ctx, stationMarks.map(m => ({ code: m.s.code, x: m.q[0], y: m.q[1], r: m.s.code === hovered ? 6 : small })), taken) : null;
      if (ground) { ground.drawArrows(); ground.hold(taken); }
      for (const m of stationMarks) {
        const rr = m.s.code === hovered ? 6 : small;
        ctx.beginPath(); ctx.arc(m.q[0], m.q[1], rr, 0, TAU);
        if (m.imaging) { ctx.fillStyle = rgba(m.color); ctx.fill(); stroke(ctx, "rgba(255,255,255,0.85)", 0.8); }
        else { ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fill(); stroke(ctx, rgba(m.color, m.dark ? 0.9 : 0.45), 1.2); }
        taken.push([m.q[0] - small - 0.8, m.q[1] - small - 0.8, 2 * small + 1.6, 2 * small + 1.6]);
      }
      if (nature && nature.on) nature.draw(ctx, layerView, taken);   // NATURE: marks at recent events; the names keep off them
      // codes, greedily: the hovered site, then imaging and THEMIS sites claim their places first; a label that would
      // overlap a marker or an earlier label tries the other side, then above and below, and is otherwise left out — the
      // hover card names every site anyway
      ctx.font = `600 8.5px ${MONO}`;
      const rank = (m) => (m.s.code === hovered ? 0 : 4) + (m.imaging ? 0 : 2) + (m.nets[0] === "themis" ? 0 : 1);
      const order = stationMarks.slice().sort((a, b) => rank(a) - rank(b) || (a.s.code < b.s.code ? -1 : a.s.code > b.s.code ? 1 : 0)).filter(m => named || m.s.code === hovered);
      const codeOf = (m) => m.s.code.toUpperCase() + (m.tag === "cloudy" || m.tag === "saturated" || m.tag === "bright sky" ? " " + m.tag : ""), offOf = (m) => (ringed && ringed.get(m.s.code)) || 7;   // (GROUND: clear of its ring)
      if (leoLayer) leoLayer.hold(ctx, layerView, taken, order.map(m => ({ code: m.s.code, text: codeOf(m), lat: m.lat, lon: m.lon, lift: markLift, off: offOf(m), font: `600 8.5px ${MONO}`, size: 8.5, bright: m.imaging || m.s.code === hovered, soon: m.s.code === hovered })));   // (there they ride on the globe with the other names: js/globe-names.js)
      else for (const m of order) {
        const code = codeOf(m), w = ctx.measureText(code).width, h = 9, p = m.q, off = offOf(m);
        for (const rc of [[p[0] + off, p[1] - h / 2], [p[0] - off - w, p[1] - h / 2], [p[0] - w / 2, p[1] - off - h], [p[0] - w / 2, p[1] + off]]) {
          if (rc[0] < 4 || rc[1] < 4 || rc[0] + w > P.W - 4 || rc[1] + h > P.H - 4) continue;
          if (taken.some(t => rc[0] < t[0] + t[2] && rc[0] + w > t[0] && rc[1] < t[1] + t[3] && rc[1] + h > t[1])) continue;
          ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.95)"; ctx.shadowBlur = 3;
          text(ctx, code, rc[0], rc[1] + h / 2, `600 8.5px ${MONO}`, m.imaging || m.s.code === hovered ? "rgba(255,255,255,0.92)" : "rgba(255,255,255,0.55)", "left");
          ctx.restore();
          taken.push([rc[0] - 1.5, rc[1] - 1, w + 3, h + 2]);
          break;
        }
      }
      feetNotes = new Map();
      if (o.feet && window.FieldLines && fieldModel !== "off") { drawFeet(ctx, taken); const s = feetLine(); if (s) say(s, !!windSays().again); }
      if (ground) ground.drawMarks(taken, small, named, stationMarks.map(m => m.q));   // GROUND
      if (leoLayer) {                                          // the present's line, towns and place; the spacecraft's names keep off them
        const n = taken.length;
        leoLayer.over(ctx, layerView, taken, show.oval !== false, nature && nature.on ? nature.wants(layerView) : []);   // (NATURE: their names take the room that is left)
        for (const t of taken.slice(n)) names.block([t[0], t[1], t[0] + t[2], t[1] + t[3]]);
      }
      else if (nature && nature.on) nature.names(ctx, layerView, taken);   // NATURE
      if (nature && nature.picked) nature.seat(layerView);
      if (sats) sats.draw(layerView, dpr, taken);            // SATELLITES: on canvases of their own over all this
      stationCard();
      // the way to the Sun, at the limb
      const sq = P.pt([1, 0, 0]), dx = sq[0] - e[0], dy = sq[1] - e[1], ln = Math.hypot(dx, dy);
      if (ln > r * 0.6) {
        const ux = dx / ln, uy = dy / ln, tip = r * 1.16, shaft = Math.min(r * 0.11, 14), b2 = [e[0] + ux * tip, e[1] + uy * tip];
        // the word beyond the tip; beside the arrow where a card or the time bar lies there; neither where both places are taken, or cut by the figure's edge
        const spots = [[b2[0] + ux * 14, b2[1] + uy * 14], [b2[0] - ux * shaft / 2 + Math.abs(uy) * 17, b2[1] - uy * shaft / 2 + Math.abs(ux) * 12]];
        const w = spots.find(w => w[1] > 7 && w[1] < P.H - 7 && !overScene().some(q => w[0] + 9 > q[0] && w[0] - 9 < q[2] && w[1] + 6 > q[1] && w[1] - 6 < q[3]) && !nameAt(w, 11));
        if (w) {
          ctx.beginPath(); ctx.moveTo(e[0] + ux * (tip - shaft), e[1] + uy * (tip - shaft)); ctx.lineTo(...b2);
          ctx.moveTo(...b2); ctx.lineTo(b2[0] - ux * 5 - uy * 3, b2[1] - uy * 5 + ux * 3);
          ctx.moveTo(...b2); ctx.lineTo(b2[0] - ux * 5 + uy * 3, b2[1] - uy * 5 - ux * 3);
          stroke(ctx, rgba(DS.gold, 0.7), 1.1);
          text(ctx, "Sun", w[0], w[1], `600 9px ${MONO}`, rgba(DS.gold, 0.85));
        }
      }
      if (ground && !leoLayer) magKey("drawKey");             // GROUND (the present has one key for all marks, js/now-globe.js)
      // the legend: Helios's LEO legend, the two marks, the networks in service that day, the day's keograms
      // (LEOGlobe.statusLine) and what a click does; then the web's oval line, and with the mosaic its captions. On
      // app.html it is the Aurora card at the lower right (js/hso.js viewOptions), told here; elsewhere it is drawn.
      legendLinks = [];
      const { nets, day: dayMs } = leoDay, found = leoDay.list.some(s => Object.keys(s.keo || {}).length), state = listState(nets, found);
      const status = !leoDay.listed || !window.Keogram || dayMs == null ? null
        : cameras ? `${dateOf(dayMs)} UT · ${cameras === "failed" ? "no list of cameras" : "loading the list of cameras…"}`
        : nets.length && stillToCome(state, found) ? `${dateOf(dayMs)} UT · no keogram posted yet`
        : Keogram.legendStatus({ day: dateOf(dayMs), ms: dayMs, nets, status: state, counts: Object.fromEntries(nets.map(k => [k, leoDay.list.filter(s => s.keo && s.keo[k]).length])) });
      const hint = o.onStation ? "Click a station for its keogram" : "Hover a station for its details";
      // with the mosaic: what is drawn, its scale (a ramp for white light and the red line) and the cameras' skies
      // (Helios's skyCaption, scaleText and conditionText)
      const cap = cameras === "failed" ? { sky: "Sky images · no list of cameras" } : cameras ? null : mosaicOn && skyNow ? skyNow.captions : skyMissing();
      if (show.auroraCard) auroraTell(nets, status, hint, cap);
      else if (P.W >= 420) {
        const rows = [status, hint].filter(Boolean), marks = markWords();
        const feetBy = fieldModel === "t89" ? `T89 ${kpTraced()}` : fieldModel === "igrf" ? "feet IGRF alone" : "no feet traced";
        const foot = ov.al != null ? `oval AL ${nT(ov.al)}, mean over the hour${ov.used != null ? ` (${ov.used} nT used)` : ""} · ${o.feet ? feetBy : "drag to turn"}`
          : o.feet ? `${kpText(ov)}: oval Starkov · ${feetBy}` : `${kpText(ov)} oval (Starkov 1994) · drag to turn`;
        const dy = 16 * rows.length;
        // each caption wrapped to the box
        ctx.font = `8.5px ${MONO}`;
        const w = cap ? Math.min(P.W - 24, 380) : Math.min(P.W - 24, Math.max(230, 131 + ctx.measureText(marks[1]).width * 9.5 / 8.5, 20 + Math.max(...rows.concat(foot).map(r => ctx.measureText(r).width))));
        const wrapped = [];
        if (cap) {
          ctx.font = `8.5px ${MONO}`;
          for (const [s, ramp] of [[cap.sky, false], [cap.scale, !!cap.ramp], [cap.condition, false]]) {
            if (!s) continue;
            const room = w - 20 - (ramp ? 50 : 0);
            for (const line of s.split("\n")) {
              let cur = "";
              for (const word of line.split(" ")) {
                const next = cur ? `${cur} ${word}` : word;
                if (cur && ctx.measureText(next).width > room) { wrapped.push([cur, ramp && !wrapped.some(l => l[1])]); cur = word; } else cur = next;
              }
              if (cur) wrapped.push([cur, ramp && !wrapped.some(l => l[1])]);
            }
          }
        }
        // the cameras' source, linked (UCalgary asks to be named and linked to; its real-time viewer shows network mosaics)
        const credit = [["University of Calgary · ", null], ["data.phys.ucalgary.ca", UC_HOME], [" · ", null], ["real-time mosaics", UC_LIVE]];
        ctx.font = `600 9px ${MONO}`;
        const creditW = credit.reduce((a, [s]) => a + ctx.measureText(s).width, 0);
        const w2 = Math.min(P.W - 24, Math.max(w, creditW + 20));
        const x = 12, h = (cap ? 74 + 6 + 11 * wrapped.length : 74) + dy + 22, y = P.H - 80 - h;   // above the GSE axis glyph (its "GSE" at H − 67) and the time bar
        roundRect(ctx, x, y, w2, h, 8); ctx.fillStyle = "rgba(11,11,14,0.86)"; ctx.fill(); stroke(ctx, rgba(DS.hairline, 0.12), 1);
        text(ctx, "ALL-SKY IMAGERS", x + 10, y + 13, `700 9.5px ${MONO}`, rgba(DS.textSecondary), "left");
        circle(ctx, x + 14, y + 30, 4, rgba(NET.themis)); ctx.beginPath(); ctx.arc(x + 14, y + 30, 4, 0, TAU); stroke(ctx, "rgba(255,255,255,0.85)", 0.8);
        text(ctx, marks[0], x + 23, y + 30, `9.5px ${MONO}`, rgba(DS.textBright), "left");
        ctx.beginPath(); ctx.arc(x + 112, y + 30, 4, 0, TAU); ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fill(); stroke(ctx, rgba(NET.themis, 0.9), 1.2);
        text(ctx, marks[1], x + 121, y + 30, `9.5px ${MONO}`, rgba(DS.textBright), "left");
        let lx = x + 10;
        ctx.font = `9px ${MONO}`;                           // the networks with a camera in service that day, each in its marker color
        for (const k of NETS_ALL.filter(k => nets.includes(k))) {
          circle(ctx, lx + 4, y + 46, 3.5, rgba(NET[k])); text(ctx, NET_NAME[k], lx + 11, y + 46, `9px ${MONO}`, rgba(DS.textSecondary), "left");
          lx += 11 + ctx.measureText(NET_NAME[k]).width + 14;
        }
        rows.forEach((r, i) => text(ctx, r, x + 10, y + 62 + 16 * i, `8.5px ${MONO}`, rgba(i === rows.length - 1 ? DS.textMuted : DS.textSecondary2), "left"));
        text(ctx, foot, x + 10, y + 62 + dy, `8.5px ${MONO}`, rgba(DS.textMuted), "left");
        if (cap) {
          wrapped.forEach(([s, ramp], i) => {
            const ly = y + 80 + dy + 11 * i;
            let tx = x + 10;
            if (ramp) {                                     // the ramp the stretch maps onto: gray, or gist_heat for the red line
              for (let k = 0; k < 40; k++) {
                const v = k / 39;
                ctx.fillStyle = skyDrawn === "red" ? `rgb(${Math.round(255 * clamp(1.5 * v, 0, 1))},${Math.round(255 * clamp(2 * v - 1, 0, 1))},${Math.round(255 * clamp(4 * v - 3, 0, 1))})`
                  : `rgb(${Math.round(255 * v)},${Math.round(255 * v)},${Math.round(255 * v)})`;
                ctx.fillRect(x + 10 + k, ly - 3.5, 1.05, 7);
              }
              tx += 50;
            }
            text(ctx, s, tx, ly, `8.5px ${MONO}`, rgba(DS.textMuted), "left");
          });
        }
        {
          const ly = y + h - 11;
          ctx.beginPath(); ctx.moveTo(x + 10, ly - 11); ctx.lineTo(x + w2 - 10, ly - 11); stroke(ctx, rgba(DS.hairline, 0.12), 1);
          let lx2 = x + 10;
          ctx.font = `600 9px ${MONO}`;
          for (const [s, url] of credit) {
            const tw = ctx.measureText(s).width;
            text(ctx, s, lx2, ly, `600 9px ${MONO}`, rgba(url ? DS.textBright : DS.textSecondary), "left");
            if (url) {
              ctx.fillStyle = rgba(DS.textBright, 0.6); ctx.fillRect(lx2, ly + 5.5, tw, 0.8);
              legendLinks.push({ x: lx2 - 2, y: ly - 8, w: tw + 4, h: 16, url });
            }
            lx2 += tw;
          }
        }
      }
      return ctx;
    }

    // ── the spacecraft footpoints (live), as Helios's FieldLineGlobeLayer draws them: each craft inside Shue's (1998)
    //    magnetopause traced through IGRF-14 + T89 at the moment's Kp to 110 km (js/fieldlines.js); a filled dot where its
    //    line is closed, a ring where open; the ±1 h track on a 5-minute grid, the hour behind faint; the camera that sees
    //    each foot highest circled in the craft's color, and a dashed ring round every camera that sees one ──
    const FEET_LIFT = 1 + 110 / 6371.2, FOV_DEG = 4.5079, TRACK_STEP = 300, TRACK_HALF = 3600;
    const FAMILY = { cluster: ["C", CAT.cluster], rbsp: ["RBSP-", CAT.rbsp], geotail: ["", CAT.geotail], goes: ["G", CAT.goes], arase: ["", CAT.arase] };
    const FAMILY_ORDER = ["MMS", "TH", "G", "", "C", "RBSP-"];
    // What is kept is the traced lines alone, each under all it was traced for: the field, the craft, its minute and where it was then. A line does not
    // depend on the solar wind, so none is dropped when the wind changes, and none is wrong when an answer of the worker's comes late. Whether a craft is
    // inside the magnetopause is asked at every draw, of the one drawn then. (Until 2026-12-24 that was kept with the lines: a craft near the magnetopause
    // had its line, or had none, by the wind of the draw before, and a page played to a minute showed another picture than one opened there.)
    let feetNow = null, feetWorker = null, feetJob = 0, framesOf = null, framesNo = 0;
    const trackCache = new Map();                          // `${field}|${craft}|${grid t}|${place}` → line, or "pending"
    const gridSeeds = new Map();                           // grid t → its craft, until the craft of the scene or the missions shown change
    function newSeeds() { gridSeeds.clear(); if (feetNow) feetNow.seeds = null; }
    /** The field that lines are traced through, for the keys: the model, T89's interval of Kp, and the frames (MEC's can take the place of the computed ones). */
    function fieldKey() {
      if (S.frames !== framesOf) { framesOf = S.frames; framesNo++; trackCache.clear(); refCache.clear(); }
      return `${fieldModel}${fieldModel === "t89" ? window.FieldLines.kpLevel(kpField()) : ""}#${framesNo}`;
    }
    // Whether each of the four has a field line of its own: on the near-Earth views where their marks are apart, on the globe where two of them are more than
    // 1000 km apart (their feet are then some 10 px from each other). Else the four feet coincide: one trace, captioned 1234.
    let feetApart = false;
    function seedsApart(is) { if (is !== feetApart) { feetApart = is; newSeeds(); } }
    const FEET_KM = 1000;
    /** The largest distance between two of the four at t [km]; 0 where fewer than two have a position. */
    function mmsSpread(t) { const p = [1, 2, 3, 4].map(n => probeAt(n, t)).filter(Boolean); let m = 0; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) m = Math.max(m, len3([0, 1, 2].map(k => p[i][k] - p[j][k]))); return m * 6371.2; }
    const mmsSeeds = (t) => (feetApart ? [1, 2, 3, 4].map(n => [n, probeAt(n, t)]).filter(x => x[1]).map(([n, p]) => ({ id: `mms${n}`, m: "mms", label: `MMS${n}`, fam: "MMS", tag: String(n), color: PROBE[n], p }))
      : [orbitAt(t)].filter(Boolean).map(p => ({ id: "mms", m: "mms", label: "MMS1–4", fam: "MMS", tag: "1234", color: PROBE[1], p })));
    /** The order they are drawn in: MMS over the others, and MMS1 over MMS2–4, as its orbit is (three of the four can lie on each other while the fourth is far off). */
    const mmsLast = (a, b) => (a.m === "mms") - (b.m === "mms") || (a.m === "mms" ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : 0);
    /** The craft the overlay maps at t: MMS (mmsSeeds),
     *  THEMIS, and the fleet's magnetospheric missions, each with its family, tag and color. */
    function feetSeeds(t, all) {
      const out = (all ? hasMMS : shows("mms")) ? mmsSeeds(t) : [];
      if (all || shows("themis")) for (const x of inFlight(S.themis, t)) out.push({ id: `th${x.id}`, m: "themis", label: `THEMIS-${x.id}`, fam: "TH", tag: x.id, color: THEMIS[x.id] ?? 0x888888, p: posAt(x, t) });
      for (const f of inFlight(S.fleet, t)) {
        const fm = FAMILY[f.cat];
        if (!fm || !(all || showsFleet(f))) continue;
        const tag = f.cat === "cluster" ? f.id.slice(-1) : f.cat === "rbsp" ? f.id.slice(-1) : f.cat === "goes" ? f.id.replace(/\D/g, "") : f.id;
        out.push({ id: f.id, m: fleetMission(f), label: f.id, fam: fm[0], tag, color: fm[1], p: posAt(f, t) });
      }
      return out;
    }
    /** Helios's magnetopauseMargin_RE > 0: inside Shue (1998) at the drawn solar wind, in its aberrated frame. (Track samples too: the boundary is that of
     *  the minute on screen, not of each sample's own.) */
    const insideShue = (p, B) => { const m = deaberrate(p, B.ab), r = len3(m); if (r < 1e-6) return true; return shueR(Math.acos(clamp(m[0] / r, -1, 1)), B.mpR0, B.mpAlpha) - r > 0; };
    const seedsAt = (t) => feetSeeds(t).filter(c => c.p && len3(c.p) > 1.05);
    /** The craft inside the magnetopause drawn now (G), with their lines at the minute on screen, traced here (~1 ms a line) when first asked for. */
    function feetAt(t) {
      const key = Math.round(t / 60), field = fieldKey();
      if (!feetNow || feetNow.key !== key || feetNow.field !== field) {
        const F = FieldLines.makeField(o.feet.epoch(key * 60), frameAt("geo", key * 60), kpField());
        feetNow = { key, field, F, model: F.model, lines: new Map(), seeds: null, craft: [] };
      }
      const now = feetNow;
      if (!now.seeds) now.seeds = seedsAt(key * 60);
      now.craft = now.seeds.filter(c => insideShue(c.p, G.B));
      for (const c of now.craft) if (!c.line) {
        const k = `${c.id}|${c.p}`;
        if (!now.lines.has(k)) now.lines.set(k, FieldLines.trace(now.F, c.p, true));
        c.line = now.lines.get(k);
      }
      return now;
    }
    /** The ±1 h tracks about t: a craft's id → its lines at the grid's minutes from the k-th on, null where it is outside the magnetopause drawn now (G) or
     *  its line has not come. Those not traced yet go to the worker in one batch; the layer redraws when they land. */
    function tracksAt(t) {
      const a = Math.ceil((t - TRACK_HALF) / TRACK_STEP), b = Math.floor((t + TRACK_HALF) / TRACK_STEP), field = fieldKey(), T = S.frames.t, of = new Map(), jobs = [];
      for (let k = a; k <= b; k++) {
        const tk = k * TRACK_STEP, seeds = [];
        if (T.length && (tk < T[0] - 300 || tk > T[T.length - 1] + 300)) continue;
        if (!gridSeeds.has(tk)) gridSeeds.set(tk, seedsAt(tk).map(c => ({ id: c.id, p: c.p, key: `${c.id}|${tk}|${c.p}` })));
        for (const c of gridSeeds.get(tk)) {
          if (!insideShue(c.p, G.B)) continue;
          const ck = `${field}|${c.key}`, l = trackCache.get(ck);
          if (!l) { trackCache.set(ck, "pending"); seeds.push({ id: ck, gse: c.p }); }
          else if (l !== "pending") { if (!of.has(c.id)) of.set(c.id, new Array(b - a + 1).fill(null)); of.get(c.id)[k - a] = l; }
        }
        if (seeds.length) jobs.push({ key: `${field}|${tk}`, ms: o.feet.epoch(tk), geo: frameAt("geo", tk), kp: kpField(), seeds });
      }
      if (jobs.length) post(jobs);
      return { k: a, of };
    }
    function post(jobs) {
      if (feetWorker === null) {
        try {
          feetWorker = new Worker(o.feet.worker);
          feetWorker.onmessage = (ev) => {
            for (const [key, r] of Object.entries(ev.data.results)) {      // (a line comes back under the key it was asked for by)
              if (r.ref) refCache.set(key, r); else for (const [ck, line] of Object.entries(r.lines)) trackCache.set(ck, line);
            }
            request();
          };
        } catch (e) { feetWorker = false; }
      }
      if (feetWorker) feetWorker.postMessage({ id: ++feetJob, jobs });
    }
    const central = (la1, lo1, la2, lo2) => {
      const p1 = la1 * DEG, p2 = la2 * DEG, a = Math.sin((p2 - p1) / 2), b = Math.sin((lo2 - lo1) * DEG / 2);
      return 2 * Math.asin(Math.min(1, Math.sqrt(a * a + Math.cos(p1) * Math.cos(p2) * b * b))) / DEG;
    };
    /** A point at 110 km over (lat, lon) in the scene, and whether it faces the camera. */
    function footPt(Mg, lat, lon) {
      const la = lat * DEG, lo = lon * DEG, n = mul(Mg, [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]);
      return { q: P.pt(n.map(v => v * FEET_LIFT)), vis: dot(n, P.basis.toward) > 0.02, n };
    }
    function drawFeet(ctx, taken) {
      feetHits = [];
      const now = feetAt(time), Mg = frameAt("geo", time), tracks = tracksAt(time);
      // the tracks: runs joined only ≤ 1.5 grid steps and ≤ 5° apart, each leg along the great circle
      for (const c of now.craft) {
        for (const hemi of ["north", "south"]) {
          const smp = (tracks.of.get(c.id) || []).map((l, i) => [(tracks.k + i) * TRACK_STEP, l && l[hemi]]);
          smp.push([time, c.line[hemi]]);
          smp.sort((x, y) => x[0] - y[0]);
          const runs = [];
          let cur = [];
          for (const [t, f] of smp) {
            if (!f) { if (cur.length > 1) runs.push(cur); cur = []; continue; }
            const last = cur[cur.length - 1];
            if (last && (t - last[0] > 1.5 * TRACK_STEP || central(last[1].lat, last[1].lon, f.lat, f.lon) > 5)) { if (cur.length > 1) runs.push(cur); cur = []; }
            cur.push([t, f]);
          }
          if (cur.length > 1) runs.push(cur);
          for (const run of runs) for (const [part, alpha, w, dash] of [[run.filter(x => x[0] <= time), 0.38, 0.9, [2.5, 3]], [run.filter(x => x[0] >= time), 0.75, 1.1, [4, 3]]]) {
            if (part.length < 2) continue;
            ctx.beginPath();
            let pen = false;
            for (let i = 0; i + 1 < part.length; i++) {
              const f0 = part[i][1], f1 = part[i + 1][1], steps = Math.max(1, Math.ceil(central(f0.lat, f0.lon, f1.lat, f1.lon)));
              for (let s2 = 0; s2 <= steps; s2++) {
                const u = s2 / steps, la = f0.lat + (f1.lat - f0.lat) * u;
                let dl = f1.lon - f0.lon; if (dl > 180) dl -= 360; if (dl < -180) dl += 360;
                const fp = footPt(Mg, la, f0.lon + dl * u);
                if (!fp.vis) { pen = false; continue; }
                if (pen) ctx.lineTo(...fp.q); else { ctx.moveTo(...fp.q); pen = true; }
              }
            }
            stroke(ctx, rgba(c.color, alpha), w, dash);
          }
        }
      }
      // the cameras that see a foot: the nearest per foot gets its field of view in the craft's color; every one a ring
      // each camera where it stood then (FieldLineOverlay.conjugates: Athabasca's THEMIS camera sat 25 km off until 2019)
      const hits = new Map(), best = new Map(), fms = o.epochMs ? o.epochMs(time) : 0;
      const sitePos = new Map(leoDay.list.map(st => [st.code, window.LeoSky && fms ? LeoSky.position(st, st.nets[0], fms) : st]));
      for (const c of now.craft) for (const hemi of ["north", "south"]) {
        const f = c.line[hemi];
        if (!f) continue;
        for (const st of leoDay.list) {
          const sp = sitePos.get(st.code), g = central(f.lat, f.lon, sp.lat, sp.lon);
          if (g > FOV_DEG) continue;
          if (!hits.has(st.code)) hits.set(st.code, { st, colors: [] });
          const hcol = hits.get(st.code).colors;
          if (!hcol.includes(c.color)) hcol.push(c.color);
          const k = `${c.id}|${hemi}`;
          if (!best.has(k) || g < best.get(k).g) best.set(k, { g, code: st.code, color: c.color });
          if (!feetNotes.has(st.code)) feetNotes.set(st.code, []);
          feetNotes.get(st.code).push({ label: c.label, hemi, g, color: c.color });
        }
      }
      const circled = new Map();
      for (const v of best.values()) if (!circled.has(v.code)) circled.set(v.code, v.color);
      for (const { st, colors } of hits.values()) {
        const sp = sitePos.get(st.code), c0 = footPt(Mg, sp.lat, sp.lon);
        if (!c0.vis) continue;
        if (circled.has(st.code)) {
          const col = circled.get(st.code), la = sp.lat * DEG, lo = sp.lon * DEG, gr = FOV_DEG * DEG;
          ctx.beginPath();
          for (let k = 0; k <= 60; k++) {
            const az = k / 60 * TAU, la2 = Math.asin(Math.sin(la) * Math.cos(gr) + Math.cos(la) * Math.sin(gr) * Math.cos(az));
            const lo2 = lo + Math.atan2(Math.sin(az) * Math.sin(gr) * Math.cos(la), Math.cos(gr) - Math.sin(la) * Math.sin(la2));
            const q = footPt(Mg, la2 / DEG, lo2 / DEG).q;
            if (k) ctx.lineTo(...q); else ctx.moveTo(...q);
          }
          ctx.closePath(); ctx.fillStyle = rgba(col, 0.07); ctx.fill(); stroke(ctx, rgba(col, 0.75), 1.1, [5, 3]);
        }
        colors.slice(0, 3).forEach((col, i) => {
          const rr = 10 + i * 3.2;
          ctx.beginPath(); ctx.arc(c0.q[0], c0.q[1], rr, 0, TAU); stroke(ctx, rgba(DS.screenAlt, 0.8), 3);
          ctx.beginPath(); ctx.arc(c0.q[0], c0.q[1], rr, 0, TAU); stroke(ctx, rgba(col, 0.95), 1.7, [2.6, 1.8]);
        });
      }
      // the feet: closed a filled dot, open a ring; MMS last, on top
      const marks = [];
      for (const c of now.craft.slice().sort(mmsLast)) {
        for (const hemi of ["north", "south"]) {
          const f = c.line[hemi];
          if (!f) continue;
          const fp = footPt(Mg, f.lat, f.lon);
          if (!fp.vis) continue;
          const q = fp.q;
          if (c.line.topology === "closed") { circle(ctx, q[0], q[1], 4.6, rgba(DS.screenAlt)); circle(ctx, q[0], q[1], 3.3, rgba(c.color)); }
          else {
            ctx.beginPath(); ctx.arc(q[0], q[1], 4, 0, TAU); stroke(ctx, rgba(DS.screenAlt), 3);
            ctx.beginPath(); ctx.arc(q[0], q[1], 4, 0, TAU); stroke(ctx, rgba(c.color), 1.6);
          }
          marks.push({ c, q, hemi, f });
          feetHits.push({ q, c, hemi, f });
        }
      }
      // captions: feet within 9 px share one ("TH ADE", "C134"), each craft's part in its color, placed right, left, above
      // or below, the first spot clear of the other captions, the dots and the station labels
      const groups = [];
      for (const m of marks) {
        const g = groups.find(gr => gr.some(x => Math.hypot(x.q[0] - m.q[0], x.q[1] - m.q[1]) < 9));
        if (g) g.push(m); else groups.push([m]);
      }
      const box = marks.map(m => [m.q[0] - 5, m.q[1] - 5, 10, 10]).concat(taken);
      ctx.font = `700 9px ${MONO}`;
      for (const g of groups) {
        const parts = [];
        for (const fam of FAMILY_ORDER) {
          const ms = g.filter(m => m.c.fam === fam), seen = [];
          for (const m of ms) if (!seen.some(x => x.c.id === m.c.id)) seen.push(m);
          if (!seen.length) continue;
          seen.sort((a, b) => (a.c.tag < b.c.tag ? -1 : 1));
          if (parts.length) parts.push([" ", "rgba(255,255,255,0.82)"]);
          if (fam) parts.push([fam + (fam === "MMS" ? " " : ""), "rgba(255,255,255,0.82)"]);
          if (fam === "MMS") { for (const d of seen.map(m => m.c.tag).join("")) parts.push([d, rgba(PROBE[d])]); continue; }
          const multi = seen.length > 1 && seen.some(m => m.c.tag.length > 1);
          seen.forEach((m, i) => { if (multi && i) parts.push(["·", "rgba(255,255,255,0.6)"]); parts.push([m.c.tag, rgba(m.c.color)]); });
        }
        const w = parts.reduce((s2, [tx]) => s2 + ctx.measureText(tx).width, 0), h = 10;
        const xs = g.map(m => m.q[0]), ys = g.map(m => m.q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        const my = (y0 + y1) / 2, mx = (x0 + x1) / 2;
        const cands = [[x1 + 8, my - h / 2], [x0 - 8 - w, my - h / 2], [mx - w / 2, y0 - 8 - h], [mx - w / 2, y1 + 8]];
        const fits = (rc) => rc[0] >= 4 && rc[1] >= 4 && rc[0] + w <= P.W - 4 && rc[1] + h <= P.H - 4;
        const rc = cands.find(c2 => fits(c2) && !box.some(t => c2[0] < t[0] + t[2] && c2[0] + w > t[0] && c2[1] < t[1] + t[3] && c2[1] + h > t[1])) || cands.find(fits);
        if (!rc) continue;
        ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.95)"; ctx.shadowBlur = 3;
        let x = rc[0];
        for (const [tx, col] of parts) { text(ctx, tx, x, rc[1] + h / 2, `700 9px ${MONO}`, col, "left"); x += ctx.measureText(tx).width; }
        ctx.restore();
        box.push([rc[0] - 1.5, rc[1] - 1, w + 3, h + 2]);
      }
    }
    let feetHits = [];

    // ── the all-sky mosaic (live; Helios's AuroraOverlayModel and LEOGlobeGPU's sky pass): js/leo-sky.js picks the cameras
    //    and builds the minute's mosaic from UCalgary's full frames and hourly montages, js/leo-sky-gl.js draws it per
    //    screen pixel. Without WebGL2 no sky picture is drawn, and the legend says why (skyMissing). SKY: white light (THEMIS),
    //    color (TREx RGB and SMILE) or the red line (REGO); seams blended by default, as in Helios. ──
    let skyLine = "all", playing = false, skyModel = null, skyGL, skyIn = 2, skyNow = null;
    // ── GROUND (live): magnetometers (js/ground.js), and the sky at each camera by the nearest airport's report (js/airsky.js) ──
    const ground = o.ground && o.epochMs && window.Ground ? Ground.layer({ request, span: o.ground.span, playing: () => playing || !!(leoLayer && leoLayer.moving()), canOpen: !!o.onMagnetometer }) : null;
    const air = o.ground && o.epochMs && window.AirSky ? AirSky.layer({ request, span: o.ground.span, playing: () => playing || !!(leoLayer && leoLayer.moving()), verdict: (at) => (skyShown && window.LeoSkyData ? LeoSkyData.cloudHour(at) : null) }) : null;
    // ── WEATHER (live): wind and clouds of a forecast model (js/weather-layer.js) ──
    const weather = o.ground && o.epochMs && window.WeatherLayer ? WeatherLayer.layer({ request, stage: root, after: cv, covers: overScene, moving: () => playing || !!(leoLayer && leoLayer.moving && leoLayer.moving()) }) : null;
    // ── NATURE (live): earthquakes, volcanoes, storms, wildfires and icebergs (js/nature-layer.js) ──
    const onStage = (which) => { const s = root.getBoundingClientRect(); return [...document.querySelectorAll(which)].filter(e => e.offsetWidth).map(e => { const r = e.getBoundingClientRect(); return [r.left - s.left, r.top - s.top, r.right - s.left, r.bottom - s.top]; }); };
    const nature = o.ground && o.epochMs && window.NatureLayer ? NatureLayer.layer({ request, stage: root, opened: () => { if (sats) sats.pick(null); },
      covers: () => [...overScene(), ...onStage(".ng-place, .ng-key")], floor: (W) => Math.min(...onStage(W < 700 ? ".ng-strip" : ".ng-strip, .ng-key, .hso-time").map(b => b[1])),
      look: (p) => { leoTurnTo({ lat: clamp(p.lat, -80, 80), lon: p.lon }); if (leoLayer && leoLayer.turned) leoLayer.turned(false); request(); } }) : null;
    // ── IONO (live): the ionosphere's electrons and the radio waves it absorbs, from two models (js/iono-layer.js) ──
    const iono = o.ground && o.epochMs && window.IonoLayer ? IonoLayer.layer({ request, stage: root, covers: overScene, moving: () => playing || !!(leoLayer && leoLayer.moving && leoLayer.moving()) }) : null;
    // ── SATELLITES (live): space stations, weather and science satellites, and Starlink, from CelesTrak's orbits (js/satellites-layer.js) ──
    const sats = o.ground && o.epochMs && window.SatellitesLayer ? SatellitesLayer.layer({ request, stage: root, after: cv, covers: overScene, place: () => (leoLayer && leoLayer.place ? leoLayer.place() : null) }) : null;
    // the line drawn: the one chosen, or white light on a day the chosen line has no camera (LeoSky.update's `line`)
    let skyDrawn = skyLine;
    const skyNetFor = (s) => (skyDrawn === "all" ? ((skyNow && skyNow.cams.find(c => c.site === s.code)) || { net: ["trexRGB", "smile", "themis"].find(n => s.nets.includes(n)) || "themis" }).net : skyDrawn === "red" ? "rego" : skyDrawn === "color" ? (s.nets.includes("trexRGB") ? "trexRGB" : "smile") : "themis");
    function drawMosaic(ctx, dpr) {
      skyNow = null; skyShown = null;
      if (!o.sky || skyLine === "off" || !window.LeoSky || !window.SkyMosaic || !window.LeoSkyData || !window.LeoSkyGL || !o.epochMs) return false;
      if (through.passing) return skyPassing(ctx, dpr);
      if (skyGL === undefined && skyIn-- > 0) { skyShown = new Map(); request(); return true; }   // (its renderer takes 20 ms to make: in the third frame, as the first two have enough to do)
      if (skyGL === undefined) skyGL = LeoSkyGL.create({ onRestored: request });
      if (!skyGL) return false;
      if (!skyModel) { skyModel = LeoSky.create({ request }); LeoSkyData.configure({ onChange: request }); }
      const Mg = frameAt("geo", time);
      // a camera that may record: the Sun 10° or more below its horizon (camerasMayRecord), on the side of the globe in view
      const inView = (lat, lon) => {
        const la = lat * DEG, lo = lon * DEG, n = mul(Mg, [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]);
        return dot(n, P.basis.toward) > 0.02 && Math.asin(clamp(n[0], -1, 1)) / DEG < -10;
      };
      // the coverage plan's screen (LeoSky's coverageOrder): the globe as leo-sky-gl.js draws it, orthographic about the
      // view's axes; and darkness alone, for the candidates
      const dark = (lat, lon) => {
        const la = lat * DEG, lo = lon * DEG, n = mul(Mg, [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]);
        return Math.asin(clamp(n[0], -1, 1)) / DEG < -10;
      };
      const Bv = SkyMosaic.basis(leoCam.lat, leoCam.lon);
      const project = (lat, lon, alt) => {
        const p = SkyMosaic.unit(lat, lon);
        if (!(dot(p, Bv.s) > 0)) return null;
        // (leo-sky-gl.js lays each picture on the ground beneath its sky, so the globe's own radius: `alt` is unused)
        return [P.earth[0] + P.scale * dot(p, Bv.e), P.earth[1] - P.scale * dot(p, Bv.n)];
      };
      // (nextSites: past 00 UT the cameras are the next day's, and the last hour's playback fetches theirs ahead)
      const ms = o.epochMs(time), nextSites = playing && new Date(ms).getUTCHours() === 23 ? stationsOn(ms + DAY).list : undefined;
      skyNow = skyModel.update({ ms, playing, rate: playRate, line: skyLine, sites: leoDay.list, nextSites, inView, dark, project,
                                 width: P.W, height: P.H, blend: show.skyBlend !== false, light: show.skyLight !== false, skipCloudy: show.skySkipCloudy === true });
      skyDrawn = skyNow.line || skyLine;
      const m = skyNow.mosaic;
      skyShown = new Map();
      skyLast = m && m.cams.length ? { now: skyNow, ms, line: skyLine } : null;
      if (skyLast) {
        const B = SkyMosaic.basis(leoCam.lat, leoCam.lon);      // the view's axes, Earth-fixed (leoBasis without the frame)
        laySky(ctx, dpr, { right: B.e, down: B.n.map(v => -v), toward: B.s });
      }
      return true;
    }
    /** skyNow's pictures over the globe, by the camera's axes in the Earth's own frame. */
    function laySky(ctx, dpr, B) {
      const m = skyNow.mosaic;
      const c = skyGL.draw({ W: Math.round(P.W * dpr), H: Math.round(P.H * dpr), cx: P.earth[0] * dpr, cy: P.earth[1] * dpr, r: P.scale * dpr,
                             right: B.right, down: B.down, toward: B.toward, blend: show.skyBlend !== false, skipCloudy: show.skySkipCloudy === true,
                             correct: show.skyCorrect === true, light: show.skyLight !== false,
                             tables: skyNow.tables, cams: m.cams });
      if (!c) return;                                        // null while the GPU context is lost (redrawn when restored)
      ctx.drawImage(c, 0, 0, P.W, P.H);
      for (const cam of m.cams) skyShown.set(cam.site, cam.network);
    }
    let skyLast = null;                                      // the pictures drawn last with the view at rest: { now, ms, line }
    /** The sky while the LEO view is only being passed: the pictures drawn last, if they are of the ten minutes around the time on show, by the
     *  camera on its way. Nothing is asked for. (Until 2026-12-22 they went with the first frame of a change and came back 0.3 s after its end.) */
    function skyPassing(ctx, dpr) {
      if (skyGL === null) return false;
      skyShown = new Map();
      if (skyGL && skyLast && skyLast.line === skyLine && Math.abs(skyLast.ms - o.epochMs(time)) < 600e3) {
        skyNow = skyLast.now;
        laySky(ctx, dpr, earthFixed(P.basis));
      }
      return true;
    }
    /** Why no sky picture is drawn while the sky is on: the legend's line in place of the mosaic's captions; null when
     *  the mosaic runs or the sky is off. */
    function skyMissing() {
      if (!o.sky || skyLine === "off" || !o.epochMs) return null;
      if (!window.LeoSky || !window.SkyMosaic || !window.LeoSkyData || !window.LeoSkyGL) return { sky: "No sky pictures. A sky script did not load." };
      if (skyGL === null) return { sky: `No sky pictures. ${LeoSkyGL.failure || "WebGL2 did not start in this browser."}` };
      return null;
    }
    // ── the Aurora card (app.html, 2026-12-19; js/hso.js viewOptions sets it as text): the lines the LEO legend drew,
    //    told when they change ──
    let auroraNow = null, auroraKey = null;
    const KP_FROM = { OMNI2: "OMNI2", MEC: "MMS MEC" };
    /** The oval's line (Helios's ovalCaption), for the minute on show: AL where OMNI has it for the hour around it, else Kp,
     *  and where that came from. */
    function ovalCaption(x = ovalNow()) {
      if (leoLayer && leoLayer.forecast(time)) return leoLayer.words();   // the present: the forecast drawn as light
      if (x.al != null) return `Starkov 1994 · AL ${nT(x.al)} (OMNI, mean over the hour${o.epochMs ? ` around ${hhmmOf(o.epochMs(time))} UT` : ""})` + (x.used != null ? ` · ${x.used} nT used, the model's limit` : "");
      const from = x.kpFrom === "NOAA" ? x.kpSaid || S.kpSrcNow || "NOAA SWPC" : KP_FROM[x.kpFrom];   // (NOAA's words call a forecast one)
      return `Starkov 1994 · ${from && !kpGuessed(x) ? `Kp ${x.kp.toFixed(1)} (${from})` : kpText(x)}`;
    }
    /** What a filled and an open station mark mean (the marks' key): a picture on show there, with sky pictures on. */
    const markWords = () => (skyShown ? ["image shown", "no image shown"] : ["dark now, has a keogram", leoDay.open ? "not dark, or no keogram yet" : "not dark, or no keogram"]);
    /** The Aurora card's key of the marks, whose words stand in the card's own text (js/hso.js): written here as they change,
     *  as lineKey writes the field lines'. (Until 2026-12-21 it read "imaging now" while a filled mark meant a picture shown; without
     *  the pictures too, where all that is known is that it is dark there and that the day has a keogram: YKNF, 2026-02-17 04:10 UT, whose
     *  keogram has nothing then.) */
    function markKey(words) {
      root.querySelectorAll(".ac-marks span").forEach((s, k) => { const t = s.lastChild; if (t && words[k] && t.textContent !== words[k]) t.textContent = words[k]; });
    }
    /** Where the day's keogram listings stand for these networks: "ready" when one of them has a keogram (`found`) or all are
     *  in, "loading" while a first answer is awaited, else "offline" ("no keogram" is not said of a listing not seen). */
    const listState = (nets, found) => (!leoDay.listed ? null : found || nets.every(k => leoDay.listed[k]) ? "ready" : nets.some(k => leoDay.waiting.includes(k)) ? "loading" : "offline");
    /** The listings are in without a keogram and the day is still open: UCalgary posts them as the day goes, so "did not record" is
     *  not said. */
    const stillToCome = (state, found) => leoDay.open && state === "ready" && !found;
    /** The present's page says UTC everywhere (js/now-globe.js); the rest of the site and the app say UT. oneClock: a line made elsewhere, in the page's word. */
    const clockName = () => (window.NOW_GLOBE ? "UTC" : "UT"), oneClock = (s) => (window.NOW_GLOBE && typeof s === "string" ? s.replace(/\bUT\b/g, "UTC") : s);
    function auroraTell(nets, status, hint, cap) {
      if (through.passing) return;
      const sky = skyLine !== "off" && cap ? { sky: oneClock(cap.sky) || null, scale: cap.scale || null, condition: oneClock(cap.condition) || null, ramp: cap.ramp || null, nets: cap.nets || [] } : null;
      const ov = ovalNow();
      const info = {
        nets: NETS_ALL.filter(k => nets.includes(k)).map(k => ({ k, name: NET_NAME[k], color: rgba(NET[k]) })), marks: markWords(),
        coming: skyLine !== "off" && skyNow && skyNow.coming || null,   // the cameras whose picture is still on its way (js/leo-sky.js)
        status: oneClock(status), hint: oneClock(hint), oval: oneClock(ovalCaption(ov)), diffuse: !leoLayer, sky, line: oneClock(skyDrawn),
        stations: !o.onStation ? [] : leoDay.list.map(s => { const m = stationMarks.find(m => m.s.code === s.code); return { code: s.code, name: s.name, on: !!m && m.imaging, color: rgba(m ? m.color : NET[s.nets[0]] ?? NET.themis), sky: air ? oneClock(air.spoken(s.code)) : "" }; })
          .sort((a, b) => (a.code < b.code ? -1 : 1)),
        air: air ? air.info() : null,                      // GROUND: the state of the airport reports, for the card
        // the source of the index that sizes the oval, for the credits
        ovalFrom: ov.al != null ? `AL: OMNI${ov.from ? ` ${ov.from}` : ""}, through NASA CDAWeb.` : ov.kpFrom === "NOAA" ? "Kp: NOAA SWPC." : ov.kpFrom === "OMNI2" ? "Kp: OMNI2, through NASA CDAWeb."
          : ov.kpFrom === "MEC" ? "Kp: MMS MEC, through NASA CDAWeb." : `Kp: assumed. ${(S.kpSrcNow !== undefined && ov.kpSaid) || "No index loaded."}`,
        // the scale's ramp: gray for white light, gist_heat for the red line, none for true color
        ramp: (sky && sky.scale && sky.ramp) || null,
        feet: !o.feet ? null : !window.FieldLines || fieldModel === "off" ? "No spacecraft feet are traced. Field lines are off in View."
          : `Spacecraft feet: ${fieldModel === "igrf" ? "IGRF-14 alone" : `IGRF-14 + T89, ${kpTraced()}`}. ${feetWhy()}`.trimEnd(),
      };
      markKey(info.marks);
      const key = JSON.stringify(info);
      if (key === auroraKey) return;
      auroraKey = key; auroraNow = info;
      window.dispatchEvent(new CustomEvent("hso-aurora"));
    }
    // ── the field lines in the Magnetosphere view (live), as Helios's FieldLineHeroLayer draws them: the line through
    //    each mapped craft in its color over a dark casing (solid closed, dashed open, dash-dot a winding line, faint
    //    dots past Shue's magnetopause, where the model describes nothing), and the optional noon–midnight reference
    //    family in faint white (traced in the worker per two-minute bucket). The part behind the Earth's disc is not drawn. ──
    const REF_BUCKET = 120, WIND_DASH = [7, 3, 1.5, 3];
    const refCache = new Map();                            // `${field}:r${bucket}` → { ref, model }, or "pending"
    function refFamily() {
      const field = fieldKey(), b = Math.floor(time / REF_BUCKET), k = `${field}:r${b}`;
      if (!refCache.has(k)) {
        refCache.set(k, "pending");
        if (refCache.size > 48) refCache.delete(refCache.keys().next().value);
        const tb = (b + 0.5) * REF_BUCKET;
        post([{ key: k, ms: o.feet.epoch(tb), geo: frameAt("geo", tb), kp: kpField(), ref: true }]);
      }
      for (const d of [0, -1, 1, -2, 2]) { const c = refCache.get(`${field}:r${b + d}`); if (c && c !== "pending") return c; }
      return null;                                         // the nearest bucket traced stands in until this one lands
    }
    /** Whether each point is inside the magnetopause drawn now (G), kept on the line until that one changes. */
    function insideOf(l) {
      const B = G.B;
      if (l._mp !== B.key) { l._mask = l.line.map(p => insideShue(p, B)); l._mp = B.key; }
      return l._mask;
    }
    /** The part of a polyline on one side of the magnetopause (want), one subpath per run so the dashes run on; a
     *  segment takes its later point's side; lifted behind the Earth. */
    function linePath(ctx, pts, mask, want, dash) {
      const N = penOf(ctx, dash);
      ctx.beginPath();
      let last = null, pen = null;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (P.hidden(p)) { last = null; pen = null; continue; }
        const q = P.pt(p);
        if (last) {
          if (mask[i] === want) { if (pen !== want) N.move(last[0], last[1]); N.line(q[0], q[1]); }
          pen = mask[i];
        }
        last = q;
      }
    }
    function drawLines(ctx) {
      if (show.ref) {
        const fam = refFamily();
        if (fam) for (const r of fam.ref) {
          if (!(r.line.length > 1)) continue;
          const m = insideOf(r), odd = r.winds || r.topology === "incomplete";
          const dash = odd ? WIND_DASH : r.topology === "closed" ? [] : [5, 4];
          linePath(ctx, r.line, m, true, dash);
          stroke(ctx, `rgba(255,255,255,${r.topology === "closed" ? 0.30 : 0.24})`, 0.7, dash, "round");
          linePath(ctx, r.line, m, false, [1.5, 3]);
          stroke(ctx, "rgba(255,255,255,0.10)", 0.7, [1.5, 3], "round");
        }
      }
      if (!show.lines) return;
      const list = feetAt(time).craft.filter(c => c.line.line && c.line.line.length > 1).sort(mmsLast);
      for (const c of list) {
        const l = c.line, m = insideOf(l), odd = l.winds || l.topology === "incomplete";
        const dash = odd ? WIND_DASH : l.topology === "closed" ? [] : [6, 4];
        linePath(ctx, l.line, m, true, dash);
        stroke(ctx, rgba(DS.well, 0.65), 3, [], "round");
        stroke(ctx, rgba(c.color, odd ? 0.7 : 0.9), 1.3, dash, "round");
        linePath(ctx, l.line, m, false, [1.5, 3.5]);
        stroke(ctx, rgba(c.color, 0.32), 1, [1.5, 3.5], "round");
      }
    }
    /** The present: another Kp is drawn, or another time's ("hso-kp"): the View panel's sentence says it (js/hso.js). */
    let kpTold = "";
    function tellKp() {
      if (S.kpSrcNow === undefined) return;
      const x = kpShown(), is = `${x.kp}|${x.kpSaid}`;
      if (is !== kpTold) { kpTold = is; window.dispatchEvent(new Event("hso-kp")); }
    }
    /** The live page's key under the View menu's lines, on the Magnetosphere rung only. */
    function lineKey() {
      const el = root.querySelector("#scene-key");
      if (!el || !o.feet) return;
      const on = rung === "mag" && (show.lines || show.ref) && fieldModel !== "off" && !!window.FieldLines;
      el.hidden = !on;
      if (!on) return;
      const t = fieldModel === "igrf" ? "IGRF-14 alone" : `IGRF-14 + T89, ${kpTraced()}`;
      if (el.dataset.kp !== t) {
        el.dataset.kp = t;
        el.innerHTML = `<i class="k ln"></i>closed<i class="k ln dash"></i>${pastLimit() ? "past 60 Rₑ" : "open"}<i class="k ln dot"></i>past Shue's (1998) magnetopause · ${t}`;
      }
    }

    // ── the boundary captions, laid along the curves (labelAlong), after the names: each slides along its curve to the free
    //    place nearest its own, and stays there while that is free ──
    const slid = new Map();
    function labelAlong(ctx, pts, s, color, frac, away, kind = "") {
      const n = pts.length;
      if (n <= 8) return;
      const want = frac * (n - 1), font = `9px ${MONO}`, half = names.width(ctx, font, s) / 2, lead = Math.max(1, Math.round(n / 147));
      const on = (u) => { const i = clamp(Math.floor(u), 0, n - 2), t = u - i, a = pts[i], b = pts[i + 1]; return P.pt([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * t]); };
      const at = (u) => {
        const a = on(u), b = on(Math.min(n - 1, u + lead));
        let ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (ang > Math.PI / 2) ang -= Math.PI;
        if (ang < -Math.PI / 2) ang += Math.PI;
        let dy = -6;
        if (away) { const e = P.earth, out = -Math.sin(ang) * (a[0] - e[0]) + Math.cos(ang) * (a[1] - e[1]); dy = out >= 0 ? away : -away; }
        return { a, ang, dy };
      };
      const boxes = (c) => { const co = Math.cos(c.ang), si = Math.sin(c.ang), hx = Math.abs(co) * half / 5 + Math.abs(si) * 5, hy = Math.abs(si) * half / 5 + Math.abs(co) * 5;
        return [-0.8, -0.4, 0, 0.4, 0.8].map(t => { const x = c.a[0] + t * half * co - c.dy * si, y = c.a[1] + t * half * si + c.dy * co; return [x - hx, y - hy, x + hx, y + hy]; }); };
      const free = (u) => u >= 0 && u <= n - 1 && names.free(boxes(at(u))), now = performance.now();
      let k = slid.get(s), to = -1;
      if (k && (k.n !== n || k.kind !== kind)) k = null;
      const home = () => { const step = Math.max(1, n / 110); for (let d = 0; d < n; d += step) { if (free(want + d)) return want + d; if (d && free(want - d)) return want - d; } return -1; };
      if (k && free(k.to)) {
        to = k.to;
        if (Math.abs(to - want) > 1 && now - k.asked > 900) { k.asked = now; const h = home(); if (h >= 0 && Math.abs(h - want) < Math.abs(to - want) - 3) to = h; }
      } else to = home();
      if (to < 0) { slid.delete(s); return; }
      if (!k) k = { u: to, asked: now, last: now, n, kind };
      const e = 1 - Math.exp(-Math.min(now - k.last, 100) / 90);
      k.last = now; k.to = to;
      k.u = calm() || Math.abs(to - k.u) < 0.3 ? to : k.u + (to - k.u) * e;
      if (k.u !== to) request();
      slid.set(s, k);
      const c = at(k.u);
      names.take(boxes(at(to)));
      ctx.save(); ctx.translate(c.a[0], c.a[1]); ctx.rotate(c.ang);
      ctx.font = font; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.setLineDash([]); ctx.lineJoin = "round";
      ctx.lineWidth = 2.6; ctx.strokeStyle = "rgba(10,10,14,0.7)"; ctx.strokeText(s, 0, c.dy);
      ctx.fillStyle = color; ctx.fillText(s, 0, c.dy);
      ctx.restore();
    }

    // ── the axes gizmo and the GSE rulers ──
    function axisDir(v) { return [dot(v, P.basis.right), dot(v, P.basis.down), dot(v, P.basis.toward)]; }
    const FINE = window.HsoDevice && HsoDevice.hand ? 9 : 8;   // the smallest type of the figure: a little larger on a phone and a tablet
    const AXES = [[[1, 0, 0], "+X☉", 0xff7b72], [[0, 1, 0], "+Y", 0x7fd6a0], [[0, 0, 1], "+Z", 0x8fb7ff]];
    function drawAxes(ctx, AXES_ = AXES, name = "GSE") {
      const AXES = AXES_;
      const room = roomOf(P.H), ox = 46 + room.left, L = 16, reach = L + 7, oy = P.H - room.foot - (reach + 11), f = 0.58;
      const planes = [[0, 1], [0, 2], [1, 2]].sort((p, q) =>
        (axisDir(AXES[p[0]][0])[2] + axisDir(AXES[p[1]][0])[2]) - (axisDir(AXES[q[0]][0])[2] + axisDir(AXES[q[1]][0])[2]));
      for (const [i, j] of planes) {
        const da = axisDir(AXES[i][0]), db = axisDir(AXES[j][0]);
        const pa = [ox + da[0] * L * f, oy + da[1] * L * f], pb = [ox + db[0] * L * f, oy + db[1] * L * f];
        const pc = [ox + (da[0] + db[0]) * L * f, oy + (da[1] + db[1]) * L * f];
        if (Math.abs((pa[0] - ox) * (pb[1] - oy) - (pb[0] - ox) * (pa[1] - oy)) <= 12) continue;
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(...pa); ctx.lineTo(...pc); ctx.lineTo(...pb); ctx.closePath();
        ctx.fillStyle = rgba(AXES[i][2], 0.16); ctx.fill();
        stroke(ctx, rgba(AXES[j][2], 0.22), 0.6);
      }
      for (const [v, lab, col] of AXES.slice().sort((p, q) => axisDir(p[0])[2] - axisDir(q[0])[2])) {
        const d = axisDir(v), l = Math.max(Math.hypot(d[0], d[1]), 1e-4), inPlane = Math.min(1, l), a = 0.30 + 0.55 * inPlane;
        const tip = [ox + d[0] * L, oy + d[1] * L], ux = d[0] / l, uy = d[1] / l;
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(...tip);
        ctx.moveTo(...tip); ctx.lineTo(tip[0] - ux * 5 - uy * 3, tip[1] - uy * 5 + ux * 3);
        ctx.moveTo(...tip); ctx.lineTo(tip[0] - ux * 5 + uy * 3, tip[1] - uy * 5 - ux * 3);
        stroke(ctx, rgba(col, a), 1.3);
        if (inPlane > 0.18) text(ctx, lab, ox + d[0] * (L + 7), oy + d[1] * (L + 7), `600 ${FINE}px ${MONO}`, rgba(col, Math.min(1, a + 0.15)));
      }
      text(ctx, name, ox, oy - (reach + 10), `${FINE}px ${MONO}`, "rgba(255,255,255,0.40)");
    }
    function niceStep(raw) {
      if (!(raw > 0) || !isFinite(raw)) return 1;
      const e = Math.floor(Math.log10(raw)), f = raw / 10 ** e;
      return (f <= 1 ? 1 : f <= 5 ? 5 : 10) * 10 ** e;
    }
    /** A tick's value with as many decimals as its step needs (0.05 → "0.15", not "0.1"). */
    const fmtTick = (v, st) => (v >= 1000 ? fmtRE(v) : v.toFixed(Math.max(0, -Math.floor(Math.log10(st) + 1e-9))));
    const fmtRE = (v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : Math.abs(v - Math.round(v)) > 1e-9 ? v.toFixed(1) : v.toFixed(0));
    /** The ticks k·step along axis v that land on the figure (screen coordinate i between 20 and L − 20), from wherever the
     *  origin is: on screen or not, as a zoomed view's rulers need (Helios's rulers off-origin). [k, point, sign] with
     *  |k| ≥ 1, at most 400. */
    function rulerTicks(v, step, i, L, at = (v, k) => v.map(x => x * k)) {
      const o0 = P.pt(at(v, 0))[i], d = P.pt(at(v, step))[i] - o0;
      if (!(Math.abs(d) > 1e-9)) return [];
      let a = (20 - o0) / d, b = (L - 20 - o0) / d;
      if (a > b) [a, b] = [b, a];
      const out = [];
      for (let k = Math.ceil(a); k <= Math.floor(b) && out.length < 400; k++) {
        if (k === 0) continue;
        out.push([Math.abs(k), P.pt(at(v, k * step)), k > 0 ? "+" : "−"]);
      }
      return out;
    }
    /** `from`: where the rulers read 0, and `per` how many of the scene's units one labeled unit is: on the Sun view the
     *  Sun and 1 AU, as in Helios; elsewhere the center and 1. */
    function drawRulers(ctx, unit, from = [0, 0, 0], per = 1) {
      const at = (v, k) => [from[0] + v[0] * k * per, from[1] + v[1] * k * per, from[2] + v[2] * k * per];
      const room = roomOf(P.H), W = P.W, H = P.H - room.foot, c = P.pt(from), leftSkipX = 46 + 42 + room.left, bottomSkipY = 76, font = `500 ${Math.max(8.5, FINE)}px ${MONO}`, over = overScene();
      // no number under the title, the buttons or a card
      const clear = (x, y, w) => !over.some(b => x + w > b[0] && x - w < b[2] && y + 5 > b[1] && y - 5 < b[3]);
      const px = (v, horiz) => { const p = P.pt(at(v, 1)); return Math.abs(horiz ? p[0] - c[0] : p[1] - c[1]); };
      const step = (per, minPx) => { if (!(per > 0.02)) return null; const s = niceStep(minPx / per); return isFinite(s) && s > 0 && s * per <= 4000 ? s : null; };
      const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v, i) => ({ v, col: AXES[i][2] }));
      let hIdx = 0;
      for (let i = 1; i < 3; i++) if (px(axes[i].v, true) > px(axes[hIdx].v, true)) hIdx = i;
      const hA = axes[hIdx], perX = px(hA.v, true), stepX = step(perX, 54);
      if (stepX) {
        const yB = H - 8, minorPx = stepX * perX / 2;
        for (const [k, p, s] of rulerTicks(hA.v, stepX, 0, W, at)) {
          {
            ctx.beginPath(); ctx.moveTo(p[0], yB); ctx.lineTo(p[0], yB - 5); stroke(ctx, rgba(hA.col, 0.6), 1);
            if (minorPx >= 13) {
              const hx = p[0] - (p[0] - c[0]) / (2 * k);
              if (hx > 20 && hx < W - 20) { ctx.beginPath(); ctx.moveTo(hx, yB); ctx.lineTo(hx, yB - 3); stroke(ctx, rgba(hA.col, 0.32), 1); }
            }
            if (p[0] > leftSkipX && p[0] < W - 152 && clear(p[0], yB - 12, 12)) text(ctx, `${s}${fmtTick(k * stepX, stepX)}`, p[0], yB - 12, font, rgba(hA.col, 0.85));
          }
        }
        if (c[0] > leftSkipX && c[0] < W - 152) {
          ctx.beginPath(); ctx.moveTo(c[0], yB); ctx.lineTo(c[0], yB - 6); stroke(ctx, rgba(hA.col, 0.75), 1);
          text(ctx, unit ? `0 ${unit}` : "0", c[0], yB - 12, font, rgba(hA.col, 0.85));
        }
      }
      let vIdx = -1;
      for (let i = 0; i < 3; i++) if (i !== hIdx && (vIdx < 0 || px(axes[i].v, false) > px(axes[vIdx].v, false))) vIdx = i;
      const vA = axes[vIdx], perV = px(vA.v, false), stepV = step(perV, 44);
      if (stepV) {
        const xL = 9 + room.left, minorPx = stepV * perV / 2;
        for (const [k, p, s] of rulerTicks(vA.v, stepV, 1, H, at)) {
          {
            ctx.beginPath(); ctx.moveTo(xL, p[1]); ctx.lineTo(xL + 5, p[1]); stroke(ctx, rgba(vA.col, 0.6), 1);
            if (minorPx >= 13) {
              const hy = p[1] - (p[1] - c[1]) / (2 * k);
              if (hy > 20 && hy < H - 20) { ctx.beginPath(); ctx.moveTo(xL, hy); ctx.lineTo(xL + 3, hy); stroke(ctx, rgba(vA.col, 0.32), 1); }
            }
            if (p[1] > 60 && p[1] < H - bottomSkipY && clear(xL + 22, p[1], 13)) text(ctx, `${s}${fmtTick(k * stepV, stepV)}`, xL + 9, p[1], font, rgba(vA.col, 0.85), "left");
          }
        }
        if (c[1] > 60 && c[1] < H - bottomSkipY && clear(xL + 22, c[1], 13)) {
          ctx.beginPath(); ctx.moveTo(xL, c[1]); ctx.lineTo(xL + 6, c[1]); stroke(ctx, rgba(vA.col, 0.75), 1);
          text(ctx, unit && per !== 1 ? `0 ${unit}` : "0", xL + 9, c[1], font, rgba(vA.col, 0.85), "left");
        }
      }
    }

    // ── the insets: the IMF clock dial, the formation and its TQF ──
    function roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
    function formationAt(t) {                               // (null where one of the four has no position. Until 2026-12-28 the last one was held for up to 300 s)
      const F = S.mms.formation, rel = { 1: [0, 0, 0] };
      if (!spans(F.t, t) || inHole(F.t, t, 600) || !orbitAt(t)) return null;
      for (const n of [2, 3, 4]) rel[n] = lerpTrack(F.t, F.rel[n], t);
      const cen = [0, 1, 2].map(i => (rel[1][i] + rel[2][i] + rel[3][i] + rel[4][i]) / 4);
      const v = [1, 2, 3, 4].map(n => [n, [0, 1, 2].map(i => rel[n][i] - cen[i])]);
      const a = [0, 1, 2].map(i => rel[2][i] - rel[1][i]), b = [0, 1, 2].map(i => rel[3][i] - rel[1][i]), c = [0, 1, 2].map(i => rel[4][i] - rel[1][i]);
      const vol = Math.abs(a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      const e = [];
      for (let i = 1; i <= 4; i++) for (let j = i + 1; j <= 4; j++) e.push(len3([0, 1, 2].map(k => rel[i][k] - rel[j][k])));
      const mean = e.reduce((p, q) => p + q, 0) / 6;
      return { v, maxR: Math.max(...v.map(x => len3(x[1])), 1e-4), tqf: mean > 0 ? clamp(vol / (mean ** 3 / (6 * Math.SQRT2)), 0, 1) : 0, sep: mean };
    }
    /** The formation at the time shown, where MMS is shown and all four have a position, else null. */
    const formationNow = () => (shows("mms") ? formationAt(time) : null);
    /** The insets' foot: on a narrow figure they stand above the time bar, which reaches under them there. So they do on an upright tablet, where the bar stands over the present's sheet (roomOf). */
    const insets = () => P.W >= 520 && P.H - roomOf(P.H).foot >= 420, insetsLeft = () => P.W - 12 - (formationNow() ? 176 : 48);   // whether the formation and the clock angle have room, and where they begin
    const insetFoot = () => { const f = roomOf(P.H).foot; return P.H - (f ? f + 46 : P.W < 800 ? 80 : 46); };
    function drawInsets(ctx, w) {
      const W = P.W, H = P.H, foot = insetFoot(), F = formationNow();
      // the TQF and the mean separation, bottom right; not under a time bar that reaches there (a phone)
      if (F && !overScene().some(b => b[2] > W - 90 && b[0] < W - 12 && b[3] > H - 42 && b[1] < H - 12)) {
        text(ctx, `${F.sep.toFixed(0)} km sep`, W - 12, H - 18, `11px ${MONO}`, rgba(DS.textSecondary2), "right");
        text(ctx, `TQF ${F.tqf.toFixed(2)}`, W - 12, H - 34, `600 13px ${MONO}`, rgba(DS.green), "right");
      }
      formDots = [];
      if (!insets()) return;
      if (!F) { imfDial(ctx, w, W - 12 - 44, foot - 56); return; }
      // the formation, magnified, in the figure's own orientation
      const label = `Formation · ${F.maxR.toFixed(0)} km`;
      ctx.font = `8px ${MONO}`;
      const bw = Math.max(56, ctx.measureText(label).width) + 10, bh = 56 + 2 + 10 + 10, bx = W - 12 - bw, by = foot - bh;
      roundRect(ctx, bx, by, bw, bh, 7); ctx.fillStyle = rgba(DS.screenAlt, 0.6); ctx.fill(); stroke(ctx, rgba(DS.hairline, 0.10), 1);
      const s = (56 / 2 - 7) / F.maxR, ca = Math.cos(P.az), sa = Math.sin(P.az), ct = Math.cos(P.tilt), st = Math.sin(P.tilt);
      const icx = bx + bw / 2, icy = by + 5 + 28;
      const place = (v) => { const x1 = v[0] * ca - v[1] * sa, y1 = v[0] * sa + v[1] * ca; return [icx - x1 * s, icy + (y1 * ct - v[2] * st) * s]; };
      // dots that would lie on each other stand side by side: where one of the four is far from the others, those were one dot
      const at = MMSL.beside(F.v.map(([, v]) => place(v)), 5.6);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) { ctx.moveTo(...at[i]); ctx.lineTo(...at[j]); }
      stroke(ctx, "rgba(255,255,255,0.25)", 0.7);
      for (const [i, [n]] of F.v.entries()) { const q = at[i]; circle(ctx, q[0], q[1], 2.5, rgba(PROBE[n])); formDots.push({ n, q }); }
      text(ctx, label, icx, by + bh - 9, `8px ${MONO}`, rgba(DS.textMuted));
      imfDial(ctx, w, bx - 8 - 44, by + bh - 56);
    }
    /** Where the insets stand, bottom right: no name goes there. */
    function insetsBlock() {
      names.block([P.W - 104, P.H - 44, P.W, P.H]);
      if (insets()) names.block([insetsLeft(), insetFoot() - 84, P.W, P.H - 40]);
    }
    /** The IMF clock angle, from the Sun: 0° north, 180° south; a 44 × 56 box with its top left at (dx, dy). */
    function imfDial(ctx, w, dx, dy) {
      if (isFinite(w.by) && isFinite(w.bz)) {
        const dw = 44, dh = 34 + 2 + 10 + 10, col = w.bz < 0 ? DS.gold : DS.accentLight;
        roundRect(ctx, dx, dy, dw, dh, 7); ctx.fillStyle = rgba(DS.screenAlt, 0.6); ctx.fill(); stroke(ctx, rgba(DS.hairline, 0.10), 1);
        const cx = dx + dw / 2, cy = dy + 5 + 17, theta = Math.atan2(w.by, w.bz);
        ctx.beginPath(); ctx.arc(cx, cy, 16.5, 0, TAU); stroke(ctx, rgba(DS.hairline, 0.18), 1);
        text(ctx, "N", cx, cy - 13, `700 6px ${MONO}`, rgba(DS.textMuted)); text(ctx, "S", cx, cy + 13, `700 6px ${MONO}`, rgba(DS.textMuted));
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(theta);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -12); stroke(ctx, rgba(col), 2, null, "round");
        ctx.restore();
        circle(ctx, cx, cy, 1.75, rgba(col));
        const bt = Math.hypot(w.by, w.bz), ang = bt > 0 ? Math.acos(clamp(w.bz / bt, -1, 1)) * 180 / Math.PI : 0;
        text(ctx, `θc ${ang.toFixed(0)}°`, cx, dy + dh - 9, `600 8px ${MONO}`, rgba(col));
      }
    }

    // ── one frame ──
    let pending = false, swOpen = true, mixCv = null;      // (swOpen: whether the solar wind's card was up when the view last stood still)
    function request() { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; draw(); }); } }
    function draw() {
      if (!cv.clientWidth || !cv.clientHeight) return;
      seen = new Set(); asked = false;
      drawFrame();
      if (askBtn && !asked) askBtn.hidden = true;
      if (through.passing) return;                                 // (the missions in view are told once the view stands still)
      const key = [...seen].sort().join(",");
      if (key !== seenKey) { seenKey = key; window.dispatchEvent(new CustomEvent("hso-missions", { detail: key ? key.split(",") : [] })); }
    }
    function drawFrame() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2), W = cv.clientWidth, H = cv.clientHeight;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const ctx = cv.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const top = root.querySelector(".hso-head") ? Math.min(92, root.querySelector(".hso-head").offsetHeight + 14) : 0;
      P = project(W, H, top);
      geometry(time);
      lineKey(); tellKp();
      // (a view's own cards open once it stands still; between the Magnetosphere, Moon and L1 views the solar wind's stays)
      root.classList.toggle("far", rung === "sun" || rung === "leo" || rung === "interstellar" || rung === "jupiter" || rung === "mars" || rung === "mercury" || (through.passing && !swOpen));
      if (!through.passing) swOpen = !root.classList.contains("far");
      if (jupBox) jupBox.hidden = through.passing || rung !== "jupiter";
      root.classList.toggle("jup", rung === "jupiter");
      // every rung's card and class are set before any rung draws and returns (set after the Jupiter rung's return, the
      // Interstellar card stayed up on Jupiter, as the Mars card did)
      if (marsBox) marsBox.hidden = through.passing || rung !== "mars";
      root.classList.toggle("mars", rung === "mars");
      if (mercuryBox) mercuryBox.hidden = through.passing || rung !== "mercury";
      root.classList.toggle("mercury", rung === "mercury");
      if (farCard) farCard.hidden = through.passing || rung !== "interstellar";
      if (!through.passing) foldCards();
      root.classList.toggle("ism", rung === "interstellar");
      if (through.glide && through.glide.mix < 1) {
        // [zoom] the view left at the scale on screen, and this one over it as far as it has come. The two are whole pictures,
        // so that a line drawn in three strokes fades as one. Each keeps the places of its own names
        const mine = [rung, P, names];
        if (namesOf !== through.glide) { namesOf = through.glide; namesLeft = names; names = mine[2] = newNames(); }
        rung = through.glide.from; P = project(W, H, top, through.glide.old); names = namesLeft;
        try { drawView(ctx, dpr); drawFurniture(ctx); } finally { [rung, P, names] = mine; }
        if (through.glide.mix > 0) {
          if (!mixCv) mixCv = document.createElement("canvas");
          if (mixCv.width !== cv.width || mixCv.height !== cv.height) { mixCv.width = cv.width; mixCv.height = cv.height; }
          const over = mixCv.getContext("2d");
          over.setTransform(dpr, 0, 0, dpr, 0, 0);
          drawView(over, dpr); drawFurniture(over);
          ctx.globalAlpha = through.glide.mix; ctx.drawImage(mixCv, 0, 0, W, H); ctx.globalAlpha = 1;
        }
      } else drawFurniture(drawView(ctx, dpr) || ctx);
      updateSW();
      if (through.glide) { through.drawWay(ctx, (str, x, y, color) => text(ctx, str, x, y, `9px ${MONO}`, color)); through.drawn(); }   // [zoom]
    }
    /** A view's axes, rulers and insets: part of its picture, so that they fade with it while the views change. */
    function drawFurniture(ctx) {
      if (rung === "interstellar") drawAxes(ctx, FAR_AXES, "ECLIPTIC");
      else if (rung === "jupiter") { drawAxes(ctx, AXES, "JSO"); drawJupPole(ctx); drawRulers(ctx, "R♃"); }
      else if (rung === "mars" || rung === "mercury") { drawAxes(ctx, AXES, "MSO"); drawRulers(ctx, rung === "mars" ? "Rₘ" : "R☿"); }
      else if (rung === "sun") { drawAxes(ctx); drawRulers(ctx, "AU", [AU, 0, 0], AU); }
      else if (rung === "leo") { if (!leoLayer) drawAxes(ctx); }   // (the strip of time stands there at the present)
      else { drawAxes(ctx); drawRulers(ctx, "Rₑ"); drawInsets(ctx, G.w); }
    }
    /** The sky, and a view's own drawing over it, by the camera P. */
    function drawView(ctx, dpr) {
      const B = G.B;
      rings = [];
      drawStars(ctx, dpr);
      namesBegin();
      if (rung === "jupiter") { drawJupiter(ctx, dpr); return; }
      if (rung === "mars") { drawMars(ctx, dpr); return; }
      if (rung === "mercury") { drawMercury(ctx, dpr); return; }
      if (rung === "interstellar") { drawInterstellar(ctx); namesEnd(ctx); return; }
      if (rung === "sun") {
        drawHelio(ctx, dpr);
        // (clear of the cards at the lower right: over them on a phone, where they are as wide as the view)
        const say = through.passing ? "" : sunCraftLine(), slim = P.W < 700, phone = slim && !roomOf(P.H).foot;   // (the present's phone has its cards in View: the line lies at the foot there)
        if (say) sceneNote(ctx, say, phone ? 118 : Math.min(P.H - 106, noteTop - 16), { right: P.W - (slim ? 14 : 312), again: /did not /.test(say), low: true, move: phone ? 1 : -1 });
        namesEnd(ctx); return;
      }
      const sun = skySun();
      if (sun) drawSkySun(ctx, sun);
      drawSkyPlanets(ctx);
      if (rung === "leo") {
        seedsApart(hasMMS && mmsSpread(time) > FEET_KM);
        ctx = drawLEO(ctx, dpr) || ctx;
        if (o.feet && window.FieldLines && fieldModel !== "off") for (const c of feetSeeds(time, true)) if (c.p && len3(c.p) > 1.05 && insideShue(c.p, B)) saw(c.m);
        const word = sun && [sun.q[0], sun.q[1] + Math.max(12, 3 * sun.r) + 6];
        if (sun && word[1] > 7 && !nameAt(word, 20) && !overScene().some(q => word[0] + 20 > q[0] && word[0] - 20 < q[2] && word[1] + 6 > q[1] && word[1] - 6 < q[3])) { text(ctx, "☀ Sun", ...word, `600 10px ${MONO}`, "#FFE08A"); names.block([word[0] - 21, word[1] - 7, word[0] + 21, word[1] + 7]); }   // (a planet beside it puts its name elsewhere)
        namesEnd(ctx);
        return ctx;
      }

      // the magnetosheath between the shock and the magnetopause, the magnetosphere's body, the shock and the
      // magnetopause's soft three-stroke rim, gold under a southward IMF
      const rim = B.south ? DS.gold : 0x9fd6ff, vis = Math.sin(P.tilt);
      // A boundary has one strong line, as in the app: its cut through the GSE X–Y plane, over a faint mesh as the view
      // tilts. Seen from the side that cut is one line through the Earth, and the surface's outline takes its place.
      const edgeOn = clamp((vis - 0.90) / 0.09, 0, 1), bold = edgeOn * edgeOn * (3 - 2 * edgeOn), flat = 1 - 0.75 * bold;
      if (show.bs && show.mp) {
        shape(ctx, [G.bs, G.mp], true);
        ctx.fillStyle = tailShade(ctx, 0x2a4a6e, 0.20); ctx.fill("evenodd");
      }
      if (show.mp) { shape(ctx, [G.mp], true); ctx.fillStyle = tailShade(ctx, 0x14365f, 0.20); ctx.fill(); }
      if (show.bs) { path(ctx, G.bs, [5, 4], true); stroke(ctx, tailShade(ctx, 0x6fb0e0, 0.5 * flat), 1, [5, 4]); }
      if (show.mp) {
        path(ctx, G.mp, null, true);
        stroke(ctx, tailShade(ctx, rim, 0.10 * flat), 6); stroke(ctx, tailShade(ctx, rim, 0.22 * flat), 3); stroke(ctx, tailShade(ctx, rim, 0.85 * flat), 1.2);
        for (const g of earlier(time)) { path(ctx, g.pts, [2, 3], true); stroke(ctx, tailShade(ctx, rim, 0.26 * g.alpha * flat), 1, [2, 3]); }
      }
      // the 3-D shells and the plasma sheet, fading in as the view tilts
      let mpEdge = null, bsEdge = null;
      if (vis > 0.02) {
        const Wf = wireframe(), mpC = B.south ? DS.gold : 0x8fd0ff;
        if (show.bs && Wf.bs) bsEdge = drawShell(ctx, Wf.bs, 0x6fb0e0, 0.24, [4, 4], [[1, 0.5, [5, 4]]], vis, bold);
        if (show.mp) mpEdge = drawShell(ctx, Wf.mp, mpC, 0.30, [], [[6, 0.08], [3, 0.18], [1.2, 0.75]], vis, bold);
      }
      if (vis > 0.05) {
        const psi = clamp(B.lin.tilt, -0.6, 0.6), zNS = (x) => Math.tan(psi) * Math.min(-x, 12);
        const xs = Array.from({ length: 26 }, (_, i) => -10 - 50 * i / 25);
        // the sheet is GSM's: a point z_GSM above the Sun–Earth line is at GSE (z sin θ, z cos θ) in Y–Z
        const sT = Math.sin(B.lin.theta || 0), cT = Math.cos(B.lin.theta || 0), ns = (x, z) => [x, z * sT, z * cT];
        // its edges are not sharp, nor drawn so: five slabs on each other, the innermost thinnest, faint at its near end
        const a0 = P.pt(ns(-8, zNS(-8))), a1 = P.pt(ns(-60, zNS(-60))), long = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) >= 1;
        const along = (a) => { if (!long) return rgba(0xffa050, a); const g = ctx.createLinearGradient(a0[0], a0[1], a1[0], a1[1]); g.addColorStop(0, rgba(0xffa050, 0)); g.addColorStop(0.22, rgba(0xffa050, a)); g.addColorStop(0.55, rgba(0xffa050, a)); g.addColorStop(1, rgba(0xffa050, 0)); return g; };
        for (const h of [3, 2.4, 1.8, 1.2, 0.6]) {
          shape(ctx, [xs.map(x => ns(x, zNS(x) + h)).concat(xs.slice().reverse().map(x => ns(x, zNS(x) - h)))]);
          ctx.fillStyle = along(0.034 * vis); ctx.fill();
        }
        path(ctx, xs.map(x => ns(x, zNS(x))), [5, 4]); stroke(ctx, tailShade(ctx, 0xff8c4d, 0.5 * vis), 0.9, [5, 4]);
        if (vis > 0.3) {
          const on = (x, up) => P.pt(ns(x, zNS(x) + up));
          names.add({ key: "sheet", q: on(-30, 0), r: 0, prio: 12, at: [[-30, 4.5], [-30, -4.5], [-38, 4.5], [-38, -4.5], [-22, 4.5], [-22, -4.5], [-46, 4.5]].map(([x, u]) => on(x, u)), rows: oneLine("plasma sheet", `9px ${MONO}`, rgba(0xffa050, 0.9 * vis)) });
        }
      }
      // the dipole's L = 4, 6.5 and 9 shells where they cross its equator, and the noon–midnight lines when tilted
      const SM = frameAt("sm", time), dip = (x, y, z) => mul(SM, [x, y, z]);
      drawBelts(ctx, P, SM, time);
      [4, 6.5, 9].forEach((L, i) => {
        const a = 0.30 - i * 0.07;
        path(ctx, Array.from({ length: 73 }, (_, k) => dip(L * Math.cos(TAU * k / 72), L * Math.sin(TAU * k / 72), 0)));
        stroke(ctx, tailShade(ctx, 0x5b8cff, a), 0.8);
        if (vis <= 0.05) return;
        const lamMax = Math.acos(Math.sqrt(1 / L));
        for (const sg of [1, -1]) {
          path(ctx, Array.from({ length: 41 }, (_, k) => { const lam = -lamMax + 2 * lamMax * k / 40, r = L * Math.cos(lam) ** 2; return dip(sg * r * Math.cos(lam), 0, r * Math.sin(lam)); }));
          stroke(ctx, rgba(0x5b8cff, a * vis), 0.8);
        }
      });
      // the Earth's umbra
      {
        shape(ctx, [[[0, 1, 0], [-45, 0.82, 0], [-45, -0.82, 0], [0, -1, 0]]]);
        const p0 = P.earth, p1 = P.pt([-45, 0, 0]);
        if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) >= 1) {
          const g = ctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
          g.addColorStop(0, "rgba(0,0,0,0.34)"); g.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = g; ctx.fill();
        }
      }
      // the field topology (the demo's own)
      if (show.topo && topoSegs) {
        for (const [k, col, a] of [["closed", "150,200,255", 0.38], ["open", "190,160,255", 0.34]]) {
          ctx.beginPath();
          const N = penOf(ctx); for (const run of topoSegs[k]) for (let i = 0; i < run.length; i++) { const q = P.pt(run[i]); if (i) N.line(q[0], q[1]); else N.move(q[0], q[1]); }
          stroke(ctx, `rgba(${col},${a})`, 0.8);
        }
      }
      mmsNow();
      if (MM) drawMMSOrbits(ctx);
      if (shows("themis")) for (const th of S.themis) {
        if (th.path && curveOf(th)) trail(ctx, curveOf(th), th.path.a, th.path.b, "rgba(255,255,255,0.22)", 0.9, [3, 3]);
        else { path(ctx, th.track, [3, 3]); stroke(ctx, "rgba(255,255,255,0.22)", 0.9, [3, 3]); }
      }
      drawEarth(ctx, dpr);
      if (o.feet && window.FieldLines && fieldModel !== "off") drawLines(ctx);

      const flAll = fleetNow(), fl = flAll.filter(x => showsFleet(x.f)), thNow = inFlight(S.themis).map(x => P.pt(posAt(x, time)));
      for (const x of flAll) saw(fleetMission(x.f));
      if (hasMMS && [1, 2, 3, 4].some(n => { const p = probeAt(n, time); return p && onCanvas(P.pt(p)); })) saw("mms");
      if (thNow.some(onCanvas)) saw("themis");
      names.mark(P.earth[0], P.earth[1], P.scale * earthR(P.scale) + 2);
      drawMMS(ctx); drawThemis(ctx); drawFleet(ctx, fl);
      drawL1Lags(ctx);
      if (rung === "l1") drawCMEArrivals(ctx, flAll);
      if (sun) names.add({ key: "sky-Sun", q: sun.q, r: Math.max(12, 3 * sun.r), gaps: [1], sides: "BARL", prio: 21, rows: oneLine("☀ Sun", `600 10px ${MONO}`, "#FFE08A") });
      // the clickable rings over each spacecraft; the one the pointer is on is drawn full
      for (const r of rings) {
        const lit = hover && hover.ring && hover.ring.name === r.name;
        ctx.beginPath(); ctx.arc(r.q[0], r.q[1], (r.r || RING) - 0.65, 0, TAU);
        stroke(ctx, rgba(r.color, lit ? 1 : 0.85), lit ? 2 : 1.3);
      }
      insetsBlock();
      // before the names, which leave it its room
      if (!through.passing) {
        const say = lateLine(), y = Math.min(P.H - (rung === "l1" ? 106 : P.W < 600 ? 103 : 90), noteTop - 16, window.NOW_GLOBE ? barY - 20 : Infinity);   // on a phone clear of the time bar's mark; the present's rows of readings lie over the view's foot: above its bar
        if (say) sceneNote(ctx, say, y, { right: insets() ? insetsLeft() - 10 : P.W - 14, again: missed(), low: true, move: -1 });
      }
      { const at = [[-18, 0], [-26, 0], [-34, 0], [-18, 7], [-18, -7], [-30, 8], [-30, -8]].map(([x, y]) => P.pt([x, y, 0])); names.add({ key: "tail", q: at[0], r: 0, at, prio: 10, rows: oneLine("magnetotail", `9px ${MONO}`, "rgba(255,255,255,0.5)") }); }
      namesEnd(ctx);
      // the boundaries' names, along their cuts from above, along their outlines from the side
      const side = bold > 0.5, mpL = side && mpEdge ? mpEdge : G.mp, bsL = side && bsEdge ? bsEdge : G.bs, kind = side ? "limb" : "cut";
      if (show.mp) labelAlong(ctx, mpL, "MAGNETOPAUSE", B.south ? rgba(DS.gold, 0.9) : rgba(0x8fd0ff, 0.9), 0.30, 0, kind);
      if (show.bs) labelAlong(ctx, bsL, "BOW SHOCK", rgba(0x34d27b, 0.85), 0.265, 0, kind);
      if (show.mp) labelAlong(ctx, mpL, "magnetosheath", rgba(0x5b8cff, 0.85), 0.165, 11, kind);
    }

    // ── the solar-wind card (SolarWindCallout) ──
    function updateSW() {
      if (!swBox) return;
      const w = G.w, Dp = w.n > 0 && w.v > 0 ? 2e-6 * w.n * w.v * w.v : NaN, south = isFinite(w.bz) && w.bz < 0;
      const f = (v, d, u) => (isFinite(v) ? `${v.toFixed(d)} ${u}` : "—");
      const html = `<p class="sw-h"><b>SOLAR WIND</b><span>OMNI</span></p>` +
        `<p><span>Speed</span><b>${f(w.v, 0, "km/s")}</b></p><p><span>Density</span><b>${f(w.n, 1, "cm⁻³")}</b></p>` +
        `<p><span>IMF Bz</span><b>${isFinite(w.bz) ? (w.bz >= 0 ? "+" : "") + w.bz.toFixed(1) + " nT" : "—"}</b></p>` +
        `<p><span>Dyn. press</span><b>${f(Dp, 1, "nPa")}</b></p>` +
        (south ? `<p class="sw-s">southward · geoeffective</p>` : "") +
        `<p class="sw-t">${o.day || "Oct 16"} · ${o.clock(w.t - 30).slice(0, 5)} UTC</p>`;
      if (swBox.dataset.html !== html) { swBox.innerHTML = html; swBox.dataset.html = html; swBox.classList.toggle("south", south); }
    }

    // ── pointing: drag to turn the view (azimuth, tilt), click a spacecraft, hover the orbit ──
    const hit = (x, y, touch) => {
      if (through.glide) return null;                       // [zoom] (nothing to point at on the way)
      if (rung === "interstellar") return null;             // nothing opens from this rung; its markers name themselves on hover
      if (rung === "jupiter" || rung === "mars" || rung === "mercury") {
        let near = null;
        for (const m of rung === "mars" ? marsHits : rung === "mercury" ? mercuryHits : jupHits) { const d = Math.hypot(m.q[0] - x, m.q[1] - y); if (d < m.r && (!near || d < near.d)) near = { ring: m.ring, d }; }
        return near ? { ring: near.ring } : null;
      }
      if (rung === "leo") {
        for (const L of legendLinks) if (x >= L.x && x <= L.x + L.w && y >= L.y && y <= L.y + L.h) return { link: L };
        const sat = sats && sats.on ? sats.hit(x, y, touch ? 18 : undefined) : null, n = nature && nature.on ? nature.hit(x, y, touch) : null;   // (a finger is wider than a pointer)
        if (sat && !(n && n.d < Math.hypot(sat.x - x, sat.y - y))) return { ring: sat.ring };   // SATELLITES: they are above everything on the ground; of one and an event under it the nearer
        // the nearer of a camera and a magnetometer; at one place the camera, whose window shows both (GROUND)
        let cam = null;
        for (const m of stationMarks) { const d = Math.hypot(m.q[0] - x, m.q[1] - y); if (d < 8 && (!cam || d < cam.d)) cam = { m, d }; }
        const g = ground && ground.on ? ground.hit(x, y) : null;
        if (n && !(cam && cam.d <= n.d) && !(g && !g.shaft && g.d <= n.d)) return { ring: { kind: "nature", name: n.name, event: n.id } };   // NATURE
        if (cam && !(g && !g.shaft && g.d < cam.d - 1)) return { ring: { kind: "station", name: cam.m.s.name, code: cam.m.s.code, m: cam.m } };
        return g ? { ring: { kind: "mag", name: g.code, mag: g.code } } : null;
      }
      if (rung === "sun") {
        let near = null;
        for (const m of helioHits.concat(cmeHits.filter(h => h.q))) { const d = Math.hypot(m.q[0] - x, m.q[1] - y); if (d < (m.r || 11) && (!near || d < near.d)) near = { ring: m.ring, d }; }
        if (near) return { ring: near.ring };
        for (const m of cmeHits) if (m.box && x >= m.box[0] && x <= m.box[2] && y >= m.box[1] && y <= m.box[3]) return { ring: m.ring };
        return o.sunClick && sunHit && Math.hypot(sunHit.q[0] - x, sunHit.q[1] - y) < sunHit.r ? { ring: { kind: "sun", name: "Sun" } } : null;
      }
      let best = null;
      for (const dot of formDots) { const d = Math.hypot(dot.q[0] - x, dot.q[1] - y); if (d < 6.5 && (!best || d < best.d)) best = { dot, d }; }
      if (best) return { dot: best.dot };
      for (const r of rings) { const d = Math.hypot(r.q[0] - x, r.q[1] - y); if (d < 14 && (!best || d < best.d)) best = { ring: r, d }; }
      if (!best && o.onEarth && P) {                       // the Earth itself: the host's solar-wind window
        const e = P.earth, rr = Math.max(9, P.scale * (rung === "mag" ? earthR(P.scale) : 1) * 1.1);
        if (Math.hypot(e[0] - x, e[1] - y) < rr) return { earth: true };
      }
      return best;
    };
    function nearestOrbit(x, y) {
      if (!MM) return null;
      const [a, b] = turnDrawn(), view = eye();
      let best = null;
      for (const n of [1, ...MM.far]) { const h = ScenePaths.nearest(MT[n], a, b, view, x, y); if (h && h.d < 26 && (!best || h.d < best.d - 0.5)) best = Object.assign(h, { n, whose: MM.far.length > 0 }); }
      return best;
    }
    /** Whose magnetopause a region's name goes by, and whose is drawn: near the cusps the two are up to a few R_E apart, and a craft can be inside the one and
     *  outside the other. Nothing for the names the bow shock decides: that one is drawn as it is judged. */
    const mpWhose = (name) => (name === "—" ? [] : [...(/^(Solar wind|Bow shock)$/.test(name) ? [] : [`Region: Shue 1998.${show.mp ? " Drawn: Lin 2010." : ""}`]), ...windFrom()]);
    /** Which of OMNI's two versions the boundaries are drawn from: "Wind: OMNI HRO2.", and the field's where that is another's. Nothing for an assumed wind, nor at the present. */
    function windFrom() {
      const { plasma, field, joined } = G.w, [p, f] = [plasma, field].map(x => (x && x.from) || ""), none = joined && S.lacks && ((S.lacks().wind || {}).empty || []).includes("HRO2") ? " (HRO2 has no data here)" : "";
      return !p && !f ? [] : [`Wind: OMNI ${p || f}${none}.${p && f && p !== f ? ` Its field: ${f}.` : ""}`];
    }
    function showCard(h) {
      if (card.classList.contains("st")) { card.classList.remove("st"); stationKey = ""; }
      if (!h) { card.hidden = true; return; }
      const p = MT[h.n].at(h.t), [[name, col], wind] = settled(() => [region(p, geometry(time).B), windWhy()]), whose = mpWhose(name), more = wind.length + whose.length, hh = 58 + 14 * more;
      card.innerHTML = `<p class="hc-r" style="--c:${rgba(col)}"><i></i>${name}</p>` + wind.map(s => `<p class="hc-p">${s}</p>`).join("") + whose.map(s => `<p class="hc-t">${s}</p>`).join("") +
        `<p class="hc-p">GSE  ${p.map(v => (v >= 0 ? "+" : "") + v.toFixed(1)).join("  ")}</p>` +
        `<p class="hc-t">|r| ${len3(p).toFixed(1)} Rₑ · ${h.whose ? `MMS${h.n} · ` : ""}${o.stamp(h.t)}</p>`;
      card.style.borderColor = rgba(col, 0.45); card.hidden = false;
      const w = more ? card.offsetWidth : 158;
      let x = h.q[0] + 16;
      if (x + w > P.W - 6) x = h.q[0] - 16 - w;
      card.style.left = `${clamp(x, 6, P.W - w - 6)}px`;
      card.style.top = `${clamp(h.q[1] - 8, hh / 2 + 6, P.H - hh / 2 - 6) - hh / 2}px`;
    }
    /** The station hover card (Helios's LEOStationCard): which site, which cameras, and why its marker is filled or not.
     *  Redrawn with the globe, so it follows the mark while the view turns or plays. */
    function stationCard() {
      if (rung === "leo" && hover && hover.mag && ground && ground.on) { groundCard(hover.mag); return; }   // GROUND
      const code = rung === "leo" && hover && hover.station, m = code ? stationMarks.find(x => x.s.code === code) : null;
      if (!m || !window.Keogram) {
        if (card.classList.contains("st")) { card.classList.remove("st"); card.hidden = true; stationKey = ""; }
        return;
      }
      const { day } = leoDay, sky = skyModel && skyModel.note(code), notes = sky ? [{ text: sky, color: "rgba(199,199,199,1)" }] : [];
      // with sky pictures on, a station that recorded that day can still have no picture of this minute (Fort Smith,
      // 2024-05-11 06:00 UT)
      const of = (skyModel && skyModel.shownAt && skyModel.shownAt()) || o.epochMs(time);   // (in real time the newest posted minute, not the clock's)
      if (skyShown && !m.imaging) notes.unshift({ text: `No image shown for ${hhmmOf(of)} UT.`, color: "rgba(199,199,199,1)" });
      // the footpoints this camera sees (FieldLineOverlayModel.stationNotes): nearest first, four at most, each in its
      // craft's color; the elevation the camera sees 110 km at, tan e = (cos γ − R/(R+h)) / sin γ
      const feet = (feetNotes.get(code) || []).slice().sort((a, b) => a.g - b.g), kR = 6371.2 / (6371.2 + 110);
      for (const f of feet.slice(0, 4)) {
        const el = Math.atan2(Math.cos(f.g * DEG) - kR, Math.sin(f.g * DEG)) / DEG;
        notes.push({ text: `Conjugate: ${f.label} ${f.hemi} foot in view — ${f.g.toFixed(1)}° from its zenith, at ${el.toFixed(0)}° elevation (${fieldModel === "t89" ? "T89" : "IGRF"})`, color: rgba(f.color) });
      }
      if (feet.length > 4) notes.push({ text: `…and ${feet.length - 4} more footpoints`, color: rgba(DS.textMuted) });
      // GROUND: the airport's report, before UCalgary's own word on the sky where both are there, and the magnetometer nearby
      if (air) notes.unshift(...air.cardLines(code, m.lat, m.lon, skyShown && m.imaging ? of : null, sky || "").map(text => ({ text, color: "rgba(224,224,232,1)" })));
      if (ground) notes.push(...ground.cameraNotes(m.lat, m.lon, o.epochMs(time)).map(text => ({ text, color: "rgba(199,199,199,1)" })));
      const found = !!m.have && m.have.length > 0, state = listState(m.nets, found), date = day != null ? dateOf(day) : "";
      const lines = Keogram.cardLines({
        site: { code, cams: m.s.cams || [] }, lat: m.lat, lon: m.lon, elev: m.elev, nets: m.nets, have: m.have, status: state, day: date, notes, clickable: !!o.onStation });
      if (stillToCome(state, found)) lines.find(l => l.k === "data").text = `No keogram posted yet for ${date} UT`;
      const html = `<p class="st-h"><i style="background:${rgba(m.color)}"></i><b>${esc(code.toUpperCase())}</b><span>${esc(m.s.name)}</span></p>` +
        lines.map(l => `<p class="st-${l.k}"${l.k === "sun" ? ` style="color:${rgba(l.dark ? DS.green : DS.gold)}"` : l.color ? ` style="color:${l.color}"` : ""}>${esc(oneClock(l.text))}</p>`).join("");
      if (html !== stationKey) { card.innerHTML = html; stationKey = html; }
      card.classList.add("st"); card.style.borderColor = rgba(m.color, 0.5); card.hidden = false;
      // right of the mark, or left where that leaves the view; kept 8 px inside it (LEOGlobe.cardPosition)
      const w = card.offsetWidth, h = card.offsetHeight;
      let x = m.q[0] + 16;
      if (x + w > P.W - 8) x = m.q[0] - 16 - w;
      card.style.left = `${clamp(x, 8, Math.max(8, P.W - w - 8))}px`;
      card.style.top = `${clamp(m.q[1] - h / 2, 8, Math.max(8, P.H - h - 8))}px`;
    }
    /** GROUND: nothing is asked for while another view is on, nor while views are only being passed. */
    function restGround(on) { if (ground) ground.pause(on); if (air) air.pause(on); if (weather) weather.pause(on); if (nature) nature.pause(on); if (iono) iono.pause(on); if (sats) sats.pause(on); }
    /** GROUND: the hover card of a magnetometer (js/ground.js), in the camera card's style and place. */
    function groundCard(code) {
      const m = ground.drawn.find(m => m.code === code), s = ground.stationOf(code);
      if (!m || !s) { if (card.classList.contains("st")) { card.classList.remove("st"); card.hidden = true; stationKey = ""; } return; }
      const html = `<p class="st-h"><i class="sq${m.n == null ? " off" : ""}"></i><b>${esc(code)}</b><span>${esc(s.name)}</span></p>` + ground.cardLines(code).map(l => `<p class="st-${l.k}">${esc(oneClock(l.text))}</p>`).join("");
      if (html !== stationKey) { card.innerHTML = html; stationKey = html; }
      card.classList.add("st"); card.style.borderColor = "rgba(240,240,250,0.4)"; card.hidden = false;
      const w = card.offsetWidth, h = card.offsetHeight, left = m.tip && m.tip[0] > m.x;       // on the side its arrow does not take
      let x = left ? m.x - 16 - w : m.x + 16;
      if (x < 8) x = m.x + 16; else if (x + w > P.W - 8) x = m.x - 16 - w;
      card.style.left = `${clamp(x, 8, Math.max(8, P.W - w - 8))}px`;
      card.style.top = `${clamp(m.y - h / 2, 8, Math.max(8, P.H - h - 8))}px`;
    }
    // clicked: where the pointer stands since it opened a station's window; hoverAt: where it is on the figure; carded: what the spacecraft card shows, and where
    let drag = null, toastTimer = 0, clicked = null, hoverAt = null, carded = null;
    /** The hover card goes: what it says stands in the window that opens. */
    function cardAway(x, y) { card.hidden = true; card.classList.remove("st"); stationKey = ""; hover = null; clicked = [x, y]; request(); }
    function say(msg, ms = 2600) {
      toast.textContent = msg; toast.hidden = false;
      clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.hidden = true; }, ms);
    }
    // what did not come of the view's own data (hso-live.js shortNote), as it is known; the data list goes on saying it
    let gone = "", placing = 0;
    // …below the notes of the windows that lie under it, which come and move while it stands
    const belowNotes = () => {
      toast.style.top = "";
      if (toast.hidden || toast.textContent !== gone) { clearInterval(placing); return; }
      const at = toast.getBoundingClientRect(), notes = [...document.querySelectorAll(".fw-banner:not([hidden])")].map(n => n.getBoundingClientRect());
      let y = at.top;
      for (const n of notes.sort((p, q) => p.top - q.top)) if (n.height && n.left < at.right && n.right > at.left && n.top < y + at.height && n.bottom > y) y = n.bottom + 8;
      if (y !== at.top) toast.style.top = `${parseFloat(getComputedStyle(toast).top) + y - at.top}px`;
    };
    const sayGone = () => {
      const src = window.HSO_SOURCE, s = src && src.short ? src.short("view") : "";
      if (!s && gone && toast.textContent === gone) toast.hidden = true;   // (it has come since)
      const news = s && s !== gone;
      gone = s;
      if (news) { say(s, 15000); clearInterval(placing); placing = setInterval(belowNotes, 250); belowNotes(); }
    };
    window.addEventListener("hso-live", sayGone); sayGone();
    cv.addEventListener("pointerdown", (e) => {
      // a Shift-drag or a middle-button drag moves the view (o.leoZoom pages; not LEO, whose camera is Earth-fixed)
      const pan = !!o.leoZoom && rung !== "leo" && (e.button === 1 || (e.button === 0 && e.shiftKey));
      if (e.button !== 0 && !pan) return;                  // a right-click is the spacecraft card's, not a click or a turn
      if (pan) e.preventDefault();                         // (no middle-click autoscroll)
      const r = cv.getBoundingClientRect();
      drag = { x: e.clientX, y: e.clientY, az: view.az, tilt: view.tilt, lat: leoCam.lat, lon: leoCam.lon, moved: false, px: e.clientX - r.left, py: e.clientY - r.top,
               pan, lx: e.clientX, ly: e.clientY };
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener("pointermove", (e) => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true; anim = null;
        cv.classList.add("grabbing"); card.hidden = true;
        if (drag.pan) {                                     // the scene follows the pointer
          panBy(drag.lx - e.clientX, drag.ly - e.clientY);
          drag.lx = e.clientX; drag.ly = e.clientY;
          return;
        }
        if (rung === "leo") {                               // grab the globe: the ground follows the pointer
          leoHeld = null;
          if (leoLook || leoTurn || !dragging) { leoLook = leoTurn = null; if (leoLayer && leoLayer.turned) leoLayer.turned(false); }   // (also from a place reached, which holds the globe no more: "Cameras")
          const k = 1 / Math.max(P.scale, 1) / DEG;
          leoCam.lat = clamp(drag.lat + dy * k, -85, 85);
          leoCam.lon = ((drag.lon - dx * k / Math.max(Math.cos(leoCam.lat * DEG), 0.2)) + 540) % 360 - 180;
          dragging = true;
        } else {
          view.az = drag.az + dx * 0.008;
          view.tilt = clamp(drag.tilt + dy * 0.008, 0, Math.PI / 2);
          presetSync();
        }
        request();
        return;
      }
      if (!P || e.pointerType === "touch") return;
      if (weather && weather.on) { const g = rung === "leo" && !hit(x, y) && groundAt(x, y); if (g) weather.show(g, x, y); else weather.away(); }   // WEATHER: what it is like under the pointer
      if (iono && iono.on) { const g = rung === "leo" && !hit(x, y) && groundAt(x, y); if (g) iono.show(g, x, y); else iono.away(); }   // IONO
      if (clicked) { if (Math.hypot(x - clicked[0], y - clicked[1]) < 6) return; clicked = null; }   // its window has opened: no card until the pointer moves on
      hoverAt = [x, y];
      const pin = onPin(x, y), h = pin ? null : hit(x, y);
      if (nature) nature.over(h && h.ring && h.ring.kind === "nature" ? h.ring.event : null);   // NATURE: its name comes, where it had none
      cv.style.cursor = h || pin ? "pointer" : "";
      const fh = !h && rung === "leo" ? feetHits.find(m => Math.hypot(m.q[0] - x, m.q[1] - y) < 6) : null;
      cv.title = pin ? "Close this place's card" : fh ? `${fh.c.label} · ${fh.hemi === "north" ? "northern" : "southern"} foot at 110 km: ${Math.abs(fh.f.lat).toFixed(1)}°${fh.f.lat >= 0 ? "N" : "S"} ${Math.abs(fh.f.lon).toFixed(1)}°${fh.f.lon >= 0 ? "E" : "W"} · ${fh.c.line.topology === "closed" ? "closed line" : !pastLimit() ? "open line" : fh.c.line.topology === "incomplete" ? "trace stopped at its length limit" : "line past 60 Rₑ"} · ${feetNow ? modelText(feetNow.model) : ""}`
        : h ? (h.link ? h.link.url : h.earth ? "Earth · open the Geomagnetic indices window" : h.dot ? `Open MMS${h.dot.n} data window` : h.ring.kind === "station"
        ? (window.Keogram ? "" : `${h.ring.name} · Sun ${h.ring.m.elev.toFixed(0)}°`)      // the station card says it all
        : h.ring.kind === "cme" ? h.ring.name
        : h.ring.kind === "mag" || h.ring.kind === "nature" ? ""   // (so does the magnetometer's: GROUND; an event's card opens at a click: NATURE)
        : h.ring.kind === "sat" ? sats.title(h.ring.sat)   // SATELLITES
        : h.ring.kind === "sun" ? (window.CORONA ? "The Sun · open SDO's images and the coronagraphs" : "The Sun · open SDO's images")
        : h.ring.with && h.ring.with.length ? `Open MMS${h.ring.n} data window. ${h.ring.with.map(n => `MMS${n}`).join(" and ")} ${h.ring.with.length > 1 ? "are" : "is"} too close to it to tell apart at this zoom.` : `Open ${h.ring.name} data window`) : rung === "leo" && leoLayer && leoLayer.says ? leoLayer.says(x, y) : "";
      if (sats && sats.on) sats.point(h && h.ring && h.ring.kind === "sat" ? h.ring.sat : null);   // SATELLITES: the one under the pointer has its name
      if (rung === "interstellar") { const m = farMarks.filter(m => Math.hypot(m.q[0] - x, m.q[1] - y) < 9).sort((a, b) => Math.hypot(a.q[0] - x, a.q[1] - y) - Math.hypot(b.q[0] - x, b.q[1] - y))[0]; cv.title = m ? m.title : ""; }
      if (rung === "jupiter" || rung === "mars" || rung === "mercury") { cv.title = h ? h.ring.title : ""; cv.style.cursor = h && h.ring.act ? "pointer" : ""; }
      if (rung === "sun" && !h) { const m = through.signUnder(x, y); if (m) cv.title = m.title; }   // [zoom]
      const prev = hover;
      hover = h && h.ring ? { ring: h.ring, station: h.ring.code, mag: h.ring.mag } : null;
      if (rung === "leo" && hover) stationCard();          // the station card (redrawn with the globe too)
      else showCard(h || rung === "leo" || rung === "sun" || rung === "interstellar" || rung === "jupiter" || rung === "mars" || rung === "mercury" ? null : nearestOrbit(x, y));
      if ((prev && prev.ring) !== (hover && hover.ring)) request();
      cmeLook(hover && hover.ring.kind === "cme" ? hover.ring.id : "", true);
    });
    /** The CME under the pointer, on the scene or in the card's list: lit in both. `tell`: the scene says so to the card. */
    function cmeLook(id, tell) {
      if (id === cmeOver) return;
      cmeOver = id; request();
      if (tell) window.dispatchEvent(new CustomEvent("hso-cme-over", { detail: id }));
    }
    /** On the present's globe: whether the pointer is on the mark of the place asked about, which a click takes away. */
    const onPin = (x, y) => rung === "leo" && !!(leoLayer && leoLayer.onPin && leoLayer.onPin(x, y));
    const end = (e) => {
      if (!drag) return;
      const was = drag;
      drag = null; cv.classList.remove("grabbing");
      if (dragging) { dragging = false; request(); }
      if (was.moved || e.type === "pointercancel") return;
      if (onPin(was.px, was.py)) { leoLayer.drop(); return; }   // (it stands over what is behind it)
      const h = hit(was.px, was.py, e.pointerType === "touch");
      if (sats && sats.on && rung === "leo") { const s = h && h.ring && h.ring.kind === "sat" ? h.ring.sat : null; sats.pick(s, was.px, was.py); if (s) { if (nature) nature.close(); return; } }   // SATELLITES: its card; a click elsewhere closes it. One card is open at a time
      if (nature && nature.picked && !(h && h.ring && h.ring.kind === "nature")) { nature.close(); if (!h) return; }   // NATURE: a click elsewhere puts its card away; on bare ground it does no more
      if (!h) {
        const g = ((leoLayer && leoLayer.ground) || (weather && weather.on) || (iono && iono.on)) && groundAt(was.px, was.py);
        if (weather) { if (g && e.pointerType === "touch") weather.show(g, was.px, was.py, true); else weather.away(); }   // WEATHER: a finger points by touching; a click opens the place's card, and the line makes room for it
        if (iono) { if (g && e.pointerType === "touch") iono.show(g, was.px, was.py, true); else iono.away(); }   // IONO
        if (g && leoLayer && leoLayer.ground) leoLayer.ground(g); else if (!g && leoLayer && leoLayer.drop && rung === "leo") leoLayer.drop();
        return;
      }
      if (h.link) { window.open(h.link.url, "_blank", "noopener"); return; }
      if (h.ring && (h.ring.kind === "jup" || h.ring.kind === "mars" || h.ring.kind === "mercury")) { if (h.ring.act) h.ring.act(); return; }
      if (h.ring && h.ring.kind === "cme") { window.dispatchEvent(new CustomEvent("hso-cme-pick", { detail: h.ring.id })); return; }
      if (h.earth) o.onEarth(time);
      else if (h.dot) o.onMMS(h.dot.n, time);
      else if (h.ring.kind === "mms") o.onMMS(h.ring.n, time);
      else if (h.ring.kind === "station") { if (o.onStation) { cardAway(was.px, was.py); o.onStation(h.ring.m.s, time, skyShown ? skyShown.get(h.ring.m.s.code) : undefined); } else say(`In Helios, this opens ${h.ring.name}'s keogram for the day.`); }
      else if (h.ring.kind === "mag") { if (o.onMagnetometer) { cardAway(was.px, was.py); o.onMagnetometer(h.ring.mag); } }   // GROUND
      else if (h.ring.kind === "nature") { if (nature.picked === h.ring.event) nature.close(); else nature.open(h.ring.event); }   // NATURE
      else if (!(o.onOther && o.onOther(h.ring.name, time))) say(`In Helios, this opens ${h.ring.name}'s data. The demo carries MMS1–4, THEMIS-A and Cluster 4.`);
    };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);

    // ── right-click a spacecraft (live; Helios's CraftReadout): its dipole L-shell, MLT, MLAT and invariant latitude in SM,
    //    the region the view puts it in, and — inside Shue's magnetopause — its IGRF-14 + T89 line: topology, apex L and
    //    both footpoints with their MLAT and MLT. A copy button takes it all as text. ──
    const craftCard = o.feet ? Object.assign(document.createElement("div"), { className: "craft-card", hidden: true }) : null;
    if (craftCard) root.appendChild(craftCard);
    const toSM = (p) => { const M = frameAt("sm", time); return [M[0] * p[0] + M[3] * p[1] + M[6] * p[2], M[1] * p[0] + M[4] * p[1] + M[7] * p[2], M[2] * p[0] + M[5] * p[1] + M[8] * p[2]]; };
    const geoToGSE = (g) => mul(frameAt("geo", time), g);
    /** MLAT (°) and MLT (h) of a GSE direction, in SM. */
    const magOf = (p) => { const q = toSM(p), r = len3(q); return { mlat: Math.asin(clamp(q[2] / r, -1, 1)) / DEG, mlt: ((Math.atan2(q[1], q[0]) / Math.PI * 12 + 12) % 24 + 24) % 24, r }; };
    /** Where a craft named on the view is now, and its field-line seed. */
    function craftAt(name) {
      const mm = /^MMS([1-4])?/.exec(name);
      if (mm) { const n = +(mm[1] || 1), p = hasMMS ? probeAt(n, time) : null; return p && { label: name === "MMS" ? "MMS1–4" : name, p, seed: feetApart ? `mms${n}` : "mms" }; }
      const th = /^THEMIS-([A-Z])$/.exec(name);
      if (th) { const x = inFlight(S.themis).find(t => t.id === th[1]); return x ? { label: name, p: posAt(x, time), seed: `th${x.id}`, predicted: x.predicted } : null; }
      const f = inFlight(S.fleet).find(f => f.id === name);
      return f ? { label: name, p: posAt(f, time), seed: f.id, predicted: f.predicted } : null;   // (predicted: from SSCWeb's predicted file, js/hso-live.js sscBest)
    }
    const hm = (h) => { const m = Math.round(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
    function showCraftCard(name, x, y) {
      const c = craftAt(name);
      if (!c || !c.p) return false;
      carded = [name, x, y];
      const traces = window.FieldLines && fieldModel !== "off", [[reg, regCol], why, hit] = settled(() => [region(c.p, geometry(time).B), windWhy(), traces && feetAt(time).craft.find(k => k.id === c.seed)]), followed = traces && feetNow.seeds.some(k => k.id === c.seed), m = magOf(c.p), L = m.r / Math.cos(m.mlat * DEG) ** 2;
      const inv = L >= 1 ? Math.acos(Math.sqrt(1 / L)) / DEG : NaN;
      const rows = [[`L (dipole)`, isFinite(L) ? L.toFixed(2) : "—"], ["MLT", `${m.mlt.toFixed(2)} h  (${hm(m.mlt)})`], ["MLAT (SM)", `${m.mlat >= 0 ? "+" : ""}${m.mlat.toFixed(1)}°`],
                    ["Invariant lat.", isFinite(inv) ? `${inv.toFixed(1)}°` : "—"], ["r", `${m.r.toFixed(2)} Rₑ`], ["GSE", c.p.map(v => (v >= 0 ? "+" : "") + v.toFixed(2)).join("  ")]];
      let traced = "";
      if (hit) {
        const l = hit.line, apex = l.topology === "closed" && l.line ? Math.max(...l.line.map(len3)) : null;
        const foot = (f, hemi) => { if (!f) return `${hemi}  —`; const mg = magOf(geoToGSE(f.geo)); return `${hemi}  ${Math.abs(f.lat).toFixed(1)}°${f.lat >= 0 ? "N" : "S"} ${Math.abs(f.lon).toFixed(1)}°${f.lon >= 0 ? "E" : "W"} · MLAT ${mg.mlat >= 0 ? "+" : ""}${mg.mlat.toFixed(1)}° · MLT ${mg.mlt.toFixed(1)} h`; };
        const past = pastLimit() ? "past 60 Rₑ" : "open", topo = { closed: "closed", openNorth: `${past} — north foot only`, openSouth: `${past} — south foot only`, unknownOuter: "past 60 Rₑ both ways", incomplete: "trace stopped at its length limit" }[l.topology] || l.topology;
        traced = `<p class="cc-t">FIELD LINE · ${esc(modelText(feetNow.model))}</p><p>${topo}${apex ? ` · apex L ${apex.toFixed(1)}` : ""}${l.winds ? " · winds; one loop shown" : ""}</p><p class="cc-m">${foot(l.north, "N")}</p><p class="cc-m">${foot(l.south, "S")}</p>`;
      } else traced = `<p class="cc-n">${fieldModel === "off" ? `Field lines are off: choose IGRF or T89 under ${document.body.classList.contains("ng-leo") ? "Lens" : "View"} to trace this spacecraft's line.` : followed || reg === "Solar wind" || reg === "Magnetosheath" || reg === "Bow shock" ? "Outside Shue's (1998) magnetopause: no line traced." : "Field lines follow MMS, THEMIS, Cluster, GOES, the Van Allen Probes and Geotail."}</p>`;
      craftCard.innerHTML = `<div class="cc-h"><b>${esc(c.label)}</b><span>${o.clock(time)} UTC</span><button class="cc-copy" title="Copy as text">Copy</button><button class="cc-x" aria-label="Close">×</button></div>
        <p class="cc-r" style="--c:${rgba(regCol)}"><i></i>${reg}</p>${[...why, ...mpWhose(reg)].map(s => `<p class="cc-w">${s}</p>`).join("")}
        <p class="cc-t">L-SHELL · MLT <span>IGRF-14 centered dipole, SM</span></p>${rows.map(([k, v]) => `<p class="cc-k"><span>${k}</span><b>${v}</b></p>`).join("")}${c.predicted ? `<p class="cc-n">Predicted orbit (SSCWeb).</p>` : ""}${traced}`;
      craftCard.hidden = false;
      const W_ = root.clientWidth, H_ = root.clientHeight, w = craftCard.offsetWidth, h = craftCard.offsetHeight;
      craftCard.style.left = `${clamp(x + 14, 6, W_ - w - 6)}px`; craftCard.style.top = `${clamp(y - 12, 6, H_ - h - 6)}px`;
      craftCard.querySelector(".cc-x").onclick = () => { craftCard.hidden = true; };
      craftCard.querySelector(".cc-copy").onclick = () => {
        const txt = craftCard.innerText.replace(/Copy\s*×?/, "").replace(/\n{2,}/g, "\n").trim();
        navigator.clipboard && navigator.clipboard.writeText(txt).then(() => say("Copied."), () => {});
      };
      return true;
    }
    const esc = (str) => String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    if (craftCard) {
      cv.addEventListener("contextmenu", (e) => {
        const r = cv.getBoundingClientRect(), h = hit(e.clientX - r.left, e.clientY - r.top);
        const name = h && (h.dot ? `MMS${h.dot.n}` : h.ring && (h.ring.kind === "mms" || h.ring.kind === "other") ? h.ring.name : null);
        if (!name) return;
        e.preventDefault();
        const rr = root.getBoundingClientRect();
        showCraftCard(name, e.clientX - rr.left, e.clientY - rr.top);
      });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") craftCard.hidden = true; });
      cv.addEventListener("pointerdown", () => { craftCard.hidden = true; });
    }
    cv.addEventListener("pointerleave", (e) => { if (sats) sats.point(null); if (weather && e.pointerType !== "touch") weather.away(); if (nature) nature.over(null); if (iono && e.pointerType !== "touch") iono.away(); if (!drag) { card.hidden = true; card.classList.remove("st"); stationKey = ""; if (hover) { hover = null; request(); } cmeLook("", true); } });

    // ── the view presets (Top · XY, Side · XZ, Front · YZ, 3D), eased like the app's ──
    const PRESETS = { top: [0, 0], side: [0, Math.PI / 2], front: [Math.PI / 2, Math.PI / 2], "3d": [-0.5, 0.95] };
    const presetBtns = Array.from(root.querySelectorAll("[data-preset]"));
    function presetSync() {
      for (const b of presetBtns) {
        const [az, tl] = PRESETS[b.dataset.preset], d = Math.atan2(Math.sin(view.az - az), Math.cos(view.az - az));
        b.setAttribute("aria-pressed", String(Math.abs(d) < 1e-3 && Math.abs(view.tilt - tl) < 1e-3));
      }
    }
    function goTo(key) { turnTo(...PRESETS[key]); }
    /** The camera to (az, tilt) in `ms`; at once for a reader who asked for less motion. */
    function turnTo(az1, tl1, ms = 450) {
      if (calm()) { anim = null; view.az = az1; view.tilt = tl1; presetSync(); draw(); return; }
      const az0 = view.az, tl0 = view.tilt;
      const daz = Math.atan2(Math.sin(az1 - az0), Math.cos(az1 - az0)), t0 = performance.now(), me = { az: az1, tilt: tl1 };
      anim = me;
      const step = (now) => {
        if (anim !== me) return;
        const u = clamp((now - t0) / ms, 0, 1), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
        view.az = az0 + daz * e; view.tilt = tl0 + (tl1 - tl0) * e;
        if (u >= 1) { view.az = az1; view.tilt = tl1; anim = null; }
        presetSync(); draw();
        if (u < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    for (const b of presetBtns) b.addEventListener("click", () => { goTo(b.dataset.preset); if (o.onPreset) o.onPreset(b.dataset.preset); });
    const rungBtns = Array.from(root.querySelectorAll("[data-rung]"));
    let zoomSync = () => {};
    function setRung(key) {
      if (key === rung || !Object.hasOwn(RUNGS, key) || (key === "interstellar" && !farCard) || (key === "jupiter" && !jupBox) || (key === "mars" && !marsBox) || (key === "mercury" && !mercuryBox)) return;
      const near = (k) => k === "mag" || k === "moon" || k === "l1";
      if (P && near(key) && near(rung)) zoomFrom = { scale: P.scale, c: P.c, t0: performance.now() };
      else if (P && !calm() && cv.animate) cv.animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });   // a view with another center: a short fade, no jump
      // The Interstellar rung opens tilted 62° (the app's): the Voyagers are 35° above and 39° below the ecliptic, and
      // seen from straight above Voyager 1 looks well inside the light-day sphere. Leaving puts the view back.
      through.stop();                                       // [zoom] (a button's change is told, and loads, at once)
      if (key === "interstellar") { farLoad(); if (view.tilt < 0.35) { tiltBefore = [view.az, view.tilt]; turnTo(view.az, 62 * DEG); } }
      else if (rung === "interstellar" && tiltBefore) { turnTo(...tiltBefore); tiltBefore = null; }
      if (key === "jupiter") jupLoad();
      if (key === "mars") marsLoad();
      if (key === "mercury") mercuryLoad();
      nowOn(key);
      if (o.onRung) o.onRung(key);
      request();
    }
    /** The view is `key` now: its button, and nothing left from the one before. */
    function nowOn(key) {
      rung = key;
      restGround(key !== "leo");
      for (const b of rungBtns) { const on = b.dataset.rung === key; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
      card.hidden = true; hover = null; cv.title = "";
      zoomSync(); planetsSync();
    }
    for (const b of rungBtns) b.addEventListener("click", () => setRung(b.dataset.rung));
    // The planet-centered views in one menu (Helios's Planets ▾, user request 2026-11-27): "Planets", or "Planets · Mars"
    // and lit while one of them is on screen, as a view button is; the menu checks the one shown.
    const planets = root.querySelector(".hso-planets"), planetPill = planets && planets.querySelector(".hp-pill"), planetMenu = planets && planets.querySelector(".hp-menu");
    function planetsSync() {
      if (!planets) return;
      const item = Array.from(planetMenu.querySelectorAll("[data-rung]")).find(b => b.dataset.rung === rung);
      planetPill.classList.toggle("on", !!item);
      planetPill.querySelector("span").textContent = item ? `Planets · ${item.textContent}` : "Planets";
      for (const b of planetMenu.querySelectorAll("[data-rung]")) b.setAttribute("aria-checked", String(b === item));
      if (planetMenu.contains(document.activeElement)) planetPill.focus({ preventScroll: true });   // (the list is shut: the keyboard's place is its button, not the top of the page)
      planetMenu.hidden = true; planetPill.setAttribute("aria-expanded", "false");
    }
    /** An open menu moved back into the view, where a phone's width would cut it. */
    const keepIn = (el) => {
      if (el.hidden) return;
      el.style.translate = "";
      const r = el.getBoundingClientRect(), v = root.getBoundingClientRect(), dx = Math.max(v.left + 8 - r.left, Math.min(0, v.right - 8 - r.right));
      if (dx) el.style.translate = `${Math.round(dx)}px 0`;
    };
    if (planets) {
      planetPill.addEventListener("click", () => { planetMenu.hidden = !planetMenu.hidden; planetPill.setAttribute("aria-expanded", String(!planetMenu.hidden)); keepIn(planetMenu); });
      planetMenu.addEventListener("click", () => planetsSync());       // (a pick of the view already on screen just closes it)
      document.addEventListener("pointerdown", (e) => { if (!planets.contains(e.target) && !planetMenu.hidden) HAND.after(e, () => planetsSync()); }, true);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !planetMenu.hidden) planetsSync(); });
      planetsSync();
    }
    const linked = /view=(top|side|front|3d)/.exec(location.hash);       // hso.html#view=side opens on that view
    if (linked) [view.az, view.tilt] = PRESETS[linked[1]];
    presetSync();

    new ResizeObserver(() => { skyCache = null; request(); }).observe(root);
    // ── [zoom] what js/zoomview.js asks of the figure ──
    const hasView = (k) => Object.hasOwn(RUNGS, k) && !(k === "interstellar" && !farCard) && !(k === "jupiter" && !jupBox) && !(k === "mars" && !marsBox) && !(k === "mercury" && !mercuryBox);
    /** Where a planet with a view of its own is on the Sun view. */
    const onSunView = (k) => { const p = S.solar && S.solar.planets.find(x => x.name.toLowerCase() === k); return p ? [AU + p.pos[0], p.pos[1], p.pos[2]] : null; };
    const seat = (k) => seatOf(k, P.W, P.H, P.top), figH = () => seat(rung).h, own = (k) => baseFraming(seat(k), k);
    /** The camera's axes as asked for (P's are the last redraw's). */
    function viewBasis() {
      if (rung === "leo") return leoBasis();
      const ca = Math.cos(view.az), sa = Math.sin(view.az), ct = Math.cos(view.tilt), st = Math.sin(view.tilt);
      return { right: [-ca, sa, 0], down: [sa * ct, ca * ct, -st], toward: [sa * st, ca * st, ct] };
    }
    /** The first picture of a planet's view takes 60 to 110 ms: its scene has to be worked out, and the browser looks for a font that has the
     *  sign of its unit. Both are done here once, while the zoom stands at the end, not in the middle of the change. */
    let warmed = "";
    function warm(to) {
      const [V, scene, unit] = { jupiter: [JV, jupSceneAt, "R♃"], mars: [MV, marsSceneAt, "Rₘ"], mercury: [HG, mercurySceneAt, "R☿"] }[to] || [];
      if (!V || !V.ready || warmed === to) return;
      warmed = to;
      scene(epochMs(time));
      if (!mixCv) mixCv = document.createElement("canvas");
      text(mixCv.getContext("2d"), `0 ${unit}`, 0, 0, `500 8.5px ${MONO}`, "#fff");
    }
    const zoomHost = {
      get P() { return P; }, get rung() { return rung; }, get sky() { return skyCache; }, set sky(c) { skyCache = c; },
      words: () => frameEl.querySelector(".ng-top"),
      get tiltBefore() { return tiltBefore; }, set tiltBefore(v) { tiltBefore = v; },
      cv, view, leoCam, focus: zoomFocus, AU, linked: () => !!show.zoomThrough, has: hasView,
      range: zoomRange, zoomOf, setZoom: setZoomOf, own, figH, framing: () => framing(seat(rung)), axes: viewBasis,
      /** The middle of view k on the figure: the present's globe stands beside its lines (seatOf). */
      mid: (k) => { const q = seat(k); return [q.ox, q.oy]; },
      /** The present's globe: whether the camera may follow a zoom to a place of it (leoLetGo), and that it has a place and a side of its own to come back to. */
      letGo: leoLetGo, get kept() { return !!leoFrame; },
      earthR, earthFixed: () => frameAt("geo", time), arc: arcNear,
      /** km in a view's unit of length: Jupiter, Mars or Mercury radii, else Earth radii. */
      unitKm: (k) => (k === "jupiter" ? JV.RJ : k === "mars" ? MV.RM : k === "mercury" ? HG.RM : 6371.2),
      onSun: onSunView, farJupiter: () => (HS && isFinite(epochMs(time)) ? farScene(epochMs(time)).planets[0].w : null),
      marks: () => (rung === "sun" ? helioHits : rings),
      /** LEO: the radius [R_E] at which what is under (x, y) is drawn: a station's mark, or the ground. */
      radiusAt: (x, y) => (stationMarks.some(m => Math.hypot(m.q[0] - x, m.q[1] - y) < 14) ? stationLift : 1),
      skies: { interstellar: farSkyBasis, jupiter: jupSkyBasis, mars: marsSkyBasis, mercury: mercurySkyBasis },   // the views whose axes are not GSE's
      /** P for the camera asked for. */
      settle() { P = project(P.W, P.H, P.top); },
      /** A drag or a preset's turn that is going on ends here, the turn at its aim. Whether there was one. */
      still() {
        const was = anim;
        if (was) { view.az = was.az; view.tilt = was.tilt; anim = null; presetSync(); }
        drag = null; dragging = false; cv.classList.remove("grabbing");
        return !!was;
      },
      /** What the next view needs of the page's own files, fetched while the zoom stands at the end: its map and its tables. */
      ahead(to) {
        if (to === "interstellar") farLoad();
        if (to === "jupiter") { jupLoad(); texOf("jupiter", "assets/img/jupiter-equirect.jpg"); }
        if (to === "mars" && MV) { texOf("mars", "assets/img/mars-equirect.jpg"); if (!MV.ready && !marsFailed) MV.load(o.mars || "assets/data/mars.json").then(() => { marsCache = null; request(); }, () => { marsFailed = true; }); }
        if (to === "mercury") { mercuryLoad(); texOf("mercury", "assets/img/mercury-equirect.jpg"); }
        warm(to);
      },
      show: nowOn, passed: (k) => { restGround(true); if (o.onPass) o.onPass(k); }, told: (k) => { restGround(k !== "leo"); if (o.onRung) o.onRung(k); },
      quick: () => zoomQuick(), sync: () => zoomSync(), redraw: request, reset: resetZoom,
    };
    /** Zoom by `mult` about the point (ax, ay) on the figure: the world point under it stays under it. */
    function zoomAt(mult, ax, ay) {
      if (!P) return;
      const [lo, hi] = zoomRange(rung), f0 = zoomOf(rung), f1 = clamp(f0 * mult, lo, hi);
      if (Math.abs(f1 - f0) < 1e-9) return;
      if (rung !== "leo" && ax != null) {
        // P.base, not P.scale: several wheel events can land between two redraws, and P is a redraw's
        const base = P.base, k = 1 / (base * f0) - 1 / (base * f1), b = P.basis, d = zoomFocus[rung] || [0, 0, 0];
        zoomFocus[rung] = d.map((v, i) => v + (b.right[i] * (ax - P.ox) + b.down[i] * (ay - P.oy)) * k);
      }
      setZoomOf(rung, f1);
      zoomQuick();
      zoomSync(); request();
    }
    /** Moves the view's center by (dx, dy) pixels on the figure (a Shift-drag moves it the other way, so the scene follows the pointer). */
    function panBy(dx, dy) {
      if (!P || rung === "leo") return false;
      const b = P.basis, d = zoomFocus[rung] || [0, 0, 0];
      zoomFocus[rung] = d.map((v, i) => v + (b.right[i] * dx + b.down[i] * dy) / (P.base * zoomOf(rung)));
      zoomSync(); request();
      return true;
    }
    function resetZoom() {
      if (through.glide) return;                            // [zoom]
      if (P) zoomFrom = { scale: P.scale, c: P.c, t0: performance.now() };   // eased back, as a change of view is
      delete zoomFocus[rung]; setZoomOf(rung, 1);
      if (rung === "leo") leoLetGo(false);
      if (rung === "mag") held = null;                      // (and widened to what has come since)
      zoomQuick(450);
      zoomSync(); request();
    }
    if (o.leoZoom) {
      // Scrolling zooms: a mouse wheel, a trackpad's two-finger scroll, a pinch (Chrome and Firefox send it as a wheel
      // event with ctrlKey) or ⌘-scroll. (Helios leaves a trackpad's two-finger scroll to pan; on a web page that read as
      // zoom not working, user report 2026-11-27, so here it zooms, as web maps do, and Shift-drag pans.)
      let gesture = 0;                                      // Safari's pinch, as gesture events
      cv.addEventListener("wheel", (e) => {
        const pinch = e.ctrlKey || e.metaKey;
        if (!(pinch || o.plainWheel)) return;              // (the demo pages keep their scrolling; the app's page has none)
        e.preventDefault();
        if (gesture && e.ctrlKey) return;                  // Safari may send both for one pinch
        if (through.on) { const r = cv.getBoundingClientRect(), z = ZoomThrough.reading(e); through.zoom(z.ln, e.clientX - r.left, e.clientY - r.top, z.kind, { t: ZoomThrough.eventTime(e, performance.now()) }); return; }   // [zoom]
        const r = cv.getBoundingClientRect(), dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
        zoomAt(Math.exp(-dy * (pinch ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });
      cv.addEventListener("gesturestart", (e) => { e.preventDefault(); gesture = 1; if (through.on) through.begin(); });
      cv.addEventListener("gesturechange", (e) => {
        e.preventDefault();
        if (!(e.scale > 0) || touches.size) return;        // (on an iPhone or iPad the fingers themselves come too, as pointers: below)
        const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        if (through.on) through.zoom(Math.log(e.scale / gesture), x, y, "trackpad"); else zoomAt(e.scale / gesture, x, y);   // [zoom]
        gesture = e.scale;
      });
      cv.addEventListener("gestureend", (e) => { e.preventDefault(); gesture = 0; });
      // two fingers on a touch screen: pinch zooms about their midpoint
      const touches = new Map();
      let pinchD = 0;
      const spread = () => { const [a, b] = [...touches.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
      cv.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "touch") return;
        const r = cv.getBoundingClientRect();
        touches.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
        if (touches.size === 2) { pinchD = spread().d; drag = null; if (through.on) through.begin(); }
      });
      cv.addEventListener("pointermove", (e) => {
        if (!touches.has(e.pointerId)) return;
        const r = cv.getBoundingClientRect();
        touches.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
        if (touches.size === 2 && pinchD > 0) { const s2 = spread(); if (s2.d > 0) { if (through.on) through.zoom(Math.log(s2.d / pinchD), s2.x, s2.y, "touch"); else zoomAt(s2.d / pinchD, s2.x, s2.y); pinchD = s2.d; } }
      });
      const lift = (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinchD = 0; };
      cv.addEventListener("pointerup", lift); cv.addEventListener("pointercancel", lift);
      // the chip under the view buttons while a view is zoomed: how far, and back to its own framing
      const chip = document.createElement("button");
      chip.className = "hso-zchip"; chip.type = "button"; chip.hidden = true;
      const rungRow = root.querySelector(".hso-row.rungs");
      if (rungRow) rungRow.after(chip); else root.appendChild(chip);
      chip.addEventListener("click", resetZoom);
      if (window.GlobeGL && o.plainWheel) globeGL = GlobeGL.create({ onLost: fineLost, onRestored: request });   // [zoom]
      if (window.ZoomView && o.plainWheel) through = ZoomView.create(Object.assign(zoomHost, { rows: chip.parentElement }));   // [zoom]
      zoomSync = () => {
        const f = zoomOf(rung), name = (rungBtns.find(b => b.dataset.rung === rung) || {}).textContent || "this";
        chip.hidden = zoomIdentity(rung) || !!through.glide;
        chip.innerHTML = `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7 5 11 1M11 1H8M11 1v3M5 7 1 11M1 11h3M1 11V8"/></svg>${f >= 10 ? f.toFixed(0) : f < 1 ? +f.toFixed(2) : f.toFixed(1)}× · Reset view`;
        chip.title = `Back to the ${name} view's own framing. Scroll or pinch to zoom about the pointer; Shift-drag moves the view.`;
      };
      zoomSync();
    }
    return {
      get time() { return time; },
      setTime(t) { time = t; request(); },
      /** Checks (live): the LEO view's station marks as last drawn — code, canvas x/y (CSS px), filled or not, Sun elevation, color. */
      get stationMarks() { return stationMarks.map(m => ({ code: m.s.code, x: m.q[0], y: m.q[1], imaging: m.imaging, dark: m.dark, elev: m.elev, color: m.color, ink: rgba(m.color) })); },   // (ink: as auroraInfo() writes its networks' colors)
      setView(key, on) {
        const was = show[key];
        show[key] = on;
        if (key === "zoomThrough" && !!was !== !!on) {        // [zoom] a change on its way is dropped, and the views go back within the ranges they have without it
          if (through.stop() && o.onRung) o.onRung(rung);
          if (!on) for (const r of ["sun", "mag", "moon"]) {
            const f = zoomOf(r), g = clamp(f, ...zoomRange(r));
            if (f === g) continue;
            if (r === rung && P) { zoomFrom = { scale: P.scale, c: P.c, t0: performance.now() }; zoomQuick(450); }
            setZoomOf(r, g);
          }
          zoomSync();
        }
        request();
      },
      /** The LEO view's sky images: "off", "all" (THEMIS, TREx RGB and SMILE as one sky), "white" (THEMIS), "color" (TREx RGB and SMILE) or "red" (REGO). */
      setSkyLine(l) { if (["off", "all", "white", "color", "red"].includes(l) && l !== skyLine) { skyLine = skyDrawn = l; request(); } },
      get skyLine() { return skyLine; },
      /** What the Aurora card lists (with setView("auroraCard", true) the LEO view draws no legend of its own): the
       *  networks in service that day { k, name, color }, what a filled and an open mark mean (marks), the keogram status,
       *  the hint, the oval's line, the sky's
       *  captions { sky, scale, condition } (null with the sky off), the ramp ("gray", "heat" or null), the line drawn and
       *  the feet line; null before the LEO view's first frame. */
      auroraInfo() { return auroraNow; },
      /** GROUND: the magnetometers (js/ground.js), or null where the page has none; whether they are drawn and what their arrows show, "field" (the change)
       *  or "current" (turned 90° clockwise); what their card says; and opening a station's record by its code. */
      get ground() { return ground; },
      setGround(on, arrows) { if (ground) ground.set(on, arrows); },
      groundInfo() { return ground ? ground.info() : null; },
      /** WEATHER: wind and clouds (js/weather-layer.js), or null where the page has none; what is drawn ({ mode, level, color, pressure, clouds }); and what the card and the key say. */
      get weather() { return weather; },
      /** For the checks: the Earth's maps at hand: the fine one (`d` null: on the graphics card alone), how many tiles, and the card's own (js/globe-gl.js). */
      get maps() { return { fine: texFine, tiles: detail.filter(Boolean).length, card: globeGL }; },
      setWeather(p) { if (weather) weather.set(p); },
      weatherInfo() { return weather ? weather.info() : null; },
      /** NATURE: recent natural events (js/nature-layer.js), or null where the page has none; what is drawn ({ on, kinds }); and what the card and the key say. */
      get nature() { return nature; },
      setNature(p) { if (nature) nature.set(p); },
      natureInfo() { return nature ? nature.info() : null; },
      /** IONO: the ionosphere (js/iono-layer.js), or null where the page has none; what is drawn ({ mode, dim }); and what the card and the key say. */
      get iono() { return iono; },
      setIono(p) { if (iono) iono.set(p); },
      ionoInfo() { return iono ? iono.info() : null; },
      /** SATELLITES (js/satellites-layer.js), or null where the page has none; which are drawn ({ mode, names }); what the card and the key say; and one of them by its number: its card, and the globe turned to it. */
      get satellites() { return sats; },
      setSatellites(p) { if (sats) sats.set(p); },
      satellitesInfo() { return sats ? sats.info() : null; },
      findSatellite(id) { const look = sats && sats.find(id); if (!look) return; if (nature) nature.close(); this.setLeo({ look: { lat: clamp(look.lat, -80, 80), lon: look.lon } }); if (leoLayer && leoLayer.turned) leoLayer.turned(false); setTimeout(() => sats.pick(id), calm() ? 60 : 1000); },
      /** Where the globe of the LEO view stands on the figure [px], and its zoom (for the checks). */
      leoSeat() { return P && rung === "leo" ? { x: P.ox, y: P.oy, r: P.scale, zoom: leoCam.zoom } : null; },
      openMagnetometer(code) { if (ground && o.onMagnetometer) o.onMagnetometer(code); },
      /** GROUND: whether the sky at each camera is marked from the airport reports (js/airsky.js). */
      setAirSky(on) { if (air) air.set(on); },
      get airSky() { return air; },
      /** Opens a station's keogram by its code, as a click on its mark does (the Aurora card's list). */
      openStation(code) { const s = leoDay.list.find(s => s.code === code); if (s && o.onStation) o.onStation(s, time, skyShown ? skyShown.get(code) : undefined); },
      /** Whether the time bar is playing: tiles only, and the next hour fetched ahead (Helios's pumpSky). */
      setPlaying(on, rate) { if (Number.isFinite(rate) && rate > 0) playRate = rate; if (!!on !== playing) { playing = !!on; request(); } },
      /** The sky data's requests and bytes since the page opened. */
      get skyStats() { return skyModel ? skyModel.stats() : null; },
      /** An MRO window's HiRISE centers ([{ lat, lon }], planetocentric °N and °E), marked on the Mars globe while it is
       *  open; null takes that window's off. */
      marsHirise(owner, spots) { if (spots && spots.length) marsSpots.set(owner, spots); else marsSpots.delete(owner); request(); },
      /** MRO's orbit at the view's time for that window's header (js/mars.js mroOrbitInfo), or why there is none. */
      mroInfo(ms) { if (!MV) return null; if (o.mro) MV.loadMro(o.mro); return { info: MV.mroOrbitInfo(ms), note: MV.mroAbsence(ms) }; },
      /** The Coronagraphs window is on screen (or closed); `difference`: it shows running differences. */
      coronaPanel(on, difference) {
        coronaPanelOn = !!on; coronaPanelDiff = !!on && !!difference; coronaKey = null;
        if (!on && !show.corona && coronaModel) coronaModel.clear();
        request();
      },
      /** For that window: each coronagraph with pictures at the view's time, as { ch, line, key, ms, im, diff }. im: the
       *  nearest picture read, as its source rendered it (north-up); diff: its running difference, when one is made. */
      coronaFrames() {
        if (!window.CORONA) return { ms: 0, list: [] };
        const ms = epochMs(time), chans = CORONA.channels(CORONA_ALL, ms), m = coronaPanelOn ? coronaLoad() : null;
        if (m && rung !== "sun") coronaWant(m, ms);          // the Sun view asks as it draws; any other view asks here
        const lines = m ? m.lines(chans, ms, () => true) : chans.map(ch => `${ch.name}: finding the frame…`);
        return { ms, list: chans.map((ch, i) => {
          const sh = m ? m.sheet(ch, ms, false) : null, d = m && coronaPanelDiff ? m.sheet(ch, ms, true) : null;
          return { ch, line: lines[i], key: sh ? sh.frame.key : null, ms: sh ? sh.frame.ms : null, im: sh ? sh.frame.im : null, diff: d && d.before != null ? d.canvas : null, before: d && d.before != null ? d.before : null };
        }) };
      },
      /** What the View panel's Coronagraphs group lists: one line per coronagraph. */
      coronaInfo() {
        if (!window.CORONA) return { lines: [] };
        if (!show.corona) return { lines: ["Off: nothing is read or drawn."] };
        const ms = epochMs(time), chans = CORONA.channels(coronaOpts(), ms);
        return { lines: coronaModel ? coronaModel.lines(chans, ms, craftKnown) : chans.map(ch => `${ch.name}: finding the frame…`) };
      },
      /** The corona framing (Helios's CoronaFraming): 10× in on the Sun, from 30° ahead of Earth and 25° above the ecliptic,
       *  so Earth's disc and STEREO-A's are both seen obliquely. The Sun is at true size from 8× in. */
      coronaFraming() {
        if (rung !== "sun") return;
        if (P) zoomFrom = { scale: P.scale, c: P.c, t0: performance.now(), ms: 800 };   // in and round in one movement
        setZoomOf("sun", 10); delete zoomFocus.sun; zoomSync();
        turnTo(240 * DEG, 65 * DEG, 800);
      },
      /** What the View panel's CMEs (DONKI) group lists: a status sentence, and on the Sun view each front shown, in
       *  label order (aimed at Earth first), with its fit and its WSA–Enlil runs in plain lines. */
      cmeInfo() {
        const ms = epochMs(time), m = show.cme && window.CME ? cmeModel : null;
        let status;
        if (!window.CME) return { status: "", fronts: [] };
        if (!show.cme) status = "Off: nothing is read or drawn.";
        else if (!m || m.status === "idle" || m.status === "loading") status = "Reading DONKI…";
        else if (m.status === "beforeCatalog") status = "Nothing shown: DONKI's CME analyses begin in 2010.";
        else if (m.status === "unreachable" && !m.cmes.length && !m.shocks.length) status = "DONKI unreachable: nothing shown.";
        const fronts = m && m.cmes.length && rung === "sun" && !status ? cmeOrder(cmeShown(m, ms)) : [];
        if (!status) {
          const span = m.span ? ` (DONKI ${m.span})` : "";
          if (!m.cmes.length && !m.shocks.length) status = `No CME analyses for this period${span}.`;
          else {
            if (rung === "sun") {
              status = `${fronts.length} of ${m.cmes.length} CMEs with a cone fit shown${span}.`;
              if (m.undrawable > 0) status += ` ${m.undrawable} more have no direction (a plane-of-sky fit) and are not drawn.`;
            } else {
              const mk = CME.arrivals(m.shocks, m.cmes, ms), ob = mk.filter(x => x.kind === "observed").length, pr = mk.length - ob;
              status = `Within ± 6 h: ${ob} shock${ob === 1 ? "" : "s"} observed at L1 and ${pr} WSA–Enlil prediction${pr === 1 ? "" : "s"}${span}.`;
            }
            if (m.status === "unreachable") status += " A month could not be read.";
          }
        }
        // (no, lines: a front's number on the scene and its two lines there; arrivals: the predicted arrivals drawn, by letter; card(own): the second line as the card beside the present has it, js/cme.js's cardLine)
        return { status, arrivals: fronts.length ? cmeAt.slice() : [], fronts: fronts.map((f, i) => ({ id: f.id, no: String(i + 1), lines: cmeLines(f, ms), card: (own) => CME.cardLine(f, ms, own), drawnBy: CME.drawnBy(f), title: CME.menuTitle(f), aim: f.aim, color: rgba(cmeTone(f)), detail: CME.more(f), link: (f.cme && f.cme.link) || "",
                                                    enlil: CME.enlilLines(f).filter(l => f.aim !== "away" || !/^(Kp:|Smallest|Duration:)/.test(l)) })) };
      },
      /** The CME picked in the card ("" for none), and the one under the pointer there: lit on the Sun view. */
      cmeSelect(id) { if (id !== cmePick) { cmePick = id || ""; request(); } },
      cmeLook(id) { cmeLook(id || "", false); },
      /** Checks (live): the names on the scene and where they stand, and the rectangles they keep out of (CSS px). */
      get namesPlaced() { return names.placed; },
      get namesOver() { return over.slice(); },
      /** The missions switched off in View's Missions list (Helios's HSOMission raw values). */
      setHiddenMissions(list) { hiddenM = new Set(list); newSeeds(); request(); },
      get hiddenMissions() { return [...hiddenM]; },
      /** The missions the view on screen draws at its moment (null before the first frame). */
      get missionsInView() { return seenKey == null ? null : seenKey ? seenKey.split(",") : []; },
      /** What the belts drawn show, for the View panel ("" when off or not loaded). */
      get beltNote() { return show.belts === "off" ? "" : beltNote; },
      get views() { return Object.assign({}, show); },
      /** "off", "igrf" or "t89": what the spacecraft lines, the reference family and the footpoints are traced through. */
      setFieldModel(m) { if (!["off", "igrf", "t89"].includes(m) || m === fieldModel) return; fieldModel = m; request(); },
      get fieldModel() { return fieldModel; },
      get kp() { return kpShown().kp; },
      /** The same in a legend's words; and, of the present, whose it is, or why it is assumed ("" for a past moment). */
      get kpWords() { return kpText(); },
      get kpSaid() { return (S.kpSrcNow !== undefined && kpShown().kpSaid) || ""; },
      /** Whether that Kp is an assumed one, at any time; and the time it is of, "06:00 UTC" (null at the present). */
      get kpAssumed() { return kpGuessed(); },
      /** Of a past moment, why its Kp is an assumed one, in a sentence. */
      get kpWhy() { return { wait: "The Kp of this time has not come yet.", error: "OMNI did not send it.", noaa: "NOAA SWPC did not send it." }[S.kpWhy ? S.kpWhy() : ""] || "No Kp was found for this moment."; },
      get kpTime() { return kpTime(); },
      setTopology(d) { topo = d; clipTopology(); request(); },
      /** The Earth's disc on the Earth-centered views, px ({ x, y, r }); null where the view has another center (js/stage-wait.js). */
      get earthDisc() { if (!P) draw(); return P && (rung === "mag" || rung === "moon" || rung === "l1" || rung === "leo") ? { x: P.earth[0], y: P.earth[1], r: P.scale * (rung === "leo" ? 1 : earthR(P.scale)) } : null; },
      setRung, get rung() { return rung; },
      /** The present's globe (js/now-globe.js): its frame (W, H) → { x, y, r }, its layers, and where it looks: { lat } over
       *  the midnight meridian, { lat, lon } at a place, null where the reader left it; still: there at once, without the turn; near: as near or far as it is. */
      setLeo({ frame, layer, look, still = false, near = false } = {}) {
        if (frame !== undefined) { leoFrame = frame; leoCache = null; }
        if (layer !== undefined) leoLayer = layer;
        if (look !== undefined) { leoTurnTo(look, still); if (look && !near) { setZoomOf("leo", 1); zoomSync(); } }
        request();
      },
      get leoCam() { return { ...leoCam, follow: !!leoLook }; },
      /** The place on the ground that has the Sun overhead at the time shown, { lat, lon }. */
      get noon() { const M = frameAt("geo", time); return { lat: Math.asin(clamp(M[2], -1, 1)) / DEG, lon: Math.atan2(M[1], M[0]) / DEG }; },
      ovalAt: (t) => { const was = time; time = t; const x = ovalNow(); time = was; return x; },
      starkov: starkovColat,
      /** Checks (live): the camera as last drawn: the view, its scale (px per 1000 km), the places of the bodies the views share (CSS px), whether
       *  views are only being passed, and the change being drawn: how far it is (u), how much of the picture is the new view's (mix), how long it takes (ms), and
       *  how far apart the two cameras have the body they share (px) and the scale (parts of 1). */
      cameraCheck() {
        if (!P) return null;
        const at = {}, g = through.glide;
        if (rung === "mercury" || rung === "mars" || rung === "jupiter") at[rung] = P.pt([0, 0, 0]); else if (rung !== "interstellar") at.earth = P.pt([0, 0, 0]);
        if (rung === "sun" || rung === "interstellar") at.sun = P.pt([AU, 0, 0]);
        if (rung === "sun") for (const k of ["mercury", "mars", "jupiter"]) { const w = onSunView(k); if (w) at[k] = P.pt(w); }
        let apart = null;
        if (g && g.old) { const q = g.a().map((v, i) => v - g.old.c[i]), n = P.pt(g.b()); apart = { px: Math.hypot(P.ox + dot(q, g.old.basis.right) * g.old.scale - n[0], P.oy + dot(q, g.old.basis.down) * g.old.scale - n[1]), scale: g.old.scale * g.ratio / (P.scale * g.k) - 1 }; }
        return { rung, zoom: P.scale / P.base, pxPerMm: P.scale / zoomHost.unitKm(rung) * 1000, discPx: (rung === "mag" || rung === "moon" || rung === "l1" ? earthR(P.scale) : 1) * P.scale, W: P.W, H: P.H, top: P.top, at,
                 lat: leoCam.lat, lon: leoCam.lon, right: P.basis.right, down: P.basis.down, passing: through.passing, glide: g && { from: g.from, to: g.to, u: g.u, mix: g.mix, ms: g.ms, at: g.at, apart } };
      },
      say,
      redraw: request,
      /** Checks (live): the Sun's globe at `size` px seen from azimuth `az` and tilt `tilt` (rad, the view's angles; Earth
       *  sees it from −π/2, π/2) or along `az` = { right, down, toward } (GSE), from image `only` alone if given; a copy,
       *  with the render's numbers. */
      sunGlobeCheck(size, az, tilt, only) {
        const ca = Math.cos(az), sa = Math.sin(az), ct = Math.cos(tilt), st = Math.sin(tilt);
        const b = typeof az === "object" ? az : { right: [-ca, sa, 0], down: [sa * ct, ca * ct, -st], toward: [sa * st, ca * st, ct] };
        const cv2 = sunMap ? sunSphere(size, b) : sunGlobe(size, b, epochMs(time), only);
        if (!cv2) return null;
        const copy = document.createElement("canvas");
        copy.width = copy.height = size; copy.getContext("2d").drawImage(cv2, 0, 0);
        globeKey = sunKey = ""; request();
        return { canvas: copy, stat: sunMap ? { demo: true } : Object.assign({}, globeStat), loaded: sunMap ? 7 : sunImgs.filter(f => f.im).length, frames: sunImgs.map(f => new Date(f.ms).toISOString()) };
      },
      /** A new solar-wind set (the OMNI shape: t in s, b, bx, by, bz, v, n, p): the boundaries are drawn from it. */
      setWind(om) {
        windCame(); winds = Winds(om); G = null; cardsAgain(); request();
      },
      /** The drawn boundaries' numbers at t (s): the wind sample they use, Shue's standoff, Jelínek's nose and the nose of
       *  Lin's surface, R_E; dpAssumed and bzAssumed where the sample has none and the default (2 nPa, 0 nT) stands in. */
      boundaryAt(t) {
        const w = winds.at(t), B = boundary(w, tiltAt(w.t), gsmAt(w.t));
        return { w, mpR0: B.mpR0, bsR0: B.bsR0, linR0: Lin.radius(0, 0, B.lin), dp: B.dp, bz: B.bz, dpAssumed: !(w.n > 0 && w.v > 0), bzAssumed: !isFinite(w.bz) };
      },
      /** Each drawn spacecraft (the Moon left out) against the model boundaries at t (region(): Shue 1998 and Jelínek
       *  2012 in the aberrated frame): [{ name, region, color, r (R_E) }]. MMS1–4 share one entry (MMS1's orbit) while they are within 1000 km of each other. */
      regionsAt(t) {
        const B = boundary(winds.at(t), tiltAt(t), gsmAt(t)), out = [];
        const add = (nm, p) => { if (!p) return; const [reg, col] = region(p, B); out.push({ name: nm, region: reg, color: rgba(col), r: len3(p) }); };
        if (mmsHere(t)) { if (mmsSpread(t) > FEET_KM) for (const n of [1, 2, 3, 4]) add(`MMS${n}`, probeAt(n, t)); else add("MMS1–4", orbitAt(t)); }
        for (const th of inFlight(S.themis, t)) add(`THEMIS-${th.id}`, posAt(th, t));
        for (const f of inFlight(S.fleet, t)) if (f.cat !== "moon") add(f.id, posAt(f, t));
        return out;
      },
    };
  };
  /** The boundaries for a wind, and the region of a GSE position against them, for what stands beside the view (js/now-views-far.js: where the Moon is). */
  Object.assign(window.HSOView, { boundary, region });
})();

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
  const CRAFT_RISE = 15, GROUP_RISE = 34;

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
   *  Past that there is none, and what is drawn for the defaults says so (windLine, windWhy). The present's is NOAA's real-time wind (Arrived). */
  function Winds(om) { return om.joined ? window.Omni.winds(om) : Arrived(om); }

  /** The present's wind (app.html?t=now, js/hso-now.js), its times the arrivals at the bow shock's nose, in order: at tt, of the
   *  minutes that have reached the nose (their own minute allowed) the one whose middle is nearest, each quantity from the newest
   *  minute up to 30 minutes before it that has it. What is still on its way is not drawn. With nothing arrived there is no
   *  value, and boundary()'s defaults are drawn. */
  function Arrived(om) {
    const t = Array.from(om.t), n = t.length, mid = (i) => t[i] + 30;
    return {
      at(tt) {
        let lo = 0, hi = n;                                   // the minutes arrived: those before lo
        while (lo < hi) { const m = (lo + hi) >> 1; if (mid(m) <= tt + 60) lo = m + 1; else hi = m; }
        if (!lo) return { v: NaN, n: NaN, bz: NaN, by: NaN, bt: NaN, t: tt };
        let k = lo - 1;
        while (k > 0 && Math.abs(mid(k - 1) - tt) <= Math.abs(mid(k) - tt)) k--;
        const last = (a) => { for (let j = k; j >= 0 && t[k] - t[j] <= 1800; j--) if (isFinite(a[j])) return a[j]; return NaN; };
        return { v: last(om.v), n: last(om.n), bz: last(om.bz), by: last(om.by), bt: last(om.b), t: mid(k), gap: Math.abs(mid(k) - tt) };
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
    const shows = (m) => !m || (!hiddenM.has(m) && (m !== "mms" || hasMMS));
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
    const beltLUT = (() => {                               // the Models page's scale: dark violet → magenta → orange → pale yellow
      const stops = [[0, [12, 8, 40]], [0.35, [104, 34, 136]], [0.6, [208, 72, 92]], [0.82, [246, 158, 60]], [1, [252, 238, 190]]], out = [];
      for (let i = 0; i < 256; i++) {
        const u = i / 255; let j = 0; while (j < stops.length - 2 && u > stops[j + 1][0]) j++;
        const [u0, c0] = stops[j], [u1, c1] = stops[j + 1], f = (u - u0) / (u1 - u0);
        out.push(c0.map((c, n) => Math.round(c + (c1[n] - c) * f)));
      }
      return out;
    })();
    function askBelts() {
      if (beltAsked || !o.belts) return;
      beltAsked = true;
      fetch(o.belts).then(r => r.json()).then((scale) => Promise.all(Object.entries(scale).map(([key, s]) => new Promise((ok) => {
        const im = new Image();
        im.onload = () => {
          const w = im.width, h = im.height, c = document.createElement("canvas"); c.width = w; c.height = h;
          const g = c.getContext("2d"); g.drawImage(im, 0, 0);
          const d = g.getImageData(0, 0, w, h), raw = Uint8Array.from({ length: w * h }, (_, i) => d.data[i * 4]);
          const paint = (px, v) => { if (!v) { d.data[px + 3] = 0; return; } const c3 = beltLUT[v]; d.data[px] = c3[0]; d.data[px + 1] = c3[1]; d.data[px + 2] = c3[2]; d.data[px + 3] = Math.min(235, 40 + v * 1.25); };
          for (let i = 0; i < w * h; i++) paint(i * 4, raw[i]);
          g.putImageData(d, 0, 0);
          // the equatorial cut: the meridian map's middle row turned about the dipole axis (AE-8/AP-8 do not depend on local time)
          const n = 2 * Math.round(w / 2), e = document.createElement("canvas"); e.width = n; e.height = n;
          const eg = e.getContext("2d"), mid = Math.floor(h / 2), half = w / 2, ed2 = eg.createImageData(n, n);
          for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            const rho = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2) * half, col = Math.round(half + rho), v = col < w ? raw[mid * w + col] : 0, p = (y * n + x) * 4;
            if (!v) continue;
            const c3 = beltLUT[v]; ed2.data[p] = c3[0]; ed2.data[p + 1] = c3[1]; ed2.data[p + 2] = c3[2]; ed2.data[p + 3] = Math.min(235, 40 + v * 1.25);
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
      const O = P.earth, on = (v) => { const q = P.pt(mul(SM, v)); return [q[0] - O[0], q[1] - O[1]]; };
      const lay = (img, U, V, hw, hh, alpha) => {          // picture pixel (i, j) → plane point (−hw + i·sx, hh − j·sz)
        const sx = 2 * hw / img.width, sz = 2 * hh / img.height;
        ctx.save();
        ctx.transform(U[0] * sx, U[1] * sx, -V[0] * sz, -V[1] * sz, O[0] - U[0] * hw + V[0] * hh, O[1] - U[1] * hw + V[1] * hh);
        ctx.imageSmoothingEnabled = true; ctx.globalAlpha = alpha;
        ctx.drawImage(img, 0, 0);
        ctx.restore();
      };
      lay(s.equator, on([1, 0, 0]), on([0, 1, 0]), s.halfWidth, s.halfWidth, 0.45);   // SM X–Y: the dipole's equator
      lay(s.meridian, on([1, 0, 0]), on([0, 0, 1]), s.halfWidth, s.halfHeight, 0.75); // SM X–Z: noon–midnight
      beltNote = `${show.belts === "electron" ? "Electrons" : "Protons"} > ${s.energy_MeV} MeV · ${show.belts === "electron" ? "AE-8" : "AP-8"} ${solar.toUpperCase()} · 10^${s.lo}–10^${s.hi} cm⁻² s⁻¹`;
    }
    let beltNote = "";
    // the field the lines are traced through (Helios's FieldLineOverlay.ModelChoice, without T01): "off", "igrf" (IGRF-14
    // alone) or "t89" (with Tsyganenko 1989 at the moment's Kp). Every cache is keyed by it.
    let fieldModel = "off";                                  // off until the View options pick a model (2026-11-12)
    const kpField = () => (fieldModel === "igrf" ? -1 : S.kp ?? 2);
    /** Whether a Kp is the default, for want of one: of a past moment by where it came from (`from`; S.kpSrc, or the minute's own, S.ovalAt), of the present
     *  where none of NOAA's counts (hso-now.js). */
    const kpGuessed = (from = S.kpSrc) => S.kpSrcNow === null || from === "assumed";
    /** A Kp in words, an assumed one called so. */
    const kpText = (kp = S.kp ?? 2, from = S.kpSrc) => `${kpGuessed(from) ? "assumed " : ""}Kp ${kp.toFixed(1)}`;
    /** The time a past moment's lines and feet have their Kp from: the moment loaded, wherever the time bar stands. null at the present, whose Kp is now's. */
    const kpTime = () => (S.kpSrcNow !== undefined || !o.epochMs ? null : `${hhmmOf(o.epochMs(S.epoch))} UTC`);
    const kpAtTime = () => (kpGuessed() || !kpTime() ? "" : ` at ${kpTime()}`);
    /** The Kp the lines and the feet are traced with, in words: "Kp 3.3 at 06:00 UTC", "assumed Kp 2.0". */
    const kpTraced = () => kpText() + kpAtTime();
    /** The model a line was traced through, as js/fieldlines.js names it ("IGRF-14 + T89, Kp level 2"), its Kp said as in kpTraced. */
    const modelText = (m) => (m.includes(", Kp") ? m.replace(", Kp", `, ${kpGuessed() ? "assumed " : ""}Kp`) + kpAtTime() : m);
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

    // MMS: the full ±43 h track frames the view; one period of it is drawn
    let trackT, trackP, loopPts, box, held = null, earthRE;  // held: the box the Magnetosphere view is still framed on, for a visitor who has zoomed or panned it
    /** From the craft in the scene, and again when more of them have come ("hso-fleet"). */
    function fit() {
    hasMMS = !S.mms.none && S.mms.t.length > 0 && !!o.orbit && o.orbit.t.length > 1;
    trackT = S.mms.t; trackP = S.mms.p; loopPts = trackP.slice(S.mms.loop[0], S.mms.loop[1] + 1);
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
    /** Whether one of the times is within s seconds of t. */
    const holds = (ts, t, s) => ts.some(x => Math.abs(x - t) <= s);
    const O = o.orbit, orbitAt = (t) => {                   // (null where MMS has no position)
      const n = O.t.length;
      let i = 1;
      if (!holds(O.t, t, 150)) return null;
      while (i < n - 1 && O.t[i] < t) i++;
      const f = clamp((t - O.t[i - 1]) / (O.t[i] - O.t[i - 1]), 0, 1);
      return [0, 1, 2].map(k => O.r[(i - 1) * 3 + k] + (O.r[i * 3 + k] - O.r[(i - 1) * 3 + k]) * f);
    };
    const calmQ = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null, calm = () => !!calmQ && calmQ.matches;
    /** The Earth's radius as drawn now: it goes to a new one (a craft with a lower perigee has come) as the framing does. */
    let earthFrom = null;
    const earthR = () => {
      const u = earthFrom ? (performance.now() - earthFrom.t0) / 450 : 1;
      if (u >= 1) { earthFrom = null; return earthRE; }
      request();
      return earthFrom.r + (earthRE - earthFrom.r) * u * u * (3 - 2 * u);
    };

    // the frames from MEC: GEO and SM in GSE every 5 minutes
    const frameAt = (name, t) => {
      const F = S.frames, n = F.t.length;
      let i = 1;
      while (i < n - 1 && F.t[i] < t) i++;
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
     *  present, only what no minute of the last half hour has. */
    function windSays() {
      const w = G.w;
      if (w.joined) return window.Omni.words(w, S.lacks ? S.lacks().wind : null);
      const flow = w.n > 0 && w.v > 0, field = isFinite(w.bz), lost = flow && field ? "" : `an assumed ${flow ? "Bz of 0" : field ? "2 nPa" : "2 nPa and Bz 0"}`, wait = !!(S.waits && S.waits.wind);
      const drawn = ` The boundaries are drawn for ${lost}.`;
      return lost ? { line: (wait ? "The solar wind has not come yet." : `No ${flow ? "IMF" : field ? "solar wind plasma" : "solar wind"} at Earth for this minute.`) + drawn, drawn, short: [`for ${lost}`], none: wait ? "wait" : "" } : { line: "", short: [] };
    }
    /** Whether the Now panel says it: of the present, while it is open. */
    function panelTells() {
      const panel = !G.w.joined && root.querySelector(".now-panel:not(.folded)");
      return !!panel && !!panel.offsetParent && Math.abs(o.epochMs(time) - Date.now()) < 120e3;
    }
    /** The view's own line on it, "" where there is nothing to say. With both boundaries off it is of the field lines, where those are drawn. */
    const windLine = () => (show.mp || show.bs ? (panelTells() ? "" : windSays().line) : rung === "mag" && show.lines && o.feet && fieldModel !== "off" && window.FieldLines ? feetLine("Field lines") : "");
    /** What the footprints rest on where the wind is assumed or old, for the Aurora card: they are those of the spacecraft inside its magnetopause. And the
     *  LEO view's line, with the reason before it. "" while the wind is there and fresh, or no spacecraft is inside. */
    const feetWhy = (what = "Footprints") => { const { short } = windSays(); return short.length && feetAt(time).craft.length ? `${what} are drawn for spacecraft inside the magnetopause ${short.map(x => (x.startsWith("for ") ? x : `for the ${x}`)).join(" and ")}.` : ""; };
    function feetLine(what) { const why = panelTells() ? "" : feetWhy(what), { line, drawn = "" } = windSays(); return why && `${line.replace(drawn, "")} ${why}`; }
    /** The view's line on what it still waits for and on what did not come: the craft's positions (S.waits, S.lacks), and the wind; "" where nothing is missing. */
    function lateLine() {
      // (the lines through T89 are on by a visitor's choice, and nothing else on the view says that their Kp is not a measured one)
      const traced = rung === "mag" && fieldModel === "t89" && (show.ref || (show.lines && (hasMMS || S.fleet.length || S.themis.length))) && S.kpSrcNow === undefined && kpGuessed() ? " The field lines are drawn for an assumed Kp of 2." : "";
      return (arrivals() + traced).trim();
    }
    function arrivals() {
      const line = windLine(), craft = craftLine(), { none = "", drawn = "" } = line && (show.mp || show.bs) ? windSays() : {};
      if (none === "wait" && craft.endsWith("not come yet.")) return `The solar wind and some spacecraft positions have not come yet.${drawn}`;
      if (none === "error" && craft.startsWith("No spacecraft")) return `No solar wind and no spacecraft positions: NASA's archives did not send them.${drawn}`;
      return [craft, line].filter(Boolean).join(" ");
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
      const B = G.B, psis = [1, 2, 3, 4, 5].map(k => k * Math.PI / 6), xs = [-20, -70, -130];
      const ring = (x, rho) => Array.from({ length: 49 }, (_, i) => aberrate([x, rho * Math.cos(TAU * i / 48), rho * Math.sin(TAU * i / 48)], B.ab));
      const rhoT = shueR(Math.PI / 2, B.mpR0, B.mpAlpha);
      const bso = bsOutline(B);
      G.wire = {
        mp: psis.map(psi => { const g = psi - B.lin.theta; return linOutline(psi, psi + Math.PI, B).map(([x, r]) => aberrate([x, r * Math.cos(g), r * Math.sin(g)], B.ab)); }),
        mpRings: xs.map(x => [x, ring(x, tailRho(x, rhoT, B.rhoInf, B.mpAlpha, B.pr))]),
        bs: psis.map(psi => bso.map(([x, r]) => aberrate([x, r * Math.cos(psi), r * Math.sin(psi)], B.ab))),
        bsRings: xs.map(x => [x, bsRho(x, B)]).filter(([, r]) => r !== null).map(([x, r]) => [x, ring(x, r)]),
      };
      return G.wire;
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
    const leoCam = { lat: 57, lon: -102, zoom: 1 };      // LEOCamera.earthHome; zoom 1…8 (LEOCamera.zoomRange), live page only
    function leoBasis() {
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
    const zoomRange = (r) => ZOOM_RANGE[r] || [0.5, 60];
    const zoomOf = (r) => (r === "leo" ? leoCam.zoom : r === "interstellar" ? farZoom : r === "jupiter" ? jupZoom : r === "mars" ? marsZoom : r === "mercury" ? mercuryZoom : sceneF[r] ?? 1);
    function setZoomOf(r, f) {
      if (r === "leo") { leoCam.zoom = f; leoCache = null; } else if (r === "interstellar") farZoom = f;
      else if (r === "jupiter") jupZoom = f; else if (r === "mars") marsZoom = f; else if (r === "mercury") mercuryZoom = f; else sceneF[r] = f;
    }
    const zoomIdentity = (r) => Math.abs(zoomOf(r) - 1) < 1e-6 && !(zoomFocus[r] || [0, 0, 0]).some(v => v !== 0);
    function framing(W, fh) {
      const b = baseFraming(W, fh), d = rung === "leo" ? null : zoomFocus[rung];
      return { scale: b.scale * zoomOf(rung), c: d ? b.c.map((v, i) => v + d[i]) : b.c };
    }
    function baseFraming(W, fh) {
      const R = RUNGS[rung];
      if (R) return { scale: Math.min(W * 0.92 / (2 * R.extent[0]), fh * 0.92 / (2 * R.extent[1])), c: R.center };
      const m = 0.14, on = held || box;
      const minX = Math.min(16, 0, -2, on.minX), maxX = Math.max(16, 0, -2, on.maxX);
      const minY = Math.min(-15, on.minY), maxY = Math.max(15, on.maxY);
      const cy = (minY + maxY) / 2, maxAbsX = Math.max(Math.abs(minX), Math.abs(maxX), 1), spanY = Math.max(maxY - minY, 1);
      return { scale: Math.min(W * (1 - 2 * m) / (2 * maxAbsX), fh * (1 - 2 * m) / spanY), c: [0, cy, 0] };
    }
    function project(W, H, top) {
      const fh = Math.max(100, H - top);
      let { scale, c } = framing(W, fh);
      const base = scale / zoomOf(rung);                     // the view's own framing, for zoom and pan between redraws
      if (zoomFrom) {                                       // a change of rung, eased over 0.45 s
        const u = clamp((performance.now() - zoomFrom.t0) / 450, 0, 1), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
        scale = Math.exp(Math.log(zoomFrom.scale) + (Math.log(scale) - Math.log(zoomFrom.scale)) * e);
        c = c.map((v, i) => zoomFrom.c[i] + (v - zoomFrom.c[i]) * e);
        if (u >= 1) zoomFrom = null; else request();
      }
      const ox = W / 2, oy = fh / 2 + top;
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
      const pt = (p) => { const q = scr(p); return [ox + q[0] * scale, oy + q[1] * scale]; };
      const earth = pt([0, 0, 0]), skyC = rung === "sun" || rung === "interstellar" ? [ox, oy] : earth;
      return {
        W, H, top, ox, oy, base, scale, c, pt, basis, earth, az: view.az, tilt: view.tilt, skyBasis: rung === "interstellar" ? farSkyBasis(basis) : rung === "jupiter" ? jupSkyBasis(basis) : rung === "mars" ? marsSkyBasis(basis) : rung === "mercury" ? mercurySkyBasis(basis) : basis,
        depth: (p) => scr(p)[2],
        onEarthDisc: (q) => (q[0] - earth[0]) ** 2 + (q[1] - earth[1]) ** 2 < scale * scale,
        hidden(p) { return scr(p)[2] < scr([0, 0, 0])[2] && this.onEarthDisc(pt(p)); },
        focal: H / 2 / Math.tan(55 * Math.PI / 360), skyC,
        sky(d) {                                            // a direction at infinity, through the star sky's pinhole camera
          const z = -dot(d, basis.toward);
          return z > 1e-6 ? [skyC[0] + this.focal * dot(d, basis.right) / z, skyC[1] + this.focal * dot(d, basis.down) / z] : null;
        },
      };
    }

    // ── drawing helpers ──
    function path(ctx, pts, flat) {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const q = P.pt(flat ? [pts[i][0], pts[i][1], 0] : pts[i]);
        if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]);
      }
    }
    /** The down-tail fade every boundary layer takes: opaque sunward of x = −70, gone by −200. */
    function tailShade(ctx, color, a) {
      const p0 = P.pt([-70, 0, 0]), p1 = P.pt([-200, 0, 0]);
      if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 1) return rgba(color, a);
      const g = ctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
      g.addColorStop(0, rgba(color, a)); g.addColorStop(1, rgba(color, 0));
      return g;
    }
    const tailAlpha = (x) => clamp(1 - (x - -70) / (-200 - -70), 0, 1);
    function stroke(ctx, style, width, dash, cap) {
      ctx.strokeStyle = style; ctx.lineWidth = width; ctx.setLineDash(dash || []);
      ctx.lineCap = cap || "butt"; ctx.lineJoin = cap === "round" ? "round" : "miter";
      ctx.stroke();
    }
    function text(ctx, s, x, y, font, color, align = "center") {
      ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "middle";
      ctx.fillText(s, x, y);
    }
    function circle(ctx, x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = fill; ctx.fill(); }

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
      if (!skyCache || skyCache.key !== key) {
        const w = Math.round(P.W * dpr), h = Math.round(P.H * dpr);
        const c = skyCache && skyCache.cv.width === w && skyCache.cv.height === h ? skyCache.cv : document.createElement("canvas");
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
        skyCache = { key, cv: c };
      }
      ctx.drawImage(skyCache.cv, 0, 0, P.W, P.H);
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
        text(ctx, `${sp.glyph} ${sp.name}`, q[0] + 8, q[1] - 5, `600 9.5px ${MONO}`, rgba(c), "left");
        text(ctx, `${sp.au.toFixed(2)} AU`, q[0] + 8, q[1] + 6, `8.5px ${MONO}`, rgba(c, 0.6), "left");
      }
    }

    // ── the Earth: a lit globe turned for the instant, a glow and two rims (drawEarth, Globe3D) ──
    let tex = null;
    { const im = new Image(); im.onload = () => {
        const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
        const g = c.getContext("2d"); g.drawImage(im, 0, 0);
        tex = { w: im.width, h: im.height, d: g.getImageData(0, 0, im.width, im.height).data };
        request();
      }; im.src = "assets/img/earth-equirect.jpg"; }
    let moonTex = null;
    { const im = new Image(); im.onload = () => {
        const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
        const g = c.getContext("2d"); g.drawImage(im, 0, 0);
        moonTex = { w: im.width, h: im.height, d: g.getImageData(0, 0, im.width, im.height).data };
        request();
      }; im.src = "assets/img/moon-equirect.jpg"; }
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
            m.x[q] = cP + rP * dot(n2, m.W); m.y[q] = cP - rP * dot(n2, m.N); m.mu[q] = dot(n2, m.u);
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
      const e = P.earth, r = P.scale * earthR(), glowR = r * 1.7;
      const g = ctx.createRadialGradient(e[0], e[1], r * 0.7, e[0], e[1], glowR);
      g.addColorStop(0, rgba(0x3a7bd5, 0.32)); g.addColorStop(1, rgba(0x3a7bd5, 0));
      circle(ctx, e[0], e[1], glowR, g);
      if (tex && r > 0.6) {
        const F = earthFrame();
        ctx.drawImage(globeImage(earthCv, Math.max(2, Math.ceil(2 * r * dpr)), P.basis, F.axis, F.prime, F.east, tex, 0.16), e[0] - r, e[1] - r, 2 * r, 2 * r);
      } else circle(ctx, e[0], e[1], Math.max(r, 0.8), "#1d3b66");
      ctx.beginPath(); ctx.arc(e[0], e[1], r * 1.07, 0, TAU); stroke(ctx, rgba(0x6fc0ff, 0.28), 1.4);
      ctx.beginPath(); ctx.arc(e[0], e[1], r, 0, TAU); stroke(ctx, rgba(0x9fd0ff, 0.45), 0.7);
    }

    // ── MMS, THEMIS and the fleet ──
    const posAt = (o2, t) => (o2.timeline && o2.timeline.t.length ? lerpTrack(o2.timeline.t, o2.timeline.p, t) : o2.pos);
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
      return S.fleet.map(f => ({ f, p: posAt(f, time) })).filter(({ f, p }) => kept(f, p, reach) && !((lunar(f) || sunward(f)) && P.hidden(p)))
        .map(x => Object.assign(x, { q: P.pt(x.p) })).filter(x => onCanvas(x.q));
    }
    function occluded(ctx, pts) {
      ctx.beginPath();
      let pen = false;
      for (const p of pts) {
        if (P.hidden(p)) { pen = false; continue; }
        const q = P.pt(p);
        if (pen) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); pen = true; }
      }
    }

    function drawMMS(ctx, avoid) {
      const p = shows("mms") ? orbitAt(time) : null;
      if (!p) return [];
      const q = P.pt(p);
      circle(ctx, q[0], q[1], 4.5, rgba(DS.screenAlt));
      circle(ctx, q[0], q[1], 3, "#F0F3FA");
      text(ctx, "MMS", q[0] + 9, q[1] - 7, `700 10px ${MONO}`, "#E8ECF3", "left");
      rings.push({ q, color: 0xF0F3FA, name: "MMS", kind: "mms" });
      return [q, [q[0] + 20, q[1] - 7]];
    }
    function drawThemis(ctx, markers) {
      const th = S.themis.map(x => ({ id: x.id, q: P.pt(posAt(x, time)) }));
      if (!th.length || !shows("themis")) return [];
      const occ = [];
      for (const x of th) { circle(ctx, x.q[0], x.q[1], 3.5, rgba(DS.screenAlt)); circle(ctx, x.q[0], x.q[1], 2.3, rgba(THEMIS[x.id] ?? 0x888888)); occ.push(x.q); }
      for (const x of th) {
        text(ctx, x.id, x.q[0], x.q[1] - CRAFT_RISE, `600 8px ${MONO}`, rgba(THEMIS[x.id] ?? 0x888888, 0.95));
        occ.push([x.q[0], x.q[1] - CRAFT_RISE]);
        rings.push({ q: x.q, color: THEMIS[x.id] ?? 0x888888, name: `THEMIS-${x.id}`, kind: "other" });
      }
      const xs = th.map(x => x.q[0]), ys = th.map(x => x.q[1]), n = th.length;
      const cx = xs.reduce((a, b) => a + b, 0) / n, cy = ys.reduce((a, b) => a + b, 0) / n, halfW = 6 * 2.8 + 3;
      const clear = (p) => !markers.some(m => Math.abs(m[0] - p[0]) < halfW + 5 && Math.abs(m[1] - p[1]) < 8)
        && !occ.some(m => Math.abs(m[0] - p[0]) < 34 && Math.abs(m[1] - p[1]) < 10);
      const cands = [[cx, Math.min(...ys) - GROUP_RISE], [cx, Math.max(...ys) + GROUP_RISE], [Math.max(...xs) + 12 + halfW, cy], [Math.min(...xs) - 12 - halfW, cy]];
      const at = cands.find(clear) || cands[0];
      text(ctx, "THEMIS", at[0], at[1], `600 9px ${MONO}`, "rgba(255,255,255,0.7)");
      occ.push(at);
      return occ;
    }
    function drawFleet(ctx, list, avoid) {
      const reach = frameReach();
      const moon = S.fleet.find(f => f.cat === "moon");
      if (moon && moon.orbit.length > 1 && kept(moon, posAt(moon, time), reach)) {
        if (lunar(moon)) occluded(ctx, moon.orbit); else path(ctx, moon.orbit);
        stroke(ctx, "rgba(255,255,255,0.16)", 0.8, [4, 4]);
      }
      for (const f of S.fleet) {
        if (f.orbit.length < 2 || f.cat === "moon" || !showsFleet(f) || !kept(f, posAt(f, time), reach)) continue;
        // a de-drifted lunar loop rides the Moon while the time machine moves (FleetObject.orbitAnchor)
        let orb = f.orbit;
        if (f.anchor != null && moon) { const m1 = posAt(moon, time), m0 = posAt(moon, f.anchor), d = [0, 1, 2].map(k => m1[k] - m0[k]); orb = orb.map(p => [p[0] + d[0], p[1] + d[1], p[2] + d[2]]); }
        if (lunar(f)) occluded(ctx, orb); else path(ctx, orb);
        stroke(ctx, f.cat === "cluster" ? "rgba(158,158,158,0.38)" : rgba(CAT[f.cat], 0.45), 0.9, [3, 3]);
      }
      const l1s = S.fleet.filter(f => f.cat === "l1" && showsFleet(f) && len3(posAt(f, time)) <= reach);
      if (l1s.length) {                                     // the L1 monitors' schematic halo
        const cx = l1s.reduce((acc, f) => acc + posAt(f, time)[0], 0) / l1s.length;
        path(ctx, Array.from({ length: 97 }, (_, i) => [cx, 38 * Math.cos(TAU * i / 96), 24 * Math.sin(TAU * i / 96)]));
        stroke(ctx, "rgba(255,255,255,0.15)", 0.8, [4, 4]);
      }
      const placed = avoid.slice(), marks = list.map(x => x.q), px = P.scale;
      for (const { f, p, q } of list) {
        const c = CAT[f.cat];
        if (f.cat === "moon") {
          if (moonTex) {                                    // lit from the Sun, its near side turned to the Earth
            const toE = p.map(x => -x / len3(p)), ax = [0, 0, 1], east = [ax[1] * toE[2] - ax[2] * toE[1], ax[2] * toE[0] - ax[0] * toE[2], ax[0] * toE[1] - ax[1] * toE[0]];
            ctx.drawImage(globeImage(moonCv, 20, P.basis, ax, toE, east, moonTex, 0.10), q[0] - 5, q[1] - 5, 10, 10);
          } else circle(ctx, q[0], q[1], 5, rgba(c));
          ctx.beginPath(); ctx.arc(q[0], q[1], 7, 0, TAU); stroke(ctx, rgba(c, 0.35), 1);
        } else {
          circle(ctx, q[0], q[1], 4, rgba(DS.screenAlt)); circle(ctx, q[0], q[1], 2.5, rgba(c));
          rings.push({ q, color: c, name: f.id, kind: "other" });
        }
        let cap = f.id;
        if (f.cat === "cluster") cap = f.id.slice(-1);
        else if (f.cat === "goes" || f.cat === "arase" || f.cat === "sdo") cap = px >= 8 ? f.id : null;
        else if (f.cat === "artemis") cap = px < 6 ? null : (px < 14 || lunar(f) ? f.id.slice(-2) : f.id);
        else if (f.cat === "moon") cap = lunar(f) ? `Moon · ${len3(p).toFixed(0)} Rₑ` : "Moon";
        else if (f.cat === "l1") cap = sunward(f) ? `${f.id} · ${len3(p).toFixed(0)} Rₑ` : f.id;
        if (!cap) continue;
        const halfW = cap.length * 2.5 + 3;
        const taken = (a) => placed.some(m => Math.abs(m[0] - a[0]) < 34 && Math.abs(m[1] - a[1]) < 10)
          || marks.some(m => (Math.abs(m[0] - q[0]) > 0.5 || Math.abs(m[1] - q[1]) > 0.5) && Math.abs(m[0] - a[0]) < halfW + 5 && Math.abs(m[1] - a[1]) < 7);
        const fits = (a) => a[0] - halfW >= 2 && a[0] + halfW <= P.W - 2 && a[1] >= 6 && a[1] <= P.H - 6;
        const cands = [[q[0], q[1] - CRAFT_RISE], [q[0], q[1] + CRAFT_RISE], [q[0] + 9 + halfW, q[1]], [q[0] - 9 - halfW, q[1]]];
        const at = cands.find(a => !taken(a) && fits(a)) || cands.find(a => !taken(a));
        if (!at) continue;
        placed.push(at);
        text(ctx, cap, at[0], at[1], `600 8px ${MONO}`, rgba(c, 0.95));
      }
      const cl = list.filter(x => x.f.cat === "cluster").map(x => x.q);
      if (cl.length > 1) text(ctx, "CLUSTER", cl.reduce((a, q) => a + q[0], 0) / cl.length, Math.min(...cl.map(q => q[1])) - GROUP_RISE, `600 9px ${MONO}`, rgba(CAT.cluster, 0.95));
    }

    /** From each L1 monitor in the frame to the bow shock's nose, with the solar wind's travel time (drawL1Propagation). */
    function drawL1Lags(ctx) {
      const v = G.w.v;
      if (!(v > 100)) return;
      const nose = aberrate([G.B.bsR0, 0, 0], G.B.ab), qn = P.pt(nose), reach = frameReach();
      for (const f of S.fleet) {
        if (f.cat !== "l1" || !showsFleet(f)) continue;
        const p = posAt(f, time);
        if (len3(p) > reach) continue;
        const q0 = P.pt(p);
        if (!onCanvas(q0)) continue;
        ctx.beginPath(); ctx.moveTo(...q0); ctx.lineTo(...qn); stroke(ctx, rgba(DS.gold, 0.26), 0.8, [2, 4]);
        const lag = (p[0] - nose[0]) * 6371.2 / v / 60;
        if (lag > 0) text(ctx, `→ ≈${Math.round(lag)} min`, (q0[0] + qn[0]) / 2, (q0[1] + qn[1]) / 2 - 7, `8px ${MONO}`, rgba(DS.gold, 0.75));
      }
    }

    // ── the Sun rung: the inner solar system about the Sun, its planets, the Sun as SDO saw it ×15, and the Earth ──
    function drawHelio(ctx, dpr) {
      const world = (r) => [AU + r[0], r[1], r[2]], sunQ = P.pt([AU, 0, 0]);
      path(ctx, Array.from({ length: 241 }, (_, i) => [AU + AU * Math.cos(TAU * i / 240), AU * Math.sin(TAU * i / 240), 0]));
      stroke(ctx, "rgba(255,255,255,0.16)", 0.8, [5, 5]);
      // the Sun's enlargement under zoom (Helios's CoronaFraming.sunFactor): ×15 out to 2× in, true size from 8× in, geometric between
      const zs = clamp(Math.log(Math.max(zoomOf("sun"), 1e-6) / 2) / Math.log(4), 0, 1), sunX = Math.pow(15, 1 - zs);
      const r = Math.max(sunX * (695700 / 6371.2) * P.scale, 3);
      const caption = (str, q, color, size = 9, below = false) => {
        const dx = q[0] - sunQ[0], dy = q[1] - sunQ[1], d = Math.hypot(dx, dy) || 1, ex = Math.max(42, r * 1.25 + 10);
        let at = [q[0] + dx / d * 14, q[1] + dy / d * 14 + (below ? 10 : -10)];
        if (d < ex) at = [sunQ[0] + dx / d * (ex + 30), sunQ[1] + dy / d * (ex + 8)];
        text(ctx, str, at[0], at[1], `600 ${size}px ${MONO}`, color);
      };
      for (const pl of S.solar.planets) {
        if (!PLANET[pl.name]) continue;
        const [tint, glyph] = PLANET[pl.name];
        path(ctx, pl.orbit.map(world)); ctx.closePath(); stroke(ctx, rgba(tint, 0.30), 0.8, [3, 3]);
        const q = P.pt(world(pl.pos));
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
      askSunImages();                                      // live: SDO's images as a globe turned to the view (sunGlobe)
      const globe = sunMap ? null : sunGlobe(Math.min(1024, Math.ceil(2 * r * Math.max(dpr, 2))), P.basis, epochMs(time));
      if (sunMap) ctx.drawImage(sunSphere(Math.min(1024, Math.ceil(2 * r * Math.max(dpr, 2))), P.basis), sunQ[0] - r, sunQ[1] - r, 2 * r, 2 * r);
      else if (globe) ctx.drawImage(globe, sunQ[0] - r, sunQ[1] - r, 2 * r, 2 * r);
      else circle(ctx, sunQ[0], sunQ[1], r, "rgb(255,249,108)");
      const sunCap = `☀ Sun ${sunX > 1.05 ? `×${sunX >= 9.95 ? sunX.toFixed(0) : sunX.toFixed(1)}` : "at true size"}${globe ? ` · ${o.sunDisc.label}` : ""}`, capY = sunQ[1] + r * 1.25 + 11;
      text(ctx, sunCap, sunQ[0], capY, `600 10px ${MONO}`, "#FFE08A");
      const capHW = ctx.measureText(sunCap).width / 2 + 4;     // the caption's half-width, kept clear of craft labels
      drawCoronaMarks(ctx, corona, { q: sunQ, keep: r * 1.25 + 6, cap: [sunQ[0] - capHW, capY - 8, sunQ[0] + capHW, capY + 8] });   // their edges and captions, and DONKI's cones inside 21.5 R☉
      sunHit = { q: sunQ, r: Math.max(r * 1.25, 12) };        // live: a click on the Sun opens SDO's images (o.sunClick)
      // Helios's heliocentric fleet on the day; a click on one opens its data window (o.onOther)
      helioHits = [];
      for (const h of S.solar.fleet) {
        const c = HELIO[h.name] ?? 0xC9B8FF, q = P.pt(world(h.pos));
        if (onCanvas(q)) saw(HELIO_MISSION[h.name]);
        if (!shows(HELIO_MISSION[h.name])) continue;
        if (h.loop && h.loop.length > 1) { path(ctx, h.loop.map(world)); stroke(ctx, rgba(c, 0.6), 0.8, [3, 2]); }
        if (q[0] < -20 || q[0] > P.W + 20 || q[1] < -20 || q[1] > P.H + 20) continue;
        if (!helioRings.has(h.name)) helioRings.set(h.name, { kind: "helio", name: h.name });
        const ring = helioRings.get(h.name), lit = hover && hover.ring === ring;
        helioHits.push({ q, ring });
        circle(ctx, q[0], q[1], 4, rgba(DS.screenAlt)); circle(ctx, q[0], q[1], 2.5, rgba(c));
        ctx.beginPath(); ctx.arc(q[0], q[1], 6.85, 0, TAU); stroke(ctx, rgba(c, lit ? 1 : 0.85), lit ? 1.8 : 1.3);
        // a craft inside the drawn Sun (Parker Solar Probe near perihelion, ~0.05 AU against the Sun drawn ×15): its
        // label on a leader line just outside the disc, so it is not written over the Sun
        let nameY = q[1] + 15, nameX = q[0];
        const dS = Math.hypot(q[0] - sunQ[0], q[1] - sunQ[1]), rim = r * 1.25 + 12;
        if (dS < rim) {
          const ux = dS > 1 ? (q[0] - sunQ[0]) / dS : 0.7071, uy = dS > 1 ? (q[1] - sunQ[1]) / dS : 0.7071;
          // the two-line label sits beyond the line's end, on the side away from the Sun; the line grows until the
          // label (about 50 × 22 px) is clear of the Sun's caption
          let L = rim + 10;
          const clash = (x, y) => Math.abs(x - sunQ[0]) < capHW + 26 && y + 17 > capY - 7 && y - 7 < capY + 7;
          for (let k = 0; k < 40 && clash(sunQ[0] + ux * L + ux * 26, sunQ[1] + uy * L + uy * 12 - 5); k++) L += 4;
          const end = [sunQ[0] + ux * L, sunQ[1] + uy * L];
          ctx.save(); ctx.beginPath(); ctx.rect(0, 0, P.W, P.H); ctx.rect(sunQ[0] - capHW, capY - 7, 2 * capHW, 14); ctx.clip("evenodd");   // broken where it crosses the caption
          ctx.beginPath(); ctx.moveTo(q[0] + ux * 7, q[1] + uy * 7); ctx.lineTo(end[0], end[1]); stroke(ctx, rgba(c, 0.7), 0.8); ctx.restore();
          nameX = end[0] + ux * 26; nameY = end[1] + uy * 12 - 5;
        }
        text(ctx, h.name, nameX, nameY, `600 8px ${MONO}`, rgba(c, 0.95));
        text(ctx, `${h.au.toFixed(2)} AU`, nameX, nameY + 10, `8px ${MONO}`, rgba(c, 0.6));
      }
      // the Earth
      const e = P.earth, ge = ctx.createRadialGradient(e[0], e[1], 1, e[0], e[1], 8);
      ge.addColorStop(0, rgba(0x8fd0ff)); ge.addColorStop(1, rgba(0x8fd0ff, 0));
      circle(ctx, e[0], e[1], 4.5, ge); circle(ctx, e[0], e[1], 2.5, rgba(0x5b9cff));
      text(ctx, "Earth", e[0], e[1] - 11, `600 9px ${MONO}`, rgba(0x8fd0ff));
      drawCMEFronts(ctx, sunQ, r, [sunQ[0] - capHW, capY - 8, sunQ[0] + capHW, capY + 8]);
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
      coronaWant(m, ms);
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
     *  (dotted: their fitted speed carried inward, an extrapolation), and one line when nothing is hung. `sun`: the drawn
     *  Sun { q, keep, cap } (its center, the radius kept clear [px], its caption's box), which the captions keep off. */
    function drawCoronaMarks(ctx, k, sun) {
      if (!k) return;
      const { m, ms, chans, hung, pt } = k;
      const line = (pts) => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); };
      const placed = [];                                     // the captions written: [x, y, width]
      // what a caption must not cover, as drawCMEFronts keeps its labels off them: the drawn Sun out to its corona (`sun.q`,
      // `sun.keep` px), its caption, each planet's name (Earth's included) and each shown craft's [x0, y0, x1, y1]. A disc
      // seen edge-on from above has its north point on the Sun.
      const onSun = (r) => P.pt([AU + r[0], r[1], r[2]]), box = (q) => [q[0] - 48, q[1] - 20, q[0] + 48, q[1] + 8], names = [box(P.earth)];
      if (sun) names.push(sun.cap);
      const onTheSun = (x, y, w) => !!sun && Math.hypot(Math.max(x - w / 2 - sun.q[0], 0, sun.q[0] - x - w / 2), Math.max(y - 6 - sun.q[1], 0, sun.q[1] - y - 6)) <= sun.keep;
      for (const pl of S.solar.planets) if (pl.name !== "Earth") names.push(box(onSun(pl.pos)));
      for (const h of S.solar.fleet) if (shows(HELIO_MISSION[h.name])) { const q = onSun(h.pos); names.push([q[0] - 32, q[1] - 9, q[0] + 32, q[1] + 30]); }
      const blocked = (x, y, w) => placed.some(p => Math.abs(p[0] - x) < (p[2] + w) / 2 + 4 && Math.abs(p[1] - y) < 11)
        || names.some(r => x + w / 2 > r[0] && x - w / 2 < r[2] && y + 6 > r[1] && y - 6 < r[3]) || onTheSun(x, y, w);
      for (const { ch, sh, o, facing } of hung) {
        const cap = CORONA.caption(ch, sh.frame.ms, ms, { difference: sh.before || false, facing: ch.wide ? null : facing });
        if (ch.wide) {
          const rim = Array.from({ length: 121 }, (_, i) => pt(CORONA.thomsonPoint(45 * DEG, 2 * Math.PI * i / 120, o)));
          line(rim); stroke(ctx, rgba(ch.tint, 0.6), 1);
          text(ctx, cap, rim[30][0], rim[30][1] - 8, `600 9px ${MONO}`, rgba(ch.tint, 0.95));
          continue;
        }
        const ring = CORONA.ring(ch.field, o).map(pt);
        line(ring); stroke(ctx, rgba(ch.tint, 0.75), 1, facing < 0 ? [4, 3] : null);
        // the caption at the disc's north point (K-Cor's and CCOR-1's at the south, clear of their neighbors'); C2 shares C3's.
        // Discs seen edge-on put their north points together (COR1-A's and COR2-A's from above the ecliptic): a caption that
        // would cover one already written, the Sun, or a planet's or craft's name, moves a line further out.
        const at = ring[ch.capAt || 18], below = (ch.capAt || 18) > 36, font = `600 9px ${MONO}`;
        if (ch.key === "c2" && hung.some(h => h.ch.key === "c3")) continue;
        ctx.font = font;
        const w = ctx.measureText(cap).width;
        let y = at[1] + (below ? 12 : -8);
        for (let k = 0; k < 24 && blocked(at[0], y, w); k++) y += below ? 11 : -11;
        placed.push([at[0], y, w]);
        text(ctx, cap, at[0], y, font, rgba(ch.tint, 0.95));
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
          text(ctx, CME.short(c.start), nose[0] + 6, nose[1], `500 8.5px ${MONO}`, rgba(tone, 0.8), "left");
        }
      }
      if (!hung.length) {
        const ls = m.lines(chans, ms, craftKnown), say = m.busy || ls.some(l => /finding/.test(l)) ? "Coronagraphs: finding the frames…"
          : ls.every(l => /did not answer/.test(l)) ? "Coronagraphs: the image servers did not answer" : "Coronagraphs: no frame within 3 h of this time";
        text(ctx, say, 16, P.H - 106, `9px ${MONO}`, "rgba(255,255,255,0.7)", "left");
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
      cmeModel.want(epochMs(time));
      return cmeModel;
    }
    const cmeShown = (m, ms) => CME.shown(CME.fronts(m.cmes, ms, cmeMode()), !!show.cmeEarthOnly);
    /** Tells the View panel when what it lists has changed (the status, the fronts, hourly for their distances). */
    function cmeTell(m, ms, ids) {
      const key = [rung, show.cme, m ? m.status : "-", cmeMode(), show.cmeEarthOnly, Math.floor(ms / 3600e3), ids, m ? m.cmes.length + "/" + m.shocks.length : ""].join("|");
      if (key === cmeKey) return;
      cmeKey = key;
      window.dispatchEvent(new CustomEvent("hso-cme"));
    }
    const boxHit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const boxDist = (p, r) => Math.hypot(Math.max(r[0] - p[0], 0, p[0] - r[2]), Math.max(r[1] - p[1], 0, p[1] - r[3]));

    /** The fronts in flight (CMELayer.drawFronts): a shell for each, the cap of DONKI's cone carried outward. Aimed at
     *  or near Earth: a dashed near rim, a dotted far rim, a faint fill (Earth inside the cone), the bands and an arrow
     *  from the Sun. Six labels at most, aimed ones first; the rest a thin rim and a dot. `capRect`: the Sun's caption. */
    function drawCMEFronts(ctx, sunQ, sunR, capRect) {
      const m = cmeLoad();
      if (!m) { cmeTell(null, epochMs(time), ""); return; }
      const ms = epochMs(time), AUr = S.solar.au_RE, toward = P.basis.toward;
      const pt = (r) => P.pt([AUr + r[0], r[1], r[2]]);
      const line = (pts) => { for (let i = 0; i < pts.length; i++) { const q = pt(pts[i]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); } };
      const fronts = cmeShown(m, ms);
      // where a label may not go: the Sun out to its corona, its caption, each planet, Earth, each craft and its name,
      // the axes' corner and the legend line
      const keepR = sunR * 1.25 + 6, top = (P.top || 0) + 6, rects = [capRect, [0, P.H - 84, 150, P.H], [10, P.H - 114, 470, P.H - 80]];
      const box = (q) => [q[0] - 48, q[1] - 20, q[0] + 48, q[1] + 8];
      rects.push(box(P.earth));
      for (const pl of S.solar.planets) if (pl.name !== "Earth") rects.push(box(pt(pl.pos)));
      for (const h of S.solar.fleet) if (shows(HELIO_MISSION[h.name])) { const q = pt(h.pos); rects.push([q[0] - 32, q[1] - 9, q[0] + 32, q[1] + 30]); }
      const drawn = fronts.map(f => ({ f, apex: pt(f.apex), depth: dot(f.axis, toward) })), byId = new Map(drawn.map(d => [d.f.id, d]));
      const ordered = CME.labelPriority(fronts), prio = ["inCone", "glancing", "away"].flatMap(a => ordered.filter(f => f.aim === a));
      const taken = [], labels = [], labeled = new Set();
      for (const f of prio) {
        if (labeled.size >= 6) break;
        if (f.distance_AU > CME.FULL_AU) continue;
        const d = byId.get(f.id);
        const line1 = CME.shortLabel(f.cme) + (CME.sourceMismatch(f.cme) ? ` · ⚠ source ${Math.round(CME.sourceOffset(f.cme))}° off` : "");
        const line2 = f.earthInCone ? CME.earthLine(f, ms) : f.aim === "glancing" ? CME.glancingLine(f) : null;
        ctx.font = `600 9px ${MONO}`;
        let w = ctx.measureText(line1).width;
        if (line2) { ctx.font = `500 8.5px ${MONO}`; w = Math.max(w, ctx.measureText(line2).width); }
        w += 8;
        const h = line2 ? 25 : 13;
        let dx = d.apex[0] - sunQ[0], dy = d.apex[1] - sunQ[1];
        const l = Math.hypot(dx, dy);
        if (l < 1) { dx = 1; dy = 0; } else { dx /= l; dy /= l; }
        const reach = w / 2 * Math.abs(dx) + h / 2 * Math.abs(dy) + 9, side = w / 2 * Math.abs(dy) + h / 2 * Math.abs(dx) + 9;
        // beyond the nose, beside it either way, inside it
        for (const c of [[d.apex[0] + dx * reach, d.apex[1] + dy * reach], [d.apex[0] - dy * side, d.apex[1] + dx * side],
                         [d.apex[0] + dy * side, d.apex[1] - dx * side], [d.apex[0] - dx * reach, d.apex[1] - dy * reach]]) {
          const rc = [c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2];
          if (rc[0] < 6 || rc[1] < top || rc[2] > P.W - 6 || rc[3] > P.H - 80) continue;
          if (taken.some(t => boxHit(t, rc)) || rects.some(t => boxHit(t, rc)) || boxDist(sunQ, rc) <= keepR) continue;
          taken.push(rc); labeled.add(f.id); labels.push({ f, c, line1, line2 });
          break;
        }
      }
      // far shells first, so nearer ones paint over them
      for (const d of drawn.slice().sort((a, b) => a.depth - b.depth)) {
        const f = d.f, full = f.distance_AU <= CME.FULL_AU, earth = f.earthInCone && full, aimed = f.aim !== "away" && full, tone = cmeTone(f);
        // past 1.2 AU faint; unlabeled a little fainter; a shell heading away from the viewer a little fainter
        const s = CME.distanceFade(f.distance_AU) * (labeled.has(f.id) || aimed ? 1 : 0.55) * (0.8 + 0.2 * d.depth);
        if (earth) {
          const mesh = f.mesh(toward, 4, 20);
          for (const [quads, a] of [[mesh.far, 0.06], [mesh.near, 0.14]]) {
            ctx.beginPath();
            for (const q of quads) { line(q); ctx.closePath(); }
            ctx.fillStyle = rgba(tone, a * s); ctx.fill();
          }
        }
        const out = f.outline(toward);
        const nearPath = () => { ctx.beginPath(); for (const r of out.near) line(r); if (out.limb.length) line(out.limb); };
        if (!(labeled.has(f.id) || aimed)) {                // neither labeled nor aimed: one thin rim and a dot at the nose
          nearPath(); stroke(ctx, rgba(tone, 0.5 * s), 0.8);
          circle(ctx, d.apex[0], d.apex[1], 1.5, rgba(tone, 0.7 * s));
          continue;
        }
        ctx.beginPath(); for (const r of out.far) line(r);
        stroke(ctx, rgba(tone, (aimed ? 0.4 : 0.25) * s), 1, [1.5, 3]);
        nearPath(); stroke(ctx, rgba(tone, (earth ? 1 : aimed ? 0.85 : 0.6) * s), earth ? 2.4 : aimed ? 1.6 : 1.1, earth ? [10, 3] : [6, 3], "round");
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
          if (aimed) { ctx.beginPath(); ctx.moveTo(sunQ[0] + vx * keepR, sunQ[1] + vy * keepR); ctx.lineTo(ax - vx * 6, ay - vy * 6); stroke(ctx, rgba(tone, 0.55 * s), 1); }
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - vx * 9 - vy * 4.5, ay - vy * 9 + vx * 4.5); ctx.lineTo(ax - vx * 9 + vy * 4.5, ay - vy * 9 - vx * 4.5); ctx.closePath();
          ctx.fillStyle = rgba(tone, 0.95 * s); ctx.fill();
        } else {
          ctx.beginPath(); ctx.arc(ax, ay, 5, 0, TAU); stroke(ctx, rgba(tone, 0.9 * s), 1.2);
          if (d.depth > 0) circle(ctx, ax, ay, 1.5, rgba(tone, 0.9 * s));
          else { ctx.beginPath(); ctx.moveTo(ax - 3.5, ay - 3.5); ctx.lineTo(ax + 3.5, ay + 3.5); ctx.moveTo(ax - 3.5, ay + 3.5); ctx.lineTo(ax + 3.5, ay - 3.5); stroke(ctx, rgba(tone, 0.9 * s), 1); }
        }
      }
      for (const { f, c, line1, line2 } of labels) {
        const tone = cmeTone(f);
        if (!line2) { text(ctx, line1, c[0], c[1], `600 9px ${MONO}`, rgba(tone, 0.95)); continue; }
        text(ctx, line1, c[0], c[1] - 6, `600 9px ${MONO}`, rgba(tone, 0.95));
        text(ctx, line2, c[0], c[1] + 6.5, `500 8.5px ${MONO}`, rgba(tone, 0.85));
      }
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
          const q = pt(r), tone = cmeTone(f), rad = 11 + 4 * k;
          ctx.beginPath(); ctx.arc(q[0], q[1], rad, 0, TAU); stroke(ctx, rgba(tone, dt >= 0 ? 0.9 : 0.5), 1.2, [3, 3]);
          text(ctx, `WSA–Enlil: CME ${CME.short(f.cme.start)} predicted here ${CME.short(e.arrival)} UT${e.glancing ? " (glancing)" : ""}`,
               q[0] + rad + 5, q[1] - 12 - 11 * k, `500 8.5px ${MONO}`, rgba(tone, dt >= 0 ? 0.9 : 0.6), "left");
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
      text(ctx, msg, 16, P.H - 90, `9px ${MONO}`, "rgba(255,255,255,0.7)", "left");   // above the axes and their "GSE"
      cmeTell(m, ms, fronts.map(f => f.id).join(","));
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
      const marks = CME.arrivals(m.shocks, m.cmes, ms), stacked = new Map(), firstObs = marks.find(x => x.kind === "observed");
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
          head = `${future ? "Shock recorded at L1" : "Shock observed at L1"} · ${CME.stamp(mk.time)} UT (${cmeRel(dt)})`;
          sub = `DONKI IPS · ${mk.source} · ring at ${where} · time and place only, no orientation`;
        } else {
          head = `WSA–Enlil prediction · shock at Earth ${CME.stamp(mk.time)} UT (${cmeRel(dt)})`;
          sub = mk.source.replace("WSA–Enlil prediction ", "") + " · model" + (mk.glancing ? " · glancing blow" : "");
          if (firstObs) { const d = firstObs.time - mk.time; sub += ` · observed at L1 ${d >= 0 ? `${cmeHM(d)} later` : `${cmeHM(-d)} earlier`}`; }
        }
        const k = stacked.get(where) || 0;
        stacked.set(where, k + 1);
        // stacked above the mark; at Earth a little higher, clear of the names of the craft about it, on a dark backing
        const x = clamp(c[0], 200, P.W - 200), y = Math.max(c[1] - (observed ? 48 : 95) - k * 30, (P.top || 0) + 40 + k * 30);
        ctx.font = `600 9.5px ${MONO}`;
        let w = ctx.measureText(head).width;
        ctx.font = `8.5px ${MONO}`;
        w = Math.max(w, ctx.measureText(sub).width) + 12;
        ctx.beginPath(); ctx.roundRect(x - w / 2, y - 14, w, 28, 5); ctx.fillStyle = "rgba(8,8,12,0.72)"; ctx.fill();
        text(ctx, head, x, y - 6, `600 9.5px ${MONO}`, rgba(color, 0.95));
        text(ctx, sub, x, y + 6.5, `8.5px ${MONO}`, "rgba(255,255,255,0.65)");
      }
      if (!marks.length && m.status === "unreachable") text(ctx, "Shocks: DONKI unreachable", 16, P.H - 90, `9px ${MONO}`, "rgba(255,255,255,0.5)", "left");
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
    const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10), utcMin = (ms) => `${utcDay(ms)} at ${new Date(ms).toISOString().slice(11, 16)} UT`;
    function drawInterstellar(ctx) {
      const ms = epochMs(time);
      farMarks = [];
      if (!HS || !isFinite(ms)) return;
      farLoad();
      const sc0 = farScene(ms), sc = Object.assign({}, sc0, { craft: sc0.craft.filter(k => shows(OUTER_MISSION[k.key])) });
      for (const k of sc0.craft) saw(OUTER_MISSION[k.key]);
      const sun = [AU, 0, 0], sunQ = P.pt(sun), ptPerAU = P.scale * AU;
      const open = 1 - Math.abs(P.basis.toward[2]);        // how far the view is from straight down on the ecliptic
      const facing = (w) => (w[0] - AU) * P.basis.toward[0] + w[1] * P.basis.toward[1] + w[2] * P.basis.toward[2] > 0;
      const line = (pts, close) => {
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
      const taken = [], bounds = [6, (P.top || 0) + 4, P.W - 6, P.H - 62];
      if (farCard && !farCard.hidden) { const r = farCard.getBoundingClientRect(), b = cv.getBoundingClientRect(); taken.push([r.left - b.left, r.top - b.top, r.right - b.left, r.bottom - b.top]); }
      const place = (rows, q, gap = 7, prefer = "RLBA") => {
        let w = 0, h = 0;
        for (const r of rows) { ctx.font = r.font; r.w = ctx.measureText(r.s).width; r.h = (r.size || 10) + 2; w = Math.max(w, r.w); h += r.h; }
        for (const side of prefer) {
          const x = side === "R" ? q[0] + gap : side === "L" ? q[0] - gap - w : q[0] - w / 2;
          const y = side === "B" ? q[1] + gap : side === "A" ? q[1] - gap - h : q[1] - h / 2;
          if (x < bounds[0] || y < bounds[1] || x + w > bounds[2] || y + h > bounds[3]) continue;
          if (taken.some(t => x - 2 < t[2] && x + w + 2 > t[0] && y - 1 < t[3] && y + h + 1 > t[1])) continue;
          taken.push([x, y, x + w, y + h]);
          let yy = y;
          for (const r of rows) { text(ctx, r.s, side === "L" ? x + w : side === "R" ? x : x + w / 2, yy + r.h / 2, r.font, r.color, side === "L" ? "right" : side === "R" ? "left" : "center"); yy += r.h; }
          return true;
        }
        return false;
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
        ctx.beginPath(); ctx.arc(sunQ[0], sunQ[1], r, 0, TAU); stroke(ctx, rgba(FAR.shock, 0.5), 0.9, [3, 3]);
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
          farMarks.push({ q, title: `${b.name} · ${b.sun.toFixed(2)} AU from the Sun` });
        }
      }
      if (show.lightDay) {
        // one light-day from Earth: a sphere, so its outline is a circle from any side; two great circles (the ecliptic's
        // plane, and the plane through the wind's longitude and the pole) make it read as a sphere once tilted
        const R = HS.LIGHT_DAY_AU, c = P.pt(sc.earth), rr = R * ptPerAU;
        ctx.beginPath(); ctx.arc(c[0], c[1], rr, 0, TAU); stroke(ctx, rgba(FAR.lightDay, 0.9), 1.2, [7, 5]);
        if (open > 0.05) {
          const a = 0.35 * Math.min(1, (open - 0.05) / 0.25);
          for (const [u, v] of [[X, Y], [X, Z]]) { line(ring(sc.earth, R, u, v)); stroke(ctx, rgba(FAR.lightDay, a), 0.7, [2, 4]); }
        }
        place([{ s: `One light-day from Earth · ${R.toFixed(1)} AU`, font: mono(10, 500), color: rgba(FAR.lightDay), size: 10 }], [c[0], c[1] - rr], 5, "BA");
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
      farMarks.push({ q: sunQ, title: "The Sun" });
      // the craft: the silent ones first, so the ones that still answer draw over them
      const order = sc.craft.slice().sort((a, b) => (b.silent ? 1 : 0) - (a.silent ? 1 : 0));
      for (const k of order) {
        line(k.flown); stroke(ctx, rgba(k.color, k.silent ? 0.55 : 0.95), k.silent ? 0.9 : 1.4);
        line(k.ahead); stroke(ctx, rgba(k.color, 0.45), 0.8, [1.5, 3.5]);
        const q = P.pt(k.w);
        if (open > 0.05) {                                  // a stalk to the ecliptic plane: how far above or below it the craft is
          const foot = P.pt([k.w[0], k.w[1], 0]);
          ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(foot[0], foot[1]); stroke(ctx, rgba(k.color, 0.35), 0.7, [2, 2]);
          circle(ctx, foot[0], foot[1], 1.2, rgba(k.color, 0.5));
        }
        for (const ev of k.events) { const m = P.pt(ev.w); ctx.fillStyle = "rgba(255,255,255,0.92)"; ctx.fillRect(m[0] - 2.5, m[1] - 2.5, 5, 5); }
        if (!k.silent) {
          const g = ctx.createRadialGradient(q[0], q[1], 1, q[0], q[1], 8);
          g.addColorStop(0, rgba(k.color, 0.7)); g.addColorStop(1, rgba(k.color, 0));
          circle(ctx, q[0], q[1], 8, g);
        }
        circle(ctx, q[0], q[1], k.silent ? 2 : 3, rgba(k.color));
        farMarks.push({ q, title: `${k.name} · ${k.sun.toFixed(2)} AU from the Sun · ecliptic longitude ${k.lon.toFixed(1)}°, latitude ${k.lat >= 0 ? "+" : "−"}${Math.abs(k.lat).toFixed(1)}° · ${k.upwind.toFixed(0)}° from the upwind direction` });
      }
      // names after every marker is down, the ones that still answer first
      for (const k of order.slice().reverse()) {
        place([{ s: k.name, font: mono(10.5, 600), color: rgba(k.color), size: 10.5 },
               { s: k.silent ? `${k.sun.toFixed(1)} AU from the Sun · silent` : `${k.earth.toFixed(1)} AU from Earth · ${lightTime(k.light)}`, font: mono(9), color: rgba(k.color, 0.85), size: 9 }], P.pt(k.w), 9);
      }
      if (show.bodies) {
        for (const b of sc.bodies) if (b.w) place([{ s: b.name, font: mono(9), color: rgba(b.kind === "interstellar" ? FAR.iso : FAR.body), size: 9 }], P.pt(b.w), 5);
        if (ptPerAU * HS.KUIPER.outer >= 60) place([{ s: "Kuiper belt", font: mono(9), color: rgba(FAR.kuiper), size: 9 }], P.pt([AU, -45 * AU, 0]), 2, "BA");
      }
      if (show.hpModel) {
        // each named on its own outline: the flank point that projects highest, and the top of the shock's circle
        let top = null;
        for (let m = 0; m < 24; m++) { const p = HS.heliopausePoint(Math.PI / 2, TAU * m / 24), q = p && P.pt(farWorld(p)); if (q && (!top || q[1] < top[1])) top = q; }
        if (top) place([{ s: "Heliopause (model)", font: mono(9), color: rgba(FAR.model), size: 9 }], top, 4, "ARLB");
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
      const im = new Image();
      im.onload = () => {
        const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
        const g = c.getContext("2d"); g.drawImage(im, 0, 0);
        jupTex[key] = { w: im.width, h: im.height, d: g.getImageData(0, 0, im.width, im.height).data };
        jupGlobeKey = ""; request();
      };
      im.src = src;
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
      jupLoad();
      JV.loadWind(epochMs(S.epoch), request);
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
      const taken = [], inset = 28, over = (x) => taken.some(t => x[0] < t[2] && x[2] > t[0] && x[1] < t[3] && x[3] > t[1]);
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
        text(ctx, str, m.q[0] + sp[0], m.q[1] + sp[1], font, rgba(m.color, m.behind ? 0.7 : 1), sp[2] ? "left" : "right");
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
      // on a phone, where the open card would lie over Mars itself, it starts folded to its title
      if (window.matchMedia("(max-width: 760px), (max-height: 520px)").matches) {
        const b = marsBox.querySelector(".jb-min");
        b.closest(".hso-mars").classList.add("min"); b.textContent = "+"; b.title = "Show";
      }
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
      marsLoad(ms);
      // MAVEN's positions for the page's hours and half an orbit beyond them, through the page's queue (hso-live.js)
      if (o.mavenTrack) { const at = epochMs(S.epoch); MV.loadMaven(o.mavenTrack, at - 4.5 * 3600e3, at + 4.5 * 3600e3, () => { marsCache = null; request(); }); }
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
      const taken = [], inset = 28, over = (x) => taken.some(t => x[0] < t[2] && x[2] > t[0] && x[1] < t[3] && x[3] > t[1]);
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
      for (const m of marks) {
        const q = m.q, str = m.behind ? `${m.name} (behind Mars)` : m.name, font = m.behind ? mono(9, 600) : mono(10, 700);
        ctx.font = font;
        const wd = ctx.measureText(str).width + 4, ht = 13;
        // right of the ring, then below or above it, then the same on the left
        const spots = [[12, 0, 1], [11, 11, 1], [11, -11, 1], [-12, 0, 0], [-11, 11, 0], [-11, -11, 0]];
        const boxAt = (sp) => [sp[2] ? q[0] + sp[0] : q[0] + sp[0] - wd, q[1] + sp[1] - ht / 2, sp[2] ? q[0] + sp[0] + wd : q[0] + sp[0], q[1] + sp[1] + ht / 2];
        const sp = spots.find(x => !over(boxAt(x))) || spots[1];
        text(ctx, str, q[0] + sp[0], q[1] + sp[1], font, rgba(m.color, m.behind ? 0.7 : 1), sp[2] ? "left" : "right");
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
        `The dotted line on the globe is the magnetic equator, 11.3° north. In orbit, MESSENGER's line is its measured path over one orbit. BepiColombo's line is its orbit at the moment. During a flyby, or while BepiColombo is being captured, a line is the path over two days.</p>` +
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
      if (!shows("bepi")) Object.assign(out, { bepi: null, bepiOrbit: [], bepiNote: sc.bepi ? "BepiColombo is off in View ▸ Missions." : sc.bepiNote });
      return out;
    };
    function drawMercury(ctx, dpr) {
      mercuryHits = [];
      const ms = epochMs(time);
      if (!HG || !isFinite(ms)) return;
      mercuryLoad();
      // MESSENGER's PDS positions in orbit for the page's hours and most of an orbit beyond them, through the page's queue
      if (o.messengerTrack) { const at = epochMs(S.epoch); HG.loadMessenger(o.messengerTrack, at - 8 * 3600e3, at + 8 * 3600e3, () => { mercuryCache = null; request(); }); }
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
      const taken = [], inset = 28, over = (x) => taken.some(t => x[0] < t[2] && x[2] > t[0] && x[1] < t[3] && x[3] > t[1]);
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
      if (sc.bepi) craft.push({ c: sc.bepi, name: "BepiColombo", color: HGC.bepi,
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
        text(ctx, str, q[0] + sp[0], q[1] + sp[1], font, rgba(k.color, behind ? 0.7 : 1), sp[2] ? "left" : "right");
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
      if (sc.bepi) m += line("BepiColombo", sc.bepi, sc.bepi.predicted ? "JPL Horizons, from the page's table. After 2026-11-17 it is ESA's predicted trajectory" : "JPL Horizons, from the page's table");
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
    window.addEventListener("hso-wind", () => {
      if (G && !(G.w.n > 0 && G.w.v > 0) && !calm()) settle = performance.now();
      winds = Winds(o.omni); G = null; cardsAgain(); request();
    });
    /** The two cards of the pointer, where one is open, on the new data. */
    function cardsAgain() {
      if (!P) return;
      if (!card.hidden && !card.classList.contains("st")) showCard(over && nearestOrbit(...over));
      if (craftCard && !craftCard.hidden && carded) showCraftCard(...carded);
    }
    const leoCv = document.createElement("canvas");
    let leoCache = null, stationMarks = [], dragging = false, legendLinks = [];   // legendLinks: the LEO legend's links, {x, y, w, h, url}
    // While zoom steps are arriving (a wheel, a pinch, the eased reset) the globe is drawn as it is while dragged: at
    // screen-point resolution, from the 4K map. The full-resolution picture, and the tiles, come 180 ms after the last
    // step. (Each step used to redraw up to 2 MP with the tile lookup: zooming stuttered, user report 2026-12-18.)
    let zooming = 0;
    const zoomQuick = (ms = 180) => {
      if (rung !== "leo") return;
      clearTimeout(zooming);
      zooming = setTimeout(() => { zooming = 0; request(); }, ms);
    };
    const UC_HOME = "https://data.phys.ucalgary.ca/", UC_LIVE = "https://aurorax.space/realtimeViewer";
    // The LEO globe's finer map (4096 × 2048: NASA Blue Marble: Next Generation, August 2004, its tones moved to the small
    // map's). Asked for the first time the LEO globe is drawn, and not on a small or low-memory device: decoded it is 33 MB.
    let texFine = null, texFineAsked = false;
    function askFineMap() {
      if (texFineAsked) return;
      texFineAsked = true;
      if (Math.max(screen.width, screen.height) < 900 || (navigator.deviceMemory || 8) < 4) return;
      const im = new Image();
      im.onload = () => {
        try {
          const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
          const g = c.getContext("2d"); g.drawImage(im, 0, 0);
          texFine = { w: im.width, h: im.height, d: g.getImageData(0, 0, im.width, im.height).data };
          c.width = c.height = 0;
          leoCache = null; request();
        } catch (e) { console.warn("[leo] finer Earth map not used:", e); }
      };
      im.src = "assets/img/earth-equirect-4k.jpg";
    }
    // Deep zoom: the same map at its full 1-arcminute grid (21600 × 10800, about 1.9 km a pixel), toned like the 4K map,
    // as 512 tiles of 675 px (11.25°) in assets/img/earth-tiles/RR-CC.jpg. Once the 4K map is magnified, the tiles under
    // the view are fetched (at most 6 at a time) and the globe is drawn from them; a pixel whose tiles have not come
    // yet takes the 4K map. At most 48 tiles are kept (about 87 MB decoded), the least recently used going first. At the
    // LEO view's 8× the window covers about 20 tiles.
    const DT = 675, DCOLS = 32, DROWS = 16, DW = DT * DCOLS, DH = DT * DROWS, DKEEP = 48, DMAX = 36;
    const detail = new Array(DCOLS * DROWS).fill(null), detailUsed = new Int32Array(DCOLS * DROWS);
    let detailAsked = new Set(), detailInFlight = 0, detailGen = 0, detailTick = 0;
    const detailQueue = [];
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
          } catch (e) { console.warn("[leo] map tile not used:", e); }
          pumpDetail();
        };
        im.onerror = () => { detailInFlight--; pumpDetail(); };
        im.src = `assets/img/earth-tiles/${String(Math.floor(k / DCOLS)).padStart(2, "0")}-${String(k % DCOLS).padStart(2, "0")}.jpg`;
      }
    }
    /** The tiles under the window, from a 25 × 25 grid of its points on the disc (none when more than DMAX: the view is
     *  wide enough for the 4K map). Asks for the missing ones; returns whether the tile map is to be used. */
    function wantDetail(x0, y0, w, h, e, r, b, axis, prime, east) {
      if (Math.max(screen.width, screen.height) < 900 || (navigator.deviceMemory || 8) < 4) return false;   // as the 4K map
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
        if (lit > 0.05) { const air = 0.35 * (1 - wz) * (1 - wz) * lit; cr += air * 0.35; cg += air * 0.55; cb += air; }
        const o2 = 4 * (y * cw + x);
        d[o2] = cr * 255; d[o2 + 1] = cg * 255; d[o2 + 2] = cb * 255;
        d[o2 + 3] = 255 * clamp((1 - Math.sqrt(rr)) * rp + 0.5, 0, 1);
      }
      gc.putImageData(img, 0, 0);
    }
    // the station card's: the footpoints each camera sees (drawFeet), and the card's last contents
    let feetNotes = new Map(), stationKey = "";
    function drawLEO(ctx, dpr) {
      const e = P.earth, r = P.scale, lift = 1 + 110 / 6371.2, ms = o.epochMs ? o.epochMs(time) : 0;
      leoDay = stationsOn(ms);
      const glow = ctx.createRadialGradient(e[0], e[1], r * 0.98, e[0], e[1], r * 1.12);
      glow.addColorStop(0, "rgba(111,192,255,0.30)"); glow.addColorStop(1, "rgba(111,192,255,0)");
      circle(ctx, e[0], e[1], r * 1.12, glow);
      if (tex) {
        askFineMap();
        // only the part of the disc on the canvas, at up to 2 MP (0.35 MP while the globe is being dragged or zoomed)
        const x0 = Math.max(0, Math.floor(e[0] - r - 1)), y0 = Math.max(0, Math.floor(e[1] - r - 1));
        const w = Math.min(P.W, Math.ceil(e[0] + r + 1)) - x0, h = Math.min(P.H, Math.ceil(e[1] + r + 1)) - y0;
        if (w > 0 && h > 0) {
          const quick = dragging || !!zooming;
          const T = texFine || tex, cap = quick ? 0.35e6 : 2e6;   // (0.6 MP in motion drew at 30 frames a second, 2026-12-18)
          const res = Math.min(quick ? 1 : Math.min(dpr, 2), Math.sqrt(cap / (w * h)));
          // the tile map once a 4K map pixel would cover more than about 1.3 screen pixels, and not while dragging
          const F0 = earthFrame();
          const useD = !quick && r * res > 1.3 * 4096 / TAU && wantDetail(x0, y0, w, h, e, r, P.basis, F0.axis, F0.prime, F0.east);
          const key = [x0, y0, w, h, r.toFixed(2), res.toFixed(3), T.w, quick ? 0 : 1, useD ? detailGen : -1, e[0].toFixed(2), e[1].toFixed(2), P.basis.toward.map(v => v.toFixed(5)).join(), P.basis.right.map(v => v.toFixed(5)).join()].join("|");
          if (!leoCache || leoCache.key !== key) {
            const F = earthFrame();
            globeWindow(leoCv, x0, y0, w, h, res, e, r, P.basis, F.axis, F.prime, F.east, T, 0.16, !quick, useD ? detail : null);
            leoCache = { key };
          }
          ctx.drawImage(leoCv, x0, y0, w, h);
        }
      } else circle(ctx, e[0], e[1], r, "#1d3b66");
      // live: the all-sky mosaic over the map, under the oval and the marks (Helios lays it in the globe's own pass)
      const mosaicOn = drawMosaic(ctx, dpr);
      ctx.beginPath(); ctx.arc(e[0], e[1], r, 0, TAU); stroke(ctx, rgba(0x9fd0ff, 0.45), 0.8);
      // the auroral oval at the minute's AL, or Kp, both hemispheres, in the dipole's own frame (off when the Aurora card
      // says Off or Observed)
      const SM = frameAt("sm", time), ov = ovalNow();
      if (show.oval !== false) for (const sg of [1, -1]) {
        const edge = (m) => Array.from({ length: 97 }, (_, i) => {
          const t = i / 4, c = starkovColat(m, t, ov.kp, ov.al) * DEG, ph = (t - 12) * 15 * DEG;
          return mul(SM, [Math.sin(c) * Math.cos(ph), Math.sin(c) * Math.sin(ph), sg * Math.cos(c)]).map(v => v * lift);
        });
        const pole = edge(0), eq = edge(1);                // its two edges alone, so the sky pictures keep their color
        for (const ed of [pole, eq]) {
          ctx.beginPath();
          let pen = false;
          for (const v of ed) { if (P.depth(v) < 0.02) { pen = false; continue; } const q = P.pt(v); if (pen) ctx.lineTo(...q); else { ctx.moveTo(...q); pen = true; } }
          stroke(ctx, "rgba(150,245,190,0.55)", 0.9);
        }
      }
      // what is missing, one line over the other (above the folded Aurora card on a narrow screen)
      const no = S.lacks ? S.lacks() : {}, w = S.waits || {}, cameras = no.cameras;
      let lineAt = P.H - (P.W < 800 ? 132 : 90);
      const say = (s, again = false) => { lineAt = sceneNote(ctx, s, lineAt, undefined, again) - 18; };
      // (a moment without an index: a storm would have the oval of a quiet day, so the view says so, as it does of an assumed wind; of the present the Now panel says it)
      if (show.oval !== false && o.epochMs && S.kpSrcNow === undefined && ov.al == null && ov.kpFrom === "assumed")
        say(`${w.kp || w.mec ? "The Kp and AL of this time have not come yet." : no.kp ? "No Kp or AL: OMNI did not send them." : "No Kp or AL for this time."} The oval is drawn for an assumed Kp of 2.`, !!no.kp);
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
      // with the mosaic, on the surface where the mosaic is laid (Helios, 2026-12-12); else at 110 km
      const markLift = mosaicOn ? 1 : lift, listed = leoDay.listed;
      const hovered = hover && hover.station;
      for (const s of leoDay.list) {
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
      const across = P.scale * 13.4 * DEG, named = !imagesShown || across >= 150, small = imagesShown ? clamp(across * 0.03, 2.2, 4.2) : 4.2;
      for (const m of stationMarks) {
        const rr = m.s.code === hovered ? 6 : small;
        ctx.beginPath(); ctx.arc(m.q[0], m.q[1], rr, 0, TAU);
        if (m.imaging) { ctx.fillStyle = rgba(m.color); ctx.fill(); stroke(ctx, "rgba(255,255,255,0.85)", 0.8); }
        else { ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fill(); stroke(ctx, rgba(m.color, m.dark ? 0.9 : 0.45), 1.2); }
        taken.push([m.q[0] - small - 0.8, m.q[1] - small - 0.8, 2 * small + 1.6, 2 * small + 1.6]);
      }
      // codes, greedily: the hovered site, then imaging and THEMIS sites claim their places first; a label that would
      // overlap a marker or an earlier label tries the other side, then above and below, and is otherwise left out — the
      // hover card names every site anyway
      ctx.font = `600 8.5px ${MONO}`;
      const rank = (m) => (m.s.code === hovered ? 0 : 4) + (m.imaging ? 0 : 2) + (m.nets[0] === "themis" ? 0 : 1);
      const order = stationMarks.slice().sort((a, b) => rank(a) - rank(b) || (a.s.code < b.s.code ? -1 : a.s.code > b.s.code ? 1 : 0));
      for (const m of order) {
        if (!named && m.s.code !== hovered) continue;
        const code = m.s.code.toUpperCase() + (m.tag === "cloudy" || m.tag === "saturated" || m.tag === "bright sky" ? " " + m.tag : ""), w = ctx.measureText(code).width, h = 9, p = m.q;
        for (const rc of [[p[0] + 7, p[1] - h / 2], [p[0] - 7 - w, p[1] - h / 2], [p[0] - w / 2, p[1] - 7 - h], [p[0] - w / 2, p[1] + 7]]) {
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
      stationCard();
      // the way to the Sun, at the limb
      const sq = P.pt([1, 0, 0]), dx = sq[0] - e[0], dy = sq[1] - e[1], ln = Math.hypot(dx, dy);
      if (ln > r * 0.6) {
        const ux = dx / ln, uy = dy / ln, tip = r * 1.16, shaft = Math.min(r * 0.11, 14), b2 = [e[0] + ux * tip, e[1] + uy * tip];
        ctx.beginPath(); ctx.moveTo(e[0] + ux * (tip - shaft), e[1] + uy * (tip - shaft)); ctx.lineTo(...b2);
        ctx.moveTo(...b2); ctx.lineTo(b2[0] - ux * 5 - uy * 3, b2[1] - uy * 5 + ux * 3);
        ctx.moveTo(...b2); ctx.lineTo(b2[0] - ux * 5 + uy * 3, b2[1] - uy * 5 - ux * 3);
        stroke(ctx, rgba(DS.gold, 0.7), 1.1);
        text(ctx, "Sun", b2[0] + ux * 14, b2[1] + uy * 14, `600 9px ${MONO}`, rgba(DS.gold, 0.85));
      }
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
          : o.feet ? `${kpText(ov.kp, ov.kpFrom)}: oval Starkov · ${feetBy}` : `${kpText(ov.kp, ov.kpFrom)} oval (Starkov 1994) · drag to turn`;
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
    }

    // ── the spacecraft footpoints (live), as Helios's FieldLineGlobeLayer draws them: each craft inside Shue's (1998)
    //    magnetopause traced through IGRF-14 + T89 at the moment's Kp to 110 km (js/fieldlines.js); a filled dot where its
    //    line is closed, a ring where open; the ±1 h track on a 5-minute grid, the hour behind faint; the camera that sees
    //    each foot highest circled in the craft's color, and a dashed ring round every camera that sees one ──
    const FEET_LIFT = 1 + 110 / 6371.2, FOV_DEG = 4.5079, TRACK_STEP = 300, TRACK_HALF = 3600;
    const FAMILY = { cluster: ["C", CAT.cluster], rbsp: ["RBSP-", CAT.rbsp], geotail: ["", CAT.geotail], goes: ["G", CAT.goes], arase: ["", CAT.arase] };
    const FAMILY_ORDER = ["MMS", "TH", "G", "", "C", "RBSP-"];
    // What is kept is the traced lines alone, each under all it was traced for: the field, the craft, its minute and where it
    // was then. A line does not depend on the solar wind, so none is dropped when the wind changes, and none is wrong when an
    // answer of the worker's comes late: one for the Kp before lands under that Kp's key. Whether a craft is inside the
    // magnetopause is asked at every draw, of the one drawn then. (Until 2026-12-25 that was kept with the lines, and the
    // tracks and the reference lines had no Kp in their keys: at the present they stayed those of the Kp and the wind that
    // the page had opened with.)
    let feetNow = null, feetWorker = null, feetJob = 0;
    const trackCache = new Map();                          // `${field}|${craft}|${grid t}|${place}` → line, or "pending"
    const gridSeeds = new Map();                           // grid t → its craft, until the missions shown change
    function mpTails(B) {
      if (B.tails) return B.tails;
      const tails = [];
      for (let k = 0; k < 72; k++) {
        const phi = k / 72 * TAU, n = 240, r1 = Lin.radius(Math.PI / 2, phi, B.lin), th0 = Math.PI / 2 * (n - 1) / n, r0 = Lin.radius(th0, phi, B.lin);
        const dx = 0 - r0 * Math.cos(th0);
        tails.push({ rhoT: r1, alpha: Math.abs(dx) > 1e-9 ? -(r1 - r0 * Math.sin(th0)) / dx : 0 });
      }
      return (B.tails = tails);
    }
    function newSeeds() { gridSeeds.clear(); if (feetNow) feetNow.seeds = null; }
    let framesOf = null, framesNo = 0;
    /** The field that lines are traced through, for the keys: the model, T89's interval of Kp, and the frames (MEC's can take the place of the computed ones). */
    function fieldKey() {
      if (S.frames !== framesOf) { framesOf = S.frames; framesNo++; trackCache.clear(); refCache.clear(); }
      return `${fieldModel}${fieldModel === "t89" ? window.FieldLines.kpLevel(kpField()) : ""}#${framesNo}`;
    }
    /** The craft the overlay maps at t: MMS (its four feet coincide at this scale: one trace, captioned 1234),
     *  THEMIS, and the fleet's magnetospheric missions, each with its family, tag and color. */
    function feetSeeds(t, all) {
      const mms = (all && hasMMS) || shows("mms") ? orbitAt(t) : null, out = mms ? [{ id: "mms", m: "mms", label: "MMS1–4", fam: "MMS", tag: "1234", color: PROBE[1], p: mms }] : [];
      if (all || shows("themis")) for (const x of S.themis) out.push({ id: `th${x.id}`, m: "themis", label: `THEMIS-${x.id}`, fam: "TH", tag: x.id, color: THEMIS[x.id] ?? 0x888888, p: posAt(x, t) });
      for (const f of S.fleet) {
        const fm = FAMILY[f.cat];
        if (!fm || !(all || showsFleet(f))) continue;
        const tag = f.cat === "cluster" ? f.id.slice(-1) : f.cat === "rbsp" ? f.id.slice(-1) : f.cat === "goes" ? f.id.replace(/\D/g, "") : f.id;
        out.push({ id: f.id, m: fleetMission(f), label: f.id, fam: fm[0], tag, color: fm[1], p: posAt(f, t) });
      }
      return out;
    }
    /** Helios's magnetopauseMargin_RE > 0: inside Shue (1998) at the drawn solar wind, in its aberrated frame. (Track samples
     *  too: the boundary is that of the minute on screen, not of each sample's own.) */
    const insideShue = (p, B) => { const m = deaberrate(p, B.ab), r = len3(m); if (r < 1e-6) return true; return shueR(Math.acos(clamp(m[0] / r, -1, 1)), B.mpR0, B.mpAlpha) - r > 0; };
    const inside = (p) => insideShue(p, geometry(time).B);
    const seedsAt = (t) => feetSeeds(t).filter(c => c.p && len3(c.p) > 1.05);
    /** The craft inside the magnetopause drawn now (G), with their lines at the minute on screen, traced here (~1 ms a line)
     *  when first asked for. */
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
    /** The ±1 h tracks about t: a craft's id → its lines at the grid's minutes from the k-th on, null where it is outside the
     *  magnetopause drawn now (G) or its line has not come. Those not traced yet go to the worker in one batch; the layer
     *  redraws when they land. */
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
      for (const c of now.craft.slice().sort((a, b) => (a.fam === "MMS") - (b.fam === "MMS"))) {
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
          if (fam === "MMS") { for (const d of seen[0].c.tag) parts.push([d, rgba(PROBE[d])]); continue; }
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
    let skyLine = "all", playing = false, skyModel = null, skyGL, skyNow = null;
    // the line drawn: the one chosen, or white light on a day the chosen line has no camera (LeoSky.update's `line`)
    let skyDrawn = skyLine;
    const skyNetFor = (s) => (skyDrawn === "all" ? ((skyNow && skyNow.cams.find(c => c.site === s.code)) || { net: ["trexRGB", "smile", "themis"].find(n => s.nets.includes(n)) || "themis" }).net : skyDrawn === "red" ? "rego" : skyDrawn === "color" ? (s.nets.includes("trexRGB") ? "trexRGB" : "smile") : "themis");
    function drawMosaic(ctx, dpr) {
      skyNow = null; skyShown = null;
      if (!o.sky || skyLine === "off" || !window.LeoSky || !window.SkyMosaic || !window.LeoSkyData || !window.LeoSkyGL || !o.epochMs) return false;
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
      if (m && m.cams.length) {
        const B = SkyMosaic.basis(leoCam.lat, leoCam.lon);      // the view's axes, Earth-fixed (leoBasis without the frame)
        const c = skyGL.draw({ W: Math.round(P.W * dpr), H: Math.round(P.H * dpr), cx: P.earth[0] * dpr, cy: P.earth[1] * dpr, r: P.scale * dpr,
                               right: B.e, down: B.n.map(v => -v), toward: B.s, blend: show.skyBlend !== false, skipCloudy: show.skySkipCloudy === true,
                               correct: show.skyCorrect === true, light: show.skyLight !== false,
                               tables: skyNow.tables, cams: m.cams });
        if (c) {                                             // null while the GPU context is lost (redrawn when restored)
          ctx.drawImage(c, 0, 0, P.W, P.H);
          for (const cam of m.cams) skyShown.set(cam.site, cam.network);
        }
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
      if (x.al != null) return `Starkov 1994 · AL ${nT(x.al)} (OMNI, mean over the hour${o.epochMs ? ` around ${hhmmOf(o.epochMs(time))} UT` : ""})` + (x.used != null ? ` · ${x.used} nT used, the model's limit` : "");
      const from = x.kpFrom === "NOAA" ? S.kpSrcNow || "NOAA SWPC" : KP_FROM[x.kpFrom];
      return `Starkov 1994 · ${kpText(x.kp, x.kpFrom)}${from && !kpGuessed(x.kpFrom) ? ` (${from})` : ""}`;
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
    function auroraTell(nets, status, hint, cap) {
      const sky = skyLine !== "off" && cap ? { sky: cap.sky || null, scale: cap.scale || null, condition: cap.condition || null, ramp: cap.ramp || null, nets: cap.nets || [] } : null;
      const ov = ovalNow();
      const info = {
        nets: NETS_ALL.filter(k => nets.includes(k)).map(k => ({ k, name: NET_NAME[k], color: rgba(NET[k]) })), marks: markWords(),
        status, hint, oval: ovalCaption(ov), sky, line: skyDrawn,
        stations: !o.onStation ? [] : leoDay.list.map(s => { const m = stationMarks.find(m => m.s.code === s.code); return { code: s.code, name: s.name, on: !!m && m.imaging, color: rgba(m ? m.color : NET[s.nets[0]] ?? NET.themis) }; })
          .sort((a, b) => (a.code < b.code ? -1 : 1)),
        // the source of the index that sizes the oval, for the credits
        ovalFrom: ov.al != null ? `AL: OMNI${ov.from ? ` ${ov.from}` : ""}, through NASA CDAWeb.` : ov.kpFrom === "NOAA" ? "Kp: NOAA SWPC." : ov.kpFrom === "OMNI2" ? "Kp: OMNI2, through NASA CDAWeb."
          : ov.kpFrom === "MEC" ? "Kp: MMS MEC, through NASA CDAWeb." : S.kpSrcNow === null ? "Kp: assumed. NOAA has no current one." : "Kp: assumed. No index loaded.",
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
    //    dots past the drawn magnetopause, where the model describes nothing), and the optional noon–midnight reference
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
    /** Whether each point is inside the magnetopause drawn now, kept on the line until the boundary changes. */
    function maskOf(l) {
      const g = geometry(time);
      if (l._mk !== g.B.key) { l._mask = l.line.map(p => insideShue(p, g.B)); l._mk = g.B.key; }
      return l._mask;
    }
    /** The part of a polyline on one side of the magnetopause (want), one subpath per run so the dashes run on; a
     *  segment takes its later point's side; lifted behind the Earth. */
    function linePath(ctx, pts, mask, want) {
      ctx.beginPath();
      let last = null, pen = null;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (P.hidden(p)) { last = null; pen = null; continue; }
        const q = P.pt(p);
        if (last) {
          if (mask[i] === want) { if (pen !== want) ctx.moveTo(last[0], last[1]); ctx.lineTo(q[0], q[1]); }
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
          const m = maskOf(r), odd = r.winds || r.topology === "incomplete";
          linePath(ctx, r.line, m, true);
          stroke(ctx, `rgba(255,255,255,${r.topology === "closed" ? 0.30 : 0.24})`, 0.7, odd ? WIND_DASH : r.topology === "closed" ? [] : [5, 4], "round");
          linePath(ctx, r.line, m, false);
          stroke(ctx, "rgba(255,255,255,0.10)", 0.7, [1.5, 3], "round");
        }
      }
      if (!show.lines) return;
      const list = feetAt(time).craft.filter(c => c.line.line && c.line.line.length > 1).sort((a, b) => (a.id === "mms") - (b.id === "mms"));
      for (const c of list) {
        const l = c.line, m = maskOf(l), odd = l.winds || l.topology === "incomplete";
        linePath(ctx, l.line, m, true);
        stroke(ctx, rgba(DS.well, 0.65), 3, [], "round");
        stroke(ctx, rgba(c.color, odd ? 0.7 : 0.9), 1.3, odd ? WIND_DASH : l.topology === "closed" ? [] : [6, 4], "round");
        linePath(ctx, l.line, m, false);
        stroke(ctx, rgba(c.color, 0.32), 1, [1.5, 3.5], "round");
      }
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
        el.innerHTML = `<i class="k ln"></i>closed<i class="k ln dash"></i>open<i class="k ln dot"></i>past Shue's magnetopause · ${t}`;
      }
    }

    // ── the boundary captions, laid along the curves (labelAlong) ──
    function labelAlong(ctx, pts, s, color, frac, away) {
      const n = pts.length;
      if (n <= 8) return;
      const want = clamp(Math.floor(frac * (n - 1)), 0, n - 1), inset = 28;
      const vis = (k) => { const q = P.pt([pts[k][0], pts[k][1], 0]); return q[0] > inset && q[0] < P.W - inset && q[1] > inset + 40 && q[1] < P.H - inset; };
      let i = want;
      if (!vis(i)) {
        let found = -1;
        for (let d = 1; d < n; d++) {
          if (want + d < n && vis(want + d)) { found = want + d; break; }
          if (want - d >= 0 && vis(want - d)) { found = want - d; break; }
        }
        if (found < 0) return;
        i = found;
      }
      const a = P.pt([pts[i][0], pts[i][1], 0]), j = Math.min(n - 1, i + 6), b = P.pt([pts[j][0], pts[j][1], 0]);
      let ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (ang > Math.PI / 2) ang -= Math.PI;
      if (ang < -Math.PI / 2) ang += Math.PI;
      let dy = -5;
      if (away) { const e = P.earth, out = -Math.sin(ang) * (a[0] - e[0]) + Math.cos(ang) * (a[1] - e[1]); dy = out >= 0 ? away : -away; }
      ctx.save(); ctx.translate(a[0], a[1]); ctx.rotate(ang);
      text(ctx, s, 0, dy, `9px ${MONO}`, color);
      ctx.restore();
    }

    // ── the axes gizmo and the GSE rulers ──
    function axisDir(v) { return [dot(v, P.basis.right), dot(v, P.basis.down), dot(v, P.basis.toward)]; }
    const AXES = [[[1, 0, 0], "+X☉", 0xff7b72], [[0, 1, 0], "+Y", 0x7fd6a0], [[0, 0, 1], "+Z", 0x8fb7ff]];
    function drawAxes(ctx, AXES_ = AXES, name = "GSE") {
      const AXES = AXES_;
      const ox = 46, L = 16, reach = L + 7, oy = P.H - (reach + 11), f = 0.58;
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
        if (inPlane > 0.18) text(ctx, lab, ox + d[0] * (L + 7), oy + d[1] * (L + 7), `600 8px ${MONO}`, rgba(col, Math.min(1, a + 0.15)));
      }
      text(ctx, name, ox, oy - (reach + 10), `8px ${MONO}`, "rgba(255,255,255,0.40)");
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
    function rulerTicks(v, step, i, L) {
      const o0 = P.pt([0, 0, 0])[i], d = P.pt(v.map(x => x * step))[i] - o0;
      if (!(Math.abs(d) > 1e-9)) return [];
      let a = (20 - o0) / d, b = (L - 20 - o0) / d;
      if (a > b) [a, b] = [b, a];
      const out = [];
      for (let k = Math.ceil(a); k <= Math.floor(b) && out.length < 400; k++) {
        if (k === 0) continue;
        out.push([Math.abs(k), P.pt(v.map(x => x * k * step)), k > 0 ? "+" : "−"]);
      }
      return out;
    }
    function drawRulers(ctx, unit) {
      const W = P.W, H = P.H, c = P.earth, leftSkipX = 46 + 42, bottomSkipY = 76, font = `500 8.5px ${MONO}`;
      const px = (v, horiz) => { const p = P.pt(v); return Math.abs(horiz ? p[0] - c[0] : p[1] - c[1]); };
      const step = (per, minPx) => { if (!(per > 0.02)) return null; const s = niceStep(minPx / per); return isFinite(s) && s > 0 && s * per <= 4000 ? s : null; };
      const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v, i) => ({ v, col: AXES[i][2] }));
      let hIdx = 0;
      for (let i = 1; i < 3; i++) if (px(axes[i].v, true) > px(axes[hIdx].v, true)) hIdx = i;
      const hA = axes[hIdx], perX = px(hA.v, true), stepX = step(perX, 54);
      if (stepX) {
        const yB = H - 8, minorPx = stepX * perX / 2;
        for (const [k, p, s] of rulerTicks(hA.v, stepX, 0, W)) {
          {
            ctx.beginPath(); ctx.moveTo(p[0], yB); ctx.lineTo(p[0], yB - 5); stroke(ctx, rgba(hA.col, 0.6), 1);
            if (minorPx >= 13) {
              const hx = p[0] - (p[0] - c[0]) / (2 * k);
              if (hx > 20 && hx < W - 20) { ctx.beginPath(); ctx.moveTo(hx, yB); ctx.lineTo(hx, yB - 3); stroke(ctx, rgba(hA.col, 0.32), 1); }
            }
            if (p[0] > leftSkipX && p[0] < W - 152) text(ctx, `${s}${fmtTick(k * stepX, stepX)}`, p[0], yB - 12, font, rgba(hA.col, 0.85));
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
        const xL = 9, minorPx = stepV * perV / 2;
        for (const [k, p, s] of rulerTicks(vA.v, stepV, 1, H)) {
          {
            ctx.beginPath(); ctx.moveTo(xL, p[1]); ctx.lineTo(xL + 5, p[1]); stroke(ctx, rgba(vA.col, 0.6), 1);
            if (minorPx >= 13) {
              const hy = p[1] - (p[1] - c[1]) / (2 * k);
              if (hy > 20 && hy < H - 20) { ctx.beginPath(); ctx.moveTo(xL, hy); ctx.lineTo(xL + 3, hy); stroke(ctx, rgba(vA.col, 0.32), 1); }
            }
            if (p[1] > 100 && p[1] < H - bottomSkipY) text(ctx, `${s}${fmtTick(k * stepV, stepV)}`, xL + 9, p[1], font, rgba(vA.col, 0.85), "left");
          }
        }
        if (c[1] > 100 && c[1] < H - bottomSkipY) {
          ctx.beginPath(); ctx.moveTo(xL, c[1]); ctx.lineTo(xL + 6, c[1]); stroke(ctx, rgba(vA.col, 0.75), 1);
          text(ctx, "0", xL + 9, c[1], font, rgba(vA.col, 0.85), "left");
        }
      }
    }

    // ── the insets: the IMF clock dial, the formation and its TQF ──
    function roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
    function formationAt(t) {                               // (null where one of the four has no position)
      const F = S.mms.formation, rel = { 1: [0, 0, 0] };
      if (!holds(F.t, t, 300)) return null;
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
    /** A line of the scene's own at its lower left, above the axes and right of the ruler, in as many rows as there is room for before `right`, the last at y.
     *  `again`: with "Ask again" after it, in a row of its own where the last has no room for it. Returns the top row's y. */
    function sceneNote(ctx, s, y, right = P.W - 14, again = false) {
      const font = `9px ${MONO}`, x = 56, rows = inLines(ctx, font, s, right - x), wide = (r) => { ctx.font = font; return ctx.measureText(r).width; };
      const link = again && !asked ? askLink() : 0, end = x + wide(rows[rows.length - 1]), own = link > 0 && end + link > right, last = own ? y - 14 : y, top = last - 13 * (rows.length - 1);
      rows.forEach((r, i) => text(ctx, r, x, top + 13 * i, font, "rgba(255,255,255,0.7)", "left"));
      if (link) { asked = true; askBtn.style.left = `${Math.round(own ? x - 5 : end + 3)}px`; askBtn.style.top = `${Math.round(y - askBtn.offsetHeight / 2)}px`; }
      return top;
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
    /** A text in lines no wider than `max`: broken after a sentence where that is enough, at a space where not. */
    function inLines(ctx, font, s, max) {
      const out = [], wide = (t) => { ctx.font = font; return ctx.measureText(t).width; };
      for (let rest = s; rest;) {
        if (wide(rest) <= max) { out.push(rest); break; }
        let cut = null;
        for (const re of [/\. /g, / /g]) {
          for (const m of rest.matchAll(re)) { const head = rest.slice(0, m.index + (m[0] === ". " ? 1 : 0)); if (wide(head) <= max) cut = [head, rest.slice(m.index + m[0].length)]; }
          if (cut) break;
        }
        if (!cut) { out.push(rest); break; }
        out.push(cut[0]); rest = cut[1];
      }
      return out;
    }
    function drawInsets(ctx, w) {
      const W = P.W, H = P.H, F = shows("mms") ? formationAt(time) : null;
      // the TQF and the mean separation, bottom right
      if (F) {
        text(ctx, `${F.sep.toFixed(0)} km sep`, W - 12, H - 18, `11px ${MONO}`, rgba(DS.textSecondary2), "right");
        text(ctx, `TQF ${F.tqf.toFixed(2)}`, W - 12, H - 34, `600 13px ${MONO}`, rgba(DS.green), "right");
      }
      formDots = [];
      if (W < 520 || H < 420) return;
      if (!F) { imfDial(ctx, w, W - 12 - 44, H - 46 - 56); return; }
      // the formation, magnified, in the figure's own orientation
      const label = `Formation · ${F.maxR.toFixed(0)} km`;
      ctx.font = `8px ${MONO}`;
      const bw = Math.max(56, ctx.measureText(label).width) + 10, bh = 56 + 2 + 10 + 10, bx = W - 12 - bw, by = H - 46 - bh;
      roundRect(ctx, bx, by, bw, bh, 7); ctx.fillStyle = rgba(DS.screenAlt, 0.6); ctx.fill(); stroke(ctx, rgba(DS.hairline, 0.10), 1);
      const s = (56 / 2 - 7) / F.maxR, ca = Math.cos(P.az), sa = Math.sin(P.az), ct = Math.cos(P.tilt), st = Math.sin(P.tilt);
      const icx = bx + bw / 2, icy = by + 5 + 28;
      const ipt = (v) => { const x1 = v[0] * ca - v[1] * sa, y1 = v[0] * sa + v[1] * ca; return [icx - x1 * s, icy + (y1 * ct - v[2] * st) * s]; };
      ctx.beginPath();
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) { const p = ipt(F.v[i][1]), q = ipt(F.v[j][1]); ctx.moveTo(...p); ctx.lineTo(...q); }
      stroke(ctx, "rgba(255,255,255,0.25)", 0.7);
      for (const [n, v] of F.v) { const q = ipt(v); circle(ctx, q[0], q[1], 2.5, rgba(PROBE[n])); formDots.push({ n, q }); }
      text(ctx, label, icx, by + bh - 9, `8px ${MONO}`, rgba(DS.textMuted));
      imfDial(ctx, w, bx - 8 - 44, by + bh - 56);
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
    let pending = false;
    function request() { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; draw(); }); } }
    function draw() {
      if (!cv.clientWidth || !cv.clientHeight) return;
      seen = new Set(); asked = false;
      drawFrame();
      if (askBtn && !asked) askBtn.hidden = true;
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
      lineKey();
      const B = G.B;
      rings = [];

      drawStars(ctx, dpr);
      root.classList.toggle("far", rung === "sun" || rung === "leo" || rung === "interstellar" || rung === "jupiter" || rung === "mars" || rung === "mercury");
      if (jupBox) jupBox.hidden = rung !== "jupiter";
      root.classList.toggle("jup", rung === "jupiter");
      // every rung's card and class are set before any rung draws and returns (set after the Jupiter rung's return, the
      // Interstellar card stayed up on Jupiter, as the Mars card did)
      if (marsBox) marsBox.hidden = rung !== "mars";
      root.classList.toggle("mars", rung === "mars");
      if (mercuryBox) mercuryBox.hidden = rung !== "mercury";
      root.classList.toggle("mercury", rung === "mercury");
      if (farCard) farCard.hidden = rung !== "interstellar";
      root.classList.toggle("ism", rung === "interstellar");
      if (rung === "jupiter") { drawJupiter(ctx, dpr); drawAxes(ctx, AXES, "JSO"); drawJupPole(ctx); drawRulers(ctx, "R♃"); updateSW(); return; }
      if (rung === "mars") { drawMars(ctx, dpr); drawAxes(ctx, AXES, "MSO"); drawRulers(ctx, "Rₘ"); updateSW(); return; }
      if (rung === "mercury") { drawMercury(ctx, dpr); drawAxes(ctx, AXES, "MSO"); drawRulers(ctx, "R☿"); updateSW(); return; }
      if (rung === "interstellar") { drawInterstellar(ctx); drawAxes(ctx, FAR_AXES, "ECLIPTIC"); updateSW(); return; }
      if (rung === "sun") {
        drawHelio(ctx, dpr); drawAxes(ctx);
        // (clear of the cards at the lower right: over them on a phone, where they are as wide as the view)
        const say = sunCraftLine(), phone = P.W < 700; if (say) sceneNote(ctx, say, phone ? 118 : P.H - 106, P.W - (phone ? 14 : 312), /did not /.test(say));
        updateSW(); return;
      }
      const sun = skySun();
      if (sun) drawSkySun(ctx, sun);
      drawSkyPlanets(ctx);
      if (rung === "leo") {
        drawLEO(ctx, dpr);
        if (o.feet && window.FieldLines && fieldModel !== "off") for (const c of feetSeeds(time, true)) if (c.p && len3(c.p) > 1.05 && inside(c.p)) saw(c.m);
        if (sun) text(ctx, "☀ Sun", sun.q[0], sun.q[1] + Math.max(12, 3 * sun.r) + 6, `600 10px ${MONO}`, "#FFE08A");
        drawAxes(ctx); updateSW();
        return;
      }

      // the magnetosheath between the shock and the magnetopause, the magnetosphere's body, the shock and the
      // magnetopause's soft three-stroke rim, gold under a southward IMF
      const rim = B.south ? DS.gold : 0x9fd6ff;
      if (show.bs && show.mp) {
        path(ctx, G.bs, true);
        const q = G.mp;
        for (let i = 0; i < q.length; i++) { const p = P.pt([q[i][0], q[i][1], 0]); if (i) ctx.lineTo(...p); else ctx.moveTo(...p); }
        ctx.fillStyle = tailShade(ctx, 0x2a4a6e, 0.20); ctx.fill("evenodd");
      }
      if (show.mp) { path(ctx, G.mp, true); ctx.fillStyle = tailShade(ctx, 0x14365f, 0.20); ctx.fill(); }
      if (show.bs) { path(ctx, G.bs, true); stroke(ctx, tailShade(ctx, 0x6fb0e0, 0.5), 1, [5, 4]); }
      if (show.mp) {
        path(ctx, G.mp, true);
        stroke(ctx, tailShade(ctx, rim, 0.10), 6); stroke(ctx, tailShade(ctx, rim, 0.22), 3); stroke(ctx, tailShade(ctx, rim, 0.85), 1.2);
        for (const g of earlier(time)) { path(ctx, g.pts, true); stroke(ctx, tailShade(ctx, rim, 0.26 * g.alpha), 1, [2, 3]); }
      }
      // the 3-D shells and the plasma sheet, fading in as the view tilts
      const vis = Math.sin(P.tilt);
      if (vis > 0.02) {
        const Wf = wireframe(), mpC = B.south ? DS.gold : 0x8fd0ff;
        const sets = [];
        if (show.bs) sets.push([Wf.bs, Wf.bsRings, 0x6fb0e0, 0.24 * vis, [4, 4]]);
        if (show.mp) sets.push([Wf.mp, Wf.mpRings, mpC, 0.30 * vis, []]);
        for (const [mer, rngs, col, a, dash] of sets) {
          for (const m of mer) { path(ctx, m); stroke(ctx, tailShade(ctx, col, a), 0.7, dash); }
          for (const [x, r] of rngs) { const ta = tailAlpha(x); if (ta <= 0.02) continue; path(ctx, r); stroke(ctx, rgba(col, a * 0.7 * ta), 0.7, dash); }
        }
      }
      if (vis > 0.05) {
        const psi = clamp(B.lin.tilt, -0.6, 0.6), zNS = (x) => Math.tan(psi) * Math.min(-x, 12);
        const xs = Array.from({ length: 26 }, (_, i) => -10 - 50 * i / 25);
        // the sheet is GSM's: a point z_GSM above the Sun–Earth line is at GSE (z sin θ, z cos θ) in Y–Z
        const sT = Math.sin(B.lin.theta || 0), cT = Math.cos(B.lin.theta || 0), ns = (x, z) => [x, z * sT, z * cT];
        path(ctx, xs.map(x => ns(x, zNS(x) + 2.5)).concat(xs.slice().reverse().map(x => ns(x, zNS(x) - 2.5))));
        ctx.closePath(); ctx.fillStyle = tailShade(ctx, 0xffa050, 0.10 * vis); ctx.fill();
        path(ctx, xs.map(x => ns(x, zNS(x)))); stroke(ctx, tailShade(ctx, 0xff8c4d, 0.5 * vis), 0.9, [5, 4]);
        if (vis > 0.3) { const q = P.pt(ns(-30, zNS(-30) + 4.5)); text(ctx, "plasma sheet", q[0], q[1], `8px ${MONO}`, rgba(0xffa050, 0.6 * vis)); }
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
        path(ctx, [[0, 1, 0], [-45, 0.82, 0], [-45, -0.82, 0], [0, -1, 0]]); ctx.closePath();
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
          for (const run of topoSegs[k]) for (let i = 0; i < run.length; i++) { const q = P.pt(run[i]); if (i) ctx.lineTo(...q); else ctx.moveTo(...q); }
          stroke(ctx, `rgba(${col},${a})`, 0.8);
        }
      }
      // MMS's orbit: one period, dashed, with the direction of travel a quarter of the way round
      if (shows("mms")) { path(ctx, loopPts); stroke(ctx, "rgba(255,255,255,0.85)", 0.9, [7, 5], "round"); }
      if (shows("mms") && P.scale > 2.5 && loopPts.length > 8) {
        const k = loopPts.length >> 2, a = P.pt(loopPts[k]), b = P.pt(loopPts[k + 1]);
        const l = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.001), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
        ctx.beginPath();
        ctx.moveTo(...b); ctx.lineTo(b[0] - ux * 7 - uy * 4, b[1] - uy * 7 + ux * 4);
        ctx.moveTo(...b); ctx.lineTo(b[0] - ux * 7 + uy * 4, b[1] - uy * 7 - ux * 4);
        stroke(ctx, "rgba(255,255,255,0.6)", 1.4);
      }
      if (shows("themis")) for (const th of S.themis) { path(ctx, th.track); stroke(ctx, "rgba(255,255,255,0.22)", 0.9, [3, 3]); }
      drawEarth(ctx, dpr);
      if (o.feet && window.FieldLines && fieldModel !== "off") drawLines(ctx);

      const flAll = fleetNow(), fl = flAll.filter(x => showsFleet(x.f)), thNow = S.themis.map(x => P.pt(posAt(x, time)));
      for (const x of flAll) saw(fleetMission(x.f));
      const mmsNow = hasMMS ? orbitAt(time) : null;
      if (mmsNow && onCanvas(P.pt(mmsNow))) saw("mms");
      if (thNow.some(onCanvas)) saw("themis");
      const mmsMarks = drawMMS(ctx, fl.map(x => x.q).concat(thNow));
      const thMarks = drawThemis(ctx, fl.map(x => x.q).concat(mmsMarks));
      drawFleet(ctx, fl, thMarks.concat(mmsMarks));
      drawL1Lags(ctx);
      if (rung === "l1") drawCMEArrivals(ctx, flAll);
      if (sun) text(ctx, "☀ Sun", sun.q[0], sun.q[1] + Math.max(12, 3 * sun.r) + 6, `600 10px ${MONO}`, "#FFE08A");
      if (show.mp) labelAlong(ctx, G.mp, "MAGNETOPAUSE", B.south ? rgba(DS.gold, 0.9) : rgba(0x8fd0ff, 0.9), 0.30);
      if (show.bs) labelAlong(ctx, G.bs, "BOW SHOCK", rgba(0x34d27b, 0.85), 0.265);
      if (show.mp) labelAlong(ctx, G.mp, "magnetosheath", rgba(0x5b8cff, 0.6), 0.165, 11);
      { const q = P.pt([-18, 0, 0]); text(ctx, "magnetotail", q[0], q[1], `9px ${MONO}`, "rgba(255,255,255,0.32)"); }
      drawAxes(ctx);
      drawRulers(ctx, "Rₑ");
      // the clickable rings over each spacecraft
      for (const r of rings) {
        ctx.beginPath(); ctx.arc(r.q[0], r.q[1], 7.5 - 0.65, 0, TAU);
        stroke(ctx, rgba(r.color, hover && hover.ring === r ? 1 : 0.85), 1.3);
      }
      drawInsets(ctx, G.w);
      { const say = lateLine(); if (say) sceneNote(ctx, say, P.H - (rung === "l1" ? 106 : P.W < 600 ? 103 : 90), P.W < 520 || P.H < 420 ? P.W - 14 : P.W - (shows("mms") && formationAt(time) ? 180 : 76), missed()); }
      updateSW();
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
    const hit = (x, y) => {
      if (rung === "interstellar") return null;             // nothing opens from this rung; its markers name themselves on hover
      if (rung === "jupiter" || rung === "mars" || rung === "mercury") {
        let near = null;
        for (const m of rung === "mars" ? marsHits : rung === "mercury" ? mercuryHits : jupHits) { const d = Math.hypot(m.q[0] - x, m.q[1] - y); if (d < m.r && (!near || d < near.d)) near = { ring: m.ring, d }; }
        return near ? { ring: near.ring } : null;
      }
      if (rung === "leo") {
        for (const L of legendLinks) if (x >= L.x && x <= L.x + L.w && y >= L.y && y <= L.y + L.h) return { link: L };
        for (const m of stationMarks) if (Math.hypot(m.q[0] - x, m.q[1] - y) < 8) return { ring: { kind: "station", name: m.s.name, code: m.s.code, m } };
        return null;
      }
      if (rung === "sun") {
        let near = null;
        for (const m of helioHits) { const d = Math.hypot(m.q[0] - x, m.q[1] - y); if (d < 11 && (!near || d < near.d)) near = { ring: m.ring, d }; }
        if (near) return { ring: near.ring };
        return o.sunClick && sunHit && Math.hypot(sunHit.q[0] - x, sunHit.q[1] - y) < sunHit.r ? { ring: { kind: "sun", name: "Sun" } } : null;
      }
      for (const d of formDots) if (Math.hypot(d.q[0] - x, d.q[1] - y) < 6.5) return { dot: d };
      let best = null;
      for (const r of rings) { const d = Math.hypot(r.q[0] - x, r.q[1] - y); if (d < 14 && (!best || d < best.d)) best = { ring: r, d }; }
      if (!best && o.onEarth && P) {                       // the Earth itself: the host's solar-wind window
        const e = P.earth, rr = Math.max(9, P.scale * (rung === "mag" ? earthR() : 1) * 1.1);
        if (Math.hypot(e[0] - x, e[1] - y) < rr) return { earth: true };
      }
      return best;
    };
    function nearestOrbit(x, y) {
      if (!shows("mms")) return null;
      let best = null;
      for (let i = 0; i < trackP.length; i++) {
        const q = P.pt(trackP[i]), d = Math.hypot(q[0] - x, q[1] - y);
        if (!best || d < best.d) best = { d, i, q };
      }
      return best && best.d < 26 ? best : null;
    }
    function showCard(h) {
      if (card.classList.contains("st")) { card.classList.remove("st"); stationKey = ""; }
      if (!h) { card.hidden = true; return; }
      const p = trackP[h.i], [[name, col], why] = settled(() => [region(p, geometry(time).B), windWhy()]), hh = 58 + 14 * why.length;
      card.innerHTML = `<p class="hc-r" style="--c:${rgba(col)}"><i></i>${name}</p>` + why.map(s => `<p class="hc-p">${s}</p>`).join("") +
        `<p class="hc-p">GSE  ${p.map(v => (v >= 0 ? "+" : "") + v.toFixed(1)).join("  ")}</p>` +
        `<p class="hc-t">|r| ${len3(p).toFixed(1)} Rₑ · ${o.stamp(trackT[h.i])}</p>`;
      card.style.borderColor = rgba(col, 0.45); card.hidden = false;
      const w = why.length ? card.offsetWidth : 158;
      let x = h.q[0] + 16;
      if (x + w > P.W - 6) x = h.q[0] - 16 - w;
      card.style.left = `${clamp(x, 6, P.W - w - 6)}px`;
      card.style.top = `${clamp(h.q[1] - 8, hh / 2 + 6, P.H - hh / 2 - 6) - hh / 2}px`;
    }
    /** The station hover card (Helios's LEOStationCard): which site, which cameras, and why its marker is filled or not.
     *  Redrawn with the globe, so it follows the mark while the view turns or plays. */
    function stationCard() {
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
      const found = !!m.have && m.have.length > 0, state = listState(m.nets, found), date = day != null ? dateOf(day) : "";
      const lines = Keogram.cardLines({
        site: { code, cams: m.s.cams || [] }, lat: m.lat, lon: m.lon, elev: m.elev, nets: m.nets, have: m.have, status: state, day: date, notes, clickable: !!o.onStation });
      if (stillToCome(state, found)) lines.find(l => l.k === "data").text = `No keogram posted yet for ${date} UT`;
      const html = `<p class="st-h"><i style="background:${rgba(m.color)}"></i><b>${esc(code.toUpperCase())}</b><span>${esc(m.s.name)}</span></p>` +
        lines.map(l => `<p class="st-${l.k}"${l.k === "sun" ? ` style="color:${rgba(l.dark ? DS.green : DS.gold)}"` : l.color ? ` style="color:${l.color}"` : ""}>${esc(l.text)}</p>`).join("");
      if (html !== stationKey) { card.innerHTML = html; stationKey = html; }
      card.classList.add("st"); card.style.borderColor = rgba(m.color, 0.5); card.hidden = false;
      // right of the mark, or left where that leaves the view; kept 8 px inside it (LEOGlobe.cardPosition)
      const w = card.offsetWidth, h = card.offsetHeight;
      let x = m.q[0] + 16;
      if (x + w > P.W - 8) x = m.q[0] - 16 - w;
      card.style.left = `${clamp(x, 8, Math.max(8, P.W - w - 8))}px`;
      card.style.top = `${clamp(m.q[1] - h / 2, 8, Math.max(8, P.H - h - 8))}px`;
    }
    let drag = null, toastTimer = 0, over = null, carded = null;   // over: where the pointer is on the figure; carded: what the spacecraft card shows, and where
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
      over = [x, y];
      const h = hit(x, y);
      cv.style.cursor = h ? "pointer" : "";
      const fh = !h && rung === "leo" ? feetHits.find(m => Math.hypot(m.q[0] - x, m.q[1] - y) < 6) : null;
      cv.title = fh ? `${fh.c.label} · ${fh.hemi === "north" ? "northern" : "southern"} foot at 110 km: ${Math.abs(fh.f.lat).toFixed(1)}°${fh.f.lat >= 0 ? "N" : "S"} ${Math.abs(fh.f.lon).toFixed(1)}°${fh.f.lon >= 0 ? "E" : "W"} · ${fh.c.line.topology === "closed" ? "closed line" : "open line"} · ${feetNow ? modelText(feetNow.model) : ""}`
        : h ? (h.link ? h.link.url : h.earth ? "Earth · open the Geomagnetic indices window" : h.dot ? `Open MMS${h.dot.n} data window` : h.ring.kind === "station"
        ? (window.Keogram ? "" : `${h.ring.name} · Sun ${h.ring.m.elev.toFixed(0)}°`)      // the station card says it all
        : h.ring.kind === "sun" ? (window.CORONA ? "The Sun · open SDO's images and the coronagraphs" : "The Sun · open SDO's images") : `Open ${h.ring.name} data window`) : "";
      if (rung === "interstellar") { const m = farMarks.filter(m => Math.hypot(m.q[0] - x, m.q[1] - y) < 9).sort((a, b) => Math.hypot(a.q[0] - x, a.q[1] - y) - Math.hypot(b.q[0] - x, b.q[1] - y))[0]; cv.title = m ? m.title : ""; }
      if (rung === "jupiter" || rung === "mars" || rung === "mercury") { cv.title = h ? h.ring.title : ""; cv.style.cursor = h && h.ring.act ? "pointer" : ""; }
      const prev = hover;
      hover = h && h.ring ? { ring: h.ring, station: h.ring.code } : null;
      if (rung === "leo" && hover) stationCard();          // the station card (redrawn with the globe too)
      else showCard(h || rung === "leo" || rung === "sun" || rung === "interstellar" || rung === "jupiter" || rung === "mars" || rung === "mercury" ? null : nearestOrbit(x, y));
      if ((prev && prev.ring) !== (hover && hover.ring)) request();
    });
    const end = (e) => {
      if (!drag) return;
      const was = drag;
      drag = null; cv.classList.remove("grabbing");
      if (dragging) { dragging = false; request(); }
      if (was.moved || e.type === "pointercancel") return;
      const h = hit(was.px, was.py);
      if (!h) return;
      if (h.link) { window.open(h.link.url, "_blank", "noopener"); return; }
      if (h.ring && (h.ring.kind === "jup" || h.ring.kind === "mars" || h.ring.kind === "mercury")) { if (h.ring.act) h.ring.act(); return; }
      if (h.earth) o.onEarth(time);
      else if (h.dot) o.onMMS(h.dot.n, time);
      else if (h.ring.kind === "mms") o.onMMS(1, time);
      else if (h.ring.kind === "station") { if (o.onStation) o.onStation(h.ring.m.s, time, skyShown ? skyShown.get(h.ring.m.s.code) : undefined); else say(`In Helios, this opens ${h.ring.name}'s keogram for the day.`); }
      else if (!(o.onOther && o.onOther(h.ring.name, time))) say(`In Helios, this opens ${h.ring.name}'s data. The demo carries MMS1–4, THEMIS-A and Cluster 4.`);
    };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);

    // ── right-click a spacecraft (live; Helios's CraftReadout): its dipole L-shell, MLT, MLAT and invariant latitude in SM,
    //    the region the view puts it in, and — inside the drawn magnetopause — its IGRF-14 + T89 line: topology, apex L and
    //    both footpoints with their MLAT and MLT. A copy button takes it all as text. ──
    const craftCard = o.feet ? Object.assign(document.createElement("div"), { className: "craft-card", hidden: true }) : null;
    if (craftCard) root.appendChild(craftCard);
    const toSM = (p) => { const M = frameAt("sm", time); return [M[0] * p[0] + M[3] * p[1] + M[6] * p[2], M[1] * p[0] + M[4] * p[1] + M[7] * p[2], M[2] * p[0] + M[5] * p[1] + M[8] * p[2]]; };
    const geoToGSE = (g) => mul(frameAt("geo", time), g);
    /** MLAT (°) and MLT (h) of a GSE direction, in SM. */
    const magOf = (p) => { const q = toSM(p), r = len3(q); return { mlat: Math.asin(clamp(q[2] / r, -1, 1)) / DEG, mlt: ((Math.atan2(q[1], q[0]) / Math.PI * 12 + 12) % 24 + 24) % 24, r }; };
    /** Where a craft named on the view is now, and its field-line seed. */
    function craftAt(name) {
      if (name === "MMS" || /^MMS[1-4]$/.test(name)) { const p = hasMMS ? orbitAt(time) : null; return p && { label: name === "MMS" ? "MMS1–4" : name, p, seed: "mms" }; }
      const th = /^THEMIS-([A-Z])$/.exec(name);
      if (th) { const x = S.themis.find(t => t.id === th[1]); return x ? { label: name, p: posAt(x, time), seed: `th${x.id}` } : null; }
      const f = S.fleet.find(f => f.id === name);
      return f ? { label: name, p: posAt(f, time), seed: f.id } : null;
    }
    const hm = (h) => { const m = Math.round(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
    function showCraftCard(name, x, y) {
      const c = craftAt(name);
      if (!c || !c.p) return false;
      carded = [name, x, y];
      const traces = window.FieldLines && fieldModel !== "off", [[reg, regCol], why, hit] = settled(() => [region(c.p, geometry(time).B), windWhy(), traces && feetAt(time).craft.find(k => k.id === c.seed)]), m = magOf(c.p), L = m.r / Math.cos(m.mlat * DEG) ** 2;
      const inv = L >= 1 ? Math.acos(Math.sqrt(1 / L)) / DEG : NaN;
      const rows = [[`L (dipole)`, isFinite(L) ? L.toFixed(2) : "—"], ["MLT", `${m.mlt.toFixed(2)} h  (${hm(m.mlt)})`], ["MLAT (SM)", `${m.mlat >= 0 ? "+" : ""}${m.mlat.toFixed(1)}°`],
                    ["Invariant lat.", isFinite(inv) ? `${inv.toFixed(1)}°` : "—"], ["r", `${m.r.toFixed(2)} Rₑ`], ["GSE", c.p.map(v => (v >= 0 ? "+" : "") + v.toFixed(2)).join("  ")]];
      let traced = "";
      if (hit) {
        const l = hit.line, apex = l.topology === "closed" && l.line ? Math.max(...l.line.map(len3)) : null;
        const foot = (f, hemi) => { if (!f) return `${hemi}  —`; const mg = magOf(geoToGSE(f.geo)); return `${hemi}  ${Math.abs(f.lat).toFixed(1)}°${f.lat >= 0 ? "N" : "S"} ${Math.abs(f.lon).toFixed(1)}°${f.lon >= 0 ? "E" : "W"} · MLAT ${mg.mlat >= 0 ? "+" : ""}${mg.mlat.toFixed(1)}° · MLT ${mg.mlt.toFixed(1)} h`; };
        const topo = { closed: "closed", openNorth: "open — north foot only", openSouth: "open — south foot only", unknownOuter: "past 60 Rₑ both ways", incomplete: "trace stopped at its length limit" }[l.topology] || l.topology;
        traced = `<p class="cc-t">FIELD LINE · ${esc(modelText(feetNow.model))}</p><p>${topo}${apex ? ` · apex L ${apex.toFixed(1)}` : ""}${l.winds ? " · winds; one loop shown" : ""}</p><p class="cc-m">${foot(l.north, "N")}</p><p class="cc-m">${foot(l.south, "S")}</p>`;
      } else traced = `<p class="cc-n">${fieldModel === "off" ? "Field lines are off: choose IGRF or T89 under View to trace this spacecraft's line." : reg === "Solar wind" || reg === "Magnetosheath" || reg === "Bow shock" ? "Outside Shue's (1998) magnetopause: no line traced (T89 means nothing there)." : "Field lines follow MMS, THEMIS, Cluster, GOES, the Van Allen Probes and Geotail."}</p>`;
      craftCard.innerHTML = `<div class="cc-h"><b>${esc(c.label)}</b><span>${o.clock(time)} UTC</span><button class="cc-copy" title="Copy as text">Copy</button><button class="cc-x" aria-label="Close">×</button></div>
        <p class="cc-r" style="--c:${rgba(regCol)}"><i></i>${reg}</p>${why.map(s => `<p class="cc-w">${s}</p>`).join("")}
        <p class="cc-t">L-SHELL · MLT <span>IGRF-14 centered dipole, SM</span></p>${rows.map(([k, v]) => `<p class="cc-k"><span>${k}</span><b>${v}</b></p>`).join("")}${traced}`;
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
    cv.addEventListener("pointerleave", () => { if (!drag) { card.hidden = true; card.classList.remove("st"); stationKey = ""; if (hover) { hover = null; request(); } } });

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
    function turnTo(az1, tl1) {
      const az0 = view.az, tl0 = view.tilt;
      const daz = Math.atan2(Math.sin(az1 - az0), Math.cos(az1 - az0)), t0 = performance.now(), me = {};
      anim = me;
      const step = (now) => {
        if (anim !== me) return;
        const u = clamp((now - t0) / 450, 0, 1), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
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
      // The Interstellar rung opens tilted 62° (the app's): the Voyagers are 35° above and 39° below the ecliptic, and
      // seen from straight above Voyager 1 looks well inside the light-day sphere. Leaving puts the view back.
      if (key === "interstellar") { farLoad(); if (view.tilt < 0.35) { tiltBefore = [view.az, view.tilt]; turnTo(view.az, 62 * DEG); } }
      else if (rung === "interstellar" && tiltBefore) { turnTo(...tiltBefore); tiltBefore = null; }
      if (key === "jupiter") jupLoad();
      if (key === "mars") marsLoad();
      if (key === "mercury") mercuryLoad();
      rung = key;
      for (const b of rungBtns) { const on = b.dataset.rung === key; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
      card.hidden = true; hover = null; cv.title = "";
      zoomSync(); planetsSync();
      if (o.onRung) o.onRung(key);
      request();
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
      planetMenu.hidden = true; planetPill.setAttribute("aria-expanded", "false");
    }
    if (planets) {
      planetPill.addEventListener("click", () => { planetMenu.hidden = !planetMenu.hidden; planetPill.setAttribute("aria-expanded", String(!planetMenu.hidden)); });
      planetMenu.addEventListener("click", () => planetsSync());       // (a pick of the view already on screen just closes it)
      document.addEventListener("pointerdown", (e) => { if (!planets.contains(e.target) && !planetMenu.hidden) planetsSync(); }, true);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !planetMenu.hidden) planetsSync(); });
      planetsSync();
    }
    const linked = /view=(top|side|front|3d)/.exec(location.hash);       // hso.html#view=side opens on that view
    if (linked) [view.az, view.tilt] = PRESETS[linked[1]];
    presetSync();

    new ResizeObserver(() => { skyCache = null; request(); }).observe(root);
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
      if (P) zoomFrom = { scale: P.scale, c: P.c, t0: performance.now() };   // eased back, as a change of view is
      delete zoomFocus[rung]; setZoomOf(rung, 1);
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
        const r = cv.getBoundingClientRect(), dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
        zoomAt(Math.exp(-dy * (pinch ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });
      cv.addEventListener("gesturestart", (e) => { e.preventDefault(); gesture = 1; });
      cv.addEventListener("gesturechange", (e) => {
        e.preventDefault();
        if (!(e.scale > 0)) return;
        const r = cv.getBoundingClientRect();
        zoomAt(e.scale / gesture, e.clientX - r.left, e.clientY - r.top);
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
        if (touches.size === 2) { pinchD = spread().d; drag = null; }
      });
      cv.addEventListener("pointermove", (e) => {
        if (!touches.has(e.pointerId)) return;
        const r = cv.getBoundingClientRect();
        touches.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
        if (touches.size === 2 && pinchD > 0) { const s2 = spread(); if (s2.d > 0) { zoomAt(s2.d / pinchD, s2.x, s2.y); pinchD = s2.d; } }
      });
      const lift = (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinchD = 0; };
      cv.addEventListener("pointerup", lift); cv.addEventListener("pointercancel", lift);
      // the chip under the view buttons while a view is zoomed: how far, and back to its own framing
      const chip = document.createElement("button");
      chip.className = "hso-zchip"; chip.type = "button"; chip.hidden = true;
      const rungRow = root.querySelector(".hso-row.rungs");
      if (rungRow) rungRow.after(chip); else root.appendChild(chip);
      chip.addEventListener("click", resetZoom);
      zoomSync = () => {
        const f = zoomOf(rung), name = (rungBtns.find(b => b.dataset.rung === rung) || {}).textContent || "this";
        chip.hidden = zoomIdentity(rung);
        chip.innerHTML = `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7 5 11 1M11 1H8M11 1v3M5 7 1 11M1 11h3M1 11V8"/></svg>${f >= 10 ? f.toFixed(0) : f.toFixed(1)}× · Reset view`;
        chip.title = `Back to the ${name} view's own framing. Scroll or pinch to zoom about the pointer; Shift-drag moves the view.`;
      };
      zoomSync();
    }
    return {
      get time() { return time; },
      setTime(t) { time = t; request(); },
      /** Checks (live): the LEO view's station marks as last drawn — code, canvas x/y (CSS px), filled or not, Sun elevation, color. */
      get stationMarks() { return stationMarks.map(m => ({ code: m.s.code, x: m.q[0], y: m.q[1], imaging: m.imaging, dark: m.dark, elev: m.elev, color: m.color })); },
      setView(key, on) { show[key] = on; request(); },
      /** The LEO view's sky images: "off", "all" (THEMIS, TREx RGB and SMILE as one sky), "white" (THEMIS), "color" (TREx RGB and SMILE) or "red" (REGO). */
      setSkyLine(l) { if (["off", "all", "white", "color", "red"].includes(l) && l !== skyLine) { skyLine = skyDrawn = l; request(); } },
      get skyLine() { return skyLine; },
      /** What the Aurora card lists (with setView("auroraCard", true) the LEO view draws no legend of its own): the
       *  networks in service that day { k, name, color }, what a filled and an open mark mean (marks), the keogram status,
       *  the hint, the oval's line, the sky's
       *  captions { sky, scale, condition } (null with the sky off), the ramp ("gray", "heat" or null), the line drawn and
       *  the feet line; null before the LEO view's first frame. */
      auroraInfo() { return auroraNow; },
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
        setZoomOf("sun", 10); delete zoomFocus.sun; zoomSync();
        turnTo(240 * DEG, 65 * DEG);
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
        const fronts = m && m.cmes.length && rung === "sun" && !status ? CME.labelPriority(cmeShown(m, ms)) : [];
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
        return { status, fronts: fronts.map(f => ({ id: f.id, title: CME.menuTitle(f), aim: f.aim, color: rgba(cmeTone(f)), detail: CME.detail(f), link: (f.cme && f.cme.link) || "",
                                                    enlil: CME.enlilLines(f).filter(l => f.aim !== "away" || !/^(Kp:|Smallest|Duration:)/.test(l)) })) };
      },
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
      get kp() { return S.kp ?? 2; },
      /** Whether that Kp is an assumed one, at any time; and the time it is of, "06:00 UTC" (null at the present). */
      get kpAssumed() { return kpGuessed(); },
      /** Of a past moment, why its Kp is an assumed one, in a sentence. */
      get kpWhy() { return { wait: "The Kp of this time has not come yet.", error: "OMNI did not send it." }[S.kpWhy ? S.kpWhy() : ""] || "No Kp was found for this moment."; },
      get kpTime() { return kpTime(); },
      setTopology(d) { topo = d; clipTopology(); request(); },
      setRung, get rung() { return rung; },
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
        if (G && !(G.w.n > 0 && G.w.v > 0) && !calm()) settle = performance.now();
        winds = Winds(om); G = null; cardsAgain(); request();
      },
      /** The drawn boundaries' numbers at t (s): the wind sample they use, Shue's standoff, Jelínek's nose and the nose of
       *  Lin's surface, R_E; dpAssumed and bzAssumed where the sample has none and the default (2 nPa, 0 nT) stands in. */
      boundaryAt(t) {
        const w = winds.at(t), B = boundary(w, tiltAt(w.t), gsmAt(w.t));
        return { w, mpR0: B.mpR0, bsR0: B.bsR0, linR0: Lin.radius(0, 0, B.lin), dp: B.dp, bz: B.bz, dpAssumed: !(w.n > 0 && w.v > 0), bzAssumed: !isFinite(w.bz) };
      },
      /** Each drawn spacecraft (the Moon left out) against the model boundaries at t (region(): Shue 1998 and Jelínek
       *  2012 in the aberrated frame): [{ name, region, color, r (R_E) }]. MMS1–4 share one entry (MMS1's orbit). */
      regionsAt(t) {
        const B = boundary(winds.at(t), tiltAt(t), gsmAt(t)), out = [];
        const add = (nm, p) => { if (!p) return; const [reg, col] = region(p, B); out.push({ name: nm, region: reg, color: rgba(col), r: len3(p) }); };
        if (hasMMS) add("MMS1–4", orbitAt(t));
        for (const th of S.themis) add(`THEMIS-${th.id}`, posAt(th, t));
        for (const f of S.fleet) if (f.cat !== "moon") add(f.id, posAt(f, t));
        return out;
      },
    };
  };
})();

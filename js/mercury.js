/* The Mercury view's numbers, ported from Helios (MMSTrackerCore/Analysis/Mercury: MercuryFrame, MercuryBoundaries;
   API/MercurySystemClient.swift and API/MESSENGERData.swift; MMSTrackerMac/Hero/MercuryRung.swift's MercuryScene; the
   write-up is Helios's docs/MERCURY.md). Nothing here draws: hsoview.js does.

   Frames. MSO: +X from Mercury to the Sun, +Z north of Mercury's orbit (along its orbital angular momentum), +Y = Z × X,
   opposite to the orbital motion (the MESSENGER MAG team's frame, MAG RDR SIS §5.2.1; Slavin et al. 2007). Built from
   JPL's approximate elements (Standish), as Helios builds it; Helios found it reproduces the PDS's MSO trajectory to
   under 1 km. MSM is MSO moved 479 km north to the dipole (Anderson et al. 2012): Z_MSM = Z_MSO − 479 km. IAU_MERCURY:
   the IAU WGCCRE 2015 rotation model (Archinal et al. 2018, Table 2, with its five libration terms; NAIF's pck00011):
   +Z the north pole, east longitude positive. The globe turns by it. Lengths are R_M = 2440 km, the MESSENGER papers'
   unit; the globe is drawn at the IAU mean radius, 2439.4 km. Times are UT milliseconds.

   Boundaries. Surfaces of revolution about the line through the dipole (0.196 R_M north of the center) parallel to the
   aberrated Sun line (Winslow et al. 2013 §3: ρ = √(Y² + (Z − Z_d)²)). The aberration is atan(v_t / 400 km/s), with v_t
   Mercury's own speed across the Sun line at the moment (KT14's rule, Korth et al. 2015 §3). The magnetopause is Shue
   et al. (1997)'s form; the bow shock is a conic with its focus on the axis (Winslow et al. 2013 eqs. 2 and 3). Helios's
   default is KT14's magnetopause, whose standoff follows Mercury's distance from the Sun (R_ss = 1.9372 r_AU^(1/3),
   Korth et al. 2015 eq. 17), with Winslow et al. 2013's M_A-normalized bow shock. No solar wind measurement drives
   them, in Helios or here.

   Positions. MESSENGER in orbit: the PDS trajectory in MSO (R_M, 60 s) through CDPP/AMDA's HAPI server, which answers
   a web page directly (mes-orb-orb). BepiColombo, and MESSENGER at its three flybys: the app asks JPL Horizons (−121
   and −236 about Mercury); a page cannot (Horizons sends no cross-origin header). So assets/data/mercury.json (written
   by tools/mercury_data.js) holds Horizons states at chosen instants, and the page flies between them under Mercury's
   gravity (with J2 and C22) and the Sun's. The instants are chosen so that this flight stays within 2 km of Horizons'
   10-minute states. Horizons' −121 is ESA's trajectory of its orbiter MPO. JAXA's Mio flew with it until
   2026-12-09 22:47 UTC; Horizons has no trajectory for Mio. */
(function () {
  "use strict";
  const DEG = Math.PI / 180, TAU = 2 * Math.PI;
  const RM = 2440, RM_IAU = 2439.4, MU = 22031.868551;   // km (the papers' R_M), km (IAU 2015), km³/s² (DE440)
  const ZD_KM = 479, ZD = ZD_KM / RM;                       // the dipole's offset north of the center: 0.196 R_M
  const AU_KM = 149597870.7, C_KM_S = 299792.458, GM_SUN = 1.32712440018e11;
  // Mercury's degree-2 gravity at 2440 km (Mazarico et al. 2014, JGR Planets 119, 2417, HgM005), unnormalized: J2 from
  // the normalized C̄20 = −2.25 × 10⁻⁵ (× √5) and C22 from C̄22 = 1.245 × 10⁻⁵ (× √(5/12)). BepiColombo's flight only.
  const J2 = 2.25e-5 * Math.sqrt(5), C22 = 1.245e-5 * Math.sqrt(5 / 12);
  const SPIN = 6.1385108;                                   // IAU 2015: Mercury's prime meridian turns this many degrees a day
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s], unit = (a) => scl(a, 1 / len(a));
  const apply = (m, v) => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
  const transpose = (m) => [0, 1, 2].map(i => [0, 1, 2].map(j => m[j][i]));

  // ───────────────────────── frames (MercuryFrame.swift) ─────────────────────────
  // JPL's approximate elements (Standish, Table 1, 1800–2050): a, e, I, L, ϖ, Ω and their rates per century
  const ELEM = {
    earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0],
    mercury: [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
  };
  const J2000 = Date.UTC(2000, 0, 1, 12);
  function elementsAt(name, ms) {
    const E = ELEM[name], T = (ms - J2000) / 864e5 / 36525, el = E.slice(0, 6).map((v, i) => v + E[i + 6] * T);
    return { a: el[0], e: el[1], I: el[2] * DEG, L: el[3] * DEG, w: el[4] * DEG, O: el[5] * DEG };
  }
  const meanAnomaly = (el) => ((el.L - el.w) % TAU + 3 * Math.PI) % TAU - Math.PI;
  function eccentric(M, e) { let E = M + e * Math.sin(M); for (let k = 0; k < 30; k++) { const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E)); E -= d; if (Math.abs(d) < 1e-13) break; } return E; }
  /** Heliocentric ecliptic J2000 position, AU. */
  function planet(name, ms) {
    const el = elementsAt(name, ms), Ea = eccentric(meanAnomaly(el), el.e);
    const om = el.w - el.O, xp = el.a * (Math.cos(Ea) - el.e), yp = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(Ea);
    const co = Math.cos(om), so = Math.sin(om), cO = Math.cos(el.O), sO = Math.sin(el.O), cI = Math.cos(el.I), sI = Math.sin(el.I);
    return [(co * cO - so * sO * cI) * xp + (-so * cO - co * sO * cI) * yp, (co * sO + so * cO * cI) * xp + (-so * sO + co * cO * cI) * yp, so * sI * xp + co * sI * yp];
  }
  /** Mercury's true anomaly, degrees 0–360: the "TAA" MESSENGER results are binned by (0 at perihelion, 0.307 AU). */
  function trueAnomaly(ms) {
    const el = elementsAt("mercury", ms), E = eccentric(meanAnomaly(el), el.e);
    return (2 * Math.atan2(Math.sqrt(1 + el.e) * Math.sin(E / 2), Math.sqrt(1 - el.e) * Math.cos(E / 2)) / DEG + 360) % 360;
  }
  const OBLIQUITY = 23.4392911 * DEG;                     // J2000 (IAU 1976)
  const eclFromEq = (v) => [v[0], Math.cos(OBLIQUITY) * v[1] + Math.sin(OBLIQUITY) * v[2], -Math.sin(OBLIQUITY) * v[1] + Math.cos(OBLIQUITY) * v[2]];
  /** TT − UTC, s: 32.184 plus the leap seconds (33 from 2006, 34 from 2009, 35 from July 2012, 36 from July 2015, 37 from 2017). */
  const ttMinusUtc = (ms) => 32.184 + (ms < Date.UTC(2006, 0, 1) ? 32 : ms < Date.UTC(2009, 0, 1) ? 33 : ms < Date.UTC(2012, 6, 1) ? 34 : ms < Date.UTC(2015, 6, 1) ? 35 : ms < Date.UTC(2017, 0, 1) ? 36 : 37);
  /** The IAU 2015 pole (right ascension, declination) and prime meridian W of Mercury, degrees (Archinal et al. 2018,
   *  Table 2; pck00011's BODY199_POLE_RA, _POLE_DEC, _PM, BODY199_NUT_PREC_PM and BODY1_NUT_PREC_ANGLES). */
  function iau(ms) {
    const d = (ms - J2000 + ttMinusUtc(ms) * 1000) / 864e5, T = d / 36525, s = (a, b) => Math.sin((a + b * d) * DEG);
    const w = 329.5988 + SPIN * d
      + 0.01067257 * s(174.7910857, 4.092335) - 0.00112309 * s(349.5821714, 8.184670)
      - 0.00011040 * s(164.3732571, 12.277005) - 0.00002539 * s(339.1643429, 16.369340)
      - 0.00000571 * s(153.9554286, 20.461675);
    return { ra: 281.0103 - 0.0328 * T, dec: 61.4155 - 0.0049 * T, w: (w % 360 + 360) % 360 };
  }
  /** IAU_MERCURY's axes in ecliptic J2000: W is measured from the ascending node of Mercury's equator on the ICRF equator. */
  function body(ms) {
    const A = iau(ms), ra = A.ra * DEG, dec = A.dec * DEG, w = A.w * DEG;
    const p = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
    const n = unit(cross([0, 0, 1], p)), q = cross(p, n), xb = add(scl(n, Math.cos(w)), scl(q, Math.sin(w)));
    return { x: eclFromEq(xb), y: eclFromEq(cross(p, xb)), z: eclFromEq(p) };
  }
  /** Unit normal of Mercury's orbit (along its angular momentum), ecliptic J2000, from the same elements. */
  function orbitNormal(ms) { const el = elementsAt("mercury", ms); return [Math.sin(el.I) * Math.sin(el.O), -Math.sin(el.I) * Math.cos(el.O), Math.cos(el.I)]; }
  /** MSO's axes in ecliptic J2000. */
  function mso(ms) {
    const r = planet("mercury", ms), h = orbitNormal(ms), x = scl(r, -1 / len(r)), z = unit(sub(h, scl(x, dot(h, x))));
    return { x, y: cross(z, x), z };
  }
  const components = (B, v) => [dot(B.x, v), dot(B.y, v), dot(B.z, v)];
  const vectorOf = (B, c) => [0, 1, 2].map(k => B.x[k] * c[0] + B.y[k] * c[1] + B.z[k] * c[2]);
  /** Row-major: element [i][j] = aᵢ · bⱼ, taking b's components to a's (matrix(mso, body): IAU_MERCURY → MSO). */
  const matrix = (a, b) => [a.x, a.y, a.z].map(r => [b.x, b.y, b.z].map(c => dot(r, c)));
  const east360 = (p) => (Math.atan2(p[1], p[0]) / DEG + 360) % 360;
  /** The subsolar point: planetocentric latitude and EAST longitude, degrees (geometric). */
  function subsolar(ms) { const s = components(body(ms), mso(ms).x); return { lat: Math.asin(clamp(s[2], -1, 1)) / DEG, lon: east360(s) }; }
  const sunDistance = (ms) => len(planet("mercury", ms));
  const earthFromMercury = (ms) => sub(planet("earth", ms), planet("mercury", ms));
  /** Mercury's heliocentric velocity, km/s, ecliptic: the position differenced over ±1 h (Horizons to 0.01 km/s in Helios). */
  const velocity = (ms) => scl(sub(planet("mercury", ms + 3600e3), planet("mercury", ms - 3600e3)), AU_KM / 7200);
  /** Mercury's speed across the Sun line, km/s: along MSO −Y, the motion that aberrates the solar wind. */
  const tangentialSpeed = (ms) => -dot(velocity(ms), mso(ms).y);
  /** The solar wind's aberration angle, radians: atan(v_t / v_sw), KT14's rule with v_sw = 400 km/s (5.6° at aphelion,
   *  8.4° at perihelion). The wind arrives from dawn (−Y) of the Sun. */
  const aberration = (ms, vsw = 400) => Math.atan(tangentialSpeed(ms) / Math.max(50, vsw));
  /** MSO → MSM, R_M. */
  const msm = (p) => [p[0], p[1], p[2] - ZD];

  // ───────────────────────── the magnetopause and the bow shock (MercuryBoundaries.swift) ─────────────────────────
  // Winslow et al. 2013 (JGR 118, 2213, doi:10.1002/jgra.50237) Table 2: bow-shock conics with the focus X₀ = 0.5 R_M
  const BS = {
    mach: { x0: 0.5, p: 2.90, eps: 1.02 },                  // the abstract's: fit to the M_A-normalized crossings, nose 1.96
    mid: { x0: 0.5, p: 2.75, eps: 1.04 },                   // the midpoint fit (1,084 crossings, 2011-03-23 to 12-19), nose 1.90
    prob: { x0: 0.5, p: 3.20, eps: 0.99 },                  // the probabilistic fit to all crossings, nose 2.09
  };
  const MODELS = [
    { id: "kt14", name: "KT14 + Winslow 2013", kt14: true, alpha: 0.5, bs: BS.mach,
      mpCite: "Korth et al. 2015 (KT14): Shue's form, α 0.5, R_ss = 1.9372 (r/1 AU)^⅓", bsCite: "Winslow et al. 2013, the fit to the M_A-normalized crossings" },
    { id: "winslow2013", name: "Winslow 2013", rss: 1.45, alpha: 0.5, bs: BS.mach,
      mpCite: "Winslow et al. 2013: Shue's form, R_ss 1.45, α 0.5", bsCite: "Winslow et al. 2013, the fit to the M_A-normalized crossings" },
    { id: "winslow2013mid", name: "Winslow 2013 · midpoint fits", rss: 1.45, alpha: 0.5, bs: BS.mid,
      mpCite: "Winslow et al. 2013: Shue's form, R_ss 1.45, α 0.5", bsCite: "Winslow et al. 2013, the fit to the crossings' midpoints" },
    { id: "winslow2013prob", name: "Winslow 2013 · probabilistic fits", rss: 1.45, alpha: 0.5, bs: BS.prob,
      mpCite: "Winslow et al. 2013: Shue's form, R_ss 1.45, α 0.5", bsCite: "Winslow et al. 2013, the probabilistic fit to all crossings" },
    // Slavin et al. 2014's compressed magnetosphere (the 2011-11-23 CME and 2012-05-11 high-speed stream) in Winslow's
    // shape, as Sun et al. 2020 (JGR 125, e2019JA027490) Fig. 1 draw it; the shock stays Winslow's average
    { id: "slavin2014", name: "Extreme (Slavin 2014, R_ss 1.13)", rss: 1.13, alpha: 0.5, bs: BS.mach,
      mpCite: "Shue's form, R_ss 1.13 (Slavin et al. 2014's CME and high-speed-stream passes), α 0.5, as Sun et al. 2020 Fig. 1", bsCite: "Winslow et al. 2013's average" },
  ];
  const modelOf = (id) => MODELS.find(m => m.id === id) || MODELS[0];
  /** The magnetopause's standoff from the dipole, R_M: KT14's follows Mercury's distance from the Sun. */
  const rssOf = (m, ms) => (m.kt14 ? 1.9372 * Math.cbrt(sunDistance(ms)) : m.rss);
  const shueR = (rss, alpha, th) => rss * Math.pow(2 / (1 + Math.cos(th)), alpha);
  /** The magnetopause's distance from the axis at down-axis x (dipole-centered, aberrated); null sunward of the nose. */
  function shueRho(rss, alpha, x) {
    if (x > rss) return null;
    let lo = 0, hi = Math.PI - 1e-9;
    if (shueR(rss, alpha, hi) * Math.cos(hi) > x) return null;
    for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (shueR(rss, alpha, mid) * Math.cos(mid) > x) lo = mid; else hi = mid; }
    const th = (lo + hi) / 2;
    return shueR(rss, alpha, th) * Math.sin(th);
  }
  /** The shock's nose, R_M from the dipole: X₀ + p ε / (1 + ε) (Table 2's "subsolar distance"). */
  const bsNose = (c) => c.x0 + c.p * c.eps / (1 + c.eps);
  /** The shock's distance from the axis at x, from r + ε (x − X₀) = p ε; null where it does not reach. */
  function bsRho(c, x) { const dx = x - c.x0, r = c.p * c.eps - c.eps * dx; return r > 0 && r * r >= dx * dx ? Math.sqrt(r * r - dx * dx) : null; }
  const TAIL_X = -10, FADE = [-3, -9];                    // how far down-tail the boundaries are built, and where they fade
  /** The magnetopause's profile [x, ρ], nose to TAIL_X by decreasing x (uniform in θ). */
  function mpProfile(rss, alpha, xMin = TAIL_X, n = 480) {
    const out = [];
    for (let k = 0; k <= n; k++) {
      const th = (Math.PI - 1e-4) * k / n, r = shueR(rss, alpha, th), x = r * Math.cos(th);
      if (x < xMin) { const rr = shueRho(rss, alpha, xMin); if (out.length && rr !== null) out.push([xMin, rr]); break; }
      out.push([x, r * Math.sin(th)]);
    }
    return out;
  }
  /** The shock's profile the same way: θ at the focus, out to the asymptote for ε ≥ 1, or until an ellipse turns back. */
  function bsProfile(c, xMin = TAIL_X, n = 360) {
    const out = [], L = c.p * c.eps, thMax = c.eps >= 1 ? Math.acos(-1 / c.eps) - 1e-3 : Math.PI;
    let prevX = Infinity;
    for (let k = 0; k <= n; k++) {
      const th = thMax * k / n, r = L / (1 + c.eps * Math.cos(th)), x = c.x0 + r * Math.cos(th);
      if (!(x <= prevX)) break;
      prevX = x;
      if (x < xMin) { const rr = bsRho(c, xMin); if (out.length && rr !== null) out.push([xMin, rr]); break; }
      out.push([x, r * Math.sin(th)]);
    }
    return out;
  }
  /** The aberrated axes in MSO: x′ into the oncoming wind. Mercury moves toward MSO −Y, so the wind comes from slightly −Y. */
  const aberratedAxes = (chi) => ({ x: [Math.cos(chi), -Math.sin(chi), 0], y: [Math.sin(chi), Math.cos(chi), 0], z: [0, 0, 1] });
  const DIPOLE = [0, 0, ZD];
  /** The MSO point (R_M) at down-axis x, distance rho from the axis toward the unit direction dir ⊥ x′. */
  const point = (x, rho, dir, ax) => add(add(DIPOLE, scl(ax.x, x)), scl(dir, rho));
  /** A point (MSO, R_M) as (x, ρ) about the boundaries' axis. */
  function axial(p, chi) { const ax = aberratedAxes(chi), q = sub(p, DIPOLE), y = dot(q, ax.y), z = dot(q, ax.z); return { x: dot(q, ax.x), rho: Math.hypot(y, z) }; }
  /** Where p (MSO, R_M) sits: 0 inside the magnetopause, 1 in the magnetosheath, 2 in the solar wind. */
  function region(p, model, ms, chi = aberration(ms)) {
    const a = axial(p, chi), rss = rssOf(model, ms), rr = Math.hypot(a.x, a.rho);
    if (rr < 1e-12 || rr < shueR(rss, model.alpha, Math.atan2(a.rho, a.x))) return 0;
    const c = model.bs, dx = a.x - c.x0, d = 1 + c.eps * Math.cos(Math.atan2(a.rho, dx));
    return d <= 0 || Math.hypot(dx, a.rho) < c.p * c.eps / d ? 1 : 2;
  }
  const PSIS = [30, 60, 90, 120, 150].map(d => d * DEG);
  /** A boundary as drawn, in MSO R_M: its cut through the dipole in the plane of x′ and y′ (tail → nose → tail), five
   *  meridians through the nose at ψ = 30° … 150° about the axis, and rings down the tail (MercuryScene.wire). */
  function wire(prof, chi) {
    const ax = aberratedAxes(chi), w = { loop: [], meridians: [], rings: [] };
    const through = (dir) => { const m = scl(dir, -1); return prof.map(p => point(p[0], p[1], m, ax)).reverse().concat(prof.slice(1).map(p => point(p[0], p[1], dir, ax))); };
    w.loop = through(ax.y);
    w.meridians = PSIS.map(ps => through(add(scl(ax.y, Math.cos(ps)), scl(ax.z, Math.sin(ps)))));
    for (const x of [0, -1, -2, -4, -6]) {
      const j = prof.findIndex(p => p[0] <= x);
      if (j <= 0) continue;
      const p0 = prof[j - 1], p1 = prof[j], rho = p0[1] + (p1[1] - p0[1]) * (p0[0] - x) / Math.max(1e-9, p0[0] - p1[0]);
      w.rings.push({ x, pts: Array.from({ length: 97 }, (_, k) => { const ph = TAU * k / 96; return point(x, rho, add(scl(ax.y, Math.cos(ph)), scl(ax.z, Math.sin(ph))), ax); }) });
    }
    return w;
  }
  /** The magnetosheath's middle: each point of the magnetopause's outline halfway to the nearest point of the shock's. */
  function midline(inner, outer) {
    if (!outer.length) return [];
    return inner.map(m => { let best = outer[0], bd = Infinity; for (const b of outer) { const d = (b[0] - m[0]) ** 2 + (b[1] - m[1]) ** 2 + (b[2] - m[2]) ** 2; if (d < bd) { bd = d; best = b; } } return scl(add(m, best), 0.5); });
  }
  /** The magnetic equator on the surface: the dipole's plane z = Z_d cutting the sphere, latitude asin(Z_d) ≈ 11.3° N. */
  const MAG_EQUATOR = Array.from({ length: 181 }, (_, i) => { const ph = TAU * i / 180, r = Math.sqrt(1 - ZD * ZD); return [r * Math.cos(ph), r * Math.sin(ph), ZD]; });

  // ───────────────────────── the bundled Horizons tables, flown between (BepiColombo; MESSENGER's flybys) ─────────────────────────
  let DATA = null, loading = null;
  const LOCAL = {};
  function load(url) {
    if (DATA) return Promise.resolve(true);
    if (!loading) loading = fetch(url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(d => { use(d); return true; }).catch(e => { loading = null; throw e; });
    return loading;
  }
  function use(d) { DATA = d; for (const k of Object.keys(LOCAL)) delete LOCAL[k]; }
  /** A craft's segments: [{ a, b, t: [ms], s: [x, y, z, vx, vy, vz, …] }] (km and km/s about Mercury's center, ecliptic J2000). */
  const segments = (key) => (DATA && DATA[key] ? DATA[key].segs : []);
  const sunFromMercury = (ms) => scl(planet("mercury", ms), -AU_KM);
  /** Mercury's spin about `center` for the flight: the pole P and the node axes n, q (ecliptic J2000), and the prime
   *  meridian's angle there (the libration terms, a hundredth of a degree, left out). */
  function spin(center) {
    const A = iau(center), ra = A.ra * DEG, dec = A.dec * DEG, p = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
    const n = unit(cross([0, 0, 1], p));
    return { center, w0: A.w * DEG, P: eclFromEq(p), n: eclFromEq(n), q: eclFromEq(cross(p, n)) };
  }
  /** d/dt of (r km, v km/s) about Mercury's center, ecliptic J2000: Mercury's mass, J2 about the pole, C22 in the turning
   *  body frame, and the Sun's pull as felt about Mercury. */
  function rate(y, ms, G) {
    const x = y[0], yy = y[1], z = y[2], r2 = x * x + yy * yy + z * z, r = Math.sqrt(r2), r3 = r2 * r, r5 = r3 * r2, P = G.P;
    const zP = (x * P[0] + yy * P[1] + z * P[2]) / r, k = 1.5 * J2 * MU * RM * RM / r5, f = 1 - 5 * zP * zP;
    let ax = -MU * x / r3 - k * (f * x + 2 * zP * r * P[0]), ay = -MU * yy / r3 - k * (f * yy + 2 * zP * r * P[1]), az = -MU * z / r3 - k * (f * z + 2 * zP * r * P[2]);
    // V₂₂ = 3 μ R² C22 (x_b² − y_b²) / r⁵ in the body frame; its gradient, back in ecliptic axes
    const w = G.w0 + SPIN * DEG * (ms - G.center) / 864e5, cw = Math.cos(w), sw = Math.sin(w);
    const X = add(scl(G.n, cw), scl(G.q, sw)), Y = cross(P, X), xb = x * X[0] + yy * X[1] + z * X[2], yb = x * Y[0] + yy * Y[1] + z * Y[2];
    const m = 3 * MU * RM * RM * C22, g = xb * xb - yb * yb, gx = 2 * m * xb / r5, gy = -2 * m * yb / r5, gr = -5 * m * g / (r5 * r2);
    ax += gx * X[0] + gy * Y[0] + gr * x; ay += gx * X[1] + gy * Y[1] + gr * yy; az += gx * X[2] + gy * Y[2] + gr * z;
    const s = sunFromMercury(ms), d = [s[0] - x, s[1] - yy, s[2] - z], d3 = len(d) ** 3, s3 = len(s) ** 3;
    return [y[3], y[4], y[5], ax + GM_SUN * (d[0] / d3 - s[0] / s3), ay + GM_SUN * (d[1] / d3 - s[1] / s3), az + GM_SUN * (d[2] / d3 - s[2] / s3)];
  }
  function rk4(y, ms, h, G) {                              // h in seconds, either sign
    const mix = (k, f) => y.map((v, i) => v + f * k[i]);
    const k1 = rate(y, ms, G), k2 = rate(mix(k1, h / 2), ms + h * 500, G), k3 = rate(mix(k2, h / 2), ms + h * 500, G), k4 = rate(mix(k3, h), ms + h * 1000, G);
    return y.map((v, i) => v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }
  /** The step: a fiftieth of the local orbital time about Mercury, 2 s to 15 minutes. */
  const stepFor = (y) => clamp(0.02 * Math.sqrt(Math.hypot(y[0], y[1], y[2]) ** 3 / MU), 2, 900);
  /** A state (6 numbers) at t0 (ms) flown to `to` (ms); `each(t, y)` is handed every step, the first included. */
  function fly(y0, t0, to, G, each) {
    let y = Array.from(y0), t = t0;
    const dir = Math.sign(to - t);
    if (each) each(t, y);
    while (dir && (to - t) * dir > 0) {
      const h = dir * Math.min(stepFor(y), Math.abs(to - t) / 1000);
      y = rk4(y, t, h, G); t += h * 1000;
      if (each) each(t, y);
    }
    return y;
  }
  const hermite = (p0, v0, p1, v1, dt, u) => {             // position and velocity between two states dt seconds apart
    const u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    const g00 = (6 * u2 - 6 * u) / dt, g10 = 3 * u2 - 4 * u + 1, g01 = -g00, g11 = 3 * u2 - 2 * u;
    return { r: [0, 1, 2].map(k => h00 * p0[k] + h10 * dt * v0[k] + h01 * p1[k] + h11 * dt * v1[k]), v: [0, 1, 2].map(k => g00 * p0[k] + g10 * v0[k] + g01 * p1[k] + g11 * v1[k]) };
  };
  /** A segment's track over [lo, hi] (ms): each tabulated state flown to the midpoints toward its neighbors (as the
   *  Jupiter view flies Juno), the steps kept in time order. tools/mercury_data.js chose the states by this flight. */
  function trackOf(seg, lo, hi, G) {
    const T = seg.t, S = seg.s, out = [];
    let i0 = 0;
    while (i0 + 1 < T.length && T[i0 + 1] <= lo) i0++;
    for (let k = i0; k < T.length; k++) {
      const y0 = S.slice(6 * k, 6 * k + 6), back = [], fwd = [];
      const keep = (arr) => (t, y) => { if (t >= lo - 900e3 && t <= hi + 900e3) arr.push({ t, r: [y[0], y[1], y[2]], v: [y[3], y[4], y[5]] }); };
      if (k > 0) fly(y0, T[k], (T[k - 1] + T[k]) / 2, G, keep(back));
      if (k + 1 < T.length) fly(y0, T[k], (T[k] + T[k + 1]) / 2, G, keep(fwd));
      else keep(fwd)(T[k], y0);
      back.reverse();
      for (const s of back.concat(fwd)) if (!out.length || s.t > out[out.length - 1].t) out.push(s);
      if (T[k] >= hi) break;
    }
    return out;
  }
  const SPAN = 24 * 3600e3;                                // a track: a day either side of the page's hour
  /** A craft's track about `ms`, built once and kept while `ms` stays within six hours of its center. */
  function local(key, ms) {
    if (!DATA) return null;
    const had = LOCAL[key];
    if (had && Math.abs(ms - had.center) <= 6 * 3600e3) return had;
    const center = Math.round(ms / 3600e3) * 3600e3, L = { center, track: [] };
    const seg = segments(key).find(s => center + SPAN >= s.a && center - SPAN <= s.b);
    if (seg) L.track = trackOf(seg, Math.max(seg.a, center - SPAN), Math.min(seg.b, center + SPAN), spin(center));
    LOCAL[key] = L;
    return L;
  }
  /** A craft's position (km) and velocity (km/s) about Mercury's center, ecliptic J2000, from its table; null outside it. */
  function tabled(key, ms) {
    const L = local(key, ms), K = L && L.track;
    if (!K || K.length < 2 || ms < K[0].t || ms > K[K.length - 1].t) return null;
    let a = 0, b = K.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (K[m].t <= ms) a = m; else b = m; }
    const dt = (K[b].t - K[a].t) / 1000;
    return hermite(K[a].r, K[a].v, K[b].r, K[b].v, dt, (ms - K[a].t) / 1000 / dt);
  }
  /** The osculating ellipse through a state about Mercury, km; [] when the state is not bound. */
  function ellipse(r, v, n = 360) {
    const rm = len(r), energy = dot(v, v) / 2 - MU / rm;
    if (!(energy < 0)) return [];
    const a = -MU / (2 * energy), h = cross(r, v), ev = sub(scl(cross(v, h), 1 / MU), scl(r, 1 / rm)), e = len(ev);
    const p = e > 1e-10 ? scl(ev, 1 / e) : scl(r, 1 / rm), q = cross(unit(h), p), b = a * Math.sqrt(Math.max(0, 1 - e * e));
    return Array.from({ length: n + 1 }, (_, k) => { const E = TAU * k / n; return add(scl(p, a * (Math.cos(E) - e)), scl(q, b * Math.sin(E))); });
  }
  /** Apoapsis of a state about Mercury, km; Infinity when it is not bound. */
  function apoapsis(r, v) {
    const rm = len(r), energy = dot(v, v) / 2 - MU / rm;
    if (!(energy < 0)) return Infinity;
    const a = -MU / (2 * energy), h = cross(r, v), e = len(sub(scl(cross(v, h), 1 / MU), scl(r, 1 / rm)));
    return a * (1 + e);
  }
  /** The orbit drawn through a tabled state (MercuryScene.orbit): its osculating ellipse in this instant's MSO when it is
   *  a real orbit; while the craft passes by, or is captured far out where the Sun shapes the path (an apoapsis past
   *  40 R_M), the flown track over two days instead, each point in its own instant's MSO. R_M. */
  function orbitOf(key, st, F) {
    if (apoapsis(st.r, st.v) < 40 * RM) return [ellipse(st.r, st.v).map(v => scl(components(F, v), 1 / RM))];
    const L = LOCAL[key];
    return L ? [L.track.filter((s, i) => i % 4 === 0).map(s => scl(components(mso(s.t), s.r), 1 / RM))] : [];
  }

  // ───────────────────────── MESSENGER: the PDS trajectory in orbit through AMDA, its flybys from Horizons ─────────────────────────
  // Launched 2004-08-03 06:15:56 UTC; Mercury orbit insertion 2011-03-18 01:00 UTC; impact 2015-04-30 19:26 UTC
  // (MercurySystemClient). The flybys' closest approaches (Horizons, read by Helios on 2026-11-05): ±4 days of each are in
  // the bundled table (Horizons −236). AMDA's first-flyby trajectory (mes-orb-flyby1) holds only 2007-12-31, so the
  // flybys are not read from AMDA.
  const MES_LAUNCH = Date.UTC(2004, 7, 3, 6, 15, 56), MES_MOI = Date.UTC(2011, 2, 18, 1), MES_IMPACT = Date.UTC(2015, 3, 30, 19, 26);
  const MES_FLYBYS = [Date.UTC(2008, 0, 14, 19, 5), Date.UTC(2008, 9, 6, 8, 40), Date.UTC(2009, 8, 29, 21, 55)];
  // AMDA's orbital trajectory (HAPI info, read 2026-11-27): 60 s, MSO in R_M = 2440 km, to the day before the impact
  const MES_ORBIT = { id: "mes-orb-orb", param: "mes_xyz_orbmso", a: Date.UTC(2011, 2, 4), b: Date.UTC(2015, 3, 29, 23, 59) };
  const MES_WINDOWS = MES_FLYBYS.map(t => [t - 4 * 864e5, t + 4 * 864e5]);
  const inOrbit = (ms) => ms >= MES_ORBIT.a && ms <= MES_ORBIT.b;
  const MES_GAP = 150e3;                                   // samples further apart than this are not joined
  const MS = { key: null, state: "idle", t: [], p: [], period: null };
  /** MESSENGER's MSO positions (R_M) over [a, b] (ms) in orbit, through `fetcher(id, param, a, b)` → { n, t: [ms],
   *  cols: [x, y, z] }. Calls `done` when the answer is in. */
  function loadMessenger(fetcher, a, b, done) {
    const key = `${a}|${b}`;
    if (MS.key === key || typeof fetcher !== "function") return;
    MS.key = key; MS.t = []; MS.p = []; MS.period = null;
    const lo = Math.max(a, MES_ORBIT.a), hi = Math.min(b, MES_ORBIT.b);
    if (!(hi - lo > 120e3)) { MS.state = "none"; return; }
    MS.state = "loading";
    fetcher(MES_ORBIT.id, MES_ORBIT.param, lo, hi).then((r) => {
      if (MS.key !== key) return;
      for (let i = 0; i < r.n; i++) {
        const p = [r.cols[0][i], r.cols[1][i], r.cols[2][i]];
        if (!p.every(isFinite) || !(len(p) > 0.9 && len(p) < 100) || (MS.t.length && r.t[i] <= MS.t[MS.t.length - 1])) continue;
        MS.t.push(r.t[i]); MS.p.push(p);
      }
      MS.period = mesPeriod();
      MS.state = MS.t.length ? "ready" : "none";
    }).catch(() => { if (MS.key === key) MS.state = "failed"; }).then(() => { if (MS.key === key && done) done(); });
  }
  /** MESSENGER's orbital period, ms: the median time between periapses (|r| minima under 2 R_M, each the lowest within
   *  an hour either side). 12 h to April 2012, 8 h after; null when fewer than two periapses are loaded. */
  function mesPeriod() {
    const T = MS.t, R = MS.p.map(len), peri = [];
    for (let i = 0; i < T.length; i++) {
      if (!(R[i] < 2)) continue;
      let low = true;
      for (let j = i - 1; j >= 0 && T[i] - T[j] < 3600e3 && low; j--) if (R[j] < R[i]) low = false;
      for (let j = i + 1; j < T.length && T[j] - T[i] < 3600e3 && low; j++) if (R[j] <= R[i]) low = false;
      if (low && (!peri.length || T[i] - peri[peri.length - 1] > 2 * 3600e3)) peri.push(T[i]);
    }
    if (peri.length < 2) return null;
    const d = peri.slice(1).map((t, i) => t - peri[i]).sort((x, y) => x - y);
    return d[d.length >> 1];
  }
  /** MESSENGER in orbit at ms: MSO, R_M, between AMDA samples no more than 150 s apart; null where there is none. */
  function messengerPds(ms) {
    const T = MS.t;
    if (MS.state !== "ready" || ms < T[0] || ms > T[T.length - 1]) return null;
    let a = 0, b = T.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (T[m] <= ms) a = m; else b = m; }
    if (T[b] - T[a] > MES_GAP) return null;
    const f = T[b] > T[a] ? (ms - T[a]) / (T[b] - T[a]) : 0;
    return add(MS.p[a], scl(sub(MS.p[b], MS.p[a]), f));
  }
  /** Its measured path over one orbit centered on ms (12 h when the period is unknown), in runs split where the samples stop. */
  function messengerPath(ms) {
    if (MS.state !== "ready") return [];
    const half = (MS.period || 12 * 3600e3) / 2, runs = [];
    let run = [], last = null;
    for (let i = 0; i < MS.t.length; i++) {
      const t = MS.t[i];
      if (t < ms - half || t > ms + half) continue;
      if (last !== null && t - last > MES_GAP) { if (run.length > 1) runs.push(run); run = []; }
      run.push(MS.p[i]); last = t;
    }
    if (run.length > 1) runs.push(run);
    return runs;
  }
  /** Why MESSENGER is not drawn at ms, in a sentence; null while it is, and before its launch or after BepiColombo's
   *  first flyby (nothing to say then). */
  function messengerAbsence(ms) {
    if (ms < MES_LAUNCH || ms >= BEPI_FLYBYS[0] - 4 * 864e5) return null;
    if (ms >= MES_IMPACT) return "MESSENGER struck Mercury on 2015-04-30 at 19:26 UTC, ending its mission.";
    if (ms > MES_ORBIT.b) return "The PDS trajectory on AMDA ends at 2015-04-29 23:59 UTC, 19 hours before the impact.";
    if (inOrbit(ms)) {
      if (MS.state === "idle" || MS.state === "loading") return "Loading MESSENGER's trajectory from AMDA…";
      if (MS.state === "failed") return "AMDA did not answer for MESSENGER's trajectory.";
      return messengerPds(ms) ? null : "No MESSENGER position on AMDA for this moment.";
    }
    if (MES_WINDOWS.some(w => ms >= w[0] && ms <= w[1])) return DATA ? (tabled("messenger", ms) ? null : "No MESSENGER position for this moment.") : "Loading MESSENGER's flyby from the page's table…";
    return "MESSENGER was in cruise then. It flew past Mercury three times in 2008 and 2009 and went into orbit on 2011-03-18.";
  }

  // ───────────────────────── BepiColombo: Horizons, from the bundled table ─────────────────────────
  // Launched 2018-10-20 01:45 UTC. The six flybys' closest approaches (Horizons, read by Helios on 2026-11-05) and the
  // arrival: the table covers each flyby ±4 days and 2026-11-01 to the end of Horizons' trajectory, 2027-04-10. ESA's
  // trajectory is fitted to the craft's tracking through the table's `fit`. After that it is a prediction, with the burns planned.
  // The burn that put it into orbit began on 2026-11-21 at 18:24 UTC (ESA). Mio separated on 2026-12-09 at 22:47 UTC
  // (Horizons' note of 2026-12-15, ESA; neither says whether that is the time there or, 11 minutes later, on Earth): from
  // then on the craft drawn is MPO alone.
  const BEPI_LAUNCH = Date.UTC(2018, 9, 20, 1, 45);
  const BEPI_FLYBYS = [Date.UTC(2021, 9, 1, 23, 35), Date.UTC(2022, 5, 23, 9, 44), Date.UTC(2023, 5, 19, 19, 34), Date.UTC(2024, 8, 4, 21, 49), Date.UTC(2024, 11, 1, 14, 24), Date.UTC(2025, 0, 8, 5, 59)];
  const BEPI_ARRIVAL = Date.UTC(2026, 10, 1), BEPI_END = Date.UTC(2027, 3, 10, 23, 59, 59);
  const BEPI_MOI = Date.UTC(2026, 10, 21, 18, 24), BEPI_SPLIT = Date.UTC(2026, 11, 9, 22, 47);
  const BEPI_WINDOWS = BEPI_FLYBYS.map(t => [t - 4 * 864e5, t + 4 * 864e5]).concat([[BEPI_ARRIVAL, BEPI_END]]);
  const bepi = (ms) => tabled("bepi", ms);
  /** What Horizons' object is at ms: the stack, and after Mio left it, ESA's orbiter. */
  const bepiName = (ms) => (ms < BEPI_SPLIT ? "BepiColombo" : "BepiColombo MPO");
  /** Why Mio is not drawn beside MPO, in two sentences; null before the two separated and where MPO is not drawn either. */
  const mioAbsence = (ms) => (ms >= BEPI_SPLIT && bepi(ms) ? "JAXA's orbiter Mio separated from MPO on 2026-12-09. JPL Horizons has no trajectory for Mio, so it is not drawn." : null);
  /** The date Horizons' trajectory stops being fitted to tracking and becomes ESA's prediction (from the table). */
  const bepiFit = () => (DATA && DATA.bepi && DATA.bepi.fit ? Date.parse(DATA.bepi.fit + "T23:59:59Z") : null);
  /** Why BepiColombo is not drawn at ms, in a sentence; null while it is, and before its launch. */
  function bepiAbsence(ms) {
    if (ms < BEPI_LAUNCH) return null;
    if (ms > BEPI_END) return "The page's trajectory for BepiColombo, from JPL Horizons, ends on 2027-04-10.";
    if (!BEPI_WINDOWS.some(w => ms >= w[0] && ms <= w[1])) return "BepiColombo is not near Mercury at this moment. It is drawn at its six flybys (2021 to 2025) and from 2026-11-01.";
    if (!DATA) return "Loading BepiColombo's positions…";
    return bepi(ms) ? null : "No BepiColombo position for this moment.";
  }

  // ───────────────────────── one instant of the scene, in MSO R_M ─────────────────────────
  const WIRES = { key: "", mp: null, bs: null, mid: null };
  function scene(ms, o = {}) {
    const model = modelOf(o.model), F = mso(ms), Body = body(ms), b2m = matrix(F, Body), chi = aberration(ms), rss = rssOf(model, ms);
    const key = `${model.id}|${rss.toFixed(3)}|${chi.toFixed(4)}`;
    if (WIRES.key !== key) {
      WIRES.mp = wire(mpProfile(rss, model.alpha), chi); WIRES.bs = wire(bsProfile(model.bs), chi);
      WIRES.mid = midline(WIRES.mp.loop, WIRES.bs.loop); WIRES.key = key;
    }
    const toMso = (v) => scl(components(F, v), 1 / RM);
    // MESSENGER: in orbit, the PDS positions (MSO at their own instants) and its measured path; at a flyby, the table
    let me = null, mePath = [];
    if (inOrbit(ms)) { const p = messengerPds(ms); if (p) { me = { pos: p, alt: (len(p) - 1) * RM, source: "pds" }; mePath = messengerPath(ms); } }
    else { const st = tabled("messenger", ms); if (st) { me = { pos: toMso(st.r), alt: len(st.r) - RM, source: "horizons" }; mePath = orbitOf("messenger", st, F); } }
    const bs = bepi(ms), fit = bepiFit(), earth = earthFromMercury(ms), au = len(earth);
    return {
      ms, model, mso: F, bodyToMso: b2m, chi, rss, vt: tangentialSpeed(ms), mp: WIRES.mp, bs: WIRES.bs, sheathMid: WIRES.mid, fade: FADE,
      standoff: { mp: rss, bs: bsNose(model.bs) }, magEquator: MAG_EQUATOR,
      messenger: me, messengerPath: mePath, messengerNote: messengerAbsence(ms),
      bepi: bs ? { pos: toMso(bs.r), alt: len(bs.r) - RM, name: bepiName(ms), predicted: fit !== null && ms > fit, fit: fit === null ? null : DATA.bepi.fit } : null, mioNote: mioAbsence(ms), bepiOrbit: bs ? orbitOf("bepi", bs, F) : [], bepiNote: bepiAbsence(ms),
      subsolar: subsolar(ms), taa: trueAnomaly(ms), sunDistance: sunDistance(ms), earthDistance: au, earthDir: scl(components(F, earth), 1 / au),
    };
  }

  const api = {
    RM, RM_IAU, MU, ZD, ZD_KM, J2, C22, AU_KM, C_KM_S, MODELS, TAIL_X, FADE, MESSENGER_COLOR: 0xFFC857, BEPI_COLOR: 0x7FD3FF,
    MES_LAUNCH, MES_MOI, MES_IMPACT, MES_FLYBYS, MES_ORBIT, MES_WINDOWS, BEPI_LAUNCH, BEPI_FLYBYS, BEPI_ARRIVAL, BEPI_MOI, BEPI_SPLIT, BEPI_END, BEPI_WINDOWS,
    planet, iau, body, mso, msm, matrix, apply, transpose, components, vectorOf, subsolar, sunDistance, earthFromMercury, east360,
    velocity, tangentialSpeed, aberration, trueAnomaly,
    modelOf, rssOf, shueR, shueRho, bsNose, bsRho, mpProfile, bsProfile, aberratedAxes, axial, region, wire,
    load, get ready() { return !!DATA; }, segments, local, tabled, bepi, ellipse, apoapsis, bepiFit, bepiName, bepiAbsence, mioAbsence,
    spin, fly, trackOf, stepFor,
    inOrbit, loadMessenger, messengerPds, messengerPath, messengerAbsence, get messengerState() { return MS.state; }, get messengerPeriod() { return MS.period; },
    scene,
    /** For tests: the table, handed in. */
    use,
  };
  (typeof window !== "undefined" ? window : globalThis).Mercury = api;
})();

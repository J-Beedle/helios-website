/* The Mars view's numbers, ported from Helios (MMSTrackerCore/Analysis/Mars: MarsFrame, MarsBoundaries;
   API/MarsSystemClient.swift; MMSTrackerMac/Hero/MarsRung.swift's MarsScene; the write-up is Helios's docs/MARS.md).
   Nothing here draws: hsoview.js does.

   Frames. MSO: +X from Mars to the Sun, +Z along Mars's orbital angular momentum (north of its orbit), +Y = Z × X,
   roughly opposite to Mars's motion (Connerney et al. 2015's "sun-state" frame; NAIF's MAVEN_MSO). Built from JPL's
   approximate elements (Standish), as Helios builds it. IAU_MARS: the IAU WGCCRE 2015 rotation model (Archinal et al.
   2018, Celest. Mech. Dyn. Astron. 130:22, Table 2, with its periodic terms; the same numbers as NAIF's pck00011):
   +Z the north pole, +X the prime meridian through Airy-0, east longitude positive. The globe turns by it. Lengths are
   R_M = 3389.5 km (the IAU mean radius). Times are UT milliseconds.

   Boundaries. Helios's default: the bow shock of Gruesbeck et al. 2018 (a 3-D fit to MAVEN's crossings) with the
   magnetic pileup boundary of Trotignon et al. 2006. Its menu also has Trotignon et al. 2006, Vignes et al. 2000 and
   Edberg et al. 2008 for both. They are average surfaces. Helios does not drive them with the solar wind, and neither
   does this page.

   Positions. Phobos and Deimos: the app asks JPL Horizons for each moment; a page cannot (Horizons sends no cross-origin
   header). So assets/data/mars.json (written by tools/mars_data.js) holds Horizons states every 4 days, and the page flies
   them between under Mars's gravity to degree 4 and the Sun. tools/mars_check.js holds the comparison with fresh Horizons
   values: Phobos within 0.4 km, Deimos within 0.2 km. JPL's published mean elements were not used: Helios's docs/MARS.md
   found them too coarse to place Phobos (a four-digit period drifts by whole orbits). MAVEN: SPICE positions in MSO from
   MAVEN's in-situ key parameters on CDAWeb (MVN_INSITU_KP-4SEC), fetched by the page for its own hours. MRO: Horizons
   states every 6 hours in assets/data/mro/ (tools/mro_data.js), flown between as the moons are; what is drawn says where
   it rests on a prediction (mroStatus). Tianwen-1: Horizons has
   none, and its public positions come in the Tianwen-1/MOMAG team's data files (USTC), which send no cross-origin header;
   assets/data/tianwen1/ (tools/tianwen_data.js) holds one orbit per day derived from them. The rovers: the last
   localization at or before the sol, from NASA's MMGIS traverse files, fetched by the page: a route that is held is not
   given up for a worse one until that has come for a day, and what is wrong with it is said (TR). */
(function () {
  "use strict";
  const DEG = Math.PI / 180, TAU = 2 * Math.PI;
  const RM = 3389.5, MU = 42828.375816;                   // km (IAU 2015 mean radius), km³/s² (Mars, as Helios: DE440/mar097)
  const AU_KM = 149597870.7, C_KM_S = 299792.458, GM_SUN = 1.32712440018e11;
  // Mars's gravity field is FIELD, below; its reference radius and, for tests, its J2 (unnormalized)
  const R_J2 = 3396.0, J2 = 8.750219819894e-4 * Math.sqrt(5);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s], unit = (a) => scl(a, 1 / len(a));
  const apply = (m, v) => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
  const transpose = (m) => [0, 1, 2].map(i => [0, 1, 2].map(j => m[j][i]));

  // ───────────────────────── frames (MarsFrame.swift) ─────────────────────────
  // JPL's approximate elements (Standish, Table 1, 1800–2050): a, e, I, L, ϖ, Ω and their rates per century
  const ELEM = {
    earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0],
    mars: [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
  };
  const J2000 = Date.UTC(2000, 0, 1, 12);
  function elementsAt(name, ms) {
    const E = ELEM[name], T = (ms - J2000) / 864e5 / 36525, el = E.slice(0, 6).map((v, i) => v + E[i + 6] * T);
    return { a: el[0], e: el[1], I: el[2] * DEG, L: el[3] * DEG, w: el[4] * DEG, O: el[5] * DEG };
  }
  /** Heliocentric ecliptic J2000 position, AU. */
  function planet(name, ms) {
    const el = elementsAt(name, ms), M = ((el.L - el.w) % TAU + 3 * Math.PI) % TAU - Math.PI;
    let Ea = M + el.e * Math.sin(M);
    for (let k = 0; k < 12; k++) Ea -= (Ea - el.e * Math.sin(Ea) - M) / (1 - el.e * Math.cos(Ea));
    const om = el.w - el.O, xp = el.a * (Math.cos(Ea) - el.e), yp = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(Ea);
    const co = Math.cos(om), so = Math.sin(om), cO = Math.cos(el.O), sO = Math.sin(el.O), cI = Math.cos(el.I), sI = Math.sin(el.I);
    return [(co * cO - so * sO * cI) * xp + (-so * cO - co * sO * cI) * yp, (co * sO + so * cO * cI) * xp + (-so * sO + co * cO * cI) * yp, so * sI * xp + co * sI * yp];
  }
  const OBLIQUITY = 23.4392911 * DEG;                     // J2000 (IAU 1976)
  const eclFromEq = (v) => [v[0], Math.cos(OBLIQUITY) * v[1] + Math.sin(OBLIQUITY) * v[2], -Math.sin(OBLIQUITY) * v[1] + Math.cos(OBLIQUITY) * v[2]];
  /** TT − UTC, s: 32.184 plus the leap seconds (36 from July 2015, 37 from January 2017; 35 before). */
  const ttMinusUtc = (ms) => (ms < Date.UTC(2015, 6, 1) ? 67.184 : ms < Date.UTC(2017, 0, 1) ? 68.184 : 69.184);
  /** The IAU 2015 pole (right ascension, declination) and prime meridian W of Mars, degrees, with every periodic term
   *  (Archinal et al. 2018, Table 2; pck00011's BODY499_POLE_RA, _POLE_DEC, _PM and NUT_PREC terms). W turns
   *  350.891982443297° a day. */
  function iau(ms) {
    const d = (ms - J2000 + ttMinusUtc(ms) * 1000) / 864e5, T = d / 36525;
    const s = (a, b) => Math.sin((a + b * T) * DEG), c = (a, b) => Math.cos((a + b * T) * DEG);
    const ra = 317.269202 - 0.10927547 * T
      + 0.000068 * s(198.991226, 19139.4819985) + 0.000238 * s(226.292679, 38280.8511281)
      + 0.000052 * s(249.663391, 57420.7251593) + 0.000009 * s(266.183510, 76560.6367950)
      + 0.419057 * s(79.398797, 0.5042615);
    const dec = 54.432516 - 0.05827105 * T
      + 0.000051 * c(122.433576, 19139.9407476) + 0.000141 * c(43.058401, 38280.8753272)
      + 0.000031 * c(57.663379, 57420.7517205) + 0.000005 * c(79.476401, 76560.6495004)
      + 1.591274 * c(166.325722, 0.5042615);
    const w = 176.049863 + 350.891982443297 * d
      + 0.000145 * s(129.071773, 19140.0328244) + 0.000157 * s(36.352167, 38281.0473591)
      + 0.000040 * s(56.668646, 57420.9295360) + 0.000001 * s(67.364003, 76560.2552215)
      + 0.000001 * s(104.792680, 95700.4387578) + 0.584542 * s(95.391654, 0.5042615);
    return { ra, dec, w: (w % 360 + 360) % 360 };
  }
  /** IAU_MARS's axes in ecliptic J2000: W is measured from the ascending node of Mars's equator on the ICRF equator. */
  function body(ms) {
    const A = iau(ms), ra = A.ra * DEG, dec = A.dec * DEG, w = A.w * DEG;
    const p = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
    const n = unit(cross([0, 0, 1], p)), q = cross(p, n), xb = add(scl(n, Math.cos(w)), scl(q, Math.sin(w)));
    return { x: eclFromEq(xb), y: eclFromEq(cross(p, xb)), z: eclFromEq(p) };
  }
  /** Unit normal of Mars's orbit (along its angular momentum), ecliptic J2000, from the same elements. */
  function orbitNormal(ms) { const el = elementsAt("mars", ms); return [Math.sin(el.I) * Math.sin(el.O), -Math.sin(el.I) * Math.cos(el.O), Math.cos(el.I)]; }
  /** MSO's axes in ecliptic J2000. */
  function mso(ms) {
    const r = planet("mars", ms), h = orbitNormal(ms), x = scl(r, -1 / len(r)), z = unit(sub(h, scl(x, dot(h, x))));
    return { x, y: cross(z, x), z };
  }
  const components = (B, v) => [dot(B.x, v), dot(B.y, v), dot(B.z, v)];
  const vectorOf = (B, c) => [0, 1, 2].map(k => B.x[k] * c[0] + B.y[k] * c[1] + B.z[k] * c[2]);
  /** Row-major: element [i][j] = aᵢ · bⱼ, taking b's components to a's. matrix(mso, body) is what MAVEN's key-parameter
   *  files publish as Rotation_matrix_IAU_MARS_MAVEN_MSO. */
  const matrix = (a, b) => [a.x, a.y, a.z].map(r => [b.x, b.y, b.z].map(c => dot(r, c)));
  const east360 = (p) => (Math.atan2(p[1], p[0]) / DEG + 360) % 360;
  /** The subsolar point: planetocentric latitude and EAST longitude, degrees. */
  function subsolar(ms) { const s = components(body(ms), mso(ms).x); return { lat: Math.asin(clamp(s[2], -1, 1)) / DEG, lon: east360(s) }; }
  /** Areocentric solar longitude Ls, degrees: the season, 0 at the northern spring equinox. */
  function solarLongitude(ms) {
    const b = body(ms), m = mso(ms), n = unit(cross(b.z, m.z)), y = cross(m.z, n);
    return (Math.atan2(dot(m.x, y), dot(m.x, n)) / DEG + 360) % 360;
  }
  const sunDistance = (ms) => len(planet("mars", ms));
  const earthFromMars = (ms) => sub(planet("earth", ms), planet("mars", ms));

  // ───────────────────────── the bow shock and the pileup boundary (MarsBoundaries.swift) ─────────────────────────
  // A conic piece r = L / (1 + ε cos θ) about a focus at (x₀, 0, 0) in the ABERRATED frame, valid for lo ≤ x ≤ hi.
  const conic = (x0, eps, L, lo = -Infinity, hi = Infinity) => ({ x0, eps, L, lo, hi });
  /** The cylindrical radius at aberrated x, from r + ε (x − x₀) = L; null where the piece does not reach. */
  function conicRho(c, x) { const dx = x - c.x0, r = c.L - c.eps * dx; return r > 0 && r * r >= dx * dx ? Math.sqrt(r * r - dx * dx) : null; }
  const noseX = (c) => c.x0 + c.L / (1 + c.eps);
  /** The radius in the terminator plane x = 0: r = L + ε x₀ there. */
  function terminatorRho(c) { const r = c.L + c.eps * c.x0; return r > Math.abs(c.x0) ? Math.sqrt(r * r - c.x0 * c.x0) : null; }
  // A x² + B y² + C z² + D xy + E yz + F xz + G x + H y + I z = 1 in plain MSO, R_M; xMin is how far down-tail its
  // crossings reach
  const quadric = (A, B, C, D, E, F, G, H, I, xMin) => ({ A, B, C, D, E, F, G, H, I, xMin });
  /** Distance from Mars's center to the quadric along the unit vector u (the positive root of a s² + b s − 1 = 0). */
  function qRadius(q, u) {
    const a = q.A * u[0] * u[0] + q.B * u[1] * u[1] + q.C * u[2] * u[2] + q.D * u[0] * u[1] + q.E * u[1] * u[2] + q.F * u[0] * u[2];
    const b = q.G * u[0] + q.H * u[1] + q.I * u[2];
    if (Math.abs(a) < 1e-12) return b > 0 ? 1 / b : null;
    const disc = b * b + 4 * a;
    if (disc < 0) return null;
    const s = (-b + Math.sqrt(disc)) / (2 * a);
    return s > 0 ? s : null;
  }
  const TAIL_X = -9;                                       // how far down-tail the boundaries are built, R_M
  const FADE = [-2.5, -8];                                 // and the X over which they fade out
  /** One half of the quadric's cut in the plane of x̂ and the unit `dir` ⊥ x̂: from the nose round to its crossings'
   *  last X, then on along the cut's tangent there to TAIL_X. Gruesbeck's ellipsoid turns back toward closing not far
   *  past its crossings, so the drawn shock keeps opening down-tail as the conic fits do (Quadric.cut). */
  function qCut(q, dir, steps = 600, tailSteps = 24) {
    const out = [];
    for (let k = 0; k <= steps; k++) {
      const th = Math.PI * k / steps, u = [Math.cos(th) + dir[0] * Math.sin(th), dir[1] * Math.sin(th), dir[2] * Math.sin(th)];
      const r = qRadius(q, u);
      if (r === null) break;
      const p = scl(u, r);
      out.push(p);
      if (p[0] <= q.xMin) break;
    }
    if (out.length <= 2) return out;
    const end = out[out.length - 1], d = sub(end, out[out.length - 2]);
    if (!(d[0] < -1e-9 && end[0] > TAIL_X)) return out;
    const s = (end[0] - TAIL_X) / -d[0];
    for (let k = 1; k <= tailSteps; k++) out.push(add(end, scl(d, s * k / tailSteps)));
    return out;
  }
  /** The quadric's ring in the plane X = x, as far round as it reaches. */
  function qRing(q, x, samples = 120) {
    const out = [];
    for (let k = 0; k < samples; k++) {
      const ph = TAU * k / samples, c = Math.cos(ph), sn = Math.sin(ph);
      const a = q.B * c * c + q.C * sn * sn + q.E * c * sn, b = q.D * x * c + q.F * x * sn + q.H * c + q.I * sn, cc = q.A * x * x + q.G * x - 1;
      const disc = b * b - 4 * a * cc;
      if (!(a > 1e-12 && disc >= 0)) continue;
      const rho = (-b + Math.sqrt(disc)) / (2 * a);
      if (rho > 0) out.push([x, rho * c, rho * sn]);
    }
    return out;
  }
  /** Where a polyline running down-tail crosses X = x. */
  function crossing(pts, x) {
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; if (a[0] >= x && b[0] < x) return add(a, scl(sub(b, a), (a[0] - x) / (a[0] - b[0]))); }
    return null;
  }
  /** A surface of revolution's profile [x, ρ] in the aberrated frame, nose to xMin by decreasing x. Where two pieces meet
   *  (Trotignon's MPB at the terminator, 0.012 R_M apart) it blends one into the other over ±0.15 R_M (profile). */
  function profile(pieces, xMin, samples = 240, blend = 0.15) {
    const pts = [];
    for (const c of pieces) {
      const thMax = c.eps >= 1 ? Math.acos(-1 / c.eps) - 1e-3 : Math.PI;
      let prevX = Infinity;
      for (let k = 0; k <= samples; k++) {
        const th = thMax * k / samples, r = c.L / (1 + c.eps * Math.cos(th)), x = c.x0 + r * Math.cos(th);
        if (!(x <= prevX)) break;                            // an ellipse turning back
        prevX = x;
        if (!(x >= c.lo && x <= c.hi) || x < xMin) continue;
        pts.push([x, r * Math.sin(th)]);
      }
    }
    pts.sort((p, q) => q[0] - p[0]);
    const ordered = pieces.slice().sort((p, q) => q.lo - p.lo);
    for (let j = 0; j + 1 < ordered.length; j++) {
      const up = ordered[j], low = ordered[j + 1], xj = up.lo;
      if (!isFinite(xj)) continue;
      for (const p of pts) {
        if (!(Math.abs(p[0] - xj) < blend)) continue;
        const ru = conicRho(up, p[0]), rl = conicRho(low, p[0]);
        if (ru === null || rl === null) continue;
        const t = (xj + blend - p[0]) / (2 * blend), w = t * t * (3 - 2 * t);
        p[1] = (1 - w) * ru + w * rl;
      }
    }
    return pts;
  }
  /** The aberrated axes in MSO: x′ into the oncoming wind. Mars moves toward MSO −Y, so the wind comes from slightly −Y. */
  const aberratedAxes = (a) => ({ x: [Math.cos(a), -Math.sin(a), 0], y: [Math.sin(a), Math.cos(a), 0], z: [0, 0, 1] });
  function profileRing(prof, x, ax, samples = 96) {
    const j = prof.findIndex(p => p[0] <= x);
    if (j <= 0) return null;
    const p0 = prof[j - 1], p1 = prof[j], f = (p0[0] - x) / Math.max(1e-9, p0[0] - p1[0]), rho = p0[1] + f * (p1[1] - p0[1]);
    return Array.from({ length: samples + 1 }, (_, k) => { const ph = TAU * k / samples; return add(add(scl(ax.x, x), scl(ax.y, rho * Math.cos(ph))), scl(ax.z, rho * Math.sin(ph))); });
  }
  const PSIS = [30, 60, 90, 120, 150].map(d => d * DEG);
  /** A boundary as drawn, in MSO R_M: its cut by the (aberrated) equatorial plane, tail → nose → tail; five meridians
   *  through the nose at ψ = 30° … 150° about the Sun line; and rings down the tail (MarsScene.wire). */
  function wire(surf, alpha) {
    const w = { loop: [], meridians: [], rings: [] };
    if (surf.kind === "revolution") {
      const prof = profile(surf.pieces, TAIL_X), ax = aberratedAxes(alpha);
      const through = (dir) => { const plus = prof.map(p => add(scl(ax.x, p[0]), scl(dir, p[1]))), minus = prof.map(p => sub(scl(ax.x, p[0]), scl(dir, p[1]))); return minus.reverse().concat(plus.slice(1)); };
      w.loop = through(ax.y);
      w.meridians = PSIS.map(ps => through(add(scl(ax.y, Math.cos(ps)), scl(ax.z, Math.sin(ps)))));
      for (const x of [0, -1, -2, -4, -6]) { const r = profileRing(prof, x, ax); if (r) w.rings.push({ x, pts: r }); }
    } else {
      const q = surf.q, through = (dir) => qCut(q, scl(dir, -1)).reverse().concat(qCut(q, dir).slice(1));
      w.loop = through([0, 1, 0]);
      w.meridians = PSIS.map(ps => through([0, Math.cos(ps), Math.sin(ps)]));
      for (const x of [0, -1, -2]) { const r = qRing(q, x); if (r.length > 8) w.rings.push({ x, pts: r.concat([r[0]]) }); }
      for (const x of [-4, -6]) {                            // past its crossings: the tangent continuation's rings
        const pts = [];
        for (let k = 0; k <= 96; k++) { const ph = TAU * k / 96, c = crossing(qCut(q, [0, Math.cos(ph), Math.sin(ph)]), x); if (c) pts.push(c); }
        if (pts.length > 90) w.rings.push({ x, pts });
      }
    }
    return w;
  }
  /** The magnetosheath's middle: each point of the pileup boundary's outline halfway to the nearest point of the bow
   *  shock's, where the sheath's name goes. */
  function midline(inner, outer) {
    if (!outer.length) return [];
    return inner.map(m => { let best = outer[0], bd = Infinity; for (const b of outer) { const d = (b[0] - m[0]) ** 2 + (b[1] - m[1]) ** 2 + (b[2] - m[2]) ** 2; if (d < bd) { bd = d; best = b; } } return scl(add(m, best), 0.5); });
  }
  // Trotignon et al.'s two-conic MPB, switched at the terminator
  const TROTIGNON_MPB = { kind: "revolution", pieces: [conic(0.640, 0.770, 1.080, 0, Infinity), conic(1.600, 1.009, 0.528, -Infinity, 0)] };
  const MODELS = [
    { id: "gruesbeck2018", name: "Gruesbeck 2018 + Trotignon 2006", bsCite: "Gruesbeck et al. 2018", mpbCite: "Trotignon et al. 2006",
      // Gruesbeck et al. 2018, JGR 123, 4542, doi:10.1029/2018JA025366, Table 1 "All points, MSO": 1,799 MAVEN crossings, 2014-11 to 2017-04
      bs: { kind: "quadric", q: quadric(0.049, 0.157, 0.153, 0.026, 0.012, 0.051, 0.566, -0.031, 0.019, -2) }, mpb: TROTIGNON_MPB, aberration: 4 },
    { id: "trotignon2006", name: "Trotignon 2006", bsCite: "Trotignon et al. 2006", mpbCite: "Trotignon et al. 2006",
      // Trotignon et al. 2006, Planet. Space Sci. 54, 357, doi:10.1016/j.pss.2006.01.003 (Phobos 2 and MGS)
      bs: { kind: "revolution", pieces: [conic(0.600, 1.026, 2.081)] }, mpb: TROTIGNON_MPB, aberration: 4 },
    { id: "vignes2000", name: "Vignes 2000", bsCite: "Vignes et al. 2000", mpbCite: "Vignes et al. 2000",
      // Vignes et al. 2000, GRL 27, 49, doi:10.1029/1999GL010703 (MGS: 450 bow shock and 488 MPB crossings)
      bs: { kind: "revolution", pieces: [conic(0.64, 1.03, 2.04)] }, mpb: { kind: "revolution", pieces: [conic(0.78, 0.90, 0.96)] }, aberration: 4 },
    { id: "edberg2008", name: "Edberg 2008", bsCite: "Edberg et al. 2008", mpbCite: "Edberg et al. 2008",
      // Edberg et al. 2008, JGR 113, A08206, doi:10.1029/2008JA013096 (MGS)
      bs: { kind: "revolution", pieces: [conic(0.55, 1.05, 2.10)] }, mpb: { kind: "revolution", pieces: [conic(0.86, 0.92, 0.90)] }, aberration: 4 },
  ];
  const modelOf = (id) => MODELS.find(m => m.id === id) || MODELS[0];
  /** The surface's nose, R_M: along the aberrated Sun line for a conic, along +X for Gruesbeck's quadric. */
  function standoff(surf) {
    if (surf.kind === "quadric") return qRadius(surf.q, [1, 0, 0]);
    const c = surf.pieces.find(p => noseX(p) >= p.lo && noseX(p) <= p.hi);
    return c ? noseX(c) : null;
  }
  /** Its distance from the Sun line in the terminator plane, R_M: the conic's radius at x = 0, or the quadric's along u. */
  function terminator(surf, u = [0, 1, 0]) {
    if (surf.kind === "quadric") return qRadius(surf.q, u);
    const c = surf.pieces.find(p => p.lo <= 0 && 0 <= p.hi);
    return c ? terminatorRho(c) : null;
  }

  // ───────────────────────── Phobos and Deimos: Horizons states, flown between ─────────────────────────
  let DATA = null, loading = null;
  function load(url) {
    if (DATA) return Promise.resolve(true);
    if (!loading) loading = fetch(url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(d => { DATA = d; LOCAL = null; return true; }).catch(e => { loading = null; throw e; });
    return loading;
  }
  const MOONS = ["phobos", "deimos"];
  // mean radii, km (Phobos 13.1 × 11.1 × 9.3, Deimos 7.8 × 6.0 × 5.1: JPL), and the app's step for each, s
  const MOON = { phobos: { name: "Phobos", radius: 11.1, h: 60 }, deimos: { name: "Deimos", radius: 6.2, h: 240 } };
  const jdMs = (jd) => Math.round((jd - 2440587.5) * 86400) * 1000;
  /** The table's reach, ms: [first, last]. */
  function coverage() { if (!DATA) return null; const M = DATA.moons, n = M.phobos.length / 6; return [jdMs(M.jd0), jdMs(M.jd0 + (n - 1) * M.step)]; }
  const sunFromMars = (ms) => scl(planet("mars", ms), -AU_KM);
  /** Mars's spin about `center` for the moons' flight: the pole P and the node axes n, q (ecliptic J2000), and the prime
   *  meridian's angle there, turning 350.891982443297° a day. */
  function spin(center) {
    const A = iau(center), ra = A.ra * DEG, dec = A.dec * DEG, p = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
    const n = unit(cross([0, 0, 1], p));
    return { center, w0: A.w * DEG, P: eclFromEq(p), n: eclFromEq(n), q: eclFromEq(cross(p, n)) };
  }
  // Mars's gravity to degree 4: JPL's field JGMRO_120F (Konopliv, Park & Folkner 2016, Icarus 274, 253; PDS Geosciences
  // Node, jgmro_120f_sha.tab), normalized coefficients [n, m, C, S] at R 3396 km, made unnormalized here.
  const FIELD = [[2, 0, -8.750219819894e-4, 0], [2, 1, 3.754637e-10, 2.200086e-11], [2, 2, -8.463283575906e-5, 4.893975901192e-5],
    [3, 0, -1.18968548726e-5, 0], [3, 1, 3.805070105539e-6, 2.517710405987e-5], [3, 2, -1.594738626409e-5, 8.36245154546e-6], [3, 3, 3.505644651229e-5, 2.55711275467e-5],
    [4, 0, 5.1292150564e-6, 0], [4, 1, 4.216416368125e-6, 3.763251825902e-6], [4, 2, -9.531112908306e-7, -8.980789337637e-6], [4, 3, 6.456844720034e-6, -1.938065614944e-7], [4, 4, 3.081489655654e-7, -1.287306073431e-5]]
    .map(([n, m, C, S]) => { const f = (k) => { let v = 1; for (let i = 2; i <= k; i++) v *= i; return v; }, N = Math.sqrt((m ? 2 : 1) * (2 * n + 1) * f(n - m) / f(n + m)); return [n, m, C * N, S * N]; });
  const VN = 6, VV = new Float64Array(VN * VN), WW = new Float64Array(VN * VN);
  /** d/dt of (r km, v km/s) about Mars's center, ecliptic J2000: Mars's mass, its gravity field to degree 4 in the turning
   *  body frame (Cunningham's recursion, as in Montenbruck & Gill 2000, §3.2), and the Sun's pull as felt about Mars. */
  function rate(y, ms, G) {
    const x = y[0], yy = y[1], z = y[2], r2 = x * x + yy * yy + z * z, r = Math.sqrt(r2), r3 = r2 * r, P = G.P;
    const w = G.w0 + 350.891982443297 * DEG * (ms - G.center) / 864e5, cw = Math.cos(w), sw = Math.sin(w);
    const X0 = G.n[0] * cw + G.q[0] * sw, X1 = G.n[1] * cw + G.q[1] * sw, X2 = G.n[2] * cw + G.q[2] * sw;
    const Y0 = P[1] * X2 - P[2] * X1, Y1 = P[2] * X0 - P[0] * X2, Y2 = P[0] * X1 - P[1] * X0;
    const R = R_J2, u = (x * X0 + yy * X1 + z * X2) * R / r2, v = (x * Y0 + yy * Y1 + z * Y2) * R / r2, t = (x * P[0] + yy * P[1] + z * P[2]) * R / r2, q = R * R / r2;
    VV[0] = R / r; WW[0] = 0;
    for (let m = 0; m < VN; m++) {
      const d = m * VN + m;
      if (m) { const e = (m - 1) * VN + m - 1, k = 2 * m - 1; VV[d] = k * (u * VV[e] - v * WW[e]); WW[d] = k * (u * WW[e] + v * VV[e]); }
      if (m + 1 < VN) { VV[d + VN] = (2 * m + 1) * t * VV[d]; WW[d + VN] = (2 * m + 1) * t * WW[d]; }
      for (let n = m + 2; n < VN; n++) { const i = n * VN + m, a1 = (2 * n - 1) / (n - m) * t, a2 = (n + m - 1) / (n - m) * q; VV[i] = a1 * VV[i - VN] - a2 * VV[i - 2 * VN]; WW[i] = a1 * WW[i - VN] - a2 * WW[i - 2 * VN]; }
    }
    let gx = 0, gy = 0, gz = 0;                              // in the body frame, in units of μ/R²
    for (const [n, m, C, S] of FIELD) {
      const i = (n + 1) * VN + m;
      if (!m) { gx -= C * VV[i + 1]; gy -= C * WW[i + 1]; }
      else {
        const k = (n - m + 2) * (n - m + 1);
        gx += 0.5 * (-C * VV[i + 1] - S * WW[i + 1] + k * (C * VV[i - 1] + S * WW[i - 1]));
        gy += 0.5 * (-C * WW[i + 1] + S * VV[i + 1] + k * (-C * WW[i - 1] + S * VV[i - 1]));
      }
      gz += (n - m + 1) * (-C * VV[i] - S * WW[i]);
    }
    const g = MU / (R * R), c = -MU / r3; gx *= g; gy *= g; gz *= g;
    const s = sunFromMars(ms), d = [s[0] - x, s[1] - yy, s[2] - z], d3 = len(d) ** 3, s3 = len(s) ** 3;
    return [y[3], y[4], y[5], c * x + gx * X0 + gy * Y0 + gz * P[0] + GM_SUN * (d[0] / d3 - s[0] / s3), c * yy + gx * X1 + gy * Y1 + gz * P[1] + GM_SUN * (d[1] / d3 - s[1] / s3), c * z + gx * X2 + gy * Y2 + gz * P[2] + GM_SUN * (d[2] / d3 - s[2] / s3)];
  }
  function rk4(y, ms, h, G) {                              // h in seconds, either sign
    const mix = (k, f) => y.map((v, i) => v + f * k[i]);
    const k1 = rate(y, ms, G), k2 = rate(mix(k1, h / 2), ms + h * 500, G), k3 = rate(mix(k2, h / 2), ms + h * 500, G), k4 = rate(mix(k3, h), ms + h * 1000, G);
    return y.map((v, i) => v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }
  /** A state y (km, km/s) at t flown to each time of `times` (ms, in order away from t), in steps of at most h s;
   *  the states in that order. */
  function flyThrough(y, t, times, G, h) {
    const out = [];
    for (const to of times) {
      const dir = Math.sign(to - t);
      while (dir && (to - t) * dir > 0) { const s = dir * Math.min(h, Math.abs(to - t) / 1000); y = rk4(y, t, s, G); t += s * 1000; }
      out.push(y);
    }
    return out;
  }
  const hermite =(p0, v0, p1, v1, dt, u) => {             // position and velocity between two states dt seconds apart
    const u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    const g00 = (6 * u2 - 6 * u) / dt, g10 = 3 * u2 - 4 * u + 1, g01 = -g00, g11 = 3 * u2 - 2 * u;
    return { r: [0, 1, 2].map(k => h00 * p0[k] + h10 * dt * v0[k] + h01 * p1[k] + h11 * dt * v1[k]), v: [0, 1, 2].map(k => g00 * p0[k] + g10 * v0[k] + g01 * p1[k] + g11 * v1[k]) };
  };
  const NODE = 600, SPAN = 6 * 3600;                       // each moon's track: a state every 10 min, six hours either side
  let LOCAL = null;
  /** The moons' tracks about `ms`, built once and kept while `ms` stays within three hours of their center. */
  function local(ms) {
    if (!DATA) return null;
    if (LOCAL && Math.abs(ms - LOCAL.center) <= 3 * 3600e3) return LOCAL;
    const center = Math.round(ms / 3600e3) * 3600e3, cov = coverage(), M = DATA.moons, n = M.phobos.length / 6, P = spin(center);
    const L = { center, t0: center - SPAN * 1000, tracks: {} };
    if (center >= cov[0] - M.step * 864e5 / 2 && center <= cov[1] + M.step * 864e5 / 2) {
      const k = clamp(Math.round(((center / 864e5 + 2440587.5) - M.jd0) / M.step), 0, n - 1);
      for (const m of MOONS) {
        let y = M[m].slice(6 * k, 6 * k + 6), t = jdMs(M.jd0 + k * M.step);
        const h = MOON[m].h, fly = (to) => { const dir = Math.sign(to - t); while (dir && (to - t) * dir > 0) { const s = dir * Math.min(h, Math.abs(to - t) / 1000); y = rk4(y, t, s, P); t += s * 1000; } };
        fly(L.t0);
        const count = Math.round(2 * SPAN / NODE) + 1, out = new Float64Array(count * 6);
        for (let i = 0; i < count; i++) { out.set(y, 6 * i); if (i < count - 1) fly(t + NODE * 1000); }
        L.tracks[m] = out;
      }
    }
    LOCAL = L;
    return L;
  }
  /** A moon's position (km) and velocity (km/s) about Mars's center, ecliptic J2000; null outside the table. */
  function moon(name, ms) {
    const L = local(ms), S = L && L.tracks[name];
    if (!S) return null;
    const f = (ms - L.t0) / (NODE * 1000), k = Math.floor(f), count = S.length / 6;
    if (k < 0 || k >= count - 1) return null;
    const a = 6 * k, b = a + 6;
    return hermite([S[a], S[a + 1], S[a + 2]], [S[a + 3], S[a + 4], S[a + 5]], [S[b], S[b + 1], S[b + 2]], [S[b + 3], S[b + 4], S[b + 5]], NODE, f - k);
  }
  /** The osculating ellipse through a state about Mars, km; [] when the state is not bound. */
  function ellipse(r, v, n = 240) {
    const rm = len(r), energy = dot(v, v) / 2 - MU / rm;
    if (!(energy < 0)) return [];
    const a = -MU / (2 * energy), h = cross(r, v), ev = sub(scl(cross(v, h), 1 / MU), scl(r, 1 / rm)), e = len(ev);
    const p = e > 1e-10 ? scl(ev, 1 / e) : scl(r, 1 / rm), q = cross(unit(h), p), b = a * Math.sqrt(Math.max(0, 1 - e * e));
    return Array.from({ length: n + 1 }, (_, k) => { const E = TAU * k / n; return add(scl(p, a * (Math.cos(E) - e)), scl(q, b * Math.sin(E))); });
  }

  // ───────────────────────── MAVEN: SPICE positions from its key parameters (CDAWeb) ─────────────────────────
  // Mars orbit insertion 2014-09-22 02:24 UTC; CDAWeb's key parameters end 2025-12-05 23:59:52, and the spacecraft was lost
  // on 2025-12-06 (Helios's MarsSystemClient.missionSpan)
  const MAVEN_ARRIVED = Date.UTC(2014, 8, 22, 2, 24), MAVEN_LOST = Date.UTC(2025, 11, 6);
  const GAP_MS = 90e3;                                     // samples further apart than this are not joined
  const MV = { key: null, state: "idle", t: [], p: [], alt: [], period: null };
  /** MAVEN's positions over [a, b] (ms) through `fetcher(a, b)` → { n, t: [ms], cols: [x, y, z (km, MSO), altitude (km)] }.
   *  Calls `done` when the answer is in. */
  function loadMaven(fetcher, a, b, done) {
    const key = `${a}|${b}`;
    if (MV.key === key || typeof fetcher !== "function") return;
    MV.key = key; MV.t = []; MV.p = []; MV.alt = []; MV.period = null;
    const lo = Math.max(a, MAVEN_ARRIVED), hi = Math.min(b, MAVEN_LOST);
    if (!(hi - lo > 60e3)) { MV.state = "none"; return; }
    MV.state = "loading";
    fetcher(lo, hi).then((r) => {
      if (MV.key !== key) return;
      for (let i = 0; i < r.n; i++) {
        const p = [r.cols[0][i], r.cols[1][i], r.cols[2][i]], alt = r.cols[3] ? r.cols[3][i] : NaN;
        if (!p.every(isFinite) || !(len(p) > 3000 && len(p) < 60000) || (MV.t.length && r.t[i] <= MV.t[MV.t.length - 1])) continue;
        MV.t.push(r.t[i]); MV.p.push(p); MV.alt.push(isFinite(alt) && alt > -100 && alt < 1e5 ? alt : NaN);
      }
      MV.period = orbitPeriod();
      MV.state = MV.t.length ? "ready" : "none";
    }).catch(() => { if (MV.key === key) MV.state = "failed"; }).then(() => { if (MV.key === key && done) done(); });
  }
  /** MAVEN's orbital period, ms: the median time between periapses (altitude minima under 1500 km, each the lowest within
   *  40 minutes either side); else from the orbit's energy at the middle sample (velocity over ±5 minutes). */
  function orbitPeriod() {
    const T = MV.t, A = MV.alt.map((h, i) => (isFinite(h) ? h : len(MV.p[i]) - RM)), peri = [];
    for (let i = 0; i < T.length; i++) {
      if (!(A[i] < 1500)) continue;
      let low = true;
      for (let j = i - 1; j >= 0 && T[i] - T[j] < 40 * 60e3 && low; j--) if (A[j] < A[i]) low = false;
      for (let j = i + 1; j < T.length && T[j] - T[i] < 40 * 60e3 && low; j++) if (A[j] <= A[i]) low = false;
      if (low && (!peri.length || T[i] - peri[peri.length - 1] > 60 * 60e3)) peri.push(T[i]);
    }
    if (peri.length >= 2) { const d = peri.slice(1).map((t, i) => t - peri[i]).sort((x, y) => x - y); return d[d.length >> 1]; }
    const m = T.length >> 1, j0 = T.findIndex(t => t >= T[m] - 300e3), j1 = T.findIndex(t => t >= T[m] + 300e3);
    if (j0 < 0 || j1 < 0 || j1 <= j0) return null;
    const v = scl(sub(MV.p[j1], MV.p[j0]), 1000 / (T[j1] - T[j0])), r = MV.p[m], energy = dot(v, v) / 2 - MU / len(r);
    return energy < 0 ? TAU * Math.sqrt((-MU / (2 * energy)) ** 3 / MU) * 1000 : null;
  }
  /** MAVEN at ms: its MSO position (km) and altitude above the areoid (km, or null), interpolated between samples no more
   *  than 90 s apart; null where there is no sample. */
  function maven(ms) {
    const T = MV.t;
    if (MV.state !== "ready" || ms < T[0] || ms > T[T.length - 1]) return null;
    let a = 0, b = T.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (T[m] <= ms) a = m; else b = m; }
    if (T[b] - T[a] > GAP_MS) return null;
    const f = T[b] > T[a] ? (ms - T[a]) / (T[b] - T[a]) : 0, p = add(MV.p[a], scl(sub(MV.p[b], MV.p[a]), f)), h = MV.alt[a] + (MV.alt[b] - MV.alt[a]) * f;
    return { pos: p, alt: isFinite(h) ? h : null };
  }
  /** The measured path over one orbit centered on ms (four hours when the period is unknown), MSO R_M, in runs split
   *  where the samples stop. */
  function mavenOrbit(ms) {
    if (MV.state !== "ready") return [];
    const half = (MV.period || 4 * 3600e3) / 2, runs = [];
    let run = [], last = null;
    for (let i = 0; i < MV.t.length; i++) {
      const t = MV.t[i];
      if (t < ms - half || t > ms + half) continue;
      if (last !== null && t - last > GAP_MS) { if (run.length > 1) runs.push(run); run = []; }
      run.push(scl(MV.p[i], 1 / RM)); last = t;
    }
    if (run.length > 1) runs.push(run);
    return runs;
  }
  /** Why MAVEN is not drawn at ms, in a sentence; null while it is. */
  function mavenAbsence(ms) {
    if (ms < MAVEN_ARRIVED) return "MAVEN reached Mars on 2014-09-22.";
    if (ms >= MAVEN_LOST) return "MAVEN was lost on 2025-12-06. It is not drawn after that day.";
    if (MV.state === "idle" || MV.state === "loading") return "Loading MAVEN's position from CDAWeb…";
    if (MV.state === "failed") return "CDAWeb did not answer for MAVEN's position.";
    if (MV.state === "none" || !maven(ms)) return "No MAVEN position on CDAWeb for this moment.";
    return null;
  }

  // ───────────────────────── MRO: Horizons states every 6 hours, bundled, flown between ─────────────────────────
  // assets/data/mro/ (tools/mro_data.js): one file a year, read when the page's moment needs it. Between two states 6 h
  // apart, MRO is flown from each under Mars's gravity to degree 4 and the Sun, and the two flights are blended (a
  // smoothstep in time). That is within 3 km of Horizons' own 5-minute states on the seven days tools/mars_check.js holds,
  // under a pixel at any zoom. The 3 km say how well the page flies between the states it was given, not how well MRO's
  // orbit is known. Past MRO Navigation's latest fit (index.json's predictedAfter) the states are its prediction, and a
  // later table moves them: 2026-12-21's were up to 23 km from 2026-12-25's. How far off a prediction is, is not known here.
  // Helios asks Horizons for 10-minute states instead (MarsSystemClient.mro); a page cannot.
  const MRO_ARRIVED = Date.UTC(2006, 2, 10, 21, 24);     // Mars orbit insertion, 2006-03-10 21:24 UTC (NASA)
  const MRO_STEP = 6 * 3600e3, MRO_NODE = 120, MRO_SPAN = 6 * 3600, MRO_H = 20;
  const MR = { base: null, index: null, state: "idle", years: {}, tracks: [] };
  // who is told when a table or a traverse arrives (the view and any open Mars window)
  const LISTEN = new Set(), changed = () => { for (const f of LISTEN) f(); };
  const indexOf = (d) => ({ first: Date.parse(d.first.replace(" ", "T") + "Z"), last: Date.parse(d.last.replace(" ", "T") + "Z"),
                            predicted: d.predictedAfter ? Date.parse(d.predictedAfter + "T00:00Z") : null, years: d.years,
                            read: d.read || null, digests: d.digests || {} });
  /** Reads assets/data/mro/index.json once, from `base` (the folder's URL, ending in "/"), asking the server whether the
   *  browser's copy still holds; onChange's listeners hear when each table arrives. */
  function loadMro(base) {
    if (MR.state !== "idle" || !base) return;
    MR.base = base; MR.state = "loading";
    fetch(`${base}index.json`, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { MR.index = indexOf(d); MR.state = "ready"; })
      .catch(() => { MR.state = "failed"; })
      .then(changed);
  }
  /** The table's year y: its states, or null while it loads (asked for once). */
  function mroYear(y) {
    const Y = MR.years[y];
    if (Y && Y.s) return Y;
    if (!Y && MR.index && MR.base && MR.index.years.includes(y)) {
      MR.years[y] = { loading: true };
      // the file's digest in its address: a table that was read again is fetched afresh, not taken from the browser's cache,
      // also where it ends on the same day as before. (An index without digests: the table's end.)
      fetch(`${MR.base}${y}.json?v=${MR.index.digests[y] || MR.index.last / 3600e3}`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
        .then((d) => { MR.years[y] = { ms0: jdMs(d.jd0), step: d.step * 864e5, s: d.s }; MR.tracks = []; })
        .catch(() => { MR.years[y] = { failed: true }; })
        .then(changed);
    }
    return null;
  }
  /** The table's state at a node (a multiple of 6 h): from the file of its year, or of the year before for 1 January. */
  function mroNode(t) {
    const y = new Date(t).getUTCFullYear();
    for (const yy of [y, y - 1]) {
      const Y = mroYear(yy);
      if (!Y) { if (MR.index && MR.index.years.includes(yy)) return null; continue; }   // still loading (or failed): not the year before's
      const i = Math.round((t - Y.ms0) / Y.step), n = Y.s.length / 6;
      if (i >= 0 && i < n && Math.abs(Y.ms0 + i * Y.step - t) < 1000) return Y.s.slice(6 * i, 6 * i + 6);
    }
    return null;
  }
  /** MRO's track about ms: a state every 2 minutes for six hours either side (as far as the table reaches), used while ms
   *  stays within three hours of its center. The last four are kept, so a pinned window and the time bar's view do not
   *  each throw out the other's. Null while a table it needs loads, or outside the table. */
  function mroLocal(ms) {
    const I = MR.index;
    if (!I || !(ms >= I.first && ms <= I.last)) return null;
    const had = MR.tracks.find(t => Math.abs(ms - t.center) <= 3 * 3600e3);
    if (had) return had;
    const center = Math.round(ms / 3600e3) * 3600e3, t0 = Math.max(center - MRO_SPAN * 1000, I.first), t1 = Math.min(center + MRO_SPAN * 1000, I.last);
    const a0 = Math.floor(t0 / MRO_STEP) * MRO_STEP, b0 = Math.ceil(t1 / MRO_STEP) * MRO_STEP, nodes = [];
    for (let t = a0; t <= b0; t += MRO_STEP) { const s = mroNode(t); if (!s) return null; nodes.push(s); }
    const G = spin(center), count = Math.floor((t1 - t0) / (MRO_NODE * 1000)) + 1, out = new Float64Array(count * 6);
    if (nodes.length === 1) return null;
    for (let k = 0; k + 1 < nodes.length; k++) {
      const a = a0 + k * MRO_STEP, b = a + MRO_STEP, idx = [];
      for (let i = Math.max(0, Math.ceil((a - t0) / (MRO_NODE * 1000))); i < count; i++) { const t = t0 + i * MRO_NODE * 1000; if (t > b) break; if (t >= a) idx.push(i); }
      if (!idx.length) continue;
      const times = idx.map(i => t0 + i * MRO_NODE * 1000);
      const fwd = flyThrough(nodes[k], a, times, G, MRO_H), back = flyThrough(nodes[k + 1], b, times.slice().reverse(), G, MRO_H).reverse();
      idx.forEach((i, j) => {
        const u = (times[j] - a) / MRO_STEP, w = u * u * (3 - 2 * u);
        for (let c = 0; c < 6; c++) out[6 * i + c] = (1 - w) * fwd[j][c] + w * back[j][c];
      });
    }
    const track = { center, t0, count, s: out };
    MR.tracks = [track, ...MR.tracks].slice(0, 4);
    return track;
  }
  /** MRO's position (km) and velocity (km/s) about Mars's center, ecliptic J2000; null where there is none. */
  function mro(ms) {
    if (ms < MRO_ARRIVED) return null;
    const L = mroLocal(ms);
    if (!L || L.count < 2) return null;
    const f = (ms - L.t0) / (MRO_NODE * 1000), k = Math.min(Math.floor(f), L.count - 2), S = L.s;
    if (k < 0 || f > L.count - 1) return null;
    const a = 6 * k, b = a + 6;
    return hermite([S[a], S[a + 1], S[a + 2]], [S[a + 3], S[a + 4], S[a + 5]], [S[b], S[b + 1], S[b + 2]], [S[b + 3], S[b + 4], S[b + 5]], MRO_NODE, f - k);
  }
  /** What MRO's position at ms rests on, by the 6-hour states it is computed from (at a state's own second, that one):
   *  "fit", before the prediction starts; "prediction", at or after it; "mixed", from one of each; "unknown", when the
   *  table names no start inside itself. Horizons gives the start as a day: the whole day counts as predicted. Null
   *  outside the table. */
  function mroStatus(ms) {
    const I = MR.index;
    if (!I || !(ms >= I.first && ms <= I.last)) return null;
    const cut = I.predicted, t = Math.round(ms / 1000) * 1000, a = Math.floor(t / MRO_STEP) * MRO_STEP, b = t === a ? a : a + MRO_STEP;
    if (!(cut >= I.first && cut <= I.last)) return "unknown";
    return b < cut ? "fit" : a < cut ? "mixed" : "prediction";
  }
  /** The same in words, for the marker and the window (tag), the card, and their tooltips (tip); null for a fit. */
  function mroSaid(ms) {
    const S = { mixed: ["partly predicted", "MRO's orbit in these six hours is partly JPL's prediction."],
                prediction: ["predicted", "MRO's orbit at this moment is JPL's prediction."],
                unknown: ["prediction status unknown", "The page's MRO table does not say where JPL's prediction starts."] }[mroStatus(ms)];
    if (!S) return null;
    const I = MR.index, day = mroStatus(ms) === "unknown" ? null : new Date(I.predicted).toISOString().slice(0, 10);
    return { tag: S[0], card: S[1], tip: [day && `JPL's prediction starts on ${day}.`, I.read && `The page's table was read from JPL Horizons on ${I.read}.`, "How far off a prediction is, is not known."].filter(Boolean).join(" ") };
  }
  /** Why MRO is not drawn at ms, in a sentence; null while it is. */
  function mroAbsence(ms) {
    if (ms < MRO_ARRIVED) return "MRO reached Mars on 2006-03-10.";
    if (MR.state === "failed") return "MRO's orbit table could not be loaded.";
    if (!MR.index) return "Loading MRO's orbit…";
    if (ms < MR.index.first) return "The page's MRO table starts on 2006-03-11.";
    if (ms > MR.index.last) return `The page's MRO table ends on ${new Date(MR.index.last).toISOString().slice(0, 10)}. Helios asks JPL Horizons directly.`;
    const y = new Date(ms).getUTCFullYear();
    if ((MR.years[y] && MR.years[y].failed) || (MR.years[y - 1] && MR.years[y - 1].failed)) return "MRO's orbit table could not be loaded.";
    return mro(ms) ? null : "Loading MRO's orbit…";
  }

  // ───────────────────────── Tianwen-1 (Helios's TianwenMOMAG, from the MOMAG day files themselves) ─────────────────────────
  // assets/data/tianwen1/ (tools/tianwen_data.js) is derived from the positions in the Tianwen-1/MOMAG team's data files
  // (University of Science and Technology of China): for each day they released, the orbit under the forces above that
  // passes through the positions at the start of that day and of the next. The last day before a gap ends at its file's
  // last position: an orbit is not drawn on past the positions it rests on. It is not the team's product, and the page
  // says where it comes from wherever it draws it.
  const TW_ARRIVED = Date.UTC(2021, 1, 10, 11, 52);         // Mars orbit insertion, 2021-02-10 11:52 UTC (CNSA)
  const TW_NODE = 300, TW_H = 60;                           // each day's track: a state every 5 min, flown in 60 s steps as fitted
  const TW = { base: null, index: null, state: "idle", years: {}, tracks: [] };
  // index.json also lists the days the team's archive lists but no orbit came from (noPositions, unfit, and the spans
  // empty and notServed), so the card can say why; a day in a gap and in none of them is not listed. off: the days whose
  // orbit is known to be more than 10 km from the positions in the day's file, and the largest distance, km
  const dayOf = (s) => Date.parse(`${s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s}T00:00:00Z`);
  const twIndex = (d) => ({ first: Date.parse(d.first.replace(" ", "T") + "Z"), last: Date.parse(d.last.replace(" ", "T") + "Z"), years: d.years,
                            lastDay: d.lastDay || null, version: d.version || null, read: d.read || null,
                            noPositions: new Set((d.noPositions || []).map(dayOf)), unfit: new Set((d.unfit || []).map(dayOf)),
                            empty: (d.empty || []).map(([a, b]) => [dayOf(a), dayOf(b)]), notServed: (d.notServed || []).map(([a, b]) => [dayOf(a), dayOf(b)]),
                            off: new Map(Object.entries(d.off || {}).map(([k, km]) => [dayOf(k), km])) });
  // from: the rows that begin before their state (the first after each gap, flown back to the day's first positions)
  const twTable = (d) => ({ t0: d.t0, t: d.t, end: d.end, s: d.s, ok: d.ok, from: new Map(d.from || []) });
  /** Reads assets/data/tianwen1/index.json once, from `base` (the folder's URL, ending in "/"), as loadMro. */
  function loadTianwen(base) {
    if (TW.state !== "idle" || !base) return;
    TW.base = base; TW.state = "loading";
    fetch(`${base}index.json`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { TW.index = twIndex(d); TW.state = "ready"; })
      .catch(() => { TW.state = "failed"; })
      .then(changed);
  }
  function twYear(y) {
    const Y = TW.years[y];
    if (Y && Y.s) return Y;
    if (!Y && TW.index && TW.base && TW.index.years.includes(y)) {
      TW.years[y] = { loading: true };
      fetch(`${TW.base}${y}.json?v=${TW.index.version || TW.index.last / 60e3}`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
        .then((d) => { TW.years[y] = twTable(d); }).catch(() => { TW.years[y] = { failed: true }; }).then(changed);
    }
    return null;
  }
  /** The day's orbit that holds ms: { Y, k } (row k of its year's table), or null. A day's orbit starts minutes after
   *  00 UT (or at its first positions, after a gap), so the first minutes of 1 January are in the year before's table. */
  function twDay(ms) {
    if (!TW.index || !(ms >= TW.index.first && ms <= TW.index.last)) return null;
    const y = new Date(ms).getUTCFullYear();
    for (const yy of [y, y - 1]) {
      const Y = twYear(yy);
      if (!Y) { if (TW.index.years.includes(yy)) return null; continue; }
      let lo = 0, hi = Y.t.length - 1, k = -1;
      const q = (ms - Y.t0) / 1000;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (Y.t[m] <= q) { k = m; lo = m + 1; } else hi = m - 1; }
      const f = Y.from.get(k + 1);
      if (f != null && q >= f) return { Y, k: k + 1 };
      if (k >= 0) return q <= Y.end[k] ? { Y, k } : null;
    }
    return null;
  }
  /** Tianwen-1's position (km) and velocity (km/s) about Mars's center, ecliptic J2000; null where there is none. */
  function tianwen(ms) {
    const D = twDay(ms);
    if (!D || !D.Y.ok[D.k]) return null;
    const a = D.Y.t0 + D.Y.t[D.k] * 1000, b = D.Y.t0 + D.Y.end[D.k] * 1000, f0 = D.Y.from.get(D.k), a0 = f0 != null ? D.Y.t0 + f0 * 1000 : a;
    let T = TW.tracks.find(t => t.a === a);
    if (!T) {
      // nodes from a0: those before the state flown back from it, the rest on
      const n = Math.max(1, Math.ceil((b - a0) / 1000 / TW_NODE)), dt = (b - a0) / n, times = Array.from({ length: n + 1 }, (_, i) => a0 + i * dt);
      const y = D.Y.s.slice(6 * D.k, 6 * D.k + 6), G = spin(a), early = times.filter(t => t < a);
      T = { a, a0, dt, n, s: [...flyThrough(y, a, early.slice().reverse(), G, TW_H).reverse(), ...flyThrough(y, a, times.slice(early.length), G, TW_H)] };
      TW.tracks = [T, ...TW.tracks].slice(0, 4);
    }
    const f = (ms - T.a0) / T.dt, i = Math.min(Math.floor(f), T.n - 1), p = T.s[i], q = T.s[i + 1];
    return hermite(p.slice(0, 3), p.slice(3), q.slice(0, 3), q.slice(3), T.dt / 1000, f - i);
  }
  /** How far off Tianwen-1's orbit is known to be on ms's UTC day, in words; null where it is not known to be over 10 km. */
  const tianwenOff = (ms) => { const km = TW.index ? TW.index.off.get(Math.floor(ms / 864e5) * 864e5) : null; return km ? `up to ${km} km off on this day` : null; };
  /** Why Tianwen-1 is not drawn at ms, in a sentence; null while it is. */
  function tianwenAbsence(ms) {
    if (ms < TW_ARRIVED) return "Tianwen-1 reached Mars on 2021-02-10.";
    if (TW.state === "failed") return "Tianwen-1's orbit table could not be loaded.";
    if (!TW.index) return "Loading Tianwen-1's orbit…";
    const I = TW.index, day = (t) => new Date(t).toISOString().slice(0, 10), d0 = Math.floor(ms / 864e5) * 864e5;
    const inSpans = (list) => list.some(([a, b]) => d0 >= a && d0 <= b);
    if (ms < I.first) return `Tianwen-1's public positions begin on ${day(I.first)}.`;
    if (ms > I.last || (ms === I.last && !tianwen(ms))) {
      // the empty spans by their dates: what is known of the days after them (or between) is not
      const later = I.empty.filter(([, b]) => b > I.last).map(([a, b]) => (a === b ? day(a) : `${day(a)} to ${day(b)}`));
      return `The page's Tianwen-1 orbits end on ${I.lastDay || day(I.last - 1)}.${later.length && I.read ? ` MOMAG's files for ${later.join(" and ")} arrive empty (checked ${I.read}).` : ""}`;
    }
    if (tianwen(ms)) return null;
    const y = new Date(ms).getUTCFullYear(), D = twDay(ms), Y = TW.years[y];
    if (D) return "Tianwen-1 is left out on this day: its positions do not fit one orbit.";
    // before year y's first row, ms is in the year before's table
    const first = Y && Y.s ? Y.t0 + (Y.from.has(0) ? Y.from.get(0) : Y.t[0]) * 1000 : null;
    for (const yy of !I.years.includes(y) || (first != null && ms < first) ? [y, y - 1] : [y]) {
      if (TW.years[yy] && TW.years[yy].failed) return "Tianwen-1's orbit table could not be loaded.";
      if (TW.years[yy] && TW.years[yy].loading) return "Loading Tianwen-1's orbit…";
    }
    if (I.noPositions.has(d0)) return "Tianwen-1 is left out on this day: the start of its MOMAG file has too few positions for an orbit.";
    if (I.unfit.has(d0)) return "Tianwen-1 is left out on this day: its positions do not fit one orbit.";
    if (inSpans(I.empty)) return "The MOMAG archive lists this day, but its file arrives empty.";
    if (inSpans(I.notServed)) return "The MOMAG archive lists this day, but does not send its file.";
    // a day before a gap: its orbit ends at its file's last position. A day whose file begins later in the day: its orbit
    // starts there
    if (Y && Y.s) {
      const q = (ms - Y.t0) / 1000, k = Y.t.findIndex(t => t > q), p = (k < 0 ? Y.t.length : k) - 1, e = p < 0 ? null : Y.t0 + Y.end[p] * 1000;
      if (e != null && e < ms && e > d0) return `MOMAG's positions stop at ${new Date(e).toISOString().slice(11, 16)} UTC on this day.`;
      const b = k < 0 ? null : Y.t0 + (Y.from.has(k) ? Y.from.get(k) : Y.t[k]) * 1000;
      if (b != null && b - d0 < 864e5) return `Tianwen-1's positions in MOMAG's file for this day begin at ${new Date(b).toISOString().slice(11, 16)} UTC.`;
    }
    return "The MOMAG team has no file for this day.";
  }

  // ───────────────────────── the rovers (Helios's MarsTime, MarsRover, MarsRoverClient) ─────────────────────────
  /** Mars Sol Date at a UT instant (Allison & McEwen 2000, Planet. Space Sci. 48, 215: Mars24, eqs. C-2 and C-3). */
  const msd = (ms) => ((ms + ttMinusUtc(ms) * 1000) / 864e5 + 2440587.5 - 2405522.0028779) / 1.0274912517;
  // touchdown (spacecraft event time, UTC: sol 0 of each mission clock) and the landing site's east longitude (the
  // clock's LMST meridian), NASA's MMGIS traverse, and the colors Helios draws them in (MarsScene.roverColor). known: the
  // first and last sol and the number of positions of NASA's file when it was read for this version; a first load that
  // brings less came incomplete
  const ROVERS = {
    perseverance: { key: "perseverance", name: "Perseverance", site: "Jezero crater", landing: Date.UTC(2021, 1, 18, 20, 43, 49), lon: 77.4508, lat: 18.4446, color: 0x5CE1E6,
                    traverse: "https://mars.nasa.gov/mmgis-maps/M20/Layers/json/M20_waypoints.json", known: { first: 13, last: 2072, n: 712, read: "2026-12-25" } },
    curiosity: { key: "curiosity", name: "Curiosity", site: "Gale crater", landing: Date.UTC(2012, 7, 6, 5, 17, 57), lon: 137.4417, lat: -4.5895, color: 0xFFC061,
                 traverse: "https://mars.nasa.gov/mmgis-maps/MSL/Layers/json/MSL_waypoints.json", known: { first: 3, last: 5109, n: 1400, read: "2026-12-25" } },
  };
  const localMsd = (ms, lon) => msd(ms) + lon / 360;
  /** The rover's mission sol at ms; null before landing. */
  function sol(key, ms) {
    const R = ROVERS[key];
    if (!R || !(ms >= R.landing)) return null;
    return Math.floor(localMsd(ms, R.lon)) - Math.floor(localMsd(R.landing, R.lon));
  }
  /** Local mean solar time at the landing meridian, "HH:MM". */
  function lmst(key, ms) {
    const x = localMsd(ms, ROVERS[key].lon), h = (x - Math.floor(x)) * 24;
    return `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.floor((h * 60) % 60)).padStart(2, "0")}`;
  }
  // Each rover's route, two things apart. held: the route in use, { w (its positions), bad (rows without a usable one), at
  // (when it was fetched, ms), from ("net", or "copy": kept in this browser), whole (false for a part) }. state: how the
  // last request went, "idle", "loading", "good", "failed", "empty" or "incomplete"; trouble: what was wrong with the last
  // one that brought no good route, until one does; next: when it may be asked for again; odd: the last file that lacked
  // something, to know it by if it comes again; most: the first and last sol and the number of positions of the last whole
  // route, null before there is one (then ROVERS' known)
  const newRoute = () => ({ held: null, state: "idle", trouble: null, next: 0, fails: 0, odd: null, most: null, clock: 0 });
  const TR = { perseverance: newRoute(), curiosity: newRoute() };
  /** Parses an MMGIS waypoints file: each localization's sol, planetocentric latitude, east longitude and distance driven
   *  so far (m), by sol. A localization made in mid-drive has 0 for the distance: null, once the rover has driven. */
  const parseTraverse = (d) => (d && Array.isArray(d.features) ? d.features : []).map(x => x && x.properties)
    .filter(p => p && Number.isFinite(p.sol) && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90)
    .map(p => ({ sol: p.sol, lat: p.lat, lon: p.lon, dist: Number.isFinite(p.dist_total_m) ? p.dist_total_m : null })).sort((a, b) => a.sol - b.sol)
    .map((p, i, all) => (p.dist === 0 && all.slice(0, i).some(q => q.dist > 0) ? { ...p, dist: null } : p));
  const MINUTE = 60e3, DAY = 864e5, WAITS = [1, 2, 4, 8, 16, 30];
  /** What an answer is worth, against the route that is held and the last whole one or, before there is one, what NASA's
   *  file had when this version was made. A route only grows: a file with fewer positions, without sols that are held, or a
   *  part of one (HTTP 206) is "incomplete" and not taken; where nothing is held it is, as a part. Where the same file comes
   *  for a day, NASA may have withdrawn something: it is taken then, still as a part, so that what is missing is said and
   *  the file asked for on. One that reaches as far, with as many positions, and only lacks `lost` of the sols that are
   *  held waits the same day and is whole then. Corrected positions of the same sols are taken. */
  function judge(k, d, { from, at, status }) {
    if (!d || !Array.isArray(d.features)) throw new SyntaxError("no list of positions in it");
    const T = TR[k], H = T.held, most = T.most || ROVERS[k].known, w = parseTraverse(d), bad = d.features.length - w.length;
    if (!w.length) return { state: "empty", bad };
    const sols = new Set(w.map(p => p.sol)), print = JSON.stringify(w), part = status === 206, lost = H ? new Set(H.w.map(p => p.sol).filter(s => !sols.has(s))).size : 0;
    const short = w[0].sol > most.first || w[w.length - 1].sol < most.last || w.length < most.n, stays = !!T.odd && T.odd.print === print && at - T.odd.at >= DAY;
    const whole = !part && !short && (!lost || !H.whole || stays);
    return { state: whole ? "good" : "incomplete", print, lost: part || short ? 0 : lost, route: whole || !H || (!part && (stays || (!lost && w.length >= H.w.length))) ? { w, bad, at, from, whole } : null };
  }
  const reach = (w) => ({ first: w[0].sol, last: w[w.length - 1].sol, n: w.length });
  /** Why a request failed, in a word or two. */
  const failure = (e) => { const m = /^HTTP \d{3}/.exec((e && e.message) || ""); return m ? m[0] : e && e.name === "SyntaxError" ? "unusable answer" : "no answer"; };
  async function askRoute(k, fetcher, again) {
    const T = TR[k], R = ROVERS[k], repeat = !again && !!T.trouble;
    let past = again || !!T.trouble || !!T.held, J;          // past this browser's own copy: all but a visit's first request
    T.state = "loading"; changed();
    for (;;) {
      let got = { from: "net", at: null, status: 200 }, last = null;
      const weigh = (d) => { if (!last || last.d !== d) last = { d, J: judge(k, d, { ...got, at: got.at ?? Date.now() }) }; return last.J; };
      try {
        // the server is asked whether the browser's HTTP copy holds; after trouble, for the file itself. One try where the
        // next follows in its time
        J = weigh(await fetcher(R.traverse, `${R.name}'s traverse (NASA MMGIS)`, { again: past, cache: T.trouble ? "reload" : "no-cache", tries: repeat ? 1 : 4,
          heard: (g) => { got = g; }, worth: (d) => weigh(d).state === "good" }));
      } catch (e) { J = { state: "failed", why: failure(e) }; }
      if (J.route) T.held = J.route;
      if (J.state === "good") T.most = reach(T.held.w);      // also of a copy from this browser: it may reach past `known`
      if (J.state === "incomplete" && !(T.odd && T.odd.print === J.print)) T.odd = { print: J.print, at: got.at ?? Date.now() };
      if (got.from !== "copy" || (J.state === "good" && Date.now() - got.at < DAY)) break;
      past = true; changed();                                // a copy older than a day, or a part: in use while the net is asked
    }
    T.state = J.state;
    if (J.state === "good") Object.assign(T, { trouble: null, odd: null, fails: 0, next: T.held.at + DAY });
    else {
      T.trouble = { state: J.state, why: J.why || null, bad: J.bad || 0, lost: J.lost || 0, at: Date.now(), taken: !!J.route };
      T.fails = again ? 1 : T.fails + 1; T.next = Date.now() + WAITS[Math.min(T.fails, WAITS.length) - 1] * MINUTE;
      watch(k);
    }
    changed();
  }
  /** While something is wrong with a rover's route: a look every minute whether it is time to ask again. The listeners
   *  hear it as any change, and those that show the rover ask (loadTraverses). */
  function watch(k) {
    const T = TR[k];
    clearTimeout(T.clock);
    T.clock = setTimeout(() => {
      if (!T.trouble || T.state === "loading") return;
      if (Date.now() >= T.next - 50) { T.next = Math.min(T.next, Date.now()); changed(); }
      if (T.state !== "loading") watch(k);
    }, MINUTE);
  }
  /** The traverses of `keys` (both unless given), through `fetcher(url, label, options)` → the parsed JSON (hso-live.js's
   *  json); onChange's listeners hear when a request starts and when it ends. Asked for once, then again when the route is a
   *  day old; after a request that failed, or brought no positions or not all of them, after a minute, then 2, 4, 8, 16 and
   *  every 30. With `again` (a window's ↻) at once. A request that is under way is not doubled. */
  function loadTraverses(fetcher, { keys = Object.keys(ROVERS), again = false } = {}) {
    if (typeof fetcher !== "function") return;
    for (const k of keys) if (TR[k].state !== "loading" && (again || Date.now() >= TR[k].next)) askRoute(k, fetcher, again);
  }
  /** What the page has of a rover's route, for the marker, the card and the window: held (n positions from sol first to
   *  last, and as in TR) or null; ask, how the last request went; and in words, trouble: what is wrong, a sentence (`who`:
   *  "Its" in the rover's own window), or null; short: the same for the window's line, a list of facts; about: what is held, and when it was fetched where trouble does not say it. */
  function route(k, who = `${ROVERS[k].name}'s`) {
    const T = TR[k], H = T.held, X = T.trouble, held = H && { ...reach(H.w), bad: H.bad, at: H.at, from: H.from, whole: H.whole };
    // when it was fetched: always with the date, since the card and the window stand under the moment shown
    const day = held && new Date(H.at).toISOString().slice(0, 10), clock = held && `${new Date(H.at).toISOString().slice(11, 16)} UTC`, most = T.most || ROVERS[k].known;
    const none = X && X.state === "empty" ? `${X.bad ? "no usable" : "no"} positions` : null, lost = X && X.lost ? (X.lost > 1 ? `${X.lost} sols` : "a sol") : null;
    let trouble = null, short = [];
    if (X && held) {
      trouble = `${who} ${lost ? `new route file lacks ${lost} that the page has` : `route ${{ failed: `could not be loaded again (${X.why})`, empty: `came without ${X.bad ? "usable " : ""}positions`, incomplete: "came incomplete" }[X.state]}`}. ` +
        (!X.taken ? `The ${H.whole ? "" : "incomplete "}one fetched on ${day} at ${clock} is shown.` : held.last < most.last ? `It now ends on sol ${held.last}. It ended on sol ${most.last} before.` : "The part that came is shown.");
      short = X.taken ? ["incomplete route"] : [`${H.whole ? "" : "incomplete "}route fetched ${day} ${clock}`, `not renewed (${X.why || none || (lost ? `${lost} missing` : "incomplete")})`];
    } else if (X && T.state !== "loading") {
      const what = `route ${none ? `file has ${none}` : `could not be loaded (${X.why})`}`;
      trouble = `${who} ${what}. It is drawn at its landing site.`; short = [`Its ${what}`];
    }
    const about = held && [`The route has ${held.n.toLocaleString("en-US")} positions, from sol ${held.first} to sol ${held.last}.`, X && !X.taken ? null : `It was fetched on ${day} at ${clock}${held.from === "copy" ? " and kept in this browser" : ""}.`,
      held.bad ? `${held.bad} ${held.bad > 1 ? "rows of the file have" : "row of the file has"} no usable position.` : null].filter(Boolean).join(" ");
    return { held, ask: { state: T.state, why: X ? X.why : null, at: X ? X.at : H ? H.at : null }, trouble, short, about };
  }
  /** Where the rover was on sol s: its last localization at or before it. Before the first of the whole route
   *  (Perseverance's is sol 13, Curiosity's sol 3), its landing site; before the first of a part that starts later, that
   *  part's first (`ahead`). Null while no route is held. */
  function waypoint(key, s) {
    const R = ROVERS[key], w = TR[key].held ? TR[key].held.w : [];
    if (w.length && s >= 0 && s < w[0].sol) return s < R.known.first ? { sol: 0, lat: R.lat, lon: R.lon, dist: null, landing: true } : { ...w[0], dist: null, ahead: true };
    let lo = 0, hi = w.length - 1, best = null;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (w[m].sol <= s) { best = w[m]; lo = m + 1; } else hi = m - 1; }
    return best;
  }
  /** What to say of that place on sol s: where it comes from, and the end of the route when s lies past it; null each
   *  where there is nothing to say. */
  function placeWords(key, s) {
    const at = waypoint(key, s), H = TR[key].held, T = TR[key];
    if (!at) return { where: `its landing site (${T.state !== "loading" && T.trouble ? (T.trouble.state === "failed" ? "its route could not be loaded" : `its route file has no ${T.trouble.bad ? "usable " : ""}positions`) : "its route is loading"})`, edge: null };
    if (at.landing) return { where: "its landing site", edge: null };
    if (at.ahead) return { where: `localized on sol ${at.sol}`, edge: `the route file starts on sol ${at.sol}` };
    const end = H.w[H.w.length - 1].sol;
    return { where: at.sol < s ? `last localized on sol ${at.sol}` : null, edge: s > end ? `the route file ends on sol ${end}` : null };
  }
  /** A point on the sphere at planetocentric latitude and east longitude (degrees), in MSO R_M through bodyToMso. */
  const surface = (b2m, lat, lon) => { const la = lat * DEG, lo = lon * DEG; return apply(b2m, [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]); };

  // ───────────────────────── one instant of the scene, in MSO R_M ─────────────────────────
  const WIRES = { key: "", bs: null, mpb: null, mid: null };
  function scene(ms, o = {}) {
    const model = modelOf(o.model), F = mso(ms), Body = body(ms), b2m = matrix(F, Body);
    if (WIRES.key !== model.id) {
      const a = model.aberration * DEG;
      WIRES.bs = wire(model.bs, a); WIRES.mpb = wire(model.mpb, a); WIRES.mid = midline(WIRES.mpb.loop, WIRES.bs.loop); WIRES.key = model.id;
    }
    const toMso = (v) => scl(components(F, v), 1 / RM);
    const moons = [];
    for (const m of MOONS) {
      const st = moon(m, ms);
      moons.push({ key: m, name: MOON[m].name, pos: st ? toMso(st.r) : null, km: st ? len(st.r) : null, orbit: st ? ellipse(st.r, st.v).map(toMso) : [] });
    }
    const mv = maven(ms), earth = earthFromMars(ms), au = len(earth), ss = subsolar(ms), mo = mro(ms), tw = tianwen(ms);
    // each rover where its traverse puts it on its sol at ms, none before landing. While no route is held, at its landing
    // site (both rovers have stayed within 15 km of theirs, 0.005 R_M), with `route` saying so: "loading", "failed", or
    // "empty" for a file with no localization in it. where, edge and trouble: what to say of it (placeWords, route)
    const rovers = [];
    for (const k of Object.keys(ROVERS)) {
      const R = ROVERS[k], s = sol(k, ms), at = s == null ? null : waypoint(k, s);
      if (s == null) continue;
      const w = at || { sol: 0, lat: R.lat, lon: R.lon, dist: null, landing: true };
      rovers.push({ key: k, name: R.name, color: R.color, sol: s, wp: w, pos: surface(b2m, w.lat, w.lon), route: at ? "ready" : TR[k].state === "failed" || TR[k].state === "empty" ? TR[k].state : "loading",
                    ...placeWords(k, s), trouble: route(k).trouble });
    }
    return {
      ms, model, mso: F, bodyToMso: b2m, bs: WIRES.bs, mpb: WIRES.mpb, sheathMid: WIRES.mid, fade: FADE,
      standoff: { bs: standoff(model.bs), mpb: standoff(model.mpb) }, moons, moonsCovered: !!(DATA && local(ms) && Object.keys(LOCAL.tracks).length),
      maven: mv ? { pos: scl(mv.pos, 1 / RM), alt: mv.alt, r: len(mv.pos) } : null, mavenOrbit: mavenOrbit(ms), mavenNote: mavenAbsence(ms),
      mro: mo ? { pos: toMso(mo.r), r: len(mo.r), alt: len(mo.r) - RM, status: mroStatus(ms), said: mroSaid(ms), predicted: mroStatus(ms) === "prediction" } : null,
      mroOrbit: mo ? ellipse(mo.r, mo.v).map(toMso) : [], mroNote: mo ? null : mroAbsence(ms), rovers,
      tianwen: tw ? { pos: toMso(tw.r), r: len(tw.r), alt: len(tw.r) - RM, off: tianwenOff(ms) } : null, tianwenOrbit: tw ? ellipse(tw.r, tw.v).map(toMso) : [], tianwenNote: tw ? null : tianwenAbsence(ms),
      subsolar: ss, ls: solarLongitude(ms), sunDistance: sunDistance(ms), earthDistance: au, earthDir: scl(components(F, earth), 1 / au),
    };
  }
  /** MRO's orbit at ms for its window's header: altitude (|r| − R_M, km), period (min) and inclination to Mars's
   *  equator (degrees), from the osculating state; null where there is no state. */
  function mroOrbitInfo(ms) {
    const st = mro(ms);
    if (!st) return null;
    const r = len(st.r), energy = dot(st.v, st.v) / 2 - MU / r, h = cross(st.r, st.v), pole = body(ms).z;
    const a = energy < 0 ? -MU / (2 * energy) : null;
    return { alt: r - RM, period: a ? TAU * Math.sqrt(a ** 3 / MU) / 60 : null, incl: Math.acos(clamp(dot(h, pole) / len(h), -1, 1)) / DEG,
             status: mroStatus(ms), said: mroSaid(ms), predicted: mroStatus(ms) === "prediction" };
  }

  const api = {
    RM, MU, J2, AU_KM, C_KM_S, MOONS, MOON, MODELS, TAIL_X, FADE, MAVEN_ARRIVED, MAVEN_LOST, MAVEN_COLOR: 0xFF9C7A, MOON_COLOR: 0xd8d2c8,
    MRO_ARRIVED, MRO_COLOR: 0xB7E07A, TW_ARRIVED, TW_COLOR: 0xFF6F91, ROVERS,
    planet, iau, body, mso, matrix, apply, transpose, components, vectorOf, subsolar, solarLongitude, sunDistance, earthFromMars, east360,
    modelOf, wire, standoff, terminator, qRadius, profile, aberratedAxes, conicRho,
    load, get ready() { return !!DATA; }, coverage, moon, ellipse, local,
    /** A state y ([x, y, z km, vx, vy, vz km/s], ecliptic J2000) at t (ms) flown to each of `times` (ms, in order away
     *  from t) under Mars's gravity to degree 4 and the Sun, in steps of at most h s (tools/tianwen_data.js). */
    fly: (y, t, times, h = 60) => flyThrough(y, t, times, spin(t), h),
    loadMaven, maven, mavenOrbit, mavenAbsence, get mavenState() { return MV.state; }, get mavenPeriod() { return MV.period; },
    loadMro, mro, mroStatus, mroAbsence, mroOrbitInfo, get mroState() { return MR.state; }, get mroIndex() { return MR.index; },
    loadTianwen, tianwen, tianwenAbsence, tianwenOff, get tianwenIndex() { return TW.index; }, get tianwenYears() { return TW.years; },
    msd, sol, lmst, loadTraverses, route, waypoint, placeWords, parseTraverse, surface, traverseState: (k) => TR[k].state,
    /** fn is called whenever MRO's or Tianwen-1's table arrives, and when a request for a rover's traverse starts, ends or
     *  is due again; offChange(fn) stops it. */
    onChange: (fn) => LISTEN.add(fn), offChange: (fn) => LISTEN.delete(fn),
    scene,
    /** For tests: the tables, handed in (MRO's index as index.json holds it, and its years by number). */
    use(d) { DATA = d; LOCAL = null; },
    useMro(index, years) { MR.index = indexOf(index); MR.state = "ready"; MR.base = null; MR.tracks = []; MR.years = {}; for (const [y, d] of Object.entries(years)) MR.years[y] = { ms0: jdMs(d.jd0), step: d.step * 864e5, s: d.s }; },
    /** For tests: the acceleration (km/s²) of a state y at ms, under every force the flights use. */
    accel: (y, ms) => rate(y, ms, spin(ms)).slice(3),
    useTianwen(index, years) { TW.index = twIndex(index); TW.state = "ready"; TW.base = null; TW.tracks = []; TW.years = {}; for (const [y, d] of Object.entries(years)) TW.years[y] = twTable(d); },
    useTraverse(k, d) { const w = parseTraverse(d); clearTimeout(TR[k].clock); TR[k] = { ...newRoute(), held: { w, bad: d.features.length - w.length, at: Date.now(), from: "net", whole: true }, state: "good", next: Date.now() + DAY }; },
  };
  (typeof window !== "undefined" ? window : globalThis).Mars = api;
})();

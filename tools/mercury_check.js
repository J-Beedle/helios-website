#!/usr/bin/env node
/* Checks js/mercury.js and assets/data/mercury.json against values read on 2026-11-27, BepiColombo's orbit on 2027-01-01 (and Helios's MercuryFrameTests,
   MercuryBoundariesTests and docs/MERCURY.md, read 2026-11-05). Run: node tools/mercury_check.js (no network).

   - Mercury's orbit: JPL Horizons, Mercury (199) from the Sun's center (500@10), ecliptic J2000: the distance, MSO +X
     against the Sun's direction, the speed and the speed across the Sun line (which sets the aberration).
   - IAU_MERCURY: the subsolar point against Horizons (199 from 500@10, quantity 14, read by Helios; apparent, where the
     page's is geometric: the ~170 s light time turns Mercury by 0.012°), and the true anomaly against Horizons' osculating TA.
   - MSO itself: MESSENGER's Horizons states (−236 about 500@199, ecliptic km) turned into this page's MSO, against the PDS
     trajectory's MSO (AMDA mes-orb-orb and mes-orb-flyby2/3, R_M = 2440 km) at the same instants.
   - Earth from Mercury: Horizons 399 from 500@199 (Helios's MercuryFrameTests).
   - The boundaries: Winslow et al. 2013's Table 2 noses and text, Korth et al. 2015 (KT14) eq. 17, Sun et al. 2020's
     compressed magnetopause and MESSENGER's regions on the 2011-11-23 CME pass (Helios's MercuryBoundariesTests).
   - The bundled table: the page's flight between its states against fresh Horizons states at instants that are not on
     Horizons' 10-minute grid (BepiColombo −121, MESSENGER's flybys −236). BepiColombo's from 2026-11-03 on are from the
     trajectory bc_mpo_fcp_00253, fitted to tracking through 2026-12-14; its flybys were the same in it, to the meter. */
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
(0, eval)(fs.readFileSync(path.join(root, "js/mercury.js"), "utf8"));
const M = globalThis.Mercury;
M.use(JSON.parse(fs.readFileSync(path.join(root, "assets/data/mercury.json"), "utf8")));
const DEG = Math.PI / 180, len = (a) => Math.hypot(...a), sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const D = (s) => Date.parse(s);
let bad = 0, n = 0;
const ok = (what, got, want, tol, unit = "") => { const pass = Math.abs(got - want) <= tol; n++; if (!pass) bad++; console.log(`${pass ? "ok  " : "FAIL"} ${what}: ${(+got).toFixed(4)}${unit} (reference ${want}, within ${tol})`); };
const yes = (what, cond) => { n++; if (!cond) bad++; console.log(`${cond ? "ok  " : "FAIL"} ${what}`); };
const wrap = (d) => ((d + 540) % 360) - 180;

// Horizons, Mercury from the Sun: [UT ms, x, y, z km, vx, vy, vz km/s] (ecliptic J2000)
const HELIO = [[1200337500000,52332103.126,2739763.795,-4578446.895,-11.954680,50.828721,5.249661],[1322037000000,51050013.727,7337106.462,-4084586.269,-16.343161,50.398140,5.617362],
  [1336773600000,53632190.916,-16054956.689,-6232756.590,4.506173,48.858431,3.578559],[1388534400000,17913392.455,-64963478.342,-6951498.369,37.194659,15.432470,-2.151653],
  [1797724800000,-28901548.602,-63073234.554,-2503877.588,34.481923,-17.917830,-4.626869]];
for (const [t, ...s] of HELIO) {
  const tag = new Date(t).toISOString().slice(0, 16), r = s.slice(0, 3), v = s.slice(3), F = M.mso(t);
  ok(tag + " Mercury–Sun distance", M.sunDistance(t), +(len(r) / M.AU_KM).toFixed(6), 2e-4, " AU");
  ok(tag + " MSO +X off the Sun's direction", Math.acos(Math.min(1, -dot(F.x, r) / len(r))) / DEG, 0, 0.02, "°");
  ok(tag + " Mercury's speed", len(M.velocity(t)), +len(v).toFixed(3), 0.05, " km/s");
  ok(tag + " its speed across the Sun line", M.tangentialSpeed(t), +(-dot(v, F.y)).toFixed(3), 0.05, " km/s");
}
// Horizons through Helios (MercuryFrameTests): the subsolar point, 176.330959° W, −0.011818°; TA 290.4879°
{
  const t = D("2011-11-23T08:30:00Z"), s = M.subsolar(t);
  ok("2011-11-23 08:30 subsolar longitude (east)", wrap(s.lon - (360 - 176.330959)), 0, 0.02, "° off");
  ok("2011-11-23 08:30 subsolar latitude", s.lat, -0.011818, 0.01, "°");
  ok("2011-11-23 08:30 true anomaly", M.trueAnomaly(t), 290.4879, 0.05, "°");
  // KT14's aberration (400 km/s) and Sun et al. 2020's two events at their measured winds (6.76° and 6.31° quoted)
  ok("2011-11-23 08:30 aberration, 400 km/s", M.aberration(t) / DEG, 7.47, 0.03, "°");
  ok("2011-11-23 08:30 aberration, 450 km/s (Sun et al. 2020: 6.76°)", M.aberration(t, 450) / DEG, 6.76, 0.15, "°");
  ok("2012-05-11 22:00 aberration, 425 km/s (Sun et al. 2020: 6.31°)", M.aberration(D("2012-05-11T22:00:00Z"), 425) / DEG, 6.31, 0.2, "°");
}
// MESSENGER: Horizons (ecliptic km) at [UT ms, x, y, z] and the PDS trajectory's MSO at the same instant (R_M)
const MES = [
  [1223282400000, 1548.828, 2137.170, -123.038, [-0.79503, -0.73252, -0.063262]],           // M2 closest approach
  [1254261300000, 421.148, 2628.818, 162.006, [-0.92224, -0.58685, -0.0057474]],            // M3 closest approach
  [1301918400000, 10396.056, -467.886, -10941.533, [4.6551, -0.49862, -4.0472]],
  [1322037000000, 8783.679, -577.577, -5597.011, [-3.6997, 0.93038, -1.9297]],              // Sun et al. 2020's CME pass
  [1322038800000, 7854.509, -448.087, -2912.998, [-3.2433, 0.73055, -0.87689]],
  [1322040600000, 5923.815, -262.875, 98.752, [-2.3755, 0.43739, 0.27001]],
  [1336773600000, 6516.675, -631.610, -4170.341, [-2.8058, -0.44467, -1.4322]],              // Sun et al.'s high-speed stream
  [1370090040000, -2488.408, -98.362, -12333.849, [-0.45139, -0.55745, -5.1067]],
  [1413343260000, 2118.659, -842.008, -7313.751, [-0.9633, 0.83917, -2.868]],
];
for (const [t, x, y, z, pds] of MES) {
  const p = M.components(M.mso(t), [x, y, z]).map(v => v / M.RM);
  ok(`${new Date(t).toISOString().slice(0, 16)} MESSENGER from Horizons in this MSO, against the PDS's`, len(sub(p, pds)) * M.RM, 0, 1.0, " km");
}
// (In April 2015 the PDS trajectory and Horizons' differ by 100–300 km, the same in every frame: two reconstructions of
// the last weeks. 2015-04-29 20:00 is 126 km. Not a check of this page.)
// Earth seen from Mercury (Horizons 399 from 500@199): distance and the angle from the Sun
for (const [s, au, elong] of [["2024-05-20T12:00:00Z", 1.00513, 79.08], ["2025-01-20T00:00:00Z", 1.36893, 28.44]]) {
  const t = D(s), e = M.earthFromMercury(t), u = M.components(M.mso(t), e);
  ok(s.slice(0, 10) + " Earth from Mercury", len(e), au, 0.002, " AU");
  ok(s.slice(0, 10) + " Earth's angle from the Sun, seen from Mercury", Math.acos(u[0] / len(e)) / DEG, elong, 0.1, "°");
}
// the spin axis on MSO +Z (obliquity ~2′), so the axial dipole sits on it; the frames orthonormal
for (const s of ["2011-11-23T08:30:00Z", "2026-11-05T00:00:00Z"]) { const p = M.components(M.mso(D(s)), M.body(D(s)).z); ok(s.slice(0, 10) + " Mercury's pole from MSO +Z", Math.acos(Math.min(1, p[2])) / DEG, 0, 0.1, "°"); }
{
  const t = D("2013-06-01T00:00:00Z");
  for (const [name, B] of [["MSO", M.mso(t)], ["IAU_MERCURY", M.body(t)]]) ok(`${name} right-handed and orthonormal`, dot(B.x, B.y) ** 2 + (len(B.x) - 1) ** 2 + (dot([B.x[1] * B.y[2] - B.x[2] * B.y[1], B.x[2] * B.y[0] - B.x[0] * B.y[2], B.x[0] * B.y[1] - B.x[1] * B.y[0]], B.z) - 1) ** 2, 0, 1e-20);
  ok("the dipole's offset (Winslow et al. 2013's Z_d)", M.ZD, 0.196, 0.0005, " R_M");
  ok("MSM is MSO 479 km south of it", M.msm([1, 2, 0.5])[2], 0.5 - 479 / 2440, 1e-12, " R_M");
}

// The boundaries (Winslow et al. 2013 Table 2 and text; KT14; Sun et al. 2020)
const W = M.modelOf("winslow2013"), WM = M.modelOf("winslow2013mid"), WP = M.modelOf("winslow2013prob"), K = M.modelOf("kt14"), X = M.modelOf("slavin2014");
ok("bow shock nose, midpoint fit (Table 2: 1.90)", M.bsNose(WM.bs), 1.90, 0.005, " R_M");
ok("bow shock nose, probabilistic fit (Table 2: 2.09)", M.bsNose(WP.bs), 2.09, 0.005, " R_M");
ok("bow shock nose, M_A-normalized fit (abstract: 1.96)", M.bsNose(W.bs), 1.96, 0.005, " R_M");
ok("magnetosheath at the nose, midpoint fits (§3: 0.45)", M.bsNose(WM.bs) - 1.45, 0.45, 0.01, " R_M");
ok("magnetosheath at the nose, probabilistic fits (§3: 0.64)", M.bsNose(WP.bs) - 1.45, 0.64, 0.01, " R_M");
ok("magnetopause 3 R_M down the tail (abstract: ~2.7)", M.shueRho(1.45, 0.5, -3), 2.7, 0.02, " R_M");
ok("magnetopause far down the tail (2 R_ss)", M.shueRho(1.45, 0.5, -400), 2.9, 0.01, " R_M");
ok("magnetopause at the terminator (√2 R_ss)", M.shueRho(1.45, 0.5, 0), 1.45 * Math.SQRT2, 1e-6, " R_M");
yes("magnetopause has no radius sunward of its nose", M.shueRho(1.45, 0.5, 1.46) === null);
ok("compressed magnetopause at X′ = −3.8 (Sun et al. 2020: ~2.19)", M.shueRho(M.rssOf(X, D("2011-11-23T08:28:00Z")), 0.5, -3.8), 2.19, 0.01, " R_M");
ok("KT14 standoff at perihelion, 0.3075 AU (1.31)", 1.9372 * Math.cbrt(0.3075), 1.307, 0.001, " R_M");
ok("KT14 standoff at aphelion, 0.4667 AU (1.50)", 1.9372 * Math.cbrt(0.4667), 1.503, 0.001, " R_M");
ok("KT14 standoff on 2011-11-23 08:30 (0.34583 AU)", M.rssOf(K, D("2011-11-23T08:30:00Z")), 1.9372 * Math.cbrt(0.34583), 2e-4, " R_M");
{
  // the conic's focus–directrix form against its polar form, and the profiles running nose → tail
  const c = W.bs;
  let worst = 0;
  for (let th = 0.1; th < 2.2; th += 0.3) { const r = c.p * c.eps / (1 + c.eps * Math.cos(th)), x = c.x0 + r * Math.cos(th); worst = Math.max(worst, Math.abs(M.bsRho(c, x) - r * Math.sin(th))); }
  ok("the shock's ρ(x) against its polar form", worst, 0, 1e-9, " R_M");
  const pb = M.bsProfile(c, -10), pm = M.mpProfile(1.45, 0.5, -10);
  ok("the shock's profile starts at its nose", pb[0][0], M.bsNose(c), 1e-9, " R_M");
  ok("and ends at X = −10", pb[pb.length - 1][0], -10, 1e-9, " R_M");
  ok("the magnetopause's profile starts at its nose", pm[0][0], 1.45, 1e-9, " R_M");
  ok("and ends at X = −10", pm[pm.length - 1][0], -10, 1e-9, " R_M");
  yes("both profiles run down the tail monotonically", [pb, pm].every(p => p.every((q, i) => !i || q[0] <= p[i - 1][0])));
}
{
  // every magnetopause point stays off the planet (the view hides lines by the disc alone), for every model
  let low = Infinity;
  for (const m of M.MODELS) {
    const rss = M.rssOf(m, D("2014-01-01T00:00:00Z")), ax = M.aberratedAxes(0.12);
    for (const [x, rho] of M.mpProfile(rss, m.alpha, -8)) for (const dir of [[0, 1, 0], [0, 0, 1], [0, 0, -1]]) {
      const d = [ax.x[0] * x + dir[0] * rho, ax.x[1] * x + dir[1] * rho, M.ZD + ax.x[2] * x + dir[2] * rho];
      low = Math.min(low, len(d));
    }
  }
  yes(`every magnetopause point at least 1.05 R_M from the center (closest ${low.toFixed(3)})`, low > 1.05);
}
{
  // MESSENGER on the 2011-11-23 CME pass (PDS positions) with the compressed magnetopause and the 450 km/s wind: in the
  // magnetosheath at 08:10 ("08:05:00 to 08:11:00"), in the southern lobe at 09:00, and upstream of the shock
  const chi = Math.atan(52.44 / 450);
  ok("MESSENGER at 08:10 on the CME pass: the magnetosheath (1)", M.region([-3.8655, 1.0286, -2.5648], X, D("2011-11-23T08:10:00Z"), chi), 1, 0);
  ok("MESSENGER at 09:00 on the CME pass: inside the magnetopause (0)", M.region([-3.2433, 0.73055, -0.87689], X, D("2011-11-23T09:00:00Z"), chi), 0, 0);
  ok("a point upstream of the shock: the solar wind (2)", M.region([2.5, -0.3, 0.2], X, D("2011-11-23T09:00:00Z"), chi), 2, 0);
  const ax = M.aberratedAxes(7 * DEG), a = M.axial([1.4 * ax.x[0], 1.4 * ax.x[1], M.ZD], 7 * DEG);
  yes("the aberrated axis points into the wind, from dawn (−Y) of the Sun", ax.x[1] < 0);
  ok("a point on the aberrated axis: its distance along it", a.x, 1.4, 1e-12, " R_M");
  ok("and from it", a.rho, 0, 1e-12, " R_M");
}

// The bundled table, flown, against fresh Horizons states (km, ecliptic, about Mercury's center)
const BEPI = [[1633131317000,2074.899,1086.653,-1243.157],[1655977481000,1818.743,1750.296,-779.933],[1687203247000,1574.914,1950.051,938.739],
  [1725486573000,-1646.021,1433.492,1430.878],[1733063049000,-25695.157,-30648.741,2390.407],[1736315991000,-970.116,-1473.740,2100.143],
  [1736528609000,270397.713,323777.114,13109.840],[1793688960000,11609.850,-207380.449,11281.728],[1795522680000,-8167.708,-31887.752,-15017.523],
  [1796264160000,562.324,2940.532,-710.450],[1796856900000,-2434.785,-8135.646,-6285.365],[1797724920000,-2715.330,-10212.981,-4675.656],
  [1798830000000,-2857.557,-11889.617,-2769.970],[1799840580000,-1037.205,-6866.149,4073.510],[1802604480000,-25.643,-2286.411,4369.674],
  [1804458180000,-911.820,-3629.192,-1231.188],[1807359720000,-487.553,-499.515,-3523.605]];
// while an engine burns, where the flight knows no thrust: the burn into orbit, and two that are planned to lower it
const BURNS = [[1795287900000,826.748,1253.150,4210.723],[1803583500000,599.686,2903.234,-179.130],[1804122300000,670.953,2715.893,849.559]];
for (const [t, x, y, z, tol = 2.5] of BEPI.concat(BURNS.map(b => b.concat(3.5)))) {
  const s = M.bepi(t), tag = `BepiColombo ${new Date(t).toISOString().slice(0, 19)}${tol > 2.5 ? ", its engine on" : ""}`;
  if (!s) { n++; bad++; console.log(`FAIL ${tag}: no position`); continue; }
  ok(`${tag} (${Math.round(len([x, y, z])).toLocaleString("en-US")} km out) from Horizons`, len(sub(s.r, [x, y, z])), 0, tol, " km");
}
for (const [t, x, y, z] of [[1200337500000, 2035.875, 1666.739, -265.463], [1223282400000, 1548.828, 2137.170, -123.038], [1254261300000, 421.148, 2628.818, 162.006]]) {
  const s = M.tabled("messenger", t), tag = `MESSENGER's flyby ${new Date(t).toISOString().slice(0, 16)}`;
  if (!s) { n++; bad++; console.log(`FAIL ${tag}: no position`); continue; }
  ok(`${tag} from Horizons`, len(sub(s.r, [x, y, z])), 0, 2.5, " km");
}
yes("the table holds BepiColombo's six flybys and its arrival", M.segments("bepi").length === M.BEPI_WINDOWS.length);
yes("and MESSENGER's three flybys", M.segments("messenger").length === M.MES_WINDOWS.length);
yes("outside them BepiColombo is not placed (2023-01-01)", M.bepi(D("2023-01-01T00:00:00Z")) === null && /not near Mercury/.test(M.bepiAbsence(D("2023-01-01T00:00:00Z"))));
yes("after Horizons' trajectory ends it says so (2027-05-01)", /ends on 2027-04-10/.test(M.bepiAbsence(D("2027-05-01T00:00:00Z"))));
{ // what the craft drawn is: the stack until Mio left it, then ESA's MPO; and which part of its trajectory is a prediction
  const at = (s) => M.scene(D(s)), before = at("2026-12-09T22:40:00Z"), after = at("2026-12-09T22:50:00Z"), now = at("2027-01-01T19:00:00Z");
  yes("before Mio left, the craft is BepiColombo and nothing is said of Mio", before.bepi.name === "BepiColombo" && before.mioNote === null);
  yes("after that it is BepiColombo's MPO, and the card says why Mio is not drawn", after.bepi.name === "BepiColombo MPO" && /Mio separated from MPO on 2026-12-09.*no trajectory for Mio/.test(after.mioNote));
  yes("where MPO is not drawn, nothing is said of Mio (2027-05-01)", at("2027-05-01T00:00:00Z").bepi === null && at("2027-05-01T00:00:00Z").mioNote === null);
  yes("tracked through 2026-12-14, ESA's prediction after it", at("2026-12-14T23:00:00Z").bepi.predicted === false && at("2026-12-15T01:00:00Z").bepi.predicted === true && now.bepi.fit === "2026-12-14");
  // the orbit by its two-body elements: bound from the burn of 2026-11-21 on, and drawn as an ellipse from then
  const el = (s) => { const k = M.bepi(D(s)), r = len(k.r), a = 1 / (2 / r - dot(k.v, k.v) / M.MU); return { ap: M.apoapsis(k.r, k.v) - M.RM, pe: 2 * a - M.apoapsis(k.r, k.v) - M.RM, h: 2 * Math.PI * Math.sqrt(a ** 3 / M.MU) / 3600 }; };
  ok("its first orbit takes 75 hours (ESA's page)", el("2026-11-24T12:00:00Z").h, 75, 1, " h");
  ok("where Mio left it, 590 km from the surface at the nearest (Horizons' notes on Mio's orbit)", el("2026-12-09T22:47:00Z").pe, 590, 10, " km");
  ok("and 11,640 km at the farthest", el("2026-12-09T22:47:00Z").ap, 11640, 20, " km"); ok("in 9.3 hours", el("2026-12-09T22:47:00Z").h, 9.3, 0.05, " h");
  ok("in March 2027, MPO's orbit for science: 480 km (Horizons' notes)", el("2027-03-10T00:00:00Z").pe, 480, 15, " km"); ok("by 1,500 km", el("2027-03-10T00:00:00Z").ap, 1500, 15, " km"); ok("in 2.3 hours", el("2027-03-10T00:00:00Z").h, 2.3, 0.1, " h");
  yes("the line: a track over two days before the burn into orbit, one ellipse after it", at("2026-11-21T12:00:00Z").bepiOrbit[0].length < 360 && at("2026-11-21T19:30:00Z").bepiOrbit[0].length === 361);
}
yes("MESSENGER in cruise says so (2010-06-01)", /cruise/.test(M.messengerAbsence(D("2010-06-01T00:00:00Z"))));
yes("after the impact it says so (2016-01-01)", /struck Mercury/.test(M.messengerAbsence(D("2016-01-01T00:00:00Z"))));
console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} passed`);
process.exit(bad ? 1 : 0);

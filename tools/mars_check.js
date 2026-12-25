#!/usr/bin/env node
/* Checks js/mars.js and assets/data/mars.json against values read on 2026-11-27. Run: node tools/mars_check.js
   (no network).

   - Phobos and Deimos: JPL Horizons state vectors about Mars's center (500@499), ecliptic of J2000, km, TIME_TYPE=UT,
     geometric, at instants that are not in the table (the table is every 4 days; the worst case is 2 days from a state).
   - Mars's orbit: Horizons, Mars (499) from the Sun's center (500@10): the distance, and MSO +X against the Sun's direction.
   - The frames: SPICE, through MAVEN's in-situ key parameters on CDAWeb (MVN_INSITU_KP-4SEC): the rotation matrix
     IAU_MARS → MAVEN_MSO, the subsolar point and Ls. (Their SPICE_Mars_Sun_distance is wrong by 0.03 AU, as Helios found:
     it is not used.)
   - MSO itself: a Horizons MAVEN state (−202 about 500@499) turned into this page's MSO, against the key parameters'
     SPICE_spacecraft_MSO, which are rounded to three figures (10 km).
   - Earth from Mars: Helios's docs/MARS.md values from Horizons (399 from 500@499).
   - The boundaries: the standoffs and terminator radii the papers and Helios's MarsBoundariesTests give (docs/MARS.md §2.2).
   - MRO (read 2026-12-21): the bundled 6-hour table in assets/data/mro/, flown to Horizons' 5-minute states on five days.
   - The rovers: their sols and LMST against the stamps on NASA's raw images, and the traverse lookup.
   - The gravity field: the flights' acceleration less Mars's mass and the Sun, against the gradient of a potential written
     here from JGMRO_120F's normalized coefficients, at several altitudes, latitudes and turns of Mars.
   Each tolerance is the accuracy the page claims (app.html: Phobos 0.4 km, Deimos 0.2 km, MRO 3 km). */
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
(0, eval)(fs.readFileSync(path.join(root, "js/mars.js"), "utf8"));
const M = globalThis.Mars;
M.use(JSON.parse(fs.readFileSync(path.join(root, "assets/data/mars.json"), "utf8")));
const DEG = Math.PI / 180, len = (a) => Math.hypot(...a), sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
let bad = 0, n = 0;
const ok = (what, got, want, tol, unit = "") => { const pass = Math.abs(got - want) <= tol; n++; if (!pass) bad++; console.log(`${pass ? "ok  " : "FAIL"} ${what}: ${(+got).toFixed(4)}${unit} (reference ${want}, within ${tol})`); };
const wrap = (d) => ((d + 540) % 360) - 180;

// Horizons: [UT ms, x, y, z km] about Mars's center, ecliptic J2000
const PHOBOS = [[1425168000000,-8274.484,-2516.3,3808.069],[1445000820000,-4159.133,7979.646,2380.512],[1498089600000,7793.415,3698.236,-3472.938],[1498096800000,-3624.554,8450.322,2385.554],[1579069800000,8091.089,2459.486,-3707.03],[1647345600000,7816.83,-2987.037,-3916.863],[1715428800000,5229.607,-7017.665,-2996.637],[1715558400000,-7948.72,-3763.567,3534.247],[1764528300000,3162.532,-8459.259,-2288.185],[1795737600000,-8493.351,1050.561,4112.046],[1848907200000,5357.152,7514.396,-2015.186]];
const DEIMOS = [[1425168000000,9473.907,21309.676,-2481.653],[1445000820000,21197.012,1487.175,-9923.687],[1498089600000,-3662.277,-23169.816,-447.247],[1498096800000,5087.171,-22460.846,-4474.954],[1579069800000,12498.506,19438.315,-4002.966],[1647345600000,16974.216,14846.763,-6440.763],[1715428800000,-5601.402,22387.189,4167.55],[1715558400000,-21274.178,2170.86,9638.706],[1764528300000,-19809.007,8363.097,9366.881],[1795737600000,-19704.245,-9831.021,8082.42],[1848907200000,21207.161,4133.908,-9138.895]];
for (const [name, rows, tol] of [["phobos", PHOBOS, 0.4], ["deimos", DEIMOS, 0.2]]) for (const [t, x, y, z] of rows) {
  const s = M.moon(name, t), tag = `${name} ${new Date(t).toISOString().slice(0, 16)}`;
  if (!s) { bad++; n++; console.log("FAIL " + tag + ": no position"); continue; }
  ok(tag + " distance from Horizons", len(sub(s.r, [x, y, z])), 0, tol, " km");
}
// Horizons, Mars from the Sun: [UT ms, distance AU, the Sun's direction from Mars (ecliptic)]
for (const [t, au, dir] of [[1425168000000,1.422946,[-0.90619063,-0.42265749,0.01338582]],[1498089600000,1.61069,[0.30761497,-0.95111401,-0.02748052]],[1579046400000,1.573768,[0.75886716,0.65122646,-0.00497317]],[1715385600000,1.381552,[-0.92543237,0.37767405,0.03061451]]]) {
  const tag = new Date(t).toISOString().slice(0, 10);
  ok(tag + " Mars–Sun distance", M.sunDistance(t), au, 2e-4, " AU");
  ok(tag + " MSO +X off the Sun's direction", Math.acos(Math.min(1, dot(M.mso(t).x, dir))) / DEG, 0, 0.02, "°");
}
// SPICE through MAVEN's key parameters: [UT ms, Rotation_matrix_IAU_MARS_MAVEN_MSO (row-major), subsolar lon E, lat, Ls,
// SPICE_spacecraft_MSO km] and Horizons MAVEN about Mars (ecliptic km) at the same instant
const KP = [
  [1425168000000, [-0.8459336,-0.38523359,-0.36877015,0.32668043,-0.92090503,0.21263543,-0.4215166,0.05940547,0.90487278], 204.48, -21.64, 299.96, [3820,-3170,-5550], [-4936.094,1377.718,-5404.285]],
  [1498089600000, [0.63301264,0.75619012,0.16574529,-0.74588334,0.53844431,0.39209153,0.20725113,-0.37182555,0.90487167], 50.07, 9.54, 22.91, [943,-2000,-8120], [-1808.457,-1342.113,-8106.736]],
  [1579046400000, [0.45090234,0.84144187,0.29776275,-0.7906506,0.53133977,-0.30421979,-0.41419646,-0.09825288,0.90486887], 61.81, 17.32, 135.61, [-2190,-7480,684], [3224.095,-7113.692,456.235]],
  [1715428800000, [0.80476941,-0.43179043,-0.40731219,0.41979982,0.89914267,-0.12373591,0.41965975,-0.07141071,0.90486806], 331.78, -24.04, 253.10, [-920,-2740,-7260], [1698.828,2355.295,-7260.239]],
];
for (const [t, R, lon, lat, ls, kpMso, hzEcl] of KP) {
  const tag = new Date(t).toISOString().slice(0, 16), m = M.matrix(M.mso(t), M.body(t));
  // the angle of the rotation between the two: acos((tr(Aᵀ B) − 1) / 2)
  let tr = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) tr += m[i][j] * R[3 * i + j];
  ok(tag + " IAU_MARS → MSO against SPICE", Math.acos(Math.min(1, (tr - 1) / 2)) / DEG, 0, 0.05, "°");
  const ss = M.subsolar(t);
  ok(tag + " subsolar longitude (east)", wrap(ss.lon - lon), 0, 0.06, "° off");
  ok(tag + " subsolar latitude", ss.lat, lat, 0.06, "°");
  ok(tag + " Ls", wrap(M.solarLongitude(t) - ls), 0, 0.06, "° off");
  ok(tag + " Horizons MAVEN in this MSO, against SPICE's (10-km rounding)", len(sub(M.components(M.mso(t), hzEcl), kpMso)), 0, 15, " km");
}
// Earth seen from Mars (docs/MARS.md §2.6a, Horizons 399 from 500@499): distance and the angle from the Sun
for (const [t, au, elong] of [[Date.UTC(2024, 4, 20, 12), 1.90307, 31.03], [Date.UTC(2025, 0, 16), 0.64359, 2.59]]) {
  const e = M.earthFromMars(t), tag = new Date(t).toISOString().slice(0, 10);
  ok(tag + " Earth from Mars", len(e), au, 0.003, " AU");
  ok(tag + " Earth's angle from the Sun, seen from Mars", Math.acos(dot(M.mso(t).x, e) / len(e)) / DEG, elong, 0.1, "°");
}
// The boundaries: nose and terminator, R_M (Helios docs/MARS.md §2.2; Gruesbeck et al. 2018, Table 1)
const G = M.modelOf("gruesbeck2018"), T = M.modelOf("trotignon2006"), V = M.modelOf("vignes2000"), E = M.modelOf("edberg2008");
ok("Gruesbeck bow shock standoff", M.standoff(G.bs), 1.557, 0.002, " R_M");
for (const [u, want, name] of [[[0, 0, 1], 2.495, "+Z"], [[0, 0, -1], 2.619, "−Z"], [[0, 1, 0], 2.624, "+Y"], [[0, -1, 0], 2.427, "−Y"]]) ok(`Gruesbeck bow shock at the terminator, ${name}`, M.terminator(G.bs, u), want, 0.002, " R_M");
for (const [m, w, bsSS, bsTD, mpSS, mpTD] of [[T, "Trotignon", 1.63, 2.63, 1.25, 1.44], [V, "Vignes", 1.64, 2.62, 1.29, 1.47], [E, "Edberg", 1.58, 2.62, 1.33, 1.46]]) {
  ok(`${w} bow shock standoff`, M.standoff(m.bs), bsSS, 0.006, " R_M"); ok(`${w} bow shock at the terminator`, M.terminator(m.bs), bsTD, 0.006, " R_M");
  ok(`${w} pileup boundary standoff`, M.standoff(m.mpb), mpSS, 0.006, " R_M"); ok(`${w} pileup boundary at the terminator`, M.terminator(m.mpb), mpTD, 0.006, " R_M");
}
// Trotignon's two MPB conics meet at the terminator to 0.012 R_M; the drawn profile has no step there
{
  const pcs = T.mpb.pieces, a = M.conicRho(pcs[0], 0), b = M.conicRho(pcs[1], 0);
  ok("Trotignon's two pileup-boundary conics at the terminator", Math.abs(a - b), 0.012, 0.002, " R_M");
  const prof = M.profile(pcs, -9), at = (x) => { const j = prof.findIndex(p => p[0] <= x), p0 = prof[j - 1], p1 = prof[j]; return p0[1] + (p0[0] - x) / (p0[0] - p1[0]) * (p1[1] - p0[1]); };
  // across ±0.01 R_M the drawn profile changes as one smooth conic would, not by the 0.012 R_M between the two
  const smooth = M.conicRho(pcs[0], 0.01) - M.conicRho(pcs[0], -0.01);
  ok("the drawn profile across the terminator, its change less a smooth conic's", at(0.01) - at(-0.01) - smooth, 0, 0.002, " R_M");
}
// MRO (read 2026-12-21): Horizons' 5-minute states of −74 about 500@499, ecliptic J2000 km, TIME_TYPE=UT, at instants
// between the bundled table's 6-hour states, on five days (2006 aerobraking, 2010, 2018, 2024, and 2026-12-15 in the
// planning prediction); the page flies MRO from its table to each
{
  const dir = path.join(root, "assets/data/mro"), index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")), years = {};
  for (const y of index.years) years[y] = JSON.parse(fs.readFileSync(path.join(dir, `${y}.json`), "utf8"));
  M.useMro(index, years);
  const MRO = [[1149131100000,5746.233,-10741.592,24700.268],[1149153900000,1417.037,3101.045,-2510.182],[1149180300000,12004.380,-5197.176,25785.955],[1149206700000,-915.047,-11251.438,15446.896],[1149233100000,13542.278,247.689,19958.158],[1149258300000,5936.603,-10406.086,24458.797],[1275361500000,4.480,-2247.182,2922.524],[1275384300000,-1682.739,376.335,-3192.519],[1275410700000,-2418.322,-1089.108,-2481.088],[1275437100000,-2563.794,-2323.085,-1143.940],[1275463500000,-2080.834,-2979.002,444.019],[1275488700000,1629.647,-521.904,3272.156],[1519873500000,1449.211,-2664.052,2094.286],[1519896300000,-1779.430,433.549,-3133.002],[1519922700000,-1504.402,-1365.030,-3010.977],[1519949100000,-859.448,-2799.012,-2170.015],[1519975500000,2.621,-3572.055,-789.445],[1520000700000,1814.954,-591.097,3162.783],[1716174300000,827.785,-518.726,3557.530],[1716197100000,1468.582,1605.104,-2923.264],[1716223500000,2645.917,1910.085,-1652.962],[1716249900000,3220.626,1768.354,40.452],[1716276300000,3041.077,1213.949,1693.975],[1716301500000,-1194.972,-1543.401,3121.042],[1797303900000,3484.656,-1113.459,390.861],[1797326700000,-2790.643,992.344,2165.813],[1797353100000,-1484.273,610.450,3312.212],[1797379500000,163.042,102.008,3684.572],[1797405900000,1760.301,-427.238,3215.713],[1797431100000,2978.168,-997.637,-1879.135]];
  let worst = 0;
  for (const [t, x, y, z] of MRO) {
    const s = M.mro(t), tag = `MRO ${new Date(t).toISOString().slice(0, 16)}`;
    if (!s) { bad++; n++; console.log("FAIL " + tag + ": no position"); continue; }
    const d = len(sub(s.r, [x, y, z])); worst = Math.max(worst, d);
    ok(tag + " distance from Horizons", d, 0, 3, " km");
  }
  console.log(`     MRO: worst ${worst.toFixed(2)} km of ${MRO.length} instants`);
  ok("MRO before its arrival", M.mro(Date.UTC(2006, 2, 1)) === null ? 0 : 1, 0, 0);
  ok("MRO past the table's end", M.mro(Date.parse(index.last.replace(" ", "T") + "Z") + 864e5) === null ? 0 : 1, 0, 0);
}
// The rovers' sols and local mean solar time at the landing meridian (Mars24), against the sol and the LMST NASA's
// raw-image feeds stamp on images (read 2026-12-21): [rover, UTC ms, sol, LMST "HH:MM" or null]. Perseverance's sol-1
// images all carry one UTC stamp under different LMST stamps, so that row checks the sol only.
for (const [k, t, s, l] of [
  ["perseverance", Date.parse("2021-02-19T23:35:39Z"), 1, null], ["perseverance", Date.parse("2022-07-17T08:14:44.787Z"), 500, "09:40"],
  ["perseverance", Date.parse("2022-07-17T20:28:31.334Z"), 500, "21:34"], ["perseverance", Date.parse("2023-12-13T05:25:33Z"), 1000, null],
  ["perseverance", Date.parse("2025-05-10T00:50:32.790Z"), 1500, "14:21"], ["curiosity", Date.parse("2012-08-07T04:46:00Z"), 1, null],
  ["curiosity", Date.parse("2018-03-23T00:24:15Z"), 2000, "10:41"], ["curiosity", Date.parse("2023-11-07T01:27:04Z"), 4000, null],
  ["curiosity", Date.parse("2025-07-15T08:04:22Z"), 4600, "07:00"]]) {
  const tag = `${k} ${new Date(t).toISOString().slice(0, 16)}`;
  ok(tag + " sol", M.sol(k, t), s, 0);
  if (l) { const [h, m] = M.lmst(k, t).split(":").map(Number), [H, Mi] = l.split(":").map(Number); ok(tag + " LMST off NASA's stamp", Math.abs((h * 60 + m) - (H * 60 + Mi)), 0, 2, " min"); }
}
ok("Perseverance before landing", M.sol("perseverance", Date.UTC(2021, 1, 18)) === null ? 0 : 1, 0, 0);
// a traverse: the last localization at or before the sol
M.useTraverse("curiosity", { features: [{ properties: { sol: 3, lat: -4.5895, lon: 137.4416, dist_total_m: 0 } }, { properties: { sol: 20, lat: -4.59, lon: 137.44, dist_total_m: 7 } }, { properties: { sol: 9, lat: 95, lon: 1 } }] });
ok("traverse: sol 2 has no localization", M.waypoint("curiosity", 2) === null ? 0 : 1, 0, 0);
ok("traverse: sol 19 is the sol-3 localization", M.waypoint("curiosity", 19).sol, 3, 0);
ok("traverse: sol 25 is the sol-20 localization", M.waypoint("curiosity", 25).sol, 20, 0);
ok("traverse: a latitude past 90° is dropped", M.waypoint("curiosity", 10).sol, 3, 0);
// The gravity field: M.accel less Mars's mass (MU) and the Sun's pull as felt about Mars, against a central-difference
// gradient of the degree-2-to-4 potential U = μ/r Σ (R/r)ⁿ P̄ₙₘ(sin φ)(C̄ₙₘ cos mλ + S̄ₙₘ sin mλ), written here: JGMRO_120F's
// normalized coefficients (jgmro_120f_sha.tab, R 3396 km), Legendre functions from Rodrigues' formula, and the body frame
// built from the IAU 2015 pole and prime meridian (M.iau). At 4 altitudes × 5 latitudes × 4 longitudes × 3 instants.
{
  const R = 3396.0, CS = [[2, 0, -8.750219819894e-4, 0], [2, 1, 3.754637e-10, 2.200086e-11], [2, 2, -8.463283575906e-5, 4.893975901192e-5],
    [3, 0, -1.18968548726e-5, 0], [3, 1, 3.805070105539e-6, 2.517710405987e-5], [3, 2, -1.594738626409e-5, 8.36245154546e-6], [3, 3, 3.505644651229e-5, 2.55711275467e-5],
    [4, 0, 5.1292150564e-6, 0], [4, 1, 4.216416368125e-6, 3.763251825902e-6], [4, 2, -9.531112908306e-7, -8.980789337637e-6], [4, 3, 6.456844720034e-6, -1.938065614944e-7], [4, 4, 3.081489655654e-7, -1.287306073431e-5]];
  const fact = (k) => (k <= 1 ? 1 : k * fact(k - 1)), choose = (a, b) => fact(a) / (fact(b) * fact(a - b));
  // P̄ₙₘ(x) = N (1 − x²)^(m/2) dᵐ/dxᵐ Pₙ(x), Pₙ from Rodrigues' formula as a polynomial (no Condon–Shortley phase)
  const Pbar = (n, m, x) => {
    let c = new Array(n + 1).fill(0);                    // Pₙ's coefficients, by power
    for (let k = 0; 2 * k <= n; k++) c[n - 2 * k] += (k % 2 ? -1 : 1) * choose(n, k) * choose(2 * n - 2 * k, n) / 2 ** n;
    for (let d = 0; d < m; d++) c = c.slice(1).map((v, i) => v * (i + 1));
    const N = Math.sqrt((m ? 2 : 1) * (2 * n + 1) * fact(n - m) / fact(n + m));
    return N * (1 - x * x) ** (m / 2) * c.reduce((q, v, i) => q + v * x ** i, 0);
  };
  const EPS = 23.4392911 * DEG, ecl = (v) => [v[0], Math.cos(EPS) * v[1] + Math.sin(EPS) * v[2], -Math.sin(EPS) * v[1] + Math.cos(EPS) * v[2]];
  const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = (a) => a.map(x => x / len(a));
  const frame = (ms) => {                                // the body axes in ecliptic J2000
    const A = M.iau(ms), ra = A.ra * DEG, de = A.dec * DEG, w = A.w * DEG, p = [Math.cos(de) * Math.cos(ra), Math.cos(de) * Math.sin(ra), Math.sin(de)];
    const node = nrm(crs([0, 0, 1], p)), q = crs(p, node), x = node.map((v, i) => v * Math.cos(w) + q[i] * Math.sin(w));
    return { x: ecl(x), y: ecl(crs(p, x)), z: ecl(p) };
  };
  const U = (r, F) => {                                  // the potential less μ/r, km²/s²
    const b = [dot(r, F.x), dot(r, F.y), dot(r, F.z)], rr = len(b), sinPhi = b[2] / rr, lam = Math.atan2(b[1], b[0]);
    let u = 0;
    for (const [n, m, C, S] of CS) u += (R / rr) ** n * Pbar(n, m, sinPhi) * (C * Math.cos(m * lam) + S * Math.sin(m * lam));
    return M.MU / rr * u;
  };
  const GMS = 1.32712440018e11;
  for (const alt of [200, 1000, 4000, 11000]) {
    let worst = 0, mag = 0;
    for (const t of [Date.UTC(2022, 0, 31, 4, 52), Date.UTC(2024, 4, 20, 9, 13), Date.UTC(2025, 5, 15, 16, 30)]) {
      const F = frame(t), s = M.planet("mars", t).map(v => -v * M.AU_KM);
      for (const lat of [-80, -35, 0, 40, 85]) for (const lon of [10, 100, 190, 280]) {
        const la = lat * DEG, lo = lon * DEG, u = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], rr = M.RM + alt;
        const r = [0, 1, 2].map(k => rr * (u[0] * F.x[k] + u[1] * F.y[k] + u[2] * F.z[k]));
        const h = 0.01, grad = [0, 1, 2].map(k => { const a = r.slice(), b = r.slice(); a[k] += h; b[k] -= h; return (U(a, F) - U(b, F)) / (2 * h); });
        const acc = M.accel([...r, 0, 0, 0], t), d = sub(s, r), d3 = len(d) ** 3, s3 = len(s) ** 3, r3 = len(r) ** 3;
        const field = [0, 1, 2].map(k => acc[k] + M.MU * r[k] / r3 - GMS * (d[k] / d3 - s[k] / s3));
        worst = Math.max(worst, len(sub(field, grad)) / len(grad)); mag = Math.max(mag, len(grad));
      }
    }
    ok(`the field's acceleration at ${alt} km altitude against the potential's gradient (60 points, largest ${mag.toExponential(2)} km/s²), worst`, worst * 1e6, 0, 1, " ppm");
  }
}
console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} passed`);
process.exit(bad ? 1 : 0);

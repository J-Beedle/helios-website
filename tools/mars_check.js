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
   - The boundaries: the standoffs and terminator radii the papers and Helios's MarsBoundariesTests give (docs/MARS.md §2.2). */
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
for (const [name, rows, tol] of [["phobos", PHOBOS, 15], ["deimos", DEIMOS, 5]]) for (const [t, x, y, z] of rows) {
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
console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} passed`);
process.exit(bad ? 1 : 0);

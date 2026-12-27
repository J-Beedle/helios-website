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
   - MRO (read 2026-12-21; the last three days 2026-12-25): the bundled 6-hour table in assets/data/mro/, flown to
     Horizons' 5-minute states on seven days: how well the page flies between the states it was given, not how well MRO's
     orbit is known. The last two days are in MRO Navigation's prediction, so they move when Horizons renews it: after
     tools/mro_data.js has run again, read them again as well. And what the page says of a position that rests on that
     prediction, wholly or in part.
   - The rovers: their sols and LMST against the stamps on NASA's raw images, and the traverse lookup.
   - Tianwen-1 (read 2026-12-21): the bundled daily orbits in assets/data/tianwen1/ against the MOMAG team's positions; and
     (read 2026-12-25) the worst position of 101 days and the last position of each day before a gap.
   - The gravity field: the flights' acceleration less Mars's mass and the Sun, against the gradient of a potential written
     here from JGMRO_120F's normalized coefficients, at several altitudes, latitudes and turns of Mars.
   Each tolerance is the accuracy the page claims (app.html: Phobos 0.4 km, Deimos 0.2 km, MRO 3 km, Tianwen-1 10 km but
     for the days that assets/data/tianwen1/index.json names under off). */
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
(0, eval)(fs.readFileSync(path.join(root, "js/mars.js"), "utf8"));
const M = globalThis.Mars;
M.use(JSON.parse(fs.readFileSync(path.join(root, "assets/data/mars.json"), "utf8")));
const DEG = Math.PI / 180, len = (a) => Math.hypot(...a), sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
let bad = 0, n = 0;
const ok = (what, got, want, tol, unit = "") => { const pass = Math.abs(got - want) <= tol; n++; if (!pass) bad++; console.log(`${pass ? "ok  " : "FAIL"} ${what}: ${(+got).toFixed(4)}${unit} (reference ${want}, within ${tol})`); };
const same = (what, got, want) => { n++; const pass = got === want; if (!pass) bad++; console.log(`${pass ? "ok  " : "FAIL"} ${what}${pass ? "" : `: ${got} (expected ${want})`}`); };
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
// MRO (read 2026-12-21, the last three days on 2026-12-24): Horizons' 5-minute states of −74 about 500@499, ecliptic J2000 km,
// TIME_TYPE=UT, at instants between the bundled table's 6-hour states, on seven days: 2006 (aerobraking), 2010, 2018, 2024 and
// 2026-12-15 in the reconstruction, 2027-03-18 and 2027-05-06 in the planning prediction (read those two again with every new
// table); the page flies MRO from its table to each
{
  const dir = path.join(root, "assets/data/mro"), index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")), years = {};
  for (const y of index.years) years[y] = JSON.parse(fs.readFileSync(path.join(dir, `${y}.json`), "utf8"));
  M.useMro(index, years);
  const MRO = [[1149131100000,5746.233,-10741.592,24700.268],[1149153900000,1417.037,3101.045,-2510.182],[1149180300000,12004.380,-5197.176,25785.955],[1149206700000,-915.047,-11251.438,15446.896],[1149233100000,13542.278,247.689,19958.158],[1149258300000,5936.603,-10406.086,24458.797],[1275361500000,4.480,-2247.182,2922.524],[1275384300000,-1682.739,376.335,-3192.519],[1275410700000,-2418.322,-1089.108,-2481.088],[1275437100000,-2563.794,-2323.085,-1143.940],[1275463500000,-2080.834,-2979.002,444.019],[1275488700000,1629.647,-521.904,3272.156],[1519873500000,1449.211,-2664.052,2094.286],[1519896300000,-1779.430,433.549,-3133.002],[1519922700000,-1504.402,-1365.030,-3010.977],[1519949100000,-859.448,-2799.012,-2170.015],[1519975500000,2.621,-3572.055,-789.445],[1520000700000,1814.954,-591.097,3162.783],[1716174300000,827.785,-518.726,3557.530],[1716197100000,1468.582,1605.104,-2923.264],[1716223500000,2645.917,1910.085,-1652.962],[1716249900000,3220.626,1768.354,40.452],[1716276300000,3041.077,1213.949,1693.975],[1716301500000,-1194.972,-1543.401,3121.042],[1797295800000,1293.261,-572.525,-3354.259],[1797312600000,-1151.270,522.297,3459.799],[1797329400000,1135.507,-516.193,-3418.528],[1797346200000,-967.359,458.205,3525.587],[1797363000000,969.341,-451.354,-3476.993],[1805331000000,-2829.213,-606.276,-2194.345],[1805347800000,2880.672,621.442,2218.831],[1805364600000,-2901.561,-698.135,-2074.118],[1805381400000,2960.278,725.433,2076.707],[1805398200000,-2968.226,-785.185,-1943.752],[1809564600000,-2228.330,-679.450,-2781.775],[1809581400000,2276.691,734.917,2812.739],[1809598200000,-2282.854,-837.845,-2695.023],[1809615000000,2323.611,867.749,2733.222],[1809631800000,-2324.154,-980.807,-2613.791]];
  let worst = 0;
  for (const [t, x, y, z] of MRO) {
    const s = M.mro(t), tag = `MRO ${new Date(t).toISOString().slice(0, 16)}`;
    if (!s) { bad++; n++; console.log("FAIL " + tag + ": no position"); continue; }
    const d = len(sub(s.r, [x, y, z])); worst = Math.max(worst, d);
    ok(tag + " distance from Horizons", d, 0, 3, " km");
  }
  console.log(`     MRO: worst ${worst.toFixed(2)} km of ${MRO.length} instants`);
  ok("MRO before its arrival", M.mro(Date.UTC(2006, 2, 1)) === null ? 0 : 1, 0, 0);
  const H = 3600e3, cut = Date.parse(index.predictedAfter + "T00:00Z"), end = Date.parse(index.last.replace(" ", "T") + "Z"), at = (t) => new Date(t).toISOString().slice(0, 19);
  ok("MRO: the prediction starts inside the table", cut > Date.UTC(2026, 11, 1) && cut < end ? 0 : 1, 0, 0);
  // what the position rests on, by the 6-hour states it is computed from: at a state's own second, that one
  for (const [t, want] of [[Date.UTC(2010, 5, 1, 9), "fit"], [cut - 6 * H - 1000, "fit"], [cut - 6 * H, "fit"], [cut - 6 * H + 1000, "mixed"], [cut - 3 * H, "mixed"], [cut - 1000, "mixed"], [cut, "prediction"], [cut + H, "prediction"], [end, "prediction"], [end + 1000, null]])
    same(`MRO ${at(t)}: what its position rests on`, M.mroStatus(t), want);
  { // … and it is true: moving the first predicted state by 1 km moves every moment called mixed or predicted next to it, and none called a fit
    const y = String(new Date(cut).getUTCFullYear()), t0 = Math.round((years[y].jd0 - 2440587.5) * 864e5), times = Array.from({ length: 49 }, (_, k) => cut - 12 * H + k * H / 4), was = times.map(t => M.mro(t).r), k = 6 * Math.round((cut - t0) / (6 * H));
    years[y].s[k] += 1; M.useMro(index, years);
    const moved = times.map((t, i) => len(sub(M.mro(t).r, was[i])) > 0);
    years[y].s[k] -= 1; M.useMro(index, years);
    same("MRO: a changed first predicted state moves the mixed and predicted moments, and no fit", times.every((t, i) => moved[i] === (M.mroStatus(t) !== "fit")), true);
  }
  // the words of the card, the marker and the window, as the page's own lines write them
  const view = fs.readFileSync(path.join(root, "js/hsoview.js"), "utf8"), win = fs.readFileSync(path.join(root, "js/hso.js"), "utf8"), plain = (h) => h.replace(/<[^>]*>/g, "");
  const card = /if \(sc\.mro && sc\.mro\.said\) mv \+= (`.+`);\n/.exec(view), mark = /if \(sc\.mro\) \{\n\s*const behind = hidden\(sc\.mro\.pos\), alt = (`.+`);\n/.exec(view), line = /else if \(m && m\.info\) setFacts\(l2, (\[.+\])\);\n/.exec(win);
  same("MRO: the card's, the marker's and the window's lines are found", !!(card && mark && line), true);
  const says = (t) => { const sc = M.scene(t); return [sc.mro.said ? plain(new Function("sc", `return ${card[1]}`)(sc)) : "", new Function("sc", `return ${mark[1]}`)(sc).split("km)")[1], new Function("m", "day", `return ${line[1]}`)({ info: M.mroOrbitInfo(t) }, "").filter(Boolean).slice(4).join()]; };
  same("MRO's words where its orbit is a fit: none", says(cut - 6 * H).join("|"), "||");
  same("MRO's words three hours before the prediction starts", says(cut - 3 * H).join("|"), "MRO's orbit in these six hours is partly JPL's prediction.|, partly predicted|partly predicted");
  same("MRO's words where the prediction starts", says(cut).join("|"), "MRO's orbit at this moment is JPL's prediction.|, predicted|predicted");
  same("MRO's tooltip", M.scene(cut).mro.said.tip, `JPL's prediction starts on ${index.predictedAfter}. The page's table was read from JPL Horizons on ${index.read}. How far off a prediction is, is not known.`);
  { // … and where it is seen: on the card's line, and in the window after what its name says in any case
    const tips = /^ *(if \(rover\) \{ const t = M\.route\(kind, "Its"\);.*\n *else .*)\n/m.exec(win), idTip = "Orbit: JPL Horizons.";
    const window = (t) => { const idEl = { title: "" }; new Function("rover", "view", "cur", "tip", "idEl", "idTip", tips[1])(false, () => ({ mroInfo: (c) => ({ info: M.mroOrbitInfo(c) }) }), () => t, (e, x) => { e.title = x; }, idEl, idTip); return idEl.title; };
    const title = (t) => (/ title="([^"]*)"/.exec(new Function("sc", `return ${card[1]}`)(M.scene(t))) || [])[1];
    const [mixed, all] = [cut - 3 * H, cut].map(t => M.scene(t).mro.said.tip);
    same("MRO's tooltip on the card's line", title(cut - 3 * H) === mixed && title(cut) === all, true);
    same("MRO's tooltip in the window: nothing more where the orbit is a fit", [cut - 6 * H, cut - 3 * H, cut].map(window).join("|"), [idTip, `${idTip} ${mixed}`, `${idTip} ${all}`].join("|"));
  }
  for (const p of [null, undefined, "", "soon", "2031-01-01", "2001-01-01"]) {
    M.useMro({ ...index, predictedAfter: p }, years);
    same(`MRO: an index whose prediction starts on ${p}: not taken for a fit`, [Date.UTC(2010, 5, 1), cut - 3 * H, end].map(t => `${M.mroStatus(t)} ${says(t).join("|")}`).every(x => x === "unknown The page's MRO table does not say where JPL's prediction starts.|, prediction status unknown|prediction status unknown"), true);
  }
  M.useMro(index, years);
  { // the help text's numbers are this check's
    const html = fs.readFileSync(path.join(root, "app.html"), "utf8"), days = MRO.filter((m, i) => !i || m[0] - MRO[i - 1][0] > 2 * 864e5).length, yrs = MRO.map(m => new Date(m[0]).getUTCFullYear());
    same("MRO: the help text's days and distance are the check's", days === 7 && worst < 3 && html.includes(`Checked on seven days from ${Math.min(...yrs)} to ${Math.max(...yrs)}, the computed positions were within 3 km of Horizons's own. MRO's line is its orbit at the moment shown.`), true);
  }
  ok("MRO past the table's end", M.mro(Date.parse(index.last.replace(" ", "T") + "Z") + 864e5) === null ? 0 : 1, 0, 0);
}
// MRO's files as the page asks for them: the index past the browser's copy, each year's file under its digest, so that a table
// read again is noticed also where it ends on the same day. An index without digests still works.
const mroFiles = (async () => {
  const dir = path.join(root, "assets/data/mro"), src = fs.readFileSync(path.join(root, "js/mars.js"), "utf8"), page = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")), net = globalThis.fetch;
  const asks = async (index) => {
    const g = {}, asked = [];
    new Function("window", src)(g);
    globalThis.fetch = async (u, o) => { asked.push(`${u}${o && o.cache ? ` ${o.cache}` : ""}`); return new Response(/index/.test(u) ? JSON.stringify(index) : fs.readFileSync(path.join(dir, path.basename(u.split("?")[0])))); };
    g.Mars.loadMro("mro/"); for (let k = 0; k < 40 && !g.Mars.mro(Date.UTC(2010, 5, 1)); k++) await new Promise(r => setTimeout(r, 5));
    globalThis.fetch = net;
    return [asked.join(), !!g.Mars.mro(Date.UTC(2010, 5, 1))];
  };
  const bare = { ...page }; delete bare.digests; delete bare.read;
  same("MRO: the index is asked for afresh, a year's file by its digest", (await asks(page)).join(), `mro/index.json no-cache,mro/2010.json?v=${page.digests[2010]},true`);
  same("MRO: a table read again that ends on the same day has another address", (await asks({ ...page, digests: { ...page.digests, 2010: "0123456789abcdef" } }))[0], "mro/index.json no-cache,mro/2010.json?v=0123456789abcdef");
  same("MRO: an index without digests and day of reading works as before", (await asks(bare)).join(), `mro/index.json no-cache,mro/2010.json?v=${Date.parse(page.last.replace(" ", "T") + "Z") / 3600e3},true`);
  same("MRO: the digests in the index are the files'", page.years.every(y => page.digests[y] === require("./mro_data.js").digest(fs.readFileSync(path.join(dir, `${y}.json`)))), true);
})();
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
ok("traverse: before the first localization, the landing site", M.waypoint("curiosity", 2).landing ? M.waypoint("curiosity", 2).lat : NaN, -4.5895, 1e-9);
ok("traverse: sol 19 is the sol-3 localization", M.waypoint("curiosity", 19).sol, 3, 0);
ok("traverse: sol 25 is the sol-20 localization", M.waypoint("curiosity", 25).sol, 20, 0);
ok("traverse: a latitude past 90° is dropped", M.waypoint("curiosity", 10).sol, 3, 0);
{ // a localization in mid-drive carries 0 for the distance driven
  const w = M.parseTraverse({ features: [[13, 0], [20, 320], [25, 0], [30, 410]].map(([sol, d]) => ({ properties: { sol, lat: 18, lon: 77, dist_total_m: d } })) });
  ok("traverse: the first entry's 0 m stays", w[0].dist, 0, 0);
  ok("traverse: a later 0 m is unknown", w[2].dist === null ? 0 : 1, 0, 0);
}

// Tianwen-1: assets/data/tianwen1/ against positions in the Tianwen-1/MOMAG team's 1-Hz day files (University of Science
// and Technology of China; Wang et al. 2023, Zou et al. 2023, Wang et al. 2024), every 4 hours of four days that the
// tables were not fitted to (they use each day's first minutes): [UT ms, x, y, z km], MSO. The 2022 files give Mars radii
// to three decimals, so those are good to 3 km. TW_EXT: every periapsis and apoapsis of the same four days, where the
// altitude is least and most, [UT ms, altitude km] (|r| − 3389.5 km; the 2022 files' R_M taken as 3389.5 km).
const TW = [[1643594400519,-3836.9,-3498.0,-12751.3],[1643608800519,-3267.5,-8351.7,-986.3],[1643623200373,-2216.7,400.0,-11778.5],[1643637600373,-4755.5,-9290.6,-6480.7],[1643652000222,3.4,4047.1,-7470.5],[1643666400222,-4999.5,-7748.4,-10378.6],[1654826400611,-11324.3,1552.4,7501.0],[1654840800453,450.8,1047.4,-4538.5],[1654855200298,-13080.1,2918.4,4579.2],[1654869600298,1050.7,-1871.0,5850.3],[1654884000140,-12663.2,3809.8,901.6],[1654898400140,-5531.7,-606.7,9063.5],[1716170400737,-4847.2,-3883.4,12728.8],[1716184800557,463.2,-6386.8,-831.2],[1716199200413,-4772.3,-82.4,12301.4],[1716213600327,-1959.9,-9075.0,5465.5],[1716228000239,-3684.7,3676.8,9336.4],[1716242400150,-3722.4,-7985.7,9879.6],[1749952800192,-3688.5,-94.4,-8461.4],[1749967200115,-10695.5,-9831.1,-820.1],[1749981600038,-2558.5,735.3,-7846.5],[1749996000461,-11009.1,-9791.9,-1500.0],[1750010400380,-1319.5,1551.8,-6952.7],[1750024800300,-11260.2,-9700.4,-2166.4]];
const TW_EXT = [[1643591955519,10750.0],[1643604730519,266.4],[1643617472373,10752.2],[1643630199373,266.2],[1643643002222,10748.8],[1643655672222,266.9],[1643668451074,10752.7],
  [1654829279453,10792.6],[1654841963453,228.9],[1654854751298,10790.4],[1654867447298,229.0],[1654880187140,10792.4],[1654892935140,228.5],
  [1716169765745,10799.3],[1716182515585,223.7],[1716195262437,10799.9],[1716208013360,224.3],[1716220758283,10798.1],[1716233506205,223.5],[1716246254283,10800.5],
  [1749956878170,277.8],[1749970938095,11951.7],[1749985003020,277.5],[1749999058444,11947.6],[1750013119365,278.1],[1750027174287,11946.5]];
// Read from whole MOMAG day files for an audit of the tables, 2026-12-25 (the same team and papers; tools/tianwen_files.json).
// TW_WORST: the position in the file where the page's orbit was farthest off, on each of 101 days, [UT ms, x, y, z km], MSO,
// among the rows the team flags 00, after the day's first 256 kB and first 10 minutes (the orbits rest on those).
const TW_WORST = [
  [1637031002687,921.944,-806.701,3453.9],[1639222061908,501.646,532.152,3603.038],[1639426462671,810.091,-1721.866,3338.657],[1641438740490,711.795,1589.675,3250.53],[1641667902184,779.585,2281.134,2891.244],
  [1641847819148,23.727,-3725.061,3003.097],[1642049234087,806.701,4647.005,288.108],[1642245728341,-2294.692,254.212,-12791.973],[1643782334487,1623.571,3718.282,810.091],[1645997761123,1433.758,3494.574,-4897.828],
  [1647573069419,-5613.012,-2003.194,-10107.489],[1647914342450,-4738.521,-4877.49,4341.949],[1648176586886,-11256.53,-7084.055,-4104.685],[1648498063046,867.712,-562.657,4375.845],[1648548491734,2182.838,613.5,3131.898],
  [1648686992955,-11856.471,-6365.481,-4114.853],[1648930425379,2860.738,1155.82,2003.194],[1650765948996,1850.667,-444.025,4057.232],[1652963803838,-10256.627,-1260.894,6751.884],[1655097455095,3470.848,-1562.56,1247.336],
  [1656610601403,-9697.36,3172.572,9385.525],[1656727953614,3233.583,-1996.415,-301.666],[1657392016461,1969.299,-3152.235,4758.858],[1659555156985,742.301,738.911,-3769.124],[1659909649784,-3321.71,6260.407,-1460.874],
  [1659989310322,2104.88,-2606.526,-1769.319],[1660050244012,-5426.59,2511.619,12486.918],[1661696178861,1369.358,-1616.792,-2959.034],[1663885397543,145.748,5677.413,-457.583],[1665975536019,1555.781,3538.638,-1759.15],
  [1666460689107,1010.071,-332.171,-3494.574],[1666665790916,-999.902,-4541.93,-2257.407],[1667504434956,2060.816,2772.611,-1867.615],[1680804460782,2472.234,17.312,2860.308],[1681529891512,-10964.51,2494.413,-8431.852],
  [1683735643631,3021.688,-2115.009,1189.755],[1685850280392,1933.744,-777.638,3018.081],[1688067387052,1390.992,-30.423,3389.28],[1690172282309,-4938.06,-197.877,-12876.006],[1692392272391,-4492.618,303.378,-11702.522],
  [1694541338175,1548.163,459.158,3449.093],[1696681978934,2170.542,1792.523,2363.155],[1698802402199,-5481.365,-7619.934,3990.819],[1701423504556,3029.716,270.375,2832.301],[1703538688144,3682.192,584.856,414.585],
  [1705697374328,-12348.98,398.891,1413.737],[1707300970026,-11965.579,913.804,6489.866],[1707436799199,-2193.333,2365.495,-4004.031],[1707795275228,3009.481,-266.829,-2041.115],[1709987001032,1040.769,914.496,-3453.678],
  [1712179293053,522.915,1577.655,-3368.252],[1712266369381,-3962.674,-3124.635,12819.125],[1712409539532,2128.212,-1275.937,-2836.448],[1714422960169,734.977,1853.106,-3109.122],[1716579744224,-5021.272,-2706.3,12699.914],
  [1718706940379,1508.909,343.621,-3400.928],[1720848254239,2329.583,1744.412,-2164.535],[1723026778344,-11710.626,-6891.472,3580.314],[1725182279157,3235.854,1594.444,1083.52],[1727324738405,3657.561,-89.39,-957.332],
  [1729517242122,3484.009,-289.383,1108.262],[1731659447654,3447.81,-1297.655,949.81],[1733827117157,3074.747,-1921.69,1463.845],[1734591308796,1095.836,645.34,3559.997],[1735298876265,2443.705,-1560.463,2454.216],
  [1736241892006,1388.176,27.48,3404.006],[1737528104284,1860.321,-1436.934,3013.94],[1737836961647,1187.095,204.107,3470.698],[1740001559144,233.408,3033.029,2609.95],[1740957664023,424.839,3169.069,2372.256],
  [1740976126740,-4481.377,-213.913,-13794.803],[1742167544372,1109.88,822.006,3424.905],[1744289417993,-5649.228,-8651.564,-11242.634],[1745374534924,235.549,-3141.82,4103.625],[1745513830234,1549.433,1507.481,3004.899],
  [1745668686193,-6861.795,-8536.553,-10723.98],[1745795148541,1562.865,1301.598,3125.909],[1746414306203,1177.798,-355.117,3977.547],[1746919569520,2001.915,2644.226,1630.62],[1746975668061,2016.979,2995.76,1052.949],
  [1748606751043,2434.37,2711.394,746.187],[1750799912360,2548.769,2616.806,-1573.759],[1752550372184,-7677.683,-6135.296,6376.921],[1752685387732,3038.845,777.06,2490.378],[1752810012141,-13433.93,-7096.813,1283.09],
  [1752903254003,-9795.719,-2745.422,-6461.544],[1754049197131,-14292.847,-5358.471,1579.194],[1754110267802,-13004.112,-3446.499,-3134.61],[1755113450156,-11692.682,-4526.671,7114.423],[1757249545049,-8748.366,-2498.214,10193.949],
  [1758225615861,3572.938,-212.375,-1000.398],[1758315589814,-3682.426,-2239.321,10532.225],[1758337964978,3349.331,-94.748,-1494.069],[1759407184314,3810.762,-961.832,-314.171],[1761599787743,56.76,1057.52,-3889.4],
  [1761621667229,-10396.93,4741.983,4749.294],[1763697397137,-7160.651,2785.365,13180.194],[1764891377130,931.705,91.299,-3517.191],[1764919835658,1659.633,-1065.138,-3109.868],[1765876429216,1516.653,-1269.093,-3160.688],
  [1765975778656,-4429.453,1347.087,14580.108]];
// TW_ENDS: the last position in the file of every day that a gap follows (2025-01-07's file goes on to repeat one position)
const TW_ENDS = ["2021-12-11T14:18:09.908Z", "2022-01-08T19:59:10.184Z", "2022-01-13T04:55:51.087Z",
  "2022-03-18T23:55:45.419Z", "2022-03-25T23:59:42.842Z", "2022-03-31T00:39:22.955Z", "2022-06-30T23:59:45.246Z",
  "2022-10-22T20:32:54.107Z", "2022-11-03T23:59:59.810Z", "2023-11-01T01:33:23.198Z", "2024-02-07T10:16:10.026Z",
  "2024-04-04T23:59:59.330Z", "2024-12-19T07:39:40.782Z", "2025-01-07T15:15:27.928Z", "2025-04-23T06:59:42.834Z",
  "2025-07-15T07:07:11.113Z", "2025-12-17T23:59:59.433Z"];
{
  const dir = path.join(root, "assets/data/tianwen1"), idx = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
  M.useTianwen(idx, Object.fromEntries(idx.years.map(y => [y, JSON.parse(fs.readFileSync(path.join(dir, `${y}.json`), "utf8"))])));
  for (const [t, ...p] of TW) { const s = M.tianwen(t); ok(`Tianwen-1 ${new Date(t).toISOString().slice(0, 16)} from the MOMAG file's position`, s ? len(sub(M.components(M.mso(t), s.r), p)) : NaN, 0, 10, " km"); }
  for (const [t, h] of TW_EXT) { const s = M.tianwen(t); ok(`Tianwen-1 ${new Date(t).toISOString().slice(0, 16)} ${h < 1000 ? "periapsis" : "apoapsis"} altitude`, s ? len(s.r) - M.RM : NaN, h, 10, " km"); }
  const says = (t, re) => M.tianwen(t) === null && re.test(M.tianwenAbsence(t)) ? 0 : 1;
  ok("Tianwen-1: nothing before the first file", says(Date.UTC(2021, 10, 1), /begin on 2021-11-16\./), 0, 0);
  ok("Tianwen-1: no file while MOMAG was off (2023-01-10)", says(Date.UTC(2023, 0, 10), /^The MOMAG team has no file for this day\.$/), 0, 0);
  ok("Tianwen-1: a file that starts without positions (2022-01-09)", says(Date.UTC(2022, 0, 9, 12), /^Tianwen-1 is left out on this day: the start of its MOMAG file has too few positions for an orbit\.$/), 0, 0);
  ok("Tianwen-1: after the last orbit (2026-06-01)", says(Date.UTC(2026, 5, 1), new RegExp(`^The page's Tianwen-1 orbits end on 2025-12-17\\. MOMAG's files for 2026-04-24 to 2026-06-30 arrive empty \\(checked ${idx.read}\\)\\.$`)), 0, 0);
  ok("Tianwen-1: just after the last orbit (2025-12-18 00:00:30)", says(Date.UTC(2025, 11, 18, 0, 0, 30), /end on 2025-12-17\./), 0, 0);
  ok("Tianwen-1: 2023-12-15 (a 0.937-s time tag in its first minutes) has an orbit", M.tianwen(Date.UTC(2023, 11, 15, 12)) ? 0 : 1, 0, 0);
  ok("Tianwen-1: 2022-08-08 (jumps just over 3 m/s, no maneuver) is flown", M.tianwen(Date.UTC(2022, 7, 8, 12)) ? 0 : 1, 0, 0);
  { // on its own orbit, which runs into 2022-08-09's row without a step (2022-08-07's carried on missed it by 3.6 km)
    const y = JSON.parse(fs.readFileSync(path.join(dir, "2022.json"), "utf8")), k = y.t.findIndex(t => new Date(y.t0 + t * 1000).toISOString().startsWith("2022-08-09"));
    const t = y.t0 + y.t[k] * 1000, a = M.tianwen(t - 1), b = M.tianwen(t + 1);
    ok("Tianwen-1: the step where 2022-08-09's row takes over", a && b ? len(sub(a.r, b.r)) : NaN, 0, 1, " km");
  }
  ok("Tianwen-1: drawn from the first positions after a gap (2023-12-16 00:01)", M.tianwen(Date.UTC(2023, 11, 16, 0, 1)) ? 0 : 1, 0, 0);
  ok("Tianwen-1: a day whose file begins late (2024-02-08 12:00)", says(Date.UTC(2024, 1, 8, 12), /^Tianwen-1's positions in MOMAG's file for this day begin at \d\d:\d\d UTC\.$/), 0, 0);
  { // no orbit is drawn past its file's last position, and the card says when they stop
    const D = 864e5, at = (t) => new Date(t).toISOString(), ends = TW_ENDS.map(e => Date.parse(e)), files = JSON.parse(fs.readFileSync(path.join(__dirname, "tianwen_files.json"), "utf8"));
    for (const e of ends) {
      const mid = (Math.floor(e / D) + 1) * D, word = new RegExp(`^MOMAG's positions stop at ${at(e).slice(11, 16)} UTC on this day\\.$`), after = [e + 1, (e + mid) / 2, mid - 1];
      ok(`Tianwen-1 ${at(e).slice(0, 16)}: drawn to its last position, not after it, and the card says so`, M.tianwen(e - 1) && M.tianwen(e) && !after.some(t => says(t, word)) && !M.tianwen(mid) && !M.scene(e + 1).tianwenOrbit.length ? 0 : 1, 0, 0);
      ok(`Tianwen-1 ${at(e).slice(0, 10)}: the midnight after its end has no sentence of that day`, /stop at/.test(M.tianwenAbsence(mid)) ? 1 : 0, 0, 0);
    }
    // every row's orbit runs into the next row's state, or ends at one of those
    const rows = idx.years.flatMap(y => { const d = JSON.parse(fs.readFileSync(path.join(dir, `${y}.json`), "utf8")); return d.t.map((t, i) => [Math.round(d.t0 + t * 1000), Math.round(d.t0 + d.end[i] * 1000), d.v[i]]); });
    const open = rows.filter((r, i) => !(rows[i + 1] && r[1] === rows[i + 1][0]));
    same("Tianwen-1: the orbits that no next day's state ends, their ends", open.map(r => at(r[1])).join(), TW_ENDS.join());
    same("Tianwen-1: tianwen_files.json holds the same ends, read from the versions in the tables", files.ends.map(e => `${e.last} ${e.version}`).join(), open.map(r => `${at(r[1])} ${r[2]}`).join());
    // 2024-12-19: its file stops at 07:39, and the orbit was raised that afternoon: decoded telemetry has it at 3843.749 km
    // from Mars's center at 21:15:03.998 (D. Estévez, destevez.net/2024/12/tianwen-1-apoapsis-raise), where the orbit
    // before the maneuver, flown on, was drawn 117.6 km lower and, his axes read as Mars's equator of date, 2,873 km away
    ok("Tianwen-1: nothing drawn on 2024-12-19 after the orbit was raised (21:15)", says(Date.UTC(2024, 11, 19, 21, 15, 4), /^MOMAG's positions stop at 07:39 UTC on this day\.$/), 0, 0);
    ok("Tianwen-1: the day after it (2024-12-20)", says(Date.UTC(2024, 11, 20, 12), /^The MOMAG team has no file for this day\.$/), 0, 0);
    ok("Tianwen-1: the midnight the last orbit's day ends with (2025-12-18 00:00)", says(Date.UTC(2025, 11, 18), /end on 2025-12-17\./), 0, 0);
    ok("Tianwen-1: the eleven files with too few positions where they start", idx.noPositions.length === 11 && idx.noPositions.every(d => !says(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6), 12), /: the start of its MOMAG file has too few positions for an orbit\.$/)) ? 0 : 1, 0, 0);
  }
  { // how far off: the worst position of each checked day against what the index says of the day
    const day = (t) => new Date(t).toISOString().slice(0, 10), off = idx.off || {}, seen = {};
    for (const [t, ...p] of TW_WORST) {
      const s = M.tianwen(t), km = s ? len(sub(M.components(M.mso(t), s.r), p)) : NaN, known = off[day(t).replaceAll("-", "")];
      seen[day(t)] = km;
      if (known) ok(`Tianwen-1 ${new Date(t).toISOString().slice(0, 16)}: as far from the file's position as the index says`, km, known, 0.6, " km");
      else ok(`Tianwen-1 ${new Date(t).toISOString().slice(0, 16)}: the day's farthest from the file's positions`, km, 0, 10, " km");
      same(`Tianwen-1 ${day(t)}: the card's words`, `${M.scene(t).tianwen && M.scene(t).tianwen.off}`, known ? `up to ${known} km off on this day` : "null");
    }
    const days = Object.keys(seen), near = days.filter(d => seen[d] <= 10), far = days.reduce((a, b) => (seen[b] > seen[a] ? b : a));
    same("Tianwen-1: every day the index names is one of the checked ones", Object.keys(off).every(d => days.some(x => x.replaceAll("-", "") === d)), true);
    // the page's sentences say these numbers
    const html = fs.readFileSync(path.join(root, "app.html"), "utf8");
    same("Tianwen-1: the help text's count and largest difference are the check's", html.includes(`Checked against the team's own positions on ${days.length} days, Tianwen-1 stays within 10 km on ${near.length} of them. The largest difference is ${Math.round(seen[far])} km, on ${far}. Rows that the team flags in its files are left out of this check.`), true);
    // the card and the marker write scene().tianwen.off
    const view = fs.readFileSync(path.join(root, "js/hsoview.js"), "utf8"), card = /if \(sc\.tianwen\) mv \+= (`.+`);\n/.exec(view), mark = /if \(sc\.tianwen\) \{\n\s*const behind = hidden\(sc\.tianwen\.pos\), alt = (`.+`);\n/.exec(view);
    const text = (src, sc) => new Function("sc", "MC", "rgba", `return ${src}`)(sc, { tw: 0 }, () => "").replace(/<[^>]*>/g, ""), scene = (t) => M.scene(t);
    same("Tianwen-1: the card's line on 2022-08-08", card && /^Tianwen-1 [\d,]+ km altitude \(\|r\| − 3389\.5 km\), from MOMAG data \(USTC\)\. Up to 89 km off on this day\.$/.test(text(card[1], scene(Date.UTC(2022, 7, 8, 12)))), true);
    same("Tianwen-1: the card's line on a day not known to be off", card && /from MOMAG data \(USTC\)$/.test(text(card[1], scene(Date.UTC(2024, 4, 20, 12)))), true);
    same("Tianwen-1: the marker's words on 2022-08-08", mark && / km altitude .+\(USTC\), up to 89 km off on this day$/.test(text(mark[1], scene(Date.UTC(2022, 7, 8, 12)))), true);
  }
  { // New Year with the year before's table still loading, then failed: not "no file"
    const y25 = JSON.parse(fs.readFileSync(path.join(dir, "2025.json"), "utf8"));
    M.useTianwen(idx, { 2025: y25 });
    const t = Date.UTC(2025, 0, 1, 0, 1);
    M.tianwenYears[2024] = { loading: true };
    ok("Tianwen-1: 2025-01-01 00:01 while 2024's table loads", says(t, /^Loading Tianwen-1's orbit…$/), 0, 0);
    M.tianwenYears[2024] = { failed: true };
    ok("Tianwen-1: 2025-01-01 00:01 when 2024's table failed", says(t, /^Tianwen-1's orbit table could not be loaded\.$/), 0, 0);
    M.useTianwen(idx, Object.fromEntries(idx.years.map(y => [y, JSON.parse(fs.readFileSync(path.join(dir, `${y}.json`), "utf8"))])));
  }
  // in orbit: above the surface, and under the highest point of its remote-sensing orbit, through every table day
  let lo = Infinity, hi = 0, none = 0, tried = 0;
  for (let t = Date.UTC(2021, 10, 17); t < Date.UTC(2025, 11, 17); t += 37.3 * 3600e3) { const s = M.tianwen(t); tried++; if (!s) { none++; continue; } const h = len(s.r) - M.RM; lo = Math.min(lo, h); hi = Math.max(hi, h); }
  ok("Tianwen-1: lowest altitude over the tables", lo, 270, 90, " km"); ok("Tianwen-1: highest altitude over the tables", hi, 11500, 1000, " km");
  console.log(`     (${tried - none} of ${tried} moments have a position)`);
}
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
// The scene's rovers: at the landing site while a traverse is not in ("loading"), where it says once it is, none before landing.
{
  const at = (t) => Object.fromEntries(M.scene(t).rovers.map(r => [r.key, r]));
  const P = at(Date.UTC(2022, 2, 10, 12)).perseverance, C = at(Date.UTC(2022, 2, 10, 12)).curiosity;
  ok("rovers: Perseverance without its traverse is at its landing site, and says so", P && P.route === "loading" && P.wp.landing && P.wp.lat === M.ROVERS.perseverance.lat && P.sol === 375 ? 0 : 1, 0, 0);
  ok("rovers: Curiosity is where its traverse puts it", C && C.route === "ready" && C.wp.sol === 20 && Math.abs(len(C.pos) - 1) < 1e-9 ? 0 : 1, 0, 0);
  ok("rovers: before Perseverance landed there is only Curiosity", Object.keys(at(Date.UTC(2021, 1, 10))).join() === "curiosity" ? 0 : 1, 0, 0);
  ok("rovers: none in 2010", M.scene(Date.UTC(2010, 0, 1)).rovers.length, 0, 0);
}
// The imagery windows' addresses (js/hso.js, taken from its source): every picture a feed gives must be at a host the
// page's own policy (app.html, img-src) allows. The rows are from the feeds as they were on 2026-12-25; one or two sols of
// every year of each mission were read then, and gave mars.jpl.nasa.gov (Curiosity, sol 0 to past sol 2780, 2012 to
// mid-2020), mars.nasa.gov (the rest) and hirise.lpl.arizona.edu (every HiRISE picture) and no other host.
{
  const src = fs.readFileSync(path.join(root, "js/hso.js"), "utf8"), a = src.indexOf("  const nasaURL = "), b = src.indexOf("  /** Curiosity's REMS summaries by sol");
  const F = a > 0 && b > a ? new Function(`${src.slice(a, b)}\nreturn { nasaURL, hiriseURL, parsePerseverance, parseCuriosity, parseHirise, ROVER_FEED };`)() : null;
  ok("the windows' address rules are found in js/hso.js", F ? 0 : 1, 0, 0);
  const rules = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(fs.readFileSync(path.join(root, "app.html"), "utf8"))[1].split(";").map(s => s.trim().split(/\s+/));
  const allows = (kind, u) => { const r = rules.find(x => x[0] === kind); return !!r && typeof u === "string" && r.includes(new URL(u).origin); };
  const yes = (what, v) => same(what, !!v, true);
  const J = "https://mars.jpl.nasa.gov/msl-raw-images/", N = "https://mars.nasa.gov/msl-raw-images/";
  for (const [sol, day, file, host] of [[0, "2012-08-06T05:21:48.000Z", "msss/00000/mrdi/0000MD0000000000101504C00_DXXX.jpg", J], [1002, "2015-06-01T23:58:20.000Z", "msss/01002/mcam/1002ML0044400030305377C00_DXXX.jpg", J],
    [2703, "2020-03-14T11:46:32.000Z", "msss/02703/mcam/2703MR0141690000405450E01_DXXX.jpg", J], [2780, "2020-06-01T15:35:53.000Z", "msss/02780/mcam/2780ML0145560010606352C00_DXXX.jpg", J],
    [2882, "2020-09-14T12:59:05.000Z", "msss/02882/mcam/2882MR0150480040206001C00_DXXX.jpg", N], [5015, "2026-09-15T02:49:25.000Z", "msss/05015/mcam/5015MR1100140042600848C00_DXXX.jpg", N]]) {
    const it = { imageid: path.basename(file, ".jpg"), sol, instrument: "MAST_LEFT", date_taken: day, url: host.replace("https", sol < 2882 ? "http" : "https") + file, https_url: host + file, link: "/raw_images/1", is_thumbnail: false };
    const x = F.parseCuriosity({ items: [it], more: false }, sol).items[0];
    same(`Curiosity sol ${sol}: the picture's address`, x && x.large, N + file);
    yes(`Curiosity sol ${sol}: the policy allows it (and its thumbnail)`, x && allows("img-src", x.large) && allows("img-src", x.small));
    same(`Curiosity sol ${sol}: its page at NASA`, x && x.page, "https://mars.nasa.gov/raw_images/1");
  }
  same("a host that only ends like NASA's is refused", F.nasaURL("https://mars.jpl.nasa.gov.example.org/a.jpg"), null);
  same("http is refused", F.nasaURL("http://mars.jpl.nasa.gov/a.jpg"), null);
  same("only the host is rewritten", F.nasaURL("https://mars.jpl.nasa.gov/x/https://mars.jpl.nasa.gov/a.jpg"), "https://mars.nasa.gov/x/https://mars.jpl.nasa.gov/a.jpg");
  same("another NASA host stays", F.nasaURL("https://www.nasa.gov/a"), "https://www.nasa.gov/a");
  const E = "https://mars.nasa.gov/mars2020-raw-images/pub/ods/surface/sol/00375/ids/edr/browse/zcam/ZR7_0375_0700242409_367EBY_N0110108ZCAM01016_0340LMJ01";
  const p = F.parsePerseverance({ images: [{ imageid: "ZR7_0375_0700242409_367EBY_N0110108ZCAM01016_0340LMJ", sol: 375, title: "Mars Perseverance Sol 375: Right Mastcam-Z Camera", date_taken_utc: "2022-03-11T03:54:13.692",
    image_files: { small: `${E}_320.jpg`, medium: `${E}_800.jpg`, large: `${E}_1200.jpg`, full_res: `${E}.png` }, camera: { instrument: "MCZ_RIGHT" }, link: "https://mars.nasa.gov/mars2020/multimedia/raw-images/ZR7_0375_0700242409_367EBY_N0110108ZCAM01016_0340LMJ", sample_type: "Full" }] }, 375)[0];
  yes("Perseverance sol 375: the policy allows the picture and its thumbnail", p && allows("img-src", p.large) && allows("img-src", p.small));
  const H = "https://hirise.lpl.arizona.edu/PDS/EXTRAS/RDR/ESP/ORB_073200_073299/ESP_073212_1060/ESP_073212_1060_COLOR";
  const h = F.parseHirise({ ODEResults: { Products: { Product: { pdsid: "ESP_073212_1060_COLOR", Observation_time: "2022-03-10T00:15:51.021", Center_latitude: "-73.9", Center_longitude: "10", Product_files: { Product_file: [".abrowse.jpg", ".browse.jpg", ".JP2", ".thumb.jpg"].map(s => ({ URL: H + s })) } } } } })[0];
  same("HiRISE: the browse image", h && h.browse, `${H}.browse.jpg`);
  const R = "https://hirise.lpl.arizona.edu/PDS/EXTRAS/RDR/ESP/ORB_073200_073299/ESP_073220_2585/ESP_073220_2585_RED";
  const g = F.parseHirise({ ODEResults: { Products: { Product: [{ pdsid: "ESP_073220_2585_RED", Observation_time: "2022-03-10T16:00:00.000", Product_files: { Product_file: [".NOMAP.browse.jpg", ".browse.jpg", ".NOMAP.thumb.jpg", ".thumb.jpg"].map(s => ({ URL: R + s })) } }] } } })[0];
  same("HiRISE: the small thumbnail before the unprojected one", g && `${g.thumb} ${g.browse}`, `${R}.thumb.jpg ${R}.browse.jpg`);
  yes("HiRISE: the policy allows it and its thumbnail", h && allows("img-src", h.browse) && allows("img-src", h.thumb));
  // Tianwen-1 has an orbit here and no window: ?open=tianwen1 and ?solo=tianwen1 open the page as if it were not named.
  const opens = /\n  const hasWindow = \(key\) => (.+);\n/.exec(src), page = /\n  const hasPage = \(key\) => ([^;]+);/.exec(src);
  yes("addresses: the two guards are found in js/hso.js, and used", opens && page && /if \(hasWindow\(key\)\) open\(key\);/.test(src) && /if \(!hasPage\(key\)\) return false;/.test(src));
  if (opens && page) {
    const entry = (k) => new Function(`return ${new RegExp(`\\n    ${k}: (\\{.+?\\}),`).exec(src)[1]}`)(), CRAFT = { mro: entry("mro"), tianwen1: entry("tianwen1"), maven: { mission: "maven" } };
    const by = (cond, k) => !!new Function("CRAFT", "PANELS", "MARS_WIN", "window", "key", `return ${cond}`)(CRAFT, {}, new Set(["mro"]), {}, k);
    same("addresses: ?open= opens MRO and MAVEN, not Tianwen-1 or a name it does not know", ["mro", "maven", "tianwen1", "toString"].map(k => by(opens[1], k)).join(), "true,true,false,false");
    same("addresses: ?solo= gives MAVEN a tab of its own, not MRO or Tianwen-1", ["maven", "mro", "tianwen1"].map(k => by(page[1], k)).join(), "true,false,false");
  }
  yes("the policy allows the rovers' feeds and their traverses", ["perseverance", "curiosity"].every(k => allows("connect-src", F.ROVER_FEED[k](1, 0)) && allows("connect-src", M.ROVERS[k].traverse)));
}
// (How a rover's route is asked for, kept and told about: tools/rover_route_check.js.)
mroFiles.then(() => {
  console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} passed`);
  process.exit(bad ? 1 : 0);
});

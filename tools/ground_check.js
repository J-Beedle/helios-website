/* Checks the ground data of the LEO view (js/airsky.js, js/ground-data.js, js/ground.js, js/ground-window.js): what an airport's report says of the sky and
 * which report counts, the requests to the Mesonet and their pace, the magnetometer servers' answers, the quiet day, the arrows' direction, length and
 * turn with the globe, what is said when a server fails, and what app.html has to name. No network: the answers are made here, or are rows
 * received on 2026-12-22. Run: node tools/ground_check.js */
"use strict";
const fs = require("fs"), path = require("path"), zip = (t) => require("zlib").gzipSync(Buffer.from(t));
global.window = globalThis;
require("../js/igrf14.js");
const Aur = require("../js/aurora-now.js");
/* Every request that has not ended, of every layer: its place in line, its answer and the reading of it. Kept here because a layer that is put aside still
 * ends what it had asked for (ended, below). */
const open = new Set(), watched = (D) => { const make = D.Gate; D.Gate = (...a) => { const g = make(...a), ask = g.ask; g.ask = (...b) => { const p = ask(...b), out = () => open.delete(p); open.add(p); p.then(out, out); return p; }; return g; }; return D; };
const Air = require("../js/airsky.js"), A = Air._test, Data = watched(require("../js/ground-data.js")), Ground = Object.assign(require("../js/ground.js"), { STATIONS: Data.STATIONS }), W = require("../js/ground-window.js");
const T = Object.assign({}, Data, W._test);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL " + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m}: ${a} is not ${b} ± ${tol}`);
const DEG = Math.PI / 180, DAY = 864e5, HOUR = 3600e3, MIN = 60e3, U = (s) => Date.parse(s);

// ── the main field's coefficients: every digit of IAGA's table ──
{
  // sums over the 104 coefficients of each epoch, and over each one times its place, in hundredths of nT, from igrf14coeffs.txt as read on 2026-12-28
  const I = globalThis.IGRF14, sums = (rows) => rows.map(a => [a.length, a.reduce((s, x) => s + Math.round(x * 100), 0), a.reduce((s, x, i) => s + Math.round(x * 100) * (i + 1), 0)]);
  eq(I.epochs, [2000, 2005, 2010, 2015, 2020, 2025], "the epochs of IGRF-14");
  eq(I.g.map(a => a[0]), [-29619.4, -29554.63, -29496.57, -29441.46, -29403.41, -29350], "its axial dipole, as published");
  eq(sums([...I.g, I.gSV]), [[104, -2609670, 767620], [104, -2618379, 644885], [104, -2621213, 540179], [104, -2623269, 440714], [104, -2631548, 341432], [104, -2644970, 224480], [104, -2610, -19380]], "g and its change a year");
  eq(sums([...I.h, I.hSV]), [[104, 181450, -714140], [104, 157977, -726780], [104, 134380, -728309], [104, 107347, -740488], [104, 76828, -772066], [104, 48760, -815100], [104, -5420, -11790]], "h and its change a year");
}

// ── samples that jump ──
{
  // Sanikiluaq, 2024-03-24, as CDAWeb sent its one-minute means: two minutes with seconds in which the whole field is gone
  const row = `2024-03-24T07:09:00.000Z,11937.100,1084.9000,55257.100,1.2,1.3,0.9,1.2,1.3,0.9,120.00000,120.00000,120.00000
2024-03-24T07:10:00.000Z,11936.454,1084.3768,55256.268,1499.9017,136.26026,6943.4441,1499.9017,136.26026,6943.4441,120.00000,120.00000,120.00000
2024-03-24T07:11:00.000Z,12144.162,1099.5512,56190.950,1.1095576,1.3853326,0.49283154,1.1095576,1.3853326,0.49283154,120.00000,120.00000,120.00000
2024-03-24T07:12:00.000Z,6298.9382,571.22968,28878.860,6085.0339,551.83093,28121.823,6085.0339,551.83093,28121.823,120.00000,120.00000,119.00000
2024-03-24T07:13:00.000Z,6036.5249,549.94669,27976.990,6079.7587,553.88679,28177.380,6079.7587,553.88679,28177.380,120.00000,120.00000,120.00000
2024-03-24T07:14:00.000Z,12118.196,1104.1849,56188.449,1.3931809,3.3425962,0.66688264,1.3931809,3.3425962,0.66688264,120.00000,120.00000,120.00000`;
  const a = T.parseCda(row, { by: "x" }, 1), d = T.intoDay(U("2024-03-24"), a);
  eq(a.bad.map(t => new Date(t).toISOString().slice(11, 16)), ["07:10", "07:12", "07:13"], "one-minute means whose samples jump are left out");
  eq([...d.cut].sort((x, y) => x - y), [430, 432, 433], "and the day keeps which they are"); ok(Number.isNaN(d.v[3 * 432]) && Math.abs(d.v[3 * 431] - 12144.162) < 0.01 && Math.abs(d.v[3 * 434] - 12118.196) < 0.01, "a gap, with the minutes beside it as they were");
  // the ten-minute means of its quiet day, 2024-03-17
  const q = T.parseCda(`2024-03-17T13:45:00.000Z,12263.576,1147.6839,56123.786,0.74343987,0.79711662,0.15699015,0.74,0.79,0.15,1200,1200,1200
2024-03-17T13:55:00.000Z,11035.168,1031.7796,50502.078,3674.8905,343.60008,16825.190,3674.8905,343.60008,16825.190,1200,1200,1199
2024-03-17T14:05:00.000Z,12257.836,1144.6573,56123.015,1.3344068,0.56382076,0.16887226,1.33,0.56,0.16,1200,1200,1200`, { by: "x" }, 10), e = T.intoDay(U("2024-03-17"), q);
  eq([q.bad.length, e.cut.size, e.n], [10, 10, 20], "a ten-minute mean is left out whole"); ok(T.levelOf(e.v).range < 8, `the quiet day then moves by ${T.levelOf(e.v).range.toFixed(1)} nT, not by 1,200`);
  // a storm: the largest spread seen at eight stations on 2024-05-11 was 215 nT
  eq([T.parseCda("2024-05-11T00:00:00.000Z,11000,900,55000,215,120,80,1,1,1,1,1,1", { by: "x" }, 1).bad.length, T.intoDay(U("2024-05-11"), T.parseCda("2024-05-11T00:00:00.000Z,11000,900,55000,215,120,80", { by: "x" }, 1)).cut], [0, null], "a storm's minute stays");
  eq([T.cutSays([{ code: "SNKQ", n: 3 }], true), T.cutSays([{ code: "SNKQ", n: 1 }], true), T.cutSays([{ code: "SNKQ", n: 0 }], true), T.cutSays([{ code: "SNKQ", n: 3 }, { code: "FCC", n: 0 }], false)],
    [" 3 minutes are left out: the samples in them jump by thousands of nT.", " 1 minute is left out: the samples in it jump by thousands of nT.", "", " Left out because the samples jump by thousands of nT: 3 min at SNKQ."], "the caption says so");
}
// ── the list of quiet days that travels with the page ──
{
  eq([T.QUIET.length / 4, new Date(T.LISTED).toISOString().slice(0, 10)], [430, "2026-11-01"], "January 1991 to October 2026");
  const of = (t) => T.quietNear(U(t)).map(q => new Date(q.day).toISOString().slice(0, 10) + "/" + q.rank);
  eq(of("2024-03-24"), ["2024-02-19/1", "2024-02-03/2", "2024-03-17/1", "2024-03-16/2", "2024-04-25/1", "2024-04-24/2"], "February to April 2024, as GFZ's list has them");
  eq([of("1991-01-10")[0], of("2026-12-22").slice(-2)], ["1991-01-07/1", ["2026-10-19/1", "2026-10-25/2"]], "its first month, and its last for a later date");
  let bad = 0; for (let i = 0; i < 430; i++) for (const q of T.quietNear(Date.UTC(1991, i, 15)).filter(q => new Date(q.day).getUTCMonth() === i % 12)) if (new Date(q.day).getUTCFullYear() !== 1991 + Math.floor(i / 12)) bad++; ok(!bad, "every day is one of its month");
  eq(T.quietDays(U("2024-03-24T06:10Z"), T.quietNear(U("2024-03-24")), [], U("2026-12-22")).map(q => [new Date(q.day).toISOString().slice(0, 10), q.says]), [["2024-03-17", "the quietest day of its month"], ["2024-03-16", "the second quietest day of its month"], ["2024-04-24", "the second quietest day of its month"], ["2024-04-25", "the quietest day of its month"]], "the nearest four for 2024-03-24");
  eq(of("2013-01-15").slice(2, 4), ["2013-01-01/1", "2013-01-22/2"], "January 2013 in the order of GFZ's own file (qd20102019.txt, read on 2026-12-24)");
}
// ── whose terms ──
eq(["CLF", "MAW", "FCC"].map(c => T.termsOf(c).says), ["under the terms of the Bureau Central de Magnétisme Terrestre", "CC BY 4.0, Commonwealth of Australia (Geoscience Australia)", "CC BY-NC 4.0"], "the license by institute");
ok(Ground.STATIONS.filter(s => s.cda).every(s => T.THANKS[T.netOf(s)]), "every network of CDAWeb's has its sentence of thanks");
// ── what the servers send ──
{
  // College, 2024-05-11, as received; then a missing and a not-recorded value (99999, 88888)
  const a = T.parseGin({ datetime: ["2024-05-11T03:00:00.000Z", "2024-05-11T03:01:00.000Z", "2024-05-11T03:02:00.000Z"], X: [11960.3, 12030.2, 99999], Y: [3142.7, 3179.8, 88888], Z: [54280.2, 54251.6, 54281], F: [55674.55, 55662.1, 99999],
    "@info": { institute: "USGS", iaga_code: "CMO", data_type: "definitive", sample_period: 60, embargo_applied: false } });
  eq(a.t, [U("2024-05-11T03:00Z"), U("2024-05-11T03:01Z"), U("2024-05-11T03:02Z")], "INTERMAGNET times");
  near(a.v[0], 11960.3, 1e-6, "INTERMAGNET north"); near(a.v[4], 3179.8, 1e-6, "INTERMAGNET east"); ok(Number.isNaN(a.v[6]) && Number.isNaN(a.v[7]) && a.v[8] === 54281, "its fill values are gaps");
  eq([a.grade, a.by], ["definitive", "USGS"], "the state of the data and who made them");
  // an answer in another form never passes for a day without data, which would be kept for a month
  const no = (f) => { try { f(); return ""; } catch (e) { return e.name; } }, moved = { status: "moved", message: "This service has a new form" };
  eq([no(() => T.parseGin(moved)), no(() => T.parseGin({ datetime: [], X: [] })), no(() => T.parseUsgs(moved)), no(() => T.parseCda("<html>Down for maintenance</html>", {})), no(() => T.parseMade(moved)), no(() => T.parseMade({ Error: ["Internal error"] })), no(() => T.parseMade({ FileDescription: [{ Name: "https://example.org/x.csv" }] })), no(() => T.parseDaily("<html></html>")), no(() => T.parseQuietList("<html></html>"))], Array(9).fill("SyntaxError"), "another form: refused, from each server");
  eq([T.parseGin({ datetime: ["2024-05-11T03:00:00.000Z"], X: [99999], Y: [99999], Z: [99999] }).t.length, T.parseMade({ Message: [], Warning: [], Status: ["No data available for the specified time range."], Error: [] }), T.parseMade({ FileDescription: [{ Name: "https://cdaweb.gsfc.nasa.gov/tmp/a.csv.gz" }] }), T.parseQuietList("").length], [1, null, "https://cdaweb.gsfc.nasa.gov/tmp/a.csv.gz", 0], "a day without data, as each server says it");
  // data that must not be measured from the quiet day: of a lower state than its, and left behind by the station
  const D1 = U("2024-05-11"), D2 = U("2024-05-22"), LATE = U("2026-12-22"), left = (a, b, now = LATE, d = D1, q = D2) => T.leftOut(d, a, q, b, now);
  eq([left("adjusted", "quasi-def"), left("adjusted", "definitive"), left("quasi-def", "definitive"), left("definitive", "definitive"), left("adjusted", "adjusted"), left("definitive", "adjusted")], [true, true, false, false, false, false], "Arti, 2024-05-11: preliminary data beside a quasi-definitive quiet day");
  eq([left("adjusted", "quasi-def", U("2024-08-01"), D2, D1), left("adjusted", "quasi-def", LATE, D2, D1)], [false, true], "a day after the quiet day: only not published yet, until a year has passed");
  eq([left("reported", "adjusted", U("2024-05-30")), left("reported", "quasi-def", U("2024-05-30"), D2, D1), left("reported", "reported"), left("", "definitive")], [true, true, false, false], "data as sent have no fixed zero; a state not known is let through");
  const u = T.parseUsgs({ times: ["2026-12-22T09:30:00.000Z", "2026-12-22T09:31:00.000Z"], values: [{ id: "X", values: [12312.737, null] }, { id: "Y", values: [3300.1, 3301] }, { id: "Z", values: [54400, 54401] }] });
  near(u.v[0], 12312.737, 1e-6, "USGS north"); ok(Number.isNaN(u.v[3]) && u.v[4] === 3301, "USGS null is a gap");
  const d = T.intoDay(U("2024-05-11"), a);
  eq([d.n, d.until], [2, U("2024-05-11T03:01Z")], "a day by the minute: values and the last of them"); near(d.v[3 * 180], 11960.3, 1e-2, "at its minute");
  near(T.median([3, 1, NaN, 2]), 2, 0, "median, odd"); near(T.median([4, 1, 2, 3]), 2.5, 0, "median, even"); ok(Number.isNaN(T.median([NaN])), "median of nothing");
  // a quiet day: X 12000 ± 10, Y 3000, Z 54000
  const q = new Float32Array(4320); for (let m = 0; m < 1440; m++) { q[3 * m] = 12000 + 10 * Math.sin(m / 1440 * 2 * Math.PI); q[3 * m + 1] = 3000; q[3 * m + 2] = 54000; }
  const l = T.levelOf(q); near(l.x, 12000, 0.1, "level north"); near(l.y, 3000, 0, "level east"); near(l.z, 54000, 0, "level down"); near(l.range, 20 * 12000 / Math.hypot(12000, 3000), 0.05, "the day's horizontal range");
}
// ── the ground magnetometers of CDAWeb: rows as received on 2026-12-22, and how their axes lie ──
{
  const gill = ["#              ************************************", "UT__yyyy-mm-ddThh:mm:ss.sssZ,MAGNETIC_NORTH_-_H_(@_1_)_nT,MAGNETIC_EAST_-_E_(@_2_)_nT,VERTICAL_DOWN_-_Z_(@_3_)_nT,CNTS", "2024-03-24T06:09:00.000Z,11785.596,339.60385,57721.830,14.045172",
    "2024-03-24T06:10:00.000Z,11784.176,334.61734,57695.269,11.022752", "2024-03-24T06:11:00.000Z,-1.0E31,-1.0E31,-1.0E31,0", "2024-03-24T06:12:00.000Z,39257.7,NaN,56639.0,0", "#  ", "# Generated by CDAWeb on: Tue Dec 22 07:12:17 2026"].join("\n");
  const a = T.parseCda(gill, { by: "CARISMA" }); eq([a.t.length, a.t[1], a.grade, a.by], [4, U("2024-03-24T06:10Z"), "level 2", "CARISMA"], "Gillam: a mean for each minute, at its middle"); near(a.v[3], 11784.176, 1e-9, "its first axis"); near(a.v[4], 334.61734, 1e-9, "its second");
  ok(a.v.slice(6, 9).every(Number.isNaN) && Number.isNaN(a.v[10]), "fill values and NaN are gaps"); eq(T.parseCda(gill.split("\n").slice(0, 2).join("\n"), {}).t.length, 0, "an answer without data: its header alone");
  { const g = T.parseCda("2024-05-11T06:00:00.000Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,-1.0E31,-1.0E31\n2024-05-11T06:01:00.000Z,11785,339,57721,2400,3,8\n2024-05-11T06:02:00.000Z,11785,339,57721,NaN,NaN,NaN", {}); eq([g.bad.map(x => new Date(x).getUTCMinutes()), g.v.map(x => Number.isFinite(x) ? 1 : 0).join("")], [[1], "000000111"], "a gap has a fill value for its spread: it is a gap, not a jump"); }
  const ten = T.parseCda("2024-03-17T00:05:00.000Z,100,10,1\n2024-03-17T00:15:00.000Z,200,20,2\n2024-03-17T00:35:00.000Z,400,40,4", {}, 10), day = T.intoDay(U("2024-03-17"), ten);
  eq([day.n, [0, 5, 10, 14, 15, 19, 30, 39].map(m => Math.round(day.v[3 * m]))], [30, [100, 100, 150, 190, 200, 200, 400, 400]], "ten-minute means drawn out to minutes: between two middles in a line, and nothing over a gap");
  // IGRF-14's field on the ground against observatories' own levels (medians of a quiet day, INTERMAGNET), 2024-05-22 and 2024-03-17
  for (const [c, day, X, Y, Z] of [["CMO", "2024-05-22", 12228.4, 3398.9, 54809.4], ["FCC", "2024-03-17", 9971.7, -199.8, 57031.1]]) {
    const s = Ground.STATIONS.find(q => q.code === c), F = T.mainField(s.lat, s.lon, U(day)); near(Math.atan2(F.east, F.north) / DEG, Math.atan2(Y, X) / DEG, 0.5, `${c}: IGRF-14's declination is the station's`); near(F.north, X, 130, `${c}: north`); near(F.down, Z, 260, `${c}: down (the rock under a station adds its own)`);
  }
  // the axes, from levels as received: The Pas's have not moved since 2006; Prince George's turned; Fort Simpson's were geographic in 2006, and in 2020 nobody knows
  const ax = (c, day, x, y) => T.axesOf(c.lat ? c : Ground.STATIONS.find(q => q.code === c), { x, y }, U(day));
  for (const [d, x, y] of [["2006-09-15", 12509.2, -225.6], ["2008-02-24", 12564.4, -308.6], ["2012-02-17", 12755.5, -450.6], ["2016-02-22", 12919.7, -558.1], ["2020-02-25", 13118.1, -580.8], ["2024-03-17", 13291.8, -663.1]]) { const A = ax("TPAS", d, x, y); near(A.turn, 8.6, 0.12, `The Pas, ${d}: the turn of its axes`); ok(A.ok && A.about === 3, "and good to a few degrees"); }
  near(ax("PGEO", "2008-02-24", 17633.8, 491.4).turn, 18.0, 0.1, "Prince George, 2008"); near(ax("PGEO", "2024-03-17", 18332.8, -1781.7).turn, 22.3, 0.1, "and 2024"); ok(ax("PGEO", "2024-03-17", 18332.8, -1781.7).about === 10, "its level is 16 % above IGRF's: 10° at worst");
  // levels as INTERMAGNET's server gave them on 2026-12-24
  const fit = (c, day, x, y, grade = "adjusted") => T.fits(Data.BY_CODE.get(c), { x, y }, U(day), grade);
  eq([fit("AIA", "2024-03-17", -146.2, -182.6), fit("NUR", "2024-03-16", 14821, 3), fit("SHU", "2026-03-19", 19712, -166), fit("FRD", "2026-12-13", 21779, 38), fit("DED", "2019-02-25", 9176, -34)], [false, false, false, false, false], "not the Earth's field, or along magnetic north");
  eq([fit("AIA", "2024-03-24", 19548.7, 5396), fit("NUR", "2024-05-11", 14555, 1934), fit("KIR", "2024-03-17", 10505, 220), fit("KIR", "2026-12-13", 10469, 321), fit("SBA", "2024-03-17", -9164, 9984), fit("SBA", "2026-12-13", -9156, 10123), fit("YAK", "2015-03-17", 13422, -4942), fit("VOS", "2026-12-13", -7453, -11058), fit("CSY", "2024-03-17", -1307, -8787), fit("SBA", "2022-12-10", -10313, 5736, "definitive")], Array(10).fill(true), "the Earth's field, on magnetic rock too");
  { const day = (x, y, n = 1440) => { const v = new Float32Array(4320).fill(NaN); for (let m = 0; m < n; m++) { v[3 * m] = x; v[3 * m + 1] = y; v[3 * m + 2] = 5e4; } return v; }, S = Data.BY_CODE.get("LYC"), F = T.mainField(S.lat, S.lon, U("2026-12-13")), L = { x: F.north, y: F.east }, one = (dx, n, fin) => T.sameZero(S, { v: day(F.north + dx, F.east, n), n, grade: fin ? "definitive" : "adjusted" }, U("2026-12-13"), { level: L, grade: fin ? "definitive" : "quasi-def" });
    eq([one(-400, 1440, false), one(-1200, 1440, false), one(-1200, 1440, true), one(-2500, 60, false), one(-3500, 60, false)], [true, false, true, true, false], "a day against its quiet day: another zero in preliminary data; an hour of a storm passes"); }
  eq([ax("FSIM", "2006-09-15", 9741.1, 4247.5).ok, ax("FSIM", "2020-02-13", 4333.1, -9582.2).ok, ax("FSIM", "2024-03-17", 11202.8, -994.4).ok, ax({ lat: 68.6, lon: -95.9 }, "2024-01-07", 10484.6, 996.6).ok, ax("FSIM", "2022-02-26", 39257.7, NaN).ok], [false, false, true, false, false], "axes far from magnetic north, and levels that are not the Earth's field, are not used");
  near(ax("FSIM", "2024-03-17", 11202.8, -994.4).turn, 23.3, 0.1, "Fort Simpson, 2024: the declination of February 2007 (23.4°), not today's (18.2°)");
  // Churchill from both archives, 2024-03-24: CDAWeb's H, E, Z less their level, turned, against INTERMAGNET's north, east, down less theirs
  const A = ax("FCC", "2024-03-17", 9981.3, 128.5); near(A.turn, -2.2, 0.1, "Churchill: the turn of CDAWeb's axes (its notes: IGRF of February 2007, -1.7°)");
  for (const [t, H, E, Z, n, e, d] of [["04:30", 10075.7, 101.526, 56966.7, 95.0, -28.6, -86.7], ["05:00", 9966.5, 98.052, 56947.8, -14.3, -28.9, -105.5], ["06:10", 9709.39, -5.38517, 57038.5, -277.2, -124.8, -13.3], ["07:20", 9857.01, 65.6243, 57079.4, -125.5, -59.6, 27.0], ["08:05", 9786.72, 70.0752, 57315.5, -196.1, -51.5, 261.6]]) {
    const [N, O] = T.toNorth(H - 9981.3, E - 128.5, A.turn); ok(Math.hypot(N - n, O - e) < 5 && Math.abs(Z - 57052.8 - d) < 2, `Churchill at ${t} UT from both archives: ${N.toFixed(1)}, ${O.toFixed(1)}, ${(Z - 57052.8).toFixed(1)} and ${n}, ${e}, ${d} nT`);
  }
  eq([T.turnedSays([{ code: "TPAS", axes: { ok: true, about: 3 } }], true), T.turnedSays([{ code: "FCC" }], true), T.turnedSays([{ code: "FSIM", axes: { ok: false } }], true), T.turnedSays([{ code: "FCC" }, { code: "GILL", axes: { ok: true, about: 3 } }, { code: "KUUJ", axes: { ok: true, about: 10 } }], false)],
    ["The data have axes of their own, called magnetic north and east. They are turned so that the quiet day's field points to the magnetic north of IGRF-14. Directions are good to a few degrees. ", "", "The axes of its data do not fit magnetic north, so the record is shown as it came. ",
      "At GILL and KUUJ the data have axes of their own, called magnetic north and east. They are turned so that the quiet day's field points to the magnetic north of IGRF-14. Directions are good to about 10°. "], "and the window says so");
}
// ── the quiet day: the list as WDC Kyoto serves it, and NOAA's table, both as received ──
{
  const list = T.parseQuietList(["2023-03-01T00:00:00Z,27,13,28,29,17,16,11,21,26,8,24,23,15,5,3,20", "2023-04-01T00:00:00Z,12,16,17,20,11,8,13,9,14,22,24,23,27,29,28,20", "2023-05-01T00:00:00Z,18,17,5,29,3,27,30,26,15,4,20,6,10,21,22,20",
    "2024-02-01T00:00:00Z,19,3,21,23,20,8,22,18,2,15,27,5,29,26,28,20", "2024-03-01T00:00:00Z,17,16,30,11,20,18,2,29,12,6,24,23,3,25,21,20", "2024-04-01T00:00:00Z,25,24,13,22,28,2,3,10,12,23,19,16,20,26,15,20"].join("\n"));
  eq(list.length, 12, "two days a month"); eq([list[0].day, list[0].rank, list[1].day], [U("2023-03-27"), 1, U("2023-03-13")], "the first month's two");
  const pick = (s) => T.quietDays(U(s), list, [], U("2026-12-22T10:00Z")).map(q => new Date(q.day).toISOString().slice(0, 10));
  eq(pick("2024-03-24T06:10Z"), ["2024-03-17", "2024-03-16", "2024-04-24", "2024-04-25"], "the quiet day of 2024-03-24, and the ones after it"); eq(pick("2023-04-24T04:10Z").slice(0, 2), ["2023-04-16", "2023-04-12"], "the quiet day of 2023-04-24");
  ok(/quietest day of its month/.test(T.quietDays(U("2024-03-24T06:10Z"), list, [], U("2026-12-22T10:00Z"))[0].says), "and what it is called");
  const table = [":Product: Daily Geomagnetic Data          DGD.txt", "#  Date        A     K-indices", "2026 12 12     3  1 0 2 1 1 1 0 1     3  0 0 2 3 1 0 0 0     4   1.00  0.33  1.67  1.00  1.00  0.67  1.33  1.33",
    "2026 12 13     1  0 0 0 1 1 1 0 0     1  0 0 0 0 1 0 0 0     2   0.33  0.33  0.00  0.33  0.67  0.67  0.33  0.00", "2026 12 21     2  0 0 0 0 1 1 0 0     1  0 0 0 0 0 0 0 0     1   0.00  0.33  0.00  0.33  0.33  0.67  0.33  0.00",
    "2026 12 22    -1 -1-1-1-1-1-1-1-1    -1 -1-1-1-1-1-1-1-1    -1  -1.00 -1.00 -1.00 -1.00 -1.00 -1.00 -1.00 -1.00"].join("\n");
  const daily = T.parseDaily(table);
  eq(daily.map(d => [new Date(d.day).toISOString().slice(0, 10), d.A]), [["2026-12-12", 4], ["2026-12-13", 2], ["2026-12-21", 1]], "NOAA's table: the planetary A, and no row for a day without one");
  const now = T.quietDays(U("2026-12-22T10:00Z"), [], daily, U("2026-12-22T10:00Z"));
  eq(now.map(q => new Date(q.day).toISOString().slice(0, 10)), ["2026-12-13", "2026-12-12"], "the present: the lowest A whose data are out everywhere, a day late (not yesterday)");
  ok(/lowest planetary A index of the last 30 days/.test(now[0].says) && /second lowest/.test(now[1].says), "and what they are called");
  ok(!T.quietDays(U("2024-03-17T06:00Z"), [], [], U("2026-12-22T10:00Z")).length, "no list: no quiet day, and nothing in its place");
}
// ── arrows on the globe ──
const unit = (la, lo) => [Math.cos(la * DEG) * Math.cos(lo * DEG), Math.cos(la * DEG) * Math.sin(lo * DEG), Math.sin(la * DEG)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
{
  near(T.along(60, 20, 0, 10)[0], 70, 1e-9, "north: up the meridian"); near(T.along(60, 20, 0, 10)[1], 20, 1e-9, "and along it"); near(T.along(60, 20, 180, 10)[0], 50, 1e-9, "south: down it");
  near(T.along(0, 0, 90, 10)[1], 10, 1e-9, "east, on the equator"); near(T.along(0, 0, 270, 10)[1], -10, 1e-9, "west"); ok(T.along(64.87, -147.86, 90, 1)[1] > -147.86, "east of College is east");
  near(T.along(85, 0, 0, 10)[0], 85, 1e-9, "over the pole and down the other side"); near(Math.abs(T.along(85, 0, 0, 10)[1]), 180, 1e-6, "on the far meridian");
  for (const [la, lo, az, arc] of [[64.87, -147.86, 200, 12], [82.5, -62.35, 40, 13], [-66.67, 140, 300, 7]]) near(Math.acos(dot(unit(la, lo), unit(...T.along(la, lo, az, arc)))) / DEG, arc, 1e-6, "an arrow's arc is its length");
  eq([T.azimuth(1, 0), T.azimuth(0, 1), T.azimuth(-1, 0), T.azimuth(0, -1)], [0, 90, 180, 270], "azimuths of north, east, south, west");
  eq([[-300, 0], [0, 100], [100, 0]].map(v => T.turned(...v)).map(v => v.map(x => x + 0)), [[0, -300], [-100, 0], [0, 100]], "the turn: a fall in the north part is a westward current, an eastward change a southward one, a northward change an eastward one");
  for (const [n, e] of [[-300, 20], [55, -210], [-10, -10]]) near((T.azimuth(...T.turned(n, e)) - T.azimuth(n, e) + 360) % 360, 90, 1e-9, "the turn is 90° clockwise, seen from above");
  // a line current overhead (Biot and Savart): the field below it, turned, is the current's direction
  for (const az of [270, 90, 235]) {
    const I = [Math.cos(az * DEG), Math.sin(az * DEG), 0], r = [0, 0, 110], B = [I[1] * r[2] - I[2] * r[1], I[2] * r[0] - I[0] * r[2], I[0] * r[1] - I[1] * r[0]];   // north, east, down; r: from the wire down to the ground
    near(T.azimuth(...T.turned(B[0], B[1])), az, 1e-9, `a current toward ${az}°, from the field it makes under it`);
  }
  eq([90, 101, 740, 2300, 6500].map(T.fullScale), [100, 150, 800, 3000, 7000], "the longest arrow's change");
  for (const full of [100, 150, 800, 3000]) for (const r of [230, 414, 1600]) { const k = T.keyChange(full, r), px = r * Math.sin(T.ARC_MAX * k / full * DEG); ok(k <= full && px <= 96.01 && px > 5, `the key's arrow fits: ${k} nT is ${px.toFixed(0)} px at ${r} px and ${full} nT`); }
  eq([10, 80, 190, 300, 350].map(T.pointName), ["north", "east", "south", "northwest", "north"], "points of the compass");
  near(T.distanceKm(64.87, -147.86, 65.12, -147.43), 34.5, 1.5, "College to Poker Flat, km");
  const p = T.dipole(U("2015-01-01")), m = T.magnetic(64.87, -147.86, p); near(Math.asin(p[2]) / DEG, 80.31, 0.05, "the dipole's pole in 2015, latitude (IAGA: 80.31° N, 72.61° W)"); near(Math.atan2(p[1], p[0]) / DEG, -72.61, 0.05, "and longitude"); near(m.lat, 65.6, 0.4, "College's dipole latitude");
  { const all = T.running(U("2024-03-24")), one = T.spread(all, 1), four = T.spread(all, 4); ok(one.length < four.length && four.length <= all.length && one.every(s => four.includes(s)) && ["CMO", "BRW", "YKC", "FCC", "ABK", "BLC"].every(c => one.some(s => s.code === c)), `stations drawn: ${one.length} of ${all.length} at 1×, ${four.length} at 4×`);
    ok(one.every((a, i) => one.every((b, k) => k <= i || T.distanceKm(a.lat, a.lon, b.lat, b.lon) >= (b.cda ? 200 : 300))), "none closer than 300 km at 1×, 200 km for the ones beside cameras");
    ok(one.findIndex(s => s.cda) > one.findLastIndex(s => !s.cda), "INTERMAGNET's come first"); ok(!T.running(Date.now() - 4 * DAY).some(s => s.cda) && T.running(Date.now() - 6 * DAY).some(s => s.cda), "CDAWeb's stations: none for the last five days"); console.log(`  at 1×: ${one.length} stations (${one.map(s => s.code).join(" ")}); at 4×: ${four.length} of ${all.length}`); }
  const line = T.lineOf(Ground.STATIONS.find(s => s.code === "FCC"), T.running(U("2024-03-24")), T.dipole(U("2024-03-24")));
  ok(line.length >= 4 && line.some(r => r.s.code === "FCC") && line.every((r, i) => !i || r.lat <= line[i - 1].lat), `the stations near Churchill's meridian, north to south: ${line.map(r => r.s.code).join(" ")}`);
}
// ── what an airport's report says of the sky: reports as received, of 2007, 2024 and 2026 ──
{
  const sky = (raw) => { const r = A.read(raw); return [r.state, A.skyWords(r)]; };
  for (const [raw, state, words, why] of [
    ["CYVP 240300Z 24006KT 15SM SKC M17/M22 A3013", "clear", "clear", "an observer saw no cloud"],
    ["PFYU 240456Z AUTO 02004KT 10SM CLR 01/M06 A2959 RMK AO2 SLP036 T00111056 FZRANO", "clear", "no cloud up to about 3,700 m, as far as the automatic station sees", "Fort Yukon, automatic"],
    ["CYXS 240600Z AUTO 25002KT 9SM CLR M05/M12 A2972 RMK SLP101", "clear", "no cloud found", "Prince George, automatic"],
    ["ESNQ 240420Z AUTO 00000KT 9999 NCD M19/M21 Q1015", "clear", "no cloud found", "Kiruna, no cloud detected"],
    ["ESNQ 210820Z 19005KT CAVOK M08/M11 Q1003", "low", "no cloud below 1,500 m", "Kiruna, CAVOK: it does not say that the sky is clear"],
    ["BGBW 240550Z 09008KT 9999 NSC M12/M15 Q1012", "low", "no cloud below 1,500 m", "Narsarsuaq, no significant cloud: the same"],
    ["CYZF 240400Z 10011KT 15SM FEW240 M11/M20 A3001 RMK CI2 SLP188", "few", "few clouds at 7.3 km", "Yellowknife"],
    ["CYYN 240500Z AUTO 10012G18KT 9SM SCT120 M06/M12 A2988 RMK SLP162", "sct", "scattered clouds at 3.7 km", "Swift Current"],
    ["ENSB 240420Z VRB02KT 9999 FEW018 BKN200 M19/M21 Q1015 RMK WIND 1400FT 03003KT", "bkn", "broken clouds at 6.1 km", "Longyearbyen: the layer that covers most, not the lowest"],
    ["PABA 240452Z 26015KT 10SM BKN004 OVC070 M06/M07 A2975 RMK AO2 SLP083 T10561067 FZRANO", "ovc", "overcast at 2.1 km", "Kaktovik"],
    ["KIOW 240452Z AUTO 11009KT 10SM BKN042 BKN055 OVC110 02/M06 A3013 RMK AO2 SLP210 T00171056", "ovc", "overcast at 3.4 km", "Iowa City"],
    ["ESNQ 240420Z AUTO 22003KT 8000 -SN BKN003/// OVC044/// M14/M15 Q0997", "ovc", "overcast at 1.3 km", "Kiruna, automatic: the kind of cloud unknown (///), the amount known"],
    ["ESNQ 240520Z AUTO 23003KT 9999 -SN VV026 M16/M18 Q0998", "hidden", "sky hidden above 790 m", "Kiruna, vertical visibility"],
    ["BGBW 262350Z AUTO 06004KT 0800NDV SN VV011/// M02/M03 Q0999", "hidden", "sky hidden above 340 m", "Narsarsuaq, automatic: the kind of cloud unknown (///) after the height"],
    ["KMWN 240451Z 30058KT 0SM BLSN FZFG VV000 M12/M12 RMK VRY LGT ICG 410401148", "hidden", "sky hidden", "Mount Washington in fog"],
    ["KMWN 240550Z 31040KT 100SM BKN/// FEW000 SCT200 M15/M15", "sct", "scattered clouds at 6.1 km", "Mount Washington: cloud below the station does not cover its sky"],
    ["KMWN 240550Z 31040KT 100SM OVC/// M15/M15", "clear", "cloud only below the station", "and nothing above it"],
    ["BGBW 240550Z AUTO 06025G37KT 9999NDV ///110/// 07/M09 Q0999", null, "the report does not say how much cloud there is", "an amount that is not known"],
    ["PABA 240952Z AUTO 26015KT 10SM M06/M07 A2975 RMK AO2", null, "the report does not say how much cloud there is", "nothing said of the sky is not a clear sky"],
    ["ENSB 240550Z 14018KT 0800 +SN BLSN VV008 M05/M06 Q0985 TEMPO 4000 BKN012", "hidden", "sky hidden above 240 m", "the forecast after TEMPO is not the sky of the moment"],
  ]) eq(sky(raw), [state, words], why);
  const wx = (raw) => { const r = A.read(raw); return [r.wx, r.falls]; };
  for (const [raw, words, falls, why] of [
    ["CYVP 240500Z 24008KT 15SM -SN OVC066 M18/M22 A3013", ["light snow"], "snow", "Kuujjuaq"], ["CYYN 240600Z 05015KT 3SM -FZRA -SN OVC010 M01/M02 A2950", ["light freezing rain", "light snow"], "rain", "the first one falls most"],
    ["CYRB 240400Z 12003KT 25SM IC SCT030 M32/M36 A3028", ["ice crystals"], null, "ice crystals can fall from a clear sky"], ["CHBG 090600Z 05015KT 15SM DRSN SCT140 M17/M20 A2950", ["drifting snow"], null, "snow blown along the ground does not fall"],
    ["CYYR 240600Z 05015KT 15SM VCSH FEW030 01/M02 A2950 RMK -SN", ["showers nearby"], null, "nor what is nearby, nor a remark"], ["ENSB 210820Z 19005KT 6000 -SHSN BKN020 M08/M11 Q1003 RESN", ["light snow showers"], "snow", "showers; what is over (RE) is left out"],
    ["PAEI 241155Z 36003KT 10SM BCFZFG FEW100 M07/M08 A2940", ["patches of freezing fog"], null, "fog in patches"], ["KIOW 240507Z AUTO 10008KT 4SM UP BKN024 02/M04 A3013", ["precipitation"], null, "a kind the station could not tell has no sign"],
  ]) eq(wx(raw), [words, falls], why);
  eq([A.read("ESNQ 240420Z AUTO 22003KT 9999 NCD M14/M15 Q0997").temp, A.read("PFYU 240556Z AUTO 03006KT 10SM SCT120 00/M06 A2957").temp, A.read("CYSY 240556Z 03006KT 10SM SCT120").temp], [-14, 0, null], "the temperature");
  // the card's line: the airport, how far, when, the words, and what the station cannot see
  const line = (code, km, at, raw) => A.cardLine(Air.AIRPORTS[code], km, { at: U(at), r: A.read(raw) });
  eq(line("gill", 5.2, "2024-03-24T06:00Z", "CYGX 240600Z 24006KT 15SM -SN BKN068 M17/M22 A3013"), "Airport CYGX, 5 km away, 06:00 UT: broken clouds at 2.1 km, light snow, −17 °C.", "a camera's card");
  eq(line("fykn", 0.4, "2024-03-24T05:56Z", "PFYU 240556Z AUTO 03006KT 10SM SCT120 00/M06 A2957"), "Airport PFYU, beside the camera, 05:56 UT: scattered clouds at 3.7 km, 0 °C. The station is automatic and sees cloud up to about 3,700 m.", "an automatic station of Alaska's");
  eq(line("fykn", 0.4, "2024-03-24T04:56Z", "PFYU 240456Z AUTO 02004KT 10SM CLR 01/M06 A2959"), "Airport PFYU, beside the camera, 04:56 UT: no cloud up to about 3,700 m, as far as the automatic station sees, 1 °C.", "said once");
  eq(line("pgeo", 9, "2024-03-24T06:00Z", "CYXS 240600Z AUTO 25002KT 9SM CLR M05/M12 A2972"), "Airport CYXS, 9 km away, 06:00 UT: no cloud found, −5 °C. The station is automatic. Cloud above its reach is not reported.", "one of Canada's");
  eq(line("nrsq", 3, "2024-03-24T05:50Z", "BGBW 240550Z 09008KT CAVOK M12/M15 Q1012"), "Airport BGBW, 3 km away, 05:50 UT: no cloud below 1,500 m, −12 °C. Higher cloud is left out of such a report.", "CAVOK");
  eq(line("wash", 0, "2024-03-24T04:51Z", "KMWN 240451Z 30058KT 0SM BLSN FZFG VV000 M12/M12"), "Mount Washington Observatory, beside the camera, 04:51 UT: sky hidden, blowing snow, freezing fog, −12 °C.", "Mount Washington is not an airport");
  eq([A.spoken({ at: U("2024-03-24T06:00Z"), r: A.read("CYVP 240600Z 24008KT 15SM -SN OVC066 M18/M22") }), A.spoken({ at: 0, r: A.read("PABA 240952Z AUTO 26015KT 10SM M06/M07") }), A.spoken(null)], ["overcast, snow falling, by the airport at 06:00 UT", "", ""], "for a screen reader");
}
// ── which report counts ──
{
  const by = A.parseAnswer(["station,valid,metar", "ENSB,2024-03-24 04:50,ENSB 240450Z 00000KT 9999 FEW018 SCT200 M19/M21 Q1015", 'ENSB,2024-03-24 04:20,"ENSB 240420Z VRB02KT 9999 FEW018 BKN200 M19/M21 Q1015"', "CYSY,2024-03-24 04:00,M", "nonsense"].join("\n")), at = (s) => { const r = A.reportAt(by.get("ENSB"), U(s)); return r && new Date(r.at).toISOString().slice(11, 16); };
  eq([...by.keys()], ["ENSB"], "a missing report is none"); eq([at("2024-03-24T04:19Z"), at("2024-03-24T04:20Z"), at("2024-03-24T04:49Z"), at("2024-03-24T06:00Z"), at("2024-03-24T06:01Z")], [null, "04:20", "04:20", "04:50", null], "the last one before the moment, 70 minutes old at most");
  eq(A.merge(by, A.parseAnswer("ENSB,2024-03-24 04:50,ENSB 240450Z 00000KT 9999 FEW018 SCT200 M19/M21 Q1015\nENSB,2024-03-24 05:20,ENSB 240520Z 00000KT CAVOK M19/M21 Q1015")).get("ENSB").length, 3, "newer reports are put in, each once");
  // the sites and their airports: positions of the cameras as the page has them
  const file = JSON.parse(fs.readFileSync(path.join(__dirname, "../assets/data/live/asi-sites.json"), "utf8")), sites = new Map((Array.isArray(file) ? file : file.sites).map(s => [s.code, s]));
  for (const [c, a] of Object.entries(Air.AIRPORTS)) { const s = sites.get(c), km = s && A.apart(s.lat, s.lon, a.lat, a.lon); ok(s && km <= 35 && Air.IDS.includes(a.id), `${c}: a camera site, its airport ${a.id} at ${km && km.toFixed(1)} km`); }
  near(A.apart(65.12, -147.43, 64.80, -147.88), 41.4, 0.6, "Poker Flat to Fairbanks is past 35 km: none for it"); eq(["pfrr", "atha", "luck", "pina", "rabb", "snap"].filter(c => Air.AIRPORTS[c]), [], "nor for the others without one");
}
// ── the comparison of 2026-12-22: 301 camera-hours, the page's reading against the one made by hand then ──
{
  const f = process.env.SKY_COMPARISON;                     // (comparison.csv with metar.json's reports beside it, kept outside the site)
  if (f && fs.existsSync(f)) {
    const rows = fs.readFileSync(f, "utf8").trim().split("\n").map(l => l.split(",")), h = rows.shift(), col = (k) => h.indexOf(k); let n = 0, off = [];
    const OK = { clear: [0, 0], low: [0, 0], few: [1, 2], sct: [3, 4], bkn: [5, 7], ovc: [8, 8], hidden: [8, 8] };
    for (const r of rows) {
      const told = r[col("airport_reports")], mean = r[col("airport_oktas_mean")]; if (!told || mean === "") continue;
      const st = told.split(" / ").map(x => A.read(`CYXX 010000Z 00000KT 15SM ${x.trim() || "SKC"} M01/M02`).state).filter(Boolean); if (!st.length) continue; n++;
      const lo = Math.min(...st.map(s => OK[s][0])), hi = Math.max(...st.map(s => OK[s][1])); if (+mean < lo - 0.51 || +mean > hi + 0.51) off.push(`${r[0]} ${r[2]} ${told} ${mean} ${st}`);
    }
    ok(!off.length, `the ring's state holds the hand count of eighths: ${off.length} of ${n} do not: ${off.slice(0, 5).join(" | ")}`); console.log(`  comparison.csv: ${n} camera-hours with reports read`);
  }
}
// ── the ring: its shape alone tells the state ──
{
  const draw = (state, falls) => { const log = []; let dash = []; const g = new Proxy({ setLineDash: (d) => { dash = d; }, arc: (x, y, r, a, b) => log.push(["arc", +r.toFixed(1), +((b - a) / 2 / Math.PI).toFixed(2), dash.length ? "dashes" : ""]), moveTo: () => log.push(["line"]) }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } }); A.ring(g, 50, 50, 4, state, falls); return JSON.stringify(log); };
  const all = [...Object.keys(Air.STATES).map(s => draw(s)), draw("ovc", "snow"), draw("ovc", "rain")]; eq(new Set(all).size, all.length, "each state and each sign is drawn its own way, without color");
  eq(["clear", "few", "sct", "bkn", "ovc"].map(s => Air.STATES[s].part), [0, 0.25, 0.5, 0.75, 1], "closed as far as the sky is covered"); eq(Air.KEY.map(k => k[0]).sort(), [...Object.keys(Air.STATES), "rain", "snow"].sort(), "the key has them all");
  ok(Air.KEY.every(([k]) => /^<svg.*aria-hidden="true".*<\/svg>$/.test(Air.svg(k))), "as pictures a screen reader passes over"); eq(new Set(Air.KEY.map(([k]) => Air.svg(k))).size, Air.KEY.length, "each its own");
}
// ── where the airport and UCalgary's classifier differ ──
{
  const v = (cloudy, confidence = 87) => ({ cloudy, confidence });
  eq([A.differ(v(true), "clear"), A.differ(v(true, null), "sct"), A.differ(v(false), "ovc"), A.differ(v(false), "hidden")], ["UCalgary's classifier says cloudy, 87 % confidence. The two differ.", "UCalgary's classifier says cloudy. The two differ.", "UCalgary's classifier says not cloudy, 87 % confidence. The two differ.", "UCalgary's classifier says not cloudy, 87 % confidence. The two differ."], "both are named");
  eq([A.differ(v(true), "bkn"), A.differ(v(true), "ovc"), A.differ(v(false), "few"), A.differ(v(false), "clear"), A.differ(v(true), "low")], ["", "", "", "", ""], "where they agree, or where the report leaves higher cloud out, nothing is said");
  eq([A.differ(v(true), "clear", true), A.differ(v(false), "ovc", true), A.differ(v(true), "ovc", true), A.differ(v(true), "low", true)], ["The airport and UCalgary's classifier differ.", "The airport and UCalgary's classifier differ.", "", ""], "where the card gives the verdict in a line of its own, it is not said twice");
  // Rankin Inlet, 2026-04-02 06 UT: the Moon 100 % lit, 21° up; and a night without one
  require("../js/skymosaic.js");
  eq([A.moonWords(62.82, -92.11, U("2026-04-02T06:00Z")), A.moonWords(62.82, -92.11, U("2026-04-16T06:00Z"))], [" A bright Moon is up there (100 % lit).", ""], "and a bright Moon, where one is up");
}
// ── the tables ──
{
  const S = Ground.STATIONS, sites = JSON.parse(fs.readFileSync(path.join(__dirname, "../assets/data/live/asi-sites.json"), "utf8")), list = Array.isArray(sites) ? sites : sites.sites;
  eq(new Set(S.map(s => s.code)).size, S.length, "each station once"); ok(S.every(s => Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180 && s.from < s.to && s.name), "positions, dates and names");
  const p = T.dipole(U("2015-01-01")); ok(S.every(s => Math.abs(T.magnetic(s.lat, s.lon, p).lat) >= 47.8), "all poleward of 47.8° dipole latitude");
}
// ── the layer, with a made-up server ──
/* Each station's field is IGRF-14's on the quiet day; on the day it is `change` more. At CDAWeb's stations the data's first axis is laid `lay(code)`° from
 * magnetic north. */
const FIELD = new Map(), field = (code) => { if (!FIELD.has(code)) { const s = Data.BY_CODE.get(code), F = T.mainField(s.lat, s.lon, U("2024-03-17")); FIELD.set(code, [F.north, F.east, F.down].map(Math.round)); } return FIELD.get(code); };
const lay = (code) => ({ TPAS: -3, GILL: 2, FSIM: 5, KIAN: 25 }[code] || 0);
function fakeServer(change, log) {
  let flying = 0, most = 0;
  global.fetch = async (url, how = {}) => {
    const t = Date.now(); flying++; most = Math.max(most, flying); log.push({ url: url + (how.body || ""), t }); log.most = most;
    await new Promise(r => setTimeout(r, 60)); flying--;
    if (/month_qddays/.test(url)) return { ok: true, status: 200, text: async () => "2024-02-01T00:00:00Z,19,3,21,23,20,8,22,18,2,15,27,5,29,26,28,20\n2024-03-01T00:00:00Z,17,16,30,11,20,18,2,29,12,6,24,23,3,25,21,20\n2024-04-01T00:00:00Z,25,24,13,22,28,2,3,10,12,23,19,16,20,26,15,20" };
    if (/cdaweb.*\/datasets$/.test(url) && how.method === "POST") {
      const q = JSON.parse(how.body).TextRequest, code = q.DatasetRequest.DatasetId.replace("THG_L2_MAG_", "");
      if (q.DatasetRequest.VariableName[0] !== `thg_mag_${code.toLowerCase()}` || q.Format !== "CSV" || q.Compression !== "Gzip") return { ok: false, status: 400, text: async () => "" };
      return { ok: true, status: 200, text: async () => JSON.stringify(code === "KUUJ" ? { Warning: ["No data available"] } : { FileDescription: [{ Name: `https://cdaweb.gsfc.nasa.gov/tmp/${code}|${q.TimeInterval.Start}|${q.TimeInterval.End}|${q.BinData.Interval}.csv` }] }) };
    }
    const f = /cdaweb\.gsfc\.nasa\.gov\/tmp\/(\w+)\|([^|]+)\|([^|]+)\|([\d.]+)\.csv$/.exec(url);
    if (f) {
      const s = Ground.STATIONS.find(s => s.code === f[1]), F = T.mainField(s.lat, s.lon, U("2024-03-17")), turn = Math.atan2(F.east, F.north) / DEG + lay(s.code), rows = ["# made up"];
      for (let x = U(f[2]) + f[4] * 500; x < U(f[3]); x += f[4] * 1000) { const [n, e, d] = x < U("2024-03-18") ? [0, 0, 0] : change(s.code), [h, o] = T.toNorth(F.north + n, F.east + e, -turn); rows.push(`${new Date(x).toISOString()},${h.toFixed(4)},${o.toFixed(4)},${(F.down + d).toFixed(4)},1`); }
      return { ok: true, status: 200, blob: async () => new Blob([zip(rows.join("\n"))]) };   // a .csv.gz file
    }
    const m = /GINServices\?Request=GetData&observatoryIagaCode=(\w+)&.*dataStartDate=([\d-]+)&dataDuration=1&publicationState=Best%20available&orientation=XYZF&format=json$/.exec(url);
    if (!m) return { ok: false, status: 404, text: async () => "" };
    const code = m[1], a = U(m[2]), quiet = m[2] === "2024-03-17", [n, e, d] = quiet ? [0, 0, 0] : change(code), j = { datetime: [], X: [], Y: [], Z: [], "@info": { institute: `Institute of ${code}`, data_type: code === "BLC" && !quiet ? "adjusted" : "definitive" } };
    const [N, E, D] = field(code); for (let x = a; x < a + DAY; x += MIN) { const gap = code === "FCC" && !quiet && new Date(x).getUTCHours() === 7; j.datetime.push(new Date(x).toISOString()); j.X.push(gap ? 99999 : N + n); j.Y.push(gap ? 99999 : E + e); j.Z.push(gap ? 99999 : D + d); }
    return { ok: true, status: 200, text: async () => JSON.stringify(j) };
  };
}
const ctx = new Proxy({}, { get: (t, k) => (k === "measureText" ? () => ({ width: 20 }) : k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
/** The view over (lat, lon), north up, as the LEO view has it: here GSE is taken to be geographic turned by `spin`° about the pole. */
function view(lat, lon, spin, ms, extra) {
  const M = [Math.cos(spin * DEG), -Math.sin(spin * DEG), 0, Math.sin(spin * DEG), Math.cos(spin * DEG), 0, 0, 0, 1], mul = (v) => siteMul(M, v);
  const n = mul(unit(lat, lon)), east = mul([-Math.sin(lon * DEG), Math.cos(lon * DEG), 0]), north = mul([-Math.sin(lat * DEG) * Math.cos(lon * DEG), -Math.sin(lat * DEG) * Math.sin(lon * DEG), Math.cos(lat * DEG)]);
  return Object.assign({ ctx, dpr: 1, W: 1400, H: 800, ms, e: [700, 400], r: 300, basis: { right: east, down: north.map(x => -x), toward: n }, geo: M, zoom: 1, center: [lat, lon], quick: false, hovered: null }, extra);
}
const pause = (ms) => new Promise(r => setTimeout(r, ms));
/* The checks of the present have a fixed one, `iso`, until what this returns is called: the page's own list of quiet days ends in October 2026 and a day of it is zero for
 * 120 days, and just after 00 UT a station has nothing of the new day yet. (On the real clock two of them failed about 00 UT on 2026-12-26, and six fail from the end of February 2027 on.) */
const clockAt = (iso) => { const real = Date.now, off = U(iso) - real(); Date.now = () => real() + off; return () => { Date.now = real; }; };
// (the view's own matrix product, read from js/hsoview.js: the frames' convention is its)
const siteMul = new Function(`${/const mul = \(m, v\) => .*;/.exec(fs.readFileSync(path.join(__dirname, "../js/hsoview.js"), "utf8"))[0]} return mul;`)();
(async () => {
  {
    const t = "2024-03-24T06:10:00.000Z,11784.176,334.61734,57695.269\n".repeat(1441);
    eq(await T.unzip(new Blob([zip(t)])) === t, true, "a gzip file's text"); eq(await T.unzip(new Blob([t])) === t, true, "text that came unpacked is taken as it is"); eq(await T.unzip(new Blob([])), "", "an empty file");
    ok(await T.unzip(new Blob([zip(t)]), 1000).then(() => false, () => true), "a file that inflates past the limit is refused"); ok(await T.unzip(new Blob([zip(t).subarray(0, 60)])).then(() => false, () => true), "a file cut short is refused");
  }
  // The layer paces its requests by the clock, three a second. Its tests run on a clock five times as fast: a minute instead of five.
  const SPEED = 5, realNow = Date.now, realWait = global.setTimeout, began = realNow();
  Date.now = () => Math.round(began + (realNow() - began) * SPEED); global.setTimeout = (f, ms = 0, ...a) => realWait(f, ms / SPEED, ...a);
  const log = [], NOW = U("2024-03-24T06:10Z"); let playing = false;
  const change = (code) => ({ CMO: [-300, 0, 0], YKC: [0, 200, 0], FCC: [100, 100, -50], BRW: [0, 0, 80], BLC: [2000, 0, 0], TPAS: [-200, 0, 5], FSIM: [0, 150, 0] }[code] || [-150, 40, 10]);   // (Baker Lake: preliminary data, far off)
  fakeServer(change, log);
  const L = Ground.layer({ request() {}, span: () => [NOW - 2 * HOUR, NOW + 2 * HOUR], playing: () => playing });
  const draw = (lat, lon, spin = 0, ms = NOW, extra) => { L.begin(view(lat, lon, spin, ms, extra)); L.drawArrows(); L.drawMarks([], 4, true); L.drawKey(10, 700); return new Map(L.drawn.map(m => [m.code, m])); };
  draw(62, -110);
  await pause(300);
  ok(!log.length, "off: nothing is asked for");
  L.set(true); let at = draw(62, -110);
  { const was = ctx.roundRect, keyAt = (sun) => { let b = null; ctx.roundRect = (...r) => { b = b || r; }; L.drawKey(412, 816, sun); ctx.roundRect = was; return b && b[1] + b[3]; };
    eq([keyAt(null), keyAt([[580, 766], [563, 789]]), keyAt([[700, 766], [690, 789]])], [816, 758, 816], "the key stands above the Sun's mark where the two would meet"); }
  ok(at.size > 12 && [...at.values()].every(m => m.n == null && m.why), `on: ${at.size} stations in view, open until their data are in`);
  const bare = ["BLC", "KIAN", "KUUJ"];                   // left out by the station, unclear axes, and no data at CDAWeb
  for (let k = 0; k < 260 && [...at.values()].some(m => m.n == null && !bare.includes(m.code) || /Loading/.test(m.why || "")); k++) { await pause(250); at = draw(62, -110); }
  for (let n = -1, calm = 0; calm < 4;) { calm = n === log.length ? calm + 1 : 0; n = log.length; await pause(900); at = draw(62, -110); }   // (until nothing more is asked for, on a busy computer too)
  const asked = log.length, gaps = log.slice(1).map((x, i) => x.t - log[i].t);
  ok([...at.values()].every(m => m.n != null || bare.includes(m.code)), `every station in view has a value (${[...at.values()].filter(m => m.n == null).map(m => m.code + " " + m.why).join(", ")})`);
  { const b = at.get("BLC"), r = L.record(L.stationOf("BLC"), NOW - 2 * HOUR, NOW + 2 * HOUR);
    ok(b.n == null && !b.tip && /left this day out of its quasi-definitive data/.test(b.why), "a day the station left out: no arrow, and the reason: " + b.why); ok(/[A-Z]{3} has only preliminary data, not drawn/.test(L.info().count), "and the card counts it: " + L.info().count);
    eq([r.left, r.grade, Math.round(r.v[0]), r.by], [true, "adjusted", 2000, "Institute of BLC"], "its record is there for the window, marked"); }
  const cda = [...at.keys()].filter(c => L.stationOf(c).cda);
  ok(cda.length > 8, `CDAWeb's stations among them: ${cda.join(" ")}`); { const none = asked - 2 * (at.size - cda.length) - 4 * (cda.length - 1); ok(none === 1 || none === 2, `none for the list of quiet days, which travels with the page; two for each station (its day and its quiet day), four where CDAWeb makes the means first, one or two where it has none (two when its quiet day was asked for before the answer): ${asked}, so ${none} there`); }
  for (const [c, want, az] of [["TPAS", [-200, 0, 5], 180], ["FSIM", [0, 150, 0], 90], ["GILL", [-150, 40, 10], T.azimuth(-150, 40)]]) { const m = at.get(c); eq([m.n, m.e, m.d].map(x => Math.round(x) + 0), want, `${c}: axes laid ${lay(c)}° from magnetic north, turned to geographic`); near(m.az, az, 0.1, `${c}: and its arrow`); }
  ok(/do not fit magnetic north/.test(at.get("KIAN").why) && !at.get("KIAN").tip && /KIAN has data that do not fit the Earth's field there, not drawn/.test(L.info().count), "axes 25° off: no arrow, and the reason"); ok(/^CDAWeb has no data for this day\.$/.test(at.get("KUUJ").why), "nothing at CDAWeb: said so"); ok(L.info().cda, "the card credits CDAWeb");
  { const posts = log.map(x => x.url).filter(u => u.includes('"THG_L2_MAG_TPAS"')); eq(posts.map(u => /"Start":"([^"]+)","End":"([^"]+)"/.exec(u).slice(1).concat(/"Interval":(\d+)/.exec(u)[1]).join(" ")), ["2024-03-23T23:59:30.000Z 2024-03-24T23:59:30.000Z 60", "2024-03-17T00:00:00.000Z 2024-03-18T00:00:00.000Z 600"], "The Pas: its day in one-minute means centered on the minute, its quiet day in ten-minute means"); }
  ok(log.most <= 3 && Math.min(...gaps) >= 300, `at most 3 in flight (${log.most}) and 3 a second (least gap ${Math.min(...gaps)} ms)`);
  eq(new Set(log.map(x => x.url)).size, asked, "nothing asked twice");
  eq(["CMO", "YKC", "FCC", "BRW"].map(k => { const m = at.get(k); return [Math.round(m.n), Math.round(m.e), Math.round(m.d)]; }), [[-300, 0, 0], [0, 200, 0], [100, 100, -50], [0, 0, 80]], "the change from the quiet day");
  eq([["tpas", 53.99, -100.94], ["atha", 54.60, -113.64], ["luck", 51.15, -107.26]].map(q => L.cameraNotes(q[1], q[2], NOW).join(" ")), ["Magnetometer TPAS, beside the camera, 06:10 UT: north −200, east 0, down +5 nT, changed since the quiet day Mar 17, 2024.", "Magnetometer MEA, 19 km away, 06:10 UT: north −150, east +40, down +10 nT, changed since the quiet day Mar 17, 2024.", ""], "a camera's card names the magnetometer within 100 km, if there is one");
  near(at.get("CMO").az, 180, 1e-3, "College: a fall in the north part points south"); near(at.get("YKC").az, 90, 1e-3, "Yellowknife: an eastward change points east"); near(at.get("FCC").az, 45, 1e-3, "Churchill: north and east, northeast");
  // on the screen: from above each station north is up and east is right; with the globe turned the arrow turns with it
  const dir = (m) => { const v = [m.tip[0] - m.x, m.tip[1] - m.y]; return (Math.atan2(v[0], -v[1]) / DEG + 360) % 360; }, s = (c) => L.stationOf(c);
  for (const [c, want] of [["CMO", 180], ["YKC", 90], ["FCC", 45]]) { const m = draw(s(c).lat, s(c).lon).get(c); near(dir(m), want, c === "CMO" ? 0.01 : 6.5, `${c} from above: its arrow on the screen`); near(m.len, 300 * Math.sin(T.ARC_MAX * Math.hypot(m.n, m.e) / L.stats.full * DEG), 0.6, `${c}: and its length`); }
  for (const [lat, lon] of [[62, -110], [40, -100], [75, -60], [20, -140], [85, 10]]) for (const spin of [0, 77]) {
    const now = draw(lat, lon, spin), a = view(lat, lon, spin, NOW), to = (q) => { const v = siteMul(a.geo, q); return [a.e[0] + a.r * dot(v, a.basis.right), a.e[1] + a.r * dot(v, a.basis.down)]; };
    for (const c of ["CMO", "YKC", "FCC"]) {
      const m = now.get(c); if (!m || !m.tip) continue;
      const z = dot(unit(s(c).lat, s(c).lon), unit(lat, lon)); if (z < 0.35) continue;
      const u = to(unit(...T.along(s(c).lat, s(c).lon, m.az, T.ARC_MAX * Math.hypot(m.n, m.e) / L.stats.full)));
      ok(Math.hypot(u[0] - m.tip[0], u[1] - m.tip[1]) < 0.01, `${c} seen from ${lat}, ${lon}, frame turned ${spin}°: the tip is the arc's end on the ground`);
    }
    for (const m of now.values()) { ok(Math.hypot(m.x - 700, m.y - 400) <= 300.01 && (!m.tip || Math.hypot(m.tip[0] - 700, m.tip[1] - 400) <= 300.01), `${m.code}: mark and arrow on the globe, from ${lat}, ${lon}`); }
  }
  // closer: less of the ground, so that the arrow grows by less than the map; and the key's arrow still fits
  { near(T.arcAt(1), 13, 1e-9, "the full scale's arc at 1×"); near(T.arcAt(0.8), 13, 1e-9, "and further out"); const k = 3.3 * Math.sin(T.arcAt(3.3) * DEG) / Math.sin(13 * DEG); ok(k > 1.55 && k < 1.7, `at 3.3× an arrow is ${k.toFixed(2)} times as long on the screen`);
    for (const zoom of [1, 1.8, 3.3, 8]) for (const full of [100, 150, 800, 3000]) { const n = T.keyChange(full, 272 * zoom, T.arcAt(zoom)), px = 272 * zoom * Math.sin(T.arcAt(zoom) * n / full * DEG); ok(px <= 96.01 && px > 12, `the key at ${zoom}×, full scale ${full}: ${n} nT, ${px.toFixed(0)} px`); }
    const v = view(62, -110, 0, NOW); v.zoom = 3.3; v.r = 990; L.begin(v); L.drawArrows(); const m = L.drawn.find(m => m.code === "CMO"), h = Math.hypot(m.n, m.e);
    const w = siteMul(v.geo, unit(...T.along(s("CMO").lat, s("CMO").lon, m.az, T.arcAt(3.3) * h / L.stats.full))), g = [v.e[0] + v.r * dot(w, v.basis.right), v.e[1] + v.r * dot(w, v.basis.down)]; ok(Math.hypot(g[0] - m.tip[0], g[1] - m.tip[1]) < 0.01, "at 3.3× the tip is where the shorter arc ends"); near(L.stats.arc, T.arcAt(3.3), 1e-9, "the arc in use"); at = draw(62, -110); }
  // the words for the state of several stations' data
  eq(T.gradesSay([{ code: "THL", grade: "definitive" }, { code: "CBB", grade: "reported" }, { code: "BLC", grade: "adjusted" }, { code: "SIT", grade: "quasi-def" }, { code: "FCC", grade: "definitive" }, { code: "BRD", grade: "definitive" }, { code: "XYZ" }]), "Definitive data, preliminary at CBB and BLC, quasi-definitive at SIT.", "the state of a line of stations");
  const Z = (code, day, says) => ({ code, day: Date.parse(day), says });
  eq(T.zerosSay([Z("THL", "2023-04-16", "the second quietest day of its month"), Z("FCC", "2023-04-12", "the quietest day of its month"), Z("BLC", "2023-04-16", "the second quietest day of its month")]),
    "Zero is the median of Apr 16, 2023, the second quietest day of its month. At FCC it is the median of Apr 12, 2023.", "a stack of stations names each quiet day it uses");
  eq([T.zerosSay([Z("FCC", "2024-03-17", "the quietest day of its month")]), T.zerosSay([])], ["Zero is the median of Mar 17, 2024, the quietest day of its month.", ""], "and one day when they all use it");
  eq([T.gradesSay([{ code: "CMO", grade: "adjusted" }]), T.gradesSay([{ code: "CMO" }]), T.listed(["A", "B", "C"]), T.listed(["A"])], ["Preliminary data.", "", "A, B and C", "A"], "one station, none, and lists");
  // turned to the current's direction
  L.set(true, "current"); at = draw(62, -110); near(at.get("CMO").az, 270, 1e-3, "College, as a current: west"); near(at.get("YKC").az, 180, 1e-3, "Yellowknife: south"); L.set(true, "field");
  // a gap, the time bar, and playing
  await pause(400); const before = log.length; at = draw(62, -110, 0, U("2024-03-24T07:30Z"));
  ok(at.get("FCC").n == null && at.get("FCC").az === undefined && /No value/.test(at.get("FCC").why), "a missing minute: no arrow, and no zero");
  playing = true; for (let k = 0; k <= 240; k++) at = draw(62, -110, k / 8, NOW - 2 * HOUR + k * MIN); await pause(700);
  eq(log.length, before, "the whole time bar played: nothing asked for"); playing = false;
  const full = L.stats.full; draw(62, -110); eq([full, L.stats.full], [200, 200], "one scale for the time bar, the same while it plays (95 % of the values are under 156 nT)");
  // the record, for the window
  const r = L.record(s("CMO"), NOW - 2 * HOUR, NOW + 2 * HOUR); eq([r.n, r.got, Math.round(r.v[0]), Math.round(r.w[0])], [241, 241, -300, 0], "a station's record over the time bar, and its quiet day's");
  L.pause(true);
  // ── the present: a station whose data are held back is not asked for, nor its quiet day; the U.S. ones come from the USGS service ──
  {
    const back = clockAt("2026-12-24T18:00Z"), now = Date.now(), urls = [], table = Array.from({ length: 30 }, (_, k) => { const d = new Date(now - (30 - k) * DAY).toISOString().slice(0, 10).split("-"); return `${d.join(" ")}  ${Array(18).fill(1).join(" ")}  ${k === 18 ? 1 : 9} ${Array(8).fill("1.00").join(" ")}`; }).join("\n");
    global.fetch = async (url) => { urls.push(url); await new Promise(r => setTimeout(r, 20));
      if (/daily-geomagnetic/.test(url)) return { ok: true, status: 200, text: async () => table };
      const u = /geomag\.usgs\.gov.*id=(\w+)&.*starttime=([^&]+)&endtime=([^&]+)/.exec(url), g = /observatoryIagaCode=(\w+)&.*dataStartDate=([\d-]+)/.exec(url);
      if (!u && !g) return { ok: false, status: 404, text: async () => "" };
      const a = U(u ? u[2] : g[2]), b = Math.min(u ? U(u[3]) : a + DAY - MIN, now - 5 * MIN), t = []; for (let x = a; x <= b; x += MIN) t.push(new Date(x).toISOString());
      const q = now - a > 2 * DAY ? 0 : 60, [N, E, D] = field((u || g)[1]), X = t.map(() => N + q), Y = t.map(() => E), Z = t.map(() => D);
      return { ok: true, status: 200, text: async () => JSON.stringify(u ? { times: t, values: [{ id: "X", values: X }, { id: "Y", values: Y }, { id: "Z", values: Z }] } : { datetime: t, X, Y, Z, "@info": { institute: "Institute", data_type: "reported" } }) }; };
    const P = Ground.layer({ request() {}, span: () => [now - 4 * HOUR, now], playing: () => false }), show = () => { P.begin(view(62, -110, 0, now - MIN)); return new Map(P.drawn.map(m => [m.code, m])); };
    P.set(true); let d = show();
    for (let k = 0; k < 120 && (k < 8 || [...d.values()].some(m => /Loading/.test(m.why || ""))); k++) { await pause(250); d = show(); }
    ok(Math.round(d.get("CMO").n) === 60 && /geomag\.usgs\.gov/.test(urls.find(x => /CMO/.test(x))), `College now, from the USGS service: ${d.get("CMO").n} ${d.get("CMO").why || ""}`); ok(Math.round(d.get("THL").n) === 60, `Thule now, from INTERMAGNET: ${d.get("THL").n} ${d.get("THL").why || ""}`);
    ok(/Published a day later/.test(d.get("YKC").why) && !urls.some(x => /=(YKC|FCC|RES)&/.test(x)), "Canada's are held back a day: not asked for, nor their quiet day"); P.pause(true); back();
  }

  // ── what the servers do when they fail ──
  const layer = () => Ground.layer({ request() {}, span: () => [NOW - 2 * HOUR, NOW + 2 * HOUR], playing: () => false });
  // The waits of 12 and 20 s are cut to 1.2 and 2 s here. `mode`: host → "hang" (says nothing), "refuse" (a network error) or a status.
  const wait = global.setTimeout, mode = {}, hits = [];
  global.setTimeout = (f, ms, ...a) => wait(f, ms >= 12e3 && ms <= 20e3 ? ms / 10 : ms, ...a);
  const serve = (real) => { global.fetch = (url, how = {}) => { const h = Object.keys(mode).find(k => url.includes(k)); hits.push({ url, t: Date.now(), body: how.body || "" });
    if (!h) return real(url, how);
    if (mode[h] === "refuse") return pause(20).then(() => { throw new TypeError("Load failed"); });
    if (mode[h] === "hang") return new Promise((ok2, no) => how.signal.addEventListener("abort", () => no(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    return pause(20).then(() => ({ ok: false, status: mode[h], text: async () => "", blob: async () => new Blob([]) })); }; };
  const set = (o) => { for (const k of Object.keys(mode)) delete mode[k]; Object.assign(mode, o); hits.length = 0; };
  const count = (k) => hits.filter(h => h.url.includes(k)).length;
  fakeServer(change, []); const good = global.fetch, plain = (url, how) => good(url, how); serve(plain);
  // What one layer asked of a server, from its own gate: a request of the layer before can still be in line when `hits` is emptied, and is not this one's.
  const askedBy = (Q, h) => (Q.stats.hosts[h] || { asked: 0 }).asked;
  // (ends when `till` holds. The line of requests moves three a second, slower on a busy Mac, so the most it may take is generous.)
  const run = async (Q, v, till, most = 90) => { let d; for (let k = 0; k < most * 4; k++) { Q.begin(v()); Q.drawArrows(); Q.drawKey(10, 700); d = new Map(Q.drawn.map(m => [m.code, m])); if (till(d, Q)) break; await pause(250); } return d; };
  /* A layer is put aside, and what it had asked for has ended: an answer of its own comes no more while the next layer is looked at. (A day of INTERMAGNET's
   * that came for the layer before was taken for one kept from a wrong answer, once in 22 runs on 2026-12-24.) */
  const ended = async (Q) => { Q.pause(true); do { await Promise.allSettled([...open]); await pause(5); } while (open.size); };
  const has = (d, cda) => [...d.values()].filter(m => !!Ground.STATIONS.find(x => x.code === m.code).cda === cda && m.n != null).length;
  {
    set({ "imag-data.bgs": "hang" }); const Q = layer(); Q.set(true);
    const d = await run(Q, () => view(62, -110, 0, NOW), (d, Q) => has(d, true) >= 8);
    ok(has(d, true) >= 8 && has(d, false) === 0, `INTERMAGNET's server silent: CDAWeb's stations are drawn all the same (${has(d, true)})`);
    ok(/INTERMAGNET's server does not answer: \d+ stations without a value/.test(Q.info().count), "the card names it: " + Q.info().count); ok(/^INTERMAGNET's server does not answer/.test(d.get("CMO").why), "and so does the station's: " + d.get("CMO").why);
    { const n = askedBy(Q, "imag-data.bgs.ac.uk"); ok(n >= 1 && n <= 4, `it is asked ${n} times, then left alone for a minute`); } ok(Q.stats.most <= 3, "never more than 3 in flight");
    set({}); const real = Date.now; Date.now = () => real() + 61e3; const e = await run(Q, () => view(62, -110, 0, NOW), (d) => has(d, false) >= 5); ok(has(e, false) >= 5, `it answers again a minute later: ${has(e, false)} of its stations are drawn`); Date.now = real; await ended(Q);
  }
  {
    set({ "cdaweb.gsfc": 503 }); const Q = layer(); Q.set(true); const d = await run(Q, () => view(62, -110, 0, NOW), (d) => has(d, false) >= 10 && /CDAWeb does not answer|CDAWeb did not/.test((d.get("TPAS") || {}).why || ""));
    ok(has(d, false) >= 10 && has(d, true) === 0, `CDAWeb answers 503: INTERMAGNET's stations are drawn (${has(d, false)})`); { const n = askedBy(Q, "cdaweb.gsfc.nasa.gov"); ok(n >= 1 && n <= 2, `and CDAWeb is asked ${n} times`); } await ended(Q);
  }
  // a server that refuses and names a time (Retry-After; helios-website issue 36): the gate by itself, on a clock that is moved on
  const refused = (status, retry, date) => ({ ok: false, status, headers: { get: (k) => ({ "retry-after": retry, date })[k.toLowerCase()] ?? null }, text: async () => "", blob: async () => new Blob([]) });
  {
    const real = Date.now, later = (min) => new Date(real() + min * MIN).toUTCString(); let off = 0; Date.now = () => real() + off; const make = (answer) => { const X = { n: 0, line: [] }; global.fetch = (url) => { if (!/usgs/.test(url)) return Promise.resolve({ ok: true, status: 200, text: async () => "x" }); X.n++; return answer(X); }; X.g = Data.Gate(3, 0); X.ask = (u = `${Data.USGS}?x`) => X.g.ask(u).then(() => "came", (e) => (e.status ? "refused" : "left alone")); return X; }, close = (a, b) => Math.abs(a - b) < 0.1;
    for (const status of [429, 503]) for (const [retry, date, min, what] of [["3600", null, 60, "seconds"], [later(45), null, 45, "a date"], [later(105), later(60), 45, "a date, by the server's own clock"], ["99999999", null, 360, "years"], ["20", null, 1, "less than the gate's own minute"], [null, null, 1, "a hidden header"], ["soon", null, 1, "a word"], [later(-60), null, 1, "a date that is past"]]) {
      off = 0; const X = make(() => Promise.resolve(refused(status, retry, date))); eq(await X.ask(), "refused", "refused"); ok(close(X.g.wait(Data.USGS) / MIN, 1) && X.g.wait(Data.BGS) < 10, `HTTP ${status}, ${what}: its own requests wait, looked at again each minute, and another server's do not`);
      off = (min - 0.05) * MIN; ok(X.g.wait(Data.USGS) > 0, `for ${min} minutes`); if (min > 1) eq([await X.ask(), X.n], ["left alone", 1], "one that stood in line is not sent"); eq(await X.ask(`${Data.BGS}?x`), "came", "another server is asked"); off = (min + 0.01) * MIN; ok(X.g.wait(Data.USGS) === 0, "and no longer"); }
    // two on their way: the later time holds, and nothing shortens it
    for (const [first, second, min] of [["3600", "60", 60], ["60", "3600", 60], ["3600", null, 60]]) { off = 0; const X = make((X) => new Promise(r => X.line.push(r))), all = [X.ask(), X.ask()]; while (X.line.length < 2) await pause(5); X.line[0](refused(429, first)); await all[0]; X.line[1](refused(429, second)); await all[1]; ok(close(X.g.named(Data.USGS) / MIN, min), `two refusals, ${first} s and ${second} s: ${X.g.named(Data.USGS) / MIN} minutes`); }
    { off = 0; const X = make((X) => new Promise(r => X.line.push(r))), all = [X.ask(), X.ask()]; while (X.line.length < 2) await pause(5); X.line[0](refused(429, "3600")); await all[0]; X.line[1]({ ok: true, status: 200, text: async () => "x" }); eq(await all[1], "came", "a good answer behind it"); ok(close(X.g.named(Data.USGS) / MIN, 60) && X.g.wait(Data.USGS) > 0, "does not end the rest"); off = -2 * DAY; eq([X.g.named(Data.USGS), X.g.wait(Data.USGS)], [0, 0], "the computer's clock set back by two days: it does not hold for two days"); }
    Date.now = real; serve(plain);
  }
  // the same in the layer: INTERMAGNET's server wants an hour. It is asked no more, what is said is not "Loading…", and CDAWeb's stations are drawn
  {
    set({}); const real = Date.now; let off = 0; Date.now = () => real() + off; serve((url, how) => (/imag-data\.bgs/.test(url) ? pause(20).then(() => refused(503, "3600")) : good(url, how))); const Q = layer(); Q.set(true); const seen = () => view(62, -110, 0, NOW), n = () => askedBy(Q, "imag-data.bgs.ac.uk");
    const d = await run(Q, seen, (d) => has(d, true) >= 8); ok(has(d, true) >= 8, `INTERMAGNET's server refuses for an hour: CDAWeb's stations are drawn (${has(d, true)})`); eq(d.get("CMO").why, "INTERMAGNET's server does not answer.", "College says why it has no value"); const n0 = n(); ok(n0 >= 1 && n0 <= 2, `it is asked ${n0} times`);
    for (off of [2 * MIN, 12 * MIN, 58 * MIN]) await run(Q, seen, () => false, 1); eq(n(), n0, "and not again for an hour"); serve(plain); off = 61 * MIN; const e = await run(Q, seen, (d) => has(d, false) >= 5); ok(has(e, false) >= 5, `then its stations are drawn: ${has(e, false)}`); Date.now = real; await ended(Q); serve(plain);
  }
  // the present with the USGS service refusing: INTERMAGNET stands in for as long as the service asked for, longer or shorter than half an hour
  for (const min of [10, 60]) {
    const back = clockAt("2026-12-24T18:00Z"), now = Date.now(), real = Date.now; let off = 0, open2 = false; Date.now = () => real() + off; set({});
    serve(async (url) => { await pause(20); const u = /geomag\.usgs\.gov.*id=(\w+)&.*starttime=([^&]+)&endtime=([^&]+)/.exec(url), g = /observatoryIagaCode=(\w+)&.*dataStartDate=([\d-]+)/.exec(url); if (u && !open2) return refused(429, String(60 * min)); if (!g && !u) return { ok: false, status: 404, text: async () => "" };
      const a = U(u ? u[2] : g[2]), b = Math.min(u ? U(u[3]) : a + DAY - MIN, now - 5 * MIN), t = []; for (let x = a; x <= b; x += MIN) t.push(new Date(x).toISOString()); const q = now - a > 2 * DAY ? 0 : 60, [N, E] = field((u || g)[1]), X = t.map(() => N + q), Y = t.map(() => E), Z = t.map(() => 54000);
      return { ok: true, status: 200, text: async () => JSON.stringify(u ? { times: t, values: [{ id: "X", values: X }, { id: "Y", values: Y }, { id: "Z", values: Z }] } : { datetime: t, X, Y, Z, "@info": { institute: "Institute", data_type: "reported" } }) }; });
    const Q = Ground.layer({ request() {}, span: () => [now - 4 * HOUR, now], playing: () => false }), seen = () => view(64, -148, 0, now - MIN), n = () => askedBy(Q, "geomag.usgs.gov"); Q.set(true); const d = await run(Q, seen, (d) => d.get("CMO") && d.get("CMO").n != null, 30);
    eq(Math.round(d.get("CMO").n), 60, `the USGS service refuses for ${min} minutes: College from INTERMAGNET instead`); const n0 = n(); ok(n0 >= 1 && n0 <= 2, `the service is asked ${n0} times`); open2 = true;
    for (off of [2 * MIN, (min > 31 ? 32 : min - 2) * MIN, (min - 1) * MIN]) await run(Q, seen, () => false, 1); eq(n(), n0, `and not again for ${min} minutes`); off = (min + 1) * MIN; await run(Q, seen, () => n() > n0, 10); ok(n() > n0, "then it is asked again"); Date.now = real; await ended(Q); serve(plain); back();
  }
  // a server that answers with a page of words and status 200, as on a day of maintenance: it counts as not answering
  {
    set({}); serve((url, how) => (/cdaweb/.test(url) ? pause(20).then(() => ({ ok: true, status: 200, text: async () => "<html>Down for maintenance</html>", blob: async () => new Blob(["<html>"]) })) : pause(/imag-data/.test(url) ? 600 : 0).then(() => good(url, how))));   // (INTERMAGNET's answers come late: some are on their way when this layer is put aside)
    const Q = layer(); Q.set(true); const d = await run(Q, () => view(62, -110, 0, NOW), (d) => has(d, false) >= 10 && /CDAWeb does not answer|CDAWeb did not/.test((d.get("TPAS") || {}).why || ""));
    ok(has(d, false) >= 10 && has(d, true) === 0, `CDAWeb answers with a page of words: INTERMAGNET's stations are drawn (${has(d, false)})`); { const n = askedBy(Q, "cdaweb.gsfc.nasa.gov"); ok(n >= 2 && n <= 3, `and CDAWeb is asked ${n} times`); } await ended(Q); serve(plain);
  }
  // a server that has moved (HTTP 404 with a page of words) or answers in another form counts as not answering too, never as one without data; nothing is kept
  for (const [how1, answer] of [["HTTP 404", { ok: false, status: 404, text: async () => "<html>The specified URL cannot be found.</html>" }], ["another form", { ok: true, status: 200, text: async () => '{"status":"moved"}' }]]) {
    set({}); const kept = [], put = Data.Kept.put; Data.Kept.put = async (id) => { kept.push(id); };
    serve((url, how) => (/imag-data\.bgs/.test(url) ? pause(20).then(() => answer) : good(url, how)));
    const Q = layer(); Q.set(true); const d = await run(Q, () => view(62, -110, 0, NOW), (d) => has(d, true) >= 8);
    ok(has(d, true) >= 8 && /^INTERMAGNET's server does not answer/.test(d.get("CMO").why) && /INTERMAGNET's server does not answer: \d+ stations without a value/.test(Q.info().count), `INTERMAGNET's server with ${how1}: ${d.get("CMO").why} ${Q.info().count}`);
    ok(kept.length > 8 && kept.every(id => /^cda/.test(id)), `and nothing of it is kept (${kept.length} days of CDAWeb's are)`); { const n = askedBy(Q, "imag-data.bgs.ac.uk"); ok(n >= 1 && n <= 4, `it is asked ${n} times`); } await ended(Q); Data.Kept.put = put; serve(plain);
  }
  // CDAWeb says "no data" with HTTP 404 too: that is an answer
  {
    set({}); serve((url, how) => (/cdaweb.*\/datasets$/.test(url) && /MAG_TPAS/.test(how.body) ? pause(20).then(() => ({ ok: false, status: 404, text: async () => '{"Status":["No data available for the specified time range."]}' })) : good(url, how)));
    const Q = layer(); Q.set(true); const d = await run(Q, () => view(62, -110, 0, NOW), (d) => has(d, true) >= 6 && !/oading/.test(d.get("TPAS").why || ""));
    eq(d.get("TPAS").why, "CDAWeb has no data for this day.", "The Pas: CDAWeb's HTTP 404 with its words for no data"); await ended(Q); serve(plain);
  }
  // one station's requests go unanswered, the server itself answers: the card does not call the server silent
  {
    set({}); serve((url, how) => (/IagaCode=YKC/.test(url) ? pause(20).then(() => { throw new TypeError("Load failed"); }) : good(url, how)));
    const Q = layer(); Q.set(true); const d = await run(Q, () => view(62, -110, 0, NOW), (d) => has(d, false) >= 10 && /did not answer/.test((d.get("YKC") || {}).why || ""));
    ok(has(d, false) >= 10, `one station's requests fail each time: the others are drawn (${has(d, false)})`);   // (its two requests put the server at rest again and again, and no other was asked for, until 2026-12-24)
    ok(/INTERMAGNET's server did not answer for 1 station\./.test(Q.info().count) && !/does not answer/.test(Q.info().count), "one station without an answer: " + Q.info().count); await ended(Q); serve(plain);
  }
  // data that are not the Earth's field along north and east: at one station only the nearest quiet day (as Vernadsky's of 2024-03-17), at one all of them (as
  // Fredericksburg's as sent, along magnetic north), at one the day itself; and data at rest with their quiet day keep their arrows
  {
    set({}); serve(async (url, how) => { const g = /observatoryIagaCode=(\w+)&.*dataStartDate=([\d-]+)/.exec(url), r = await plain(url, how); if (!g || !["CMO", "YKC", "BRW", "DED"].includes(g[1])) return r;
      const j = JSON.parse(await r.text()), [N, E] = field(g[1]), H = Math.hypot(N, E), day = g[2] === "2024-03-24"; j["@info"].data_type = "reported";
      if ((g[1] === "CMO" && g[2] === "2024-03-17") || (g[1] === "BRW" && day)) { j.X = j.X.map(() => -146); j.Y = j.Y.map(() => -183); } else if (g[1] === "YKC") { j.X = j.X.map(() => H); j.Y = j.Y.map(() => 5); } else if (g[1] === "CMO") j.X = j.X.map(() => N + (day ? -300 : 0));
      return { ok: true, status: 200, text: async () => JSON.stringify(j) }; });
    const Q = layer(); Q.set(true); const d = await run(Q, () => view(64, -140, 0, NOW), (d) => ["CMO", "YKC", "BRW", "DED"].every(c => d.get(c) && !/oading/.test(d.get(c).why || "")) && has(d, false) >= 8), odd = "Its north and east values do not fit the Earth's field there. No arrow is drawn.";
    eq([Math.round(d.get("CMO").n), Q.quietOf(Data.BY_CODE.get("CMO")).day], [-300, U("2024-03-16")], "College: a quiet day of 414 nT in all is passed over for the next"); eq([d.get("YKC").why, d.get("BRW").why, d.get("DED").n != null], [odd, odd, true], "Yellowknife along magnetic north, Barrow without a zero: no arrow; Deadhorse has one");
    ok(/BRW and YKC have data that do not fit the Earth's field there, not drawn|YKC and BRW have data that do not fit/.test(Q.info().count) && !/\d,\d{3} nT/.test(Q.info().count), "and the card says so: " + Q.info().count); ok(Q.record(Data.BY_CODE.get("BRW"), NOW - HOUR, NOW).left, "its record is marked"); await ended(Q); serve(plain);
  }
  // the present with the USGS service refusing, or answering 404 as on 2026-12-24: its stations are read from INTERMAGNET; NOAA's table refusing too: a day of
  // the page's own list is zero
  for (const how1 of ["refuse", 404]) {
    const back = clockAt("2026-12-24T18:00Z"); set({ "geomag.usgs": how1, "daily-geomagnetic": how1 }); const now = Date.now();
    serve(async (url) => { await pause(20); const g = /observatoryIagaCode=(\w+)&.*dataStartDate=([\d-]+)/.exec(url); if (!g) return { ok: false, status: 404, text: async () => "" };
      const a = U(g[2]), b = Math.min(a + DAY - MIN, now - 5 * MIN), t = []; for (let x = a; x <= b; x += MIN) t.push(new Date(x).toISOString()); const q = now - a > 2 * DAY ? 0 : 60;
      return { ok: true, status: 200, text: async () => JSON.stringify({ datetime: t, X: t.map(() => field(g[1])[0] + q), Y: t.map(() => field(g[1])[1]), Z: t.map(() => 54000), "@info": { institute: "Institute", data_type: "reported" } }) }; });
    const Q = Ground.layer({ request() {}, span: () => [now - 4 * HOUR, now], playing: () => false }); Q.set(true); const d = await run(Q, () => view(64, -148, 0, now - MIN), (d) => d.get("CMO") && d.get("CMO").n != null, 30);
    ok(Math.round(d.get("CMO").n) === 60, `the USGS service: ${how1}: College from INTERMAGNET instead: ${d.get("CMO").n} ${d.get("CMO").why || ""}`); ok(!hits.some(h => /wdc\.kugi/.test(h.url)), "the present does not wait for WDC Kyoto");
    ok(/Zero is the station's median on \w+ \d+, \d{4}, the (second )?quietest day of its month/.test(Q.info().base), "zero without NOAA's table: " + Q.info().base); await ended(Q); serve(plain); back();
  }
  // the same, and INTERMAGNET has nothing for today yet: the silent server is the one that is named (until 2026-12-24 the card was silent about it)
  {
    const back = clockAt("2026-12-24T18:00Z"); set({ "geomag.usgs": "refuse" }); const now = Date.now();
    serve(async (url, how) => { const g = /observatoryIagaCode=(\w+)&.*dataStartDate=([\d-]+)/.exec(url); if (!g) return plain(url, how); await pause(20);
      const a = U(g[2]), t = []; if (now - a > 2 * DAY || g[1] === "THL") for (let x = a; x <= Math.min(a + DAY - MIN, now - 5 * MIN); x += MIN) t.push(new Date(x).toISOString());
      return { ok: true, status: 200, text: async () => JSON.stringify({ datetime: t, X: t.map(() => field(g[1])[0]), Y: t.map(() => field(g[1])[1]), Z: t.map(() => 54000), "@info": { institute: "Institute", data_type: "reported" } }) }; });
    const Q = Ground.layer({ request() {}, span: () => [now - 4 * HOUR, now], playing: () => false }); Q.set(true); const d = await run(Q, () => view(64, -148, 0, now - MIN), (d) => /USGS/.test((d.get("CMO") || {}).why || "") && (d.get("THL") || {}).n != null, 30);
    eq(d.get("CMO").why, "The USGS server does not answer. INTERMAGNET's server has no data for this day yet.", "College with both servers without a value");
    ok(/The USGS server does not answer: \d+ stations? without a value\./.test(Q.info().count), "the card names the USGS server: " + Q.info().count);
    // it is asked again after two and a half minutes, not after half an hour: once while it stays silent, and its stations are back with its answer
    const real = Date.now; let off = 0; Date.now = () => real() + off; const seen = () => view(64, -148, 0, now - MIN), usgs = () => askedBy(Q, "geomag.usgs.gov"), n0 = usgs();
    off = 100e3; await run(Q, seen, () => false, 1); eq(usgs() - n0, 0, "within two and a half minutes the USGS service is left alone");
    off = 160e3; await run(Q, seen, () => usgs() > n0, 5); await run(Q, seen, () => false, 1); eq(usgs() - n0, 1, "then it is asked once"); ok(/USGS/.test(new Map(Q.drawn.map(m => [m.code, m])).get("CMO").why), "and it stays named while it is silent");
    set({}); serve(async (url, how) => { const u = /geomag\.usgs\.gov.*id=(\w+)&.*starttime=([^&]+)&endtime=([^&]+)/.exec(url); if (!u) return plain(url, how); await pause(20); const t = []; for (let x = U(u[2]); x <= Math.min(U(u[3]), now - 5 * MIN); x += MIN) t.push(new Date(x).toISOString());
      const [N, E, D] = field(u[1]); return { ok: true, status: 200, text: async () => JSON.stringify({ times: t, values: [{ id: "X", values: t.map(() => N) }, { id: "Y", values: t.map(() => E) }, { id: "Z", values: t.map(() => D) }] }) }; });
    off = 330e3; const e = await run(Q, seen, (d) => (d.get("CMO") || {}).n != null, 20); ok(e.get("CMO").n != null, `with its answer College is drawn again: ${e.get("CMO").why || "a value"}`);
    Date.now = real; await ended(Q); serve(plain); back();
  }
  /** NOAA's table for the 30 days before t0: the quietest day is 12 days back. */
  const tableAt = (t0) => Array.from({ length: 30 }, (_, k) => { const d = new Date(t0 - (30 - k) * DAY).toISOString().slice(0, 10).split("-"); return `${d.join(" ")}  ${Array(18).fill(1).join(" ")}  ${k === 18 ? 1 : k === 17 ? 2 : 9} ${Array(8).fill("1.00").join(" ")}`; }).join("\n");
  // The USGS service answered for two minutes on 2026-12-25 at 15:49 UT with status 200 and no value at all: a quiet day that came so is asked for again after 10
  // minutes, then 20, 40 and every 60, if it is of the last 75 days. The same with an error whose words say that there are no data. (As the app's GroundMagnetometerTests.)
  for (const refuses of [false, true]) {
    set({}); const real = Date.now, t0 = real(); let off = 0; Date.now = () => real() + off * MIN; const N0 = Data.dayStart(t0), table = tableAt(t0);
    const best = Data.dayStart(t0 - 12 * DAY), quiet = [], how1 = refuses ? "HTTP 404 and words" : "status 200", back = 230;   // (best: the table's day with the lowest A; back: the minute from which the service has values again)
    serve(async (url) => { await pause(2); if (/daily-geomagnetic/.test(url)) return { ok: true, status: 200, text: async () => table };
      const u = /geomag\.usgs\.gov.*id=(\w+)&.*starttime=([^&]+)&endtime=([^&]+)/.exec(url); if (!u) return { ok: false, status: 404, text: async () => "No data available" };
      const a = U(u[2]), q = a < N0 - 2 * DAY, out = q && off < back, t = []; if (q && u[1] === "CMO") quiet.push([off, a]);
      if (out && refuses) return { ok: false, status: 404, text: async () => "No data available for this day" };
      for (let x = a; x <= Math.min(U(u[3]), Date.now() - 5 * MIN); x += MIN) t.push(new Date(x).toISOString()); const [N, E, Z] = field(u[1]), of = (x) => t.map(() => (out ? null : x));
      return { ok: true, status: 200, text: async () => JSON.stringify({ times: t, values: [{ id: "X", values: of(N + (q ? 0 : 60)) }, { id: "Y", values: of(E) }, { id: "Z", values: of(Z) }] }) }; });
    // (three hours ago, so that nothing but the quiet day is waited for; over the far side of the Earth, so that College alone, whose window is open, is asked for there)
    const at = () => Date.now() - 3 * HOUR, Q = Ground.layer({ request() {}, span: () => [at() - 4 * HOUR, at()], playing: () => false }), cmo = Data.BY_CODE.get("CMO"), said = () => Q.changeAt(cmo, at()), asks = () => quiet.length;
    const till = async (minute) => { off = minute; Q.follow([cmo]); for (let idle = 0; idle < 12;) { Q.begin(view(-60, 60, 0, at())); await pause(50); idle = open.size ? 0 : idle + 1; } };
    Q.set(true); await till(0); const first = asks(), days = [...new Set(quiet.map(q => q[1]))], young = days.filter(d => t0 - d < 75 * DAY).length;
    ok(first === days.length && young >= 2 && days.includes(best), `each quiet day is asked for once at first (${how1}): ${first}, ${young} of them young`); eq(said().why, "Its server has no full quiet day near this one, so no change can be told.", "without a quiet day there is no arrow");
    for (const m of [3, 6, 9]) await till(m); eq(asks(), first, `not again within nine minutes (${how1})`);
    if (!refuses) { off = 11; for (let k = 0; k < 80 && asks() === first; k++) await pause(500); ok(asks() > first, "the view looks again by itself, though nothing moves and nothing is on its way"); }
    for (const m of [11, 20, 29, 33, 50, 70, 75, 100, 130, 137, 160, 194, 200]) await till(m);
    eq(quiet.filter(q => q[1] === best).map(q => q[0]), [0, 11, 33, 75, 137, 200], `the day it wants is asked for again after 10, 20, 40, 60 and 60 minutes (${how1})`); eq(asks() - first, days.reduce((n, d) => n + [11, 33, 75, 137, 200].filter(m => t0 + m * MIN - d < 75 * DAY).length, 0), "so are the others of the last 75 days, and no older one");   // (one that grows older than that on the way is left alone from then on)
    ok(said().n == null, "and there is no arrow as long as they are empty");
    await till(262); const n = asks(), c = said(); eq([Math.round(c.n), Q.quietOf(cmo).day], [60, best], `with its answer College has its arrow, from the day it would have had (${how1}): ${c.why || "a value"}`);
    await till(400); await till(500); eq(asks() - n, 0, "and nothing more is asked for");
    Date.now = real; await ended(Q); serve(plain);
  }
  // One quiet day came without a value and the next one stands in: the arrow is there, and the day it wants is asked for again all the same. College with the USGS
  // service: its arrow changes to that day's zero. A station of CDAWeb's: a day that CDAWeb has not is not asked for again (that costs two requests each time).
  for (const code of ["CMO", "TPAS"]) {
    const reset = clockAt("2026-12-25T15:49Z"); set({}); const real = Date.now, t0 = real(); let off = 0; Date.now = () => real() + off * MIN; const s = Data.BY_CODE.get(code), asked = [];
    // (CDAWeb's come five days late: that station is looked at six days ago)
    const at = () => t0 + off * MIN - (s.cda ? 6 * DAY : 3 * HOUR), best = U("2026-12-13"), other = "2026-10-25", list = (d) => new Date(d).toISOString().slice(0, 10);
    serve(async (url, how) => { await pause(2); if (/daily-geomagnetic/.test(url)) return { ok: true, status: 200, text: async () => tableAt(t0) };
      const c = /cdaweb.*\/datasets$/.test(url) && JSON.parse(how.body).TextRequest; if (c && c.BinData.Interval === 600) { asked.push([off, list(U(c.TimeInterval.Start))]); if (c.TimeInterval.Start.slice(0, 10) === list(best)) return { ok: true, status: 200, text: async () => '{"Warning":["No data available"]}' }; }
      const u = /geomag\.usgs\.gov.*id=(\w+)&.*starttime=([^&]+)&endtime=([^&]+)/.exec(url); if (!u) return plain(url, how);
      const a = U(u[2]), q = a < t0 - 2 * DAY, out = a === best && off < 15, t = []; if (q) asked.push([off, list(a)]);
      for (let x = a; x <= Math.min(U(u[3]), Date.now() - 5 * MIN); x += MIN) t.push(new Date(x).toISOString()); const [N, E, Z] = field(u[1]), of = (x) => t.map(() => (out ? null : x));
      return { ok: true, status: 200, text: async () => JSON.stringify({ times: t, values: [{ id: "X", values: of(N + (!q ? 60 : a === best ? 0 : 10)) }, { id: "Y", values: of(E) }, { id: "Z", values: of(Z) }] }) }; });
    const Q = Ground.layer({ request() {}, span: () => [at() - 4 * HOUR, at()], playing: () => false }), seen = () => { const c = Q.changeAt(s, at()), q = Q.quietOf(s); return [c.n == null ? c.why : Math.round(c.n), q.day ? list(q.day) : ""]; };
    const till = async (minute) => { off = minute; Q.follow([s]); for (let idle = 0; idle < 12;) { Q.begin(view(-60, 60, 0, at())); await pause(50); idle = open.size ? 0 : idle + 1; } return seen(); };
    Q.set(true); const first = await till(0), n = asked.length, times = () => asked.filter(a => a[1] === list(best)).map(a => a[0]); eq([first[1], times()], [other, [0]], `${code}: the next quiet day stands in for one without a value`); await till(9); eq(asked.length, n, `${code}: not again within nine minutes`);
    if (s.cda) { ok(Number.isFinite(first[0]), `${code}: and it has its change: ${first[0]}`); for (const m of [11, 33, 75, 140]) await till(m); eq([asked.length, seen()[1]], [n, other], `${code}: a day that CDAWeb has not is not asked for again`); }
    else { eq(first[0], 50, `${code}: its arrow, from that day`); eq([await till(11), times()], [[50, other], [0, 11]], `${code}: asked for again after ten minutes, still empty, and the arrow stays`); eq([await till(29), times()], [[50, other], [0, 11]], `${code}: not before twenty more`);
      eq([await till(33), times()], [[60, list(best)], [0, 11, 33]], `${code}: with its values the arrow is from the day it wants`); for (const m of [60, 120, 200]) await till(m); eq(times(), [0, 11, 33], `${code}: and nothing more is asked for`); }
    Date.now = real; await ended(Q); serve(plain); reset();
  }
  // months after the page's own list: WDC Kyoto is asked; where it does not answer the nearest day known does for 120 days, and past that the page says what is missing
  {
    set({ "wdc.kugi": "refuse" }); const real = Date.now, off = U("2027-06-01") - real(); Date.now = () => real() + off;
    for (const [when, want] of [["2027-01-15T06:00Z", /Zero is the station's median on Oct 25, 2026, the (second )?quietest day of its month\. That day is 82 days away, so zero can be off by some tens of nT\./], ["2027-03-20T06:00Z", /^The list of quiet days did not arrive\. No change can be drawn\.$/]]) {
      const at0 = U(when), Q = Ground.layer({ request() {}, span: () => [at0 - 2 * HOUR, at0 + 2 * HOUR], playing: () => false }); Q.set(true); await run(Q, () => view(62, -110, 0, at0), (d, Q) => want.test(Q.info().base), 6);
      ok(want.test(Q.info().base), `${when.slice(0, 10)} with WDC Kyoto refusing: ${Q.info().base}`); const c = Q.cardLines("CMO").map(l => l.text).join(" ");
      if (/^The list/.test(Q.info().base)) { let k = ""; const T2 = ctx.fillText; ctx.fillText = (x) => { k += x + "|"; }; await run(Q, () => view(62, -110, 0, at0), (d) => /list of quiet/.test((d.get("CMO") || {}).why), 12); k = ""; Q.drawKey(10, 700); ctx.fillText = T2 || (() => {}); ok(/The list of quiet days did not arrive/.test(k), "the key says so too: " + k); ok(/The list of quiet days did not arrive/.test(Q.cardLines("CMO").map(l => l.text).join(" ")), "and the station's card"); }
      await ended(Q);
    }
    set({}); Date.now = real;
  }
  // 00 UT while it plays: the quiet day is held, so every arrow stays; at rest the new day has its own
  {
    set({}); const T0 = U("2024-04-05T23:50Z"); let play = true, now = T0; const Q = Ground.layer({ request() {}, span: () => [T0 - 2 * HOUR, T0 + 2 * HOUR], playing: () => play }); Q.set(true);
    let d = await run(Q, () => view(62, -110, 0, now), (d) => [...d.values()].filter(m => m.n != null).length >= 14, 60); let last = -1; for (let k = 0; k < 90 && last !== hits.length; k++) { last = hits.length; await run(Q, () => view(62, -110, 0, now), () => false, 1.5); }   // (both days are in)
    const n0 = Q.drawn.filter(m => m.n != null).length, zero = Q.info().base; let least = 1e9; for (let k = 0; k <= 30; k++) { now = T0 + k * MIN; Q.begin(view(62, -110, 0, now)); least = Math.min(least, Q.drawn.filter(m => m.n != null).length); }
    ok(least >= n0, `across 00 UT at play: ${n0} arrows before, never under ${least}`); eq(Q.info().base, zero, "and the same zero"); await ended(Q);
  }
  // the scale while it plays: set once more when the first values come, not held at the one of an empty view; and the longest arrow
  {
    set({}); const Q = Ground.layer({ request() {}, span: () => [NOW - 2 * HOUR, NOW + 2 * HOUR], playing: () => true }); Q.set(true); Q.begin(view(62, -110, 0, NOW)); const empty = Q.stats.full;
    const d = await run(Q, () => view(62, -110, 0, NOW), (d) => [...d.values()].filter(m => m.n != null).length >= 20, 60); ok(empty === 100 && Q.stats.full >= 200, `played before the data were in: the scale follows them: ${empty}, then ${Q.stats.full} nT`); await ended(Q);
  }
  // the same scale at the end, played from the start or not: it is set once more when every station is in
  {
    set({}); const full = []; for (const play of [true, false]) { const Q = Ground.layer({ request() {}, span: () => [NOW - 2 * HOUR, NOW + 2 * HOUR], playing: () => play }); Q.set(true); await run(Q, () => view(62, -110, 0, NOW), (d) => [...d.values()].every(m => m.n != null || !/oading/.test(m.why)), 60); Q.begin(view(62, -110, 0, NOW)); full.push(Q.stats.full); await ended(Q); }
    eq(full[0], full[1], `the scale once all are in, playing and at rest: ${full}`);
  }
  global.setTimeout = realWait; Date.now = realNow;
  // ── the requests to the Mesonet: one for all airports and the day, 8 s apart, a rest after a refusal, the present again after ten minutes ──
  {
    let t = U("2026-12-22T10:00Z"), code = 200, body = () => "station,valid,metar\n", asked = []; const store = new Map();
    const cache = { match: async (k) => { const r = store.get(k); return r && { headers: { get: () => r.at }, text: async () => r.text }; }, put: async (k, r) => { store.set(k, { at: r.headers.get("x-kept"), text: await r.text() }); } };
    const R = A.Reports({ now: () => t, cache, fetch: async (url, how) => { asked.push({ url, t, how }); return { ok: code === 200, status: code, headers: { get: () => null }, text: async () => body() }; } });
    const D = U("2024-03-24"), M = D + 6 * HOUR, P = D - DAY, go = async (want, ms) => { const w = R.pump(want, ms); await pause(5); return w; };
    body = () => "station,valid,metar\nCYGX,2024-03-23 23:10,CYGX 232310Z 15SM OVC020 M10/M12\nCYGX,2024-03-24 06:00,CYGX 240600Z 15SM SKC M10/M12\nBGBW,2024-03-24 23:50,BGBW 242350Z 9999 M05/M09\n";
    await go([D, P], M);
    const u = new URL(asked[0].url); eq([asked.length, u.host, u.searchParams.getAll("station").length, u.searchParams.get("sts"), u.searchParams.get("ets"), u.searchParams.get("data")], [1, "mesonet.agron.iastate.edu", 27, "2024-03-23T22:50Z", "2024-03-25T00:00Z", "metar"], "one request: 27 stations, the UT day and the 70 minutes before it");
    eq([asked[0].how.credentials, asked[0].how.referrerPolicy], ["omit", "no-referrer"], "without cookies or the page's address");
    eq([R.at("CYGX", M).r.state, R.at("CYGX", D + 10 * MIN).r.state, R.at("CYGX", D + 30 * MIN), R.at("CYVP", M)], ["clear", "ovc", null, null], "the report for the moment; the ones before 00 UT come with the day");
    eq([await go([D, P], M), asked.length], [A.GAP, 1], "the next day at the earliest 8 s later"); t += A.GAP; await go([D, P], M); eq([asked.length, await go([D, P], M)], [2, Infinity], "then nothing more is wanted");
    const S = A.Reports({ now: () => t, cache, fetch: () => { throw new Error("asked"); } }); S.pump([D], M); await pause(5); ok(S.ready(M) && S.stats.asked === 0, "a day that is over is read from this browser at the next visit");
    // a list without a report is not kept, and is believed when it comes twice (below); one with other columns is no list
    { const kept = store.size, one = async (text, d) => { const Q = A.Reports({ now: () => t, cache, fetch: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => text }) }); Q.pump([d], d); await pause(5); return [Q.ready(d), Q.silent, store.size - kept]; };
      eq([await one("station,valid,metar\n", U("2019-01-01")), await one("station,time,report\nCYGX,2019-01-02 06:00,x\n", U("2019-01-02")), await one("<html>station,</html>", U("2019-01-03"))], [[false, true, 0], [false, true, 0], [false, true, 0]], "an empty list, one in another form, and a page of words"); }
    // a connection that hangs: asked once more after 5 s, and the first answer counts; two that hang are one failure
    { const wait = global.setTimeout, list = "station,valid,metar\nCYGX,2019-02-01 06:00,CYGX 010600Z 15SM SKC M10/M12\nBGBW,2019-02-01 23:50,BGBW 012350Z 9999 M05/M09\n", d = U("2019-02-01"), run = async (how) => { let n = 0; const waits = []; global.setTimeout = (f, ms) => { waits.push(ms); return wait(f, ms >= 1000 ? ms / 1000 : ms); };
        const Q = A.Reports({ now: () => t, cache: null, fetch: (u, o) => how(++n, o) }); Q.pump([d], d); await new Promise(r => wait(r, 60)); global.setTimeout = wait; return [n, Q.stats.asked, Q.ready(d), Q.silent, waits.includes(A.SECOND)]; };
      const hang = (o) => new Promise((ok, no) => o.signal.addEventListener("abort", () => no(new Error("aborted")))), good = async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => list }), no = async () => ({ ok: false, status: 429, headers: { get: () => null } });
      eq([await run((n, o) => (n === 1 ? hang(o) : good())), await run((n, o) => hang(o)), await run(() => no()), await run((n, o) => (n === 1 ? new Promise(r => wait(() => r(good()), 12)) : no())), await run(() => good())],
        [[2, 2, true, false, true], [2, 2, false, true, true], [1, 1, false, true, true], [2, 2, true, false, true], [1, 1, true, false, true]], "a second connection after 5 s; not after a refusal, nor after an answer"); }
    // a refusal: a minute, then two, four, eight; said once, and gone with the next answer
    code = 429; const E = U("2024-05-11"); t += A.GAP; await go([E], E); ok(R.silent && !R.ready(E), "refused (HTTP 429)"); const n = asked.length, waits = [];
    for (let k = 0; k < 5; k++) { const w = await go([E], E); waits.push(w / MIN); t += w; await go([E], E); } eq([waits, asked.length - n], [[1, 2, 4, 8, 8], 5], "the rests grow, and nothing is asked for in them");
    { const says = async (after) => { const Q = A.Reports({ now: () => t, cache: null, fetch: async () => ({ ok: false, status: 429, headers: { get: (k) => (/^retry-after$/i.test(k) ? after : null) } }) }); Q.pump([E], E); await pause(5); return Q.pump([E], E) / MIN; }; eq([await says("300"), await says("5"), await says("soon")], [5, 1, 1], "longer where the server says so (Retry-After)");
      const date = (m) => new Date(t + m * MIN).toUTCString(); eq([await says(date(45)), await says(date(-45)), await says(null), await says("99999999")], [45, 1, 1, 360], "a date, one that is past, a hidden header, and years: six hours"); }
    { let now = t + 2 * DAY, n = 0; const Q = A.Reports({ now: () => now, cache: null, fetch: async () => { n++; return { ok: false, status: 429, headers: { get: (k) => (/^retry-after$/i.test(k) ? "3600" : null) } }; } });
      Q.pump([E], E); await pause(5); const first = Q.pump([E], E) / MIN; now -= 2 * DAY; const back = Q.pump([E], E); await pause(5); eq([first, back, n, Q.pump([E], E) / MIN], [60, Infinity, 2, 60], "a clock set back by two days does not leave the airports alone for two days"); }
    // two connections, both refused (helios-website issue 36): the later time holds, whichever comes last; it is kept too where the other one answers; and the clock set back
    { const wait = global.setTimeout, list = "station,valid,metar\nCYGX,2019-02-01 06:00,CYGX 010600Z 15SM SKC M10/M12\nBGBW,2019-02-01 23:50,BGBW 012350Z 9999 M05/M09\n", d = U("2019-02-01"), say = (retry) => (retry === "good" ? { ok: true, status: 200, headers: { get: () => null }, text: async () => list } : { ok: false, status: 429, headers: { get: (k) => (/^retry-after$/i.test(k) ? retry : null) } });
      const two = async (first, second) => { let now = t; global.setTimeout = (f, ms) => wait(f, ms >= 1000 ? ms / 1000 : ms); const Q = A.Reports({ now: () => now, cache: null, fetch: () => { const n = Q.stats.asked; return new Promise(r => wait(() => r(say(n > 1 ? second : first)), n > 1 ? 10 : 30)); } }); Q.pump([d], d); await new Promise(r => wait(r, 80)); global.setTimeout = wait; const out = [Q.stats.asked, Q.ready(d), Q.silent, Math.round(Q.pump([E], E) / MIN), Q.until && (Q.until - t) / MIN]; now -= 2 * DAY; out.push(Q.until); return out; };
      eq([await two("1800", "600"), await two("600", "1800"), await two("1800", "good"), await two(null, null)], [[2, false, true, 30, 30, 0], [2, false, true, 30, 30, 0], [2, true, true, 30, 30, 0], [2, false, true, 1, 0, 0]], "two refusals of one question: the later time"); }
    code = 200; body = () => "station,valid,metar\nBGBW,2024-05-11 23:50,BGBW 112350Z 9999 M05/M09\n"; t += await go([E], E); await go([E], E); ok(!R.silent && R.ready(E), "answers again");
    // the present: again after ten minutes, only what is new
    const N = U("2026-12-22"); t = U("2026-12-22T18:00Z"); body = () => `station,valid,metar\nCYGX,2026-12-22 ${new Date(t - MIN).toISOString().slice(11, 16)},CYGX 221700Z 15SM ${t < U("2026-12-22T18:05Z") ? "SKC" : "OVC010"} M10/M12\n`;
    await go([N], t); eq(new URL(asked.at(-1).url).searchParams.get("ets"), "2026-12-22T18:01Z", "today, up to now"); const m = asked.length; eq([await go([N], t), asked.length], [A.FRESH, m], "looked at again in ten minutes");
    t += 9 * MIN; await go([N], t); eq(asked.length, m, "not after nine"); t += MIN; await go([N], t); eq([asked.length, new URL(asked.at(-1).url).searchParams.get("sts"), R.at("CYGX", t).r.state, R.at("CYGX", t - 9 * MIN).r.state], [m + 1, "2026-12-22T17:01Z", "ovc", "clear"], "after ten: the last hour only, put in with the rest");
    ok(![...store.keys()].some(k => /2026-12-22/.test(k)), "today is not kept in the browser");
    eq([R.at("CYGX", t + 4 * MIN).r.state, R.at("CYGX", t + 20 * MIN)], ["ovc", null], "the last report does not stand for a time to come");
  }
  // ── the present's page: the last two hours of the cameras' and the towns' airports, then the day before that of the cameras' alone ──
  {
    const N = U("2026-12-22"); let t = N + 18 * HOUR; const asked = [], body = () => `station,valid,metar\nPAFA,2026-12-22 17:53,PAFA 221753Z 10SM OVC020 M18/M22\nCYGX,2026-12-22 ${asked.length < 2 ? "17" : "03"}:00,CYGX 221700Z 15SM SKC M10/M12\n${t < N + DAY ? "" : "PAFA,2026-12-23 00:20,PAFA 230020Z 10SM OVC020 M18/M22\n"}`;
    const R = A.Reports({ now: () => t, cache: null, towns: true, fetch: async (url) => { asked.push(new URL(url).searchParams); return { ok: true, status: 200, headers: { get: () => null }, text: async () => body() }; } }), go = async (want, ms) => { const w = R.pump(want, ms); await pause(5); return w; };
    const q = (i) => [asked[i].getAll("station").length, asked[i].get("sts"), asked[i].get("ets")];
    await go([N], t); eq(q(0), [Air.ALL.length, "2026-12-22T15:50Z", "2026-12-22T18:01Z"], "first the last two hours, of all airports"); eq([R.at("PAFA", t).r.state, R.ready(t), R.ready(N + 4 * HOUR)], ["ovc", true, false], "a town has its report, and the morning is not here yet");
    eq(await go([N], t), A.GAP, "the rest 8 s later"); t += A.GAP; await go([N], t); eq(q(1), [27, "2026-12-21T22:50Z", "2026-12-22T15:51Z"], "of the cameras alone, up to where the first began"); eq([R.at("CYGX", N + 4 * HOUR - 5 * MIN).r.state, R.at("PAFA", t).r.state, R.ready(N + 4 * HOUR)], ["clear", "ovc", true], "both are put together");
    eq(await go([N], t), A.FRESH, "then nothing for ten minutes"); t += A.FRESH; await go([N], t); eq(q(2), [Air.ALL.length, "2026-12-22T17:01Z", "2026-12-22T18:11Z"], "after them what is new, of all"); eq(asked.length, 3, "three requests in all");
    t = N + DAY + 30 * MIN; await go([N + DAY], t); eq(q(3), [Air.ALL.length, "2026-12-22T22:50Z", "2026-12-23T00:31Z"], "soon after 00 UT one request holds the day"); t += A.GAP; eq(await go([N + DAY], t), A.FRESH, "and nothing is left to ask for");
    const T = Aur.TOWNS.concat(Aur.MORE), alone = Air.TOWNS.filter(a => !T.some(x => A.apart(x[1], x[2], a.lat, a.lon) <= 35)); eq(alone.map(a => a.id), [], "every airport of the list is within 35 km of a town of the page"); eq([Air.ALL.length, new Set(Air.ALL).size], [137, 137], "each airport once");
    eq(["Fairbanks", "Tromsø", "Reykjavik", "Anchorage", "Yellowknife"].map(n => { const x = T.find(y => y[0] === n); return Air.TOWNS.concat(Object.values(Air.AIRPORTS)).filter(a => A.apart(x[1], x[2], a.lat, a.lon) <= 35).map(a => a.id).join(); }), ["PAFA", "ENTC", "BIRK", "PAMR", "CYZF"], "the towns under the oval have theirs");
  }
  // ── answers of the Mesonet's that break off: it gives no length, and nothing tells of the end (2026-12-25; as the app's AirportSkyTests, but for half a line and an empty answer, which the app believes the second time) ──
  {
    const D = U("2024-05-11"), early = D + 4 * HOUR, late = D + 20 * HOUR; let t = U("2026-12-25T12:00Z");
    /** The answer for a UT day: a report each hour at three airports, in the order of time, from five minutes before the day until `last`. */
    const day = (d = D, last = d + DAY, first = d - 5 * MIN) => { let out = "station,valid,metar\n"; for (let x = first; x <= last; x += HOUR) for (const a of ["BGBW", "CYGX", "PFYU"]) { const s = new Date(x).toISOString(); out += `${a},${s.slice(0, 10)} ${s.slice(11, 16)},${a} ${s.slice(8, 10)}${s.slice(11, 16).replace(":", "")}Z 15SM OVC010 M05/M09\n`; } return out; };
    const made = (answer, more = {}) => {
      const asked = [], kept = new Map(), cache = { match: async (k) => { const r = kept.get(k); return r && { headers: { get: () => r.at }, text: async () => r.text }; }, put: async (k, r) => { kept.set(k, { at: r.headers.get("x-kept"), text: await r.text() }); } };
      const R = A.Reports({ now: () => t, cache, fetch: async (url) => { asked.push(new URL(url).searchParams); return { ok: true, status: 200, headers: { get: () => null }, text: async () => answer(asked.length) }; }, ...more });
      return { R, asked, kept, go: async (ms, want = [Math.floor(ms / DAY) * DAY]) => { const w = R.pump(want, ms); await pause(5); return w; } };
    };
    // a transfer that ends in the middle of a line, and a script of the server's that ends after one
    const half = "CYGX,2024-05-11 09:55,CYGX 110955Z 15SM OV", at = day().indexOf(half); ok(at > 0, "the line that is cut");
    for (const [what, cut, rest] of [["in a line", day().slice(0, at + half.length), "08:55"], ["after a line", day(D, D + 9 * HOUR), "07:55"]]) {
      const { R, asked, kept, go } = made((n) => (n === 1 ? cut : day())); await go(late);
      eq([R.at("CYGX", early).r.state, R.at("CYGX", late), new Date(R.at("CYGX", D + 10 * HOUR).at).toISOString().slice(11, 16)], ["ovc", null, "08:55"], `an answer cut ${what}: what came is used, and half a line is no report`);
      eq([R.ready(early), R.ready(late), kept.size], [true, false, 0], `cut ${what}: the rest is not said to be known, and the day is not kept`);
      t += 14e3; eq([await go(late), asked.length], [1e3, 1], `cut ${what}: not asked for after 14 s`); t += 1e3; await go(late);
      eq([asked.length, asked.at(-1).get("sts").slice(0, 16), asked.at(-1).get("ets").slice(0, 16)], [2, `2024-05-11T${rest}`, "2024-05-12T00:00"], `cut ${what}: the rest alone after 15 s`);
      eq([(R.at("CYGX", late) || { r: {} }).r.state, R.ready(late), R.silent, await go(late), asked.length], ["ovc", true, false, Infinity, 2], `cut ${what}: then the day is whole`);
    }
    // cut in the last line of the day, where no time tells of it
    { const { R, asked, kept, go } = made((n) => (n === 1 ? day().slice(0, -20) : day())), end = D + 23 * HOUR + 58 * MIN, at2 = (id) => { const r = R.at(id, end); return r && new Date(r.at).toISOString().slice(11, 16); }; await go(end);
      eq([at2("CYGX"), at2("PFYU"), kept.size], ["23:55", "22:55", 0], "an answer cut in its last line: that line is left out, and the day is not kept"); t += 15e3; await go(end); eq([asked.length, at2("PFYU"), R.silent], [2, "23:55", false], "and its end is asked for"); }
    // the waits, while each answer gets a little farther and none to the end; what is before the cut asks for nothing
    { const { R, asked, go } = made((n) => day(D, D + (2 + n) * HOUR)), waits = []; await go(late); eq(await go(early - 2 * HOUR), Infinity, "a moment before the cut asks for nothing");
      for (let k = 0; k < 6; k++) { const w = await go(late); waits.push(w / MIN); t += w === Infinity ? 0 : w; await go(late); } eq([waits, asked.length, R.silent], [[0.25, 1, 2, 4, 8, 8], 7, true], "the rest is asked for after 15 s, then 1, 2, 4 and 8 minutes"); }
    // a whole day is kept, and read at the next visit; a kept one that is not whole (an earlier version kept them) is asked for anew
    { const { R, asked, kept, go } = made(() => day()), noon = D + 12 * HOUR, visit = () => { const Q = A.Reports({ now: () => t, cache: { match: async (k) => { const r = kept.get(k); return r && { headers: { get: () => r.at }, text: async () => r.text }; }, put: async () => {} }, fetch: async () => { asked.push(0); return { ok: true, status: 200, headers: { get: () => null }, text: async () => day() }; } }); Q.pump([D], noon); return pause(5).then(() => Q); };
      await go(noon); eq([kept.size, [...kept.values()][0].text === day()], [1, true], "a whole day is kept"); ok((await visit()).ready(noon) && asked.length === 1, "and the next visit asks nobody");
      [...kept.values()][0].text = day().slice(0, 900); ok((await visit()).at("CYGX", noon) && asked.length === 2, "a kept day that is not whole is asked for anew"); }
    // the archive itself ends there: two answers that end with the same report are believed
    { const { R, asked, kept, go } = made(() => day(D, D + 9 * HOUR)); await go(late); eq([R.ready(late), R.silent], [false, true], "a day that ends early: once is not enough"); t += 15e3; await go(late);
      eq([R.ready(late), R.silent, kept.size], [true, false, 0], "a day that ends early: believed the second time"); t += DAY; eq([await go(late), asked.length], [Infinity, 2], "a day that ends early: asked for twice and no more"); }
    // an answer without any report, and one that stops in the middle of a line, show no end: they are not believed, however often they come
    for (const [what, text, has] of [["no report", "station,valid,metar\n", null], ["half a line at the same place", day().slice(0, at + half.length), "ovc"]]) {
      const { R, asked, kept, go } = made((n) => (n <= 6 ? text : day())), waits = []; await go(late);
      for (let k = 0; k < 6; k++) { const w = await go(late); waits.push(w / MIN); t += w === Infinity ? 0 : w; ok(!R.ready(late) && R.silent, `${what}, answer ${k + 1}: the day is not said to be known`); if (k < 5) await go(late); }
      eq([waits, (R.at("CYGX", early) || { r: {} }).r.state || null, kept.size], [[0.25, 1, 2, 4, 8, 8], has, 0], `${what}: asked for again after 15 s, then 1, 2, 4 and 8 minutes`);
      await go(late); eq([(R.at("CYGX", late) || { r: {} }).r.state, R.ready(late), R.silent, asked.length, await go(late)], ["ovc", true, false, 7, Infinity], `${what}: and with a whole answer the day is here`);
    }
    // a later answer that is shorter takes nothing back: what was known stays known, and the next question begins where it did
    { const { R, asked, go } = made((n) => (n === 1 ? day(D, D + 9 * HOUR) : n === 4 ? day() : n === 2 ? "station,valid,metar\n" : day(D, D + 7 * HOUR, D + 7 * HOUR - 5 * MIN).slice(0, -20))), known = D + 8.5 * HOUR; await go(late);
      for (const w of [15e3, MIN, 2 * MIN]) { ok(R.ready(known) && !R.ready(late) && !!R.at("CYGX", known), "after a shorter answer: known until the end of the longest"); t += w; await go(late); }
      eq([asked.slice(1).map(q => q.get("sts").slice(11, 16)), R.ready(late), asked.length], [["07:55", "07:55", "07:55"], true, 4], "and asked for from there each time"); }
    // where the known part ends: with the last report of a cut answer, not some minutes later
    { const { R, go } = made(() => day(D, D + 9 * HOUR)), end = D + 9 * HOUR - 5 * MIN; await go(late); eq([R.ready(end), R.ready(end + MIN), R.ready(end + 14 * MIN)], [true, false, false], "a cut answer is known until its last report"); }
    // a silence of the airports themselves, up to 70 minutes at the end of what was asked for, is no cut (on 2023-04-24 none of them reported for 42 minutes)
    { const evening = D + 23.5 * HOUR, one = async (minute) => { const { R, asked, kept, go } = made(() => day(D, D + 23 * HOUR, D - HOUR + minute * MIN)); await go(evening); return [R.ready(evening), R.silent, kept.size, await go(evening), asked.length]; };
      eq([await one(52), await one(48)], [[true, false, 1, Infinity, 1], [false, true, 0, 15e3, 1]], "an answer whose last report is 68 minutes before the end is whole, one of 72 minutes before it is not"); }
    // the present: a silence of the archive's is believed too, and ten minutes later it is asked again
    { t = U("2026-12-25T12:00Z"); const N = U("2026-12-25"), { R, asked, go } = made(() => day(N, N + 9 * HOUR)); await go(t); t += 15e3; await go(t); eq([R.ready(t), asked.length, await go(t)], [true, 2, A.FRESH], "now, with an archive three hours behind: nothing for ten minutes"); eq(R.ready(t + 40 * MIN), true, "a moment that is still to come is as known as the present");
      t += 17 * MIN; eq(R.ready(t), false, "reports that should have come and have not are not said to be known"); }
    // the present's page: the hours before the first question can break off as well
    { t = U("2026-12-25T18:00Z"); const N = U("2026-12-25"), { R, asked, go } = made((n) => (n === 1 ? day(N, t, U("2026-12-25T15:55Z")) : n === 2 ? day(N, N + 5 * HOUR) : day(N, t)), { towns: true }); await go(t); t += A.GAP; await go(t);
      eq([asked[1].get("ets").slice(0, 16), R.ready(N + 4 * HOUR), R.at("CYGX", N + 4 * HOUR).r.state, R.ready(N + 10 * HOUR), R.at("CYGX", N + 10 * HOUR), R.ready(t)], ["2026-12-25T15:51", true, "ovc", false, null, true], "the morning breaks off at five: what came is used, the present stays");
      eq(await go(t), 15e3, "the rest after 15 s"); t += 15e3; await go(t); const q = asked[2] || asked[0]; eq([q.get("sts").slice(0, 16), q.get("ets").slice(0, 16), R.ready(N + 10 * HOUR), (R.at("CYGX", N + 10 * HOUR) || { r: {} }).r.state, asked.length, R.silent], ["2026-12-25T03:55", "2026-12-25T15:51", true, "ovc", 3, false], "from the last hour that came to where the first question began"); }
    // the same hours with a later answer that is shorter than the first: nothing is taken back, and each question begins at the same hour (until 2026-12-25 an hour earlier each time, up to 19 requests)
    for (const [what, short, most] of [["without a report", "station,valid,metar\n", 5], ["of one line", null, 4]]) {
      t = U("2026-12-25T18:00Z"); const N = U("2026-12-25"), known = N + 9.6 * HOUR, one = day(N, N + 9 * HOUR, N + 9 * HOUR - 5 * MIN).split("\n").slice(0, 2).join("\n") + "\n";
      const { R, asked, go } = made((n) => (n === 1 ? day(N, t, U("2026-12-25T15:55Z")) : n === 2 ? day(N, N + 10 * HOUR) : n < 5 ? short || one : day(N, t)), { towns: true }); await go(t); t += A.GAP; await go(t); const seen = [];
      for (let k = 0; k < 12; k++) { const w = await go(t); seen.push([R.ready(known), (R.at("CYGX", known) || { r: {} }).r.state]); if (w >= A.FRESH) break; t += w; await go(t); }
      eq([asked.length, [...new Set(asked.slice(2).map(q => q.get("sts").slice(11, 16)))], new Set(seen.map(String)).size, seen[0], R.silent], [most, ["08:55"], 1, [true, "ovc"], false], `the morning breaks off at ten, then answers ${what}: the ring of 09:36 stays, and ${most} requests in all`); }
  }
  // ── the rings of the view: only where a report is; steady while it plays ──
  {
    const text = ["station,valid,metar"], at0 = U("2024-03-24T06:00Z"); for (let k = -80; k < 300; k += 5) text.push(`CYGX,${new Date(at0 + k * MIN).toISOString().slice(0, 16).replace("T", " ")},CYGX 240600Z 15SM ${(k / 5) & 1 ? "SKC" : "OVC010"} M10/M12`); text.push("CYVP,2024-03-24 05:00,CYVP 240500Z 15SM M10/M12", "BGBW,2024-03-24 23:50,BGBW 242350Z 9999 M05/M09", "");
    let play = false, asked = 0; const real = global.fetch; global.fetch = async () => { asked++; return { ok: true, status: 200, headers: { get: () => null }, text: async () => text.join("\n") }; };
    const L = Air.layer({ request() {}, playing: () => play, span: () => [at0 - 2 * HOUR, at0 + 2 * HOUR] }), marks = ["gill", "kuuj", "rank", "atha"].map((code, i) => ({ code, x: 100 * i, y: 50, r: 4 })), g = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: () => true });
    L.begin(at0); eq(L.info().says, "", "before the first redraw"); L.draw(g, marks, []); await pause(200); eq(asked, 0, "nothing is asked for while the timeline has just moved");
    eq(L.info().says, "Airport reports: loading…", "it says that it loads"); await pause(900); L.begin(at0); const taken = [], off = L.draw(g, marks, taken); eq([asked, [...off.keys()], taken.length], [1, ["gill"], 1], "a ring only at the camera with a report that says how the sky is");
    eq(L.info().says, "1 of the 4 cameras in view has a report. The others have no ring.", "and the card says how many");
    eq([L.cardLines("atha", 54.6, -113.6, null), L.cardLines("rank", 62.82, -92.11, null)[0], L.cardLines("kuuj", 58.1, -68.4, null)[0]], [["No airport within 35 km reports the weather."], "Airport CYRT, 1 km away: no report in the 70 minutes before 06:00 UT. The sky there is not known.", "Airport CYVP, 2 km away, 05:00 UT: the report does not say how much cloud there is, −10 °C."], "no airport, no report, and a report that does not say");
    // the present's place card: the nearest airport within 35 km that says how the sky is, with its time; nothing for a time to come
    { const n = (la, lo, ms) => { const c = L.near(la, lo, ms); return c && [c.sky, c.limit, c.station, Math.round(c.km), new Date(c.t).toISOString().slice(11, 16)]; };
      eq([n(56.4, -94.7, at0), n(56.4, -94.7, at0 + 5 * MIN), n(56.4, -94.1, at0), n(58.1, -68.4, at0), n(54.6, -113.6, at0)], [["overcast", "", "airport CYGX", 4, "06:00"], ["clear", "", "airport CYGX", 4, "06:05"], null, null, null], "the sky at a place: by the airport near it; none 38 km away, none where the report does not say");
      eq(L.info().signs, ["ovc"], "the signs for the key: only what is on the globe"); }
    play = true; let seen = [], last = ""; const t0 = Date.now(); for (let k = 0; Date.now() - t0 < 1500; k++) { L.begin(at0 + k * 5 * MIN % (2 * HOUR)); L.draw({ ...{}, save() {}, restore() {}, setLineDash() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc: (x, y, r, a, b) => { seen.push(+((b - a) / 2 / Math.PI).toFixed(2)); } }, marks.slice(0, 1), null); const now = seen.join(); seen = []; if (now !== last) { last = now; L.changes = (L.changes || 0) + 1; } await pause(20); }
    ok(L.changes <= 4, `played where every report differs from the last: the ring changes ${L.changes} times in 1.5 s, not 70`); play = false; await pause(700); eq(asked, 1, "playing asks for nothing");
    // refused: when the reports are asked for again (helios-website issue 36). The time is the server's own, where it names one
    for (const [retry, re] of [["3000", /^The airport reports did not arrive\. They are asked for again after (\d\d):(\d\d) UT\.$/], [null, /^The airport reports did not arrive\. They are asked for again every few minutes\.$/]]) {
      global.fetch = async () => ({ ok: false, status: 429, headers: { get: (k) => (/^retry-after$/i.test(k) ? retry : null) } }); const at1 = U("2023-03-01T06:00Z"), N = Air.layer({ request() {}, playing: () => false, span: () => [at1 - 2 * HOUR, at1 + 2 * HOUR] }), t1 = Date.now(); N.set(true); N.begin(at1); N.draw(g, marks, []); await pause(1100); N.begin(at1); N.draw(g, marks, []); await pause(50);
      const said = N.info().says, m = re.exec(said); ok(m, `refused, Retry-After ${retry}: ${said}`); if (m && retry) near((((+m[1] * 60 + +m[2]) * MIN - t1 % DAY) / MIN + 1440) % 1440, 50, 1.5, "fifty minutes on"); N.pause(true); }
    L.set(false); eq([L.draw(g, marks, []).size, L.cardLines("gill", 56.35, -94.71, null), L.spoken("gill"), L.info().says], [0, [], "", ""], "switched off: no ring, no line, no word"); L.pause(true); global.fetch = real;
  }
  // ── the minute on the clock, and a day without enough of a quiet day ──
  {
    const own = (url) => { const g = /observatoryIagaCode=(\w+)&.*dataStartDate=([\d-]+)/.exec(url); if (!g) return { ok: false, status: 404, text: async () => "" }; const a = U(g[2]), q = g[2] !== "2024-03-24", t = [], X = [];
      for (let x = a; x < a + DAY; x += MIN) { t.push(new Date(x).toISOString()); X.push((g[1] === "YKC" && q) || (g[1] === "MEA" && /-03-1/.test(g[2])) ? 99999 : g[1] === "RES" && !q ? 99999 : field(g[1])[0] + (q ? 0 : (x - a) / MIN)); } return { ok: true, status: 200, text: async () => JSON.stringify({ datetime: t, X, Y: t.map(() => field(g[1])[1]), Z: t.map(() => 54000), "@info": { institute: "Institute", data_type: "definitive" } }) }; };
    global.fetch = async (url) => { await pause(20); return own(url); };
    const Q = Ground.layer({ request() {}, span: () => [NOW - 2 * HOUR, NOW + 2 * HOUR], playing: () => false }); Q.set(true); let d;
    for (let k = 0; k < 160; k++) { Q.begin(view(62, -110, 0, NOW + 50e3)); d = new Map(Q.drawn.map(m => [m.code, m])); if (d.get("CMO").n != null && d.get("MEA").n != null && !/oading/.test(d.get("YKC").why) && !/oading/.test(d.get("RES").why)) break; await pause(200); }
    eq([Math.round(d.get("CMO").n), new Date(d.get("CMO").at).toISOString().slice(11, 16)], [370, "06:10"], "at 06:10:50 the value of 06:10, which the clock shows, not the one of 06:11");
    eq(d.get("YKC").why, "Its server has no full quiet day near this one, so no change can be told.", "a station without a quiet day: the reason is that, not a missing day"); eq(d.get("RES").why, "INTERMAGNET's server has no data for this day.", "a station without data on the day");
    ok(Math.round(d.get("MEA").n) === 370 && /Change from Apr 24, 2024, the second quietest day of its month\./.test(Q.cardLines("MEA").map(l => l.text).join(" ")) && /1 station has too little data then and uses another quiet day\./.test(Q.info().base), "a station without data on the two nearest quiet days takes the third: " + Q.info().base); Q.pause(true);
  }
  // ── the page: every host is allowed and named, and nothing of the try-out's cloud picture is left ──
  {
    const html = fs.readFileSync(path.join(__dirname, "../app.html"), "utf8"), csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1], allowed = /connect-src ([^;]+)/.exec(csp)[1], about = html.slice(html.indexOf("About the data")), js = ["airsky", "ground-data", "ground", "ground-window", "ground-card"].map(f => fs.readFileSync(path.join(__dirname, `../js/${f}.js`), "utf8")).join("\n");
    const hosts = new Set([...js.matchAll(/https:\/\/([a-z0-9.-]+)\//g)].map(m => m[1])), fetched = [Data.BGS, Data.USGS, Data.KYOTO, Data.SWPC, Data.CDAS, "https://mesonet.agron.iastate.edu/"].map(u => new URL(u).host);
    for (const h of fetched) ok(hosts.has(h) && allowed.includes(h), `${h} is in the page's policy`); ok(!/unsafe-eval/.test(csp), "no eval");
    for (const w of ["INTERMAGNET", "British Geological Survey", "USGS", "CARISMA", "GIMA", "GFZ", "Iowa Environmental Mesonet", "CC BY-NC 4.0", "THEMIS", "Kyoto", "OVATION", "https://doi.org/10.5880/INTERMAGNET.1991.2020"]) ok(about.includes(w), `"About the data" names ${w}`);
    // and no host is allowed that no script asks. (HiRISE's pictures have their addresses in the Orbital Data Explorer's answer, the typefaces theirs in Google's style sheet)
    const dir = path.join(__dirname, "../js"), every = fs.readdirSync(dir).filter(f => f.endsWith(".js")).map(f => fs.readFileSync(path.join(dir, f), "utf8")).join("\n"), given = ["hirise.lpl.arizona.edu", "fonts.gstatic.com"];
    for (const h of new Set([...csp.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map(m => m[1]))) ok(given.includes(h) || every.includes(`https://${h}`), `${h}, which the page's policy allows, is asked by a script`);
    ok(!/gibs/i.test(js + csp) && !/nowcoast/i.test(js), "no cloud picture in the ground's own files (the weather's has its own: js/weather-data.js)"); ok(["airsky", "ground-data", "ground", "ground-window", "ground-card"].every(f => new RegExp(`js/${f}\\.js\\?v=\\d+`).test(html)), "the scripts are loaded, with a stamp");
  }
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

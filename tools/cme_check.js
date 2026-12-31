#!/usr/bin/env node
/* The Sun view's CME fronts (js/cme.js) against the Mac app's unit tests (VisCMETests.swift, CMETravelTests.swift,
 * CMESourceTests.swift in MMSTracker): the cone axis against Helios's astropy cases, the sub-Earth point and west,
 * the cap's geometry, Earth in the cone judged at 1 AU, the drag model's transit times, the front tied to the median
 * of WSA–Enlil's runs, the band, DONKI's answers parsed, the months asked for and the L1 marks. Synthetic records
 * only — no requests. Run: node tools/cme_check.js
 */
"use strict";
const C = require("../js/cme.js");

let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const near = (v, ref, tol, what) => ok(Math.abs(v - ref) <= tol, `${what}: ${v} vs ${ref} ±${tol}`);
const t = (s) => Date.parse(s);
const DEG = Math.PI / 180, H = 3600e3;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / norm(a) / norm(b)))) / DEG;
const cme = ({ lat = 0, lon = 0, w = 30, v = 1000, t21 = t("2024-05-08T09:30Z"), runs = [], source = "" } = {}) => ({
  id: "test", start: t21 - H, source, analysis: { time21_5: t21, lat, lon, halfAngle: w, speed: v, technique: "test", isMostAccurate: true, submissionTime: null, featureCode: null },
  analysisCount: 1, instruments: [], runs,
});
const run = (hoursAfter, t21, extra = {}) => Object.assign({ done: t21 - 2 * H, earth: t21 + hoursAfter * H, earthGB: false, rmin: null, kpLow: null, kpHigh: null, duration: null, link: `r${hoursAfter}`, cmeCount: 1, au: 2, impacts: [] }, extra);

// ── the axis: Helios's astropy cases (VisCMETests.testAxisMatchesAstropy): azimuth from the Sun → Earth line, elevation
//    above the ecliptic, within 0.05° ──
for (const [t21, lat, lon, scene, az0, el0] of [
  ["2026-11-06T23:06Z", 59, 140, "2026-11-09T15:32Z", 142.51, 65.77],
  ["2026-11-07T17:21Z", 30, 168, "2026-11-09T15:32Z", 169.75, 34.75],
  ["2026-11-08T06:51Z", 43, 137, "2026-11-09T15:32Z", 138.21, 49.89],
  ["2026-11-07T23:35Z", 25, 160, "2026-11-09T15:32Z", 161.03, 30.49],
  ["2026-11-06T19:19Z", 48, -92, "2026-11-09T15:32Z", -90.85, 41.82],
  ["2026-11-02T03:59Z", 7, 31, "2026-11-09T15:32Z", 22.88, 6.29],
  ["2026-11-02T03:59Z", 7, 31, "2026-11-02T03:59Z", 30.38, 6.29],
  ["2024-05-08T09:30Z", -7, 9, "2024-05-10T00:00Z", 6.94, -4.64],
  ["2024-05-10T00:00Z", 0, 90, "2024-05-10T00:00Z", 90.00, -6.51],
]) {
  const v = C.heeqToGSE(lat, lon, t(t21), t(scene)), az = Math.atan2(-v[1], -v[0]) / DEG, el = Math.asin(v[2]) / DEG;
  near(az, az0, 0.05, `${t21} N${lat} W${lon} azimuth`); near(el, el0, 0.05, `${t21} elevation`);
}
// the sub-Earth point is Earthward; west is −Y; the pole is 7.25° from the ecliptic's
for (const s of ["2024-05-08T09:30Z", "2026-03-07T00:00Z", "2026-09-09T12:00Z", "2015-01-01T00:00Z"]) {
  const ax = C.sunAxes(t(s)), b0 = Math.asin(dot(ax.pole, [-1, 0, 0])) / DEG;     // the latitude of the sub-Earth point is −B₀… seen from the Sun, Earth sits at latitude b0
  near(angle(C.heeqToGSE(b0, 0, t(s), t(s)), [-1, 0, 0]), 0, 0.02, `${s} sub-Earth point`);
}
{
  const d = t("2024-05-08T09:30Z");
  ok(C.heeqToGSE(0, 90, d, d)[1] < -0.99, "W90 is −Y"); ok(C.heeqToGSE(0, -90, d, d)[1] > 0.99, "E90 is +Y");
  near(angle(C.heeqToGSE(90, 0, d, d), [0, 0, 1]), 7.25, 0.05, "the Sun's pole from the ecliptic's");
}

// ── the cap (testEarthDirectedFront, testOutlineAndMesh) ──
{
  const t21 = t("2024-05-08T09:30Z"), b0 = Math.asin(dot(C.sunAxes(t21).pole, [-1, 0, 0])) / DEG, c = cme({ lat: b0, lon: 0, w: 45, v: 1000, t21 });
  ok(C.front(c, t21 - 60e3, "constantSpeed") === null, "no front before time21_5");
  const dt = (C.AU_KM - 21.5 * 695700) / 1000;
  near(dt / 3600, 37.4, 0.1, "37.4 h to 1 AU at 1000 km/s");
  const f = C.front(c, t21 + dt * 1000, "constantSpeed");
  near(f.distance_AU, 1, 1e-9, "at 1 AU"); near(f.distance_RE, C.AU_KM / C.RE_KM, 1e-6, "in R_E");
  ok(f.axis[1] > 0, "an Earth-directed CME seen later points behind Earth (+Y)");
  near(f.earthOffset, 0.9856 * dt / 86400, 0.1, "Earth moved on ~1°/day");
  const rim = f.rim();
  ok(rim.every(p => Math.abs(norm(p) - f.distance_RE) < 1e-6), "the rim is on the sphere");
  ok(rim.every(p => Math.abs(angle(p, f.axis) - 45) < 1e-6), "the rim is the half-width from the axis");
  near(angle(f.apex, f.axis), 0, 1e-4, "the apex is on the axis");
  ok(f.earthInCone && f.aim === "inCone", "Earth in the cone");
}
{
  const c = cme({ lat: 0, lon: 90, w: 30, v: 800 }), f = C.front(c, t("2024-05-10T00:00Z"), "constantSpeed");
  const side = f.outline([0, 0, 1]);
  ok(side.limb.length === 25, "seen from the pole, the limb lies on the cap");
  near(angle(side.limb[0], f.axis), 30, 1e-6, "the limb's ends are on the rim"); near(angle(side.limb[24], f.axis), 30, 1e-6, "…both");
  ok(side.limb.every(p => Math.abs(norm(p) - f.distance_RE) < 1e-6), "the limb is on the sphere");
  const face = f.outline(f.axis);
  ok(face.limb.length === 0 && face.near.length === 1 && face.far.length === 0, "seen face-on: the whole rim near, no limb");
  const m = f.mesh([0, 0, 1]);
  ok(m.near.length + m.far.length === 80, "4 × 20 quads");
  ok(m.near.every(q => q.every(p => Math.abs(norm(p) - f.distance_RE) < 1e-6)), "the quads are on the sphere");
  near(C.front(c, t("2024-05-10T00:00Z"), "constantSpeed").widened(11).halfAngle, 41 * DEG, 1e-12, "the 11° rim");
}

// ── Earth in the cone is judged at 1 AU (testEarthInConeIsJudgedAt1AU): N7 W31, ±27°, 357 km/s ──
{
  const c = cme({ lat: 7, lon: 31, w: 27, v: 357, t21: t("2026-11-02T03:59Z") }), tr = C.travel(c, "constantSpeed");
  near((tr.time1AU - t("2026-11-06T12:50Z")) / 60e3, 0, 30, "1 AU at 11-06 12:44");
  near(C.earthOffset(c.analysis, c.analysis.time21_5), 30.96, 0.05, "31.0° off Earth at time21_5");
  near(C.earthOffset(c.analysis, tr.time1AU), 26.70, 0.05, "26.7° when it reaches 1 AU (astropy)");
  const f = C.front(c, t("2026-11-09T15:32Z"), "constantSpeed");
  ok(f.earthInCone && f.distance_AU > 1.2, "Earth in cone, past 1.2 AU");
  ok(C.earthLine(f, t("2026-11-09T15:32Z")) === "Earth in cone · passed 1 AU 11-06 12:44 UT ± 26 h (constant speed)", `earthLine: ${C.earthLine(f, t("2026-11-09T15:32Z"))}`);
  near(C.distanceFade(1.6), 0.30, 1e-9, "fade at 1.6 AU"); near(C.distanceFade(2.0), 0.15, 1e-9, "fade at 2 AU"); near(C.distanceFade(1.0), 1, 0, "fade inside 1.2 AU");
}

// the storm's front at the harness instant (VisCMETests.testStormFrontsInFlight): 21.5 R☉ + 870 km/s × 38.5 h
{
  const f = C.front(cme({ lat: -7, lon: 9, w: 43, v: 870, t21: t("2024-05-08T09:30Z") }), t("2024-05-10T00:00Z"), "constantSpeed");
  near(f.distance_AU, (21.5 * 695700 + 870 * 38.5 * 3600) / C.AU_KM, 1e-9, "05-08 05:36 at 0.906 AU");
  ok(f.earthInCone, "05-08 05:36: Earth in cone");
}

// ── the drag model (CMETravelTests.testDragTransitTimes: the Python solver, γ 1.0e-7/km, w 550 km/s) ──
for (const [v, hours] of [[1000, 56.3096], [1553, 52.8493], [300, 78.5458], [550, 68.0002]]) {
  const tr = C.travel(cme({ v }), "drag");
  ok(tr.basis === "drag", `${v}: drag`);
  near(tr.secondsTo(C.AU_KM) / 3600, hours, 0.02, `${v} km/s to 1 AU`);
}
{
  const fast = C.travel(cme({ v: 1553 }), "drag"), slow = C.travel(cme({ v: 300 }), "drag");
  const r = fast.distanceAfter(30 * 3600);
  near(fast.secondsTo(r), 30 * 3600, 1, "distance and its inverse agree");
  near(fast.distanceAfter(0), 21.5 * 695700, 1e-6, "starts at 21.5 R☉");
  ok(slow.secondsTo(C.AU_KM) < (C.AU_KM - C.START_KM) / 300, "a slow one is picked up");
}
// tied to the median of WSA–Enlil's runs (testTheFrontIsTiedToTheMedianOfTheRuns, testTiedToEnlilArrival)
{
  const t21 = t("2024-05-08T09:30Z");
  const c = cme({ v: 1000, t21, runs: [44, 47, 58].map(h => run(h, t21)) }), e = C.enlilEarth(c);
  near((e.arrival - t21) / H, 47, 1e-9, "the median, not the latest"); near((e.earliest - t21) / H, 44, 1e-9, "earliest"); near((e.latest - t21) / H, 58, 1e-9, "latest");
  const tr = C.travel(c, "drag");
  ok(tr.basis === "enlil" && tr.enlilRuns === 3, "tied to WSA–Enlil");
  near((tr.time1AU - t21) / H, 47, 0.05, "passes 1 AU at the median");
  ok(tr.note === "± 12 h (median of 3 WSA–Enlil runs)", `note: ${tr.note}`);
  near((C.enlilEarth(cme({ v: 1000, t21, runs: [44, 50, 46, 58].map(h => run(h, t21)) })).arrival - t21) / H, 48, 1e-9, "an even count: the middle two");
  const early = C.travel(cme({ v: 1000, t21, runs: [run(30, t21)] }), "drag");
  near((early.time1AU - t21) / H, 30, 0.01, "a straight run when drag cannot give the time");
  const glance = C.travel(cme({ v: 1000, t21, runs: [run(50, t21, { earthGB: true })] }), "drag");
  ok(glance.basis === "drag", "a glancing blow is not tied");
  ok(C.enlilEarth(cme({ v: 1000, t21, runs: [run(200, t21)] })) === null, "a run that cannot be this CME's arrival is left out");
}
// the one rule for "may reach Earth" (toEarth): the runs' median, 12 h on either side of the earliest and the latest, until a shock says it came
{
  const t21 = t("2024-05-08T09:30Z"), a = cme({ v: 1000, t21, runs: [44, 47, 58].map(h => run(h, t21)) }), g = cme({ v: 400, t21, runs: [run(70, t21, { earthGB: true })] }), n = cme({ v: 1000, t21 });
  const at = (h, shocks = []) => C.toEarth([g, a, n], shocks.map(x => ({ time: t21 + x * H })), t21 + h * H);
  const L = at(20);
  ok(L.length === 3 && L[0].cme === a && L[1].cme === n && L[2].cme === g && L[2].glancing, "soonest first");
  // found on 2026-12-24: DONKI listed a CME aimed at Earth hours before its first model run, and the page said none was due
  const drag = C.travel(n, "drag");
  ok(L[1].runs === 0 && L[1].band_h === 15 && L[1].arrival === drag.time1AU && !L[1].glancing, "one aimed at Earth without a run yet: the drag model's time, as its card says");
  near((L[1].to - L[1].arrival) / H, 15, 1e-9, "awaited for the drag model's hours");
  const away = cme({ lon: 90, w: 20, v: 1000, t21 }), past = cme({ v: 1000, t21, runs: [{ impacts: [], link: null }] }), edge = cme({ lon: 40, w: 30, v: 1000, t21 });
  ok(C.atEarth(away) === null, "one off the limb, never run, is not named");
  ok(C.atEarth(past) === null, "one whose runs miss Earth is not named, however its cone lies");
  ok(C.atEarth(edge) && C.atEarth(edge).glancing, "a cone that ends just beside Earth may graze it");
  ok(C.atEarth(a).runs === 3 && C.atEarth(a).band_h === 12, "where there are runs they decide");
  near((L[0].from - t21) / H, 32, 1e-9, "from 12 h before the earliest run"); near((L[0].to - t21) / H, 70, 1e-9, "to 12 h after the latest");
  ok(at(60).some(x => x.cme === a), "awaited after its time"); ok(!at(71).some(x => x.cme === a), "until 12 h after the latest run");
  ok(!at(60, [46]).some(x => x.cme === a) && at(46.5, [46]).some(x => x.cme === a), "a shock at L1 ends the waiting once the time has passed");
  const f = new C.Front(g, [-1, 0, 0], 0.5 * C.AU_KM, C.travel(g, "drag")), s = C.glancingLine(f);
  ok(/may graze Earth 05-11 07:30 UT ± 12 h \(WSA–Enlil\)$/.test(s) && !/1 AU/.test(s), `a glancing CME may graze Earth at its run's time: ${s}`);
  const front = (c) => new C.Front(c, [-1, 0, 0], 0.5 * C.AU_KM, C.travel(c, "drag")), hit = front(a), side = front(cme({ lon: 40, w: 30, v: 1000, t21, runs: [run(50, t21)] }));
  ok(/^Earth in cone \(may graze Earth\) · 1 AU /.test(C.earthLine(f, t21)) && /^Earth in cone \(2 in 3 arrive\)/.test(C.earthLine(hit, t21)), `Earth in the cone of one that only glances: ${C.earthLine(f, t21)}`);
  ok(/ · at Earth 05-10 11:30 UT/.test(C.glancingLine(side)), `beside the cone, and the run brings it here: ${C.glancingLine(side)}`);
  ok(C.enlilLines(f)[0] === "WSA–Enlil: 1 run. May graze Earth: 05-11 07:30 UT." && /^WSA–Enlil: 3 runs\. Earth arrival: .* \(median /.test(C.enlilLines(hit)[0]), `the runs' line: ${C.enlilLines(f)[0]}`);
  const twin = cme({ v: 400, t21, runs: [run(70, t21)] }), mark = (list) => C.arrivals([], list, t21 + 70 * H).map(m => m.glancing);
  ok(JSON.stringify([mark([g]), mark([g, twin]), mark([twin, g]), mark([g, g])]) === "[[true],[false],[false],[true]]", "a mark of two CMEs is glancing where both are");
  ok(C.markWords({ glancing: true }) === "may graze Earth" && C.markWords({ glancing: false }) === "shock at Earth", "… and its words");
  ok(/1 AU .* \(drag model\)$/.test(C.glancingLine(new C.Front(n, [-1, 0, 0], 0.5 * C.AU_KM, C.travel(n, "drag")))), "without a run, the drag model's");
}
// the band (testBand): ± 15 h at 1 AU, in proportion to the time flown
{
  const c = cme({ v: 800 }), tr = C.travel(c, "drag"), total = tr.secondsTo(C.AU_KM);
  const at1 = tr.bandAt(tr.time1AU);
  near(at1[0], tr.distanceAfter(total - 15 * 3600), 1, "band, early edge"); near(at1[1], tr.distanceAfter(total + 15 * 3600), 1, "band, late edge");
  const half = tr.bandAt(tr.start + total / 2 * 1000);
  near(half[0], tr.distanceAfter(total / 2 - 7.5 * 3600), 1, "half way: ± 7.5 h");
}
// Earth's aim (testEarthAim)
{
  const t21 = t("2024-05-08T09:30Z"), b0 = Math.asin(dot(C.sunAxes(t21).pole, [-1, 0, 0])) / DEG;
  const side = C.front(cme({ lat: b0, lon: 45, w: 30, v: 1000, t21 }), t21 + 20 * H, "constantSpeed");
  ok(side.aim === "glancing", `45° off with ±30°: glancing (${side.aim}, ${side.earthMiss})`);
  near(side.earthMiss, 15, 4, "about 15° outside");
  ok(C.front(cme({ lat: b0, lon: 90, w: 20, v: 1000, t21 }), t21 + 20 * H, "constantSpeed").aim === "away", "a limb CME is away");
}

// ── the source region (CMESourceTests) ──
{
  const s = C.sourceDirection("S22W10");
  ok(s && s.lat === -22 && s.lon === 10, "S22W10");
  ok(C.sourceDirection("N05E45").lon === -45, "east is negative");
  ok(C.sourceDirection("") === null && C.sourceDirection("W10") === null, "unreadable");
  const c = cme({ lat: 0, lon: 0, source: "N00W60" });
  near(C.sourceOffset(c), 60, 1e-9, "60° from the fit"); ok(C.sourceMismatch(c), "flagged past 45°");
  ok(C.sourceNote(c) === "source N00W60, 60° from the fit", C.sourceNote(c));
}

// ── DONKI's answers (testCMEParseChoosesTheLatestMostAccurateAnalysis, testShockParse, testEmptyAnswersParse) ──
{
  const body = JSON.stringify([
    { activityID: "2024-05-08T05:36:00-CME-001", startTime: "2024-05-08T05:36Z", sourceLocation: "S22W10",
      instruments: [{ displayName: "SOHO: LASCO/C2" }, { displayName: "GOES: CCOR-1" }],
      cmeAnalyses: [
        { time21_5: "2024-05-08T09:30Z", latitude: -7, longitude: 9, halfAngle: 43, speed: 870, isMostAccurate: true, submissionTime: "2024-05-08T10:00Z",
          enlilList: [{ modelCompletionTime: "2024-05-08T12:00Z", estimatedShockArrivalTime: "2024-05-10T12:00Z", isEarthGB: false, link: "a", kp_18: 6, kp_90: 8, rmin_re: 5.1, cmeIDs: ["x"],
                        impactList: [{ location: "STEREO A", arrivalTime: "2024-05-10T06:00Z", isGlancingBlow: true }] }] },
        { time21_5: "2024-05-08T09:40Z", latitude: -8, longitude: 10, halfAngle: 40, speed: 729, isMostAccurate: true, submissionTime: "2025-01-01T00:00Z",
          enlilList: [{ modelCompletionTime: "2025-01-02T00:00Z", estimatedShockArrivalTime: "2024-05-10T18:00Z", link: "b", impactList: null }] },
        { time21_5: "2024-05-08T09:00Z", latitude: null, longitude: null, halfAngle: 30, speed: 500, isMostAccurate: false },
      ] },
    { activityID: "2024-05-09T01:00:00-CME-001", startTime: "2024-05-09T01:00Z", cmeAnalyses: [{ time21_5: "2024-05-09T05:00Z", speed: 400, halfAngle: 20, isMostAccurate: true }] },
    { activityID: "2024-05-09T02:00:00-CME-001", startTime: "2024-05-09T02:00Z",
      cmeAnalyses: [{ time21_5: "2024-05-09T05:00Z", speed: 400, halfAngle: 20, isMostAccurate: true },
                    { time21_5: "2024-05-09T06:00Z", latitude: 3, longitude: -20, speed: 450, halfAngle: 25, isMostAccurate: false, submissionTime: "2024-05-09T08:00Z" }] },
  ]);
  const p = C.parseCMEs(body);
  ok(p.cmes.length === 2 && p.undrawable === 1, `two drawable, one not (${p.cmes.length}, ${p.undrawable})`);
  const a = p.cmes[0];
  ok(a.analysis.speed === 729, "the latest-submitted flagged fit");
  ok(a.runs.length === 2 && a.runs[0].link === "a", "every run, oldest first");
  ok(a.runs[0].kpLow === 6 && a.runs[0].kpHigh === 8 && a.runs[0].rmin === 5.1, "Kp range and standoff");
  ok(a.runs[0].impacts.length === 1 && C.enlilElsewhere(a)[0].fleetName === "STEREO-A", "impacts and fleet names");
  ok(a.instruments.map(C.shortInstrument).join(",") === "C2,CCOR-1", "short instrument names");
  ok(p.cmes[1].analysis.speed === 450, "an unflagged cone fit when the flagged one cannot be drawn");
  const s = C.parseShocks(JSON.stringify([{ activityID: "2024-05-10T16:36:00-IPS-001", eventTime: "2024-05-10T16:36Z", location: "Earth",
    instruments: [{ displayName: "ACE: MAG" }, { displayName: "ACE: SWEPAM" }, { displayName: "DSCOVR: PLASMAG" }],
    linkedEvents: [{ activityID: "2024-05-08T05:36:00-CME-001" }, { activityID: "2024-05-08T01:00:00-FLR-001" }] }]));
  ok(s.length === 1 && s[0].linked.length === 1 && C.shockCraft(s[0]).join(",") === "ACE,DSCOVR", "a shock, its CME and its craft");
  ok(C.parseCMEs("").cmes.length === 0 && C.parseShocks("  ").length === 0, "DONKI's empty answer is none");
  let threw = false; try { C.parseCMEs('{"error":"x"}'); } catch (e) { threw = true; }
  ok(threw, "an answer that is not a list is an error");
  // the L1 marks: the observed shock and the median of the runs at Earth, within ± 6 h
  const m = C.arrivals(s, p.cmes, t("2024-05-10T16:00Z"));
  ok(m.length === 2 && m[0].kind === "predicted" && m[1].kind === "observed", `two marks in time order (${m.map(x => x.kind)})`);
  ok(m[0].source === "WSA–Enlil prediction (median of 2 runs)", m[0].source);
  near((m[0].time - t("2024-05-10T15:00Z")) / 60e3, 0, 1e-6, "the median of 12:00 and 18:00");
}

// ── the months a scene asks for (testMonthsAndURLs) ──
{
  const ms = C.monthsFor(t("2024-05-10T00:00Z"));
  ok(ms.length === 2 && ms[0] === Date.UTC(2024, 3, 1) && ms[1] === Date.UTC(2024, 4, 1), "May 10: April and May");
  ok(C.monthsFor(t("2024-05-31T20:00Z")).length === 2 && C.monthsFor(t("2024-05-31T20:00Z"))[1] === Date.UTC(2024, 5, 1), "late on the 31st: May and June");
  ok(C.monthsFor(t("2024-05-20T00:00Z")).length === 1, "mid-month: one");
  ok(C.cmeURL(Date.UTC(2024, 1, 1)) === "https://ccmc.gsfc.nasa.gov/DONKI/WS/get/CME?startDate=2024-02-01&endDate=2024-02-29", C.cmeURL(Date.UTC(2024, 1, 1)));
  ok(C.ipsURL(Date.UTC(2024, 4, 1)).endsWith("IPS?startDate=2024-05-01&endDate=2024-05-31&location=Earth"), "the IPS request");
  const m = { start: Date.UTC(2024, 4, 1) };
  ok(C.isFresh(Object.assign({}, m, { fetched: Date.UTC(2024, 7, 1) }), Date.UTC(2026, 0, 1)), "read 45+ days after the month: good for good");
  ok(!C.isFresh(Object.assign({}, m, { fetched: Date.UTC(2024, 4, 3) }), Date.UTC(2026, 0, 1)), "read during the month: 6 h only");
}

// ── DONKI refuses, and names a time or not (Retry-After; helios-website issue 36) ──
(async () => {
  const now = Date.now, MIN = 60e3, turn = () => new Promise(r => setImmediate(r)), scene = t("2024-05-20T00:00Z"); let at = t("2026-12-31T00:00Z"), asked = 0, say = null;
  Date.now = () => at; global.fetch = async () => { asked++; const a = say[Math.min(asked, say.length) - 1]; return { ok: a.status === 200, status: a.status, headers: { get: (k) => (/^retry-after$/i.test(k) ? a.retry ?? null : null) }, text: async () => "[]" }; };
  const m = C.model(), go = async (min) => { at += min * MIN; const n = asked; m.want(scene); for (let i = 0; i < 20; i++) await turn(); return asked - n; };
  for (const status of [429, 503]) for (const [retry, min, what] of [[["3600", "3600"], 60, "an hour"], [["3600", "60"], 60, "two on their way, the later one names less"], [["60", "a date"], 45, "two on their way, the later one names more, as a date"], [["99999999", null], 360, "years"]]) {
    asked = 0; say = retry.map(r => ({ status, retry: r === "a date" ? new Date(at + 45 * MIN).toUTCString() : r })); const M = C.model(), ask = async (min) => { at += min * MIN; const n = asked; M.want(scene); for (let i = 0; i < 20; i++) await turn(); return asked - n; };
    ok(await ask(0) === 2 && M.status === "unreachable", "both lists are asked for, and refused"); const n = [await ask(2), await ask(min - 3)]; ok(n.join() === "0,0", `HTTP ${status}, ${what}: nothing for ${min} minutes: ${n}`); ok(await ask(1.1) === 2, "then both again"); at += 7 * 60 * MIN; }
  say = [{ status: 429 }]; ok(await go(0) === 2 && await go(0.5) === 0 && await go(0.6) === 2, "a hidden header: a minute, as before");
  say = [{ status: 200 }]; ok(await go(1.1) === 2 && m.status === "ready", "and an answer is taken"); Date.now = now;

  console.log(`${passes} checks passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

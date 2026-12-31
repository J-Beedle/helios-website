#!/usr/bin/env node
/* The Sun view's coronagraph pictures (js/corona.js) against the Mac app's unit tests (CoronagraphGeometryTests.swift in
 * MMSTracker): west and north in a picture, a cone seen head-on and edge-on, DONKI's fit of the 2026-10-26 09:48 CME from
 * L1 and from STEREO-A (the app's Python prototype, astropy's ephemeris: to 0.03°), Helioviewer's pixels and its 1-au
 * scaling, the picture hung in space, the inner shells, the Thomson surface, and the reading ahead while playing. The
 * app works in J2000 and turns to the view; this page works on GSE's axes directly. No requests. Run:
 * node tools/corona_check.js
 */
"use strict";
const C = require("../js/cme.js");
const K = require("../js/corona.js");

let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const near = (v, ref, tol, what) => ok(Math.abs(v - ref) <= tol, `${what}: ${v} vs ${ref} ±${tol}`);
const t = (s) => Date.parse(s);
const DEG = Math.PI / 180, ARCSEC = 180 / Math.PI * 3600, RS = 695700;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const earthObs = (ms, l1 = false) => K.observerFor(l1 ? K.CHANNELS.c3 : K.CHANNELS.punch, ms, ms, null);
const stony = (lat, lon, dist, ms) => K.observer(C.heeqToGSE(lat, lon, ms, ms), dist, C.sunAxes(ms).pole);
const analysis = ({ lat, lon, w, v, t21 }) => ({ time21_5: t(t21), lat, lon, halfAngle: w, speed: v, technique: "SWPC_CAT", isMostAccurate: true, submissionTime: null, featureCode: null });
const radiusAt = (a, ms) => C.START_KM + a.speed * (ms - a.time21_5) / 1000;

// ── the Sun's pole against JPL Horizons (target 10 from the geocenter, quantities 14 and 17, read 2026-12-17): the
//    heliographic latitude of the disc's center B0 and the pole's position angle P from celestial north, eastward.
//    Every disc's "up" is this pole on its observer's sky, so an error here would turn every picture. ──
{
  for (const [iso, B0, P] of [["2012-07-23T03:00Z", 5.098723, 7.3063], ["2024-05-11T07:00Z", -3.057373, 338.1859 - 360], ["2025-09-22T12:00Z", 7.046484, 25.1576], ["2026-12-18T00:00Z", -1.250166, 8.8494]]) {
    const ms = t(iso), pole = C.sunAxes(ms).pole, lam = C.sunLon(ms), eps = (23.4393 - 0.0130 * (ms - t("2000-01-01T12:00Z")) / 864e5 / 36525) * DEG;
    const north = [Math.sin(eps) * Math.sin(lam), Math.sin(eps) * Math.cos(lam), Math.cos(eps)];   // Earth's axis on GSE's axes
    const east = [0, north[2], -north[1]];                                                         // north × (Earth → Sun): left on the sky
    near(Math.asin(-pole[0]) / DEG, B0, 0.02, `B0 on ${iso}`);
    near(Math.atan2(dot(pole, east), dot(pole, sub(north, [north[0], 0, 0]))) / DEG, P, 0.05, `P on ${iso}`);
  }
}

// ── orientation (testWestIsRightAndNorthIsUpFromEarth) ──
{
  const ms = t("2026-10-26T12:00Z"), o = earthObs(ms), pole = C.sunAxes(ms).pole;
  const pw = K.project(mul(C.heeqToGSE(0, 90, ms, ms), 10 * RS), o);
  ok(pw.x > 0, "W90 is west of Sun center (right)");
  near(pw.y, 0, 30, "W90 on the equator: within B₀ of the center line [arcsec]");
  near(K.elongation(pw), Math.atan(10 * RS / o.dist) / DEG, 0.001, "its elongation");
  const pn = K.project(mul(pole, 10 * RS), o);
  near(pn.x, 0, 1e-6, "the pole straight up: x");
  ok(pn.y > 0, "the pole straight up: y > 0");
  near(K.elongation(K.project(mul(o.dir, 10 * RS), o)), 0, 1e-9, "the sub-observer direction is Sun center");
}

// ── a W90 cone seen head-on from W90 and edge-on from Earth (testAnObserverAtW90SeesAW90ConeHeadOn) ──
{
  const ms = t("2026-10-26T12:00Z"), a = analysis({ lat: 0, lon: 90, w: 30, v: 500, t21: "2026-10-26T12:00Z" });
  const o = stony(0, 90, 1.45e8, ms), c = K.cone(a, C.axisOf(a, ms), radiusAt(a, ms), o);
  near(c.r_Rsun, 21.5, 1e-9, "the front at time21_5 [R☉]");
  near(K.elongation(c.nose), 0, 1e-6, "head-on: the nose at Sun center");
  near(c.fromObserver, 0, 1e-6, "head-on: axis along the line of sight");
  const e = c.rim.map(K.elongation);
  near(Math.max(...e) - Math.min(...e), 0, 1e-6, "a halo: the rim is a circle about Sun center");
  const fe = K.cone(a, C.axisOf(a, ms), radiusAt(a, ms), earthObs(ms));
  ok(fe.nose.x > 0, "from Earth: on the west limb");
  near(fe.fromObserver, 90, 5, "from Earth: edge-on");
}

// ── the 2026-10-26 09:48 CME against the prototype (testMatchesThePrototypeForThe20261026CME) ──
{
  const a = analysis({ lat: -8, lon: 48, w: 24, v: 681, t21: "2026-10-26T14:45Z" });
  const tC3 = t("2026-10-26T11:18:25Z"), oC3 = earthObs(tC3, true);
  const c3 = K.cone(a, C.axisOf(a, tC3), radiusAt(a, tC3), oC3);
  near(c3.r_Rsun, 9.37, 0.01, "C3: the front, carried inward [R☉]");
  near(c3.fromObserver, 49.6, 0.3, "C3: the axis from the Sun → L1 line [deg]");
  near(K.elongation(c3.nose), 1.99, 0.03, "C3: the nose's elongation [deg]");
  near(K.elongation(c3.outermost), 2.46, 0.03, "C3: the outermost point's elongation [deg]");
  ok(c3.nose.x > 0, "C3: W48 is west of Sun center from Earth");
  const tSTA = t("2026-10-26T11:38:30Z"), sta = stony(-3.5505666, 70.921578, 1.4469219e8, tSTA);
  const c2 = K.cone(a, C.axisOf(a, tSTA), radiusAt(a, tSTA), sta);
  near(c2.r_Rsun, 10.55, 0.01, "COR2-A: the front [R☉]");
  near(c2.fromObserver, 23.2, 0.3, "COR2-A: the axis from the Sun → STEREO-A line [deg]");
  near(K.elongation(c2.nose), 1.20, 0.03, "COR2-A: the nose's elongation [deg]");
  near(K.elongation(c2.outermost), 2.21, 0.03, "COR2-A: the outermost point's elongation [deg]");
  ok(c2.nose.x < 0, "COR2-A: W48 is 23° east of STEREO-A's meridian");
}

// ── pixels and Helioviewer's scaling (testHelioviewerPixelsAndFactor) ──
{
  ok(K.factor(149597870700) === 1, "the 1-au placeholder: factor 1");
  near(K.factor(1.4469219e11), 0.96721, 1e-4, "STEREO-A's distance: factor");
  ok(K.factor(NaN) === 1 && K.factor(0) === 1 && K.factor(5e12) === 1, "no observer's distance: factor 1");
  const p = K.pixel({ x: 1120, y: 2240 }, { size: 512, scale: 112, factor: 1 });
  near(p[0], 266, 1e-9, "west → right"); near(p[1], 236, 1e-9, "north → up");
  near(K.pixel({ x: 5880, y: 0 }, { size: 512, scale: 58.8, factor: 0.96721 })[0], 256 + 96.721, 1e-6, "scaled to 1 au");
  const tan10 = Math.tan(10 * DEG) * ARCSEC, e = K.pixel({ x: tan10, y: 0 }, { size: 512, scale: 648, factor: 1, equidistant: true });
  near(e[0], 256 + 36000 / 648, 1e-6, "PUNCH: 10° is 36 000″ out (equidistant)"); near(e[1], 256, 1e-9, "PUNCH: on the center row");
  const g = K.pixel({ x: tan10, y: 0 }, { size: 512, scale: 648, factor: 1 });
  near((g[0] - 256) / (e[0] - 256), Math.tan(10 * DEG) / (10 * DEG), 1e-9, "gnomonic: tan 10° against 10°");
  const pic = K.picture(K.CHANNELS.punch, 149597870700);
  ok(pic.equidistant && pic.factor === 1 && pic.scale === 648, "PUNCH's picture");
}

// ── the picture hung in space (testBillboardPixelsProjectBackToThemselves) ──
{
  const ms = t("2026-10-26T11:38:30Z"), sta = stony(-3.5505666, 70.921578, 1.4469219e8, ms), pole = C.sunAxes(ms).pole;
  const pic = { size: 512, scale: 58.8, factor: 0.96721 }, b = K.billboard(pic, sta);
  const at = (x, y) => add(b.tl, add(mul(b.right, x), mul(b.down, y)));
  near(norm(at(256, 256)), 0, 1e-6, "the sheet's center is the Sun's");
  near(dot(b.right, sta.dir), 0, 1e-6, "right lies in the sky plane");
  near(dot(b.down, sta.dir), 0, 1e-6, "down lies in the sky plane");
  near(dot(b.right, b.down), 0, 1e-6, "right ⟂ down");
  ok(dot(b.down, pole) < 0, "down the picture is solar south");
  near(norm(b.right), 1.4469219e8 * (58.8 / 0.96721) / ARCSEC, 1e-6, "km per pixel at STEREO-A's distance");
  for (const [x, y] of [[0, 0], [511, 37], [100, 400], [256, 256]]) {
    const px = K.pixel(K.project(at(x, y), sta), pic);
    near(px[0], x, 1e-6, `pixel (${x}, ${y}) back: x`); near(px[1], y, 1e-6, `pixel (${x}, ${y}) back: y`);
  }
  for (const p of K.ring(15, sta)) { near(norm(p) / RS, 15, 1e-9, "COR2's edge: 15 R☉"); near(dot(p, sta.dir), 0, 1e-5, "COR2's edge: in the sky plane"); }
}

// ── LASCO's sheet faces Earth; west is −Y, the way Earth moves (testEarthBillboardFacesEarthInTheViewFrame) ──
{
  const ms = t("2026-10-26T11:18:25Z"), o = earthObs(ms, true), b = K.billboard({ size: 512, scale: 112, factor: 1 }, o);
  near(o.dir[0], -1, 1e-12, "L1's sheet faces −X"); near(norm(o.dir), 1, 1e-12, "a unit direction");
  near(o.dist / K.earthSun_km(ms), 0.99, 1e-12, "L1: 1 % sunward of Earth");
  ok(b.right[1] < 0, "west is −Y"); near(b.right[0] / norm(b.right), 0, 3.5e-4, "west lies across the Sun–Earth line");
  // a frame taken an hour before the scene: its Sun–Earth line turned by the Sun's motion (0.041°)
  const o2 = K.observerFor(K.CHANNELS.c3, ms - 3600e3, ms, null);
  near(Math.acos(-o2.dir[0]) / DEG, (C.sunLon(ms) - C.sunLon(ms - 3600e3)) / DEG, 1e-9, "an older frame's L1, turned to the scene");
  ok(K.observerFor(K.CHANNELS.cor2a, ms, ms, null) === null, "STEREO without its position: no observer");
  const s = K.observerFor(K.CHANNELS.cor2a, ms, ms, [10000, -20000, 500]);
  near(s.dist, Math.hypot(10000, -20000, 500) * K.RE_KM, 1e-6, "STEREO's distance from the Sun view's position");
}

// ── the inner shells (testInnerFrontOnlyBetweenTheStartAndTheFit) ──
{
  const a = analysis({ lat: -8, lon: 48, w: 24, v: 681, t21: "2026-10-26T14:45Z" });
  const c = { id: "2026-10-26T09:48:00-CME-001", start: t("2026-10-26T09:48Z"), source: "", analysis: a, analysisCount: 1, instruments: [], runs: [] };
  const f = C.innerFront(c, t("2026-10-26T11:18:25Z"), "constantSpeed");
  near(f.distance_RE * C.RE_KM / RS, 9.37, 0.01, "the inner shell's distance [R☉]");
  near(f.halfAngle, 24 * DEG, 1e-12, "its half-angle");
  const outer = C.front(c, t("2026-10-26T15:00Z"), "constantSpeed");
  near(dot(f.axis, outer.axis), 1, 1e-4, "the axis the outer shell is drawn with");
  ok(C.innerFront(c, t("2026-10-26T14:45Z")) === null, "the outer shell takes over at 21.5 R☉");
  ok(C.innerFront(c, t("2026-10-26T09:00Z")) === null, "not before the CME was seen");
  ok(C.innerFront(c, t("2026-10-26T09:20Z")) !== null, "from half an hour before its start");
}

// ── the Thomson surface (testThomsonSurface) ──
{
  const o = earthObs(t("2026-10-10T12:00Z"));
  near(norm(K.thomsonPoint(0, 1, o)), 0, 1e-3, "elongation 0 is the Sun");
  for (const [deg, phi] of [[5, 0], [20, 2], [45, -1]]) {
    const e = deg * DEG, p = K.thomsonPoint(e, phi, o), fromObs = sub(p, mul(o.dir, o.dist));
    near(norm(p), o.dist * Math.sin(e), 1e-3, `${deg}°: D sin ε from the Sun`);
    near(norm(fromObs), o.dist * Math.cos(e), 1e-3, `${deg}°: D cos ε from the observer`);
    near(dot(p, fromObs) / norm(p) / norm(fromObs), 0, 1e-9, `${deg}°: a right angle`);
    const sky = K.project(p, o);
    near(K.elongation(sky), deg, 1e-9, `${deg}°: seen where asked`);
    near(Math.atan2(sky.y, sky.x), phi, 1e-9, `${deg}°: at its angle`);
  }
  near(norm(K.thomsonPoint(Math.PI / 4, 0, o)) / o.dist, Math.sqrt(0.5), 1e-12, "45°: the hemisphere's rim");
}

// ── reading ahead while playing (the CoronagraphPlayback tests) ──
{
  near(K.playStep(720, 60), 720, 0, "LASCO at 60×"); near(K.playStep(720, 300), 720, 0, "LASCO at 300×");
  near(K.playStep(720, 600), 1200, 0, "LASCO at 600×"); near(K.playStep(720, 3600), 7200, 0, "LASCO at 3600×");
  near(K.playStep(1920, 600), 1920, 0, "PUNCH at 600×");
  const t0 = 1768763880e3, first = K.playNext(null, t0, 720, 600);
  ok(first % 1200e3 === 0, "the first read is on the grid");
  ok(first >= t0 + 1800e3 && first < t0 + 3000e3, "3 s of play ahead, or a little more");
  let reached = first, count = 1, n;
  while ((n = K.playNext(reached, t0, 720, 600)) != null) { near(n - reached, 1200e3, 0, "step by step"); reached = n; if (++count > 50) break; }
  ok(reached <= t0 + 8400e3 && reached > t0 + 7200e3, "to 14 s of play ahead");
  ok(count === 5, `five reads ahead (${count})`);
  ok(K.playNext(null, t0, 720, 600) === first, "a second pass asks for the same times");
  ok(K.playNext(t0 - 3 * 3600e3, t0, 720, 600) === first, "fallen behind: skips ahead of the playhead");
  ok(K.playNext(t0 - 60e3, t0, 720, 600) === first, "just behind: the same");
  ok(K.playNext(t0 + 86400e3, t0, 720, 600) === first, "jumped back a day: starts again");
  const slow = K.playNext(null, t0, 1920, 60);
  ok(slow != null && K.playNext(slow, t0, 1920, 60) != null, "at 60×, two PUNCH frames ahead");
}

// ── which coronagraphs, words, URLs and answers ──
{
  const keys = (o, ms) => K.channels(o, ms).map(c => c.key).join(",");
  ok(keys({ stereo: true, punch: true }, t("2026-10-17T14:00Z")) === "punch,c3,c2,cor2a,cor1a", "2026: PUNCH under C3 under C2, then STEREO-A's");
  ok(keys({ stereo: true, punch: true }, t("2012-03-07T06:00Z")) === "c3,c2,cor2a,cor1a,cor2b,cor1b", "2012: both STEREOs, no PUNCH");
  ok(keys({ stereo: false, punch: false }, t("2026-10-17T14:00Z")) === "c3,c2", "LASCO alone");
  ok(keys({ stereo: true, punch: true }, t("2015-01-01T00:00Z")) === "c3,c2,cor2a,cor1a", "STEREO-B's ends in September 2014");
  ok(keys({ lasco: false, kcor: true, ccor: true, stereo: false }, t("2026-12-15T12:00Z")) === "ccor2,ccor1,kcor", "LASCO off: CCOR widest first, then K-Cor");
  ok(keys({ kcor: true, ccor: true }, t("2012-03-07T06:00Z")) === "c3,c2", "2012: no K-Cor or CCOR yet");
  ok(keys({ kcor: true, ccor: true }, t("2025-06-01T00:00Z")) === "c3,ccor1,c2,kcor", "June 2025: CCOR-1, not yet CCOR-2");
  const now = t("2026-12-16T04:20Z");
  ok(K.covers(K.CHANNELS.ccor1, now - 23 * 3600e3, now) && !K.covers(K.CHANNELS.ccor1, now - 25 * 3600e3, now), "CCOR: the last day only");
  ok(K.covers(K.CHANNELS.kcor, now - 400 * 864e5, now), "K-Cor: any day since 2013");
  const c3 = K.CHANNELS.c3, f = t("2026-10-26T11:18:25Z");
  ok(K.caption(c3, f, t("2026-10-26T11:20Z")) === "LASCO 11:18 UT", "a caption");
  ok(K.caption(c3, t("2026-10-26T10:00Z"), t("2026-10-26T11:20Z")) === "LASCO 10:00 UT (−80 min)", "a caption 80 min early");
  ok(K.caption(c3, t("2026-10-25T22:00Z"), t("2026-10-26T01:00Z"), { difference: true, facing: -0.5 }) === "LASCO 10-25 22:00 UT (−3.0 h) · difference · from behind", "another day, a difference, from behind");
  ok(K.caption(K.CHANNELS.cor2a, f, f, { facing: 0.01 }) === "COR2-A 11:18 UT · edge-on", "edge-on");
  ok(K.caption(c3, f, f, { difference: t("2026-10-26T10:54Z") }) === "LASCO 11:18 UT · difference from 10:54 UT", "a difference names the earlier frame's time");
  const u = K.pictureURL(c3, f);
  ok(u.includes("date=2026-10-26T11:18:25Z") && u.includes("imageScale=112&") && u.includes("layers=%5B5,1,100%5D") && u.includes("width=512&height=512"), "the picture's URL");
  const ans = K.closestOf({ id: 156637105, date: "2024-05-08 11:53:30", dsun: 143115420000 });
  ok(ans && ans.ms === t("2024-05-08T11:53:30Z") && ans.dsun === 143115420000, "an answer read");
  ok(K.closestOf({ id: "156637105", date: "2024-05-08 11:53:30" }) === null, "an id that is not a number: refused");
  ok(K.closestOf({ id: 5, date: "<script>" }) === null, "a time that is not one: refused");
  ok(K.closestOf(null) === null && K.closestOf({ id: -3, date: "2024-05-08 11:53:30" }) === null, "nothing, or a negative id");
  ok(Number.isNaN(K.closestOf({ id: 5, date: "2024-05-08 11:53:30.250", dsun: "x" }).dsun), "a distance that is not a number: unknown");
}

// ── NOAA SWPC's CCOR frames ──
{
  const c1 = K.CHANNELS.ccor1, c2 = K.CHANNELS.ccor2;
  ok(K.swpcListURL(c1) === "https://services.swpc.noaa.gov/products/animations/ccor1/ccor1.json", "CCOR-1's list");
  const list = [
    { url: "/images/animations/ccor1/20261215_0445_ccor1_1024by960.jpg", time_tag: "2026-12-15T04:45:00Z" },
    { url: "/images/animations/ccor1/20261215_0430_ccor1_1024by960.jpg", time_tag: "2026-12-15T04:30:00Z" },
    { url: "https://example.com/x.jpg", time_tag: "2026-12-15T04:15:00Z" },
    { url: "/images/animations/ccor2/20261215_0400_ccor2_1024by960.jpg", time_tag: "2026-12-15T04:00:00Z" },
    { url: "/images/animations/ccor1/../../x.jpg", time_tag: "2026-12-15T03:45:00Z" },
    { url: "/images/animations/ccor1/20261215_0330_ccor1_1024by960.jpg", time_tag: "not a time" },
    null, 7,
  ];
  const fr = K.swpcFrames(c1, list);
  ok(fr.length === 2 && fr[0].ms === t("2026-12-15T04:30Z") && fr[1].url === "https://services.swpc.noaa.gov/images/animations/ccor1/20261215_0445_ccor1_1024by960.jpg", "only CCOR-1's own frames, oldest first");
  ok(K.swpcFrames(c1, { url: "x" }).length === 0 && K.swpcFrames(c2, list).length === 1, "not a list: none; CCOR-2 keeps its own");
  const a = K.swpcNearest(c1, fr, t("2026-12-15T04:41Z"));
  ok(a && a.ms === t("2026-12-15T04:45Z") && a.id === Math.round(t("2026-12-15T04:45Z") / 60e3) && /0445_ccor1/.test(a.url), "the nearest frame");
  ok(K.swpcNearest(c1, fr, t("2026-12-15T05:15Z")) !== null && K.swpcNearest(c1, fr, t("2026-12-15T05:15:01Z")) === null, "none beyond one step (30 min)");
  // the picture: 512 px for `keep` px of the frame, the Sun's drawn radius 1 R☉ on the plane through it
  const pic = K.picture(c1, NaN), o = K.observer([-1, 0, 0], K.AU_KM, [0, 0, 1]), b = K.billboard(pic, o);
  const pxPerRsun = 23.11 * 256 / 570;
  near(norm(b.right) * pxPerRsun, K.RSUN_KM, 1e-6 * K.RSUN_KM, "CCOR-1: its circle is the Sun's radius");
  near(norm(b.tl), Math.SQRT2 * 256 * norm(b.right), 1e-6, "CCOR-1: the Sun at the square's center");
  near(K.picture(c2, NaN).kmPerPx * 18.33 * 256 / 505, K.RSUN_KM, 1e-6, "CCOR-2's scale");
  ok(K.picture(K.CHANNELS.kcor, 1.49e11).kmPerPx === undefined, "Helioviewer's pictures: scaled by angle");
  // each picture cut at its field, inside the 512-px square
  for (const ch of Object.values(K.CHANNELS)) if (!ch.wide) ok(K.fieldPx(ch) > 150 && K.fieldPx(ch) <= 258, `${ch.key}: its field fits the square (${K.fieldPx(ch).toFixed(0)} px)`);
  near(K.fieldPx(K.CHANNELS.c2), 6.1 * 959.6 / 24, 1e-9, "C2 cut at 6.1 R☉");
  near(K.fieldPx(c1), 24 * 23.11 * 256 / 570, 1e-9, "CCOR-1 cut at 24 R☉");
}

// ── SWPC's late frames: a recent time is asked again until its own frame is posted; a failed refresh keeps the list ──
{
  const c1 = K.CHANNELS.ccor1, c3 = K.CHANNELS.c3, MIN = 60e3, now = t("2026-12-16T05:24Z");
  ok(K.swpcListFresh({ frames: [], at: now - 4 * MIN }, now) && !K.swpcListFresh({ frames: [], at: now - 6 * MIN }, now), "the list is read again after 5 min");
  ok(K.swpcListFresh({ frames: [], at: now - 9 * MIN, failAt: now - 30e3 }, now), "a refresh that failed: the frames kept for a minute");
  ok(!K.swpcListFresh({ frames: [], at: now - 9 * MIN, failAt: now - 61e3 }, now), "then asked again");
  ok(!K.swpcListFresh({ frames: null, at: 0, failAt: now }, now) && !K.swpcListFresh(undefined, now), "never answered: asked");
  const q = t("2026-12-16T05:15Z"), found = (frame, at) => ({ state: "found", at, c: { ms: t(frame) } });
  ok(K.swpcAskAgain(found("2026-12-16T05:00Z", now - 6 * MIN), c1, q, now), "05:15 answered by 05:00: asked again after 5 min");
  ok(!K.swpcAskAgain(found("2026-12-16T05:00Z", now - 4 * MIN), c1, q, now), "not before");
  ok(!K.swpcAskAgain(found("2026-12-16T05:15Z", now - 60 * MIN), c1, q, now), "its own frame: kept");
  ok(!K.swpcAskAgain(found("2026-12-16T01:00Z", now - 60 * MIN), c1, t("2026-12-16T01:15Z"), now), "older than 2 h: kept");
  ok(K.swpcAskAgain({ state: "missing", at: now - 6 * MIN }, c1, q, now) && !K.swpcAskAgain({ state: "failed", at: now - 6 * MIN }, c1, q, now), "none: asked again; a failure has its own minute");
  ok(!K.swpcAskAgain({ state: "missing", at: now - 6 * MIN }, c3, q, now), "Helioviewer's answers are kept");
  ok(K.swpcWaiting(c1, q, null, now) && K.swpcWaiting(c1, q, { ms: t("2026-12-16T05:00Z") }, now), "05:15 with none, or 05:00, held: waits");
  ok(!K.swpcWaiting(c1, q, { ms: q }, now) && !K.swpcWaiting(c3, q, null, now), "its own frame held, or not SWPC: does not");
  ok(!K.swpcWaiting(c1, t("2026-12-16T03:00Z"), null, now) && !K.swpcWaiting(c1, now + 6 * MIN, null, now), "more than 2 h ago, or ahead of now: does not");
  ok(K.SWPC_WAKE >= 5 * MIN + 30e3, "the wake comes after both 5-min marks and the list's 30-s request");
}

// ── SWPC refuses its list, and names a time or not (Retry-After; helios-website issue 36) ──
(async () => {
  const real = Date.now, MIN = 60e3, wait = (ms) => new Promise(r => setTimeout(r, ms)), T0 = t("2026-12-16T05:24Z"), c1 = K.CHANNELS.ccor1; let at = T0, asked = 0, say = {};
  Date.now = () => at; global.fetch = async () => { asked++; return { ok: false, status: say.status, headers: { get: (k) => (/^retry-after$/i.test(k) ? say.retry ?? null : null) } }; };
  for (const [status, retry, min] of [[429, "1800", 30], [503, new Date(T0 + 30 * MIN).toUTCString(), 30], [429, undefined, 1], [503, "soon", 1]]) {
    at = T0; asked = 0; say = { status, retry }; const m = K.model(), look = async (min) => { at = T0 + min * MIN; const n = asked; m.want({ ms: at, chans: [c1], difference: false, playing: false }); await wait(480); return asked - n; };
    const n = [await look(0), ...(min > 1 ? [await look(2), await look(min - 1)] : []), await look(min + 1.1)]; ok(n.join() === (min > 1 ? "1,0,0,1" : "1,1"), `HTTP ${status}, Retry-After ${retry}: the list is asked for again after ${min} minute(s): ${n}`); m.clear(); }
  Date.now = real;

  console.log(`${passes} checks passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

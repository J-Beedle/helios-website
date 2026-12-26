#!/usr/bin/env node
/* The all-sky mosaic (js/skymosaic.js) against the cases and numbers of the Mac app's own tests in MMSTrackerCore:
 *   - SkyMosaicTests.swift, every case: the lookup, the layers, the blended seams, cloudy and moonlit cameras, the
 *     stretch, the scales, dark level and REGO calibration, the viewing correction, gist_heat, the montage stamp and
 *     the montage tiles in counts (and the raw-frame helpers it tests: the first frame, the calibration file, the
 *     file pick);
 *   - LunarSkyTests.swift: the Moon against JPL Horizons at GILL and KUUJ, and the moonlit rule;
 *   - UCalgaryRawFrameTests.swift, the parsing cases: the first frame of a compressed two-frame file and the bytes it
 *     takes; also its file-pick case.
 * Then the website's own addition: a lookup built from a skymap reduced to a corner grid at stride 4 against one at
 * stride 1, the PGM parser on truncated streams, the shipped "dir" skymaps of three real installations against the
 * full skymaps they were made from, and how long a lookup takes to build.
 * Synthetic data, plus local files only (assets/data/live/skymaps2, and the full skymaps in
 * ../../helios_website_tools/fixtures/skymaps or $SKYMAP_FIXTURES: that section is skipped without them); nothing is
 * fetched. Node's zlib stands in for the page's inflater.
 * Run: node tools/skymosaic_check.js      (exit status 1 on any failure)
 */
"use strict";
const zlib = require("zlib");
const S = require("../js/skymosaic.js");
const { LunarSky } = S;

let fails = 0, passes = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
function near(v, ref, tol, what) { ok(v != null && Math.abs(v - ref) <= tol, `${what}: ${v} vs ${ref} (±${tol})`); }
function eq(v, ref, what) { ok(v === ref, `${what}: ${v} vs ${ref}`); }
/** A group of checks that counts as one failure when it throws. */
function group(what, f) { try { f(); } catch (e) { ok(false, `${what}: ${e.message}`); } }
const D = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ── SkyMosaicTests' synthetic camera ──
/** An equidistant fisheye, n × n pixels, zenith at the frame center, north up, east right; its skymap at `alt` km
 *  (SkyMosaicTests.fields). */
function ground(lat, lon, n, alt, x, y) {
  const c = n / 2, dx = x - c, dy = y - c;
  const z = Math.sqrt(dx * dx + dy * dy) / c * 90;
  if (!(z < 89.5)) return null;
  const el = 90 - z;
  const g = S.centralAngleDeg(el, alt) * D;
  const az = Math.atan2(dx, -dy), p1 = lat * D;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(g) + Math.cos(p1) * Math.sin(g) * Math.cos(az));
  const l2 = lon * D + Math.atan2(Math.sin(az) * Math.sin(g) * Math.cos(p1), Math.cos(g) - Math.sin(p1) * Math.sin(p2));
  return [p2 / D, l2 / D, el];
}
function fields(lat, lon, n = 64, alt = 110) {
  const latitude = [], longitude = [], elevation = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    const g = ground(lat, lon, n, alt, j, i);
    latitude.push(g ? g[0] : NaN); longitude.push(g ? g[1] : NaN);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const g = ground(lat, lon, n, alt, j + 0.5, i + 0.5);
    elevation.push(g ? g[2] : NaN);
  }
  return { siteLatDeg: lat, siteLonDeg: lon, width: n, height: n, altitudeKm: alt, latitude, longitude, elevation };
}
/** An image whose value is value(x, y) in r, drawn everywhere. */
function image(n, value) {
  const rgba = new Float32Array(4 * n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { rgba[4 * (y * n + x)] = value(x, y); rgba[4 * (y * n + x) + 3] = 1; }
  return S.makeImage(n, n, rgba);
}
const camera = (l, img, network = "trexRGB", condition = S.Condition.clear) =>
  S.makeCamera({ network, lookup: l, image: img, palette: S.Palette.gray, fullScale: 1, source: { kind: "montage" }, condition });
/** The Earth-fixed unit direction of the ground point seen from (lat, lon) at azimuth az and elevation el. */
function point(lat, lon, azDeg, elDeg, alt = 110) {
  const g = S.centralAngleDeg(elDeg, alt) * D, az = azDeg * D, p1 = lat * D;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(g) + Math.cos(p1) * Math.sin(g) * Math.cos(az));
  const l2 = lon * D + Math.atan2(Math.sin(az) * Math.sin(g) * Math.cos(p1), Math.cos(g) - Math.sin(p1) * Math.sin(p2));
  return S.unit(p2 / D, l2 / D);
}
const lk = (f, site, file, size) => S.lookup(f, { site, file, size });

console.log("SkyMosaicTests: lookup and sampling");
{ // testLookupMapsGroundToFrame
  const n = 64, l = lk(fields(60, -110, n), "test", "t.sav");
  ok(!!l, "lookup made");
  eq(l.size, S.LOOKUP_SIZE, "size"); eq(l.frameWidth, n, "frameWidth");
  const u = S.prepare([camera(l, image(n, (x) => (x + 0.5) / n))]);
  const v = S.prepare([camera(l, image(n, (_, y) => (y + 0.5) / n))]);
  const z = S.unit(60, -110);
  near(S.sample(u, z, false).r, 0.5, 0.02, "zenith u"); near(S.sample(v, z, false).r, 0.5, 0.02, "zenith v");
  const north = point(60, -110, 0, 45);
  near(S.sample(u, north, false).r, 0.5, 0.02, "north 45° u"); near(S.sample(v, north, false).r, 0.25, 0.02, "north 45° v");
  const east = point(60, -110, 90, 30);
  near(S.sample(u, east, false).r, 0.5 + 0.5 * 60 / 90, 0.02, "east 30° u"); near(S.sample(v, east, false).r, 0.5, 0.02, "east 30° v");
  eq(S.sample(u, point(60, -110, 200, 3), false).a, 0, "below 5°: not drawn");
  eq(l.frameElevation[0], 255, "corner off the sky");
  near(l.frameElevation[32 * n + 32], 89, 1, "center elevation");
}
{ // testLookupRoundTrip (the byte layout; the app also LZFSE-compresses it)
  const l = lk(fields(62, -95, 32), "test", "t.sav", 96);
  const back = S.decodeLookup(S.encodeLookup(l));
  ok(!!back, "decoded");
  eq(back.id, l.id, "id"); ok(back.uv.length === l.uv.length && back.uv.every((x, i) => x === l.uv[i]), "uv");
  ok(back.frameElevation.every((x, i) => x === l.frameElevation[i]), "frameElevation");
  eq(back.siteLatDeg, l.siteLatDeg, "siteLatDeg"); eq(back.altitudeKm, l.altitudeKm, "altitudeKm");
  eq(S.decodeLookup(new Uint8Array([1, 2, 3])), null, "junk → null");
  eq(l.id, "t.sav|110km|el5.0|96", "id spelled as the app's");
}
{ // testHighestElevationWins
  const n = 48;
  const a = lk(fields(60, -110, n), "a", "a.sav", 128), b = lk(fields(60, -100, n), "b", "b.sav", 128);
  const cams = S.prepare([camera(a, image(n, () => 0.2)), camera(b, image(n, () => 0.8))]);
  near(S.sample(cams, S.unit(60, -101.5), false).r, 0.8, 1e-3, "near b"); near(S.sample(cams, S.unit(60, -108.5), false).r, 0.2, 1e-3, "near a");
  const flipped = S.prepare([camera(b, image(n, () => 0.8)), camera(a, image(n, () => 0.2))]);
  near(S.sample(flipped, S.unit(60, -108.5), false).r, 0.2, 1e-3, "order does not matter");
}
{ // testTopLayerWins
  const n = 128;
  const a = lk(fields(60, -110, n), "a", "a.sav", 128), b = lk(fields(60, -100, n), "b", "b.sav", 128);
  const cams = S.prepare([camera(b, image(n, () => 0.8), "trexRGB"), camera(a, image(n, () => 0.2), "themis")]);
  near(S.sample(cams, S.unit(60, -101.5), false).r, 0.2, 1e-3, "THEMIS on top");
  near(S.sample(cams, S.unit(60, -94), false).r, 0.8, 1e-3, "b fills in");
  eq(S.layer("themis"), 1, "layer themis"); eq(S.layer("rego"), 1, "layer rego");
  eq(S.layer("trexRGB"), 0, "layer trexRGB"); eq(S.layer("smile"), 0, "layer smile");
}
{ // testBlendedSeams
  const n = 128;
  const a = lk(fields(60, -110, n), "a", "a.sav", 128), b = lk(fields(60, -100, n), "b", "b.sav", 128);
  const cams = S.prepare([camera(a, image(n, () => 0.2), "themis"), camera(b, image(n, () => 0.8), "themis")]);
  const ua = S.unit(60, -110), ub = S.unit(60, -100);
  const along = (t) => {
    const w = Math.acos(dot(ua, ub));
    const v = [0, 1, 2].map((k) => (Math.sin((1 - t) * w) * ua[k] + Math.sin(t * w) * ub[k]) / Math.sin(w));
    const m = Math.sqrt(dot(v, v));
    return v.map((x) => x / m);
  };
  near(S.sample(cams, along(0.5), false, true).r, 0.5, 1e-3, "seam: equal");
  near(S.sample(cams, along(0.2), false, true).r, 0.2, 1e-3, "near a alone");
  near(S.sample(cams, along(0.8), false, true).r, 0.8, 1e-3, "near b alone");
  let blendStep = 0, sharpStep = 0;
  let last = S.sample(cams, along(0.3), false, true).r, lastSharp = S.sample(cams, along(0.3), false).r;
  for (let i = 1; i <= 80; i++) {
    const p = along(0.3 + 0.4 * i / 80);
    const v = S.sample(cams, p, false, true).r, w = S.sample(cams, p, false).r;
    blendStep = Math.max(blendStep, Math.abs(v - last)); sharpStep = Math.max(sharpStep, Math.abs(w - lastSharp));
    last = v; lastSharp = w;
  }
  ok(blendStep < 0.05, `blended step ${blendStep.toFixed(4)} < 0.05`);
  near(sharpStep, 0.6, 1e-3, "sharp step");
  const lone = S.prepare([camera(a, image(n, () => 0.2), "themis")]);
  ok(S.sample(lone, point(60, -110, 0, 5.2), false, true).a < 0.5, "edge fades at 5.2°");
  near(S.sample(lone, point(60, -110, 0, 20), false, true).a, 1, 1e-9, "solid at 20°");
}
{ // testCloudyCameraUnderClearNeighbor
  const n = 128;
  const a = lk(fields(60, -110, n), "a", "a.sav", 128), b = lk(fields(60, -100, n), "b", "b.sav", 128);
  const frame = (ca, cb) => S.prepare({ cameras: [camera(a, image(n, () => 0.9), "themis", ca), camera(b, image(n, () => 0.3), "themis", cb)] });
  const C = S.Condition, nearA = S.unit(60, -108), beyondB = S.unit(60, -118);
  for (const blend of [false, true]) {
    near(S.sample(frame(C.clear, C.clear), nearA, false, blend).r, 0.9, 1e-3, `both clear (blend ${blend})`);
    const cams = frame(C.cloudy, C.clear);
    near(S.sample(cams, nearA, false, blend).r, 0.3, 1e-3, `a cloudy: b draws (blend ${blend})`);
    near(S.sample(cams, beyondB, false, blend).r, 0.9, 1e-3, `out of b's sight, a draws (blend ${blend})`);
    near(S.sample(frame(C.cloudy, C.moonlit), nearA, false, blend).r, 0.3, 1e-3, `moonlit over cloudy (blend ${blend})`);
    near(S.sample(frame(C.clear, C.moonlit), S.unit(60, -102), false, blend).r, 0.9, 1e-3, `clear over moonlit (blend ${blend})`);
  }
  const cams = frame(C.cloudy, C.clear);
  let last = S.sample(cams, S.unit(60, -101), false, true).r, step = 0;
  for (let i = 1; i <= 850; i++) {
    const v = S.sample(cams, S.unit(60, -101 - 0.02 * i), false, true).r;
    step = Math.max(step, Math.abs(v - last)); last = v;
  }
  ok(step < 0.05, `hand-over step ${step.toFixed(4)} < 0.05`);
  near(last, 0.9, 1e-3, "hand-over ends on a");
  const l = (net, c) => camera(a, image(4, () => 0), net, c).layer;
  ok(l("trexRGB", C.clear) > l("themis", C.moonlit), "layer: trex clear > themis moonlit");
  ok(l("themis", C.clear) > l("trexRGB", C.clear), "layer: themis clear > trex clear");
  ok(l("trexRGB", C.moonlit) > l("themis", C.cloudy), "layer: trex moonlit > themis cloudy");
  eq(S.cameraLayer("themis", "clear"), 7, "layer table: THEMIS clear 7"); eq(S.cameraLayer("smile", "cloudy"), 2, "layer table: SMILE cloudy 2");
  // a saturated picture is under every other one, whatever its network (2026-12-18)
  eq(S.cameraLayer("smile", "saturated"), 0, "layer table: SMILE saturated 0"); ok(S.cameraLayer("themis", "saturated") < S.cameraLayer("trexRGB", "cloudy"), "saturated THEMIS under cloudy TREx");
  {
    const n = 48, el = new Uint8Array(n * n).fill(60), lk = { frameWidth: n, frameHeight: n, frameElevation: el };
    const img = (f) => { const rgba = new Float32Array(4 * n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = f(x, y), o = 4 * (y * n + x); rgba[o] = v[0]; rgba[o + 1] = v[1]; rgba[o + 2] = v[2]; rgba[o + 3] = 1; } return { width: n, height: n, rgba }; };
    near(S.saturatedShareOfTile(img((x) => (x < n / 2 ? [255, 0, 0] : [40, 0, 0])), lk, false), 0.5, 1e-9, "half the tile at white: share 0.5");
    ok(S.saturatedShareOfTile(img((x, y) => (y >= 20 && y < 24 ? [255, 0, 0] : [30, 0, 0])), lk, false) < S.saturatedShare, "an arc across a tenth of the sky is not saturated");
    near(S.saturatedShareOfTile(img(() => [254, 251, 180]), lk, true), 1, 1e-9, "color: white is counted by the green");
    near(S.saturatedShareOfTile(img(() => [90, 160, 255]), lk, true), 0, 1e-9, "a full Moon's clear sky, its blue alone at white, is not saturated (LUCK, 2024-01-25)");
    near(S.saturatedShareOfTile(img(() => [180, 251, 254]), lk, false), 0, 1e-9, "gray reads the first channel only");
    eq(S.saturatedShareOfTile({ width: n, height: n, rgba: new Float32Array(4 * n * n) }, lk, false), null, "nothing drawn: no share");
    const haze = S.tileSky(img((x) => (x % 4 === 0 ? [80, 0, 0] : [104, 0, 0])), lk, false);
    ok(haze.isBright && !haze.isSaturated && haze.quartile === 80 && haze.median === 104, "IOWA's haze (quartile 80, median 104): a bright sky");
    near(104 / haze.dimmedScale, S.brightSkyLevel, 1e-9, "its median drawn at 0.15");
    ok(!S.tileSky(img((x) => (x % 4 === 0 ? [52, 0, 0] : [63, 0, 0])), lk, false).isBright, "the brightest auroral sky measured (52, 63) is not one");
    const white = S.tileSky(img(() => [254, 251, 180]), lk, true);
    ok(white.isSaturated && !white.isBright, "a tile at white is saturated, not a bright sky");
    eq(S.tileSky(img(() => [20, 0, 0]), lk, false).dimmedScale, 255, "a dark sky keeps the montage's scale");
    eq(S.saturatedShare, 0.30, "the rule is 30 %"); eq(S.stretchMask(["saturated", "clear", "cloudy"]).join(), "false,true,false", "a saturated camera does not set the stretch");
  }
}

console.log("SkyMosaicTests: stretch and scales");
{ // testStretchMask
  const C = S.Condition;
  eq(S.stretchMask([C.clear, C.cloudy, C.moonlit, C.clear]).join(), "true,false,false,true", "mask 1");
  eq(S.stretchMask([C.cloudy, C.moonlit]).join(), "false,true", "mask 2");
  eq(S.stretchMask([C.cloudy, C.cloudy]).join(), "true,true", "mask 3");
  eq(S.stretchMask([]).length, 0, "mask empty");
  const highs = [2336, 3723, 3495, 26090, 3593, 10634, 4250, 1389, 4179, 2821, 4485];
  const mask = S.stretchMask(highs.map((h) => (h === 26090 ? C.cloudy : C.clear)));
  eq(S.stretchTop(highs.filter((_, i) => mask[i]), null, 3000), 12000, "GILL's overcast left out");
}
{ // testDisplayStretch
  eq(S.display(0.5, 0), 0.5, "linear");
  near(S.display(1, 25), 1, 1e-12, "top"); near(S.display(1 / 25, 25), Math.asinh(1) / Math.asinh(25), 1e-12, "softening");
  ok(S.display(0.1, 25) > 0.4, "faint sky lifted");
}
{ // testStretchTopAndSoftening
  const highs = [2336, 3723, 3495, 26090, 3593, 10634, 4250, 1389, 18031, 4179, 2821, 4485];
  eq(S.stretchTop(highs, null, 3000), 30000, "top");
  eq(S.stretchTop([1200], null, 3000), 3000, "top floor");
  eq(S.stretchTop([], 8000, 3000), 8000, "top kept");
  const medians = [864, 1099, 1529, 570, 2447, 2667, 5862, 579, 1041];
  eq(S.softening(medians, null, 300), 1200, "softening 1099 → 1200");
  eq(S.softening(medians, 1000, 300), 1000, "softening kept within 1.5×");
  eq(S.softening([50], null, 300), 300, "softening floor");
  eq(S.softening([], 800, 300), 800, "softening empty kept");
}
{ // testMinElevationPerNetwork
  eq(S.minElevationDegFor("themis"), 5, "themis 5°"); eq(S.minElevationDegFor("trexRGB"), 5, "trexRGB 5°"); eq(S.minElevationDegFor("rego"), 10, "rego 10°");
}
{ // testDarkLevelIgnoresOneBrightCorner
  const c = new Uint16Array(32 * 32).fill(2500);
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) c[y * 32 + x] = 9000;
  eq(S.darkLevel(c, 32, 32), 2500, "dark ignores one corner");
  eq(S.darkLevel(c, 8, 8), null, "too small");
}
{ // testRawImageSubtractsDarkAndCalibrates
  const n = 32, l = lk(fields(60, -110, n), "test", "t.sav", 64);
  const counts = new Uint16Array(n * n).map((_, i) => (l.frameElevation[i] === 255 ? 2000 : 3000));
  const f = { width: n, height: n, counts, start: null, exposureMs: 2000, serial: "1", imager: null };
  const r = S.rawImage(f, l);
  ok(!!r, "raw image");
  eq(r.dark, 2000, "dark"); eq(r.high, 1000, "high"); eq(r.rayleighs, false, "not rayleighs");
  const sky = (n / 2) * n + n / 2;
  eq(r.image.rgba[4 * sky], 1000, "sky value"); eq(r.image.rgba[4 * sky + 3], 1, "sky drawn"); eq(r.image.rgba[3], 0, "corner not drawn");
  const rc = S.rawImage(f, l, { flat: new Float32Array(n * n).fill(2), rayleighsPerDNPerSecond: 10 });
  eq(rc.rayleighs, true, "rayleighs");
  near(rc.image.rgba[4 * sky], 1000 * 2 * 10 / 2, 1e-3, "× flat × R/DN/s ÷ exposure");
  const holed = new Float32Array(n * n).fill(2); holed[sky] = 0;
  const rh = S.rawImage(f, l, { flat: holed, rayleighsPerDNPerSecond: 10 });
  eq(rh.image.rgba[4 * sky + 3], 0, "zero flat: not drawn"); eq(rh.image.rgba[4 * (sky + 1) + 3], 1, "neighbor drawn");
}
{ // testCommonScale
  const highs = [2328, 3699, 3478, 3580, 10609, 4149, 18038, 2742, 4315];
  eq(S.commonScale(highs), 5000, "common"); eq(S.commonScale(highs, 4000), 4000, "kept ≤ 10% above");
  eq(S.commonScale(highs, 1500), 5000, "re-scaled"); eq(S.commonScale([200], null, 1000), 1000, "floor");
  eq(S.commonScale([], 6000), 6000, "empty kept"); eq(S.commonScale([1e9]), 40000, "top step");
}
{ // testCameraScale
  eq(S.cameraScale(19906), 20000, "GILL"); eq(S.cameraScale(18226), 20000, "PINA"); eq(S.cameraScale(3897), 4000, "FSMI");
  eq(S.cameraScale(1314), 3000, "ATHA floor"); eq(S.cameraScale(3200, 3000), 3000, "≤ 10% brighter kept");
  eq(S.cameraScale(3897, 3000), 4000, "brighter re-scaled"); eq(S.cameraScale(2500, 4000), 4000, "dimmer within 1.5× kept");
  eq(S.cameraScale(1314, 6000), 3000, "much dimmer re-scaled"); eq(S.cameraScale(19906, 16000), 20000, "16000 → 20000");
}
{ // testRegoScale
  eq(S.regoScale([900, 2100, 3400]), 5000, "UCalgary's 5000 R"); eq(S.regoScale([900, 2100, 11200]), 12000, "brightest not white");
  eq(S.regoScale([900, 2100, 11200], 12000), 12000, "kept"); eq(S.regoScale([900, 2100, 3400], 12000), 5000, "quiet again");
  eq(S.regoScale([], 8000), 8000, "empty kept"); eq(S.regoScale([]), 5000, "empty");
}

console.log("SkyMosaicTests: raw-frame helpers");
const enc = (s) => Buffer.from(s, "utf8");
/** A gzip member with one stored DEFLATE block, as SkyMosaicTests.gzipStored builds it. */
function gzipStored(payload) {
  const len = payload.length;
  return Buffer.concat([Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0x00, 0x03, 0x01, len & 0xff, len >> 8, ~len & 0xff, (~len >> 8) & 0xff]), payload]);
}
/** The page's step: skip the gzip header, inflate as much of the DEFLATE data as the bytes hold. */
function inflatePrefix(gz) {
  const at = S.gzipPayloadStart(gz);
  if (at == null) return null;
  return zlib.inflateRawSync(gz.subarray(at), { finishFlush: zlib.constants.Z_SYNC_FLUSH });
}
{ // testFirstFrameFromGzipPrefix
  const w = 16, h = 8;
  const px = Buffer.alloc(2 * w * h);
  for (let k = 0; k < w * h; k++) px.writeUInt16BE(1000 + k, 2 * k);
  const pgm = Buffer.concat([enc(`P5\n#"Exposure options" GAIN=1 MSEC=999\n#"Image request start" 2024-05-11 06:30:00.014747 UTC\n#"Camera Serial Number" 15652\n#"Imager unique ID" rego-652\n${w} ${h}\n65535\n`), px]);
  const gz = gzipStored(pgm);
  const f = S.parseFirstPGM(inflatePrefix(gz));
  ok(!!f, "first frame");
  eq(f.width, w, "width"); eq(f.height, h, "height"); eq(f.counts[0], 1000, "first count"); eq(f.counts[w * h - 1], 1000 + w * h - 1, "last count");
  eq(f.exposureMs, 999, "MSEC"); eq(f.serial, "15652", "serial"); eq(f.imager, "rego-652", "imager");
  near(f.start / 1000, 1715409000.014747, 1e-4, "start");
  eq(f.length, pgm.length, "length");
  eq(S.parseFirstPGM(inflatePrefix(gz.subarray(0, gz.length - 40))), null, "pixels not all there → null");
  eq(S.gzipPayloadStart(Buffer.from([0, 1, 2])), null, "not gzip → null");
}
{ // testChooseCalibration
  const base = "https://data.phys.ucalgary.ca/calibration/";
  const urls = ["REGO_flatfield_15652_20141102-20180601_v01.sav", "REGO_flatfield_15652_20180602-+_v01.sav",
    "REGO_flatfield_15652_20180602-+_v02.sav", "REGO_flatfield_15655_20141102-+_v01.sav"].map((x) => base + x);
  const at = (y, m, d) => Date.UTC(y, m - 1, d, 6);
  const name = (u) => (u ? u.slice(u.lastIndexOf("/") + 1) : u);
  eq(name(S.chooseCalibration(urls, "15652", at(2016, 1, 1))), "REGO_flatfield_15652_20141102-20180601_v01.sav", "2016");
  eq(name(S.chooseCalibration(urls, "15652", at(2023, 3, 24))), "REGO_flatfield_15652_20180602-+_v02.sav", "2023: higher version");
  eq(S.chooseCalibration(urls, "15652", at(2010, 1, 1)), null, "before any");
  eq(S.chooseCalibration(urls, "99999", at(2023, 3, 24)), null, "unknown serial");
}
{ // testPickChoosesTheSitesFile
  const urls = ["https://x/20230324_0600_gill_themis19_full.pgm.gz", "https://x/20230324_0600_gill_rego-652_6300.pgm.gz",
    "https://x/20230324_0600_gillam_themis99_full.pgm.gz"];
  eq(S.pickRawFile(urls, "themis", "gill"), urls[0], "themis file"); eq(S.pickRawFile(urls, "rego", "gill"), urls[1], "rego file");
}

console.log("SkyMosaicTests: viewing correction and color");
{ // testViewingFactor
  const R = S.R_E;
  const vanRhijn = (el, h) => { const k = R / (R + h), c = Math.cos(el * D); return 1 / Math.sqrt(1 - k * k * c * c); };
  const airmass = (el) => 1 / (Math.sin(el * D) + 0.50572 * Math.pow(el + 6.07995, -1.6364));
  near(vanRhijn(10, 110), 3.99, 0.01, "van Rhijn 10°"); near(vanRhijn(5, 110), 4.94, 0.01, "van Rhijn 5°");
  near(S.viewingFactor(90, 110, "trexRGB"), 1, 1e-3, "zenith 1");
  for (const el of [5, 10, 30, 60]) {
    const want = vanRhijn(el, 110) * Math.pow(10, -0.4 * 0.20 * (airmass(el) - 1));
    near(S.viewingFactor(el, 110, "trexRGB"), want, 1e-9, `factor ${el}°`);
    near(S.viewingFactor(el, 110, "themis"), want * S.themisLensResponse(90 - el), 1e-9, `THEMIS factor ${el}°`);
  }
  near(S.viewingFactor(20, 230, "rego"), vanRhijn(20, 230) * Math.pow(10, -0.4 * 0.11 * (airmass(20) - 1)), 1e-9, "REGO 20°");
  near(S.themisLensResponse(80), 0.656, 1e-9, "lens 80°"); near(S.themisLensResponse(50), 0.9725, 1e-9, "lens 50°");
  const t = S.viewingTable(110, "themis");
  eq(t.length, 92, "table length");
  near(S.tableValue(t, 10.5), (t[10] + t[11]) / 2, 1e-6, "table interpolates");
}
{ // testCorrectionDividesByTheFactor
  const n = 48, l = lk(fields(60, -110, n), "test", "t.sav", 128);
  const cams = S.prepare([camera(l, image(n, () => 0.5))]);
  const p = point(60, -110, 45, 20);
  near(S.sample(cams, p, true).r, 0.5 / S.viewingFactor(20, 110, "trexRGB"), 0.01, "corrected");
  near(S.sample(cams, p, false).r, 0.5, 1e-6, "uncorrected");
}
{ // testHeatIsGistHeat
  const a = S.heat(0), b = S.heat(0.5), c = S.heat(1);
  ok(a.r === 0 && a.g === 0 && a.b === 0, "heat 0"); ok(b.r === 0.75 && b.g === 0 && b.b === 0, "heat 0.5"); ok(c.r === 1 && c.g === 1 && c.b === 1, "heat 1");
}

console.log("SkyMosaicTests: montage tiles");
{ // testStampStrokesAndFill
  const cam = S.MontageCamera.trexRGB;
  const tw = 83, th = 72, W = tw * 10, H = th * 6;
  const gray = new Uint8Array(W * H).fill(80);
  const strokeCols = [30, 31], strokeRows = [53, 54, 55, 56, 57, 58, 59, 60];
  for (let m = 0; m < 60; m++) {
    const x0 = (m % 10) * tw, y0 = Math.trunc(m / 10) * th;
    for (const r of strokeRows) for (const c of strokeCols) gray[(y0 + r) * W + x0 + c] = m % 2 === 0 ? 255 : 0;
  }
  const halo = { row: 56, col: 32 }, far = { row: 56, col: 40 };
  for (const p of [halo, far]) gray[(3 * th + p.row) * W + p.col] = 100;
  const strokes = S.stampStrokes({ width: W, height: H, gray }, 30, cam, null);
  ok(!!strokes, "strokes found");
  let wrong = 0;
  for (let r = 0; r < th; r++) for (let c = 0; c < tw; c++) {
    const want = (strokeRows.includes(r) && strokeCols.includes(c)) || (r === halo.row && c === halo.col);
    if (!!strokes[r * tw + c] !== want) wrong++;
  }
  eq(wrong, 0, "strokes and halo exactly, the far pixel left out");
  const rgba = new Float32Array(4 * tw * th), toFill = [];
  for (let i = 0; i < tw * th; i++) { if (strokes[i]) toFill.push(i); else { rgba[4 * i] = 80; rgba[4 * i + 3] = 1; } }
  S.fillStrokes(rgba, tw, th, toFill);
  ok(toFill.every((i) => rgba[4 * i + 3] === 1 && Math.abs(rgba[4 * i] - 80) <= 0.01), "filled with 80");
  const lone = new Uint8Array(W * H).fill(255);
  for (let r = 0; r < th; r++) for (let c = 0; c < tw; c++) lone[(3 * th + r) * W + 2 * tw + c] = gray[(3 * th + r) * W + 2 * tw + c];
  eq(S.stampStrokes({ width: W, height: H, gray: lone }, 32, cam, null), null, "no imaged neighbor → null");
}
/** A THEMIS montage, 640 × 384: every tile gray(minute, row, col). */
function themisMontage(gray) {
  const tw = 64, th = 64, W = tw * 10, H = th * 6, px = new Uint8Array(W * H);
  for (let m = 0; m < 60; m++) {
    const x0 = (m % 10) * tw, y0 = Math.trunc(m / 10) * th;
    for (let r = 0; r < th; r++) for (let c = 0; c < tw; c++) px[(y0 + r) * W + x0 + c] = gray(m, r, c);
  }
  return { width: W, height: H, gray: px, rgb: null };
}
/** A sky of counts and the THEMIS tile UCalgary makes of it: the gray is the count's rank within the hour, by `gray`. */
function rankedSky(l, f, gray) {
  const n = l.frameWidth, frame = image(n, f), tile = new Float32Array(4 * 64 * 64), k = n / 64;
  for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) {
    let v = 0; for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) v += f(k * c + x, k * r + y) / (k * k);
    tile[4 * (r * 64 + c)] = Math.round(gray(v)); tile[4 * (r * 64 + c) + 3] = l.frameElevation[Math.trunc((r + 0.5) * k) * n + Math.trunc((c + 0.5) * k)] === 255 ? 0 : 1;
  }
  return { frame, tile: { width: 64, height: 64, rgba: tile } };
}
{ // a THEMIS camera-hour's scale (2026-12-21): its grays are ranks, so each hour has a curve of its own
  const l = lk(fields(60, -110, 128), "test", "t.sav"), th = S.MontageCamera.themis;
  const f = (x, y) => 900 + 8 * x + 5 * y + (Math.hypot(x - 80, y - 50) < 12 ? 9000 : 0);          // a sky, and an arc ten times as bright
  // two hours' renderings of the same counts: neither is a power of the other
  const G1 = (v) => (v < 2600 ? 20 + 190 * (v - 900) / 1700 : 215 + 40 * Math.min(1, (v - 2600) / 9000)), G2 = (v) => (v < 2600 ? 60 + 80 * Math.sqrt((v - 900) / 1700) : 145 + 100 * Math.min(1, (v - 2600) / 9000));
  const one = rankedSky(l, f, G1), two = rankedSky(l, f, G2), a = S.MontageScale.measured(one.tile, one.frame, l);
  eq(a.age, 0, "measured on the hour's own frame");
  for (const v of [1300, 1500, 1900, 2100, 10600]) near(S.MontageScale.counts(a, Math.round(G1(v))) / v, 1, 0.04, `its gray ${Math.round(G1(v))} stands for ${v} counts`);
  let up = true; for (let g = 1; g <= 256; g++) up = up && a.curve[g] >= a.curve[g - 1]; ok(up, "a brighter gray never stands for fewer counts");
  const b = S.MontageScale.measured(two.tile, two.frame, l); ok(a.id !== b.id, "each scale has an id"); near(S.MontageScale.counts(b, Math.round(G2(2000))) / 2000, 1, 0.04, "another hour's curve from its own frame");
  eq(S.MontageScale.measured({ width: 64, height: 64, rgba: new Float32Array(4 * 4096) }, one.frame, l), null, "a tile with nothing drawn measures none");
  eq(S.MontageScale.measured(one.tile, image(64, () => 900), l), null, "nor does a frame of another size than the skymap's");
  // carried over the hour's edge: the last minutes of one montage and the first of the next show one sky
  const strip = (t) => themisMontage((m, r, c) => t.rgba[4 * (r * 64 + c)]), c = S.MontageScale.carried(a, strip(one.tile), [57, 58, 59], strip(two.tile), [0, 1, 2], th, l);
  eq(c.age, 1, "carried over from one hour away");
  for (const v of [1300, 1500, 1900, 2100, 10600]) near(S.MontageScale.counts(c, Math.round(G2(v))) / v, 1, 0.06, `carried: the next hour's gray ${Math.round(G2(v))} stands for ${v} counts`);
  const most = S.MontageScale.carried(a, strip(one.tile), [57, 58, 59], strip(two.tile), [0, 1, 2], th, l, 4000), med = S.montageSkyMedian(strip(two.tile), [0, 1, 2], th, l);
  near(S.MontageScale.counts(most, med), 4000, 1, "its middle is not let under the least a clear sky holds"); near(S.MontageScale.counts(most, 200) / S.MontageScale.counts(most, 100), S.MontageScale.counts(c, 200) / S.MontageScale.counts(c, 100), 1e-3, "the curve keeping its shape");
  eq(S.MontageScale.carried(a, strip(one.tile), [57], themisMontage(() => 255), [0], th, l), null, "nothing to carry it to: null");
  // with nothing measured
  const u = S.MontageScale.assumed(180, 1000); near(S.MontageScale.counts(u, 180), 1000, 1e-3, "assumed: the tiles' median stands for the level given"); ok(u.age >= 100, "and gives way to any measured one");
  ok(S.MontageScale.counts(u, 255) > 4000 && S.MontageScale.counts(u, 255) < 7000 && S.MontageScale.counts(u, 60) < 500, `their white for some six times it (${S.MontageScale.counts(u, 255).toFixed(0)})`);
  eq(S.MontageScale.assumed(180, 0), null, "no level, no scale"); eq(S.MontageScale.assumed(NaN, 900), null, "NaN → null");
  // the minute whose frame covers the most of the hour's grays is the one with the brightest tenth
  const hour = themisMontage((m, r, c) => (m === 7 ? 255 : 60 + (r % 8) + (m === 31 && r >= 20 && r < 30 ? 180 : m === 12 && r >= 20 && r < 30 ? 90 : 0))), bright = S.brightestMinutes(hour, th, l);
  eq(bright.slice(0, 2).join(), "31,12", "the brightest minutes first"); eq(bright.length, 59, "none that was not imaged"); eq(S.imagedMinutes(hour).includes(7), false, "as imagedMinutes says");
}
group("no one full frame sets the hour", () => { // (2026-12-22) it is its minute's first, the tile the minute's mean, and in fast, bright aurora the two differ by up to 5 times (FSIM, 2026-04-06 07 UT)
  const l = lk(fields(60, -110, 128), "test", "t.sav"), M = S.MontageScale, sky = (arc) => (x, y) => 900 + 8 * x + 5 * y + (Math.hypot(x - 80, y - 50) < 12 ? arc : 0);
  const G = (v) => (v < 2600 ? 20 + 190 * (v - 900) / 1700 : 215 + 40 * Math.min(1, (v - 2600) / 9000)), tile = rankedSky(l, sky(9000), G).tile, at = (minute, arc) => M.measured(tile, image(128, sky(arc)), l, minute);
  const all = (list) => list.reduce((held, [m, arc]) => M.kept(held, at(m, arc)), null), white = Math.round(G(10600)), off = (s) => M.counts(s, white) / 10600;
  ok(off(at(42, 45000)) > 4, `one frame with its arc 5 times as bright: the white of the tiles for ${off(at(42, 45000)).toFixed(1)} times the counts`);
  for (const list of [[[27, 9000], [42, 45000], [54, 8000]], [[42, 45000], [54, 8000], [27, 9000]], [[54, 8000], [27, 9000], [42, 45000]]]) near(off(all(list)), 1, 0.06, `beside two others, looked at in the order ${list.map(x => x[0]).join(", ")}: the middle one`);
  near(off(all([[27, 9000], [42, 45000]])), Math.sqrt(off(at(27, 9000)) * off(at(42, 45000))), 0.01, "of two, their geometric mean"); near(M.counts(all([[27, 9000], [42, 45000]]), 100), M.counts(at(27, 9000), 100), 1, "where they agree, what both say");
  const many = all([[1, 45000], [2, 45000], [3, 9000], [4, 9000], [5, 9000], [6, 8000], [7, 8000]]); eq((many.readings || []).map(r => r.minute).join(), "3,4,5,6,7", "the last five minutes looked at");
  eq((M.kept(many, at(5, 45000)).readings || []).filter(r => r.minute === 5).length, 1, "a minute looked at again counts once"); eq(many.age, 0, "measured on the hour's own frames");
  // a tile that did not reach the brightest grays: past its own it goes on as the one that reached the farthest
  const calm = rankedSky(l, sky(0), G), dim = M.measured(calm.tile, calm.frame, l, 10), both = M.kept(dim, at(27, 9000)); ok(dim.top < 215 && at(27, 9000).top >= 248, `the brightest gray each was measured at: ${dim.top}, ${at(27, 9000).top}`);
  near(M.counts(both, white) / 10600, 1, 0.06, "the arc's gray by the frame that had an arc"); let up = true; for (let g = 1; g <= 256; g++) up = up && both.curve[g] >= both.curve[g - 1]; ok(up, "and no step down on the way");
  // which of two is kept
  const guess = M.assumed(180, 1000), near1 = M.make(guess.curve, 1), near2 = M.make(guess.curve, 2), one = at(27, 9000);
  for (const [a, b, want, what] of [[null, guess, guess, "nothing held"], [guess, null, guess, "nothing new"], [guess, near2, near2, "one carried over for an assumed one"], [near1, near2, near1, "the nearer of two carried"], [near2, near1, near1, "in either order"], [near1, one, one, "a measured one for any"], [one, near1, one, "which nothing carried replaces"], [near1, M.make(guess.curve, 1), near1, "of two alike the one held"]]) eq((M.kept(a, b) || {}).id, want.id, `kept: ${what}`);
});
group("a frame of zeros", () => {
  const l = lk(fields(60, -110, 128), "test", "t.sav"), { tile } = rankedSky(l, (x, y) => 900 + 8 * x + 5 * y, (v) => 20 + 190 * (v - 900) / 1700), M = S.MontageScale;
  // no picture of a sky measures nothing; the darkest real one does (WHIT, 2015-10-16: a median of 122 counts)
  eq(M.measured(tile, image(128, () => 0), l, 9), null, "a frame of zeros"); eq(M.measured(tile, image(128, () => 9), l, 9), null, "nor one with 9 counts"); ok(M.measured(tile, image(128, (x, y) => 60 + x / 2 + y / 2), l, 9), "one with 122 does");
});
group("a top while tiles are played", () => { // (2026-12-22) up at once, down by a tenth a minute (it was held until it was 1.8 times too high, and let go in one step)
  eq(S.easedTop(9000, 4000, 1), 9000, "raised at once"); eq(S.easedTop(3000, 12000, 1), 10800, "a minute on: a tenth lower"); eq(S.easedTop(3000, 12000, 0), 12000, "the same minute: as it was"); eq(S.easedTop(3000, 12000, 20), 3000, "never under what the minute asks for");
  let top = 12000, most = 1; for (let k = 0; k < 20; k++) { const next = S.easedTop(3000, top, 1); most = Math.max(most, top / next); top = next; } ok(top === 3000 && most < 1.13, `12,000 to 3,000 counts in steps of ${most.toFixed(2)} at most`);
  eq(S.easedTop(80, 255, 1, 1), 230, "in a color tile's units");
});
{ // testMontageTileInCounts
  const l = lk(fields(60, -110, 64), "test", "t.sav", 128);
  const th = S.MontageCamera.themis;
  const montage = themisMontage((m, r, c) => {
    if (m === 7) return 255;
    if (S.isStamp(th, r, c, 64, 64) && r >= 52 && r <= 58 && c >= 20 && c <= 40) return m % 2 === 0 ? 255 : 0;
    return r >= 20 && r <= 23 ? 230 : 170;
  });
  const median = S.montageSkyMedian(montage, [30], th, l);
  eq(median, 170, "tile median");
  eq(S.montageSkyMedian(montage, Array.from({ length: 12 }, (_, i) => 5 * i), th, l), 170, "twelve minutes");
  eq(S.montageSkyMedian(montage, [7], th, l), null, "not imaged");
  eq(S.montageSkyMedian(montage, [60], th, l), null, "minute 60");
  const scale = S.MontageScale.assumed(median, 1000), arc = S.MontageScale.counts(scale, 230);
  const tile = S.montageImage(montage, 30, th, l, false);
  ok(!!tile, "tile");
  const got = S.montageCounts(tile, scale, l);
  ok(!!got, "tile in counts");
  near(got.median, 1000, 0.5, "median in counts"); near(got.high, arc, 2, "the arc"); ok(arc > 1800 && arc < 2400, `twice the sky (${arc.toFixed(0)})`);
  eq(got.image.width, tile.width, "width"); eq(got.image.height, tile.height, "height");
  let bad = 0;
  for (let i = 0; i < tile.width * tile.height; i++) {
    if (got.image.rgba[4 * i + 3] !== tile.rgba[4 * i + 3]) bad++;
    if (tile.rgba[4 * i + 3] > 0 && !(got.image.rgba[4 * i] > 0)) bad++;
  }
  eq(bad, 0, "drawn stays drawn, every drawn pixel a count");
}
{ // testATileIsDrawnWhereItsFrameIs
  const l = lk(fields(60, -110, 128), "test", "t.sav"), top = 8000, soft = 1000, f = (x, y) => 300 + 9 * x + 2 * y, { frame, tile } = rankedSky(l, f, (v) => 40 + 200 * (v - 300) / 1400);
  const scale = S.MontageScale.measured(tile, frame, l), at = S.display(f(64, 64) / top, top / soft), gray = tile.rgba[4 * (32 * 64 + 32)], inCounts = S.display(S.MontageScale.counts(scale, gray) / top, top / soft);
  near(inCounts, at, 0.01, "tile where its frame is");
  ok(at < 0.4 && gray / 255 > 0.5, "drawn as rendered it would be nearly twice as bright");
  const white = S.display(S.MontageScale.counts(scale, 255) / top, top / soft); ok(white > inCounts && white < 1, "white bright, not clipped");
}

console.log("Only the light (the website's own: skyLevels, LunarSky.direction)");
{
  // a fisheye at 60° N whose sky is a smooth background about an axis, with a bright band across it
  const n = 128, L = lk(fields(60, -110, n), "test", "t.sav");
  const los = (x, y) => { const c = n / 2, dx = x + 0.5 - c, dy = y + 0.5 - c, z = Math.sqrt(dx * dx + dy * dy) / c * 90 * D, a = Math.atan2(dx, -dy); return [Math.sin(z) * Math.sin(a), Math.sin(z) * Math.cos(a), Math.cos(z)]; };
  const sky = (ax, bg, band) => image(n, (x, y) => { const v = los(x, y), th = Math.acos(Math.max(-1, Math.min(1, dot(v, ax)))) / D; return bg(th) + (Math.abs(v[1] - 0.35) < 0.08 ? band : 0); });
  const nodeAt = (l, moon, deg) => { const f = deg / S.skyFloorSpan(moon) * 11, j = Math.floor(f); return l.floor[j] + (l.floor[Math.min(11, j + 1)] - l.floor[j]) * (f - j); };
  const moon = [0, -Math.cos(35 * D), Math.sin(35 * D)], halo = (th) => 3000 + 45000 * Math.exp(-th / 18);
  const m = S.skyLevels(sky(moon, halo, 5000), L, moon);
  for (const deg of [40, 60, 80, 100]) near(nodeAt(m, moon, deg) / halo(deg), 1, 0.12, `moonlit: the dark sky ${deg}° from the Moon`);
  near(m.high, 5000, 700, "moonlit: the band's 5,000 counts are the top, not the Moon");
  const limb = (th) => 1200 + 1500 * (1 / Math.cos(Math.min(th, 78) * D) - 1) / 4, z = S.skyLevels(sky([0, 0, 1], limb, 4000), L, null);
  for (const deg of [10, 40, 60]) near(nodeAt(z, null, deg) / limb(deg), 1, 0.12, `no Moon: the dark sky ${deg}° from the zenith`);
  near(z.high, 4000, 500, "no Moon: the band is the top");
  const lampLow = (from, to) => image(n, (x, y) => { const v = los(x, y), el = Math.asin(Math.max(-1, Math.min(1, v[2]))) / D; return limb(90 - el) + (el >= from && el < to && Math.abs(v[0]) < 0.35 && v[1] < 0 ? 18000 : 0); });
  ok(S.skyLevels(lampLow(9, 15), L, null).high < 400, `a lamp by the horizon does not set the top (${S.skyLevels(lampLow(9, 15), L, null).high.toFixed(0)}: KUUJ, 2022-12-22)`); ok(S.skyLevels(lampLow(20, 30), L, null).high > 15000, "light from 16° up does");
  const full = S.skyLevels(image(n, () => 9000), L, null, 0, S.skyMost("counts", S.nodeLooks(null)));
  near(full.floor[0], 800, 0.5, "a dark sky lit all over keeps what is over a dark sky's level, overhead"); ok(full.floor[10] > 1.35 * full.floor[0] && full.floor[10] <= 1.5 * full.floor[0] + 0.5, `and low down, where the sky is up to 1.5 times as bright (${(full.floor[10] / full.floor[0]).toFixed(2)})`);
  // the Moon's glare, which reaches farther low in the sky (the shader's `worth`)
  near(S.worth(60, 90, 1), 1, 1e-9, "overhead, far from the Moon: all of the light"); eq(S.worth(60, 11, 1), 0, "in the Moon's glare: none"); near(S.worth(60, 11, 0), 1, 1e-9, "but without a Moon all"); eq(S.worth(5, 90, 0), 0, "under 6° of elevation: none");
  ok(S.worth(18, 35, 1) < 0.4 && S.worth(60, 35, 1) === 1, `35° from the Moon: a cloud low in the sky fades (${S.worth(18, 35, 1).toFixed(2)}), a sky high up does not`);
  // the glare comes in as the Moon climbs from −1° to 5°, and with how much of it is lit
  const sn = (e) => Math.sin(e * D); eq(S.glareOf(1, sn(-1)), 0, "the Moon a degree under the horizon: no glare"); eq(S.glareOf(1, sn(5)), 1, "5° up: all of it"); near(S.glareOf(1, sn(2)), 0.5, 0.01, "half of it at 2°"); eq(S.glareOf(0.1, sn(40)), 0, "a tenth lit: none"); near(S.glareOf(0.25, sn(40)), 0.5, 1e-9, "a quarter lit: half");
  // where THEMIS's lens shows the Moon again: across the zenith from it
  const up40 = [0, -Math.cos(40 * D), Math.sin(40 * D)], g1 = S.ghosts("themis", "atha", up40); eq(g1.length, 1, "THEMIS: one place"); near(Math.acos(g1[0][2]) / D, 52, 0.01, "as far from the zenith again, and 4 % more"); ok(g1[0][1] > 0.78 && Math.abs(g1[0][0]) < 1e-9, "due north of a Moon in the south"); near(Math.hypot(g1[0][0], g1[0][1], g1[0][2]), 1, 1e-9, "a direction");
  eq(S.ghosts("rego", "luck", up40).length, 1, "REGO at LUCK, the Moon 50° from its zenith: one of its two (the other is under the horizon)"); eq(S.ghosts("rego", "luck", [0, -Math.sin(20 * D), Math.cos(20 * D)]).length, 2, "20° from it: both"); eq(S.ghosts("rego", "gill", up40).length, 0, "REGO's other cameras: none"); eq(S.ghosts("trexRGB", "atha", up40).length, 0, "nor TREx RGB"); eq(S.ghosts("themis", "atha", null).length, 0, "nor without a Moon");
  eq(S.spared(g1[0], g1, 1), 0, "in its middle nothing is drawn"); eq(S.spared([0, -Math.sin(30 * D), Math.cos(30 * D)], g1, 1), 1, "far from it everything"); near(S.spared([0, Math.sin((52 - 17) * D), Math.cos((52 - 17) * D)], g1, 1), 0.5, 0.01, "half 3° past its rim"); near(S.spared(g1[0], g1, 0.3), 0.7, 1e-9, "a thin Moon takes less");
  // the model of moonlight and twilight
  const high = { n: 1, low: Float32Array.of(1), half: Uint16Array.of(181) }, at90 = (u, o) => S.skyModel(u, high, o)[0], most90 = (u, o) => S.skyMost(u, high, o)[0];
  near(at90("counts", { shine: 1 }), 7000 + 150000 * Math.exp(-90 / 13), 60, "a full Moon overhead, 90° from it"); near(at90("counts", { sun: -12 }), 600, 1, "twilight at −12°"); near(at90("counts", { sun: -14 }), 103, 1, "a sixth of it two degrees lower");
  near(most90("counts", {}), 800, 1, "the most a dark sky holds overhead"); near(most90("counts", { sun: -12 }), 2100, 1, "and in twilight"); eq(most90("regoTile", { shine: 1 }), Math.min(240, most90("regoTile", { shine: 1 })), "never up to a tile's white");
  ok(S.skyMost("color", high, { sun: -12 })[2] > 2 * S.skyMost("color", high, { sun: -12 })[1], "twilight is blue: in color its blue may be the brightest");
  // what they add to the middle of a sky (an hour's tiles with no frame to measure them by)
  const none0 = S.skyAdds(L, { sun: -40, shine: 0, moon: null }), fullUp = S.skyAdds(L, { sun: -40, shine: 1, moon: [0, 0, 1] }), dusk12 = S.skyAdds(L, { sun: -12, shine: 0, moon: null }); near(none0, 0, 0.05, "a dark sky: nothing"); ok(fullUp > 9000 && fullUp < 16000, `a full Moon overhead: ${fullUp.toFixed(0)} counts`); ok(dusk12 >= 600 && dusk12 < 900, `the Sun 12° down: ${dusk12.toFixed(0)}`);
  // the eclipse of 2025-03-14 (NASA: partial from 05:09, total 06:26–07:31, partial to 08:48 UT)
  const ecl = (hm) => LunarSky.eclipse(Date.parse(`2025-03-14T${hm}:00Z`)); eq(ecl("03:30"), 1, "before it all of the Moon's light"); eq(ecl("07:00"), 0, "in the total part none"); ok(ecl("05:09") > 0.35 && ecl("05:09") < 0.65 && ecl("05:40") < 0.2, `half as it enters the umbra (${ecl("05:09").toFixed(2)}, at 05:40 ${ecl("05:40").toFixed(2)})`); eq(LunarSky.eclipse(Date.parse("2024-03-24T06:10:00Z")), 1, "an ordinary full Moon: all of it");
  eq(LunarSky.moonlight(56.376, -94.6436, Date.parse("2025-03-14T07:00:00Z")), 0, "and no moonlight on the sky in it");
  // the Moon's direction agrees with its elevation, and is a unit vector due south at its transit
  const t = Date.UTC(2024, 2, 24, 6, 10), d = LunarSky.direction(56.376, -94.6436, t);
  near(Math.asin(d[2]) / D, LunarSky.elevationDeg(56.376, -94.6436, t), 1e-9, "LunarSky.direction: the elevation");
  near(Math.hypot(...d), 1, 1e-12, "a unit vector");
  // JPL Horizons (301 from GILL, airless, read 2026-12-21): azimuth 187.353°, elevation 37.409°
  near((Math.atan2(d[0], d[1]) / D + 360) % 360, 187.353, 0.3, "the Moon's azimuth at GILL against Horizons");
  near(Math.asin(d[2]) / D, 37.409, 0.3, "and its elevation");
  // the Sun against astropy 8.0.3 (get_sun, no refraction): LUCK, GILL, FSMI and TALO
  for (const [la, lo, iso, el] of [[51.15, -107.26, "2023-04-24T04:10:00Z", -15.407], [56.376, -94.6436, "2024-02-10T12:36:00Z", -11.521], [60.02, -111.95, "2024-02-10T01:36:00Z", -11.844], [69.54, -93.56, "2024-05-11T06:10:00Z", -2.443]])
    near(S.sunElevationDeg(la, lo, Date.parse(iso)), el, 0.02, `the Sun's elevation, ${iso.slice(0, 16)}`);
  // moonlight: a full Moon high up near 1 × the sine of its elevation, a thin crescent next to nothing, none below the horizon
  const full24 = LunarSky.moonlight(56.376, -94.6436, t), lune = LunarSky.moonlight(51.15, -107.26, Date.UTC(2024, 4, 11, 6, 10));
  ok(full24 > 0.3 && full24 < Math.sin(37.5 * D), `a full Moon 37° up lights the sky (${full24.toFixed(2)})`);
  ok(lune < 0.002, `a 12 % crescent 3° up does not (${lune.toFixed(4)})`);
  eq(LunarSky.moonlight(56.38, -94.64, Date.parse("2023-03-24T06:00:00Z")), 0, "nor a Moon below the horizon");
}

console.log("The tiles' own dark level (the website's own: montageDark, darkAt, lessDark)");
{
  // an hour of 64-px tiles: a sky of 30, a lamp of 200, an arc that crosses, and a patch of flickering aurora
  const n = 128, L = lk(fields(60, -110, n), "test", "t.sav"), W = 640, H = 384;
  const rnd = (() => { let x = 11; return () => { x = (x * 1103515245 + 12345) >>> 0; return (x >>> 16) / 65536; }; })();
  const make = (value, stamp = true) => {
    const gray = new Uint8Array(W * H);
    for (let m = 0; m < 60; m++) for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) {
      let v = value(m, r, c) + 4 * (rnd() - 0.5);
      if (stamp && r >= 52 && r < 60 && c >= 20 && c < 44 && (c + 3 * (m >> (c > 32 ? 0 : 6))) % 6 < 2) v = m % 2 ? 0 : 255;   // the stamp: white, then black
      gray[(Math.trunc(m / 10) * 64 + r) * W + (m % 10) * 64 + c] = Math.max(0, Math.min(255, Math.round(v)));
    }
    return { width: W, height: H, gray, peak: null, rgb: null };
  };
  const tileRGBA = (v) => { const a = new Float32Array(4 * 4096); for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) { a[4 * (r * 64 + c)] = v(r, c); a[4 * (r * 64 + c) + 3] = 1; } return a; };
  const inSky = (r, c) => L.frameElevation[(2 * r + 1) * n + 2 * c + 1] !== 255;
  const cam = S.cameraSpec("themis"), lamp = (r, c) => r >= 30 && r < 34 && c >= 12 && c < 16, patch = (r, c) => r >= 40 && r < 46 && c >= 40 && c < 48;
  const arc = (m, r) => (Math.abs(r - (8 + 0.6 * m)) < 3 ? 120 : 0);
  const d = S.montageDark(make((m, r, c) => (lamp(r, c) ? 200 : 30 + arc(m, r) + (patch(r, c) ? 90 + 120 * ((m * 7) % 10) / 10 : 0))), cam, L, false);
  const at = (rgba, r, c, q = 0) => rgba[4 * (r * 64 + c) + q];
  for (const k of [0, 1]) {
    near(at(d.windows[k], 31, 13), 201, 5, "a lamp's level is its own, and its noise"); near(at(d.windows[k], 20, 32), 31, 5, "an arc that crosses is not in it");
    near(at(d.windows[k], 55, 26), 31, 6, "nor the stamp's digits");
  }
  ok(at(d.windows[0], 31, 13, 3) < 1.05 && at(d.windows[0], 42, 44, 3) > 1.9, "the lamp was steady, the flickering patch was not");
  ok(at(d.windows[0], 2, 2, 3) > 0, "grown past the rim, so that a full frame's edge has a level");
  const later = S.montageDark(make((m, r, c) => (patch(r, c) && m >= 30 ? 90 : 30), false), cam, L, false);
  ok(at(later.windows[1], 42, 44, 3) > 1.9, `nor was a glow that came in the second half and stayed (${at(later.windows[1], 42, 44, 3).toFixed(2)})`);
  { const gone = S.montageDark(make((m, r, c) => (patch(r, c) && m < 34 ? 90 : 30), false), cam, L, false), early = S.montageDark(make((m, r, c) => (patch(r, c) && m >= 26 ? 90 : 30), false), cam, L, false);
    ok(at(early.windows[1], 42, 44, 3) > 1.9, `not even one that the window's level takes for its own (${at(early.windows[1], 42, 44, 3).toFixed(2)}, level ${at(early.windows[1], 42, 44).toFixed(0)})`); ok(at(gone.windows[0], 42, 44, 3) > 1.9, "nor one that went at half past, in the half hour it was there"); }
  // between the windows, and toward the neighboring hour's
  const mk = (a, b) => ({ width: 64, height: 64, elevation: new Uint8Array(4096).fill(60), windows: [a, b].map(v => { const w = new Float32Array(4 * 4096); for (let i = 0; i < 4096; i++) { w[4 * i] = v; w[4 * i + 3] = 1; } return w; }) });
  const now = mk(20, 55), next = mk(90, 0), prev = mk(0, 6), lv = (m, o) => S.darkAt(now, m, o).rgba[0];
  near(lv(17), 20, 1e-4, ":17 is the first window"); near(lv(42), 55, 1e-4, ":42 the second"); near(lv(30), 38.2, 1e-3, ":30 between them");
  near(lv(3), 20, 1e-4, "held before :17 without the hour before"); near(lv(59), 55, 1e-4, "and after :42");
  near(lv(0, { before: prev }), 6 + 14 * 18 / 35, 1e-3, ":00 toward the hour before"); near(lv(59, { after: next }), 55 + 35 * 17 / 35, 1e-3, ":59 toward the hour after");
  near(S.darkAt(now, 59, { after: next, unit: { now: x => 2 * x, after: x => x } }).rgba[0], 110 - 20 * 17 / 35, 1e-3, "each hour in its own units");
  near(lv(51, { after: next, from: 51 }), 55, 1e-4, "tiles that came in at :51 give way from there, with no step"); near(lv(59, { after: next, from: 51 }), 55 + 35 * 8 / 26, 1e-3, "and reach the next hour's level at the same minute"); near(lv(0, { before: prev, fromBefore: 51 }), 6 + 14 * 9 / 26, 1e-3, "the next hour goes on from there");
  // the limit: lamps go whole, aurora that lasted does not
  {
    // a moonlit sky by its color: clear is blue, cloud and snow on the dome gray, and an aurora over a third of a clear sky does not make it so
    const n = 4096, el = new Uint8Array(n).fill(60), at = { half: new Uint16Array(n).fill(120) }, most = new Float32Array(3 * n), level = (f) => { const o = new Float32Array(4 * n); for (let i = 0; i < n; i++) { const [r, g, b] = f(i); o[4 * i] = r; o[4 * i + 1] = g; o[4 * i + 2] = b; o[4 * i + 3] = 1; } return { width: 64, height: 64, elevation: el, rgba: o }; };
    for (let i = 0; i < n; i++) { most[3 * i] = 100; most[3 * i + 1] = 190; most[3 * i + 2] = 240; }
    near(S.moonlitGray(level(() => [50, 95, 120]), most, at), 1, 1e-6, "a clear moonlit sky, half as bright as it may be: as blue as the model's");
    near(S.moonlitGray(level(() => [82, 99, 116]), most, at), 1.6966, 1e-3, "PINA under a snowed-in dome, 2026-12-22 05:17 UT: gray"); near(S.rise(...S.MOONLIT_GRAY, 1.6966), 1, 1e-9, "surely cloud"); near(S.rise(...S.MOONLIT_GRAY, 1.1), 0, 1e-9, "a clear sky's most, 1.10: not at all");
    ok(S.moonlitGray(level((i) => (i % 3 ? [50, 95, 120] : [150, 90, 100])), most, at) < S.MOONLIT_GRAY[0], "red aurora over a third of a clear sky: not cloud");
    eq(S.moonlitGray(level(() => [82, 99, 116]), most, { half: new Uint16Array(n).fill(10) }), null, "nothing far enough from the Moon: not told");
    // cloud is brighter than a clear moonlit sky can be in all three channels, aurora is not; and by the share of the sky at white
    const cloud = (rgb, white = 0) => S.moonlitCloud(level(typeof rgb === "function" ? rgb : () => rgb), el, most, at, white);
    eq(cloud([70, 130, 170]), 0, "a clear moonlit sky is no cloud"); eq(cloud([170, 200, 254]), 1, "one over a clear sky's most in every channel is"); near(cloud([100, 190, 240]), 0.5, 1e-6, "at that most: halfway");
    eq(cloud([138, 234, 180]), 0, "a green arc over the whole sky under a full Moon leaves blue low (FSMI, 2024-03-24 06:13 UT)"); eq(cloud([200, 120, 250]), 0, "red and purple aurora leave green low");
    eq(cloud((i) => (i % 5 < 2 ? [255, 255, 255] : [70, 130, 170]), 0.1), 0, "cloud over two fifths does not count for the whole"); near(cloud([70, 130, 170], 0.29) - cloud([70, 130, 170], 0.31), -0.17, 0.03, "at white over 29 or 31 % of the sky: nearly the same (RANK, 2026-12-22 06:48 and 06:49 UT)"); eq(cloud([70, 130, 170], 0.4), 1, "at white over 40 %: cloud");
  }
  const flat = (v) => new Float32Array(4096).fill(v), free = S.darkAt(d, 17), c40 = S.capDark(free, flat(40)).rgba;
  near(at(c40, 31, 13), 201, 6, "under a limit, a lamp is still taken whole");
  ok(at(free.rgba, 42, 44) > 110 && at(c40, 42, 44) < 45, `a flickering patch's level is not (${at(free.rgba, 42, 44).toFixed(0)}, then ${at(c40, 42, 44).toFixed(0)})`);
  near(at(c40, 20, 32), at(free.rgba, 20, 32), 1e-3, "what is under it is left alone");
  const whiteDark = S.montageDark(make((m, r, c) => (inSky(r, c) ? 260 : -9), false), cam, L, false), white = S.darkAt(whiteDark, 30), w60 = S.capDark(white, flat(60), { white: whiteDark.white });
  near(whiteDark.white, 1, 1e-9, "a sky at white for the whole hour is known as such"); near(at(w60.rgba, 32, 32), 60, 0.5, "and no more than the limit is taken (REGO at LUCK, 2024-05-11)"); eq(w60.glow, 0, "nor is it taken for a steady glow"); near(at(white.rgba, 32, 32), 255, 0.5, "with no limit (sure cloud), all of it");
  // a glow over the whole sky that holds still is haze, or snow on the dome, up to three times the limit: it goes, and the lamp in it
  const haze = S.capDark(S.darkAt(S.montageDark(make((m, r, c) => (lamp(r, c) ? 200 : 60), false), cam, L, false), 17), flat(40));
  eq(haze.glow, 1, "a steady sky at one and a half times the limit is a glow"); near(at(haze.rgba, 20, 32), 61, 3, "and is taken out whole"); near(at(haze.rgba, 31, 13), 201, 6, "and the lamp in it");
  eq(S.capDark(S.darkAt(S.montageDark(make((m, r, c) => (lamp(r, c) ? 200 : 60), false), cam, L, false), 17), flat(40), { haze: false }).glow, 0, "but REGO's steady red skies are light");
  // by degrees: between one and one and a half times what the rule needs, the share taken out goes from none to all with no step
  const part = [0.36, 0.44, 0.48, 0.52, 0.56, 0.64].map(share => S.capDark(S.darkAt(S.montageDark(make((m, r, c) => (Math.atan2(r - 31.5, c - 31.5) / Math.PI / 2 + 0.5 < share ? 60 : 30), false), cam, L, false), 17), flat(40)).glow);
  ok(part[0] === 0 && part[5] === 1 && part.every((x, k) => !k || x >= part[k - 1]) && part.some(x => x > 0.05 && x < 0.95), `a glow over four to six tenths of the sky: ${part.map(x => x.toFixed(2)).join(", ")}`);
  // sure cloud: no limit, and in between a share of it
  const half = [0, 0.5, 1].map(open => at(S.capDark(free, flat(40), { open }).rgba, 42, 44)); near(half[1], (half[0] + half[2]) / 2, 0.5, `half sure it is cloudy, half of what is over the limit goes too (${half.map(x => x.toFixed(0)).join(", ")})`); near(half[2], at(free.rgba, 42, 44), 1e-3, "surely cloudy: all of it");
  // aurora over most of the sky that never flickers but is brighter than any haze
  const wide = (share, v) => S.capDark(S.darkAt(S.montageDark(make((m, r, c) => (Math.atan2(r - 31.5, c - 31.5) / Math.PI / 2 + 0.5 < share ? v : 30), false), cam, L, false), 17), flat(40));
  ok(at(wide(0.7, 180).rgba, 32, 28) < 45, `steady light over 70 % of the sky at four times the limit is not taken (${at(wide(0.7, 180).rgba, 32, 28).toFixed(0)} of 180)`);
  const storm = S.capDark(S.darkAt(S.montageDark(make((m, r, c) => (c < 32 ? 245 : 200), false), cam, L, false), 17), flat(40)).rgba;
  ok(at(storm, 32, 16) < 41 && at(storm, 32, 48) < 41, `a sky at five times the limit: all of it is left, its brightest half too (${at(storm, 32, 16).toFixed(0)}, ${at(storm, 32, 48).toFixed(0)})`);
  // the tiles' own noise is not flicker
  const dim = S.montageDark(make((m, r, c) => 16 + 3 * (rnd() - 0.5), false), cam, L, false); ok(at(dim.windows[0], 32, 32, 3) < 1.15, `a dim sky with only the tiles' noise holds still (${at(dim.windows[0], 32, 32, 3).toFixed(2)})`);
  // a level carried to the minute by the model: a sky the Moon brightens through the hour, by 1.3 times what the model says
  const uneven = (k) => Float32Array.from({ length: 4096 }, (_, i) => k * (1 + (i % 64) / 32)), rise = (m) => 1.3 * 20 * m / 60;
  const lit = S.montageDark(make((m, r, c) => 40 + rise(m) * (1 + c / 32), false), cam, L, false), by = [3.5, 28.4].map(m => uneven(20 * m / 60));
  const tile55 = { rgba: tileRGBA((r, c) => 40 + rise(55) * (1 + c / 32)) }, kept = S.darkAt(lit, 55), moved = S.darkAt(lit, 55, { model: { unit: "regoTile", level: uneven(20 * 55 / 60), tile: tile55, now: by } });
  const behind = tile55.rgba[4 * (32 * 64 + 40)] - at(kept.rgba, 32, 40), carried = tile55.rgba[4 * (32 * 64 + 40)] - at(moved.rgba, 32, 40);
  ok(behind > 15 && Math.abs(carried) < 5, `held from :42 the level is ${behind.toFixed(0)} behind by :55, carried by the model ${carried.toFixed(0)}`);
  // taken out of a tile, and of a full frame between the tile's pixels
  const tile = S.montageImage(make((m, r, c) => (lamp(r, c) ? 200 : 30) + (m === 20 && r > 36 && r < 42 ? 80 : 0)), 20, cam, L, false), only = S.lessDark(tile, S.darkAt(d, 20));
  near(only.rgba[4 * (31 * 64 + 13)], 0, 6, "the lamp is gone from the tile"); near(only.rgba[4 * (39 * 64 + 30)], 80, 6, "and the arc is whole");
  const slope = { width: 64, height: 64, rgba: new Float32Array(4 * 4096) };
  for (let i = 0; i < 4096; i++) { slope.rgba[4 * i] = 10 * (i % 64) + 5; slope.rgba[4 * i + 3] = 1; }
  const f = S.lessDark(image(n, (x) => 5 * x + 2.5), slope);
  let worst = 0; for (let y = 4; y < n - 4; y++) for (let x = 4; x < n - 4; x++) worst = Math.max(worst, Math.abs(f.rgba[4 * (y * n + x)]));
  ok(worst < 1e-3, `a frame twice the tile's size: read between its pixels (${worst.toExponential(1)})`);
  // the curve on top of it
  const dark = (v) => { const a = new Float32Array(4 * n * n); for (let i = 0; i < n * n; i++) { a[4 * i] = v; a[4 * i + 3] = 1; } return { width: n, height: n, rgba: a }; };
  near(S.skyLevels(image(n, () => 50), L, null, 0, null, { dark: dark(30) }).floor[3], 10.5, 1e-3, "the curve takes at most a third of the tiles' level");
  near(S.skyLevels(image(n, () => 50), L, null, 0, null, { dark: dark(30), slack: 3 }).floor[3], 50, 1e-3, "all of it in twilight");
  near(S.skyLevels(image(n, () => 50), L, null, 0, new Float32Array(12).fill(40), { dark: dark(38), slack: 3 }).floor[0], 2, 1e-3, "and the two together no more than the ceiling");
  near(S.skyLevels(image(n, () => 50), L, null, 0, null, { dark: dark(30) }).median, 80, 1e-3, "the median is of the sky as recorded");
  // a full frame's dark level through the tile of its minute: neither the tiles' scale nor their white matters
  const lampIn = (x, y) => x >= 24 && x < 32 && y >= 60 && y < 68, frame = image(n, (x, y) => (lampIn(x, y) ? 9000 : 500) + (y > 80 && y < 84 ? 3000 : 0));
  const tileOf = (v) => { const a = new Float32Array(4 * 4096); for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) { a[4 * (r * 64 + c)] = v(2 * c + 1, 2 * r + 1); a[4 * (r * 64 + c) + 3] = 1; } return a; };
  const dk = { width: 64, height: 64, elevation: new Uint8Array(4096).fill(60), rgba: tileOf((x, y) => (lampIn(x, y) ? 255 : 20)) }, nw = { width: 64, height: 64, rgba: tileOf((x, y) => (lampIn(x, y) ? 255 : y > 80 && y < 84 ? 140 : 20)) };
  const lf = S.lessDark(frame, S.frameDark(frame, dk, nw)), val = (x, y) => lf.rgba[4 * (y * n + x)];
  let fringe = 0; for (let y = 56; y < 72; y++) for (let x = 20; x < 36; x++) fringe = Math.max(fringe, Math.abs(val(x, y)));
  ok(fringe < 1, `a lamp past the tiles' white leaves nothing, its edge included (${fringe.toFixed(2)} counts)`); near(val(70, 82), 3000, 100, "an arc stays whole"); near(val(70, 100), 0, 1, "and the sky goes");
  // the same lamp under a sky that stands over the limit: what is let go is an amount, and the lamp's edge stays gone
  const bright = image(n, (x, y) => (lampIn(x, y) ? 9000 : 1200)), dkB = { width: 64, height: 64, elevation: new Uint8Array(4096).fill(60), rgba: tileOf((x, y) => (lampIn(x, y) ? 255 : 50)) }, held = S.capDark(S.frameDark(bright, dkB, { width: 64, height: 64, rgba: dkB.rgba }), flat(800)), lb = S.lessDark(bright, held);
  let edge = 0; for (let y = 56; y < 72; y++) for (let x = 20; x < 36; x++) edge = Math.max(edge, lb.rgba[4 * (y * n + x)]);
  ok(edge < 420, `no fringe about it (${edge.toFixed(0)} counts, the sky's own ${lb.rgba[4 * (100 * n + 70)].toFixed(0)})`);
  // where twilight lies: over the Sun, low, and little across from it (measured on 65 dusks and dawns)
  const losAt = (x, y) => { const c = n / 2, dx = x + 0.5 - c, dy = y + 0.5 - c, z = Math.hypot(dx, dy) / c * 90 * D, a = Math.atan2(dx, -dy); return [Math.sin(z) * Math.sin(a), Math.sin(z) * Math.cos(a), Math.cos(z)]; };
  near(S.duskShape(13, 1), 4.35, 0.05, "over the Sun at 13° of elevation: four times overhead"); near(S.duskShape(13, 0), 1.05, 0.01, "across from it: as overhead"); near(S.duskShape(90, 0.5), 1, 1e-6, "overhead: 1"); near(S.duskShape(32, 1), 2.5, 0.05, "at 32°: two and a half");
  { let last = 9, falls = true; for (let e = 13; e <= 90; e++) { const v = S.duskShape(e, 1); falls = falls && v <= last + 1e-6; last = v; } ok(falls, "over the Sun it falls all the way up"); }
  near(S.duskOf(-12), 1, 1e-9, "at −12°: 1"); near(S.duskOf(-13), 0.39, 0.01, "0.4 a degree lower"); near(S.duskOf(-15.5) / S.duskOf(-14.5), 0.5, 0.03, "then slower: a half from −14.5° to −15.5°"); ok(S.duskOf(-18) > 0.015 && S.duskOf(-18) < 0.025, "a fiftieth at −18°"); near(S.duskOf(-11) * S.duskOf(-13), S.duskOf(-11) * 0.39, 0.03, "above −12° it grows on");
  { const w = S.sunOver(53.99, -100.94, Date.parse("2022-12-22T23:57:00Z")); near((Math.atan2(w[0], w[1]) / D + 360) % 360, 247.1, 0.2, "the Sun over TPAS at dusk: west by southwest"); near(Math.hypot(...w), 1, 1e-9, "a unit vector"); }
  { const west = [-1, 0], z = [new Float32Array(12)], lit = S.lessDusk(image(n, () => 1500), L, null, z, "counts", { sun: -12, west }).image.rgba, at = (x) => { for (let y = n >> 1, k = x < 0 ? 0 : n - 1; k >= 0 && k < n; k += x < 0 ? 1 : -1) { const v = losAt(k, y), el = Math.asin(Math.max(-1, Math.min(1, v[2]))) / D; if (el >= 18 && el < 60) return [lit[4 * (y * n + k)], v[0]]; } return [NaN, 0]; };
    const a = at(-1), b = at(1), over = a[1] < 0 ? a : b, across = a[1] < 0 ? b : a; near(over[0], 0, 1, "the same light over the Sun's horizon is left out as twilight (TPAS, 2022-12-22 23:57 UT)"); near(across[0], 1500, 1, "and across from it kept"); }
  // twilight, the Sun 12° down: light under what the middle camera's twilight holds is left out (THEMIS: 600 counts), at twice that it is whole
  const zero = [new Float32Array(12)], duskIn = (v, sun, unit = "counts") => { const r = S.lessDusk(image(n, () => v), L, null, zero, unit, { sun }); return [r.image.rgba[4 * (64 * n + 64)], r.out]; };
  near(duskIn(600, -12)[0], 0, 1, "at −12° 600 counts are not told from twilight"); near(duskIn(600, -12)[1], 1, 1e-6, "and the share left out says so"); near(duskIn(2500, -12)[0], 2500, 1, "2,500 are aurora (FSMI, 2024-05-11 07:10 UT)"); eq(duskIn(2500, -12)[1], 0, "with nothing left out");
  near(duskIn(250, -15)[0], 250, 1, "and at −15° so are 250"); near(duskIn(900, -12)[0], 450, 5, "in between, a part of it"); near(duskIn(330, -12, "rayleighs")[0], 0, 1, "REGO's by the most twilight can be"); near(duskIn(700, -12, "rayleighs")[0], 700, 1, "three times that whole");
  const same = image(n, () => 9); eq(S.lessDusk(same, L, null, zero, "counts", { sun: -18 }).image, same, "in the dark nothing is touched");
  let was = duskIn(600, -18)[0], jump = 0; for (let el = -18; el <= -12; el += 0.1) { const v = duskIn(600, el)[0]; jump = Math.max(jump, was - v); was = v; } ok(jump < 150, `the rule comes in by degrees as the Sun nears the horizon (at most ${jump.toFixed(0)} of 600 counts in a tenth of a degree)`);
  const blue = S.lessDusk(S.makeImage(n, n, Float32Array.from({ length: 4 * n * n }, (_, i) => [0, 90, 60, 1][i % 4])), L, null, [0, 1, 2].map(() => new Float32Array(12)), "color", { sun: -12 }).image.rgba; ok(blue[4 * (64 * n + 64) + 1] > 60, `green aurora shows through a blue dusk, by its green (${blue[4 * (64 * n + 64) + 1].toFixed(0)} of 90)`);
  // REGO's columns under the Moon
  const spill = image(n, (x, y) => 600 + 2 * x + (x >= 40 && x <= 42 && y > 30 ? 5000 : 0) + (Math.hypot(x - 41, y - 90) < 3 ? 60000 : 0)), dry = S.lessBloom(spill, 41.5 / n);
  let left = 0; for (let y = 0; y < n; y++) if (Math.abs(y - 90) > 4) for (const x of [40, 41, 42]) left = Math.max(left, Math.abs(dry.rgba[4 * (y * n + x)] - (600 + 2 * x))); ok(left < 3, `the columns the Moon spilled into are filled from beside them (${left.toFixed(1)})`);
  const plain = image(n, (x) => 600 + 2 * x); eq(S.lessBloom(plain, 41.5 / n), plain, "and a frame without any is left as it is");
  const disc = S.makeImage(n, n, Float32Array.from({ length: 4 * n * n }, (_, i) => { const p = i >> 2, r = Math.hypot(p % n - 63.5, Math.trunc(p / n) - 63.5); return i % 4 === 3 ? (r < 62 ? 1 : 0) : r < 62 ? 500 + 1500 * (r / 62) ** 4 : 0; })); eq(S.lessBloom(disc, 122 / n), disc, "nor is one whose sky brightens to its rim, with the Moon there");
  const where = S.frameAt(L, [0, 0, 1]); near(where.u, 0.5, 0.02, "overhead is the frame's middle"); near(where.v, 0.5, 0.02, "both ways");
  const south = S.frameAt(L, [0, -Math.cos(40 * D), Math.sin(40 * D)]); ok(south.v > 0.6 && Math.abs(south.u - 0.5) < 0.02, `south at 40° is below it (${south.v.toFixed(2)})`);
  const lk64 = S.looks(L, 64, 64, [0, 0, 1]); ok(lk64.half[32 * 64 + 32] < 6 && lk64.half[32 * 64 + 60] > 150, "a pixel's angle from the Moon, as 256 sin(θ/2)"); near(lk64.low[32 * 64 + 32], 1, 1e-6, "and how much brighter its sky may be than overhead"); near(lk64.low[32 * 64 + 60], 1.5, 0.06, "low down up to one and a half times");
  // the Moon's column where the lookup does not reach: carried on in a straight line
  const col = (el) => S.moonColumn(L, [Math.sin(150 * D) * Math.cos(el * D), Math.cos(150 * D) * Math.cos(el * D), Math.sin(el * D)]), direct = S.frameAt(L, [Math.sin(150 * D) * Math.cos(20 * D), Math.cos(150 * D) * Math.cos(20 * D), Math.sin(20 * D)]);
  near(col(20), direct.u, 1e-9, "the column the Moon stands in"); const low = L.minElevationDeg, inn = col(low + 1), out = col(low - 2); ok(inn != null && out != null && Math.abs((out - inn) - (inn - col(low + 4))) < 0.02 && out > inn, `and under the skymap's rim (${col(low + 4).toFixed(3)}, ${inn.toFixed(3)}, ${out.toFixed(3)})`); eq(col(-3), null, "none once it has set");
  // colors: one share for the three channels of what lasted (a town's white light under a storm: GILL, 2024-05-11, drew as magenta)
  const rgbOf = (v) => { const M = make(() => 30, false), rgb = new Uint8Array(3 * W * H); for (let m = 0; m < 60; m++) for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) for (let q = 0; q < 3; q++) rgb[3 * ((Math.trunc(m / 10) * 64 + r) * W + (m % 10) * 64 + c) + q] = Math.max(0, Math.min(255, Math.round(v(m, r, c)[q] + 1.5 * (rnd() - 0.5)))); return Object.assign(M, { rgb }); };
  // aurora that stands still for the whole hour is in the dark level, and went with the lamps until 2026-12-26: what of it a lamp cannot be is put back (`stillLight`, `withStill`)
  {
    const tc = S.cameraSpec("trexRGB"), looksC = S.looks(L, 64, 64, null), mostC = S.skyMost("color", looksC, {}), light = (r, c) => r >= 13 && r < 19, bulb = (r, c) => r >= 40 && r < 44 && c >= 12 && c < 16;
    const levelC = (v) => S.darkAt(S.montageDark(rgbOf(v), tc, L, true), 30), back = (dk, o = {}, share = 1) => S.stillLight(dk, S.capDark(dk, mostC, { unit: "color", at: looksC }), S.colorHeld(dk, "color", mostC, looksC, o), share), px = (s, r, c) => (s ? [0, 1, 2].map(q => s.light[3 * (64 * r + c) + q]) : [0, 0, 0]), say = (v) => v.map(x => x.toFixed(0)).join("/"), add3 = (a, b) => a.map((v, q) => v + b[q]);
    const still = back(levelC((m, r, c) => (bulb(r, c) ? [140, 90, 30] : light(r, c) ? [20, 60, 26] : [1, 1, 1]))), arcC = px(still, 16, 32), bulbC = px(still, 42, 14);
    ok(arcC[1] > 45 && arcC[1] <= 61 && arcC[1] > 1.5 * arcC[0], `of a green arc that keeps its place all hour all is put back but what a dark sky holds (${say(arcC)} of 20/60/26; PINA, 2025-10-02 06:12 UT)`); ok(Math.max(...bulbC) < 8, `and nothing of a town's amber lamp beside it (${say(bulbC)} of 140/90/30)`);
    ok(still.part > 0.05 && still.part < 0.35 && still.fills < 0.35, `how much of the sky it is (${still.part.toFixed(2)}, ${still.fills.toFixed(2)})`); const half = px(back(levelC((m, r, c) => (light(r, c) ? [20, 60, 26] : [1, 1, 1])), {}, 0.5), 16, 32); near(half[1], arcC[1] / 2, 0.15 * arcC[1], "half as sure, half of it"); eq(back(levelC(() => [20, 60, 26]), {}, 0), null, "not at all: none");
    const even = back(levelC(() => [7, 20, 9])); ok(px(even, 24, 32)[1] > 11 && even.fills > 0.6, `a still, faint green over the whole sky is put back too, and known to fill it (${say(px(even, 24, 32))} of 7/20/9, ${even.fills.toFixed(2)})`);
    ok(S.wideShare(even, () => 0.5) < 0.3 && S.wideShare(even, () => 1) === 1 && S.wideShare(still, () => ok(false, "stars asked for beside an arc")) === 1, "which counts little without a verdict, unless there are stars; an arc counts whole, and no stars are looked for");
    const none = (v, o, what) => { const s = back(levelC(v), o); let far = 0; if (s) for (const x of s.light) far = Math.max(far, x); ok(far < 0.5, `${what} (${far.toFixed(2)})`); };
    none(() => [40, 48, 66], {}, "blue frost or moonlit cloud that stands still is no aurora"); none(() => [36, 24, 19], {}, "nor is a town's amber sky (GILL, 2025-12-19)"); none(() => [44, 46, 45], {}, "nor a gray one");
    const orange = () => [28, 20, 12], black = px(back(levelC(orange), { black: 1 }), 24, 32); ok(black[0] > 20 && black[1] > 12, `at a camera whose clear sky is black, any color that fills it is light (${say(black)} of 28/20/12; PINA, 2026-01-21 05:57 UT)`);
    const low = (r, c) => 90 * Math.exp(-(((r - 58) / 5) ** 2 + ((c - 32) / 7) ** 2)); none((m, r, c) => [low(r, c), 0.65 * low(r, c), 0.3 * low(r, c)], { black: 1 }, "but a lamp's glow on the horizon is not");
    ok(S.blackSky("trexRGB", "pina") && !S.blackSky("trexRGB", "gill") && !S.blackSky("smile", "luck") && !S.blackSky("themis", "pina"), "which cameras those are, and none of SMILE's (its red has a floor of its own: LUCK, 2026-01-20 08:43 UT)");
    let asked = 0; const redSky = (m, r, c) => (light(r, c) ? [60, 14, 20] : [1, 1, 1]), deep = px(back(levelC(redSky), { deep: () => { asked++; return 1; } }), 16, 32); ok(deep[0] > 45 && asked === 1, `deep red stays where it is known for aurora's, which is asked once (${say(deep)} of 60/14/20; ${asked})`); none(redSky, { deep: 0 }, "and not where it is not");
    { // the minute has to hold the light too: where its own tile has clearly less of that color than the level, what it has must be of aurora's color itself
      const hour = levelC((m, r, c) => add3([20, 26, 27], light(r, c) ? [20, 80, 34] : [0, 0, 0])), tileOf = (v) => S.makeImage(64, 64, Float32Array.from({ length: 4 * 4096 }, (_, i) => (i % 4 === 3 ? 1 : v(Math.trunc(i / 256), (i >> 2) % 64)[i % 4]))), by = (tile, dk = hour, o = {}) => S.colorHeld(dk, "color", mostC, looksC, { ...o, tile }).by[64 * 16 + 32];
      const all = by(null), there = by(tileOf((r, c) => add3([20, 26, 27], light(r, c) ? [20, 80, 34] : [0, 0, 0]))), gone = by(tileOf(() => [20, 26, 27])), grayed = by(tileOf(() => [28, 28, 28])), black = by(tileOf(() => [1, 1, 1])), half = by(tileOf((r, c) => add3([20, 26, 27], light(r, c) ? [10, 40, 17] : [0, 0, 0]))), over = by(tileOf((r, c) => add3([20, 26, 27], light(r, c) ? [110, 90, 60] : [0, 0, 0])));
      ok(all > 0.9 && Math.abs(there - all) < 1e-6 && gone < 0.05 && grayed < 0.05 && black < 0.05, `an arc in the level counts where the minute holds it (${there.toFixed(2)}), and not where it holds the dim sky alone, blue-green, gray or black (${[gone, grayed, black].map((x) => x.toFixed(2)).join(", ")}; FSMI, 2021-11-04 06:57 UT)`);
      ok(half > 0.9 && Math.abs(over - all) < 1e-6, `at half its light it counts by its own color (${half.toFixed(2)}), and light of another color over it changes nothing (${over.toFixed(2)})`);
      const redHour = levelC((m, r, c) => (light(r, c) ? [86, 26, 30] : [26, 26, 28])), r1 = by(tileOf((r, c) => (light(r, c) ? [86, 26, 30] : [26, 26, 28])), redHour, { deep: 1 }), r0 = by(tileOf(() => [26, 26, 28]), redHour, { deep: 1 }); ok(r1 > 0.5 && r0 < 0.05, `deep red the same (${r1.toFixed(2)}, ${r0.toFixed(2)})`);
      const mostS = S.skyMost("smile", looksC, {}), byS = (lit, minute) => S.colorHeld(levelC((m, r, c) => (light(r, c) ? lit : [8, 1, 0])), "smile", mostS, looksC, { tile: tileOf(() => minute) }).by[64 * 16 + 32], dim = byS([22, 24, 10], [12, 7, 1]), off = byS([38, 60, 28], [30, 20, 12]);
      ok(dim > 0.8 && off < 0.05, `SMILE's own red does not make dim green light red (${dim.toFixed(2)}; RABB, 2026-10-12 06:18 UT: 12/7/1), and an arc that has left its gray-red sky does not count (${off.toFixed(2)})`);
      const redS = levelC((m, r, c) => (light(r, c) ? [22, 7, 5] : [8, 1, 0])), same = (tile) => S.colorHeld(redS, "smile", mostS, looksC, { deep: 1, tile }).by[64 * 16 + 32], r2 = same(null), r3 = same(tileOf((r, c) => (light(r, c) ? [22, 7, 5] : [8, 1, 0]))), r4 = same(tileOf(() => [14, 7, 5]));
      ok(r2 > 0.3 && Math.abs(r3 - r2) < 1e-3 && r4 < 0.05, `SMILE's steady deep red is as sure in a minute as bright as the level (${r3.toFixed(2)} for ${r2.toFixed(2)}), and gone where it has left (${r4.toFixed(2)})`);
      eq(by(S.makeImage(32, 32, new Float32Array(4 * 1024))), all, "a picture of another size is not asked"); }
    // under the Moon the light has to be green twice: over what moonlight adds by the model, and over the most a moonlit sky holds; and a sky near white has no color to read
    const moonM = [0, -0.71, 0.7], looksM = S.looks(L, 64, 64, moonM), sky = { shine: 0.6, moon: moonM }, added = S.skyModel("color", looksM, sky), mostM = S.skyMost("color", looksM, sky), P = 64 * 16 + 32, flat = (v) => { const rgba = new Float32Array(4 * 4096); for (let i = 0; i < 4096; i++) { for (let q = 0; q < 3; q++) rgba[4 * i + q] = v(i, q); rgba[4 * i + 3] = 1; } return S.makeImage(64, 64, rgba); };
    const heldM = (v) => S.colorHeld(Object.assign(flat(v), { elevation: levelC(() => [1, 1, 1]).elevation }), "color", mostM, looksM, { added }), sure = (h) => (h ? h.by[P] : 0), base = (i, q) => added[3 * i + q];
    ok(sure(heldM((i, q) => Math.min(120, base(i, q)) + [6, 90, 20][q])) > 0.9, "green light over a moonlit sky counts"); eq(sure(heldM((i, q) => mostM[3 * i + q] + [30, 24, 2][q])), 0, "what is over the most a moonlit sky holds and is not green does not, though all that is over the model is green or not");
    ok(sure(heldM((i, q) => mostM[3 * i + q] + [2, 30, 6][q])) > 0.3 && sure(heldM((i, q) => Math.max(205, mostM[3 * i + q] + [2, 30, 6][q]))) < 0.05, "and in a sky near white none does");
    // gray: an arc has dark sky on both sides, a lamp is a spot, and a town's glow stands on the horizon
    const glowG = (r, c) => 110 * Math.exp(-(((r - 60) / 9) ** 2 + ((c - 34) / 11) ** 2)), dkG = S.darkAt(S.montageDark(make((m, r, c) => (bulb(r, c) ? 220 : r >= 20 && r < 27 ? 120 : 20 + glowG(r, c)), false), cam, L, false), 30), mostG = new Float32Array(4096).fill(40), gray = S.stillLight(dkG, S.capDark(dkG, mostG), S.arcHeld(dkG, mostG, L)), g = (r, c) => (gray ? gray.light[64 * r + c] : 0);
    // (a town's glow at one side of the sky is as long, as smooth and as steady as an arc: turned to every side it stays out. A wide one stays out too, but for the one due magnetic north or south: it lies along magnetic east and west to both sides, and up to 0.4 of it is drawn. An arc 15° off magnetic east and west stays)
    { const cap = (v) => { const dk = S.darkAt(S.montageDark(make((m, r, c) => 20 + v(r, c), false), cam, L, false), 30), l = S.stillLight(dk, S.capDark(dk, mostG), S.arcHeld(dk, mostG, L)); let most = 0; if (l) for (const x of l.light) most = Math.max(most, x); return { l, most }; };
      const side = (from, thick, wide) => { let worst = 0; for (let a = 0; a < 360; a += 15) { const u = Math.cos(a * Math.PI / 180), w = Math.sin(a * Math.PI / 180); worst = Math.max(worst, cap((r, c) => { const x = c - 31.5, y = r - 31.5; return 110 * Math.exp(-(((x * u + y * w - from) / thick) ** 2 + ((y * u - x * w) / wide) ** 2)); }).most); } return worst; }, glow = side(21, 4, 11), broad = side(22, 5, 18);
      ok(glow < 3 && broad < 50, `a glow like an arc at one side of the sky is not (${glow.toFixed(1)}, and a wide one ${broad.toFixed(1)}, of 110; GBAY, 2011-02-03 06:28 UT, ATHA, 2012-12-13 07:10 UT)`);
      const north = S.magneticNorth(L), lean = (deg) => { const t = north + deg * Math.PI / 180; return cap((r, c) => { const x = c - 31.5, y = 31.5 - r; return 110 * Math.exp(-(((y * Math.cos(t) + x * Math.sin(t) - 9) / 4) ** 2)); }).most; };
      ok(lean(0) > 80 && lean(15) > 60 && lean(-15) > 60 && lean(90) < 10, `an arc along magnetic east and west is, and 15° off it, and not one across it (${[0, 15, -15, 90].map((x) => lean(x).toFixed(0)).join(", ")} of 110)`); }
    { const side = S.arcHeld(dkG, mostG), both = S.arcHeld(dkG, mostG, L), P = 64 * 23 + 32; ok(side.by[P] > 0.9 && both.by[P] > 0.7 && side.by.every((v, i) => v >= both.by[i] - 1e-6), `without a lookup (REGO, whose filter lets only the red line through) the sides are not asked for (${side.by[P].toFixed(2)}, ${both.by[P].toFixed(2)})`); }
    ok(g(23, 32) > 80, `a gray arc that keeps its place is put back (${g(23, 32).toFixed(0)} of 120)`); ok(g(42, 14) < 20, `a lamp is not (${g(42, 14).toFixed(0)} of 220)`); ok(g(54, 34) < 1, `nor the glow of a town (${g(54, 34).toFixed(1)}; KIAN, 2024-12-31)`); eq(S.arcHeld({ width: 4, height: 4, rgba: new Float32Array(64), elevation: new Uint8Array(16) }, new Float32Array(16)), null, "a picture without a sky has none");
    // put over the picture: nowhere darker, never past the full brightness, and in its own color
    const curves = [0, 1, 2].map(q => new Float32Array(12).fill(5 * q)), lay = (over, more, free = null) => { const im = flat((i, q) => 5 * q + over[q]), s = { width: 64, height: 64, chs: 3, light: Float32Array.from({ length: 3 * 4096 }, (_, i) => more[i % 3]) }; if (free != null) im.free = new Float32Array(4096).fill(free); const y = S.withStill(im, s, L, null, curves, 60); return { v: [0, 1, 2].map(q => y.rgba[4 * P + q] - 5 * q), free: y.free && y.free[P] }; };
    let dimmer = 0, past = 0, hue = 0; for (const o of [0, 5, 30, 59, 60, 200]) for (const m of [0, 2, 20, 80, 400]) { const v = lay([0.3 * o, o, 0.4 * o], [0.3 * m, m, 0.4 * m]).v; dimmer = Math.max(dimmer, o - v[1]); past = Math.max(past, v[1] - Math.max(60, o)); if (v[1] > 1) hue = Math.max(hue, Math.abs(v[0] / v[1] - 0.3)); } ok(dimmer < 1e-3 && past < 1e-3 && hue < 1e-3, `over light of any brightness: nowhere darker (${dimmer.toFixed(3)}), never past full brightness (${past.toFixed(3)}), and of one hue (${hue.toFixed(3)})`);
    { // `grayed` lifts what lies under the curves to them. `under` is the picture before it: how far a minute without the light lies under them comes off what is put back
      const fill = (v, light, below) => { const s = { width: 64, height: 64, chs: 3, light: new Float32Array(3 * 4096).fill(light) }; if (below != null) s.under = flat((i, q) => 5 * q + below); return S.withStill(flat((i, q) => 5 * q + v), s, L, null, curves, 600).rgba[4 * P + 1] - 5; };
      ok(fill(0, 60, null) > 55 && fill(0, 60, -60) < 0.01 && Math.abs(fill(0, 60, -20) - 40) < 1 && fill(0, 60, 0) > 55, `a minute that does not hold the light itself gets none of it, and one that holds part of it that part (${[null, -60, -20, 0].map((u) => fill(0, 60, u).toFixed(0)).join(", ")} of 60; RABB, 2025-11-20 04 UT)`);
      eq(fill(30, 60, -60), fill(30, 60, null), "and over the curves it has no say"); }
    near(lay([0, 0, 0], [1, 6, 2]).v[1], 6, 0.1, "faint light is put back as it is"); const mix = lay([10, 10, 10], [2, 30, 6], 0); ok(mix.free > 0.5 && mix.free < 0.85, `it is of aurora's color, and the light under it stays what it was (${mix.free.toFixed(2)})`); ok(lay([0, 0, 0], [0, 0, 0], 0).free === 0, "and without any, nothing changes");
  }
  // what comes and stays in a color tile: aurora by its green or red, moonlit frost and cloud not (FSMI, 2024-02-10 06:19 UT)
  { const came = (v) => { const D = S.montageDark(rgbOf((m, r, c) => (r >= 38 && r < 48 && c >= 38 && c < 50 && m >= 26 ? v : [30, 40, 60])), S.cameraSpec("trexRGB"), L, true); return [0, 1].map(k => at(D.windows[k], 43, 44, 3) - 1); }, green = came([60, 130, 70]), red = came([130, 60, 80]), frost = came([90, 110, 150]), cloud = came([120, 125, 130]);
    ok(green[1] > 0.9 && red[1] > 0.9, `green or red light that came and stayed is light (${green[1].toFixed(2)}, ${red[1].toFixed(2)})`); ok(frost[1] < 0.1 && cloud[1] < 0.1, `blue and gray are the Moon's, on frost or cloud (${frost[1].toFixed(2)}, ${cloud[1].toFixed(2)})`); }
  const town = (r, c) => r >= 40 && r < 52 && c >= 24 && c < 40, wave = (m, r, c) => 1 + 0.5 * Math.sin(m / 3 + c / 9 + r / 7), storm3 = rgbOf((m, r, c) => (town(r, c) ? [90, 90, 115] : [40, 26, 60].map(x => x * wave(m, r, c)))), rc = S.cameraSpec("trexRGB");
  const at3 = S.looks(L, 64, 64, null), most3 = S.skyMost("color", at3, {}), d3 = S.darkAt(S.montageDark(storm3, rc, L, true), 20), c3 = S.capDark(d3, most3, { unit: "color", at: at3 }), t3 = S.montageImage(storm3, 20, rc, L, true), l3 = S.lessDark(t3, c3), px3 = (r, c) => [0, 1, 2].map(q => at(l3.rgba, r, c, q));
  const [tr, tg, tb] = px3(46, 32); ok(tg > 0.55 * tr && tg > 0.35 * tb, `what is left of a town's white light in a storm is no magenta (${[tr, tg, tb].map(x => x.toFixed(0)).join("/")})`);
  const sr = px3(24, 20), raw3 = [0, 1, 2].map(q => at(t3.rgba, 24, 20, q)); ok(Math.abs(sr[0] / sr[1] - raw3[0] / raw3[1]) < 0.35 * raw3[0] / raw3[1], `and the storm keeps its color (red to green ${(sr[0] / sr[1]).toFixed(2)}, ${(raw3[0] / raw3[1]).toFixed(2)} in the picture)`);
  // a channel with no room to show light in takes the smallest of those that have it
  const over = (l, d) => S.withRoom(S.makeImage(n, n, Float32Array.from({ length: 4 * n * n }, (_, i) => [...l, 1][i % 4])), { rgba: Float32Array.from({ length: 4 * n * n }, (_, i) => [...d, 1][i % 4]) }).rgba.slice(0, 3).join();
  eq(over([40, 38, 2], [80, 160, 252]), "40,38,38", "thin cloud before a full Moon, the sky's blue at white: gray, not yellow"); eq(over([4, 60, 2], [80, 160, 252]), "4,60,4", "a green arc there stays green"); eq(over([50, 6, 1], [100, 250, 252]), "50,50,50", "green and blue at white: gray, not red"); eq(over([4, 60, 2], [10, 30, 80]), "4,60,2", "with room, nothing is touched");
  // what the picture itself has at white has no room either (RABB, 2024-03-24 06:10 UT: the end of the arc, white in the picture, was orange)
  { const lit = (d, p) => { const q = (v) => Float32Array.from({ length: 4 * n * n }, (_, i) => [...v, 1][i % 4]); return S.withRoom(S.makeImage(n, n, q(p.map((x, k) => x - d[k]))), { rgba: q(d) }, S.makeImage(n, n, q(p))).rgba.slice(0, 3).join(); };
    eq([lit([110, 190, 200], [200, 255, 255]), lit([110, 190, 200], [130, 255, 230]), lit([60, 90, 120], [255, 150, 160]), lit([110, 150, 150], [200, 230, 180])].join(" "), "90,90,90 20,65,30 195,60,40 90,80,30", "white in the picture is white, a green or red arc at white keeps its color, and so does what is under white");
    const [r, g, b] = lit([80, 142, 205], [202, 254, 241]).split(",").map(Number); ok(b > 0.65 * r && g > 0.9 * r, `that arc's end is pale, not orange (${[r, g, b].map(Math.round).join("/")})`); }
  // lamps' color on cloud
  const flat3 = [0, 1, 2].map(() => new Float32Array(12)), fill3 = (v) => S.makeImage(n, n, Float32Array.from({ length: 4 * n * n }, (_, i) => [...v, 1][i % 4])), sod = fill3([90, 55, 25]), arcs = fill3([10, 90, 25]);
  const share3 = (im) => S.lampShare(im, L, null, flat3);
  near(share3(sod).share, 1, 1e-6, "light the color of sodium lamps is known as such (SACH, 2026-02-17)"); eq(share3(arcs).share, 0, "green aurora is not"); eq(share3(fill3([90, 12, 20])).share, 0, "nor is red"); eq(share3(image(n, () => 1)).share, 0, "nor a dark sky");
  // town light in clear air is paler (IOWA, 2026-09-12: 110, 97, 60 all over its sky), and some aurora has that color too: it is known by filling the sky
  { const pale = fill3([110, 97, 60]), half = S.makeImage(n, n, Float32Array.from(pale.rgba)), mixed = S.makeImage(n, n, Float32Array.from(pale.rgba));
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = 4 * (y * n + x); if (y < n / 2) half.rgba.fill(0, i, i + 3); if (y < n * 0.4) { mixed.rgba[i] = 20; mixed.rgba[i + 2] = 25; } }
    const all = share3(pale), h = share3(half), m = share3(mixed);
    eq(`${all.share} ${all.pale} ${all.fills}`, "0 1 1", "a pale yellow glow over the whole sky is town light"); ok(h.pale > 0.99 && !h.fills, "over half the sky it is not said to be"); ok(m.pale < 0.8 && m.fills < 0.5, `nor surely where a green arc makes up a good part of the light (${m.pale.toFixed(2)}, ${m.fills.toFixed(2)})`);
    const most = S.makeImage(n, n, Float32Array.from(pale.rgba)); for (let y = 0; y < n * 0.12; y++) for (let x = 0; x < n; x++) most.rgba.fill(0, 4 * (y * n + x), 4 * (y * n + x) + 3); const e = share3(most).fills; ok(e >= 0 && e <= 1, "by degrees between");
    eq(share3(arcs).fills, 0, "green aurora that fills the sky is not"); eq(share3(fill3([90, 90, 90])).fills, 0, "nor gray light");
    // how surely it is a town's light on cloud, by its share: not all at once at a half (RANK's SMILE went dark for a minute, 2026-02-17 04:41 UT)
    const part = (f) => { const im = S.makeImage(n, n, Float32Array.from(arcs.rgba)); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((x * 7 + y * 13) % 100 < 100 * f) { const i = 4 * (y * n + x); im.rgba[i] = 90; im.rgba[i + 1] = 55; im.rgba[i + 2] = 25; } return share3(im); };
    const some = part(0.4), half2 = part(0.62), many = part(0.85); ok(some.town === 0 && half2.town > 0.1 && half2.town < 0.9 && many.town > 0.95, `(${[some, half2, many].map(x => `${x.share.toFixed(2)}: ${x.town.toFixed(2)}`).join(", ")})`); }
  // light of the Moon's own color, gray cloud or blue sky, is drawn dim; aurora is not
  { const moon3 = (v, share = 1, how) => { const r = S.lessMoonlit(fill3(v), L, [0, 0, 1], flat3, share, how); return [[...r.image.rgba.slice(4 * (64 * n + 64), 4 * (64 * n + 64) + 3)].map(x => +x.toFixed(1)).join(), +r.part.toFixed(2)].join(" "); };
    eq(moon3([50, 50, 50]), "20,20,20 1", "gray light under a bright Moon: at 0.4"); eq(moon3([20, 35, 50]), "8,8,8 1", "blue, as the clear sky is: too, and in gray"); eq(moon3([50, 50, 50], 0.5), "35,35,35 0.5", "halfway with half the Moon's light"); eq(moon3([50, 50, 50], 0), "50,50,50 0", "with none, as it is");
    eq(moon3([30, 90, 20]), "30,90,20 0", "green aurora is not touched"); eq(moon3([90, 20, 40]), "90,20,40 0", "nor red"); eq(moon3([70, 40, 90]), "70,40,90 0", "nor purple");
    // broken cloud over a clear moonlit sky: red stands out most, or red and green alike, and it is gray all the same (LUCK, 2024-03-24 06:59 UT; RABB, 2024-02-24 06:52 UT)
    eq(moon3([60, 40, 45]), "16,16,16 1", "pink with blue beside it is cloud"); eq(moon3([60, 60, 38]), "15.2,15.2,15.2 1", "and so is a pale yellow whose blue the moonlight hides in part"); eq(moon3([60, 60, 20]), "60,60,20 0", "but yellow with little blue is aurora"); eq(moon3([90, 60, 10]), "90,60,10 0", "red without blue is aurora"); eq(moon3([50, 50, 50], 1, { dim: 0 }), "50,50,50 1", "where the camera is drawn dim already, not once more");
    // the blue that aurora loses to moonlight goes with its green (it was drawn olive and yellow)
    eq(moon3([30, 90, 32], 0, { blue: 1 }), "30,90,32 0", "blue is given back no further than the weaker of its red"); eq(moon3([60, 90, 62], 0, { blue: 1 }), "60,90,62 0", "nor past seven tenths of its green"); eq(moon3([60, 90, 20], 0, { blue: 1 }).split(",")[2], "60 0", "up to its red"); eq(moon3([60, 90, 20], 0, { blue: 0.5 }).split(",")[2], "40 0", "by degrees"); eq(moon3([90, 60, 20], 0, { blue: 1 }), "90,60,20 0", "red aurora is left"); }
  // a bright moonlit sky is aurora by its green, if it moved or came within the hour; cloud adds as much red
  { const moon = [Math.sin(50 * D), 0, Math.cos(50 * D)], lk = S.looks(L, 64, 64, moon), most = S.skyMost("color", lk, { shine: 0.35 }), clear = (add) => S.makeImage(64, 64, Float32Array.from({ length: 4 * 4096 }, (_, i) => { const p = i >> 2, q = i % 4; return q === 3 ? 1 : (Math.min(239, most[3 * p + q]) - 14 * lk.low[p]) / 1.6 + 7 + add[q]; }));
    const el = d.elevation, told = (add, moved, was) => +S.moonlitAurora(clear(add), el, most, lk, moved, was ? { rgba: clear(was).rgba } : null).toFixed(2);
    eq(told([20, 60, 15], 0.5), 1, "green light over a sky that moved"); eq(told([60, 60, 60], 0.5), 0, "gray light is cloud"); eq(told([70, 60, 40], 0.5), 0, "and so is pink"); eq(told([20, 60, 15], 0.02), 0, "green over a sky that never moved may be anything");
    eq(told([20, 60, 15], 0.02, [0, 0, 0]), 1, "but not what came within the hour (GILL, 2026-04-02 06:16 UT)"); eq(told([60, 62, 60], 0.02, [0, 0, 0]), 0, "cloud that came in is gray"); eq(told([60, 90, 300], 0.02, [0, 0, 0]), 0, "nothing is told where blue is at white (YKNF, 2025-12-04 06:52 UT)"); eq(told([20, 60, 15], 0.02, [20, 60, 15]), 0, "and what was there all along did not come");
    near(S.movedMean({ width: 64, height: 64, elevation: el, rgba: Float32Array.from({ length: 4 * 4096 }, (_, i) => (i % 4 === 3 ? 1.3 : 9)) }), 0.3, 1e-5, "how much a sky moved is the mean over it"); eq(S.movedMean({ width: 4, height: 4, elevation: new Uint8Array(16), rgba: new Float32Array(64) }), 0, "none where nothing is seen"); }
  // no more than `take` goes with the curve: an even aurora of ten minutes under a full Moon
  { const glow = fill3([0, 40, 0]), dk = { width: n, height: n, rgba: Float32Array.from({ length: 4 * n * n }, (_, i) => [60, 100, 160, 1][i % 4]) }, floor = (take) => Math.max(...S.skyLevels(glow, L, null, 1, null, { dark: dk, slack: 0.35, take }).floor);
    near(floor(Infinity), 35, 1, "by the slack alone, a third of the moonlight's level"); near(floor(12), 12, 1e-3, "and at most what is given"); }
  const g3 = (im, o) => [...S.grayed(im, L, null, flat3, o).rgba.slice(4 * (64 * n + 64), 4 * (64 * n + 64) + 3)].map(Math.round).join();
  eq(g3(sod), "25,25,25", "under cloud it is drawn in gray"); eq(g3(fill3([110, 97, 60])), "110,97,60", "a paler yellow is left"); eq(g3(fill3([110, 97, 60]), { pale: true }), "60,60,60", "unless the camera's glow is town light"); eq(g3(arcs, { pale: true }), "10,90,25", "and green aurora is not touched then either"); eq(g3(arcs), "10,90,25", "and aurora is not"); eq(g3(arcs, { every: 1 }), "10,10,10", "unless the picture is saturated"); eq(g3(arcs, { every: 0.5 }), "10,50,18", "by degrees"); eq(g3(sod, { share: 0.5 }), "58,40,25", "half cloudy, halfway");
  // a color camera's light is aurora's as far as it has aurora's color: green, and with no Moon violet and deep red
  { const g = (im, dark = 0) => { const x = S.auroraHue(im, L, null, flat3, { dark }); return `${x.hued.toFixed(2)} ${x.lit.toFixed(2)}${x.gray ? " gray" : ""}`; }, keep = (x) => +S.rise(...S.HUE_KEEP, x).toFixed(2);
    eq(g(fill3([30, 90, 32])), "1.00 1.00", "green aurora over the whole sky"); eq(g(fill3([60, 60, 60])), "0.00 1.00 gray", "gray cloud, in a picture that has no color at all"); eq(g(fill3([90, 60, 20]), 1), "0.00 1.00", "gold and orange, what is left of cloud over its dark level, are not aurora's"); eq(g(fill3([20, 35, 50]), 1), "0.00 1.00", "nor is the blue of the clear sky");
    eq([[92, 86, 83], [120, 112, 100], [70, 78, 88], [96, 60, 52]].map(v => g(fill3(v), 1)).join(), "0.00 1.00,0.00 1.00,0.00 1.00,0.00 1.00", "with no Moon white, pale yellow, pale blue and salmon cloud are none either (GILL, 2023-03-24, 2025-01-01 and 2025-12-20)");
    eq([[70, 40, 90], [90, 30, 35]].map(v => [0, 0.5, 1].map(d => g(fill3(v), d).slice(0, 4)).join(" ")).join(), "0.00 0.50 1.00,0.00 0.50 1.00", "a storm's violet and deep red are, as far as there is no Moon");
    eq(g(fill3([2, 5, 2])), "1.00 0.00 gray", "under a tenth of the lowest top it is not lit"); eq(g(fill3([0, 0, 0])), "0.00 0.00 gray", "a dark sky has none"); eq([0.14, 0.3, 0.6].map(keep).join(), "0,0,1", "from three tenths of the light on it is kept, all from six");
    eq(g3(fill3([90, 60, 20]), { every: 0, share: 0, other: 1 }), "8,8,8", "a gold patch in a moonlit sky without green: gray and dim"); eq(g3(fill3([30, 90, 32]), { every: 0, share: 0, other: 1 }), "30,90,32", "green stays"); eq(g3(fill3([90, 60, 20]), { every: 0, share: 0, other: 0 }), "90,60,20", "and so does all of it with a reason to");
    // green over the dark level of a picture that is itself brown is not aurora's (WASH, 2026-12-25 03:29 UT)
    const brown = fill3([64, 53, 36]), sky3 = fill3([60, 110, 120]), left3 = fill3([10, 16, 9]); eq([brown, sky3].map(q => S.auroraHue(left3, L, null, flat3, { picture: q }).hued).join(), "0,1", "in a brown picture nothing is green, in a moonlit one it is");
    eq(g3(left3, { every: 0, share: 0, other: 1, picture: brown }), "4,4,4", "and it is drawn gray and dim"); eq(g3(left3, { every: 0, share: 0, other: 1, picture: sky3 }), "10,16,9", "or as it is");
    // deep red over the level of a sky that is itself amber is town light that changed (TOOL, 2025-12-20 05:48 UT)
    const amber = fill3([130, 75, 30]), red3 = fill3([40, 14, 6]); eq([amber, fill3([90, 30, 30]), fill3([90, 15, 4])].map(q => S.auroraHue(red3, L, null, flat3, { picture: q, dark: 1 }).hued).join(), "0,1,1", "in an amber sky deep red is not aurora's, in a red one it is");
    const some = (share) => { const c = fill3([40, 14, 6]); for (let y = 0; y < Math.round(share * n); y++) for (let x = 0; x < n; x++) for (let q = 0; q < 3; q++) c.rgba[4 * ((44 + y) * n + x) + q] = [20, 60, 18][q]; const p = fill3([130, 75, 30]); for (let y = 0; y < Math.round(share * n); y++) for (let x = 0; x < n; x++) for (let q = 0; q < 3; q++) p.rgba[4 * ((44 + y) * n + x) + q] = [90, 120, 40][q]; return S.auroraHue(c, L, null, flat3, { picture: p, dark: 1 }).hued; };
    ok(some(0) === 0 && some(0.1) > 0.99, `but with a green arc in the same sky it counts (${some(0).toFixed(2)}, ${some(0.1).toFixed(2)})`);
    // a storm's red and violet are wide, and a small patch of either alone is not aurora's (TOOL, 2026-03-05 05:48 UT)
    const patch = (rows, c) => { const im = fill3([0, 0, 0]); for (let y = 0; y < rows; y++) for (let x = 0; x < n; x++) for (let q = 0; q < 3; q++) im.rgba[4 * ((n / 2 + y) * n + x) + q] = c[q]; return S.auroraHue(im, L, null, flat3, { dark: 1 }).hued; };
    eq([[60, 10, 12], [70, 40, 90], [20, 70, 22]].map(c => [1, 12].map(r => patch(r, c).toFixed(1)).join(" ")).join(), "0.0 1.0,0.0 1.0,1.0 1.0", "a small patch counts only where it is green"); }
  // light that UCalgary's classifier has no verdict on stays under a cap, pressed and not cut off (js/leo-sky-gl.js does the same for each pixel)
  { const y = Array.from({ length: 101 }, (_, k) => S.underCap(k / 100)), top = Math.max(...y);
    ok(top <= S.UNJUDGED_TOP + 1e-12 && 255 * (top + 0.05 * (1 - top)) + 0.65 * 15 < 100, `however bright, under 100 of 255, the veil and the night map under it added (${(255 * (top + 0.05 * (1 - top)) + 0.65 * 15).toFixed(0)})`);
    ok(y.every((v, k) => !k || v > y[k - 1]) && y[50] / y[100] < 0.8 && y[5] > 0.88 * 0.05, "brighter light is still brighter, and faint light stays as it is"); near(S.underCap(1, 0.5), 0.5, 1e-12, "whatever the cap");
    // REGO's brightness is capped before its palette, so that the red it is drawn in stays under the same share, and no other channel shows
    const red = Array.from({ length: 101 }, (_, k) => S.heat(S.underCap(k / 100, S.UNJUDGED_RED))); near(red[100].r, S.UNJUDGED_TOP, 1e-12, "REGO at full brightness, under the cap: three tenths of full red");
    ok(red.every((c, k) => c.g === 0 && c.b === 0 && (!k || c.r > red[k - 1].r)) && red[50].r / red[100].r < 0.9, "a dark red, and brighter light is still brighter"); }
  { const all = (v, o) => { const r = S.brightestDrawn(v, L, Object.assign({ floors: flat3, full: 60 }, o)); return `${r.wide.toFixed(2)} ${r.spot.toFixed(2)}`; }, wide = fill3([60, 60, 60]), free = Object.assign(fill3([20, 60, 20]), { free: new Float32Array(n * n).fill(1) }), small = fill3([0, 0, 0]); for (let y = 60; y < 66; y++) for (let x = 60; x < 66; x++) small.rgba[4 * (y * n + x)] = 60;
    eq([all(wide, {}), all(wide, { cap: 0.3 }), all(wide, { gain: 0.4, cap: 0.3 }), all(free, { cap: 0.3 }), all(free, { cap: 0.3, unjudged: true }), all(small, {})].join(), "1.00 1.00,0.30 0.30,0.21 0.21,1.00 1.00,0.00 0.00,0.00 1.00", "how bright a camera's light is drawn: with a verdict, under the cap, dim under it, aurora's color free of it, only the rest of it, and a small patch");
    eq([all(wide, { heat: true, color: false }), all(fill3([15, 0, 0]), { heat: true, color: false }), all(wide, { heat: true, color: false, cap: S.UNJUDGED_RED }), all(fill3([15, 0, 0]), { heat: true, color: false, cap: S.UNJUDGED_RED })].join(), `1.00 1.00,${(0.375).toFixed(2)} ${(0.375).toFixed(2)},0.30 0.30,${(0.1875).toFixed(2)} ${(0.1875).toFixed(2)}`, "a REGO camera's by the red it is drawn in: half as bright again, and three tenths at most under the cap");
    const one = fill3([0, 0, 0]); one.rgba[4 * (70 * n + 70)] = 30; const b = S.brightestDrawn(one, L, { floors: flat3, full: 60 }); eq([b.wide, b.spot, b.most].join(), "0,0,0.5", "and the brightest pixel by itself");
      { const px = new Float32Array(4 * 256 * 256); for (let i = 3; i < px.length; i += 4) px[i] = 1; const big = lk(fields(60, -110, 256), "test", "t.sav"), im = S.makeImage(256, 256, px), see = S.drawnAt(im, big, { floors: flat3, full: 60 }); let i = 121 * 256 + 101; while (!(i % 2 && see(i) === 0)) i++; px[4 * i] = 30; eq(S.brightestDrawn(im, big, { floors: flat3, full: 60 }).most.toFixed(3), "0.500", "in a frame also between the pixels that are sampled"); } }
  // where a color camera's light has aurora's color, for each pixel: that light is free of the cap
  { const im = fill3([0, 0, 0]), row = (a, b, c) => { for (let y = a; y < b; y++) for (let x = 0; x < n; x++) for (let q = 0; q < 3; q++) im.rgba[4 * (y * n + x) + q] = c[q]; }; row(40, 48, [40, 120, 45]); row(43, 45, [122, 122, 118]); row(70, 90, [122, 122, 118]);
    const f = S.auroraSpots(im, L, null, flat3), at = (y) => +f[y * n + 64].toFixed(2); eq([at(41), at(44), at(80)].join(), "1,1,0", "a green arc is free, its white middle too, and a wide white patch is not");
    const one = (v, hue, picture) => +S.auroraSpots(fill3(v), L, null, flat3, { hue, ...(picture ? { picture: fill3(picture) } : {}) })[64 * n + 64].toFixed(2);
    eq([[70, 40, 90], [90, 30, 35]].map(v => [{}, { storm: 0.5 }, { storm: 1 }].map(h => one(v, h)).join(" ")).join(), "0 0.5 1,0 0.5 1", "violet and deep red as far as this sky's count"); eq([one([90, 60, 20], { storm: 1 }), one([60, 60, 60], { storm: 1 }), one([20, 35, 50], { storm: 1 })].join(), "0,0,0", "gold, gray and blue are not");
    eq([one([10, 16, 9], {}, [64, 53, 36]), one([10, 16, 9], {}, [60, 110, 120])].join(), "0,1", "green left over in a brown picture is not either"); }
  // the red line in the picture itself: deep red with blue in it, over some of the sky. Town light is amber, with little blue (PFRR, 2025-11-12 06:26 UT, was called town light)
  { const part = (share, v) => { const im = fill3([20, 20, 20]); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((7 * x + 13 * y) % 1000 < 1000 * share) for (let q = 0; q < 3; q++) im.rgba[4 * (y * n + x) + q] = v[q]; return +S.redLine(im, L).toFixed(2); };
    eq([part(1, [110, 38, 24]), part(0.05, [110, 38, 24]), part(0.005, [110, 38, 24])].join(), "1,1,0", "deep red with blue: over the sky, over a twentieth of it, over too little"); eq([part(1, [130, 62, 22]), part(1, [150, 64, 18]), part(1, [40, 14, 9]), part(1, [84, 50, 110])].join(), "0,0,0,0", "amber, orange without blue, too dark a red, and violet are not it");
    const amber = fill3([130, 75, 30]), h = (v, red) => S.auroraHue(fill3(v), L, null, flat3, { picture: amber, dark: 1, red }).hued; eq([[40, 14, 6], [60, 50, 15]].map(v => [0, 1].map(red => h(v, red)).join(" ")).join(), "0 1,0 1", "in a sky with it, red and yellow light are aurora's, though lamps have that color"); }
  // held for twelve minutes past the last three in a row that show it, before and after. One minute alone is not a storm: a test pattern has red too
  { const strip = (red) => { const m = { width: 640, height: 384, gray: new Uint8Array(640 * 384), rgb: new Uint8Array(3 * 640 * 384) }; for (let y = 0; y < 384; y++) for (let x = 0; x < 640; x++) { const v = red.includes(Math.floor(y / 64) * 10 + Math.floor(x / 64)) ? [110, 38, 24] : [30, 34, 40]; m.gray[y * 640 + x] = 40; v.forEach((c, q) => { m.rgb[3 * (y * 640 + x) + q] = c; }); } return m; };
    const cam = S.cameraSpec("trexRGB"), at = (red, ms) => { const m = strip(red); return ms.map(k => +S.redHeld(m, k, cam, L).toFixed(2)).join(); };
    eq(at([20, 21, 22], [5, 8, 9, 20, 22, 33, 34, 40]), "0,0,1,1,1,1,0,0", "the red line at 20 to 22: from 9 to 33"); eq(at([20], [15, 19, 20, 21, 25]), "0,0,1,0,0", "one minute with it: that one alone"); eq(at([20, 21], [22, 25]), "0,0", "two in a row do not hold it either"); eq(at([0, 1, 2, 57, 58, 59], [0, 13, 14, 45, 46, 59]), "1,1,0,0,1,1", "at the hour's ends"); }
  // the whole picture of a color camera without a verdict: its light alone says what goes past the cap, not its own color (PFRR, 2026-12-25 07:40 to 07:56 UT:
  // a moonlit sky, green enough, was drawn at 183 to 246 of 255)
  { const set = (im, a, b, c) => { for (let y = a; y < b; y++) for (let x = 0; x < n; x++) for (let q = 0; q < 3; q++) im.rgba[4 * (y * n + x) + q] = c[q]; return im; }, sky = [120, 200, 165], arc = [130, 250, 175];
    const lit = (light) => Object.assign(light, { free: S.auroraSpots(light, L, null, flat3) }), whole = (im, light, o = {}) => Object.assign(im, { free: S.wholeSpots(im, light, L, { floors: flat3, ...o }) }), drawn = (im, y) => 255 * S.drawnAt(im, L, { color: true, cap: S.UNJUDGED_TOP })(y * n + 40);
    ok(S.auroraSpots(fill3(sky), L, null, null)[64 * n + 40] > 0.99, "that sky's own color would pass for aurora's");
    const calm = whole(fill3(sky), lit(fill3([6, 14, 8]))), green = whole(set(fill3(sky), 60, 66, arc), lit(set(fill3([2, 4, 3]), 60, 66, [10, 50, 12]))), under = (v) => 255 * S.underCap(v / 255);
    ok(Math.max(...calm.free) === 0 && drawn(calm, 64) < 77, `greenish moonlit sky with little light in it: under the cap (${drawn(calm, 64).toFixed(0)})`); eq(Math.round(255 * S.brightestDrawn(calm, L, { color: true, cap: S.UNJUDGED_TOP }).wide), Math.round(under(200)), "and measured at its strongest color, not by its red");
    near(drawn(green, 62), under(200) + 50, 0.5, "a green arc over it: its light in full, over the sky under the cap"); ok(drawn(green, 90) < 77, `and the sky beside it under the cap (${drawn(green, 90).toFixed(0)})`);
    const night = whole(set(fill3([8, 10, 12]), 60, 66, [40, 210, 60]), lit(set(fill3([0, 0, 0]), 60, 66, [32, 200, 48]))); near(drawn(night, 62), 210, 1.5, "in a dark sky the arc is drawn as it is"); near(drawn(night, 90), under(12), 0.5, "and so is the sky, faint as it is");
    const red = fill3([110, 38, 24]), glow = fill3([100, 30, 18]), storm = whole(red, Object.assign(glow, { free: S.auroraSpots(glow, L, null, flat3, { hue: { storm: 1, amber: 1, red: 1 } }) })); near(drawn(storm, 64), 110, 1.5, "the red line over the whole sky too");
    const gray = fill3([150, 150, 150]); eq(Math.max(...S.wholeSpots(gray, lit(fill3([90, 90, 90])), L, { floors: flat3 })), 0, "gray light passes nowhere, however bright"); eq([null, fill3([10, 90, 12])].map(l => Math.max(...S.wholeSpots(fill3(arc), l, L, { floors: flat3 }))).join(), "0,0", "without a light-only picture, or one that says nothing of color, nothing does");
    eq(Math.max(...S.wholeSpots(fill3(arc), lit(fill3([10, 90, 12])), L, {})), 0, "nor without its dark level"); const dim = (g) => S.wholeSpots(fill3(arc), lit(fill3([3, g, 4])), L, { floors: flat3 })[64 * n + 40]; ok(dim(17) === 0 && dim(27) > 0 && dim(27) < dim(40), "light under three tenths of the lowest top is not bright, and from there it comes in by degrees");
    { const at = (g, full) => S.wholeSpots(fill3(arc), lit(fill3([3, g, 4])), L, { floors: flat3, full })[64 * n + 40]; ok(at(55, 0) > 0 && at(55, 255) === 0 && at(110, 255) > 0 && at(180, 255) > 0 && at(55, 60) === at(55, 0), `bright by the top its light alone is drawn at: 55 counts are at a top of 60, not at one of 255 (${[at(55, 0), at(55, 255), at(110, 255), at(180, 255)].map(v => v.toFixed(2)).join(", ")})`); }   // (GILL, 2024-02-27 03:33 UT)
    const moon = [Math.sin(50 * D), 0, Math.cos(50 * D)], beside = S.drawnAt(fill3([255, 255, 255]), L, { floors: flat3, moon, glare: 1, low: false }), f = S.wholeSpots(fill3(arc), lit(fill3([10, 90, 12])), L, { floors: flat3, moon, glare: 1 }), by = Array.from(f, (v, i) => [beside(i), v]).filter(x => x[0] === x[0]);
    ok(Math.max(...by.filter(x => x[0] < 0.05).map(x => x[1])) === 0 && by.filter(x => x[0] < 0.05).length > 20 && by.filter(x => x[0] > 0.95 && x[1] > 0.4).length > 2000, "nor light beside the Moon, where the glare is"); }
  // what a THEMIS camera's half hour of tiles says: cloud or aurora (S.hourSigns). Synthetic pictures: a dome, lit by the Moon or dark, with cloud that
  // drifts across it, or with an arc that lies along the magnetic east and west, jumps and flickers, and with or without the stars behind it
  {
    const cam = S.cameraSpec("themis"), up55 = [Math.sin(55 * D), 0, Math.cos(55 * D)], hour0 = Date.UTC(2026, 0, 18, 6), moonlit = () => ({ moon: up55, shine: 0.35 }), moonless = () => ({ moon: null, shine: 0 });
    const wave = (x, y, t) => Math.sin(x / 7 + t) * Math.cos(y / 9 - t / 2) + 0.6 * Math.sin((x + y) / 5 - t);
    /** A THEMIS montage of `gray(east, north, minute)`, −1 to 1 across the dome, for the minutes `on`; white where there is none. */
    const montage = (gray, on = () => true) => { const g = new Uint8Array(640 * 384).fill(255); for (let m = 0; m < 60; m++) if (on(m)) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const e = (x - 31.5) / 31.5, o = (31.5 - y) / 31.5; g[(Math.floor(m / 10) * 64 + y) * 640 + (m % 10) * 64 + x] = Math.hypot(e, o) > 1 ? 0 : Math.max(1, Math.min(254, gray(e, o, m))); } return { width: 640, height: 384, gray: g, peak: null, rgb: null }; };
    /** The same with every star of the list as one brighter pixel, where a clock and a star chart put it. */
    const starry = (gray, on) => { const M = montage(gray, on), la = L.siteLatDeg * D;
      for (let m = 0; m < 60; m++) { const lst = ((280.46061837 + 360.98564736629 * ((hour0 + m * 60e3) / 864e5 - 10957.5)) % 360) * D + L.siteLonDeg * D;
        for (const [ra, dec, mag] of S.STARS) { const h = lst - ra * 15 * D, d = dec * D, up = Math.sin(la) * Math.sin(d) + Math.cos(la) * Math.cos(d) * Math.cos(h), at = up > 0.42 && S.frameAt(L, [-Math.cos(d) * Math.sin(h), Math.sin(d) * Math.cos(la) - Math.cos(d) * Math.cos(h) * Math.sin(la), up]);
          if (at) { const i = (Math.floor(m / 10) * 64 + Math.floor(at.v * 64)) * 640 + (m % 10) * 64 + Math.floor(at.u * 64); M.gray[i] = Math.min(254, M.gray[i] + 70 - 20 * mag); } } }
      return M; };
    const night = (e, o, m) => 90 + 4 * Math.sin(40 * e + 9 * m) * Math.cos(37 * o - 5 * m), cloud = (e, o, m) => 175 + 45 * wave(32 * e, 32 * o, m / 12) + 30 * e;
    const jump = (m) => 0.35 * Math.sin(m * 0.9) + 0.15 * Math.sin(m * 2.3), arc = (e, o, m) => 70 + 40 * e + (90 + 70 * Math.sin(m * 1.7)) * Math.exp(-(((o - jump(m)) / 0.09) ** 2));
    // the Moon comes up behind cloud: a glow that grows from the horizon and lights the whole sheet
    const rising = (m) => { const el = (m / 8 - 2) * D; return { moon: el > 0 ? [Math.cos(el), 0, Math.sin(el)] : null, shine: Math.max(0, m / 8 - 2) * 0.012 }; }, dawning = (e, o, m) => 80 + (0.4 + m / 40) * (40 * wave(32 * e, 32 * o, m / 12) + 60 * Math.max(0, e));
    const of = (M, sky) => S.hourSigns(M, cam, L, "themis", "fykn", sky, hour0), sums = (gray, on, sky = moonlit) => of(montage(gray, on), sky), at = (s, m, sky = moonlit) => S.signsAt(s, m, sky(m).shine), kept = (s, m, sky) => { const x = at(s, m, sky); return x == null ? null : +S.rise(...S.SIGNS_KEEP, x).toFixed(2); };
    for (const [name, sky] of [["under a full Moon", moonlit], ["on a night without one", moonless], ["while the Moon rises", rising]]) {
      const c = sums(name.startsWith("while") ? dawning : cloud, undefined, sky), a = of(starry(arc), sky), say = (s) => [5, 15, 30, 45, 58].map(m => at(s, m, sky).toFixed(1)).join(", ");
      eq([5, 15, 30, 45, 58].map(m => kept(c, m, sky)).join(), "0,0,0,0,0", `drifting cloud has no sign of aurora ${name}, and is dim in every minute (${say(c)})`);
      eq([5, 15, 30, 45, 58].map(m => kept(a, m, sky)).join(), "1,1,1,1,1", `an arc that jumps and flickers has them ${name}, and is bright (${say(a)})`);
    }
    // stars where they stand tell a clear sky from an overcast one
    { const seen = (M) => S.starsSeen(S.starPoints(Array.from({ length: 60 }, (_, m) => S.montageImage(M, m, cam, L, false)), L, hour0), 0, 30), clear = seen(starry(night)), none = seen(montage(night)), veiled = seen(montage(cloud)), other = seen(starry(night, (m) => m < 6));
      ok(clear > 0.95, `stars at their places: seen (${clear.toFixed(2)})`); ok(none < 0.7 && veiled < 0.7, `without them, or under cloud, near chance (${none.toFixed(2)}, ${veiled.toFixed(2)})`); eq(other, 0.5, "three pictures tell nothing: chance");
      const bare = at(of(montage(arc), moonless), 30, moonless), with_ = at(of(starry(arc), moonless), 30, moonless); ok(with_ > bare + 1, `the same arc counts for more with the stars behind it (${bare.toFixed(1)}, ${with_.toFixed(1)})`); }
    // a sky that brightens once and stays bright does not flicker (SNKQ, 2026-12-25 07:36 to 07:59 UT)
    { const once = sums((e, o, m) => 60 + 130 * Math.min(1, Math.max(0, (m - 12) / 6)) + 8 * wave(32 * e, 32 * o, m / 12)), a = of(starry(arc), moonlit), full = (s) => s.map(x => x && Object.assign({}, x, { turns: undefined }));
      ok(once[0].fast > 20 && once[0].turns < 0.2 * once[0].fast && at(once, 15) < at(full(once), 15) - 1, `up by 130 grays within 6 minutes, and up it stays: ${once[0].fast.toFixed(0)} against the pictures around, ${once[0].turns.toFixed(0)} of it turned back, and the sign counts for less (${at(full(once), 15).toFixed(1)}, ${at(once, 15).toFixed(1)})`);
      eq([15, 30, 44].map(m => (at(a, m) - at(full(a), m)).toFixed(2)).join(), "0.00,0.00,0.00", "an arc that comes and goes loses nothing"); }
    // the minute itself: bright all over, even and without stars is cloud, whatever the minutes before did
    { const then = (e, o, m) => (m < 40 ? arc(e, o, m) : 205 + 12 * e + 3 * wave(32 * e, 32 * o, m / 12)), over = (M, m) => +S.overcastAt(of(M, moonlit), S.montageImage(M, m, cam, L, false), m, L, ["themis", "fykn"], up55).toFixed(2), M = montage(then), s = of(M, moonlit);
      eq([20, 47, 59].map(m => Math.round(over(M, m))).join(), "0,1,1", "cloud that closes over an arc: from then on, to the hour's end"); ok(kept(s, 47) > 0, `though its half hour has signs of aurora (${at(s, 47).toFixed(1)})`); eq(over(starry(then), 47), 0, "with stars in it, it is not cloud"); eq(over(montage((e, o, m) => (m < 40 ? arc(e, o, m) : 40 + 12 * e)), 47), 0, "nor is a dark sky"); eq([20, 47].map(m => over(montage(arc), m)).join(), "0,0", "nor a sky with an arc"); eq(S.overcastAt(null, null, 5, L, ["themis", "fykn"], null), 0, "without signs nothing is said"); }
    ok(sums(() => 160).every(x => x && S.signsAt([x, null, null, null], 15, 0.35) < 0), "a still, even sky is not aurora"); eq(sums(arc, (m) => m < 5).join(), ",,,", "five tiles tell nothing"); eq(S.signsAt([null, null, null, null], 20, 0), null, "and no minute then has a sign");
    const s = { fast: 60, slow: 4, nearMoon: -0.4, along: 0.5, low: 100, rough: 2, stars: 0.6, ridge: 3 }, one = (o, n, ridges = [[0, 3], [3, 3], [6, 3]]) => Object.assign({}, s, o, { n, ridges }), up = (list, m) => +(S.signsAt(list, m, 0) - S.signsSum(s, 0)).toFixed(3), more = +(S.signsSum(Object.assign({}, s, { along: 0.9 }), 0) - S.signsSum(s, 0)).toFixed(3);
    eq(up([one({}, 31), one({ along: 0.9 }, 31), null, null], 20), +(more / 2).toFixed(3), "between two half hours: between them"); eq(up([one({}, 31), one({ along: 0.9 }, 31), one({ along: -1 }, 8), null], 40), more, "a half hour with few pictures gives way to a full one"); eq(up([one({}, 9), one({ along: 0.9 }, 12), null, null], 5), more, "with none full, the fullest");
    { const r = [[0, 1], [3, 1], [6, 1], [9, 9], [12, 9], [15, 9], [18, 9]], v = (m) => S.signsAt([one({}, 31, r), null, null, null], m, 0), w = (x) => S.signsSum(Object.assign({}, s, { ridge: x }), 0); eq([v(1), v(16)].map(x => x.toFixed(3)).join(), [w(1), w(9)].map(x => x.toFixed(3)).join(), "sharp ridges count in the minutes near them alone"); }
    { const v = (o) => S.signsSum(Object.assign({}, s, o), 0.3).toFixed(6); eq([v({ turns: 10 }), v({ turns: 40 }), v({ turns: 0 })].join(), [v({ fast: 20 }), v({}), v({ fast: 0 })].join(), "flicker counts for twice what turned back at most: 60 with 10 as 20, 60 with 40 as 60, and 60 with none as nothing"); }
    const by = (o, shine) => S.signsSum(Object.assign({}, s, o), shine) - S.signsSum(s, shine);
    for (const shine of [0, 0.3]) ok(by({ fast: 90 }, shine) > 0 && by({ along: -0.5 }, shine) < 0 && by({ low: 180 }, shine) < 0 && by({ rough: 6 }, shine) < 0 && by({ stars: 0.8 }, shine) > 0 && by({ ridge: 6 }, shine) > 0, `each sign counts the way it should, ${shine ? "with" : "without"} the Moon`);
    ok(by({ slow: 9 }, 0.3) < 0 && by({ nearMoon: 0.5 }, 0.3) < 0 && by({ slow: 9 }, 0) === 0 && by({ nearMoon: 0.5 }, 0) === 0, "and under it a sky that changes all over, or most by the Moon, counts for cloud");
    ok(Math.abs(S.signsSum(s, 0.15) - S.signsSum(s, 0.4)) < 1e-9 && Math.abs(2 * S.signsSum(s, 0.075) - S.signsSum(s, 0) - S.signsSum(s, 0.15)) < 1e-9, "and the weights go from the dark sky's to the moonlit one's by degrees");
    // a tile whose whole sky is at the bottom of the hour's grays holds nothing to be read (RANK, 2026-12-25 01:00 UT)
    const tile = (gray) => S.tileTop(S.montageImage(montage(gray), 20, cam, L, false), L);
    ok(tile((e, o) => 12 + 6 * e) < S.TILE_BOTTOM, "a tile of grays 6 to 18 is at the bottom"); ok(tile((e, o) => 90 + 20 * e) >= S.TILE_BOTTOM, "a dark, quiet sky is not"); ok(tile(arc) >= S.TILE_BOTTOM, "nor is a dark sky with an arc");
    // the printed time does not come into the dark level, nor into a minute's picture, in a black sky either
    const digits = (e, o, m) => { const x = Math.round(e * 31.5 + 31.5), y = Math.round(31.5 - o * 31.5); return y > 51 && y < 60 && x > 14 && x < 46 && (x + (y > 55 ? 1 : 0)) % 4 < 2 ? (m % 2 ? 1 : 254) : 90; }, dm = montage(digits), dk = S.montageDark(dm, cam, L, false), im = S.montageImage(dm, 28, cam, L, false);
    let most = 0, least = 255, high = 0; for (let i = 0; i < 4096; i++) if (dk.elevation[i] >= 16) { if (dk.windows[0][4 * i + 3] > 0) { most = Math.max(most, dk.windows[0][4 * i]); least = Math.min(least, dk.windows[0][4 * i]); } if (im.rgba[4 * i + 3] > 0) high = Math.max(high, Math.abs(im.rgba[4 * i] - 90)); }
    ok(most - least < 3 && high < 1, `the digits are in neither (${least.toFixed(0)} to ${most.toFixed(0)}, ${high.toFixed(1)})`);
  }
  // faint light has the color of its surroundings, not of whichever channel's grain passed its level (PFRR and RESU, 2026-12-22)
  { let k = 9; const u = () => { k = (k * 1103515245 + 12345) >>> 0; return (k >>> 8) / 16777216; }, bell = () => { let s = 0; for (let j = 0; j < 12; j++) s += u(); return s - 6; };
    /** An arc of `color`, `amp` high, over a sky whose grain is 2 and whose middle is `under` its curves. */
    const arc = (color, amp, under = 5.6) => S.makeImage(n, n, Float32Array.from({ length: 4 * n * n }, (_, i) => { const y = Math.floor(i / 4 / n); return i % 4 === 3 ? 1 : 2 * bell() - under + color[i % 4] * amp * Math.exp(-(((y - 0.45 * n) / (0.06 * n)) ** 2)); }));
    const tell = (im) => { const o = [0, 0, 0]; let sat = 0, all = 0; for (let i = 0; i < n * n; i++) { const v = [0, 1, 2].map(q => Math.max(0, im.rgba[4 * i + q])), m = Math.max(...v); for (let q = 0; q < 3; q++) o[q] += v[q]; sat += m - Math.min(...v); all += m; } return { sum: o, sat: all ? sat / all : 0, all: all / n / n }; };
    /** What such an arc's strongest channel has over its curve, all told. */
    const real = (amp, under = 5.6) => { let s = 0; for (let y = 0; y < n; y++) s += n * Math.max(0, amp * Math.exp(-(((y - 0.45 * n) / (0.06 * n)) ** 2)) - under); return s; };
    const hue = (im) => S.trueHue(im, L, null, flat3), haze = arc([1, 1, 0.95], 10), h0 = tell(haze), h1 = tell(hue(haze));
    ok(h0.sat > 0.6 && h1.sat < 0.5 * h0.sat, `faint gray haze is gray, not streaks of red, green and blue (saturation ${h0.sat.toFixed(2)}, then ${h1.sat.toFixed(2)})`); near(h1.sum[1] / real(10), 1, 0.25, "and as much of it as there is over the curves, to a quarter");
    const none = arc([0, 0, 0], 0, 3), s0 = tell(none), s1 = tell(hue(none)); ok(s0.all > 0.1 && s1.all < 0.02 * s0.all, `a dark sky's grain is no light (${s0.all.toFixed(3)} a pixel, then ${s1.all.toFixed(4)})`);
    const faint = arc([0.35, 1, 0.25], 12), g1 = tell(hue(faint)); ok(g1.sum[1] > 2.5 * g1.sum[0] && g1.sum[0] > g1.sum[2], `a faint green arc is green (${g1.sum.map(x => (x / g1.sum[1]).toFixed(2)).join("/")}, true .35/1/.25)`); near(g1.sum[1] / real(12), 1, 0.15, "and as bright as it is");
    const bright = arc([1, 0.4, 0.5], 80), b1 = hue(bright); let far = 0; for (let i = 0; i < n * n; i++) if (Math.max(bright.rgba[4 * i], bright.rgba[4 * i + 1]) > 30) for (let q = 0; q < 3; q++) far = Math.max(far, Math.abs(Math.max(0, bright.rgba[4 * i + q]) - Math.max(0, b1.rgba[4 * i + q]))); ok(far < 1e-3, `bright aurora is drawn as it comes (largest change ${far.toFixed(4)})`); }
  const blank = { width: W, height: H, gray: new Uint8Array(W * H).fill(255), peak: null, rgb: null };
  eq(S.montageDark(blank, cam, L, false), null, "no minute imaged: no level");
  // THEMIS's grays are ranks: how much a pixel moved is judged again in counts, by the hour's own curve
  const ranks = S.montageDark(make((m, r, c) => (patch(r, c) ? 200 + 6 + 6 * Math.sin(m / 5) : 40 + 100 * r / 64), false), cam, L, false), before = at(ranks.windows[0], 42, 44, 3), steep = S.MontageScale.make(Float32Array.from({ length: 257 }, (_, g) => (g < 195 ? 500 + g : 700 * Math.pow(1.12, g - 195))));
  eq(S.steadied(ranks, steep), ranks, "in place"); ok(before < 1.1 && at(ranks.windows[0], 42, 44, 3) > 1.6, `12 grays near white can be a factor of four (${before.toFixed(2)}, then ${at(ranks.windows[0], 42, 44, 3).toFixed(2)})`); near(at(S.steadied(ranks, null).windows[0], 42, 44, 3), before, 1e-6, "and back with the grays themselves");
  const few = S.montageDark(make((m) => (m < 6 ? 30 : 400), false), cam, L, false); ok(few === null || few.windows.length === 2, "an hour with a few minutes does not throw");
}

console.log("LunarSkyTests (JPL Horizons, airless topocentric)");
{
  const cases = [
    [56.38, -94.64, "2023-03-07T06:00:00Z", 42.983, 99.852], [56.38, -94.64, "2023-03-24T06:00:00Z", -14.143, 7.883],
    [56.38, -94.64, "2023-03-28T06:00:00Z", 20.134, 41.432], [56.38, -94.64, "2023-03-30T03:00:00Z", 55.098, 59.676],
    [56.38, -94.64, "2024-10-17T08:00:00Z", 36.788, 99.943], [58.11, -68.41, "2023-03-07T06:00:00Z", 39.046, 99.849],
    [58.11, -68.41, "2023-03-24T06:00:00Z", -18.378, 7.979], [58.11, -68.41, "2023-03-28T06:00:00Z", 8.493, 41.504],
    [58.11, -68.41, "2023-03-30T03:00:00Z", 42.240, 59.551], [58.11, -68.41, "2024-10-17T08:00:00Z", 24.279, 99.936],
  ];
  let worstEl = 0, worstLit = 0;
  for (const [lat, lon, when, el, lit] of cases) {
    const t = Date.parse(when);
    const e = LunarSky.elevationDeg(lat, lon, t), f = LunarSky.illuminatedFraction(t) * 100;
    near(e, el, 0.5, `elevation ${when} ${lat}`); near(f, lit, 1, `lit ${when}`);
    worstEl = Math.max(worstEl, Math.abs(e - el)); worstLit = Math.max(worstLit, Math.abs(f - lit));
  }
  console.log(`  worst: ${worstEl.toFixed(3)}° elevation, ${worstLit.toFixed(3)} % lit (tolerances 0.5°, 1 %)`);
  eq(LunarSky.moonlit(56.38, -94.64, Date.parse("2023-03-07T06:00:00Z")), true, "full, 43° up");
  eq(LunarSky.moonlit(56.38, -94.64, Date.parse("2023-03-24T06:00:00Z")), false, "8 %, below");
  eq(LunarSky.moonlit(58.11, -68.41, new Date("2023-03-28T06:00:00Z")), true, "41 %, 8° up (a Date)");
}

console.log("UCalgaryRawFrameTests (parsing)");
/** UCalgaryRawFrameTests.pgm: a 16-bit PGM with an xorshift sky. */
function pgm(w, h, seed) {
  const head = enc(`P5\n#"Exposure options" GAIN=1 MSEC=2000\n#"Camera Serial Number" 15652\n${w} ${h}\n65535\n`);
  const px = Buffer.alloc(2 * w * h);
  let x = seed >>> 0;
  for (let k = 0; k < w * h; k++) {
    x = (x ^ (x << 13)) >>> 0; x = (x ^ (x >>> 17)) >>> 0; x = (x ^ (x << 5)) >>> 0;
    px.writeUInt16BE(3000 + (x % 600), 2 * k);
  }
  return Buffer.concat([head, px]);
}
{ // testMeasuredFirstFrameOfACompressedFile (the page inflates; this measures the compressed bytes frame 0 takes)
  const w = 128, h = 128, p0 = pgm(w, h, 7), p1 = pgm(w, h, 99);
  const gz = Buffer.concat([Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0x00, 0x03]), zlib.deflateRawSync(Buffer.concat([p0, p1])), Buffer.alloc(8)]);
  const f = S.parseFirstPGM(inflatePrefix(gz));
  ok(!!f, "first frame");
  eq(f.width, w, "width");
  const ref = S.parseFirstPGM(p0).counts;
  ok(f.counts.length === ref.length && f.counts.every((v, i) => v === ref[i]), "frame 0's counts");
  eq(f.serial, "15652", "serial"); eq(f.exposureMs, 2000, "exposure"); eq(f.start, null, "no start in the header");
  eq(S.pgmLength(inflatePrefix(gz)), p0.length, "pgmLength: frame 0's bytes");
  const step = 4096;
  let used = null;
  for (let n = step; n <= gz.length + step; n += step) if (S.parseFirstPGM(inflatePrefix(gz.subarray(0, Math.min(n, gz.length))))) { used = Math.min(n, gz.length); break; }
  ok(used != null && used < gz.length - 4096, `frame 0 takes ${used} of ${gz.length} compressed bytes`);
  ok(!!S.parseFirstPGM(inflatePrefix(gz.subarray(0, used))), "that many bytes are enough");
  eq(S.parseFirstPGM(inflatePrefix(gz.subarray(0, used - 2 * step))), null, "two steps short: no frame");
}
{ // testPickByMinuteThenCameraRankThenName
  const names = ["20230227_0711_gako_themis20_full.pgm.gz", "20230227_0712_gako_themis20_full.pgm.gz",
    "20230227_0712_gako_themis25_full.pgm.gz", "20230227_0712_gako_themisb_full.pgm.gz", "20230227_0712_gako_rego-652_6300.pgm.gz",
    "20230227_0712_gakona_themis99_full.pgm.gz", "20230227_0712_atha_themis02_full.pgm.gz"];
  const urls = names.map((x) => "https://data.phys.ucalgary.ca/x/" + x);
  const pick = (n, site, stamp, list = urls) => { const u = S.pickRawFile(list, n, site, stamp); return u ? u.slice(u.lastIndexOf("/") + 1) : u; };
  eq(pick("themis", "gako", "20230227_0712"), "20230227_0712_gako_themis25_full.pgm.gz", "higher unit");
  eq(pick("themis", "gako", "20230227_0711"), "20230227_0711_gako_themis20_full.pgm.gz", "the minute");
  eq(pick("rego", "gako", "20230227_0712"), "20230227_0712_gako_rego-652_6300.pgm.gz", "rego");
  eq(pick("themis", "gako", "20230227_0713"), null, "no such minute"); eq(pick("rego", "atha", "20230227_0712"), null, "no rego at atha");
  eq(pick("themis", "gako", "20230227_0712", urls.slice().reverse()), "20230227_0712_gako_themis25_full.pgm.gz", "order does not matter");
  const twins = ["20230227_0712_gako_themis20_full.pgm.gz", "20230227_0712_gako_Themis20_full.pgm.gz"].map((x) => "https://data.phys.ucalgary.ca/y/" + x);
  eq(pick("themis", "gako", "20230227_0712", twins), "20230227_0712_gako_Themis20_full.pgm.gz", "twins: sort order");
  eq(pick("themis", "gako", "20230227_0712", twins.slice().reverse()), "20230227_0712_gako_Themis20_full.pgm.gz", "twins reversed");
  ok(S.pickRawFile(urls, "themis", "atha") != null, "any minute");
}

console.log("The website's PGM parser on cut streams");
{
  const p0 = pgm(32, 16, 3), p1 = pgm(32, 16, 4);
  const stream = Buffer.concat([p0, p1.subarray(0, p1.length - 100)]);     // the second image cut short
  const f = S.parseFirstPGM(stream);
  ok(!!f && f.width === 32 && f.height === 16 && f.length === p0.length, "two images, the second truncated: the first");
  eq(S.parseFirstPGM(p0.subarray(0, p0.length - 1)), null, "first image one byte short → null");
  eq(S.parseFirstPGM(p0.subarray(0, 40)), null, "header only → null");
  eq(S.pgmLength(p0.subarray(0, p0.length - 500)), p0.length, "pgmLength from a cut image");
  const head = enc("P5\n#\"Camera Serial Number\" 15652\n32 1");
  eq(S.pgmLength(head), null, "a height still inflating → null");
  const eight = Buffer.concat([enc("P5\n# plain comment\n4 4\n255\n"), Buffer.from(Array.from({ length: 16 }, (_, i) => i * 10))]);
  const e8 = S.parseFirstPGM(eight);
  ok(!!e8 && e8.counts[15] === 150 && e8.exposureMs === null && e8.serial === null, "8-bit PGM, no keyed comments");
}

console.log("The website's strided skymaps");
/** The website's skymap file for `f` at stride s (decodeSkymap's format, offsets in 0.001°). */
function encodeStrided(f, s) {
  const w = f.width, h = f.height, cR = Math.ceil(h / s) + 1, cC = Math.ceil(w / s) + 1, eR = Math.ceil(h / s), eC = Math.ceil(w / s);
  const buf = new ArrayBuffer(2 * (2 * cR * cC + eR * eC)), dv = new DataView(buf);
  const put = (k, v) => dv.setInt16(2 * k, v, true);
  const wrap = (x) => ((x + 540) % 360) - 180;
  for (let r = 0; r < cR; r++) for (let c = 0; c < cC; c++) {
    const y = r * s, x = c * s, k = r * cC + c;
    const la = y <= h && x <= w ? f.latitude[y * (w + 1) + x] : NaN, lo = y <= h && x <= w ? f.longitude[y * (w + 1) + x] : NaN;
    put(k, Number.isFinite(la) ? Math.round((la - f.siteLatDeg) / 0.001) : -32768);
    put(cR * cC + k, Number.isFinite(lo) ? Math.round(wrap(lo - f.siteLonDeg) / 0.001) : -32768);
  }
  for (let r = 0; r < eR; r++) for (let c = 0; c < eC; c++) {
    // Grid pixel (r, c) is frame pixel (c·s + (s − 1)/2, r·s + (s − 1)/2): pixel-edge point (c·s + s/2, r·s + s/2).
    const g = ground(f.siteLatDeg, f.siteLonDeg, w, f.altitudeKm, c * s + s / 2, r * s + s / 2);
    put(2 * cR * cC + r * eC + c, g ? Math.round(g[2] * 100) : -32768);
  }
  return buf;
}
const metaOf = (f, s) => ({ lat: f.siteLatDeg, lon: f.siteLonDeg, altKm: f.altitudeKm, w: f.width, h: f.height, s, site: "syn", file: "syn.sav" });
/** Two lookups of one camera over the cells above 5° (the table's unit circle; its corners are below 5°): the largest
 *  frame-position difference [px] where both have one, and the cells only one has. */
function compare(a, b) {
  let worst = 0, both = 0, onlyOne = 0;
  const N = a.size;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    if (Math.hypot(j + 0.5 - N / 2, i + 0.5 - N / 2) > N / 2 - 1) continue;     // not wholly above 5°
    const k = 2 * (i * N + j);
    const na = a.uv[k] === S.LOOKUP_NONE, nb = b.uv[k] === S.LOOKUP_NONE;
    if (na && nb) continue;
    if (na !== nb) { onlyOne++; continue; }
    both++;
    worst = Math.max(worst, Math.abs(a.uv[k] - b.uv[k]) / 65534 * a.frameWidth, Math.abs(a.uv[k + 1] - b.uv[k + 1]) / 65534 * a.frameHeight);
  }
  return { worst, both, onlyOne };
}
/** The strided format's own error, before any lookup: the largest distance [px] between a full-resolution corner and
 *  where its upsampled ground point really is in the synthetic lens, over corners seen above 5°. */
function cornerError(f, s) {
  const n = f.width, c = n / 2, up = S.upsampleSkymap(S.decodeSkymap(encodeStrided(f, s), metaOf(f, s)));
  const b = S.basis(f.siteLatDeg, f.siteLonDeg);
  let worst = 0;
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
    const k = y * (n + 1) + x;
    if (!Number.isFinite(up.latitude[k])) continue;
    const v = S.unit(up.latitude[k], up.longitude[k]);
    const el = S.elevationFromCos(dot(v, b.s), f.altitudeKm);
    if (el < 5) continue;
    const az = Math.atan2(dot(v, b.e), dot(v, b.n)), r = (90 - el) / 90 * c;
    worst = Math.max(worst, Math.hypot(c + r * Math.sin(az) - x, c - r * Math.cos(az) - y));
  }
  return worst;
}
{
  const n = 256, f = fields(60, -110, n);
  const full = S.lookup(f, { site: "syn", file: "syn.sav" });
  const sk1 = S.decodeSkymap(encodeStrided(f, 1), metaOf(f, 1)), sk2 = S.decodeSkymap(encodeStrided(f, 2), metaOf(f, 2));
  const sk4 = S.decodeSkymap(encodeStrided(f, 4), metaOf(f, 4));
  ok(!!sk1 && !!sk2 && !!sk4, "decoded at s = 1, 2 and 4");
  eq(sk4.cornerRows, 65, "s = 4: 65 corner rows"); eq(sk4.elevCols, 64, "s = 4: 64 elevation columns");
  const l1 = S.lookup(sk1), l2 = S.lookup(sk2), l4 = S.lookup(sk4);
  ok(!!l1 && !!l2 && !!l4, "lookups from strided skymaps");
  eq(l4.size, 384, "size 384"); ok(l4.uv instanceof Uint16Array && l4.uv.length === 2 * 384 * 384, "uv Uint16Array(2·384²)");
  ok(l4.frameElevation instanceof Uint8Array && l4.frameElevation.length === n * n, "frameElevation Uint8Array(w·h)");
  near(l4.gammaMax, S.gammaMax(5, 110), 1e-15, "gammaMax"); eq(l4.id, "syn.sav|110km|el5.0|384|s4", "id");
  const cFull = compare(full, l1);
  ok(cFull.worst <= 0.25 && cFull.onlyOne === 0, `256 px, s = 1 (0.001° offsets) vs the skymap itself: worst ${cFull.worst.toFixed(3)} px`);
  // The brief's criterion, 0.25 px above 5°, where the stride's own interpolation meets it.
  const c2 = compare(l1, l2), e2 = cornerError(f, 2);
  ok(c2.worst <= 0.25 && c2.onlyOne === 0, `256 px, s = 2 vs s = 1: worst ${c2.worst.toFixed(3)} px over ${c2.both} cells (corners alone: ${e2.toFixed(3)} px)`);
  const f512 = fields(60, -110, 512);
  const a512 = S.lookup(S.decodeSkymap(encodeStrided(f512, 1), metaOf(f512, 1)));
  const b512 = S.lookup(S.decodeSkymap(encodeStrided(f512, 4), metaOf(f512, 4)));
  const c512 = compare(a512, b512), e512 = cornerError(f512, 4);
  ok(c512.worst <= 0.25 && c512.onlyOne === 0, `512 px, s = 4 vs s = 1: worst ${c512.worst.toFixed(3)} px over ${c512.both} cells (corners alone: ${e512.toFixed(3)} px)`);
  // 256 px at s = 4: bilinear corners are 0.30 px off near 5° on this lens, so the 0.25 px rule would not pick s = 4
  // for it. The lookup adds nothing to that error.
  const c4 = compare(l1, l4), e4 = cornerError(f, 4);
  ok(c4.onlyOne === 0 && c4.worst <= e4 + 0.02, `256 px, s = 4 vs s = 1: worst ${c4.worst.toFixed(3)} px, the corners' own ${e4.toFixed(3)} px (no more)`);
  const c8 = compare(a512, S.lookup(S.decodeSkymap(encodeStrided(f512, 8), metaOf(f512, 8)))), e8 = cornerError(f512, 8);
  ok(c8.onlyOne === 0 && c8.worst <= e8 + 0.02, `512 px, s = 8 vs s = 1: worst ${c8.worst.toFixed(3)} px, the corners' own ${e8.toFixed(3)} px (no more)`);
  // Frame elevations: the s × s block centers miss the zenith's peak by up to (s/√2) px, so the zenith reads low there.
  let elWorst = 0, elWorstLow = 0, elMismatch = 0;
  for (let k = 0; k < n * n; k++) {
    const a = l1.frameElevation[k], b = l4.frameElevation[k];
    if ((a === 255) !== (b === 255)) { elMismatch++; continue; }
    if (a === 255) continue;
    elWorst = Math.max(elWorst, Math.abs(a - b));
    if (a <= 80) elWorstLow = Math.max(elWorstLow, Math.abs(a - b));
  }
  ok(elWorstLow <= 1, `s = 4 frame elevations within 1° up to 80° (worst ${elWorstLow}°)`);
  ok(elWorst <= 2, `s = 4 frame elevations within 2° at the zenith (worst ${elWorst}°)`);
  ok(elMismatch <= 4 * n, `sky / not-sky differs only at the rim (${elMismatch} pixels)`);
  console.log(`  frame positions above 5°, against s = 1 (lookup worst / the corners' own worst):`);
  console.log(`    256 px: s = 1 vs the skymap ${cFull.worst.toFixed(3)} px; s = 2 ${c2.worst.toFixed(3)} / ${e2.toFixed(3)} px; s = 4 ${c4.worst.toFixed(3)} / ${e4.toFixed(3)} px`);
  console.log(`    512 px: s = 4 ${c512.worst.toFixed(3)} / ${e512.toFixed(3)} px; s = 8 ${c8.worst.toFixed(3)} / ${e8.toFixed(3)} px`);
  console.log(`  frame elevations at s = 4: within ${elWorstLow}° up to 80°, ${elWorst}° at the zenith; sky/not-sky differs at ${elMismatch} rim pixels`);
  // Bytes that do not fit the meta, a bad stride, and a unit given in the meta.
  eq(S.decodeSkymap(new ArrayBuffer(10), metaOf(f, 4)), null, "short file → null");
  eq(S.decodeSkymap(encodeStrided(f, 4), metaOf(f, 2)), null, "wrong stride → null");
  const fs = fields(60, -110, 64);
  const coarse = (() => {   // offsets in 0.002°
    const buf = encodeStrided(fs, 2), dv = new DataView(buf), cR = 33, cC = 33;
    for (let k = 0; k < 2 * cR * cC; k++) { const v = dv.getInt16(2 * k, true); if (v !== -32768) dv.setInt16(2 * k, Math.round(v / 2), true); }
    return buf;
  })();
  const lu = S.lookup(S.decodeSkymap(coarse, { ...metaOf(fs, 2), unit: 0.002 })), lr = S.lookup(S.decodeSkymap(encodeStrided(fs, 2), metaOf(fs, 2)));
  ok(!!lu && compare(lr, lu).worst <= 0.05, "meta.unit replaces 0.001°");
  // A camera the skymap misplaces is moved (SNAP's skymaps put it at 62.52° N; it is at 63.56° N).
  const snap = fields(62.52, -110.89, 64);
  const ls = S.lookup(S.decodeSkymap(encodeStrided(snap, 2), { ...metaOf(snap, 2), site: "snap" }));
  ok(!!ls && Math.abs(ls.siteLatDeg - 63.56) < 1e-9 && ls.id.endsWith("|fix2|s2"), "SNAP moved to 63.56° N");
  // MCGR moved 1.18° west (2026-12-16): the picture is moved, not turned. A camera at the corrected site seen through
  // its own skymap gives the same lookup as the misplaced skymap moved there (one turn about the axis normal to both
  // positions twisted it 1.05°: 0.57 px at this frame's rim, and 9783 cells drawn by one lookup only). The few cells
  // left at the rim come from the file's 0.001° steps.
  const mcgrAt = (lat, lon, site) => S.lookup(S.decodeSkymap(encodeStrided(fields(lat, lon, 64), 2), { ...metaOf(fields(lat, lon, 64), 2), site }));
  const lm = mcgrAt(62.95, -154.42, "mcgr"), ld = mcgrAt(62.9532, -155.5961, "here");
  ok(!!lm && lm.id.endsWith("|fix2|s2") && Math.abs(lm.siteLatDeg - 62.9532) < 1e-12 && Math.abs(lm.siteLonDeg + 155.5961) < 1e-12, "MCGR moved to 62.9532° N 155.5961° W");
  const cm = compare(ld, lm);
  ok(cm.onlyOne <= cm.both / 1000 && cm.worst <= 0.02, `MCGR moved = a camera at the new site: worst ${cm.worst.toFixed(4)} px, ${cm.onlyOne} of ${cm.both} cells drawn by one only`);
}

console.log("Moving a misplaced camera (UCalgarySkymapClient.rotation)");
{
  /** The point `g` [deg] from (lat, lon) toward azimuth `az` [deg, east of north] → [lat, lon]. */
  const toward = (lat, lon, az, g) => {
    const p = lat * D, a = az * D, gg = g * D;
    const p2 = Math.asin(Math.sin(p) * Math.cos(gg) + Math.cos(p) * Math.sin(gg) * Math.cos(a));
    return [p2 / D, lon + Math.atan2(Math.sin(a) * Math.sin(gg) * Math.cos(p), Math.cos(gg) - Math.sin(p) * Math.sin(p2)) / D];
  };
  /** Bearing [deg, 0…360] and central angle [deg] from (lat1, lon1) to (lat2, lon2). */
  const bearing = (a, b) => {
    const p1 = a[0] * D, p2 = b[0] * D, dl = (b[1] - a[1]) * D;
    const az = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / D;
    const g = Math.acos(Math.min(1, Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl))) / D;
    return { az: (az + 360) % 360, g };
  };
  const azDiff = (x, y) => Math.abs(((x - y + 540) % 360) - 180);
  const g = S.gammaMax(5, 110) / D;                             // 6.682°: the edge of a 110-km lookup
  near(g, 6.682, 5e-4, "the 110-km edge at 5°");
  for (const [name, from, to] of [["MCGR", [62.95, -154.42], [62.9532, -155.5961]], ["SNAP", [62.52, -110.89], [63.56, -110.87]]]) {
    const move = S.sphereRotation(from, to), site = move(from[0], from[1]);
    near(site[0], to[0], 1e-9, `${name} site lat`); near(site[1], to[1], 1e-9, `${name} site lon`);
    let worstAz = 0, worstG = 0;
    for (const az of [0, 90, 180, 270]) {
      const b = bearing(to, move(...toward(from[0], from[1], az, g)));
      worstAz = Math.max(worstAz, azDiff(b.az, az)); worstG = Math.max(worstG, Math.abs(b.g - g));
    }
    ok(worstAz <= 1e-6, `${name}: points ${g.toFixed(3)}° out keep their azimuth (worst ${worstAz.toExponential(1)}°)`);
    ok(worstG <= 1e-9, `${name}: and their distance (worst ${worstG.toExponential(1)}°)`);
  }
  // The single great-circle turn used until 2026-12-16, for comparison: MCGR's picture turned 1.047°; SNAP (moved
  // north, 0.02° in longitude) barely changes, so it still moves as it did.
  const oneTurn = (a, b) => {
    const u = S.unit(a[0], a[1]), v = S.unit(b[0], b[1]);
    const ax = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const s = Math.hypot(...ax), c = dot(u, v), k = ax.map(x => x / s);
    return (lat, lon) => {
      const p = S.unit(lat, lon), kxp = [k[1] * p[2] - k[2] * p[1], k[2] * p[0] - k[0] * p[2], k[0] * p[1] - k[1] * p[0]], kp = dot(k, p) * (1 - c);
      const r = [0, 1, 2].map(i => p[i] * c + kxp[i] * s + k[i] * kp);
      return [Math.asin(r[2]) / D, Math.atan2(r[1], r[0]) / D];
    };
  };
  const twist = azDiff(bearing([62.9532, -155.5961], oneTurn([62.95, -154.42], [62.9532, -155.5961])(...toward(62.95, -154.42, 0, g))).az, 0);
  near(twist, 1.047, 0.002, "the old single turn twisted MCGR by");
  let snapWorst = 0;
  const now = S.sphereRotation([62.52, -110.89], [63.56, -110.87]), then = oneTurn([62.52, -110.89], [63.56, -110.87]);
  for (let az = 0; az < 360; az += 15) {
    const p = toward(62.52, -110.89, az, g), a = now(...p), b = then(...p);
    snapWorst = Math.max(snapWorst, bearing(a, b).g);
  }
  ok(snapWorst < 0.005, `SNAP as before: within ${snapWorst.toFixed(4)}° of the old move at the rim`);
  const same = S.sphereRotation([60, -110], [60, -110]);
  ok(same(61, -111)[0] === 61 && same(61, -111)[1] === -111, "no move: the identity");
  const wrap = S.sphereRotation([60, 179.5], [60, -179.5]), w = wrap(60, 179.5);
  ok(Math.abs(w[0] - 60) < 1e-9 && Math.abs(w[1] + 179.5) < 1e-9, "a move across 180° takes the short way");
}

console.log("The website's \"dir\" skymaps against the skymaps themselves (real installations)");
{
  // The shipped files (assets/data/live/skymaps2/<net>/<file>, meta from <net>.json) against full-resolution copies of
  // the UCalgary skymaps they were made from (*.full.z, prepare_asi_mosaic.py write_fixture). The copies live outside
  // the site, in helios_website_tools/fixtures/skymaps next to this checkout ($SKYMAP_FIXTURES overrides); without
  // them this section is skipped.
  const fs = require("fs"), path = require("path");
  const top = path.join(__dirname, ".."), NONE32 = -2147483648;
  const fixtures = process.env.SKYMAP_FIXTURES || path.join(__dirname, "..", "..", "helios_website_tools", "fixtures", "skymaps");
  /** A fixture → {head, fields}: the app's Fields at full resolution. */
  function readFixture(p) {
    const all = zlib.inflateSync(fs.readFileSync(p));
    const nl = all.indexOf(10), head = JSON.parse(all.subarray(0, nl).toString("utf8"));
    const body = all.subarray(nl + 1), dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
    let at = 0;
    const plane = (rows, cols) => {   // rows of second differences, int32 wrapping
      const out = new Int32Array(rows * cols);
      for (let r = 0; r < rows; r++) {
        let a = 0, d = 0;
        for (let c = 0; c < cols; c++) {
          const x = dv.getInt32(at, true); at += 4;
          if (c === 0) a = x;
          else if (c === 1) { d = x; a = (a + d) | 0; } else { d = (d + x) | 0; a = (a + d) | 0; }
          out[r * cols + c] = a;
        }
      }
      return out;
    };
    const { w, h } = head;
    const la = plane(h + 1, w + 1), lo = plane(h + 1, w + 1), el = plane(h, w);
    const latitude = Float64Array.from(la, (v) => (v === NONE32 ? NaN : head.lat + v * 1e-6));
    const longitude = Float64Array.from(lo, (v) => (v === NONE32 ? NaN : head.lon + v * 1e-6));
    const elevation = Float64Array.from(el, (v) => (v === NONE32 ? NaN : v * 0.01));
    return { head, fields: { siteLatDeg: head.lat, siteLonDeg: head.lon, width: w, height: h, altitudeKm: head.altKm, latitude, longitude, elevation } };
  }
  const cases = [["themis", "themis_gill_20230220.full.z"], ["rego", "rego_lyrn_20161008.full.z"], ["smile", "smile_resu_20251024.full.z"]];
  const present = cases.every(([, fx]) => fs.existsSync(path.join(fixtures, fx)));
  if (!present) console.log(`  skipped: fixtures not found (${fixtures})`);
  for (const [net, fx] of present ? cases : []) {
    const { head, fields: full } = readFixture(path.join(fixtures, fx));
    const site = head.file.slice(0, 4), minEl = S.minElevationDegFor(net);
    let index = {};
    try { index = JSON.parse(fs.readFileSync(path.join(top, "assets", "data", "live", "skymaps2", net + ".json"), "utf8")); } catch (e) { /* no index: failed below */ }
    const row = (index[site] || []).find((r) => r[2] === head.file);
    ok(!!row && row[3].enc === "dir", `${net} ${head.file}: a "dir" row in skymaps2/${net}.json`);
    if (!row || row[3].enc !== "dir") continue;
    const meta = row[3], buf = fs.readFileSync(path.join(top, "assets", "data", "live", "skymaps2", net, head.file));
    ok(meta.lat === head.lat && meta.lon === head.lon && meta.w === head.w && meta.h === head.h, `${net}: meta is the skymap's own site and size`);
    const sk = S.decodeSkymap(buf, { ...meta, site, file: head.file });
    ok(!!sk && sk.enc === "dir" && sk.fileStride === meta.s, `${net}: decoded (stride ${meta.s})`);
    eq(S.decodeSkymap(buf, { ...meta, enc: "dir2" }), null, `${net}: an unknown enc → null`);
    eq(S.decodeSkymap(buf, { ...meta, enc: undefined }), null, `${net}: the file read as the offset format → null`);
    // Every pixel the mosaic draws (the skymap's elevation at or above the minimum) has all four corners.
    const up = S.upsampleSkymap(sk), G2 = head.w + 1;
    let missing = 0, drawn = 0, elWorst = 0;
    for (let i = 0; i < head.h; i++) for (let j = 0; j < head.w; j++) {
      if (!(full.elevation[i * head.w + j] >= minEl)) continue;
      drawn++;
      const a = i * G2 + j;
      if (![a, a + 1, a + G2, a + G2 + 1].every((k) => Number.isFinite(up.latitude[k]))) missing++;
      elWorst = Math.max(elWorst, Math.abs(up.elevation[i * head.w + j] - full.elevation[i * head.w + j]));
    }
    eq(missing, 0, `${net}: pixels at or above ${minEl}° without all four corners`);
    ok(elWorst <= 0.35, `${net}: elevations from the corners within 0.35° of the skymap's (worst ${elWorst.toFixed(3)}°)`);
    // The two lookups, over the cells whose frame pixel the mosaic draws.
    const size = 768, a = S.lookup(sk, { site, minElevationDeg: minEl, size }), b = S.lookup(full, { site, file: head.sav, minElevationDeg: minEl, size });
    let worst = 0, both = 0, onlyDir = 0, onlyFull = 0;
    const src = (l, k) => {
      const x = Math.min(head.w - 1, Math.floor(l.uv[k] / 65534 * head.w)), y = Math.min(head.h - 1, Math.floor(l.uv[k + 1] / 65534 * head.h));
      return full.elevation[y * head.w + x];
    };
    for (let k = 0; k < a.uv.length; k += 2) {
      const ha = a.uv[k] !== S.LOOKUP_NONE && src(a, k) >= minEl, hb = b.uv[k] !== S.LOOKUP_NONE && src(b, k) >= minEl;
      if (ha && hb) {
        both++;
        worst = Math.max(worst, Math.hypot((a.uv[k] - b.uv[k]) / 65534 * head.w, (a.uv[k + 1] - b.uv[k + 1]) / 65534 * head.h));
      } else if (ha) onlyDir++; else if (hb) onlyFull++;
    }
    ok(worst <= 0.25, `${net} ${head.file} (s = ${meta.s}) vs ${head.sav}: worst ${worst.toFixed(3)} px over ${both} cells`);
    ok(onlyFull <= 0.001 * both, `${net}: cells only the full skymap fills: ${onlyFull} (≤ 0.1 %)`);
    console.log(`  ${net} ${head.file}, s = ${meta.s}, ${buf.byteLength} bytes: frame positions within ${worst.toFixed(3)} px of the full skymap's lookup over ${both} cells (${onlyDir} only from the file, ${onlyFull} only from the skymap); elevations within ${elWorst.toFixed(3)}°; ${drawn} pixels at or above ${minEl}°, all with corners`);
  }
}

console.log("Lookup build time (decode + upsample + lookup, node " + process.version + ")");
const timings = [];
{
  const { performance } = require("perf_hooks");
  for (const n of [256, 512]) {
    const f = fields(60, -110, n);
    for (const s of [1, 4]) {
      const buf = encodeStrided(f, s), meta = metaOf(f, s);
      const t0 = performance.now();
      const l = S.lookup(S.decodeSkymap(buf, meta));
      const first = performance.now() - t0;
      const runs = [];
      for (let k = 0; k < 5; k++) { const t = performance.now(); S.lookup(S.decodeSkymap(buf, meta)); runs.push(performance.now() - t); }
      runs.sort((a, b) => a - b);
      ok(!!l, `${n}² at s = ${s} built`);
      timings.push({ n, s, first, warm: runs[2] });
      console.log(`  ${n} × ${n} at s = ${s}: first ${first.toFixed(0)} ms, then ${runs[2].toFixed(0)} ms (median of 5); file ${(buf.byteLength / 1024).toFixed(0)} KB`);
    }
  }
  const slow = timings.filter((t) => t.n === 512 && t.first > 300);
  if (slow.length) console.log("  NOTE: a 512 × 512 build took more than 300 ms here: ship each installation's lookup table (encodeLookup) instead of its skymap, or build it in a Worker.");
}

// ── SkyCoverageTests.swift: which cameras to fetch (S.coveragePlan) ──
{
  console.log("SkyCoverage");
  /** An orthographic globe seen from above (lat0, lon0), `pxPerKm` at the center (SkyCoverageTests.ortho). */
  const ortho = (lat0, lon0, pxPerKm, w = 1200, h = 800) => {
    const b = S.basis(lat0, lon0);
    return (lat, lon, alt) => {
      const p = S.unit(lat, lon);
      if (!(dot(p, b.s) > 0)) return null;
      const r = (S.R_E + alt) * pxPerKm;
      return [w / 2 + r * dot(p, b.e), h / 2 - r * dot(p, b.n)];
    };
  };
  const C = S.CONDITION;
  const themis = (lat, lon, c = C.clear) => ({ latDeg: lat, lonDeg: lon, altitudeKm: 110, minElevationDeg: 5, condition: c, networkLayer: 1 });
  const plan = (cams, blend, project, w = 1200, h = 800) => S.coveragePlan(cams, { width: w, height: h, blend, project });
  // every camera on screen is fetched, and the shares add up
  for (const blend of [false, true]) {
    const p = plan([themis(58, -100), themis(58, -87), themis(58, -113)], blend, ortho(58, -100, 0.12));
    eq([...p.order].sort().join(), "0,1,2", `three on screen (blend ${blend})`);
    near(p.share.reduce((a, b) => a + b, 0), 1, 1e-9, "the shares add up");
    ok(p.share.every((s) => s > 0.2), `each draws its own patch: ${p.share.map((s) => s.toFixed(3))}`);
    eq(p.order[0], 0, "the middle one first");
  }
  // zoomed in, the camera off screen is left out
  {
    const p = plan([themis(58, -100), themis(58, -75)], true, ortho(58, -100, 1));
    eq(p.order.join(), "0", "zoomed in: only the camera on screen");
    ok(p.share[1] < S.COVERAGE_MIN_SHARE, `the other draws ${p.share[1]}`);
  }
  // the same site twice with sharp seams: the second draws nothing and is left out
  {
    const p = plan([themis(58, -100), themis(58, -100)], false, ortho(58, -100, 0.12));
    eq(p.order.join(), "0", "a camera whose sky is all covered is left out");
    near(p.share[1], 0, 1e-12, "its share");
  }
  // a cloudy camera comes after the clear ones and after the moonlit one beside it
  {
    const p = plan([themis(58, -100, C.cloudy), themis(58, -87), themis(58, -113), themis(58, -99.5, C.moonlit)], true, ortho(58, -100, 0.12));
    eq(p.order[p.order.length - 1], 0, "the cloudy camera last");
    ok(p.order.indexOf(3) < p.order.indexOf(0), "the moonlit one before it");
    ok(p.share[0] < p.share[3], "drawn under the moonlit one");
  }
  // the first two fetched spread out
  {
    const p = plan([themis(58, -100), themis(58, -98.15), themis(58, -113)], true, ortho(58, -103, 0.12));
    eq(p.order.length, 3, "all three fetched");
    ok(p.order.slice(0, 2).includes(2), `the far camera among the first two: ${p.order}`);
  }
  { // testADiscReachingTheScreenByItsRimIsFetched
    const reach = S.gammaMax(5, 110) / D, east = (km) => Math.asin(km / (S.R_E + 110)) / D;   // (drawn 110 km up)
    for (const [inside, want] of [[35, "0,1"], [-10, "0"]])
      eq(plan([themis(0, 0), themis(0, east(600 - inside) + reach)], false, ortho(0, 0, 1)).order.join(), want, `${inside} km of the second disc on screen`);
  }
  group("whether any of a camera's sky can be on the screen, without a plan (2026-12-22)", () => {
    const at = (lat, lon, project, w = 1200, h = 800) => S.mayBeOnScreen(themis(lat, lon), { width: w, height: h, project });
    eq(at(58, -100, ortho(58, -100, 0.12)), true, "in the middle of the screen"); eq(at(58, -75, ortho(58, -100, 1)), false, "zoomed in on another"); eq(at(58, -100, ortho(-58, 80, 0.12)), false, "seen from the far side");
    const reach = S.gammaMax(5, 110) / D, east = (km) => Math.asin(km / (S.R_E + 110)) / D; eq(at(0, east(600 - 35) + reach, ortho(0, 0, 1)), true, "its station off the screen, its rim on it"); eq(at(0, east(600 + 200) + reach, ortho(0, 0, 1)), false, "200 km past the edge");
    // never "no" for a camera a plan fetches
    let x = 5, asked = 0, wrong = 0; const rnd = (a, b) => a + (b - a) * ((x = (x * 1103515245 + 12345) >>> 0) / 2 ** 32);
    for (let k = 0; k < 60; k++) { const cams = Array.from({ length: 6 }, () => themis(rnd(45, 80), rnd(-150, -60))), project = ortho(rnd(40, 80), rnd(-150, -60), rnd(0.1, 1.2)); for (const c of plan(cams, true, project).order) { asked++; if (!S.mayBeOnScreen(cams[c], { width: 1200, height: 800, project })) wrong++; } }
    ok(asked > 100 && wrong === 0, `${asked} cameras of 60 plans, ${wrong} said to be off the screen`);
  });
  // nothing on screen
  eq(plan([themis(58, -100)], true, ortho(-58, 80, 0.12)).order.length, 0, "seen from the far side: none");
  eq(S.coveragePlan([], { width: 100, height: 100, blend: true, project: () => null }).order.length, 0, "no cameras");
  // 24 cameras, timed
  {
    const cams = [];
    for (let k = 0; k < 24; k++) cams.push(themis(50 + (k % 4) * 5, -150 + Math.floor(k / 4) * 18));
    const t0 = process.hrtime.bigint();
    const p = plan(cams, true, ortho(58, -100, 0.15, 1600, 1000), 1600, 1000);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    ok(p.order.length > 0 && ms < 200, `24 cameras planned in ${ms.toFixed(1)} ms`);
    console.log(`  24 cameras planned in ${ms.toFixed(1)} ms, ${p.order.length} fetched`);
  }
}

(async () => {
  console.log("The website's adaptive raw-frame prefix (js/leo-sky-data.js: inflateFirstImage, adaptivePrefix)");
  // What a frame took must be measured, not the bytes fed: the prefix asked next is 1.15 × that, so an overstated
  // measure kept every THEMIS site at the 160 KB cap where 98–114 KB were needed (review of 2026-12-16). Node's own
  // DecompressionStream is the page's inflater here; zlib finds the smallest prefix that holds frame 0.
  // $ASI_FRAME_PREFIXES: a directory of real .pgm.gz prefixes to measure as well (THEMIS 160 KB, REGO 448 KB).
  const LD = require("../js/leo-sky-data.js"), T = LD._test, fs = require("fs"), path = require("path");
  const smallest = (gz) => {
    let lo = 64, hi = gz.length;
    const has = (n) => !!S.parseFirstPGM(new Uint8Array(zlib.gunzipSync(gz.subarray(0, n), { finishFlush: zlib.constants.Z_SYNC_FLUSH })));
    if (!has(hi)) return null;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (has(m)) hi = m; else lo = m; }
    return hi;
  };
  const cases = [["themis 256²", "themis", zlib.gzipSync(Buffer.concat([pgm(256, 256, 11), pgm(256, 256, 12)]))],
                 ["rego 512²", "rego", zlib.gzipSync(Buffer.concat([pgm(512, 512, 21), pgm(512, 512, 22)]))]];
  const dir = process.env.ASI_FRAME_PREFIXES;
  if (dir && fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter(x => x.endsWith(".gz")).sort()) {
    const b = fs.readFileSync(path.join(dir, f));
    cases.push([f, b.length > (160 << 10) ? "rego" : "themis", b]);
  }
  for (const [name, net, gzAll] of cases) {
    const cap = { themis: 160 << 10, rego: 448 << 10 }[net], gz = new Uint8Array(gzAll.subarray(0, Math.min(gzAll.length, cap)));
    const need = smallest(Buffer.from(gz));
    if (need == null) { ok(false, `${name}: frame 0 within the first ${cap} bytes`); continue; }
    const { bytes, consumed } = await T.inflateFirstImage(gz);
    ok(!!S.parseFirstPGM(bytes), `${name}: frame 0 inflated`);
    ok(consumed >= 0.97 * need && consumed <= need + 8192, `${name}: measured ${consumed} bytes, ${need} needed (within one 8 KB step)`);
    const next = T.adaptivePrefix(net, consumed);
    ok(next < cap || Math.ceil((need + 8192) * 1.15) > cap - (16 << 10), `${name}: next prefix ${next} under the ${cap} cap`);
    ok(!!S.parseFirstPGM((await T.inflateFirstImage(gz.subarray(0, next))).bytes), `${name}: frame 0 from that prefix`);
    if (dir) console.log(`  ${name}: measured ${consumed} of ${need} needed → next prefix ${next >> 10} KB`);
  }
  {
    // an hour of THEMIS half written: UCalgary ranks its empty minutes with the pictures (2026-12-22: gray 240 and 245, the sky below 113)
    const W0 = 640, H0 = 384, n = W0 * H0, counts = new Float64Array(n), tileOf = (i) => Math.floor(Math.floor(i / W0) / 64) * 10 + Math.floor((i % W0) / 64);
    let x = 11; const rnd = () => (x = (x * 1103515245 + 12345) >>> 0) / 2 ** 32;
    for (let i = 0; i < n; i++) { const r = Math.hypot((i % 64) - 31.5, (Math.floor(i / W0) % 64) - 31.5); counts[i] = r > 31 ? 300 + 40 * rnd() : r < 8 ? 40000 + 20000 * rnd() : 2500 + 90 * r + 600 * rnd(); }
    /** The grays as ranks (the share of the pixels at or under each), the minutes from `upTo` on empty: all of the count `fill`. */
    const ranked = (upTo, fill = 20000, only = false) => {
      const v = counts.map((c, i) => (tileOf(i) < upTo ? c : fill)), idx = [...v.keys()].filter(i => !only || tileOf(i) < upTo).sort((a, b) => v[a] - v[b]), out = new Uint8ClampedArray(4 * n).fill(255);
      for (let a = 0, b = 0; a < idx.length; a = b) { while (b < idx.length && v[idx[b]] === v[idx[a]]) b++; for (let k = a; k < b; k++) { const g = Math.round(255 * b / idx.length), o = 4 * idx[k]; out[o] = out[o + 1] = out[o + 2] = g; } }
      return out;
    };
    const half = ranked(30), whole = ranked(30, 0, true), got = S.montagePixels(half, W0, H0, "themis"), at = [...Array(n).keys()].filter(i => tileOf(i) < 30), most = (list, f) => list.reduce((m, i) => Math.max(m, f(i)), -Infinity), off = (g) => most(at, i => Math.abs(g[i] - whole[4 * i]));
    const emptyGray = half[4 * (n - 1)], sky = at.filter(i => counts[i] < 20000);
    ok(emptyGray > 200 && emptyGray < 255 && most(sky, i => half[4 * i]) < 125, `half an hour written: the empty minutes at gray ${emptyGray}, the sky at ${most(sky, i => half[4 * i])} at most`);
    ok(off(got.gray) <= 2, `their share taken out: the grays of the pictures alone, to ${off(got.gray)} of 255`);
    eq(S.imagedMinutes(got).join(), [...Array(30).keys()].join(), "minutes 0 to 29 hold a picture: a flat light tile does not, whatever its gray");
    eq(S.montagePixels(half, W0, H0, "rego").gray[0], half[0], "REGO's grays are no ranks: as they are");
    const full = ranked(60); eq(S.montagePixels(full, W0, H0, "themis").gray.every((g, i) => g === full[4 * i]), true, "a whole hour as it is");
    // the first writing of an hour, and one near its end (2026-12-22: read as a whole hour's, the first drew the brightest 3 % of a sky up to 6 times too bright)
    for (const upTo of [10, 50]) {
      const run = ranked(upTo), alone = ranked(upTo, 0, true), g = S.montagePixels(run, W0, H0, "themis").gray, on = [...Array(n).keys()].filter(i => tileOf(i) < upTo), far = (f) => on.reduce((m, i) => Math.max(m, Math.abs(f(i) - alone[4 * i])), 0);
      ok(far(i => run[4 * i]) > 30 && far(i => g[i]) <= 4, `${upTo} minutes written: ${far(i => run[4 * i])} of 255 off as it comes, ${far(i => g[i])} without its empty minutes`);
    }
    // under moonlit cloud most of the sky ranks over the empty minutes, whose gray can then fall under 128 (the limit until 2026-12-22): a flat gray sky at :59
    const flat = (gray) => S.imagedMinutes({ width: W0, height: H0, gray: Uint8Array.from({ length: n }, (_, i) => (tileOf(i) < 50 ? (Math.hypot((i % 64) - 31.5, (Math.floor(i / W0) % 64) - 31.5) > 31 ? 9 : 150 + (i % 90)) : gray)), peak: null, rgb: null }).length;
    eq([245, 161, 127, 100, 70].map(flat).join(), "50,50,50,50,50", "ten empty minutes, at gray 245 to 70: none is a picture"); eq(flat(40), 60, "a flat dark tile is one (a camera under its cover)");
  }
  eq(T.adaptivePrefix("themis", 0), 160 << 10, "nothing measured yet: the first prefix");
  eq(T.adaptivePrefix("themis", 20000), 64 << 10, "64 KB at least");
  eq(T.adaptivePrefix("rego", 400 << 10), 448 << 10, "the cap at most");

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL the async checks threw:", e); process.exit(1); });

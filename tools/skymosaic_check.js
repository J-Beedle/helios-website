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
    near(S.saturatedShareOfTile(img(() => [254, 251, 180]), lk, true), 1, 1e-9, "color: any channel at the limit counts");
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
{ // testMontageScaleFromOnePair
  const s = S.MontageScale.fromMedians(170, 900, true);
  near(S.MontageScale.counts(s, 170), 900, 1e-6, "median");
  near(S.MontageScale.counts(s, 170 + S.MONTAGE_GRAY_PER_DECADE), 9000, 1e-5, "a decade");
  near(S.MontageScale.counts(s, 255) / S.MontageScale.counts(s, 170), Math.pow(10, 85 / 195.7), 1e-9, "ratio");
  eq(S.MontageScale.fromMedians(170, 0, true), null, "a dark frame sets none");
  eq(S.MontageScale.fromMedians(NaN, 900, true), null, "NaN → null");
  const next = S.MontageScale.carried(s, 170, 150);
  near(S.MontageScale.counts(next, 150), 900, 1e-6, "carried"); eq(next.measured, true, "carried measured");
}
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
  const scale = S.MontageScale.fromMedians(median, 1000, true);
  const tile = S.montageImage(montage, 30, th, l, false);
  ok(!!tile, "tile");
  const got = S.montageCounts(tile, scale, l);
  ok(!!got, "tile in counts");
  near(got.median, 1000, 0.5, "median in counts"); near(got.high, 1000 * Math.pow(10, 60 / 195.7), 2, "the arc");
  eq(got.image.width, tile.width, "width"); eq(got.image.height, tile.height, "height");
  let bad = 0;
  for (let i = 0; i < tile.width * tile.height; i++) {
    if (got.image.rgba[4 * i + 3] !== tile.rgba[4 * i + 3]) bad++;
    if (tile.rgba[4 * i + 3] > 0 && !(got.image.rgba[4 * i] > 0)) bad++;
  }
  eq(bad, 0, "drawn stays drawn, every drawn pixel a count");
}
{ // testATileIsDrawnWhereItsFrameIs
  const top = 8000, soft = 1000, frameMedian = 900, tileMedianGray = 170;
  const frame = S.display(frameMedian / top, top / soft);
  const asRendered = tileMedianGray / 255;
  const scale = S.MontageScale.fromMedians(tileMedianGray, frameMedian, true);
  const inCounts = S.display(S.MontageScale.counts(scale, tileMedianGray) / top, top / soft);
  near(inCounts, frame, 1e-9, "tile where its frame is");
  ok(frame < 0.33, "frame under a third"); ok(asRendered > 0.6, "as rendered near white");
  const white = S.display(S.MontageScale.counts(scale, 255) / top, top / soft);
  ok(white > inCounts && white < 1, "white bright, not clipped");
  const assumed = S.MontageScale.fromMedians(185, soft, false);
  near(S.display(S.MontageScale.counts(assumed, 185) / top, top / soft), Math.asinh(1) / Math.asinh(8), 1e-9, "assumed at the softening");
  eq(assumed.measured, false, "assumed not measured");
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
    ok(next < cap || Math.ceil(need * 1.15) > cap - (16 << 10), `${name}: next prefix ${next} under the ${cap} cap`);
    ok(!!S.parseFirstPGM((await T.inflateFirstImage(gz.subarray(0, next))).bytes), `${name}: frame 0 from that prefix`);
    if (dir) console.log(`  ${name}: measured ${consumed} of ${need} needed → next prefix ${next >> 10} KB`);
  }
  eq(T.adaptivePrefix("themis", 0), 160 << 10, "nothing measured yet: the first prefix");
  eq(T.adaptivePrefix("themis", 20000), 64 << 10, "64 KB at least");
  eq(T.adaptivePrefix("rego", 400 << 10), 448 << 10, "the cap at most");

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL the async checks threw:", e); process.exit(1); });

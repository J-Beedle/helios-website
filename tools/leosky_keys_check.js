#!/usr/bin/env node
/* What js/leo-sky.js keeps of a minute's sky pictures (its tiles, their light alone, what it measured of an hour's file) is used again only for what it was
 * worked out for. A picture is the same whatever was looked at before it, in the same minute:
 *   - the whole pictures, then only the light, and back, beside a page that never drew the other, for every kind of camera and every kind of cloud verdict. (Until
 *     2026-12-25 a color camera whose sky was called clear at the minute, and cloudy within six minutes of it, kept the light worked out for the whole picture, where
 *     no haze is measured under a clear verdict: up to 83 of 255 off on 2025-12-20 at 05:10 UT, until the minute changed.)
 *   - an hour's file that comes in after the light of a frame was drawn without it;
 *   - the scale of THEMIS's grays in the hour beside, measured while the timeline plays;
 *   - an hour's file that was let go, and has grown when it is fetched again;
 *   - the last picture of a day, held past 00 UT in the kind it was drawn in;
 * and a camera's own list of files, where UCalgary has none for the whole hour, is asked for again as that hour goes on. Where that fails, the last list still counts.
 * Beside that: which light that stands still for the hour "only the light" draws, on made-up skies (an arc and a lamp, a storm, a near-white moonlit sky, verdicts that
 * turn, green all over the sky with and without stars, deep red, a gray arc).
 * The data layer is stood in for with made-up pictures: nothing leaves this machine. The skymaps are the site's own (assets/data/live/skymaps2).
 * Run: node tools/leosky_keys_check.js      (exit status 1 on any failure; ~25 s)
 */
"use strict";
const fs = require("fs"), path = require("path");
global.window = globalThis;
const SM = require("../js/skymosaic.js"), TOP = path.join(__dirname, "..");
globalThis.SkyMosaic = SM;
let fails = 0, passes = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
const eq = (v, ref, what) => ok(v === ref, `${what}: ${v} vs ${ref}`);
// the clock is moved on by the check, not waited for: a page's second is a few drawn frames here
const { mock } = require("node:test"), turn = () => new Promise((r) => setImmediate(r));
const step = async (ms = 25) => { mock.timers.tick(ms); await turn(); };
const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, d0 = Date.UTC(2023, 2, 24), d1 = d0 + DAY;
const fresh = (file) => { const p = require.resolve(file); delete require.cache[p]; return require(p); };
const own = (url) => { const p = path.join(TOP, url); return Promise.resolve(fs.existsSync(p) ? new Response(fs.readFileSync(p), { status: 200 }) : new Response("no", { status: 404 })); };
const COLOR = (net) => net === "trexRGB" || net === "smile", U = (name) => `https://data.phys.ucalgary.ca/test/${name}`;

/** A sky of the hour `h` at `minute` toward (x, y), each −1 to 1: a dark sky, a bank of cloud that comes over it, an arc that moves, and grain → [r, g, b] of 255. */
function skyAt(x, y, minute, h, dim) {
  const cloud = Math.max(0, Math.min(1, 1.6 * (minute / 60 - 0.2) + 0.9 * x - 0.3 * y)), arc = Math.exp(-(((y - 0.25 * Math.sin(minute / 7 + h) + 0.3 * x * x) / 0.09) ** 2));
  const grain = 3 * Math.sin(91.7 * x + 47.3 * y + 13.1 * minute) + 2 * Math.sin(211 * x - 133 * y + 7.7 * minute);
  return [22 + 58 * cloud + 11 * arc + grain, 24 + 50 * cloud + 40 * arc + grain, 20 + 38 * cloud + 14 * arc + grain].map((v) => Math.max(0, v * dim));
}
/** An hour's montage: 10 × 6 tiles of 64 × 64, white from the minute `to` on. */
const made = new Map();
function montage(color, h, to = 60, dim = 1) {
  const key = `${color}|${h}|${to}|${dim}`;
  if (made.has(key)) return Object.assign({}, made.get(key));
  const w = 640, H = 384, rgba = new Uint8ClampedArray(4 * w * H).fill(255);
  for (let m = 0; m < to; m++) for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) {
    const i = 4 * ((Math.trunc(m / 10) * 64 + r) * w + (m % 10) * 64 + c), x = (c - 31.5) / 32, y = (r - 31.5) / 32, v = x * x + y * y > 1 ? [0, 0, 0] : skyAt(x, y, m, h, dim);
    for (let q = 0; q < 3; q++) rgba[i + q] = color ? v[q] : v[1];
  }
  const out = { w, h: H, rgba, tileW: 64, tileH: 64 };
  made.set(key, out);
  return Object.assign({}, out);
}
/** A full frame of the same sky, N × N, `per` counts for each of 255. */
function frame(net, site, ms, { per = 40, serial = null } = {}) {
  const N = net === "rego" ? 512 : 256, counts = new Uint16Array(N * N).fill(3000), m = new Date(ms).getUTCMinutes(), h = new Date(ms).getUTCHours();
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const x = (c + 0.5) * 2 / N - 1, y = (r + 0.5) * 2 / N - 1; if (x * x + y * y <= 1) counts[r * N + c] = 3000 + Math.round(per * skyAt(x, y, m, h, 1)[1]); }
  return { width: N, height: N, counts, exposureMs: 2000, serial, start: ms, net, site, minute: ms };
}

(async () => {
  globalThis.fetch = (url) => (/^assets\//.test(url) ? own(url) : Promise.reject(new TypeError("offline")));
  const real = fresh("../js/leo-sky-data.js"), noon = d0 + DAY / 2, lk = {};
  for (const [net, site, ms] of [["themis", "gill", noon], ["trexRGB", "gill", noon], ["smile", "gill", Date.UTC(2024, 11, 1)], ["rego", "gill", noon]]) lk[net] = await real.lookupFor(net, site, ms);
  ok(["themis", "trexRGB", "smile", "rego"].every((n) => lk[n]), "a skymap of GILL's for each kind of camera");
  const cal = await real.regoCal(15649, noon); ok(cal && cal.flat, "a REGO calibration");

  mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });

  /** A page's sky of its own. o: { montage(net, hour ms, code), frame(net, site, ms), verdicts(hour ms), codes, list(day), again(url) }. */
  function page(o = {}) {
    const codes = o.codes || ["gill"], asked = [], D = {
      montageList: (net, ms) => { const day = Math.floor(ms / DAY) * DAY, by = {}; for (const code of codes) { by[code] = {}; for (let h = 0; h < 24; h++) by[code][h] = U(`${net}|${day + h * HOUR}|${code}`); } return o.list ? o.list(day, by) : Promise.resolve(by); },
      rawListing: () => Promise.resolve({ urls: [] }), hurry() {}, montageMiss: () => undefined, montageAgain: () => Promise.resolve(null),
      montage: (url) => { asked.push(url); const [net, h, code] = url.slice(U("").length).split("|"); return Promise.resolve(o.montage ? o.montage(net, +h, code) : montage(COLOR(net), new Date(+h).getUTCHours())); },
      lookupFor: (net) => Promise.resolve(lk[net]), frame: (net, site, ms) => Promise.resolve(o.frame ? o.frame(net, site, ms) : null), frameMiss: () => "notFound",
      regoCal: () => Promise.resolve(cal), cloudHour: (ms) => Promise.resolve(o.verdicts ? o.verdicts(Math.floor(ms / HOUR) * HOUR) : { start: Math.floor(ms / HOUR) * HOUR, verdicts: {} }), stats: () => ({}),
    };
    globalThis.LeoSkyData = D;
    const model = fresh("../js/leo-sky.js").create({ request: () => {} });
    /** Drawn over and over for `wait` ms, as a page does → the last answer of LeoSky.update. */
    const look = async ({ ms, light, line, nets, playing = false, rate = 60, wait = playing ? 250 : 1500, sites = null, nextSites }) => {
      let r = null;
      for (const end = Date.now() + wait; Date.now() < end; await step()) r = model.update({ ms, playing, rate, line, light, nextSites, inView: () => true, sites: sites || codes.map((code, k) => ({ code, nets, lat: 56.38 - k / 10, lon: -94.64 })) });
      return r;
    };
    return { look, asked, model };
  }
  /** How far two answers of LeoSky.update are apart: { px: the most of any pixel, as a share of its camera's full scale, by which camera; same: all else that is drawn or said is the same }. */
  function apart(a, b) {
    const A = a && a.mosaic, B = b && b.mosaic, out = { px: 0, cam: "", why: [] };
    if (!A || !B || !A.cams.length || A.cams.length !== B.cams.length) return { px: 1, cam: "", why: [`cameras: ${A ? A.cams.length : 0} and ${B ? B.cams.length : 0}`] };
    A.cams.forEach((c, k) => {
      const d = B.cams[k], who = `${c.network} ${c.site}`, far = (x, y) => { let most = 0; for (let i = 0; i < x.length; i++) most = Math.max(most, Math.abs(x[i] - y[i])); return most; };
      if (`${d.network} ${d.site}` !== who || c.image.width !== d.image.width) { out.why.push(`${who} beside ${d.network} ${d.site}`); out.px = 1; return; }
      const px = far(c.image.rgba, d.image.rgba) / Math.max(c.fullScale, d.fullScale), free = c.image.free && d.image.free ? far(c.image.free, d.image.free) : !c.image.free === !d.image.free ? 0 : 1;
      if (Math.max(px, free) > out.px) { out.px = Math.max(px, free); out.cam = who; }
      if (far(c.k.flat(), d.k.flat()) > 1e-6) out.why.push(`${who}: its scale, floor or strength`);
      if (c.layer !== d.layer || c.cap !== d.cap || Math.abs(c.fullScale - d.fullScale) > 1e-9 * d.fullScale) out.why.push(`${who}: its layer, cap or full scale`);
    });
    if (JSON.stringify(A.summary) !== JSON.stringify(B.summary)) out.why.push("the summary");
    if (JSON.stringify(a.captions) !== JSON.stringify(b.captions)) out.why.push("the legend");
    return out;
  }
  let worst = 0;
  const same = (a, b, what) => { const d = apart(a, b); worst = Math.max(worst, d.px); ok(d.px < 1e-6 && !d.why.length, `${what}: up to ${(255 * d.px).toFixed(1)} of 255${d.cam ? ` (${d.cam})` : ""}${d.why.length ? `; ${d.why.join("; ")}` : ""}`); };

  // ── the whole pictures and only the light, in one minute ──
  const told = (of) => (h) => ({ start: h, verdicts: of ? Object.fromEntries(["themis:gill", "trexRGB:gill"].map((k) => [k, Array.from({ length: 60 }, (_, m) => of(m))])) : {} });
  const T = 28, VERDICTS = {
    "clear at the minute, cloudy before and after": told((m) => ({ cloudy: Math.abs(m - T) > 2, confidence: 95 })),
    "clear at the minute, cloudy 6 minutes on": told((m) => ({ cloudy: m === T + 6, confidence: 95 })),
    "cloudy at the minute, clear before and after": told((m) => ({ cloudy: Math.abs(m - T) <= 2, confidence: 95 })),
    "clear": told(() => ({ cloudy: false, confidence: 95 })), "cloudy": told(() => ({ cloudy: true, confidence: 95 })), "no verdict": told(null),
  };
  const DARK = d0 + 9 * HOUR + T * MIN + 20e3, MOONLIT = Date.UTC(2023, 2, 7, 6) + T * MIN + 20e3;                     // the Moon down, and full and 35° up, at GILL
  const calibrated = (net, site, ms) => frame(net, site, ms, { serial: 15649 }), KINDS = {
    "a THEMIS tile": { line: "white", nets: ["themis"] }, "a THEMIS full frame": { line: "white", nets: ["themis"], frame },
    "a TREx RGB tile": { line: "color", nets: ["trexRGB"], codes: ["gill", "rank"] }, "a SMILE tile": { line: "color", nets: ["smile"], codes: ["gill", "rank"] },
    "a REGO tile": { line: "red", nets: ["rego"] }, "a REGO full frame in rayleighs": { line: "red", nets: ["rego"], frame: calibrated }, "a REGO full frame without a calibration": { line: "red", nets: ["rego"], frame },
    "All, tiles": { line: "all", nets: null, codes: ["gill", "rank", "tpas"] },
  };
  // (GILL has the verdicts. RANK has none: that is when the whole pictures work out the light of every color camera alone)
  const all = [{ code: "gill", nets: ["trexRGB", "themis"], lat: 56.38, lon: -94.64 }, { code: "rank", nets: ["smile"], lat: 62.8, lon: -92.1 }, { code: "tpas", nets: ["themis"], lat: 53.99, lon: -101.1 }];
  console.log("Only the light, and light that stands still for the hour");
  {
    // made-up skies toward (x, y), each −1 to 1, at a minute → [r, g, b] of 255. A picture of one is read as it is drawn: `at` gives the light of a place, of 255 for full brightness
    const w = 640, H = 384, hourOf = (sky, tag) => { const rgba = new Uint8ClampedArray(4 * w * H).fill(255); for (let m = 0; m < 60; m++) for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) { const i = 4 * ((Math.trunc(m / 10) * 64 + r) * w + (m % 10) * 64 + c), x = (c - 31.5) / 32, y = (r - 31.5) / 32, v = x * x + y * y > 1 ? null : sky(x, y, m), g = 1.5 * Math.sin(91.7 * x + 47.3 * y + 13.1 * m); for (let q = 0; q < 3; q++) rgba[i + q] = v ? v[q] + g : 0; } return { w, h: H, rgba, tileW: 64, tileH: 64, tag }; };
    const bell = (d, wide) => Math.exp(-((d / wide) ** 2)), add = (...all) => all.reduce((a, b) => a.map((v, q) => v + b[q])), of = (k, v) => v.map((x) => k * x), dark = [2, 2, 3];
    const shot = async (sky, { verdicts = null, ms = DARK, code = "pina" } = {}) => {
      const p = page({ codes: [code], montage: (net, h) => hourOf(sky, `${h}`), verdicts: verdicts && ((h) => ({ start: h, verdicts: { [`trexRGB:${code}`]: Array.from({ length: 60 }, (_, m) => verdicts(m)) } })) });
      return async (minute = 0) => {
        const r = await p.look({ ms: ms + minute * MIN, light: true, line: "color", nets: ["trexRGB"] }), cam = r && r.mosaic && r.mosaic.cams[0]; if (!cam) return { at: () => 0, mean: 0, hue: () => [0, 0, 0], other: 0, full: 0 };
        const n = cam.image.width, px = cam.image.rgba, all = SM.drawnAt(cam.image, cam.lookup, cam.drawn), one = [0, 1, 2].map((q) => SM.drawnAt(SM.makeImage(n, n, Float32Array.from(px, (v, i) => (i % 4 === 3 ? v : px[i - (i % 4) + q]))), cam.lookup, { ...cam.drawn, floors: [cam.drawn.floors[q]], color: false, cap: 0 }));
        const place = (x, y) => Math.trunc((y + 1) / 2 * n) * n + Math.trunc((x + 1) / 2 * n), hue = (i) => one.map((f) => 255 * f(i)); let sum = 0, m = 0, other = 0;
        for (let i = 0; i < n * n; i++) { const x = (i % n + 0.5) * 2 / n - 1, y = (Math.trunc(i / n) + 0.5) * 2 / n - 1, v = 255 * all(i); if (x * x + y * y > 0.4 || v !== v) continue; sum += v; m++; const c = hue(i); if (c[1] < 1.05 * Math.max(c[0], c[2])) other = Math.max(other, v); }
        return { at: (x, y) => 255 * all(place(x, y)), hue: (x, y) => hue(place(x, y)), mean: sum / m, other, full: cam.fullScale };
      };
    };
    const one = async (sky, how) => (await shot(sky, how))(0), clear = () => ({ cloudy: false, confidence: 95 }), cloudy = () => ({ cloudy: true, confidence: 95 }), say = (x) => x.toFixed(0);
    const arc = (y, k = 1) => of(k * bell(y + 0.35, 0.11), [20, 60, 26]), lamp = (x, y) => of(Math.hypot(x + 0.42, y - 0.3) < 0.07 ? 1 : 0, [140, 90, 30]);

    { const sky = (x, y) => add(dark, arc(y), lamp(x, y)); for (const [what, verdicts] of [["a clear verdict", clear], ["no verdict", null]]) { const p = await one(sky, { verdicts, code: "gill" }); ok(p.at(0.05, -0.35) > 90 && p.hue(0.05, -0.35)[1] > 1.5 * p.hue(0.05, -0.35)[0], `${what}: a green arc that keeps its place all hour is drawn (${say(p.at(0.05, -0.35))} of 255; PINA, 2025-10-02 06:12 UT)`); ok(p.at(-0.42, 0.3) < 12, `${what}: the amber lamp beside it is not (${say(p.at(-0.42, 0.3))})`); } }
    { // a storm that moves, and an arc that does not: what moves is as bright beside the arc as without it, and nothing burns out
      const storm = (x, y, m) => of(bell(y - 0.3 - 0.25 * Math.sin(m / 3), 0.12), [22, 60, 30]), a = await one((x, y, m) => add(dark, storm(x, y, m)), { verdicts: clear }), b = await one((x, y, m) => add(dark, storm(x, y, m), arc(y, 3)), { verdicts: clear });
      let worst = 0; for (let y = -0.1; y < 0.6; y += 0.05) worst = Math.min(worst, b.at(0, y) - a.at(0, y)); ok(a.mean > 20 && worst > -3, `a storm is as bright beside a still arc as without one (${say(worst)} of 255 at worst; LUCK, 2023-03-24 04:27 UT)`); ok(b.full <= a.full + 1e-6, `and its full brightness is the same (${say(b.full)}, ${say(a.full)})`);
      const h = b.hue(0, -0.35); ok(b.at(0, -0.35) > 90 && h[1] < 254 && h[0] < 0.6 * h[1], `the bright arc keeps its green, and is not white (${h.map(say).join("/")})`); }
    { // a clear sky close to white under the full Moon, where the model of moonlight is off by a third: no patches of color. And a green arc over a moonlit sky as the model has it
      const blobs = (x, y) => add([186, 212, 214], of(bell(Math.hypot(x, y + 0.35), 0.25), [-20, 32, 20]), of(bell(Math.hypot(x + 0.35, y - 0.1), 0.2), [-56, 34, 30])), p = await one(blobs, { verdicts: clear, ms: MOONLIT, code: "gill" });
      ok(p.mean < 0.5 && p.at(0, -0.35) < 3 && p.at(-0.35, 0.1) < 3, `a near-white clear sky under a full Moon has no patches of color (${say(p.at(0, -0.35))}, ${say(p.at(-0.35, 0.1))}, mean ${p.mean.toFixed(1)}; GILL, 2025-03-13 07:10 UT)`);
      const q = await one((x, y) => add([48, 105, 170], arc(y, 1.5)), { verdicts: clear, ms: MOONLIT, code: "gill" }); ok(q.at(0.05, -0.35) > 25 && q.other < 8, `a still green arc under the same Moon is drawn (${say(q.at(0.05, -0.35))}), and nothing of another color (${say(q.other)})`); }
    { // the verdict turns from cloudy to clear: a sky of still orange light comes in by degrees, at a camera whose clear sky is black
      const turn = await shot((x, y) => [44, 34, 14], { verdicts: (m) => (m < T ? cloudy() : clear()) }), means = []; for (let m = -6; m <= 8; m++) means.push((await turn(m)).mean);
      const most = Math.max(...means), step1 = Math.max(...means.slice(1).map((v, k) => Math.abs(v - means[k]))); ok(means[0] < 0.05 * most && most > 20, `still light under a cloudy verdict stays out, and is there under a clear one (${say(means[0])} to ${say(most)})`); ok(step1 < 0.35 * most, `it comes by degrees with the verdicts, at most ${say(step1)} of ${say(most)} in a minute (LUCK, 2026-01-20 08:35 UT)`);
      const sure = (await one((x, y) => add(dark, arc(y)), { verdicts: clear })).at(0.05, -0.35), half = (await one((x, y) => add(dark, arc(y)), { verdicts: (m) => (Math.trunc(m / 2) % 2 ? cloudy() : clear()) })).at(0.05, -0.35), [none, unsure] = await Promise.all([95, 60].map(async (confidence) => (await one((x, y) => add(dark, arc(y)), { verdicts: () => ({ cloudy: true, confidence }) })).at(0.05, -0.35)));
      ok(half < 0.45 * sure && half > 0.1 * sure && none < 0.05 * sure && unsure < 0.05 * sure, `a green arc under verdicts of clear, half of them cloudy, cloudy, and cloudy with 60 % confidence: ${say(sure)}, ${say(half)}, ${say(none)}, ${say(unsure)} (ATHA, 2025-01-01 05:05 UT)`); }
    { // no verdict: still green light all over the sky may be cloud, unless there are stars. An arc is not
      const even = (x, y) => [16, 34, 18], la = lk.trexRGB.siteLatDeg * Math.PI / 180, spots = Array.from({ length: 60 }, (_, m) => { const lst = (280.46061837 + 360.98564736629 * ((Math.floor(DARK / HOUR) * HOUR + m * MIN) / DAY - 10957.5) + lk.trexRGB.siteLonDeg) * Math.PI / 180, on = new Map(); for (const [ra, dec] of SM.STARS) { const h = lst - ra * Math.PI / 12, d = dec * Math.PI / 180, up = Math.sin(la) * Math.sin(d) + Math.cos(la) * Math.cos(d) * Math.cos(h), at = up > 0.42 && SM.frameAt(lk.trexRGB, [-Math.cos(d) * Math.sin(h), Math.sin(d) * Math.cos(la) - Math.cos(d) * Math.cos(h) * Math.sin(la), up]); if (at) on.set(`${Math.floor(at.u * 64)} ${Math.floor(at.v * 64)}`, 60); } return on; });
      const starry = (x, y, m) => { const k = spots[m].get(`${Math.round(32 * x + 31.5)} ${Math.round(32 * y + 31.5)}`) || 0; return even(x, y).map((v) => v + k); }, veil = await one(even), sky = await one(starry), known = await one(even, { verdicts: clear }), band = await one((x, y) => add(dark, arc(y, 0.5)));
      ok(veil.mean < 0.4 * known.mean, `without a verdict, still green over the whole sky is drawn dim: ${say(veil.mean)}, and ${say(known.mean)} once it is called clear (GILL, 2025-11-02 08:28 UT)`); ok(sky.mean > 0.8 * known.mean, `with stars in it, as bright (${say(sky.mean)})`); ok(band.at(0.05, -0.35) > 60, `an arc no brighter than that light is drawn in full (${say(band.at(0.05, -0.35))})`); }
    { // an arc that stood still for most of the hour and has left, or is still to come: a minute whose own picture does not hold it does not show it, with a verdict or without
      for (const [what, verdicts] of [["a clear verdict", clear], ["no verdict", null]]) for (const [when, on, near, off] of [["left", (m) => m < 57, 56, 57], ["is still to come", (m) => m > 2, 3, 1]]) {
        const see = await shot((x, y, m) => add(dark, on(m) ? arc(y) : [0, 0, 0]), { verdicts, code: "rabb" }), a = (await see(near - T)).at(0.05, -0.35), b = (await see(off - T)).at(0.05, -0.35);
        ok(a > 90 && b < 12, `${what}: a still arc at minute ${near} (${say(a)}), and at minute ${off}, when it ${when}, none (${say(b)} of 255)`); } }
    { // over a sky that is dimly lit itself, too: in the arc's place the hour holds the arc's color, and the minute no more than that sky
      const place = (s, m) => s(m - T).then((p) => p.at(0.05, -0.35)), haze = [["dim blue-green", [20, 26, 27]], ["gray", [28, 28, 28]], ["dim bluish", [33, 45, 42]]];
      for (const [name, sky] of haze) for (const [what, verdicts] of [["a clear verdict", clear], ["no verdict", null]]) for (const [when, on, near, off] of [["left", (m) => m < 57, 56, 57], ["is still to come", (m) => m > 2, 3, 1]]) {
        const see = await shot((x, y, m) => add(sky, on(m) ? of(1.4, arc(y)) : [0, 0, 0]), { verdicts, code: "gill" }), a = await place(see, near), b = await place(see, off), none = await place(await shot(() => sky, { verdicts, code: "gill" }), off);
        ok(a > 60 && b < none + 8, `${what}, a ${name} sky: a still arc at minute ${near} (${say(a)}), and at minute ${off}, when it ${when}, no more than without it (${say(b)}, ${say(none)}; FSMI, 2021-11-04 06:57 UT)`); }
      const red = await shot((x, y, m) => add([26, 26, 28], m < 57 ? of(bell(y + 0.35, 0.2), [90, 14, 20]) : [0, 0, 0]), { code: "gill" }), r0 = await place(red, 56), r1 = await place(red, 57); ok(r0 > 40 && r1 < 8, `deep red that has left a gray sky is not drawn either (${say(r0)}, then ${say(r1)})`);
      // and what is still there stays: an arc at half its light, and one with light of another color moving over it
      const half = await shot((x, y, m) => add([20, 26, 27], of(m < 56 ? 1.4 : 0.7, arc(y))), { code: "gill" }), whole = await place(half, 50), left = await place(half, 57); ok(left > 0.4 * whole, `a still arc that is down to half its light is drawn as that (${say(whole)}, then ${say(left)})`);
      const over = await shot((x, y, m) => add(dark, arc(y), m === 57 ? of(bell(y + 0.35, 0.2), [70, 20, 40]) : [0, 0, 0]), { code: "gill" }), before = await place(over, 50), under = await place(over, 57); ok(under > before, `and one is not lost where red light comes over it (${say(before)}, then ${say(under)})`); }
    { // deep red that stands still, with and without the verdict of clear
      const red = (x, y) => add(dark, of(bell(y + 0.2, 0.3), [90, 16, 22])), a = await one(red, { code: "gill" }), b = await one(red, { verdicts: clear, code: "gill" }); ok(a.at(0, -0.2) > 40 && b.at(0, -0.2) > 0.8 * a.at(0, -0.2), `deep red is there without a verdict (${say(a.at(0, -0.2))}), and does not go when the sky is called clear (${say(b.at(0, -0.2))})`); }
    { // gray pictures: an arc by its shape
      const gray = (x, y) => [20 + 110 * bell(y + 0.42, 0.11) + (Math.hypot(x + 0.45, y - 0.35) < 0.06 ? 200 : 0)], full = (net, site, ms) => { const f = frame(net, site, ms), N = f.width; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const x = (c + 0.5) * 2 / N - 1, y = (r + 0.5) * 2 / N - 1; if (x * x + y * y <= 1) f.counts[r * N + c] = 3000 + Math.round(20 * gray(x, y)[0]); } return f; };
      const seen = async (verdicts) => { const r = await page({ montage: () => hourOf((x, y) => [0, 0, 0].fill(gray(x, y)[0]), "g"), frame: full, verdicts }).look({ ms: DARK, light: true, line: "white", nets: ["themis"] }), cam = r.mosaic.cams[0], n = cam.image.width, at = SM.drawnAt(cam.image, cam.lookup, cam.drawn), v = (x, y) => { let most = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const u = at((Math.trunc((y + 1) / 2 * n) + b) * n + Math.trunc((x + 1) / 2 * n) + a); if (u > most) most = u; } return 255 * most; }; return { cam, n, v }; };   // (a frame's pixels are finer than its lookup)
      const { cam, n, v } = await seen(VERDICTS.clear), open = await seen(null);
      ok(open.v(0.05, -0.42) < 0.2 * v(0.05, -0.42) && fs.readFileSync(path.join(TOP, "app.html"), "utf8").includes("Without a verdict, a still arc in a THEMIS picture can be left out too."), `without a verdict it is left out (${say(open.v(0.05, -0.42))}), and "Only the light" in About the data says so (issue 27)`);
      const bulb = cam.image.rgba[4 * (Math.trunc(0.675 * n) * n + Math.trunc(0.275 * n))]; ok(v(0.05, -0.42) > 90, `a THEMIS full frame: a gray arc that keeps its place is drawn (${say(v(0.05, -0.42))})`); ok(bulb < 0.45 * 4000, `and most of a lamp is not (${say(bulb)} of 4000 counts)`); }
    { // the glow of a town at one side of the sky has the shape of an arc too: long, smooth, steady, and darker on both sides
      const glow = (x, y) => 20 + 110 * Math.exp(-(((x - 0.62) / 0.13) ** 2 + (y / 0.36) ** 2)), full = (net, site, ms) => { const f = frame(net, site, ms), N = f.width; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const x = (c + 0.5) * 2 / N - 1, y = (r + 0.5) * 2 / N - 1; if (x * x + y * y <= 1) f.counts[r * N + c] = 3000 + Math.round(20 * glow(x, y)); } return f; };
      const r = await page({ montage: () => hourOf((x, y) => [0, 0, 0].fill(glow(x, y)), "t"), frame: full, verdicts: VERDICTS.clear }).look({ ms: DARK, light: true, line: "white", nets: ["themis"] }), cam = r.mosaic.cams[0], n = cam.image.width, at = SM.drawnAt(cam.image, cam.lookup, cam.drawn); let most = 0; for (let i = 0; i < n * n; i++) { const u = at(i); if (u > most) most = u; }
      ok(most < 0.05, `a town's glow at one side of the sky is not drawn as an arc (${say(255 * most)} of 255; GBAY, 2011-02-03 06:28 UT)`); }
  }
  console.log("The whole pictures, then only the light, in the same minute, beside a page that never drew the other");
  {
    for (const [kind, o] of Object.entries(KINDS)) for (const [sky, verdicts] of Object.entries(VERDICTS)) for (const playing of o.frame ? [false] : [true, false]) for (const ms of [DARK, MOONLIT]) {
      if (ms === MOONLIT && (playing || !/^clear at|^no/.test(sky))) continue;
      {
        const of = { ms, line: o.line, nets: o.nets, sites: o.nets ? null : all, playing }, at = page({ ...o, verdicts }), whole = page({ ...o, verdicts }), lit = page({ ...o, verdicts }), what = `${kind}, ${playing ? "playing" : "at rest"}, ${sky}${ms === MOONLIT ? ", a full Moon up" : ""}`;
        const w = await whole.look({ ...of, light: false }), l = await lit.look({ ...of, light: true }); await at.look({ ...of, light: false });
        ok(w.mosaic && w.mosaic.cams.length === (o.codes || [1]).length && l.mosaic && l.mosaic.cams.length === w.mosaic.cams.length && !!w.mosaic.summary.raw === !!o.frame, `${what}: drawn (${w.mosaic ? w.mosaic.cams.length : 0})`);
        const l2 = await at.look({ ...of, light: true, wait: playing ? 100 : 700 }), w2 = await at.look({ ...of, light: false, wait: 100 });
        same(l2, l, `${what}: only the light, switched on`); same(w2, w, `${what}: the whole picture, switched back`);
      }
    }
  }

  const pixels = (a, b, what) => { const d = apart(a, b); ok(d.px < 1e-6, `${what}: up to ${(255 * d.px).toFixed(1)} of 255`); };
  console.log("An hour's file that comes in after the light of its frame was drawn without it");
  {
    // a sky too dark for its frame to say what the tiles' grays stand for: the frame's light is judged by the tiles all the same (S.hourSigns)
    const faint = (net, site, ms) => frame(net, site, ms, { per: 0.12 }), of = { ms: DARK, line: "white", nets: ["themis"], light: true, wait: 7000 };
    const late = page({ frame: faint, montage: (net, h) => new Promise((r) => setTimeout(() => r(montage(false, new Date(h).getUTCHours())), 4500)) }), early = await late.look({ ...of, wait: 4200 });
    ok(early.mosaic && early.mosaic.cams.length === 1 && early.mosaic.summary.raw === 1, "the frame drawn alone after 2.5 s"); same(await late.look(of), await page({ frame: faint }).look(of), "and once the hour's file is in");
  }
  console.log("The scale of THEMIS's grays in the next hour, measured while the timeline plays into it");
  {
    // the next hour's sky is brighter in counts than the same grays are in this one, which its first full frame tells
    let came; const awaited = new Promise((r) => { came = r; }), bright = (wait) => async (net, site, ms) => { const next = new Date(ms).getUTCHours() === 10; if (next) await wait; return frame(net, site, ms, { per: next ? 160 : 40 }); };
    const of = { ms: d0 + 9 * HOUR + 58 * MIN + 20e3, line: "white", nets: ["themis"], playing: true, rate: 600, light: true }, late = page({ frame: bright(awaited) }), soon = page({ frame: bright(null) });
    for (const p of [late, soon]) for (const m of [43, 50]) await p.look({ ...of, ms: d0 + 9 * HOUR + m * MIN + 20e3, wait: 400 });
    const first = await late.look(of); came(); const a = await late.look(of), b = await soon.look(of), by = apart(first, a).px;
    ok(first.mosaic && first.mosaic.cams.length === 1 && by > 0.002, `09:58: another picture once the next hour's frame is in (${(255 * by).toFixed(1)} of 255)`); pixels(a, b, "and it is the one of a page that had it before");
  }
  console.log("An hour's file that was let go, and has grown when it is fetched again");
  {
    const codes = ["gill", ...Array.from({ length: 23 }, (_, k) => `s${String(k).padStart(2, "0")}`)], at = d0 + 5 * HOUR + 30 * MIN + 20e3;
    const around = async (p, line, nets) => { for (const h of [7, 8, 9, 10]) await p.look({ ms: d0 + h * HOUR + 5 * MIN, line, nets, playing: true, light: false }); };
    let to = 20; const color = page({ codes, montage: (net, h, code) => (code === "gill" && new Date(h).getUTCHours() === 5 ? { ...montage(true, 5, to), tag: `${to}` } : { ...montage(true, 5, 9), tag: "9" }) }), of = { ms: at, line: "color", nets: ["trexRGB"], playing: true, light: false };
    const drew = (r) => !!(r.mosaic && r.mosaic.cams.some((c) => c.site === "gill"));
    ok(!drew(await color.look(of)), "a color camera's file ends at 05:19: nothing of it at 05:30"); await around(color, "color", ["trexRGB"]); to = 40;
    const n = color.asked.length; ok(drew(await color.look(of)) && color.asked.length > n, "fetched again, to 05:39: drawn at 05:30");
    // UCalgary ranks the grays of an hour as a whole: written anew, the same sky has others
    let dim = 1; const grays = () => page({ codes, frame: (net, site, ms) => (site === "gill" ? frame(net, site, ms) : null), montage: (net, h, code) => (code === "gill" && new Date(h).getUTCHours() === 5 ? { ...montage(false, 5, 60, dim), tag: `${dim}` } : { ...montage(false, 5, 9), tag: "9" }) });
    const white = grays(), w = { ...of, line: "white", nets: ["themis"], wait: 600 }, gill = (r) => ({ ...r, mosaic: r.mosaic && { ...r.mosaic, cams: r.mosaic.cams.filter((c) => c.site === "gill") } });
    await white.look(w); await around(white, "white", ["themis"]); dim = 0.55; pixels(gill(await white.look(w)), gill(await grays().look(w)), "a THEMIS camera's file, written anew with other grays for the same sky");
  }
  console.log("The last picture of a day, held past 00 UT while the next day's list is awaited");
  {
    const list = (day, by) => (day === d1 ? new Promise(() => {}) : Promise.resolve(by)), of = { line: "color", nets: ["trexRGB"], playing: true };
    for (const light of [false, true]) {
      const p = page({ list }); await p.look({ ...of, ms: d1 - 40e3, light, nextSites: [{ code: "gill", nets: ["trexRGB"], lat: 56.38, lon: -94.64 }] });
      const on = await p.look({ ...of, ms: d1 + 30e3, light, wait: 50 }), other = await p.look({ ...of, ms: d1 + 40e3, light: !light, wait: 50 }), back = await p.look({ ...of, ms: d1 + 50e3, light, wait: 50 }), n = (r) => (r.mosaic ? r.mosaic.cams.length : 0);
      ok(n(on) === 1 && on.mosaic.summary.light === light, `${light ? "only the light" : "the whole picture"}: held at 00:00:30`); ok(!n(other) || other.mosaic.summary.light === !light, "switched meanwhile: it is not drawn as the other kind"); eq(n(back), 1, "switched back: held again");
    }
  }
  console.log("A camera's own list of an hour's files, where UCalgary answers for no hour as a whole");
  {
    const D = fresh("../js/leo-sky-data.js"), ask = async (ms, passes) => { let r; const p = D.frame("themis", "gill", ms).then((f) => { r = f; }); for (let k = 0; k < passes && r === undefined; k++) await step(200); await p; };
    let lists = 0; globalThis.fetch = (url) => { if (!/site_uid=/.test(url)) return Promise.resolve(new Response("no", { status: 500 })); lists++; return Promise.resolve(new Response('{"urls":[]}', { status: 200 })); };
    const now = Date.now(); await ask(now - 10 * MIN, 60); eq(lists, 1, "the running hour: the camera's own list asked for"); await ask(now - 10 * MIN, 60); eq(lists, 1, "and kept for five minutes");
    for (let k = 0; k < 31; k++) await step(10e3); await ask(now - 10 * MIN, 60); eq(lists, 2, "then asked for again: the hour goes on");
    lists = 0; const settled = now - 100 * DAY; await ask(settled, 60); for (let k = 0; k < 200; k++) await step(10e3); await ask(settled, 60); eq(lists, 1, "an hour long over: asked for once");
  }

  console.log("…and that list, once in hand, when a newer one does not come");
  {
    const D = fresh("../js/leo-sky-data.js"), now = Date.now(), minute = (k) => Math.floor(now / MIN) * MIN - k * MIN, two = (n) => String(n).padStart(2, "0");
    const name = (ms) => { const d = new Date(ms), y = `${d.getUTCFullYear()}`, m = two(d.getUTCMonth() + 1), a = two(d.getUTCDate()), h = two(d.getUTCHours()), n = two(d.getUTCMinutes()); return `https://data.phys.ucalgary.ca/sort_by_project/THEMIS/asi/stream0/${y}/${m}/${a}/gill_themis19/ut${h}/${y}${m}${a}_${h}${n}_gill_themis19_full.pgm.gz`; };
    const at = minute(new Date(now).getUTCMinutes() > 12 ? 10 : new Date(now).getUTCMinutes()), ask = async (ms, passes) => { let r; const p = D.frame("themis", "gill", ms).then((f) => { r = f; }); for (let k = 0; k < passes && r === undefined; k++) await step(200); await p; };
    let up = true, lists = 0; const files = []; globalThis.fetch = (url) => {
      if (!/ucalgary\.ca\/sort_by_project/.test(url)) { if (!/site_uid=/.test(url)) return Promise.resolve(new Response("no", { status: 500 })); lists++; return Promise.resolve(up ? new Response(JSON.stringify({ urls: [name(at)] }), { status: 200 }) : new Response("no", { status: 500 })); }
      files.push(url); return Promise.resolve(new Response("gone", { status: 404 }));
    };
    await ask(at + MIN, 60); eq(lists, 1, "the camera's own list came"); eq(files.length, 0, "it does not name this minute: no file asked for"); up = false;
    for (let k = 0; k < 31; k++) await step(10e3);
    await ask(at, 60); eq(lists, 3, "asked for again, twice, and refused"); eq(files.join(), name(at), "a file that the last list names is asked for");
    await ask(at + 2 * MIN, 60); eq(files.length, 1, "a minute it does not name is not asked for"); eq(D.frameMiss("themis", "gill", at + 2 * MIN), "transient", "and is not said to be missing");
  }

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log(`  FAIL ${e && e.stack}`); console.log(`\n${passes} passed, ${fails + 1} failed`); process.exit(1); });

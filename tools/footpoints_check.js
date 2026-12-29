#!/usr/bin/env node
/* The spacecraft's field lines, footpoints and their tracks on the HSO screen (js/hsoview.js, js/fieldlines.js) depend on the time shown, the
 * wind shown and the field model, and not on how the reader got there; so do the faint outlines of the magnetopause one and two hours before; and the
 * present's wind counts once it has reached the nose. The real view
 * runs here on a page of its own, on the demo's archived scene (assets/data/hso: 16 October 2015, 11:00 to 15:00 UTC, when MMS skims the
 * magnetopause), and what it tells the canvas is written down: a route (played, stepped, jumped, a wind or a Kp or an answer that comes late) has
 * to end on the same picture as a page opened there. No network.
 *
 *   node tools/footpoints_check.js [another copy of the site]        about a minute
 *
 * The four cases of the audit of 2026-12-24 (played forward against jumped to, and a wind replaced, for the lines and for the tracks) are the first ones.
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const TOP = path.resolve((require.main === module && process.argv[2]) || process.env.SITE || path.join(__dirname, "..")), read = (f) => fs.readFileSync(path.join(TOP, f));
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log("FAIL", what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);

// ───────────────────────── the page ─────────────────────────
const SCRIPTS = ["igrf14", "fieldlines", "heliosphere", "omni", "scene-names", "scene-shell", "scene-paths", "globe-light", "zoomthrough", "zoomview", "hsoview"].map(f => new vm.Script(read(`js/${f}.js`).toString(), { filename: `js/${f}.js` }));
const HSO = "assets/data/hso/", M = JSON.parse(read(HSO + "manifest.json")), T0 = Date.parse(M.event.t0), SCENE = read(HSO + "scene.json").toString();
const DEMO = { orbit: {}, omni: {} };
{ const dat = read(HSO + "context.bin"); for (const [k, v] of Object.entries(M.context.arrays)) { const [g, p] = k.split("."); DEMO[g][p] = Float32Array.from({ length: v.count }, (_, i) => dat.readFloatLE(v.offset + i * 4)); } }
const W = 520, H = 400;
const sec = (hms) => (Date.parse(`2015-10-16T${hms}Z`) - T0) / 1000, hms = (t) => new Date(T0 + t * 1000).toISOString().slice(11, 19);

// A trace is a pure function of the seed, the time, the frame and Kp: each is worked out once for all the pages of this check, and every one asked for is counted.
const memo = new Map();
/** A page with the view open on it. wind: its solar wind (see `wind` below); kp, scene, orbit: the scene's, where not the demo's; still: reduced motion. */
function page({ wind = hro(), kp, scene, orbit = DEMO.orbit, still = false } = {}) {
  const S = JSON.parse(SCENE), on = {}, frames = [], box = [], made = [], own = [], clock = { t: 1e6 };
  if (kp !== undefined) S.kp = kp;
  if (scene) scene(S);
  let ops = [], w = null;
  const context = (rec) => {
    const st = { dash: "" }; let cur = [];
    const n1 = (x) => (Math.round(x * 100) / 100 || 0), say = {
      beginPath() { cur = []; }, moveTo(x, y) { cur.push(`M${n1(x)},${n1(y)}`); }, lineTo(x, y) { cur.push(`L${n1(x)},${n1(y)}`); }, arc(x, y, r) { cur.push(`A${n1(x)},${n1(y)},${n1(r)}`); },
      quadraticCurveTo(a, b, x, y) { cur.push(`Q${n1(a)},${n1(b)},${n1(x)},${n1(y)}`); }, closePath() { cur.push("Z"); }, setLineDash(d) { st.dash = d.join(); },
      stroke() { ops.push({ kind: "stroke", style: String(st.strokeStyle), width: st.lineWidth, dash: st.dash, path: cur.join("") }); }, fill() { ops.push({ kind: "fill", style: String(st.fillStyle), path: cur.join("") }); } };
    const other = { measureText: (s) => ({ width: 5 * String(s).length }), createImageData: (a, b) => ({ data: new Uint8ClampedArray(4 * a * b) }), getImageData: (x, y, a, b) => ({ data: new Uint8ClampedArray(4 * a * b) }) };
    const gradient = (...a) => { const s = [a.map(n1).join()]; return { addColorStop(o, c) { s.push(`${o} ${c}`); }, toString: () => `gradient ${s.join("; ")}` }; };
    return new Proxy(st, { get: (t, k) => (k in t ? t[k] : rec && say[k] ? say[k] : other[k] || (/Gradient$/.test(String(k)) ? gradient : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  };
  const element = (rec = false) => {
    const heard = {}, c = context(rec), names = new Set();
    return { style: { setProperty() {} }, dataset: {}, hidden: false, innerHTML: "", innerText: "", textContent: "", title: "", width: 0, height: 0, clientWidth: W, clientHeight: H, offsetWidth: 200, offsetHeight: 100, heard,
      classList: { add: (...x) => x.forEach(y => names.add(y)), remove: (...x) => x.forEach(y => names.delete(y)), contains: (x) => names.has(x), toggle() {} }, addEventListener: (t, f) => (heard[t] = heard[t] || []).push(f), removeEventListener() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }), getContext: () => c, querySelector: () => element(), querySelectorAll: () => [], appendChild() {}, append() {}, after() {}, setAttribute() {}, setPointerCapture() {}, releasePointerCapture() {}, contains: () => false, remove() {} };
  };
  class Worker { constructor() { w = this; } postMessage(m) { box.push(m); } }
  const win = { console, Event, CustomEvent, URL, Worker, Image: class {}, ResizeObserver: class { observe() {} }, devicePixelRatio: 1, screen: { width: 1440, height: 900 }, navigator: {}, location: { search: "", hash: "", href: "http://localhost/" }, StageWait: { pixels: () => new Promise(() => {}) },
    document: { body: { dataset: {}, classList: { contains: () => false } }, documentElement: {}, activeElement: null, visibilityState: "visible", createElement: () => { const e = element(); made.push(e); return e; }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} },
    addEventListener: (k, f) => (on[k] = on[k] || []).push(f), removeEventListener() {}, dispatchEvent: (e) => { for (const f of on[e.type] || []) f(e); return true; }, matchMedia: () => ({ matches: still, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} },
    requestAnimationFrame: (f) => frames.push(f), cancelAnimationFrame() {}, performance: { now: () => clock.t }, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, fetch: () => new Promise(() => {}) };
  win.window = win.globalThis = win.self = win;
  vm.createContext(win);
  for (const s of SCRIPTS) s.runInContext(win);
  const FL = win.FieldLines, make = FL.makeField, trace = FL.trace;
  FL.makeField = (ms, geo, kp) => Object.assign(make(ms, geo, kp), { of: `${ms}|${geo}|${FL.kpLevel(kp)}` });
  FL.trace = (F, gse, line) => { const k = `${F.of}|${gse}|${!!line}`; own.push(k); if (!memo.has(k)) memo.set(k, JSON.stringify(trace(F, gse, line))); return JSON.parse(memo.get(k)); };
  const canvas = element(true), parts = {}, root = Object.assign(element(), { querySelector: (s) => (s === "canvas" ? canvas : parts[s] || (parts[s] = element())) }), omni = wind(win.Omni);
  const v = win.HSOView({ root, S, stars: new ArrayBuffer(10), orbit, omni, sun: null, epochMs: (s) => T0 + s * 1000, clock: hms, stamp: hms, feet: { epoch: (s) => T0 + s * 1000, worker: "x" } });
  const P = { v, S, omni, clock, box, own, canvas, win, Omni: win.Omni, key: () => parts["#scene-key"],
    /** One frame, `ms` after the last. */
    paint(ms = 0) { clock.t += ms; ops = []; v.redraw(); for (const f of frames.splice(0)) f(clock.t); return ops; },
    /** The worker's answers to the first n messages waiting, worked out as js/fieldlines.js does it in the worker (section 6 runs that one itself). */
    answer(n = box.length) {
      for (const m of box.splice(0, n)) {
        const results = {};
        for (const j of m.jobs) {
          if (j.ref) { results[j.key] = { ref: [{ topology: "closed", line: [[1, 0, 0], [j.kp, j.ms % 1e7 / 1e6, 5], [-1, 0, 0]], winds: false }], model: "" }; continue; }   // (a line that says which field and minute it is of)
          const F = FL.makeField(j.ms, j.geo, j.kp), lines = {}, n0 = own.length;
          for (const s of j.seeds) lines[s.id] = FL.trace(F, s.gse);
          own.length = n0; results[j.key] = { lines, model: F.model };
        }
        w.onmessage({ data: { id: m.id, results } });
      }
    },
    /** The picture once everything has come and nothing moves any more. */
    still() { for (let k = 0; k < 40; k++) { paint2(); if (box.length) P.answer(); else if (!frames.length && k > 1) break; } ops = []; return P.paint(); },
    at(t) { v.setTime(t); return P; }, tell(k) { win.dispatchEvent(new win.Event(k)); return P; },
    card: () => made.find(e => e.className === "craft-card"), hover: () => parts[".hso-card"] };
  const paint2 = () => P.paint(400);                         // (the names slide to their places over some frames)
  return P;
}

// ── the winds: the demo's minutes as OMNI's HRO or HRO2, thinned, made denser or shifted; none; and the same as arrivals at the nose, as the present gives them ──
const make = (dense = 1, keep = () => true, shift = 0) => { const D = DEMO.omni, i = Array.from(D.t.keys()).filter(keep), of = (a, f = (x) => x) => Float32Array.from(i, k => f(a[k])); return { t: of(D.t), b: of(D.b), bx: of(D.bx || new Float32Array(D.t.length)), by: of(D.by), bz: of(D.bz, x => x + shift), v: of(D.v), n: of(D.n, x => x * dense) }; };
const set = (Om, D) => D && { params: Om.HRO.params.slice(0, 6), rows: Array.from(D.t, (t, i) => [T0 + t * 1000, D.b[i], D.bx[i], D.by[i], D.bz[i], D.v[i], D.n[i]]) };
/** Minutes as OMNI's HRO alone, or with HRO2's before them, as js/omni.js reads and joins them. */
const archive = (Om, D, D2 = null) => Om.forView(Om.join(set(Om, D2), set(Om, D)), T0);
function hro(...a) { return (Om) => archive(Om, make(...a)); }
const both = (Om) => archive(Om, make(), make(1.4, i => i % 7 !== 0, -1.5)), none = (Om) => archive(Om, null);
const noaa = (dense = 1) => () => ({ ...make(dense), arrives: true });
/** A steady wind of `dp` nPa, Bz −5 nT, as the present's. */
const steady = (dp) => ({ t: [0, 3600], b: [6, 6], bx: [0, 0], by: [1, 1], bz: [-5, -5], v: [400, 400], n: [dp / 0.32, dp / 0.32] });

// ── what is on a picture ──
const MMS = "rgba(235,235,235,", mmsLine = (o) => o.some(x => x.kind === "stroke" && x.width === 1.3 && x.style.startsWith(MMS));
const mmsTrack = (o) => o.filter(x => x.kind === "stroke" && x.style.startsWith(MMS) && (x.dash === "2.5,3" || x.dash === "4,3")).map(x => x.path).join();
/** What one picture has and the other lacks, words aside. */
function differ(a, b) {
  const n = new Map(), key = (x) => `${x.kind} ${x.style} ${x.width || ""} ${x.dash || ""} ${x.path}`, out = [];
  for (const x of b) n.set(key(x), (n.get(key(x)) || 0) + 1);
  for (const x of a) { const k = key(x), c = n.get(k) || 0; if (c) n.set(k, c - 1); else out.push(`+ ${k.slice(0, 90)}`); }
  for (const [k, c] of n) if (c) out.push(`− ${k.slice(0, 90)}`);
  return out;
}
const fresh = new Map();
/** The picture of a page opened at t with these inputs; kept for the next route that ends there. */
function opened(t, rung, model, how = {}, name = "") {
  const k = `${t}|${rung}|${model}|${name}`;
  if (!fresh.has(k)) { const { after, ...o } = how, p = page(o); p.v.setRung(rung); p.v.setFieldModel(model); if (after) after(p); fresh.set(k, p.at(t).still()); }
  return fresh.get(k);
}
function same(p, t, rung, model, what, how, name) { const d = differ(p.at(t).still(), opened(t, rung, model, how, name)); ok(!d.length, `${what} (${rung}, ${model}) at ${hms(t)}: ${d.length} strokes differ from a page opened there, ${d.slice(0, 3).join(" | ")}`); }

module.exports = { page, hro, noaa, both, none, steady, sec, hms, mmsLine, mmsTrack, differ, opened, DEMO, T0 };
if (require.main !== module) return;
const VIEWS = [["mag", "t89"], ["mag", "igrf"], ["leo", "t89"], ["leo", "igrf"]];
const on = (rung, model, how) => { const p = page(how); p.v.setRung(rung); p.v.setFieldModel(model); return p; };
const asked = (p) => p.box.flatMap(m => m.jobs.flatMap(j => (j.seeds || []).map(s => `${j.ms}|${s.gse}`)));   // the lines the worker is asked for
const alone = (S) => { S.themis = []; S.fleet = []; };      // MMS and nothing else: long plays are quick, and a line is MMS's

// ───────────────────────── 1. the audit's four cases ─────────────────────────
{
  const a = sec("12:12:45"), b = sec("12:13:15"), p = on("mag", "t89", { scene: alone });
  const before = mmsLine(p.at(a).paint()), played = mmsLine(p.at(b).paint());
  eq([before, played, mmsLine(opened(b, "mag", "t89", { scene: alone }, "alone"))], [false, true, true], "12:12:45 to 12:13:15, one minute's line: MMS has it after the wind has moved the boundary out over it, played as opened");
  eq(mmsLine(p.at(a).paint()), false, "and back at 12:12:45 it has none");
}
{
  const p = on("leo", "t89", { scene: alone }), at = `${T0 + sec("12:10:00") * 1000}|`, of = (l) => l.filter(x => x.startsWith(at));
  p.at(sec("12:12:15")).paint(); const first = of(asked(p)); p.at(sec("12:13:15")).paint();
  const q = on("leo", "t89", { scene: alone }); q.at(sec("12:13:15")).paint();
  eq([first.length, of(asked(p)).length, of(asked(q)).length], [0, 1, 1], "the 12:10 sample of the track, outside at 12:12:15 and inside at 12:13:15, is asked for then");
}
// MMS held at 10 R_E on the Sun–Earth line; the wind at one and the same minute goes from 8 nPa (the magnetopause at 7.9 R_E) to 1 nPa (10.9)
const NOSE = { orbit: { t: Float32Array.from({ length: 481 }, (_, i) => -7200 + 60 * i), r: Float32Array.from({ length: 3 * 481 }, (_, i) => (i % 3 ? 0 : 10)) }, scene: alone };
for (const [rung, what, seen] of [["mag", "its line is drawn", (p) => mmsLine(p.paint())], ["leo", "the track's sample is asked for", (p) => { p.paint(); return asked(p).includes(`${T0}|10,0,0`); }]]) {
  const p = on(rung, "t89", { ...NOSE, wind: () => steady(8) }), dense = seen(p.at(0));
  p.v.setWind(steady(1)); const thin = seen(p);
  p.still(); p.v.setWind(steady(8)); const o = p.still();
  eq([dense, thin, mmsLine(o) || !!mmsTrack(o)], [false, true, false], `another wind for the same minute: ${what} once the craft is inside, and nothing of it is left when it is outside again`);
}

// MMS's orbit ends at 58 minutes: no line and no sample of the track is traced from a place it was only held at (issue 12: until 2026-12-28 for 150 s more)
{
  const last = 3480, orbit = { t: NOSE.orbit.t.filter(t => t <= last), r: NOSE.orbit.r.filter((_, i) => NOSE.orbit.t[Math.floor(i / 3)] <= last) }, how = { ...NOSE, orbit, wind: () => steady(1) };
  const p = on("mag", "t89", how); eq([last, last + 60, last + 120, last].map(t => mmsLine(p.at(t).paint())), [true, false, false, true], "past the last of MMS's positions it has no line");
  const q = on("leo", "t89", how); q.at(last).paint(); const at = (t) => asked(q).some(x => x.startsWith(`${T0 + t * 1000}|`)); eq([3000, 3300, 3600, 3900].map(at), [true, true, false, false], "and its track no sample");
}

// ───────────────────────── 2. inside or outside, at every frame of a play ─────────────────────────
// Shue et al. (1998) worked out here from the wind the view says it draws, against whether MMS has a line, frame by frame.
{
  const p = on("mag", "igrf", { scene: alone }), O = DEMO.orbit;
  const place = (t) => { let i = 1; while (i < O.t.length - 1 && O.t[i] < t) i++; const f = Math.min(1, Math.max(0, (t - O.t[i - 1]) / (O.t[i] - O.t[i - 1]))); return [0, 1, 2].map(k => O.r[(i - 1) * 3 + k] + (O.r[i * 3 + k] - O.r[(i - 1) * 3 + k]) * f); };
  const margin = (t) => {
    const { w, dp, bz } = p.v.boundaryAt(t), r = place(Math.round(t / 60) * 60), d = Math.atan(29.78 / w.v), x = r[0] * Math.cos(d) - r[1] * Math.sin(d), R = Math.hypot(...r);
    return (10.22 + 1.29 * Math.tanh(0.184 * (bz + 8.14))) * dp ** (-1 / 6.6) * (2 / (1 + x / R)) ** ((0.58 - 0.007 * bz) * (1 + 0.024 * Math.log(dp))) - R;
  };
  const run = (name, a, b, step) => {
    let n = 0, wrong = 0, sides = 0, last = null, eg = "";
    for (let t = a; step > 0 ? t <= b : t >= b; t += step) {
      const want = margin(t) > 0, got = mmsLine(p.at(t).paint(33)); n++;
      if (want !== last) { sides++; last = want; }
      if (want !== got) { wrong++; eg = eg || hms(t); }
    }
    ok(!wrong && sides > 1, `${name}: MMS's line is wrong in ${wrong} of ${n} frames, over ${sides} changes of side${eg ? `, first at ${eg}` : ""}`);
  };
  run("played at 600×, 30 frames a second", 0, 14400, 20); run("back at 600×", 14400, 0, -20);
  run("played at 60×", sec("12:09:00"), sec("12:18:00"), 2); run("back at 60×", sec("12:18:00"), sec("12:09:00"), -2);
  run("played at 10×", sec("12:12:30"), sec("12:13:45"), 1 / 3); run("back at 10×", sec("12:13:45"), sec("12:12:30"), -1 / 3);
  run("a frame a minute, at half past", 30, 14400, 60);
}

// ───────────────────────── 3. every route to a time ends on one picture ─────────────────────────
const TIMES = ["11:35:20", "12:13:15", "12:44:40", "13:07:02", "13:40:10"].map(sec);
for (const [rung, model] of VIEWS) {
  const p = on(rung, model); let t = TIMES[0] - 600;
  const play = (to, step) => { for (; step > 0 ? t < to : t > to; t += step) { p.at(t).paint(33); if (Math.round(t) % 3 === 0) p.answer(1); } t = to; };   // (the worker answers now and then)
  for (const x of TIMES) { play(x, 60); same(p, x, rung, model, "played forward"); }
  for (const x of TIMES.slice(0, -1).reverse()) { play(x, -60); same(p, x, rung, model, "played back"); }
  play(TIMES[0] + 240, 20); same(p, t, rung, model, "played at 600×");
  for (const i of [3, 0, 4, 1, 2]) same(p, TIMES[i], rung, model, "jumped");
  for (let k = 0; k < 6; k++) p.at(TIMES[2] + 60 * (k - 6)).paint(); same(p, TIMES[2], rung, model, "stepped by a minute");
}

// ───────────────────────── 4. a wind that comes late, or is replaced ─────────────────────────
const TW = ["11:35:00", "12:13:15", "12:50:00", "13:07:02"].map(sec);
/** The wind of an open view replaced as js/hso-live.js does it, and the frames of the next 0.6 s, in which the boundaries go to their place. */
const blow = (p, wind, busy = false) => { Object.assign(p.omni, wind(p.Omni)); p.tell("hso-wind"); for (let k = 0; k < 36; k++) { p.paint(16.7); if (k % 9 === 8 && !busy) p.answer(1); } };   // (busy: no answer of the worker's meanwhile)
for (const [rung, model] of VIEWS) for (const t of TW) {
  const p = on(rung, model, { wind: none }); p.at(t).paint(); p.answer(); p.paint(); blow(p, hro());
  same(p, t, rung, model, "the first wind comes to an open view");
  blow(p, both); same(p, t, rung, model, "and then another set takes its place", { wind: both }, "both");
  p.v.setWind(hro()(p.Omni)); same(p, t, rung, model, "and the first again, handed to the view");
  const n = on(rung, model, { wind: noaa() }); n.at(t).still(); n.v.setWind(noaa(4)()); same(n, t, rung, model, "the present's wind four times as dense", { wind: noaa(4) }, "noaa4");
  n.v.setWind(noaa(1)()); same(n, t, rung, model, "and back", { wind: noaa() }, "noaa");
}

// ───────────────────────── 5. another Kp, another field, other missions, other frames ─────────────────────────
for (const rung of ["mag", "leo"]) for (const t of TW.slice(1, 3)) {
  const p = on(rung, "t89"); p.at(t).still(); p.own.length = 0;
  p.S.kp = 2.33; p.at(t).still(); eq([p.own.length, p.box.length], [0, 0], `Kp 1.67 to 2.33, one interval of T89's: nothing is traced again (${rung})`);
  p.S.kp = 5; p.at(t).still(); ok(p.own.length > 0, `Kp 5: traced again (${rung})`); same(p, t, rung, "t89", "NOAA gives Kp 5", { kp: 5 }, "kp5");
  same(p, t + 60, rung, "t89", "and a minute later", { kp: 5 }, "kp5");
  p.S.kp = 1.67; p.v.setFieldModel("igrf"); same(p, t, rung, "igrf", "T89 to IGRF");
  p.v.setFieldModel("off"); p.at(t + 600).still(); p.v.setFieldModel("t89"); same(p, t, rung, "t89", "off and on again");
  p.v.setHiddenMissions(["mms", "themis"]); const o = p.at(t).still(); ok(!mmsLine(o) && !mmsTrack(o), `MMS switched off has neither line nor track (${rung})`);
  same(p, t + 300, rung, "t89", "MMS and THEMIS switched off", { after: (q) => q.v.setHiddenMissions(["mms", "themis"]) }, "hidden");
  p.v.setHiddenMissions([]); same(p, t, rung, "t89", "and on again");
}
{ // js/hso-now.js tells the view of a Kp of NOAA's
  const code = /let shownKp = "";\n  window\.addEventListener\("hso-now", \(\) => \{[\s\S]*?\}\);\n/.exec(read("js/hso-now.js").toString())[0];
  let hear = null, drawn = 0, k = { kp: 1.67 };
  const stage = { S: { kp: 2, kpSrc: "assumed", kpSrcNow: null }, scene: { redraw() { drawn++; } } }, is = () => [stage.S.kp, stage.S.kpSrc, stage.S.kpSrcNow, drawn];
  new Function("window", "stage", "kpNow", "kpSource", code)({ addEventListener: (_, f) => { hear = f; } }, stage, () => k, (q) => `NOAA's of ${q.at}`);
  k = null; hear(); hear(); eq(is(), [2, "assumed", null, 1], "the Now page without a Kp: 2, assumed, drawn once");
  k = { kp: 2, at: 9 }; hear(); eq(is(), [2, "NOAA", "NOAA's of 9", 2], "NOAA's own 2 takes the assumed one's place: the legends are drawn again");
  hear(); eq(is(), [2, "NOAA", "NOAA's of 9", 2], "the same Kp again: no draw");
  k = { kp: 5, at: 10 }; hear(); eq(is(), [5, "NOAA", "NOAA's of 10", 3], "another Kp: the view is drawn again, standing still too");
  k = { kp: 0, at: 12 }; hear(); eq(is(), [0, "NOAA", "NOAA's of 12", 4], "Kp 0 is a value");
  k = null; hear(); eq(is(), [2, "assumed", null, 5], "one that has grown too old does not stay: 2 is assumed, and said to be");
}
for (const [rung, model] of [["mag", "t89"], ["leo", "igrf"]]) { // the craft come late, and MEC's frames take the computed ones' place (js/hso-live.js: put)
  const full = JSON.parse(SCENE), t = TW[1], turn = (F) => ({ t: F.t, sm: F.sm, geo: F.geo.map(m => { const c = Math.cos(0.02), s = Math.sin(0.02); return [m[0] * c + m[1] * s, m[1] * c - m[0] * s, m[2], m[3] * c + m[4] * s, m[4] * c - m[3] * s, m[5], m[6] * c + m[7] * s, m[7] * c - m[6] * s, m[8]]; }) });
  const p = on(rung, model, { scene: (S) => { alone(S); S.frames = turn(S.frames); } }); p.at(t).still();
  Object.assign(p.S, { themis: full.themis, fleet: full.fleet }); p.tell("hso-fleet"); p.at(t).paint();   // (the worker still has the computed frames' lines)
  p.S.frames = full.frames; p.tell("hso-fleet"); p.clock.t += 5000; same(p, t, rung, model, "the craft and their frames come late");
}

// ───────────────────────── 6. answers of the worker's that come late ─────────────────────────
for (const model of ["t89", "igrf"]) {
  const p = on("leo", model), other = model === "t89" ? "igrf" : "t89", t = TW[1];
  p.at(TW[0]).paint(); p.at(TW[3]).paint(); p.v.setFieldModel(other); p.at(t).paint(); p.S.kp = 5; p.v.setFieldModel(model); p.paint(); p.S.kp = 1.67; p.paint(); blow(p, both, true);
  const waiting = p.box.length; ok(waiting > 3, `${waiting} messages wait, for two models, two values of Kp, three times and two winds (${model})`);
  p.answer(1); p.paint(); p.answer(waiting - 2); p.paint();
  same(p, t, "leo", model, "all of them answered at the end", { wind: both }, "both");
}
{ // the lines the worker really gives, by the keys it is asked with (js/fieldlines.js run as the page's worker)
  const p = on("leo", "t89", { scene: alone }), got = []; p.at(TW[1]).paint();
  const w = { importScripts() {}, postMessage: (m) => got.push(m), console }; w.self = w.globalThis = w; vm.createContext(w); for (const s of SCRIPTS.slice(0, 2)) s.runInContext(w);
  const m = p.box[0], j = m.jobs[0]; w.onmessage({ data: { id: m.id, jobs: [j] } });
  const line = got[0].results[j.key].lines[j.seeds[0].id]; ok(line && line.topology && !("line" in line), "the worker gives a line back under the seed's key, without its points");
}

// ───────────────────────── 7. no more work than there is ─────────────────────────
for (const [rung, model] of VIEWS) {
  const p = on(rung, model), t = TW[1]; p.at(t).still(); p.own.length = 0;
  for (let k = 0; k < 5; k++) p.at(t + k).paint(33);
  eq([p.own.length, p.box.length], [0, 0], `standing in one minute, a draw traces nothing and asks for nothing (${rung}, ${model})`);
  p.v.setWind(p.omni); p.tell("hso-wind"); p.at(t).still(); eq(p.own.length, 0, `nor after the same wind has come again (${rung}, ${model})`);
  p.v.setHiddenMissions(["goes"]); p.at(t).still(); p.v.setHiddenMissions([]); p.at(t).still(); eq(p.own.length, 0, `nor when a mission has been off and on (${rung}, ${model})`);
}

// ───────────────────────── 8. the present's wind: it counts once it has reached the nose ─────────────────────────
{
  const row = (min, o = {}) => ({ t: 60 * min, b: 6, bx: 0, by: 1, bz: -5, v: 500, n: 10, ...o }), set = (rows) => ({ arrives: true, ...Object.fromEntries(["t", "b", "bx", "by", "bz", "v", "n"].map(k => [k, Float32Array.from(rows, r => r[k])])) });
  const at = (rows, min) => { const p = page({ wind: () => set(rows), scene: alone }), q = p.v.boundaryAt(60 * min); return [q.dpAssumed ? "assumed" : +q.dp.toFixed(2), +q.bz.toFixed(1), isFinite(q.w.bt) ? q.w.bt : null]; };
  const near = [row(10), row(12, { n: 20, bz: 3 })], ahead = [row(30), row(31)];
  eq(at(ahead, 20), ["assumed", 0, null], "all of it still on its way: the default is drawn");
  eq(at([...near, ...ahead], 29), [10, 3, 6], "a minute that arrives in one minute is not drawn before the one that has arrived seventeen minutes ago");
  eq([at(near, 11)[0], at(near, 11.6)[0]], [5, 10], "its own minute is allowed it");
  eq(at([...near, row(14, { bz: NaN, b: NaN })], 14), [5, 3, 6], "a missing field is taken from the minutes before");
  eq(at([row(14, { bz: NaN, b: NaN }), row(16)], 14), [5, 0, null], "and not from one still on its way: Bz 0 is drawn");
  eq(at([row(0), row(40, { bz: NaN, b: NaN })], 40), [5, 0, null], "nor from more than 30 minutes before");
  eq(at(near, 300), [10, 3, 6], "with nothing after it the last one stands");
  // an unbroken wind draws what it drew before the rule, at every time
  const long = Array.from({ length: 240 }, (_, i) => row(i, { b: 5 + i % 7, by: i % 5 - 2, bz: 8 * Math.sin(i / 9), v: 400 + i % 11, n: 4 + i % 13 })), a = page({ wind: () => set(long), scene: alone }), b = page({ wind: (Om) => archive(Om, set(long)), scene: alone });
  let n = 0, wrong = 0;
  const say = (q) => JSON.stringify([q.dp, q.bz, q.mpR0, q.bsR0, q.linR0, q.w.t, q.w.by, q.w.bt].map(x => +x.toFixed(6)));   // (on the minute itself the archive's rule takes the one that begins, this one the one that ends)
  for (let t = 7.5; t < 14400; t += 7.5) if (t % 60) { const x = a.v.boundaryAt(t), y = b.v.boundaryAt(t); n++; if (say(x) !== say(y)) wrong++; }
  ok(!wrong, `an unbroken wind: ${wrong} of ${n} times differ from the archive's rule`);
}

// ───────────────────────── 9. the magnetopause one and two hours before ─────────────────────────
{
  // (OMNI's gaps are what this is about: every seventh minute is gone, and there are some of the archive's own)
  const gappy = hro(1, i => i % 7 !== 0), p = page({ wind: gappy, scene: alone }), q = page({ wind: gappy, scene: alone });
  const dots = (o) => o.filter(x => x.kind === "stroke" && x.dash === "2,3" && /^gradient|^rgba\(255,196,77,/.test(x.style)).map(x => x.path);
  let n = 0, wrong = 0, eg = "", two = 0;
  for (let t = sec("13:20:05"); t <= sec("14:20:05"); t += 10) {
    const a = dots(p.at(t).paint(33)); q.v.setWind(q.omni); const b = dots(q.at(t).paint(33)); n++; two += b.length === 2;   // (the second page makes its boundaries anew at every frame)
    if (JSON.stringify(a) !== JSON.stringify(b)) { wrong++; eg = eg || hms(t); }
  }
  ok(!wrong && two === n, `the faint outlines follow the wind of their own minute: ${wrong} of ${n} frames differ${eg ? `, first at ${eg}` : ""}; both are there in ${two}`);
  eq(dots(on("mag", "off", { wind: none }).at(TW[2]).still()).length, 0, "none is drawn for an assumed wind");
}

// ───────────────────────── 10. what the cards say ─────────────────────────
{
  const p = on("mag", "t89"), card = p.card(), words = (h) => h.replace(/<\/p>/g, " / ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  const right = (name) => { for (let y = 0; y < H; y += 4) for (let x = 0; x < W; x += 4) { card.innerHTML = ""; for (const f of p.canvas.heard.contextmenu) f({ clientX: x, clientY: y, preventDefault() {} }); if (card.innerHTML.includes(`<b>${name}`)) return words(card.innerHTML); } return ""; };
  const WHOSE = "Region: Shue 1998. Drawn: Lin 2010.", OUT = "Outside Shue's (1998) magnetopause: no line traced.";
  let n = 0, said = 0, eg = "";
  for (const t of [...TIMES, ...TW, sec("12:12:45")]) {
    const line = mmsLine(p.at(t).still()), s = right("MMS"); n++;
    if (s.includes(WHOSE) && s.includes(OUT) === !line && s.includes("FIELD LINE") === line) said++; else eg = eg || `${hms(t)} ${line} ${s}`;
    if (!line) ok(!s.includes("Field lines follow"), `${hms(t)}: MMS is followed, and its card does not say which missions are`);
  }
  ok(said === n, `MMS's card names both magnetopauses, and the reason where it has no line: ${said} of ${n} times${eg && `, not at ${eg}`}`);
  p.v.setFieldModel("off"); p.at(TW[1]).still(); ok(right("MMS").includes("Field lines are off"), "with field lines off, it says so");
  p.v.setFieldModel("igrf"); p.at(sec("12:12:45")).still(); ok(right("MMS").includes(OUT), "the same reason with IGRF");
  p.v.setView("mp", false); p.paint(); const s = right("MMS"); ok(s.includes("Region: Shue 1998.") && !s.includes("Lin"), "with the magnetopause not drawn, Lin's is not named");
  p.v.setView("mp", true);
  // the hover card, over MMS's orbit
  const hover = p.canvas.heard.pointermove, seen = new Map(), root = p.hover();
  for (let y = 0; y < H; y += 6) for (let x = 0; x < W; x += 6) { root.innerHTML = ""; for (const f of hover) f({ clientX: x, clientY: y, pointerType: "mouse" }); if (root.innerHTML) { const h = words(root.innerHTML); seen.set(h.split(" / ")[0].trim(), h); } }
  ok(seen.size >= 3 && [...seen].every(([name, h]) => h.includes(WHOSE) === !/^(Solar wind|Bow shock)$/.test(name)), `the hover card along the orbit: ${[...seen.keys()].join(", ")}, each with whose magnetopause it goes by, but for the bow shock's names`);
}

// ───────────────────────── 11. what the legends say ─────────────────────────
{
  const say = (o) => { const p = on("mag", "t89", { scene: (S) => { alone(S); S.al = null; Object.assign(S, o); } }); p.at(TW[1]).still(); return p.key().dataset.kp; };
  eq([say({ kp: 2, kpSrc: "assumed", kpSrcNow: null }), say({ kp: 2, kpSrc: "NOAA", kpSrcNow: "NOAA's estimated Kp since 12:00 UTC" }), say({ kp: 2, kpSrc: "OMNI2" }), say({ kp: 2, kpSrc: "assumed" })],
    ["IGRF-14 + T89, assumed Kp 2.0", "IGRF-14 + T89, Kp 2.0", "IGRF-14 + T89, Kp 2.0 at 13:07 UTC", "IGRF-14 + T89, assumed Kp 2.0"], "an assumed Kp 2 and a measured one, at the present and of a past moment, which names the time it is of");
}
{ // which Kp the line was traced for: on a spacecraft's card (a right-click on it), and in the words at its foot (the pointer over it)
  const rules = new vm.Script(read("js/now-rules.js").toString());
  const over = (p, kind, got) => { for (let y = 4; y < H; y += 5) for (let x = 4; x < W; x += 5) { p.canvas.heard[kind][0]({ clientX: x, clientY: y, preventDefault() {}, pointerType: "mouse" }); const s = got(); if (s) return s; } return null; };
  const card = (rung, model, o) => {
    const p = on(rung, model, { scene: (S) => { if (rung === "mag") alone(S); S.al = null; Object.assign(S, o); } }); rules.runInContext(p.win); p.at(TW[1]).still();
    return rung === "mag" ? over(p, "contextmenu", () => (/FIELD LINE · ([^<]+)</.exec(p.card().innerHTML) || [])[1]) : over(p, "pointermove", () => (/ foot at 110 km: .* · (IGRF.*)$/.exec(p.canvas.title) || [])[1]);
  };
  const ahead = { kp: 1, kpSrc: "NOAA", kpSrcNow: "NOAA's Kp for 09:00–12:00 UTC", ovalAt: () => ({ al: null, kp: 2.33, kpFrom: "NOAA", kpWhat: "forecast" }) };   // (the present, the time bar in the hours to come)
  for (const [rung, what] of [["mag", "the spacecraft's card"], ["leo", "the words at its foot"]])
    eq([card(rung, "t89", { kp: 2, kpSrc: "assumed", kpSrcNow: null }), card(rung, "t89", { kp: 2, kpSrc: "NOAA", kpSrcNow: "NOAA's Kp for 09:00–12:00 UTC" }), card(rung, "t89", ahead), card(rung, "t89", { kp: 2, kpSrc: "assumed" }), card(rung, "igrf", { kp: 2, kpSrc: "assumed", kpSrcNow: null })],
      ["IGRF-14 + T89, assumed Kp level 2", "IGRF-14 + T89, Kp level 2", "IGRF-14 + T89, forecast Kp level 2", "IGRF-14 + T89, assumed Kp level 2", "IGRF-14"], `${what}: an assumed Kp 2, a measured one, a forecast one, a past moment's assumed one, and IGRF alone`);
}
{ // a line that passes the trace's limit of 60 R_E is no open one with IGRF alone, which has no open flux: some of them close at 120 R_E (issue 30)
  const held = (r) => ({ orbit: { t: Float32Array.from({ length: 481 }, (_, i) => -7200 + 60 * i), r: Float32Array.from({ length: 3 * 481 }, (_, i) => r[i % 3]) }, scene: alone });
  const over = (p, kind, got) => { for (let y = 4; y < H; y += 5) for (let x = 4; x < W; x += 5) { p.canvas.heard[kind][0]({ clientX: x, clientY: y, preventDefault() {}, pointerType: "mouse" }); const s = got(); if (s) return s; } return null; };
  const says = (model, r) => {
    const p = on("mag", model, held(r)); p.at(TW[1]).still(); const key = p.key().innerHTML.replace(/<[^>]+>/g, "|"), dashed = p.paint().some(x => x.kind === "stroke" && x.width === 1.3 && x.dash === "6,4" && x.style.startsWith(MMS));
    const card = over(p, "contextmenu", () => (/FIELD LINE · [^<]+<\/p><p>([^<]*)<\/p><p class="cc-m">([^<]*)<\/p><p class="cc-m">([^<]*)</.exec(p.card().innerHTML) || []).slice(1, 4).join(" / ").replace(/  \d[^/]*/g, " foot "));
    const q = on("leo", model, held(r)); q.at(TW[1]).still(); return [card, over(q, "pointermove", () => (/ foot at 110 km: [^·]*· ([^·]*) ·/.exec(q.canvas.title) || [])[1]), /\|\|(open|past 60 Rₑ)\|/.exec(key)?.[1], dashed];
  };
  const NORTH = [-0.7, -2.74, 7.97], SOUTH = [0.7, 2.74, -7.97], IN = [6, 0, 1];
  eq([says("igrf", NORTH), says("t89", NORTH)], [["past 60 Rₑ — north foot only / N foot / S  —", "line past 60 Rₑ", "past 60 Rₑ", true], ["open — north foot only / N foot / S  —", "open line", "open", true]], "north foot only: the card, the words at the foot, the key and the dashes, with IGRF alone and with T89");
  eq([says("igrf", SOUTH)[0], says("t89", SOUTH)[0]], ["past 60 Rₑ — south foot only / N  — / S foot ", "open — south foot only / N  — / S foot "], "south foot only");
  eq(["igrf", "t89"].map(m => says(m, IN)).map(s => [s[0].split(" ·")[0], s[1], s[3]]), [["closed", "closed line", false], ["closed", "closed line", false]], "a closed line is called that with both");
  // the View panel, by its own lines in js/hso.js
  const src = read("js/hso.js").toString(), line = /box\.querySelector\("\.hv-past"\)\.textContent = ([^;]*);/.exec(src)[1], cap = /st\.model === "igrf" \? ("IGRF-14 alone[^"]*")/.exec(src)[1];
  eq([...["igrf", "t89"].map(m => new Function("st", `return ${line};`)({ model: m })), /<span class="hv-past">open<\/span>/.test(src), /closes|open line/.test(cap)], ["past 60 Rₑ", "open", true, false], "and the View panel's key and its sentence");
}
{
  const m = read("models.html").toString(); ok(/Region names, footpoints and dotted field lines go by Shue's surface too\./.test(m), "the Models page says what Shue's surface decides");
}
console.log(`${passes} checks passed, ${fails} failed`);
process.exitCode = fails ? 1 : 0;

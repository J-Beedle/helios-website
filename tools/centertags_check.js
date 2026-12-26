#!/usr/bin/env node
/* THEMIS's ESA spectra and MAVEN's SWEA spectra stand where they were measured, as PEACE's do (tools/peacetime_check.js).
 * Both time tags are the center of the sample:
 *  - ESA, ions and electrons, reduced and full mode: the L2 files say "marks center time of data sample" and give
 *    each sample's length, one spin (2.74 to 3.36 s), also in full mode, where only every 32nd or 128th spin is sent;
 *  - SWEA: "Time, center of sample"; one sweep of 2 s ("two-second accumulations per energy spectrum": 1), also where the
 *    spectra come 4 s apart.
 * GMOM's file says "center" too, but its tag is the start of the spin (half a spin before ESA's for the same spin; Helios's
 * docs/THEMIS-AUDIT-2026-12-06.md): its samples stand from their tags on, as they always did.
 * Until December 2026 the page painted each from its tag on: half a spin, or 1 s, late. Here a made-up step at a known time
 * must stand at that time to within a pixel, at every zoom, in each of the sources a window falls back on; the real tags and
 * lengths below (cut from the archives' files) must come out as the files say; the lines stay at their tags; the CSV keeps
 * the archive's times. A sample that is held over a view counts there, for the row and for its colors, wherever its tag is
 * (full mode: up to 430 s away); samples from beyond the window alone make no spectrogram and no note. The page's own code,
 * cut from js/hso-live.js and js/hso.js; no requests.
 * With whole days of tags and lengths in the folder CENTERTAGS_FIXTURES ({ t, d } or { t, n } in JSON), those too.
 * Run: node tools/centertags_check.js [a site folder]
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const TOP = process.argv[2] || path.join(__dirname, "..");
const live = fs.readFileSync(path.join(TOP, "js/hso-live.js"), "utf8"), hso = fs.readFileSync(path.join(TOP, "js/hso.js"), "utf8");

let fails = 0, passes = 0, ended = false;
process.on("exit", () => { if (!ended) { console.log("\nstopped before its end: something was waited for that never came"); process.exitCode = 1; } });
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const same = (x, y, what) => ok(JSON.stringify(x) === JSON.stringify(y), `${what}: ${JSON.stringify(x)} vs ${JSON.stringify(y)}`);

// ───────────────────────── the page's code ─────────────────────────
function fn(src, name) {
  const m = new RegExp(`^( *)(async )?function ${name}\\(`, "m").exec(src);
  if (!m) throw new Error(`no function ${name}`);
  return src.slice(m.index, src.indexOf(`\n${m[1]}}\n`, m.index) + m[1].length + 3);
}
const line = (src, start) => { const a = src.indexOf(start); if (a < 0) throw new Error(`no line ${start}`); return src.slice(a, src.indexOf("\n", a) + 1); };
const span = (src, start, end) => { const a = src.indexOf(start), b = src.indexOf(end, a + 1); if (a < 0 || b < 0) throw new Error(`no part ${start} … ${end}`); return src.slice(a, b); };
/** The page over [T0, T0 + 4 h]; csv(id, params) is CDAWeb's answer in text, or null. */
function page(T0, csv, LIVE = true) {
  const c = {
    console: { log() {}, info() {}, warn() {}, error: console.error }, TextDecoder, T0, SPAN: 4 * 3600, LIVE, missionsIndex: null,
    track: (_, p) => p, hapiBins: async () => null, asked: [],
    fetch: async (f) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(TOP, f), "utf8")), arrayBuffer: async () => { const b = fs.readFileSync(path.join(TOP, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } }),
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)), LUT: Uint8Array.from({ length: 768 }, (_, i) => Math.floor(i / 3)), ImageData: class { constructor(w, h) { this.data = new Uint8ClampedArray(w * h * 4); } },
    LMN: ["L", "M", "N"], cfg: { mission: "tha" }, C: { mission: "tha" }, CRAFT: { 1: { name: "THEMIS" } }, D0: { n: 1, craft: {} }, D: { craft: {} }, L: null, legendOf: (l) => l.label, clock: () => "00:00:00", gapLine: () => "", img: null,
  };
  c.window_ = [T0 - 60e3, T0 + c.SPAN * 1000 + 60e3];
  c.hapi = async (id, params, a, b) => { c.asked.push([id, params, a, b]); return c.api.parseCSV(id, csv(id, params), a, b); };
  c.SRC = { mission: (key) => (key === "maven" ? c.api.mavenWindow() : c.api.themis(key)) };
  c.scratch = { getContext: () => ({ putImageData: (im) => { c.img = im; } }) };
  c.W = { n: 1, drawNow() {}, awaited: () => [], view: { sv: {} }, panel: { warnings: () => [], momentless: () => ({}) } };
  const parts = [line(live, "const RE_KM ="), line(live, "const SPEC_RANGE ="), span(live, "  const ION32 =", "  const iso ="), line(live, "const iso ="), line(live, "const sec ="),
    fn(live, "parseCSV"), fn(live, "hapiTime"), span(live, "  const stack = ", "  /** Box-car means"), fn(live, "themis"), span(live, "  const MAVEN_END =", "  /** STEREO-A, as Helios's"),
    line(hso, "const pad2 ="), span(hso, "  const CSV_SUB", "  /** C's %.7g"), fn(hso, "g7"), line(hso, "const csvField ="), line(hso, "const isoMs ="), line(hso, "const BASE ="),
    span(hso, "  const unpack = ", "  /** The manifest and the context"), ...["lower", "cadence", "edges", "loadMission", "runs", "specRange", "spectrogram", "table", "dataFiles"].map(name => fn(hso, name)),
    // the figure's own lines that leave out a subplot with nothing in the window [a, b]
    "const accessor = (line) => (S) => (i) => S[line.v][i];", `function rowsIn(D, a, b, rows) {\n${span(hso, "        const inWin = ", "        if (kept.length) rows = kept;")}        return kept.map(r => r.key);\n}`];
  c.api = vm.runInContext(`"use strict";${parts.join("\n")}\n({ parseCSV, themis, mavenWindow, loadMission, lower, cadence, specRange, spectrogram, table, dataFiles, rowsIn })`, vm.createContext(c));
  c.W.panel.table = c.api.table;
  return c;
}
/** One craft's window as loadMission gives it to the figure. */
const open = async (P, key) => { const C = await P.api.loadMission({ craft: {}, bytes: 0 }, key); return Object.assign(C, { m: { spectra: { dis: { log10: [3, 9] }, des: { log10: [3, 9] } } }, bu: null }); };
/** The pixel columns of a figure over [a, b], W wide: each one's code at mid-height (0–255 on the color scale), −1 for white. */
function paint(P, D, ds, a, b, W, win = [4, 8]) {
  P.api.spectrogram({ drawImage() {} }, { x: 0, y: 0, w: W, h: 9 }, a, b, D, ds, false, 1, win);
  const px = new Uint32Array(P.img.data.buffer);
  return Array.from({ length: W }, (_, x) => (px[4 * W + x] === 0xffffffff ? -1 : px[4 * W + x] & 255));
}
/** The colored runs of such a figure: { from, to, code }, their edges in s. */
function painted(c, a, b) {
  const out = [], px = (b - a) / c.length;
  for (let x = 0; x < c.length;) { let y = x; while (y < c.length && c[y] === c[x]) y++; if (c[x] >= 0) out.push({ from: a + x * px, to: a + y * px, code: c[x] }); x = y; }
  return out;
}
/** The files of a window drawn over [a, b] with one spectrogram. */
function files(P, D, ds, label, a, b) {
  P.W.view = { sv: D.sv };
  P.L = { a, b, R: null, D: {}, rows: [{ row: { label, unit: "(eV)", spec: ds, range: "dis" }, specD: D }] };
  return P.api.dataFiles().files;
}

// ───────────────────────── CDAWeb's answers, made up ─────────────────────────
const LOW = 1e4, HIGH = 5e7, FLUX = [1e5, 1e6, 1e7], codeOf = (i) => [64, 128, 191][i % 3], EPS = 3;
/** The HAPI text of records [time in s after T0, value, …]; times to the millisecond, as CDAWeb sends THEMIS's. */
const text = (T0, recs) => recs.map(([t, ...v]) => [new Date(T0 + Math.round(t * 1000)).toISOString(), ...v.map(x => (Number.isNaN(x) ? '"NaN"' : x))].join(",") + "\n").join("");
const row = (n, f, dead = 1) => [...new Array(dead).fill(NaN), ...new Array(n - dead).fill(f)];
/** Archive answers of a THEMIS probe. `src` names where its spectra are: reduced, gmom or full. Each record { t: the tag, f: the flux } or, in full mode, { t, v: its values as sent }. */
function themisCSV(T0, src, ions, elec, fgm) {
  return (id, params) => {
    const p = params[0].slice(4), n = id.slice(-1);
    if (/_L2_FGM/.test(id)) return fgm ? text(T0, fgm.map(t => [t, 30, 20, 10, 20])) : null;
    if (/_L2_ESA/.test(id) && (n === "2" || n === "3")) return src === "reduced" ? text(T0, (n === "2" ? ions : elec).map(r => [r.t, 1, 1000, ...(r.v || row(32, r.f)), 900, 900, 1100, -100, 5, 6])) : null;
    if (/_L2_GMOM/.test(id)) return src === "gmom" ? text(T0, (n === "2" ? ions : elec).map(r => [r.t, ...row(n === "2" ? 40 : 46, r.f, 0)])) : null;
    if (/_L2_ESA/.test(id) && /en_eflux/.test(p)) return src === "full" ? text(T0, (n === "0" ? ions : elec).map(r => [r.t, ...(r.v || row(n === "0" ? 32 : 15, r.f, 0))])) : null;
    return null;
  };
}
/** A row that is always there (the figure keeps all its rows when none has anything in the view). */
const CLOCK = { key: "clock", lines: [{ ds: "clock", v: "v" }] }, clock = (D) => { D.sv.clock = { t: Float64Array.from({ length: 14400 }, (_, i) => i), v: new Float32Array(14400), dt: 1 }; };
/** The color range of samples of these fluxes, one flux in all channels: whole decades about them, three at least. */
const rangeOf = (fluxes) => { const l = fluxes.map(Math.log10), hi = Math.ceil(Math.max(...l) - 1e-6); return [Math.min(Math.floor(Math.min(...l) + 1e-6), hi - 3), hi]; };
const mavenCSV = (T0, swea) => (id) => (/SWE_L2/.test(id) ? text(T0, swea.map(r => [r.t, ...row(64, r.f, 0)])) : null);
const upTo = (n, f) => Array.from({ length: n }, (_, i) => f(i));

(async () => {
  const T0 = Date.UTC(2013, 10, 5, 4), HOUR = 3600;
  /** The step must stand at STEP to within a pixel, in windows of 10 s to 2 h, wherever it falls in the window. Returns the error at 7 ms a pixel. */
  function stands(P, D, ds, STEP, what) {
    let worst = 0;
    for (const long of [10, 60, 600, 2 * HOUR]) for (const W of [333, 700, 1400]) for (const at of [0.31, 0.5, 0.77]) {
      const a = STEP - at * long, c = paint(P, D, ds, a, a + long, W), x = c.findIndex(v => v > 128), t = a + x * long / W;
      ok(x > 0 && Math.abs(t - STEP) <= long / W + 0.002, `${what}, ${long} s on ${W} px: the step at ${(t - STEP).toFixed(3)} s from its time (a pixel is ${(long / W).toFixed(3)} s)`);
      if (long === 10 && W === 1400) worst = Math.max(worst, Math.abs(t - STEP));
      const x0 = Math.max(0, Math.ceil((60 - a) / long * W));   // (the made-up data begin before that)
      if (x > 0) ok(!c.slice(x0).includes(-1) && c.slice(x0, x).every(v => v === c[x - 1]) && c.slice(x).every(v => v === c[x]), `${what}, ${long} s on ${W} px: no seam, low before and high after`);
    }
    return worst;
  }

  // ── 1. THEMIS: a step at a known time, in each source and for two spins; ions and electrons change at different times ──
  for (const SPIN of [2.741, 3.155, 3.36]) {
    const n = Math.floor(4 * HOUR / SPIN) + 40, begin = (i) => -60 + i * SPIN, k = [1500, 1700], recs = (k, at = SPIN / 2) => upTo(n, i => ({ t: begin(i) + at, f: i < k ? LOW : HIGH }));
    const fgm = upTo(n, i => begin(i) + 1.25);               // the spin fits have tags of their own, one a spin
    const AT = { reduced: SPIN / 2, gmom: 0 };                 // GMOM's tag is the start of the spin, whatever its file says
    for (const src of ["reduced", "gmom"]) for (const withB of [true, false]) {
      const P = page(T0, themisCSV(T0, src, recs(k[0], AT[src]), recs(k[1], AT[src]), withB && fgm)), D = await open(P, "thd"), what = `THEMIS ${src}, spins of ${SPIN} s${withB ? "" : ", no FGM"}`;
      const w = [stands(P, D, "isp", begin(k[0]), `${what}, ions`), stands(P, D, "esp", begin(k[1]), `${what}, electrons`)];
      const said = files(P, D, "isp", "Ions", begin(k[0]) - 60, begin(k[0]) + 60)[0].text;
      ok(said.includes(`Ion spectrogram: each time is the archive's and marks the ${src === "gmom" ? "start" : "middle"} of a spin of ${SPIN.toFixed(1)} s.${src === "gmom" ? " The GMOM file says that it marks the center." : ""}\n`), `${what}: the README says what a time marks`);
      if (src === "reduced" && withB) console.log(`${what}: the step at ${begin(k[0]).toFixed(2)} s is drawn to ${(Math.max(...w) * 1000).toFixed(0)} ms (a pixel is 7 ms)`);
    }
    // the lines keep their tags: the moments (here ESA's own), T and FGM
    const P = page(T0, themisCSV(T0, "reduced", recs(k[0]), recs(k[1]), fgm)), D = await open(P, "thd"), tag = recs(1).map(r => r.t).filter(t => t >= -60 && t <= 4 * HOUR + 60);
    for (const ds of ["dis", "des"]) ok(!D.sv[ds].begin && D.sv[ds].t.length === tag.length && Math.max(...tag.map((t, i) => Math.abs(D.sv[ds].t[i] - t))) <= 0.001, `THEMIS: the ${ds} moments stand at their tags`);
    ok(!D.sv.fgm.begin && Math.abs(D.sv.fgm.t[7] - fgm[7]) <= 0.001, "THEMIS: B stands at its tags");
  }

  // ── 2. full mode: every 32nd spin, then every 128th; a sample is still one spin long, begins half a spin before its tag
  //       and stands until the next; the last one in the window has its next one from after the window ──
  for (const [SPIN, withB] of [[2.741, true], [3.36, true], [3.0, false]]) {
    const number = []; for (let k = -160; k * SPIN < 4 * HOUR + 700; k += k < 2000 ? 32 : 128) number.push(k);
    const begins = number.map(k => k * SPIN), ions = begins.map((t, i) => ({ t: t + SPIN / 2, f: FLUX[i % 3] })), fgm = withB && upTo(Math.floor(4 * HOUR / SPIN), i => i * SPIN + 1.1);
    const P = page(T0, themisCSV(T0, "full", ions, [], fgm)), D = await open(P, "thd"), what = `THEMIS full mode, spins of ${SPIN} s${withB ? "" : ", no FGM"}`;
    const a = 0, b = 4 * HOUR, W = 7200, c = paint(P, D, "isp", a, b, W), run = painted(c, a, b), k0 = begins.findIndex(t => t > a);
    // (the gap rule as before: a sample is held for three spacings to the one before it, so 96 of the first 128 spins)
    const j = number.findIndex((k, i) => i && k - number[i - 1] === 128) - 1, held = begins[j] + 96 * SPIN;
    ok(c.every((v, x) => (v < 0) === ((t) => t > held && t < begins[j + 1])((x + 0.5) * 2)), `${what}: the window is painted from edge to edge but for ${(begins[j + 1] - held).toFixed(0)} s (${c.filter(v => v < 0).length} white columns of 2 s)`);
    const drawn = run.slice(1), due = begins.slice(k0).filter(t => t < b);
    ok(drawn.length === due.length && drawn.every((r, i) => Math.abs(r.from - due[i]) <= 2.01 && Math.abs(r.code - codeOf(k0 + i)) <= EPS), `${what}: ${drawn.length} samples drawn of ${due.length}, each from its start to the next one's`);
    for (const i of [k0 + 3, k0 + 30, begins.length - 5]) {
      const t = begins[i], z = paint(P, D, "isp", t - 5, t + 5, 1000), x = z.findIndex(v => Math.abs(v - codeOf(i)) <= EPS);
      ok(Math.abs(t - 5 + x / 100 - t) <= 0.02, `${what}: sample ${i} is drawn from ${(x / 100 - 5).toFixed(2)} s from its start, ${(SPIN / 2).toFixed(2)} s before its tag`);
    }
    ok(files(P, D, "isp", "Ions", a, b)[0].text.includes(`Ion spectrogram: each time is the archive's and marks the middle of a spin of ${SPIN.toFixed(1)} s.`), `${what}: the README gives the length of a sample, not the time between two`);
    // close views: a sample held over a view counts there though its tag is minutes away, for the row and for the colors;
    // where the figure is white there is no row
    clock(D);
    const until = begins.map((t, i) => (i === j ? held : i + 1 < begins.length ? begins[i + 1] : t + SPIN)), edge = begins.concat(until), off = { row: [], range: [] };
    let views = 0, tagless = 0, white = 0;
    for (const long of [10, 60, 600]) for (let a = 7; a + long < b; a += 0.37 * long + 11.3) {
      if (edge.some(t => Math.abs(t - a) < 0.02 || Math.abs(t - a - long) < 0.02)) continue;
      const on = begins.map((_, i) => i).filter(i => begins[i] < a + long && until[i] > a), at = `${a.toFixed(1)} to ${(a + long).toFixed(1)} s`;
      views++; if (!on.length) white++; else if (!ions.some(r => r.t >= a && r.t <= a + long)) tagless++;
      if (P.api.rowsIn(D, a, a + long, [CLOCK, { key: "ions", spec: "isp" }]).includes("ions") !== on.length > 0) off.row.push(at);
      if (on.length && String(P.api.specRange(D, "isp", "dis", a, a + long, false)) !== String(rangeOf(on.map(i => FLUX[i % 3])))) off.range.push(at);
    }
    ok(tagless > 100 && white > 5 && !off.row.length, `${what}: the ion row is there wherever a sample is painted, and only there (${views} views, ${tagless} of them painted and without a tag, ${white} white): wrong in ${off.row.length}, e.g. ${off.row.slice(0, 3)}`);
    ok(!off.range.length, `${what}: the color range is that of the samples painted in the view: wrong in ${off.range.length} of ${views}, e.g. ${off.range.slice(0, 3)}`);
    const said = files(P, D, "isp", "Ions", begins[k0 + 5] + 20, begins[k0 + 5] + 80);
    ok(said.length === 1 && said[0].text.includes("\nNot saved, as the times of the samples lie outside the range: Ions.\n") && !/no data in the range|marks the middle/.test(said[0].text), `${what}: the README of a view without a tag`);
    ok(!/lie outside the range/.test(files(P, D, "isp", "Ions", a, b)[0].text), `${what}: and not of one with tags`);
  }

  // ── 3. MAVEN's SWEA: a step at a known time at 2 s and at 4 s between the spectra ──
  for (const every of [2, 4]) {
    const n = Math.floor((4 * HOUR + 120) / every), begin = (i) => -59.3 + i * every, k = 1111, swea = upTo(n, i => ({ t: begin(i) + 1, f: i < k ? LOW : HIGH }));
    const P = page(T0, mavenCSV(T0, swea)), D = await open(P, "maven"), w = stands(P, D, "swea", begin(k), `SWEA every ${every} s`);
    console.log(`SWEA every ${every} s: the step at ${begin(k).toFixed(2)} s is drawn to ${(w * 1000).toFixed(0)} ms`);
    const got = files(P, D, "swea", "SWEA e^{−}", 100, 400);
    ok(got[0].text.includes("SWEA spectrogram: each time is the archive's and marks the middle of a sweep of 2.0 s."), `SWEA every ${every} s: the README's sentence`);
    same(got[1].text.trim().split("\n").slice(1).map(l => l.split(",")[0]), swea.filter(r => r.t >= 100 && r.t <= 400).map(r => new Date(T0 + Math.round(r.t * 1000)).toISOString()), `SWEA every ${every} s: the archive's times in the CSV`);
    clock(D);                                                  // a view of 1 s after a sweep has ended, before the next begins (at 4 s), or across two (at 2 s)
    for (const i of [40, k - 1, k]) same([P.api.rowsIn(D, begin(i) + 2.3, begin(i) + 3.3, [CLOCK, { key: "swea", spec: "swea" }]), Array.from(P.api.specRange(D, "swea", "des", begin(i) + 2.3, begin(i) + 3.3, false))],
      [["clock", "swea"], rangeOf([(every === 4 ? i : i + 1) < k ? LOW : HIGH])], `SWEA every ${every} s: the row and the colors of a 1 s view after sweep ${i}`);
  }

  // ── 4. close zoom, the color range, a hole, the last sample, the CSV ──
  {
    const SPIN = 3.155, begins = upTo(300, i => 100 + (i < 150 ? i : i + 12) * SPIN), recs = begins.map((t, i) => ({ t: t + SPIN / 2, f: FLUX[i % 3] })), fgm = upTo(900, i => i * SPIN), n = begins.length;
    const P = page(T0, themisCSV(T0, "reduced", recs, recs, fgm)), D = await open(P, "thd"), rows = [{ key: "b", lines: [{ ds: "fgm", v: "b" }] }, { key: "ions", spec: "isp" }, { key: "elec", spec: "esp" }];
    const tag = recs.map(r => r.t), In = (a, b) => P.api.rowsIn(D, a, b, rows);
    for (const [a, what] of [[tag[5] + 0.3, "between two tags"], [tag[0] - 1.4, "before the first tag, in its spin"], [tag[n - 1] + 0.4, "after the last tag, in its spin"]]) {
      same(In(a, a + 1), P.api.rowsIn(D, a, a + 1, rows.slice(0, 1)).concat(["ions", "elec"]).slice(-2 - +(In(a, a + 1)[0] === "b")), `the rows of a 1 s window ${what}`);
      same(P.api.specRange(D, "isp", "dis", a, a + 1, false).length, 2, `a color range ${what}`);
    }
    same(In(begins[150] - 6, begins[150] - 4).filter(k => k !== "b"), [], "the rows of a window in a hole");
    const A = 90, B = begins[n - 1] + 30, W = 8000, px = (B - A) / W, run = painted(paint(P, D, "isp", A, B, W), A, B);
    ok(run.length === n && run.every((r, i) => Math.abs(r.from - begins[i]) <= px + 0.002), `each spin is drawn from its start, the one after a hole too (${run.length} of ${n})`);
    ok(Math.abs(run[149].to - (begins[149] + 3 * SPIN)) <= px + 0.002, "the last spin before a hole is held as before, three spacings");
    ok(Math.abs(run[n - 1].to - (begins[n - 1] + SPIN)) <= px + 0.002, `the last spin of the data ends with its measurement (${(run[n - 1].to - begins[n - 1]).toFixed(2)} s long)`);
    for (const [ds, label, name] of [["isp", "Ions", "Ion"], ["esp", "Electrons", "Electron"]]) {
      const got = files(P, D, ds, label, 200, 300);
      ok(got[0].text.includes(`${name} spectrogram: each time is the archive's and marks the middle of a spin of 3.2 s.\n`), `${name}s: the README's sentence`);
      ok(got[0].text.split("marks the middle").length === 2, `${name}s: said once, and not of a row that is not saved`);
      same(got[1].text.trim().split("\n").slice(1).map(l => l.split(",")[0]), tag.filter(t => t >= 200 && t <= 300).map(t => new Date(T0 + Math.round(t * 1000)).toISOString()), `${name}s: the archive's times in the CSV`);
    }
  }

  // ── 5. real tags and lengths, cut from the archives' files: each sample from its tag less to its tag plus half its length ──
  const real = {
    "THEMIS-D ions, reduced, a hole": ["reduced", ["2013-11-05T00:27:27.000", 0.0], 3.1132, ["00:27:23.882", "00:27:26.996", "00:27:30.109", "00:27:33.222", "00:27:36.335", "00:27:58.127", "00:28:01.240"]],
    "THEMIS-D electrons, reduced, a hole": ["reduced", ["2013-11-05T06:46:00.000", 0.0], 3.1132, ["06:46:47.267", "06:46:50.380", "06:46:53.493", "06:46:56.607", "06:46:59.720", "06:52:01.696", "06:52:04.809"]],
    "THEMIS-A ions, reduced, two records sent twice": ["reduced", ["2023-04-24T03:51:00.000", 0.0], 2.7414, ["03:51:33.756", "03:51:36.498", "03:51:39.239", "03:51:41.980", "03:51:44.722", "03:51:41.980", "03:51:44.722", "03:51:47.463", "03:51:50.205", "03:51:52.946"]],
    "THEMIS-A ions, full, 32 and 128 spins apart": ["full", ["2023-04-24T06:45:00.000", 0.0], 2.7414, ["06:45:30.228", "06:46:57.954", "06:48:25.679", "06:49:53.405", "06:52:18.701", "06:59:07.175", "07:04:58.081"]],
    "SWEA, from 4 s to 2 s between spectra": ["swea", ["2017-06-22T01:24:00.000", 0.0], 2, ["01:24:54.806", "01:24:58.806", "01:25:02.806", "01:25:06.806", "01:25:10.806", "01:25:12.806", "01:25:14.806", "01:25:16.806", "01:25:18.806"]],
    "SWEA, from 2 s to 4 s between spectra": ["swea", ["2017-06-22T03:45:00.000", 0.0], 2, ["03:45:14.732", "03:45:16.732", "03:45:18.732", "03:45:20.732", "03:45:22.732", "03:45:26.732", "03:45:30.732", "03:45:34.732", "03:45:38.732"]],
  };
  const windowOf = (src, t0, recs, spin) => (src === "swea" ? page(t0, mavenCSV(t0, recs)) : page(t0, themisCSV(t0, src, recs, recs, upTo(600, i => i * spin))));
  for (const [name, [src, [from], long, tags]] of Object.entries(real)) {
    const t0 = Math.floor(Date.parse(from + "Z") / 60e3) * 60e3 - 60e3, day = from.slice(0, 11), tag = tags.map(x => (Date.parse(day + x + "Z") - t0) / 1000), recs = tag.map((t, i) => ({ t, f: FLUX[i % 3] }));
    const P = windowOf(src, t0, recs, long), D = await open(P, src === "swea" ? "maven" : "tha"), ds = src === "swea" ? "swea" : "isp", S = D.sv[ds], twice = /twice/.test(name);
    ok(!!S.begin && tag.every((t, i) => twice && i > 2 && i < 7 ? true : Math.abs(S.begin[i] - (t - long / 2)) <= 0.012), `${name}: each begins half its length before its tag (${S.begin ? Array.from(S.begin, (x, i) => (x - tag[i]).toFixed(3)) : "at its tag"})`);
    ok(!!S.begin && Array.from(S.begin).every((x, i) => i === 0 || x >= S.begin[i - 1]) && Array.from(S.begin).every((x, i) => i === 0 || x >= S.end[i - 1] - 1e-9), `${name}: none begins before the one before it ends`);
    const i = tag.length - 3, z = painted(paint(P, D, ds, tag[i] - 3, tag[i] + 3, 6000), tag[i] - 3, tag[i] + 3).find(r => Math.abs(r.code - codeOf(i)) <= EPS && r.to > tag[i]);
    ok(!!z && Math.abs(z.from - (tag[i] - long / 2)) <= 0.013, `${name}: ${tags[i]} is drawn from ${z && (z.from - tag[i]).toFixed(3)} s of its tag`);
    if (src === "full") {                                      // 06:48:40 to 06:49:40, all of it in the sample of 06:48:25.679: that sample's row and colors
      const a = (Date.parse(day + "06:48:40Z") - t0) / 1000;
      clock(D); same([P.api.rowsIn(D, a, a + 60, [CLOCK, { key: "ions", spec: "isp" }]), Array.from(P.api.specRange(D, "isp", "dis", a, a + 60, false))], [["clock", "ions"], rangeOf([FLUX[2]])], `${name}: the row and the colors of the minute from 06:48:40`);
    }
  }

  // ── 6. the packaged THEMIS-A window (assets/data/hso/tha.bin): the same ──
  {
    const P = page(Date.UTC(2015, 9, 16, 11), () => null, false), D = await open(P, "tha");
    for (const ds of ["dis", "des"]) {
      const S = D.sv[ds], n = S.t.length;
      ok(!!S.begin && Math.abs(S.dt - 2.887) < 0.001 && Array.from({ length: n }, (_, i) => S.begin[i] - (S.t[i] - S.dt / 2)).every(e => Math.abs(e) < 0.003), `the packaged ${ds}: each spin from half a spin of ${S.dt.toFixed(3)} s before its tag`);
      // at five spins whose color differs from the one before: the color changes at the spin's start, not at its tag
      const at = []; for (let i = 2000; i < n && at.length < 5; i++) if ([0, 1].every(q => { const c = paint(P, D, ds, S.t[i - 1 + q] - 0.2, S.t[i - 1 + q] + 0.2, 1, null)[0]; at.c = at.c || []; at.c[q] = c; return c >= 0; }) && Math.abs(at.c[0] - at.c[1]) > 4) at.push(i);
      ok(at.length === 5 && at.every(i => { const a = S.t[i] - 2, c = paint(P, D, ds, a, a + 2.2, 2200, null); let x = c.length - 1; while (x > 0 && c[x - 1] === c[c.length - 1]) x--; return Math.abs(a + x / 1000 - (S.t[i] - S.dt / 2)) < 0.004; }), `the packaged ${ds}: the color changes at the start of the spin`);
      ok(files(P, D, ds, ds === "dis" ? "Ions" : "Electrons", 0, 100)[0].text.includes("marks the middle of a spin of 2.9 s."), `the packaged ${ds}: the README's sentence`);
    }
  }

  // ── 7. samples from beyond the window (full mode is asked for 480 s more at each end, the others for 60 s) only complete its
  //       edges: with none in the window itself there is no spectrogram, no row, and no note that names one ──
  {
    const END = 4 * HOUR, fgm = upTo(4600, i => i * 3.1), at = (...tags) => tags.map((t, i) => ({ t, f: FLUX[i % 3] })), named = (D) => (/Ion spectrogram from ([^:]*):/.exec(D.notes) || [])[1];
    for (const [src, name] of [["full", "ESA full mode"], ["gmom", "GMOM (its ESA range)"]]) for (const [what, tags, there] of [
      ["309 s after the end", [END + 309], false], ["30 s after the end", [END + 30], false], ["30 s before the start", [-30], false], ["on either side of the window", [-30, END + 30], false],
      ["10 s before the end", [END - 10], true], ["before and after the end", [END - 10, END + 30], true]]) {
      const P = page(T0, themisCSV(T0, src, at(...tags), [], fgm)), D = await open(P, "thd");
      clock(D);
      same([!!D.sv.isp, named(D) || null, P.api.rowsIn(D, 0, END, [CLOCK, { key: "ions", spec: "isp" }]).includes("ions")], [there, there ? name : null, there], `${name}, a sample ${what}: the set, the note, the row`);
      if (there) ok(D.sv.isp.t.length === tags.length, `${name}, a sample ${what}: the one from beyond the end is kept`);
    }
    // reduced mode with samples in the margin only gives way to the next source
    const red = themisCSV(T0, "reduced", at(-30), [], fgm), gm = themisCSV(T0, "gmom", at(100, 103.1), []), D = await open(page(T0, (id, p) => red(id, p) || gm(id, p)), "thd");
    same([named(D), D.sv.isp && D.sv.isp.t.length], ["GMOM (its ESA range)", 2], "reduced mode 30 s before the window, GMOM in it: GMOM is drawn, and named");
  }

  // ── 8. whole days of tags and lengths from the archives' files, where they are at hand ──
  const dir = process.env.CENTERTAGS_FIXTURES;
  for (const f of dir ? fs.readdirSync(dir).filter(f => /\.json$/.test(f)).sort() : []) {
    const J = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")), swea = !!J.n, full = /pe[ie]f$/.test(J.mode || "") , long = J.d || J.n.map(n => 2 * n);
    let off = 0, n = 0, seams = 0;
    for (let t0 = Math.floor(J.t[0] / 14400) * 14400; t0 < J.t[J.t.length - 1]; t0 += 14400) {
      const at = J.t.map((t, i) => i).filter(i => J.t[i] >= t0 - 60 && J.t[i] <= t0 + 14460);
      if (at.length < 3) continue;
      const recs = at.map(i => ({ t: J.t[i] - t0, f: FLUX[i % 3] })), P = windowOf(swea ? "swea" : full ? "full" : "reduced", t0 * 1000, recs, long[at[0]]), D = await open(P, swea ? "maven" : "tha"), S = D.sv[swea ? "swea" : "isp"];
      if (!S.begin) { ok(false, `${f}: painted from the tags on`); break; }
      ok(S.t.length === recs.length, `${f}: ${S.t.length} records of ${recs.length}`);
      for (let i = 0; i < recs.length; i++) {
        const near = i > 0 && recs[i].t - recs[i - 1].t < 0.9 * long[at[i]];           // sent twice, or a sample cut short: they share an edge
        // (two samples that meet to within a tenth of a spin share the middle of the gap: up to 65 ms where the spin changes in an eclipse)
        if (!near) { off = Math.max(off, Math.abs(S.begin[i] - (recs[i].t - long[at[i]] / 2))); n++; }
        if (i && Math.abs(recs[i].t - recs[i - 1].t - long[at[i]]) < 0.1 && S.begin[i] !== S.end[i - 1]) seams++;
      }
    }
    ok(n > 0 && off <= 0.07 && seams === 0, `${f}: each sample begins half its length before its tag, to ${(off * 1000).toFixed(0)} ms; ${seams} seams`);
    console.log(`${f}: ${n} samples begin half their length before their tag, to ${(off * 1000).toFixed(0)} ms`);
  }
  ended = true; console.log(fails ? `\n${fails} of ${passes + fails} FAILED` : `\nall ${passes} checks passed${dir ? ` (whole days: ${dir})` : ""}`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

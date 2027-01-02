#!/usr/bin/env node
/* THEMIS's ESA spectra, MAVEN's SWEA spectra and Geotail's LEP and EPIC spectra stand where they were measured, as PEACE's do (tools/peacetime_check.js).
 * Their time tags are the center of the sample:
 *  - ESA, ions and electrons, reduced and full mode: the L2 files say "marks center time of data sample" and give
 *    each sample's length, one spin (2.74 to 3.36 s), also in full mode, where only every 32nd or 128th spin is sent;
 *  - SWEA: "Time, center of sample"; one sweep of 2 s ("two-second accumulations per energy spectrum": 1), also where the
 *    spectra come 4 s apart;
 *  - LEP's key parameters: "Time, centered"; the counts of 64 s. Measured against LEP's 12-s moments at 31 boundaries on six days of 1995 to 2005: a
 *    record's middle is −0.2 s (ions) and 1.9 s (electrons) from its tag, half of them within 5 s;
 *  - EPIC's key parameters: "Time, centered"; 96 s ("8 counts/96 seconds"). Measured against LEP's counts and the field on six days of 1996 to 2020: a
 *    record's middle is within about 8 s of its tag.
 * GMOM's file says "center" too, but its tag is the start of the spin (half a spin before ESA's for the same spin): its
 * samples stand from their tags on, as they always did.
 * Until December 2026 the page painted each from its tag on: half a spin, 1 s, 32 s or 48 s late. Here a made-up step at a known time
 * must stand at that time to within a pixel, at every zoom, in each of the sources a window falls back on; the real tags and
 * lengths below (cut from the archives' files) must come out as the files say; the lines stay at their tags; the CSV keeps
 * the archive's times. A sample that is held over a view counts there, for the row and for its colors, wherever its tag is
 * (full mode: up to 430 s away); samples from beyond the window alone make no spectrogram and no note. The page's own code,
 * cut from js/hso-live.js and js/hso.js; no requests.
 * ESA measures with three energy sweeps and the archive sends them in the same channels. The page finds the sweep from the L2 file's
 * flag, from MOM's data quality and, for the ions, from the number of channels, never from the date: each sample must come out at the energies that the team's files give for its sweep.
 * HAPI does not send the energies, but the L2 file has them for every record (tools/esa_cdf.js makes such files up): a sample that the file knows must come
 * out at those, matched by its time, whatever the flags say, and the figure must not wait for the file.
 * A record set from a slow archive joins its window when it comes (Cluster's PEACE): the rows it carries come back, unless the address or the reader chose others.
 * With whole days of tags and lengths in the folder CENTERTAGS_FIXTURES ({ t, d } or { t, n } in JSON), those too.
 * A request for the flag that is not answered is said over the figure, with a button that asks again; that part looks at the page of this folder.
 * Run: node tools/centertags_check.js [a site folder]
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
require("v8").setFlagsFromString("--expose-gc"); const gc = vm.runInNewContext("typeof gc === 'function' ? gc : null");   // (to see what is kept)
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
const LOST = { lost: true }, SILENCE = { silent: true };
/** The page over [T0, T0 + 4 h]; csv(id, params) is CDAWeb's answer in text, null (it has none), LOST (it refuses) or SILENCE (it never answers);
 *  file(products), or a promise of it, the same for a subset of ESA's L2 file: its bytes in place of text. inLine: its requests wait for their turn, and
 *  leave() lets them go. patience: what the page does 60 s after such a request has left. */
function page(T0, csv, LIVE = true, file = () => null) {
  const c = {
    console: { log() {}, info() {}, warn() {}, error: console.error }, TextDecoder, URL, URLSearchParams, T0, SPAN: 4 * 3600, LIVE, missionsIndex: null,
    track: (_, p) => p, tasks: new Map(), allOf: (p) => p, orNone: (none) => () => none, inPlace() {}, letGo() {}, BrokenOff: class extends Error {}, sleep: (ms) => new Promise(r => setTimeout(r, ms / 1000)), hapiBins: async () => null, asked: [], subsets: [],
    NOW: false, trackView: (_, p) => p, AbortController, clearTimeout: () => {}, Blob, DecompressionStream,
    window: { dispatchEvent() {} }, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o.detail; } }, setTimeout: (f, ms, ...x) => (ms === 60e3 ? c.patience.push(f) : setTimeout(f, ms, ...x)), patience: [], inLine: false, signals: [], SOLO: null, MARS_WIN: new Set(), PANELS: {}, location: null,
    document: { title: "", body: { classList: { add() {}, contains: () => false }, appendChild() {} }, createElement: () => ({ setAttribute() {} }) },
    fetch: async (f) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(TOP, f), "utf8")), arrayBuffer: async () => { const b = fs.readFileSync(path.join(TOP, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } }),
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)), LUT: Uint8Array.from({ length: 768 }, (_, i) => Math.floor(i / 3)), ImageData: class { constructor(w, h) { this.data = new Uint8ClampedArray(w * h * 4); } },
    LMN: ["L", "M", "N"], cfg: { mission: "tha" }, C: { mission: "tha" }, CRAFT: { 1: { name: "THEMIS" } }, D0: { n: 1, craft: {} }, D: { craft: {} }, L: null, legendOf: (l) => l.label, clock: () => "00:00:00", gapLine: () => "", J_NOTES: [], notCome: () => "", img: null,
  };
  c.window_ = [T0 - 60e3, T0 + c.SPAN * 1000 + 60e3];
  c.hapi = async (id, params, a, b) => { c.asked.push([id, params, a, b]); const got = await csv(id, params); if (got === LOST) throw new Error("refused"); if (got === SILENCE) return new Promise(() => {}); return c.api.parseCSV(id, got, a, b); };
  c.cdas = async (id, vars, a, b, P, signal, on) => { c.subsets.push([id, vars, a, b]); c.signals.push(signal); if (c.inLine) await new Promise(r => { c.leave = r; }); if (on) on.start(); const got = await file(vars.map(v => v.split("_")[1])); if (got === LOST) throw new Error("refused"); if (got === SILENCE) return new Promise(() => {}); return got && c.api.cdfFile(null, true, null, got); };
  c.SRC = { mission: (key) => (key === "maven" ? c.api.mavenWindow() : key === "geotail" ? c.api.geotailWindow() : c.api.themis(key)) };
  c.scratch = { getContext: () => ({ putImageData: (im) => { c.img = im; } }) };
  c.W = { n: 1, drawNow() {}, awaited: () => [], view: { sv: {} }, panel: { warnings: () => [], momentless: () => ({}) } };
  const parts = [line(live, "const RE_KM ="), line(live, "const SPEC_RANGE ="), line(live, "const SILENT ="), span(live, "  const ION32 =", "  const iso ="), line(live, "const iso ="), line(live, "const sec ="),
    line(live, "const NUMERAL ="), line(live, "const num = (x)"), fn(live, "parseCSV"), fn(live, "hapiTime"), span(live, "  const stack = ", "  /** Box-car means"), fn(live, "themis"), span(live, "  const MAVEN_END =", "  /** STEREO-A, as Helios's"), fn(live, "columnSpec"), /function halfSpins/.test(live) ? fn(live, "halfSpins") : "const halfSpins = (t) => t;", span(live, "  const GEOTAIL_SCIENCE_END =", "  // ───────────────────────── TRACERS"),
    line(hso, "const pad2 ="), span(hso, "  const CSV_SUB", "  /** C's %.7g"), fn(hso, "g7"), line(hso, "const csvField ="), line(hso, "const isoMs ="), line(hso, "const BASE ="),
    span(hso, "  const unpack = ", "  /** The manifest and the context"), line(hso, "const missed ="), ...(hso.includes("function seams(") ? [fn(hso, "seams")] : []), ...["lower", "cadence", "edges", "loadMission", "runs", "specRange", "spectrogram", "table", "dataFiles"].map(name => fn(hso, name)),
    // the rows a window can have, and what a window does with those that come later or that its address names
    line(hso, "const COL ="), line(hso, "const INK ="), span(hso, "  const Vc = ", "  // ───────────────────────── the corrections, as Helios"), fn(hso, "soloURL"), span(hso, "  const keyOf =", "  /** ?solo= with a name"), fn(hso, "solo"),
    `const A = { a: 0, b: SPAN, setFocus() {} }, side = { hidden: true }, avail = (k) => has(W.view, C.mission, k), $ = () => ({ style: {} });
    function dataWindow(D, key) {
      const Cd = D.craft[key], told = []; window.addEventListener = (type, f) => { if (type === "hso-late") told.push(f); }; window.dispatchEvent = (e) => told.forEach(f => f(e));
      W = { n: key, told: 0, app: A, sideOpen: false, note() {}, drawNow() {}, redraw() { W.told++; }, view: { n: key, sv: Cd.sv, relabel: Cd.relabel }, panel: { warnings: () => [], momentless: () => ({}), table }, cfg: C = { mission: Cd.kind, stack: null, edits: {} } };
      const renderSide = () => {}, Cr = { mission: C.mission };
      ${span(hso, "    /** The figure's rows and these", "    W.rangeText = ")}
      ${line(hso, "    W.setStack =").trim()}
      W.setCraft = async () => { C.stack = MISSIONS[C.mission].stack.slice();\n${line(hso, "        if (LIVE) { const all = C.stack")}};
      W.pick = (d, x) => { const M = MISSIONS[C.mission];\n${line(hso, '        if (d.fig === "preset")')}};
      return W;
    }
    const DataWindow = dataWindow;`,
    // the figure's own lines that leave out a subplot with nothing in the window [a, b]
    "const accessor = (line) => (S) => (i) => S[line.v][i];", `function rowsIn(D, a, b, rows) {\n${span(hso, "        const inWin = ", "        if (kept.length) rows = kept;")}        return kept.map(r => r.key);\n}`];
  c.api = vm.runInContext(`"use strict";${line(live, "const stood =")}${fn(live, "orElse")}${line(live, "const flagWas =")}${line(live, "const OWN_WITHIN =")}${["gunzip", "cdfFile", "esaOwn", "esaEnergies"].map(name => fn(live, name)).join("")}${line(live, "const LITTLE_ENDIAN =")}${parts.join("\n")}\n({ cdfFile, parseCSV, themis, mavenWindow, geotailWindow, halfSpins, loadMission, lower, cadence, specRange, spectrogram, table, dataFiles, rowsIn, set, spec8, solo, soloURL })`, vm.createContext(c));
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
  P.W.view = { sv: D.sv }; P.D.craft[1] = D; P.D0 = { n: 1, craft: { 1: D } };
  P.L = { a, b, R: null, D: {}, rows: [{ row: { label, unit: "(eV)", spec: ds, range: "dis" }, specD: D.sv[ds] && D }] };   // (as draw() gives them: a set that is not there has no specD)
  return P.api.dataFiles().files;
}

// ───────────────────────── CDAWeb's answers, made up ─────────────────────────
const LOW = 1e4, HIGH = 5e7, FLUX = [1e5, 1e6, 1e7], codeOf = (i) => [64, 128, 191][i % 3], EPS = 3;
/** The HAPI text of records [time in s after T0, value, …]; times to the millisecond, as CDAWeb sends THEMIS's. */
const text = (T0, recs) => recs.map(([t, ...v]) => [new Date(T0 + Math.round(t * 1000)).toISOString(), ...v.map(x => (Number.isNaN(x) ? '"NaN"' : x))].join(",") + "\n").join("");
const row = (n, f, dead = 1) => [...new Array(dead).fill(NaN), ...new Array(n - dead).fill(f)];
/** The archive's flag of the solar-wind sweep, one a spin, where solar(t) says so; null: it has none. */
const flags = (T0, solar = () => 0) => (solar ? text(T0, upTo(4900, i => [-59 + 3 * i, solar(-59 + 3 * i)])) : null);
/** Archive answers of a THEMIS probe, all of the magnetosphere's sweep. `src` names where its spectra are: reduced, gmom or full. Each record { t: the tag, f: the flux } or, in full mode, { t, v: its values as sent }. */
function themisCSV(T0, src, ions, elec, fgm) {
  return (id, params) => {
    const p = params[0].slice(4), n = id.slice(-1);
    if (/solarwind_flag/.test(p)) return /ESA/.test(id) ? flags(T0) : null;
    if (/_L2_FGM/.test(id)) return fgm ? text(T0, fgm.map(t => [t, 30, 20, 10, 20])) : null;
    if (/_L2_ESA/.test(id) && (n === "2" || n === "3")) return src === "reduced" ? text(T0, (n === "2" ? ions : elec).map(r => [r.t, 1, 1000, ...(r.v || row(32, r.f)), 900, 900, 1100, -100, 5, 6])) : null;
    if (/_L2_GMOM/.test(id)) return src === "gmom" ? text(T0, (n === "2" ? ions : elec).map(r => [r.t, ...(r.v || row(n === "2" ? 40 : 46, r.f, 0))])) : null;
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
  function stands(P, D, ds, STEP, what, win = /^(lep|epi)/.test(ds) ? [-0.5, 6.5] : [4, 8]) {
    let worst = 0;
    for (const long of [10, 60, 600, 2 * HOUR]) for (const W of [333, 700, 1400]) for (const at of [0.31, 0.5, 0.77]) {
      const a = STEP - at * long, c = paint(P, D, ds, a, a + long, W, win), x = c.findIndex(v => v > 128), t = a + x * long / W;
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

  const HELD = "Each of these samples is drawn until the next one begins. Before a gap it ends with its own record, and so does the last of the loaded samples. Where only one record of many is sent, these two are as long as the spacing before them.";
  // ── 2. full mode: every 32nd spin, then every 128th; a sample is still one spin long, begins half a spin before its tag
  //       and stands until the next; the last one in the window has its next one from after the window ──
  for (const [SPIN, withB] of [[2.741, true], [3.36, true], [3.0, false]]) {
    const number = []; for (let k = -160; k * SPIN < 4 * HOUR + 700; k += k < 2000 ? 32 : 128) number.push(k);
    const begins = number.map(k => k * SPIN), ions = begins.map((t, i) => ({ t: t + SPIN / 2, f: FLUX[i % 3] })), fgm = withB && upTo(Math.floor(4 * HOUR / SPIN), i => i * SPIN + 1.1);
    const P = page(T0, themisCSV(T0, "full", ions, [], fgm)), D = await open(P, "thd"), what = `THEMIS full mode, spins of ${SPIN} s${withB ? "" : ", no FGM"}`;
    const a = 0, b = 4 * HOUR, W = 7200, c = paint(P, D, "isp", a, b, W), run = painted(c, a, b), k0 = begins.findIndex(t => t > a);
    // (before a gap a sample stands for as many spins as the one before it: 32 of the first 128)
    const j = number.findIndex((k, i) => i && k - number[i - 1] === 128) - 1, held = begins[j] + 32 * SPIN;
    ok(c.every((v, x) => (v < 0) === ((t) => t > held && t < begins[j + 1])((x + 0.5) * 2)), `${what}: the window is painted from edge to edge but for ${(begins[j + 1] - held).toFixed(0)} s (${c.filter(v => v < 0).length} white columns of 2 s)`);
    const drawn = run.slice(1), due = begins.slice(k0).filter(t => t < b);
    ok(drawn.length === due.length && drawn.every((r, i) => Math.abs(r.from - due[i]) <= 2.01 && Math.abs(r.code - codeOf(k0 + i)) <= EPS), `${what}: ${drawn.length} samples drawn of ${due.length}, each from its start to the next one's`);
    for (const i of [k0 + 3, k0 + 30, begins.length - 5]) {
      const t = begins[i], z = paint(P, D, "isp", t - 5, t + 5, 1000), x = z.findIndex(v => Math.abs(v - codeOf(i)) <= EPS);
      ok(Math.abs(t - 5 + x / 100 - t) <= 0.02, `${what}: sample ${i} is drawn from ${(x / 100 - 5).toFixed(2)} s from its start, ${(SPIN / 2).toFixed(2)} s before its tag`);
    }
    ok(files(P, D, "isp", "Ions", a, b)[0].text.includes(`Ion spectrogram: each time is the archive's and marks the middle of a spin of ${SPIN.toFixed(1)} s.`), `${what}: the README gives the length of a sample, not the time between two`);
    ok(files(P, D, "isp", "Ions", a, b)[0].text.includes(`\n${HELD}\n`), `${what}: and how long one is drawn`);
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
    ok(said.length === 1 && said[0].text.includes("\nNot saved, as the times of the samples lie outside the range: Ions.\n") && !/no data in the range|marks the middle|is drawn until/.test(said[0].text), `${what}: the README of a view without a tag`);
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

  // ── 3b. Geotail's LEP: a step at a known time in records of 64 s, stamped at their middle; its density stays at the tags ──
  const EE = upTo(32, i => Math.round(43 * 1.245 ** i)), EP = upTo(32, i => Math.round(31 * 1.26 ** i));
  /** CDAWeb's answer for LEP's key parameters: records { t: the tag, e, i: the counts of a channel in each of four directions, q: the quality flag }. */
  const lepCSV = (T0, recs) => (id) => (id === "GE_K0_LEP" ? text(T0, recs.map(r => [r.t, 500, 400, 0, 1800, ...new Array(128).fill(r.e), ...new Array(128).fill(r.i), r.q || 0, ...EE, ...EP])) : null);
  {
    const n = 230, begin = (i) => -92 + 64 * i, k = [77, 120], recs = upTo(n, i => ({ t: begin(i) + 32, e: i < k[0] ? 10 : 2500, i: i < k[1] ? 10 : 2500 })), tag = recs.map(r => r.t).filter(t => t >= -60 && t <= 4 * HOUR + 60);
    const P = page(T0, lepCSV(T0, recs)), D = await open(P, "geotail"), at = (ds, tags) => ok(D.sv[ds].t.length === tags.length && tags.every((t, i) => Math.abs(D.sv[ds].t[i] - t) < 1e-3), `LEP ${ds}: the times are the archive's`);
    for (const [ds, i, label, name] of [["lepE", k[0], "LEP e^{−}", "LEP electron"], ["lepI", k[1], "LEP ions", "LEP ion"]]) {
      const w = stands(P, D, ds, begin(i), name); console.log(`${name} counts: the step at ${begin(i).toFixed(0)} s is drawn to ${(w * 1000).toFixed(0)} ms`); at(ds, tag);
      const got = files(P, D, ds, label, 3000, 6000);
      ok(got[0].text.includes(`${name} spectrogram: each time is the archive's and marks the middle of a record of 64.0 s.\n`) && got[0].text.includes(`\n${HELD}\n`), `${name}: the README's sentences`);
      same(got[1].text.trim().split("\n").slice(1).map(l => l.split(",")[0]), tag.filter(t => t >= 3000 && t <= 6000).map(t => new Date(T0 + Math.round(t * 1000)).toISOString()), `${name}: the archive's times in the CSV`);
      same(files(P, D, ds, label, begin(i) + 2, begin(i) + 20)[0].text.includes("\nNot saved, as the times of the samples lie outside the range: LEP "), true, `${name}: the README of a view without a tag`);
    }
    at("lep", tag); ok(!D.sv.lep.begin, "LEP's density and speed stand at their tags");
    // the whole window is painted: its first and last seconds lie in records whose tags are up to 32 s outside
    for (const from of [0, 11, 31, 33, 52, 63]) { const Q = page(T0 + from * 1000, lepCSV(T0, recs)), E = await open(Q, "geotail"); ok(["lepE", "lepI"].every(ds => !paint(Q, E, ds, 0, 4 * HOUR, 7200, [-0.5, 4.5]).includes(-1)), `LEP, a window that opens ${from} s later: painted to both ends`); }
    // a record that its quality flag marks is blank for its own 64 s, no more
    const bad = recs.map((r, i) => (i === 90 ? { ...r, q: 2 } : r)), B = page(T0, lepCSV(T0, bad)), G = await open(B, "geotail"), c = painted(paint(B, G, "lepE", begin(88), begin(94), 6 * 640, [-0.5, 4.5]), begin(88), begin(94));
    same(c.map(r => [r.from, r.to].map(t => Math.round((t - begin(90)) * 10) / 10)), [[-128, 0], [64, 256]], "LEP: a record of poor quality leaves its own 64 s white");
  }
  // where the tags do not give a record's length, it is 64 s: one record alone, and two with one missing between them
  for (const tags of [[7000], [7000, 7128], [7000, 8728]]) {
    const P = page(T0, lepCSV(T0, tags.map(t => ({ t, e: 40, i: 40 })))), D = await open(P, "geotail");
    for (const ds of ["lepE", "lepI"]) same(D.sv[ds].begin && [Array.from(D.sv[ds].begin), Array.from(D.sv[ds].end)], [tags.map(t => t - 32), tags.map(t => t + 32)], `LEP ${ds}, ${tags.length} record${tags.length > 1 ? `s ${tags[1] - tags[0]} s apart` : ""}: each lasts from 32 s before its tag to 32 s after it`);
  }
  {
    // real records at the shock of 2005-01-21 (all electron counts of a record, /128): the 3-s field turns between 18:47:52 and 18:47:55, which lies in the
    // record of 18:48:00. It has 0.6 of the step: it was counted from about 18:47:28 to 18:48:32
    const T1 = Date.UTC(2005, 0, 21, 16), t = (h, m, s) => (h - 16) * 3600 + m * 60 + s, real = [[t(18, 45, 52), 96299], [t(18, 46, 56), 101347], [t(18, 48, 0), 201852], [t(18, 49, 4), 269838], [t(18, 50, 8), 249482]];
    const P = page(T1, lepCSV(T1, real.map(([t, c]) => ({ t, e: Math.round(c / 128), i: 5 })))), D = await open(P, "geotail"), S = D.sv.lepE, TURN = t(18, 47, 53), i = Array.from(S.t).findIndex((x, i) => S.begin && S.begin[i] <= TURN && TURN < S.end[i]);
    ok(i === 2 && S.begin[i] === t(18, 47, 28) && S.end[i] === t(18, 48, 32), `LEP, 2005-01-21: the turn of the field at 18:47:53 stands in record ${i}, which has part of the step`);
    const part = (real[2][1] - (real[0][1] + real[1][1]) / 2) / ((real[3][1] + real[4][1]) / 2 - (real[0][1] + real[1][1]) / 2), after = i < 0 ? 0 : (S.end[i] - TURN) / 64;
    ok(Math.abs(part - after) < 0.05, `LEP, 2005-01-21: ${part.toFixed(2)} of the step in a record of which ${after.toFixed(2)} came after the turn`);
  }

  // ── 3c. Geotail's EPIC ions: the same in records of 96 to 97.9 s; the electrons are a line and stay at their tags ──
  /** CDAWeb's answer for EPIC's key parameters: records { t: the tag, f: the ion flux of a channel, e: the electron flux }. */
  const EPIC_SAYS = "The energies of EPIC's ion channels come from one table for all records. They are not checked for each record.";
  const epiCSV = (T0, recs) => (id) => (id === "GE_K0_EPI" ? text(T0, recs.map(r => [r.t, ...new Array(12).fill(r.f), r.e || 5])) : null);
  for (const LONG of [96, 97.4, 97.9]) {
    const n = 155, begin = (i) => -140 + LONG * i, k = 71, recs = upTo(n, i => ({ t: begin(i) + LONG / 2, f: i < k ? 10 : 1e4 })), tag = recs.map(r => r.t).filter(t => t >= -60 && t <= 4 * HOUR + 60), what = `EPIC ions, records of ${LONG} s`;
    const P = page(T0, epiCSV(T0, recs)), D = await open(P, "geotail"), at = (ds) => D.sv[ds].t.length === tag.length && tag.every((t, i) => Math.abs(D.sv[ds].t[i] - t) <= 0.001);
    const w = stands(P, D, "epi", begin(k), what); console.log(`${what}: the step at ${begin(k).toFixed(1)} s is drawn to ${(w * 1000).toFixed(0)} ms`);
    ok(at("epi"), `${what}: the times are the archive's`); ok(at("epiE") && !D.sv.epiE.begin, `${what}: EPIC's electron line stands at its tags`);
    const got = files(P, D, "epi", "EPIC ions", 3000, 6000);
    ok(got[0].text.includes(`EPIC ion spectrogram: each time is the archive's and marks the middle of a record of ${LONG.toFixed(1)} s.\n${EPIC_SAYS}\n`) && got[0].text.includes(`\n${HELD}\n`), `${what}: the README's sentences`);
    same(got[1].text.trim().split("\n").slice(1).map(l => l.split(",")[0]), tag.filter(t => t >= 3000 && t <= 6000).map(t => new Date(T0 + Math.round(t * 1000)).toISOString()), `${what}: the archive's times in the CSV`);
    for (const from of [0, 17, 33, 49, 50, 66, 81, 95]) { const Q = page(T0 + from * 1000, epiCSV(T0, recs)), E = await open(Q, "geotail"); ok(!paint(Q, E, "epi", 0, 4 * HOUR, 7200, [-0.5, 6.5]).includes(-1), `${what}, a window that opens ${from} s later: painted to both ends`); }
  }
  for (const tags of [[7000], [7000, 7192]]) {
    const P = page(T0, epiCSV(T0, tags.map(t => ({ t, f: 40 })))), S = (await open(P, "geotail")).sv.epi;
    same(S.begin && [Array.from(S.begin), Array.from(S.end)], [tags.map(t => t - 48), tags.map(t => t + 48)], `EPIC ions, ${tags.length} record${tags.length > 1 ? "s with one missing between them" : ""}: each lasts from 48 s before its tag to 48 s after it`);
  }
  // a view of one or two records has too few values for a color range of its own: the fixed one must be of LEP's counts and EPIC's fluxes, not of eV fluxes
  {
    const L = page(T0, lepCSV(T0, upTo(9, i => ({ t: 6000 + 64 * i, e: i % 2 ? 0 : 700, i: 0 })))), E = await open(L, "geotail"), X = page(T0, epiCSV(T0, upTo(9, i => ({ t: 6000 + 96 * i, f: 7 })))), F = await open(X, "geotail");
    E.sv.lepE.specLog.fill(NaN, 5 * 32 + 20);                    // (the record at 6320 s has 20 channels with counts)
    E.sv.lepE.specLog.fill(2, 5 * 32, 5 * 32 + 20);
    same([L.api.specRange(E, "lepE", "counts", 6310, 6330, false), X.api.specRange(F, "epi", "nflux", 6200, 6260, false)].map(r => Array.from(r)), [[0, 5], [-3, 4]], "the colors of a view of one LEP record, and of one of EPIC");
    same(Array.from(X.api.specRange(F, "epi", "nflux", 6000, 6500, false)), [-2, 1], "EPIC in a view of five records: its own range");
    same([["hepl", "nflux"], ["des", "des"], ["dis", "dis"]].map(([ds, key]) => Array.from(X.api.specRange({ ...F, sv: { [ds]: { ...F.sv.epi } } }, ds, key, 6200, 6260, false))), [[4, 9], [4, 9], [3, 7]], "the fixed ranges of the other spectra");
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
    ok(Math.abs(run[149].to - (begins[149] + SPIN)) <= px + 0.002, "the last spin before a hole ends with its measurement");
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

  // ── 6. the packaged THEMIS-A and Cluster 4 windows (assets/data/hso/tha.bin and c4.bin, PEACE's tags as ESA's archive sent them): the same ──
  for (const [key, ds, title, spin, tol] of [["tha", "dis", "Ions", 2.887, 0.003], ["tha", "des", "Electrons", 2.887, 0.003], ["c4", "esp", "PEACE e^{−}", 4.134, 0.006]]) {   // (PEACE's tags come 4.125 to 4.143 s apart)
    const P = page(Date.UTC(2015, 9, 16, 11), () => null, false), D = await open(P, key);
    const S = D.sv[ds], n = S.t.length;
    ok(!!S.begin && Math.abs(S.dt - spin) < 0.002 && Array.from({ length: n }, (_, i) => S.begin[i] - (S.t[i] - S.dt / 2)).every(e => Math.abs(e) < tol), `the packaged ${ds}: each spin from half a spin of ${S.dt.toFixed(3)} s before its tag`);
    // at five spins whose color differs from the one before: the color changes at the spin's start, not at its tag
    const at = []; for (let i = 2000; i < n && at.length < 5; i++) if ([0, 1].every(q => { const c = paint(P, D, ds, S.t[i - 1 + q] - 0.2, S.t[i - 1 + q] + 0.2, 1, null)[0]; at.c = at.c || []; at.c[q] = c; return c >= 0; }) && Math.abs(at.c[0] - at.c[1]) > 4) at.push(i);
    ok(at.length === 5 && at.every(i => { const a = S.t[i] - 0.7 * spin, c = paint(P, D, ds, a, a + 3.2, 3200, null); let x = c.length - 1; while (x > 0 && c[x - 1] === c[c.length - 1]) x--; return Math.abs(a + x / 1000 - (S.t[i] - S.dt / 2)) < tol + 0.001; }), `the packaged ${ds}: the color changes at the start of the spin`);
    ok(files(P, D, ds, title, 0, 100)[0].text.includes(`marks the middle of a spin of ${spin.toFixed(1)} s.`), `the packaged ${ds}: the README's sentence`);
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

  // ── 8. ESA's sweeps, first the electrons'. The energies below are those of the team's L2 files, as sent (high → low) ──
  {
    const FILE = {
      solar: ["thb", [7800.98, 6722.74, 5279.71, 4147.18, 3257.07, 2558.42, 2009.3, 1578.29, 1239.68, 973.93, 764.86, 600.08, 472.44, 370.05, 290.99, 228.12, 179.55, 141.45, 110.97, 87.15, 68.58, 53.82, 41.91, 33.34, 25.72, 20.48, 16.19, 12.38, 10.0, 7.62, 5.72, 4.76]],   // ARTEMIS-P1, 2009-12-09
      magnetosphere: ["thb", [31209.62, 26360.92, 20025.84, 15213.33, 11557.16, 8779.67, 6669.88, 5066.82, 3849.05, 2924.65, 2221.23, 1687.35, 1281.59, 974.41, 739.62, 561.5, 427.2, 324.33, 246.7, 187.17, 142.4, 108.58, 82.39, 62.39, 47.62, 36.2, 27.62, 20.48, 15.72, 12.38, 9.05, 7.14]],
      low: ["tha", [29932.34, 18023.01, 9503.04, 5022.01, 2664.19, 1423.23, 770.75, 426.58, 243.83, 147.36, 95.98, 67.38, 51.87, 42.66, 36.84, 32.96, 30.05, 27.63, 25.21, 23.27, 21.33, 19.39, 17.45, 15.51, 13.57, 11.63, 9.7, 7.76, 5.82, 3.88, 1.94, 0]],   // THEMIS-A, 2016-12-01
    };
    // a value of its own in each channel, the highest (served first) empty, as the archive sends it
    const vals = (k = 1) => [NaN, ...upTo(31, c => k * 10 ** (4 + c / 10))], tags = upTo(200, i => 1000 + 3 * i), elec = tags.map(t => ({ t, v: vals() })), END = tags[199] + 1.5;
    const mom = (q) => text(T0, upTo(4900, i => [-60 + 3 * i, q, 5, 1, 2, 3, 10, 10, 10]));
    /** The window of a probe whose archive has these answers; asked: what it asked for. */
    const make = async (key, { t0 = T0, flag = flags(t0), copy = null, quality = mom(0), src = "reduced", e = elec, i = [], ionq = null, file, again = null } = {}) => {
      const base = themisCSV(t0, src, i, e, upTo(4800, i => 3 * i)), P = page(t0, (id, p) => (/solarwind_flag/.test(p[0]) ? (/ESA@6/.test(id) ? flag : /MOM@3/.test(id) ? copy : null) : /MOM@1/.test(id) ? quality : /MOM@0/.test(id) ? ionq : (again && again(id, p)) || base(id, p)), true, file);
      return { P, D: await open(P, key) };
    };
    const saved = (P, D, ds = "esp") => { const f = files(P, D, ds, ds === "esp" ? "Electrons" : "Ions", 900, 1700); return f.slice(1).map(x => { const L = x.text.trim().split("\n").map(l => l.split(",")); return { E: L[0].slice(1).map(Number), at: L.slice(1).map(l => l[0]), rows: L.slice(1).map(l => l.slice(1).map(Number)), said: f[0].text.split("\n").find(l => l.startsWith(x.name)) }; }); };
    /** Every flux stands at its own channel's energy, to a thousandth, but for the empty highest and for one without an energy in the file. */
    const right = (g, E, k = 1) => { const due = vals(k).map((v, c) => [E[c], v]).filter(([e, v]) => e > 0 && v > 0).sort((p, q) => p[0] - q[0]); return g.E.length === due.length && due.every(([e, v], j) => Math.abs(g.E[j] / e - 1) < 1.3e-3 && g.rows.every(r => Math.abs(r[j] / v - 1) < 1e-4)); };
    for (const [name, opt, sweep] of [["solar", { flag: flags(T0, () => 1) }, "solar-wind"], ["magnetosphere", {}, "magnetosphere"], ["low", { quality: mom(20) }, "low-energy"]]) {
      const [key, E] = FILE[name], { P, D } = await make(key, opt), g = saved(P, D);
      ok(g.length === 1 && right(g[0], E), `the ${sweep} sweep: every flux at its energy in the team's file`);
      ok(g.length === 1 && g[0].said.endsWith(`These samples were measured with ESA's ${sweep} sweep. Its energies are from a table in the page.`), `the ${sweep} sweep: the README names it`);
      ok(!D.banner, `the ${sweep} sweep: nothing to say over the figure`);
    }
    // the same answers on any date
    for (const day of ["2007-06-01", "2010-01-01", "2012-01-01", "2016-06-01", "2020-01-01", "2026-01-01"]) for (const [key, E, opt] of [["thb", FILE.solar[1], (t0) => ({ flag: flags(t0, () => 1) })], ["thc", FILE.magnetosphere[1].map(e => e / 0.98247 * 0.99381), () => ({})], ["tha", FILE.magnetosphere[1].map(e => e / 0.98247), () => ({})]]) {
      const t0 = Date.parse(day + "T04:00:00Z"), { P, D } = await make(key, { t0, quality: text(t0, upTo(4900, i => [-60 + 3 * i, 0, 5, 1, 2, 3, 10, 10, 10])), ...opt(t0) }), g = saved(P, D);
      ok(g.length === 1 && right(g[0], E), `${key} on ${day}: at the sweep that the archive names, whatever the date`);
    }
    // a change of sweep: from one sample to the next, no color carried over it, and a flag that stands alone for one spin is not one
    {
      const at = 1300, lone = 1120, e = tags.map((t, i) => ({ t, v: vals().map((v, c) => (c === 9 && t === (i % 2 ? at + 1 : at) ? NaN : v)) })), { P, D } = await make("thc", { flag: flags(T0, t => +(t < at && t !== lone)), e }), g = saved(P, D);
      const n = tags.filter(t => t < at).length;
      same(g.map(x => x.at.length), [n, 200 - n], "a change of sweep: the samples before it and after it");
      ok(g[0] && right(g[0], FILE.solar[1].map(x => x / 0.98247 * 0.99381)) && g[1] && g[1].E.length === 31 && Math.abs(g[1].E[30] / (26360.92 / 0.98247 * 0.99381) - 1) < 1.3e-3, "a change of sweep: each part at its own energies");
    }
    // an empty channel takes the value before it, but not across a change of sweep
    {
      const e = tags.map((t, i) => ({ t, v: vals(t < 1300 ? 1 : 100).map((v, c) => (c === 16 && (t === 1150 || t === 1300) ? NaN : v)) })), { P, D } = await make("thd", { flag: flags(T0, t => +(t < 1299)), e });
      const cell = (t, E) => { const S = D.sv.esp, [e0, e1] = D.erange.esp, H = 400; P.api.spectrogram({ drawImage() {} }, { x: 0, y: 0, w: 1, h: H }, t - 0.2, t + 0.2, D, "esp", false, 1, [2, 9]); return new Uint32Array(P.img.data.buffer)[Math.round((e1 - Math.log10(E)) / (e1 - e0) * H - 0.5)] !== 0xffffffff; };
      same([cell(1150, FILE.solar[1][16]), cell(1300, FILE.magnetosphere[1][16]), cell(1303, FILE.magnetosphere[1][16])], [true, false, true], "an empty channel: filled within a sweep, white at a change");
    }
    // no flag in ESA's file: MOM's copy; none there: the row is left out, and that is said; fill (255) is no flag
    {
      const a = await make("thb", { flag: null, copy: flags(T0, () => 1) }), g = saved(a.P, a.D);
      ok(g.length === 1 && right(g[0], FILE.solar[1]) && a.P.asked.some(([id]) => id === "THB_L2_MOM@3"), "without ESA's flag, MOM's copy is read");
      const b = await make("thb", {}); ok(!b.P.asked.some(([id]) => /MOM@3/.test(id)), "and only then");
      for (const [what, flag] of [["no flag", null], ["fill for the flag", flags(T0, () => 255)]]) { const c = await make("thb", { flag }); same([!!c.D.sv.esp, c.D.banner], [false, "The electron spectrogram is left out. The energies of these samples are not known."], `${what} anywhere`); }
      const d = await make("thb", { flag: text(T0, upTo(100, i => [900 + 3 * i, 1])) }), k = saved(d.P, d.D), n = tags.filter(t => t <= 1197 + 300).length;
      ok(d.D.banner === `${200 - n} of 200 electron samples are not drawn. The energies of these samples are not known.` && k.length === 1 && k[0].at.length === n, `flags that end early: ${d.D.banner}`);
    }
    // a sample without a flag of its own: what the samples before and after it have, never a flag from a gap between them. As on ARTEMIS-P1 from
    // 2008-08-15 12:22:42 on: no samples between 27 and 78 s; flags of 1 to 63 s, then of 0 at 66 and 75 s and of 1 at 87 s and from 120 s on
    {
      const spins = upTo(400, i => 1000 + 3.007 * i), e = spins.filter((_, i) => i < 9 || i > 25).map(t => ({ t, v: vals() })), shown = (i0, i1) => spins.slice(i0, i1).filter(t => t <= 1700).length;
      const said = (at, value) => text(T0, spins.flatMap((t, i) => (at(i) ? [[t, ...value(i)]] : [])));
      const a = await make("thb", { e, flag: said(i => i < 23 || i === 25 || i === 29 || i > 39, i => [+(i !== 22 && i !== 25)]) }), g = saved(a.P, a.D);
      same([g.map(x => x.at.length), g.length === 1 && right(g[0], FILE.solar[1]), a.D.banner], [[9 + shown(26)], true, null], "flags of 0 in a gap between solar-wind samples: all of these at the solar wind's energies");
      const b = await make("thb", { e, flag: said(i => i < 9 || i > 39, i => [+(i < 9)]) }), k = saved(b.P, b.D);
      same([k.map(x => x.at.length), b.D.banner], [[9, shown(40)], `14 of ${e.length} electron samples are not drawn. The energies of these samples are not known.`], "samples without a flag between two sweeps: not drawn, and that is said");
      ok(k.length === 2 && right(k[0], FILE.solar[1]) && right(k[1], FILE.magnetosphere[1]), "the samples before and after them: each at its own sweep's energies");
      const c = await make("tha", { e, quality: said(i => i < 26 || i > 30, i => [i > 8 && i < 26 ? 0 : 20, 5, 1, 2, 3, 10, 10, 10]) }), h = saved(c.P, c.D);
      same([h.length === 1 && right(h[0], FILE.low[1]), c.D.banner], [true, null], "MOM's quality from a gap between low-energy samples is not used");
      const d = await make("thb", { flag: text(T0, tags.map(t => [t - 1.5, 1])) }), m = saved(d.P, d.D);
      same([m.length === 1 && right(m[0], FILE.solar[1]), d.D.banner], [true, null], "flags that stand half a spin before their samples are read");
    }
    // a request for the flag that is not answered: said so, with a button that asks again; the archive's word that it has none is not that
    {
      const NOT = "CDAWeb did not answer the request for the flag of ESA's energy sweep. ", OUT = "The electron spectrogram is left out. The energies of these samples are not known.";
      for (const [what, flag, copy, banner, again] of [["neither file answers", LOST, LOST, NOT + OUT, true], ["ESA's does not, MOM's has none", LOST, null, NOT + OUT, true], ["MOM's does not, ESA's has none", null, LOST, NOT + OUT, true], ["ESA's request stays without an answer", SILENCE, null, NOT + OUT, true], ["neither has a flag", null, null, OUT, false]]) {
        const c = await make("thb", { flag, copy }); same([!!c.D.sv.esp, c.D.banner, c.D.again], [false, banner, again], what);
        if (again) ok(!c.P.asked.some(([id, [p]]) => /GMOM@3|ESA@1/.test(id) && /en_eflux/.test(p)), `${what}: no other electron spectra are asked for`);
      }
      const c = await make("thb", { flag: LOST, copy: flags(T0, () => 1) }); same([right(saved(c.P, c.D)[0], FILE.solar[1]), c.D.banner, c.D.again], [true, null, false], "ESA's does not answer, MOM's has the flag");
      const g = await make("thb", { src: "gmom", flag: LOST, copy: LOST, e: tags.map(t => ({ t: t - 1.5, f: 1e6 })) }); same([!!g.D.sv.esp, g.D.banner, g.D.again], [false, NOT + OUT, true], "GMOM without an answer for the flag");
      const l = await make("tha", { flag: LOST, copy: LOST, quality: mom(4) }); same([right(saved(l.P, l.D)[0], FILE.low[1]), l.D.banner, l.D.again], [true, null, false], "the low-energy sweep needs no flag");
      const q = await make("tha", { quality: LOST }); same([!!q.D.sv.esp, q.D.banner, q.D.again], [true, "CDAWeb did not answer the request for MOM's data quality. The quality marks ESA's low-energy sweep. The electron samples are drawn as if that sweep was not used.", true], "THEMIS-A without an answer for MOM");
      const d = await make("thd", { quality: LOST }); same([d.D.banner, d.D.again], [null, false], "THEMIS-D without an answer for MOM: nothing is said");
    }
    // the ions: the solar wind's sweep has 16 channels, the two others have 24 or 32. The energies are those of the team's L2 files, as sent
    {
      const hot = [25213.44, 21296.3, 16178.35, 12290.45, 9336.73, 7092.87, 5388.42, 4093.36, 3109.55, 2362.75, 1794.47, 1363.17, 1035.36, 787.2, 597.52, 453.62], cold = [23757.54, 14305.0, 7542.64, 3986.01, 2114.59, 1129.63, 611.75, 338.58, 193.53, 116.96, 76.18, 53.48, 41.17, 33.86, 29.24, 26.16];
      const ION = {
        solarB: ["thb", [6223.15, 5255.38, 3992.66, 3033.52, 2304.41, 1750.54, 1329.89, 1010.17, 767.76, 582.76, 442.42, 336.6, 255.55, 194.38, 147.47, 112.2]],   // ARTEMIS-P1, 2008-08-02
        solarC: ["thc", [6297.77, 5318.4, 4040.54, 3069.9, 2332.04, 1771.53, 1345.83, 1022.29, 776.97, 589.75, 447.73, 340.64, 258.61, 196.71, 149.24, 113.55]],     // ARTEMIS-P2, 2009-10-15
        low32: ["tha", [...cold, 23.85, 21.93, 20.01, 18.47, 16.93, 15.39, 13.85, 12.31, 10.77, 9.23, 7.7, 6.16, 4.62, 3.08, 1.54, 0]], low24: ["tha", [...cold, 22.89, 19.24, 16.16, 13.08, 10.0, 6.93, 3.85, 0.77]],   // THEMIS-A, 2016-11-20
        wide32: ["tha", [...hot, 345.12, 262.01, 199.3, 151.21, 115.04, 87.72, 66.56, 50.4, 38.48, 29.24, 22.32, 16.54, 12.7, 10.0, 7.31, 5.77]], wide24: ["tha", [...hot, 303.57, 175.25, 101.38, 58.48, 33.86, 19.43, 11.35, 6.54]],   // THEMIS-A, 2007-06-20
        wideB: ["thb", [24590.88, 20770.46, 15778.89, 11986.99, 9106.19, 6917.73, 5255.38, 3992.28, 3032.77, 2304.41, 1750.17, 1329.51, 1009.8, 767.76, 582.76, 442.42, 336.6, 255.55, 194.38, 147.47, 112.2, 85.56, 64.92, 49.16, 37.53, 28.52, 21.76, 16.14, 12.38, 9.76, 7.13, 5.63]],   // ARTEMIS-P1, 2007-08-15
      };
      const say = (sweep) => `These samples were measured with ESA's ${sweep} sweep. Its energies are from a table in the page.`, NONE = "The energies of these samples are not known.", QUIET = { quality: mom(0), ionq: mom(0) };
      /** n live channels as sent: a value of its own in each, the highest empty; the rest of the 32 is fill. */
      const sent = (n, len = 32) => upTo(len, c => (c > 0 && c < n ? 10 ** (4 + c / 10) : NaN)), ions = (n) => tags.map(t => ({ t, v: sent(n) }));
      const near = (x, e) => Math.abs(x / e - 1) < (e < 2 ? 4e-3 : 1.3e-3);                              // (the energies above have two decimals)
      const fits = (g, E) => { const due = E.map((e, c) => [e, 10 ** (4 + c / 10)]).filter(([e], c) => c > 0 && e > 0).reverse(); return g.E.length === due.length && due.every(([e, v], j) => near(g.E[j], e) && g.rows.every(x => Math.abs(x[j] / v - 1) < 1e-4)); };
      for (const [name, opt, sweep] of [["solarB", { flag: flags(T0, () => 1) }, "solar-wind"], ["solarC", { flag: flags(T0, () => 1) }, "solar-wind"], ["low32", { quality: mom(20), ionq: mom(8) }, "low-energy"], ["low24", { quality: mom(20), ionq: mom(24) }, "low-energy"],
        ["wide32", QUIET, "magnetosphere"], ["wide24", { quality: mom(0), ionq: mom(20) }, "magnetosphere"], ["wideB", {}, "magnetosphere"]]) for (const src of ["reduced", "full"]) {
        const [key, E] = ION[name]; if (src === "full" && E.length === 24) continue;                       // (full mode has 32 or 16)
        const { P, D } = await make(key, { ...opt, src, i: ions(E.length), e: src === "full" ? tags.map(t => ({ t, f: 1e6 })) : elec }), g = saved(P, D, "isp"), what = `ions, ${name}, ${src} mode`;
        ok(g.length === 1 && g[0].at.length === 200 && fits(g[0], E), `${what}: every flux at its energy in the team's file: ${g.map(x => x.E).join(" | ")}`);
        ok(g.length === 1 && g[0].said.endsWith(say(sweep)), `${what}: the README names the sweep: ${g[0] && g[0].said}`);
        same([D.banner, D.again], [null, false], `${what}: nothing to say over the figure`);
      }
      // GMOM's ESA part, low → high, then the SST's energies; the ESA energies are those of reduced mode less the highest
      for (const [name, opt, n] of [["solarC", { flag: flags(T0, () => 1) }, 32], ["low32", { quality: mom(0), ionq: mom(8) }, 48], ["low24", { quality: mom(0), ionq: mom(8) }, 40], ["wide32", QUIET, 48], ["wide24", QUIET, 40]]) {
        const [key, E] = ION[name], { P, D } = await make(key, { ...opt, src: "gmom", i: tags.map(t => ({ t: t - 1.5, v: upTo(48, c => (c < n ? 10 ** (4 + c / 10) : NaN)) })), e: tags.map(t => ({ t: t - 1.5, f: 1e6 })) }), g = saved(P, D, "isp");
        const due = E.slice(1).reverse().map((x, c) => [x, 10 ** (4 + c / 10)]).filter(([x]) => x > 0 && x < 24000);
        ok(g.length === 1 && g[0].E.length === due.length && due.every(([x, v], j) => near(g[0].E[j], x) && g[0].rows.every(y => Math.abs(y[j] / v - 1) < 1e-4)), `ions, ${name}, GMOM: every flux at its energy: ${g.map(x => x.E).join(" | ")}`);
        same(D.banner, null, `ions, ${name}, GMOM: nothing to say over the figure`);
      }
      // a change of sweep within the window, and a flag that stands alone for one spin
      {
        const at = 1300, lone = 1120, n = tags.filter(t => t < at).length, mixed = ions(16).slice(0, n).concat(ions(32).slice(n));
        const a = await make("thb", { flag: flags(T0, t => +(t < at && t !== lone)), i: mixed }), g = saved(a.P, a.D, "isp");
        same([g.map(x => x.at.length), g.length === 2 && fits(g[0], ION.solarB[1]) && fits(g[1], ION.wideB[1]), a.D.banner], [[n, 200 - n], true, null], "ions, from the solar wind's sweep to the magnetosphere's: each part at its own energies");
        const b = await make("tha", { quality: mom(0), ionq: text(T0, upTo(4900, k => [-60 + 3 * k, -60 + 3 * k < at - 1 ? 8 : 0, 5, 1, 2, 3, 10, 10, 10])), i: ions(32) }), k = saved(b.P, b.D, "isp");
        same([k.map(x => x.at.length), k.length === 2 && fits(k[0], ION.low32[1]) && fits(k[1], ION.wide32[1]), b.D.banner], [[n, 200 - n], true, null], "ions, from the low-energy sweep to the magnetosphere's: each part at its own energies");
        // no flag for 40 s about the change: samples of 16 channels take what the others of 16 have, those of 32 need none (ARTEMIS-P2, 2020-03-13 16:16:07)
        const gap = flags(T0, t => +(t < at)).split("\n").filter((_, k) => Math.abs(-59 + 3 * k - at) > 40).join("\n"), c = await make("thb", { flag: gap, i: mixed }), h = saved(c.P, c.D, "isp");
        same([h.map(x => x.at.length), h.length === 2 && fits(h[0], ION.solarB[1]) && fits(h[1], ION.wideB[1]), c.D.banner, c.D.again], [[n, 200 - n], true, `27 of 200 electron samples are not drawn. ${NONE}`, false], "ions, no flag about the change");
        // two samples of 16 among those of 32 without flags of their own: the flags on both sides name the magnetosphere's sweep (ARTEMIS-P1, 2007-08-15
        // 11:15:13); with no flags at all nothing says whose they are, and that is said
        const few = ions(32).map((x, k) => (k === n || k === n + 1 ? { t: x.t, v: sent(16) } : x));
        for (const [what, flag, banner] of [["the flags on both sides", flags(T0).split("\n").filter((_, k) => Math.abs(-59 + 3 * k - at) > 40).join("\n"), null], ["no flags", null, `The electron spectrogram is left out. 2 of 200 ion samples are not drawn. ${NONE}`]]) {
          const c = await make("thb", { flag, i: few }), v = saved(c.P, c.D, "isp"); same([v.map(x => x.at.length), v.length === 1 && fits(v[0], ION.wideB[1]), c.D.banner], [[198], true, banner], `ions, two samples of 16 channels among those of 32, ${what}`);
        }
      }
      // full mode sends one spin of 128: a sample without a flag of its own takes that of the one 384 s before it (ARTEMIS-P2, 2020-03-13 17:20)
      {
        const far = upTo(30, k => 1000 + 384 * k), n = 12, near = (t) => Math.abs(t - far[n - 1]) < 100, { P, D } = await make("thb", { src: "full", flag: flags(T0, t => +(t < far[n] - 9)).split("\n").filter((_, k) => !near(-59 + 3 * k)).join("\n"), i: far.map((t, k) => ({ t, v: sent(k < n ? 16 : 32) })), e: far.map(t => ({ t, f: 1e6 })) });
        P.W.view = { sv: D.sv }; const S = D.sv.isp; same([[...S.tabled].filter(Boolean).length, [...S.eidx].map(k => S.sweeps[k]), D.banner], [30, far.map((_, k) => (k < n ? "solar-wind" : "magnetosphere")), null], "ions, full mode, no flag at the last sample before the change");
      }
      // a lone sample of 16 channels in the magnetosphere's sweep has other energies (THEMIS-A, 2007-06-20 10:38:26): not drawn, not in the files
      { const { P, D } = await make("thb", { i: ions(32).map((x, k) => (k === 60 ? ions(16)[0] : x)).map((x, k) => ({ ...x, t: tags[k] })) }), g = saved(P, D, "isp"); same([g.map(x => x.at.length), D.banner], [[199], null], "one ion sample of 16 channels in the magnetosphere's sweep"); }
      // without the flag: the ions of 16 channels are left out with the electrons, and the button asks again; those of 32 are drawn as ever
      {
        const NOT = "CDAWeb did not answer the request for the flag of ESA's energy sweep. ", BOTH = `The ion and electron spectrograms are left out. ${NONE}`;
        for (const [what, flag, copy, banner, again] of [["no answer", LOST, LOST, NOT + BOTH, true], ["neither file has one", null, null, BOTH, false]]) {
          const c = await make("thb", { flag, copy, i: ions(16) }); same([!!c.D.sv.isp, !!c.D.sv.esp, c.D.banner, c.D.again], [false, false, banner, again], `ions of 16 channels without the flag, ${what}`);
          same(c.P.asked.some(([id, [p]]) => /GMOM@2|ESA@0/.test(id) && /en_eflux/.test(p)), !again, `ions of 16 channels without the flag, ${what}: other ion spectra are asked for`);
          const w = await make("thb", { flag, copy, i: ions(32) }), g = saved(w.P, w.D, "isp"); same([g.length === 1 && fits(g[0], ION.wideB[1]), w.D.banner], [true, (again ? NOT : "") + `The electron spectrogram is left out. ${NONE}`], `ions of 32 channels without the flag, ${what}`);
          const o = await make("thb", { flag, copy, i: ions(16), e: [] }); same([!!o.D.sv.isp, o.D.banner, o.D.again], [false, (again ? NOT : "") + `The ion spectrogram is left out. ${NONE}`, again], `ions of 16 channels without the flag and without electrons, ${what}`);
        }
      }
      // THEMIS-A: without MOM's quality of the ions the low-energy sweep is not known to be off; said over the figure and in the README
      {
        const NO = "CDAWeb did not answer the request for MOM's data quality. The quality marks ESA's low-energy sweep. ", AS = (w) => `${NO}The ${w} samples are drawn as if that sweep was not used.`, TELL = (w) => `The archive does not say whether ${w} samples were measured with ESA's low-energy sweep. They are drawn at the energies of the magnetosphere's sweep.`;
        const part = text(T0, upTo(100, i => [900 + 3 * i, 0, 5, 1, 2, 3, 10, 10, 10])), n = tags.filter(t => t > 1197 + 300).length;
        for (const [what, key, opt, banner, again] of [["no answer for the ions' quality", "tha", { ionq: LOST }, AS("ion"), true], ["no answer for either quality", "tha", { ionq: LOST, quality: LOST }, AS("ion and electron"), true], ["no quality of the ions", "tha", {}, TELL("the ion"), false],
          ["no quality at all", "tha", { quality: null }, TELL("the ion and the electron"), false], ["the ions' quality ends early", "tha", { ionq: part }, TELL(`${n} of 200 ion`), false], ["THEMIS-D", "thd", { ionq: LOST, quality: LOST }, null, false]]) {
          const c = await make(key, { ...opt, i: ions(32) }), g = saved(c.P, c.D, "isp"); same([g.length, c.D.banner, c.D.again], [1, banner, again], `ions, ${what}`);
          ok(g[0].said.endsWith(banner ? `It is not known whether ${/ends early/.test(what) ? `${n} of these` : "these"} samples were measured with ESA's low-energy sweep. The energies are those of the magnetosphere's sweep, from a table in the page.` : say("magnetosphere")), `the README, ions, ${what}: ${g[0].said}`);
        }
        // one sample of 16 channels that is not drawn: the note still speaks of the others, which are, and the button asks again for the quality alone too (THEMIS-A, 2016-11-20)
        const lone = ions(32).map((x, k) => (k === 60 ? { t: x.t, v: sent(16) } : x)), ONE = "1 of 200 ion samples is not drawn. The energies of this sample are not known. ", LOSTFLAG = "CDAWeb did not answer the request for the flag of ESA's energy sweep. ";
        for (const [what, opt, banner, again] of [["the quality refused, no flag in the archive", { flag: null, ionq: LOST }, ONE + AS("other ion"), true], ["the quality and the flag refused", { flag: LOST, copy: LOST, ionq: LOST }, LOSTFLAG + ONE + AS("other ion"), true], ["neither in the archive", { flag: null }, ONE + TELL("199 of 200 ion"), false]]) {
          const c = await make("tha", { ...opt, i: lone, e: [] }), g = saved(c.P, c.D, "isp"); same([g.map(x => x.at.length), c.D.banner, c.D.again], [[199], banner, again], `one ion sample that is not drawn, ${what}`);
        }
        // the missing quality is not spoken of for samples that are not in the figure: electrons of 16 channels, for which the page has no energies (THEMIS-A, 2007-03-07 21:00)
        { const { D } = await make("tha", { quality: LOST, ionq: mom(0), i: ions(32), e: ions(16) }); same([!!D.sv.isp, !!D.sv.esp, D.banner, D.again], [true, false, "The electron spectrogram is left out. The page has no energies for the number of channels of the electron samples.", false], "electrons that are not drawn, without an answer for their quality"); }
      }
      { const { D } = await make("thb", { flag: flags(T0, () => 1) }); same([!!D.sv.isp, D.banner], [false, null], "the solar wind's sweep, no ions"); }
    }
    // the README counts the samples of the range that are not in the files, with the reason (ARTEMIS-P1, 2011-07-31 03:46:50: 9 of 24 have 16 channels)
    {
      const told = ({ P, D }, a = 900, b = 1700) => files(P, D, "esp", "Electrons", a, b)[0].text.split("\n").filter(l => /not saved\. /.test(l)), few = tags.map((t, k) => ({ t, v: k % 40 ? vals() : vals().map((v, c) => (c < 16 ? v : NaN)) }));
      const a = await make("thb", { e: few }), SAY = (n, why) => [`Electrons: ${n} samples of the archive in this range are not drawn and not saved. ${why}`], W16 = "The page has no energies for this number of channels.";
      same([told(a), told(a, 1100, 1300), told(a, 1001, 1100)], [SAY(5, W16), SAY(2, W16), []], "samples of 16 channels among those of 32");
      same(told(await make("thb", {})), [], "every sample is saved: nothing to count");
      const b = await make("thb", { flag: text(T0, upTo(100, i => [900 + 3 * i, 1])) }), n = tags.filter(t => t > 1197 + 300).length; same(told(b), SAY(n, "The energies are not known."), "flags that end early");
      const c = await make("thb", { src: "full", e: tags.map((t, k) => ({ t, v: vals().map((v, i) => (k === 60 && i === 9 ? NaN : v)) })) }); same(told(c), ["Electrons: 1 sample of the archive in this range is not drawn and not saved. A channel is missing."], "full mode, one sample without one of its channels");
    }
    // a flux of 0 is a value: the channels above the last count stay on the axis and in the files; only one without any value leaves them
    {
      for (const [what, zero] of [["the 29 highest", c => c > 0 && c < 30], ["all", c => c > 0]]) for (const [key, src, n] of [["thb", "reduced", 31], ["thb", "full", 31]]) {
        const { P, D } = await make(key, { src, e: tags.map(t => ({ t, v: vals().map((v, c) => (zero(c) ? 0 : v)) })) }), g = saved(P, D), E = FILE.magnetosphere[1];
        ok(g.length === 1 && g[0].E.length === n && Math.abs(g[0].E[n - 1] / E[1] - 1) < 1.3e-3 && g[0].rows.every(r => r.every((v, j) => v === (zero(31 - j) ? 0 : v) && isFinite(v))), `${what} channels with a flux of 0, ${src} mode: ${g.map(x => x.E.length)} channels in the file`);
      }
    }
    // a flag that stands alone keeps its word where what is beside it is fill, or 5 minutes away
    {
      const a = await make("thb", { flag: flags(T0, t => (t > 1298 && t < 1301 ? 1 : 255)) }), g = saved(a.P, a.D); ok(g.length === 1 && right(g[0], FILE.solar[1]) && g[0].at.length > 100, "one flag among fill: the samples within 5 minutes take it");
      const far = [1000, 1310, 1620], b = await make("thb", { flag: text(T0, far.map((t, i) => [t, i % 2])), e: far.map(t => ({ t, v: vals() })) }), S = b.D.sv.esp;
      same([...S.eidx].map(k => S.sweeps[k]), ["magnetosphere", "solar-wind", "magnetosphere"], "flags more than 5 minutes apart: each keeps its own");
      const near = [1000, 1003, 1006], c = await make("thb", { flag: text(T0, near.map((t, i) => [t, i % 2])), e: near.map(t => ({ t, v: vals() })) }), Q = c.D.sv.esp; same([...Q.eidx].map(k => Q.sweeps[k]), ["magnetosphere", "magnetosphere", "magnetosphere"], "one flag between two spins that say otherwise");
    }
    // a quality that is fill or no whole number says nothing of the sweep, as none does; a flag that is nothing but fill sends the page to MOM's copy
    {
      const SAID = "The archive does not say whether the electron samples were measured with ESA's low-energy sweep. They are drawn at the energies of the magnetosphere's sweep.";
      for (const q of [-1, -2147483648, 1e6, 3.6, 128, 132, 999999]) { const c = await make("tha", { quality: mom(q) }); same([c.D.banner, saved(c.P, c.D)[0].E.length], [SAID, 31], `MOM's quality ${q}`); }
      // the team's seven bits go to 127. 113 (64 + 32 + 16 + 1) has no low-energy bit, and drops the moments; a word of 128 and more says nothing of them (issue 7)
      { const of = async (q) => { const c = await make("tha", { quality: mom(q), ionq: mom(q), i: tags.map(t => ({ t, v: vals() })) }), n = (S) => S.n.reduce((k, v) => k + isFinite(v), 0); return [c.D.banner, n(c.D.sv.dis) > 1000, n(c.D.sv.des) > 1000, /MOM quality flags: dropped/.test(c.D.notes), /Kept but flagged/.test(c.D.notes)]; }, BOTH = SAID.replace("the electron", "the ion and the electron");
        for (const [q, want] of [[113, [null, false, false, true, true]], [0, [null, true, true, false, false]], [128 + 113, [BOTH, true, true, false, false]], [999999, [BOTH, true, true, false, false]]]) same(await of(q), want, `the word ${q}: the sweep, the ions' and the electrons' moments, what is said of them`); }
      const c = await make("tha", { quality: text(T0, upTo(4900, i => [-60 + 3 * i, i % 2 ? 20 : -2147483648, 5, 1, 2, 3, 10, 10, 10])) }), g = saved(c.P, c.D); same([g.length === 1 && right(g[0], FILE.low[1]), c.D.banner], [true, null], "MOM's quality, fill in every second record: the others tell");
      const i = await make("tha", { quality: mom(0), ionq: mom(-2147483648), i: tags.map(t => ({ t, v: vals() })) }); same(i.D.banner, SAID.replace("electron", "ion"), "the ions' quality is fill");
      const f = await make("thb", { flag: flags(T0, () => 255), copy: flags(T0, () => 1) }), h = saved(f.P, f.D); same([h.length === 1 && right(h[0], FILE.solar[1]), f.D.banner], [true, null], "ESA's flag is fill throughout: MOM's copy is read");
      const l = await make("thb", { flag: flags(T0, () => 255), copy: LOST }); same([!!l.D.sv.esp, l.D.again], [false, true], "ESA's flag is fill and MOM's copy does not come: the button asks again");
      const o = await make("thb", { flag: LOST, copy: flags(T0, () => 255) }); same([!!o.D.sv.esp, o.D.banner.startsWith("CDAWeb did not answer the request for the flag"), o.D.again], [false, true, true], "ESA's flag does not come and MOM's copy is fill throughout: the button asks again");
    }
    // ── each sample's own energies, from the L2 file ──
    {
      const L = require("./esa_cdf.js"), nap = () => new Promise(f => setTimeout(f, 0)), done = async (x) => { for (let i = 0; i < 200 && x.D.later; i++) await nap(); return x; };
      const low = FILE.low[1], wide = FILE.magnetosphere[1].map(e => e / 0.98247), ms = (t) => T0 + Math.round(t * 1000), of = (E, ts = tags) => ts.map((t, i) => ({ t: ms(t), e: typeof E === "function" ? E(t, i) : E }));
      const readme = ({ P, D }, a = 900, b = 1700) => files(P, D, "esp", "Electrons", a, b)[0].text.split("\n"), told = (x, a, b) => readme(x, a, b).filter(l => /^Electrons: the energies/.test(l)), OWN = "The energies are each sample's own, from the L2 file.";
      const cdf = (p, recs, o) => () => L.esaFile(p, { peer: recs }, o), day = upTo(500, i => T0 - 36e5 - 3000 * i);
      // THEMIS-A, 2016-12-01: the low-energy sweep, with MOM's quality at 0, 16 and 32 and the flag at 0 (issue 5). The file's highest energy comes first, and the lowest channel has none
      {
        let give; const held = new Promise(f => { give = f; }), odd = text(T0, upTo(4900, i => [-60 + 3 * i, [0, 16, 32][i % 3], 5, 1, 2, 3, 10, 10, 10])), x = await make("tha", { quality: odd, file: () => held }), g = saved(x.P, x.D);
        ok(g.length === 1 && right(g[0], wide) && told(x)[0] === "Electrons: the energies of 200 samples are from a table in the page. The L2 file's energies were still loading.", `before the file is here: drawn as the flags say, and the README says so: ${told(x)}`);
        const late = []; x.P.window.dispatchEvent = (e) => late.push([e.type, e.detail]);
        give(L.esaFile("tha", { peer: of(low) }, { day })); await done(x); const h = saved(x.P, x.D);
        ok(h.length === 1 && h[0].at.length === 200 && right(h[0], low) && h[0].said.endsWith(OWN) && !told(x).length, `with the file: every flux at its own energy, the low-energy sweep's: ${h.map(y => y.E.slice(0, 3))}, ${h[0] && h[0].said}`);
        same([late, x.D.banner, x.D.again, x.P.subsets], [[["hso-late", "tha"]], null, false, [["THA_L2_ESA", ["tha_peer_en_eflux"], T0 - 60e3, T0 + 4 * HOUR * 1000 + 60e3]]], "with the file: the open window is told once; one subset was asked for, of the product that has samples");
        ok(paint(x.P, x.D, "esp", 1000, 1500, 500, [2, 9]).slice(5).every(v => v >= 0), "with the file: painted");
      }
      // the file is here first: there is only one drawing
      { const x = await make("thb", { file: cdf("thb", of(FILE.solar[1])) }), y = await done(x), g = saved(y.P, y.D); ok(g.length === 1 && right(g[0], FILE.solar[1]), "ARTEMIS-P1 with a flag of 0 for the solar wind's sweep: at the file's energies, not times the probe's factor again"); }
      // ARTEMIS-P1, 2011-07-31 (issue 6): eight samples without a flag between two sweeps come out the same in a window that holds both sides and in one that begins after the first
      {
        const at = 1300, gapE = (t) => (t < at + 12 ? FILE.solar[1] : FILE.magnetosphere[1]), flag = (t0, d) => text(t0, tags.filter(t => t < at || t > at + 24).map(t => [t - d, +(t < at)])), got = [];
        for (const d of [0, 1290]) { const t0 = T0 + d * 1000, e = elec.map(r => ({ ...r, t: r.t - d })), x = await done(await make("thb", { t0, e, flag: flag(t0, d), quality: null, file: cdf("thb", of(gapE)) })), S = x.D.sv.esp; got.push(Object.fromEntries([...S.t].map((t, i) => [Math.round(t + d), S.tabled[i] && [...S.etab.subarray(S.eidx[i] * 32, S.eidx[i] * 32 + 31)].map(v => +v.toFixed(2)).join()]).filter(([t]) => t >= at && t < at + 27))); same(x.D.banner, null, `no flag at a change of sweep, a window from ${d} s: nothing is left out`); }
        same(got[1], got[0], "no flag at a change of sweep: the same energies in two windows"); same([Object.keys(got[0]).length, new Set(Object.values(got[0])).size], [9, 2], "and each at its own sweep's");
      }
      // by time, not by place: the file has records that HAPI did not send, in another order, and lacks every fourth, which stay on the flags' energies
      {
        const file = of((t, i) => low.map(e => e * (i % 2 ? 1 : 1.01))).filter((_, i) => i % 4 !== 3), more = [{ t: ms(700), e: wide }, { t: ms(703), e: wide }], x = await done(await make("tha", { file: cdf("tha", [...file.slice(60), ...more, ...file.slice(0, 60)]) })), S = x.D.sv.esp;
        const e0 = [...S.t].map((t, i) => +(S.etab[S.eidx[i] * 32] / 1.94).toFixed(2)); same([e0.filter((v, i) => i % 4 === 0).every(v => v === 1.01), e0.filter((v, i) => i % 4 === 1).every(v => v === 1), e0.filter((v, i) => i % 4 === 3).every(v => v > 3.7)], [true, true, true], "matched by time");
        same([told(x), saved(x.P, x.D).map(g => g.at.length)], [["Electrons: the energies of 50 samples are from a table in the page. The L2 file does not give them."], [100, 50, 50]], "samples that the file lacks: counted in the README, in a file of their own");
        ok(saved(x.P, x.D)[2].said.endsWith("These samples were measured with ESA's magnetosphere sweep. Its energies are from a table in the page."), "and the README says where their energies are from");
      }
      // a record half a second away is another one; two of one time with different energies tell nothing, with the same they do; fill is no energy
      for (const [what, recs, n] of [["records 0.6 s off", of(low, tags.map(t => t + 0.6)), 0], ["records 0.4 s off", of(low, tags.map(t => t + 0.4)), 200], ["two records of each time, different", [...of(low), ...of(wide)], 0], ["two of each time, the same", [...of(low), ...of(low)], 200], ["fill for the energies", of(new Array(32).fill(-1e31)), 0], ["no energies", of(new Array(32).fill(NaN)), 0]]) {
        const x = await done(await make("tha", { file: cdf("tha", recs) })), g = saved(x.P, x.D); same([g.length, g[0].at.length, right(g[0], n ? low : wide), told(x).length], [1, 200, true, n ? 0 : 1], `the file has ${what}`);
      }
      // the team's own file has no epoch, and one row of energies can serve all records
      for (const [what, o] of [["without the epoch", { team: true }], ["with one row of energies", { one: true }]]) { const x = await done(await make("tha", { file: cdf("tha", of(low), o) })); ok(right(saved(x.P, x.D)[0], low), `a file ${what}`); }
      // no file: the figure is what it was, and nothing is said over it; the README tells why
      for (const [what, file, why] of [["it never comes", () => SILENCE, "The L2 file's energies were still loading."], ["it is refused", () => LOST, "CDAWeb did not send the L2 file's energies."], ["CDAWeb has none", () => null, "CDAWeb has no L2 energies for this window."], ["it is not a CDF of ESA's", () => L.cdf([{ name: "x", type: 45, elems: 1, data: [1] }]), "CDAWeb did not send the L2 file's energies."]]) {
        const x = await make("tha", { file, i: tags.map(t => ({ t, v: vals() })), ionq: mom(0) }); for (let i = 0; i < 20; i++) await nap(); const g = saved(x.P, x.D), i = saved(x.P, x.D, "isp");
        same([g.length === 1 && right(g[0], wide), i.map(y => y.at.length), x.D.banner, x.D.again, told(x), x.P.subsets.map(q => q[1])], [true, [200], null, false, [`Electrons: the energies of 200 samples are from a table in the page. ${why}`], [["tha_peir_en_eflux", "tha_peer_en_eflux"]]], `no file, ${what}: the figure as the flags give it, one request for both species`);
      }
      // samples without a flag: they wait for the file and are drawn with it; where it does not come the button asks again
      {
        let give; const held = new Promise(f => { give = f; }), x = await make("thb", { flag: null, file: () => held }), GONE = "The electron spectrogram is left out. The energies of these samples are not known.";
        same([!!x.D.sv.esp, x.D.banner, x.D.again, x.D.due], [false, "The electron spectrogram is not drawn yet. The energies of these samples are still loading.", false, ["esp"]], "no flag, before the file"); give(L.esaFile("thb", { peer: of(FILE.solar[1]) })); await done(x);
        same([right(saved(x.P, x.D)[0], FILE.solar[1]), x.D.banner, x.D.again, x.D.due], [true, null, false, []], "no flag, with the file: drawn, and nothing to say");
        const y = await done(await make("thb", { flag: null, file: () => LOST })); same([!!y.D.sv.esp, y.D.banner, y.D.again], [false, `CDAWeb did not send the energies of the L2 file. ${GONE}`, true], "no flag and no file");
        const z = await done(await make("thb", { flag: null })); same([!!z.D.sv.esp, z.D.banner, z.D.again], [false, GONE, false], "no flag, and the archive has no file");
        // GMOM stood in for them meanwhile
        const s = await make("thb", { flag: null, file: () => new Promise(f => { give = f; }), src: "reduced", again: (id, p) => (/GMOM@3/.test(id) ? text(T0, tags.map(t => [t - 1.5, ...upTo(46, () => 1e6)])) : null) }); s.P.api; give(L.esaFile("thb", { peer: of(FILE.solar[1]) })); await done(s);
        same([right(saved(s.P, s.D)[0], FILE.solar[1]), /Electron spectrogram from/.test(s.D.notes)], [true, false], "reduced mode is drawn again when its energies are here");
      }
      // the file comes while the window still waits for something else: for what would stand in for the electrons, then for full mode's temperatures
      {
        const later = (what) => new Promise(f => setTimeout(f, 60, what)), quick = { flag: null, file: cdf("thb", of(FILE.solar[1])) };
        const x = await make("thb", { ...quick, again: (id) => (/GMOM@3/.test(id) ? later(null) : null) }), g = saved(x.P, x.D); same([g.length === 1 && right(g[0], FILE.solar[1]), x.D.banner, x.D.due], [true, null, []], "the file comes before GMOM's answer: the electrons are drawn, and nothing is said to be left out");
        const y = await make("tha", { file: cdf("tha", of(low)), quality: text(T0, upTo(4900, i => [-60 + 3 * i, 0, 5, 1, 2, 3, NaN, NaN, NaN])), again: (id, p) => (/_t3$/.test(p[0]) ? later(null) : null) }), h = saved(y.P, y.D);
        same([h.length === 1 && right(h[0], low), told(y)], [true, []], "the file comes before a temperature: drawn at its energies");
      }
      // five spacecraft ask, and the subset service has four at once: the fifth has its 60 s from when its request leaves
      {
        const x = page(T0, (id, p) => (/solarwind_flag/.test(p[0]) ? flags(T0) : themisCSV(T0, "reduced", [], elec, tags)(id, p)), true, () => SILENCE); x.inLine = true; const D = await open(x, "tha"); await nap();
        const before = x.patience.length; x.leave(); await nap(); same([before, x.patience.length, x.signals[0].aborted], [0, 1, false], "a request in line: its time has not begun"); x.patience[0](); ok(x.signals[0].aborted && !!D.sv.esp, "60 s after it has left it is given up, and the figure stays");
      }
      // channel counts for which the page has no table (issue 15): 16 channels of the magnetosphere's sweep in the first places, as THEMIS-A sent four on 2022-03-27
      {
        const E16 = upTo(32, c => (c < 16 ? 29299 / 1.7255 ** c : NaN)), few = tags.map((t, k) => ({ t, v: k % 40 ? vals() : vals().map((v, c) => (c < 16 ? v : NaN)) })), x = await done(await make("tha", { e: few, file: cdf("tha", of((_, i) => (i % 40 ? wide : E16))) })), g = saved(x.P, x.D);
        same([g.map(y => y.at.length), g[0] && g[0].E.length, readme(x).filter(l => /not saved\. /.test(l))], [[5, 195], 15, []], "samples of 16 channels: drawn at their own energies, and none is missing"); ok(g[0] && Math.abs(g[0].E[14] / E16[1] - 1) < 1e-4 && Math.abs(g[0].rows[0][14] / vals()[1] - 1) < 1e-4, "each at its own");
      }
      // …and where no sample of a spectrogram has energies, the window says so with the reason, and so does the button that has nothing to save
      {
        const of20 = (t) => ({ t, v: vals().map((v, c) => (c < 20 ? v : NaN)) }), e = tags.map(of20), LEFT = "The electron spectrogram is left out. ", WHY = (w) => `The page has no energies for the number of channels of ${w}.`, NOTE = LEFT + WHY("the electron samples");
        const BTN = "Nothing to save: the page has no energies for the number of channels of the samples in this range.", UNKNOWN = "Nothing to save: the energies of the samples in this range are not known.", LOAD = "Nothing to save yet: the energies of the samples in this range are still loading.", NOT = "Not saved, as the energies of the samples are not known: Electrons.";
        /** What a click on the button has: how many files beside the README, the button's words, and what the README says is not saved. */
        const click = ({ P, D }, a = 900, b = 1700, ds = "esp") => { const f = files(P, D, ds, ds === "esp" ? "Electrons" : "Ions", a, b); return [f.length - 1, P.api.dataFiles().lacks, f[0].text.split("\n").filter(l => /^(Electrons|Ions): \d|^Not saved, (as|with)/.test(l))]; };
        const N = (n, why = "The page has no energies for this number of channels.") => `Electrons: ${n} ${n > 1 ? "samples" : "sample"} of the archive in this range ${n > 1 ? "are" : "is"} not drawn and not saved. ${why}`;
        const x = await done(await make("thb", { e })); same([!!x.D.sv.esp, x.D.banner, x.D.again, click(x)], [false, NOTE, false, [0, BTN, [N(200), NOT]]], "20 channels in every sample, and no file");
        same(click(x, 5000, 6000), [0, "", ["Not saved, with no data in the range or still loading: Electrons."]], "…a range without a sample: no data, as ever");
        const y = await done(await make("thb", { e, file: cdf("thb", of(low)) })); same([y.D.banner, click(y)], [null, [1, "", []]], "…with the file: drawn at their own energies and saved, and nothing to say");
        let give; const held = new Promise(f => { give = f; }), w = await make("thb", { e, file: () => held }); same([w.D.banner, w.D.again, click(w)], ["The electron spectrogram is not drawn yet. The energies of these samples are still loading.", false, [0, LOAD, [N(200, "The L2 file's energies were still loading."), "Not saved, with no data in the range or still loading: Electrons."]]], "…before the file");
        give(LOST); await done(w); same([w.D.banner, w.D.again, click(w)], [`CDAWeb did not send the energies of the L2 file. ${NOTE}`, true, [0, BTN, [N(200), NOT]]], "…and refused: the button asks again");
        // a part of the window: the rest is drawn, so the window has no note, and the button speaks for the range
        const part = await done(await make("thb", { e: elec.map(r => (r.t > 1100 && r.t < 1300 ? of20(r.t) : r)) })), n = tags.filter(t => t > 1101 && t < 1280).length;
        same([part.D.banner, click(part, 1120, 1280)[1], click(part, 1101, 1280), click(part).slice(0, 2)], [null, BTN, [0, BTN, [N(n), NOT]], [1, ""]], "20 channels in a part of the window: a range within it, and all of it");
        // samples without a flag, alone and beside those of 20 channels; one sample; one before the window that is drawn does not count
        const u = await done(await make("thb", { flag: null })); same([u.D.banner, click(u).slice(0, 2)], [`${LEFT}The energies of these samples are not known.`, [0, UNKNOWN]], "no flag: the button says that the energies are not known");
        const mix = await done(await make("thb", { flag: text(T0, upTo(100, i => [900 + 3 * i, 0])), e })), k = tags.filter(t => t <= 1197 + 300).length; same([mix.D.banner, click(mix).slice(0, 2)], [`${LEFT}The energies of these samples are not known. ${WHY(`${k} of 200 electron samples`)}`, [0, UNKNOWN]], "20 channels, and no flag for the last of them");
        const one = await done(await make("thb", { e: [{ t: -30, v: vals() }, of20(1000)] })); same([!!one.D.sv.esp, one.D.banner, click(one).slice(0, 2)], [true, LEFT + WHY("the electron sample"), [0, BTN]], "one sample, and a drawn one before the window");
        // both species, and another product in their place
        const both = await done(await make("thc", { e, i: e })); same([both.D.banner, click(both)[1], click(both, 900, 1700, "isp")[1]], [`The ion and electron spectrograms are left out. ${WHY("the ion and the electron samples")}`, BTN, BTN], "both species");
        const s = await done(await make("thb", { e, again: (id, p) => (/GMOM@3/.test(id) ? text(T0, tags.map(t => [t - 1.5, ...upTo(46, () => 1e6)])) : null) })); same([s.D.banner, /Electron spectrogram from GMOM/.test(s.D.notes), click(s).slice(0, 2)], [null, true, [1, ""]], "GMOM in their place: drawn, and named in the notes");
      }
      // full mode, asked for after its fluxes: a sample with a hole is drawn too, and the file's record 384 s on is not another's
      {
        const far = upTo(40, i => 1000 + 96 * i), e = far.map((t, i) => ({ t, v: vals().map((v, c) => (i === 7 && c === 12 ? NaN : v)) })), x = await done(await make("tha", { src: "full", e, file: (q) => (q.join() === "peef" ? L.esaFile("tha", { peef: of(low, far) }) : null) })), S = x.D.sv.esp;
        same([[...S.tabled].filter(Boolean).length, [...S.eidx].every(k => S.sweeps[k] === "own"), Math.abs(S.etab[0] / 1.94 - 1) < 1e-3, x.D.banner, x.P.subsets.map(q => [q[1].join(), q[2] - T0, q[3] - T0])], [40, true, true, null, [["tha_peef_en_eflux", -540e3, 4 * HOUR * 1000 + 540e3]]], "full mode: every sample at its own energies, one request");
      }
      // the ions, and both species from one file
      {
        const E = [6297.77, 5318.4, 4040.54, 3069.9, 2332.04, 1771.53, 1345.83, 1022.29, 776.97, 589.75, 447.73, 340.64, 258.61, 196.71, 149.24, 113.55, ...new Array(16).fill(0)], x = await done(await make("thc", { i: tags.map(t => ({ t, v: vals().map((v, c) => (c < 16 ? v : NaN)) })), file: () => L.esaFile("thc", { peir: of(E), peer: of(FILE.solar[1]) }, { day }) })), i = saved(x.P, x.D, "isp"), g = saved(x.P, x.D);
        same([i.map(y => [y.at.length, y.E.length]), i[0] && i[0].E.every((v, j) => Math.abs(v / E[15 - j] - 1) < 1e-4), right(g[0], FILE.solar[1]), x.P.subsets.length], [[[200, 15]], true, true, 1], "ions in 16 channels and electrons, both from one subset");
      }
      // no request without samples in the window, nor for GMOM's spectra
      { const x = await make("thd", { src: "gmom", e: tags.map(t => ({ t: t - 1.5, f: 1e6 })) }), y = await make("thd", { e: [{ t: -30, v: vals() }] }); same([x.P.subsets.length, y.P.subsets.length, !!x.D.sv.esp, told(x)], [0, 0, true, []], "GMOM alone, or reduced mode beside the window: no file is asked for"); }
    }
    // no plasma data at all: the archive's word that it has none, or requests without an answer, and then the button asks again
    {
      const CAME = "No ARTEMIS-P1 plasma data came for this window.", at = (csv) => open(page(T0, csv), "thb"), said = (D) => [D.banner.startsWith("CDAWeb has no ARTEMIS-P1 plasma data in this window (no MOM, ESA or GMOM records).") || D.banner, D.again];
      same(said(await at(() => null)), [true, false], "an archive without plasma data");
      same(said(await at(() => LOST)), [CAME, true], "no request answered");
      for (const id of ["ESA@2", "ESA@3", "MOM@0", "MOM@1", "GMOM@2", "GMOM@3", "ESA@0", "ESA@1"]) same(said(await at((x, p) => (x.endsWith(`_L2_${id}`) && !/_t3$/.test(p[0]) ? LOST : null))), [CAME, true], `${id} not answered, the others without data`);
      same(said(await at((x) => (/FGM|FIT/.test(x) ? LOST : null))), [true, false], "the field not answered, no plasma data");
    }
    // THEMIS-A's low-energy sweep is named by MOM's quality alone
    {
      const a = await make("tha", { quality: null }), d = await make("thd", { quality: null });
      ok(right(saved(a.P, a.D)[0], FILE.magnetosphere[1].map(e => e / 0.98247)) && a.D.banner === "The archive does not say whether the electron samples were measured with ESA's low-energy sweep. They are drawn at the energies of the magnetosphere's sweep.", `THEMIS-A without MOM: ${a.D.banner}`);
      ok(!d.D.banner, "THEMIS-D without MOM: nothing is said");
      // the README does not state as known what is only assumed
      const NOT = (n) => `It is not known whether ${n} samples were measured with ESA's low-energy sweep. The energies are those of the magnetosphere's sweep, from a table in the page.`, END = "These samples were measured with ESA's magnetosphere sweep. Its energies are from a table in the page.";
      const q = await make("tha", { quality: LOST }), k = await make("tha", {}), u = await make("tha", { quality: text(T0, upTo(100, i => [900 + 3 * i, 0, 5, 1, 2, 3, 10, 10, 10])) }), n = tags.filter(t => t > 1197 + 300).length;
      const noted = (x) => (/^The window's note: (.*)$/m.exec(files(x.P, x.D, "esp", "Electrons", 900, 1700)[0].text) || [])[1] || null;
      same([a, q, u, k, d].map(noted), [a, q, u, null, null].map(x => x && x.D.banner), "the note over the figure stands in the README too");
      for (const [what, x, say] of [["MOM has no quality", a, NOT("these")], ["no answer for MOM's quality", q, NOT("these")], ["MOM's quality ends early", u, NOT(`${n} of these`)], ["MOM has the quality", k, END], ["THEMIS-D without MOM", d, END]]) {
        const g = saved(x.P, x.D); ok(g.length === 1 && g[0].said.endsWith(`, 200 rows. ${say}`), `the README, ${what}: ${g[0] && g[0].said}`);
      }
    }
    // GMOM's ESA part: the solar wind's sweep at its energies, the low-energy one left out
    {
      const e = tags.map(t => ({ t: t - 1.5, f: 1e6 })), a = await make("thc", { src: "gmom", flag: flags(T0, () => 1), e }), g = saved(a.P, a.D), due = FILE.solar[1].slice(1).reverse().map(x => x / 0.98247 * 0.99381);
      ok(g.length === 1 && g[0].E.length === 31 && g[0].E.every((x, j) => Math.abs(x / due[j] - 1) < 1.3e-3), "GMOM in the solar wind's sweep");
      const b = await make("tha", { src: "gmom", quality: mom(4), e }); same([!!b.D.sv.esp, b.D.banner], [false, "The electron spectrogram is left out. The energies of these samples are not known."], "GMOM in the low-energy sweep");
      const c = await make("thb", { src: "full", flag: null, e: tags.map(t => ({ t, f: 1e6 })) }); ok(!!c.D.sv.esp && !c.D.banner && saved(c.P, c.D)[0].E.length === 15, "full mode's 15 channels need no flag");
    }
    // full mode sends electrons in 32 channels too, the highest empty: at the energies of the sweep that the archive names, as in reduced mode
    {
      const far = upTo(40, i => 1000 + 96 * i), e = far.map(t => ({ t, v: vals() })), keep = (P, D) => files(P, D, "esp", "Electrons", 900, 5000).slice(1).map(x => { const L = x.text.trim().split("\n").map(l => l.split(",")); return { E: L[0].slice(1).map(Number), at: L.slice(1).map(l => l[0].slice(11, 23)), rows: L.slice(1).map(l => l.slice(1).map(Number)) }; });
      for (const [name, opt, sweep] of [["solar", { flag: flags(T0, () => 1) }, "solar-wind"], ["magnetosphere", {}, "magnetosphere"], ["low", { quality: mom(20) }, "low-energy"]]) {
        const [key, E] = FILE[name], { P, D } = await make(key, { ...opt, src: "full", e }), g = keep(P, D);
        ok(g.length === 1 && g[0].at.length === 40 && right(g[0], E), `full mode, the ${sweep} sweep: every flux at its energy in the team's file`);
        same([D.banner, D.notes.includes("Electron spectrogram from ESA full mode: ESA reduced mode has none here.")], [null, true], `full mode, the ${sweep} sweep: nothing over the figure; full mode is named`);
      }
      const none = await make("thb", { src: "full", flag: null, e }); same([!!none.D.sv.esp, none.D.banner], [false, "The electron spectrogram is left out. The energies of these samples are not known."], "full mode's 32 channels without a flag anywhere");
      // a change of sweep in full mode, and a sample with a hole, or with a value in the highest channel, which is no such sweep
      const half = await make("thb", { src: "full", flag: flags(T0, t => +(t < far[20] - 9)), e }), h = keep(half.P, half.D);
      same([h.map(x => x.at.length), h.length === 2 && right(h[0], FILE.solar[1]) && right(h[1], FILE.magnetosphere[1])], [[20, 20], true], "full mode, a change of sweep: each part at its own energies");
      for (const [what, bad] of [["a hole", vals().map((v, c) => (c === 12 ? NaN : v))], ["a value in the highest channel", [1e6, ...vals().slice(1)]], ["20 channels", vals().map((v, c) => (c > 20 ? NaN : v))]]) {
        const o = await make("thb", { src: "full", e: e.map((r, i) => (i === 7 ? { t: r.t, v: bad } : r)) }), S = o.D.sv.esp;
        ok(S && !S.tabled[7] && [...S.tabled].filter(Boolean).length === 39 && paint(o.P, o.D, "esp", far[7] - 1, far[7] + 90, 90, [2, 9]).every(v => v < 0), `full mode, one sample with ${what}: it stays white, up to the next one`);
      }
      // readings of zero are readings
      { const z = await make("thd", { src: "full", e: e.map(r => ({ t: r.t, v: r.v.map((v, c) => (c > 0 && c < 12 ? 0 : v)) })) }), g = keep(z.P, z.D); ok(g.length === 1 && g[0].E.length === 31 && g[0].rows.every(r => r.slice(20).every(v => v === 0) && r.slice(0, 20).every(v => v > 0)), "zeros in the 11 highest of 31 channels: 0 in the CSV, and they keep their place on the axis"); }
      // real samples in 31 and in 15 channels in one view (THEMIS-D, 2013-11-05, thd_peef_en_eflux as sent, eV/cm²-s-sr-eV): two tables, each value at the energy of the L2 file
      const E15 = [10.716, 18.097, 31.909, 55.007, 95.488, 164.783, 285.512, 494.347, 857.012, 1484.471, 2572.94, 4457.938, 7724.775, 13385.244, 23193.375], T8 = T0 + 4 * HOUR * 1000, REAL = [
        ["09:53:46.105", [NaN, 6.878e6, 5.517e6, 5.185e6, 3.943e6, 2.739e6, 1.839e6, 1.522e6, 1.482e6, 1.09e6, 9.648e5, 1.017e6, 6.829e5, 7.405e5, 6.768e5, 6.71e5, 5.132e5, 5.628e5, 5.816e5, 5.725e5, 4.1e5, 5.717e5, 6.284e5, 5.338e5, 6.768e5, 8.861e5, 7.135e5, 1.059e6, 1.567e6, 2.454e6, 4.542e6, 5.654e6]],
        ["10:00:24.246", [NaN, 6.751e6, 5.931e6, 5.006e6, 3.734e6, 3.275e6, 2.681e6, 2.201e6, 2.161e6, 1.864e6, 1.486e6, 1.435e6, 1.25e6, 1.153e6, 1.177e6, 9.328e5, 1.031e6, 1.037e6, 9.883e5, 9.753e5, 8.994e5, 8.5e5, 8.325e5, 8.179e5, 1.266e6, 1.355e6, 1.609e6, 1.746e6, 2.684e6, 4.742e6, 7.713e6, 1.017e7]],
        ["10:07:02.062", [4.747e6, 3.815e6, 2.884e6, 2.341e6, 1.811e6, 1.437e6, 1.067e6, 9.5e5, 8.88e5, 6.953e5, 8.288e5, 7.686e5, 1.201e6, 1.986e6, 5.805e6]],
        ["10:07:05.170", [6.524e6, 5.002e6, 4.002e6, 2.973e6, 2.43e6, 2.068e6, 1.583e6, 1.53e6, 1.516e6, 1.785e6, 2.245e6, 6.477e6, 1.747e7, 2.372e7, 2.38e7]]];
      const elec = REAL.map(([t, v]) => ({ t: (Date.parse(`2013-11-05T${t}Z`) - T8) / 1000, v: [...v, ...new Array(32 - v.length).fill(NaN)] })), { P, D } = await make("thd", { t0: T8, src: "full", e: elec, flag: flags(T8), quality: null }), S = D.sv.esp;
      const got = files(P, D, "esp", "Electrons", elec[0].t - 1, elec[3].t + 1).slice(1).map(x => x.text.trim().split("\n").map(l => l.split(",")));
      same(got.map(g => g.slice(1).map(l => l[0].slice(11, 23))), [REAL.slice(0, 2).map(r => r[0]), REAL.slice(2).map(r => r[0])], "31 and 15 channels: a CSV for each, with the archive's times");
      if (got.length === 2) {
        for (const [g, rs, of] of [[got[0], REAL.slice(0, 2), FILE.magnetosphere[1].slice(1).reverse()], [got[1], REAL.slice(2), E15]]) {
          ok(g[0].length === of.length + 1 && of.every((x, c) => Math.abs(+g[0][c + 1] / x - 1) < 1.3e-3), `31 and 15 channels: the CSV of ${of.length} has the L2 file's energies`);
          ok(g.slice(1).every((l, i) => { const want = rs[i][1].filter(isFinite).reverse(); return l.slice(1).every((v, c) => Math.abs(+v / want[c] - 1) < 1e-4); }), `31 and 15 channels: each value of the ${of.length} is the archive's`);
        }
        const step = Math.log10(E15[14] / E15[13]), ed = S.edges[S.eidx[3]][15]; ok(Math.abs(ed - Math.log10(E15[14]) - step / 2) < 0.002, `15 channels beside 31: the 15th ends half a step above its energy (${((ed - Math.log10(E15[14])) / step).toFixed(3)} of a step)`);
      }
    }
    // the ions' table is THEMIS-A's times the probe's own factor: D's and E's as Helios read them in the L2 files (A, B and C are above)
    for (const [key, k] of [["thd", 0.9753], ["the", 0.9727]]) { const { P, D } = await make(key, { i: tags.map(t => ({ t, f: 1e6 })) }), E = saved(P, D, "isp")[0].E; ok(E.length === 31 && Math.abs(E[0] / 5.771 / k - 1) < 1e-4 && Math.abs(E[30] / 21296.297 / k - 1) < 1e-4, `${key}'s ions: from ${E[0]} to ${E[30]} eV`); }
    // reduced mode in the window is drawn alone, and full mode is not asked for
    { const { P, D } = await make("thd", {}); same([D.sv.esp.t.length, /Electron spectrogram from/.test(D.notes || ""), P.asked.some(([id, p]) => /_ESA@1/.test(id) && /en_eflux/.test(p[0]))], [200, false, false], "reduced mode in the window: drawn alone, no note of another source"); }
    // the first sample of THEMIS-D, 2023-04-24 18:00: the next one comes 430 s later, most others 3.36 s apart; it is carried as in Helios
    {
      const t = upTo(33, i => -133.018 + 430.1635 * i).concat(upTo(265, i => 13765.1 + 420.1 + 3.36065 * i)), { P, D } = await make("thd", { src: "full", e: t.map((t, i) => ({ t, v: row(32, FLUX[i % 3]) })) }), S = D.sv.esp;
      ok(S && Math.abs(S.dt - 3.36) < 0.01 && S.until[0] === S.begin[1], `the first of ${t.length} samples is painted to the next one's start (${S ? `${S.until[0].toFixed(1)} of ${S.begin[1].toFixed(1)}` : "?"} s)`);
      ok(S && paint(P, D, "esp", 0, 280, 560).every(v => Math.abs(v - codeOf(0)) <= EPS), "and the window begins with it, not white");
      const { D: E } = await make("thd", { src: "full", e: upTo(400, i => ({ t: (i ? 300 : 0) + 3.36 * i, v: row(32, 1e6) })) });
      ok(E.sv.esp && Math.abs(E.sv.esp.until[0] - E.sv.esp.begin[0] - 3.36) < 0.01, "a first sample among steady ones, before a gap, ends with its own record, as in Helios");
    }
    // the first sample before a gap, in a set of few: the gap is not its own spacing. A mode's spacings are, and what was drawn of them stays
    {
      const { P } = await make("thd", {}), held = (mid, ...starts) => { const S = { t: Float64Array.from(starts), spec: [1] }; if (mid) Object.assign(S, { mid, starts: true, slow: mid < 60 }); P.api.cadence(S); return S.until[0] - starts[0]; };   // (as the sources say it: THEMIS can have a slow mode, Geotail has none)
      const steady = (n, from, dt) => upTo(n, i => from + dt * i), FULL = 384, L1 = [[6, 96, 99, 102, 105, 108], [6, 96, 99, 102, 192, 195, 198], [6, 96, 99], [6, 96, 99, 200, 203, 206]];
      for (const mid of [3, 0]) same(L1.map(t => held(mid, ...t)), [3, 3, 3, 3], `the first before a gap is as long as the ones after it (${mid ? "a set that knows its ends" : "one that does not"})`);
      same([held(3, 0, 1, 40, 41, 42), held(0, 0, 40, 41, 42)], [1, 1], "to the next one where it is near, and as long as the next ones where it is not");
      same([held(3, 0, FULL), held(3, 0, FULL, 2 * FULL), held(3, 0, FULL, 2 * FULL, ...steady(12, 2 * FULL + 3, 3)), held(3, 0, ...steady(100, FULL, 3), ...steady(12, 3000, FULL)), held(3, 0, FULL, 2 * FULL, 9 * FULL, 10 * FULL)], [FULL, FULL, FULL, FULL, FULL], "THEMIS's full mode, alone, before a faster one and after it: to the next");
      same([held(96, 0, 3120), held(96, 0, 3120, 3216, 3312), held(96, 0, 96, 192)].map(v => Math.round(v / 2) * 2), [94, 96, 96], "Geotail's: every record is sent, so the first of two far apart ends with its own length, and so does one before a gap");
      same([held(3, 0), held(0, 0)], [3, 8], "one record: its own end, or 8 s");
      // the last one: as long as the last spacing that is no gap, in a set that has no ends of its own (it was held to three spacings, past the end of its data)
      const ends = (mid, ...starts) => { const S = { t: Float64Array.from(starts), spec: [1] }; if (mid) Object.assign(S, { mid, starts: true, slow: true }); P.api.cadence(S); return S.until[starts.length - 1] - starts[starts.length - 1]; };
      same([ends(0, 0, 4.5, 9, 13.5), ends(0, 0, 4.5, 9, 300), ends(0, 0, 260, 520), ends(0, 0, 4.5), ends(3, 0, 3, 6)], [4.5, 4.5, 260, 4.5, 3], "the last one is as long as the spacing before it, behind a gap as the one before the gap, as in Helios");
      // before a gap too (the owner, 2026-12-31): it was carried three spacings into it, 8 s at least
      const at = (k, mid, ...starts) => { const S = { t: Float64Array.from(starts), spec: [1] }; if (mid) Object.assign(S, { mid, starts: true, slow: true }); P.api.cadence(S); return S.until[k] - starts[k]; };
      same([at(2, 0, 0, 4.5, 9, 300, 304.5), at(4, 0, 0, 0.15, 0.3, 0.45, 0.6, 60), at(2, 3, 0, 3, 6, 60, 63), at(3, 0, 0, 4.5, 9, 300, 2000, 2004.5), at(2, 3, 0, FULL, 2 * FULL, 9 * FULL, 10 * FULL)].map(v => +v.toFixed(6)), [4.5, 0.15, 3, 4.5, FULL], "one before a gap is as long as the spacing before it, alone between two gaps too; full mode's stands for its 32 spins");
      // the first record behind a gap has the gap before it, and three times that is no limit: one of 4.5 s alone between two gaps was painted over 40 s (2027-01-01). FPI's records have a known length, and none is carried past it
      // over a hole (Helios's SpectrogramColumns with IonRecords.holes, and the cases of its tests). lasts: that length, as js/hso-live.js gives it
      const every = (lasts, ...starts) => { const S = { t: Float64Array.from(starts), spec: [1], ...(lasts ? { lasts } : {}) }; P.api.cadence(S); return Array.from(S.until, (u, i) => +(u - starts[i]).toFixed(6)); };
      const fast = [...steady(10, 0, 4.5), 81, ...steady(10, 121.5, 4.5)], all = (n, v) => new Array(n).fill(v), other = all(21, 4.5); other[10] = 40.5;
      same(every(4.5, ...fast), all(21, 4.5), "FPI's fast survey, a record alone between two gaps: 4.5 s, as every other one");
      for (const d of [0.03, 0.15]) same(every(d, 0, d, 2 * d, 20, 45, 45 + d), all(6, d), `a burst record of ${d} s alone between two gaps: its own length`);
      // until 2027-01-01 one or two missing records were painted over, and in burst all of up to 8 s (the owner: "Should spectrograms show them as white too?" "Yes")
      same([every(4.5, 0, 4.5, 9, 18, 31.5), every(4.5, 0, 4.5, 9, 18, 36, 40.5), every(0.15, 0, 0.15, 0.3, 0.6, 0.75), every(0.03, 0, 0.03, 0.06, 0.12, 0.15)].map(v => v.slice(2, 4)), [[4.5, 4.5], [4.5, 4.5], [0.15, 0.15], [0.03, 0.03]], "FPI, one record missing: the one before it and the one behind it end with their own length");
      same([every(4.5, 0), every(4.5, 0, 4.5, 9, 300), every(4.5, ...steady(5, 0, 4.5))], [[4.5], all(4, 4.5), all(5, 4.5)], "FPI: one record, the last one behind a gap, and no gap");
      // the first record too: in a set of few it took the spacing after it for the usual one, and was painted over all of it while the next ones were not
      same([every(4.5, 0, 60), every(4.5, 0, 300, 600), every(0.15, 0, 20), every(4.5, 0, 300, 309, 313.5)], [all(2, 4.5), all(3, 4.5), all(2, 0.15), all(4, 4.5)], "FPI, few records, each alone: none is painted further than it lasts, the first neither");
      same([13.50004, 13.49996].map(d => every(4.5, 0, 4.5, 9, 9 + d, 13.5 + d)[2]), [4.5, 4.5], "FPI, two records missing: the one before them ends with its own length, whatever the last digits of the tags are");
      same([4.5 + 26e-6, 4.5 - 26e-6, 4.501, 6.7].map(d => every(4.5, 0, 4.5, 4.5 + d, 9 + d)[1]), [4.500026, 4.499974, 4.501, 6.7], "FPI, tags that are not even, up to one and a half records apart: no gap");
      same(every(0, ...fast), other, "a source whose records have no known length: to the next one, as before, since it may be a slow mode");
      same(every(0, ...steady(20, 0, 4), ...steady(6, 76 + 259, 259), ...steady(5, 76 + 259 * 7, 4)).slice(19, 27), [4, ...all(6, 259), 4], "such a mode, THEMIS's 259 s between two of 4 s: whole");
      // the other sources (2027-01-01; the Mac app's SpectrogramRecords). at(length, slow, starts): one that gives its ends (mid) or not
      const of = (o, ...starts) => { const S = { t: Float64Array.from(starts), spec: [1], ...o }; P.api.cadence(S); return Array.from(S.until, (u, i) => +(u - starts[i]).toFixed(3)); }, both = (long, ...t) => [of({ lasts: long, slow: true }, ...t), of({ mid: long, starts: true, slow: true }, ...t)];
      for (const [who, long, step] of [["THEMIS's ESA", 3, 3], ["PEACE", 4, 4], ["SWEA", 2, 2], ["DSP", 2, 2]]) for (const got of both(long, ...steady(20, 0, step), 60 * step, ...steady(20, 100 * step, step))) same(got, all(41, long), `${who}, a record of ${long} s alone between two gaps: its own length`);
      for (const got of both(3, 0, 120, 123, 126, 129)) same(got, all(5, 3), "the first, before a gap: its own length");
      { // slow modes: no white stripe. THEMIS's, 32 and 128 spins, and SST's 96, 192 and 259 s (not drawn here); between faster ones, first, last and behind a gap
        for (const step of [96, 99, 192, 259, 384]) for (const o of [{ lasts: 3, slow: true }, { mid: 3, starts: true, slow: true }]) {
          const own = o.mid ? 3 : 3, t = [...steady(30, 0, 3), ...steady(8, 87 + step, step), ...steady(30, 87 + 9 * step, 3)], g = of(o, ...t), q = of(o, ...steady(6, 0, step)), h = of(o, ...steady(5, 0, step), ...steady(5, 20 * step, step)), z = of(o, ...steady(30, 0, 3), ...steady(2, 87 + step, step), ...steady(30, 87 + 3 * step, 3));
          same([g.slice(30, 38), z.slice(30, 32)], [all(8, step), all(2, step)], `a slow mode of ${step} s between two of 3 s (${o.mid ? "own ends" : "one length"}): whole, also where it is two records long`);
          same([q.slice(0, 5), h.slice(0, 9)], [all(5, step), all(9, step)], `…alone, and with a gap in it (${o.mid ? "own ends" : "one length"}): whole, the first behind the gap too`); ok([q[5], h[9]].every(v => v >= own - 0.01), "…and its last one has its own length at least");
        }
        same([of({ lasts: 3, slow: true }, 0, 384), of({ lasts: 3, slow: true }, 0, 384, 768)].map(v => v.slice(0, -1)), [[384], [384, 384]], "two and three records of such a source: as before, nobody can tell");
        const t = steady(8, 0, 6.4), g = [...steady(60, 100, 0.05)], r = of({ lasts: 0.05, slow: true }, ...t, ...g, ...steady(8, 110, 6.4)); same([r.slice(0, 7), r.slice(8, 67), r.slice(68, 75)], [all(7, 6.4), all(59, 0.05), all(7, 6.4)], "TRACERS's electrons, one every 6.4 s and 20 a second: no stripe"); ok(r[7] <= 6.41 && r[67] <= 8, "…and none is painted over the gap between the two modes");
        same(of({ lasts: 0.3055, slow: true }, ...steady(6, 0, 39.9), ...steady(40, 300, 0.312)).slice(0, 5), all(5, 39.9), "TRACERS's ions, one every 39.9 s: no stripe");
      }
      { // one record missing, and two: a gap in every source whose record length is known, as in FPI's lines. It was painted over up to three lengths, 8 s at least
        for (const [who, long, step, slow] of [["THEMIS's ESA", 3, 3, 1], ["PEACE", 4.13, 4.13, 1], ["SWEA", 2, 2, 1], ["DSP", 2, 2, 1], ["TRACERS's electrons", 0.05, 0.05, 1], ["TRACERS's ions", 0.3055, 0.312, 1], ["HPCA", 10.02, 10.02], ["Geotail's LEP", 64, 64], ["Geotail's EPIC", 96, 97.4]]) for (const lost of [[20], [20, 21], [20, 40]]) for (const [form, o] of [["one length", { lasts: long }], ["own ends", { mid: long, starts: true }]]) {
          const t = steady(61, 0, step).filter((_, i) => !lost.includes(i)), g = of({ ...o, slow: !!slow }, ...t), one = form === "own ends" ? step : long, wrong = g.flatMap((v, i) => (Math.abs(v - (i === t.length - 1 ? one : i + 1 < t.length && t[i + 1] - t[i] > 1.5 * step ? one : step)) > 0.002 ? [[i, v]] : []));
          same(wrong, [], `${who} (${form}), ${lost.length} of 61 records missing: white from the end of the one before`);
        }
        // and no false one where a faster and a slower mode meet
        const whole = (o, t) => of(o, ...t).slice(0, -1).flatMap((v, i) => (Math.abs(v - (t[i + 1] - t[i])) > 0.02 * (t[i + 1] - t[i]) ? [[+t[i].toFixed(2), v]] : [])), modes = (...m) => m.reduce((t, [n, dt]) => t.concat(steady(n, t[t.length - 1] + dt, dt)), [0]);
        for (const [who, o, ...m] of [["SWEA, 2 s, then 4 s, then 2 s", { starts: true, mid: 2, slow: true }, [30, 2], [30, 4], [30, 2]], ["SWEA, with an odd step at each change", { starts: true, mid: 2, slow: true }, [30, 2], [1, 3.4], [30, 4], [1, 5.3], [30, 2]], ["PEACE, every spin, then every second one", { starts: true, mid: 4.1, slow: true }, [30, 4.13], [30, 8.26], [30, 4.13]],
          ["THEMIS, full mode of 32 spins after 128", { starts: true, mid: 2.76, slow: true }, [20, 353.7], [1, 176.85], [20, 88.43], [1, 146.46], [20, 353.7]], ["TRACERS's electrons", { lasts: 0.05, slow: true }, [20, 6.4], [1, 3.1], [200, 0.05], [1, 4.2], [20, 6.4]], ["TRACERS's ions", { lasts: 0.3055, slow: true }, [20, 39.9], [90, 0.312]],
          ["a window that begins and ends in SWEA's 4 s", { starts: true, mid: 2, slow: true }, [1, 4], [30, 2], [1, 4]], ["Geotail's EPIC, 96 to 97.9 s", { starts: true, mid: 96 }, [9, 96], [9, 97.9], [9, 96.4]], ["a source of no known length", {}, [20, 2.5], [1, 5], [20, 2.5], [1, 7.9], [20, 2.5]]]) same(whole(o, modes(...m)), [], `${who}: no gap`);
        // HPCA in September 2015, as its files have it: slow survey with a spacing of 10 s and one of 80 s in it, and 50 s where fast survey begins
        { const P = page(Date.UTC(2015, 8, 19), () => null); P.AT = Date.UTC(2015, 8, 19); const t = modes([13, 70], [1, 10], [13, 70], [1, 80], [5, 70], [1, 50], [30, 9.9998], [12, 70]), o = (t) => ({ lasts: P.api.halfSpins(Float64Array.from(t)) }); same(whole(o(t), t), [], "HPCA, slow survey, fast survey and slow survey: no gap");
          const cut = t.filter((_, i) => i !== 5 && i !== 45); same(whole(o(cut), cut).map(q => q[1]), [70, 9.9998].map(v => +v.toFixed(3)), "…and with one record of each taken out, two"); }
      }
      { // one spacing of a slow mode at the very start or end of a window can be all it holds of that mode: it is carried on, as in Helios. In the middle it is a gap, and so is one too short or too long for a mode
        const at = (k, ...t) => both(3, ...t).map(v => v[k]), fast = steady(30, 0, 3), two = (v) => [v, v];   // (the last of `fast` is at 87 s)
        same([at(30, ...fast, 287, 383), at(0, 0, 96, 300, ...steady(30, 303, 3)), at(30, ...fast, 287, 383, ...steady(30, 583, 3)), at(30, ...fast, 287, 317), at(30, ...fast, 287, 887), at(29, ...fast, 183)], [96, 96, 3, 3, 3, 3].map(two), "a slow mode that the window cuts: its one spacing of 96 s is whole at the start and at the end and a gap in the middle. 30 s, 600 s and a spacing right behind fast records are gaps");
        same([of({ mid: 3, starts: true, slow: true }, ...steady(6, 0, 96)).pop(), of({ lasts: 3, slow: true }, ...fast).pop()], [96, 3], "the last record of a slow mode is as long as the one before it, as in Helios, and of fast records as long as one");
      }
      { // HPCA: half a spin, and slow survey's 70 s until January 2016
        const P15 = page(Date.UTC(2015, 9, 16), () => null), P20 = page(Date.UTC(2020, 0, 1), () => null); P15.AT = Date.UTC(2015, 9, 16); P20.AT = Date.UTC(2020, 0, 1); const len = (P, ...t) => Array.from(P.api.halfSpins(Float64Array.from(t)), v => +v.toFixed(2)), fast = steady(10, 0, 10.02), slow = steady(6, 200, 70.1);
        same([len(P20, ...fast, 200, ...steady(5, 400, 10.02)), len(P15, ...fast, ...slow), len(P20, 0, 300), len(P20)], [all(16, 10.02), [...all(10, 10.02), ...all(6, 70.1)], [10, 10], []], "HPCA: how long each record lasts, in fast and in slow survey");
        const draw = (P, ...t) => of({ lasts: P.api.halfSpins(Float64Array.from(t)) }, ...t); same([draw(P20, ...fast, 200, ...steady(5, 400, 10.02)), draw(P15, ...slow), draw(P20, 0, 300)], [all(16, 10.02), all(6, 70.1), [10, 10]], "HPCA, a record alone between two gaps: 10 s; slow survey has no stripes");
        // six missing records of 10 s leave slow survey's 70 s. It is that mode's only where another one is beside it, or where the window ends with it, as in Helios. Behind the first record, and beside another gap, it was painted over whole
        const lost = (...q) => steady(30, 0, 10).filter((_, i) => !q.some(([a, b = a]) => i >= a && i <= b)); same([draw(P15, ...lost([1, 6])), draw(P15, ...lost([10, 15], [17])), draw(P15, ...lost([10], [12, 17])), draw(P15, ...lost([10, 15])), draw(P15, ...lost([1, 6], [20, 25]))], [all(24, 10), all(23, 10), all(23, 10), all(24, 10), all(18, 10)], "HPCA before January 2016, six records missing: a gap, wherever it is");
        same([draw(P15, 0, 70, 150, 220, 300, 370), draw(P15, ...steady(10, 0, 10), 160), draw(P15, ...steady(10, 0, 10), 100, ...steady(3, 150, 70))], [[70, 80, 70, 80, 70, 70], [...all(9, 10), 70, 70], [...all(10, 10), 50, ...all(3, 70)]], "slow survey of 70 and 80 s, its first record at the end of a window, and behind fast survey: no gap");
        // from January 21, 2016 to April 2019 slow survey sent one every 30 and 40 s in turn, now and then after 10 or 50 s. Until 2027-01-01 every one of these spacings was a white stripe here (44,876 of them in the time tags of 1,096 files of MMS2, now 216)
        const P17 = page(Date.UTC(2017, 6, 11), () => null), P16 = page(Date.UTC(2016, 0, 21), () => null), P19 = page(Date.UTC(2019, 3, 30), () => null), PM = page(Date.UTC(2019, 4, 1), () => null); P17.AT = Date.UTC(2017, 6, 11); P16.AT = Date.UTC(2016, 0, 21); P19.AT = Date.UTC(2019, 3, 30); PM.AT = Date.UTC(2019, 4, 1);
        const run = (...d) => d.reduce((t, x) => [...t, t[t.length - 1] + x], [0]), turn = run(30, 40, 30, 40, 10, 40, 50, 30, 40), tens = all(6, 10), ends = (P, ...d) => draw(P, ...run(...d));
        same([P16, P17, P19].map(P => draw(P, ...turn)), all(3, 0).map(() => [30, 40, 30, 40, 10, 40, 50, 30, 40, 35]), "HPCA's 30 and 40 s in turn, also with 10 or 50 s between them: no gap");
        same([ends(P17, ...tens, 30, 40, 30, 40), ends(P17, 30, 40, 30, ...tens), ends(P17, ...tens, 40)], [[...tens, 30, 40, 30, 40, 35], [30, 40, 30, ...tens, 10], [...tens, 40, 35]], "HPCA's 30 and 40 s behind fast survey, before it, and where the window ends with one");
        same([ends(P17, ...tens, 30, ...tens), ends(P17, ...tens, 40, ...tens), ends(P17, 30, 40, 70, 40, 30), ends(P17, 30, 40, 60, 10, 10), ends(PM, 10, 30, 40, 10), ends(P15, 10, 30, 40, 10)], [[...tens, 10, ...tens, 10], [...tens, 10, ...tens, 10], [30, 40, 35, 40, 30, 35], [30, 40, 35, 10, 10, 10], all(5, 10), all(5, 10)], "one such spacing alone is two or three missing records, 60 s are a gap, and before and after these years the rule is as it was");
      }
      { // which source says what (js/hso-live.js). A source whose length nobody gives is as before: Cluster CIS, Arase, S/WAVES, FIPS
        const src = fs.readFileSync(path.join(TOP, "js/hso-live.js"), "utf8"), says = (re) => re.test(src);
        ok(says(/mid: spin, slow: true, starts:/) && says(/Object\.assign\(sv\.swea, \{ mid: 2, slow: true \}\)/) && says(/S\.mid = 4\.1; S\.slow = true;/), "THEMIS, SWEA and PEACE can send one record of several");
        ok(says(/lasts: 0\.05, slow: true \}\); sv\.esp = S/) && says(/lasts: 0\.3055, slow: true \}\); sv\.isp = S/) && says(/\{ lasts: 2, slow: true \}\);/) && says(/\.lasts = halfSpins\(/), "TRACERS, DSP and HPCA say how long their records last");
        ok(says(/\{ mid: 64 \}\)/) && says(/\{ mid: 96, energies:/) && (src.match(/slow: true|\.slow = true/g) || []).length === 6, "Geotail's are all sent, and no other source has a slow mode named");
      }
    }
    // what a window keeps: its drawn records and the flag of the sweep (it is not asked for again), and none of the answers they were made from
    if (gc) {
      const nap = () => new Promise(f => setTimeout(f, 5)), refs = [], P = page(T0, themisCSV(T0, "reduced", tags.map(t => ({ t, f: 1e6 })), elec, upTo(4800, i => 3 * i))), hapi = P.hapi;
      P.hapi = async (...x) => { const r = await hapi(...x); if (!/solarwind_flag/.test(x[1])) refs.push(new WeakRef(r)); return r; };
      const D = await open(P, "thb"); await nap(); gc(); await nap(); gc();
      ok(refs.length >= 5 && D.sv.esp && refs.every(r => !r.deref()), `an open THEMIS window keeps none of CDAWeb's answers (${refs.filter(r => r.deref()).length} of ${refs.length} kept)`);
    }
  }

  // ── the rows of a window: its own come back when their data come; a window that the address, or the reader, gave certain rows keeps those.
  //    Cluster-3 with PEACE's spectrogram on its way (hso-live.js names it in `due`) ──
  {
    const stackOf = (u) => new URL(u).searchParams.get("stack"), NOT = /Not saved, with no data in the range or still loading: ([^\n]*)\./, at = upTo(50, i => 100 + 4 * i), col = (n, v) => new Float32Array(at.length * n).fill(v);
    const wind = async (address = "", comes = true) => {
      const P = page(T0, () => null), spec = (S) => P.api.set({ t: [Float32Array.from(at), 1], spec: [P.api.spec8(col(3, 1e6), at.length, 3, S), 3], etab: [Float32Array.of(10, 100, 1000), 3], eidx: [new Uint8Array(at.length), 1] });
      let give; const url = `https://helios.test/app.html?t=x&solo=c3${address}`;
      P.SRC = { at: T0, mission: async () => ({ kind: "c4", label: "Cluster-3", warnings: [], due: ["esp"], later: new Promise(f => { give = () => f(comes ? { esp: spec("des") } : {}); }),
        sv: { fgm: P.api.set({ t: [Float32Array.from(at), 1], b: [col(4, 5), 4] }), dis: P.api.set({ t: [Float32Array.from(at), 1], n: [col(1, 5), 1], v: [col(3, 5), 3], tpar: [col(1, 5), 1], tperp: [col(1, 5), 1] }), isp: spec("dis") } }) };
      Object.assign(P, { SOLO: "c3", CRAFT: { c3: { name: "Cluster-3", mission: "c4" } }, location: { href: url, search: new URL(url).search, pathname: "/app.html", hash: "" } });
      const D0 = { craft: {}, m: { event: { crossing: 0 } } }; await P.api.loadMission(D0, "c3"); P.D.craft = D0.craft;
      P.L = { a: 0, b: 7200, R: null, D: {}, rows: [] };
      await P.api.solo(D0);
      return { P, W: P.W, C: D0.craft.c3, give: async () => { give(); await new Promise(f => setTimeout(f, 0)); }, link: () => stackOf(P.api.soloURL(P.W)), waits: () => (NOT.exec(P.api.dataFiles().files[0].text) || [])[1] || "" };
    };
    const has = ["b", "ionSpec", "n", "ti", "tanis", "vi"], all = ["b", "ionSpec", "elecSpec", "n", "ti", "tanis", "vi"], PEACE = "PEACE e⁻";
    for (const [address, first, last] of [["", has, all], ["&stack=b,n", ["b", "n"], ["b", "n"]], ["&stack=n,elecSpec,b", ["n", "elecSpec", "b"], ["n", "elecSpec", "b"]]]) {
      const X = await wind(address), W = X.W, asked = last.includes("elecSpec"), was = W.cfg.stack.slice(), told = W.told, wait = X.waits(), link = X.link(), due = X.C.due; await X.give();
      const what = `a window opened ${address ? `with ${address.slice(7)}` : "without rows in its address"}`;
      same([was, W.cfg.stack, due, X.C.due], [first, last, ["esp"], []], `${what}: its rows as it opens, and when PEACE's spectra have come`);
      ok(W.told > told, `${what}: it is drawn again then`);
      same([wait, X.waits()], [asked ? PEACE : "", ""], `${what}: saved before that, the README ${asked ? "names PEACE as still loading" : "says nothing of rows that were not asked for"}`);
      same([link, X.link()], [last.join(), last.join()], `${what}: opened in a tab of its own ${asked ? "before that, it brings them along" : "it keeps its rows"}`);
    }
    // the reader's own choice while they are on their way
    const X = await wind(); X.W.pick({ fig: "preset" }, { value: "0" }); await X.give(); ok(X.W.cfg.stack.includes("elecSpec"), "a preset with the electrons, chosen before they are there: they join it");
    const N = await wind("", false), link = N.link(); await N.give(); same([link.includes("elecSpec"), N.link().includes("elecSpec"), N.waits()], [true, false, ""], "spectra that come to nothing: neither the link nor the README waits for them any longer");
    const Y = await wind(); await Y.give(); Y.W.cfg.stack = Y.W.cfg.stack.filter(k => k !== "elecSpec"); Y.P.window.dispatchEvent({ detail: "c3" }); ok(!Y.W.cfg.stack.includes("elecSpec"), "a row that the reader took away does not come back with later data");
  }

  ok(fs.readFileSync(path.join(TOP, "app.html"), "utf8").includes("The spectra of Cluster PEACE, THEMIS ESA, MAVEN SWEA and Geotail's LEP and EPIC are stamped at their middle. Each is drawn from half its length before that time."), "About the data names these spectra");
  // ── 9. whole days of tags and lengths from the archives' files, where they are at hand ──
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
  // ── 10. the window in the page, with a flag that is not answered at first (headless Chrome; without it, this part says so and passes) ──
  const e = upTo(4800, i => ({ t: 1.5 + 3 * i, v: [NaN, ...upTo(31, c => 10 ** (4 + c / 10))] })), base = themisCSV(T0, "reduced", e.map(x => ({ t: x.t, v: upTo(32, c => (c > 0 && c < 16 ? 1e6 : NaN)) })), e, upTo(4800, i => 3 * i)), NONE = '{"status":{"code":1201,"message":"OK - no data for time range"}}';
  await require("./page.js").run({ "the button that asks again": async (open) => {
    let there = false; const asked = [];
    const P = await open("app.html?t=2013-11-05T06:00:00Z&solo=thb&a=6000&b=8400", { h: 1000, hook: "window.__saved = []; const make = URL.createObjectURL; URL.createObjectURL = (b) => { window.__saved.push(b); return make.call(URL, b); };",
      answer: (url) => {
        const q = new URL(url).searchParams, id = q.get("id") || "", par = (q.get("parameters") || "").split(",");
        if (!/^THB_L2/.test(id)) return { status: 404, body: "" };
        asked.push(`${id} ${q.get("time.min")}`); return /solarwind_flag/.test(par[0]) ? (there ? { body: flags(T0, () => 1) } : { status: 403, body: "" }) : { body: base(id, par) || NONE };
      } });
    const bar = 'const b = document.querySelector("#solo-win .fw-banner"), k = b.querySelector(".fw-ask");';
    /** How many spectrograms the README of the window's files names the sweep of. (A figure that is not drawn yet saves nothing: the button is clicked again.) */
    const named = () => P.until('window.__saved.length = 0; document.querySelector("#solo-win .fw-csv").click(); await new Promise(r => setTimeout(r, 100)); const b = window.__saved[0]; return b && [(await b.text()).split("measured with ESA\'s solar-wind sweep").length - 1]');
    const said = await P.until(`${bar} return b.hidden || / yet\\./.test(b.textContent) ? null : [b.querySelector(".fw-bt").textContent.split(". ")[0], k.hidden, k.textContent]`);
    same(said, ["CDAWeb did not answer the request for the flag of ESA's energy sweep", false, "Ask again"], "the note and its button");
    same(await named(), [0], "no spectrogram is in the window's files");
    ok(await P.js('return (await window.__saved[0].text()).includes("CDAWeb did not answer the request for the flag of ESA\'s energy sweep. The ion and electron spectrograms are left out.")'), "…and their README says why");
    await P.click("#solo-win .fw-bx"); const before = asked.length; await P.click("#solo-win .fw-pb"); await P.click('#solo-win .fw-pick [data-n="thb"]');
    same([await P.until(`${bar} return b.hidden ? null : [k.hidden, k.textContent]`), asked.length > before], [[false, "Ask again"], true], "the note dismissed and the spacecraft picked again: asked again, and said again");
    await P.click("#solo-win .fw-ask"); same(await P.until(`${bar} return k.disabled || k.hidden ? null : [b.hidden, k.textContent]`), [false, "Ask again"], "asked in vain: the note and the button stay");
    there = true; await P.click("#solo-win .fw-ask"); await P.until(`${bar} return b.hidden`);
    same(await P.js(`${bar} return [b.hidden, k.hidden]`), [true, true], "with the flag: no note"); same(await named(), [2], "and the ions' and the electrons' are in the figure and its files");
    const spectra = asked.filter(x => /^THB_L2_ESA@3 /.test(x));      // (once whole, and once for what follows the last sample, a minute before the window's end)
    same([spectra.length, new Set(spectra).size, spectra.filter(x => x < "THB_L2_ESA@3 2013-11-05T07:59").length, P.errors], [2, 2, 1, []], "nothing that had come is asked for again, and no errors");
    if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, "asked_again.png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    await P.close();
  }, "samples without energies": async (open) => {
    const odd = themisCSV(T0, "reduced", [], e.map(x => ({ t: x.t, v: x.v.map((v, c) => (c < 20 ? v : NaN)) })), upTo(4800, i => 3 * i));
    let give = () => {}; const late = new Promise(r => { give = r; }), answer = (url) => {
      const u = new URL(url), q = u.searchParams, id = q.get("id") || "", par = (q.get("parameters") || "").split(",");
      if (/THB_L2_ESA\/data/.test(u.pathname)) return late;  // (the L2 file: CDAWeb has none, and says so late)
      return !/^THB_L2/.test(id) ? { status: 404, body: "" } : /solarwind_flag/.test(par[0]) ? { body: flags(T0) } : { body: (/ESA@3|FGM/.test(id) && odd(id, par)) || NONE };
    }, P = await open("app.html?t=2013-11-05T06:00:00Z&solo=thb&stack=elecSpec", { h: 1000, answer }), words = () => P.js('return document.querySelector("#solo-win .fw-csv").title');
    await P.until('return / yet\\./.test(document.querySelector("#solo-win .fw-banner").textContent)'); const usual = await words(); await P.click("#solo-win .fw-csv");
    same(await words(), "Nothing to save yet: the energies of the samples in this range are still loading.", "before the file: the button that saves the data says that the energies are loading"); give({ status: 404, body: "" });
    const said = await P.until('const b = document.querySelector("#solo-win .fw-banner"), t = b.querySelector(".fw-bt").textContent; return b.hidden || / yet\\./.test(t) || !/left out/.test(t) ? null : t');
    ok(/The electron spectrogram is left out\. The page has no energies for the number of channels of the electron samples\./.test(said), `the note over the figure: ${said}`);
    same(await P.until(`return document.querySelector("#solo-win .fw-csv").title === ${JSON.stringify(usual)}`), true, "the button no longer says that they are loading");
    await P.click("#solo-win .fw-csv"); same([await words(), P.errors], ["Nothing to save: the page has no energies for the number of channels of the samples in this range.", []], "and the button that saves the data says it");
    await P.click("#solo-win .fw-range"); await P.click('#solo-win .fw-range [data-m="10"]'); same(await P.until(`return document.querySelector("#solo-win .fw-csv").title === ${JSON.stringify(usual)}`), true, "another range: the words of the last one are gone"); await P.close();
    // beside rows that have data the figure has no row for the electrons: the README of the files counts them all the same
    const Q = await open("app.html?t=2013-11-05T06:00:00Z&solo=thb", { h: 1000, answer, hook: "window.__saved = []; const make = URL.createObjectURL; URL.createObjectURL = (b) => { window.__saved.push(b); return make.call(URL, b); };" });
    await Q.until('return /left out/.test(document.querySelector("#solo-win .fw-banner").textContent)');
    const text = await Q.until('window.__saved.length = 0; document.querySelector("#solo-win .fw-csv").click(); await new Promise(r => setTimeout(r, 100)); const b = window.__saved[0]; return b && b.text()') || "";
    same([text.split("\n").filter(l => /^Electrons: |^Not saved, /.test(l)), /B\.csv — B/.test(text), Q.errors], [["Electrons: 1200 samples of the archive in this range are not drawn and not saved. The page has no energies for this number of channels.", "Not saved, as the energies of the samples are not known: Electrons."], true, []], "the electrons' samples are counted beside the rows that are saved"); await Q.close();
  }, "the loading card": async (open) => {
    let give = () => {}; const late = new Promise(r => { give = r; });
    const P = await open("app.html?t=2013-11-05T06:00:00Z&open=thb", { w: 1500, h: 1000, answer: async (url) => {
      const q = new URL(url).searchParams, id = q.get("id") || "", par = (q.get("parameters") || "").split(",");
      if (/solarwind_flag/.test(par[0])) await late;
      return !/^THB_L2/.test(id) ? { status: 404, body: "" } : /solarwind_flag/.test(par[0]) ? { body: flags(T0, () => 1) } : { body: base(id, par) || NONE };
    } });
    const card = 'const p = document.querySelector("[role=dialog] .panel-loading"); return p.hidden ? null : [p.querySelector(".ld-sub").textContent.split(": ")[1], ...[...p.querySelectorAll("li.loading")].map(x => x.textContent)]';
    await P.until(card.replace("return p.hidden", 'return !/^5 out/.test(p.querySelector(".ld-sub")?.textContent.split(": ")[1] || "") || p.hidden'));
    same(await P.js(card), ["5 out of 6 fetched", "ARTEMIS-P1 ESA energy sweepfetching"], "the loading card says what the window still waits for");
    give(); same(await P.until('return document.querySelector("[role=dialog] .panel-loading").hidden'), true, "and the window opens with it"); await P.close();
  }, "two windows of one craft": async (open) => {
    let there = false;
    const P = await open("app.html?t=2013-11-05T06:00:00Z&open=thc,thb", { w: 1700, h: 1000, answer: (url) => {
      const q = new URL(url).searchParams, id = q.get("id") || "", par = (q.get("parameters") || "").split(",");
      return !/^THB_L2/.test(id) ? { status: 404, body: "" } : /solarwind_flag/.test(par[0]) ? (there ? { body: flags(T0, () => 1), after: 1500 } : { status: 403, body: "" }) : { body: base(id, par) || NONE };
    } });
    const both = 'const w = [...document.querySelectorAll("[role=dialog]")].filter(x => x.querySelector(".fw-ask")), k = w.map(x => x.querySelector(".fw-ask"));';
    await P.until(`${both} return w.length === 2 && w.every(x => x.querySelector(".panel-loading").hidden)`);
    await P.js(`${both} w.map(x => x.querySelector('.fw-pick [data-n="thb"]')).forEach(o => { if (o.getAttribute("aria-selected") !== "true") o.click(); }); return 1`);
    const notes = `${both} return w.map((x, i) => [x.getAttribute("aria-label"), x.querySelector(".fw-banner").hidden, k[i].hidden]);`;
    same(await P.until(`${both} return k.every(x => !x.hidden)`) && await P.js(notes), upTo(2, () => ["ARTEMIS-P1 data", false, false]), "two windows of one craft: the note and the button in both");
    const listed = 'return [...document.querySelectorAll("#la-tasks li")].map(x => [x.querySelector("span").textContent, x.querySelector("b").textContent]).filter(x => /ARTEMIS-P1 ESA energy sweep/.test(x[0]))';
    await require("./page.js").wait(300);                     // (the list is told at most every 60 ms, after the windows)
    same(await P.js(listed), [["ARTEMIS-P1 ESA energy sweep", "no answer"]], "the data list names the request for the sweep");
    there = true; await P.js(`${both} k[0].click(); return 1`); await require("./page.js").wait(700);
    same(await P.js(listed), [["ARTEMIS-P1 ESA energy sweep", "fetching…"]], "asked again: the data list says so"); await P.until(`${both} return k.every(x => x.hidden)`, 8e3);
    same([await P.js(notes), P.errors], [upTo(2, () => ["ARTEMIS-P1 data", true, true]), []], "asked again in one: the note is gone from both");
    await require("./page.js").wait(300); same(await P.js(listed), [["ARTEMIS-P1 ESA energy sweep", "✓"]], "and the data list says that it came");
    await P.close();
  }, "a reader in the tools when the energies come": async (open) => {
    let give = () => {}; const late = new Promise(r => { give = r; });
    const P = await open("app.html?t=2013-11-05T06:00:00Z&open=thb", { w: 1500, h: 1000, hook: "window.__late = 0; addEventListener('hso-late', () => { window.__late++; });", answer: async (url) => {
      const u = new URL(url), id = u.searchParams.get("id") || "", par = (u.searchParams.get("parameters") || "").split(",");
      if (/THB_L2_ESA\/data/.test(u.pathname)) { await late; return { type: "application/json", body: JSON.stringify({ FileDescription: [{ Name: "https://cdaweb.gsfc.nasa.gov/tmp/esa.cdf" }] }) }; }
      if (u.pathname === "/tmp/esa.cdf") return { body: require("./esa_cdf.js").esaFile("thb", { peer: e.map(r => ({ t: T0 + r.t * 1000, e: upTo(32, c => 7800 / 1.3 ** c) })) }) };
      return !/^THB_L2/.test(id) ? { status: 404, body: "" } : { body: base(id, par) || NONE };
    } });
    const tool = 'document.querySelector("[role=dialog] [data-fig=outliers]")';
    await P.until('const p = document.querySelector("[role=dialog] .panel-loading"); return !!p && p.hidden'); await P.click("[role=dialog] .fw-sb"); await P.until(`return !!${tool}`);
    await P.js(`${tool}.focus(); window.__was = ${tool}; return 1`); give(); await P.until("return window.__late > 0"); await require("./page.js").wait(200);
    same([await P.js(`return [${tool} !== window.__was, document.activeElement === ${tool}]`), P.errors], [[true, true], []], "the tools are listed again, and the keyboard stays where it was"); await P.close();
  } }, (name, e) => ok(false, `${name}: ${String(e.message || e).slice(0, 300)}`));

  ended = true; console.log(fails ? `\n${fails} of ${passes + fails} FAILED` : `\nall ${passes} checks passed${dir ? ` (whole days: ${dir})` : ""}`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

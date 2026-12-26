#!/usr/bin/env node
/* What the data windows make of a zero and of a missing record. A flux of 0 is a
 * measurement: it is 0 in the CSV and looks as before in the figure. FPI writes zeros in the moments of a
 * record it computed none for: those are missing in N, V, T, the pressure, the spin tone and J, and the line stops there.
 * No current across a hole in the ions, in the figure and in the four-spacecraft panel. Reduced electrons are their own
 * ion record's. Synthetic data only, no requests; the functions are cut from the page's own code.
 * Run: node tools/audits_check.js [a site folder]
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const TOP = process.argv[2] || path.join(__dirname, "..");
const live = fs.readFileSync(path.join(TOP, "js/hso-live.js"), "utf8"), hso = fs.readFileSync(path.join(TOP, "js/hso.js"), "utf8"),
  form = fs.readFileSync(path.join(TOP, "js/formation.js"), "utf8"), R = require(path.resolve(TOP, "js/recon.js"));

let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const near = (v, ref, tol, what) => ok(Math.abs(v - ref) <= tol, `${what}: ${v} vs ${ref} ±${tol}`);
const same = (x, y, what) => ok(JSON.stringify(x) === JSON.stringify(y), `${what}: ${JSON.stringify(x)} vs ${JSON.stringify(y)}`);
const cases = [];
const group = (name, run) => cases.push([name, run]);

/** A function's text, from its first line to the brace that closes it at the same indent; a const's line. */
function fn(src, name) {
  const m = new RegExp(`^( *)(async )?function ${name}\\(`, "m").exec(src);
  if (!m) throw new Error(`no function ${name}`);
  const first = src.slice(m.index, src.indexOf("\n", m.index));
  if (/\}\s*$/.test(first) && (first.match(/\{/g) || []).length === (first.match(/\}/g) || []).length) return `${first}\n`;   // on one line
  const end = src.indexOf(`\n${m[1]}}\n`, m.index);
  return src.slice(m.index, end + m[1].length + 3);
}
function line(src, start) { const a = src.indexOf(start); if (a < 0) throw new Error(`no line ${start}`); return `${src.slice(a, src.indexOf("\n", a))}\n`; }
function span(src, start, end) { const a = src.indexOf(start), b = src.indexOf(end, a + 1); if (a < 0 || b < 0) throw new Error(`no part ${start} … ${end}`); return `${src.slice(a, b)}\n`; }
/** The names wanted, from pieces of the page's code run by themselves over `ctx`. */
function cut(pieces, names, ctx = {}) {
  // (answers that broke off have a suite of their own, cut_answers_check.js: here all came whole)
  const whole = { cutsOf: () => [], allOf: (p) => p, orNone: (none) => () => none, inPlace() {}, letGo() {}, notCome: () => "" };
  const c = vm.createContext(Object.assign({ console, TextDecoder, TextEncoder, Blob, DecompressionStream, setTimeout, clearTimeout }, whole, ctx));
  return vm.runInContext(`"use strict";${line(live, "const stood =")}${fn(live, "orElse")}${pieces.join("\n")}\n({${names.join(",")}})`, c);
}
const T0 = Date.UTC(2015, 11, 8, 9), NAN = [NaN, NaN, NaN];
const nan3 = (a, i) => [0, 1, 2].every(c => Number.isNaN(a[i * 3 + c]));
const store = () => [line(live, "const RE_KM ="), line(live, "const SPEC_RANGE ="), line(live, "const iso ="), line(live, "const sec ="), span(live, "  const stack = (cols, j, k)", "  /** Box-car means over `avg` seconds")];

const draw = () => [line(hso, "const pad2 ="), span(hso, "  const CSV_SUB", "  /** C's %.7g"), fn(hso, "g7"), line(hso, "const isoMs ="), fn(hso, "lower"), fn(hso, "cadence"), fn(hso, "edges"), fn(hso, "runs")];
/** The CSV rows the window would write for one spectrogram: table() on its own over the set. */
function csv(S, spec = "s", craft = {}) {
  const T = Array.from(S.t), ctx = { T0, LMN: ["L", "M", "N"], cfg: { mission: "c4" }, D0: { n: 1, craft: { 1: craft } }, plainText: (x) => String(x), legendOf: (l) => l.label };
  const Dsp = { sv: { [spec]: S }, segs: {} };
  ctx.L = { a: T[0] - 1, b: T[T.length - 1] + 1, R: null, D: {}, rows: [{ row: { key: "x", label: "x", unit: "(eV)", spec, range: "dis" }, specD: Dsp }] };
  const { table, cadence, g7 } = cut([...draw(), fn(hso, "table")], ["table", "cadence", "g7"], ctx);
  cadence(S);
  const row = table().rows[0];
  return { row, groups: row.spec.map(g => ({ energies: g.energies, rows: g.rows.map(r => r.map(g7)) })) };
}

// ───────────────────────── 1. a zero is a measurement ─────────────────────────
group("a flux of 0 is 0 in the CSV, a missing one nan", () => {
  const { set, spec8 } = cut(store(), ["set", "spec8"], { T0 });
  const flux = Float32Array.from([5, 0, NaN, 1e7, -3, 0]), S = set({ t: [Float64Array.from([0, 4]), 1], spec: [spec8(flux, 2, 3, "dis"), 3], etab: [Float32Array.from([10, 20, 40]), 3], eidx: [new Uint8Array(2), 1] });
  same(csv(S).groups[0].rows, [["5", "0", "nan"], ["1e+07", "nan", "0"]], "0 measured, nan for fill and for a flux below 0");
  same([S.spec[1], S.spec[2], S.spec[5]], [1, 0, 1], "in the figure a 0 keeps the lowest color and a missing cell its white");
});
group("the color range does not see the zeros", () => {
  const { set, spec8 } = cut(store(), ["set", "spec8"], { T0 });
  const f = Float32Array.from({ length: 600 }, (_, i) => (i % 3 ? 10 ** (3 + (i % 40) / 10) : 0)), g = f.map(x => (x === 0 ? NaN : x));
  const range = (flux) => {
    const S = set({ t: [Float64Array.from({ length: 60 }, (_, i) => i), 1], spec: [spec8(flux, 60, 10, "dis"), 10], etab: [Float32Array.from({ length: 10 }, (_, i) => 10 * 2 ** i), 10], eidx: [new Uint8Array(60), 1] });
    const { specRange, cadence } = cut([...draw(), fn(hso, "specRange")], ["specRange", "cadence"], { T0, LIVE: true });
    cadence(S);
    return Array.from(specRange({ sv: { s: S }, segs: {}, m: { spectra: {} } }, "s", "dis", 0, 60, true));
  };
  same(range(f), range(g), "the same with zeros as with none");
});
group("Cluster CIS: zeros stay, half sweeps and glitches do not", () => {
  const { set, spec8, cleanCIS } = cut([...store(), line(live, "const CIS_FLUX_CEILING"), fn(live, "cleanCIS")], ["set", "spec8", "cleanCIS"], { T0 });
  // eight channels: a whole sweep with a 0, a half sweep (its low half not swept: zeros), a whole sweep with a glitch
  const flux = Float32Array.from([1, 2, 3, 0, 5, 6, 7, 8, 0, 0, 0, 0, 5, 6, 7, 8, 1, 2, 3, 4, 5, 6, 7, 3e10]);
  cleanCIS(flux, 3, 8);
  const S = set({ t: [Float64Array.from([0, 4, 8]), 1], spec: [spec8(flux, 3, 8, "dis", true), 8], etab: [Float32Array.from([1, 2, 4, 8, 16, 32, 64, 128]), 8], eidx: [new Uint8Array(3), 1] });
  same(csv(S).groups[0].rows, [["1", "2", "3", "0", "5", "6", "7", "8"], ["nan", "nan", "nan", "nan", "5", "6", "7", "8"], ["1", "2", "3", "4", "5", "6", "7", "nan"]], "the CSV");
  ok(S.spec[3] === 0, "the zero is still drawn white");
});
group("HPCA: no counts is 0 in the CSV and white in the figure", async () => {
  const E = 63, ep = { n: 2, data: [T0 + 1000, T0 + 2000] }, az = { data: [0, 0] }, flux = { data: new Float64Array(2 * E * 16) };
  for (let e = 0; e < E; e++) for (let a = 0; a < 16; a++) { flux.data[e * 16 + a] = e === 5 ? 0 : e === 6 ? -1e31 : 2; flux.data[(E + e) * 16 + a] = 1; }
  const got = { Epoch: ep, mms1_hpca_start_azimuth: az, mms1_hpca_heplusplus_flux: flux }, { hpcaSpectra } = cut([...store(), span(live, "  const HPCA_E = [", "];") + "];", line(live, "const HPCA_SP ="), fn(live, "hpcaSpin"), fn(live, "hpcaSpectra")],
    ["hpcaSpectra"], { T0, AT: T0 + 3600e3, HPCA_HALF: 3600, cdas: async (id, v, a) => (a > T0 ? null : { variable: async (k) => got[k], rowMajor: async () => false }) });
  const S = (await hpcaSpectra(1, null, "hpHepp")).sets.hpHepp, rows = csv(S).groups[0].rows;
  ok(rows[0][5] === "0" && rows[0][6] === "nan", `no counts ${rows[0][5]}, fill ${rows[0][6]}`);
  ok(S.spec[5] === 0 && S.spec[6] === 0 && S.spec[4] > 0, "both white in the figure, a count colored");
});
group("DSP: a power of 0 is 0 in the CSV and white in the figure", async () => {
  const { dsp } = cut([...store(), fn(live, "dsp")], ["dsp"], { T0, window_: [T0, T0 + 1e4], hapi: async () => ({ t: [1, 2], n: 2, cols: [[1e-9, 0], [NaN, 2e-10]] }), hapiBins: async () => [10, 20] });
  const S = (await dsp(1)).sets.epsd, rows = csv(S).groups[0].rows;
  ok(rows[1][0] === "0" && rows[0][1] === "nan", `0 ${rows[1][0]}, fill ${rows[0][1]}`);
  ok(S.spec[2] === 0, "drawn white");
});
group("STEREO HET: a flux of 0 is 0 in the CSV and has no place on the log axis", () => {
  const code = `function read(het, eE, pE) { const sv = {}, hetLines = [];\n${span(live, "      const k = eE.length + pE.length", "        const PCOL =")} }\n return sv.het; }`;
  const { read } = cut([...store(), line(live, "const pos ="), line(live, "const seen = (x)"), code], ["read"], { T0 });
  same(Array.from(read({ n: 2, t: [0, 60], cols: [[1.5, 0], [NaN, 3], [-1, 0]] }, [1, 2], [3]).f, x => (Number.isNaN(x) ? "nan" : x)), [1.5, "nan", "nan", 0, 3, 0], "zeros kept, fill and a flux below 0 missing");
  ok(read({ n: 1, t: [0], cols: [[0], [0]] }, [1], [2]) === undefined, "a window of zeros alone has no row, as before");
  ok(/log \? f\(i\) > 0 : isFinite\(f\(i\)\)/.test(hso), "and a trimmed range of zeros alone neither");
});
const words = (a) => Array.from(a, x => (Number.isNaN(x) ? "nan" : +x.toPrecision(6)));
group("MAVEN's key parameters: a species or a flux of 0 is 0, a temperature of 0 is none", async () => {
  const names = vm.runInNewContext(`(${span(live, "[\"LPW_Electron_density\"", ";").replace(/;\s*$/, "")})`), kp = names.map(() => [NaN, NaN, NaN]), put = (n, v) => { kp[names.indexOf(n)] = v; };
  put("STATIC_Hplus_density", [2, 3, 4]); put("STATIC_Oplus_density", [0, NaN, 5]); put("STATIC_O2plus_density", [-1, 0, 6]);
  put("STATIC_Oplus_temperature", [0, NaN, 0.1]); put("SEP_Electron_Energy_Flux_30_300_FOV_2F", [0, 7, NaN]); put("NGIMS_CO2_density", [1e5, 0, NaN]); put("LPW_Electron_density", [0, 20, NaN]);
  const none = { t: [], cols: [], n: 0 }, { mavenWindow } = cut([...store(), line(live, "const SWIA_QLEVEL ="), span(live, "  const MAVEN_KP = [", "  /** Columns of a HAPI answer"), span(live, "  const cols32 =", "  /** MAVEN at Mars, as Helios"), fn(live, "mavenWindow"), line(live, "const Sc_ =")], ["mavenWindow"],
    { T0, window_: [T0, T0 + 1e4], MAVEN_END: Infinity, MAVEN_ENDED: "", SWEA_E: [], track: (_, p) => p, hapiBins: async () => null, hapi: async (id) => (/KP/.test(id) ? { n: 3, t: [0, 4, 8], cols: kp } : none) });
  const { sv } = await mavenWindow();
  same(words(sv.kp.stn), [2, 0, "nan", 3, "nan", 0, 4, 5, 6], "STATIC's densities: 0 stays, a fill and a value below 0 are missing");
  same([words(sv.kp.sep.filter((_, i) => i % 4 === 3)), words(sv.kp.ngims.filter((_, i) => i % 7 === 6))], [[0, 7, "nan"], [100000, 0, "nan"]], "SEP's fluxes and NGIMS's densities");
  same([words(sv.kp.stt.filter((_, i) => i % 3 === 1)), words(sv.lpw.n)], [["nan", "nan", 0.1], [20]], "no temperature and no plasma density of 0");
});
group("GOES and Geotail: a particle flux of 0 is 0", async () => {
  const latis = async (id) => (/part/.test(id) ? [[0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0], [300, NaN, 6, 0, 0, 0, 0, 2, 0, 0, 0, 0], [600, 3, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0]] : []);
  const code = [...store(), line(live, "const pos ="), line(live, "const seen = (x)"), fn(live, "swpcBands"), fn(live, "goesWindow")];
  const { goesWindow } = cut(code, ["goesWindow"], { T0, window_: [T0, T0 + 1e6], track: (_, p) => p, latis, swpcGoes: async () => [] });
  const { sv } = await goesWindow("g16");
  same([words(sv.gpro.f), words(sv.gele.f)], [[0, 5, "nan", 6, 3, 7], [0, 2, 0]], "the integral fluxes (a channel of zeros alone has no line, as before)");
  const feed = [["2026-12-20T00:00:00Z", 0, "80 keV"], ["2026-12-20T00:05:00Z", null, "80 keV"], ["2026-12-20T00:10:00Z", 4, "80 keV"], ["2026-12-20T00:00:00Z", 0, "0.1-0.8nm"]].map(([time_tag, flux, energy]) => ({ time_tag, flux, energy, satellite: 19 }));
  const a = Date.parse("2026-12-20T00:00:00Z"), { swpcGoes } = cut([line(live, "const sec ="), line(live, "const SWPC_J ="), line(live, "const swpcLast ="), fn(live, "swpcFile"), fn(live, "swpcGoes")], ["swpcGoes"], { T0: a, bytes: 0, cuts: new Map(), emit() {}, slot: (f) => f(), get: async () => ({ ok: true }), bodyOf: async () => "", textOf: () => JSON.stringify(feed) });
  same((await swpcGoes("primary", "differential-electrons", a, a + 36e5)).map(r => [r.t, r.e, r.f]), [[0, "80 keV", 0], [600, "80 keV", 4]], "SWPC's differential fluxes: 0 stays, null is missing, and X-rays of 0 are none");
  const epic = `function read(epi) { const sv = {}, columnSpec = () => null, GE_EPIC_KEV = null;\n${span(live, "    if (epi.n) {", "    // the rows' names under Plot selection say")}\n return sv.epiE; }`;
  const { read } = cut([...store(), line(live, "const pos ="), line(live, "const seen = (x)"), epic], ["read"], { T0 }), cols = (v) => Object.assign([], { 12: v });
  const E = read({ n: 4, t: [0, 96, 192, 288], cols: cols([0, 8, NaN, -1]) });
  same([Array.from(E.t), words(E.v)], [[0, 96], [0, 8]], "EPIC's electrons");
  ok(read({ n: 2, t: [0, 96], cols: cols([0, 0]) }) === undefined, "and none where there is nothing but zeros, as before");
});

// ───────────────────────── a column that is not there ─────────────────────────
group("a column the archive did not serve is missing, not 0", () => {
  const { stack } = cut(store(), ["stack"], { T0 });
  same(Array.from(stack([[1, 2], undefined, [5, 6]], 0, 3), x => (Number.isNaN(x) ? "nan" : x)), [1, "nan", 5, 2, "nan", 6], "the middle column");
});

// ───────────────────────── 2. an FPI record without a moment ─────────────────────────
const FPI = () => [...store(), span(live, "  // ───────────────────────── MMS ─────────────────────────", "  /** Where a probe was in BURST")];
/** FPI columns for records [n, V, spin tone, T∥, T⊥]: burst has the parity first. */
function fpiCols(recs, burst, st) {
  const c = [...(burst ? [recs.map((_, i) => i % 2)] : []), ...Array.from({ length: 32 }, () => recs.map(() => 1e6)), recs.map(r => r[0]), ...[0, 1, 2].map(k => recs.map(r => r[1][k])),
    ...(st ? [0, 1, 2].map(k => recs.map(r => r[2][k])) : []), recs.map(r => r[3]), recs.map(r => r[4])];
  return { n: recs.length, t: recs.map((_, i) => i * (burst ? 0.03 : 4.5)), cols: c.map(x => Float64Array.from(x)) };
}
const RECS = [[10, [100, 0, -5], [1, 2, 3], 500, 400], [0, [0, 0, 0], [40, 50, 60], 0, 0], [8, [0, 0, 7], [1, 1, 1], 300, 200], [NaN, NAN, [1, 1, 1], NaN, NaN]];
group("FPI: zeros in every moment are no measurement (fast and burst, ions and electrons)", () => {
  for (const [burst, sp, st] of [[false, "dis", false], [false, "des", true], [true, "dis", false], [true, "des", true]]) {
    const k = cut(FPI(), ["fpiSet", "fpiBurstSet"], { T0, AT: T0, fpiAssumed: () => Array.from({ length: 32 }, (_, i) => 10 * 1.3 ** i), FPI_EB: { dis: [[...Array(32)].map((_, i) => 10 + i), [...Array(32)].map((_, i) => 11 + i)], des: [[...Array(32)].map((_, i) => 10 + i), [...Array(32)].map((_, i) => 11 + i)] } });
    const S = (burst ? k.fpiBurstSet : k.fpiSet)(fpiCols(RECS, burst, st), sp, st), who = `${burst ? "burst" : "fast"} ${sp}`;
    ok([S.n[1], S.tpar[1], S.tperp[1]].every(Number.isNaN) && nan3(S.v, 1), `${who}: N, V, T missing`);
    ok(S.n[0] === 10 && S.v[0] === 100 && S.v[1] === 0 && S.v[8] === 7 && S.v[6] === 0 && S.tpar[2] === 300, `${who}: a moment with a zero component stays`);
    ok(S.spec[32] > 0 && S.specLog[32] === Math.fround(Math.log10(1e6)), `${who}: the record's spectrum stays`);
    if (st) ok(nan3(S.vst, 1) && S.vst[0] === 1, `${who}: no spin tone where there is no velocity`);
    same(Array.from(S.none || []), [0, 1, 0, 0], `${who}: the record is counted, a fill is not`);
    ok(S.lift === true, `${who}: its lines stop at a missing record`);
  }
});
group("no moment, no current; a true current of 0 stays 0", () => {
  const { current } = cut(store(), ["current"], { T0 });
  const t = [0, 4.5, 9, 13.5], j = current(t, [0, 0, 0, ...NAN, 0, 0, 0, 0, 0, 0], t, [10, 10, NaN, 10], [0, 0, 0, 0, 0, 0, ...NAN, 0, 0, 0], 4.5, 4.5);
  ok(j[0] === 0 && nan3(j, 1) && nan3(j, 2) && j[9] === 0, `J ${Array.from(j)}`);
});
group("the four-spacecraft panel drops the records without a moment", async () => {
  const r = { n: 6, t: [0, 1, 2, 3, 4, 5], cols: [[5, 0, 6, 7, 8, 9], [1, 0, 0, 3, 4, 5], [1, 0, 0, 3, 4, 5], [1, 0, 2, 3, 4, 5], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]] };
  const { product } = cut([line(form, "const rows3 ="), fn(form, "product")], ["product"], { ms: (t) => t, ctx: { SRC: { hapi: async () => r } } });
  const p = await product(1, 0, 6, "des");
  same(p.n.map(x => x.t), [0, 2, 3, 4, 5], "densities");
  same(p.v.map(x => x.t), [0, 2, 3, 4, 5], "velocities: (0, 0, 2) is one");
  ok(/spin: spin\.filter\(p => isFinite\(p\.x\)\)/.test(fn(form, "own")), "and the window's own probe hands over no missing spin tone");
});
group("the distribution window has no bulk velocity from such a record", async () => {
  const V = [[100, 0, 0], [0, 0, 0]], { vdfStore } = cut([line(live, "const RE_KM ="), line(live, "const sec ="), line(live, "const DIST ="), "const vdfStores = {};", fn(live, "nearest"), fn(live, "vdfStore")], ["vdfStore"],
    { T0, track: (_, p) => p, hapiBinary: async () => [0, 0.03].map(t => ({ t, v: new Float64Array(16384 + 64) })), hapi: async (id) => (/MOMS/.test(id) ? { n: 2, t: [0, 0.03], cols: [0, 1, 2].map(c => V.map(v => v[c])) } : { n: 0, t: [], cols: [] }) });
  const S = vdfStore(1, "des");
  await S.ensure(0);
  ok(S.V[0] === 100 && S.V[1] === 0 && nan3(S.V, 1), `V ${Array.from(S.V)}`);
});
/** What stroke() draws, as moves and lines: "M x" and "L x". */
function strokes(t, y, { lift = null, w = 200, log = false } = {}) {
  const ops = [], rec = (k) => (x, yy) => ops.push([k, +x.toFixed(2), +yy.toFixed(2)]), none = () => {};
  const ctx = { getTransform: () => ({ a: 1 }), save: none, restore: none, beginPath: none, rect: none, clip: none, stroke: none, moveTo: rec("M"), lineTo: rec("L") };
  const { stroke } = cut([fn(hso, "stroke")], ["stroke"]);
  const f = (i) => y[i];
  if (lift) f.lift = lift;
  stroke(ctx, { x: 0, y: 0, w, h: 100 }, t[0], t[t.length - 1], [[{ t: Float64Array.from(t) }, 0, t.length]], () => f, (v) => (log ? (v > 0 ? Math.log10(v) : NaN) : v), "#000", 1);
  return ops;
}
const joins = (ops, x0, x1) => { let p = null; for (const q of ops) { if (q[0] === "L" && p && p[1] <= x0 + 0.6 && q[1] >= x1 - 0.6) return true; p = q; } return false; };
group("the line stops at a missing record and bridges a despiked one", () => {
  const t = Array.from({ length: 21 }, (_, i) => i), y = t.map(() => 50), miss = y.slice();
  miss[10] = NaN;
  ok(!joins(strokes(t, miss, { lift: (i) => i === 10 }), 90, 110), "not joined over it");
  ok(joins(strokes(t, miss, { lift: () => false }), 90, 110), "a despiked sample is bridged, as before");
  ok(joins(strokes(t, miss), 90, 110), "another instrument's fill is bridged, as before");
  const td = Array.from({ length: 4001 }, (_, i) => i * 0.03), yd = td.map((_, i) => 50 + (i % 7)), md = yd.slice(); for (let i = 1900; i < 2100; i++) md[i] = NaN;
  ok(!joins(strokes(td, md, { lift: (i) => !isFinite(md[i]) }), 95, 105) && joins(strokes(td, md), 95, 105), "the same where there are more records than pixels");
  const alone = y.map((v, i) => (i >= 6 && i <= 14 && i !== 10 ? NaN : v)), dot = strokes(t, alone, { lift: (i) => !isFinite(alone[i]) });
  ok(dot.some((q, k) => q[0] === "L" && dot[k - 1][0] === "M" && Math.abs((q[1] + dot[k - 1][1]) / 2 - 100) < 0.01 && Math.abs(q[1] - dot[k - 1][1] - 1) < 0.01), "a record alone between two missing ones is a dot");
});
group("which value is missing is asked before the corrections", () => {
  const code = [line(hso, "const DESPIKED ="), line(hso, "const spikes ="), line(hso, "const memo ="), line(hso, "const QE ="), fn(hso, "outliers"), fn(hso, "boxcar"), fn(hso, "component"), fn(hso, "accessor")];
  const n = 60, v = Float32Array.from({ length: n }, (_, i) => 10 + (i % 5) * 0.1), cfg = { outliers: true, smooth: false, smoothW: 5 };
  v[20] = NaN; v[40] = 5000;
  const S = { t: Float64Array.from(v, (_, i) => i), n: v, cols: { n: 1 }, lift: true }, { accessor } = cut(code, ["accessor"], { cfg, P: {} });
  const f = accessor({ ds: "des", name: "n", c: 0 }, null, "n")(S);
  ok(Number.isNaN(f(20)) && f.lift && f.lift(20), "missing: the line lifts");
  ok(Number.isNaN(f(40)) && f.lift && !f.lift(40), "despiked: it does not");
  cfg.smooth = true;
  const g = accessor({ ds: "des", name: "n", c: 0 }, null, "n")(S);
  ok(Number.isNaN(g(20)), `smoothing does not fill the missing record (${g(20)})`);
  near(g(30), 10.2, 1e-6, "and smooths the others");
  const e = Object.assign({}, S, { lift: undefined, __memo: undefined });
  ok(!accessor({ ds: "efi", name: "n", c: 0 }, null, "e")(e).lift, "another instrument's set does not lift");
});
group("a missing sample is not one of a run of outliers", () => {
  const { outliers } = cut([fn(hso, "outliers")], ["outliers"]), v = Array.from({ length: 60 }, (_, i) => 10 + (i % 5) * 0.1);
  v[30] = 5000; v[31] = v[32] = v[33] = NaN;
  const f = outliers(v);
  ok(f[30] === 1 && !f[31] && !f[32] && !f[33], "the spike beside three missing samples is still dropped");
});

// ───────────────────────── 3. no current across a hole in the ions ─────────────────────────
const QJ = 1.602176634e-4, vec = (xs) => xs.flatMap(x => [x, 0, 0]);
group("J: the 90 s hole", () => {
  const { current } = cut(store(), ["current"], { T0 }), ti = [-9, -4.5, 0, 90, 94.5, 99], vi = vec([0, 0, 0, 100, 100, 100]);
  const te = Array.from({ length: 21 }, (_, i) => 4.5 * i), j = current(ti, vi, te, te.map(() => 10), vec(te.map(() => 0)), 4.5, 4.5);
  ok(Array.from({ length: 19 }, (_, k) => nan3(j, k + 1)).every(Boolean), "19 of 19 records in it have no J");
  near(j[0], 0, 1e-12, "the record on the last ion record"); near(j[60], 1000 * QJ, 1e-7, "and the one on the next");
  const k = current(ti, vi, te, te.map(() => 10), vec(te.map(() => 0)));
  ok(nan3(k, 10) && k[0] === 0, "the same with the spacing read from the records");
});
group("J: 1.5 ion records, no more", () => {
  const { current } = cut(store(), ["current"], { T0 });
  for (const [gap, has] of [[4.5, true], [4.500055, true], [6.75, true], [6.751, false], [9, false]]) {
    const j = current([-9, -4.5, 0, gap, gap + 4.5], vec([10, 10, 10, 10, 10]), [1, 2], [1, 1], vec([0, 0]), 4.5, 4.5);
    ok(has === !nan3(j, 0), `ion records ${gap} s apart: ${has ? "a current" : "none"}`);
  }
  const b = current([0, 0.15, 0.45, 0.6], vec([0, 150, 450, 600]), [0.09, 0.12, 0.3, 0.33], [1, 1, 1, 1], vec([0, 0, 0, 0]), 0.15, 0.03);
  near(b[0], QJ * 30, 1e-8, "burst: 60 ms between the accumulations' middles");
  ok(!nan3(b, 1) && nan3(b, 2) && nan3(b, 3), "burst: a missing ion record leaves no J between its neighbors");
});
group("J: an electron record on an ion record needs no neighbor, and nothing is extrapolated", () => {
  const { current } = cut(store(), ["current"], { T0 });
  const v = vec([10, NaN, 30]), one = (te, ti = [0, 4.5, 94.5], vi = v) => current(ti, vi, te, te.map(() => 1), vec(te.map(() => 0)), 4.5, 4.5);
  near(one([0, 94.5])[0], QJ * 10, 1e-9, "beside a missing record"); near(one([0, 94.5])[3], QJ * 30, 1e-8, "beside a hole");
  near(one([0.0000009, 94.5])[0], QJ * 10, 1e-9, "to a microsecond"); ok(Number.isNaN(one([0.00001, 94.5])[0]), "and not to ten");
  ok(nan3(one([-0.1, 94.6]), 0) && nan3(one([-0.1, 94.6]), 1), "before the first and after the last");
  near(one([7], [7], vec([20]))[0], QJ * 20, 1e-8, "the only ion record");
  const j = current([0, 4.5, 94.5], vec([10, 20, 30]), [0, 4.5, 9], [1, 1, 1], vec([0, 0, 0]));
  near(j[3], QJ * 20, 1e-8, "a hole does not shift the times where the spacing is read from the records");
});
group("J: where a burst meets fast survey, the survey's ion record is the neighbor", () => {
  const { current, seamIons } = cut(store(), ["current", 'seamIons: typeof seamIons === "undefined" ? null : seamIons'], { T0 });
  // fast survey every 4.5 s; the burst's ions from 7.47 to 16.47 s; its electrons begin 0.12 s before them and end 0.12 s after the last
  const fast = { t: [0, 4.5, 9, 13.5, 18, 22.5], v: vec([10, 20, 777, 777, 50, 60]) }, tb = Array.from({ length: 61 }, (_, i) => +(7.47 + 0.15 * i).toFixed(6)), burst = { t: tb, v: vec(tb.map(() => 100)) };
  const S = seamIons(burst, fast);
  same([S.t.length, S.t.slice(0, 3), S.t.slice(-2), S.len[1], S.len[2], S.v[3]], [65, [0, 4.5, 7.47], [18, 22.5], 4.5, 0.15, 20], "the survey records beside the burst, none in it");
  const te = Array.from({ length: 309 }, (_, i) => +(7.35 + 0.03 * i).toFixed(6)), j = current(S.t, S.v, te, te.map(() => 1), vec(te.map(() => 0)), S.len, 0.03), at = (t) => j[te.findIndex(x => Math.abs(x - t) < 1e-6) * 3] / QJ;
  ok(te.every((_, i) => !nan3(j, i)), "every record of the burst has a current");
  near(at(7.35), 20 + 80 * (7.29 - 4.5) / 2.97, 1e-3, "its first electron record, between the survey's record at 4.5 s and the burst's first");
  near(at(12), 100, 1e-3, "inside, the burst's ions alone"); near(at(16.59), 100 - 50 * (16.53 - 16.47) / 1.53, 1e-3, "after its last ion record");
  const alone = current(burst.t, burst.v, te, te.map(() => 1), vec(te.map(() => 0)), 0.15, 0.03);
  ok(nan3(alone, 0) && te.every((_, i) => nan3(alone, i) || Math.abs(alone[i * 3] - j[i * 3]) < 1e-9 || i > 300), "and no value inside the burst changes");
  const far = seamIons(burst, { t: [0, 18], v: vec([10, 50]) }), k = current(far.t, far.v, te, te.map(() => 1), vec(te.map(() => 0)), far.len, 0.03);
  const m0 = current([1112.267181, 1112.417181, 1112.567181], [1, 1, 1, NaN, NaN, NaN, 3, 3, 3], [1112.327180, 1112.327182, 1112.327185], [1, 1, 1], vec([0, 0, 0]), 0.15, 0.03);
  ok(!nan3(m0, 0) && !nan3(m0, 1) && nan3(m0, 2), "an ion record 1 µs away is on the electron record, on either side; 4 µs away it needs its neighbor");
  ok(nan3(k, 0), "a survey record 7.47 s before the burst is past 1.5 of its lengths: no current");
  // the burst's ions stop for 9 s and its electrons do not: the survey's two records there are read, each electron on the stamps of the nearest ion record
  const bt = [...Array.from({ length: 21 }, (_, i) => 0.15 * i), ...Array.from({ length: 21 }, (_, i) => 12 + 0.15 * i)], line_ = seamIons({ t: bt, v: vec(bt.map(t => 10 * t)) }, { t: [6, 10.5], v: vec([60, 105]) });
  const h = current(line_.t, line_.v, [4.4, 4.6, 6.2], [1, 1, 1], vec([0, 0, 0]), line_.len, 0.03);
  near(h[0] / QJ, 10 * (4.4 - 0.06), 1e-3, "nearer to the last burst record"); near(h[3] / QJ, 10 * (4.6 + 0.015 - 2.25), 1e-3, "nearer to the survey's: the time read steps back"); near(h[6] / QJ, 10 * (6.2 + 0.015 - 2.25), 1e-3, "between the two");
  const lost = seamIons({ t: [0, 0.15, 0.6, 0.75], v: vec([1, 1, 1, 1]) }, { t: [0.3], v: vec([5]) });
  same(lost.t, [0, 0.15, 0.6, 0.75], "a survey record within 0.225 s of a burst record is not used, so a lost burst record stays a hole");
  ok(/seamIons\(out\.dis, sv\.dis\)/.test(live), "the window makes the burst's J with them");
});
group("the window gives each instrument its own record length", () => {
  // two ion records on either side of a hole: the lengths read from the spacings would bridge it
  const { current, seamIons } = cut(store(), ["current", "seamIons"], { T0 }), run = (lenI, lenE, d) => current([0, 30 * d], vec([100, 200]), [0, 3 * d, 27 * d], [1, 1, 1], vec([0, 0, 0]), lenI, lenE);
  ok(nan3(run(4.5, 4.5, 1), 2) && !nan3(run(0, 0, 1), 2), "told the length there is no current in the hole; read from two records there would be");
  const mms = fn(live, "mms"), fastCall = /sv\.des\.j = (current\([^;]*\));/.exec(mms), burstCall = /out\.des\.j = (current\([^;]*\));/.exec(mms), set = (d) => ({ dis: { t: [0, 30 * d], v: vec([100, 200]) }, des: { t: [0, 3 * d, 27 * d], n: [1, 1, 1], v: vec([0, 0, 0]) } });
  const val = (call, ctx) => vm.runInNewContext(`"use strict";(${call})`, Object.assign({ current, seamIons }, ctx));
  ok(nan3(val(fastCall[1], { sv: set(1) }), 2), "fast survey: two ion records 30 s apart");
  const out = set(0.1), sv = { dis: { t: [], v: [] } };
  ok(nan3(val(burstCall[1], { out, sv, ions: seamIons(out.dis, sv.dis) }), 2), "burst: two ion records 3 s apart");
});
group("the four-spacecraft panel has the same rule", () => {
  const t = Array.from({ length: 61 }, (_, i) => i * 0.15), hole = t.filter((_, i) => i !== 30), at = (ts, vi) => {
    const te = Array.from({ length: 300 }, (_, i) => i * 0.03), s = { probe: 1, b: te.map(x => ({ t: x, x: 1, y: 2, z: 3 })), r: [{ t: 0, x: 0, y: 0, z: 0 }, { t: 60, x: 0, y: 0, z: 0 }],
      ne: te.map(x => ({ t: x, v: 10 })), ve: te.map(x => ({ t: x, x: 0, y: 0, z: 0 })), vi: vi.map(x => ({ t: x, x: 100, y: 0, z: 0 })) };
    return R.samplesAt(ts, [s], { jWindow: 0 })[0].j;
  };
  ok(!!at(4.575, t) && !at(4.575, hole), "no current where an ion record is missing");
  ok(!!at(4.8, hole), "one record on, there is");
  const lone = at(4.425, hole);                             // the middle of the record at 4.35 s, the last before the hole
  ok(!!lone && Math.abs(lone[0] - 1.602e-4 * 1000) < 1e-9, "the ion record beside the hole stands by itself at its own time");
});

// ───────────────────────── 4. a reduced record's electrons ─────────────────────────
group("reduced: beside a hole the electrons are the ion record's own", () => {
  const { onIonGrid } = cut([fn(hso, "lower"), fn(hso, "cadence"), line(hso, "const NOT_AVG ="), fn(hso, "boxSet"), fn(hso, "onIonGrid")], ["onIonGrid"]);
  const te = Float64Array.from({ length: 40 }, (_, i) => i * 0.03), n = Float32Array.from(te, t => (t < 0.449 ? 1 : 100));
  const E = { t: te, dt: 0.03, n, cols: { n: 1 }, lift: true, none: new Uint8Array(40) }, I = { t: Float64Array.from([0, 0.15, 0.3, 0.9, 1.05]), dt: 0.15 };
  const r = onIonGrid(E, I);
  same(Array.from(r.n), [1, 1, 1, 100, 100], "the record before the hole");
  ok(r.lift === true && r.cols.none === undefined, "its line stops at a missing record too");
  n[6] = n[7] = NaN; same(Array.from(onIonGrid(E, I).n), [1, 1, 1, 100, 100], "a record without a moment is not in the mean");
  for (let i = 5; i < 10; i++) n[i] = NaN; ok(Number.isNaN(onIonGrid(E, I).n[1]), "and with none at all there is no mean");
});

// ───────────────────────── 5. what is said of it ─────────────────────────
/** README.txt and the files dataFiles() makes of a table. */
function files(T, panel = {}, mission = "mms", craft = {}) {
  const { dataFiles } = cut([line(hso, "const pad2 ="), fn(hso, "g7"), line(hso, "const csvField ="), line(hso, "const isoMs ="), fn(hso, "gapLine"), line(hso, "const J_NOTE ="), fn(hso, "dataFiles")], ["dataFiles"],
    { T0, C: { mission, spintone: true }, CRAFT: { 1: { name: "MMS1" } }, D: { craft: { 1: craft } }, W: { n: 1, drawNow() {}, panel: Object.assign({ momentless: () => ({}), table: () => ({ moved: [], says: [], ...T, rows: T.rows.map(r => (r.lines ? { ...r, lines: r.lines.map(l => ({ from: [], ...l })) } : r)) }) }, panel) }, clock: () => "09:00:00" });
  return dataFiles().files;
}
group("the README says which records hold no moment, and how J is made", () => {
  const J = { title: "J", unit: "µA/m²", fpiJ: true, lines: [{ name: "Jx", t: [1], v: [NaN] }] }, B = { title: "B", unit: "nT", lines: [{ name: "Bx", t: [1], v: [1] }] };
  const r = files({ a: 0, b: 60, tier: "native", rows: [J] }, { momentless: () => ({ des: [116, 800], dis: [2, 800] }) })[0].text;
  ok(r.includes("no moment for 116 of 800 electron and 2 of 800 ion records here"), "the records without a moment");
  ok(r.includes("Vᵢ is interpolated from the 150 ms ion records to the 30 ms electron records. At the ends of a burst, and in longer holes of its ion records, the fast-survey ion records are used. There is no J across any other hole in the ion records."), "how J is made");
  const q = files({ a: 0, b: 60, tier: "native", rows: [B] }, { momentless: () => ({ des: [0, 8], dis: [0, 8] }) })[0].text;
  ok(!/interpolated|no moment/.test(q), "none of it where it does not apply");
});
group("the README says what 0 and nan are", () => {
  const f = files({ a: 0, b: 60, tier: "native", rows: [{ title: "e⁻", unit: "f", axisUnit: "eV", spec: [{ energies: [1, 2], t: [1], rows: [[0, NaN]] }] }] });
  ok(f[0].text.includes("Missing values are nan. A value of 0 is a measurement.") && f[1].text.endsWith(",0,nan\n"), "in words and in the file");
});
group("the count is of the records on show", () => {
  const { momentless } = cut([fn(hso, "momentless")], ["momentless"], { L: { a: 10, b: 20, D: { tier: "native" } }, D0: { none: 1 }, runs: (D, ds) => (ds === "des" ? [[{ t: [5, 12, 14, 25], none: [1, 1, 0, 1] }, 0, 4]] : []) });
  same(momentless(), { des: [1, 2], dis: [0, 0] }, "of the four records two are on show, one of them without a moment");
});
group("the note on FPI's records without a moment stands in the tools while the group is folded", () => {
  const side = fn(hso, "sideHTML"), i = side.indexOf('data-live="gaps"'), dis = side.lastIndexOf("tk.dis(`g:${title}`", i);
  ok(i > 0 && dis > 0 && side.slice(dis, i).includes("body) + "), "after the group, not in its body");
});

(async () => {
  for (const [name, run] of cases) {
    const f0 = fails;
    try { await run(); } catch (e) { fails++; console.log(`  FAIL ${String(e.message || e).split("\n")[0]}`); }
    console.log(`${fails > f0 ? "not ok" : "ok    "} ${name}`);
  }
  console.log(`${passes} checks passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

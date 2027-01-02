#!/usr/bin/env node
/* What the data windows make of a zero, a missing record and an archive's warning (the audits of December 2026). A flux
 * of 0 is a measurement: it is 0 in the CSV and looks as before in the figure. FPI writes zeros in the moments of a
 * record it computed none for: those are missing in N, V, T, the pressure, the spin tone and J, and the line stops there.
 * No current across a hole in the ions, in the figure and in the four-spacecraft panel. Reduced electrons are their own
 * ion record's. PEACE: energies as sent, any number of energy tables, the top channel's edge, and ESA's own warnings.
 * The zip as Terminal's unzip reads it. Synthetic data only, no requests; the functions are cut from the page's own code.
 * Run: node tools/audits_check.js [a site folder]
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), zlib = require("zlib");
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
  const own = pieces.join("\n"), stand = own.includes("const stood =") ? "" : line(live, "const stood =") + fn(live, "orElse");
  return vm.runInContext(`"use strict";${stand}${own}\n({${names.join(",")}})`, c);
}
const T0 = Date.UTC(2015, 11, 8, 9), NAN = [NaN, NaN, NaN];
const nan3 = (a, i) => [0, 1, 2].every(c => Number.isNaN(a[i * 3 + c]));
const store = () => [line(live, "const RE_KM ="), line(live, "const SPEC_RANGE ="), line(live, "const iso ="), line(live, "const sec ="), span(live, "  const stack = (cols, j, k)", "  /** Box-car means over `avg` seconds")];

const zeroes = () => [line(live, "const pos ="), line(live, "const seen = (x)"), line(live, "const orZeros =")];
const reader = () => [line(live, "const NUMERAL ="), line(live, "const num = (x)")];

const draw = () => [line(hso, "const pad2 ="), span(hso, "  const CSV_SUB", "  /** C's %.7g"), fn(hso, "g7"), line(hso, "const isoMs ="), fn(hso, "lower"), line(hso, "const missed ="), fn(hso, "cadence"), fn(hso, "edges"), fn(hso, "runs")];
/** The CSV rows the window would write for one spectrogram: table() on its own over the set. */
function csv(S, spec = "s", craft = {}, range = null) {
  const T = Array.from(S.t), ctx = { T0, LMN: ["L", "M", "N"], cfg: { mission: "c4" }, D0: { n: 1, craft: { 1: craft } }, plainText: (x) => String(x), legendOf: (l) => l.label };
  const Dsp = { sv: { [spec]: S }, segs: {} };
  ctx.L = { a: T[0] - 1, b: T[T.length - 1] + 1, R: null, D: {}, rows: [{ row: { key: "x", label: "x", unit: "(eV)", spec, range: "dis" }, specD: Dsp }] };
  if (range) [ctx.L.a, ctx.L.b] = range;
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
  const got = { Epoch: ep, mms1_hpca_start_azimuth: az, mms1_hpca_heplusplus_flux: flux }, { hpcaSpectra } = cut([...store(), span(live, "  const HPCA_E = [", "];") + "];", line(live, "const HPCA_SP ="), fn(live, "hpcaSpin"), fn(live, "halfSpins"), fn(live, "hpcaSpectra")],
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
  const code = `function read(het, eE, pE) { const sv = {}, zeros = {}, hetLines = [];\n${span(live, "      const k = eE.length + pE.length", "      const PCOL =")}\n return { sv, zeros }; }`;
  const { read: both } = cut([...store(), ...zeroes(), code], ["read"], { T0 }), read = (...x) => both(...x).sv.het;
  same(Array.from(read({ n: 2, t: [0, 60], cols: [[1.5, 0], [NaN, 3], [-1, 0]] }, [1, 2], [3]).f, x => (Number.isNaN(x) ? "nan" : x)), [1.5, "nan", "nan", 0, 3, 0], "zeros kept, fill and a flux below 0 missing");
  ok(read({ n: 1, t: [0], cols: [[0], [0]] }, [1], [2]) === undefined, "a window of zeros alone has no row, as before");
  const Z = both({ n: 2, t: [0, 60], moved: ["STA_L1_HET", 30], cols: [[0, 0], [NaN, 0]] }, [1], [2]).zeros.stHet;
  same([Array.from(Z.sets.het.f, x => (Number.isNaN(x) ? "nan" : x)), Z.sets.het.moved], [[0, "nan", 0, 0], ["STA_L1_HET", 30]], "…and its zeros are kept for the CSV");
  same(Object.keys(both({ n: 1, t: [0], cols: [[NaN], [-1]] }, [1], [2]).zeros), [], "fill alone is nothing");
  ok(/log \? f\(i\) > 0 : isFinite\(f\(i\)\)/.test(hso), "and a trimmed range of zeros alone neither");
});
group("MESSENGER FIPS: a spectrogram without a count has no row, and is kept for the CSV", () => {
  const code = `function read(spec) { const sv = {}, zeros = {};\n${span(live, "    if (spec.n) {\n      const nc = FIPS_EQ.length", "    {\n      const t = [], km = [];")}\n return { sv, zeros }; }`;
  const { read } = cut([...store(), ...zeroes(), code], ["read"], { T0, FIPS_EQ: [300, 200, 100] }), of = (...cols) => read({ n: 2, t: [0, 10], cols });
  const Z = of([0, 0], [0, NaN], [0, 0]); same([Object.keys(Z.sv), csv(Z.zeros.hgFips.sets.fips).groups.map(g => [g.energies, g.rows])], [[], [[[100, 200, 300], [["0", "0", "0"], ["0", "nan", "0"]]]]], "zeros alone, and one missing");
  same([of([0, 0], [0, 3], [0, 0]), of([NaN, NaN], [NaN, NaN], [NaN, NaN])].map(r => [Object.keys(r.sv), Object.keys(r.zeros)]), [[["fips"], []], [[], []]], "one count: drawn, as before; fill alone: nothing");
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
  const code = [...store(), ...zeroes(), fn(live, "swpcBands"), fn(live, "goesWindow")];
  const { goesWindow } = cut(code, ["goesWindow"], { T0, window_: [T0, T0 + 1e6], track: (_, p) => p, tasks: new Map(), latis, swpcGoes: async () => [] });
  const { sv, zeros, relabel, empty } = await goesWindow("g16"), rest = (Z) => Object.values(Z).map(z => [z.row.label, z.row.lines.map(l => l.label), Object.values(z.sets).map(q => words(q.f))]);
  same([words(sv.gpro.f), words(sv.gele.f), empty], [[0, 5, "nan", 6, 3, 7], [0, 2, 0], false], "the integral fluxes (a channel of zeros alone has no line, as before)");
  same([relabel.gP.lines.map(l => l.label), relabel.gE.lines.map(l => l.label)], [[">1 MeV", ">5 MeV"], [">0.8 MeV"]], "…the lines that are drawn");
  same(rest(zeros), [["Protons >E, primary feed (0 throughout)", [">10 MeV", ">30 MeV", ">50 MeV", ">60 MeV", ">100 MeV", ">500 MeV"], [Array(18).fill(0)]], ["Electrons >E, primary feed (0 throughout)", [">2 MeV", ">4 MeV"], [Array(6).fill(0)]]], "…and the channels of zeros alone are kept for the CSV");
  // LASP's fill, -100000, is what a channel without data has (electrons >0.8 and >4 MeV): it is no zero
  const csvOf = (rows) => `time,a\n${rows.map((q, i) => [new Date(T0 + 3e5 * i).toISOString(), ...q].join()).join("\n")}\n`, F = -100000, text = csvOf([[1, 1, 1, 1, 1, 1, F, 0, F, 1, 0], [1, 1, 1, 1, 1, 1, F, F, F, 1, 0]]);
  const { latis: asSent } = cut([...reader(), line(live, "const sec ="), line(live, "const LATIS ="), fn(live, "latis")], ["latis"], { T0, CSV: null, iso: (t) => new Date(t).toISOString(), withShort: (x) => x, records: async () => ({ u8: text }), textOf: (x) => x });
  const sent = cut(code, ["goesWindow"], { T0, window_: [T0, T0 + 1e6], track: (_, p) => p, tasks: new Map(), latis: async (id) => (/part/.test(id) ? asSent(id, T0, T0 + 1e6) : []), swpcGoes: async () => [] }), G = await sent.goesWindow("g16");
  same([rest(G.zeros), G.sv.gele, G.relabel.gE.lines], [[["Protons >E, primary feed (0 throughout)", [">500 MeV"], [[0, 0]]], ["Electrons >E, primary feed (0 throughout)", [">2 MeV"], [[0, "nan"]]]], undefined, []], "a channel of fill alone is absent, and a missing record of one with zeros is nan");
  const feed = [["2026-12-20T00:00:00Z", 0, "80 keV"], ["2026-12-20T00:05:00Z", null, "80 keV"], ["2026-12-20T00:10:00Z", 4, "80 keV"], ["2026-12-20T00:00:00Z", 0, "0.1-0.8nm"]].map(([time_tag, flux, energy]) => ({ time_tag, flux, energy, satellite: 19 }));
  const a = Date.parse("2026-12-20T00:00:00Z"), { swpcGoes } = cut([...reader(), line(live, "const sec ="), line(live, "const SWPC_J ="), line(live, "const swpcLast ="), fn(live, "swpcFile"), fn(live, "swpcGoes")], ["swpcGoes"], { T0: a, bytes: 0, cuts: new Map(), emit() {}, slot: (f) => f(), get: async () => ({ ok: true }), bodyOf: async () => "", textOf: () => JSON.stringify(feed) });
  same((await swpcGoes("primary", "differential-electrons", a, a + 36e5)).map(r => [r.t, r.e, r.f]), [[0, "80 keV", 0], [600, "80 keV", 4]], "SWPC's differential fluxes: 0 stays, null is missing, and X-rays of 0 are none");
  const epic = `function read(epi) { const sv = {}, zeros = {}, columnSpec = () => null, GE_EPIC_KEV = null;\n${span(live, "    if (epi.n) {", "    // the rows' names under Plot selection say")}\n return { sv, zeros }; }`;
  const { read: both } = cut([...store(), ...zeroes(), epic], ["read"], { T0 }), read = (x) => both(x).sv.epiE, cols = (v) => Object.assign([], { 12: v });
  const E = read({ n: 4, t: [0, 96, 192, 288], cols: cols([0, 8, NaN, -1]) });
  same([Array.from(E.t), words(E.v)], [[0, 96], [0, 8]], "EPIC's electrons");
  ok(read({ n: 2, t: [0, 96], cols: cols([0, 0]) }) === undefined, "and none where there is nothing but zeros, as before");
  same([words(both({ n: 2, t: [0, 96], cols: cols([0, 0]) }).zeros.geEpiE.sets.epiE.v), Object.keys(both({ n: 2, t: [0, 96], cols: cols([NaN, -1]) }).zeros)], [[0, 0], []], "…they are kept for the CSV, and fill is not");
});

// ───────────────────────── a value that is no number ─────────────────────────
group("a text that is not a number from end to end is missing, not the number it begins with", async () => {
  const cells = ["0bad", "1junk", "", " ", "nan", "****", "1.5D+03", "0x10", "-1e31", "0", " 2.5 ", "-1.5e+00", "+3", ".5", "7."], want = [...Array(9).fill("nan"), 0, 2.5, -1.5, 3, 0.5, 7], row = `2015-12-08T09:00:00Z,${cells.join()}\r\n`;
  const { parseCSV } = cut([...reader(), line(live, "const sec ="), fn(live, "hapiTime"), line(live, "const NOTHING ="), fn(live, "parseCSV")], ["parseCSV"], { T0 });
  same(parseCSV("X", row, T0, T0 + 1).cols.map(c => words(c)[0]), want, "HAPI");
  const { latis } = cut([...reader(), line(live, "const sec ="), line(live, "const iso ="), line(live, "const LATIS ="), fn(live, "latis")], ["latis"], { T0, CSV: 0, records: async () => ({ u8: `time\n${row}` }), textOf: (x) => x, withShort: (x) => x });
  same(words((await latis("X", T0, T0 + 1))[0].slice(1)), want, "LaTiS");
});
group("SWPC's JSON: null, a blank, false and a list are missing, not 0", async () => {
  const web = (list) => ({ T0, bytes: 0, cuts: new Map(), emit() {}, slot: (f) => f(), get: async () => ({ ok: true }), bodyOf: async () => "", textOf: () => JSON.stringify(list) });
  const swpc = () => [...reader(), line(live, "const sec ="), line(live, "const SWPC_J ="), line(live, "const swpcLast ="), fn(live, "swpcFile")], at = (i) => new Date(T0 + i * 60e3).toISOString().slice(0, 19);
  const flux = [" ", false, [], true, [3], "0bad", "", null, 0, "0", 2, "2.5"], { swpcGoes } = cut([...swpc(), fn(live, "swpcGoes")], ["swpcGoes"], web(flux.map((f, i) => ({ time_tag: `${at(i)}Z`, flux: f, energy: "80 keV", satellite: 19 }))));
  same((await swpcGoes("primary", "differential-electrons", T0, T0 + 36e5)).map(r => [r.t / 60, r.f]), [[8, 0], [9, 0], [10, 2], [11, 2.5]], "GOES's fluxes");
  // the propagated solar wind: time, speed, density, temperature, B (3), |B|, V (3), the time at Earth. Its moment is within the week
  const wind = [["time_tag"], [at(0), "400", "0", "1e5", "1", "0", "-3", "3", "-400", "0", "5", ""], [at(1), "400", null, "1e5", null, "2", "-3", "3", null, "", "5", ""]], none = { t: [], cols: [], n: 0 };
  const { solar1Window } = cut([...swpc(), ...store().filter(p => !p.includes("const sec =")), fn(live, "l1Sets"), line(live, "const vRows ="), fn(live, "solar1Window")], ["solar1Window"],
    { ...web(wind), window_: [T0, T0 + 36e5], Date: class extends Date { static now() { return T0 + 3 * 864e5; } }, KELVIN_EV: 1 / 11604.5, track: (_, p) => p, ncei: async () => none, shortNote: () => "" });
  const { sv } = await solar1Window();
  same([words(sv.dis.n), words(sv.dis.v), words(sv.fgm.b).slice(0, 3), sv.fgm.t.length], [[0, "nan"], [-400, 0, 5, "nan", "nan", 5], [1, 0, -3], 1], "the propagated solar wind");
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
    same(S.lasts, burst ? (sp === "des" ? 0.03 : 0.15) : 4.5, `${who}: how long a record is, for the columns of its spectrogram`);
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
/** What stroke() draws, as moves and lines: "M x" and "L x", and "D x" for a dot. lasts: how long a record is, s (FPI's sets say it, and lift). cut(i): whether record i is a removed outlier. */
function strokes(t, y, { lift = false, cut: gone = null, w = 200, log = false, lasts } = {}) {
  const ops = [], rec = (k) => (x, yy) => ops.push([k, +x.toFixed(2), +yy.toFixed(2)]), none = () => {};
  const ctx = { getTransform: () => ({ a: 1 }), save: none, restore: none, beginPath: none, rect: none, clip: none, stroke: none, fill: none, arc: rec("D"), moveTo: rec("M"), lineTo: rec("L") };
  const { stroke } = cut([line(hso, "const missed ="), span(hso, "  function breaks() {", "  /** An OMNI line"), fn(hso, "stroke")], ["stroke"]);
  const f = (i) => y[i];
  if (lift) f.lift = lift;
  if (gone) f.cut = gone;
  stroke(ctx, { x: 0, y: 0, w, h: 100 }, t[0], t[t.length - 1], [[{ t: Float64Array.from(t), lasts }, 0, t.length]], () => f, (v) => (log ? (v > 0 ? Math.log10(v) : NaN) : v), "#000", 1);
  return ops;
}
const joins = (ops, x0, x1) => { let p = null; for (const q of ops) { if (q[0] === "L" && p && p[1] <= x0 + 0.6 && q[1] >= x1 - 0.6) return true; p = q; } return false; };
group("the line stops at a missing record and at a removed outlier", () => {
  const t = Array.from({ length: 21 }, (_, i) => i), y = t.map(() => 50), miss = y.slice();
  miss[10] = NaN;
  ok(!joins(strokes(t, miss, { lasts: 1, lift: true }), 90, 110), "not joined over it, whether the file has no moment there or it was removed");
  ok(!joins(strokes(t, miss, { cut: (i) => i === 10 }), 90, 110), "another instrument's line: not joined over a removed outlier (the owner, 2027-01-01)");
  ok(joins(strokes(t, miss), 90, 110) && joins(strokes(t, miss, { cut: () => false }), 90, 110), "another instrument's fill is bridged, as before");
  const td = Array.from({ length: 4001 }, (_, i) => i * 0.03), yd = td.map((_, i) => 50 + (i % 7)), md = yd.slice(); for (let i = 1900; i < 2100; i++) md[i] = NaN;
  ok(!joins(strokes(td, md, { lasts: 0.03, lift: true }), 95, 105) && !joins(strokes(td, md, { cut: (i) => i === 2000 }), 95, 105) && joins(strokes(td, md), 95, 105), "the same where there are more records than pixels");
  const alone = y.map((v, i) => (i >= 6 && i <= 14 && i !== 10 ? NaN : v)), dot = (o) => strokes(t, alone, o).filter(q => q[0] === "D").map(q => q[1]);
  same([dot({ lasts: 1, lift: true }), dot({ cut: (i) => !isFinite(alone[i]) }), dot({})], [[100], [100], []], "a record alone between two missing or two removed ones is a dot, between two fills it is not");   // (tools/fpi_gaps_check.js has the rest)
});
group("where a line of which set has a gap", () => {
  const code = [line(hso, "const DESPIKED ="), line(hso, "const spikes ="), line(hso, "const memo ="), line(hso, "const QE ="), fn(hso, "outliers"), fn(hso, "boxcar"), fn(hso, "component"), fn(hso, "accessor")];
  const n = 60, v = Float32Array.from({ length: n }, (_, i) => 10 + (i % 5) * 0.1), cfg = { outliers: true, smooth: false, smoothW: 5 };
  v[20] = NaN; v[40] = 5000;
  const S = { t: Float64Array.from(v, (_, i) => i), n: v, cols: { n: 1 }, lift: true }, { accessor } = cut(code, ["accessor"], { cfg, P: {} });
  const f = accessor({ ds: "des", name: "n", c: 0 }, null, "n")(S);
  ok(f.lift === true && Number.isNaN(f(20)) && Number.isNaN(f(40)) && isFinite(f(21)), "FPI's: where a record is missing, and where one is removed");
  cfg.smooth = true;
  const g = accessor({ ds: "des", name: "n", c: 0 }, null, "n")(S);
  ok(Number.isNaN(g(20)) && Number.isNaN(g(40)), `smoothing fills neither the missing record nor the removed one (${g(20)}, ${g(40)})`);
  near(g(30), 10.2, 1e-6, "and smooths the others");
  const e = Object.assign({}, S, { lift: undefined, __memo: undefined });
  const h = accessor({ ds: "efi", name: "n", c: 0 }, null, "e")(e);
  ok(!h.lift && h.cut && h.cut(40) && !h.cut(20) && !h.cut(21) && Number.isNaN(h(40)), "another instrument's: where one is removed, smoothed or not, and not at its fill");
  cfg.outliers = false; ok(!accessor({ ds: "efi", name: "n", c: 0 }, null, "e")(e).cut, "and nowhere with the correction off");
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
  const { onIonGrid } = cut([fn(hso, "lower"), line(hso, "const missed ="), fn(hso, "cadence"), line(hso, "const NOT_AVG ="), fn(hso, "boxSet"), fn(hso, "onIonGrid")], ["onIonGrid"]);
  const te = Float64Array.from({ length: 40 }, (_, i) => i * 0.03), n = Float32Array.from(te, t => (t < 0.449 ? 1 : 100));
  const E = { t: te, dt: 0.03, n, cols: { n: 1 }, lift: true, none: new Uint8Array(40) }, I = { t: Float64Array.from([0, 0.15, 0.3, 0.9, 1.05]), dt: 0.15 };
  const r = onIonGrid(E, I);
  same(Array.from(r.n), [1, 1, 1, 100, 100], "the record before the hole");
  ok(r.lift === true && r.cols.none === undefined, "its line stops at a missing record too");
  n[6] = n[7] = NaN; same(Array.from(onIonGrid(E, I).n), [1, 1, 1, 100, 100], "a record without a moment is not in the mean");
  for (let i = 5; i < 10; i++) n[i] = NaN; ok(Number.isNaN(onIonGrid(E, I).n[1]), "and with none at all there is no mean");
});

// ───────────────────────── 5. PEACE, and ESA's warnings ─────────────────────────
const CSA = (gz, more = {}) => cut([...store(), fn(live, "hapiTime"), span(live, "  async function gunzip(", "  /** One HAPI request"), span(live, "  const CSA =", "  // ───────────────────────── frames and the Sun")],
  ["csaFiles", "peaceSpectra", "peaceMomentsCSA", 'peaceWarnings: typeof peaceWarnings === "undefined" ? null : peaceWarnings'], { T0, bytes: 0, emit() {}, kept: (_, get) => get(), slot: (f) => f(), get: async () => ({ ok: true }), bodyOf: async () => gz, ...more });
/** A delivery: files as a gzipped tar. */
function delivery(files) {
  const parts = [];
  for (const [name, text] of files) {
    const h = Buffer.alloc(512), body = Buffer.from(text, "utf8");
    h.write(name, 0); h.write(body.length.toString(8).padStart(11, "0") + "\0", 124); h.write("0", 156); h.write("ustar\0", 257);
    parts.push(h, body, Buffer.alloc((512 - body.length % 512) % 512));
  }
  return new Uint8Array(zlib.gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)])));
}
const at = (s) => new Date(T0 + s * 1000).toISOString();
const pitch = (recs) => `START_VARIABLE = Sweep_PitchAngle__X\n SIZES = 2\n DATA = 30.0, 90.0\nEND_VARIABLE = Sweep_PitchAngle__X\nSTART_VARIABLE = time_tags__X\nEND_VARIABLE = time_tags__X\n`
  + `START_VARIABLE = Sweep_Energy__X\n SIZES = 3\nEND_VARIABLE = Sweep_Energy__X\nSTART_VARIABLE = Data__X\n SIZES = 2, 3\nEND_VARIABLE = Data__X\nDATA_UNTIL = END_DATA\n`
  + recs.map(([s, E, D]) => `${at(s)}, ${E.join(", ")}, ${D.join(", ")} $\n`).join("") + "END_DATA\n";
const CAV = "C3_CQ_PEA_CAVEATS__20151208_090000_20151208_091000_V1.cef";
const cav = (body) => `START_VARIABLE = Time_range__C3_CQ_PEA_CAVEATS\n VALUE_TYPE = ISO_TIME_RANGE\nEND_VARIABLE = Time_range__C3_CQ_PEA_CAVEATS\nEND_OF_RECORD_MARKER = "$"\nDATA_UNTIL = END_DATA\n${body}END_DATA\n`;
const WORDS = "Caution: Science Data: calibrations <b>not</b> applied; pitch angles incorrect (see User Guide)";
group("PEACE: energies as sent, zeros as 0, an edge of its own for a short sweep", async () => {
  const S = await CSA(delivery([["a/C3_CP_PEA_PITCH_SPIN_DEFlux__1.cef", pitch([[0, [34.127, 11.043, 5.519], [0, 2, -1, 0, 4, -1]], [4, [34.127, 11.043, 5.519], [6, 2, 1, 6, 4, 1]], [8, [30, 10, 0], [6, 2, -1, 6, 2, -1]]])]])).peaceSpectra("C3", T0, T0 + 6e5, () => {});
  const c = csv(S, "esp", { about: { esp: "ABOUT" } });
  same(c.groups.map(g => g.energies.map(e => +e.toPrecision(7))), [[5.519, 11.043, 34.127], [10, 30]], "the energies' digits");
  same([c.groups[0].rows[0][0], c.groups[0].rows[0][2], c.groups[1].rows[0]], ["nan", "0", ["2", "6"]], "fill nan, a measured 0 as 0");
  near(+c.groups[0].rows[0][1], (2 * 0.5 + 4) / 1.5, 1e-5, "the mean over pitch angle, weighted by solid angle");
  ok(c.row.about === "ABOUT", "the README's line about the product goes with the row");
  const { edges, cadence } = cut(draw(), ["edges", "cadence"], { T0 });
  cadence(S); edges([S]);
  near(10 ** S.edges[1][2], 30 * Math.sqrt(3), 1e-3, "the short sweep's top edge, eV");
  ok(S.edges[1].every((e, i) => !i || e >= S.edges[1][i - 1]), "and the edges only rise");
});
group("PEACE: a mean that lacks some of the pitch-angle bins keeps its value, and is counted for the README (issue 29)", async () => {
  // [30° × three energies, 90° × three]: at 0 s two values lack a bin and one lacks both; at 4 s none lacks any, and one is a measured 0; at 8 s one lacks a bin
  const E = [30, 10, 5], S = await CSA(delivery([["C3_CP_PEA_PITCH_SPIN_DEFlux__1.cef", pitch([[0, E, [10, -1, -1, -1, 20, -1]], [4, E, [10, 0, 6, 20, 0, 6]], [8, E, [-1, 3, 4, 8, 3, 4]]])]])).peaceSpectra("C3", T0, T0 + 6e5, () => {});
  const c = csv(S, "esp"), of = (a, b) => csv(S, "esp", {}, [a, b]).row.bins;
  same(c.groups[0].rows.map(r => r.map(x => (x === "nan" ? null : +(+x).toFixed(3)))), [[null, 20, 10], [6, 0, 16.667], [4, 3, 8]], "the means are those of the bins with data");
  same([c.row.bins, of(-1, 1), of(3, 5), of(3, 9)], [[8, 3], [2, 2], [3, 0], [6, 1]], "[values, those of them that lack a bin], over the range that is saved; one with no bin at all is no value");
  const said = (bins) => { const t = files({ a: 0, b: 60, tier: "native", rows: [{ title: "PEACE e⁻", unit: "f", axisUnit: "eV", about: "ABOUT.", bins, spec: [{ energies: [1], t: [1], rows: [[1]] }, { energies: [2], t: [2], rows: [[1]] }] }] }, {}, "c4")[0].text; return t.match(/ ABOUT\.| In [^.]* pitch-angle bins have no data\./g); };
  same([said([6060, 1204]), said([6060, 0]), said(null)], [[" ABOUT.", " In 1,204 of 6,060 values some pitch-angle bins have no data."], [" ABOUT.", " In 0 of 6,060 values some pitch-angle bins have no data."], [" ABOUT."]], "said once, and not of a spectrogram without pitch angles");
  ok(fs.readFileSync(path.join(__dirname, "../app.html"), "utf8").includes("A value of PEACE's spectrogram is the mean over the pitch-angle bins that have data, also where some have none."), "About the data says what a value is");
});
group("PEACE: any number of energy tables, each record with its own", async () => {
  const recs = Array.from({ length: 300 }, (_, i) => [i * 4, [900 + i, 90, 9], [1, 1, 1, 1, 1, 1]]);
  const S = await CSA(delivery([["C3_CP_PEA_PITCH_SPIN_DEFlux__1.cef", pitch(recs)]])).peaceSpectra("C3", T0, T0 + 36e5, () => {});
  ok(S.t.length === 300, `${S.t.length} of 300 records`);
  ok(Array.from(S.eidx).every((e, i) => S.etab[e * S.cols.etab + 2] === 900 + i), "past 256 the table is still the record's");
});
group("ESA's answer that is no delivery", async () => {
  const said = (status, body) => CSA(Uint8Array.from(Buffer.from(body)), { get: async () => ({ ok: status === 200, status }) }).csaFiles("C3_CP_PEA_PITCH_SPIN_DEFlux", T0, T0 + 6e5).then(f => f.length, () => "failed");
  same(await said(404, ""), 0, "404 is the archive's word that it has none");
  same(await said(200, "No data available for this request"), 0, "and so is that word with the status of an answer");
  same(await said(200, "<!DOCTYPE html><html><body>Service interruption</body></html>"), "failed", "a web page in place of the delivery: it did not come");
  same(await said(200, ""), "failed", "nor in an empty answer");
});
group("ESA's warnings: read from the delivery, in ESA's words", async () => {
  const gz = delivery([["x/C3_CP_PEA_PITCH_SPIN_DEFlux__1.cef", pitch([[0, [30, 10, 5], [1, 1, 1, 1, 1, 1]]])], [`x/${CAV}`, cav(`! a comment\n${at(-3600)}/${at(1800)}, "${WORDS}"$\n9999-12-31T23:59:59.999Z/9999-12-31T23:59:59.999Z, "NA"$\n${at(7200)}/${at(7260)}, "Second;\n on $ two lines"$\n!RECORDS= 3\n`)]]);
  const k = CSA(gz), files = await k.csaFiles("C3_CP_PEA_PITCH_SPIN_DEFlux", T0, T0 + 6e5);
  ok(files.length === 1 && files.caveats.length === 1 && files.caveats[0].file === CAV, "the warning file is not read as data");
  let W = null;
  const S = await k.peaceSpectra("C3", T0, T0 + 6e5, (w) => { W = w; });
  ok(S && S.t.length === 1, "the data stay");
  same(W, [{ from: -3600, to: 1800, text: WORDS, file: CAV }, { from: 7200, to: 7260, text: "Second; on $ two lines", file: CAV }], "two warnings, no fill");
  let M = null; await k.peaceMomentsCSA("C3", T0, T0 + 6e5, (w) => { M = w; });
  ok(M && M.length === 2, "also with PEACE's moments");
  same(await CSA(delivery([["C3_CP_PEA_PITCH_SPIN_DEFlux__1.cef", pitch([])]])).csaFiles("x", T0, T0).then(f => k.peaceWarnings(f.caveats)), [], "no warning file: nothing");
});
group("ESA's warnings: one that cannot be read says so", () => {
  const { peaceWarnings } = CSA(null), un = { file: CAV, unread: true };
  same(peaceWarnings([{ file: CAV, text: "not a CEF file" }]), [un], "no header");
  same(peaceWarnings([{ file: CAV, text: cav(`yesterday/today, "${WORDS}"$\n`) }]), [un], "no times");
  same(peaceWarnings([{ file: CAV, text: cav(`${at(0)}/${at(60)}, ${WORDS}$\n${at(0)}/${at(60)}, "Good"$\n`) }]), [{ from: 0, to: 60, text: "Good", file: CAV }, { ...un, part: true }], "one of two records: a part of the file");
  same(peaceWarnings([{ file: CAV, text: cav(`${at(0)}/${at(60)}, "Good"$\n${at(0)}/${at(60)}, "Cut o`).replace(/END_DATA\n$/, "") }]), [{ from: 0, to: 60, text: "Good", file: CAV }, { ...un, part: true }], "a file that is cut off");
  same(peaceWarnings([{ file: CAV, text: cav(`${at(0)}/${at(60)}, "NA"$\n`) }]), [], "a real time with the text NA warns of nothing");
  same(peaceWarnings([{ file: CAV, text: cav(`${at(60)}/${at(0)}, "Ends before it begins"$\n`) }, { file: CAV, text: cav(`${at(0)}, "One time"$\n`) }]), [un, un], "times that are no range");
  same(peaceWarnings([{ file: CAV, text: cav("") }]), [], "a file with no record warns of nothing");
});
group("ESA's warnings: the forms a file can have, read as Helios reads them", () => {
  const { peaceWarnings } = CSA(null), read = (text) => peaceWarnings([{ file: CAV, text }]).map(w => (w.unread ? "unread" : `${w.from} ${w.to} ${w.text}`)), R = `${at(0)}/${at(60)}`;
  same(read(cav(`${R}, "By lines"\n${R}, "And another"\n`).replace('END_OF_RECORD_MARKER = "$"\n', "")), ["0 60 By lines", "0 60 And another"], "without a marker a record is a line");
  same(read(cav(`${R}, "He said ""no"" twice"$\n`)), ["0 60 He said no twice"], "doubled quotes");
  same(read(cav(`${R}, "Turned\u202e over\u200b here\u2066"$\n`)), ["0 60 Turned over here"], "no character that turns the direction of the text, or hides in it");
  same(read(cav(`${at(0).slice(0, 19)}/${at(60).slice(0, 19)}, "No zone"$\n`)), ["0 60 No zone"], "a time without Z is UTC");
  same(read(cav(`${at(59).slice(0, 19)}.9996Z/${at(120).slice(0, 19)}.9996Z, "Micro"$\n`)), ["59.999 120.999 Micro"], "more than three decimals are cut, not rounded into the next minute");
  same(read(cav(`${R}, "A comma, a $ and a ! in it"$ ! a note, with $\n${R}, "Next"$\n`)), ["0 60 A comma, a $ and a ! in it", "0 60 Next"], "marks inside the quotes are text");
  same(read(cav(`${R}, "Old"$\n`).replace(/\n/g, "\r\n")), ["0 60 Old"], "lines that end in CR LF");
});
group("ESA's warnings: those that meet the range on show, where PEACE is drawn", () => {
  const all = [{ from: 7200, to: 7260, text: "B" }, { from: 0, to: 60, text: "A" }, { file: CAV, unread: true }], esp = { row: { spec: "esp" } }, fgm = { row: { lines: [{ ds: "fgm" }] } }, vel = { row: { lines: [{ ds: "des" }] } };
  const run = (a, b, rows, w = all) => cut([fn(hso, "warnings")], ["warnings"], { D0: { n: "c3", craft: { c3: { warnings: w } } }, L: { a, b, rows } }).warnings().map(x => x.text || "?").join("");
  ok(run(-10, 8000, [esp]) === "AB?" && run(60, 100, [esp]) === "A?" && run(61, 100, [esp]) === "?", "by time");
  ok(run(0, 8000, [fgm]) === "" && run(0, 8000, [fgm, vel]) === "AB?", "by what is drawn");
  ok(run(0, 8000, [esp], null) === "" && run(0, 8000, [esp], []) === "", "none: nothing");
});
group("ESA's warnings: the words", () => {
  const { warnText, shorten } = cut([line(hso, "const isoMs ="), line(hso, "const unreadWords ="), fn(hso, "warnText"), fn(hso, "shorten")], ["warnText", "shorten"], { T0 });
  const one = warnText([{ from: -3600, to: 1800, text: WORDS }], "2015-12-08");
  same(one, `PEACE: ESA's warning for these data, 08:00–09:30 UTC: ${WORDS}.`, "one, ESA's text as it is");
  same(warnText([{ from: -36000, to: 0, text: "A." }, { from: 5, to: 9, text: "B" }], "2015-12-08"), "PEACE: ESA's warning for these data, 2015-12-07 23:00–09:00 UTC: A. ESA's warning for these data, 09:00:05–09:00:09 UTC: B.", "another day, and within a minute");
  same(warnText([{ file: CAV, unread: true }], ""), "PEACE: ESA sent a warning file that could not be read.", "one that cannot be read");
  same(warnText([{ from: 0, to: 60, text: "A." }, { file: CAV, unread: true, part: true }], "2015-12-08"), "PEACE: ESA's warning for these data, 09:00–09:01 UTC: A. Part of ESA's warning file could not be read.", "one that was read in part");
  same([warnText([], ""), shorten("aa bb cc dd", 9), shorten("aa bb", 8), shorten("aa bb cc dd", 7)], ["", "aa bb …", "aa bb", "aa …"], "none, and a long one shortened between words, as in Helios");
  const long = `${"y".repeat(100)} ${"x".repeat(900)}`;
  ok(shorten(long, 240) === `${long.slice(0, 238)} …` && shorten("z".repeat(300), 240).length === 240, "a word of many hundred characters is cut inside");
  ok(/class="fw-bt" style="[^"]*overflow-wrap:anywhere/.test(hso), "and wraps in the note");
  const bar = span(hso, "    W.note = () => {", "\n    };");
  ok(/textContent = /.test(bar) && !/innerHTML = [^;]*text/.test(bar), "written as text, never as HTML");
});

// ───────────────────────── 6. the files ─────────────────────────
/** README.txt and the files dataFiles() makes of a table. */
function files(T, panel = {}, mission = "mms", craft = {}, gone = "") {
  const { dataFiles } = cut([line(hso, "const pad2 ="), fn(hso, "g7"), line(hso, "const csvField ="), line(hso, "const isoMs ="), fn(hso, "gapLine"), line(hso, "const unreadWords ="), span(hso, "  const J_NOTES =", "  /** At most `most`"), fn(hso, "dataFiles")], ["dataFiles"],
    { T0, C: { mission, spintone: true }, CRAFT: { 1: { name: "MMS1" } }, D: { craft: { 1: craft } }, notCome: () => gone, W: { n: 1, drawNow() {}, awaited: () => [], panel: Object.assign({ momentless: () => ({}), warnings: () => [], table: () => ({ moved: [], says: [], ...T, rows: T.rows.map(r => (r.lines ? { ...r, lines: r.lines.map(l => ({ src: [], ...l })) } : r)) }) }, panel) }, clock: () => "09:00:00" });
  return dataFiles().files;
}
group("what is said of a source and of its rules goes into the README, where the range has records of it (issues 24 and 25)", () => {
  const { set } = cut(store(), ["set"], { T0 }), S = Object.assign(set({ t: [Float64Array.from([0, 48, 96]), 1], n: [Float32Array.from([0.3, 5, 5]), 1] }), { source: ["B", "A", "A"], says: { A: "Of A." }, limits: "THE LIMITS." });
  const said = (a, b) => cut([...draw(), fn(hso, "table")], ["table"], { T0, LMN: ["L", "M", "N"], cfg: { mission: "geotail" }, D0: { n: 1, craft: {} }, plainText: String, legendOf: (l) => l.label,
    L: { a, b, R: null, D: {}, rows: [{ row: { key: "n", label: "n", unit: "cm⁻³", lines: [{ ds: "dis", label: "Nᵢ" }] }, accs: [(s) => (i) => s.n[i]], rrs: [[[S, 0, 3]]] }] } }).table().says;
  same([said(-1, 100), said(-1, 10), said(200, 300)], [["THE LIMITS.", "Of A."], ["THE LIMITS."], []], "once, and not of a range without its records");
  same(files({ a: 0, b: 60, tier: "native", says: ["THE LIMITS.", "Of A."], rows: [] }, {}, "geotail")[0].text.match(/^(THE LIMITS|Of A)\.$/gm), ["THE LIMITS.", "Of A."], "a line each");
});
group("the README says what the files hold", () => {
  const T = { a: 0, b: 60, tier: "native", rows: [{ title: "J", unit: "µA/m²", fpiJ: true, lines: [{ name: "Jx", t: [1], v: [NaN] }] }, { title: "e⁻", unit: "f", axisUnit: "eV", about: "ABOUT.", spec: [{ energies: [1, 2], t: [1], rows: [[0, NaN]] }] }] };
  const f = files(T, { warnings: () => [{ from: 0, to: 60, text: WORDS, file: CAV }, { file: CAV, unread: true }], momentless: () => ({ des: [116, 800], dis: [2, 800] }) }), r = f[0].text;
  ok(r.includes("Missing values are nan. A value of 0 is a measurement.") && f[2].text.endsWith(",0,nan\n"), "0 and nan");
  ok(!/They keep the digits/.test(r) && r.includes("Spectrogram values are right to about one part in a million."), "the digits of a spectrogram");
  ok(r.includes("~20 s (spin-period) oscillations") && r.includes("In burst, Vᵢ is interpolated from the 150 ms ion records to the 30 ms electron records. At the ends of a burst, and in longer holes of its ion records, the fast-survey ion records are used. There is no J across any other hole in the ion records."), "how J is made, and Helios's caution");
  ok(r.includes("no moment for 116 of 800 electron and 2 of 800 ion records here"), "the records without a moment");
  ok(r.includes(`${at(0)} – ${at(60)} UTC: ${WORDS}. Source: ${CAV}`) && r.includes(`could not be read: ${CAV}`), "ESA's warning whole, with its file");
  ok(r.includes("1 rows. ABOUT."), "what a PEACE value is");
  const q = files({ a: 0, b: 60, tier: "native", rows: [{ title: "B", unit: "nT", lines: [{ name: "Bx", t: [1], v: [1] }] }] }, { momentless: () => ({ des: [0, 8], dis: [0, 8] }), warnings: () => [] })[0].text;
  ok(!/oscillations|no moment|ESA|Spectrogram/.test(q), "none of it where it does not apply");
  const only = files({ a: 0, b: 60, tier: "native", rows: [{ title: "e⁻", unit: "f", axisUnit: "eV", spec: [{ energies: [10], t: [1], rows: [[0]] }] }] }, { momentless: () => ({ des: [0, 0], dis: [0, 0] }), warnings: () => [] }, "c4")[0].text;
  const lost = (gone, craft = {}) => files({ a: 0, b: 60, tier: "native", rows: [{ title: "V", missing: true }] }, {}, "mms", craft, gone)[0].text;
  ok(lost("MMS1_FPI_FAST_L2_DIS-MOMS data did not load.").includes("MMS1_FPI_FAST_L2_DIS-MOMS data did not load.\n") && lost("").includes("with no data in the range or still loading: V.\n\nNot saved"), "what the archive did not send is said, and nothing where it sent all");
  same([lost("", { banner: "NOTE." }), lost("NOTE. LOST.", { banner: "NOTE." })].map(t => [t.split("NOTE.").length - 1, t.includes("The window's note: NOTE.\n")]), [[1, true], [1, false]], "the window's note, once");
  ok(q.includes("The lines keep the digits") && !/The lines keep/.test(only), "the lines' digits only where there are lines");
  // the sets that were moved from the archive's tag, where a line's records are from, and what is doubtful of them (tools/records_check.js has what a window says)
  const g = files({ a: 0, b: 60, tier: "native", moved: [["GE_H0_CPI", 24]], says: ["LOW."], rows: [{ title: "N", unit: "cm⁻³", lines: [{ name: "Nᵢ", t: [1], v: [5], src: ["CPI solar wind, GE_H0_CPI", "CPI hot plasma, GE_K0_CPI"] }] }] }, {}, "geotail")[0].text;
  ok(g.includes("moved from the archive's time tag, their start, to their middle: GE_H0_CPI by 24 s.\nLOW.\n") && g.includes("1 rows. From CPI solar wind, GE_H0_CPI; CPI hot plasma, GE_K0_CPI."), "records that were moved, their sources, and what is doubtful of them");
  ok(!/moved from|rows\. From|FPI's times/.test(q), "and none of that where it does not apply");
  const o = files({ a: 0, b: 60, tier: "native", fpi: true, moved: [["OMNI's 1-minute records", 30]], rows: [{ title: "N", unit: "cm⁻³", lines: [{ name: "N", t: [30], v: [5] }] }] })[0].text;
  ok(o.includes("moved from the archive's time tag, their start, to their middle: OMNI's 1-minute records by 30 s.\n") && o.includes("FPI's times mark the start of each record (CMAD §4.3.1.1)"), "OMNI's half minute, and what FPI's times mark");
});
group("records of a spectrogram with the same time are all saved, and the README counts them", () => {
  const of = (...tables) => files({ a: 0, b: 60, tier: "native", rows: [{ title: "Ions", unit: "f", axisUnit: "eV", spec: tables.map((t, k) => ({ energies: [10 + k, 20], t, rows: t.map((_, i) => [i, 1]) })) }] }, {}, "tha");
  const two = of([0, 3, 6, 9, 6, 9, 12]), one = of([0, 3], [3, 6]), none = of([0, 3], [6, 9]), rows = (f) => f.slice(1).map(x => x.text.trim().split("\n").length - 1), said = (f) => (f[0].text.match(/ \d+ records? ha\w+ the time of another one, as the archive sent them\./g) || []);
  same([rows(two), said(two)], [[7], [" 2 records have the time of another one, as the archive sent them."]], "two times sent twice");
  same([rows(one), said(one)], [[2, 2], [" 1 record has the time of another one, as the archive sent them."]], "one time, on two energy tables: said once");
  same([rows(none), said(none)], [[2, 2], []], "and nothing where no time comes twice");
});
group("lines share a file only where all of their times are the same", () => {
  const of = (...lines) => files({ a: 0, b: 600, tier: "native", rows: [{ title: "F", unit: "f", lines: lines.map(([name, t, v]) => ({ name, t, v })) }] }, {}, "goes").slice(1).map(f => f.text);
  same(of(["p", [0, 300, 600], [1, 0, 3]], ["q", [0, 300, 600], [4, 5, 6]]), [`time_utc,p,q\n${at(0)},1,4\n${at(300)},0,5\n${at(600)},3,6\n`], "the same times: one file, and a 0 stays 0");
  same(of(["p", [0, 300, 600], [1, 2, 3]], ["e", [0, 360, 600], [4, 5, 6]], ["q", [0, 300, 600], [7, 8, 9]]),
    [`time_utc,p,q\n${at(0)},1,7\n${at(300)},2,8\n${at(600)},3,9\n`, `time_utc,e\n${at(0)},4\n${at(360)},5\n${at(600)},6\n`], "one time between the ends differs: a file of its own, with its own times");
});
group("the zip is one that Terminal's unzip reads", async () => {
  const { zipBlob } = cut([line(hso, "let crcTable ="), fn(hso, "crc32"), fn(hso, "zipBlob")], ["zipBlob"]);
  const u = Buffer.from(await zipBlob([{ name: "03 Vₑ.csv", text: "a\n" }]).arrayBuffer()), c = u.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  ok(u[c + 5] === 3 && u.readUInt32LE(c + 38) >>> 16 === 0o100644, `made as Unix (${u[c + 5]}), a plain file (${(u.readUInt32LE(c + 38) >>> 16).toString(8)})`);
  ok(u.readUInt16LE(c + 8) === 0x0800, "with its name in UTF-8");
});

group("the saved figure is drawn in a window's own tab too, with ESA's warning under it", () => {
  ok(fs.readFileSync(path.join(TOP, "css/site.css"), "utf8").includes("body.solo-win > *:not(#solo-win):not(.sp-ed) { display: none !important; }"), "in its own tab the page lays out the window alone, and its editor");
  // a small page: an element has a size only where the page lays it out
  const save = (solo, text = WORDS, gone = "") => {
    const said = [];
    class Node {
      constructor() { this.style = {}; this.up = null; this.width = 300; this.height = 150; }
      appendChild(c) { c.up = this; }
      remove() { this.up = null; }
      laid() { return this === body || (!!this.up && this.up.laid() && !(solo && this.up === body && this !== el)); }
      size(k) { const m = this.laid() && new RegExp(`${k}:(\\d+)px`).exec(this.up.style.cssText || ""); return m ? +m[1] : 0; }
      get clientWidth() { return this.size("width"); }
      get clientHeight() { return this.size("height"); }
      getContext() { return { fillRect() {}, drawImage() {} }; }
    }
    const body = new Node(), el = new Node(); body.appendChild(el);
    const Panel = (view, app, ...both) => ({ draw() { for (const c of both) if (c.clientWidth) { c.width = c.clientWidth * c.pxScale; c.height = c.clientHeight * c.pxScale; } } });
    const { figureCanvas } = cut(["const clamp = (v, a, b) => Math.max(a, Math.min(b, v));", line(hso, "const isoMs ="), line(hso, "const unreadWords ="), fn(hso, "warnText"), fn(hso, "shorten"), fn(hso, "figureCanvas")], ["figureCanvas"],
      { T0, Panel, el, notCome: () => gone, rich: (x, str, x0, y, o) => { if (!o.measure) said.push(str); return 9 * str.length; }, document: { body, createElement: () => new Node() }, A: { a: 0, b: 60 }, C: {}, CRAFT: { c3: { name: "Cluster-3" } }, cols: null, $: () => null,
        W: { n: "c3", vdf: { on: false }, drawNow() {}, panel: { rows: 1, warnings: () => [{ from: 0, to: 60, text }] } } });
    const c = figureCanvas();
    return { size: `${c.width} × ${c.height}`, big: c.width > 1900 && c.height > 900, words: said.join(" "), widest: Math.max(...said.map(w => 9 * w.length)) - (c.width - 60) };
  };
  for (const [solo, where] of [[false, "a window on the page"], [true, "its own tab"]]) {
    const c = save(solo);
    ok(c.big, `${where}: the figure has its size, not ${c.size}`);
    ok(c.words.includes("pitch angles incorrect"), `${where}: ESA's words are under it`);
  }
  const both = save(false, WORDS, "GE_K0_LEP data did not load.").words;
  ok(both.indexOf("GE_K0_LEP data did not load.") >= 0 && both.indexOf("GE_K0_LEP") < both.indexOf("pitch angles"), "with what did not come before them");
  const w = save(false, "x".repeat(900));
  ok(w.widest <= 0 && /x{200}/.test(w.words), `a word longer than the figure goes on in the next line (${w.widest} px over)`);
});
group("the count is of the records on show", () => {
  const { momentless } = cut([fn(hso, "momentless")], ["momentless"], { L: { a: 10, b: 20, D: { tier: "native" } }, D0: { none: 1 }, runs: (D, ds) => (ds === "des" ? [[{ t: [5, 12, 14, 25], none: [1, 1, 0, 1] }, 0, 4]] : []) });
  same(momentless(), { des: [1, 2], dis: [0, 0] }, "of the four records two are on show, one of them without a moment");
});
group("the note on FPI's records without a moment stands in the tools while the group is folded", () => {
  const side = fn(hso, "plotsHTML"), i = side.indexOf('data-live="gaps"'), dis = side.lastIndexOf("tk.dis(`g:${title}`", i);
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

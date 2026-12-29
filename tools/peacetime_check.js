#!/usr/bin/env node
/* PEACE's spins stand where they were measured. ESA's time tag of C<n>_CP_PEA_PITCH_SPIN_DEFlux is the middle of the
 * spin, and the file gives the time from the tag to either end of it (about 2 s). Until December 2026 the page painted
 * each spin from its tag to the next, half a spin late. Here a made-up step at a known time must stand at that time to
 * within a pixel, at every zoom; spins meet without a seam; one after a hole is not painted before its start, the last
 * one not after its end; a spin reaches as far before and after its tag as the file says, each side by its own width; a
 * window between two tags keeps its PEACE row, as does one in a hole where the spin before it is still held; the CSV keeps ESA's tags; and a set tagged at the start of its records is
 * painted as before. A saved file of PEACE has a table beside it with how much of the pitch angles each of its values has (issue 29). The page's own code, cut from js/hso-live.js and js/hso.js; no requests.
 * With ESA's deliveries in a folder (PEACE_FIXTURES, or `peace` beside the folder SKYMAP_FIXTURES names) as
 * C2_20070411.tgz, C4_midnight.tgz …, every spin of them is checked too.
 * Run: node tools/peacetime_check.js [a site folder]
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), zlib = require("zlib");
const TOP = process.argv[2] || path.join(__dirname, "..");
const live = fs.readFileSync(path.join(TOP, "js/hso-live.js"), "utf8"), hso = fs.readFileSync(path.join(TOP, "js/hso.js"), "utf8");

let fails = 0, passes = 0;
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
function page(T0, gz) {
  const c = {
    console, TextDecoder, TextEncoder, Blob, DecompressionStream, T0, LIVE: true, bytes: 0, emit() {}, kept: (_, get) => get(), slot: (f) => f(), get: async () => ({ ok: true }), bodyOf: async () => gz,
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)), LUT: Uint8Array.from({ length: 768 }, (_, i) => Math.floor(i / 3)), ImageData: class { constructor(w, h) { this.data = new Uint8ClampedArray(w * h * 4); } },
    LMN: ["L", "M", "N"], cfg: { mission: "c4" }, C: { mission: "c4" }, CRAFT: { 1: { name: "Cluster" } }, D: { craft: {} }, D0: { n: 1, craft: {} }, L: null, legendOf: (l) => l.label, clock: () => "00:00:00", gapLine: () => "", J_NOTES: [], notCome: () => "", img: null,
  };
  c.scratch = { getContext: () => ({ putImageData: (im) => { c.img = im; } }) };
  c.W = { n: 1, drawNow() {}, awaited: () => [], view: { sv: {} }, panel: { warnings: () => [], momentless: () => ({}) } };
  const parts = [line(live, "const RE_KM ="), line(live, "const SPEC_RANGE ="), line(live, "const iso ="), line(live, "const sec ="), span(live, "  function spec8(", "  /** J = e"), fn(live, "hapiTime"),
    span(live, "  async function gunzip(", "  /** One HAPI request"), span(live, "  const CSA =", "  // ───────────────────────── frames and the Sun"),
    line(hso, "const pad2 ="), span(hso, "  const CSV_SUB", "  /** C's %.7g"), fn(hso, "g7"), line(hso, "const csvField ="), line(hso, "const isoMs ="),
    ...["lower", "cadence", "edges", "runs", "specRange", "spectrogram", "table", "dataFiles"].map(name => fn(hso, name)),
    // the figure's own lines that leave out a subplot with nothing in the window [a, b]
    "const accessor = (line) => (S) => (i) => S[line.v][i];", `function rowsIn(D, a, b, rows) {\n${span(hso, "        const inWin = ", "        if (kept.length) rows = kept;")}        return kept.map(r => r.key);\n}`];
  c.api = vm.runInContext(`"use strict";${parts.join("\n")}\n({ set, spec8, peaceSpectra: (C, a, b) => peaceSpectra(C, a, b, () => {}), lower, cadence, edges, specRange, spectrogram, table, dataFiles, rowsIn })`, vm.createContext(c));
  c.W.panel.table = c.api.table;
  return c;
}
/** The window's view of one spectrogram, as loadMission settles it. */
function view(P, S) { P.api.cadence(S); return { sv: { esp: S }, segs: { esp: [] }, erange: { esp: P.api.edges([S]) }, m: { spectra: {} } }; }
/** The pixel columns of a figure over [a, b], W wide: each one's code at mid-height (0–255 on the color scale), −1 for white. */
function paint(P, D, a, b, W, win, row = {}) {
  P.api.spectrogram({ drawImage() {} }, Object.assign(row, { x: 0, y: 0, w: W, h: 9 }), a, b, D, "esp", false, 1, win || P.api.specRange(D, "esp", "des", a, b, false));
  const px = new Uint32Array(P.img.data.buffer);
  return Array.from({ length: W }, (_, x) => (px[4 * W + x] === 0xffffffff ? -1 : px[4 * W + x] & 255));
}
/** The colored runs of such a figure: { from, to, code }, their edges in s. */
function painted(c, a, b) {
  const out = [], px = (b - a) / c.length;
  for (let x = 0; x < c.length;) { let y = x; while (y < c.length && c[y] === c[x]) y++; if (c[x] >= 0) out.push({ from: a + x * px, to: a + y * px, code: c[x] }); x = y; }
  return out;
}
const files = (P, D, a, b, row = {}) => {       // row: the figure's own, as paint() left it
  Object.assign(P.W.view, { sv: D.sv });
  P.L = { a, b, R: null, D: {}, rows: [{ row: { key: "elecSpec", label: "PEACE e^{−}", unit: "(eV)", spec: "esp", range: "des" }, specD: D, ...row }] };
  return P.api.dataFiles().files.filter(f => !COVERAGE.test(f.name));   // (section 10 looks at those)
};
const COVERAGE = / pitch-angle coverage\.csv$/;

// ───────────────────────── ESA's file, made up ─────────────────────────
const NE = 40, ENERGY = Array.from({ length: NE }, (_, k) => +(24000 / 1.2 ** k).toFixed(2));
/** A delivery (a gzipped tar) of spins { t (ms), half: [before, after], f: the flux in every cell, or cell by cell (an energy's after another's, for each pitch angle);
 *  E: its energies, where not ENERGY }; `bare`: no half widths in it; `pitch`: the pitch angles. */
function delivery(spins, bare = false, pitch = [45, 135]) {
  const v = (name, rest = "") => `START_VARIABLE = ${name}__X\n${rest}END_VARIABLE = ${name}__X\n`;
  const text = v("time_tags") + (bare ? "" : v("time_tags_DeltaLower", " FILLVAL = -1\n") + v("time_tags_DeltaUpper", " FILLVAL = -1\n")) + v("Sweep_PitchAngle", ` SIZES = ${pitch.length}\n DATA = ${pitch.map(p => p.toFixed(1)).join(", ")}\n`)
    + v("Sweep_Energy", ` SIZES = ${NE}\n`) + v("Data", ` SIZES = ${pitch.length}, ${NE}\n`) + "DATA_UNTIL = END_DATA\n"
    + spins.map(s => [new Date(s.t).toISOString(), ...(bare ? [] : s.half), ...(s.E || ENERGY), ...(Array.isArray(s.f) ? s.f : new Array(pitch.length * NE).fill(s.f))].join(", ") + " $\n").join("") + "END_DATA\n";
  const h = Buffer.alloc(512), body = Buffer.from(text);
  h.write("a/C2_CP_PEA_PITCH_SPIN_DEFlux__1.cef", 0); h.write(body.length.toString(8).padStart(11, "0") + "\0", 124); h.write("0", 156); h.write("ustar\0", 257);
  return new Uint8Array(zlib.gzipSync(Buffer.concat([h, body, Buffer.alloc((512 - body.length % 512) % 512 + 1024)])));
}
const HOUR = 3600e3, LOW = 1e4, HIGH = 1e8, WIN = [4, 8], EPS = 3;   // EPS: the page's 8-bit flux, in codes of the color scale

(async () => {
  // ── 1. a made-up step ──
  const T0 = Date.UTC(2007, 3, 11, 12), SPIN = 4.18, first = -60, count = 1800, STEP = 1800;   // the electrons change half an hour after T0, between two spins
  const n0 = Math.round((STEP - first) / SPIN), start = STEP - n0 * SPIN;                      // spin n0 begins at STEP
  const step = (half) => Array.from({ length: count }, (_, i) => ({ t: T0 + Math.round((start + (i + 0.5) * SPIN) * 1000), half, f: i < n0 ? LOW : HIGH }));
  for (const [name, half, bare] of [["the file's half widths", [2.09, 2.09]], ["widths rounded as ESA's are", [2.1, 2.09]], ["fill for the widths: half the spacing", [-1, -1]], ["a file without them: half the spacing", null, true]]) {
    const P = page(T0, delivery(step(half), bare)), D = view(P, await P.api.peaceSpectra("C2", T0 - 60e3, T0 + 3 * HOUR));
    for (const [a, b] of [[STEP - 30, STEP + 30], [STEP - 7, STEP + 3], [STEP - 300, STEP + 300], [0, 7200], [STEP - 41.3, STEP + 18.7]]) for (const W of [333, 700, 1400]) {
      const c = paint(P, D, a, b, W, WIN), x = c.findIndex(v => v > 128), px = (b - a) / W, seen = a + x * px;
      ok(x > 0 && Math.abs(seen - STEP) <= px + 0.006 && c.slice(0, x).every(v => v >= 0 && v <= EPS) && c.slice(x).every(v => v >= 255 - EPS),
         `${name}: over ${(b - a).toFixed(0)} s on ${W} px the step stands ${(seen - STEP).toFixed(3)} s from its time (a pixel is ${px.toFixed(3)} s)`);
    }
  }

  // ── 2. ESA's own times (tag, before, after), with a flux of its own for each of three spins in turn ──
  const REAL = {
    C2: `2007-04-11T12:09:30.585Z 2.1 2.1; 2007-04-11T12:09:34.765Z 2.091 2.09; 2007-04-11T12:09:38.942Z 2.1 2.1; 2007-04-11T12:09:43.122Z 2.1 2.1; 2007-04-11T12:09:47.306Z 2.1 2.1; 2007-04-11T12:09:51.482Z 2.1 2.1; 2007-04-11T12:09:55.662Z 2.1 2.1; 2007-04-11T12:09:59.846Z 2.1 2.1`,
    C4: `2015-10-16T23:59:33.996Z 2.06 2.06; 2015-10-16T23:59:38.127Z 2.07 2.07; 2015-10-16T23:59:42.257Z 2.06 2.06; 2015-10-16T23:59:46.390Z 2.07 2.07; 2015-10-17T00:00:07.070Z 2.067 2.067; 2015-10-17T00:00:11.204Z 2.07 2.07; 2015-10-17T00:00:15.338Z 2.07 2.07; 2015-10-17T00:00:19.472Z 2.07 2.07; 2015-10-17T00:00:23.607Z 2.07 2.07; 2015-10-17T00:00:27.740Z 2.07 2.07`,
    C1: `2002-03-18T13:44:12.078Z 2.02 2.02; 2002-03-18T13:44:16.101Z 2.01 2.01; 2002-03-18T13:44:20.120Z 2.01 2.01; 2002-03-18T13:44:24.138Z 2.01 2.01; 2002-03-18T13:45:16.359Z 2.01 2.01; 2002-03-18T13:45:20.379Z 2 2; 2002-03-18T13:45:24.395Z 2.01 2.01; 2002-03-18T13:45:28.413Z 2.01 2.01`,
  };
  const FLUX = [1e4, 1e6, 1e8], codeOf = (i) => [0, 128, 255][i % 3];
  for (const [craft, text] of Object.entries(REAL)) {
    const spins = text.split("; ").map((r, i) => { const [t, lo, hi] = r.split(" "); return { t: Date.parse(t), iso: t, half: [+lo, +hi], f: FLUX[i % 3] }; });
    const t0 = Date.parse(spins[0].iso) - 30e3, P = page(t0, delivery(spins)), D = view(P, await P.api.peaceSpectra(craft, t0, t0 + HOUR)), S = D.sv.esp, tag = spins.map(s => (s.t - t0) / 1000), n = tag.length;
    const W = 2400, a = tag[0] - 10, b = tag[n - 1] + 10, c = paint(P, D, a, b, W, WIN), at = (t) => c[Math.round((t - a) / (b - a) * W - 0.5)];
    ok(tag.every((t, i) => [-spins[i].half[0] + 0.05, -1, 0, 1, spins[i].half[1] - 0.05].every(d => Math.abs(at(t + d) - codeOf(i)) <= EPS)), `${craft}: every spin is painted from 2 s before its tag to 2 s after`);
    for (let i = 1; i < n; i++) if (tag[i] - tag[i - 1] < 5) ok(!c.slice(Math.ceil((tag[i - 1] - a) / (b - a) * W), Math.floor((tag[i] - a) / (b - a) * W)).includes(-1), `${craft}: no seam between spins ${i} and ${i + 1}`);
    ok(at(tag[0] - spins[0].half[0] - 0.05) === -1, `${craft}: nothing before the first spin`);
    ok(at(tag[n - 1] + spins[n - 1].half[1] + 0.05) === -1 && !c.slice(Math.ceil((tag[n - 1] + 2.2 - a) / (b - a) * W)).some(v => v >= 0), `${craft}: nothing after the end of the last spin`);
    // a hole: the last spin is carried on no longer than before (three spacings, 8 s at least), the next one begins at its own start
    const k = tag.findIndex((t, i) => i > 1 && t - tag[i - 1] > 8);
    if (k > 0) {
      const s0 = tag[k] - spins[k].half[0], cap = Math.max(3 * (tag[k - 1] - tag[k - 2]), 8), e0 = tag[k - 1] - spins[k - 1].half[0] + cap;
      ok((s0 < e0 ? Math.abs(at(s0 - 0.05) - codeOf(k - 1)) <= EPS : at(s0 - 0.05) === -1) && Math.abs(at(s0 + 0.05) - codeOf(k)) <= EPS, `${craft}: the spin after the ${(tag[k] - tag[k - 1]).toFixed(0)} s hole begins at its own start`);
      if (e0 < s0) ok(at(e0 + 0.1) === -1 && at(s0 - 0.1) === -1 && at(e0 - 0.1) !== -1, `${craft}: white in the hole from ${(e0 - tag[k - 1]).toFixed(1)} s after the last tag`);
    }
    // the CSV: ESA's tags as they are, and the README's sentence
    const f = files(P, D, a, b);
    same(f.slice(1).flatMap(x => x.text.trim().split("\n").slice(1).map(l => l.split(",")[0])), spins.map(s => s.iso), `${craft}: the CSV has ESA's tags`);
    const len = (2 * spins[1].half[0]).toFixed(1);
    ok(f[0].text.includes(`PEACE spectrogram: each time is ESA's and marks the middle of a spin of ${len} s.`), `${craft}: the README says that a tag is the middle of a spin of ${len} s`);
    // a window within one spin, its tag outside: the color range is that spin's, not the fallback for a figure without data
    const r = Array.from(P.api.specRange(D, "esp", "des", tag[2] + 0.5, tag[2] + 1.5, false)), whole = Array.from(P.api.specRange({ sv: { esp: S }, segs: {}, m: { spectra: {} } }, "esp", "des", tag[2] - 0.5, tag[2] + 1.5, false));
    same(r, whole, `${craft}: the color range between two tags`);
  }

  // ── 3. widths that differ: a spin runs from 1.00 s before its tag to 3.18 s after it (no delivery is like this; here a
  //       width that is ignored, or taken for the other one, shows). A hole after the 12th spin, and the last spin's end ──
  {
    const LO = 1.0, HI = 3.18, lead = 100, number = Array.from({ length: 30 }, (_, i) => (i < 12 ? i : i + 6)), begins = number.map(k => lead + k * SPIN), ends = begins.map(t => t + SPIN), tag = begins.map(t => t + LO), n = tag.length;
    const spins = tag.map((t, i) => ({ t: T0 + Math.round(t * 1000), half: [LO, HI], f: FLUX[i % 3] }));
    const P = page(T0, delivery(spins)), S = await P.api.peaceSpectra("C2", T0, T0 + HOUR), D = view(P, S);
    // the magnetic field at 1 s beside it, so that the figure has a row whatever becomes of PEACE's
    D.sv.fgm = P.api.set({ t: [Float64Array.from({ length: 400 }, (_, i) => i), 1], b: [new Float32Array(400).fill(5), 1] }); P.api.cadence(D.sv.fgm); D.segs.fgm = [];
    const worst = (x, y) => Math.max(...x.map((v, i) => Math.abs(v - y[i])));
    ok(worst(Array.from(S.begin || S.t), begins) < 0.002 && worst(Array.from(S.end || S.t), ends) < 0.002, `widths of 1.00 and 3.18 s: a spin begins ${LO} s before its tag and ends ${HI} s after it`);
    for (const W of [700, 2400]) {
      const a = 90, b = 260, px = (b - a) / W, run = painted(paint(P, D, a, b, W, WIN), a, b), hold = begins[11] + 3 * SPIN;   // the gap rule: three spacings from the spin's start
      ok(run.length === n && run.every((r, i) => Math.abs(r.code - codeOf(i)) <= EPS), `widths of 1.00 and 3.18 s on ${W} px: ${run.length} spins drawn of ${n}`);
      if (run.length !== n) continue;
      ok(worst(run.map(r => r.from), begins) <= px, `widths of 1.00 and 3.18 s on ${W} px: drawn from the spin's start, to ${worst(run.map(r => r.from), begins).toFixed(3)} s (a pixel is ${px.toFixed(3)} s)`);
      ok(worst(run.map(r => r.to), ends.map((t, i) => (i === 11 ? hold : t))) <= px, `widths of 1.00 and 3.18 s on ${W} px: drawn to the spin's end, the last one too, which ends ${(run[n - 1].to - tag[n - 1]).toFixed(2)} s after its tag`);
    }
    // the rows of a 1 s window: PEACE's stays between two tags, where one spin fills the window, and in a hole as long as the
    // spin before it is held (three spacings from its start, 8.36 s after its end); it goes where nothing is painted
    const rows = [{ key: "b", lines: [{ ds: "fgm", v: "b" }] }, { key: "elecSpec", spec: "esp" }], In = (a, b) => P.api.rowsIn(D, a, b, rows);
    for (const [a, what] of [[tag[5] + 0.2, "just after a tag"], [tag[5] + 1.6, "between two tags"], [tag[0] - 1.5, "before the first tag, in its spin"], [tag[n - 1] + 2.5, "after the last tag, in its spin"], [tag[5] - 0.5, "about a tag"], [ends[11] + 5, "in a hole, in the held spin"]]) same(In(a, a + 1), ["b", "elecSpec"], `the rows of a 1 s window ${what}`);
    for (const [a, what] of [[begins[0] - 1.1, "before the first spin"], [ends[11] + 8.5, "in a hole, after the held spin"], [ends[n - 1] + 0.1, "after the last spin"]]) same(In(a, a + 1), ["b"], `the rows of a 1 s window ${what}`);
  }

  // ── 4. no widths in the file and every third spin only: a spin still lasts 4.2 s, not a half of the 12.5 s to the next on either side ──
  for (const [name, half, bare, every] of [["fill for the widths", [-1, -1], false, 3], ["no widths in the file", null, true, 3], ["no widths, every tenth spin", null, true, 10], ["no widths, every spin", null, true, 1]]) {
    const number = Array.from({ length: 20 }, (_, i) => i * every), begins = number.map(k => 100 + k * SPIN), n = number.length, P = page(T0, delivery(begins.map((t, i) => ({ t: T0 + Math.round((t + SPIN / 2) * 1000), half, f: FLUX[i % 3] })), bare));
    const D = view(P, await P.api.peaceSpectra("C2", T0, T0 + HOUR)), a = 90, b = begins[n - 1] + 30, W = 6000, px = (b - a) / W, run = painted(paint(P, D, a, b, W, WIN), a, b);
    ok(run.length === n && Math.max(...run.map((r, i) => Math.abs(r.from - begins[i]))) <= px + 0.01, `${name}: every spin drawn from its start (the first ${(run[0].from - begins[0]).toFixed(2)} s from it)`);
    ok(run.length === n && Math.abs(run[n - 1].to - begins[n - 1] - SPIN) <= px + 0.01, `${name}: the last spin ${(run[run.length - 1].to - begins[n - 1]).toFixed(2)} s long`);
    ok(files(P, D, a, b)[0].text.includes("marks the middle of a spin of 4.2 s."), `${name}: the README says 4.2 s`);
  }
  {
    const P = page(T0, delivery([{ t: T0 + 200e3, half: [-1, -1], f: HIGH }])), D = view(P, await P.api.peaceSpectra("C2", T0, T0 + HOUR)), run = painted(paint(P, D, 190, 210, 2000, WIN), 190, 210);
    ok(run.length === 1 && Math.abs(run[0].from - 197.95) <= 0.011 && Math.abs(run[0].to - 202.05) <= 0.011, `one spin without widths: 4.1 s about its tag (${run.map(r => `${r.from.toFixed(2)} to ${r.to.toFixed(2)}`)})`);
  }

  // ── 5. a set tagged at the start of its records (every other product) is painted from its tags on, and its README says nothing of spins ──
  {
    const P = page(T0, null), n = 40, t = Float64Array.from({ length: n }, (_, i) => i * 4.5), flux = new Float32Array(n * NE).map((_, i) => (Math.floor(i / NE) < 20 ? LOW : HIGH));
    const S = P.api.set({ t: [t, 1], spec: [P.api.spec8(flux, n, NE, "des"), NE], etab: [Float32Array.from(ENERGY.slice().reverse()), NE], eidx: [new Uint8Array(n), 1] }), D = view(P, S);
    const c = paint(P, D, 60, 120, 1200, WIN), x = c.findIndex(v => v > 128);
    ok(S.begin === undefined && Math.abs(60 + x * 0.05 - 90) <= 0.05, `a set tagged at the start: the step at its tag (${(60 + x * 0.05).toFixed(2)} s, not 90)`);
    ok(!/middle of a spin/.test(files(P, D, 60, 120)[0].text), "and no sentence about the middle of a spin");
    const last = painted(paint(P, D, 160, 220, 1200, WIN), 160, 220).pop();
    ok(Math.abs(last.to - (39 * 4.5 + 13.5)) <= 0.05, `a set tagged at the start: its last record is carried on as before, three spacings (to ${last.to.toFixed(2)} s, not 189)`);
  }

  // ── 6. a sample that is drawn though its time lies outside the range: said beside the ones that are saved, and where it is the only one ──
  {
    const tag = [0, 3, 6, 96, 99, 102].map(t => t + 100), P = page(T0, delivery(tag.map((t, i) => ({ t: T0 + t * 1000, half: [1.5, 1.5], f: FLUX[i % 3] })))), D = view(P, await P.api.peaceSpectra("C2", T0, T0 + HOUR));
    const ALSO = "A sample whose time lies outside the range is drawn too, and is not saved.", ONLY = "Not saved, as the times of the samples lie outside the range: PEACE e⁻.";
    const said = (a, b) => { const f = files(P, D, a, b), whole = P.api.dataFiles(); return [f.slice(1).flatMap(x => x.text.trim().split("\n").slice(1)).length, f[0].text.includes(ALSO), f[0].text.includes(ONLY), whole.held, paint(P, D, a, b, 200, WIN).some(c => c >= 0)]; };
    same(said(107, 107.4), [0, false, true, true, true], "in a sample whose time is just before the range: drawn, not saved, and said");
    same(said(107.6, 108.4), [0, false, true, true, true], "where a sample is only carried on: the same");
    same(said(107.6, 196.2), [1, true, false, false, true], "one sample saved, another drawn before it: said beside it");
    same(said(98, 103.4), [2, false, false, false, true], "every sample drawn is saved: nothing is said");
    same(said(150, 160), [0, false, false, false, false], "nothing drawn, nothing said of it");
    // THEMIS: a sample whose energies are not known is drawn nowhere, so nothing is said of it either
    Object.assign(D.sv.esp, { sweeps: ["magnetosphere"], tabled: Uint8Array.from(tag, (_, i) => +(i !== 2)) });
    same([said(107.6, 196.2), said(107, 107.4)].map(x => x.slice(0, 4)), [[1, false, false, false], [0, false, false, false]], "nor of a sample that has no energies, and is not drawn");
    ok(/out\.held \? "Nothing to save: the times of the samples drawn lie outside this range\."/.test(hso), "and the button says why there is no file");
  }

  // ── 7. an empty cell between two full ones takes the value before it (THEMIS, MMS, TRACERS), but not one from before a gap ──
  for (const [tag, k, code, what] of [[[0, 3, 6, 9, 12], 2, 128, "between samples that follow one another: the value before it"], [[0, 3, 93, 96, 99], 2, -1, "in the first sample after a gap: white"]]) for (const mid of [3, 0]) {
    const P = page(T0, null), n = tag.length, flux = new Float32Array(n * NE).map((_, i) => FLUX[Math.floor(i / NE) % 3]), S = P.api.set({ t: [Float64Array.from(tag), 1], spec: [P.api.spec8(flux.fill(NaN, k * NE, (k + 1) * NE), n, NE, "des"), NE], etab: [Float32Array.from(ENERGY.slice().reverse()), NE], eidx: [new Uint8Array(n), 1] });
    const D = view(P, Object.assign(S, { fillGaps: true }, mid ? { mid } : {})), a = tag[k] - 2, c = paint(P, D, a, a + 10, 1000, WIN), at = (t) => c[Math.round((t - a) * 100)];
    ok(Math.abs(at(tag[k] + 1) - code) <= EPS && at(tag[k] + 3.6) !== -1, `an empty cell ${what} (${at(tag[k] + 1)})`);
    // the README says it where it was done, and the file has nan (issue 18)
    const SAYS = "A channel that is empty in a single sample is drawn with the value of the sample before it. The file has nan there.", told = (from, to) => { const R = {}; paint(P, D, from, to, 1000, WIN, R); const f = files(P, D, from, to, R); return [f[0].text.split(SAYS).length - 1, f.slice(1).some(x => /,nan/.test(x.text))]; };
    same([told(tag[k] - 2, tag[k] + 8), told(tag[k + 1] + 1, tag[k + 1] + 5)], [[code < 0 ? 0 : 1, true], [0, false]], `an empty cell ${what}: the README, and that of a range without one`);
    if (code > 0) { S.spec.fill(0, (k + 1) * NE, (k + 2) * NE); S.specLog.fill(NaN, (k + 1) * NE, (k + 2) * NE); same([told(tag[k] - 2, tag[k] + 8), paint(P, D, a, a + 10, 1000, WIN)[300]], [[0, true], -1], "two empty ones in a row: white, and nothing is said"); }
  }

  // ── 8. a range from one tag to another holds both, to the millisecond (as single floats, half of the tags stood up to 0.5 ms late) ──
  {
    const tag = Array.from({ length: 6 }, (_, i) => 12000123 + 4000 * i), P = page(T0, delivery(tag.map((t, i) => ({ t: T0 + t, half: [2, 2], f: FLUX[i % 3] })))), D = view(P, await P.api.peaceSpectra("C2", T0, T0 + 4 * HOUR));
    const saved = (a, b) => files(P, D, a, b).slice(1).flatMap(x => x.text.trim().split("\n").slice(1).map(l => Date.parse(l.split(",")[0]) - T0));
    same(Array.from(D.sv.esp.t), tag.map(t => t / 1000), "ESA's tags, exactly");
    same(saved(tag[1] / 1000, tag[4] / 1000), tag.slice(1, 5), "a range from the second tag to the fifth");
    same(saved((tag[1] + 1) / 1000, (tag[4] - 1) / 1000), tag.slice(2, 4), "and one a millisecond inside them");
  }

  // ── 9. ESA's deliveries whole, where they are at hand ──
  const beside = process.env.SKYMAP_FIXTURES && path.join(process.env.SKYMAP_FIXTURES, "../peace"), dir = process.env.PEACE_FIXTURES || (beside && fs.existsSync(beside) ? beside : null);
  const tgz = dir ? fs.readdirSync(dir).filter(f => /^C\d_.*\.tgz$/.test(f)).sort() : [];
  for (const f of tgz) {
    const gz = new Uint8Array(fs.readFileSync(path.join(dir, f))), tar = zlib.gunzipSync(gz).toString("latin1");
    const file = tar.slice(tar.indexOf("START_VARIABLE = time_tags__" + f.slice(0, 2) + "_CP_PEA_PITCH_SPIN_DEFlux")), body = file.slice(file.indexOf("DATA_UNTIL"));
    const rec = Array.from(body.matchAll(/^\s*(\d{4}-\d\d-\d\dT[\d:.]+Z)\s*,\s*([\d.-]+)\s*,\s*([\d.-]+)\s*,/gm), m => [m[1], +m[2], +m[3]]);
    const t0 = Date.parse(rec[0][0]) - 5e3, P = page(t0, gz), D = view(P, await P.api.peaceSpectra(f.slice(0, 2), t0 - HOUR, t0 + HOUR)), S = D.sv.esp;
    ok(S.t.length === rec.length && rec.length > 50, `${f}: ${S.t.length} spins of ${rec.length}`);
    if (!S.begin) { ok(false, `${f}: the spins have no beginning of their own`); continue; }
    let off = 0, seam = 0, holes = 0;
    for (let i = 0; i < rec.length; i++) {
      const t = (Date.parse(rec[i][0]) - t0) / 1000;
      off = Math.max(off, Math.abs(S.begin[i] - (t - rec[i][1])), Math.abs(S.end[i] - (t + rec[i][2])));
      if (i && S.begin[i] !== S.end[i - 1]) { if (S.begin[i] - S.end[i - 1] > 2) holes++; else seam++; }
    }
    ok(off <= 0.02 && seam === 0, `${f}: each spin from its tag less to its tag plus the file's half width, to ${(off * 1000).toFixed(0)} ms; ${seam} seams`);
    const lastEnd = (Date.parse(rec[rec.length - 1][0]) - t0) / 1000 + rec[rec.length - 1][2], u = lastEnd - 10;
    paint(P, D, u, u + 30, 3000, WIN);
    const all = new Uint32Array(P.img.data.buffer);                     // to the last column with a color at any energy
    let x1 = 3000; while (x1 > 0 && !Array.from({ length: 9 }, (_, y) => all[y * 3000 + x1 - 1]).some(v => v !== 0xffffffff)) x1--;
    ok(Math.abs(u + x1 / 100 - lastEnd) <= 0.03, `${f}: the last spin is drawn to ${(u + x1 / 100 - lastEnd).toFixed(2)} s from its end`);
    const a = S.t[0], b = S.t[rec.length - 1], got = files(P, D, a - 3, b + 3).slice(1).flatMap(x => x.text.trim().split("\n").slice(1).map(l => l.split(",")[0])).sort();
    same(got.filter((x, i) => x !== rec[i][0]), [], `${f}: ESA's tags in the CSV`);
    // what is painted at a time is the spin that was measured then: the figure against the flux of that spin
    const nc = S.cols.spec, W = 3000, h = 9, win = P.api.specRange(D, "esp", "des", a, b, false), [e0, e1] = D.erange.esp, le = e1 - 4.5 / h * (e1 - e0);
    const c = paint(P, D, a, b, W, win), [lo, hi] = S.store;
    let wrong = 0, seen = 0;
    for (let x = 0; x < W; x++) {
      const t = a + (x + 0.5) / W * (b - a), i = rec.findIndex((_, k) => t >= S.begin[k] + 0.02 && t <= S.end[k] - 0.02);
      if (i < 0) continue;
      const ed = S.edges[S.eidx[i]];
      let j = 0;
      while (j < nc - 1 && le >= ed[j + 1]) j++;
      const v = S.spec[i * nc + j], q = v ? Math.round(Math.max(0, Math.min(1, (lo + (v - 1) / 254 * (hi - lo) - win[0]) / (win[1] - win[0]))) * 255) : -1;
      seen++;
      if (Math.abs(q - c[x]) > 1) wrong++;
    }
    ok(seen > 0.75 * W && wrong === 0, `${f}: ${wrong} of ${seen} pixel columns show another spin than the one measured then`);
    console.log(`  ${f}: ${rec.length} spins, ${holes} holes, largest difference from the file's ends ${(off * 1000).toFixed(0)} ms`);
  }
  // ── 10. the table beside a saved file: how much of the pitch angles each value has (issue 29) ──
  {
    // twelve bins, as PEACE's. In the first spin the lowest energy has all of them and is a measured 0, the next one lacks one, the third has one alone, the fourth has none.
    const pitch = Array.from({ length: 12 }, (_, i) => 7.5 + 15 * i), low = [0, 1, 2, 3], cells = (f) => pitch.flatMap((_, p) => ENERGY.map((_, k) => f(p, NE - 1 - k)));   // (k: from the lowest energy up; the file has the highest first)
    const odd = cells((p, k) => (k === 0 ? 0 : k === 1 ? (p === 11 ? -1 : 100 * (p + 1)) : k === 2 ? (p === 4 ? 7 : 1e31) : k === 3 ? -1 : 50)), E2 = ENERGY.map((e, i) => (i < 2 ? -1 : e));
    const w = pitch.map(p => Math.sin(p * Math.PI / 180)), mean = (use) => use.reduce((s, p) => s + 100 * (p + 1) * w[p], 0) / use.reduce((s, p) => s + w[p], 0);
    const spins = [{ t: T0 + 10e3, half: [2, 2], f: odd }, { t: T0 + 14e3, half: [2, 2], f: 50 }, { t: T0 + 18e3, half: [2, 2], f: cells((p) => (p % 2 ? 50 : -1)), E: E2 }];
    const P = page(T0, delivery(spins, false, pitch)), D = view(P, await P.api.peaceSpectra("C2", T0, T0 + HOUR)), flux = files(P, D, 0, 60), all = P.api.dataFiles().files, side = all.filter(f => COVERAGE.test(f.name));
    const rows = (f) => f.text.trim().split("\n").map(l => l.split(","));
    same(all.slice(1).map(f => f.name), ["01 PEACE e⁻ (1).csv", "01 PEACE e⁻ (1) pitch-angle coverage.csv", "01 PEACE e⁻ (2).csv", "01 PEACE e⁻ (2) pitch-angle coverage.csv"], "each file has its table, by its name");
    ok(side.length === 2 && side.every((f, i) => { const a = rows(f), b = rows(flux[i + 1]); return a.length === b.length && a[0].join() === b[0].join() && a.every((r, k) => r.length === b[k].length && r[0] === b[k][0]); }), "the same times and energies as the file beside it");
    if (side.length === 2) {
      const [a, b] = side.map(rows), [x, y] = flux.slice(1).map(rows);
      same(low.map(k => a[1][k + 1]), ["1", "0.9166667", "0.08333333", "0"], "all bins, one missing, one alone, none");
      same([x[1][1], x[1][3], x[1][4]], ["0", "7", "nan"], "a measured 0 stays 0 and has all of its bins; a value of one bin is that bin's; none is nan");
      ok(Math.abs(+x[1][2] / mean([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) - 1) < 1e-6, `and the mean is that of the bins with data, as before (${x[1][2]})`);
      ok(a[2].slice(1).every(v => v === "1") && b[1].slice(1).every(v => v === "0.5") && b[1].length === NE - 1 && y[1].length === NE - 1, "a whole spin is 1 throughout; one of another sweep has its own columns");
      ok(a.slice(1).every((r, i) => r.every((v, k) => !k || (v === "0") === (x[i + 1][k] === "nan"))), "0 stands where the value is nan, and nowhere else");
    }
    const said = all[0].text;
    ok(said.includes("01 PEACE e⁻ (1) pitch-angle coverage.csv — for each value of 01 PEACE e⁻ (1).csv, the share of the 12 pitch-angle bins that have data. The rows and columns are the same. 1 means all of the bins. 0 means none, and the value is nan.\n"), "the README says what it holds");
    ok(said.includes(` In ${2 + NE - 2} of ${2 * NE - 1 + NE - 2} values some pitch-angle bins have no data.`), `and still counts them (${(said.match(/In \S+ of \S+ values/) || [])[0]})`);
    same(P.api.dataFiles().files.length, 5, "asked again, the same files");
    const part = (() => { P.L.a = 13; P.L.b = 15; return P.api.dataFiles().files; })();
    same(part.slice(1).map(f => [f.name, rows(f).length]), [["01 PEACE e⁻.csv", 2], ["01 PEACE e⁻ pitch-angle coverage.csv", 2]], "of a shorter range, only its spins; a table of ones is there too");
    // a set that does not know (another instrument's, the old demo's): no such file and no word
    delete D.sv.esp.share; delete D.sv.esp.pitches; P.L.a = 0; P.L.b = 60; const none = P.api.dataFiles().files;
    ok(none.length === 3 && !/coverage|pitch/.test(none[0].text), "a set without it has none");
  }
  if (!tgz.length) console.log("  (ESA's whole deliveries are not at hand: PEACE_FIXTURES)");
  console.log(`${passes} checks passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log("  FAIL", e.stack || e); process.exit(1); });

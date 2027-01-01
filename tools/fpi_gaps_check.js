#!/usr/bin/env node
/* Where the lines and the spectrograms of MMS's FPI break in a data window and in its saved figure (js/hso.js: missed, stroke, shownAt, cadence, seams, spectrogram), as in the Mac app (IonRecords.holes, TraceLine.path, RecordHole.read):
 *   - A missing record is a gap in the line: in fast survey (4.5 s) and in burst (150 ms for ions, 30 ms for electrons), whether the file has no record there or one without a moment.
 *     Until January 2027 a line ran straight across every hole shorter than a minute.
 *   - Two records have a hole between them where they are over one and a half records apart, of the longer ones where burst meets fast survey. An ordinary seam keeps its line.
 *   - A record alone is a dot. A removed outlier is a gap too, in every instrument's line (the owner, 2027-01-01). Until then the line ran across it.
 *   - A long window has more records than pixels. No hole goes with the thinning, and none comes from it.
 *   - Every row that is made of FPI's records has the rule, and no other row has.
 *   - The tracker shows no value inside a hole.
 *   - The spectrogram is white where the line has its gap, from the end of the last record to the next one, and nowhere else (the owner, 2027-01-01). Until then it was painted over holes of up to 8 s, of 13.5 s in fast survey.
 *     Nothing is white where burst meets fast survey and no record is missing. A record alone is seen, however wide the window is.
 *   - The packaged MMS data (assets/data/hso) have no gap, for no record is missing in them, and exactly one where one is taken out.
 * The page's own code, cut from js/hso.js; no requests. Run: node tools/fpi_gaps_check.js [a site folder]
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const TOP = process.argv[2] || path.join(__dirname, ".."), hso = fs.readFileSync(path.join(TOP, "js/hso.js"), "utf8"), live = fs.readFileSync(path.join(TOP, "js/hso-live.js"), "utf8");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const same = (got, want, what) => { const g = JSON.stringify(got), w = JSON.stringify(want); ok(g === w, `${what}: ${g.slice(0, 300)}, not ${w.slice(0, 300)}`); };

// ───────────────────────── the page's code ─────────────────────────
function fn(src, name) {
  const m = new RegExp(`^( *)(async )?function ${name}\\(`, "m").exec(src);
  if (!m) throw new Error(`no function ${name}`);
  const first = src.slice(m.index, src.indexOf("\n", m.index));
  if (/\}\s*$/.test(first) && (first.match(/\{/g) || []).length === (first.match(/\}/g) || []).length) return `${first}\n`;
  return src.slice(m.index, src.indexOf(`\n${m[1]}}\n`, m.index) + m[1].length + 3);
}
const line = (start) => { const a = hso.indexOf(start); if (a < 0) throw new Error(`no line ${start}`); return hso.slice(a, hso.indexOf("\n", a) + 1); };
const span = (start, end) => { const a = hso.indexOf(start), b = hso.indexOf(end, a + 1); if (a < 0 || b < 0) throw new Error(`no part ${start} … ${end}`); return `${hso.slice(a, b)}\n`; };
const has = (start) => hso.includes(start), cfg = { spintone: true, outliers: false, smooth: false, smoothW: 10 };
let picture = null;
const A = vm.runInContext(`"use strict"; let D, P; const LUT = Uint8Array.from({ length: 768 }, (_, i) => i / 3), SRC = null;
  ${line("const COL =")}${line("const INK =")}${span("  const unpack = ", "  const fetchBuf")}${["lower", "cadence", "edges", "loadCraft", "runs", "recordAt", ...(has("function seams(") ? ["seams"] : []), "spectrogram"].map(n => fn(hso, n)).join("")}
  ${has("const missed =") ? line("const missed =") + fn(hso, "shownAt") : "const shownAt = (D, ds, t) => recordAt(D, ds, t);"}
  ${span("  const Vc = ", "  const GROUP_NAME")}${fn(hso, "outliers")}${fn(hso, "boxcar")}${line("const DESPIKED =")}${line("const spikes =")}${line("const memo =")}${line("const NOT_AVG =")}${fn(hso, "boxSet")}${fn(hso, "onIonGrid")}
  ${fn(hso, "component")}${fn(hso, "accessor")}${span("  function breaks() {", "  /** An OMNI line")}${fn(hso, "stroke")}
  ({ cadence, edges, loadCraft, runs, shownAt, spectrogram, lower, KINDS, accessor, stroke, onIonGrid, use: (d, p) => { D = d; P = p; } })`, vm.createContext({
  console, cfg, LIVE: true, window: {}, ImageData: class { constructor(w, h) { this.data = new Uint8ClampedArray(w * h * 4); } }, scratch: { getContext: () => ({ putImageData: (im) => { picture = im; } }) }, clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
  fetchBuf: async (f) => { const b = fs.readFileSync(path.join(TOP, "assets/data/hso", f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } }));
/** The window's data of these record sets, as loadCraft leaves them: { sv: { dis, des, … }, bu }. */
function craft(sv, bu = null) {
  const D = { n: 1, sv, bu, segs: {} };
  for (const T of bu ? [sv, bu] : [sv]) for (const S of Object.values(T)) A.cadence(S);
  for (const [ds, B] of Object.entries(bu || {})) {          // (the burst segments, as in loadCraft)
    const t = B.t, out = []; let st = t[0];
    for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > Math.max(1, B.gap)) { out.push([st, t[i - 1] + (B.lasts || B.dt)]); st = t[i]; }
    out.push([st, t[t.length - 1] + (B.lasts || B.dt)]); D.segs[ds] = out;
  }
  const tiers = bu ? [sv, bu] : [sv], beside = (S, ds) => { const T = tiers.find(T => Object.values(T).includes(S)), O = T && T[ds] && T[ds].t.length ? T[ds] : sv[ds]; return O && O.t.length ? O : null; };
  A.use(D, { fgmFor: (S) => tiers.find(T => T.des === S || T.dis === S)?.fgm, jFor: (S) => (S.j ? (i, c) => S.j[i * 3 + c] : null), set: beside, vel: (S) => (S.v && S.cols.v === 3 ? (i, c) => S.v[i * 3 + c] : null) });
  return D;
}
/** What is drawn of a line of a row in [a, b], W wide: pieces [from, to] in s, and the dots' times. dpr: device pixels in one of the page's. */
function drawn(D, row, k, a, b, W, dpr = 1, width = 1) {
  const ln = A.KINDS[row].lines[k], pieces = [], dots = [], none = () => {}, at = (x) => +(a + x / W * (b - a)).toFixed(4); let cur = null, lines = true;
  A.stroke({ getTransform: () => ({ a: dpr }), save: none, restore: none, beginPath: none, rect: none, clip: none, fill: none, stroke: () => { lines = false; }, arc: (x) => dots.push(at(x)),
    moveTo: (x) => { if (lines) pieces.push(cur = [at(x), at(x)]); }, lineTo: (x) => { if (lines) cur[1] = at(x); } },
    { x: 0, y: 0, w: W, h: 100 }, a, b, A.runs(D, ln.ds, a, b, true), A.accessor(ln, null, row), (v) => v, "#000", width, ln.shift);
  // (a record alone that is as wide as the line: the move to it, then the dash over it. That is one piece)
  const own = pieces.filter((p, i) => !(p[0] === p[1] && pieces[i + 1] && pieces[i + 1][0] <= p[0] && pieces[i + 1][1] >= p[1] && pieces[i + 1][1] > pieces[i + 1][0]));
  return { pieces: own, dots, gaps: own.length - 1 };
}
const FAST = 4.5, LONG = { dis: 0.15, des: 0.03 }, grid = (from, n, dt) => Array.from({ length: n }, (_, i) => from + i * dt), without = (t, ...lost) => t.filter((_, i) => !lost.includes(i));
/** A record set of FPI's at these times. gone: the numbers of records without a moment. */
function fpi(t, lasts, gone = []) {
  const n = t.length, N = Float32Array.from(t, (x) => 10 + Math.sin(x)), v = new Float32Array(3 * n).fill(50), S = { t: Float64Array.from(t), n: N, v, j: v.slice(), vst: new Float32Array(3 * n), tpar: N.slice(), tperp: N.slice(), cols: { t: 1, n: 1, v: 3, j: 3, vst: 3, tpar: 1, tperp: 1 }, lasts, lift: true };
  for (const i of gone) for (const k of ["n", "v", "j", "tpar", "tperp"]) S[k].fill(NaN, i * S.cols[k], (i + 1) * S.cols[k]);
  return S;
}
/** The same with a spectrum in each record: three channels, its number in the burst or the survey as the color. */
function spectra(t, lasts) { const S = fpi(t, lasts), n = t.length; return Object.assign(S, { spec: Uint8Array.from({ length: 3 * n }, (_, i) => 20 + (Math.floor(i / 3) % 7) * 30), eidx: new Uint8Array(n), etab: Float32Array.from([10, 100, 1000]), cols: { ...S.cols, spec: 3, eidx: 1, etab: 3 } }); }
/** The white pieces [from, to] of the spectrogram of `ds` in [a, b], W wide, in s. live: on the window's own color range, as in the live window; else as in the packaged one. */
function white(D, ds, a, b, W, live = true) {
  D.m = { spectra: { dis: { log10: [3, 9] }, des: { log10: [3, 9] } } }; D.erange = D.erange || {}; D.erange[ds] = A.edges([D.sv[ds], D.bu && D.bu[ds]].filter(Boolean));
  A.spectrogram({ drawImage() {} }, { x: 0, y: 0, w: W, h: 9 }, a, b, D, ds, true, 1, live ? [3, 9] : null);
  const px = new Uint32Array(picture.data.buffer), out = [], at = (x) => a + x / W * (b - a); let st = -1;
  for (let x = 0; x <= W; x++) { const w = x < W && [0, 1, 2, 3, 4, 5, 6, 7, 8].every(y => px[y * W + x] === 0xffffffff); if (w && st < 0) st = x; if (!w && st >= 0) { out.push([at(st), at(x)]); st = -1; } }
  return out;
}
/** The holes of the records that the lines are drawn from: [the end of the record before it, the record after it]. */
function holes(D, ds, a, b) {
  const q = A.runs(D, ds, a, b, true).flatMap(([S, i0, i1]) => Array.from({ length: Math.min(S.t.length, i1) - Math.max(0, i0) }, (_, k) => [S.t[Math.max(0, i0) + k], S.lasts])).sort((x, y) => x[0] - y[0]);
  return q.slice(1).flatMap(([t, l], i) => (t - q[i][0] > 1.5 * Math.max(l, q[i][1]) + 1.2e-6 ? [[q[i][0] + q[i][1], t]] : []));
}
const alike = (got, want, by) => got.length === want.length && got.every((g, i) => Math.abs(g[0] - want[i][0]) <= by && Math.abs(g[1] - want[i][1]) <= by), say = (q) => JSON.stringify(q.slice(0, 6).map(g => g.map(x => +x.toFixed(3))));
const field = (from, to, dt) => { const t = grid(from, Math.ceil((to - from) / dt), dt); return { t: Float64Array.from(t), b: new Float32Array(4 * t.length).fill(20), cols: { t: 1, b: 4 } }; };

(async () => {
  // ── 1. a missing record is a gap, in both modes, of both species ──
  for (const ds of ["dis", "des"]) for (const [mode, L] of [["fast survey", FAST], ["burst", LONG[ds]]]) {
    const who = `${ds === "dis" ? "ions" : "electrons"}, ${mode}`, k = ds === "dis" ? 0 : 1, t = grid(0, 101, L), end = 100 * L, D = (S) => craft({ [ds]: S }), W = 1000;
    same(drawn(D(fpi(t, L)), "n", k, 0, end, W).gaps, 0, `${who}, none missing: one line`);
    for (const lost of [[40], [40, 41, 42]]) {
      const want = [[0, +(39 * L).toFixed(4)], [+((lost[lost.length - 1] + 1) * L).toFixed(4), +end.toFixed(4)]];
      same(drawn(D(fpi(without(t, ...lost), L)), "n", k, 0, end, W).pieces, want, `${who}, ${lost.length} missing: no line there`);
      same(drawn(D(fpi(t, L, lost)), "n", k, 0, end, W).pieces, want, `${who}, ${lost.length} without a moment: no line there`);
    }
    // the tags are not even to the microsecond, nor the packaged ones to the millisecond
    for (const off of [26e-6, L > 1 ? 1e-3 : 5e-4]) same(drawn(D(fpi(t.map((x, i) => x + (i % 2 ? off : -off)), L)), "n", k, 0, end, W).gaps, 0, `${who}, tags ${off} s off: one line`);
    // alone
    const one = D(fpi(without(t, 38, 39, 41, 42), L)), q = drawn(one, "n", k, 0, end, W);
    same([q.dots, q.pieces.length], [[+(40 * L).toFixed(4)], 3], `${who}, a record alone: a dot`);
    const wide = drawn(one, "n", k, 0, end, 60), w = 100 * L / 60; ok(wide.dots.length === 0 && wide.pieces.length === 3 && Math.abs(wide.pieces[1][1] - wide.pieces[1][0] - w) < 1e-3, `${who}, its neighbors under three points away: as wide as the line: ${JSON.stringify(wide)}`);
    same([...drawn(D(fpi([0, 1, 2, 3, 4].map(i => 20 * i * L), L)), "n", k, 0, 80 * L, W).dots], [0, 20, 40, 60, 80].map(i => +(i * L).toFixed(4)), `${who}, all of them alone: a dot each`);
  }

  // ── 2. burst beside fast survey: a seam keeps its line, and so does one where the current has no value in the burst's last records ──
  for (const ds of ["dis", "des"]) for (const start of [18.15, 20.3, 22.4]) {
    const L = LONG[ds], n = Math.round(40 / L), k = ds === "dis" ? 0 : 1, sv = () => fpi(grid(0, 30, FAST), FAST), D = craft({ [ds]: sv() }, { [ds]: fpi(grid(start, n, L), L, [0, 1, n - 2, n - 1]) });
    same(drawn(D, "n", k, 0, 130, 1300).gaps, 0, `${ds}, a burst from ${start} s: one line`);
    const gone = craft({ [ds]: fpi(grid(0, 30, FAST).filter(t => t < start + 40 || t > start + 46), FAST) }, { [ds]: fpi(grid(start, n, L), L) });
    same(drawn(gone, "n", k, 0, 130, 1300).gaps, 1, `${ds}, and the next survey record is missing: a gap`);
    const hole = craft({ [ds]: sv() }, { [ds]: fpi(grid(start, n, L).filter((_, i) => i !== 20), L) });
    same(drawn(hole, "n", k, 0, 130, 1300).gaps, 1, `${ds}, a burst record is missing: a gap`);
  }
  { // V⊥ and −V×B are drawn at the middle of their records, 2.25 s on in survey and 0.015 s in burst: that makes no gap
    const end = 18.15 + 40, sv = { des: fpi(grid(0, 30, FAST).map(t => t + 0.07), FAST), fgm: field(-5, 140, 0.0625), efi: { t: Float64Array.from(grid(0, 4000, 0.03)), e: new Float32Array(12000).fill(1), cols: { t: 1, e: 3 } } }, t = grid(18.15, Math.round(40 / 0.03), 0.03).filter(x => x < 58.1);
    const D = craft(sv, { des: fpi(t, 0.03), fgm: field(18, end, 0.0078125) }), k = A.KINDS.fzEx.lines.findIndex(l => l.ds === "des");
    ok(k >= 0 && drawn(D, "fzEx", k, 0, 130, 1300).gaps === 0, "−Vₑ×B, at the middle of its records: a seam keeps its line");
  }

  // ── 3. a removed outlier is a gap, in FPI's line by the same test, and in every other instrument's ──
  { const S = fpi(grid(0, 101, FAST), FAST); S.n[40] = 9e5; const D = craft({ dis: S }), of = (D, row, k, to = 450, smooth = false) => { Object.assign(cfg, { outliers: true, smooth, smoothW: 5 }); const q = drawn(D, row, k, 0, to, 1000); Object.assign(cfg, { outliers: false, smooth: false }); return q; };
    same(of(D, "n", 0).pieces, [[0, 175.5], [184.5, 450]], "a removed outlier is a gap, as in Helios"); same(drawn(D, "n", 0, 0, 450, 1000).gaps, 0, "…and there is none while the correction is off");
    same(of(D, "n", 0, 450, true).pieces, [[0, 175.5], [184.5, 450]], "…also where the line is smoothed");
    const T = fpi(without(grid(0, 101, FAST), 60), FAST); T.n[40] = 9e5; same(of(craft({ dis: T }), "n", 0).pieces, [[0, 175.5], [184.5, 265.5], [274.5, 450]], "…and a missing one beside it is another");
    const V = fpi(grid(0, 101, FAST), FAST); V.v.forEach((_, i) => { V.v[i] = 50 + Math.sin(i); }); V.v[3 * 40 + 1] = 9e6; same([0, 1, 2].map(k => of(craft({ dis: V }), "vi", A.KINDS.vi.lines.findIndex(l => l.c === k)).gaps), [1, 1, 1], "a vector is removed as one: a gap in all three of its lines");
    for (const ds of ["dis", "des"]) { const L = LONG[ds], k = ds === "dis" ? 0 : 1, sv = fpi(grid(0, 30, FAST), FAST), bu = fpi(grid(18.15, Math.round(40 / L), L), L); bu.n[50] = 9e5; same(of(craft({ [ds]: sv }, { [ds]: bu }), "n", k, 130).gaps, 1, `${ds}, one removed in the burst: one gap, and none at the seams`); }
    // another instrument: the electric field, 32 a second. Its fill is bridged, as before
    const t = grid(0, 3200, 1 / 32), e = new Float32Array(9600).map((_, i) => 1 + Math.sin(i / 50)), E = (spoil) => { const x = e.slice(); spoil(x); return craft({ dis: fpi(grid(0, 30, FAST), FAST), efi: { t: Float64Array.from(t), e: x, cols: { t: 1, e: 3 } } }); }, kE = A.KINDS.e.lines.findIndex(l => l.ds === "efi");
    const q = (spoil, smooth) => of(E(spoil), "e", kE, 10, smooth); ok(kE >= 0, "E has a line of EDP's");
    same(q(x => { x[3 * 100] = 9e5; }).pieces, [[0, +(99 / 32).toFixed(4)], [+(101 / 32).toFixed(4), 10]], "E, a removed outlier: a gap there"); same(q(x => { x[3 * 100] = 9e5; }, true).gaps, 1, "…smoothed too");
    same(q(x => { x.fill(NaN, 300, 330); }).gaps, 0, "E, ten samples of fill: bridged, as before"); same(q(() => {}).gaps, 0, "E, nothing removed: one line");
    const alone = q(x => { for (const i of [100, 102]) x[3 * i] = 9e5; }); same([alone.dots, alone.gaps], [[+(101 / 32).toFixed(4)], 2], "E, a sample alone between two removed ones: a dot");
    const long = of(E(x => { x[3 * 1600] = 9e5; }), "e", kE, 100), fine = drawn(E(() => {}), "e", kE, 0, 100, 300).gaps; same([long.gaps, fine], [1, 0], "E, more samples than pixels: the gap is asked for before they are thinned out"); }

  // ── 4. long windows: more records than pixels ──
  for (const [ds, L] of [["dis", FAST], ["des", 0.03]]) {
    const n = 20000, k = ds === "dis" ? 0 : 1, all = grid(0, n, L), lost = new Set(), px = n * L / 700; let seed = 5; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 100; i < n - 300; i += 150 + Math.floor(rnd() * 400)) for (let j = 0, m = 1 + Math.floor(rnd() * 200); j < m; j++) lost.add(i + j);
    const D = craft({ [ds]: fpi(all.filter((_, i) => !lost.has(i)), L) }), t = D.sv[ds].t, holes = []; for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > 1.5 * L) holes.push([t[i - 1], t[i]]);
    for (const dpr of [1, 2]) {
      const q = drawn(D, "n", k, 0, n * L, 700, dpr), from = q.pieces.slice(1).map((p, i) => [q.pieces[i][1], p[0]]);
      same(q.gaps, holes.length, `${ds}, ${t.length} records on 700 points, ${dpr} device pixels each: as many gaps as holes`);
      ok(from.every((g, i) => Math.abs(g[0] - holes[i][0]) <= 1.01 * px && Math.abs(g[1] - holes[i][1]) <= 1.01 * px), `${ds}, ${dpr}: each where the hole is, to a pixel`);
    }
    same(drawn(craft({ [ds]: fpi(all, L) }), "n", k, 0, n * L, 700).gaps, 0, `${ds}, none missing: the thinning makes no gap`);
  }
  { // over 20 minutes the electrons of a burst are averaged onto the ion records: the gaps are those of the ions, and where no electron record is left
    const I = fpi(grid(0, 400, 0.15).filter((_, i) => i !== 100), 0.15), E = fpi(grid(0, 2000, 0.03).filter((_, i) => i < 1000 || i >= 1015), 0.03); A.cadence(I); A.cadence(E);
    const M = A.onIonGrid(E, I), D = craft({ des: M });
    same([M.lasts, drawn(D, "n", 1, 0, 60, 2000).pieces.map(p => p.map(x => +x.toFixed(2)))], [0.15, [[0, 14.85], [15.15, 29.85], [30.45, 59.85]]], "the averaged electrons: their gaps");
    // beside a hole a mean has its own record's five electrons, and none of the hole's: with one ion record missing, and with most of them missing (the usual spacing is then no record's length). The tags are a little off, as the packaged ones are
    for (const [what, kept, m = 400] of [["one ion record missing", (i) => i !== 100], ["two of three missing", (i) => i % 3 === 0], ["the first and the last there, and ten", (i) => i < 10 || i > 395]]) {
      const ions = fpi(grid(0, m, 0.15).filter((_, i) => kept(i)), 0.15), el = fpi(grid(-2e-5, 5 * m, 0.03), 0.03); el.n.forEach((_, i) => { el.n[i] = i; }); A.cadence(ions); A.cadence(el);
      const mean = A.onIonGrid(el, ions), off = [...ions.t].map((t, k) => [+t.toFixed(2), mean.n[k], 5 * Math.round(t / 0.15) + 2]).filter(([, got, want]) => Math.abs(got - want) > 1e-3);
      same(off, [], `the averaged electrons, ${what}: each mean is of its own record's five`);
    }
  }

  { // the burst of a window ends with its last record, however many are missing in it: a survey record after that is drawn. (Until January 2027 it ended with the usual spacing, which is no record's length where most are missing)
    const shape = (S) => Object.assign(S, { etab: Float32Array.from([10, 100]), cols: { ...S.cols, etab: 2 } }), sv = { fgm: field(-5, 140, 0.0625), dis: shape(fpi(grid(0, 30, FAST), FAST)), des: shape(fpi(grid(0, 30, FAST), FAST)) };
    for (const [what, kept] of [["none missing", () => true], ["one missing", (i) => i !== 90], ["two of three missing", (i) => i % 3 === 0]]) {
      const bu = { fgm: field(18, 58, 0.0078125) }; for (const ds of ["dis", "des"]) bu[ds] = shape(fpi(grid(18.15, Math.round(40 / LONG[ds]), LONG[ds]).filter((_, i) => kept(i)), LONG[ds]));
      const c = vm.createContext({ console, LIVE: true, window: { dispatchEvent: () => {} }, CustomEvent: class {}, SRC: { craft: async () => ({ kind: "mms", sv, burst: Promise.resolve(bu) }) } });
      const C = await vm.runInContext(`"use strict"; ${line("const missed =")}${["lower", "cadence", "edges", "loadCraft"].map(f => fn(hso, f)).join("")}(loadCraft)`, c)({ craft: {} }, 1); await new Promise(r => setTimeout(r, 0));
      for (const ds of ["dis", "des"]) { const t = bu[ds].t, end = C.segs[ds].at(-1)[1] - t[t.length - 1]; ok(C.segs[ds].length === 1 && Math.abs(end - LONG[ds]) < 1e-3, `${ds}, ${what}: the burst ends ${+end.toFixed(3)} s after its last record began, not ${LONG[ds]}`); }
    }
  }

  // ── 5. which rows ──
  { const made = { dis: fpi(without(grid(0, 101, FAST), 50), FAST), des: fpi(without(grid(0, 101, FAST), 50), FAST), fgm: field(-5, 460, 0.0625), efi: { t: Float64Array.from(grid(0, 7200, 0.0625)), e: new Float32Array(21600).fill(1), cols: { t: 1, e: 3 } } }, D = craft(made), names = [];
    for (const [row, K] of Object.entries(A.KINDS)) if (/^(n|ti|te|tanis|p|vi|ve|jfpi|jpar|jperp|epE|epI|jdotE|fz[EI][xyz]|exb[XYZ]|b|e)$/.test(row)) K.lines.forEach((ln, k) => {
      const g = drawn(D, row, k, 0, 450, 1000).gaps, want = /^(dis|des)$/.test(ln.ds) ? 1 : 0; names.push(ln.label); ok(g === want, `${row}, ${ln.label} of ${ln.ds}: ${g} gaps, not ${want}`); });
    ok(names.length > 60, `${names.length} lines looked at`); }
  { const text = /const gapFilled = .*\n/.exec(live)[0], n = (live.match(/gapFilled\(set\(/g) || []).length;
    ok(/S\.lift = true/.test(text) && /S\.lasts = lasts/.test(text) && n === 2 && (live.match(/\.lift\b/g) || []).length === 1, `in the live window only FPI's two sets have the rule (${n})`);
    const t = without(grid(0, 101, 3), 50), S = fpi(t, undefined); S.lift = S.lasts = undefined; same(drawn(craft({ dis: S }), "n", 0, 0, 300, 1000).gaps, 0, "another mission's line, one record of 3 s missing: as before");
    const far = grid(0, 101, 3).filter(x => x < 100 || x > 165), F = fpi(far, undefined); F.lift = F.lasts = undefined; same(drawn(craft({ dis: F }), "n", 0, 0, 300, 1000).gaps, 1, "…and over a minute: a gap, as before"); }

  // ── 6. the tracker ──
  { const t = without(grid(0, 101, FAST), 40, 42, 43), D = craft({ dis: fpi(t, FAST) }), rr = A.runs(D, "dis", 0, 450, true), at = (x, pixel = 0) => { const r = A.shownAt(D, "dis", x, rr, pixel); return r && r[0].t[r[1]]; };
    same([at(100), at(170), at(175.5), at(177.7), at(178), at(180), at(182), at(182.3), at(184.5), at(186.7), at(187), at(191), at(195.8), at(198)], [99, 171, 175.5, 175.5, null, null, null, 184.5, 184.5, 184.5, null, null, 198, 198], "in survey: nothing in a hole, but for half a record beside one");
    same([at(189, 5), at(191, 2)], [184.5, null], "…and a pixel, where that is longer");
    const B = grid(18.15, 400, 0.15), E = craft({ dis: fpi(grid(0, 30, FAST), FAST) }, { dis: fpi(B.filter((_, i) => i < 100 || i > 103), 0.15) }), re = A.runs(E, "dis", 0, 130, true), au = (x) => { const r = A.shownAt(E, "dis", x, re, 0); return r && +r[0].t[r[1]].toFixed(2); };
    same([au(33), au(33.05), au(33.2), au(33.5), au(33.66), au(33.7), au(33.9), au(17)], [33, 33, null, null, null, 33.75, 33.9, 18], "in burst: nothing in a hole of 0.75 s, but for half a record beside it");
    const none = craft({ dis: fpi(grid(0, 101, FAST), FAST) }), rn = A.runs(none, "dis", 0, 450, true); ok(grid(1, 440, 1).every(x => { const r = A.shownAt(none, "dis", x, rn, 0); return r && Math.abs(r[0].t[r[1]] - x) <= 2.25; }), "where none is missing every time has its nearest record"); }

  // ── 7. the spectrograms: white where the lines have their gap, and nowhere else ──
  for (const live of [true, false]) for (const ds of ["dis", "des"]) for (const [mode, L] of [["fast survey", FAST], ["burst", LONG[ds]]]) {
    const t = grid(0, 101, L), end = 101 * L, who = `${ds}, ${mode}${live ? "" : ", packaged"}`, W = 2020, px = L / 20, of = (t) => white(craft({ [ds]: spectra(t, L) }), ds, 0, end, W, live);
    same(of(t), [], `${who}, none missing: no white`); same(of(t.map((x, i) => x + (i % 2 ? 26e-6 : -26e-6))), [], `${who}, tags that are not even: no white`);
    for (const lost of [[40], [40, 41], [40, 42], [30, 60, 61, 62]]) { const k = without(t, ...lost), want = holes(craft({ [ds]: spectra(k, L) }), ds, 0, end), got = of(k); ok(want.length === (lost.length === 1 || lost[1] === 41 ? 1 : 2) && alike(got, want, 1.01 * px), `${who}, ${lost} missing: white ${say(got)}, not ${say(want)}`); }
  }
  for (const ds of ["dis", "des"]) { const L = LONG[ds], n = Math.round(40 / L), sv = (keep = () => true) => spectra(grid(0, 30, FAST).filter(keep), FAST), bu = (start, keep = () => true) => spectra(grid(start, n, L).filter(keep), L);
    for (const start of [18.15, 20.3, 22.4]) {
      const D = craft({ [ds]: sv() }, { [ds]: bu(start) }); for (const [a, b, W] of [[0, 130, 1300], [0, 130, 9000], [start - 6, start + 1, 7000], [start + 39, start + 46, 7000], [0, 130, 90]]) same(white(D, ds, a, b, W), [], `${ds}, a burst from ${start} s, ${a} to ${b} s: no white where it meets survey`);
      const gone = craft({ [ds]: sv(t => t < start + 40 || t > start + 46) }, { [ds]: bu(start) }), want = holes(gone, ds, 0, 130), got = white(gone, ds, 0, 130, 13000); ok(want.length === 1 && alike(got, want, 0.011), `${ds}, and the next survey record is missing: white ${say(got)}, not ${say(want)}`);
    }
    // the survey record that began in the burst is missing, and the next one is less than one and a half away: the line runs on, and so does the picture
    const near = craft({ [ds]: sv(t => t !== 58.5 && t !== 54) }, { [ds]: bu(22.4) }); same([holes(near, ds, 0, 130), white(near, ds, 0, 130, 13000)], [[], []], `${ds}, a survey record missing under the end of the burst: no white where the line has no gap`);
    // drawn at random: bursts in survey, records and seconds of them missing. The white pieces are the line's gaps, each of them
    let seed = ds === "dis" ? 3 : 8, sets = 0, all = 0, off = []; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let k = 0; k < 120; k++) {
      const s = 10 + 40 * rnd(), lose = (t, p, far) => { let end = -1; return t.filter((x) => { if (x < end) return false; if (rnd() < p) { end = x + far * rnd(); return false; } return true; }); };
      const D = craft({ [ds]: spectra(lose(grid(0, 40, FAST), 0.12, 12), FAST) }, { [ds]: spectra(lose(grid(s, Math.round(60 / L), L), 0.15 * L, 7), L) }), last = D.sv[ds].t.at(-1), first = D.sv[ds].t[0], want = holes(D, ds, -10, 400).filter(h => h[1] - h[0] > 0.021), got = white(D, ds, first, last, Math.round((last - first) * 100)).filter(h => h[1] - h[0] > 0.021);
      sets++; all += want.length; if (!alike(got, want, 0.011)) off.push([k, say(got), say(want)]);
      // and where the line is up in the window's own figure, the picture is white
      const lines = drawn(D, "n", ds === "dis" ? 0 : 1, first, last, 6000).gaps, here = holes(D, ds, first, last).length; if (lines !== here) off.push([k, "lines", lines, here]);
    }
    ok(all > 300 && !off.length, `${ds}, ${sets} windows with ${all} holes: ${off.length} are not where the line has them: ${JSON.stringify(off.slice(0, 2))}`);
    // alone between two holes, and narrower than a column
    for (const at of [0.2, 0.45, 0.55, 0.8]) { const t = [...grid(0, 10, L), 50 + at, ...grid(100, 10, L)], got = white(craft({ [ds]: spectra(t, L) }), ds, 0, 101, 101); ok(got.length === 2 && Math.abs(got[0][1] - 50 - at) <= 1 && got[1][0] - got[0][1] === 1, `${ds}, a record of ${L} s alone in a window with 1 s a column is one column wide: ${say(got)}`); }
  }

  // ── 8. the packaged data ──
  const m = JSON.parse(fs.readFileSync(path.join(TOP, "assets/data/hso/manifest.json"), "utf8")), count = (D, rows, spans = [[0, 15300], [6960, 7800], [7320, 7920], [7600, 7650]]) => rows.flatMap(row => A.KINDS[row].lines.map((ln, k) => [`${row} ${ln.label}`, ln.ds, Math.max(...spans.flatMap(([a, b]) => [640, 1900].map(W => drawn(D, row, k, a, b, W).gaps)))]));
  const ROWS = ["n", "ti", "te", "tanis", "p", "vi", "ve", "jfpi", "jpar", "jperp"];
  for (const n of Object.keys(m.craft)) {
    const load = async () => { const C = await packaged(n); return craft(C.sv, C.bu); }, D = await load(), all = count(D, ROWS);
    same(all.filter(x => x[2]), [], `MMS${n}, packaged: no gap in any of ${all.length} lines`);
    for (const ds of ["dis", "des"]) same([[0, 15300], [6960, 7800], [7320, 7920], [7600, 7650], ...D.segs[ds].flatMap(([s, e]) => [[s - 10, s + 1], [e - 1, e + 10]])].flatMap(([a, b]) => [640, 1900, 9000].flatMap(W => white(D, ds, a, b, W, false))), [], `MMS${n}, packaged: no white in the spectrogram of ${ds}, over ${D.segs[ds].length} bursts and their ends`);
    // one record of each set taken out: one gap in its lines, where it was
    for (const [tier, ds, t] of [["sv", "dis", 3000], ["sv", "des", 3000], ["bu", "dis", 7625], ["bu", "des", 7625]]) {
      const E = await load(), S = E[tier][ds], i = S.t.findIndex(x => x >= t), cut = {}; for (const [k, c] of Object.entries(S.cols)) if (k !== "etab" && S[k] && S[k].length === S.t.length * c) cut[k] = [...S[k].slice(0, i * c), ...S[k].slice((i + 1) * c)];
      for (const k in cut) S[k] = S[k].constructor.from(cut[k]);
      const F = craft(E.sv, E.bu), got = count(F, ["n", "vi", "ve", "ti", "te"], [[t - 30, t + 30]]), L = S.lasts, w = white(F, ds, t - 30, t + 30, 12000, false), h = holes(F, ds, t - 30, t + 30);
      ok(h.length === 1 && alike(w, h, 0.006), `MMS${n}, a record of ${ds} of ${L} s taken out: white ${say(w)}, not ${say(h)}`);
      ok(got.every(([, of, g]) => g === (of === ds ? 1 : 0)), `MMS${n}, a ${tier === "sv" ? "survey" : "burst"} record of ${ds} taken out: one gap in each of its lines: ${JSON.stringify(got)}`);
    }
  }
  console.log(fails ? `\n${fails} of ${passes + fails} checks FAILED` : `\nall ${passes} checks passed`); process.exit(fails ? 1 : 0);

  /** The packaged files of one craft, as loadCraft reads them where the page has no live source. */
  async function packaged(n) {
    const c = vm.createContext({ console, LIVE: false, window: {}, fetchBuf: async (f) => { const b = fs.readFileSync(path.join(TOP, "assets/data/hso", f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } });
    const load = vm.runInContext(`"use strict"; const SRC = null; ${span("  const unpack = ", "  const fetchBuf")}${line("const missed =")}${["lower", "cadence", "edges", "loadCraft"].map(f => fn(hso, f)).join("")}(loadCraft)`, c);
    return load({ m, craft: {}, bytes: 0 }, n);
  }
})().catch((e) => { console.log(`  FAIL ${e.stack}`); process.exit(1); });

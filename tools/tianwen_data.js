#!/usr/bin/env node
/* Writes assets/data/tianwen1/: Tianwen-1's orbit, derived from the Tianwen-1/MOMAG team's calibrated 1-Hz day files
   (TW1_MOMAG_MSO_01Hz_yyyyMMdd_2C_v*.dat; University of Science and Technology of China,
   https://space.ustc.edu.cn/dreams/tw1_momag/). A page cannot read those files: the server sends no CORS header, and it
   sends each 12.6 MB file whole. This tool reads only the first 64 kB of each day, about seven minutes of rows (256 kB
   where the positions begin only near the end of those 64 kB), turns
   the orbiter's MSO positions there into ecliptic J2000 about Mars's center (js/mars.js's MSO), and solves for the one
   orbit, flown under js/mars.js's forces (Mars's gravity field to degree and order 4, and the Sun), that passes through
   the positions of two days in a row. js/mars.js flies Tianwen-1 along it. The team asks every use of the data to
   acknowledge them and to cite Wang et al. 2023 (Earth Planet. Phys. 7, 1–13), Zou et al. 2023 (Sci. China Tech. Sci. 66, 2396–2405) and
   Wang et al. 2024 (JGR Space Phys. 129, e2023JA031757); every table carries that.

   node tools/tianwen_data.js [--cache DIR] [--minutes N] [--offline]
   The heads are kept in DIR (default: a folder in the system's temporary folder), so a run that stops can go on later;
   each run asks the archive for at most N minutes (default 9), two requests at a time, and the tables are written once
   every released day's head is in (--offline: from the heads there, no requests). Run it again after each quarterly
   release. What the year pages list, and which listed days' files arrive empty or are not MOMAG files, is kept in
   DIR/listing.json, and the longer reads in DIR/more/, so --offline knows them too. Files before 2023 give positions in
   Mars radii to three decimals (a 3.4 km grid): their own orbits fit 3389.2 km, so they are read with the 3389.5 km
   mean radius (the files from 2023 on, in km, fit 1.0000).

   What only whole files show stands in tools/tianwen_files.json, by hand: where the file of each day before a gap has its
   last position (the day's orbit ends there; its head cannot say it), and the days whose orbit is known to be more than
   10 km off the file's positions. When a release adds a last day, its end belongs there too; until then its orbit ends at
   the last position of its head. */
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), root = path.join(__dirname, "..");
(0, eval)(fs.readFileSync(path.join(root, "js/mars.js"), "utf8"));
const M = globalThis.Mars;
const BASE = "https://space.ustc.edu.cn/dreams/tw1_momag/", HEADERS = { "User-Agent": "Helios-dev-check" };
const HEAD_BYTES = 65536, MORE_BYTES = 262144, FIRST_YEAR = 2021, IN_FLIGHT = 2, GAP_MS = 2500, MIN_ROWS = 240, MAX_ROWS = 400, H = 60;
const DAY = 864e5, NEXT_MS = 30 * 3600e3;                 // a day's orbit runs to the next day's state if that is within 30 h
// a step in the positions, km/s², from the rows' own time tags: an orbit's is at most 0.004 (Mars's pull at periapsis),
// the steps where the tags slip by seconds 0.2 and more (all km-era heads, 2026-12-21)
const STEP_KMS2 = 0.02;
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const cache = arg("--cache", path.join(os.tmpdir(), "tianwen1-heads")), minutes = +arg("--minutes", 9), offline = process.argv.includes("--offline");
const out = path.join(root, "assets/data/tianwen1");
const WHOLE = JSON.parse(fs.readFileSync(path.join(__dirname, "tianwen_files.json"), "utf8"));
/** The entry of a day in one of tianwen_files.json's lists, or null; a line in the log where it was read from another
 *  version of the day's file than the one released now. */
function whole(list, day, version) {
  const x = WHOLE[list].find(e => e.day === day);
  if (x && x.version !== version) console.log(`${day}: tianwen_files.json's "${list}" was read from v${x.version}, the archive now has v${version}: read the whole file again`);
  return x || null;
}
const wait = (ms) => new Promise(r => setTimeout(r, ms)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** A year page's 1-Hz day files by yyyyMMdd. Where a day is listed twice, the later version wins (v03 < v03r01 <
 *  v03r02 < v04), as in Helios's TianwenMOMAG.parseListing. */
function listing(html) {
  const re = /TW1_MOMAG_MSO_01Hz_(\d{8})_2C_v(\d+)(?:r(\d+))?\.dat/g, best = {};
  for (let m; (m = re.exec(html));) {
    const rank = +m[2] * 1000 + (m[3] ? +m[3] : 0);
    if (!best[m[1]] || rank > best[m[1]].rank) best[m[1]] = { name: m[0], rank, version: m[0].slice(m[0].lastIndexOf("_v") + 2, -4) };
  }
  return best;
}

/** The first `bytes` of a day file; the rest is not asked for (the connection is closed: the server ignores Range).
 *  null: the day is listed but its file arrives empty; "bad": the answer is not a MOMAG day file. */
async function head(name, bytes = HEAD_BYTES) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 90e3);
  try {
    const r = await fetch(`${BASE}fetch.php?datafile=${encodeURIComponent(name)}`, { headers: HEADERS, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const reader = r.body.getReader(), parts = [];
    let n = 0;
    while (n < bytes) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; }
    await reader.cancel().catch(() => {});
    const buf = Buffer.concat(parts).subarray(0, bytes);
    if (n === 0) return null;                            // listed, but the server sends nothing (2026-04-24 to 06-30, read 2026-12-21)
    // e.g. the 94-byte "Sorry, the data you request does not exist!" page, sent for a version name it no longer holds
    if (!buf.subarray(0, 8).toString("latin1").startsWith("##File")) return "bad";
    return buf;
  } finally { clearTimeout(timer); ctl.abort(); }
}

/** A head's rows that have a position: Unix ms and the MSO position, in the unit its ##Columns line names (rm: Mars
 *  radii); end: the time of the head's last whole row. */
function rowsOf(text) {
  let rm = false, end = null;
  const t = [], r = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("#")) {
      if (line.startsWith("##Columns")) { const i = line.indexOf("Position_MSO"); rm = i >= 0 && line.slice(i, i + 40).includes("R_M"); }
      continue;
    }
    const c = line.trim().split(/\s+/);
    if (c.length < 12) continue;                         // the last row is cut short at 64 kB
    const ms = Date.parse(c[0]), p = [+c[5], +c[6], +c[7]];
    if (Number.isFinite(ms)) end = ms;
    if (!Number.isFinite(ms) || !p.every(Number.isFinite)) continue;
    t.push(ms); r.push(p);
  }
  return { t, r, rm, end };
}
/** A 64-kB head too short for a state, whose positions run to within 2 minutes of its last row: more of the file may
 *  hold the stretch (2021-12-13's positions begin at 00:05:02, 2022-03-26's at 00:06:07; the 64 kB end at 00:07:29). */
const wantsMore = (rows) => rows.t.length > 0 && rows.t.length < MIN_ROWS && rows.end - rows.t[rows.t.length - 1] <= 120e3;

/** Least squares of a polynomial of degree `deg` in u ∈ [−1, 1]: its coefficients, lowest first. */
function polyfit(u, y, deg) {
  const n = deg + 1, A = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (let k = 0; k < u.length; k++) {
    const p = [1]; for (let i = 1; i < n; i++) p.push(p[i - 1] * u[k]);
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += p[i] * p[j]; A[i][n] += p[i] * y[k]; }
  }
  for (let c = 0; c < n; c++) {                          // Gauss–Jordan with partial pivots
    let piv = c; for (let i = c + 1; i < n; i++) if (Math.abs(A[i][c]) > Math.abs(A[piv][c])) piv = i;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let i = 0; i < n; i++) if (i !== c) { const f = A[i][c] / A[c][c]; for (let j = c; j <= n; j++) A[i][j] -= f * A[c][j]; }
  }
  return A.map((row, i) => row[n] / row[i]);
}

/** One day's state: the first run of at least MIN_ROWS rows without a gap, up to MAX_ROWS, each position turned from
 *  MSO into ecliptic J2000 at its own time, and the orbit (under mars.js's forces) that fits them best; its state at the
 *  middle. It starts from a quintic in time per axis, and each round flies the orbit to the rows and takes out the
 *  straight-line part of what is left. An orbit has 6 unknowns where the quintics have 18, which matters for the coarse
 *  files before 2023. Returns { ms, s: [x, y, z km, vx, vy, vz km/s], rms_m, rows, lead }; lead: the rows before the
 *  stretch that join it with no gap of over a minute, { t, ecl } (ecliptic km). */
function stateOf(rows, scale) {
  // some days hold a few stale rows, or a step of 1–5 km where the time tags slip by seconds: such a step ends a stretch.
  // The velocities are taken over the rows' own time tags, so a tag 0.937 s after the last with the position following
  // it (2023-12-15 00:03:51) is no step. The coarse files cannot show a step.
  const stepAt = (i) => {
    if (rows.rm || i - a < 2) return false;
    const T = rows.t, d1 = (T[i] - T[i - 1]) / 1000, d0 = (T[i - 1] - T[i - 2]) / 1000;
    if (!(d1 > 0 && d0 > 0)) return true;
    return Math.hypot(...[0, 1, 2].map(c => (rows.r[i][c] - rows.r[i - 1][c]) / d1 - (rows.r[i - 1][c] - rows.r[i - 2][c]) / d0)) / ((d0 + d1) / 2) > STEP_KMS2;
  };
  let a = 0;
  for (let i = 1; i <= rows.t.length; i++) {
    if (i < rows.t.length && rows.t[i] - rows.t[i - 1] <= GAP_MS && !stepAt(i)) continue;
    if (i - a < MIN_ROWS) { a = i; continue; }
    const b = Math.min(i, a + MAX_ROWS), t = rows.t.slice(a, b), n = t.length, tc = Math.round((t[0] + t[n - 1]) / 2), half = (t[n - 1] - t[0]) / 2000;
    const u = t.map(x => (x - tc) / 1000 / half), ecl = rows.r.slice(a, b).map((p, k) => M.vectorOf(M.mso(t[k]), p.map(v => v * scale)));
    const c = [0, 1, 2].map(k => polyfit(u, ecl.map(e => e[k]), 5));
    let s = [...c.map(q => q[0]), ...c.map(q => q[1] / half)], res = null;
    // flown to 21 nodes across the stretch, a cubic Hermite between them giving the orbit at the rows
    const at = Array.from({ length: 21 }, (_, k) => tc + (k / 10 - 1) * half * 1000), dt = half / 10;
    const cubic = (f, j, x) => { const g = clamp((x + 1) * 10, 0, 20), m = Math.min(19, Math.floor(g)), w = g - m, A = f[m], B = f[m + 1];
      return (2 * w ** 3 - 3 * w * w + 1) * A[j] + (w ** 3 - 2 * w * w + w) * dt * A[j + 3] + (3 * w * w - 2 * w ** 3) * B[j] + (w ** 3 - w * w) * dt * B[j + 3]; };
    for (let it = 0; it < 5; it++) {
      const back = M.fly(s, tc, at.slice(0, 10).reverse(), H).reverse(), on = M.fly(s, tc, at.slice(10), H), f = back.concat(on);
      res = ecl.map((e, k) => e.map((v, j) => v - cubic(f, j, u[k])));
      const su2 = u.reduce((q, x) => q + x * x, 0), su = u.reduce((q, x) => q + x, 0), det = n * su2 - su * su, d = [];
      for (let j = 0; j < 3; j++) { const y = res.reduce((q, r) => q + r[j], 0), uy = res.reduce((q, r, k) => q + r[j] * u[k], 0); d[j] = (su2 * y - su * uy) / det; d[j + 3] = (n * uy - su * y) / det / half; }
      s = s.map((v, j) => v + d[j]);
      if (Math.hypot(...d.slice(0, 3)) < 1e-4 && Math.hypot(...d.slice(3)) < 1e-8) break;
    }
    const rms = Math.sqrt(res.reduce((q, r) => q + r[0] ** 2 + r[1] ** 2 + r[2] ** 2, 0) / (3 * n)) * 1000;
    let j = a; while (j > 0 && rows.t[j] - rows.t[j - 1] <= 60e3) j--;
    const lt = rows.t.slice(j, a), lead = { t: lt, ecl: rows.r.slice(j, a).map((p, k) => M.vectorOf(M.mso(lt[k]), p.map(v => v * scale))) };
    return { ms: tc, s, rms_m: rms, rows: n, first: t[0], lead, pts: { t: [...lt, ...t], ecl: [...lead.ecl, ...ecl] } };
  }
  return null;
}

/** Solves A x = b (n × n) by elimination with partial pivots. */
function solve(A, b) {
  const n = b.length, m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let i = c + 1; i < n; i++) if (Math.abs(m[i][c]) > Math.abs(m[piv][c])) piv = i;
    [m[c], m[piv]] = [m[piv], m[c]];
    for (let i = 0; i < n; i++) if (i !== c) { const f = m[i][c] / m[c][c]; for (let j = c; j <= n; j++) m[i][j] -= f * m[c][j]; }
  }
  return m.map((r, i) => r[n] / r[i]);
}
/** The state at x.ms whose flight best meets `pts`: [{ ms, s, sr, sv }], positions to sr km and velocities to sv km/s
 *  (sv null: the position alone). Gauss–Newton from x.s, the flight's derivatives by small steps. */
function orbitFit(x, pts) {
  const step = [1, 1, 1, 1e-4, 1e-4, 1e-4];
  const resid = (y) => pts.flatMap(p => { const e = p.ms === x.ms ? y : M.fly(y, x.ms, [p.ms], H)[0];
    return [0, 1, 2].map(k => (e[k] - p.s[k]) / p.sr).concat(p.sv ? [3, 4, 5].map(k => (e[k] - p.s[k]) / p.sv) : []); });
  let y = x.s.slice(), R = resid(y);
  for (let it = 0; it < 8; it++) {
    const J = step.map((h, k) => { const z = y.slice(); z[k] += h; return resid(z).map((v, i) => (v - R[i]) / h); });
    const N = J.map(p => J.map(q => p.reduce((t, v, i) => t + v * q[i], 0))), g = J.map(p => -p.reduce((t, v, i) => t + v * R[i], 0));
    const d = solve(N, g); y = y.map((v, i) => v + d[i]); R = resid(y);
    if (Math.max(...d.slice(0, 3).map(Math.abs)) < 1e-3 && Math.max(...d.slice(3).map(Math.abs)) < 1e-7) break;
  }
  return y;
}
/** The orbit through two days' states: positions to 0.1 km, velocities to 0.5 m/s before 2023 (the coarse files) and
 *  0.1 m/s from then on, which leaves room for the forces left out. dr: how far it misses a position, km. */
function orbitThrough(a, b) {
  const sv = a.rm || b.rm ? 5e-4 : 1e-4, y = orbitFit(a, [{ ...a, sr: 0.1, sv }, { ...b, sr: 0.1, sv }]), e = M.fly(y, a.ms, [b.ms], H)[0];
  const off = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]);
  return { s: y, end: e, dr: Math.max(off(e, b.s), off(y, a.s)) };
}

/** Sorted yyyyMMdd days as runs of consecutive days: [["2026-04-24", "2026-06-30"], …]. */
function spans(list) {
  const out = [], ms = (d) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6)), fmt = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
  for (const d of [...new Set(list)].sort()) {
    const last = out[out.length - 1];
    if (last && ms(d) - last.b === DAY) { last.b = ms(d); last.to = d; } else out.push({ b: ms(d), from: d, to: d });
  }
  return out.map(x => [fmt(x.from), fmt(x.to)]);
}

(async () => {
  fs.mkdirSync(cache, { recursive: true });
  const start = Date.now(), until = start + minutes * 60e3, LIST = path.join(cache, "listing.json"), MORE = path.join(cache, "more");
  // listing.json, written by each run that reads the year pages: { read, days: { yyyyMMdd: file name }, empty, bad }
  const kept = fs.existsSync(LIST) ? JSON.parse(fs.readFileSync(LIST, "utf8")) : null;
  let read = new Date().toISOString().slice(0, 10);
  const days = {}, empty = [], bad = [];                 // empty, bad: left out of the tables, and asked for again on the next run
  if (offline) {
    for (const n of fs.readdirSync(cache)) Object.assign(days, listing(n));
    if (kept) {
      for (const name of Object.values(kept.days || {})) for (const [d, v] of Object.entries(listing(name))) if (!days[d] || v.rank > days[d].rank) days[d] = v;
      empty.push(...(kept.empty || [])); bad.push(...(kept.bad || [])); read = kept.read || read;
    }
  } else for (let y = FIRST_YEAR; y <= new Date().getUTCFullYear(); y++) {
    const r = await fetch(`${BASE}?magdata=cal&sr=1&year=${y}`, { headers: HEADERS });
    if (!r.ok) throw new Error(`year ${y}: HTTP ${r.status}`);
    Object.assign(days, listing(await r.text()));
    await wait(1000);
  }
  const want = Object.keys(days).sort(), file = (d) => path.join(cache, days[d].name), have = (d) => fs.existsSync(file(d));
  const more = (d) => path.join(MORE, days[d].name), out1 = (d) => empty.includes(d) || bad.includes(d);
  const todo = offline ? [] : want.filter(d => !have(d));
  let asked = 0, failed = 0, inRow = 0;
  console.log(`${want.length} released days; ${todo.length} heads to read`);
  const worker = async () => {                           // a day that fails goes to the back; five in a row stop the run
    while (todo.length && Date.now() < until && inRow < 5) {
      const d = todo.shift();
      try {
        const h = await head(days[d].name);
        if (h === null) empty.push(d);
        else if (h === "bad") { bad.push(d); console.log(`${days[d].name}: the answer is not a MOMAG day file; left out`); }
        else fs.writeFileSync(file(d), h);
        asked++; inRow = 0; await wait(500);
      } catch (e) { failed++; inRow++; todo.push(d); console.log(`${days[d].name}: ${e.message}`); await wait(5000 * inRow); }
    }
  };
  await Promise.all(Array.from({ length: IN_FLIGHT }, worker));
  if (!offline) fs.writeFileSync(LIST, JSON.stringify({ read, days: Object.fromEntries(want.map(d => [d, days[d].name])), empty: empty.sort(), bad: bad.sort() }) + "\n");
  // heads whose positions begin near their end: up to MORE_BYTES of the file, one at a time (each ~13 MB file would come
  // whole otherwise)
  const short = want.filter(d => have(d) && !fs.existsSync(more(d))).filter(d => { const b = fs.readFileSync(file(d)); return b.length >= HEAD_BYTES && wantsMore(rowsOf(b.toString("latin1"))); });
  if (short.length) console.log(`${short.length} heads have positions only near their end: ${short.join(", ")}`);
  if (!offline) for (const d of short) {
    if (Date.now() >= until) break;
    try { const h = await head(days[d].name, MORE_BYTES); if (h && h !== "bad") { fs.mkdirSync(MORE, { recursive: true }); fs.writeFileSync(more(d), h); asked++; } }
    catch (e) { failed++; console.log(`${days[d].name} (${MORE_BYTES / 1024} kB): ${e.message}`); }
    await wait(1000);
  }
  const missing = want.filter(d => !have(d) && !out1(d));
  if (empty.length) console.log(`${empty.length} days the server lists but sends empty: ${spans(empty).map(x => x.join(" to ")).join(", ")}`);
  if (bad.length) console.log(`${bad.length} days the server answers with a page that is not a MOMAG file: ${bad.join(", ")}`);
  console.log(`read ${asked} heads (${failed} failed) in ${((Date.now() - start) / 60e3).toFixed(1)} min; ${missing.length} still to read`);
  if (missing.length) { console.log("run again to go on; the tables are written once every head is in"); return; }

  // every head is in: one state per day, then each day's orbit, then one file per year
  const st = [], noStart = [], unfit = [];
  for (const d of want.filter(have)) {
    const long = fs.existsSync(more(d)), rows = rowsOf(fs.readFileSync(long ? more(d) : file(d), "latin1")), x = stateOf(rows, rows.rm ? M.RM : 1);
    if (!x) { noStart.push(d); console.log(`${d}: no stretch of ${MIN_ROWS} rows with positions${long ? ` in ${MORE_BYTES / 1024} kB` : ""}; left out`); continue; }
    if (x.rms_m > (rows.rm ? 3000 : 50)) { unfit.push(d); console.log(`${d}: positions scatter ${x.rms_m.toFixed(0)} m about an orbit; left out`); continue; }
    st.push({ ...x, day: d, rm: rows.rm, version: days[d].version });
  }
  // before 2023 a day's seven minutes give its velocity only to ~1 m/s (positions on a 3.4 km grid), and two days'
  // positions cannot fix the orbit's plane when they lie half a turn apart: each such day's velocity comes from the orbit
  // through the day before's, its own and the day after's positions.
  const near = (p, q) => p && q && Math.abs(p.ms - q.ms) <= NEXT_MS;
  const better = st.map((x, i) => { const p = st[i - 1], q = st[i + 1]; if (!x.rm || !(near(p, x) || near(q, x))) return null;
    const y = orbitFit(x, [{ ...x, sr: 0.3, sv: 1e-3 }, ...(near(p, x) ? [{ ...p, sr: 3, sv: null }] : []), ...(near(q, x) ? [{ ...q, sr: 3, sv: null }] : [])]);
    return [...x.s.slice(0, 3), ...y.slice(3)]; });
  better.forEach((v, i) => { if (v) st[i].s = v; });
  // each day: the orbit through its state and the next day's. The last day before a gap goes on along the orbit before
  // it, to the last position in its file (tianwen_files.json) and no farther: what came after it is not known (on
  // 2024-12-19 the orbit was raised six hours after the file's last position). A maneuver within a day leaves that
  // day's orbit off at both ends: its velocity jumps against the day before's and the day after's orbit. Such a day (both jumps over JUMP_MS), or one whose orbit misses
  // a position by more than MISS_KM, is marked and not flown, unless the day before's orbit, flown on through it, meets
  // its state and the next day's within MISS_KM: then no maneuver took place. Of that orbit and the day's own, the one
  // that meets both days' positions better is flown, if within MISS_KM (2022-08-08: jumps of 3.02 and 3.52 m/s;
  // 2022-08-07's orbit meets the states within 3.7 km but 08-09's positions only within 5.7 km, its own within 2.8 km).
  const MISS_KM = 5, JUMP_MS = 3, rowsOut = [];
  for (let i = 0; i < st.length; i++) {
    const a = st[i], b = st[i + 1];
    if (b && b.ms - a.ms <= NEXT_MS) { const o = orbitThrough(a, b); rowsOut.push({ day: a.day, ms: a.ms, end: b.ms, s: o.s, e: o.end, miss: o.dr, version: a.version, rm: a.rm }); }
    else {
      const p = rowsOut[rowsOut.length - 1], on = p && p.e && p.end === a.ms, w = whole("ends", a.day, a.version), end = w ? Date.parse(w.last) : a.pts.t[a.pts.t.length - 1];
      if (!w) console.log(`${a.day}: a gap follows, and tianwen_files.json has no end for its file: its orbit ends with its head, at ${new Date(end).toISOString().slice(11, 19)}`);
      if (!(end > a.ms)) throw new Error(`${a.day}: its end in tianwen_files.json is before its first positions`);
      rowsOut.push({ day: a.day, ms: a.ms, end, s: on ? p.e : a.s, e: null, miss: null, version: a.version, rm: a.rm });
    }
  }
  const jump = rowsOut.map((x, i) => { const p = rowsOut[i - 1]; return p && p.e && p.end === x.ms && x.e ? 1000 * Math.hypot(x.s[3] - p.e[3], x.s[4] - p.e[4], x.s[5] - p.e[5]) : null; });
  rowsOut.forEach((x, i) => { const j = [jump[i], jump[i + 1]].filter(v => v != null); x.jumps = [jump[i] ?? null, jump[i + 1] ?? null];
    x.ok = !(x.miss > MISS_KM) && !(x.e && j.length && Math.min(...j) > JUMP_MS); });
  const gap = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]);
  rowsOut.forEach((x, i) => {
    const p = rowsOut[i - 1], b = st[i + 1];
    if (x.ok || !p || !p.ok || !p.e || p.end !== x.ms || !x.e || !b || x.end !== b.ms) return;
    const [here, there] = M.fly(p.s, p.ms, [x.ms, x.end], H), miss = Math.max(gap(here, st[i].s), gap(there, b.s));
    const pre = `${x.day}: misses ${x.miss.toFixed(1)} km, jumps ${x.jumps.map(v => v == null ? "–" : v.toFixed(2)).join(" and ")} m/s; ${p.day}'s orbit flown on meets its state and ${b.day}'s within ${miss.toFixed(1)} km`;
    if (miss > MISS_KM) { console.log(pre); return; }
    // the worst miss of an orbit (state y at ms) at both days' positions, km
    const T = [...st[i].pts.t, ...b.pts.t], E = [...st[i].pts.ecl, ...b.pts.ecl];
    const worst = (y, ms) => { const o = T.map((t, k) => [t, k]).sort((u, v) => u[0] - v[0]), f = M.fly(y, ms, o.map(u => u[0]), H);
      return Math.max(...o.map((u, k) => gap(f[k], E[u[1]]))); };
    const wc = worst(p.s, p.ms), wo = worst(x.s, x.ms), own = wo <= wc;
    console.log(`${pre}; at the positions it misses ${wc.toFixed(1)} km, the day's own ${wo.toFixed(1)} km${Math.min(wc, wo) <= MISS_KM ? `: flown on ${own ? "the day's own" : p.day + "'s"}` : ""}`);
    if (Math.min(wc, wo) > MISS_KM) return;
    if (own) { x.ok = true; return; }
    Object.assign(x, { s: here, e: there, miss, ok: true, carried: p.day });
    const q = rowsOut[i + 1];
    if (q && !q.e && q.ms === x.end) q.s = there;        // a day after it that carries the orbit on to a gap
  });
  // and a day after a marked one that carries its orbit on (a gap follows) is not flown either
  rowsOut.forEach((x, i) => { if (!x.e && i && !rowsOut[i - 1].ok && rowsOut[i - 1].end === x.ms) x.s = st[i].s; });
  // a day after a gap begins at its state, ~200 s into its first stretch: it is flown back to the earliest of the rows
  // before that which its orbit meets within MISS_KM, every row after it too (a stale first row is not), so the page
  // draws Tianwen-1 from the day's first positioned row
  let back = 0;
  rowsOut.forEach((x, i) => {
    const p = rowsOut[i - 1];
    if (!x.ok || (p && p.end === x.ms)) return;
    const L = st[i].lead, t = [...L.t, st[i].first].reverse(), e = [...L.ecl, null].reverse(), fl = M.fly(x.s, x.ms, t, H);
    let from = null;
    for (let k = 0; k < t.length; k++) { if (e[k] && gap(fl[k], e[k]) > MISS_KM) break; if (p && t[k] < p.end) break; from = t[k]; }
    if (from != null && from < x.ms - 1000) { x.from = from; back++; }
  });
  const off = rowsOut.filter(x => !x.ok);
  for (const x of off) console.log(`${x.day}: misses ${x.miss.toFixed(1)} km, jumps ${x.jumps.map(v => v == null ? "–" : v.toFixed(2)).join(" and ")} m/s: not flown`);
  for (const era of [true, false]) { const q = jump.filter((v, i) => v != null && rowsOut[i].rm === era).sort((x, y) => x - y);
    if (q.length) console.log(`${era ? "2021–22 (R_M)" : "2023 on (km)"}: day-to-day velocity jumps ${[0.5, 0.9, 0.95, 0.99].map(f => `${f * 100} % ${q[Math.floor(q.length * f)].toFixed(3)}`).join(", ")} m/s over ${q.length} days`); }
  fs.mkdirSync(out, { recursive: true });
  const years = [...new Set(rowsOut.map(s => +s.day.slice(0, 4)))], r2 = (v) => Math.round(v * 100) / 100, r7 = (v) => Math.round(v * 1e7) / 1e7;
  for (const y of years) {
    const mine = rowsOut.filter(s => +s.day.slice(0, 4) === y), t0 = mine[0].ms;
    fs.writeFileSync(path.join(out, `${y}.json`), JSON.stringify({
      note: "Derived for Helios Live from the Tianwen-1/MOMAG team's calibrated 1-Hz day files (University of Science and Technology of China, https://space.ustc.edu.cn/dreams/tw1_momag/): for each day, the orbit through the orbiter's positions at the start of that day and of the next. Not a product of the team. Uses of MOMAG data acknowledge the team and cite Wang et al. 2023 (Earth Planet. Phys. 7, 1-13), Zou et al. 2023 (Sci. China Tech. Sci. 66, 2396-2405) and Wang et al. 2024 (JGR Space Phys. 129, e2023JA031757).",
      frame: "ecliptic J2000 about Mars's center, km and km/s, fitted with js/mars.js's forces (60 s steps)", t0,
      t: mine.map(s => (s.ms - t0) / 1000), end: mine.map(s => (s.end - t0) / 1000), s: mine.flatMap(s => [...s.s.slice(0, 3).map(r2), ...s.s.slice(3).map(r7)]),
      ok: mine.map(s => (s.ok ? 1 : 0)), v: mine.map(s => s.version),
      // [row, s after t0]: the rows that begin before their state (the first after each gap)
      from: mine.flatMap((s, k) => (s.from != null ? [[k, (s.from - t0) / 1000]] : [])) }) + "\n");
  }
  const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
  const begin = (x) => x.from ?? x.ms, gaps = [];
  for (let i = 1; i < rowsOut.length; i++) if (rowsOut[i].ms - rowsOut[i - 1].ms > NEXT_MS) gaps.push([iso(rowsOut[i - 1].end), iso(begin(rowsOut[i]))]);
  // version: the tables' contents, in the page's addresses for them, so a refreshed table is not taken from a browser's
  // cache. Listed days with no orbit: noPositions (no stretch of MIN_ROWS positioned rows where the file starts), unfit
  // (positions that scatter about any orbit), empty (the file arrives empty), notServed (the answer is no MOMAG file).
  // Days in a gap and in none of these are not listed. last: the minute the last orbit ends in; lastDay: its day. off:
  // the days whose orbit is known to be more than 10 km from the file's positions, and by how many km at the most.
  const version = require("crypto").createHash("sha1").update(years.map(y => fs.readFileSync(path.join(out, `${y}.json`))).join("")).digest("hex").slice(0, 10);
  const L = rowsOut[rowsOut.length - 1].day, off10 = Object.fromEntries(rowsOut.map(x => [x.day, whole("off", x.day, x.version)]).filter(x => x[1]).map(([d, x]) => [d, Math.round(x.km)]));
  fs.writeFileSync(path.join(out, "index.json"), JSON.stringify({ first: iso(begin(rowsOut[0])), last: iso(Math.ceil(rowsOut[rowsOut.length - 1].end / 60e3) * 60e3), lastDay: `${L.slice(0, 4)}-${L.slice(4, 6)}-${L.slice(6)}`,
    years, days: rowsOut.length, version, orbitChanges: rowsOut.filter(s => !s.ok).map(s => s.day), noPositions: noStart, unfit, empty: spans(empty), notServed: spans(bad),
    off: off10, gaps, read, source: BASE }, null, 1) + "\n");
  const m = rowsOut.filter(s => s.miss != null && s.ok).map(s => s.miss).sort((x, y) => x - y);
  console.log(`wrote ${rowsOut.length} daily orbits (${off.length} days not flown, ${gaps.length} gaps, ${back} flown back to their first positions), ${years[0]}–${years[years.length - 1]}; the orbits miss their two days' positions by ${m[m.length >> 1].toFixed(2)} km at the median, ${m[Math.floor(m.length * 0.95)].toFixed(2)} km at 95 %`);
})().catch((e) => { console.error(e.message); process.exit(1); });

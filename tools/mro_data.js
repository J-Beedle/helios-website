#!/usr/bin/env node
/* Writes assets/data/mro/: JPL Horizons states of the Mars Reconnaissance Orbiter (−74) about Mars's center (500@499),
   ecliptic of J2000, km and km/s, TIME_TYPE=UT, geometric, every 6 hours. One file a year (YYYY.json, its first state at
   00:00 UT on 1 January, or at the start of the table, and its last at 00:00 UT on the next 1 January, so a moment is
   always between two states of one file), and index.json with the years, the table's ends, the day it was read, the day
   JPL's prediction starts and a digest of each year's file, which js/mars.js puts into the file's address.

   js/mars.js flies MRO between the states (Mars's gravity to degree 4 and the Sun). That is within 3 km of Horizons' own
   5-minute states on the seven days tools/mars_check.js holds. It says how well the page flies between the states it was
   given, not how well MRO's orbit is known.

   In Mars orbit, Horizons' MRO table starts with aerobraking (2006-03-10 22:06 TDB) and runs past the latest orbit fit, as
   far as MRO Navigation has planned: two weeks past the day of reading on 2026-12-21, four and a half months on 2026-12-25.
   What lies past the fit is a planning prediction, and Horizons renews it without a fixed day: 2026-12-21's was 23 km off
   2026-12-25's at its end, four weeks past its fit.

     node tools/mro_data.js --check      asks Horizons for the table's end, the day the prediction starts and a few states (two
                                         requests), and says whether the page's table is still the same. Exit code 0: the
                                         same, 3: something changed, 1: no answer. It writes nothing.
     node tools/mro_data.js              reads the table again: one request a year, three seconds apart, as Horizons answers a
                                         burst of requests with empty replies. The files are changed only when all of it is
                                         in and checked. Then read tools/mars_check.js's two predicted days again.
     node tools/mro_data.js --no-cutoff  the same, for a table for which Horizons names no prediction. Without this option such
                                         an answer stops the tool: the page would no longer know what is predicted.

   tools/mro_data_check.js tries both without the network. */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const DIR = path.join(__dirname, "..", "assets/data/mro"), FIRST = "2006-03-11 00:00", STEP_H = 6, STEP = STEP_H * 3600e3;
const QUERY = { COMMAND: "'-74'", EPHEM_TYPE: "VECTORS", CENTER: "'500@499'", REF_PLANE: "ECLIPTIC", VEC_TABLE: "2", OUT_UNITS: "KM-S", TIME_TYPE: "UT" };
const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " "), day = (ms) => iso(ms).slice(0, 10), utc = (s) => Date.parse(s.replace(" ", "T") + (s.length > 10 ? "Z" : "T00:00Z"));
const jdMs = (jd) => Math.round((jd - 2440587.5) * 86400) * 1000;
const wait = (ms) => new Promise(r => setTimeout(r, ms));

/** One answer of Horizons, as text: the states from start to stop (ms), every `step` ms. The only thing here that uses the network. */
async function horizons(start, stop, step = STEP) {
  const q = new URLSearchParams({ format: "text", ...QUERY, CSV_FORMAT: "YES", START_TIME: `'${iso(start)}'`, STOP_TIME: `'${iso(stop)}'`, STEP_SIZE: `'${step / 60e3} m'` });
  const r = await fetch(`https://ssd.jpl.nasa.gov/api/horizons.api?${q}`, { headers: { "User-Agent": "Helios-dev-check" } });
  if (!r.ok) throw new Error(`Horizons ${iso(start)}: HTTP ${r.status}`);
  return r.text();
}
const MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
/** The states of an answer, [{ t, s: [x, y, z, vx, vy, vz] }], or null where it holds none. An empty cell is no number. */
function rows(text) {
  const a = text.indexOf("$$SOE"), b = text.indexOf("$$EOE");
  if (a < 0 || b < 0) return null;
  return text.slice(a + 5, b).trim().split("\n").map(l => l.split(",").map(s => s.trim())).filter(c => c.length >= 8).map(c => ({ t: jdMs(+c[0]), s: c.slice(2, 8).map(v => (v === "" ? NaN : Number(v))) }));
}
/** The day the prediction starts (ms), or null where the answer names none. Every answer of Horizons for MRO has that line,
 *  whatever its moments: those kept from 2026-12-21 for 2006 to 2026 and those of 2026-12-25 do. */
function starts(text) {
  const p = /Trajectory after (\d{4})-([A-Za-z]{3})-(\d{2}) is a planning PREDICTION/.exec(text);
  return p && MON[p[2].toUpperCase()] !== undefined ? Date.UTC(+p[1], MON[p[2].toUpperCase()], +p[3]) : null;
}
/** Where Horizons' table ends (its "No ephemeris … after A.D. …" line for a moment well past it), as the last 6-hour state,
 *  and the day its prediction starts; ms both. */
function ends(text) {
  const m = /No ephemeris for target .* after A\.D\. (\d{4})-([A-Z]{3})-(\d{2}) (\d{2}):(\d{2})/.exec(text);
  if (!m) throw new Error("Horizons did not say where MRO's table ends");
  return { last: Math.floor(Date.UTC(+m[1], MON[m[2]], +m[3], +m[4], +m[5]) / STEP) * STEP, cut: starts(text) };
}
const PAST = [Date.UTC(2040, 0, 1), Date.UTC(2040, 0, 2)];
const digest = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16);

/** A table as its folder holds it: { index, first, last, cut (ms, or null), at(t): the state at t or null, years }. */
function readTable(dir) {
  const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")), years = {};
  for (const y of index.years) { const d = JSON.parse(fs.readFileSync(path.join(dir, `${y}.json`), "utf8")); years[y] = { t0: jdMs(d.jd0), step: d.step * 864e5, s: d.s }; }
  const at = (t) => { const y = new Date(t).getUTCFullYear(), Y = years[y] || years[y - 1]; if (!Y) return null; const i = (t - Y.t0) / Y.step; return Number.isInteger(i) && i >= 0 && 6 * i < Y.s.length ? Y.s.slice(6 * i, 6 * i + 6) : null; };
  return { index, first: utc(index.first), last: utc(index.last), cut: index.predictedAfter ? utc(index.predictedAfter) : null, at, years };
}
/** Throws, saying what, where a table that was written is not whole: a state off the 6-hour grid or missing, a number that
 *  is none, a year without its neighbor's state on 1 January, a prediction that starts outside the table. */
function verify(dir, noCutoff) {
  const T = readTable(dir), Y = T.index.years;
  Y.forEach((y, k) => {
    const d = T.years[y], a = Math.max(Date.UTC(y, 0, 1), T.first), b = Math.min(Date.UTC(y + 1, 0, 1), T.last);
    if (k && y !== Y[k - 1] + 1) throw new Error(`the year before ${y} is missing`);
    if (d.t0 !== a || d.step !== STEP || d.s.length !== 6 * ((b - a) / STEP + 1)) throw new Error(`${y}: the states are not every ${STEP_H} hours from ${iso(a)} to ${iso(b)}`);
    if (!d.s.every(Number.isFinite)) throw new Error(`${y}: a state is not a number`);
    if (k && T.years[y - 1].s.slice(-6).join() !== d.s.slice(0, 6).join()) throw new Error(`1 January ${y} differs between the files of ${y - 1} and ${y}`);
    if (T.index.digests[y] !== digest(fs.readFileSync(path.join(dir, `${y}.json`)))) throw new Error(`${y}: the digest is not the file's`);
  });
  if (!Y.length || !(T.at(T.first) && T.at(T.last))) throw new Error("the table does not reach from its first to its last state");
  if (T.cut === null ? !noCutoff : !(T.cut >= T.first && T.cut <= T.last)) throw new Error("the prediction does not start inside the table");
  return T;
}
/** How far table b's states are from table a's at the times both have, by what the state was and is: a list of lines. */
function moved(a, b) {
  const groups = { "fit in both": [], "predicted before, fit now": [], "predicted in both": [], "fit before, predicted now": [], "in tables without a start of the prediction": [] };
  for (let t = Math.max(a.first, b.first); t <= Math.min(a.last, b.last); t += STEP) {
    const p = a.at(t), q = b.at(t), was = t >= a.cut, is = t >= b.cut;
    if (p && q) groups[a.cut === null || b.cut === null ? "in tables without a start of the prediction" : was && is ? "predicted in both" : was ? "predicted before, fit now" : is ? "fit before, predicted now" : "fit in both"].push([Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), t]);
  }
  return Object.entries(groups).filter(([, g]) => g.length).map(([name, g]) => {
    g.sort((x, y) => x[0] - y[0]);
    const [far, t] = g[g.length - 1];
    return `${name}: ${g.length} states, ${g.filter(x => x[0] > 0).length} moved, median ${g[g.length >> 1][0].toFixed(3)} km, largest ${far.toFixed(3)} km${far > 0 ? ` (${iso(t)})` : ""}`;
  });
}
/** Swaps the folder `fresh` for `dir`. The old one is put back where that fails. What a run that was stopped while it
 *  removed the old one left of it goes first: `dir` is whole then. */
function swap(fresh, dir) {
  const old = `${dir}.old`;
  if (fs.existsSync(dir)) { fs.rmSync(old, { recursive: true, force: true }); fs.renameSync(dir, old); }
  try { fs.renameSync(fresh, dir); } catch (e) { if (fs.existsSync(old)) fs.renameSync(old, dir); throw e; }
  fs.rmSync(old, { recursive: true, force: true });
}
/** Reads the whole table again into `dir`. o: { ask (horizons), dir, pause(ms), log, now (ms), noCutoff }. */
async function build({ ask = horizons, dir = DIR, pause = wait, log = console.log, now = Date.now(), noCutoff = false } = {}) {
  const fresh = `${dir}.new`, old = `${dir}.old`;
  if (!fs.existsSync(dir) && fs.existsSync(old)) fs.renameSync(old, dir);   // an earlier run was stopped between the two halves of its swap
  const { last, cut } = ends(await ask(...PAST)), first = utc(FIRST);
  if (cut === null && !noCutoff) throw new Error("Horizons' answer does not say where the prediction starts. Nothing was changed. (--no-cutoff takes such a table.)");
  if (cut !== null && !(cut >= first && cut <= last)) throw new Error(`Horizons' prediction starts on ${day(cut)}, outside the table. Nothing was changed.`);
  try {
    fs.rmSync(fresh, { recursive: true, force: true }); fs.mkdirSync(fresh, { recursive: true });
    const years = [], digests = {};
    for (let y = new Date(first).getUTCFullYear(); Date.UTC(y, 0, 1) < last; y++) {
      const a = Math.max(Date.UTC(y, 0, 1), first), b = Math.min(Date.UTC(y + 1, 0, 1), last), want = (b - a) / STEP + 1;
      await pause(3000);
      let text = await ask(a, b), r = rows(text);
      if (!r || !r.length) { await pause(8000); text = await ask(a, b); r = rows(text); }
      if (!r || !r.length) throw new Error(`Horizons sent no table for ${y}`);
      const from = starts(text), named = (t) => (t === null ? "no start of the prediction" : `a prediction from ${day(t)} on`);
      if (from !== cut) throw new Error(`${y}: Horizons names ${named(from)}. Its first answer named ${named(cut)}.`);
      if (r.length !== want) throw new Error(`${y}: ${r.length} states, expected ${want}`);
      const off = r.findIndex((x, i) => x.t !== a + i * STEP), bad = r.findIndex(x => x.s.length !== 6 || !x.s.every(Number.isFinite));
      if (off >= 0) throw new Error(`${y}: state ${off + 1} is at ${iso(r[off].t)}, expected ${iso(a + off * STEP)}`);
      if (bad >= 0) throw new Error(`${y}: the state at ${iso(r[bad].t)} is not a number`);
      const file = JSON.stringify({ jd0: a / 864e5 + 2440587.5, step: STEP_H / 24, s: r.flatMap(x => x.s.map((v, i) => +v.toFixed(i < 3 ? 3 : 6))) });
      fs.writeFileSync(path.join(fresh, `${y}.json`), file);
      years.push(y); digests[y] = digest(file);
      log(`${y}: ${r.length} states, ${iso(a)} to ${iso(b)}`);
    }
    const read = day(now), predicted = cut === null ? null : day(cut);
    fs.writeFileSync(path.join(fresh, "index.json"), JSON.stringify({
      source: `JPL Horizons, read ${read}: state vectors of the Mars Reconnaissance Orbiter (-74) about Mars's center (500@499), ecliptic of J2000, km and km/s, TIME_TYPE=UT, geometric, every ${STEP_H} hours, from MRO Navigation's reconstructions${predicted ? `; after ${predicted} a planning prediction` : ""}. Written by tools/mro_data.js.`,
      query: { ...QUERY, STEP_SIZE: `'${STEP / 60e3} m'` }, first: iso(first), last: iso(last), predictedAfter: predicted, read, years, digests }, null, 1));
    const made = verify(fresh, noCutoff);
    if (fs.existsSync(path.join(dir, "index.json"))) for (const l of moved(readTable(dir), made)) log(l);
    swap(fresh, dir);
    log(`index: ${years.length} years, ${iso(first)} to ${iso(last)}, ${predicted ? `predicted from ${predicted} on` : "no start of a prediction"}`);
  } catch (e) { fs.rmSync(fresh, { recursive: true, force: true }); throw e; }
}
/** Asks Horizons for the table's end, the start of its prediction and a few states of it, and compares them with `dir`'s.
 *  → { same, changes: [sentences] }; nothing is written. o: { ask, dir, pause, log }. */
async function check({ ask = horizons, dir = DIR, pause = wait, log = console.log } = {}) {
  const T = readTable(dir), H = ends(await ask(...PAST)), changes = [];
  if (H.last !== T.last) changes.push(`The table ends at ${iso(H.last)}. The page's ends at ${iso(T.last)}.`);
  if (H.cut === null) changes.push("Horizons' answer does not say where the prediction starts.");
  else if (H.cut !== T.cut) changes.push(`The prediction starts on ${day(H.cut)}. In the page's table it starts on ${T.cut === null ? "no named day" : day(T.cut)}.`);
  // two states before the page's prediction starts, one at its start, and four or so after it, evenly to the end
  const end = Math.min(T.last, H.last), mid = T.cut ?? end - 30 * 864e5, step = Math.max(1, Math.floor((end - mid) / 4 / 864e5)) * 864e5;
  await pause(3000);
  const got = rows(await ask(mid - 2 * step, end, step));
  if (!got || !got.length) throw new Error("Horizons sent no states");
  const far = { fit: 0, predicted: 0 };
  for (const { t, s } of got) {
    const p = T.at(t), d = p ? Math.hypot(...[0, 1, 2].map(k => p[k] - s[k])) : NaN, kind = T.cut !== null && t >= T.cut ? "predicted" : "fit";
    if (!(d >= 0)) throw new Error(`the state at ${iso(t)} cannot be compared`);
    far[kind] = Math.max(far[kind], d);
  }
  // the page's states are rounded to the meter in each direction
  for (const [kind, what] of [["fit", "before the prediction"], ["predicted", "in the prediction"]]) if (far[kind] > 0.002) changes.push(`The states asked for ${what} moved by up to ${far[kind].toFixed(3)} km.`);
  if (!changes.length) log(`The same: the table ends at ${iso(T.last)}, ${T.cut === null ? "no start of a prediction is named" : `the prediction starts on ${day(T.cut)}`}, and ${got.length} states from ${iso(got[0].t)} to ${iso(got[got.length - 1].t)} are the page's.`);
  else for (const c of [...changes, "To read the table again: node tools/mro_data.js"]) log(c);
  return { same: !changes.length, changes };
}

if (require.main === module) {
  const args = process.argv.slice(2), odd = args.find(a => a !== "--check" && a !== "--no-cutoff");
  (odd ? Promise.reject(new Error(`${odd} is not an option. (--check, --no-cutoff)`)) : args.includes("--check") ? check().then(r => { process.exitCode = r.same ? 0 : 3; }) : build({ noCutoff: args.includes("--no-cutoff") }))
    .catch((e) => { console.error(e.message); process.exitCode = 1; });
}
module.exports = { build, check, rows, ends, digest, readTable, verify, moved };

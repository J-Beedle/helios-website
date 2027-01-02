#!/usr/bin/env node
/* Writes assets/data/mercury.json: JPL Horizons states about Mercury's center (500@199), ecliptic of J2000, km and km/s,
   TIME_TYPE=UT, geometric, at chosen instants. BepiColombo (−121: ESA's trajectory of its orbiter MPO, which carried
   JAXA's Mio until 2026-12-09 22:47 UTC; Horizons has none for Mio): each of its six flybys ±4 days, and from
   2026-11-01 to the end of Horizons' trajectory (2027-04-10 23:59 TDB). MESSENGER (−236, JHU/APL): its three
   flybys ±4 days (in orbit the page reads the PDS trajectory from AMDA).

   Horizons is asked for a state every 10 minutes across each stretch. js/mercury.js flies each kept state to the
   midpoints toward its neighbors (Mercury's mass, J2 and C22, and the Sun). The states are kept greedily: from each kept
   state, the next is the furthest one whose flight, with the first's, stays within TOL km of every 10-minute state
   between them. Maneuvers in the trajectory simply get states close together: while an engine burns, all of Horizons'
   10-minute states are kept, and between two of them the flight, which knows no thrust, is up to 3.2 km off. Elsewhere the
   flight is within 2.2 km of Horizons at any minute (6,266 instants 37 minutes apart, read 2027-01-01).

   Run: node tools/mercury_data.js (asks Horizons about 13 times, a few seconds apart; Horizons answers a burst of
   requests with empty replies). With --arrival it reads only BepiColombo's stretch from 2026-11-01 again (3 requests)
   and keeps the flybys of the file there is: that is what changes when ESA gives Horizons a new trajectory. After
   --saved come files with Horizons' answers to those requests, read in place of asking. */
"use strict";
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
(0, eval)(fs.readFileSync(path.join(root, "js/mercury.js"), "utf8"));
const M = globalThis.Mercury;
const TOL = 2;                                              // km
const STEP_MIN = 10, CHUNK_D = 54;                          // (7776 rows, 2 MB, 1.5 s)
const ARGS = process.argv.slice(2), ARRIVAL = ARGS.includes("--arrival"), SAVED = ARGS.includes("--saved") ? ARGS.slice(ARGS.indexOf("--saved") + 1).map(f => fs.readFileSync(f, "utf8")) : null;
const FILE = path.join(root, "assets/data/mercury.json"), today = new Date().toISOString().slice(0, 10);
const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** A reply's states, the day its trajectory stops being fitted to tracking, and the trajectory's name; null without a table. */
function read(text) {
  const i = text.indexOf("$$SOE"), j = text.indexOf("$$EOE");
  if (i < 0 || j < 0) return null;
  const fit = /Data fit through (\d{4}-[A-Za-z]{3}-\d{2})/.exec(text), file = /^ +(bc_mpo_\w+) /m.exec(text);
  const rows = text.slice(i + 5, j).trim().split("\n").map(l => l.split(",").map(s => s.trim())).map(c => ({ t: Math.round((+c[0] - 2440587.5) * 86400) * 1000, s: c.slice(2, 8).map(Number) }));
  if (rows.some(r => !Number.isFinite(r.t) || r.s.length !== 6 || !r.s.every(Number.isFinite))) throw new Error("Horizons: a row without six numbers");
  return { rows, fit: fit ? fit[1] : null, file: file ? file[1] : null };
}
async function states(cmd, a, b) {
  if (SAVED) {
    for (const text of SAVED) {
      const r = text.includes(`(${cmd})`) ? read(text) : null;
      if (r && r.rows[0].t <= a && r.rows[r.rows.length - 1].t >= b) { r.rows = r.rows.filter(x => x.t >= a && x.t <= b); return r; }
    }
    throw new Error(`no saved answer for ${cmd} from ${iso(a)} to ${iso(b)}`);
  }
  const q = new URLSearchParams({ format: "text", COMMAND: `'${cmd}'`, EPHEM_TYPE: "VECTORS", CENTER: "'500@199'", REF_PLANE: "ECLIPTIC",
    VEC_TABLE: "2", OUT_UNITS: "KM-S", CSV_FORMAT: "YES", TIME_TYPE: "UT", START_TIME: `'${iso(a)}'`, STOP_TIME: `'${iso(b)}'`, STEP_SIZE: `'${STEP_MIN} m'` });
  for (let k = 0; k < 4; k++) {
    const r = await fetch(`https://ssd.jpl.nasa.gov/api/horizons.api?${q}`, { headers: { "User-Agent": "Helios-dev-check" } });
    const got = r.ok ? read(await r.text()) : null;
    if (got) return got;
    await sleep(5000);
  }
  throw new Error(`Horizons: no table for ${iso(a)} to ${iso(b)}`);
}
/** Every 10-minute state over [a, b], in requests of CHUNK_D days. */
async function fine(cmd, a, b) {
  const out = [];
  let fit = null, file = null;
  for (let t = a; t <= b; t += CHUNK_D * 864e5) {
    const e = Math.min(b, t + CHUNK_D * 864e5 - STEP_MIN * 60e3);
    const r = await states(cmd, t, e);
    fit = r.fit || fit; file = r.file || file;
    for (const x of r.rows) if (!out.length || x.t > out[out.length - 1].t) out.push(x);
    if (!SAVED) await sleep(3000);
  }
  for (let k = 1; k < out.length; k++) if (out[k].t - out[k - 1].t !== STEP_MIN * 60e3) throw new Error(`Horizons: a gap after ${iso(out[k - 1].t)}`);
  return { rows: out, fit, file };
}
/** The worst distance (km) between the page's flight from states i and j and every 10-minute state between them. */
function worst(F, i, j) {
  const seg = { t: [F[i].t, F[j].t], s: F[i].s.concat(F[j].s) }, G = M.spin(F[i].t);
  const K = M.trackOf(seg, F[i].t, F[j].t, G);
  let w = 0, a = 0;
  for (let m = i + 1; m < j; m++) {
    const t = F[m].t;
    while (a + 1 < K.length && K[a + 1].t <= t) a++;
    const b = Math.min(a + 1, K.length - 1), dt = (K[b].t - K[a].t) / 1000;
    const u = dt > 0 ? (t - K[a].t) / 1000 / dt : 0, p0 = K[a].r, v0 = K[a].v, p1 = K[b].r, v1 = K[b].v;
    const u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    const r = [0, 1, 2].map(k => h00 * p0[k] + h10 * dt * v0[k] + h01 * p1[k] + h11 * dt * v1[k]);
    w = Math.max(w, Math.hypot(r[0] - F[m].s[0], r[1] - F[m].s[1], r[2] - F[m].s[2]));
  }
  return w;
}
/** Does an engine burn between states i and i + 1: does the flight, which knows no thrust, miss the second by more than TOL? */
function burns(F, i) {
  const y = M.fly(F[i].s, F[i].t, F[i + 1].t, M.spin(F[i].t));
  return Math.hypot(y[0] - F[i + 1].s[0], y[1] - F[i + 1].s[1], y[2] - F[i + 1].s[2]) > TOL;
}
/** The kept states' indices. Both ends of a step in which an engine burns are kept: a longer flight across it can be right at
 *  every 10-minute state and 5 km off between them, where the flight from one side gives way to the flight from the other. */
function choose(F) {
  const keep = [0];
  let i = 0, burn = 0;                                     // burn: the next step with an engine burning, or the last state
  while (i < F.length - 1) {
    while (burn < F.length - 1 && (burn < i || !burns(F, burn))) burn++;
    if (burn === i) { keep.push(++i); continue; }
    let good = i + 1, bad = null, step = 1;
    while (true) {                                         // double until the error passes TOL, then halve back
      const j = Math.min(burn, i + step);
      if (worst(F, i, j) <= TOL) { good = j; if (j === burn) break; step *= 2; } else { bad = j; break; }
    }
    if (bad !== null) while (bad - good > 1) { const m = (good + bad) >> 1; if (worst(F, i, m) <= TOL) good = m; else bad = m; }
    keep.push(good); i = good;
  }
  return keep;
}
/** The states of each stretch, chosen. */
async function segmentsOf(key, cmd, stretches) {
  const segs = [];
  let fit = null, file = null, total = 0, worstKm = 0;
  for (const [a, b] of stretches) {
    const { rows, fit: f, file: n } = await fine(cmd, a, b);
    fit = f || fit; file = n || file;
    const k = choose(rows);
    let w = 0;
    for (let n = 1; n < k.length; n++) w = Math.max(w, worst(rows, k[n - 1], k[n]));
    worstKm = Math.max(worstKm, w);
    total += k.length;
    segs.push({ a: rows[0].t, b: rows[rows.length - 1].t, t: k.map(n => rows[n].t), s: k.flatMap(n => rows[n].s.map((v, c) => +v.toFixed(c < 3 ? 3 : 6))) });
    console.log(`${key} ${iso(a)} to ${iso(b)}: ${rows.length} states from Horizons, ${k.length} kept, worst ${w.toFixed(2)} km`);
  }
  return { segs, fit: fit ? new Date(Date.parse(fit.replace(/-([A-Za-z]{3})-/, " $1 ") + " UTC")).toISOString().slice(0, 10) : null, file, total, worstKm };
}
(async () => {
  const stretches = (windows) => windows.map(([a, b]) => [Math.floor(a / 600e3) * 600e3, Math.min(Math.floor(b / 600e3) * 600e3, Date.UTC(2027, 3, 10, 23, 50))]);
  const fitted = (r) => `target -121 (ESA's trajectory of its orbiter MPO${r.file ? `, ${r.file}` : ""}${r.fit ? `, fit to tracking through ${r.fit} and predicted after` : ""}), ${r.total} states, worst ${r.worstKm.toFixed(2)} km`;
  const out = { source: "", bepi: null, messenger: null }, notes = [], bepi = stretches(M.BEPI_WINDOWS);
  if (ARRIVAL) {                                            // BepiColombo's last stretch alone; the flybys stay as they are in the file
    const had = JSON.parse(fs.readFileSync(FILE, "utf8")), count = (segs) => segs.reduce((n, s) => n + s.t.length, 0), flybys = had.bepi.segs.slice(0, -1);
    if (had.bepi.segs.length !== bepi.length) throw new Error("the file has other stretches: run without --arrival");
    const since = /flybys read (\d{4}-\d\d-\d\d)/.exec(had.source) || /read (\d{4}-\d\d-\d\d)/.exec(had.source);
    const r = await segmentsOf("bepi", "-121", bepi.slice(-1));
    out.bepi = { fit: r.fit, segs: flybys.concat(r.segs) }; out.messenger = had.messenger;
    notes.push(`bepi from ${iso(bepi[bepi.length - 1][0]).slice(0, 10)}: read ${today}, ${fitted(r)}`, `flybys read ${since[1]}: bepi's six, ${count(flybys)} states, and messenger's three (target -236, JHU/APL), ${count(had.messenger.segs)} states, within ${TOL} km`);
  } else {
    const r = await segmentsOf("bepi", "-121", bepi), m = await segmentsOf("messenger", "-236", stretches(M.MES_WINDOWS));
    out.bepi = { fit: r.fit, segs: r.segs }; out.messenger = { fit: null, segs: m.segs };
    notes.push(`read ${today}`, `bepi: ${fitted(r)}`, `messenger: target -236 (JHU/APL), its three flybys, ${m.total} states, worst ${m.worstKm.toFixed(2)} km`);
  }
  if (!out.bepi.fit) throw new Error("Horizons does not say through which day BepiColombo's trajectory is fitted: read its header before the page calls it measured");
  out.source = `JPL Horizons: states about Mercury's center (500@199), ecliptic of J2000, km and km/s, TIME_TYPE=UT, geometric. Each segment holds states at the listed UT milliseconds, chosen from Horizons' 10-minute states so that js/mercury.js's flight between them stays within ${TOL} km of every one. ${notes.join("; ")}.`;
  fs.writeFileSync(FILE, JSON.stringify(out));
  console.log(out.source);
})().catch((e) => { console.error(e.message); process.exit(1); });

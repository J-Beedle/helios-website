#!/usr/bin/env node
/* Writes assets/data/mercury.json: JPL Horizons states about Mercury's center (500@199), ecliptic of J2000, km and km/s,
   TIME_TYPE=UT, geometric, at chosen instants. BepiColombo (−121, ESA's MPO trajectory): each of its six flybys ±4 days,
   and from 2026-11-01 to the end of Horizons' trajectory (2027-04-10 23:59). MESSENGER (−236, JHU/APL): its three
   flybys ±4 days (in orbit the page reads the PDS trajectory from AMDA).

   Horizons is asked for a state every 10 minutes across each stretch. js/mercury.js flies each kept state to the
   midpoints toward its neighbors (Mercury's mass, J2 and C22, and the Sun). The states are kept greedily: from each kept
   state, the next is the furthest one whose flight, with the first's, stays within TOL km of every 10-minute state
   between them. Maneuvers in the trajectory simply get states close together.

   Run: node tools/mercury_data.js (asks Horizons about 20 times, a few seconds apart; Horizons answers a burst of
   requests with empty replies). */
"use strict";
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
(0, eval)(fs.readFileSync(path.join(root, "js/mercury.js"), "utf8"));
const M = globalThis.Mercury;
const TOL = 2;                                              // km
const STEP_MIN = 10, CHUNK_D = 20;
const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function states(cmd, a, b) {
  const q = new URLSearchParams({ format: "text", COMMAND: `'${cmd}'`, EPHEM_TYPE: "VECTORS", CENTER: "'500@199'", REF_PLANE: "ECLIPTIC",
    VEC_TABLE: "2", OUT_UNITS: "KM-S", CSV_FORMAT: "YES", TIME_TYPE: "UT", START_TIME: `'${iso(a)}'`, STOP_TIME: `'${iso(b)}'`, STEP_SIZE: `'${STEP_MIN} m'` });
  for (let k = 0; k < 4; k++) {
    const r = await fetch(`https://ssd.jpl.nasa.gov/api/horizons.api?${q}`);
    const text = r.ok ? await r.text() : "", i = text.indexOf("$$SOE"), j = text.indexOf("$$EOE");
    if (i >= 0 && j >= 0) {
      const fit = /Data fit through (\d{4}-[A-Za-z]{3}-\d{2})/.exec(text);
      const rows = text.slice(i + 5, j).trim().split("\n").map(l => l.split(",").map(s => s.trim())).map(c => ({ t: Math.round((+c[0] - 2440587.5) * 86400) * 1000, s: c.slice(2, 8).map(Number) }));
      return { rows, fit: fit ? fit[1] : null };
    }
    await sleep(5000);
  }
  throw new Error(`Horizons: no table for ${iso(a)} to ${iso(b)}`);
}
/** Every 10-minute state over [a, b], in requests of CHUNK_D days. */
async function fine(cmd, a, b) {
  const out = [];
  let fit = null;
  for (let t = a; t <= b; t += CHUNK_D * 864e5) {
    const e = Math.min(b, t + CHUNK_D * 864e5 - STEP_MIN * 60e3);
    const r = await states(cmd, t, e);
    fit = r.fit || fit;
    for (const x of r.rows) if (!out.length || x.t > out[out.length - 1].t) out.push(x);
    await sleep(3000);
  }
  return { rows: out, fit };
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
/** The kept states' indices. */
function choose(F) {
  const keep = [0];
  let i = 0;
  while (i < F.length - 1) {
    let good = i + 1, bad = null, step = 1;
    while (true) {                                         // double until the error passes TOL, then halve back
      const j = Math.min(F.length - 1, i + step);
      if (worst(F, i, j) <= TOL) { good = j; if (j === F.length - 1) break; step *= 2; } else { bad = j; break; }
    }
    if (bad !== null) while (bad - good > 1) { const m = (good + bad) >> 1; if (worst(F, i, m) <= TOL) good = m; else bad = m; }
    keep.push(good); i = good;
  }
  return keep;
}
(async () => {
  const out = { source: "", bepi: null, messenger: null }, notes = [];
  for (const [key, cmd, windows] of [["bepi", "-121", M.BEPI_WINDOWS], ["messenger", "-236", M.MES_WINDOWS]]) {
    const stretches = windows.map(([a, b]) => [Math.floor(a / 600e3) * 600e3, Math.min(Math.floor(b / 600e3) * 600e3, Date.UTC(2027, 3, 10, 23, 50))]);
    const segs = [];
    let fit = null, total = 0, worstKm = 0;
    for (const [a, b] of stretches) {
      const { rows, fit: f } = await fine(cmd, a, b);
      fit = f || fit;
      const k = choose(rows);
      let w = 0;
      for (let n = 1; n < k.length; n++) w = Math.max(w, worst(rows, k[n - 1], k[n]));
      worstKm = Math.max(worstKm, w);
      total += k.length;
      segs.push({ a: rows[0].t, b: rows[rows.length - 1].t, t: k.map(n => rows[n].t), s: k.flatMap(n => rows[n].s.map((v, c) => +v.toFixed(c < 3 ? 3 : 6))) });
      console.log(`${key} ${iso(a)} to ${iso(b)}: ${rows.length} states from Horizons, ${k.length} kept, worst ${w.toFixed(2)} km`);
    }
    const fitIso = key === "bepi" && fit ? new Date(Date.parse(fit.replace(/-([A-Za-z]{3})-/, " $1 ") + " UTC")).toISOString().slice(0, 10) : null;
    out[key] = { fit: fitIso, segs };
    notes.push(key === "bepi" ? `bepi: target -121 (ESA's MPO trajectory${fitIso ? `, fit to tracking through ${fitIso} and predicted after` : ""}), ${total} states, worst ${worstKm.toFixed(2)} km`
      : `messenger: target -236 (JHU/APL), its three flybys, ${total} states, worst ${worstKm.toFixed(2)} km`);
  }
  out.source = `JPL Horizons, read ${new Date().toISOString().slice(0, 10)}: states about Mercury's center (500@199), ecliptic of J2000, km and km/s, TIME_TYPE=UT, geometric. Each segment holds states at the listed UT milliseconds, chosen from Horizons' 10-minute states so that js/mercury.js's flight between them stays within ${TOL} km of every one. ${notes.join("; ")}.`;
  fs.writeFileSync(path.join(root, "assets/data/mercury.json"), JSON.stringify(out));
  console.log(out.source);
})().catch((e) => { console.error(e.message); process.exit(1); });

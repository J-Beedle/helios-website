#!/usr/bin/env node
/* Writes assets/data/mro/: JPL Horizons states of the Mars Reconnaissance Orbiter (−74) about Mars's center (500@499),
   ecliptic of J2000, km and km/s, TIME_TYPE=UT, geometric, every 6 hours. One file a year (YYYY.json, its first state at
   00:00 UT on 1 January, or at the start of the table, and its last at 00:00 UT on the next 1 January, so a moment is
   always between two states of one file), and index.json with the years and the table's ends. js/mars.js flies MRO
   between them (Mars's gravity to degree 4 and the Sun: within 3 km of Horizons' 5-minute states on the seven days
   tools/mars_check.js holds). In Mars orbit, Horizons' MRO table starts with aerobraking (2006-03-10 22:06 TDB) and runs
   past the latest orbit fit, as far as MRO Navigation has planned: two weeks past the day of reading on 2026-12-21, four
   and a half months on 2026-12-25. What lies past the fit is a planning prediction and drifts: 2026-12-21's was 23 km off
   2026-12-25's at its end, four weeks past its fit. So run this again each month (node tools/mro_data.js; it asks
   Horizons once a year of the table, three seconds apart, as Horizons answers a burst of requests with empty replies),
   then read tools/mars_check.js's two predicted days again. */
"use strict";
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
const FIRST = "2006-03-11 00:00", STEP_H = 6;
const dir = path.join(root, "assets/data/mro");

async function ask(start, stop) {
  const q = new URLSearchParams({ format: "text", COMMAND: "'-74'", EPHEM_TYPE: "VECTORS", CENTER: "'500@499'", REF_PLANE: "ECLIPTIC",
    VEC_TABLE: "2", OUT_UNITS: "KM-S", CSV_FORMAT: "YES", TIME_TYPE: "UT", START_TIME: `'${start}'`, STOP_TIME: `'${stop}'`, STEP_SIZE: `'${STEP_H * 60} m'` });
  const r = await fetch(`https://ssd.jpl.nasa.gov/api/horizons.api?${q}`, { headers: { "User-Agent": "Helios-dev-check" } });
  if (!r.ok) throw new Error(`Horizons ${start}: HTTP ${r.status}`);
  return r.text();
}
const rows = (text) => {
  const a = text.indexOf("$$SOE"), b = text.indexOf("$$EOE");
  if (a < 0 || b < 0) return null;
  return text.slice(a + 5, b).trim().split("\n").map(l => l.split(",").map(s => s.trim())).filter(c => c.length >= 8).map(c => ({ jd: +c[0], s: c.slice(2, 8).map(Number) }));
};
const wait = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  // where Horizons' table ends: its "No ephemeris … after A.D. …" line for a moment well past it
  const probe = await ask("2040-01-01", "2040-01-02");
  const m = /No ephemeris for target .* after A\.D\. (\d{4})-([A-Z]{3})-(\d{2}) (\d{2}):(\d{2})/.exec(probe);
  if (!m) throw new Error("Horizons did not say where MRO's table ends");
  const MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
  const endMs = Math.floor(Date.UTC(+m[1], MON[m[2]], +m[3], +m[4], +m[5]) / (STEP_H * 3600e3)) * STEP_H * 3600e3;
  const pred = /Trajectory after (\d{4})-([A-Za-z]{3})-(\d{2}) is a planning PREDICTION/.exec(probe);
  const predicted = pred ? new Date(Date.UTC(+pred[1], MON[pred[2].toUpperCase()], +pred[3])).toISOString().slice(0, 10) : null;
  const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
  fs.mkdirSync(dir, { recursive: true });
  const years = [], read = new Date().toISOString().slice(0, 10);
  const firstMs = Date.parse(FIRST.replace(" ", "T") + "Z");
  for (let y = 2006; Date.UTC(y, 0, 1) < endMs; y++) {
    const a = Math.max(Date.UTC(y, 0, 1), firstMs), b = Math.min(Date.UTC(y + 1, 0, 1), endMs);
    await wait(3000);
    let r = rows(await ask(iso(a), iso(b)));
    if (!r || !r.length) { await wait(8000); r = rows(await ask(iso(a), iso(b))); }
    if (!r || !r.length) throw new Error(`Horizons sent no table for ${y}`);
    const want = Math.round((b - a) / (STEP_H * 3600e3)) + 1;
    if (r.length !== want) throw new Error(`${y}: ${r.length} states, expected ${want}`);
    const pack = r.flatMap(x => x.s.map((v, i) => +v.toFixed(i < 3 ? 3 : 6)));
    fs.writeFileSync(path.join(dir, `${y}.json`), JSON.stringify({ jd0: r[0].jd, step: STEP_H / 24, s: pack }));
    years.push(y);
    console.log(`${y}: ${r.length} states, ${iso(a)} to ${iso(b)}`);
  }
  const index = {
    source: `JPL Horizons, read ${read}: state vectors of the Mars Reconnaissance Orbiter (-74) about Mars's center (500@499), ecliptic of J2000, km and km/s, TIME_TYPE=UT, geometric, every ${STEP_H} hours, from MRO Navigation's reconstructions${predicted ? `; after ${predicted} a planning prediction` : ""}. Written by tools/mro_data.js.`,
    query: { COMMAND: "'-74'", EPHEM_TYPE: "VECTORS", CENTER: "'500@499'", REF_PLANE: "ECLIPTIC", VEC_TABLE: "2", OUT_UNITS: "KM-S", TIME_TYPE: "UT", STEP_SIZE: `'${STEP_H * 60} m'` },
    first: iso(firstMs), last: iso(endMs), predictedAfter: predicted, years,
  };
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify(index, null, 1));
  console.log(`index: ${years.length} years, ${index.first} to ${index.last}, predicted after ${predicted}`);
})().catch((e) => { console.error(e.message); process.exit(1); });

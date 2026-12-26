#!/usr/bin/env node
/* Writes assets/data/mars.json: JPL Horizons states of Phobos (401) and Deimos (402) about Mars's center (500@499),
   ecliptic of J2000, km and km/s, TIME_TYPE=UT, geometric, every 4 days from 2015-01-01 to 2030-01-01. js/mars.js flies
   the moons between them (Mars's gravity field to degree and order 4, and the Sun). Run: node tools/mars_data.js
   (asks Horizons twice, a few seconds apart; Horizons answers a burst of requests with empty replies). */
"use strict";
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
const START = "2015-01-01", STOP = "2030-01-01", STEP = 4;

async function states(target) {
  const q = new URLSearchParams({ format: "text", COMMAND: `'${target}'`, EPHEM_TYPE: "VECTORS", CENTER: "'500@499'", REF_PLANE: "ECLIPTIC",
    VEC_TABLE: "2", OUT_UNITS: "KM-S", CSV_FORMAT: "YES", TIME_TYPE: "UT", START_TIME: `'${START}'`, STOP_TIME: `'${STOP}'`, STEP_SIZE: `'${STEP} d'` });
  const r = await fetch(`https://ssd.jpl.nasa.gov/api/horizons.api?${q}`);
  if (!r.ok) throw new Error(`Horizons ${target}: HTTP ${r.status}`);
  const text = await r.text(), a = text.indexOf("$$SOE"), b = text.indexOf("$$EOE");
  if (a < 0 || b < 0) throw new Error(`Horizons ${target}: no table`);
  return text.slice(a + 5, b).trim().split("\n").map(l => l.split(",").map(s => s.trim())).map(c => ({ jd: +c[0], s: c.slice(2, 8).map(Number) }));
}
(async () => {
  const phobos = await states("401");
  await new Promise(r => setTimeout(r, 3000));
  const deimos = await states("402");
  if (phobos.length !== deimos.length || phobos.some((p, i) => p.jd !== deimos[i].jd)) throw new Error("the two tables do not line up");
  const pack = (rows) => rows.flatMap(r => r.s.map((v, i) => +v.toFixed(i < 3 ? 3 : 6)));
  const out = {
    source: `JPL Horizons, read ${new Date().toISOString().slice(0, 10)}: state vectors about Mars's center (500@499), ecliptic of J2000, km and km/s, TIME_TYPE=UT, geometric. moons: targets 401 (Phobos) and 402 (Deimos), ephemeris mar099, every ${STEP} days from jd0 (UT Julian date).`,
    moons: { jd0: phobos[0].jd, step: STEP, phobos: pack(phobos), deimos: pack(deimos) },
  };
  fs.writeFileSync(path.join(root, "assets/data/mars.json"), JSON.stringify(out));
  console.log(`${phobos.length} states each, ${START} to ${STOP}`);
})().catch((e) => { console.error(e.message); process.exit(1); });

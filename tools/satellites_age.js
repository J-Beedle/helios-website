/* How far a satellite's mark is from the satellite as its orbit data grow older: an older table of CelesTrak's against a newer one of the same group. Each satellite's place at
 * the date of its newer data is computed from both; the newer one, at its own date, is taken as where it was (good to about a kilometer).
 *
 *   node tools/satellites_age.js old.csv new.csv [more pairs]        no network. "About the data" (app.html) gives computed numbers until this has measured some.
 */
"use strict";
const fs = require("fs"), M = require("../js/sgp4.js"), f = process.argv.slice(2);
if (!f.length || f.length % 2) { console.log("node tools/satellites_age.js old.csv new.csv [more pairs]"); process.exit(1); }
const BINS = [[0.25, 0.75], [0.75, 1.5], [1.5, 2.5], [2.5, 4], [4, 7]];
for (let i = 0; i < f.length; i += 2) {
  const was = new Map(M.parse(fs.readFileSync(f[i], "utf8")).map(e => [e.id, e])), rows = [];
  for (const e of M.parse(fs.readFileSync(f[i + 1], "utf8"))) {
    const old = was.get(e.id), days = old ? (e.epoch - old.epoch) / 864e5 : 0; if (days < 0.25) continue;
    const a = M.start(old), b = M.start(e); if (!a || !b) continue; const p = M.at(a, days * 1440, new Float64Array(6)), q = M.at(b, 0, new Float64Array(6)); if (p && q) rows.push([days, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])]);
  }
  console.log(`${f[i + 1]}: ${rows.length} satellites with older data in ${f[i]}`);
  for (const [lo, hi] of BINS) { const d = rows.filter(r => r[0] >= lo && r[0] < hi).map(r => r[1]).sort((x, y) => x - y); if (d.length) console.log(`  ${lo} to ${hi} days: ${d.length} satellites, median ${d[d.length >> 1].toFixed(1)} km, nine in ten within ${d[Math.min(d.length - 1, Math.floor(0.9 * d.length))].toFixed(1)} km, farthest ${d[d.length - 1].toFixed(0)} km`); }
}

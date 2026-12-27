#!/usr/bin/env node
/* Adds the ground cameras and the field lines above them to assets/data/home-orbits.json (after tools/home_orbits.py).
 *   node tools/home_lines.js
 * cams: every site of assets/data/live/asi-sites.json with a camera in December 2026: [latitude, longitude, network].
 * lines: from ten of them, IGRF-14 plus T89 at Kp 2 on 2026-12-22 02:00 UT, traced by the page's own js/fieldlines.js,
 * in the Earth-fixed frame [Earth radii], thinned to what a curve needs. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const ctx = { window: {}, Math, Float64Array, Date, Object, isFinite, Array }; ctx.self = ctx.window; vm.createContext(ctx);
vm.runInContext(read("js/igrf14.js"), ctx); vm.runInContext(read("js/fieldlines.js"), ctx);
const FL = ctx.window.FieldLines, MS = Date.UTC(2026, 11, 22, 2, 0), D = Math.PI / 180;
// the Earth-fixed frame in GSE (the Almanac's low-precision Sun; IAU 1982 sidereal time)
const n = MS / 864e5 + 2440587.5 - 2451545, g = (357.528 + 0.9856003 * n) * D, lam = (280.460 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D, eps = (23.439 - 4e-7 * n) * D;
const th = (280.46061837 + 360.98564736629 * n) * D, cl = Math.cos(lam), sl = Math.sin(lam), ce = Math.cos(eps), se = Math.sin(eps), ct = Math.cos(th), st = Math.sin(th);
const mm = (A, B) => { const o = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]); return o; };
const GEO = mm([cl, sl, 0, -sl, cl, 0, 0, 0, 1], mm([1, 0, 0, 0, ce, se, 0, -se, ce], [ct, -st, 0, st, ct, 0, 0, 0, 1]));   // GEO to GSE
const toGSE = (v) => [0, 1, 2].map(i => GEO[3 * i] * v[0] + GEO[3 * i + 1] * v[1] + GEO[3 * i + 2] * v[2]), toGEO = (v) => [0, 1, 2].map(i => GEO[i] * v[0] + GEO[3 + i] * v[1] + GEO[6 + i] * v[2]);
const F = FL.makeField(MS, GEO, 2), PICK = ["kapu", "pina", "luck", "atha", "tpas", "gill", "rabb", "fsmi", "fsim", "snkq"];
const sites = JSON.parse(read("assets/data/live/asi-sites.json")).map(s => ({ ...s, on: s.cams.filter(c => c[1] <= 202612 && 202612 <= c[2]).map(c => c[0]) })).filter(s => s.on.length);
/** Points a curve can do without, taken out: those within tol of the chord, tol growing with distance (Douglas & Peucker 1973). */
const thin = (p) => {
  if (p.length < 3) return p;
  const a = p[0], b = p[p.length - 1], d = b.map((v, i) => v - a[i]), L = d.reduce((s, v) => s + v * v, 0) || 1e-9;
  let k = 0, worst = 0;
  p.forEach((q, i) => { const t = Math.min(1, Math.max(0, q.reduce((s, v, j) => s + (v - a[j]) * d[j], 0) / L)), e = Math.hypot(...q.map((v, j) => v - a[j] - d[j] * t)) / Math.hypot(...q); if (e > worst) { worst = e; k = i; } });
  return worst < 0.012 ? [a, b] : thin(p.slice(0, k + 1)).slice(0, -1).concat(thin(p.slice(k)));
};
const lines = [];
for (const s of sites.filter(q => PICK.includes(q.code))) {
  const la = s.lat * D, lo = s.lon * D, r = 1.0195, t = FL.trace(F, toGSE([r * Math.cos(la) * Math.cos(lo), r * Math.cos(la) * Math.sin(lo), r * Math.sin(la)]), true);
  const far = Math.max(...t.line.map(p => Math.hypot(...p)));
  console.log(s.code, t.topology, "out to", far.toFixed(1), "R_E,", t.line.length, "points");
  if (t.topology === "closed") { const q = thin(t.line.map(toGEO)); lines.push({ code: s.code, pts: q.map(p => p.map(v => +v.toFixed(Math.hypot(...p) < 2 ? 3 : 2))) }); console.log("   kept", q.length); }
}
const file = path.join(ROOT, "assets/data/home-orbits.json"), out = JSON.parse(fs.readFileSync(file, "utf8"));
out.cams = sites.map(s => [s.lat, s.lon, s.on[0], s.code]); out.lines = lines;
fs.writeFileSync(file, JSON.stringify(out));
console.log(sites.length, "sites,", lines.length, "lines,", F.model, "tilt", F.tiltDeg.toFixed(1), fs.statSync(file).size, "bytes");

#!/usr/bin/env node
/* The Models page's second-generation figures (js/gfx/models.js), the parts with no page in them:
 *   - field lines: every traced line runs from its northern foot (evenLine), so no move between two Kp levels turns a
 *     line end over end (until 2026-12-18 Kp 5+'s 73° open line ran tail-first, and flipped through the Earth on every
 *     move to or from Kp 5+); all 30 ordered pairs are stepped through, and a second choice made mid-move starts
 *     from what is drawn (lineMover), with the gold mark's opacity shared between the lines (farMarks);
 *   - the oval: the Earth-fixed picture turned by ovalFrame's `rot` lands every place where the direct projection
 *     puts it, and nightAlpha is HX.globe's day and night.
 *   - the boundaries' solar wind (windFlow): its parcels start and end on streamlines between Shue's magnetopause and
 *     Jelínek's bow shock, reach the nose when js/gfx/meridian.js's do, and halving its step moves them little;
 *   - the dipole held in by the magnetopause: hardly any field through the boundary, and a plain dipole near the Earth;
 *   - the last closed line reaches as far as the traced points in the file say, and a belt map read between its cells
 *     gives each cell's own value at its center.
 * Run: node tools/models_gfx_check.js      (exit status 1 on any failure)
 */
"use strict";
const fs = require("fs"), path = require("path");
global.window = globalThis;
global.document = { querySelector: () => null };
require("../js/gfx/core.js");
window.FK = { fontsReady: () => new Promise(() => {}) };      // the figures themselves are not started
require("../js/gfx/models.js");
const X = window.HXModels, HX = window.HX;

let fails = 0, passes = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
function near(v, ref, tol, what) { ok(Math.abs(v - ref) <= tol, `${what}: ${v} vs ${ref} (±${tol})`); }

const data = JSON.parse(fs.readFileSync(path.join(__dirname, "../assets/data/t89-kp.json"), "utf8"));
const KEYS = ["kp0", "kp1", "kp2", "kp3", "kp4", "kp5"], N = 90;
const rAt = (e, q) => Math.hypot(e[2 * q], e[2 * q + 1]);
const sets = {};
for (const key of KEYS) sets[key] = data.lines[key].map(l => ({ id: (l.noon ? "d" : "n") + l.lat, lat: l.lat, noon: l.noon, open: l.open, e: X.evenLine(l.p, l.open, N), drop: false }));

console.log("every line runs from its northern foot");
for (const key of KEYS) for (const l of sets[key]) {
  ok(rAt(l.e, 0) < 1.1 && l.e[1] > 0.7, `${key} ${l.id}: starts at the northern foot (r ${rAt(l.e, 0).toFixed(2)}, z ${l.e[1].toFixed(2)})`);
  if (l.open) ok(rAt(l.e, N - 1) > 50, `${key} ${l.id}: an open line ends down the tail (r ${rAt(l.e, N - 1).toFixed(1)})`);
  else ok(rAt(l.e, N - 1) < 1.1 && l.e[2 * N - 1] < -0.7, `${key} ${l.id}: a closed line ends at its southern foot`);
}
{
  // the line that flipped: Kp 5+'s 73° night line ends lower than its foot (z 0.61 against 0.97)
  const raw = data.lines.kp5.find(l => !l.noon && l.lat === 73), far = raw.p.reduce((a, b) => (Math.hypot(b[0], b[1]) > Math.hypot(a[0], a[1]) ? b : a));
  ok(raw.open && far[1] < 0.97, `Kp 5+'s 73° line is open and ends at z ${far[1]} R_E, under its foot`);
  const e = X.evenLine(raw.p, true, N), back = X.evenLine(raw.p.slice().reverse(), true, N);
  ok(rAt(e, 0) < 1.1 && rAt(e, N - 1) > 50, "it runs from its foot all the same");
  let d = 0; for (let q = 0; q < 2 * N; q++) d = Math.max(d, Math.abs(e[q] - back[q]));
  near(d, 0, 1e-4, "the order the file gives the points in does not matter");
}

console.log("all 30 moves between two Kp levels");
let worstJump = 0;
for (const a of KEYS) for (const b of KEYS) {
  if (a === b) continue;
  const mv = X.lineMover(sets, a, N);
  mv.to(b, 1);
  let prev = null, bad = 0, minR = 9, maxStep = 0;
  for (let s = 0; s <= 20; s++) {
    const lines = mv.at(s / 20), snap = [];
    for (const l of lines) {
      for (const g of l.ghosts) ok(g.a >= 0 && g.a <= 1, "a ghost's opacity is in range");
      if (!l.tgt) continue;
      const e = l.cur;
      // the foot stays on the Earth, the far end stays where its kind of line ends, and nothing passes through the Earth
      if (!(rAt(e, 0) < 1.1 && e[1] > 0.7)) bad++;
      if (l.tgt.open ? !(rAt(e, N - 1) > 50) : !(rAt(e, N - 1) < 1.1 && e[2 * N - 1] < -0.7)) bad++;
      for (let q = 0; q < N; q++) minR = Math.min(minR, rAt(e, q));
      snap.push(Float32Array.from(e));
    }
    if (prev && prev.length === snap.length) for (let i = 0; i < snap.length; i++) for (let q = 0; q < 2 * N; q++) maxStep = Math.max(maxStep, Math.abs(snap[i][q] - prev[i][q]));
    prev = snap;
  }
  worstJump = Math.max(worstJump, maxStep);
  ok(bad === 0, `${a} → ${b}: every line keeps its foot and its far end all the way (${bad} bad)`);
  ok(minR > 0.97, `${a} → ${b}: no line passes through the Earth (least r ${minR.toFixed(3)})`);
  // a twentieth of a move never shifts a point far: the largest real change is the last closed line's reach
  ok(maxStep < 4, `${a} → ${b}: no point jumps (${maxStep.toFixed(2)} R_E in a twentieth of the move)`);
  // at the end, exactly the chosen level's lines
  const end = mv.at(1);
  let off = 0; for (const l of end) { const t = sets[b].find(q => q.id === l.id); if (!t) continue; for (let q = 0; q < 2 * N; q++) off = Math.max(off, Math.abs(l.cur[q] - t.e[q])); if (Math.abs(l.a - 1) > 1e-9) off = 9; }
  near(off, 0, 1e-5, `${a} → ${b}: ends on ${b}'s lines`);
}
console.log(`  (largest shift in a twentieth of any move: ${worstJump.toFixed(2)} R_E)`);

console.log("a second choice made mid-move starts from what is drawn");
for (const [a, b, c, u] of [["kp0", "kp5", "kp2", 0.4], ["kp1", "kp0", "kp5", 0.5], ["kp5", "kp0", "kp1", 0.15], ["kp2", "kp5", "kp2", 0.7], ["kp0", "kp1", "kp0", 0.3]]) {
  const mv = X.lineMover(sets, a, N);
  mv.to(b, 1);
  // what is on screen at u: every line and ghost with its opacity
  const picture = (lines) => { const out = []; for (const l of lines) { for (const g of l.ghosts) if (g.a > 0.01) out.push({ id: l.id, open: g.open, a: g.a, e: Float32Array.from(g.e) }); if (l.tgt && l.a > 0.01) out.push({ id: l.id, open: l.tgt.open, a: l.a, e: Float32Array.from(l.cur) }); } return out; };
  const before = picture(mv.at(u));
  mv.to(c, u);
  const after = picture(mv.at(0));
  let worst = 0, missing = 0;
  for (const p of before) {
    const q = after.find(x => x.id === p.id && x.open === p.open && Math.abs(x.a - p.a) < 1e-6 && x.e.every((v, i) => Math.abs(v - p.e[i]) < 1e-4));
    if (!q) missing++;
  }
  for (const q of after) if (!before.find(p => p.id === q.id && p.open === q.open && Math.abs(q.a - p.a) < 1e-6)) worst++;
  ok(missing === 0 && worst === 0, `${a} → ${b}, then ${c} at ${u}: the picture is the same the moment after (${missing} lost, ${worst} new)`);
  const end = mv.at(1);
  let off = 0; for (const l of end) { const t = sets[c].find(q => q.id === l.id); if (!t) continue; for (let q = 0; q < 2 * N; q++) off = Math.max(off, Math.abs(l.cur[q] - t.e[q])); ok(l.ghosts.every(g => g.a === 0), "ghosts are gone at the end"); }
  near(off, 0, 1e-5, `…and it ends on ${c}'s lines`);
}

console.log("the gold mark");
{
  const m = X.farMarks([{ x: -17.7, lat: 69, a: 1 }, { x: -54.7, lat: 71, a: 0.25 }, { x: -6, lat: 65, a: 1 }]);
  ok(m.length === 2 && m[0].lat === 71 && m[1].lat === 69, "the farthest line first, then the next showing through");
  near(m[0].a, 0.25, 1e-12, "the fading line's share"); near(m[1].a, 0.75, 1e-12, "what is left goes to the next");
  const one = X.farMarks([{ x: -17.7, lat: 69, a: 1 }, { x: -6, lat: 65, a: 1 }]);
  ok(one.length === 1 && one[0].lat === 69 && one[0].a === 1, "one mark when nothing is fading");
  ok(X.farMarks([]).length === 0, "none with no closed line");
}

console.log("the oval's frame");
{
  const B = X.poleBasis(80.8, -72.7), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  near(dot(B.e1, B.m), 0, 1e-12, "e1 ⟂ m"); near(dot(B.e2, B.m), 0, 1e-12, "e2 ⟂ m"); near(dot(B.e1, B.e2), 0, 1e-12, "e1 ⟂ e2");
  const places = [[64.84, -147.72], [58.77, -94.17], [69.65, 18.96], [44.98, -93.27], [62.03, 129.73], [80.8, -72.7]];
  let worst = 0, worstLight = 0;
  for (let h = 0; h < 24; h += 0.37) {
    const F = X.ovalFrame(Date.UTC(2026, 2, 20, 0) + h * 3.6e6, B), [a, b, c, d] = F.rot;
    near(a * d - b * c, 1, 1e-9, "rot is a turn (det 1)"); near(a * a + b * b, 1, 1e-9, "rot's columns are unit");
    near(dot(F.right, [1, 0, 0]), 0, 1e-12, "the Sun has no sideways part: it is straight up the picture");
    near(F.sun, F.m[0], 0, "sun is m·x̂");
    for (const [lat, lon] of places) {
      const la = lat * Math.PI / 180, lo = lon * Math.PI / 180, g = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
      const p = [0, 1, 2].map(i => g[0] * F.prime[i] + g[1] * F.east[i] + g[2] * F.axis[i]);
      // where the place is on the Earth-fixed picture, turned by rot, against its direct projection
      const x = dot(g, B.e1), y = dot(g, B.e2), X1 = a * x + c * y, Y1 = b * x + d * y, X2 = dot(p, F.right), Y2 = -dot(p, F.noon);
      worst = Math.max(worst, Math.hypot(X1 - X2, Y1 - Y2));
      // the night over it against HX.globe's light for that point (its Sun component is p·x̂)
      const light = Math.max(0.22, HX.smooth(-0.1, 0.2, p[0]));
      if (dot(p, F.m) > 0) worstLight = Math.max(worstLight, Math.abs(1 - X.nightAlpha(X2, Y2, F.sun, 0.22) - light));
    }
  }
  near(worst, 0, 1e-9, "a place on the turned picture is where the direct projection puts it");
  near(worstLight, 0, 1e-9, "the night laid over it is HX.globe's day and night");
  const A = X.earthAxes(Date.UTC(2026, 2, 20, 12));
  near(Math.hypot(...A.axis), 1, 1e-12, "the axis is a unit vector"); near(dot(A.axis, A.prime), 0, 1e-9, "the prime meridian is on the equator");
  near(Math.abs(A.axis[0]), 0, 0.02, "at the equinox the axis leans neither toward nor away from the Sun");
}

console.log("the last closed line reaches where the traced points do");
for (const key of KEYS) for (const l of data.lines[key]) {
  if (l.open || l.noon) continue;
  const e = X.evenLine(l.p, false, 150), far = (q) => { let m = 0; for (let i = 0; i < 150; i++) m = Math.min(m, q[2 * i]); return -m; };
  const raw = -Math.min(...l.p.map(p => p[0]));
  near(far(e), raw, 0.012 * raw + 0.02, `${key} ${l.lat}°: how far down the tail`);
}

console.log("the solar wind round the boundaries");
require("../js/gfx/meridian.js");
for (const [p, bz] of [[2, 0], [8, -12], [0.6, 8]]) {
  const mp = HX.M.shue(p, bz), B = HX.M.jelinek(p), F = X.windFlow(24); F.set(mp, B, -25);
  const pts = []; for (let k = 0; k <= 400; k++) { const th = 2.98 * k / 400, r = HX.M.shueR(th, mp.r0, mp.alpha); pts.push([r * Math.cos(th), r * Math.sin(th)]); }
  const E = HX.Meridian({ mp: pts, bs: B, grid: { x0: -26, x1: 26, zmax: 8, h: 2 }, closed: true, q0: 0.22, rIn: 0.5, rCut: 0.5, thetaD: 13, thetaN: 19, dPsi: 0.02, dx: 9 });
  near(F.tauX, E.tauX, 0.05, `${p} nPa, ${bz} nT: the wind reaches the nose when the first model's does`);
  let out = 0, back = 0, n = 0;
  for (let k = 0; k <= 64; k++) { let last = -1; for (let i = 0; ; i += 2) { const q = F.sample(k, i); if (!q) break; n++; const r = Math.hypot(q[0], q[1]), th = Math.atan2(q[1], q[0]);
    if (th < 2.9 && (r < HX.M.shueR(th, mp.r0, mp.alpha) * 0.995 || r > HX.M.bsRadius(th, B) * 1.005)) out++;
    if (q[2] < last) back++; last = q[2]; } }
  ok(n > 2000 && out === 0, `${p} nPa, ${bz} nT: no parcel leaves the sheath (${out} of ${n})`); ok(back === 0, `${p} nPa, ${bz} nT: time runs forward along every streamline`);
  const D = X.confinedDipole(mp);
  ok(D.leak < 0.03, `${p} nPa, ${bz} nT: ${(100 * D.leak).toFixed(1)}% of the field at most goes through the magnetopause`);
  const d = D.B(1.2, 0); near(d[1] * 1.2 ** 3, 1, 0.03, "near the Earth it is the dipole"); near(d[0], 0, 1e-9, "and it stands upright on the equator");
  const nose = D.B(mp.r0 * 0.995, 0)[1] * mp.r0 ** 3; ok(nose > 2 && nose < 3.2, `the field at the nose is ${nose.toFixed(2)} times the dipole's there (image dipole 2, sphere 3)`);
}

console.log("a belt map read at a cell's center gives the cell");
{
  const w = 8, h = 6, v = Uint8Array.from({ length: w * h }, (_, i) => (i % 7 === 0 ? 0 : 10 + 3 * i)), s = { halfWidth: 4, halfHeight: 3 }, m = X.fillEdge({ w, h, v });
  let kept = 0, bad = 0; for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const i = y * w + x; if (!v[i]) continue; kept++; if (Math.abs(X.beltAt(m, s, (x + 0.5) * 1 - 4, 3 - (y + 0.5) * 1) - v[i]) > 1e-3) bad++; }
  ok(kept > 20 && bad === 0, `every cell with a value keeps it (${bad} of ${kept} changed)`);
  ok(Array.from(m.v).every(q => q > 0), "the edge is carried outward, so no 0 is mixed in");
}

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

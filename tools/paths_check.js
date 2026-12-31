#!/usr/bin/env node
/* The lines of Helios Live's near-Earth view, the craft's curves in time and the rules that draw MMS1–4 apart (js/scene-paths.js), without a page:
 *   - a line cut at the figure's edge has the same dashes at the same places on the figure as the whole line, straight or curved, and next to nothing off it;
 *   - a shape cut there covers the same of the figure;
 *   - a craft's curve goes through its rows, stands within meters of the orbit between them where the straight line was kilometers off, and has no place in a hole;
 *   - the drawn orbit is that curve at every zoom, and its dashes stand still while its ends move;
 *   - Helios's rules: apart above 9 px and one below 6, orbits above 2 px and below 1.25 across the line, a string of pearls has one orbit;
 *   - dots on each other in the small formation figure are set side by side.
 * Run: node tools/paths_check.js [another site folder]      (exit status 1 on any failure) */
"use strict";
const path = require("path"), P = require(path.join(path.resolve(process.argv[2] || path.join(__dirname, "..")), "js/scene-paths.js"));
let passes = 0, fails = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
const eq = (v, ref, what) => ok(JSON.stringify(v) === JSON.stringify(ref), `${what}: ${JSON.stringify(v)}, expected ${JSON.stringify(ref)}`);
const W = 1000, H = 600, BOX = P.boxOf(W, H), RE = 6371.2;

/** A context that keeps its subpaths as short straight pieces: [[[x, y, length from the subpath's start], …], …]. */
function paper() {
  const subs = []; let s = null;
  const to = (x, y) => { const [a, b, l] = s[s.length - 1]; s.push([x, y, l + Math.hypot(x - a, y - b)]); };
  return { subs, moveTo(x, y) { subs.push(s = [[x, y, 0]]); }, lineTo: to,
    quadraticCurveTo(cx, cy, x, y) { const [a, b] = s[s.length - 1]; for (let i = 1; i <= 1500; i++) { const t = i / 1500, u = 1 - t; to(u * u * a + 2 * u * t * cx + t * t * x, u * u * b + 2 * u * t * cy + t * t * y); } },
    get length() { return subs.reduce((n, q) => n + q[q.length - 1][2], 0); } };
}
/** Points on the figure every 3 px or so along what was drawn: "x,y" (whole px) → where in the dash pattern [px]. */
function dashes(g, period, offset = 0) {
  const out = new Map();
  for (const q of g.subs) for (let i = 1; i < q.length; i++) {
    const [a, b, l] = q[i - 1], [c, d, m] = q[i], n = Math.max(1, Math.ceil((m - l) / 3));
    for (let k = 0; k <= n; k++) { const f = k / n, x = a + (c - a) * f, y = b + (d - b) * f; if (x >= 0 && x <= W && y >= 0 && y <= H) out.set(`${x.toFixed(1)},${y.toFixed(1)}`, [x, y, (((l + (m - l) * f + offset) % period) + period) % period]); }
  }
  return [...out.values()];
}
/** How far the dashes of one drawing are from the other's [px], the most over the figure; and the length of what one has and the other lacks (in points). */
function apart(a, b, period) {
  const cell = new Map(), key = (x, y) => `${Math.floor(x / 4)},${Math.floor(y / 4)}`;
  for (const p of b) { const k = key(p[0], p[1]); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(p); }
  let most = 0, alone = 0;
  for (const p of a) {
    let best = null;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of cell.get(key(p[0] + 4 * i, p[1] + 4 * j)) || []) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (!best || d < best[0]) best = [d, q]; }
    if (!best || best[0] > 3.1) { alone++; continue; }
    const e = Math.abs(best[1][2] - p[2]); most = Math.max(most, Math.min(e, period - e) - best[0]);   // (the points of the two are up to best[0] apart along the line)
  }
  return { most, alone };
}

// ── lines ──
{
  const far = 3e5, curve = Array.from({ length: 61 }, (_, i) => { const w = -1.2 + 2.4 * i / 60; return [500 - far + far * Math.cos(w), 300 + far * Math.sin(w)]; });   // a boundary 60 times zoomed in: a circle of 300,000 px through the middle
  const zig = Array.from({ length: 40 }, (_, i) => [-800 + 70 * i, i % 2 ? 1300 : -700]);
  for (const [name, pts, dash] of [["a boundary far larger than the figure", curve, [5, 4]], ["a line that goes in and out", zig, [2, 3]]]) for (const kind of ["line", "quad"]) {
    const period = dash[0] + dash[1], whole = paper(), cut = paper(), N = P.pen(cut, BOX, period), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    whole.moveTo(...pts[0]); N.move(...pts[0]);
    for (let i = 1; i < pts.length - (kind === "quad" ? 1 : 0); i++) if (kind === "line") { whole.lineTo(...pts[i]); N.line(...pts[i]); } else { const m = mid(pts[i], pts[i + 1]); whole.quadraticCurveTo(...pts[i], ...m); N.quad(...pts[i], ...m); }
    const a = dashes(whole, period), b = dashes(cut, period), d1 = apart(b, a, period), d2 = apart(a, b, period);
    ok(a.length > 20 && !d1.alone && !d2.alone, `${name}, ${kind}: all of it on the figure is drawn, and nothing else (${d1.alone}, ${d2.alone} of ${a.length})`);
    ok(d1.most < 0.7, `${name}, ${kind}: its dashes are where the whole line has them (${d1.most.toFixed(2)} px off at the most)`);
    ok(cut.length < 0.75 * whole.length || whole.length < 3e4, `${name}, ${kind}: what is off the figure is left out`);
    if (pts === curve) ok(cut.length < 1200, `${name}, ${kind}: ${Math.round(cut.length)} px of ${Math.round(whole.length)} are given to the browser`);
  }
  const g = paper(), N = P.pen(g, BOX, 9); N.move(-500, -500); N.line(-400, 2000); N.quad(-300, 2500, -200, 2000); eq(g.subs.length, 0, "a line that is not on the figure is not drawn");
  const n = P.pen(paper(), BOX, 9); n.move(0, 0); n.quad(NaN, 5, 10, 10); ok(true, "a place that is no number does not stop the page");
  const e = paper(), M = P.pen(e, BOX, 9); M.move(10, 10); M.line(20, 10); M.quad(30, 10, 40, 20); eq(e.subs[0].map(p => p[0]).filter((_, i, a) => i < 2 || i === a.length - 1), [10, 20, 40], "one that is all on it is drawn as it is");
}
{
  const area = (q) => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
  const ring = Array.from({ length: 200 }, (_, i) => [500 + 400 * Math.cos(i * Math.PI / 100), 300 + 200 * Math.sin(i * Math.PI / 100)]);
  ok(P.area(ring, BOX) === ring, "a shape on the figure is as it was");
  eq(area(P.area([[-1e5, -1e5], [1e5, -1e5], [1e5, 1e5], [-1e5, 1e5]], BOX)), (W + 80) * (H + 80), "one about the whole figure is the figure with its margin");
  eq(area(P.area([[500, -1e5], [1e5, -1e5], [1e5, 1e5], [500, 1e5]], BOX)), 540 * (H + 80), "one with its edge through it is cut at the edges");
  eq(P.area([[2000, 0], [3000, 0], [3000, 500]], BOX), [], "one beside it is nothing");
}

// ── curves in time ──
/** An orbit about the Earth in km: perigee low, apogee high [R_E], at the perigee at t0 [s], its axis turning `turn` degrees a day. */
const kepler = (low, high, t0 = 0, turn = 0) => (t) => {
  const a = (low + high) / 2 * RE, e = (high - low) / (high + low), M = Math.sqrt(398600.4418 / a ** 3) * (t - t0); let E = M; for (let k = 0; k < 80; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E), w = turn * Math.PI / 180 * t / 86400; return [(x * Math.cos(w) - y * Math.sin(w)) / RE, (x * Math.sin(w) + y * Math.cos(w)) / RE, 0.3 * y / RE];
};
const rows = (f, a, b, step, keep = () => true) => { const t = [], p = []; for (let x = a; x <= b; x += step) if (keep(x)) { t.push(x); p.push(f(x)); } return P.track(t, p, 300); };
const off = (p, q) => RE * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const mms = kepler(1.2, 12, 0, -1), DAY = 86400;
{
  const T = rows(mms, -DAY, DAY, 60); let most = 0, line = 0;
  for (let t = -DAY; t < DAY; t += 60) { const p = mms(t), q = mms(t + 60), m = mms(t + 30); most = Math.max(most, off(T.at(t + 30), m)); line = Math.max(line, off(p.map((v, k) => (v + q[k]) / 2), m)); }
  ok(most < 0.05 && line > 2, `rows a minute apart: ${most.toFixed(4)} km off between them at the most, where the straight line is ${line.toFixed(1)} km off`);
  eq(T.at(T.t[700]), mms(T.t[700]), "it goes through its rows");
  const G = rows(mms, 0, 7200, 60, (x) => x < 3000 || x > 4000);
  eq([2940, 2941, 3500, 4019, 4020, -1, 7201].map(t => G.has(t)), [true, false, false, false, true, false, false], "in a hole, before the first row and after the last there is no place");
  ok(off(G.at(2935), mms(2935)) < 0.05 && off(G.at(4030), mms(4030)) < 0.05, "beside the hole it is as good as elsewhere");
  const g = paper(); P.put(g, G, 0, 7200, { right: [1, 0, 0], down: [0, 1, 0], scale: 50, x: 500, y: 300 }, BOX, 0); eq(g.subs.length, 2, "the orbit is not drawn across it");
  for (const scale of [50, 333, 900]) {
    const c = G.at(4020), v = { right: [1, 0, 0], down: [0, 1, 0], scale, x: 500 - c[0] * scale, y: 300 - c[1] * scale }, h = paper(); P.put(h, G, 0, 7200, v, BOX, 12);
    const q = h.subs[h.subs.length - 1][0]; ok(Math.hypot(q[0] - 500, q[1] - 300) < 1e-6, `nor into it: at ${scale} px per Earth radius the dashed line begins on the first row after it (${Math.hypot(q[0] - 500, q[1] - 300).toFixed(1)} px off)`);
  }
}
{ // rows too far around the Earth for a curve (#12): of two rows alone it is the straight line, and ten minutes apart at a low perigee that is under the ground
  const lowest = (T) => { let r = Infinity; for (let t = T.t[0]; t <= T.t[T.n - 1]; t += 5) if (T.has(t)) r = Math.min(r, RE * Math.hypot(...T.at(t))); return r; }, low = kepler(1 + 300 / RE, 1 + 300 / RE), two = (f, a, b) => { const t = [a, b]; return P.track(t, t.map(f), P.gap(t)); };
  const T = two(low, 0, 600), g = paper(); P.put(g, T, 0, 600, { right: [1, 0, 0], down: [0, 1, 0], scale: 50, x: 500, y: 300 }, BOX, 0);
  eq([T.has(0), T.has(300), T.has(600), g.subs.length], [true, false, true, 0], "300 km up, two rows ten minutes apart: no place between them, and no line");
  ok(two(low, 0, 420).has(200) && lowest(two(low, 0, 420)) > RE, `seven minutes apart: a curve, ${(lowest(two(low, 0, 420)) - RE).toFixed(0)} km above the ground at the lowest`); ok(two(mms, 40000, 40000 + 2100).has(41000), "far out half an hour is no way at all");
  // the orbits of the craft here that come lowest, and the steps of a minute that SSCWeb has for them: a few rows alone, and up to two missing
  let under = [], none = 0; for (const [name, lo, hi] of [["TRACERS", 590, 590], ["THEMIS", 320, 70000], ["Van Allen Probes", 600, 30600], ["Arase", 440, 32000], ["Cluster", 250, 120000], ["MMS", 1200, 70000], ["300 km up", 300, 300], ["300 km to 60 Earth radii", 300, 59 * RE]]) {
    const f = kepler(1 + lo / RE, 1 + hi / RE);
    for (const step of [60, 120, 180, 240, 300, 360, 480, 600, 720, 900, 1200, 1800, 3600]) for (const n of [2, 3, 5, 20]) for (const late of [0, 0.3, 0.5]) { const t = Array.from({ length: n }, (_, i) => (i - (n - 1) / 2 + late) * step), T = P.track(t, t.map(f), P.gap(t)); if (lowest(T) < RE) under.push(`${name} ${step} s, ${n} rows`); if (step <= 180 && T.ends.some((e, i) => e !== n - 1 && i < n)) none++; }
  }
  eq([under, none], [[], 0], "no curve of any craft's rows goes below the ground, whatever the step, and with a minute between them, or two of them missing, none is broken");
}
/** The view with the place at t in the middle of the figure. */
const at = (T, t, scale) => { const p = T.at(t); return { right: [1, 0, 0], down: [0, 0.8, 0.6], scale, x: W / 2 - p[0] * scale, y: H / 2 - (0.8 * p[1] + 0.6 * p[2]) * scale }; };
const seen = (v, p) => [v.x + p[0] * v.scale, v.y + (0.8 * p[1] + 0.6 * p[2]) * v.scale];
const toLine = (g, q) => { let d = Infinity; for (const s of g.subs) for (let i = 1; i < s.length; i++) { const [a, b] = s[i - 1], x = s[i][0] - a, y = s[i][1] - b, l = x * x + y * y, u = l ? Math.max(0, Math.min(1, ((q[0] - a) * x + (q[1] - b) * y) / l)) : 0; d = Math.min(d, Math.hypot(a + u * x - q[0], b + u * y - q[1])); } return d; };
{
  const T = rows(mms, -DAY, DAY, 60);
  for (const scale of [20, 120, 400, 1200, 5000]) {
    let most = 0; for (let t = -30000; t < 40000; t += 1171) { const v = at(T, t, scale), g = paper(); P.put(g, T, -DAY, DAY, v, BOX, 12); most = Math.max(most, toLine(g, [W / 2, H / 2])); for (const k of [-90, 45, 200]) { const q = seen(v, mms(t + k)); if (q[0] > 0 && q[0] < W && q[1] > 0 && q[1] < H) most = Math.max(most, toLine(g, q)); } }
    ok(most < 0.5, `${scale} px per Earth radius: the mark, and where the craft is minutes before and after, are on the drawn orbit (${most.toFixed(3)} px)`);
  }
  // from the side an orbit is a line that turns back at its end; on a small one (the L1 view) the rows about the end are all within a px or two
  let end = 0; for (let t = -DAY; t < DAY; t += 607) { const p = mms(t), v = { right: [1, 0, 0], down: [0, 0, 1], scale: 3, x: 500, y: 300 }, g = paper(); P.put(g, T, -DAY, DAY, v, BOX, 12); end = Math.max(end, toLine(g, [500 + p[0] * 3, 300 + p[2] * 3])); }
  ok(end < 0.5, `3 px per Earth radius, from the side: every place is on the line (${end.toFixed(2)} px)`);
  const v = at(T, 20000, 1200), all = paper(), part = paper(), a = P.put(all, T, -DAY, DAY, v, BOX, 12), b = P.put(part, T, 13333, 52345, v, BOX, 12), d = apart(dashes(part, 12, b), dashes(all, 12, a), 12);
  ok(d.most < 0.7 && !d.alone, `another beginning of the line leaves its dashes where they are (${d.most.toFixed(2)} px)`);
  const n = P.nearest(T, -DAY, DAY, v, W / 2 + 3, H / 2 + 4); ok(Math.abs(n.d) <= 5 && Math.abs(n.t - 20000) < 60, `the place on it nearest the pointer: ${n.t.toFixed(0)} s, ${n.d.toFixed(1)} px`);
}

// ── MMS1–4 ──
{
  const M = P.MMS, was = (list, on, off) => { let s = false; return list.map(v => (s = M.turned(v, s, on, off))); };
  eq(was([3, 8.9, 9.1, 7, 6, 5.9, 8, 9.1], M.split, M.merge), [false, false, true, true, true, false, false, true], "one mark until 9 px, four until 6");
  eq(was([1.9, 2.1, 1.3, 1.2, 1.9], M.pathSplit, M.pathMerge), [false, true, true, false, false], "one orbit until 2 px, its own until 1.25");
  eq(M.spread([[0, 0], [3, 4], [1, 1]]), 5, "the farthest two"); ok(Number.isNaN(M.spread([[0, 0]])), "of one: none");
  const j = new Set(), g = (x) => M.groups([{ n: 1, q: [0, 0] }, { n: 2, q: [x, 0] }, { n: 3, q: [100, 0] }, { n: 4, q: [106, 0] }], j);
  eq([7.5, 6.9, 7.5, 8.6].map(x => g(x)), [[[1], [2], [3, 4]], [[1, 2], [3, 4]], [[1, 2], [3, 4]], [[1], [2], [3, 4]]], "touching dots have one name, and part again a little farther out");
  const T = rows(mms, -1.5 * DAY, 1.5 * DAY, 60), view = { right: [1, 0, 0], down: [0, 1, 0], scale: 30, x: 0, y: 0 };
  const lag = 9360, pearl = M.offsets(rows((t) => kepler(1.2, 12, 0)(t - lag), -18000, 18000, 60), rows(kepler(1.2, 12, 0), -1.5 * DAY, 1.5 * DAY, 60));
  ok(pearl.list.length > 100 && Math.abs(pearl.lag - lag) < 5 && M.apart(pearl.list, { ...view, scale: 5000 }) < 1, `a probe 2.6 hours behind on the same orbit: the same line at every zoom, and ${pearl.lag.toFixed(0)} s behind`);
  const wide = M.offsets(rows((t) => mms(t).map((v, k) => v + (k === 2 ? 0.5 : 0)), -18000, 18000, 60), T);
  ok(M.apart(wide.list, view) < 1.5 && M.apart(wide.list, { ...view, down: [0, 0, 1] }) > 12, "an orbit half an Earth radius above: one line from above, two from the side");
  const b = M.beside([[0, 0], [0.2, 0.1], [0.3, -0.1], [40, 0]], 5.6), d = []; for (let i = 0; i < 4; i++) for (let k = i + 1; k < 4; k++) d.push(Math.hypot(b[i][0] - b[k][0], b[i][1] - b[k][1]));
  ok(Math.min(...d) > 5.5 && Math.hypot(b[3][0] - 40, b[3][1]) < 1e-9 && b.slice(0, 3).every(p => Math.hypot(...p) < 6), "three dots on each other stand side by side about their place, the fourth stays");
  eq(M.beside([[0, 0], [6, 0], [0, 9]], 5.6), [[0, 0], [6, 0], [0, 9]], "dots that are apart stay where they are"); ok(M.beside([[1, 1], [1, 1]], 5.6).flat().every(Number.isFinite), "also two at the very same place");
}
console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);

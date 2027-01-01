/* js/aurora-now.js, what Helios Live's present works out for the aurora: OVATION's grid, the line from which it can be seen,
 * the Sun and the Moon at a place, and the typed place. Offline: node tools/aurora_now_check.js
 */
"use strict";
const path = require("path"), A = require(path.join(__dirname, "../js/aurora-now.js")), sets = require("./conditions_sets.js");
let bad = 0, n = 0;
const ok = (name, yes, got = "") => { n++; if (!yes) bad++; console.log(`${yes ? "ok " : "NOT"}  ${name}${got === "" ? "" : `  (${got})`}`); };
const near = (name, v, want, tol) => ok(name, Math.abs(v - want) <= tol, `${(+v).toFixed(3)}, wanted ${want} ± ${tol}`);

// ── distance, direction and height: a sphere of 6371.2 km ──
near("one degree of latitude", A.km(50, 10, 51, 10), 111.2, 0.1);
near("London to New York, km", A.km(51.5, -0.13, 40.71, -74.0), 5570, 15);
near("north is 0°", A.bearing(50, 10, 60, 10), 0, 1e-6);
near("east on the equator is 90°", A.bearing(0, 0, 0, 10), 90, 1e-6);
ok("compass", A.compass(0) === "north" && A.compass(315) === "northwest", `${A.compass(0)}, ${A.compass(315)}`);
// aurora at 110 km, seen from d km along the ground: tan h = (cos γ − R/(R+h)) / sin γ
{ const g = 1000 / 6371.2, want = Math.atan2(Math.cos(g) - 6371.2 / 6481.2, Math.sin(g)) * 180 / Math.PI; near("height above the horizon at 1,000 km", A.elevation(1000), want, 0.05); ok("NOAA's 1,000 km keeps it above the horizon", A.elevation(1000) > 0 && A.elevation(1250) < 0, `${A.elevation(1000).toFixed(2)}°, at 1,250 km ${A.elevation(1250).toFixed(2)}°`); }

// ── the Sun and the Moon (US Naval Observatory and almanac values) ──
near("the Sun overhead at the March equinox 2024, 12:07 UT, 0° N 0° E", A.sunHeight(0, 0, Date.UTC(2024, 2, 20, 12, 7, 30)), 90, 0.4);
near("the Sun at Boulder, solstice noon 2024-06-20 19:02 UT", A.sunHeight(40.015, -105.27, Date.UTC(2024, 5, 20, 19, 2)), 73.4, 0.3);
near("the full Moon of 2024-05-23 13:53 UT, lit", A.moonAt(0, 0, Date.UTC(2024, 4, 23, 13, 53)).lit, 1, 0.01);
near("the new Moon of 2024-05-08 03:22 UT, lit", A.moonAt(0, 0, Date.UTC(2024, 4, 8, 3, 22)).lit, 0, 0.01);

// ── an OVATION answer (made up, with NOAA's shape) ──
const now = Date.UTC(2026, 11, 23, 3), g = A.ovation(sets.ovation(now, 47, 72, 17)), q = A.ovation(sets.ovation(now, 66, 14, 8));
ok("the grid's times", g.obs === now - 3 * 60e3 && g.at === now + 38 * 60e3);
ok("a wrong answer is refused", (() => { try { A.ovation({ coordinates: [] }); return false; } catch (e) { return true; } })());
for (const [name, x] of [["storm", g], ["quiet", q]]) {
  const F = A.field((i, j) => x.p[i * 181 + j]);
  let worst = 0; for (let lon = -180; lon < 180; lon += 7) for (let lat = 45; lat < 85; lat += 5) worst = Math.max(worst, Math.abs(A.sample(F, lat, lon) - A.chance(x, lat, lon)));
  ok(`${name}: the drawn field keeps to the grid`, worst < 9, `at most ${worst.toFixed(1)} % apart`);
  const X = A.forecast(x), E = X.edge[1], L = X.sight[1], some = [...L].some(isFinite);
  ok(`${name}: ${name === "storm" ? "a line is drawn" : "no line is drawn below 18 %"}`, some === (name === "storm"));
  if (!some) continue;
  // each point of the line lies 8° (890 km) from the nearest point of the 18 % edge
  let lo = Infinity, hi = 0;
  for (let i = 0; i < 360; i += 5) { let d = Infinity; for (let j = 0; j < 360; j++) if (isFinite(E[j])) d = Math.min(d, A.km(L[i], i, E[j], j)); lo = Math.min(lo, d); hi = Math.max(hi, d); }
  ok("storm: the line lies 8° from the aurora's edge", lo > 850 && hi < 930, `${lo.toFixed(0)}–${hi.toFixed(0)} km`);
  const at = (la, lo_) => A.place(X, la, lo_, now);
  ok("a place under it", at(50, -65).aurora === "over", `${Math.round(at(50, -65).chance)} %`);
  const s = at(L[290] + 1, 290 - 360); ok("a place just inside the line", s.aurora === "sight" && s.near.km <= A.SIGHT_KM, `${Math.round(s.near.km)} km ${s.near.toward}`);
  ok("a place just outside it", at(L[290] - 1, 290 - 360).aurora === "far");
  { const N = A.forecast({ ...x, p: x.p.map((v, k) => (k % 181 > 90 ? v : 0)) }), h = A.place(N, -42.9, 147.3, now), y = A.place(N, 62, -114, now);     // Hobart was told of the northern oval, 16,400 km off (2026-12-24)
    ok("a southern place is not told of the northern oval", h.near === null && h.aurora === "far" && y.near !== null && A.place(X, -42.9, 147.3, now).near.km < 9000); }
  ok("dark, twilight, day", at(50, -65).light === "dark" && at(50, 100).light === "day", `${at(50, -65).light}, ${at(50, 100).light}`);
}
{ const L = [...Array(101).keys()].map(A.light);
  ok("the light: none below 2 %, then never dimmer for a higher chance", L[1][3] === 0 && L[2][3] > 0 && L.every((c, p) => !p || c[3] >= L[p - 1][3]) && L[100][3] <= 0.9, `10 %: ${L[10][3].toFixed(2)}, 50 %: ${L[50][3].toFixed(2)}, 90 %: ${L[90][3].toFixed(2)}`);
  ok("the light: green, paler at the top", L[10][1] > 2 * L[10][0] && L[95][0] > 150 && L.every(c => c[1] >= c[0] && c[1] >= c[2])); }
ok("the rule's own numbers (Case et al. 2016, equation 5)", A.AURORA_AT === 18 && A.SIGHT_DEG === 8 && Math.abs(A.SIGHT_KM - 889.6) < 0.2, `${A.SIGHT_KM.toFixed(1)} km`);
{ const T = [now, g.at], d = A.darkAt(T), a = A.darkTop(g, 1, d), all = A.darkTop(g, 1, () => true);
  ok("the highest chance where it is dark, now and at the forecast's time", a.p > 0 && a.p <= all.p && T.every(t => A.sunHeight(a.lat, a.lon, t) < A.DUSK), `${a.p} % at ${a.lat}, ${a.lon}; ${all.p} % anywhere`); }
{ const q1 = A.along(60, 10, 0, 0.1), q2 = A.along(60, 10, 90, 0.1); near("along a bearing: north", q1[0], 60 + 0.1 * 180 / Math.PI, 1e-6); near("along a bearing: the distance", A.km(60, 10, q2[0], q2[1]), 637.1, 0.5); near("along a bearing: the way back", A.bearing(60, 10, q2[0], q2[1]), 90, 1e-6); }
// ── the forecast as the page uses it, and from where it can be seen ──
{ const X = A.forecast(g), r = A.reach(X, now), Y = A.reach(A.forecast(q), now), dark = A.darkAt([now, g.at]);
  ok("a storm is in sight from both sides, a quiet oval from neither", r[1].low > 20 && r[1].low < 60 && r[-1].low > 20 && Y[1].low === null && Y[-1].low === null, `${r[1].low.toFixed(1)}° N, ${r[-1].low.toFixed(1)}° S`);
  // the outline: the forecast's own 18 %, between the cells
  const O = X.outline[1], E = X.edge[1]; let off = 0, jump = 0; for (let i = 0; i < 360; i++) if (isFinite(O[i])) { off = Math.max(off, Math.abs(O[i] - E[i])); if (isFinite(O[(i + 1) % 360])) jump = Math.max(jump, Math.abs(O[i] - O[(i + 1) % 360])); }
  ok("the outline keeps to the 18 % cells, without their steps", off < 2 && jump < 1, `at most ${off.toFixed(1)}° off, ${jump.toFixed(2)}° from one degree of longitude to the next`);
  ok("it says how far down aurora may stand overhead: NOAA's own cell of 18 % nearest the equator, where the line is drawn and it is dark", Number.isInteger(r[1].over) && r[1].over >= r[1].low + 8 - 1e-6 && [...E].some((v, i) => v === r[1].over && isFinite(O[i]) && dark(v, i) && A.chance(g, v, i) >= A.AURORA_AT)
    && [...E].every((v, i) => !(v < r[1].over && isFinite(O[i])) || !dark(v, i)) && Y[1].over === null, `${r[1].over}° N`);
  { const p = new Uint8Array(g.p.length); for (let i = 290; i < 296; i++) p[i * 181 + 90 + 65] = 20; const few = A.forecast({ ...g, p }); ok("a few cells at 18 % have no outline, though aurora may be seen from them", [...few.outline[1]].every(v => !isFinite(v)) && [...few.sight[1]].some(isFinite)); }
  ok("the reach is the line's lowest point in the dark", [...X.sight[1]].every((la, i) => !(la < r[1].low - 1e-9) || !dark(la, i)));
  ok("the highest chance in the dark is not above the highest at all", r[1].top.p <= r[1].any.p && r[-1].top.p <= r[-1].any.p, `${r[1].top.p} of ${r[1].any.p} %`);
  const north = A.townsInSight(X, 1, now), south = A.townsInSight(X, -1, now), all = (names, sg) => names.every(k => { const t = A.TOWNS.find(x => x[0] === k); return t && (t[1] < 0) === (sg < 0) && dark(t[1], t[2]); });
  ok("the towns named are in the dark, on that side", north.length > 0 && all(north, 1) && all(south, -1), `${north.length} in the north, ${north.slice(0, 5).join(", ")} …`); }
{ // a town far on the poleward side of the aurora was named as in sight of it, while its own card said it is not (issue 1)
  const t = Date.UTC(2026, 11, 27, 9), band = [], card = (X, k) => { const w = A.TOWNS.find(x => x[0] === k); return A.place(X, w[1], w[2], t).aurora; };
  for (let i = 0; i < 360; i++) for (let a = -90; a <= 90; a++) band.push([i, a, a >= 46 && a <= 50 ? 80 : 0]);
  const X = A.forecast(A.ovation({ ...sets.ovation(t, 47, 72, 17), coordinates: band })), names = A.townsInSight(X, 1, t);
  ok("a town 1,270 km poleward of the aurora is not named, one under it and one toward the equator are", !names.includes("Yellowknife") && names.includes("Winnipeg") && names.includes("Denver"), ["Yellowknife", "Winnipeg", "Denver"].map(k => `${k} ${card(X, k)}`).join(", "));
  for (const [name, Y] of [["a band", X], ["a storm's oval", A.forecast(A.ovation(sets.ovation(t, 47, 72, 17)))], ["a narrow storm's oval", A.forecast(A.ovation(sets.ovation(t, 44, 90, 10)))]]) {
    const dark = A.darkAt([t, Y.at]);
    ok(`${name}: the towns named are those whose card has the aurora above or in sight`, [1, -1].every(sg => { const L = A.townsInSight(Y, sg, t); return A.TOWNS.every(w => (w[1] < 0) !== (sg < 0) || !dark(w[1], w[2]) || L.includes(w[0]) === (card(Y, w[0]) !== "far")); }));
  } }
{ // exactly 8° counts as in sight, whichever way the last digit falls (issue 4)
  const at = (la, off) => { const g = { p: new Uint8Array(360 * 181) }; g.p[100 * 181 + 90 + la] = 100; return A.place({ g, under: { 1: A.under(g, 1), "-1": [] } }, la + off, 100, now).aurora; };
  const all = Array.from({ length: 43 }, (_, i) => 39 + i), each = (off, want) => all.every(la => at(la, off) === want && at(la, -off) === want);
  ok("8° from the aurora is in sight, a hair less too, a hair more is not", each(8, "sight") && each(7.9999, "sight") && each(8.0001, "far")); }

{ // the card, the towns and the line go by NOAA's own numbers; the smoothing is the drawn light's alone (issue 2)
  const t = Date.UTC(2026, 11, 27, 9), of = (p) => { const c = []; for (let i = 0; i < 360; i++) for (let a = -90; a <= 90; a++) c.push([i, a, p(i, a)]); return A.forecast(A.ovation({ ...sets.ovation(t, 47, 72, 17), coordinates: c })); };
  const X = of((i, a) => (i === 100 && a === 60 ? 100 : 0)), p = A.place(X, 60, 100, t), L = X.sight[1];
  ok("one cell of 100 % is 100 % on the card of a place there, and overhead", p.chance === 100 && p.aurora === "over", `${p.chance} %, ${p.aurora}; as light ${A.sample(X.F, 60, 100).toFixed(1)} %`);
  ok("and has a line 8° from it", X.edge[1][100] === 60 && Math.abs(L[100] - 52) < 0.01 && L.filter(isFinite).length > 30 && L.every((la, i) => !isFinite(la) || Math.abs(A.km(la, i, 60, 100) - A.SIGHT_KM) < 1), `${L.filter(isFinite).length}° of longitude`);
  const Y = of((i, a) => (Math.round(a) === 58 + Math.round(3 * Math.sin(i / 20)) ? 19 : 0));
  ok("an arc one cell wide at 19 % is under the aurora all along, though its light is lower", Y.edge[1].every(isFinite) && Y.sight[1].every(isFinite) && Y.edge[1].every((la, i) => A.place(Y, la, i, t).chance === 19) && A.sample(Y.F, Y.edge[1][0], 0) < 18);
  for (let i = 0; i < 360; i += 13) { const la = 50 + (i % 30), g = Y.g; if (A.place(Y, la + 0.3, i + 0.4, t).chance !== g.p[i * 181 + 90 + la]) ok("the card's percentage is that of the nearest cell", false, `${la}, ${i}`); }
  // on ovals of every kind, noisy ones and single cells too: just inside the line the card has the aurora in sight, just outside it does not, and the line is not in bits
  let r = 7; const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647, base = sets.ovation(t, 60, 26, 6).coordinates, noise = new Map(base.map(([i, a]) => [Math.floor(i / 4) * 200 + a, 0])); for (const k of noise.keys()) noise.set(k, Math.exp(1.6 * (rnd() - 0.5) * 2));
  const spots = new Set(Array.from({ length: 12 }, () => Math.floor(rnd() * 360) * 200 + 55 + Math.floor(rnd() * 15)));
  const kinds = { "a storm's oval": A.forecast(A.ovation(sets.ovation(t, 47, 72, 17))), "a weak oval": A.forecast(A.ovation(sets.ovation(t, 63, 20, 8))), "a noisy oval": of((i, a) => Math.min(100, Math.round(base[i * 181 + a + 90][2] * noise.get(Math.floor(i / 4) * 200 + a)))), "single cells": of((i, a) => (spots.has(i * 200 + a) ? 18 : 0)), "an arc one cell wide": Y };
  for (const [name, Z] of Object.entries(kinds)) for (const sg of [1, -1]) {
    const S = Z.sight[sg], inside = (i, off) => A.place(Z, sg * (S[i] + off), i, t).aurora, all = [...S.keys()].filter(i => isFinite(S[i]));
    if (!all.length) continue;
    let bits = [], n = 0; const from = S.findIndex(v => !isFinite(v)); for (let k = 0; k < 360; k++) { if (isFinite(S[(k + Math.max(from, 0)) % 360])) n++; else { if (n) bits.push(n); n = 0; } } if (n) bits.push(n);
    ok(`${name}, ${sg > 0 ? "north" : "south"}: the line and the card agree`, all.every(i => inside(i, 0.02) !== "far" && inside(i, -0.02) === "far"), `${all.length}° of longitude`);
    ok(`${name}, ${sg > 0 ? "north" : "south"}: no piece of the line is short`, Math.min(...bits) >= 16, `shortest ${Math.min(...bits)}°, ${bits.length} in all`);
    // the lines as they are drawn: without the corners of the grid's cells, and nowhere half a degree from where they were
    for (const [what, L] of [["the dashed line", S], ["the outline", Z.outline[sg]]]) {
      const D = (Z.line && Z.line[sg] || { over: L, sight: L })[what === "the outline" ? "over" : "sight"], at = (v, i) => v[(i + 360) % 360], unit = (v, i) => A.unit(v, i), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      if (!L.some(isFinite)) continue;
      const turn = (v) => { const out = []; for (let i = 0; i < 360; i++) { const [a, b, c] = [at(v, i - 1), v[i], at(v, i + 1)], k = Math.cos(b * Math.PI / 180); if ([a, b, c].every(isFinite)) out.push(Math.abs(Math.atan2(c - b, k) - Math.atan2(b - a, k)) * 180 / Math.PI); } return out; };   // (how far it turns at a degree of longitude, degrees)
      const was = [], sum = (v) => v.reduce((x, y) => x + y * y, 0); for (let i = 0; i < 360; i++) if (isFinite(L[i])) for (let k = 0; k < 20; k++) { const b = at(L, i + 1); was.push(unit(isFinite(b) ? L[i] + (b - L[i]) * k / 20 : L[i], i + (isFinite(b) ? k / 20 : 0))); }
      let off = 0; for (let i = 0; i < 360; i++) if (isFinite(D[i])) { const q = unit(D[i], i); let top = -2; for (const p of was) top = Math.max(top, dot(p, q)); off = Math.max(off, Math.acos(Math.min(1, top)) * 180 / Math.PI); }
      const a = turn(L), b = turn(D);
      ok(`${name}, ${sg > 0 ? "north" : "south"}: ${what} is drawn at most half a degree from where it is, and wherever that is`, off < 0.5 && [...L].every((v, i) => isFinite(v) === isFinite(D[i])), `${off.toFixed(2)}°, ${Math.round(off * 111.2)} km`);
      ok(`${name}, ${sg > 0 ? "north" : "south"}: ${what} is drawn without the corners of the grid`, sum(b) < 0.4 * sum(a) || Math.max(...a) < 4, `the sharpest turns by ${Math.max(...b).toFixed(0)}°, before by ${Math.max(...a).toFixed(0)}°; all together ${(100 * sum(b) / sum(a)).toFixed(0)} % of them are left`);
    }
    const dark = A.darkAt([t, Z.at]), named = A.townsInSight(Z, sg, t);
    ok(`${name}, ${sg > 0 ? "north" : "south"}: no town is named beyond the line, and none in the dark is left out that has the aurora in sight`, A.TOWNS.every(w => (w[1] < 0) !== (sg < 0) || !dark(w[1], w[2]) || (named.includes(w[0]) === (A.place(Z, w[1], w[2], t).aurora !== "far") && (!named.includes(w[0]) || Math.abs(w[1]) >= Math.min(S[((Math.floor(w[2]) % 360) + 360) % 360], S[((Math.ceil(w[2]) % 360) + 360) % 360]) - 0.1))), named.join(", "));
  } }

// ── the dipole's pole at a date, from the field model's own table (js/igrf14.js) ──
{ global.self = global.self || global; require("../js/igrf14.js");
  const T = self.IGRF14, k = T.epochs.indexOf(2025), at = (y) => { const v = (t, r, i) => t[k][i] + (y - 2025) * r[i], x = -v(T.g, T.gSV, 1), e = -v(T.h, T.hSV, 1), z = -v(T.g, T.gSV, 0); return { lat: Math.atan2(z, Math.hypot(x, e)) * 180 / Math.PI, lon: Math.atan2(e, x) * 180 / Math.PI }; };
  for (const y of [2025, 2027, 2030]) { const p = A.pole(Date.UTC(y, 0, 1)); near(`the dipole's pole at ${y}.0, latitude`, p.lat, at(y).lat, 0.002); near("longitude", p.lon, at(y).lon, 0.005); }
  ok("it is not that of 2025 for good", A.pole(Date.UTC(2027, 0, 1)).lat - A.pole(Date.UTC(2025, 0, 1)).lat > 0.05); }

// ── the oval typical for a Kp (Starkov 1994, js/hsoview.js's own coefficients) ──
{ const src = require("fs").readFileSync(require("path").join(__dirname, "../js/hsoview.js"), "utf8"), a = src.indexOf("const STARKOV = ["), b = src.indexOf("// The view goes by the UTC minute on show");
  const starkov = a > 0 && b > a ? new Function("DEG", "clamp", `${src.slice(a, b)};return starkovColat;`)(Math.PI / 180, (v, lo, hi) => Math.max(lo, Math.min(hi, v))) : null;
  ok("the scene's Starkov function is found", !!starkov);
  if (starkov) {
    const t = Date.UTC(2026, 11, 24, 19), low = [1, 3, 5, 7, 9].map(k => Math.min(...A.ovalEdge(t, k, starkov, 1)));
    ok("its edge moves toward the equator with Kp", low.every((v, i) => !i || v < low[i - 1]) && low[0] < 70 && low[4] > 50, low.map(v => v.toFixed(1)).join(", "));
    // the edge by degree of longitude lies on the oval's edge in magnetic coordinates
    const E = A.ovalEdge(t, 5, starkov, 1), near5 = [0, 60, 200, 290].map(i => A.ovalPlace(E[i], i, t, 5, starkov));
    ok("a place on that edge is on it", near5.every(o => o.km < 60), near5.map(o => `${Math.round(o.km)} km`).join(", "));
    const L = A.sightLine(E), at = A.ovalPlace(L[200] + 0.3, 200, t, 5, starkov), out = A.ovalPlace(L[200] - 0.3, 200, t, 5, starkov), quiet = A.ovalPlace(64, 200, t, 2, starkov);
    ok("a place just inside its line has it in sight, one just outside has not", at.state === "sight" && out.state === "far", `${Math.round(at.km)} km, ${Math.round(out.km)} km`);
    const pole = A.ovalPlace(80.79, -72.76, t, 3, starkov); ok("inside the oval it lies toward the equator", pole.state !== "over" && pole.km > 500, `${Math.round(pole.km)} km ${pole.toward}`);
    ok("a quiet oval near by is faint, not in sight", quiet.state === "faint", `${Math.round(quiet.km)} km`);
    ok("the south has its own", A.ovalPlace(-66.66, 140, t, 3, starkov).state !== "far" && Math.min(...A.ovalEdge(t, 5, starkov, -1).filter(isFinite)) > 45);
    const fc = (ms) => (ms < t + 40 * 3600e3 ? { kp: ms > t + 9 * 3600e3 && ms < t + 12 * 3600e3 ? 6 : 2 } : null), n = A.tonight(53.55, -113.49, t, fc, starkov);
    ok("the night ahead: from dusk to dawn, the best hours and the highest Kp in it", !n.now && n.kp === 6 && n.best.kp === 6 && n.best.a >= t + 9 * 3600e3 && n.best.b < t + 12 * 3600e3 && Math.abs(A.sunHeight(53.55, -113.49, n.from) - A.DARK) < 0.1, `${new Date(n.from).toISOString().slice(5, 16)} to ${new Date(n.to).toISOString().slice(5, 16)}, ${n.best.state}`);
    { // Fairbanks on Dec 27, 2026: the night's highest Kp falls in the hours before the oval comes nearest. The oval is near all the same, and at a steady Kp 4− it stands overhead
      const t = Date.UTC(2026, 11, 27, 0, 15), from = Date.UTC(2026, 11, 27, 6), at = (k) => A.tonight(64.84, -147.72, t, typeof k === "function" ? k : () => ({ kp: k }), starkov), early = at((ms) => ({ kp: ms < from ? 3.67 : 1.33 })), steady = at(3.67);
      ok("a night with a faint oval near by is one with a faint aurora, not one without", early.best.state === "faint" && early.kp === 3.67, early.best.state);
      ok("nor is it none where the oval is far in the night's first hours only (Anchorage)", A.tonight(61.22, -149.9, t, (ms) => ({ kp: ms < from ? 3.67 : 1.33 }), starkov).best.state === "faint");
      ok("at a steady Kp 4− the oval stands over Fairbanks that night", steady.best.state === "over", steady.best.state);
      ok("a night far from the oval has none in sight", A.tonight(40.42, -3.7, t, () => ({ kp: 2 }), starkov).best.state === "far"); }
    // how far NOAA's Kp forecast takes the aurora
    const B = (...k) => k.map((v, i) => ({ t: t + (i - 1) * 3 * 3600e3, k: v }));
    ok("the highest forecast Kp, its first hours", A.ahead(B(2, 3, 5, 6, 6, 2), t, 2).t === t + 6 * 3600e3 && A.ahead(B(2, 3, 5, 6, 6, 2), t, 2).kp === 6);
    ok("none below a minor storm, none that is not above the present, none that is over or beyond three days", A.ahead(B(2, 3, 4.33), t, 1) === null && A.ahead(B(2, 6), t, 6) === null && A.ahead(B(9, 2, 2), t, 2) === null && A.ahead([{ t: t + 73 * 3600e3, k: 8 }], t, 2) === null && A.ahead(null, t, 2) === null);
    ok("with no present Kp it is drawn all the same", A.ahead(B(2, 6), t, NaN).kp === 6);
    const five = A.aheadLine({ t, kp: 5 }, 1, starkov), eight = A.aheadLine({ t, kp: 8 }, 1, starkov), mid = t + 5400e3;
    ok("its line comes farther down for a higher Kp, and where it is lowest it is dark in the middle of those hours", eight.low < five.low && [...five.sight].some((v, i) => v === five.low && A.sunHeight(v, i, mid) < A.DUSK), `${five.low.toFixed(1)}°, ${eight.low.toFixed(1)}°`);
    ok("no line where it is dark nowhere along it", A.aheadLine({ t: Date.UTC(2026, 11, 22, 3), kp: 5 }, -1, () => 0.05) === null);
    ok("no night within two days", A.tonight(-77.85, 166.67, t, fc, starkov) === null);
    ok("a night NOAA's forecast does not reach", A.tonight(53.55, -113.49, t, () => null, starkov).best === null);
    // hours without a Kp are named, and no stretch goes on over them (helios-website issue 38). Winnipeg on Dec 28, 2026, 01:24 UTC: dark until 13:07
    { const MIN = 6e4, B = 180 * MIN, t = Date.UTC(2026, 11, 28, 1, 24), hm = (x) => new Date(x).toISOString().slice(11, 16), block = (ms) => new Date(Math.floor(ms / B) * B).getUTCHours();
      /** As the page's kpAt: around the present the present's own, else the forecast's of those three hours; lost: the blocks (by their first hour) without a number, end: where it ends. */
      const kp = (lost = [], { own = 2, end = Infinity, k = 2 } = {}) => (ms) => (ms <= t + 5 * MIN ? (own === null ? null : { kp: own }) : lost.includes(block(ms)) || ms >= end ? null : { kp: k }), N = (...a) => A.tonight(49.9, -97.14, t, kp(...a), starkov), of = (n) => n.gaps || [], gaps = (...a) => of(N(...a)).map(g => `${hm(g.from)}-${hm(g.to)}`).join(", ");
      const is = (v, want, what) => ok(what, v === want, v === want ? v : `${v}, wanted ${want}`), dawn = hm(N().to);
      is(gaps(), "", "a whole forecast: nothing is missing"); is(gaps([6]), "06:00-09:00", "three hours in the middle"); is(gaps([0]), "01:30-03:00", "the rest of the hours that run: the present's Kp is not that of the next hour"); is(gaps([3, 9]), "03:00-06:00, 09:00-12:00", "two parts"); is(gaps([3, 6]), "03:00-09:00", "two blocks in a row are one part");
      is(gaps([], { end: Date.UTC(2026, 11, 28, 6) }), `06:00-${dawn}`, "where the forecast ends, the rest of the night"); is(gaps([0, 3, 6, 9, 12]), `01:30-${dawn}`, "the present's Kp alone speaks for the present alone"); ok("and there is one look at the night", N([0, 3, 6, 9, 12]).best.a === t && N([0, 3, 6, 9, 12]).best.b === t);
      is(gaps([0, 3, 6, 9, 12], { own: null }), `01:24-${dawn}`, "no Kp at all: the whole night"); is(gaps([], { own: null }), "", "where only the present's own Kp is missing, the forecast has those hours");
      { const now = Date.UTC(2026, 11, 28, 2, 57), n = A.tonight(49.9, -97.14, now, (ms) => (ms <= now + 5 * MIN ? { kp: 2 } : block(ms) === 3 ? null : { kp: 2 }), starkov); is(of(n).map(g => `${hm(g.from)}-${hm(g.to)}`).join(), "03:00-06:00", "three minutes before hours without a number: the present's Kp does not stand for their first half hour"); }
      const F = (...a) => A.tonight(64.84, -147.72, t, kp(...a), starkov), whole = F([], { k: 3.67 }).best, cut = F([9], { k: 3.67 }).best; ok("a stretch overhead stops at a gap (Fairbanks)", whole.state === "over" && cut.state === "over" && whole.a < Date.UTC(2026, 11, 28, 9) && whole.b > Date.UTC(2026, 11, 28, 12) && (cut.b < Date.UTC(2026, 11, 28, 9) || cut.a >= Date.UTC(2026, 11, 28, 12)), `${hm(whole.a)}-${hm(whole.b)}, ${hm(cut.a)}-${hm(cut.b)}`);
      // made-up forecasts at other times and places, minute by minute
      let s = 38, off = [], held = 0; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
      for (let i = 0; i < 400; i++) {
        const now = t + Math.floor(rnd() * 5000) * MIN, lat = -70 + rnd() * 140, lon = rnd() * 360 - 180, lost = new Set(Array.from({ length: 24 }, (_, j) => Math.floor(now / B) + j).filter(() => rnd() < 0.3)), own = rnd() < 0.8 ? { kp: 2 } : null, lacks = (ms) => lost.has(Math.floor(ms / B));
        const n = A.tonight(lat, lon, now, (ms) => (ms <= now + 5 * MIN ? own : lacks(ms) ? null : { kp: 2 }), starkov); if (!n) continue; if (of(n).length) held++;
        for (let x = n.from + 3e4; x < n.to; x += MIN) { const here = of(n).some(g => x > g.from && x < g.to); if (here ? !lacks(x) && !(own === null && x < now + 6 * MIN) : lacks(x) && x > now + 30 * MIN && Math.min((Math.floor(x / B) + 1) * B, n.to) - Math.max(Math.floor(x / B) * B, n.from, now + 30 * MIN) > 5 * MIN) { off.push(`${new Date(x).toISOString()} at ${lat.toFixed(1)}, ${lon.toFixed(1)}, ${here ? "said" : "not said"} to be missing, from ${new Date(now).toISOString()}${own ? "" : ", without the present's"}; ${of(n).map(g => `${hm(g.from)}-${hm(g.to)}`)}`); break; } }
        if (n.best && of(n).some(g => g.from < n.best.b && g.to > n.best.a)) off.push("the best stretch lies over a gap"); }
      ok(`in ${held} made-up nights with gaps each minute without a Kp is in one, and no other`, held > 150 && !off.length, `${off.length}: ${off[0]}`); }
  } }

// ── the light of a place: day, bright twilight, dusk, dark ──
{ const at = (h) => { for (let t = Date.UTC(2026, 11, 24, 0); ; t += 60e3) if (Math.abs(A.sunHeight(50, 0, t) - h) < 0.1) return A.place(null, 50, 0, t).light; };
  ok("the Sun up is day, just set is bright twilight, then dusk, then dark", at(2) === "day" && at(-0.5) === "day" && at(-3) === "bright" && at(-9) === "dusk" && at(-14) === "dark", [2, -0.5, -3, -9, -14].map(at).join()); }

// ── NOAA's columns ──
{ const g0 = sets.ovation(now, 47, 72, 17), refuses = (x) => { try { A.ovation(x); return false; } catch (e) { return /columns/.test(e.message); } };
  ok("another order of the columns is refused, by name and by what they hold", refuses({ ...g0, "Data Format": "[Latitude, Longitude, Aurora]" }) && refuses({ ...g0, "Data Format": undefined, coordinates: g0.coordinates.map(([a, b, c]) => [b, a, c]) }));
  ok("no name at all is taken by what the columns hold", !!A.ovation({ ...g0, "Data Format": undefined })); }
// ── a place without a number is not a chance of 0 % (issue 3) ──
{ const g0 = sets.ovation(now, 47, 72, 17), put = (la, v) => ({ ...g0, coordinates: g0.coordinates.flatMap(([a, b, c]) => (a === 100 && b === la ? (v === undefined ? [] : [[a, b, v]]) : [[a, b, c]])) });
  const holes = (x) => { try { A.ovation(x); return false; } catch (e) { return /holes/.test(e.message); } };
  ok("a grid with a place absent, empty or not 0 to 100 is refused", [undefined, null, "", NaN, -1, 101].every(v => holes(put(60, v)) && holes(put(-60, v))));
  ok("a true 0 % and a true 100 % are taken", A.chance(A.ovation(put(60, 0)), 60, 100) === 0 && A.chance(A.ovation(put(60, 100)), 60, 100) === 100);
  ok("a hole near the equator, which nothing uses, does no harm", !!A.ovation(put(10, null)));
  // + makes 0 of a blank, false and an empty list, and 1 of true (issue 3)
  ok("nor is a blank, false, true or a list a number", ["  ", "\n", false, true, [], [5], {}, "5x", "0x10", Infinity].every(v => holes(put(60, v)) && holes(put(-60, v))));
  ok("a number sent as text is taken", A.chance(A.ovation(put(60, "37")), 60, 100) === 37 && A.chance(A.ovation(put(60, " 4e1 ")), 60, 100) === 40);
  const at = (c) => ({ ...g0, coordinates: g0.coordinates.map(([a, b, v]) => (a === 0 && b === 60 ? [...c, v] : [a, b, v])) });
  ok("nor is one a longitude or a latitude", [[false, 60], ["", 60], [[], 60], [null, 60], [0, "60°"], [0, [60]]].every(c => holes(at(c))) && !!A.ovation(at(["0", "60"])));
  // a place that comes twice
  const twice = (...rows) => ({ ...g0, coordinates: [...put(60, 5).coordinates, ...rows] }), two = (x) => { try { A.ovation(x); return false; } catch (e) { return /two numbers/.test(e.message); } };
  ok("a place with two different numbers is refused, whichever comes first", two(twice([100, 60, 80])) && two(twice([100, 60, 0])) && two(twice([100, 60.3, 80])) && two(twice([100, 60, 5.2])));
  ok("the same number twice does no harm", A.chance(A.ovation(twice([100, 60, 5], [100, 60, "5"])), 60, 100) === 5); }

// ── a town by its name ──
{ const q = (s) => { const t = A.findTown(s); return t ? t.name : "none"; };
  for (const [s, want] of [["Tromsø", "Tromsø"], ["tromso", "Tromsø"], ["st johns", "St. John’s"], ["Edmonton, Alberta", "Edmonton"], ["edmo", "Edmonton"], ["san", "none"], ["Atlantis", "none"], ["x", "none"]]) ok(`a town: "${s}"`, q(s) === want, q(s));
  const all = A.TOWNS.concat(A.MORE); ok("no town twice, all on the globe", new Set(all.map(t => t[0])).size === all.length && all.every(t => Math.abs(t[1]) <= 90 && Math.abs(t[2]) <= 180), `${all.length} towns`); }

// ── a typed place ──
const p = (s) => { const r = A.parsePlace(s); return r ? `${r.lat},${r.lon}` : "none"; };
for (const [s, want] of [["52.4, -113.5", "52.4,-113.5"], ["52.4, −113.5", "52.4,-113.5"], ["52.4 N 113.5 W", "52.4,-113.5"], ["45.9° S, 170.5° E", "-45.9,170.5"], ["abc", "none"], ["95, 10", "none"], ["", "none"]]) ok(`"${s}"`, p(s) === want, p(s));
console.log(bad ? `${bad} of ${n} NOT met` : `all ${n} met`);
process.exit(bad ? 1 : 0);

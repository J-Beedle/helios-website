#!/usr/bin/env node
/* The parts of Helios Live's scene that stand alone: the names kept off each other (js/scene-names.js), the boundaries as
 * surfaces (js/scene-shell.js), the globe's light (js/globe-light.js) and the Earth drawn while a moment loads
 * (js/stage-wait.js). Synthetic cases only, no requests. Run: node tools/scene_check.js
 */
"use strict";
const path = require("path");
globalThis.window = globalThis;
const load = (f) => require(path.join(__dirname, "..", "js", f));
const Shell = load("scene-shell.js");
load("scene-names.js"); load("globe-light.js"); load("stage-wait.js");
const { SceneNames, GlobeLight, StageWait } = globalThis;

let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const near = (v, ref, tol, what) => ok(Math.abs(v - ref) <= tol, `${what}: ${v} vs ${ref} ±${tol}`);
const DEG = Math.PI / 180;

// ── the names ── a canvas whose letters are 5 px wide
const ctx = new Proxy({}, { get: (o, k) => (k === "measureText" ? (s) => ({ width: 5 * s.length }) : k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
const row = (s) => [{ s, font: "9px x", color: "#fff", h: 11 }], hits = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
{ // a name pushed off its first place goes back once that is free, and asks for frames until it has
  const N = SceneNames(() => true), A = { key: "a", q: [100, 100], r: 0, sides: "RL", rows: row("Makemake") };
  const go = (now, blocked) => { N.begin(400, 300); if (blocked) N.block([102, 90, 140, 110]); N.add(Object.assign({}, A)); return N.flush(ctx, now); };
  go(0, true); const side = () => N.placed[0].box[0] > 100;
  ok(!side(), "stands left while its right is taken");
  ok(go(100, false) === true && !side(), "stays for a moment when its right is free again, and asks for the next frame");
  ok(go(600, false) === true && !side(), "still waiting at 0.6 s");
  go(1200, false); ok(side(), "back at its first place after 0.9 s"); ok(go(1300, false) === false, "and then asks for no more frames");
}
{ // the place a name has is taken while it waits to go back: it moves on, and the scene comes to rest all the same
  for (const calm of [true, false]) {
    const N = SceneNames(() => calm), wall = { R: [102, 90, 140, 101], L: [60, 90, 98, 101] };
    const go = (now, ...on) => { N.begin(400, 300); for (const k of on) N.block(wall[k]); N.add({ key: "a", q: [100, 100], r: 0, sides: "RLB", rows: row("tail") }); return N.flush(ctx, now); };
    for (const [then, stands] of [[["L"], "right"], [["R", "L"], "below"]]) {
      N.forget();
      for (let t = 0; t <= 300; t += 16) go(t, "R");
      ok(go(320) === true, "its first place is free: it waits");
      let last = 0; for (let t = 336; t <= 5000; t += 16) if (go(t, ...then)) last = t;
      ok(last < 2400, `at rest within 2 s of the last change, not still drawing at ${last} ms (${then} taken)`);
      const b = N.placed[0].box; ok((b[0] > 100 ? "right" : b[1] > 100 ? "below" : "left") === stands, `it stands ${stands}: ${b}`);
    }
  }
}
{
  const N = SceneNames(() => true), put = (items, blocks = []) => { N.begin(400, 300); blocks.forEach(N.block); for (const i of items) { N.mark(i.q[0], i.q[1], 6); N.add(Object.assign({ r: 6 }, i)); } N.flush(ctx, 0); return new Map(N.placed.map(p => [p.key, p.box])); };
  const crowd = Array.from({ length: 7 }, (_, i) => ({ key: "c" + i, q: [200 + 9 * i, 150 + 4 * i], rows: row("craft-" + i), prio: 10 - i, gaps: [3, 16, 30] }));
  const at = put(crowd), boxes = [...at.values()];
  ok(boxes.length >= 6, `names placed in a crowd: ${boxes.length}`);
  ok(boxes.every((a, i) => boxes.every((b, j) => i === j || !hits(a, b))), "no two names overlap");
  ok(boxes.every(b => crowd.every(c => { const dx = Math.max(b[0] - c.q[0], 0, c.q[0] - b[2]), dy = Math.max(b[1] - c.q[1], 0, c.q[1] - b[3]); return Math.hypot(dx, dy) > 5; })), "no name lies on a mark");
  const wall = [150, 100, 260, 200], in2 = put([{ key: "a", q: [205, 95], rows: row("near a card") }], [wall]);
  ok(in2.has("a") && !hits(in2.get("a"), wall), "a name keeps off a card");
  ok(!put([{ key: "b", q: [200, 150], rows: row("under the card") }], [wall]).has("b"), "a name with no free place is left out");
  ok(put([{ key: "c", q: [200, 150], rows: row("must"), must: true }], [wall]).has("c"), "unless it must show");
  const edge = put([{ key: "e", q: [396, 4], rows: row("at the corner") }]).get("e");
  ok(edge && edge[0] >= 0 && edge[1] >= 0 && edge[2] <= 400 && edge[3] <= 300, "a name stays on the canvas");
  const first = put(crowd).get("c3"); let same = true;
  for (let k = 1; k < 20; k++) { const b = put(crowd.map(c => ({ ...c, q: [c.q[0] + 0.3 * k, c.q[1]] }))).get("c3"); same = same && Math.abs(b[0] - first[0] - 0.3 * k) < 0.2 && Math.abs(b[1] - first[1]) < 0.2; }
  ok(same, "a name goes with its mark and does not jump about it");
}

// ── the boundaries' surfaces ── a sphere of radius 10, open at the tail as the boundaries are: its outline from any side is a circle of radius 10
{
  const at = Array.from({ length: 34 }, (_, i) => i), arc = at.map(i => [10 * Math.cos(i * 5 * DEG), 10 * Math.sin(i * 5 * DEG)]);
  const S = Shell.make(Array.from({ length: 12 }, () => arc), 0, at, (p) => p);
  for (const v of [[0, 0, 1], [0, 1, 0], [0.5, 0.5, Math.SQRT1_2]]) {
    const f = Shell.facing(S, v), limb = Shell.limb(S, f), pts = limb.flat();
    ok(limb.length === 1, `one outline from ${v}: ${limb.length}`);
    ok(pts.every(p => Math.abs(Math.hypot(...p) - 10) < 0.12), "it lies on the sphere");
    ok(pts.every(p => Math.abs(p[0] * v[0] + p[1] * v[1] + p[2] * v[2]) < 0.35), "it is square to the view");
  }
  const f = Shell.facing(S, [0, 0, 1]), ring = Array.from({ length: S.nA + 1 }, (_, k) => [18, k]), cut = Shell.split(S, f, ring);
  ok(cut.near.flat().every(p => p[2] > -1.8) && cut.far.flat().every(p => p[2] < 1.8), "a ring is cut into its near and far halves");
}

// ── the globe's light: Helios's LEOGlobeShading ──
near(GlobeLight.lit(-0.10), 0, 1e-12, "night begins with the Sun 5.7° down");
near(GlobeLight.lit(0.25), 1, 1e-12, "full day with the Sun 14.5° up");
near(GlobeLight.lit(0.075), 0.5, 1e-12, "half way between");
near(GlobeLight.airWeight(-0.0825), 0.05, 1e-3, "the air eases out below the horizon without a step");
near(GlobeLight.airWeight(-0.18), 0, 1e-12, "and is dark beyond 10°");
near(GlobeLight.airWarmth(-0.05), 0.75, 1e-12, "warm at the terminator"); near(GlobeLight.airWarmth(0.3), 0, 1e-12, "blue by day");

// ── the Earth while a moment loads: where the Sun stands ── against NOAA's solar calculator's numbers for the solstice and November
for (const [t, lat, lon] of [["2024-06-20T20:51:00Z", 23.44, null], ["2024-11-03T12:00:00Z", -15.2, -4.11], ["2024-03-20T03:06:00Z", 0, null]]) {
  const F = StageWait.frame(Date.parse(t));
  near(Math.asin(F.axis[0]) / DEG, lat, 0.1, `${t} subsolar latitude`);
  if (lon !== null) near(Math.atan2(F.east[0], F.prime[0]) / DEG, lon, 0.15, `${t} subsolar longitude`);
}
console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

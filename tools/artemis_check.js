#!/usr/bin/env node
/* Orion's flight on artemis.html, against JPL's Horizons. The page has two figures of it, the one it shows (js/gfx/artemis.js) and the original
 * (js/artemis.js), and one table, assets/data/artemis2.json. For both:
 *   - the cubic between the table's points: from the Moon's center at ten times of the flight, from the Earth's center around the perigee of 2 April
 *     2026, and the closest approach to the Moon that the page states (8,282 km at 23:01 UTC on 6 April);
 *   - the page itself in headless Chrome (tools/page.js): what it writes under the figure at those ten times.
 * And of the figure that is shown, with no page:
 *   - between Horizons's times the cubic stays close to points that it was not given (every second one left out), and the farthest distance from the
 *     Earth is 413,146 km;
 *   - the Moon: its near side faces the Earth, and its lit part is the phase the almanacs give (full 2 April 2026 02:12 UTC, last quarter 10 April
 *     04:52 UTC);
 *   - the camera: 47° north of the ecliptic, the Sun to the left, nearer things larger.
 * Horizons: target -1024 from 500@301 and from 500@399, read 2026-12-25. Run: node tools/artemis_check.js      (exit status 1 on any failure)
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, TOP } = require("./page.js");
global.window = globalThis;
global.document = { querySelector: () => null };
require(path.join(TOP, "js/gfx/core.js"));
require(path.join(TOP, "js/gfx/artemis.js"));
const read = (p) => fs.readFileSync(path.join(TOP, p), "utf8"), A = window.HXArtemis, D = JSON.parse(read("assets/data/artemis2.json")), src = read("js/artemis.js"), RE = 6371.2;
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } }, near = (v, due, by, what) => ok(Math.abs(v - due) <= by, `${what}: ${v}, not ${due} (±${by})`);
const t0 = Date.parse(D.start), hour = (s) => (Date.parse(s) - t0) / 36e5, n = D.t.length, away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), dist = (a, b) => away(a, b) * RE, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** From the Moon's center, km. */
const MOON = { "2026-04-02T06:07": 353781.4, "2026-04-03T01:22": 364865.4, "2026-04-04T03:41": 221977.1, "2026-04-05T14:08": 112551.8, "2026-04-06T12:33": 39875.1,
  "2026-04-06T21:28": 10420.5, "2026-04-06T23:01": 8282.0, "2026-04-07T02:52": 17410.9, "2026-04-08T17:19": 141617.2, "2026-04-10T15:03": 305221.0 };
/** From the Earth's center, km. */
const EARTH = { "2026-04-02T22:10": 30319.1, "2026-04-02T23:14": 14966.5, "2026-04-02T23:38": 8224.5, "2026-04-02T23:46": 6764.6, "2026-04-02T23:50": 6564.2, "2026-04-02T23:54": 6811.2, "2026-04-03T00:10": 10862.0, "2026-04-03T00:34": 18498.6, "2026-04-03T01:22": 31924.1 };

ok(D.orion.length === n && D.moonPos.length === n && D.t.every((t, i) => !i || t > D.t[i - 1]), "one position for each time");
{ const due = /data-fetch="(assets\/data\/artemis2\.json[^"]*)"/.exec(read("artemis.html"))[1];
  for (const f of ["js/gfx/artemis.js", "js/artemis.js"]) { const asked = /fetch\("(assets\/data\/artemis2\.json[^"]*)"\)/.exec(read(f))[1]; ok(asked === due, `the page fetches its table once: ${f} asks for ${asked}, the page for ${due}`); } }
const at = src.indexOf("  function track("), end = src.indexOf("\n  }\n", at) + 4, own = at < 0 ? null : new Function(src.slice(at, end) + "; return track;")();
ok(!!own, "js/artemis.js: the positions between the points come from a cubic");
for (const [name, track] of [["the figure shown", (t, p) => A.track(t, p).at], ["the original", own]]) if (track) {
  const orion = track(D.t, D.orion), moon = track(D.t, D.moonPos);
  ok(D.t.every((t, i) => dist(orion(t), D.orion[i]) < 1e-6 && dist(moon(t), D.moonPos[i]) < 1e-6), `${name}: at the table's times the positions are the table's`);
  for (const [s, km] of Object.entries(MOON)) near(dist(orion(hour(s + "Z")), moon(hour(s + "Z"))), km, 6, `${name}: from the Moon at ${s}, km`);
  for (const [s, km] of Object.entries(EARTH)) near(dist(orion(hour(s + "Z")), [0, 0, 0]), km, 10, `${name}: from the Earth at ${s}, km`);
  let least = [1e9, 0]; for (let h = 110; h < 125; h += 1 / 60) { const d = dist(orion(h), moon(h)); if (d < least[0]) least = [d, h]; }
  near(least[0], 8282, 5, `${name}: the closest approach, km`); near(least[1], hour("2026-04-06T23:01Z"), 0.06, `${name}: its hour`);
  const p = [0, 1, 2.5, 3, 4.5], q = track(p, p.map(x => [x * x, 3 * x, 1])); ok([1.7, 2.9].every(x => Math.abs(q(x)[0] - x * x) < 1e-9 && Math.abs(q(x)[1] - 3 * x) < 1e-9 && Math.abs(q(x)[2] - 1) < 1e-9), `${name}: a parabola through uneven steps is itself`);
}

console.log("the figure shown");
{
  const orion = A.track(D.t, D.orion).at, moon = A.track(D.t, D.moonPos).at;
  const half = D.t.map((t, i) => i).filter(i => i % 2 === 0), tk = A.track(half.map(i => D.t[i]), half.map(i => D.orion[i])), err = [];
  for (let i = 1; i < half[half.length - 1]; i += 2) err.push(dist(tk.at(D.t[i]), D.orion[i]));
  err.sort((a, b) => a - b);
  ok(err[err.length >> 1] < 15 && err[Math.floor(err.length * 0.95)] < 200, `from every second point, the others are missed by ${err[err.length >> 1].toFixed(1)} km (median) and ${err[Math.floor(err.length * 0.95)].toFixed(0)} km (95%)`);
  let far = [0, 0]; for (let h = 0; h < D.t[n - 1]; h += 1 / 120) { const e = dist(orion(h), [0, 0, 0]); if (e > far[0]) far = [e, h]; }
  near(far[0], 413146, 30, "the farthest from the Earth's center, km"); near(far[1], hour("2026-04-06T23:05:00Z"), 0.15, "its time, h");
  near(A.litFromEarth(moon(hour("2026-04-02T02:12:00Z"))), 1, 0.002, "full on 2 April, 02:12 UTC");
  near(A.litFromEarth(moon(hour("2026-04-10T04:52:00Z"))), 0.5, 0.01, "half lit at the last quarter, 10 April, 04:52 UTC");
  for (const h of [0, 117, 213]) { const m = moon(h), x = A.moonAxes(m), r = Math.hypot(...m); near(dot(x.prime, m) / r, -1, 1e-9, "the prime meridian faces the Earth"); near(dot(x.axis, x.prime), 0, 1e-9, "the axis is square to it"); ok(x.axis[2] > 0.99, "and points north"); }
}
near(A.VIEW.toward[2], Math.sin(47 * Math.PI / 180), 1e-12, "47° north of the ecliptic");
ok(A.project([10, 0, 0])[0] < A.project([0, 0, 0])[0], "the Sun is to the left"); ok(A.project([0, 0, 10])[1] < A.project([0, 0, 0])[1], "north is up");
ok(A.project([0, 50, 0])[2] > A.project([0, -50, 0])[2], "what is nearer is larger");
{ const e = A.earthAxes(Date.UTC(2026, 2, 20, 14, 46)); near(e.axis[0], 0, 0.001, "at the equinox the Earth's axis leans neither to the Sun nor from it"); near(Math.hypot(...e.prime), 1, 1e-12, "a unit vector"); }

(async () => {
  await run({ async page(open) {
    for (const set of ["new", "classic"]) {
      const P = await open(`artemis.html?gfx=${set}&keep=0`, { w: 1280, h: 800, answer: () => null });
      ok(await P.until("return /km/.test(document.querySelector('#art-moon').textContent);", 60e3), `${set}: the figure is drawn`);
      for (const [s, km] of Object.entries(MOON)) {
        const r = await P.js(`const e = document.querySelector("#in-time"); e.step = "any"; e.value = ${hour(s + "Z") / D.t[n - 1] * 1000}; e.dispatchEvent(new Event("input"));
          await new Promise(r => setTimeout(r, 300)); return [document.querySelector("#art-moon").textContent, document.querySelector("#art-time").textContent];`);
        near(parseInt(r[0].replace(/\D/g, ""), 10), km, 7, `${set}: the page at ${r[1]}, from the Moon`);
      }
      ok(!P.errors.length, `${set}: no errors: ` + P.errors.join(" "));
      ok(await P.js("return /The Moon's positions come from Horizons too/.test(document.body.textContent);"), `${set}: the page names the source of the Moon's positions`);
      await P.close();
    }
  } }, (name, e) => ok(false, `${name} broke: ${e && e.stack || e}`), 120e3);
  console.log(`${passes} passed, ${fails} failed`); process.exitCode = fails ? 1 : 0;
})();

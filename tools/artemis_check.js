#!/usr/bin/env node
/* Orion's distances on artemis.html, against JPL's Horizons:
 *   - the table and the cubic between its points (`track` of js/artemis.js): from the Moon's center at ten times of the flight, from the Earth's
 *     center around the perigee of 2 April 2026, and the closest approach to the Moon that the page states (8,282 km at 23:01 UTC on 6 April);
 *   - the page itself in headless Chrome (tools/page.js): what it writes under the figure at those ten times.
 * Horizons: target -1024 from 500@301 and from 500@399, read 2026-12-25. Run: node tools/artemis_check.js      (exit status 1 on any failure)
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, TOP } = require("./page.js");
const D = JSON.parse(fs.readFileSync(path.join(TOP, "assets/data/artemis2.json"), "utf8")), src = fs.readFileSync(path.join(TOP, "js/artemis.js"), "utf8"), RE = 6371.2;
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } }, near = (v, due, by, what) => ok(Math.abs(v - due) <= by, `${what}: ${v.toFixed(1)}, not ${due} (±${by})`);
const t0 = Date.parse(D.start), hour = (s) => (Date.parse(s) - t0) / 36e5, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * RE;
/** From the Moon's center, km. */
const MOON = { "2026-04-02T06:07": 353781.4, "2026-04-03T01:22": 364865.4, "2026-04-04T03:41": 221977.1, "2026-04-05T14:08": 112551.8, "2026-04-06T12:33": 39875.1,
  "2026-04-06T21:28": 10420.5, "2026-04-06T23:01": 8282.0, "2026-04-07T02:52": 17410.9, "2026-04-08T17:19": 141617.2, "2026-04-10T15:03": 305221.0 };
/** From the Earth's center, km. */
const EARTH = { "2026-04-02T22:10": 30319.1, "2026-04-02T23:14": 14966.5, "2026-04-02T23:38": 8224.5, "2026-04-02T23:46": 6764.6, "2026-04-02T23:50": 6564.2, "2026-04-02T23:54": 6811.2, "2026-04-03T00:10": 10862.0, "2026-04-03T00:34": 18498.6, "2026-04-03T01:22": 31924.1 };

const at = src.indexOf("  function track("), end = src.indexOf("\n  }\n", at) + 4;
const track = at < 0 ? null : new Function(src.slice(at, end) + "; return track;")();
ok(!!track, "the positions between the points come from a cubic");
{ const asked = /fetch\("(assets\/data\/artemis2\.json[^"]*)"\)/.exec(src)[1]; ok(fs.readFileSync(path.join(TOP, "artemis.html"), "utf8").includes(`rel="preload" href="${asked}"`), "the page fetches its table once: the preload names the same address"); }
if (track) {
  const n = D.t.length, orion = track(D.t, D.orion), moon = track(D.t, D.moonPos);
  ok(D.orion.length === n && D.moonPos.length === n && D.t.every((t, i) => !i || t > D.t[i - 1]), "one position for each time");
  ok(D.t.every((t, i) => dist(orion(t), D.orion[i]) < 1e-6 && dist(moon(t), D.moonPos[i]) < 1e-6), "at the table's times the positions are the table's");
  for (const [s, km] of Object.entries(MOON)) near(dist(orion(hour(s + "Z")), moon(hour(s + "Z"))), km, 6, `from the Moon at ${s}, km`);
  for (const [s, km] of Object.entries(EARTH)) near(dist(orion(hour(s + "Z")), [0, 0, 0]), km, 10, `from the Earth at ${s}, km`);
  let least = [1e9, 0]; for (let h = 110; h < 125; h += 1 / 60) { const d = dist(orion(h), moon(h)); if (d < least[0]) least = [d, h]; }
  near(least[0], 8282, 5, "the closest approach, km"); near(least[1], hour("2026-04-06T23:01Z"), 0.06, "its hour");
  const p = [0, 1, 2.5, 3, 4.5], q = track(p, p.map(x => [x * x, 3 * x, 1])); ok([0.3, 1.7, 2.9, 4.2].every(x => Math.abs(q(x)[0] - x * x) < 1e-9 && Math.abs(q(x)[1] - 3 * x) < 1e-9 && Math.abs(q(x)[2] - 1) < 1e-9), "a parabola through uneven steps is itself, from the first step to the last");
}

(async () => {
  await run({ async page(open) {
    const P = await open("artemis.html", { w: 1280, h: 800, answer: () => null });
    ok(await P.until("return /km/.test(document.querySelector('#art-moon').textContent);", 60e3), "the figure is drawn");
    for (const [s, km] of Object.entries(MOON)) {
      const r = await P.js(`const e = document.querySelector("#in-time"); e.step = "any"; e.value = ${hour(s + "Z") / D.t[D.t.length - 1] * 1000}; e.dispatchEvent(new Event("input"));
        return [document.querySelector("#art-moon").textContent, document.querySelector("#art-time").textContent];`);
      near(parseInt(r[0].replace(/\D/g, ""), 10), km, 7, `the page at ${r[1]}, from the Moon`);
    }
    ok(!P.errors.length, "no errors: " + P.errors.join(" "));
    ok(await P.js("return /The Moon's positions come from Horizons too/.test(document.body.textContent);"), "the page names the source of the Moon's positions");
    await P.close();
  } }, (name, e) => ok(false, `${name} broke: ${e && e.stack || e}`), 120e3);
  console.log(`${passes} passed, ${fails} failed`); process.exitCode = fails ? 1 : 0;
})();

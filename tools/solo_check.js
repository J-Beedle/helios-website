#!/usr/bin/env node
/* Solar Orbiter's data window (js/hso-live.js): where each SWA-PAS parameter's columns fall in CDAWeb's HAPI CSV. HAPI
 * sends the columns in the dataset's own order (CDAWeb refuses a request in another, error 1411), and the window reads
 * that order from the dataset's info.
 * No requests. Run: node tools/solo_check.js
 */
"use strict";
const src = require("fs").readFileSync(require("path").join(__dirname, "../js/hso-live.js"), "utf8");
const a = src.indexOf("  function hapiOffsets("), b = src.indexOf("\n  }\n", a) + 5;
if (a < 0 || b < 5) { console.log("hapiOffsets not found in js/hso-live.js"); process.exit(1); }
const hapiOffsets = new Function(`${src.slice(a, b)}\nreturn hapiOffsets;`)();

let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const info = (...ps) => ({ parameters: [{ name: "Time", type: "isotime" }, ...ps.map(([name, n]) => (n ? { name, size: [n] } : { name }))] });
const names = ["N", "V_RTN", "T"], fallback = [0, 1, 4];

ok(same(hapiOffsets(info(["N"], ["V_RTN", 3], ["T"]), names, fallback), [0, 1, 4]), "N, V_RTN[3], T");
ok(same(hapiOffsets(info(["T"], ["N"], ["V_RTN", 3]), names, fallback), [1, 2, 0]), "T first: N at 1, V_RTN at 2–4, T at 0");
ok(same(hapiOffsets(info(["V_RTN", 3], ["N"], ["T"]), names, fallback), [3, 0, 4]), "V_RTN first");
ok(same(hapiOffsets(info(["N"], ["T"]), names, fallback), fallback), "a name missing: the fallback");
ok(same(hapiOffsets(null, names, fallback), fallback) && same(hapiOffsets({}, names, fallback), fallback), "no info: the fallback");
ok(same(hapiOffsets({ parameters: [{ name: "Time" }, null] }, names, fallback), fallback), "a broken entry: the fallback");

console.log(`${passes} checks passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

#!/usr/bin/env node
/* The present of Helios Live (app.html?t=now): every rule that turns its numbers into words, and the strip's scale.
 *
 *   1  js/now-words.js, text by text, on states made here
 *   2  js/now-state.js's own rules, and the scale of js/now-strip.js
 *   3  end to end: the answers of tools/conditions_sets.js through js/hso-now.js (its own parsing), js/now-state.js and
 *      js/now-words.js, for every set, at a fixed present; and at other presents for what must never happen
 *   4  the page: its scripts are there, and nothing of the test data is in it
 *
 * No requests: what the page's code asks for is answered from the sets. Run: node tools/conditions_check.js
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, ".."), js = (f) => require(path.join(ROOT, "js", f));
const R = js("now-rules.js"), A = js("aurora-now.js"), S = js("now-state.js"), W = js("now-words.js"), T = js("now-strip.js"), CME = js("cme.js");
let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const is = (got, want, what) => ok(got === want, `${what}: "${got}", not "${want}"`);
const near = (a, b, d, what) => ok(Math.abs(a - b) <= d, `${what}: ${a}, not ${b} ± ${d}`);
const MIN = 60e3, H = 3600e3, DAY = 24 * H, at = (s) => Date.parse(s), plain = (s) => s.replace(/\u00a0/g, " ");
const parts = (l) => l.value.map(p => (typeof p === "string" ? p : `[${p.scale}${p.level}]`)).join(" ");
const NOW = at("2026-12-23T04:40:20Z");

// ───────────────────────── 1  the words ─────────────────────────
/** A quiet present with every feed answered; `x` changes it. */
const calm = (x) => Object.assign({ t: NOW, asked: () => true, fresh: () => true, silent: false, asking: false, kp: 1.33, G: 0, S: 0, R: 0, updated: NOW - 2 * MIN, xray: { v: 9.7e-7 }, protons: { v: 0.25 }, rows: [], l1: { t: NOW - 3 * MIN },
  wind: { v: 348.2, n: 5, bz: -1.2 }, windOK: true, lag: 68, ahead: 68 * MIN, windKnown: true, front: null, standoff: 11.02, geo: 6.6, kpNext: { t: NOW + DAY, k: 2.33 }, watches: [], warnings: [], donki: "ready", cmes: [],
  flaresKnown: true, flare: null, kpKnown: true, kpMax: { t: NOW - 5 * H, k: 1.67, whole: true, from: NOW - DAY, to: NOW }, events: [] }, x);
/** The view: south, a forecast with its reach on both sides ({ low, top, any }), had. */
const none = { p: 0 }, spot = (p, lat, lon) => ({ p, lat, lon });
const view = (north, x = {}) => ({ south: false, had: false, forecast: north && { at: at("2026-12-23T05:18Z"), obs: at("2026-12-23T04:37Z"), reach: { 1: north, "-1": north } }, ...x });
const faint = { low: null, top: spot(12, 64, -68), any: spot(14, 70, 20) }, strong = { low: 45.3, top: spot(62, 53, -114), any: spot(70, 60, 30) };

// the sentence: the first case that fits
is(W.sentence(calm({ silent: true, asking: true }), view(null), 2000), "Asking NOAA for the present.", "asking");
is(W.sentence(calm({ silent: true, asking: true }), view(null), 9000), "NOAA has not answered yet. The globe shows the night side and a typical oval.", "asking for long");
is(W.sentence(calm({ silent: true }), view(null)), "NOAA does not answer. The globe shows the night side and a typical oval.", "refused");
is(W.sentence(calm({ silent: true }), view(null, { away: true })), "NOAA does not answer.", "refused, with another view in front");
is(W.sentence(calm({ kp: 5, G: 1 }), view(strong)), "Minor geomagnetic storm (G1). The aurora may be seen as far south as 46° N.", "a storm and the aurora's reach");
is(W.sentence(calm({ kp: 5, G: 1 }), view(strong, { south: true })), "Minor geomagnetic storm (G1). The aurora may be seen as far north as 46° S.", "from the south");
is(W.sentence(calm({ kp: 5, G: 1 }), view(faint)), "Minor geomagnetic storm (G1).", "a storm without a line says nothing of the aurora");
is(W.sentence(calm({ R: 3 }), view(strong)), "Strong radio blackout (R3).", "a flare does nothing for the aurora");
is(W.sentence(calm({ S: 2, R: 1 }), view(strong)), "Moderate radiation storm (S2). The aurora may be seen as far south as 46° N.", "the highest of the three scales");
is(W.sentence(calm({ kp: 3 }), view(strong)), "Unsettled. The aurora may be seen as far south as 46° N.", "Kp's word below G1");
const dim = { low: null, top: spot(6, 68, -68), any: spot(8, 72, 20) };
is(W.sentence(calm({}), view(faint)), "Quiet. The aurora is faint.", "quiet, with a chance of 12 % in the dark: too faint for a line, but not only in the far north");
is(W.sentence(calm({}), view(dim)), "Quiet. The aurora is faint and stays far north.", "quiet, with less than 10 % anywhere in the dark");
is(W.sentence(calm({}), view(dim, { south: true })), "Quiet. The aurora is faint and stays far south.", "the same from the south");
is(W.sentence(calm({}), view({ low: null, top: spot(9, 64, -68), any: spot(40, 70, 20) })), "Quiet. The aurora is in daylight.", "an aurora over the day side is not called faint");
is(W.sentence(calm({}), view(null)), "Quiet.", "without a forecast nothing is said of the aurora");
is(W.sentence(calm({ kp: NaN }), view(faint)), "NOAA's Kp does not answer. The aurora is faint.", "without Kp");
is(plain(W.sentence(calm({ kp: NaN, kpLast: { t: at("2026-12-22T21:00Z"), to: at("2026-12-23T00:00Z") } }), view(faint))), "NOAA's newest Kp is from Dec 22, 21 to 00 UTC. The aurora is faint.", "NOAA's newest Kp is of yesterday: that is no silence");
is(plain(W.sentence(calm({ t: at("2026-12-23T14:40Z"), kp: NaN, kpLast: { t: at("2026-12-23T06:00Z"), to: at("2026-12-23T09:00Z") } }), view(null))), "NOAA's newest Kp is from 06 to 09 UTC.", "or of this morning");
is(plain(W.sentence(calm({ t: at("2026-12-23T14:40Z"), kp: NaN, kpLast: { t: at("2026-12-23T09:58Z") } }), view(null))), "NOAA's newest Kp is from 09:58 UTC.", "or a minute of its estimate, newer than its list");
is(W.sentence(calm({ kp: NaN, kpWait: true }), view(null)), "Asking NOAA for Kp.", "and one that is still to come is no silence either");
const front = (kind, bz, v) => ({ kind, bz, v, arr: at("2026-12-23T05:42Z") });
is(plain(W.sentence(calm({ front: front("turn", -9, 400) }), view(faint))), "Quiet. A southward magnetic field reaches Earth about 05:42 UTC and may brighten the aurora.", "a turn on its way");
is(plain(W.sentence(calm({ front: front("jump", -12, 640) }), view(faint))), "Quiet. Faster wind with a southward field reaches Earth about 05:42 UTC and may brighten the aurora.", "faster wind with a southward field");
is(plain(W.sentence(calm({ front: front("jump", 4, 640) }), view(faint))), "Quiet. Faster wind reaches Earth about 05:42 UTC.", "faster wind with a northward field promises no aurora");
is(W.sentence(calm({ kp: 5, G: 1, front: front("turn", -9, 400) }), view(strong)), "Minor geomagnetic storm (G1). The aurora may be seen as far south as 46° N.", "a storm that is on goes before what is coming");
is(plain(W.sentenceAt(at("2026-12-22T21:00Z"), { kp: 6.33, what: "observed" })), "Dec 22, 21:00 UTC. Moderate storm (G2), Kp 6+.", "another time");
is(plain(W.sentenceAt(at("2026-12-22T21:00Z"), { kp: 6.33, what: "observed" }, { far: true })), "Dec 22, 21:00 UTC. At Earth: moderate storm (G2), Kp 6+.", "another time, beside another planet");
is(W.sentence(calm({ kp: 5, G: 1 }), view(strong, { away: true, far: true })), "At Earth: minor geomagnetic storm (G1). The aurora may be seen as far south as 46° N.", "beside the Sun or a planet the sentence says whose state it is");
is(W.sentence(calm({ kp: NaN }), view(faint, { away: true, far: true })), "At Earth: NOAA's Kp does not answer. The aurora is faint.", "and leaves NOAA its capitals");
is(W.sentence(calm({ silent: true }), view(null, { away: true, far: true })), "NOAA does not answer.", "a silent NOAA is no state of the Earth");
is(W.sentence(calm({ S: 2, R: 2 }), view(faint)), "Moderate radiation storm (S2) and radio blackout (R2).", "two storms of the same level are both named");
is(W.sentence(calm({ S: 3, R: 2 }), view(faint)), "Strong radiation storm (S3).", "of two levels the higher stands");
is(W.sentence(calm({ t: NOW + H }), view(strong)), "Quiet.", "a forecast more than 45 minutes old says nothing of the aurora now");
is(W.sentence(calm({ t: NOW + H, kp: 5, G: 1 }), view(strong)), "Minor geomagnetic storm (G1).", "nor in a storm");
is(plain(W.sentence(calm({ wind: { v: 401, n: 3, bz: -4.6 }, front: { kind: "turn", bz: -9, v: 400, arr: at("2026-12-23T05:42Z") } }), view(faint))), "Quiet. The magnetic field turns south again about 05:42 UTC and may brighten the aurora.", "a turn where the field is southward already");
is(plain(W.sentenceAt(at("2026-12-24T21:00Z"), { kp: 3, what: "forecast" })), "Dec 24, 21:00 UTC. Unsettled in NOAA's forecast, Kp 3.", "a coming time is NOAA's forecast");
is(plain(W.sentenceAt(at("2026-12-23T03:10Z"), { kp: 2.33, what: "estimated" })), "Dec 23, 03:10 UTC. Quiet, Kp 2+ (estimated).", "NOAA's estimate is named");
is(plain(W.sentenceAt(at("2026-12-26T03:00Z"), null)), "Dec 26, 03:00 UTC. Kp is not known for this time.", "a time without Kp");

// the six lines
const line = (key, m, v = view(faint), said = "", looked) => W.lines(m, v, said, looked).find(l => l.key === key), told = (l) => plain(`${parts(l)} | ${l.small}${l.warn ? " (!)" : ""}`);
is(W.lines(calm(), view(faint), "").map(l => l.name).join(", "), "Aurora, Solar wind, Next three days, Last 24 hours, Radio, radiation, Geosynchronous", "the lines and their order");
is(told(line("aurora", calm(), view(strong), "as far south as")), "up to 62 % chance overhead | near Edmonton, in the dark. Forecast for 05:18 UTC", "aurora: the highest chance in the dark, near a town");
is(told(line("aurora", calm(), view(strong), "Faster wind")), "up to 62 % chance overhead | near Edmonton, in the dark. In sight from 46° N. Forecast for 05:18 UTC", "aurora: the reach where the sentence does not say it");
is(told(line("aurora", calm(), view({ low: null, top: spot(9, 78, -170), any: none }))), "up to 9 % chance overhead | near 78° N, 170° W. Forecast for 05:18 UTC", "aurora: far from any town");
is(told(line("aurora", calm(), view({ low: null, top: none, any: spot(30, 69, 19) }))), "only in daylight | near Tromsø. Forecast for 05:18 UTC", "aurora: by day alone");
is(told(line("aurora", calm(), view({ low: null, top: none, any: none }))), "none forecast | Forecast for 05:18 UTC", "aurora: none");
is(told(line("aurora", calm(), view({ low: null, top: spot(2, -41, -55), any: spot(2, -41, -55) }))), "none forecast | Forecast for 05:18 UTC", "aurora: a stray 2 % is no place to name");
is(told(line("aurora", calm(), view({ low: null, top: spot(2, -41, -55), any: spot(12, 69, 19) }))), "only in daylight | near Tromsø. Forecast for 05:18 UTC", "aurora: a stray 2 % in the dark, the aurora itself by day");
is(told(line("aurora", calm(), view({ low: null, top: spot(3, 78, -170), any: spot(3, 78, -170) }))), "up to 3 % chance overhead | near 78° N, 170° W. Forecast for 05:18 UTC", "aurora: from 3 % on it counts, as on a town's card");
is(told(line("aurora", calm({ t: NOW + 2 * H }), view(strong), "as far")), "up to 62 % chance overhead | near Edmonton, in the dark. Old forecast, for 05:18 UTC (!)", "aurora: an old forecast says so");
is(told(line("aurora", calm(), view(null))), "– | ", "aurora: asked for (the sentence says so)");
is(told(line("aurora", calm({ asked: () => false }), view(null))), "no answer | the typical oval is drawn", "aurora: no answer");
is(told(line("aurora", calm(), view(null, { had: true }))), "forecast is old | the typical oval is drawn", "aurora: a forecast too old to draw");
is(told(line("wind", calm())), "348 km/s, B_z −1 nT | now at Earth, measured at L1", "wind");
is(told(line("wind", calm({ wind: { v: 401, n: 3, bz: 2.6 } }))), "401 km/s, B_z +3 nT | now at Earth, measured at L1", "wind: a northward field has its sign");
is(told(line("wind", calm({ front: front("turn", -9.4, 400) }))), "348 km/s, B_z −1 nT | turning south, to −9 nT, about 05:42 UTC, an estimate", "wind: a turn on its way");
is(told(line("wind", calm({ wind: { v: 401, n: 3, bz: 2.6, t: at("2026-12-23T03:32Z") } }))), "401 km/s, B_z +3 nT | now at Earth, measured at L1 at 03:32 UTC", "wind: the minute it was measured");
is(told(line("wind", calm({ wind: { v: 401, n: 3, bz: -4.6 }, front: front("turn", -9.4, 400) }))), "401 km/s, B_z −5 nT | south again, to −9 nT, about 05:42 UTC, an estimate", "wind: a turn after a northward stretch, the field at Earth still southward");
is(told(line("wind", calm({ front: front("jump", -9.4, 640) }))), "348 km/s, B_z −1 nT | faster, 640 km/s, about 05:42 UTC, an estimate", "wind: faster wind on its way");
is(told(line("wind", calm({ windOK: false, l1: { t: NOW - 332 * MIN } }))), "old data | the last minute from L1 is 5 h 32 min old (!)", "wind: old");
is(told(line("wind", calm({ windOK: false, wind: null, l1: null, asked: () => false }))), "no answer | ", "wind: no answer");
const cme = (arrival, x = {}) => ({ cme: { start: at("2026-12-22T13:40Z"), analysis: { speed: 1520 }, link: "https://example.org" }, arrival: at(arrival), from: at(arrival) - 12 * H, to: at(arrival) + 12 * H, glancing: false, runs: 1, band_h: 12, ...x });
is(told(line("ahead", calm())), "no geomagnetic storm | in NOAA's forecast, Kp at most 2+", "ahead: nothing");
is(told(line("ahead", calm({ kpNext: { t: at("2026-12-24T09:00Z"), k: 6 } }))), "[G2] forecast Dec 24 | Kp 6, NOAA", "ahead: a storm in the Kp forecast");
is(told(line("ahead", calm({ cmes: [cme("2026-12-25T10:00Z")] }))), "A CME may arrive Dec 25 | NASA DONKI, a model's estimate. No geomagnetic storm in NOAA's forecast, Kp at most 2+", "ahead: a CME has its day");
is(told(line("ahead", calm({ cmes: [cme("2026-12-27T00:20Z", { runs: 0, band_h: 15 })] }))), "A CME may arrive Dec 27, no model run yet | NASA DONKI, by its speed and drag. No geomagnetic storm in NOAA's forecast, Kp at most 2+", "ahead: a CME without a model run is told of too");
is(told(line("ahead", calm({ cmes: [cme("2026-12-25T10:00Z"), cme("2026-12-26T10:00Z")], kpNext: { t: at("2026-12-25T09:00Z"), k: 5.67 } }))), "[G2] forecast Dec 25 | Kp 6−, NOAA. 2 CMEs may arrive Dec 25 and 26", "ahead: a storm and CMEs");
is(told(line("ahead", calm({ warnings: [{ k: 7, more: true, until: at("2026-12-23T13:40Z") }] }))), "[G3] or more until 13:40 UTC | Strong storm or stronger, NOAA's warning", "ahead: a warning");
is(told(line("ahead", calm({ watches: [{ issued: NOW - H, days: [{ t: at("2026-12-24T00:00Z"), g: 3 }, { t: at("2026-12-25T00:00Z"), g: 1 }] }] }))), "[G3] possible Dec 24 | Strong storm, NOAA's watch", "ahead: a watch");
is(told(line("ahead", calm({ protonWarning: { s: 1, until: at("2026-12-23T22:00Z") } }))), "[S1] or more until 22:00 UTC | Minor radiation storm or stronger, NOAA's warning. No geomagnetic storm in NOAA's forecast, Kp at most 2+", "ahead: a radiation storm alone");
is(told(line("ahead", calm({ protonWarning: { s: 2, until: at("2026-12-23T22:00Z") }, warnings: [{ k: 6, more: false, until: at("2026-12-23T23:59Z") }] }))), "[G2] expected until 23:59 UTC | Moderate storm, NOAA's warning. Radiation storm (S2 or more) expected until 22:00 UTC", "ahead: a radiation storm beside a geomagnetic one");
is(told(line("ahead", calm({ kpNext: null, asked: () => false }))), "no answer | ", "ahead: no answer");
is(told(line("day", calm())), "Kp at most 2−, no flare listed | ", "day: quiet");
is(told(line("day", calm({ kpMax: { t: NOW, k: 9, whole: true }, flare: { max: "X3.9" } }))), "Kp reached 9, X3.9 flare | ", "day: a storm");
is(told(line("day", calm({ kp: 5.33, kpHours: { kp: 5.33, from: at("2026-12-23T00:00Z"), to: at("2026-12-23T03:00Z"), so: false } }))), "Kp at most 2−, no flare listed | Kp 5+ from 00 to 03 UTC", "day: which hours Kp stands for");
is(told(line("day", calm({ kp: 5.33, kpHours: { from: at("2026-12-23T00:00Z"), to: at("2026-12-23T03:00Z"), so: false, by: "estimate", kp: 5.33 } }))), "Kp at most 2−, no flare listed | Kp 5+ from 00 to 03 UTC (estimated)", "day: ended hours that NOAA has not listed yet are its estimate");
is(told(line("day", calm({ kp: 3.67, kpHours: { from: at("2026-12-23T00:00Z"), to: at("2026-12-23T03:00Z"), so: false, by: "list", kp: 3.67 }, kpRun: { t: at("2026-12-23T03:00Z"), k: 2.33, running: true } }))), "Kp at most 2−, no flare listed | Kp 4− from 00 to 03 UTC, 2+ so far since", "day: and what the running hours have reached");
is(told(line("day", calm({ kpMax: { t: NOW, k: 3.67, whole: false, from: at("2026-12-22T18:00Z"), to: NOW } }))), "Kp at most 4− since Dec 22 18:00 UTC, no flare listed | ", "day: Kp's list is missing: only the known hours are spoken for");
is(told(line("day", calm({ kpMax: { t: NOW, k: 1.33, whole: false, from: NOW - DAY, to: at("2026-12-23T00:00Z") } }))), "Kp at most 1+ until 00:00 UTC, no flare listed | ", "day: Kp stopped");
is(told(line("day", calm({ kpMax: { t: NOW, k: 6, whole: false, from: at("2026-12-22T18:00Z"), to: NOW } }))), "Kp reached 6, no flare listed | ", "day: a storm seen is a storm seen");
is(told(line("day", calm({ kp: 5.33, kpHours: { kp: 5.33, from: at("2026-12-23T03:00Z"), to: NOW, so: true } }))), "Kp at most 2−, no flare listed | Kp 5+ so far since 03 UTC", "day: the hours still run");
is(told(line("day", calm({ flaresKnown: false }))), "Kp at most 2− | ", "day: flares not answered are not said to be absent");
is(told(line("day", calm({ kpMax: null, flaresKnown: false, asked: () => false }))), "no answer | ", "day: no answer");
{ const L = NOW - 5 * H, ev = (h) => ({ t: NOW - h * H });
  is(told(line("day", calm({ events: [ev(1), ev(3), ev(9)] }), view(faint), "", L)), "Kp at most 2−, no flare listed | 2 new since you looked, 23:40 UTC", "day: what is new since the last look");
  is(told(line("day", calm({ events: [ev(9)] }), view(faint), "", L)), "Kp at most 2−, no flare listed | nothing new since you looked, 23:40 UTC", "day: nothing new"); }
is(told(line("sun", calm())), "both quiet | X-rays B9.7, protons 0.3 pfu", "sun: quiet");
is(told(line("sun", calm({ xray: { v: 9.7e-7, t: NOW - 3 * MIN }, protons: { v: 0.25, t: NOW - 7 * MIN } }))), "both quiet | X-rays B9.7, protons 0.3 pfu, 04:33 UTC", "sun: when they were measured (the older of the two)");
is(told(line("sun", calm({ xray: { v: 2.4e-4 }, R: 3 }))), "[R3] strong blackout | X-rays X2.4, protons 0.3 pfu", "sun: a blackout");
is(told(line("sun", calm({ protons: { v: 128.4 }, S: 2 }))), "[S2] moderate radiation storm | X-rays B9.7, protons 128 pfu", "sun: a radiation storm");
is(told(line("sun", calm({ xray: { v: 6e-5 }, R: 2, protons: { v: 128.4 }, S: 2 }))), "[R2] blackout [S2] storm | X-rays M6.0, protons 128 pfu", "sun: both");
is(told(line("sun", calm({ protons: null }))), "no radio blackout | X-rays B9.7, protons not known", "sun: one feed silent is not called quiet");
is(told(line("sun", calm({ xray: null }))), "no radiation storm | X-rays not known, protons 0.3 pfu", "sun: the other feed silent");
is(told(line("sun", calm({ xray: null, protons: null, asked: () => false }))), "no answer | ", "sun: no answer");
// a file that is not there is named, with when it is asked for again; one that has only just been asked for is not
{ const none = { wind: null, windOK: false, l1: null }, w = (lack, asked = false) => told(line("wind", calm({ ...none, asked: () => asked, lack: () => lack })));
  is(w(null, true), "– | ", "a file just asked for"); is(w({ late: true }, true), "– | waiting for NOAA's wind from L1", "one that takes long");
  is(w({ next: NOW + 20e3 }), "no answer | NOAA's wind from L1 did not come. Asking again", "asked again within the minute"); is(w({ next: NaN }), "no answer | NOAA's wind from L1 did not come. Asking again", "asked again now");
  is(w({ next: NOW + 4 * MIN }), "no answer | NOAA's wind from L1 did not come. Asked again at 04:44\u00a0UTC".replace("\u00a0", " "), "asked again later");
  is(told(line("day", calm({ kpMax: null, kpHours: null, flaresKnown: true, flare: null, lack: () => ({ next: NaN }) }))), "no flare listed | NOAA's Kp did not come. Asking again", "the day without Kp says so"); }
is(told(line("craft", calm())), "inside the magnetosphere | model magnetopause at 11.0 R_E, these satellites at 6.6", "satellites: inside");
is(told(line("craft", calm({ standoff: 5.93 }))), "some may be outside the magnetosphere | model magnetopause at 5.9 R_E, these satellites at 6.6 (!)", "satellites: the magnetopause inside geosynchronous orbit");
is(told(line("craft", calm({ windOK: false }))), "not known now | model magnetopause at 11.0 R_E for the last wind measured (!)", "satellites: for old wind");
is(told(line("craft", calm({ standoff: NaN }))), "not known without the wind | ", "satellites: without the wind");
is(told(line("craft", calm({ standoff: NaN, wind: { v: 520, n: NaN, bz: -9 } }))), "not known without the wind's density | ", "satellites: without its density"); is(told(line("craft", calm({ standoff: NaN, wind: null, windOK: false, untimed: "speed" }))), "not known without the wind's speed | ", "satellites: without its speed");

// one place
const q0 = { lat: 52.4, lon: -113.5, chance: 41, aurora: "over", light: "dark", near: { km: 0, toward: "north", bearing: 0, high: 90 }, next: { ms: at("2026-12-23T14:20Z"), down: false }, moon: { height: 46, lit: 0.99 } };
const P = (x, o = {}) => { const p = W.place({ ...q0, ...x }, { at: at("2026-12-23T05:18Z"), t: NOW, ...o }); for (const k of ["head", "where", "light", "moon", "note"]) p[k] = plain(p[k]); return p; };
{ const p = P({}, { clock: () => "07:20" });
  is([p.head, p.where, p.light, p.moon].join(" "), "Aurora may be overhead. OVATION gives a 41 % chance overhead. Dark until 14:20 UTC, 07:20 on your clock. The Moon is 46° up, 99 % lit. Faint aurora is lost in its light.", "a place under the aurora");
  is(p.note, "The sky above is drawn from the forecast for 05:18 UTC, not a picture. Cloud is not known here.", "the note under it"); }
is(P({}).light, "Dark until 14:20 UTC.", "a reader on UTC is not told the time twice");
is(P({ aurora: "sight", chance: 0, near: { km: 643, toward: "north", bearing: 4, high: 5.2 } }).head, "Aurora may be in sight.", "in sight");
is(P({ aurora: "sight", chance: 0, near: { km: 643, toward: "north", bearing: 4, high: 5.2 } }).where, "Its edge is 640 km to the north, up to 5° above the horizon.", "how far and how high");
is(P({ aurora: "sight", chance: 0, near: { km: 880, toward: "northeast", bearing: 40, high: 0.4 } }).where, "Its edge is 880 km to the northeast, on the horizon.", "on the horizon");
is(P({ aurora: "far", chance: 0, near: { km: 1432, toward: "north", bearing: 4, high: -3 } }).head, "No aurora in sight.", "too far");
is(P({ aurora: "far", chance: 0, near: { km: 1432, toward: "north", bearing: 4, high: -3 } }).where, "A chance of 18 % or more begins 1,400 km to the north.", "a far edge: what begins there, for green nearer by may be fainter");
is(P({ aurora: "far", chance: 6, moon: { height: 30, lit: 0.4 } }).head, "A faint aurora is possible.", "a small chance overhead");
{ const p = P({ aurora: "far", chance: 11 }); is([p.head, p.where, p.moon].join(" "), "A faint aurora is possible, but the Moon is bright. OVATION gives an 11 % chance overhead. The Moon is 46° up, 99 % lit.", "under a bright Moon the head says so, once"); }
is(P({ aurora: "far", chance: 0, near: { km: 1432, toward: "north", bearing: 4, high: -3 } }).moon, "The Moon is 46° up, 99 % lit.", "where no aurora is in sight the Moon hides none");
is([1, 8, 11, 12, 18, 28, 80, 88, 90].map(W.an).join(" "), "a an an a an a an an a", "a or an before a number");
is(P({ aurora: "far", chance: 0, near: null }).where, "The forecast aurora is faint and far to the north.", "no edge at all");
is(P({ lat: -45, aurora: "far", chance: 0, near: null }).where, "The forecast aurora is faint and far to the south.", "no edge at all, in the south");
is(P({ light: "day", next: { ms: at("2026-12-23T23:10Z"), down: true } }).head, "Aurora above, but in daylight.", "by day");
is(P({ light: "day", next: { ms: at("2026-12-23T23:10Z"), down: true } }).light, "Daylight. Dark from 23:10 UTC, Dec 23.", "when it gets dark: with the day where it is far off");
is(P({ light: "day" }).moon, "", "by day the Moon is not spoken of");
is(P({ light: "dusk", next: { ms: at("2026-12-23T05:30Z"), down: true } }).light, "Twilight. Dark from 05:30 UTC.", "twilight before the night");
is(P({ light: "dusk", next: { ms: at("2026-12-23T05:30Z"), down: false } }).light, "Twilight.", "twilight after it");
is(P({ light: "day", next: null }).light, "It does not get dark there in the next two days.", "midnight sun");
is(P({ light: "dark", next: null }).light, "Dark all day.", "polar night");
is(P({ moon: { height: -3, lit: 0.99 } }).moon, "The Moon is below the horizon.", "the Moon down");
is(P({ moon: { height: 20, lit: 0.4 } }).moon, "The Moon is 20° up, 40 % lit.", "a half Moon hides nothing");
{ const p = P({}, { at: null }); is(`${p.head}|${p.where}`, "|Kp is not known for this time.", "another time than the present, without a Kp"); is(p.note, "The sky above is drawn from the stars and the Moon alone, not a picture. Cloud is not known here.", "its drawing"); }
// another time than the present: the oval typical for its Kp speaks, by name
{ const T = (o, kp = 5, x = {}) => P({ aurora: "far", chance: 0, near: null, ...x }, { at: null, t: at("2026-12-25T06:00Z"), typical: { kp, what: "forecast", o } });
  { const p = T({ state: "over", km: 0, toward: "north", bearing: 0, high: 90 }); is(`${p.head} ${p.where}`, "Aurora may be overhead. For Kp 5, NOAA's forecast, the typical oval is overhead.", "the typical oval overhead");
    is(p.note, "The sky above is drawn from the typical oval for Kp 5, not a picture. Cloud is not known here.", "and its sky says so"); }
  { const p = T({ state: "sight", km: 412, toward: "northeast", bearing: 40, high: 10.2 }); is(`${p.head} ${p.where}`, "Aurora may be in sight. For Kp 5, NOAA's forecast, the typical oval has its edge 410 km to the northeast, up to 10° above the horizon.", "in sight"); is(p.toward, 40, "the drawn sky looks that way"); }
  { const p = T({ state: "far", km: 1320, toward: "north", bearing: 4, high: -3 }, 7.67); is(`${p.head} ${p.where}`, "Far from the typical oval. For Kp 8−, NOAA's forecast, the typical oval has its edge 1,300 km to the north. In a strong storm it can reach farther.", "far, in a strong storm"); }
  { const p = T({ state: "faint", km: 412, toward: "north", bearing: 4, high: 10.2 }, 2.33); is(`${p.head} ${p.where}`, "No aurora in sight. For Kp 2+, NOAA's forecast, the typical oval has its edge 410 km to the north. At so low a Kp it is faint.", "within 8° of a quiet oval"); }
  is(T({ state: "over", km: 0, toward: "north", bearing: 0, high: 90 }, 5, { light: "day", next: { ms: at("2026-12-25T23:10Z"), down: true } }).head, "Aurora above, but in daylight.", "by day"); }
is(P({ light: "bright", next: { ms: at("2026-12-23T05:30Z"), down: true } }).head, "Aurora above, but the sky is too bright.", "the Sun just set: twilight, not daylight");
is(P({ light: "bright", next: { ms: at("2026-12-23T05:30Z"), down: true } }).light, "Bright twilight. Dark from 05:30 UTC.", "bright twilight");
is(P({ light: "bright", aurora: "far", chance: 7, next: { ms: at("2026-12-23T05:30Z"), down: true } }).head, "A faint aurora is possible, but the sky is too bright.", "a small chance is not called aurora above");
is(P({ moon: { height: 4, lit: 0.99 } }).moon, "The Moon is 4° up, 99 % lit.", "a full Moon at the horizon hides little");
// the night that runs or comes, by Kp alone
{ const n = (x, clock = () => "", t = NOW) => plain(W.tonight({ from: at("2026-12-24T01:00Z"), to: at("2026-12-24T10:00Z"), now: false, all: false, kp: 4.67, best: { state: "sight", kp: 4.67, a: at("2026-12-24T03:00Z"), b: at("2026-12-24T09:00Z") }, ...x }, clock, t));
  const alaska = (ms, d) => { const s = new Date(ms - 9 * H).toISOString(); return d && new Date(ms).toISOString().slice(0, 10) !== s.slice(0, 10) ? `Dec ${+s.slice(8, 10)} ${s.slice(11, 16)}` : s.slice(11, 16); };
  is(n({}, alaska, at("2026-12-23T20:00Z")), "Tonight, by NOAA's Kp alone (5−): it may come in sight between 03:00 and 09:00 UTC (18:00 to 00:00 on your clock).", "a night that begins on the reader's day is tonight, though it is tomorrow in UTC");
  is(n({}, alaska, at("2026-12-23T04:00Z")).slice(0, 10), "Next night", "the night of the reader's next day is not");
  is(n({}, () => "", at("2026-12-24T00:10Z")).slice(0, 8), "Tonight,", "nor needs a reader on UTC another day");
  is(n({}), "Next night, by NOAA's Kp alone (5−): it may come in sight between 03:00 and 09:00 UTC.", "the next night");
  is(n({ now: true, best: { state: "over", kp: 5.33, a: at("2026-12-23T06:00Z"), b: at("2026-12-23T06:00Z") } }, () => "21:00"), "Until it gets light, by NOAA's Kp alone (5+): it may stand overhead about 06:00 UTC (21:00 on your clock).", "this night, with the reader's clock");
  is(n({ now: true, from: NOW, best: { state: "over", kp: 5.33, a: NOW, b: at("2026-12-23T09:00Z") } }, () => "00:00"), "Until it gets light, by NOAA's Kp alone (5+): it may stand overhead until about 09:00 UTC (00:00 on your clock).", "from now on");
  is(n({ kp: 3.67, best: { state: "faint", kp: 2, a: NOW, b: NOW } }), "Next night, by NOAA's Kp alone (4−): at most a faint aurora.", "a faint oval near by: no Kp is called too little for a place");
  // hours without a Kp (helios-website issue 38): the issue's own night, from 18:00 to 02:00 UTC, with one look at it, and with all of it
  { const a = at("2027-01-01T18:00Z"), b = at("2027-01-02T02:00Z"), h = (x) => a + x * H, q = (o, clock = () => "") => plain(W.tonight({ from: a, to: b, now: true, all: false, kp: 1, best: { state: "far", kp: 1, a, b: a }, hours: [], gaps: [], ...o }, clock, a)), gap = (...L) => L.map(([x, y]) => ({ from: h(x), to: h(y) })), far = (x) => ({ state: "far", kp: 1, a, b: h(x) }), over = (x, y) => ({ state: "over", kp: 5, a: h(x), b: h(y) }), NO = "NOAA's Kp forecast has no numbers";
    is(q({ best: far(8) }), "Until it gets light, by NOAA's Kp alone (1): no aurora in sight.", "a quiet night with all its hours");
    is(q({ gaps: gap([0.5, 8]) }), `Until it gets light, by NOAA's Kp alone (1): no aurora in sight, as far as it has numbers. ${NO} from 18:30 to 02:00 UTC.`, "one look is no quiet night");
    is(q({ gaps: gap([0.5, 8]), none: true }), "Until it gets light, by NOAA's Kp alone (1): no aurora in sight, as far as it has numbers. NOAA's Kp forecast is missing.", "and the present's Kp alone is none either");
    is(q({ best: far(2.5), gaps: gap([3, 6]) }, (ms) => new Date(ms - 6 * H).toISOString().slice(11, 16)), `Until it gets light, by NOAA's Kp alone (1): no aurora in sight, as far as it has numbers. ${NO} from 21:00 to 00:00 UTC (15:00 to 18:00 on your clock).`, "three hours in the middle, on the reader's clock too");
    is(q({ kp: 2, best: { state: "faint", kp: 2, a, b: a }, gaps: gap([0, 3], [6, 8]) }), `Until it gets light, by NOAA's Kp alone (2): at most a faint aurora, as far as it has numbers. ${NO} from 18:00 to 21:00 and from 00:00 to 02:00 UTC.`, "a faint one, both ends missing");
    is(q({ kp: 7, best: far(2.5), gaps: gap([3, 6]) }), `Until it gets light, by NOAA's Kp alone (7): far from the typical oval, as far as it has numbers. In a strong storm it can reach farther. ${NO} from 21:00 to 00:00 UTC.`, "in a strong storm");
    is(q({ best: over(0, 2.5), gaps: gap([3, 6]) }), `Until it gets light, by NOAA's Kp alone (5): it may stand overhead between 18:00 and 20:30 UTC. ${NO} from 21:00 to 00:00 UTC.`, "a stretch that ends at a gap is not said to last until then");
    is(q({ best: over(0, 4.5), gaps: gap([6, 8]) }), `Until it gets light, by NOAA's Kp alone (5): it may stand overhead until about 22:30 UTC. ${NO} from 00:00 to 02:00 UTC.`, "one that ends before it is"); is(q({ best: over(6, 8), gaps: gap([3, 6]) }), `Until it gets light, by NOAA's Kp alone (5): it may stand overhead between 00:00 and 02:00 UTC. ${NO} from 21:00 to 00:00 UTC.`, "one that begins after it");
    is(q({ to: h(24), all: true, gaps: gap([3, 6], [9, 12], [15, 18], [21, 24]) }), `In the next 24 hours, by NOAA's Kp alone (1): no aurora in sight, as far as it has numbers. ${NO} for about 12 hours in all, between 21:00 and 18:00 UTC.`, "more than three parts are counted");
    is(q({ best: null, gaps: gap([0, 8]) }), "Until it gets light: NOAA's Kp forecast does not reach there.", "none at all: as before"); }
  is(n({ kp: 3.67, best: { state: "far", kp: 2, a: NOW, b: NOW } }), "Next night, by NOAA's Kp alone (4−): no aurora in sight.", "far from the oval");
  is(n({ kp: 9, best: { state: "far", kp: 9, a: NOW, b: NOW } }), "Next night, by NOAA's Kp alone (9): far from the typical oval. In a strong storm it can reach farther.", "far from the oval in an extreme storm, whose aurora has been seen from Florida: none in sight is not said");
  is(n({ best: null }), "Next night: NOAA's Kp forecast does not reach there.", "no forecast for it"); }
is(P({}, { then: true }).note, "The sky above is drawn from the forecast for 05:18 UTC, not a picture. Cloud is not known here for this time.", "a town with an airport, at a time without its report");
is(plain(W.cloud({ sky: "overcast", station: "Red Deer", km: 7.4, t: at("2026-12-23T05:00Z") })), "Overcast at 05:00 UTC, reported by Red Deer, 7 km away.", "a reported sky");
is(plain(W.cloud({ sky: "clear", station: "Red Deer", km: 0.4, t: at("2026-12-23T05:00Z") })), "Clear at 05:00 UTC, reported by Red Deer, less than 1 km away.", "a report from the place itself");
is(plain(W.cloud({ sky: "no cloud below about 3,700 m", limit: "The station is automatic and sees no higher.", station: "airport PABA", km: 12, t: at("2026-12-23T05:00Z") })), "No cloud below about 3,700 m at 05:00 UTC, reported by airport PABA, 12 km away. The station is automatic and sees no higher.", "what its station cannot see");
{ const p = P({}, { rep: { sky: "overcast", station: "airport CYZF", km: 8, t: at("2026-12-23T04:00Z") } }); is(plain(p.cloud), "Overcast at 04:00 UTC, reported by airport CYZF, 8 km away.", "a report has a line of its own"); is(p.note, "The sky above is drawn from the forecast for 05:18 UTC, not a picture.", "and the note no longer says that cloud is not known"); }
is(P({}).cloud, "", "without a report no such line");
// the names of the lines on the globe, about five words, and what they say in full where the pointer is
{ const T0 = Date.parse("2026-12-24T03:00Z"), of = (o) => ({ low: 51.6, south: false, ...o }), N = (o) => plain(W.lineName(of(o))), F = (o) => plain(W.lineSays(of(o)));
  is(N({ what: "over" }), "aurora may reach 52° N", "the outline"); is(N({ what: "over", south: true }), "aurora may reach 52° S", "the outline in the south"); is(N({ what: "over", typical: true, kp: 6 }), "typical oval for Kp 6", "the outline of the typical oval");
  is(N({ what: "sight" }), "may be seen from here", "the dashed line"); is(N({ what: "sight", typical: true }), "may be seen from about here", "the dashed line by Kp"); const U = { now: T0 - 6 * 3600e3, own: { zone: "UTC", h12: false } }; is(N({ what: "ahead", t: T0, kp: 6, ...U }), "may be seen Thu 03–06 UTC", "the dotted line on a clock in UTC"); is(N({ what: "ahead", t: T0 + 18 * 3600e3, kp: 5, ...U }), "may be seen Thu 21–00 UTC", "up to midnight");
  // the same hours on the reader's own clock: [zone, 12 hours, how long before them it is now, what is said]
  for (const [zone, h12, before, said] of [["America/Anchorage", true, 2, "tonight 6–9 PM AKST"], ["America/Anchorage", true, 20, "tomorrow 6–9 PM AKST"], ["America/Anchorage", true, 50, "Wed 6–9 PM AKST"], ["America/Los_Angeles", true, 2, "tonight 7–10 PM PST"], ["America/New_York", true, 1, "tonight 10 PM–1 AM EST"],
    ["America/Chicago", false, 1, "tonight 21:00–00:00 CST"], ["America/St_Johns", true, 1, "tonight 11:30 PM–2:30 AM NST"], ["Europe/Berlin", false, 3, "today 04:00–07:00 CET"], ["Europe/Berlin", false, 5, "tomorrow 04:00–07:00 CET"], ["Europe/London", false, 1, "today 03:00–06:00 GMT"], ["Asia/Kolkata", true, 1, "today 8:30–11:30 AM IST"], ["Asia/Kathmandu", true, 1, "today 8:45–11:45 AM GMT+5:45"],
    ["Asia/Tokyo", true, 1, "today 12–3 PM GMT+9"], ["Australia/Sydney", true, 1, "today 2–5 PM AEDT"], ["Pacific/Auckland", true, 2, "today 4–7 PM NZDT"], ["Not/AZone", true, 1, "Thu 03–06 UTC"]]) {
    const o = { what: "ahead", t: T0, kp: 6, now: T0 - before * 3600e3, own: { zone, h12 } }; is(N(o), `may be seen ${said}`, `${zone}, ${before} h before`); is(F(o), `NOAA forecasts a G2 storm for ${said}${/UTC/.test(said) ? "" : " (Thu 03–06 UTC)"}. Aurora may then be seen from about here. It is dark here then.`, `${zone} in full, with UTC beside it`); }
  { const t = Date.parse("2026-07-01T03:00Z"), o = (zone) => ({ what: "ahead", t, kp: 6, now: t - 3600e3, own: { zone, h12: true } }); is(N(o("America/Anchorage")), "may be seen tonight 7–10 PM AKDT", "summer time"); is(N(o("Europe/London")), "may be seen today 4–7 AM BST", "summer time in London"); }
  is(N({ what: "ahead", t: T0, kp: 6, now: T0 + 2.5 * 3600e3, own: { zone: "America/New_York", h12: true } }), "may be seen Wed 10 PM–1 AM EST", "begun yesterday on that clock");
  is(F({ what: "over" }), "Aurora may be overhead down to 52° N, by the forecast.", "the outline in full"); is(F({ what: "over", south: true }), "Aurora may be overhead as far north as 52° S, by the forecast.", "in the south"); is(F({ what: "over", typical: true, kp: 6 }), "The oval that is typical for Kp 6. It comes down to about 52° N.", "the typical oval in full");
  is(F({ what: "sight" }), "Aurora may be seen from here under a clear sky.", "the dashed line in full"); is(F({ what: "sight", typical: true }), "Aurora may be seen from about here. This line goes by Kp alone.", "and by Kp"); is(F({ what: "ahead", t: T0, kp: 6, ...U }), "NOAA forecasts a G2 storm for Thu 03–06 UTC. Aurora may then be seen from about here. It is dark here then.", "the dotted line in full"); is(F({ what: "ahead", t: T0, kp: 8, ...U }), "NOAA forecasts a G4 storm for Thu 03–06 UTC. Aurora may then be seen at least from here. It is dark here then.", "a strong storm: the typical oval says too little"); }
// the degree that is said: a whole one, toward the pole of what falls between two
for (const [low, n] of [[51.6, 52], [51.2, 52], [51, 51], [54 - 8, 46], [45.99999999999992, 46], [46.00000000000001, 46]]) {
  is(plain(W.lineName({ what: "over", low, south: false })), `aurora may reach ${n}° N`, `${low}° in the name of the line`); is(plain(W.lineSays({ what: "over", typical: true, kp: 6, low, south: true })), `The oval that is typical for Kp 6. It comes as far north as about ${n}° S.`, `${low}° of the typical oval`);
  is(W.sentence(calm({ kp: 5, G: 1 }), view({ ...strong, low })), `Minor geomagnetic storm (G1). The aurora may be seen as far south as ${n}° N.`, `${low}° in the sentence`); is(told(line("aurora", calm(), view({ ...strong, low }), "Faster wind")).split(". ")[1], `In sight from ${n}° N`, `${low}° in the line of the aurora`);
  ok(plain(W.auroraPart(calm(), view(strong), [], null, null, { t: NOW + DAY, kp: 6, low }).ahead).includes(`It comes down to about ${n}° N.`), `${low}° of the dotted line`); }
// The sentence's degree and the one on the globe, on both sides of 28 made-up ovals: both are of NOAA's own cells. The page said "as far south as 42° N" beside "may reach 49° N",
// though the second line lies 8° from the first (2026-12-31). Were it dark everywhere they would be 8 apart each time; else one of the two can stand in twilight, and the other is of another longitude.
{ const sets = js("../tools/conditions_sets.js"), num = (s) => Number((/(\d+)°/.exec(plain(s)) || [])[1]); let both = 0, light = 0, past = 0, all = 0, eight = 0;
  for (const h of [0, 6, 12, 18]) for (const [mid, peak, width] of [[44, 90, 10], [47.3, 72, 17], [49.7, 86, 12], [52, 60, 9], [55.3, 50, 8], [58.7, 40, 8], [61, 35, 7]]) {
    const t = Date.UTC(2026, 11, 23, h), X = A.forecast(A.ovation(sets.ovation(t, mid, peak, width))), reach = A.reach(X, t), dark = A.darkAt([t, X.at]), any = () => true;
    for (const sg of [1, -1]) { const r = reach[sg], said = (over, low) => [num(W.lineName({ what: "over", low: over, south: sg < 0 })), num(W.sentence(calm({ kp: 5, G: 1 }), { south: sg < 0, had: false, forecast: { at: NOW, obs: NOW, reach: { [sg]: { ...r, low } } } }).split("as far")[1])];
      if (r.low !== null && r.over !== null) { const [over, seen] = said(r.over, r.low); both++; if (!X.under[sg].some(c => Math.abs(c.la) <= over && dark(c.la, c.lo))) light++; if (seen < r.low - 1e-6) past++; }
      const L = X.said || X.outline, least = A.lowestIn(L[sg], sg, any); if (least === null || A.lowestIn(X.outline[sg].map((o, i) => (isFinite(o) ? X.edge[sg][i] : NaN)), sg, any) > A.lowestIn(X.edge[sg], sg, any)) continue;   // (its lowest cell belongs to no line)
      const [over, seen] = said(least, A.lowestIn(X.sight[sg], sg, any)); all++; if (over - seen === 8) eight++; } }
  is([both > 40, light, past].join(), "true,0,0", `of ${both} sides: a latitude said that no dark cell of 18 % has; one past the line`); is(`${all > 50}, ${eight}`, `true, ${all}`, `8° apart on all of ${all} sides, were it dark there`); }
is(js("airsky.js").KEY.filter(([k]) => !W.RINGS[k]).join(), "", "the key has a word for every sign of the rings");
is(P({}).toward, 0, "the drawn sky looks north where the aurora is overhead");
is(P({ aurora: "sight", near: { km: 643, toward: "northeast", bearing: 40, high: 5 } }).toward, 40, "and toward its nearest edge where it is not");
is(P({ lat: -46 }).toward, 180, "and south in the south");

// the opened parts
{ const p = W.auroraPart(calm(), view(strong), ["Edmonton", "Calgary"], { n: 41.3, s: 38.2, tf: at("2026-12-23T05:15Z") });
  is(plain(p.sight), "In sight of it, dark or in twilight: Edmonton, Calgary.", "towns in sight");
  is(plain(p.power), "OVATION puts 41 GW into the northern aurora and 38 GW into the southern at 05:15 UTC.", "the power");
  is(plain(p.green), "Green: the chance of aurora overhead, NOAA SWPC's OVATION model, made from the wind measured at 04:37 UTC for 05:18 UTC.", "what the green is"); }
is(plain(W.auroraPart(calm(), view(strong), Array.from({ length: 11 }, (_, i) => `T${i + 1}`), null).sight), "In sight of it, dark or in twilight: T1, T2, T3, T4, T5, T6, T7, T8 and 3 more of the page's towns.", "more towns than eight are counted");
is(W.auroraPart(calm(), view(strong), [], null).time, "", "at the present no word of another time");
is(plain(W.auroraPart(calm(), view(strong), [], null, { ms: at("2026-12-25T06:00Z"), kp: { kp: 5 }, forecast: false }).time), "The present, 04:40 UTC. The globe shows Dec 25, 06:00 UTC: the typical oval for Kp 5.", "another time on the globe: the part says which is which");
is(W.auroraPart(calm(), view(faint), [], null).sight, "OVATION gives at most 12 % where it is dark on this side, too little for the line.", "no line");
is(W.auroraPart(calm(), view({ low: null, top: spot(18, 64, -68), any: spot(18, 64, -68) }), [], null).sight, "OVATION gives 18 % where it is dark on this side, but it is not dark where the line would run.", "no line although it is dark under the aurora");
ok(/^NOAA's OVATION forecast does not answer\. The oval drawn is the typical one for the Kp/.test(W.auroraPart(calm({ asked: () => false }), view(null), [], null).sight), "no forecast: the oval drawn is named");
ok(/not a forecast/.test(W.auroraPart(calm(), view(null), [], null).green), "no forecast: the green is not called one");
{ const p = W.cmePart(calm({ cmes: [cme("2026-12-25T10:00Z", { runs: 3 }), cme("2026-12-26T04:00Z", { glancing: true })] }));
  is(plain(p.list[0].text), "The CME of Dec 22, 1,520 km/s, may reach Earth Dec 25 about 10:00 UTC, give or take 12 hours", "a CME: the hour stands with its error");
  ok(/may graze Earth Dec 26/.test(p.list[1].text) && p.list[0].runs === "3 WSA–Enlil runs" && p.list[1].runs === "a WSA–Enlil run", "a glancing one, and the runs");
  { const [x] = W.cmePart(calm({ cmes: [cme("2026-12-27T00:20Z", { runs: 0, band_h: 15 })] })).list; is(`${plain(x.text)}; ${x.runs}`, "The CME of Dec 22, 1,520 km/s, may reach Earth Dec 27 about 00:20 UTC, give or take 15 hours; no WSA–Enlil run yet, timed by its speed and drag", "one without a run says so, with the wider hours"); }
  is(W.cmePart(calm()).note, "No CME that DONKI has measured is due at Earth in the next five days.", "none on its way");
  is(plain(W.cmePart(calm({ donkiRead: at("2026-12-23T04:12Z") })).note), "No CME that DONKI has measured is due at Earth in the next five days. DONKI, read at 04:12 UTC.", "when DONKI was read");
  is(p.note, "Of the CMEs that came, two in three came within those hours. Many never arrive, glancing ones most of all.", "how far such a time is trusted");
  is(W.cmePart(calm({ donki: "unreachable" })).note, "NASA's DONKI does not answer, so CMEs on their way are not known here.", "DONKI silent is not none"); }
is(W.quietDay(calm()), "No geomagnetic storm, no flare and no marked change in the wind in these 24 hours. DONKI lists no shock at L1 in them and no CME due at Earth.", "an empty day, everything answered");
is(W.quietDay(calm({ donki: "unreachable", windKnown: false })), "No geomagnetic storm and no flare in these 24 hours.", "an empty day says nothing of what has not answered");
is(W.quietDay(calm({ donki: "loading", windKnown: false, flaresKnown: false })), "No geomagnetic storm in these 24 hours.", "Kp alone");
is(W.quietDay(calm({ kpKnown: false, windKnown: false, flaresKnown: false, asked: () => false })), "NOAA does not answer, so the last day is not known here.", "nothing known");
is(plain(W.lookedText(at("2026-12-22T23:05Z"), NOW)), "You looked at Dec 22 23:05 UTC", "the last look");
is(plain(Object.values(W.keyText(view(strong), null)).join(" | ")), "chance of aurora overhead,  | forecast for 05:18 UTC | green: chance of aurora, 05:18 UTC", "the key: the forecast, and for a narrow screen");
is(Object.values(W.keyText(view(null), { kp: 2, assumed: true })).join(""), "typical oval for an assumed Kp 2", "the key: an assumed Kp says so");
is(W.keyText(view(null), { kp: 5.33 }).oval, "typical oval for Kp 5+", "the key: a known Kp");

// ───────────────────────── 2  the state's own rules, and the strip ─────────────────────────
{ const p = (...v) => v.map((x, i) => ({ t: NOW - (v.length - i) * 5 * MIN, v: x }));
  is(S.radiation(p(0.3, 0.4, 9.9)), null, "protons under 10 pfu are no storm");
  { const r = S.radiation(p(0.3, 12, 40, 30)); ok(r.level === 1 && r.t === NOW - 15 * MIN && r.flux === undefined, "a storm that begins in the file has its minute"); }
  { const r = S.radiation(p(30, 55, 40)); ok(r.level === 1 && r.t === NOW - 10 * MIN && r.flux === 55, "a storm on before the file has no start: it stands at its maximum, with the value"); }
  is(S.radiation([]), null, "no protons, no storm"); }
{ const rows = (f, n = 120) => Array.from({ length: n }, (_, i) => ({ arr: NOW - (n - i) * MIN, dp: 1, bz: 0, r: f(i) })), so = (q) => q.r, go = (f) => S.insideGeo(rows(f), so, 6.6, NOW);
  is(go(() => 10), null, "the magnetopause never inside");
  is(go(i => (i > 50 && i < 58 ? 6 : 10)), null, "seven minutes inside are not said");
  { const g = go(i => (i >= 30 && i < 70 ? 6 : 10)); ok(g && g.to - g.from === 39 * MIN, "forty minutes inside"); }
  { const g = go(i => (i >= 30 && i < 80 && i !== 50 && i !== 51 ? 6 : 10)); ok(g && g.to - g.from === 49 * MIN, "two minutes outside do not end it"); }
  { const g = go(i => (i >= 90 ? 6 : 10)); ok(g && g.to === null, "still inside: no end"); } }
{ // a run counts where the wind is there, and its words say no more than is known (#34)
  const r0 = (q) => (10.22 + 1.29 * Math.tanh(0.184 * (q.bz + 8.14))) * q.dp ** (-1 / 6.6), IN = { dp: 30, bz: -20 }, OUT = { dp: 2, bz: 0 }, row = (min, q) => ({ arr: NOW + min * MIN, ...q }), each = (a, b, q) => Array.from({ length: b - a + 1 }, (_, i) => row(a + i, q));
  const go = (...l) => S.insideGeo(l.flat(), r0, 6.6, NOW), say = (g) => R.happened({ now: NOW, inside: g ? [g] : [] }).past.map(e => e.text).join(), is2 = (l, from, to, text, what) => { const g = go(...l); is(g && [(g.from - NOW) / MIN, g.to === null ? null : (g.to - NOW) / MIN].join(), from === null ? null : [from, to].join(), what); is(say(g), text, `${what}: in words`); }, ON = "Magnetopause inside geosynchronous orbit";
  is2([[row(-120, IN), row(-60, IN)]], null, null, "", "two minutes an hour apart are no hour inside");
  is2([[row(-11, IN)]], null, null, "", "one minute, 11 min old, is no event");
  is2([each(-14, -10, IN), each(-9, 0, OUT)], null, null, "", "five minutes inside and ten outside, none missing"); is2([each(-14, -10, IN), each(-9, 1, OUT)], null, null, "", "and a minute later");
  is2([each(-60, -25, OUT), each(-24, 0, IN)], -24, null, ON, "inside until now, minute by minute");
  is2([each(-60, -25, OUT), each(-24, -3, IN)], -24, null, ON, "the last three minutes not in yet"); is2([each(-60, -25, OUT), each(-24, -8, IN)], -24, -8, `${ON} for at least 16 min`, "none for eight minutes: not said to be so still");
  is2([each(-60, -25, OUT), each(-24, -1, IN), [row(0, OUT)]], -24, -1, `${ON} for 23 min`, "outside in the newest minute: not so still");
  is2([each(-400, -301, OUT), each(-300, -200, IN), each(-80, -41, IN), each(-40, 0, OUT)], -300, -200, `${ON} for at least 1 h 40 min`, "a gap of two hours is not bridged, and the longer of its two sides is said");
  is2([each(-300, -201, OUT), each(-200, -160, IN), each(-155, -100, IN), each(-99, 0, OUT)], -200, -100, `${ON} for 1 h 40 min`, "four minutes missing are");
  is2([each(-90, -61, OUT), each(-60, -40, IN), each(-39, -32, OUT), each(-31, -20, IN), each(-19, 0, OUT)], -60, -20, `${ON} for 40 min`, "eight minutes outside do not end it");
  is2([each(-90, -61, OUT), each(-60, -56, IN), each(-55, -48, OUT), each(-47, -43, IN), each(-42, 0, OUT)], null, null, "", "but do not make ten minutes of two times four");
  is2([each(-90, -61, OUT), each(-60, -30, { dp: NaN, bz: -20 }), each(-29, 0, OUT)], null, null, "", "no density: not known"); is2([each(-90, -61, OUT), each(-60, -30, { dp: 30, bz: NaN }), each(-29, 0, OUT)], null, null, "", "no Bz: not known");
  is2([each(-90, -61, OUT), each(-60, -40, IN), each(-39, -30, { dp: 30, bz: NaN }), each(-29, 0, OUT)], -60, -40, `${ON} for at least 20 min`, "Bz lost while it lies inside");
  // wind that slows down arrives with minutes between, and none is missing: l1 is when it was measured
  const at = (l1, arr, q) => ({ t: NOW + l1 * MIN, arr: NOW + arr * MIN, ...q }), run = (a, b, late, q) => Array.from({ length: b - a + 1 }, (_, i) => at(a + i - 40, a + i + late, q)), geo = (l, all = l) => { const g = S.insideGeo(l, r0, 6.6, NOW, all); return g && [(g.from - NOW) / MIN, g.to === null ? null : (g.to - NOW) / MIN, !!g.more].join(); };
  const slows = [...run(-90, -71, 0, OUT), ...run(-70, -51, 0, IN), ...run(-50, -31, 8, IN), ...run(-30, -10, 8, OUT)]; is(geo(slows), "-70,-23,false", "nine minutes between two arrivals, measured one minute apart: one compression, and its full length");
  is(geo(slows.filter(q => q.t < NOW - 95 * MIN || q.t > NOW - 88 * MIN)), "-39,-23,true", "the same with eight minutes missing at L1: a gap, and its longer side");
  { const l = [...slows, at(-95, NaN, IN)].sort((a, b) => a.t - b.t), hole = (q) => q.t >= NOW - 98 * MIN && q.t <= NOW - 91 * MIN; is(geo(slows.filter(q => !hole(q)), l), "-70,-23,false", "caught on the way: measured, and so no gap"); }
  const wait = [...run(-90, -61, 0, OUT), ...run(-60, -7, 0, IN), ...run(-6, 20, 8, IN)]; is(geo(wait), "-60,,false", "between two such arrivals now: still inside"); is(geo(wait.filter(q => q.t < NOW - 46 * MIN)), "-60,-7,true", "and none measured after: not known");
  // a gap at L1 that faster wind behind it closes at Earth: 30 min there, 1 min here (#34, the comment of December 30)
  const closes = (n) => Array.from({ length: 2 * n }, (_, i) => at(i - 2 * n + 1 - (i < n ? 35 : 6), i - 2 * n + 1, IN)); is(geo(closes(6)), null, "twice five minutes inside, half an hour apart at L1: no event of ten"); is(geo(closes(15)), "-29,-15,true", "twice 14: one of the two, and it may have lasted longer");
  is(geo(closes(6).map((q, i) => ({ ...q, t: NOW + (i - 45) * MIN }))), "-11,,true", "the same arrivals with every minute measured: one compression"); is(geo(closes(6).map(q => ({ ...q, t: q.t + (q.t < NOW - 30 * MIN ? 25 * MIN : 0) }))), "-11,,true", "five minutes from one to the next, four missing between them: bridged"); is(geo(closes(6).map(q => ({ ...q, t: q.t + (q.t < NOW - 30 * MIN ? 24 * MIN : 0) }))), null, "six, and five missing: not");
  { const l = closes(6), mid = Array.from({ length: 29 }, (_, i) => at(i - 40, NaN, IN)); is(geo(l, [...l, ...mid].sort((a, b) => a.t - b.t)), "-11,,true", "the minutes between were measured, and caught on the way: no gap"); is(geo(l, [...l, ...mid.map(q => ({ ...q, lacks: "place" }))].sort((a, b) => a.t - b.t)), null, "measured where nobody knows how far away: nothing is known of Earth from them"); }
  { // plasma of one monitor, field of another, 4 min nearer: a caught minute of plasma has no field joined to it, and both were measured
    const pair = closes(6).map(q => ({ ...q, tB: q.t + 4 * MIN })), p = Array.from({ length: 29 }, (_, i) => at(i - 40, NaN, { dp: 30, bz: NaN })), b = Array.from({ length: 29 }, (_, i) => at(i - 36, NaN, { dp: NaN, bz: -20 })), all = (...l) => l.flat().sort((x, y) => x.t - y.t);
    is(geo(pair, all(pair, p, b)), "-11,,true", "two monitors, all measured: one compression"); is(geo(pair, all(pair, p)), null, "without the field's half hour: a gap"); is(geo(pair, all(pair, b)), null, "without the plasma's: a gap"); } }
for (const [w, ahead] of [[1330, 68 * MIN], [1330, 0], [390, 30 * MIN], [1100, 90 * MIN]]) {
  const Z = T.scale(NOW, ahead, w), [p, n, d] = Z.parts;
  ok(p.x0 < p.x1 && p.x1 < n.x0 && n.x1 < d.x0 && d.x1 <= w - 4, `the strip at ${w} px: three parts in order, on the canvas`);
  ok(p.a === NOW - DAY && p.b === NOW && n.a === NOW && d.a === n.b && d.b === NOW + 3 * DAY, `the strip at ${w} px: the last day, the next hour, three days`);
  is(n.b - n.a, ahead > 10 * MIN ? ahead : H, `the middle part at ${w} px: the wind on its way, or an hour`);
  let off = 0, back = 0, was = -1;
  for (let t = NOW - DAY; t <= NOW + 3 * DAY; t += 7 * MIN) { const x = T.xAt(Z, t); if (Math.abs(T.tAt(Z, x) - t) > 1) off++; if (x < was) back++; was = x; }
  ok(!off && !back, `the strip at ${w} px: every time comes back from its place, and later is further right (${off}, ${back})`);
  ok(T.nowX(Z) > p.x1 && T.nowX(Z) < n.x0 && T.xAt(Z, NOW - 9 * DAY) === p.x0 && T.xAt(Z, NOW + 9 * DAY) === d.x1, `the strip at ${w} px: the present between the parts, and nothing off the ends`);
}
// the numbered marks: each says its line, and leads to a time at which the Kp it names is on the strip
{ const Z = T.scale(NOW, 68 * MIN, 1330), D = Z.parts[2], at = (ms) => T.cmeAt(Z, { arrival: ms });
  ok(at(NOW - 20 * MIN) === null && at(D.a - MIN) === null && at(D.b + MIN) === null, "a CME's line stands at its hour or nowhere: one that was due is not drawn an hour ahead");
  near(at(D.a + 12 * H), T.xAt(Z, D.a + 12 * H), 1, "and in the three days at its place"); }
{ const Z = T.scale(NOW, 68 * MIN, 1330), P = Z.parts[0], ev = [NOW - 2 * H, NOW - 2.1 * H, NOW - 2.2 * H, NOW - 20 * H, NOW - 23.99 * H].map((t, i) => ({ t, text: `e${i}` })), q = T.marks(Z, ev);
  ok(q.every((a, i) => !i || q[i - 1].x - a.x >= 16.9) && q.every(a => a.x >= P.x0 + 8 && a.x <= P.x1 - 8), "the marks stand side by side, inside the last day");
  ok(q.every(a => T.markAt(Z, ev, a.x + 3, T.MARK_Y + 2).no === a.no), "each mark is found under the pointer"); is(T.markAt(Z, ev, q[3].x + 30, T.MARK_Y), null, "beside a mark there is none");
  is(T.markAt(Z, ev, q[3].x, T.MARK_Y + 30), null, "nor under it, on the curve of B_z");
  for (const w of [1330, 366]) for (const [what, hours] of [["old", [6.6, 18, 22.6, 23.2, 23.9]], ["new", [0.01, 0.02, 0.4, 0.9, 1.3]], ["many", [1, 2, 3, 20, 21, 22, 23, 23.5, 23.8]]]) {
    const z = T.scale(NOW, 68 * MIN, w), p = z.parts[0], m = T.marks(z, hours.map((h, i) => ({ t: NOW - h * H, text: `e${i}` }))), least = Math.min(17, (p.x1 - p.x0 - 16) / (m.length - 1));
    ok(m.every((a, i) => !i || m[i - 1].x - a.x >= least - 1e-6) && m.every(a => a.x >= p.x0 + 8 - 1e-6 && a.x <= p.x1 - 8 + 1e-6), `${what} marks at ${w} px: none lies on another, none outside the last day (${m.map(a => Math.round(a.x - p.x0)).join(" ")})`);
  } }
{ const kp = [["06:00", 5.67], ["09:00", 4.67]].map(([t, k]) => ({ t: at(`2026-12-22T${t}Z`), k })), e = R.happened({ now: at("2026-12-22T14:00Z"), kp, reached: [{ k: 6, t: at("2026-12-22T09:02Z") }] }).past.find(x => x.kind === "storm" && x.level === 2);
  ok(e.t === at("2026-12-22T09:02Z") && e.look < at("2026-12-22T09:00Z") && e.look >= at("2026-12-22T06:00Z"), "a storm whose alert came after its three hours is shown within them"); }
{ const B = 3 * H, block = Math.floor(NOW / B) * B, kpHist = [0, 1].map(i => ({ t: block - (2 - i) * B, k: 2 + i })), kpFc = [0, 1].map(i => ({ t: block + i * B, k: 6 + i })), own = { kp: 5, from: block, to: NOW, so: true }, b = T.bars([...kpHist, { t: block, k: 5, running: true }], own, kpFc, NOW);
  is(b.map(x => `${x.k}${x.observed ? "o" : "f"}`).join(" "), "2o 3o 5o 6f 7f", "Kp's bars: finished blocks, the estimate of the running one, then the forecast");
  ok(b[2].a === block && b[2].b === NOW && b[2].full === 5 && b[3].a === NOW, "the running block: the estimate up to now, the forecast from now");
  { const c = T.bars([...kpHist, { t: block, k: 1.33, running: true }], { kp: 5.33, from: block - B, to: block, so: false }, kpFc, NOW)[2]; ok(c.k === 5.33 && c.full === 1.33 && c.a === block, "a new block: filled as far as its estimate is, open up to the Kp that holds"); }
  { const c = T.bars(kpHist, null, kpFc, NOW); is(c.map(x => `${x.k}${x.observed ? "o" : "f"}`).join(" "), "2o 3o 6f 7f", "no estimate and no Kp now: nothing is drawn for the running hours"); } }
{ const p = { a: 0, b: 60 * MIN, x0: 0, x1: 60 }, rows = Array.from({ length: 60 }, (_, i) => ({ arr: i * MIN, bz: i < 20 ? 2 : i < 40 ? NaN : -4 })), m = T.means(rows, p);
  ok(m.length === 60 && m[5] === 2 && m[30] === null && m[50] === -4, "B_z by pixel: the mean of its minutes, nothing where nothing was measured");
  is(T.runs(m, 10).length, 2, "a long gap is not drawn over"); is(T.runs(m, 30).length, 1, "a short one is"); }
{ const s = (x) => W.strip(calm(x));
  is(s({}).next.join("|"), "Measured at L1, reaching Earth in the next 68 min|Measured at L1, at Earth within 68 min|On its way from L1, 68 min|From L1, 68 min|On its way|From L1", "the strip: the wind's way"); is(s({ ahead: 6 * MIN }).next[0], "Next hour", "the strip: hardly any of it ahead, as in its scale"); is(s({ windOK: false, ahead: 0, lag: NaN }).next[0], "Next hour", "the strip: without wind");
  is(s({ rows: [1], windOK: false, ahead: 0, l1: { t: at("2026-12-22T23:09Z") } }).wind[0], "no wind since 23:09 UTC", "the strip: the wind stopped");
  { const m = { rows: [1], windOK: false, comes: { arr: NOW + 30 * MIN }, l1: { t: at("2026-12-22T23:09Z") } }, a = s(m), b = s({ ...m, fresh: () => false }); is(`${a.next[0]}|${a.next[1]}|${a.wind}`, "Measured at L1, reaching Earth in the next 68 min|Measured at L1, at Earth within 68 min|null", "the strip: none at Earth yet, and what is measured is on its way"); is(`${b.next[0]}|${b.wind[0]}`, "Measured at L1, reaching Earth in the next 68 min|L1 data end at 23:09 UTC", "the strip: and has stopped at L1 since"); }
  is([["speed"], ["none"], ["asked"]].map(([untimed]) => s({ rows: [], windOK: false, untimed, lag: NaN }).wind[0]).join("|"), "no wind speed from L1|wind from L1 not timed|", "the strip: and where no minute at all has its time; nothing while the position is asked for");
  is(s({ rows: [1], windOK: false, untimed: "speed", lag: NaN }).wind[0], "no wind speed from L1", "the strip: the field without a speed"); is(s({ rows: [1], windOK: false, untimed: "none", lag: NaN }).wind[0], "wind from L1 not timed", "the strip: without the monitor's position");
  is(s({ rows: [], asked: () => false }).wind[0], "NOAA's L1 wind does not answer", "the strip: no wind at all"); is(s({ rows: [] }).wind[0], "", "the strip: asked for (the sentence says so)");
  is(plain(s({ cmes: [cme("2026-12-25T10:00Z")] }).cmes[1]), "CME, Dec 25", "the strip: a CME, short"); is(s({ cmes: [cme("2026-12-25T10:00Z"), cme("2026-12-26T10:00Z")] }).cmes[2], "2 CMEs", "the strip: two, shortest");
  is([[], [cme("2026-12-25T10:00Z")], [cme("2026-12-27T10:00Z")]].map(l => W.lines(calm({ cmes: l }), view(faint), "")[2].name).join(", "), "Next three days, Next three days, Next five days", "a CME due later than NOAA's forecast reaches: the line says so"); is(`${s({}).cmeHead[0]}: ${s({}).cmes[0]}`, "CMEs due at Earth, NASA DONKI: none", "the strip: none"); is(s({ donki: "unreachable" }).cmes[0], "DONKI does not answer", "the strip: DONKI silent"); }
{ const m = calm({ rows: [{ arr: NOW - 2 * H, bz: -11.6 }] }), f = W.stripAt(m, NOW - 2 * H + 4 * MIN, { kp: 5.67, what: "observed" });
  is(f.flag, "Dec 23 02:44 UTC · Kp 6− (G2) · Bz −12 nT", "a time of the strip, on its flag"); is(f.short, "Dec 23 02:44 · Kp 6− (G2) · Bz −12 nT", "and on a phone's, beside the row that says UTC");
  is(W.stripAt(m, NOW - 2 * H, null, () => "17:40").flag, "Dec 23 02:40 UTC (17:40 your time) · no Kp · Bz −12 nT", "with the reader's own clock");
  is(f.spoken, "Dec 23, 02:44 UTC. Kp 6 minus, moderate storm, G2. Bz minus 12 nanotesla.", "and in words for a screen reader");
  is(W.stripAt(m, NOW, { kp: 2, what: "estimated" }).spoken, "Now, Dec 23, 04:40 UTC. Kp 2, quiet. Bz is not known.", "the present, without B_z near it");
  is(W.stripAt(m, NOW + DAY, { kp: 4.67, what: "forecast" }).spoken, "Dec 24, 04:40 UTC. Kp 5 minus in NOAA's forecast, minor storm, G1.", "a coming time"); }

{ const day = (kind, text, level) => W.eventShort({ kind, text, level });
  is([day("storm", "Severe geomagnetic storm (G4), Kp 8", 4), day("storm", "Minor radiation storm (S1), protons up to 55 pfu", 1), day("flare", "X3.9 flare, strong radio blackout (R3)", 3), day("flare", "3 more flares, up to M2.1", 1), day("cme", "3 CMEs left the Sun, the fastest at 1,500 km/s, and may arrive Dec 25"), day("cme", "CME at 900 km/s, may arrive Dec 25"),
    day("watch", "Watch: strong storm (G3) possible Dec 25"), day("shock", "Shock measured at L1"), day("wind", "Bz turned south, to −12 nT"), day("wind", "Faster wind reached Earth, 600 km/s"), day("mp", "Magnetopause inside geosynchronous orbit")].join("|"),
    "G4 storm|S1 radiation storm|X3.9 flare|3 more flares|3 CMEs left the Sun|CME left the Sun|G3 watch|shock at L1|Bz turned south|faster wind|magnetopause inside 6.6 Rₑ", "every kind of event in two or three words"); }
// the axes of the strip
for (const [most, h, top, ticks] of [[0, 56, 12, "-10 0 10"], [9.9, 56, 12, "-10 0 10"], [13, 56, 14.56, "-10 0 10"], [25, 56, 28, "-20 0 20"], [40, 56, 44.8, "-40 -20 0 20 40"], [40, 40, 44.8, "-40 0 40"], [50, 56, 56, "-50 0 50"], [120, 56, 134.4, "-100 0 100"]]) {
  const x = T.bzAxis([{ arr: NOW, bz: -most }, { arr: NOW, bz: NaN }, { arr: NOW - 2 * DAY, bz: 300 }], NOW - DAY, h); near(x.top, top, 0.01, `B_z's axis for ${most} nT`); is(x.ticks.join(" "), ticks, `its ticks for ${most} nT in ${h} px`); }
is(`${T.kpTicks(54)} | ${T.kpTicks(38)}`, "0,3,5,7,9 | 0,5,9", "Kp's ticks, and in a low row");
for (const [w, h] of [[1388, 176], [1048, 148], [390, 146], [492, 138], [2098, 172]]) { const y = T.rows(h, false), z = T.rows(h, true); ok(y.head < T.MARK_Y && T.MARK_Y + 8 < y.kp0 && y.kp1 - y.kp0 >= 30 && y.foot - y.bz0 >= 34 && y.clock - y.foot >= 11 && y.clock + 6 <= h && z.foot < y.foot && z.clock === y.clock, `the rows in ${h} px`);
  for (const t of ["00:05", "04:40", "12:00", "23:55"].map(x => at(`2026-12-23T${x}Z`))) for (const ahead of [15, 68, 90]) { const Z = T.scale(t, ahead * MIN, w), k = T.ticks(Z); ok(k.length > 20 && k.every(q => Z.parts.some(p => q.x >= p.x0 - 0.01 && q.x <= p.x1 + 0.01)) && Z.parts.every(p => k.some(q => q.forms && q.x >= p.x0 - 0.01 && q.x <= p.x1 + 0.01)), `ticks of time in every part, ${w} px, ${R.hm(t)}, ${ahead} minutes ahead`); } }

// ───────────────────────── 3  end to end ─────────────────────────
const SOURCES = ["now-rules", "aurora-now", "cme", "hso-now", "now-state", "now-words", "now-events", "now-strip"].map(f => [f, fs.readFileSync(path.join(ROOT, "js", `${f}.js`), "utf8")]);
const clock = Date.now, sleep = (ms) => new Promise(r => setTimeout(r, ms));
/** The page's own code at the moment `t` on the answers of a set: { m, view, W, kpAt, hp }. `change`: an answer, by its address, as it is to be. */
async function page(set, t, change = (url, a) => a) {
  Date.now = () => t;
  const answer = require("./conditions_sets.js").open(set), quiet = () => {}, none = { matches: false, addEventListener() {} };
  let open = 0;
  const w = { Date, URLSearchParams, Headers, Response, AbortController, performance, AbortSignal: { timeout: () => null }, Event: class {}, CustomEvent: class {}, console: { log: quiet, info: quiet, warn: quiet, error: quiet },
    setTimeout: (f, ms) => (ms > 100 ? 0 : setTimeout(f, ms)), clearTimeout, setInterval: () => 0,                  // (nothing is asked for a second time)
    location: { search: "?t=now", hash: "" }, localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => none, addEventListener() {}, dispatchEvent() {},
    document: { visibilityState: "visible", readyState: "complete", body: { dataset: {} }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null },
    async fetch(url) {
      const a = change(String(url), answer(String(url)));
      if (a === "stall") return new Promise(() => {});
      open++; await null; open--;
      if (a === undefined || a === "fail") throw new TypeError("Failed to fetch");
      const text = typeof a === "string" ? a : JSON.stringify(a);
      return { ok: true, status: 200, headers: new Headers(), text: async () => text, json: async () => JSON.parse(text) };
    } };
  w.window = w; vm.createContext(w);
  for (const [name, code] of SOURCES) vm.runInContext(code, w, { filename: `js/${name}.js` });
  const sun = w.CME.model(quiet), N = w.HSO_NOW;
  sun.want(t);
  for (let i = 0; i < 200 && (open || sun.status === "loading" || Object.values(N.state).some(s => s.loading)); i++) { await sleep(5); if (/silent|untimedlate/.test(set) && i > 40) break; }
  const m = w.NowState.read({ N, sun, CME: w.CME, t }), f = N.data.aurora ? w.AURORA_NOW.forecast(N.data.aurora) : null;
  if (f) f.reach = w.AURORA_NOW.reach(f, t);
  return { m, view: { south: false, forecast: f, had: false }, W: w.NowWords, kpAt: N.kpAt, hp: N.data.hp };
}
const TEXTS = {
  quiet: ["Quiet. The aurora may be seen as far south as 53° N.", "up to 18 % chance overhead | near Iqaluit. Forecast for 05:18 UTC", "348 km/s, B_z −1 nT | now at Earth, measured at L1 at 03:32 UTC", "no geomagnetic storm | in NOAA's forecast, Kp at most 2+",
    "Kp at most 1+, B3.2 flare | Kp 1+ so far since 03 UTC", "both quiet | X-rays B9.7, protons 0.3 pfu, 04:35 UTC", "inside the magnetosphere | model magnetopause at 11.0 R_E, these satellites at 6.6", "B3.2 flare, the largest of these 24 hours"],
  storm: ["Extreme geomagnetic storm (G5). The aurora may be seen as far south as 31° N.", "up to 91 % chance overhead | near Halifax. Forecast for 05:18 UTC", "796 km/s, B_z −25 nT | now at Earth, measured at L1 at 04:10 UTC",
    "[G3] or more until 13:40 UTC | Strong storm or stronger, NOAA's warning. A CME may arrive Dec 23", "Kp reached 9, X3.9 flare | Kp 9 so far since 03 UTC", "[S1] minor radiation storm | X-rays C4.3, protons 55 pfu, 04:35 UTC",
    "some may be outside the magnetosphere | model magnetopause at 5.9 R_E, these satellites at 6.6 (!)",
    "Extreme geomagnetic storm (G5), Kp 9; Minor radiation storm (S1), protons up to 55 pfu; Severe geomagnetic storm (G4), Kp 8; Shock measured at L1; CME at 1,520 km/s, may arrive Dec 23; X3.9 flare, strong radio blackout (R3)"],
  southturn: ["Quiet. Faster wind with a southward field reaches Earth about 04:53 UTC and may brighten the aurora.", "up to 18 % chance overhead | near Iqaluit. In sight from 53° N. Forecast for 05:18 UTC", "348 km/s, B_z −1 nT | faster, 496 km/s, about 04:53 UTC, an estimate",
    "no geomagnetic storm | in NOAA's forecast, Kp at most 2+", "Kp at most 2−, B3.2 flare | Kp 2− so far since 03 UTC", "both quiet | X-rays B9.7, protons 0.3 pfu, 04:35 UTC", "inside the magnetosphere | model magnetopause at 11.0 R_E, these satellites at 6.6", "B3.2 flare, the largest of these 24 hours"],
  flare: ["Moderate radiation storm (S2) and radio blackout (R2). The aurora may be seen as far south as 53° N.", "up to 18 % chance overhead | near Iqaluit. Forecast for 05:18 UTC", "348 km/s, B_z −1 nT | now at Earth, measured at L1 at 03:32 UTC", "[S1] or more until Dec 24 02:40 UTC | Minor radiation storm or stronger, NOAA's warning. No geomagnetic storm in NOAA's forecast, Kp at most 2+. A CME may arrive Dec 24", "Kp at most 2, X2.3 flare | Kp 2 so far since 03 UTC",
    "[R2] blackout [S2] storm | X-rays M5.6, protons 128 pfu, 04:35 UTC", "inside the magnetosphere | model magnetopause at 11.0 R_E, these satellites at 6.6", "Moderate radiation storm (S2); CME at 1,480 km/s, may arrive Dec 24; X2.3 flare, strong radio blackout (R3)"],
  stale: ["Quiet. The aurora may be seen as far south as 53° N.", "up to 18 % chance overhead | near Iqaluit. Forecast for 05:18 UTC", "old data | the last minute from L1 is 5 h 31 min old (!)", "no geomagnetic storm | in NOAA's forecast, Kp at most 2+", "Kp at most 2, B3.2 flare | Kp 2 so far since 03 UTC",
    "both quiet | X-rays B9.7, protons 0.3 pfu, 04:35 UTC", "not known now | model magnetopause at 11.5 R_E for the last wind measured (!)", "B3.2 flare, the largest of these 24 hours"],
  refused: ["NOAA does not answer. The globe shows the night side and a typical oval.", "no answer | NOAA's aurora forecast did not come. Asking again. The typical oval is drawn", "no answer | NOAA's wind from L1 did not come. Asking again", "no answer | NOAA's Kp forecast did not come. Asking again",
    "no answer | NOAA's Kp did not come. Asking again", "no answer | NOAA's X-rays from GOES did not come. Asking again", "not known without the wind | ", ""],
  silent: ["NOAA has not answered yet. The globe shows the night side and a typical oval.", "– | ", "– | ", "– | ", "– | ", "– | ", "– | ", ""],
  // what went wrong on 2026-12-24 (found by the check of the truth): each of these sets once gave another sentence
  kpreset: ["Moderate geomagnetic storm (G2). The aurora may be seen as far south as 53° N.", "", "", "[G1] forecast Dec 23 | Kp 5, NOAA", "Kp reached 6, B3.2 flare | Kp 6 from 00 to 03 UTC (estimated), 1+ so far since", "", "",
    "B3.2 flare, the largest of these 24 hours; Moderate geomagnetic storm (G2), Kp 6−"],
  kpstopped: ["Quiet. The aurora may be seen as far south as 53° N.", "", "", "no geomagnetic storm | in NOAA's forecast, Kp at most 2+", "Kp at most 1+ until 03:00 UTC, B3.2 flare | Kp 1+ from 00 to 03 UTC", "", "", "B3.2 flare, the largest of these 24 hours"],
  messages: ["Quiet. The aurora may be seen as far south as 53° N.", "", "", "[G1] possible Dec 24 | Minor storm, NOAA's watch", "Kp at most 1+, B3.2 flare | Kp 1+ so far since 03 UTC", "", "", "Watch: minor storm (G1) possible Dec 24; B3.2 flare, the largest of these 24 hours"],
  protonwarning: ["Quiet. The aurora may be seen as far south as 53° N.", "", "", "[S1] or more until 13:40 UTC | Minor radiation storm or stronger, NOAA's warning. No geomagnetic storm in NOAA's forecast, Kp at most 2+", "", "both quiet | X-rays B9.7, protons 0.3 pfu, 04:35 UTC", "", null],
  norun: ["Quiet. The aurora may be seen as far south as 53° N.", "", "", "A CME may arrive Dec 25, no model run yet | NASA DONKI, by its speed and drag. No geomagnetic storm in NOAA's forecast, Kp at most 2+", "", "", "", "B3.2 flare, the largest of these 24 hours; CME at 800 km/s, may arrive Dec 25"],
  nokplist: ["Quiet. The aurora may be seen as far south as 53° N.", "", "", "", "Kp at most 1+ since 00:00 UTC, B3.2 flare | Kp 1+ so far since 03 UTC", "", "", null],
  kpold: ["NOAA's newest Kp is from Dec 22, 15 to 18 UTC. The aurora may be seen as far south as 53° N.", "", "", "", "", "", "", null],
  cmelate: ["Quiet. The aurora may be seen as far south as 53° N.", "", "", "A CME may arrive Dec 26 | NASA DONKI, a model's estimate. No geomagnetic storm in NOAA's forecast, Kp at most 2+", "", "", "", null],
  cmegraze: ["Quiet. The aurora may be seen as far south as 53° N.", "", "", "A CME may graze Earth Dec 26 | NASA DONKI, a model's estimate. No geomagnetic storm in NOAA's forecast, Kp at most 2+", "", "", "", "B3.2 flare, the largest of these 24 hours; CME at 460 km/s, may graze Earth Dec 26"],
  flarenow: ["Quiet. The aurora may be seen as far south as 53° N.", "", "", "", "Kp at most 1+, M5.1 flare | Kp 1+ so far since 03 UTC", "", "", "M5.1 flare so far, moderate radio blackout (R2)"],
  untimed: ["Quiet. The aurora may be seen as far south as 53° N.", "", "346 km/s, B_z +1 nT | at L1 at 04:39 UTC. The first of it reaches Earth about 04:47 UTC", "", "", "", "not known until the wind arrives | ", null],   // (by NOAA's own arrival times, of its last hour)
  untimedlate: ["Quiet. The aurora may be seen as far south as 53° N.", "", "– | ", "", "", "", "– | ", null],
};
(async () => {
  for (const [set, want] of Object.entries(TEXTS)) {
    const { m, view: v, W: w } = await page(set, NOW), said = w.sentence(m, v), L = w.lines(m, v, said);
    is(plain(said), want[0], `${set}: the sentence`);
    L.forEach((l, i) => { if (want[i + 1]) is(told(l), want[i + 1], `${set}: ${l.name}`); });
    if (want[7] !== null) is(plain(m.events.map(e => e.text).join("; ")), want[7], `${set}: the last day`);
    if (set === "storm") { is(plain(w.sentence(m, { ...v, south: true })), "Extreme geomagnetic storm (G5). The aurora may be seen as far north as 49° S.", "storm: from the south");
      ok(m.cmes.length === 1 && m.cmes[0].arrival > NOW, "storm: the CME that has arrived is not on its way any more"); }
    if (set === "refused") is(w.quietDay(m), "NOAA does not answer, so the last day is not known here.", "refused: the empty day is not called quiet");
  }
  // Hours for which NOAA's Kp forecast has no value are not told as quiet ones (issue 37).
  {
    const lacking = (set, lacks) => page(set, NOW, (url, a) => (/planetary-k-index-forecast/.test(url) ? a.map(r => (r.observed !== "observed" && lacks((at(`${r.time_tag}Z`.replace("ZZ", "Z")) - NOW) / H, r.kp) ? { ...r, kp: null } : r)) : a));
    const ahead = ({ m, W: w, view: v }) => told(w.lines(m, v, "").find(l => l.key === "ahead"));
    const whole = await lacking("quiet", () => false), gap = await lacking("quiet", h => h > 8 && h <= 23), first = await lacking("quiet", h => h > 0 && h < 9), end = await lacking("quiet", h => h > 50), storm = await lacking("storm", (h, k) => h > 0 && k >= 8);
    is(ahead(whole), "no geomagnetic storm | in NOAA's forecast, Kp at most 2+", "a forecast with all its hours"); ok(whole.m.kpLacks === 0 && !/no value/.test(whole.W.stripAbout(whole.m)), "nothing is missing in it");
    is(ahead(gap), "no geomagnetic storm in the known hours | in NOAA's forecast, Kp at most 2+. The forecast has no value for 15 hours", "15 hours without a value"); ok(/The forecast has no value for 15 hours\./.test(gap.W.stripAbout(gap.m)), "a screen reader hears of them");
    is(first.m.kpLacks, 9, "the running three hours have the present's Kp: only the ones after them are missing"); is(end.m.kpLacks, 0, "where the forecast ends, the strip says so");
    ok(storm.m.kpLacks > 0 && /The forecast has no value for \d+ hours\./.test(storm.W.stripAbout(storm.m)), "a storm: a higher value may be missing");
    // and a place's night by that forecast, as the page works it out (issue 38): Winnipeg, dark from now until 13:05
    { const src = fs.readFileSync(path.join(ROOT, "js/hsoview.js"), "utf8"), starkov = new Function("DEG", "clamp", `${src.slice(src.indexOf("const STARKOV = ["), src.indexOf("// The view goes by the UTC minute on show"))};return starkovColat;`)(Math.PI / 180, (v, lo, hi) => Math.max(lo, Math.min(hi, v)));
      const night = ({ kpAt }) => { const n = A.tonight(49.9, -97.14, NOW, kpAt, starkov); return [plain(W.tonight(n, () => "", NOW)), W.best(null, { t: NOW, night: n }).say].join(" | "); }, FAR = ", as far as it has numbers. NOAA's Kp forecast has no numbers";
      const six = await lacking("quiet", h => h > 1 && h < 2), all = await lacking("quiet", h => h > 0), early = await lacking("quiet", h => h > 4);
      is(night(whole), "Until it gets light, by NOAA's Kp alone (2): at most a faint aurora. | At most a faint aurora tonight, by NOAA's Kp.", "a night with all its hours");
      is(night(six), `Until it gets light, by NOAA's Kp alone (2): at most a faint aurora${FAR} from 06:00 to 09:00 UTC. | At most a faint aurora tonight, as far as NOAA's Kp has numbers.`, "a block without a value");
      is(night(early), `Until it gets light, by NOAA's Kp alone (1+): no aurora in sight${FAR} from 09:00 to 13:05 UTC. | No aurora expected tonight, as far as NOAA's Kp has numbers.`, "its second half without one"); is(night(all), `Until it gets light, by NOAA's Kp alone (1+): no aurora in sight${FAR} from 06:00 to 13:05 UTC. | NOAA's Kp forecast has no numbers for most of the night.`, "most of it"); }
    is(told(line("ahead", calm({ kpLacks: 9, kpNext: { t: at("2026-12-24T09:00Z"), k: 6 } }))), "[G2] forecast Dec 24 | Kp 6, NOAA. The forecast has no value for 9 hours", "a storm in a forecast with a gap");
  }
  // other presents: the seasons, a block's first minute, the turn of a day and of a year
  for (const t of ["2026-06-21T12:10:05Z", "2026-03-20T00:00:30Z", "2026-09-22T23:59:40Z", "2027-01-01T00:20:00Z", "2026-02-28T18:02:00Z"].map(at)) for (const set of ["quiet", "storm", "southturn", "stale"]) {
    const { m, view: v, W: w, kpAt, hp } = await page(set, t), texts = [], add = (x) => { if (typeof x === "string") texts.push(x); else if (x && typeof x === "object") Object.values(x).forEach(add); }, name = `${set} at ${new Date(t).toISOString().slice(0, 16)}`;
    for (const south of [false, true]) { const u = { ...v, south }, s = w.sentence(m, u); add(s); add(w.lines(m, u, s, t - 5 * H)); add(w.auroraPart(m, u, [], hp)); add(w.keyText(u, null)); }
    add(m.events.map(e => e.text)); add(w.cmePart(m)); add(w.quietDay(m)); add(w.strip(m)); add(w.stripAbout(m)); add(m.events.map(w.eventShort)); add(m.events.map(w.eventLine));
    for (let h = -24; h <= 72; h += 1.5) { add(w.stripAt(m, t + h * H, kpAt(t + h * H))); add(w.sentenceAt(t + h * H, kpAt(t + h * H))); }
    const bad = texts.filter(s => /NaN|undefined|null|Infinity|Invalid|\[object| {2}|\.\.| ,/.test(s));
    ok(!bad.length, `${name}: ${bad.slice(0, 3).join(" | ")}`);
    ok(m.events.length <= 6 && m.events.every((e, i) => e.t <= t && e.t > t - DAY - 3 * H && (!i || e.t <= m.events[i - 1].t)), `${name}: the day's list: six at most, of the day, the newest first`);
    is(m.G, set === "storm" ? 5 : 0, `${name}: NOAA's level`);
    ok(!m.front || (m.front.arr > t && m.front.arr < t + 2 * H), `${name}: what is on its way has not arrived`);
    ok(set !== "southturn" || !!m.front, `${name}: the turn is found`);
    for (const sg of [1, -1]) { const r = v.forecast.reach[sg]; ok(r.top.p <= r.any.p && (r.low === null || (r.low > 0 && r.low < 80)), `${name}: the aurora's reach on side ${sg}`); }
  }
  Date.now = clock;

  // ───────────────────────── 4  the page ─────────────────────────
  const html = fs.readFileSync(path.join(ROOT, "app.html"), "utf8"), scripts = [...html.matchAll(/<script src="([^"?]+)\?v=(\d+)"/g)].map(x => x[1]), order = ["now-rules", "aurora-now", "sky-from", "hso-now", "now-state", "now-words", "now-clouds", "now-weather", "now-seat", "globe-names", "now-light", "now-events", "now-strip", "now-globe", "hso-live"].map(f => scripts.indexOf(`js/${f}.js`));
  ok(order.every((i, k) => i >= 0 && (!k || i > order[k - 1])), `app.html loads the present's scripts, each after those it needs (${order.join()})`);
  ok(scripts.every(f => fs.existsSync(path.join(ROOT, f))), "every script of app.html is there");
  ok(!/conditions_sets/.test(html) && scripts.every(f => !/conditions_sets/.test(fs.readFileSync(path.join(ROOT, f), "utf8"))), "no test data in the page or its scripts");
  const own = ["now-state", "now-words", "now-clouds", "now-weather", "now-seat", "globe-names", "now-light", "now-events", "now-strip", "now-globe"].map(f => fs.readFileSync(path.join(ROOT, "js", `${f}.js`), "utf8")).join("\n");
  ok(!/geolocation|navigator\.|sendBeacon|XMLHttpRequest|eval\(|new Function/.test(own), "the present's own files never ask for the reader's location");
  const links = ["doi.org", "www.spaceweather.gov", "open-meteo.com", "ccmc.gsfc.nasa.gov"], hosts = [...new Set([...own.matchAll(/https:\/\/([\w.]+)/g)].map(x => x[1]))].filter(h => !links.includes(h)), csp = (/Content-Security-Policy" content="([^"]+)"/.exec(html) || [])[1] || "";
  ok(hosts.length && hosts.every(h => csp.includes(h)), `the hosts they ask are in the page's policy: ${hosts.join(", ")}`);
  // ── the page asks for its scripts at once: each is named in the head by the address it has at the page's end ──
{ const page = require("fs").readFileSync(require("path").join(__dirname, "../app.html"), "utf8"), all = (re) => [...page.matchAll(re)].map(x => x[1]);
  const early = all(/<link rel="preload" as="script"[^>]* href="([^"]+)"/g), run = all(/<script src="([^"]+)"/g);
  is(early.filter(a => !run.includes(a)).join(), "", "app.html: a script named in the head has the same address, stamp and all, where it runs");
  is(run.filter(a => !early.includes(a)).join(), "", "app.html: every script is named in the head"); }

console.log(`${passes} checks passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

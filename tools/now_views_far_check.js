#!/usr/bin/env node
/* js/now-views-far.js: what the present says beside the Moon, Mars, Mercury, Jupiter and the edge of the heliosphere.
 *
 *   1  its numbers against others': JPL Horizons' (read 2027-01-01, below), the U.S. Naval Observatory's full Moons, the page's own tables
 *   2  where the Moon is, by the code of js/hsoview.js itself
 *   3  the reader's clock
 *   4  the words, view by view: with data, while they come, and where they are missing
 *   5  what holds for all of them: nothing of Earth's Kp there, nothing said to be measured that is not, the parts that the lines open
 *   6  the page: its scripts
 *
 * No requests. Run: node tools/now_views_far_check.js
 */
"use strict";
const fs = require("fs"), path = require("path"), ROOT = path.join(__dirname, ".."), file = (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), json = (f) => JSON.parse(file(`assets/data/${f}`));
let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const plain = (s) => String(s).replace(/\u00a0/g, " "), is = (got, want, what) => ok(plain(got) === want, `${what}: "${plain(got)}", not "${want}"`);
const near = (a, b, d, what) => ok(Math.abs(a - b) <= d, `${what}: ${a}, not ${b} ± ${d}`), has = (s, r, what) => ok(r.test(plain(s)), `${what}: "${plain(s)}"`);
const MIN = 60e3, H = 3600e3, DAY = 24 * H, at = (s) => Date.parse(s), DEG = Math.PI / 180;
let asked = 0; globalThis.fetch = () => { asked++; return Promise.reject(new Error("no requests here")); };

const W = require("../js/now-words.js"), CME = globalThis.CME = require("../js/cme.js");
for (const f of ["heliosphere", "jupiter", "mars", "mercury"]) require(`../js/${f}.js`);
const V = require("../js/now-views-far.js"), T = V.farTools, { Heliosphere, Jupiter, Mars, Mercury } = globalThis;
// the view's own boundaries, as they stand in its file
const view = file("js/hsoview.js"), a = view.indexOf("  const pressure = (p)"), b = view.indexOf("  // ───────────────────────── the wind at a time");
ok(a > 0 && b > a, "the boundaries of js/hsoview.js are where this check looks for them");
const MODEL = new Function("clamp", "len3", "DS", "DEG", `${view.slice(a, b)}\nreturn { boundary, region };`)((v, lo, hi) => Math.max(lo, Math.min(hi, v)), (v) => Math.hypot(...v), { textSecondary: 0 }, DEG);
ok(/Object\.assign\(window\.HSOView, \{ boundary, region \}\)/.test(view.slice(b)), "js/hsoview.js hands its boundaries out");

const NOW = at("2027-01-01T19:00:00Z"), OWN = { zone: "America/Anchorage", h12: true };
const state = (x = {}, t = NOW) => Object.assign({ t, asked: () => true, fresh: () => true, lack: () => null, silent: false, asking: false, kp: 6.33, G: 2, S: 0, R: 1, kpHours: [], rows: [], protons: { v: 0.25, t: t - 5 * MIN }, xray: { v: 1.2e-5, t: t - 2 * MIN },
  wind: { v: 548.2, n: 5, bz: -2.1, t: t - 50 * MIN }, windOK: true, l1: { t: t - 3 * MIN, v: 560, bz: -2 }, standoff: 10, geo: 6.6, watches: [], warnings: [], protonWarning: null, donki: "ready", cmes: [], events: [], kpNext: { t: t + DAY, k: 5 }, kpMax: { t: t - 5 * H, k: 6.33, whole: true }, ahead: 50 * MIN }, x);
const none = { status: "ready", cmes: [], read: NOW - 20 * MIN }, silent = { status: "unreachable", cmes: [], read: NaN }, asking = { status: "loading", cmes: [], read: NaN };
const say = (rung, m = state(), o = {}) => V[rung](m, V.farData(rung, m, { sun: none, own: OWN, ...o })), text = (l) => l.value.map(p => (typeof p === "string" ? p : `[${p.scale}${p.level}]`)).join(" "), of = (v, key) => v.lines.find(l => l.key === key);

// ───────────────────────── 4a  before anything is there ─────────────────────────
for (const [rung, want] of [["interstellar", "Loading the positions of the Voyagers."], ["jupiter", "No live data come from Jupiter. Its moons are computed and its boundaries are models."], ["moon", "Where the Moon is against Earth's magnetosphere is not known yet."]]) {
  const v = say(rung); is(v.say, want, `${rung} before its table is there`); ok(v.lines.some(l => l.wait), `${rung}: a line waits for it`);
}
Heliosphere.use(json("heliosphere.json")); Jupiter.use(json("jupiter.json")); Mars.use(json("mars.json")); Mercury.use(json("mercury.json"));
globalThis.HSOView = MODEL;

// ───────────────────────── 1  the numbers ─────────────────────────
// JPL Horizons, observer table from Earth's center at 2027-01-01 19:00 UT: distance from the Sun and from Earth [AU], light time [min]
const JPL = { voyager1: [172.8120, 173.5480, 1443.354], voyager2: [144.8846, 145.6433, 1211.278], newHorizons: [66.4347, 67.4085, 560.619], mars: [1.64716, 0.907568, 7.54801], mercury: [0.456803, 1.438662, 11.96499], jupiter: [5.336008, 4.597972, 38.24017] };
const far = V.farData("interstellar", state(), { own: OWN });
for (const k of ["voyager1", "voyager2", "newHorizons"]) { const c = far.craft.find(q => q.key === k); near(c.sun, JPL[k][0], 0.01, `${k} from the Sun`); near(c.earth, JPL[k][1], 0.02, `${k} from Earth`); near(c.light / 60, JPL[k][2], 0.2, `${k}'s light time`); }
for (const k of ["mars", "mercury", "jupiter"]) { const d = V.farData(k, state(), { sun: none, own: OWN }); near(d.sunAU, JPL[k][0], 0.003, `${k} from the Sun`); near(d.earthAU, JPL[k][1], 0.003, `${k} from Earth`); near(d.earthAU * 499.004784 / 60, JPL[k][2], 0.03, `${k}'s light time`);
  const R = 0.98329; near(d.angle, Math.acos((JPL[k][0] ** 2 + R * R - JPL[k][1] ** 2) / (2 * JPL[k][0] * R)) / DEG, 0.6, `${k} round the Sun from Earth`); }   // (R: Earth from the Sun, two days before its perihelion)
{ const q = T.moonAt(NOW); near(q.r * 6371.2, 0.00264153 * 149597870.7, 1500, "the Moon from Earth [km]");
  const D = json("artemis2.json"), t0 = at(D.start); let worst = 0; D.t.forEach((h, i) => { const p = T.moonAt(t0 + h * H).p; worst = Math.max(worst, Math.hypot(...p.map((v, k) => v - D.moonPos[i][k]))); }); ok(worst < 0.25, `the Moon's path against Horizons' nine days of April 2026: ${worst.toFixed(2)} R_E at most`); }
// the U.S. Naval Observatory's full Moons of 2027 (aa.usno.navy.mil, read 2027-01-01)
const FULL = ["01-22T12:17", "02-20T23:23", "03-22T10:44", "04-20T22:27", "05-20T10:59", "06-19T00:44", "07-18T15:45", "08-17T07:29", "09-15T23:03", "10-15T13:47", "11-14T03:26", "12-13T16:09"].map(s => at(`2027-${s}Z`));
for (const t of FULL) near(T.moonAt(t).age, 180, 0.6, `full Moon of ${new Date(t).toISOString().slice(0, 16)}`);
// Juno: Horizons' next perijoves (2027-01-17 23:17; the later ones are the table's), from any day before
near(V.farData("jupiter", state(), { sun: none }).juno.next, at("2027-01-17T23:17Z"), H, "Juno's next perijove");
near(V.farData("jupiter", state({}, at("2027-03-02T00:00Z")), { sun: none }).juno.next, at("2027-03-24T07:08Z"), H, "the perijove of March");
near(V.farData("jupiter", state(), { sun: none }).juno.r, 80.9, 0.6, "Juno from Jupiter");
near(V.farData("jupiter", state(), { sun: none }).io.r, 5.887, 0.01, "Io from Jupiter (Horizons: 5.887)");
{ const s = Jupiter.scene(NOW), d = V.farData("jupiter", state(), { sun: none }), io = s.moons.find(q => q.key === "io").pos, lt = (12 + Math.atan2(io[1], io[0]) / DEG / 15 + 24) % 24;
  near(d.io.lt, lt, 0.05, "Io's side is that of the view"); near(d.mp, s.standoff.mp, 1e-9, "Jupiter's magnetopause is that of the view"); near(d.juno.r, s.juno.r, 0.01, "Juno is where the view has it"); }
near(V.farData("mars", state(), { sun: none }).bs, Mars.scene(NOW).standoff.bs, 1e-9, "the bow shock of Mars is that of the view"); near(V.farData("mercury", state(), { sun: none }).mp, Mercury.scene(NOW).standoff.mp, 1e-9, "Mercury's magnetopause is that of the view");

// ───────────────────────── 2  where the Moon is ─────────────────────────
{ const wind = { v: 548.2, n: 5, bz: -2.1 }, d = V.farData("moon", state(), { own: OWN }), R = (p, w) => MODEL.region(p, MODEL.boundary(w, 0, 0))[0];
  is(d.place, "wind", "on 2027-01-01 the Moon is in the wind"); is(R(T.moonAt(NOW).p, wind), "Solar wind", "… by the view's own code");
  const stay = d.tail; ok(stay.in > at("2027-01-19T18:00Z") && stay.in < at("2027-01-20T18:00Z") && stay.out > at("2027-01-23T12:00Z") && stay.out < at("2027-01-24T18:00Z"), `the tail of January 2027: ${new Date(stay.in).toISOString()} to ${new Date(stay.out).toISOString()}`);
  near(stay.full, FULL[0], 1.1 * H, "its full Moon");
  // other winds move it by hours, not by days; and each month has one stay, of 3.5 to 5 days, with the full Moon in it (4 to 5 days: Nykyri et al. 2024)
  for (const w of [{ n: 3, v: 400, bz: 3, bt: 4 }, { n: 15, v: 450, bz: -5, bt: 10 }, { n: 5, v: 700, bz: 0, bt: 5 }]) { let t = stay.in - 2 * DAY; while (!/tail|sheet|Magnetopause/i.test(R(T.moonAt(t).p, w))) t += H; near((t - stay.in) / H, 0, 14, `the tail is entered within hours of that, wind ${JSON.stringify(w)}`); }
  for (const t of FULL) { const s = V.farData("moon", state({}, t - 8 * DAY), {}).tail; ok(s && s.in < t && s.out > t && s.out - s.in > 3.5 * DAY && s.out - s.in < 5 * DAY, `${new Date(t).toISOString().slice(0, 10)}: in the tail at full Moon, for ${s ? ((s.out - s.in) / DAY).toFixed(1) : "no"} days`); near(s ? s.full : NaN, t, 2 * H, "… and its full Moon"); } }

// ───────────────────────── 3  the clock ─────────────────────────
is(T.ownHour(at("2027-01-04T22:10Z"), OWN), "Jan 4 about 1 PM AKST", "Anchorage"); is(T.ownHour(at("2027-01-04T22:40Z"), { zone: "Europe/Berlin", h12: false }), "Jan 5 about 00:00 CET", "Berlin, rounded into the next day");
is(T.ownHour(at("2027-07-04T22:10Z"), { zone: "Asia/Kolkata", h12: true }), "Jul 5 about 4 AM IST", "India"); is(T.ownHour(at("2027-01-04T22:10Z"), { zone: "UTC" }), "Jan 4 about 22:00 UTC", "a clock in UTC"); is(T.ownHour(at("2027-01-04T23:40Z"), { zone: "UTC" }), "Jan 5 about 00:00 UTC", "… rounded into the next day");
is(T.bothClocks(at("2027-01-05T02:10Z"), OWN), "Jan 4 about 5 PM AKST (Jan 5, 02:00 UTC)", "both clocks"); is(T.bothClocks(at("2027-01-05T02:10Z"), { zone: "Etc/UTC" }), "Jan 5 about 02:00 UTC", "one, where they are the same");
is(T.ownDays(at("2027-01-30T22:10Z"), at("2027-02-02T22:10Z"), OWN), "Jan 30 to Feb 2", "days of two months"); is(T.ownDays(at("2027-01-20T06:00Z"), at("2027-01-24T06:00Z"), OWN), "Jan 19 to 23", "the reader's own dates"); is(T.ownDays(at("2027-01-20T20:00Z"), at("2027-01-20T23:00Z"), OWN), "Jan 20", "one day");
for (const zone of ["America/Anchorage", "America/New_York", "Europe/London", "Europe/Berlin", "Asia/Kolkata", "Australia/Sydney", "Pacific/Auckland", "Asia/Tokyo", "America/Sao_Paulo"]) for (const t of [at("2027-01-10T00:00Z"), at("2027-07-10T00:00Z")]) { const z = plain(W.ownHours(t, t, { zone, h12: true })).split(" ").pop(); ok(plain(T.ownHour(t, { zone, h12: true })).endsWith(` ${z}`), `${zone}: the letters ${z}, as in the hours of a storm`); }

// ───────────────────────── 4  the words ─────────────────────────
// DONKI's answer, made up in its shape: [launch, speed, [[place, arrival, glancing]]] … one run each
const donki = (list, x = {}) => ({ status: "ready", read: NOW - 20 * MIN, cmes: CME.parseCMEs(JSON.stringify(list.map(([start, speed, ...runs], i) => ({ activityID: `${start}-CME-00${i + 1}`, startTime: start, link: `https://webtools.ccmc.gsfc.nasa.gov/DONKI/view/CME/${i + 1}/-1`, instruments: [],
  cmeAnalyses: [{ isMostAccurate: true, time21_5: new Date(at(start) + 3 * H).toISOString(), latitude: 0, longitude: 10, halfAngle: 40, speed, type: "C", enlilList: runs.map((r, k) => ({ modelCompletionTime: new Date(at(start) + (8 + k) * H).toISOString(), au: 2, link: `https://x/${i}/${k}`, cmeIDs: [], impactList: r.map(([location, arrivalTime, isGlancingBlow = false]) => ({ location, arrivalTime, isGlancingBlow })) })) }] })))).cmes, ...x });
const sun = donki([["2026-12-31T10:00Z", 900, [["Mars", "2027-01-03T23:00Z"], ["BepiColombo", "2027-01-02T04:00Z"], ["STEREO A", "2027-01-02T20:00Z"]], [["Mars", "2027-01-04T05:00Z"]], [["Mars", "2027-01-04T02:00Z"]]], ["2026-12-20T10:00Z", 1200, [["Juno", "2027-01-06T05:00Z", true]]], ["2026-12-28T10:00Z", 500, [["Mars", "2027-01-01T09:00Z", true]]]]);
ok(sun.cmes.length === 3 && CME.enlilElsewhere(sun.cmes.find(c => c.analysis.speed === 900)).length === 3, "the made-up answer is read as DONKI's");

{ const v = say("moon"); is(v.say, "The Moon is in the solar wind. It crosses Earth's magnetic tail about Jan 19 to 23.", "the Moon in the wind");
  is(text(of(v, "place")), "in the solar wind", "its place"); is(of(v, "place").small, "395,000 km from Earth, computed. By the view's model boundaries for the wind now", "… and whose");
  is(text(of(v, "tail")), "the Moon crosses it about Jan 19 to 23", "the tail"); is(of(v, "tail").small, "around the full Moon of Jan 22. An estimate, for a typical wind", "… an estimate"); has(of(v, "tail").title, /^Jan 20, 0\d:00 UTC, to Jan 24, 0\d:00 UTC$/, "… its hours in UTC for the pointer");
  is(text(of(v, "wind")), "548 km/s, B_z −2 nT", "the wind"); is(of(v, "wind").small, "now at Earth, measured at L1 at 18:10 UTC", "… at Earth, and where it was measured");
  is(text(of(v, "sun")), "no radiation storm", "the radiation"); is(of(v, "sun").small, "Protons 0.3 pfu, measured by GOES near Earth at 18:55 UTC", "… near Earth"); ok(!v.lines.some(l => /R1|blackout/.test(text(l))), "a radio blackout is not the Moon's");
  const storm = say("moon", state({ S: 2, protons: { v: 340, t: NOW - 5 * MIN }, protonWarning: { s: 1, until: NOW + 5 * H } })); is(storm.say, "Moderate radiation storm (S2) near Earth. The Moon has no air and no global magnetic field to stop it.", "a radiation storm leads"); is(text(of(storm, "sun")), "[S2] moderate radiation storm", "… with NOAA's level"); has(of(storm, "sun").small, /NOAA expects one \(S1 or more\) until Jan 2 00:00 UTC\. Protons 340 pfu/, "… and its warning");
  const dark = say("moon", state({ wind: null, windOK: false, l1: null, protons: null, asked: () => false })); has(of(dark, "place").small, /for a typical wind: today's is not known$/, "no wind: the boundaries are for a typical one, and it is said"); is(text(of(dark, "wind")), "no answer", "… the wind"); is(text(of(dark, "sun")), "not known", "… the protons");
  is(say("moon", state({}, at("2027-01-22T00:00Z"))).say, "The Moon is in Earth's magnetic tail, out of the solar wind. It leaves the tail about Jan 23.", "in the tail"); is(text(of(say("moon", state({}, at("2027-01-22T00:00Z"))), "tail")), "the Moon is in it until about Jan 23", "… and its line");
  is(say("moon", state({}, at("2027-01-19T06:00Z"))).say, "The Moon is in the magnetosheath, where the solar wind flows around Earth's magnetic field. It crosses Earth's magnetic tail about Jan 19 to 23.", "in the sheath");
  // the wind of the moment and a typical one do not agree on the tail: never both "in" and "not in"
  const t = T.tailStay(NOW, "wind").in + 3 * H, out = V.moon(state({}, t), { ...V.farData("moon", state({}, t), { own: OWN }), place: "sheath" }); ok(!/leaves the tail|crosses/.test(out.say), `no crossing is promised while a typical wind has it in the tail: "${out.say}"`); has(text(of(out, "tail")), /^near the Moon until about Jan 23$/, "… the line says until when");
  const late = T.tailStay(NOW, "wind").out + 2 * H, still = V.moon(state({}, late), { ...V.farData("moon", state({}, late), { own: OWN }), place: "tail", tail: T.tailStay(late, "tail") }); is(text(of(still, "tail")), "the Moon is in it", "still in it past the typical time"); is(still.say, "The Moon is in Earth's magnetic tail, out of the solar wind.", "… and no time is given");
  const part = V.farParts.moonTail.html(state(), V.farData("moon", state(), { own: OWN })); has(part.replace(/<[^>]*>/g, "|"), /about 11 PM AKST \(Jan 20, 08:00 UTC\)\|\|enters the magnetic tail\|.*out of the tail, in the magnetosheath\|.*\|back in the solar wind\|/, "the part of the tail: its crossings in order, on both clocks"); ok((part.match(/<li>/g) || []).length === 4, "… four of them");
  // ARTEMIS, from what the view hands out
  const stage = (list, craft = false) => ({ epoch: NOW - 2 * H, S: { waits: { craft } }, scene: { regionsAt: (s) => { ok(s === 7200, "the spacecraft are asked for the present"); return list; } } }), P = (n, region) => ({ name: `ARTEMIS-P${n}`, region, r: 60 });
  is(text(of(say("moon", state(), { stage: stage([P(1, "Solar wind"), P(2, "Solar wind"), { name: "MMS1–4", region: "Magnetosheath", r: 20 }]) }), "artemis")), "both in the solar wind", "ARTEMIS"); is(text(of(say("moon", state(), { stage: stage([P(1, "Solar wind"), P(2, "Bow shock")]) }), "artemis")), "P1 in the solar wind, P2 near Earth's bow shock", "… apart");
  ok(of(say("moon", state(), { stage: stage([], true) }), "artemis").wait, "… while its positions come"); is(text(of(say("moon", state(), { stage: stage([]) }), "artemis")), "positions not known", "… where none came"); }

{ const v = say("mars"); is(v.say, "No known eruption is headed for Mars. No live data come from there.", "Mars, nothing on the way"); is(text(of(v, "cme")), "none known on the way", "its line"); is(of(v, "cme").small, "in the model runs that NASA's DONKI lists for the CMEs since Dec 1. Read at 18:40 UTC", "… whose, since when and read when");
  is(text(of(v, "data")), "nothing live", "Mars is not measured"); is(of(v, "data").small, "MAVEN's data end on Dec 6, 2025", "… and since when"); is(text(of(v, "far")), "7.5 light-minutes from Earth", "its light time"); has(of(v, "far").small, /^0\.91 AU from Earth, 1\.65 AU from the Sun, computed\. .* 37% as strong as at Earth$/, "its distances"); is(text(of(v, "face")), "mostly the side Earth sees", "the Sun's face"); has(of(v, "bounds").small, /an average model \(Gruesbeck et al\. 2018\)/, "a model is called one");
  const c = say("mars", state(), { sun }); is(c.say, "A solar eruption (CME) may reach Mars about Jan 3. No live data come from there.", "a CME leads"); is(text(of(c, "cme")), "a CME may reach Mars", "a CME on its way"); is(of(c, "cme").small, "Jan 3 about 5 PM AKST, many hours either way. A model's estimate, NASA DONKI", "… on the reader's clock"); is(of(c, "cme").title, "Jan 4, 02:00 UTC", "… in UTC for the pointer");
  const two = (b) => donki([["2026-12-31T10:00Z", 900, [["Mars", "2027-01-03T23:00Z"]]], ["2026-12-31T20:00Z", 800, [["Mars", b]]]]);
  is(say("mars", state(), { sun: two("2027-01-06T05:00Z") }).say, "Two solar eruptions (CMEs) may reach Mars, the first about Jan 3. No live data come from there.", "two of them"); is(say("mars", state(), { sun: two("2027-01-04T05:00Z") }).say, "Two solar eruptions (CMEs) may reach Mars about Jan 3. No live data come from there.", "two on one day of the reader's"); is(text(of(say("mars", state(), { sun: two("2027-01-04T05:00Z") }), "cme")), "2 CMEs may reach Mars", "… their line"); has(of(say("mars", state(), { sun: two("2027-01-04T05:00Z") }), "cme").small, /^the first Jan 3 about 2 PM AKST, many hours either way/, "… and the hour of the first");
  const html = V.farParts.cmeThere.html(state(), V.farData("mars", state(), { sun, own: OWN })); has(html, /The CME of Dec 31, 900 km\/s, may reach Mars Jan 3 about 5 PM AKST \(Jan 4, 02:00 UTC\)<\/span><em>3 WSA–Enlil runs, 6 hours apart, <a href="https:\/\/webtools\.ccmc/, "the part: the median of three runs, and how far apart they are"); has(html, /The CME of Dec 28, 500 km\/s, may have grazed Mars/, "… and that of the last day"); has(html, /no such count for Mars/, "… and what is not known of them");
  is(say("mars", state({}, NOW + 3 * DAY), { sun }).say, "A solar eruption (CME) may have reached Mars about Jan 3. No live data come from there.", "a day later"); is(say("mars", state({}, NOW + 5 * DAY), { sun }).say, "No known eruption is headed for Mars. No live data come from there.", "two days later");
  is(say("mars", state(), { sun: silent }).say, "NASA's list of solar eruptions does not answer. No live data come from there.", "DONKI is silent"); is(text(of(say("mars", state(), { sun: silent }), "cme")), "not known", "… and nothing is claimed"); is(say("mars", state(), { sun: asking }).say, "Asking NASA for solar eruptions. No live data come from there.", "DONKI is asked"); ok(of(say("mars", state(), { sun: asking }), "cme").wait && of(say("mars", state(), { sun: null }), "cme").wait, "… and the line waits"); }
{ const v = say("mercury", state(), { sun }); is(v.say, "A solar eruption (CME) may reach Mercury about Jan 1. No live data come from there.", "Mercury, by the arrival at BepiColombo"); has(V.farParts.cmeThere.html(state(), V.farData("mercury", state(), { sun, own: OWN })), /arrival at BepiColombo, which orbits Mercury/, "… and the part says so");
  const before = donki([["2026-11-10T10:00Z", 900, [["BepiColombo", "2026-11-13T04:00Z"]]]]); is(say("mercury", state({}, at("2026-11-12T00:00Z")), { sun: before }).say, "No known eruption is headed for Mercury. No live data come from there.", "before BepiColombo was in orbit its arrival was not Mercury's");
  is(text(of(v, "face")), "mostly the side Earth does not see", "Mercury is behind the Sun"); has(of(v, "data").small, /in orbit since Nov 21, 2026, and its data from there are not public yet\. MESSENGER measured there until Apr 30, 2015/, "what was measured there"); is(text(of(v, "far")), "12 light-minutes from Earth", "its light time");
  ok(!/km above|altitude/.test(JSON.stringify(v)), "no altitude of BepiColombo: the page's table was made before its orbit insertion and no longer fits"); }
{ const v = say("jupiter"); is(v.say, "Juno, the only spacecraft in orbit around Jupiter, passes close over the planet about Jan 17. Its data are not live.", "Jupiter"); is(text(of(v, "juno")), "81 Jupiter radii from Jupiter", "Juno"); is(of(v, "juno").small, "inside the model magnetosphere. By JPL's predicted path", "… whose path"); is(text(of(v, "io")), "over the morning side", "Io"); is(text(of(v, "bounds")), "reaches about 83 Jupiter radii toward the Sun", "its boundary"); has(of(v, "bounds").small, /a model \(Joy et al\. 2002\) for a typical wind\. The wind there is not measured$/, "… a model");
  is(text(of(v, "cme")), "none known", "no CME known"); has(of(v, "cme").small, /since Dec 1\. One takes two to three weeks to Jupiter$/, "… and why that is not none"); const c = say("jupiter", state(), { sun }); is(c.say, "A solar eruption (CME) may graze Jupiter about Jan 5. No live data come from there.", "a glancing one"); is(text(of(c, "cme")), "a CME may graze Jupiter", "… its line");
  Jupiter.wind.samples = [{ t: NOW, pdyn: 0.2, separation: 10 }]; has(of(say("jupiter"), "bounds").small, /for the wind that the Tao model gives now/, "with the modeled wind"); ok(V.farData("jupiter", state(), { sun: none }).mp < 70, "… the boundary is nearer"); Jupiter.wind.samples = []; }
{ const v = say("interstellar"); is(v.say, "Both Voyagers are in interstellar space. A signal from Voyager 1 takes 24 hours and 3 minutes to reach Earth.", "the Voyagers"); is(text(of(v, "voyager1")), "24 h 3 min at light speed", "Voyager 1"); is(of(v, "voyager1").small, "173.6 AU from Earth, by JPL Horizons. In interstellar space since Aug 25, 2012", "… since when"); is(text(of(v, "voyager2")), "20 h 11 min at light speed", "Voyager 2"); has(of(v, "voyager2").small, /since Nov 5, 2018$/, "… since when");
  has(of(v, "newHorizons").small, /Still inside the heliosphere/, "New Horizons"); ok(far.craft.find(c => c.key === "newHorizons").sun < 83.66, "… which is nearer than either crossing of the termination shock"); for (const k of ["voyager1", "voyager2"]) ok(far.craft.find(c => c.key === k).sun > far.out[k].au && far.out[k].t < NOW, `${k} is past its crossing of the heliopause`); has(of(v, "edge").small, /121\.6 and 119\.0 AU\. The surface drawn is a model/, "the edge");
  const html = V.farParts.edge.html(state(), far), before = V.interstellar(state(), { ...far, craft: [], wait: true }); is(before.lines.map(l => l.key).join(), v.lines.map(l => l.key).join(), "the lines are the same ones while the table comes"); ok((html.match(/<li>/g) || []).length === 4, "the four crossings"); has(html, /more than one light-day from Earth since Nov 18, 2026/, "the light-day"); }
ok(V.farParts.cmeThere.html(state(), far) === "" && V.farParts.edge.html(state(), V.farData("moon", state(), {})) === "" && V.farParts.moonTail.title(state(), null) === "", "a part that is open while the view changes has nothing to say in the other one, and throws nothing");
// the time bar
is(V.farAt("moon", at("2027-01-22T00:00Z"), state(), { own: OWN }), "Jan 22, 00:00 UTC. The Moon is in Earth's magnetic tail, for a typical wind.", "the Moon at another time"); is(V.farAt("mars", at("2027-01-04T06:00Z"), state(), { sun, own: OWN }), "Jan 4, 06:00 UTC. A solar eruption (CME) may be reaching Mars about then, by NASA's model runs.", "Mars when a run brings a CME"); is(V.farAt("mars", at("2027-01-09T06:00Z"), state(), { sun, own: OWN }), "Jan 9, 06:00 UTC. Mars is 0.85 AU from Earth, and light takes 7.1 minutes.", "… and when none does");
is(V.farAt("interstellar", NOW, state(), {}), "Jan 1, 19:00 UTC. Voyager 1 is 173.6 AU from Earth, Voyager 2 145.7 AU.", "the Voyagers"); has(V.farAt("jupiter", NOW, state(), { sun: none }), /^Jan 1, 19:00 UTC\. Juno is 81 Jupiter radii from Jupiter, and Io is over the morning side\.$/, "Jupiter"); is(V.farAt("leo", NOW, state(), {}), "Jan 1, 19:00 UTC.", "a view that is not one of these");
ok(V.farData("leo", state(), {}) === null && V.farData("sun", state(), {}) === null, "the other views are not answered for");

// ───────────────────────── 5  what holds for all ─────────────────────────
const globe = file("js/now-globe.js"), PARTS = [...globe.slice(globe.indexOf("const PARTS = {"), globe.indexOf("};", globe.indexOf("const PARTS = {"))).matchAll(/(\w+): \[/g)].map(x => x[1]);
const TIMES = Array.from({ length: 30 }, (_, i) => NOW + i * 1.3 * DAY), STATES = [{}, { wind: null, windOK: false, l1: null }, { S: 3, protons: { v: 4e3, t: NOW } }, { protons: null, asked: () => false }];
let n = 0;
for (const rung of ["moon", "mars", "mercury", "jupiter", "interstellar"]) for (const t of TIMES) for (const x of STATES) for (const s of [none, sun, silent, asking]) {
  const m = state(x, t), d = V.farData(rung, m, { sun: s, own: OWN }), v = V[rung](m, d), keys = v.lines.map(l => l.key), all = [v.say, V.farAt(rung, t, m, { sun: s, own: OWN }), ...v.lines.flatMap(l => [l.name, text(l), l.small, l.title || ""])];
  for (const k of new Set(v.lines.map(l => l.opens))) if (V.farParts[k]) all.push(V.farParts[k].title(m, d), V.farParts[k].html(m, d).replace(/<[^>]*>/g, " ").replace(/ +/g, " ").trim());
  const bad = all.map(plain).find(q => /\bKp\b|aurora|geomagnetic|blackout|undefined|NaN|null|Infinity|\[object|colour|centre|\.\.|  |^ | $|[<>]/.test(q));
  n++; if (bad || v.lines.length < 4 || v.lines.length > 6 || new Set(keys).size !== keys.length || v.say.length > 150 || v.lines.some(l => l.opens && !V.farParts[l.opens] && !PARTS.includes(l.opens)) || v.lines.some(l => !l.wait && !text(l).trim()) || v.lines.some(l => /\.$/.test(l.small))) { ok(false, `${rung} at ${new Date(t).toISOString()}: ${bad || `${v.say} / ${keys}`}`); break; }
}
ok(n === 5 * 30 * 4 * 4, `all ${n} states were looked at`);
ok(asked === 0, "no request was made"); ok(!/fetch\(|XMLHttp|https?:|geolocation|document\./.test(file("js/now-views-far.js")), "the file asks nothing of anybody and draws nothing");

// ───────────────────────── 6  the page ─────────────────────────
const page = file("app.html"), where = (f) => page.indexOf(`src="js/${f}.js?v=`);
ok(where("now-views-far") > where("now-words") && where("now-words") > 0 && where("now-views-far") < where("now-globe"), "app.html has the file, between the words and the panel"); { const at = (re) => [...page.matchAll(re)].map(x => x[1]).join(), run = at(/<script src="js\/now-views-far\.js\?v=(\d+)"/g); ok(/^\d+$/.test(run) && at(/<link rel="preload" as="script" href="js\/now-views-far\.js\?v=(\d+)"/g) === run, `… once, and named in the head with the same stamp (${run})`); }
console.log(`now_views_far_check: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

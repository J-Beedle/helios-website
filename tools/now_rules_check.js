#!/usr/bin/env node
/* The rules of the present (js/now-rules.js): when the wind measured at L1 arrives, the changes found in it, the
 * magnetopause, the state in words, and the list of the last day.
 * No requests. Run: node tools/now_rules_check.js
 */
"use strict";
const R = require("path").join(__dirname, "../js/now-rules.js"), N = require(R);
let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const near = (a, b, d, what) => ok(Math.abs(a - b) <= d, `${what}: ${a}, not ${b} ± ${d}`);
const MIN = 60e3, H = 3600e3, at = (s) => Date.parse(s);

// levels
ok(N.kpLabel(4.67) === "5−" && N.kpLabel(5.33) === "5+" && N.kpLabel(9) === "9", "Kp in thirds");
ok(N.kpG(4.67) === 1 && N.kpG(4.33) === 0 && N.kpG(8.67) === 4 && N.kpG(9) === 5, "NOAA's G level of a Kp");
ok(N.flareClass(5.83e-4) === "X5.8" && N.flareClass(9.99e-6) === "C9.9" && N.flareClass(2.1e-7) === "B2.1", "a flux as a class, cut and not rounded");
ok(N.xrayR(1e-5) === 1 && N.xrayR(5e-5) === 2 && N.xrayR(1e-4) === 3 && N.xrayR(9.9e-6) === 0, "NOAA's R levels");
ok(N.protonS(9.9) === 0 && N.protonS(10) === 1 && N.protonS(100) === 2, "NOAA's S levels");
near(N.classFlux("M1.5"), 1.5e-5, 1e-9, "a class as a flux");

// the wind on its way
const t0 = at("2026-01-01T00:00:00Z"), steady = Array.from({ length: 60 }, (_, i) => ({ t: t0 + i * MIN, v: 400, n: 5, bz: 1, bt: 5 }));
N.arrivals(steady, () => 235);
near((steady[30].arr - steady[30].t) / 1000, (235 - N.NOSE_RE) * N.RE_KM / 400, 1, "a steady wind's time from L1 [s]");
const shock = Array.from({ length: 90 }, (_, i) => ({ t: t0 + i * MIN, v: i < 45 ? 380 : 620, n: i < 45 ? 5 : 16, bz: i < 45 ? 1 : -12, bt: i < 45 ? 5 : 16 }));
N.arrivals(shock, () => 235);
const kept = shock.filter(r => isFinite(r.arr));
ok(shock.some(r => r.caught) && kept.every((r, i) => !i || r.arr > kept[i - 1].arr), "slow wind caught by the fast has no arrival, and the times only rise");
const f = N.fronts(shock, t0 + 60 * MIN, 0);
ok(f.length === 1 && f[0].kind === "jump" && f[0].bz < -10, "a jump that comes with a turn is one thing");
near((f[0].t - t0) / MIN, 45, 1, "the minute of the jump");
near((f[0].arr - f[0].t) / 1000, (235 - N.NOSE_RE) * N.RE_KM / 620, 180, "the jump's time from L1 [s]");
const turn = Array.from({ length: 90 }, (_, i) => ({ t: t0 + i * MIN, v: 400, n: 5, bz: i < 50 ? 2 : -9, bt: 10 }));
N.arrivals(turn, () => 235);
const g = N.fronts(turn, t0 + 90 * MIN, 0);
ok(g.length === 1 && g[0].kind === "turn", "a southward turn");
near(N.lowestAhead(turn, t0 + 90 * MIN).bz, -9, 0.01, "the lowest Bz on its way");
ok(N.fronts(steady, t0, 0).length === 0, "a steady wind has none");
{ // the speeds are of one monitor (#33)
  const rows = (...l) => l.map(([src, v], i) => ({ t: t0 + i * MIN, src, v, vx: -v })), got = (r, of, by) => [...N.speeds(r, of, by)].join(), A = "ACE", D = "DSCOVR";
  ok(got(rows([A, 400], [A, 400], [D, 800], [D, 800])) === "400,400,800,800", "two minutes of each: none has the speed between");
  ok(got(rows([A, 400], [D, 800], [A, 402], [D, 804])) === "401,802,401,802", "in turns: each its own");
  { const by = [], r = rows([A, 400], [A, 400], [D, NaN], [D, NaN], [D, 800], [D, 800]); ok(got(r, null, by) === "400,400,800,800,800,800" && by.join() === "ACE,ACE,DSCOVR,DSCOVR,DSCOVR,DSCOVR", "two minutes without a speed: from their own monitor's"); }
  { const by = [], r = Array.from({ length: 60 }, (_, i) => ({ t: t0 + i * MIN, src: i < 20 ? D : A, v: i < 20 ? 800 : 400, vx: NaN })), u = N.speeds(r, r.map(() => D), by); ok(u.slice(0, 22).every(x => x === 800) && u.slice(22).every(x => x === 400) && by.slice(0, 22).every(x => x === D) && by.slice(22).every(x => x === A), "a field whose monitor measures no plasma any more: its own speed in the five minutes, then the other's, and whose it is"); }
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, r = Array.from({ length: 900 }, (_, i) => ({ t: t0 + i * MIN, v: rnd() < 0.2 || (i > 300 && i < 390) ? NaN : 350 + 300 * rnd(), vx: rnd() < 0.3 || (i > 300 && i < 390) ? NaN : -340 - 300 * rnd() })).filter((_, i) => rnd() > 0.1 && !(i > 600 && i < 690));
  const plain = (i) => { const near = (k) => { const w = r.filter(q => Math.abs(q.t - r[k].t) <= 2 * MIN).map(q => (isFinite(q.vx) ? -q.vx : q.v)).filter(isFinite).sort((a, b) => a - b), n = w.length; return n ? (w[(n - 1) >> 1] + w[n >> 1]) / 2 : NaN; }; let best = NaN, off = 30 * MIN + 1; for (let k = 0; k < r.length; k++) if (Math.abs(r[k].t - r[i].t) < off && isFinite(near(k))) { off = Math.abs(r[k].t - r[i].t); best = near(k); } return best; };
  const u = N.speeds(r), v = N.speeds(r.map(q => ({ ...q, src: A }))); ok(u.every((x, i) => Object.is(x, v[i]) && Object.is(x, plain(i))) && u.some(x => !isFinite(x)), "one monitor, with and without its name: the median of the five minutes, or the nearest within 30, as a plain count gives it");
}

// the magnetopause: Shue et al. 1998 at 2 nPa and Bz = 0
near(N.pressure(5, 400), 1.6, 1e-9, "OMNI's dynamic pressure [nPa]");
near(N.standoff(2, 0), (10.22 + 1.29 * Math.tanh(0.184 * 8.14)) * Math.pow(2, -1 / 6.6), 1e-9, "the standoff [R_E]");
ok(N.standoff(30, -25) < N.GEO_RE && N.standoff(1.5, 2) > 10, "inside geosynchronous orbit in a storm only");

// the state
ok(N.state({ kp: 1.33, G: 0, S: 0, R: 0 }).head === "Quiet", "quiet");
{ const s = N.state({ kp: 9, G: 5, S: 1, R: 2 }); ok(/^Extreme geomagnetic storm \(G5\)$/.test(s.head) && s.level === 5 && s.more.length === 2, "the highest scale leads, the others follow"); }

// the CMEs in words: the day alone
ok(N.days([at("2026-12-25T12:00Z"), at("2026-12-26T00:00Z")]) === "Dec 25 and 26" && N.days([at("2026-12-25T12:00Z")]) === "Dec 25" && N.days([at("2026-12-30T01:00Z"), at("2026-12-31T01:00Z"), at("2027-01-02T01:00Z")]) === "Dec 30 to Jan 2", "the days CMEs may arrive");
{ const now = at("2026-12-23T04:00Z"), c = [{ arrival: at("2026-12-25T12:00Z") }, { arrival: at("2026-12-26T00:00Z") }];
  ok(N.cmesText(c, now) === "2\u00a0CMEs may arrive Dec\u00a025\u00a0and\u00a026" && N.cmesText(c.slice(0, 1), now) === "A CME may arrive Dec\u00a025" && N.cmesText(c.slice(0, 1), at("2026-12-25T20:00Z")) === "A CME was due Dec\u00a025", "how they are named");
  ok(N.cmesText([{ arrival: at("2026-12-27T00:20Z"), runs: 0 }], now) === "A CME may arrive Dec\u00a027, no model run yet" && !/run/.test(N.cmesText([{ arrival: at("2026-12-27T00:20Z"), runs: 0 }, { ...c[0], runs: 2 }], now)), "one that no model has run yet says so");
  const g = c.map(x => ({ ...x, glancing: true }));
  ok(N.cmesText(g.slice(0, 1), now) === "A CME may graze Earth Dec\u00a025" && N.cmesText(g, now).startsWith("2\u00a0CMEs may graze Earth Dec") && N.cmesText([g[0], c[1]], now).startsWith("2\u00a0CMEs may reach or graze\u00a0Earth Dec") && N.cmesText(g.slice(0, 1), at("2026-12-25T20:00Z")) === "A CME may have grazed Earth Dec\u00a025", "where each only glances, they may graze Earth");
  const left = [1, 2, 3].map(k => ({ start: at("2026-12-23T01:00Z") + k * 60e3, speed: 400 + k, arrival: at("2026-12-26T12:00Z"), glancing: true })), said = (l) => N.happened({ now, left: l }).past.map(e => e.text).join(" | ");
  ok(said(left.slice(0, 1)) === "CME at 401 km/s, may graze Earth Dec 26" && said(left) === "3 CMEs left the Sun, the fastest at 403 km/s, and may graze Earth Dec 26", `… also among what happened: ${said(left.slice(0, 1))} | ${said(left)}`); }
// what NOAA has out, and the list of the day
{ const now = at("2026-12-22T12:00Z"), w = [{ issued: at("2026-12-22T05:38Z"), days: [{ t: at("2026-12-24T00:00Z"), g: 1 }] }];
  ok(N.chip({ now, watches: w, warnings: [] }).text === "Minor storm (G1) possible Dec 24", "the watch");
  ok(N.chip({ now, watches: w, warnings: [{ k: 7, until: at("2026-12-22T23:59Z") }] }).text === "Strong storm (G3) expected until 23:59", "a warning goes before a watch");
  const L = N.happened({ now, watches: w, kpHist: [{ t: at("2026-12-22T03:00Z"), k: 5 }], flares: [{ max: "B4.5", maxT: at("2026-12-22T01:33Z"), sat: 18 }], left: [{ start: at("2026-12-21T16:24Z"), speed: 385, arrival: at("2026-12-25T12:00Z") }, { start: at("2026-12-22T02:00Z"), speed: 900, arrival: null }] });
  ok(L.past.map(e => e.text).join(" | ") === "Watch: minor storm (G1) possible Dec 24 | Minor geomagnetic storm (G1), Kp 5 | B4.5 flare, the largest of these 24 hours | CME at 385 km/s, may arrive Dec 25", `the last day, newest first: ${L.past.map(e => e.text).join(" | ")}`); }
// one line for one thing
{ const now = at("2026-12-22T12:00Z"), past = (m) => N.happened({ now, ...m }).past.map(e => e.text).join(" | "), jump = (t) => ({ kind: "jump", t: at(t), arr: at(t) + 40 * MIN, v: 712, dv: 160, bz: -14 }), turn = (t, bz) => ({ kind: "turn", t: at(t), arr: at(t) + 50 * MIN, v: 420, dv: 0, bz });
  ok(past({ fronts: [jump("2026-12-22T03:00Z")] }) === "Faster wind reached Earth, 712 km/s, Bz −14 nT", "a jump in the wind has a line");
  ok(past({ fronts: [jump("2026-12-22T03:00Z")], shocks: [{ time: at("2026-12-22T03:12Z") }] }) === "Shock measured at L1", "a jump DONKI lists as a shock is the shock's line alone");
  ok(past({ fronts: [jump("2026-12-22T03:00Z")], shocks: [{ time: at("2026-12-22T06:00Z") }] }).split(" | ").length === 2, "a shock at another time is another thing");
  ok(past({ fronts: [turn("2026-12-22T01:00Z", -6), turn("2026-12-22T05:00Z", -11), turn("2026-12-22T09:00Z", -7)] }) === "Bz turned south, to −11 nT", "of the day's southward turns the strongest stands");
  ok(N.happened({ now, fronts: [turn("2026-12-22T05:00Z", -11), turn("2026-12-22T11:30Z", -7)] }).next.length === 1, "a turn on its way is kept beside it");
  ok(past({ sMax: { level: 1, t: at("2026-12-22T08:00Z") } }) === "Minor radiation storm (S1)" && past({ sMax: { level: 2, t: at("2026-12-22T08:00Z"), flux: 1240 } }) === "Moderate radiation storm (S2), protons up to 1,240 pfu", "a radiation storm that was on before stands at its maximum, with the value"); }

// ── Kp at the present: NOAA's own values of 2026-12-24, when the page called a G1 storm over at 18:00 UTC ──
{ const B = 3 * H, D = (hm) => at(`2026-12-24T${hm}:00Z`), blocks = [["00:00", 4.33], ["03:00", 5.67], ["06:00", 4.67], ["09:00", 4], ["12:00", 4.67], ["15:00", 5.33]].map(([t, k]) => ({ t: D(t), k }));
  const steps = [["13:49", 4.33], ["14:49", 4.67], ["15:00", 0], ["15:02", 0.33], ["15:03", 1], ["15:04", 1.33], ["15:06", 2], ["15:08", 2.33], ["15:12", 2.67], ["15:14", 3], ["15:38", 3.33], ["16:19", 3.67], ["17:00", 4], ["17:10", 4.33], ["17:20", 4.67], ["17:23", 5], ["17:31", 5.33],
    ["18:00", 0], ["18:02", 0.33], ["18:03", 1], ["18:04", 1.33], ["18:07", 2.67], ["18:11", 3], ["18:20", 3.33], ["18:23", 4], ["18:28", 4.33], ["18:31", 4.67], ["18:33", 5], ["18:58", 5.33], ["18:59", 5.67], ["19:00", 5.33], ["19:01", 5]].map(([t, k]) => ({ t: D(t), k }));
  const minutes = []; for (let t = D("13:49"); t <= D("19:01"); t += MIN) minutes.push({ t, k: steps.filter(s => s.t <= t).pop().k });
  const say = (hm, o = {}) => { const now = D(hm), k = N.kpNow({ blocks: blocks.filter(b => b.t + B + (o.listed ?? 11) * MIN <= now), minutes: minutes.filter(q => q.t < now && !(q.t > (o.stops ? D(o.stops) : Infinity))), now }); return k ? `${N.kpLabel(k.kp)} ${N.hours(k.from).slice(0, 8)}${k.so ? " so far" : ""}` : "none"; };
  const day = ["14:55", "15:04", "15:15", "17:20", "17:25", "17:40", "18:01", "18:04", "18:30", "18:40", "19:02"].map(t => `${t} ${say(t)}`).join("; ");
  ok(day === "14:55 5− 12 to 15 so far; 15:04 5− 12 to 15; 15:15 5− 12 to 15; 17:20 5− 12 to 15; 17:25 5 15 to 18 so far; 17:40 5+ 15 to 18 so far; 18:01 5+ 15 to 18; 18:04 5+ 15 to 18; 18:30 5+ 15 to 18; 18:40 5+ 15 to 18; 19:02 5+ 15 to 18", `the day's Kp holds over 15:00 and 18:00 UTC: ${day}`);
  ok(minutes.every((_, i) => i % 7 || N.kpG(+N.kpNow({ blocks: blocks.filter(b => b.t + B + 11 * MIN <= minutes[i].t), minutes: minutes.slice(0, i + 1), now: minutes[i].t + 30e3 }).kp) >= (minutes[i].t < D("14:49") ? 0 : 1)), "from 14:49 on the storm is never called over");
  ok(say("18:58") === "5+ 15 to 18" && say("18:59") === "5+ 18 to 21 so far" && say("19:00") === "6− 18 to 21 so far", `the running block counts while it is as high (18:59 ${say("18:59")}, 19:00 ${say("19:00")})`);
  ok(say("17:50", { stops: "17:30" }) === "5− 12 to 15", `an estimate that stopped twenty minutes ago says nothing of now: ${say("17:50", { stops: "17:30" })}`);
  ok(N.kpNow({ blocks: blocks.slice(0, 2), minutes: [], now: D("13:30") }) === null, "a Kp that ended more than four hours ago is not the present's");
  ok(N.kpNow({ blocks: [], minutes: [], now: D("13:30") }) === null, "no Kp without NOAA's");
  { const kp = (n, hm) => N.kpNow({ blocks: blocks.slice(0, n), minutes: minutes.filter(q => q.t < D(hm)), now: D(hm) });
    ok(kp(5, "18:06").by === "estimate" && !kp(5, "18:06").so && kp(6, "18:30").by === "list" && kp(5, "17:40").by === "estimate", "ended hours that NOAA has not listed yet are its estimate, listed ones are not"); }
  // how old an estimate may be, and how far ahead of the clock; which hours a minute belongs to
  { const now = D("14:00"), kp = (minutes, o = {}) => { const k = N.kpNow({ blocks: o.blocks || [], minutes, now: o.now || now }); return k ? [k.kp, k.by, k.so, hm(k.at)] : null; }, hm = (t) => new Date(t).toISOString().slice(11, 16), m = (s, k) => ({ t: at(`2026-12-24T${s}Z`), k });
    const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}`);
    same(kp([m("13:45:00", 5)]), [5, "estimate", true, "13:45"], "an estimate of 15 minutes ago counts"); same(kp([m("13:44:59", 5)]), null, "an older one does not");
    same(kp([m("14:05:00", 5)]), [5, "estimate", true, "14:05"], "one 5 minutes ahead of the clock counts"); same(kp([m("13:59:00", 3), m("14:05:01", 5)]), [3, "estimate", true, "13:59"], "one further ahead does not, and leaves the one before it");
    same(kp([m("13:59:00", 0)]), [0, "estimate", true, "13:59"], "0 is a value");
    same(kp([m("14:57:00", 5), m("15:01:00", 0)], { now: D("14:58") }), [5, "estimate", true, "14:57"], "a minute of the next three hours, a little ahead of the clock, says nothing of these");
    // the minute that is taken says how old it is, not the file's newest
    same(kp([m("11:30:00", 5), m("12:01:00", 0)], { now: D("11:58") }), null, "28 minutes old: a minute of the next three hours does not make it newer"); same(kp([m("11:45:00", 5), m("12:01:00", 0)], { now: D("11:58") }), [5, "estimate", true, "11:45"], "13 minutes old: it counts");
    same(kp([m("09:20:00", 6), m("12:00:00", 0), m("13:30:00", 1)], { now: D("13:30") }), [1, "estimate", true, "13:30"], "a gap in NOAA's file: a minute early in hours that have ended does not stand for all of them"); same(kp([m("11:50:00", 6), m("13:30:00", 1)], { now: D("13:30") }), [6, "estimate", false, "11:50"], "one of their last ten minutes does");
    // the app's own test of it (KpNow.swift, testAHoleInTheEstimate): app and web take the same Kp from a file with a hole
    same([kp([m("15:20:00", 7), m("18:01:00", 0.33)], { now: D("17:58") }), kp([m("16:10:00", 7), m("18:03:00", 1)], { now: D("18:04") }), kp([m("17:50:00", 7), m("18:03:00", 1)], { now: D("18:04") })], [null, [1, "estimate", true, "18:03"], [7, "estimate", false, "17:50"]], "a hole in the estimate, as in the app");
    same(kp([], { blocks: [{ t: D("09:00"), k: 2 }, { t: D("12:00"), k: 4 }] }), [4, "list", true, "14:00"], "a block that has begun counts, were NOAA to list one before its end"); same(kp([m("13:59:00", 5)], { blocks: [{ t: D("12:00"), k: 4 }] }), [5, "estimate", true, "13:59"], "a fresh estimate of it stands before that");
    same(kp([], { blocks: [{ t: D("15:00"), k: 8 }] }), null, "one that has not begun does not");
    same(kp([], { blocks: [{ t: D("07:00") - 1000, k: 4 }] }), null, "more than four hours after its end a block is no longer the present's"); same(kp([], { blocks: [{ t: D("07:00"), k: 4 }] }), [4, "list", false, "10:00"], "until then it is");
    const last = (b, q) => N.kpOld(N.kpLast({ blocks: b, minutes: q, now }), now).replace(/\u00a0/g, " ");
    same([last([{ t: D("03:00"), k: 2 }], []), last([{ t: D("03:00"), k: 2 }], [m("05:59:00", 2)]), last([{ t: D("03:00"), k: 2 }], [m("06:30:00", 2)]), last([{ t: D("00:00") - 3 * H, k: 2 }], []), last([], [])],
      ["NOAA's newest Kp is from 03 to 06 UTC.", "NOAA's newest Kp is from 03 to 06 UTC.", "NOAA's newest Kp is from 06:30 UTC.", "NOAA's newest Kp is from Dec 23, 21 to 00 UTC.", ""], "the time of the last one known"); }
  // "at most" is said of the hours that are known: found on 2026-12-24 with the Kp list missing and six hours of the estimate at hand
  { const day = (n, k = 2) => Array.from({ length: n }, (_, i) => ({ t: D("18:00") - (n - 1 - i) * B, k, by: "list", running: i === n - 1 })), now = D("19:00"), H1 = (l) => N.kpHighest(l, now);
    ok(H1(day(9)).whole && !H1(day(8)).whole && H1(day(8)).from === D("18:00") - 7 * B, "the whole day needs the block that ran 24 hours ago");
    { const q = H1(day(2, 3.67)); ok(q.k === 3.67 && !q.whole && q.from === D("15:00") && q.to === now, "six hours of the estimate speak for six hours"); }
    { const q = H1(day(9).filter((b, i) => i !== 4)); ok(!q.whole && q.from === D("18:00") - 3 * B, "a gap in the list ends what is known"); }
    { const q = H1(day(9).slice(0, 8)); ok(!q.whole && q.to === D("18:00"), "an hour into a block that has no value: known until its start"); }
    ok(N.kpHighest(day(9).slice(0, 8), D("18:04")).whole, "in a block's first minutes nothing is missing");
    ok(H1(day(9).slice(0, 6)) === null && H1([]) === null, "nothing known near now: nothing said"); }
  const L = N.kpBlocks({ blocks: blocks.slice(0, 5), minutes: minutes.filter(q => q.t < D("18:06")), now: D("18:06") });
  ok(L.length === 7 && L[5].k === 5.33 && L[5].by === "estimate" && !L[5].running && L[6].running && L[6].k === 1.33, "the block that has just ended stands by its last estimate until NOAA lists it");
  ok(N.levels({ kp: 5.33, scaleG: 0, xray: 2.4e-5, protons: 12 }).G === 1 && N.levels({ kp: 1, scaleG: 2 }).G === 2 && N.levels({ kp: NaN, scaleG: 0 }).R === 0, "the levels: the higher of Kp's and NOAA's own scale"); }

// ── NOAA's messages, in the words NOAA sends (2026-12-24) ──
{ const now = at("2026-12-24T19:10:00Z"), msg = (id, t, text) => ({ product_id: id, issue_datetime: `2026-12-24 ${t}:12.210`, message: `Space Weather Message Code: TEST\r\n${text}` }), read = (...l) => N.messages(l, now), said = (r) => r.inEffect.map(a => a.text).join(" | ");
  const k5 = msg("K05W", "17:46", "Serial Number: 2281\r\nIssue Time: 2026 Dec 24 1746 UTC\r\n\r\nEXTENDED WARNING: Geomagnetic K-index of 5 expected\nExtension to Serial Number: 2280\nValid From: 2026 Dec 23 1713 UTC\nNow Valid Until: 2026 Dec 24 2359 UTC\nWarning Condition: Persistence");
  const k5was = msg("K05W", "09:10", "Serial Number: 2280\r\n\r\nWARNING: Geomagnetic K-index of 5 expected\nValid From: 2026 Dec 24 0910 UTC\nValid To: 2026 Dec 24 2100 UTC");
  const cancel = msg("K05W", "18:30", "Serial Number: 2282\r\n\r\nCANCEL WARNING: Geomagnetic K-index of 5 expected\nCancel Serial Number: 2281\nOriginal Issue Time: 2026 Dec 24 1746 UTC");
  const watch = (id, t, n, level, days) => msg(id, t, `Serial Number: ${n}\r\n\r\nWATCH: Geomagnetic Storm Category G${level} Predicted \nHighest Storm Level Predicted by Day:\n${days}   \nTHIS SUPERSEDES ANY/ALL PRIOR WATCHES IN EFFECT`);
  const g1 = watch("A20F", "17:35", 1147, 1, "Dec 25:  G1 (Minor)   Dec 26:  None (Below G1)   Dec 27:  None (Below G1)"), g3 = watch("A30F", "02:11", 402, 3, "Dec 24:  G3 (Strong)   Dec 25:  G2 (Moderate)   Dec 26:  None (Below G1)");
  { const a = read(k5, k5was).inEffect[0]; ok(a.kind === "warning" && a.k === 5 && !a.kMore && a.until === at("2026-12-24T23:59:00Z"), "an extended warning holds until its new end"); }
  ok(read(k5, k5was).inEffect.length === 1, "what it extends does not stand beside it");
  ok(said(read(cancel, k5, k5was)) === "", `a canceled extension leaves nothing, not even the warning it extended: ${said(read(cancel, k5, k5was))}`);
  { const a = read(g1, g3).inEffect; ok(a.length === 1 && a[0].days === "G1 on 25 Dec" && a[0].gDays.length === 3, `the newest watch replaces a stronger one before it: ${a.map(q => q.days)}`); }
  { const old = N.messages([g1], at("2026-12-25T23:59:00Z")).inEffect, past = N.messages([g1], at("2026-12-26T00:14:00Z")).inEffect; ok(old.length === 1 && old[0].days === "G1 on 25 Dec" && past.length === 0, `a watch ends with its last storm day, though it lists quiet days after it: ${past.map(q => q.text)}`); }
  ok(said(read(msg("A20F", "18:00", "Serial Number: 1148\r\n\r\nCANCEL WATCH: Geomagnetic Storm Category G1 Predicted \nCancel Serial Number: 1147"), g1, g3)) === "", "a canceled watch does not bring back the one before");
  { const a = read(msg("P11W", "18:00", "Serial Number: 12\r\n\r\nWARNING: Proton 10MeV Integral Flux above 10pfu expected\nValid From: 2026 Dec 24 1800 UTC\nValid To: 2026 Dec 25 0600 UTC")).inEffect[0]; ok(a && a.s === 1 && a.k === 0 && a.until === at("2026-12-25T06:00:00Z"), "a warning of protons above 10 pfu is one of S1"); }
  { const r = read(msg("K05A", "18:41", "Serial Number: 2070\r\n\r\nALERT: Geomagnetic K-index of 5 \nThreshold Reached: 2026 Dec 24 1833 UTC\nSynoptic Period: 1800-2100"), msg("K06A", "06:01", "Serial Number: 730\r\n\r\nALERT: Geomagnetic K-index of 6 \nThreshold Reached: 2026 Dec 24 0600 UTC\nSynoptic Period: 0600-0900"));
    ok(r.reached.map(q => `${q.k} ${new Date(q.t).toISOString().slice(11, 16)}`).join() === "5 18:33,6 06:00", "the minute a K alert was reached"); }
  ok(N.messages("a page of words", now).inEffect.length === 0 && N.messages([null, {}, { message: 3 }], now).inEffect.length === 0, "an answer of another shape is no message"); }

// ── a flare that NOAA's list of the week does not have yet ──
{ const now = at("2026-12-24T12:00Z"), week = [{ max: "C4.0", maxT: at("2026-12-24T03:00Z"), sat: 18 }], live = { max: "X2.3", maxT: now - 4 * MIN, endT: NaN };
  ok(N.flaresOf(week, live, now).map(f => `${f.max}${f.on ? " on" : ""}`).join() === "C4.0,X2.3 on", "it is in the day's list, and still on");
  ok(N.flaresOf(week, { ...live, endT: now - MIN }, now)[1].on === false, "one that has ended is not");
  ok(N.flaresOf([{ max: "X2.3", maxT: live.maxT + MIN }], live, now).length === 1, "one that both have is one");
  ok(N.happened({ now, flares: N.flaresOf([], live, now) }).past.map(e => e.text).join() === "X2.3 flare so far, strong radio blackout (R3)", "and the list says so far"); }

// ── what the page hands to itself when it opens afresh ──
{ const t = at("2026-12-24T12:00Z"), full = { t: t - 4e3, rung: "mars", opened: "aurora", hemi: "south", held: false, place: { name: "Yellowknife", lat: 62.45, lon: -114.4 } }, h = (o, when = t) => JSON.stringify(N.handed(typeof o === "string" ? o : JSON.stringify(o), when));
  ok(h(full) === JSON.stringify({ rung: "mars", opened: "aurora", hemi: "south", held: false, place: full.place }), "the view, the open line, the side and the place come over");
  { const c = (card) => N.handed(JSON.stringify({ ...full, card }), t).card; ok(JSON.stringify(c([120, 80])) === "[120,80]" && [null, [1], [1, "a"], [1, 1e9], { 0: 1 }].every(v => c(v) === undefined), "and where the reader put its card, if that is a place in a window"); }
  ok(h(full, t + 60e3) === "null" && h(full, t - 10e3) === "null" && h("{") === "null" && N.handed(null, t) === null, "nothing after a minute, and nothing from what is no such text");
  ok(h({ t, rung: "<b>", opened: "constructor", hemi: 3, place: { lat: 200, lon: 0 } }) === JSON.stringify({ rung: "leo", opened: null, hemi: "north", held: true, place: null }), "only values this page knows"); }

// ── when a storm level was reached ──
// a past moment's Kp: the archives', NOAA's list for the last days, else an assumed 2 that is called so
{ const rows = N.kpRows([{ time_tag: "2026-12-24T06:00:00", Kp: 4.67 }, { time_tag: "2026-12-24T03:00:00", Kp: 5.67 }, { time_tag: "2026-12-24T09:00:00", Kp: null }, { time_tag: "bad", Kp: 3 }, { time_tag: "2026-12-24T12:00:00", Kp: 99 }]), kp = (t, a, b, r = rows) => { const x = N.kpPast(at(t), a, b, r); return `${x.kp} ${x.from}`; };
  ok(rows.length === 2 && rows[0].k === 5.67, "NOAA's list: the rows that hold a Kp, in the order of time");
  ok(kp("2026-12-24T05:00Z", null, null) === "5.67 NOAA" && kp("2026-12-24T06:00Z", null, null) === "4.67 NOAA", "the storm of the evening before has its own Kp");
  ok(kp("2026-12-24T05:00Z", 5.33, 6) === "5.33 OMNI2" && kp("2026-12-24T05:00Z", null, 0) === "0 MEC", "the archives' Kp comes first, and 0 is a value");
  ok(kp("2026-12-24T10:00Z", null, null) === "2 assumed" && kp("2024-05-11T06:00Z", null, null, null) === "2 assumed", "no index: 2, and called assumed"); }
{ const now = at("2026-12-24T19:10Z"), kp = [["00:00", 4.33], ["03:00", 5.67], ["06:00", 4.67]].map(([t, k]) => ({ t: at(`2026-12-24T${t}Z`), k })), first = (reached) => N.happened({ now, kp, reached }).past.filter(e => e.kind === "storm")[0];
  { const e = first([]); ok(e.time === "03 to 06\u00a0UTC" && !/[0-9]:/.test(e.time), `without NOAA's alert the three hours stand: ${e.time}`); }
  { const e = first([{ k: 6, t: at("2026-12-24T05:12Z") }]); ok(e.t === at("2026-12-24T05:12Z") && e.time === "05:12" && !e.utc, "with it, its minute"); }
  ok(first([{ k: 6, t: at("2026-12-23T05:12Z") }]).utc, "the alert of another day is not this one's"); }

// ── what counts: an estimate at most 15 minutes old and at most 5 ahead, a block that has begun until 4 hours after its end ──
const D = (hm) => at(`2026-12-24T${hm}:00Z`);
{ const est = (k, hm) => [{ t: D(hm), k }], list = (k, hm) => [{ t: D(hm), k }], at = (hm, s, q) => N.kpNow({ blocks: [], minutes: [], ...q, now: D(hm) + s * 1000 }), kp = (...a) => { const v = at(...a); return v && v.kp; };
  ok(kp("13:30", 0, { minutes: est(7, "13:15") }) === 7 && kp("13:30", 1, { minutes: est(7, "13:15") }) === null, "an estimate counts for 15 minutes, and not a second more");
  ok(kp("13:30", 0, { minutes: est(7, "13:35") }) === 7 && kp("13:30", 0, { minutes: est(7, "13:36") }) === null, "and at most 5 minutes ahead of the clock");
  { const two = [...est(4, "13:29"), ...est(7, "13:40")]; ok(kp("13:30", 0, { minutes: two }) === 4, `a minute further ahead does not hide the one before it: ${kp("13:30", 0, { minutes: two })}`); }
  { const over = [...est(5, "14:57"), ...est(0, "15:01")]; ok(kp("14:58", 0, { minutes: over }) === 5, `nor does one of the next three hours stand for these: ${kp("14:58", 0, { minutes: over })}`); }
  ok(kp("16:00", 0, { blocks: list(4, "09:00") }) === 4 && kp("16:00", 1, { blocks: list(4, "09:00") }) === null, "a block counts until 4 hours after its end");
  { const k = at("13:30", 0, { blocks: list(3, "12:00") }); ok(k && k.kp === 3 && k.so && k.by === "list" && k.from === D("12:00"), "a listed block that has begun stands for the running hours where there is no estimate"); }
  ok(kp("13:30", 0, { blocks: list(3, "12:00"), minutes: est(5, "13:29") }) === 5, "and its estimate, a minute old, goes before it");
  ok(kp("13:30", 0, { blocks: list(3, "15:00") }) === null, "one that has not begun does not count");
  // a hole in the estimate: a file goes on after minutes that it lacks
  { const hole = (a, b, t) => { const k = at(t, 0, { minutes: [...est(a[1], a[0]), ...est(b[1], b[0])] }); return k && `${k.kp} ${k.so}`; };
    ok(hole(["13:20", 7], ["15:01", 0.33], "14:58") === null, "a minute of the next three hours does not make an old one of these new");
    ok(hole(["13:10", 7], ["15:03", 1], "15:04") === "1 true", "nor one long before the end of the last three hours");
    ok(hole(["14:50", 7], ["15:03", 1], "15:04") === "7 false", "ten minutes before their end it counts"); }
  ok(at("13:30", 0, {}) === null, "no Kp without NOAA's"); }
// ── Kp 0 is a value ──
{ const D0 = { now: D("13:30") }; ok(N.kpNow({ ...D0, minutes: [{ t: D("13:29"), k: 0 }] }).kp === 0 && N.kpNow({ ...D0, blocks: [{ t: D("09:00"), k: 0 }] }).kp === 0, "Kp 0 is a value");
  const k = N.kpNow({ ...D0, blocks: [{ t: D("09:00"), k: 5 }], minutes: [{ t: D("13:29"), k: 0 }] }); ok(k.kp === 5 && !k.so, "and 0 so far does not end a storm"); }

// ── how long a server that refuses wants to be left alone (helios-website issue 36) ──
{ const t = at("2026-12-31T00:20:00Z"), wait = (retry, date) => N.retryAfter({ get: (k) => ({ "retry-after": retry, date })[k.toLowerCase()] ?? null }, t) / 1000, date = (ms) => new Date(ms).toUTCString();
  for (const [retry, by, s, what] of [["120", null, 120, "seconds"], [" 7200 ", null, 7200, "seconds with a space"], ["0", null, 0, "none"], [date(t + 9e5), null, 900, "a date"], [date(t + 9e6), date(t + 81e5), 900, "a date, by the server's own clock"], ["Thu Dec 31 00:35:00 2026", null, 900, "a date without a zone: UTC"],
    ["Thursday, 31-Dec-26 00:35:00 GMT", null, 900, "a date in the oldest form"], [date(t - 9e5), null, 0, "a date that is past"], [null, null, 0, "a header that is hidden"], ["soon", null, 0, "a word"], ["", null, 0, "nothing"], ["-5", null, 0, "less than nothing"], ["1.5", null, 0, "a broken number"], ["2027", null, 2027, "digits are seconds, never a year"],
    ["99999999999", null, 21600, "centuries: six hours"], [date(t + 9e11), null, 21600, "a date decades away: six hours"], [date(t + 9e5), "yesterday", 900, "a clock of the server's that cannot be read"]]) ok(wait(retry, by) === s, `Retry-After, ${what}: ${wait(retry, by)} s, not ${s}`);
  ok(N.retryAfter(undefined, t) === 0 && N.retryAfter(null, t) === 0, "an answer without headers"); ok(N.HELD_MOST < 2 ** 31, "what is believed fits into a timer");
  ok(N.restLeft(t + 5, t) === 5 && N.restLeft(t, t) === 0 && N.restLeft(t - 5, t) === 0 && N.restLeft(0, t) === 0 && N.restLeft(t + N.HELD_MOST, t) === N.HELD_MOST && N.restLeft(t + N.HELD_MOST + 1, t) === 0, "what is left of a rest; none where the clock was set back"); }

console.log(`${passes} checks passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

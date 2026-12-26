#!/usr/bin/env node
/* The rule for the present's Kp (js/now-rules.js): which of NOAA's values the page goes by, and what is too old or too early
 * to count. No requests. Run: node tools/now_rules_check.js
 */
"use strict";
const R = require("path").join(__dirname, "../js/now-rules.js"), N = require(R);
let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const MIN = 60e3, H = 3600e3, B = 3 * H, D = (hm) => Date.parse(`2026-12-24T${hm}:00Z`);
const third = (k) => { const r = Math.round(k * 3) / 3, n = Math.round(r), d = Math.round((r - n) * 3); return `${n}${d > 0 ? "+" : d < 0 ? "−" : ""}`; };
const hh = (t) => String(new Date(t).getUTCHours()).padStart(2, "0"), storm = (k) => k >= 4.66;

// ── NOAA's own values of 2026-12-24, when the newest estimate alone would have called a G1 storm over at 15:00 and at 18:00 UTC ──
{ const blocks = [["00:00", 4.33], ["03:00", 5.67], ["06:00", 4.67], ["09:00", 4], ["12:00", 4.67], ["15:00", 5.33]].map(([t, k]) => ({ t: D(t), k }));
  const steps = [["13:49", 4.33], ["14:49", 4.67], ["15:00", 0], ["15:02", 0.33], ["15:03", 1], ["15:04", 1.33], ["15:06", 2], ["15:08", 2.33], ["15:12", 2.67], ["15:14", 3], ["15:38", 3.33], ["16:19", 3.67], ["17:00", 4], ["17:10", 4.33], ["17:20", 4.67], ["17:23", 5], ["17:31", 5.33],
    ["18:00", 0], ["18:02", 0.33], ["18:03", 1], ["18:04", 1.33], ["18:07", 2.67], ["18:11", 3], ["18:20", 3.33], ["18:23", 4], ["18:28", 4.33], ["18:31", 4.67], ["18:33", 5], ["18:58", 5.33], ["18:59", 5.67], ["19:00", 5.33], ["19:01", 5]].map(([t, k]) => ({ t: D(t), k }));
  const minutes = []; for (let t = D("13:49"); t <= D("19:01"); t += MIN) minutes.push({ t, k: steps.filter(s => s.t <= t).pop().k });
  const listed = (now) => blocks.filter(b => b.t + B + 11 * MIN <= now);   // (NOAA lists a block some ten minutes after its end)
  const say = (hm, stops = null) => { const now = D(hm), k = N.kpNow({ blocks: listed(now), minutes: minutes.filter(q => q.t < now && !(stops && q.t > D(stops))), now }); return k ? `${third(k.kp)} ${hh(k.from)} to ${hh(k.from + B)}${k.so ? " so far" : ""}` : "none"; };
  const day = ["14:55", "15:04", "15:15", "17:20", "17:25", "17:40", "18:01", "18:04", "18:30", "18:40", "19:02"].map(t => `${t} ${say(t)}`).join("; ");
  ok(day === "14:55 5− 12 to 15 so far; 15:04 5− 12 to 15; 15:15 5− 12 to 15; 17:20 5− 12 to 15; 17:25 5 15 to 18 so far; 17:40 5+ 15 to 18 so far; 18:01 5+ 15 to 18; 18:04 5+ 15 to 18; 18:30 5+ 15 to 18; 18:40 5+ 15 to 18; 19:02 5+ 15 to 18", `the day's Kp holds over 15:00 and 18:00 UTC: ${day}`);
  ok(minutes.every((q, i) => q.t < D("14:49") || storm(N.kpNow({ blocks: listed(q.t), minutes: minutes.slice(0, i + 1), now: q.t + 30e3 }).kp)), "from 14:49 on the storm is never called over");
  ok(say("18:58") === "5+ 15 to 18" && say("18:59") === "5+ 18 to 21 so far" && say("19:00") === "6− 18 to 21 so far", `the running block counts while it is as high (18:59 ${say("18:59")}, 19:00 ${say("19:00")})`);
  ok(say("17:50", "17:30") === "5− 12 to 15", `an estimate that stopped twenty minutes ago says nothing of now: ${say("17:50", "17:30")}`);
  const kp = (n, hm) => N.kpNow({ blocks: blocks.slice(0, n), minutes: minutes.filter(q => q.t < D(hm)), now: D(hm) });
  ok(kp(5, "18:06").by === "estimate" && !kp(5, "18:06").so && kp(6, "18:30").by === "list" && kp(5, "17:40").by === "estimate", "ended hours that NOAA has not listed yet are its estimate, listed ones are not");
  const L = N.kpBlocks({ blocks: blocks.slice(0, 5), minutes: minutes.filter(q => q.t < D("18:06")), now: D("18:06") });
  ok(L.length === 7 && L[5].k === 5.33 && L[5].by === "estimate" && !L[5].running && L[6].running && L[6].k === 1.33, "the block that has just ended stands by its last estimate until NOAA lists it"); }

// ── what counts: an estimate at most 15 minutes old and at most 5 ahead, a block that has begun until 4 hours after its end ──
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

console.log(`${passes} checks passed, ${fails} failed`);
process.exitCode = fails ? 1 : 0;

#!/usr/bin/env node
/* Checks js/zoomthrough.js, the rules for zooming through to the next view of the HSO screen: which view follows which, what one
 * flick of a trackpad may and may not do at the end of a view's range (synthetic scrolls with coasting, joined by the frames of a busy
 * page, and scrolls as WebKit handed them over), and the camera's way from one view to the next. No page and no network.
 * node tools/zoom_check.js */
"use strict";
const Z = require("../js/zoomthrough.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log("FAIL", what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const near = (a, b, tol, what) => ok(Math.abs(a - b) <= tol, `${what}: ${a}, expected ${b} ± ${tol}`);
const DEG = Math.PI / 180, PX = 0.002;                      // ln of zoom per px of scrolling (hsoview.js)

// ── the ladder ──
{
  const way = ["leo"]; while (Z.OUT[way.at(-1)]) way.push(Z.OUT[way.at(-1)]);
  eq(way, ["leo", "mag", "moon", "l1", "sun", "interstellar"], "outward from LEO");
  for (const k of ["mercury", "mars", "jupiter"]) eq(Z.OUT[k], "sun", `${k} leads out to the Sun view`);
  eq(Z.hint(-1, "mag"), "Keep zooming out for the Magnetosphere view", "the line at LEO's end");
  eq(Z.hint(1, "jupiter"), "Keep zooming in for the Jupiter view", "the line over Jupiter");
}

// ── zooming in where nothing is, and back to a body whose view was just left ──
{
  near(Z.deepest(1, 200, 400, 4, 60), 4, 1e-9, "an empty place 200 px from the nearest thing: as far as any place goes");
  near(Z.deepest(1, 20, 400, 4, 60), 20, 1e-9, "20 px from it: until it is at the figure's edge"); near(Z.deepest(5, 100, 400, 4, 60), 20, 1e-9, "the same once zoomed to 5×, where it is 100 px away");
  near(Z.deepest(1, 2, 400, 4, 60), 60, 1e-9, "on it: the view's whole range"); near(Z.deepest(1, 200, 400, 4, 3), 3, 1e-9, "never past the view's range"); near(Z.deepest(1, Infinity, 400, 4, 60), 4, 1e-9, "nothing on the figure at all"); ok(["mag", "moon", "l1", "sun"].every(k => Z.BARE[k] >= 2), "each of these views can be zoomed twice in anywhere");
  ok(Z.stays({ x: 865, y: 450 }, 870, 455) && !Z.stays({ x: 865, y: 450 }, 900, 450) && !Z.stays(null, 0, 0) && Z.stays({ x: 100, y: 100 }, 160, 140, true), "the pointer still where the view was left, or moved on; two fingers may wander further");
}

/** Plays a scroll into a gate over one view whose range ends `room` further on (ln), another view beyond. Returns what happened. */
function play(steps, { room, kind = "wheel", next = "sun", glideMs = 800, after = Infinity, gate = Z.gate() }) {
  const r = { changes: 0, used: 0, afterUse: 0, hints: 0, push: 0, at: [] };
  let busyTill = -1;
  for (const [t, ln, k = kind] of steps) {
    const busy = t < busyTill, q = gate.step({ t, ln, room: busy ? 0 : r.changes ? after : room, next: r.changes && after === Infinity ? null : next, kind: k, busy });
    if (r.changes) { r.afterUse += Math.abs(q.use); if (after !== Infinity) after -= Math.abs(q.use); } else { r.used += Math.abs(q.use); room -= Math.abs(q.use); }
    if (q.hint) r.hints++;
    r.push = q.push;
    if (q.go) { r.changes++; r.at.push(t); busyTill = t + glideMs; if (after !== Infinity) after = arguments[1].after; }
  }
  return r;
}
/** A trackpad flick: `n` steps of the fingers up to `peak` px, then coasting that falls by `keep` a step to under a pixel (macOS: about 0.95 at 60 Hz). */
function flick(t0, peak, { n = 6, keep = 0.95, jitter = 0 } = {}) {
  const out = []; let t = t0, v = 0, i = 0;
  for (; i < n; i++, t += 16.7) { v = peak * Math.min(1, (i + 1) / 4); out.push([t, -v * PX]); }
  for (v = peak; v > 1; v *= keep, t += 16.7) out.push([t, -Math.max(1, Math.round(v + jitter * Math.sin(7 * i++))) * PX]);
  return out;
}

// ── one flick never goes through the end of the view it started in ──
for (const peak of [20, 60, 120, 250, 500]) for (const room of [0.05, 0.3, 0.7, 1.5, 4]) for (const jitter of [0, 1]) {
  const s = flick(0, peak, { jitter }), total = s.reduce((a, [, ln]) => a + Math.abs(ln), 0), r = play(s, { room });
  ok(r.changes === 0, `a flick of ${peak} px that starts ${room} short of the end stays in its view (jitter ${jitter}; ${total.toFixed(1)} in all)`);
  near(r.used, Math.min(room, total), 1e-6, `and zooms to the end (${peak}, ${room})`);
}
// ── the same from the end itself: a firm flick goes through once, a light touch does not ──
for (const peak of [120, 250, 500]) { const r = play(flick(0, peak), { room: 0 }); eq(r.changes, 1, `a flick of ${peak} px at the end goes through, once`); near(r.afterUse, 0, 1e-9, `and what is left of it does not zoom the next view (${peak})`); }
for (const peak of [5, 12]) eq(play(flick(0, peak), { room: 0 }).changes, 0, `a brush of ${peak} px at the end does not`);
// ── three flicks on end: one change each at most, and the coasting of one does not hide the next ──
{
  const s = [...flick(0, 200).filter(([t]) => t < 900), ...flick(900, 200).filter(([t]) => t < 2100), ...flick(2100, 200)];
  const r = play(s, { room: 0, after: 0.4 });
  ok(r.changes <= 3 && r.changes >= 2, `three flicks: ${r.changes} changes`);
  const one = play(flick(0, 500, { keep: 0.98 }), { room: 0, after: 0.1 });
  eq(one.changes, 1, "a long hard flick through a short view: one change");
}
// ── slow scrolling: past the end after 0.6 s and 220 px ──
{
  const steps = Array.from({ length: 200 }, (_, i) => [i * 16.7, -(8 + (i % 3)) * PX]), r = play(steps, { room: 0.2 });
  eq(r.changes, 1, "a steady scroll goes through once, however long it lasts");
  const arrive = steps.findIndex((_, i) => steps.slice(0, i + 1).reduce((a, [, l]) => a - l, 0) >= 0.2), t = r.at[0] - steps[arrive][0];
  ok(t > Z.PAUSE + 300 && t < Z.PAUSE + 550, `${Math.round(t)} ms past the end at 9 px a step`);
  ok(r.hints > 20, "the line is up while it is pushed");
}
// ── what a browser makes of a scroll: while the page draws, or stands still, events wait, and then come at once, the first of them alone and the others
// joined (WebKit) or all as one (Chrome), with the time of their last part ──
let seed = 7; const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
/** The same scroll as a page gets it whose frames take work() ms: [the event's time, ln]. */
function joined(steps, work, chrome) {
  const out = []; let t = steps[0][0] + rnd(-16, 0), i = 0;
  while (i < steps.length) {
    const end = t + Math.max(16.7, work()), got = [];
    while (i < steps.length && steps[i][0] <= end) got.push(steps[i++]);
    if (!chrome && got.length) out.push(got.shift());
    if (got.length) out.push([got.at(-1)[0], got.reduce((a, [, l]) => a + l, 0)]);
    t = end;
  }
  return out;
}
const once = (len) => { let at = rnd(0, 1300), t = 0; return () => { t += 16; if (at !== null && t > at) { at = null; return len; } return 8; }; };   // one stall in the middle of it
for (const chrome of [false, true]) for (const [name, work, most] of [["frames of 8 ms", () => () => 8, 0], ["of 16 ms", () => () => rnd(10, 24), 0], ["of 60 ms", () => () => rnd(40, 80), 0], ["with one of 0.3 s", () => once(300), 0.01], ["with one of 0.7 s", () => once(700), 0.02]]) {
  let through = 0, not = 0, twice = 0, on = 0, never = 0, more = 0; const n = 300, late = [], who = `${chrome ? "Chrome" : "WebKit"}, ${name}`;
  for (let k = 0; k < n; k++) {
    const peak = rnd(20, 180), s = joined(flick(0, peak, { n: Math.round(rnd(4, 13)), keep: Math.exp(-16.7 / rnd(280, 520)) }), work(), chrome), f = joined(flick(0, rnd(40, 180)), work(), chrome);
    const e = joined(Array.from({ length: 300 }, (_, i) => [i * 16.7, -(peak / 4) * rnd(0.85, 1.15) * PX]), work(), chrome);
    if (play(s, { room: rnd(0.1, 1) }).changes) through++;
    const r = play(f, { room: 0, after: 1 }); if (!r.changes) not++; if (r.changes > 1) twice++; if (r.afterUse > 0.02) on++;
    const q = play(e, { room: 0.3, after: 1.05 }); if (!q.changes) never++; else { let sum = 0; late.push(q.at[0] - e.find(([, l]) => (sum -= l) >= 0.3)[0]); } if (q.changes > 1) more++;
  }
  late.sort((a, b) => a - b); const p95 = late[Math.floor(0.95 * late.length)];
  ok(through <= most * n, `${who}: ${through} of ${n} flicks that began inside a view went through its end`);
  ok(not <= 0.04 * n && twice === 0 && on <= 0.06 * n, `${who}: of ${n} flicks from the end, ${not} made no change, ${twice} more than one, and after ${on} the next view zoomed on`);
  ok(never === 0 && more === 0 && p95 < 1500, `${who}: an even scroll goes through once: ${never} not at all, ${more} more than once, 95 in 100 within ${Math.round(p95)} ms`);
}
// ── the time of an event, and what a wheel event asks for ──
eq([Z.eventTime({ timeStamp: 900 }, 1000), Z.eventTime({ timeStamp: 0 }, 1000), Z.eventTime({}, 1000), Z.eventTime({ timeStamp: 1.7e12 }, 1000), Z.eventTime({ timeStamp: 1000.4 }, 1000)], [900, 1000, 1000, 1000, 1000.4], "an event's own time, or the page's where the event has none (or another clock's)");
for (const [what, e, kind, ln] of [
  ["a trackpad's scroll in Safari and Chrome", { deltaY: 12, deltaMode: 0, wheelDeltaY: -36 }, "wheel", -0.024], ["a hard one", { deltaY: 40, deltaMode: 0, wheelDeltaY: -120 }, "wheel", -0.08], ["Firefox's trackpad", { deltaY: 9, deltaMode: 0, wheelDeltaY: -27 }, "wheel", -0.018],
  ["a notch in Chrome on Windows", { deltaY: 100, deltaMode: 0, wheelDeltaY: -120 }, "notch", -0.2], ["two at once", { deltaY: 200, deltaMode: 0, wheelDeltaY: -240 }, "notch", -0.4], ["in Chrome on Linux", { deltaY: -53, deltaMode: 0, wheelDeltaY: 120 }, "notch", 0.106], ["in Safari", { deltaY: 120, deltaMode: 0, wheelDeltaY: -360 }, "wheel", -0.24], ["in Firefox, three lines", { deltaY: 3, deltaMode: 1, wheelDeltaY: -144 }, "notch", -0.198],
  ["a pinch in Chrome and Firefox", { deltaY: -4, deltaMode: 0, wheelDeltaY: 12, ctrlKey: true }, "pinch", 0.04], ["a notch with Ctrl held down", { deltaY: 100, deltaMode: 0, wheelDeltaY: -120, ctrlKey: true }, "notch", -0.2], ["a scroll with ⌘", { deltaY: 10, deltaMode: 0, wheelDeltaY: -30, metaKey: true }, "wheel", -0.1]]) {
  const r = Z.reading(e); ok(r.kind === kind && Math.abs(r.ln - ln) < 1e-9, `${what}: ${JSON.stringify(r)}, expected ${kind} ${ln}`);
}
// ── real scrolls, as an off-screen WebKit page got them on 2026-12-22 with the page's thread held up on purpose: for every event the ms since the one before (its own
// time), the ms until the page had it, and px ──
const RECORDED = [
  ["a flick of 50 px a frame", [0, 0, 10, 18, 1, 21, 18, 1, 31, 16, 1, 38, 18, 0, 45, 19, 0, 48, 14, 0, 50, 17, 0, 50, 33, 1, 50, 20, 1, 48, 14, 1, 45, 21, 0, 44, 18, 0, 42, 17, 1, 40, 16, 0, 39, 17, 0, 37, 16, 3, 35, 19, 1, 34, 17, 1, 32, 21, 1, 31, 12, 1, 29, 17, 0, 28, 24, 0, 27, 0, 1, 26, 33, 1, 25, 0, 1, 24, 33, 0, 23, 0, 1, 21, 34, 1, 21, 0, 1, 20, 34, 0, 19, 0, 1, 18, 40, 0, 18, 0, 1, 16, 33, 0, 16, 0, 0, 16, 34, 1, 14, 1, 0, 14, 32, 1, 14, 0, 1, 13, 34, 9, 12, 2, 26, 12, 40, 0, 11, 0, 1, 21, 50, 0, 10, 0, 0, 18, 50, 0, 9, 0, 1, 16, 56, 0, 8, 0, 1, 14, 52, 0, 7, 0, 1, 12, 51, 1, 6, 0, 1, 11, 50, 1, 5, 1, 1, 10, 53, 0, 4, 0, 0, 8, 53, 0, 4, 0, 1, 11, 68, 0, 3, 0, 0, 10, 77, 1, 2, 0, 1, 8, 65, 0, 2, 0, 1, 7, 73, 0, 2, 0, 1, 7, 84, 0, 1, 0, 1, 6, 90, 0, 1, 0, 1, 4, 85, 0, 1, 0, 0, 4, 92, 0, 1, 0, 0, 3, 99, 1, 1, 0, 1, 3, 127, 0, 1, 0, 1, 2]],
  ["the same, and the page stands still for 0.35 s", [0, 1, 10, 25, 0, 21, 10, 1, 31, 22, 0, 38, 12, 0, 45, 19, 1, 48, 14, 0, 50, 15, 1, 50, 36, 0, 50, 22, 0, 48, 16, 1, 45, 18, 0, 44, 18, 0, 42, 12, 0, 40, 19, 345, 39, 162, 183, 304, 156, 27, 180, 32, 0, 16, 0, 1, 16, 42, 1, 14, 0, 2, 14, 19, 2, 14, 1, 2, 13, 46, 0, 12, 0, 0, 12, 34, 0, 11, 0, 0, 11, 33, 0, 10, 0, 0, 10, 33, 1, 9, 0, 1, 9, 38, 0, 9, 0, 0, 16, 55, 1, 8, 0, 1, 14, 53, 0, 7, 0, 1, 12, 46, 0, 6, 0, 1, 11, 58, 1, 5, 0, 1, 10, 53, 0, 4, 0, 1, 12, 70, 0, 4, 0, 0, 10, 69, 1, 4, 0, 1, 8, 70, 1, 3, 0, 1, 7, 75, 7, 2, 0, 7, 8, 80, 0, 2, 0, 1, 5, 74, 0, 2, 0, 0, 5, 88, 1, 1, 1, 0, 4, 83, 1, 1, 0, 1, 4, 89, 1, 1, 0, 2, 3, 107, 0, 1, 0, 1, 2, 104, 1, 1, 0, 1, 2]],
  ["the same, and it stands still for 0.6 s", [0, 0, 10, 23, 1, 21, 12, 1, 31, 20, 0, 38, 15, 1, 45, 16, 1, 48, 15, 1, 50, 19, 0, 50, 34, 0, 50, 20, 0, 48, 17, 0, 45, 19, 0, 44, 16, 1, 42, 12, 0, 40, 17, 0, 39, 24, 0, 37, 15, 0, 35, 19, 0, 34, 15, 1, 32, 15, 0, 31, 17, 0, 29, 24, 0, 28, 0, 0, 27, 34, 582, 26, 175, 407, 205, 141, 266, 133, 201, 65, 85, 58, 7, 31, 40, 0, 5, 0, 1, 5, 50, 0, 5, 0, 1, 9, 53, 0, 4, 0, 1, 12, 65, 1, 4, 1, 0, 10, 71, 0, 3, 0, 1, 8, 68, 0, 2, 0, 0, 7, 72, 0, 3, 0, 0, 5, 72, 0, 2, 0, 0, 7, 89, 0, 1, 0, 1, 5, 86, 0, 1, 0, 0, 4, 88, 1, 1, 0, 1, 4, 105, 0, 1, 0, 0, 3, 107, 0, 1, 0, 1, 2, 100, 0, 1, 0, 0, 1]],
  ["a flick of 140 px a frame", [0, 8, 30, 23, 2, 59, 14, 0, 85, 18, 1, 107, 14, 0, 125, 20, 0, 135, 11, 1, 140, 22, 0, 140, 33, 1, 140, 17, 1, 134, 17, 0, 128, 21, 0, 123, 12, 1, 117, 12, 0, 113, 27, 0, 107, 16, 0, 103, 20, 0, 99, 17, 3, 94, 16, 1, 90, 17, 0, 87, 16, 0, 83, 15, 1, 79, 18, 0, 75, 17, 0, 73, 18, 1, 69, 21, 0, 67, 0, 0, 63, 37, 0, 61, 0, 1, 58, 24, 0, 56, 19, 1, 54, 27, 0, 51, 0, 0, 48, 34, 1, 47, 0, 1, 45, 35, 0, 43, 0, 0, 41, 35, 2, 39, 0, 4, 38, 34, 0, 36, 0, 1, 34, 35, 1, 33, 0, 1, 31, 31, 1, 31, 0, 2, 28, 40, 0, 28, 0, 1, 52, 52, 1, 24, 0, 1, 45, 50, 1, 22, 0, 1, 39, 54, 1, 19, 0, 1, 35, 53, 1, 16, 0, 2, 31, 49, 1, 14, 0, 1, 27, 56, 0, 12, 0, 0, 35, 72, 1, 10, 0, 1, 29, 67, 1, 9, 1, 0, 25, 65, 0, 7, 0, 1, 20, 75, 0, 7, 0, 0, 17, 69, 1, 5, 0, 1, 14, 73, 0, 5, 0, 1, 15, 85, 0, 4, 0, 0, 12, 89, 1, 3, 0, 1, 10, 86, 0, 3, 0, 1, 8, 90, 0, 2, 0, 0, 8, 103, 0, 1, 0, 0, 6, 105, 0, 1, 0, 1, 5, 102, 0, 1, 0, 0, 3, 106, 1, 1, 0, 1, 3, 124, 1, 1, 1, 0, 2]],
  ["the same, and the page stands still for 0.35 s", [0, 0, 30, 22, 0, 59, 15, 1, 85, 17, 1, 107, 16, 1, 125, 18, 4, 135, 16, 1, 140, 16, 0, 140, 36, 8, 140, 14, 3, 134, 22, 1, 128, 15, 2, 123, 17, 1, 117, 17, 1, 113, 23, 340, 107, 159, 181, 852, 175, 6, 550, 24, 2, 43, 0, 9, 41, 48, 7, 39, 1, 11, 74, 34, 1, 34, 0, 1, 33, 52, 0, 31, 0, 9, 59, 39, 1, 28, 0, 1, 26, 41, 0, 26, 0, 1, 47, 53, 1, 22, 1, 0, 42, 46, 3, 19, 0, 3, 37, 55, 1, 17, 0, 1, 32, 45, 0, 15, 0, 1, 28, 62, 0, 13, 0, 0, 24, 43, 1, 12, 1, 0, 21, 53, 1, 11, 1, 0, 18, 60, 22, 9, 1, 28, 25, 59, 0, 7, 0, 0, 20, 22, 0, 7, 77, 1, 5, 0, 2, 17, 62, 0, 5, 0, 1, 14, 58, 1, 4, 1, 0, 11, 81, 0, 4, 0, 1, 12, 83, 1, 3, 1, 0, 10, 96, 0, 3, 0, 0, 8, 88, 0, 2, 0, 1, 8, 101, 2, 1, 0, 4, 6, 111, 0, 1, 0, 1, 5, 101, 2, 1, 0, 9, 3, 98, 0, 1, 0, 1, 3, 127, 3, 1, 0, 9, 2]],
  ["the same, and it stands still for 0.6 s", [0, 1, 30, 19, 0, 59, 20, 1, 85, 15, 1, 107, 19, 1, 125, 14, 1, 135, 18, 0, 140, 15, 0, 140, 35, 0, 140, 20, 0, 134, 10, 0, 128, 23, 1, 123, 16, 2, 117, 19, 0, 113, 18, 0, 107, 14, 0, 103, 24, 0, 99, 16, 0, 94, 13, 0, 90, 20, 1, 87, 5, 0, 83, 23, 0, 79, 24, 600, 75, 175, 425, 600, 167, 258, 387, 142, 116, 250, 113, 5, 105, 48, 2, 15, 0, 5, 28, 56, 1, 13, 1, 0, 36, 52, 1, 11, 0, 2, 21, 61, 1, 9, 0, 1, 18, 60, 0, 9, 0, 1, 23, 62, 1, 7, 0, 1, 20, 57, 0, 5, 0, 1, 12, 66, 1, 5, 0, 1, 14, 74, 0, 5, 0, 1, 15, 79, 1, 4, 0, 1, 9, 82, 0, 3, 0, 1, 11, 89, 0, 2, 0, 0, 11, 71, 1, 2, 0, 1, 5, 79, 0, 1, 0, 1, 6, 109, 1, 1, 0, 2, 5, 91, 0, 1, 0, 1, 4, 121, 1, 1, 0, 1, 4, 138, 1, 1, 1, 1, 2, 101, 2, 1]],
  ["fingers going on evenly, 12 px a frame for 4 s", [0, 0, 12, 22, 0, 12, 17, 1, 12, 17, 1, 12, 16, 0, 12, 17, 0, 12, 16, 1, 12, 12, 0, 12, 22, 0, 12, 16, 1, 12, 17, 1, 12, 17, 0, 12, 18, 0, 12, 10, 1, 12, 22, 0, 12, 23, 1, 12, 18, 0, 12, 13, 1, 12, 19, 0, 12, 18, 0, 12, 16, 3, 12, 17, 1, 12, 15, 3, 12, 18, 1, 12, 22, 0, 12, 0, 1, 12, 26, 1, 12, 19, 0, 12, 21, 1, 12, 0, 2, 12, 32, 1, 12, 20, 1, 12, 0, 1, 12, 27, 0, 12, 21, 0, 12, 0, 1, 12, 37, 1, 12, 0, 2, 12, 40, 1, 12, 1, 0, 12, 35, 0, 12, 0, 1, 12, 28, 0, 12, 0, 1, 12, 33, 0, 12, 0, 1, 12, 24, 1, 12, 37, 0, 12, 0, 0, 24, 19, 0, 12, 47, 1, 12, 1, 0, 24, 52, 0, 12, 0, 1, 24, 39, 1, 12, 0, 1, 12, 41, 0, 12, 0, 1, 24, 62, 0, 12, 0, 0, 24, 44, 1, 12, 0, 1, 24, 52, 1, 12, 0, 1, 24, 62, 0, 12, 0, 1, 36, 67, 0, 12, 0, 1, 36, 75, 0, 12, 0, 0, 36, 66, 1, 12, 0, 1, 36, 76, 0, 12, 0, 1, 48, 85, 1, 12, 1, 0, 48, 85, 0, 12, 0, 1, 48, 84, 0, 12, 0, 1, 48, 91, 1, 12, 1, 0, 60, 95, 0, 12, 0, 0, 48, 100, 0, 12, 0, 0, 60, 95, 1, 12, 0, 1, 60, 102, 1, 12, 0, 1, 60, 118, 2, 12, 0, 6, 72, 119, 0, 12, 0, 1, 72, 99, 0, 12, 0, 0, 60, 100, 0, 12, 0, 0, 60, 127, 1, 12, 0, 1, 84, 141, 1, 12, 1, 0, 84, 110, 0, 12, 0, 0, 72, 151, 1, 12, 0, 1, 96, 167, 0, 12, 0, 0, 108, 164, 1, 12, 0, 1, 108, 178, 1, 12, 0, 1, 120, 198, 1, 12, 1, 0, 120, 0, 0, 12, 201, 1, 12, 0, 1, 36]],
  ["the same, and the page stands still for 0.3 s twice", [0, 0, 12, 20, 0, 12, 17, 0, 12, 19, 3, 12, 14, 0, 12, 17, 0, 12, 16, 1, 12, 17, 0, 12, 17, 0, 12, 18, 2, 12, 18, 0, 12, 17, 0, 12, 19, 0, 12, 12, 0, 12, 16, 0, 12, 23, 1, 12, 18, 0, 12, 16, 1, 12, 16, 1, 12, 17, 0, 12, 15, 3, 12, 14, 1, 12, 19, 0, 12, 22, 0, 12, 17, 1, 12, 23, 0, 12, 0, 1, 12, 28, 1, 12, 20, 0, 12, 0, 2, 12, 31, 1, 12, 1, 0, 12, 40, 1, 12, 0, 1, 12, 32, 0, 12, 0, 0, 12, 33, 1, 12, 0, 2, 12, 40, 0, 12, 0, 0, 12, 33, 0, 12, 0, 0, 12, 29, 0, 12, 0, 1, 12, 32, 1, 12, 0, 4, 12, 43, 299, 12, 139, 160, 120, 145, 15, 96, 52, 0, 12, 0, 0, 36, 42, 2, 12, 0, 3, 12, 63, 1, 12, 0, 1, 36, 56, 1, 12, 0, 2, 24, 64, 0, 12, 0, 1, 36, 73, 0, 12, 0, 1, 48, 87, 1, 12, 0, 1, 48, 56, 0, 12, 0, 1, 24, 81, 1, 12, 0, 2, 48, 88, 3, 12, 0, 5, 48, 90, 0, 12, 0, 0, 60, 102, 0, 12, 0, 0, 60, 106, 3, 12, 0, 5, 60, 97, 2, 12, 0, 5, 60, 116, 245, 12, 119, 126, 120, 121, 5, 120, 120, 0, 12, 0, 1, 72, 120, 0, 12, 0, 1, 84, 150, 0, 12, 0, 1, 96, 149, 1, 12, 0, 1, 96, 140, 1, 12, 0, 2, 84, 166, 1, 12, 0, 1, 108, 175, 1, 12, 0, 2, 108, 162, 1, 12, 1, 0, 108, 188, 0, 12, 0, 0, 120, 0, 0, 12, 207, 0, 12, 0, 3, 84]],
  ["six notches of a mouse wheel", [0, 1, 120, 139, 0, 120, 126, 1, 120, 141, 0, 120, 133, 0, 120, 141, 2, 120]]
];
for (const [name, d] of RECORDED) {
  const s = []; let t = 1000; for (let i = 0; i < d.length; i += 3) { t += d[i]; s.push([t, -d[i + 2] * PX]); }
  const total = -s.reduce((a, [, l]) => a + l, 0);
  if (/notch/.test(name)) {                                   // (in Safari a mouse wheel's look like any scroll, and it waits as long)
    const twice = [...s, ...s.map(([a, l]) => [a + s.at(-1)[0] - s[0][0] + 135, l])];
    eq([play(s.slice(0, 3), { room: 0.24 }).changes, play(twice, { room: 0.24, after: 2 }).changes], [0, 1], `${name}, the first inside the view: changes with three, and with twice as many`); continue;
  }
  if (/evenly/.test(name) || RECORDED.findIndex(r => r[0] === name) === 7) { for (const room of [0, 0.3, 0.7]) { const r = play(s, { room, after: 1.05 }); eq(r.changes, 1, `${name}, ${room} short of the end: changes`); near(r.afterUse, 0, 0.05, `${name}: the next view stays as it is`); } continue; }   // (24 px at most: the first event after a gap of 0.19 s)
  for (const room of [0.05, 0.3, 0.7, 1.5]) if (room < total - 0.1) eq(play(s, { room }).changes, 0, `${name}, ${room} short of the end: it stays`);
  const r = play(s, { room: 0, after: 2 }); eq(r.changes, 1, `${name}, from the end: changes`); near(r.afterUse, 0, 1e-9, `${name}: the rest of it leaves the next view alone`);
}
// ── and by the page's clock, for a browser that does not give an event's time ──
const REAL = [
  ["a flick on L1 at 1x, 60 a second", "L1", "inside", [0, 15, 20, 31, 14, 45, 20, 57, 18, 67, 12, 73, 23, 77, 14, 78, 33, 78, 17, 75, 19, 72, 14, 70, 13, 66, 25, 64, 11, 62, 26, 59, 15, 57, 15, 54, 21, 53, 4, 50, 41, 48, 3, 47, 23, 45, 1, 43, 23, 41, 14, 40, 30, 38, 0, 37, 27, 35, 20, 34, 14, 32, 28, 32, 1, 30, 25, 29, 0, 28, 28, 26, 21, 26, 0, 25, 41, 23, 1, 23, 39, 22, 0, 21, 34, 20, 0, 20, 36, 19, 0, 35, 50, 16, 1, 32, 51, 14, 1, 28, 50, 13, 0, 25, 58, 11, 0, 22, 52, 11, 0, 19, 46, 9, 0, 18, 51, 8, 0, 15, 77, 7, 12, 20, 44, 6, 1, 17, 33, 6, 0, 5, 67, 5, 0, 13, 69, 4, 0, 12]],
  ["a flick on L1 at 1x, hard, with a page that stalls", "L1", "inside", [0, 26, 22, 51, 14, 75, 15, 96, 23, 115, 10, 130, 18, 141, 20, 148, 14, 150, 31, 150, 18, 144, 17, 140, 19, 134, 21, 129, 52, 125, 39, 347, 20, 211, 3, 100, 25, 96, 14, 93, 21, 89, 12, 86, 23, 83, 1, 80, 30, 77, 20, 74, 0, 72, 40, 69, 0, 66, 27, 64, 0, 62, 43, 59, 0, 58, 33, 55, 0, 53, 37, 51, 0, 50, 29, 47, 0, 46, 41, 44, 0, 84, 50, 39, 0, 75, 50, 35, 0, 67, 50, 32, 0, 60, 60, 28, 0, 54, 50, 25, 0, 48, 49, 23, 0, 43, 51, 20, 0, 39, 50, 18, 0, 34, 60, 16, 0, 46, 58, 14, 1, 26, 60, 13, 0, 35, 87, 11, 0, 39, 64, 9, 0, 25]],
  ["a flick on the Sun view at 1x, 120 a second", "Sun", "inside", [0, 19, 21, 37, 13, 55, 16, 72, 20, 86, 19, 99, 16, 108, 17, 116, 14, 121, 16, 122, 17, 122, 39, 122, 9, 117, 26, 113, 9, 109, 56, 105, 11, 199, 5, 94, 26, 90, 16, 87, 16, 84, 17, 81, 16, 78, 19, 75, 15, 72, 16, 70, 16, 67, 18, 64, 16, 62, 6, 60, 28, 58, 27, 56, 1, 53, 24, 52, 14, 49, 13, 48, 42, 46, 7, 45, 23, 42, 0, 42, 34, 39, 0, 38, 35, 37, 2, 70, 44, 33, 1, 31, 41, 31, 1, 58, 40, 27, 1, 26, 32, 25, 1, 25, 50, 23, 0, 45, 33, 21, 1, 20, 51, 19, 0, 37, 48, 18, 0, 32, 71, 16, 13, 29, 13, 14, 0, 27, 62, 12, 1, 35, 57, 10, 1, 21, 44, 9, 1, 18, 59, 9, 0, 23]],
  ["a flick on LEO, from its end", "LEO", "end", [0, 3, 8, 7, 12, 11, 5, 15, 15, 17, 3, 21, 9, 24, 9, 27, 7, 29, 11, 32, 7, 34, 8, 36, 37, 37, 0, 118, 3, 41, 41, 40, 7, 41, 1, 78, 9, 38, 0, 36, 11, 36, 8, 35, 12, 34, 37, 33, 1, 95, 3, 30, 10, 29, 10, 29, 0, 28, 8, 27, 8, 27, 40, 26, 0, 50, 5, 24, 1, 23, 15, 23, 0, 22, 21, 22, 1, 21, 20, 21, 1, 40, 18, 19, 0, 19, 28, 18, 1, 36, 11, 17, 1, 16, 30, 16, 0, 16, 18, 16, 0, 29, 15, 15, 1, 14, 25, 13, 0, 26, 23, 13, 0, 24, 32, 12, 0, 33, 16, 11, 0, 10, 33, 11, 0, 28, 32, 9, 1, 27, 18, 8, 0, 8, 34, 8, 0, 22, 30, 7, 1, 21, 41, 6, 0, 25, 9, 5, 40, 6, 1, 21, 40, 5, 0, 18, 49, 5, 0, 20, 49, 4, 0, 17, 49, 3, 0, 15, 74, 3, 0, 18, 49, 2, 0, 10, 52, 2, 0, 11, 67, 2, 1, 10, 69, 2, 1, 8, 67, 1, 0, 7, 62, 1, 0, 6]],
  ["a flick on LEO, from its end, hard", "LEO", "end", [0, 20, 18, 40, 18, 59, 20, 76, 15, 92, 37, 105, 0, 115, 14, 122, 46, 127, 1, 128, 18, 128, 16, 123, 17, 118, 14, 113, 37, 108, 1, 104, 24, 99, 14, 96, 17, 92, 31, 87, 7, 85, 21, 81, 0, 77, 19, 74, 78, 72, 0, 197, 32, 60, 1, 58, 31, 55, 0, 54, 38, 51, 6, 96, 17, 45, 28, 43, 0, 41, 39, 40, 0, 38, 26, 37, 33, 35, 0, 33, 34, 33, 0, 60, 48, 29, 1, 27, 28, 26, 5, 25, 36, 24, 1, 46, 48, 21, 0, 40, 62, 19, 0, 35, 48, 16, 1, 31, 50, 15, 0, 27, 51, 13, 1, 24, 49, 12, 1, 21, 51, 10, 0, 19, 63, 9, 0, 24, 62, 8, 0, 20, 69, 7, 0, 17]],
  ["fingers going on evenly into the Earth", "Mag", "even", [0, 24, 31, 26, 38, 53, 0, 26, 2, 25, 16, 25, 17, 26, 21, 26, 15, 25, 20, 25, 16, 27, 15, 29, 17, 30, 21, 31, 16, 31, 20, 28, 9, 29, 24, 28, 20, 28, 12, 29, 21, 30, 17, 32, 20, 32, 7, 29, 28, 29, 7, 28, 28, 27, 1, 28, 29, 26, 9, 26, 31, 24, 9, 24, 25, 26, 1, 26, 33, 26, 11, 29, 25, 26, 1, 29, 34, 29, 14, 28, 22, 28, 0, 27, 35, 28, 20, 53, 37, 25, 0, 51, 44, 25, 34, 49, 52, 24, 0, 49, 50, 26, 0, 55, 24, 28, 0, 55, 49, 29, 0, 63, 58, 31, 0, 96, 70, 32, 1, 90, 72, 32, 0, 84, 110, 26, 13, 86, 35, 32, 0, 100, 79, 33, 0, 136, 77, 36, 10, 139, 76, 32, 0, 129, 78, 31, 0, 121, 79, 32, 0, 159, 100, 35, 0, 175, 115, 31, 1, 165, 98, 33, 0, 198, 111, 29, 0, 152, 117, 34, 0, 184, 120, 28, 0, 171, 120, 28, 1, 200, 142, 29, 1, 189, 140, 27, 37, 195, 122, 22, 29, 197, 128, 27, 26, 268, 184, 26, 1, 229, 229, 24, 1, 278, 221, 30, 0, 276, 177, 31, 0, 318, 1, 35, 103, 36, 0, 357, 0, 33, 208, 33, 1, 129]],
];
for (const [name, view, what, d] of REAL) {
  const s = []; let t = 0; for (let i = 0; i < d.length; i += 2) s.push([t += d[i], -d[i + 1] * PX]);
  const r = play(s, { room: { L1: Math.LN2, Sun: Math.log(1 / 0.35), LEO: 0, Mag: Math.log(14.8) }[view], after: 2 });
  eq(r.changes, what === "inside" ? 0 : 1, `${name}: changes`);
  if (what === "end") near(r.afterUse, 0, 0.02, `${name}: the rest of it leaves the next view alone`);
}
// ── asking whether a step is a new gesture changes nothing ──
{
  const s = [...flick(0, 200).filter(([t]) => t < 900), ...flick(1000, 200)], a = Z.gate(), b = Z.gate(); let same = true, news = 0;
  for (const [t, ln] of s) { const q = { t, ln, room: 0, next: "sun", kind: "wheel" }, f = a.fresh(q); a.fresh(q); const r = a.step(q); same = same && f === r.fresh && JSON.stringify(r) === JSON.stringify(b.step(q)); news += f; }
  ok(same && news === 2, `fresh() says what step() finds, and leaves it as it is (${news} gestures)`);
}
// ── a mouse wheel: three notches of 100 px at the end; one, or two far apart, do nothing ──
{
  const notch = (ts) => ts.map(t => [t, -100 * PX, "notch"]);
  eq(play(notch([0, 200, 400]), { room: 0 }).changes, 1, "three notches at the end");
  eq(play(notch([0]), { room: 0 }).changes, 0, "one notch");
  eq(play(notch([0, 1000, 2000, 3000, 4000]), { room: 0 }).changes, 0, "notches a second apart are forgotten");
  eq(play(notch([0, 60, 120]), { room: 0.15 }).changes, 0, "a notch that runs into the end, and two right behind it");
  eq(play(notch([0, 130, 260, 390, 520, 650]), { room: 0.35 }).changes, 0, "turned on evenly for 0.5 s past the end, it stays");
  eq(play(notch(Array.from({ length: 11 }, (_, i) => i * 130)), { room: 0.35 }).changes, 1, "and for a second, it goes through");
  eq(play(notch(Array.from({ length: 40 }, (_, i) => i * 90)), { room: 0.35, after: 1.05 }).changes, 1, "a wheel that is spun makes one change");
  eq(play(notch([0, 200, 400, 1500, 1700, 1900]), { room: 0, after: 0 }).changes, 2, "and after a rest the next");
}
// ── who only wants the whole of a view again does it in several strokes, and nobody stops within 0.35 s of the end: no stroke begun by then goes through it ──
{
  const until = (stroke, gap, react) => {                    // strokes one after the other, the last of them begun up to `react` ms after the zoom has got there
    const e = [], room = rnd(0.7, Math.log(8)); let t = 0, sum = 0, got = null;
    for (;;) {
      const s = stroke(t), next = gap(s.at(-1)[0], t), whole = s.slice(); let cut = s.filter(q => q[0] < next);
      for (const [a, l] of cut) if (got === null && (sum -= l) >= room) got = a;
      if (got !== null && next > got + react) { e.push(...whole); break; }
      e.push(...cut); t = next;
    }
    return { e, room };
  };
  const pad = (t) => flick(t, rnd(25, 110), { n: Math.round(rnd(4, 10)), keep: Math.exp(-16.7 / rnd(250, 420)) });
  const wheel = (t) => Array.from({ length: Math.round(rnd(4, 9)) }, (_, i) => [t + i * 33, -(rnd(0, 1) < 0.5 ? 100 : 120) * PX, "notch"]);
  let pads = 0, wheels = 0, pinches = 0; const n = 1000;
  for (let i = 0; i < n; i++) {
    const a = until(pad, (_, t) => t + rnd(220, 480), 350); if (play(joined(a.e, () => rnd(8, 24), i % 2 === 0), { room: a.room }).changes) pads++;
    const b = until(wheel, (end) => end + rnd(180, 400), 350); if (play(b.e, { room: b.room }).changes) wheels++;
    const room = rnd(0.3, 1.6), v = rnd(1.5, 4) / 1000, p = Array.from({ length: Math.ceil((room / v + 500) / 16.7) }, (_, k) => [k * 16.7, -v * 16.7]); if (play(p, { room, kind: "touch" }).changes) pinches++;
  }
  ok(pads <= 0.02 * n, `flicks of a trackpad until the view's end: ${pads} of ${n} readers were taken past it`);
  ok(wheels === 0, `strokes of a mouse wheel: ${wheels} of ${n}`); ok(pinches === 0, `a pinch that goes on for 0.5 s past the end: ${pinches} of ${n}`);
}
// ── the other way in between starts over ──
eq(play([[0, -0.3], [200, 0.1], [400, -0.3]], { room: 0 }).changes, 0, "the push is dropped when the zoom turns round");
// ── keys: two presses of 1.25× ──
{
  const k = Math.log(1.25), r = play([[0, -k, "key"], [300, -k, "key"]], { room: 0 });
  eq(r.changes, 1, "two presses at the end");
  const press = (ts, room, repeats = []) => { const g = Z.gate(); let n = 0; for (const [t, first] of [...ts.map(t => [t, true]), ...repeats.map(t => [t, false])].sort((a, b) => a[0] - b[0])) { if (first) g.begin(); const q = g.step({ t, ln: -k, room, next: "sun", kind: "key" }); room -= Math.abs(q.use); if (q.go) n++; } return n; };
  eq(press([0, 200, 400], 0.2), 0, "a press that runs into the end, and two right behind it: the stop comes first");
  eq(press([0, 600, 850], 0.2), 1, "two presses once it has been seen");
  eq(press([0], 0.7, Array.from({ length: 21 }, (_, i) => 400 + 33 * i)), 0, "a key held down to the end and 0.5 s on");
  eq(press([0], 0.7, Array.from({ length: 90 }, (_, i) => 400 + 33 * i)), 1, "held for 3 s: one change, not more");
  eq(play([[0, -k, "key"]], { room: 0 }).changes, 0, "one press");
}
// ── a pinch: one change until the fingers rest; a new one starts afresh ──
{
  const pinch = Array.from({ length: 120 }, (_, i) => [i * 16.7, -0.03]), g = Z.gate();
  const r = play(pinch, { room: 0.3, kind: "pinch", after: 0.2, gate: g });
  eq(r.changes, 1, "one pinch, one change"); near(r.afterUse, 0, 1e-9, "the rest of the pinch leaves the next view as it opened");
  g.begin();
  near(Math.abs(g.step({ t: 2010, ln: -0.03, room: 1, next: "sun", kind: "pinch" }).use), 0.03, 1e-9, "the next pinch zooms again, at once");
}
// ── a pinch on a touch screen or Safari's: a rest of the fingers does not end it, only its own end does ──
{
  const rests = [...Array.from({ length: 40 }, (_, i) => [i * 16.7, -0.03]), ...Array.from({ length: 40 }, (_, i) => [1500 + i * 16.7, -0.03]), ...Array.from({ length: 60 }, (_, i) => [3400 + i * 16.7, -0.03])];
  eq(play(rests, { room: 0.3, kind: "touch", after: 0.2 }).changes, 1, "one pinch with two rests in it, one change");
}
// ── a view with nothing past its end: no line, no change ──
{
  const g = Z.gate(); let any = false;
  for (let i = 0; i < 100; i++) { const q = g.step({ t: i * 16, ln: 0.05, room: 0, next: null }); any = any || q.hint || q.go || q.use; }
  ok(!any, "nothing past the end: nothing happens");
}

// ── the camera's turn ──
const B = (az, tilt) => { const ca = Math.cos(az), sa = Math.sin(az), ct = Math.cos(tilt), st = Math.sin(tilt); return { right: [-ca, sa, 0], down: [sa * ct, ca * ct, -st], toward: [sa * st, ca * st, ct] }; };
/** North up over a latitude and longitude [°] (LEO's axes, Earth-fixed). */
const N = (lat, lon) => { const p = lat * DEG, l = lon * DEG; return { right: [-Math.sin(l), Math.cos(l), 0], down: [Math.sin(p) * Math.cos(l), Math.sin(p) * Math.sin(l), -Math.cos(p)], toward: [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)] }; };
{
  let worst = 0, un = 0, even = 0;
  for (let lon = -180; lon < 180; lon += 7) for (const lat of [-85, -40, 0, 57, 85]) for (const [az, tilt] of [[0, 0], [0.7, 0.4], [3.1, 1.2]]) {
    const a = N(lat, lon), b = B(az, tilt), whole = Z.turnAngle(a, b);
    for (const e of [0, 0.25, 0.5, 0.75, 1]) {
      const m = Z.turn(a, b, e);
      un = Math.max(un, Math.abs(Z.dot(m.right, m.down)), Math.abs(Z.dot(m.right, m.toward)), Math.abs(Z.dot(m.down, m.toward)), ...["right", "down", "toward"].map(k => Math.abs(Z.dot(m[k], m[k]) - 1)));
      even = Math.max(even, Math.abs(Z.turnAngle(a, m) - e * whole));
    }
    for (const [m, w] of [[Z.turn(a, b, 1e-9), a], [Z.turn(a, b, 1 - 1e-9), b]]) for (const k of ["right", "down", "toward"]) for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(m[k][i] - w[k][i]));
  }
  ok(worst < 1e-7, `it starts and ends on the views' own axes (${worst})`);
  ok(un < 1e-12, `three unit axes at right angles all the way (${un})`);
  ok(even < 1e-6, `at an even rate (${even} rad)`);
}
// ── LEO opens with the ground under the pointer where it was ──
{
  let worst = 0, count = 0;
  for (const lat of [-60, -20, 0, 35, 70]) for (const lon of [-170, -40, 0, 95]) for (const [x, y] of [[0, 0], [0.3, 0.2], [-0.6, 0.1], [0.2, -0.7]]) {
    const c = Z.over(lat * DEG, lon * DEG, x, y);
    if (Math.abs(c.lat) > 84.9 * DEG || Math.abs(Math.sin(lat * DEG)) > Math.sqrt(1 - x * x)) continue;   // (held at the pole; or never that far from the middle with north up)
    count++;
    const g = N(lat, lon).toward, b = N(c.lat / DEG, c.lon / DEG);
    if (Z.dot(g, b.toward) < 0) continue;
    worst = Math.max(worst, Math.hypot(Z.dot(g, b.right) - x, -Z.dot(g, b.down) - y));
  }
  ok(worst < 1e-9 && count > 40, `the ground is where it was asked for (${worst} Earth radii, ${count} places)`);
}
// ── the glide: [start scale, end scale, inward, lo, hi], px per unit of the new view ──
for (const [s0, s1, inward, lo, hi] of [[269, 18.2, false, 0, 0], [18.2 * 15, 269, true, 0, 0], [1.3, 0.0084, false, 0.33, 1.3], [0.0084 * 10, 2.6, true, 0.33, 1.3], [0.0042, 7.3e-5, false, 0.001, 0.0042],
                                        [0.0029, 0.0084, true, 0.00105, 0.0042], [0.0445, 193, true, 3, 12], [77, 0.0044, false, 3, 12], [0.95, 11.8, true, 1.47, 5.9], [1.18, 0.07, false, 1.47, 5.9], [1, 1.02, true, 0.12, 0.5]]) {
  const p = { s0, s1, q0: [100, 200], q1: [675, 380], inward, lo, hi }, at = (u, mix0 = 0) => Z.path(Object.assign({ mix0 }, p), u), name = `${s0} → ${s1}`;
  near(at(0).scale / s0, 1, 1e-12, `${name}: it starts at the scale on screen`); near(at(1).scale / s1, 1, 1e-12, `${name}: and ends at the view's own`);
  eq(at(0).at, [100, 200], `${name}: the body where it was`); eq(at(1).at.map(v => +v.toFixed(9)), [675, 380], `${name}: and where the view has it`);
  near(at(0).mix, 0, 1e-12, `${name}: only the view left at the start`); near(at(1).mix, 1, 1e-12, `${name}: only the new one at the end`); near(at(0, 0.3).mix, 0.3, 1e-12, `${name}: turned back half way, it starts with what was there`);
  let mono = true, last = at(0), step = 0;
  for (let i = 1; i <= 200; i++) { const q = at(i / 200); mono = mono && (q.scale - last.scale) * (s1 - s0) >= 0 && q.mix >= last.mix - 1e-12 && q.turned >= last.turned; step = Math.max(step, q.mix - last.mix); last = q; }
  ok(mono, `${name}: scale, turn and mixture each go one way only`);
  ok(step < 0.12, `${name}: no more than ${(100 * step).toFixed(0)} % of the picture changes in a two-hundredth of the way`);
}
near(Z.duration(0), 450, 1e-9, "the shortest glide"); near(Z.duration(20), 1250, 1e-9, "the longest"); ok(Z.duration(1, Math.PI) >= 900, "half a turn takes at least 0.9 s");

console.log(`${passes} checks passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

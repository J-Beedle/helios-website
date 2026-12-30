#!/usr/bin/env node
/* The events of the last day on the strip of time and in the part "Last 24 hours" (app.html?t=now, js/now-events.js): what each mark is and what it opens.
 *   1  in node: a sign, a name and an explanation for every kind of event that js/now-rules.js can make; the links are to NOAA and NASA; no text says that this event caused that one
 *   2  in headless Chrome (tools/page.js) with the made-up answers of tools/conditions_sets.js; no request leaves this computer:
 *      a mark under the pointer and with the keyboard on it, a click, a drag that begins on it, "Show this moment" and the way back, closing, a finger between two marks,
 *      the key of the marks also on a day without events, and the part's place and the keyboard's while NOAA's numbers change under it
 *
 *   node tools/now_events_check.js        (without Chrome the second half says so and passes; SHOTS=<folder> writes pictures)
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait } = require("./page.js"), sets = require("./conditions_sets.js"), E = require("../js/now-events.js"), R = require("../js/now-rules.js"), S = require("../js/now-strip.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } }, eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const MIN = 60e3, H = 36e5, DAY = 24 * H, NOW = Date.parse("2026-12-28T14:25:20Z"), REAL = Date.now.bind(Date);

// ───────────────────────── 1  the texts ─────────────────────────
const B = 3 * H, block = Math.floor(NOW / B) * B;
const day = (m) => R.happened({ now: NOW, ...m }).past, one = (m) => { const l = day(m); eq(l.length, 1, `one event of ${JSON.stringify(m).slice(0, 80)}`); return l[0]; };
const made = {
  "flare 3": one({ flares: [{ max: "X3.9", maxT: NOW - 5 * H, sat: 18 }] }), "flare 0": one({ flares: [{ max: "C2.4", maxT: NOW - 5 * H, sat: 18 }] }), "protons 1": one({ sMax: { level: 1, t: NOW - 2 * H, flux: 55 } }), "protons 4": one({ sMax: { level: 4, t: NOW - 2 * H } }),
  "storm 4": one({ kp: [{ t: block - 2 * B, k: 8 }] }), "storm 5": one({ kp: [{ t: block - 2 * B, k: 9 }] }), "cme 0": one({ left: [{ start: NOW - 9 * H, speed: 1520, arrival: NOW + 30 * H, link: "https://ccmc.gsfc.nasa.gov/DONKI/view/CME/1/-1" }] }),
  "shock 0": one({ shocks: [{ time: NOW - 9 * H }] }), "faster 0": one({ fronts: [{ kind: "jump", t: NOW - 9 * H, arr: NOW - 8 * H, v: 640, bz: 3 }] }), "south 0": one({ fronts: [{ kind: "turn", t: NOW - 9 * H, arr: NOW - 8 * H, v: 400, bz: -12 }] }),
  "pause 0": one({ inside: [{ from: NOW - 5 * H, to: NOW - 4 * H }] }), "watch 3": one({ watches: [{ issued: NOW - 5 * H, days: [{ t: Math.floor(NOW / DAY) * DAY + DAY, g: 3 }] }] }),
};
const three = day({ left: [1, 2, 3].map(i => ({ start: NOW - i * H, speed: 700 + i, arrival: NOW + 40 * H })) })[0], more = day({ flares: ["X1.2", "M5.1", "M2.2"].map((max, i) => ({ max, maxT: NOW - (i + 1) * H, sat: 18 })) }).find(e => /more flares/.test(e.text));
for (const [is, e] of Object.entries(made)) {
  eq(`${E.sign(e)} ${E.level(e)}`, is, `the sign and level of "${e.text}"`);
  const { says, links } = E.explain(e), all = says.join(" ");
  ok(says.length >= 2 && says.length <= 3 && all.length < 620, `"${e.text}": two or three short paragraphs (${says.length}, ${all.length} characters)`); ok(!/undefined|NaN|null| {2}|\.\./.test(all), `"${e.text}": whole: ${all}`);
  ok(!/\b(this|the) (flare|shock|CME) (caused|brought|led)/i.test(all) && !/because of this/.test(all), `"${e.text}": no claim that it caused another`);
  ok(links.length && links.every(l => /^https:\/\/(www\.spaceweather\.gov|ccmc\.gsfc\.nasa\.gov)\//.test(l.url) && l.text), `"${e.text}": it links to NOAA or NASA`);
}
eq(Object.keys(made).map(k => E.tag(made[k])).join("|"), "X3.9|C2.4|S1|S4|G4|G5|CME|shock|faster|Bz south||G3 watch", "the shortest names"); eq([E.tag(three), E.tag(more)], ["3 CMEs", "2 more flares"], "and those of several");
ok(/X3\.9 is 3\.9 times X1\. R3 is the level/.test(E.explain(made["flare 3"]).says[2]) && /too weak for a radio blackout/.test(E.explain(made["flare 0"]).says[1]) && !/R0/.test(E.explain(made["flare 0"]).says.join()), "what a flare's class means, with and without a blackout");
ok(/strongest of these flares/.test(E.explain(more).says[2]) && more.t === NOW - 2 * H, "several flares: the mark stands at the strongest, and says so"); ok(/fastest left the Sun/.test(E.explain(three).says[2]) && three.t === NOW - 3 * H, "several CMEs: at the fastest"); eq(E.explain(made["cme 0"]).links[1].url, "https://ccmc.gsfc.nasa.gov/DONKI/view/CME/1/-1", "a CME's own page at DONKI");
eq(E.KEY.map(k => k.sign).sort(), Object.keys(E.SIGNS).sort(), "the key has every sign once"); eq([...new Set(Object.keys(made).map(k => k.split(" ")[0]))].sort(), Object.keys(E.SIGNS).sort(), "and every sign has its event above");
{ const color = (l) => `level${l}`; ok(/fill="level3"/.test(E.svg("flare", 3, color)) && !/level/.test(E.svg("shock", 0, color)), "an event with a level has its color, one without has none"); }
{ const s = made["storm 4"], f = made["flare 3"], l = [{ ...s, t: s.t + 70 * MIN, text: `${s.text} so far` }, made["storm 5"], { ...f, t: f.t + 6 * MIN, text: "X4.4 flare" }, { ...f, t: f.t - 9 * MIN, text: "M2.0 flare" }];
  eq([E.again(l, s), E.again(l, f), E.again(l, made["shock 0"]), E.again(l, null)].map(e => l.indexOf(e)), [0, 2, -1, -1], "an event is found again in a list that was made anew"); eq(E.again(l.slice(3), { ...f, t: f.t + 40 * MIN }), null, "and is not taken for another"); }
{ const Z = S.scale(NOW, 60 * MIN, 390), ev = [1, 1.1, 1.2].map(h => ({ t: NOW - h * H, text: "" })), q = S.marks(Z, ev); eq([S.markAt(Z, ev, (q[0].x + q[1].x) / 2 + 2, 8, true).no, S.markAt(Z, ev, q[2].x - 20, 44, true).no, S.markAt(Z, ev, q[2].x - 24, S.MARK_Y, true), S.markAt(Z, ev, q[1].x, 60, true)], [1, 3, null, null], "a finger: the nearer of two, 44 px around one, and none beside or under them");
  ok(q[0].x - q[1].x >= 20 && q[1].x - q[2].x >= 20, "marks of three events in twelve minutes stand apart"); }

// ───────────────────────── 2  the page ─────────────────────────
const HOOK = `(() => { const P = CanvasRenderingContext2D.prototype, fill = P.fillText, clear = P.clearRect, strip = (c) => c.canvas.parentNode && c.canvas.parentNode.className.includes("ng-track"); window.__texts = [];
  P.clearRect = function (...a) { if (strip(this)) window.__texts = []; return clear.apply(this, a); }; P.fillText = function (s, ...r) { if (strip(this)) window.__texts.push(String(s)); return fill.call(this, s, ...r); }; })();`;
async function page(open, set, fix = null, { w = 1440, h = 813 } = {}) {
  const shift = NOW - REAL(); Date.now = () => NOW; const answer = sets.open(set); Date.now = REAL;
  const P = await open("app.html?t=now", { w, h, hook: `(() => { const R = Date; window.__on = 0; const now = () => R.now() + ${shift} + window.__on; window.Date = class extends R { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } }; })(); ${HOOK}`,
    answer: async (url) => { const u = new URL(url); if (!/noaa\.gov$/.test(u.hostname) && !/DONKI/.test(url)) return null; let v = await answer(url); if (v === undefined || v === "fail" || v === "stall") return null; if (fix) v = fix(u.pathname, v); return v === null ? null : { body: typeof v === "string" ? v : JSON.stringify(v), type: "application/json" }; } });
  P.see = () => P.js(`const on = document.querySelector(".ng-list li.on"), part = document.querySelector(".now-panel:not(.ng-det)"), key = document.querySelector(".ng-signs"), at = document.activeElement, b = on && on.getBoundingClientRect(), p = part.getBoundingClientRect();
    return { title: part.hidden ? null : part.querySelector(".np-h b").textContent, on: on && on.querySelector("span").textContent, what: on && on.querySelector(".ng-what").textContent, moment: on && on.querySelector("[data-do=moment]").textContent, seen: !!on && b.top >= p.top + 30 && (b.bottom <= p.bottom || b.top < p.top + 60), n: document.querySelectorAll(".ng-list li > button").length,
      key: !!key && !key.hidden && key.offsetHeight > 0, value: document.querySelector(".ng-track").getAttribute("aria-valuetext"), at: (at.getAttribute("aria-label") || at.textContent.slice(0, 60)).replace(/\\u00a0/g, " "), texts: window.__texts.map(s => s.replace(/\\u00a0/g, " ")), scroll: part.scrollTop };`);
  P.mark = (no) => P.js(`const r = document.querySelectorAll(".ng-marks button")[${no - 1}].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];`);
  P.move = async (x, y, type = "mouseMoved", more = {}) => { await P.send("Input.dispatchMouseEvent", { type, x, y, ...more }); };
  P.tap = async (x, y) => { await P.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await P.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await wait(350); return P.see(); };
  P.key = async (key, code = 0, text) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, ...(text && type === "keyDown" ? { text } : {}) }); await wait(300); return P.see(); };
  P.shot = async (name) => { if (!process.env.SHOTS) return; fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  await P.until("return !!(window.HSO_STAGE && window.__texts.length > 10 && document.querySelector('.ng-events'));"); await wait(1200);
  return P;
}
const said = (v, re) => v.texts.some(s => re.test(s));
const CHECKS = {
  async pointer(open) {
    const P = await page(open, "storm"); let v, [x, y] = await P.mark(4);
    await P.move(x, y); await wait(300); v = await P.see(); ok(said(v, /^Shock measured at L1 · 04:25 UTC · click for what it is$/), `a mark under the pointer says its line, its time and that it opens: ${v.texts.slice(-3)}`); await P.shot("pointer-on-a-mark");
    await P.mouse(x, y); await P.move(x, 300); await wait(400); v = await P.see();
    eq([v.title, v.on, v.n, v.moment], ["Last 24 hours", "Shock measured at L1", 6, "Show this moment"], "a click on it opens the last day with that event"); ok(v.seen && /^Now, /.test(v.value), `it is in sight, and the time stays: ${v.value}`); ok(/30 to 60 minutes/.test(v.what) && /^Shock measured/.test(v.at), `what it is, and the keyboard is on it: ${v.at}`); await P.shot("shock-opened");
    // another one while the part is open; then its moment, and back
    [x, y] = await P.mark(6); await P.mouse(x, y); await wait(400); v = await P.see(); eq([v.on, v.title], ["X3.9 flare, strong radio blackout (R3)", "Last 24 hours"], "another mark: the part stays open with that one"); ok(v.seen, "in sight, at the list's end");
    await P.click(".ng-list [data-do=moment]"); await wait(400); v = await P.see(); ok(/^Dec 27, 23:13 UTC\..* Event 6: X3\.9 flare/.test(v.value) && v.moment === "Back to now" && v.on, `its moment, and the part stays: ${v.value}`); ok(v.at === "Back to now", `the keyboard stays on the button: ${v.at}`); await P.shot("moment-shown");
    await P.click(".ng-list [data-do=moment]"); await wait(400); v = await P.see(); ok(/^Now, /.test(v.value) && v.moment === "Show this moment", "and back to now");
    await P.click(".now-panel:not(.ng-det) .np-fold"); await wait(300); v = await P.see(); ok(v.title === null && /^X3\.9 flare/.test(v.at) && /^Now, /.test(v.value), `the part closes as ever, and the keyboard is on the mark: ${v.at}`);
    // the time is still dragged from a mark
    [x, y] = await P.mark(1); await P.move(x, y); await P.move(x, y, "mousePressed", { button: "left", clickCount: 1 }); for (let i = 1; i <= 8; i++) await P.move(x - 20 * i, y, "mouseMoved", { button: "left", buttons: 1 }); await P.move(x - 160, y, "mouseReleased", { button: "left", clickCount: 1 }); await wait(700); v = await P.see();
    ok(v.title === null && /^Dec 28, 0[2-8]:/.test(v.value), `a drag that begins on a mark moves the time and opens nothing: ${v.value}`); await P.js("document.querySelector('.ng-back').click()");
    // a click elsewhere on the strip goes to that time
    const b = await P.js("const r = document.querySelector('.ng-track').getBoundingClientRect(); return [r.x + r.width * 0.2, r.y + 110];"); await P.mouse(...b); await wait(400); v = await P.see(); ok(v.title === null && /^Dec 27/.test(v.value), "the strip itself still sets the time"); await P.js("document.querySelector('.ng-back').click()");
    // the part keeps its place while the numbers in it change
    [x, y] = await P.mark(5); await P.mouse(x, y); await wait(400); await P.js("const p = document.querySelector('.now-panel:not(.ng-det)'); p.scrollTop = 160;"); await wait(200); const before = await P.see(); await P.js("window.__on = 61000; window.dispatchEvent(new Event('hso-figure'));"); await wait(500); v = await P.see();
    eq([v.on, v.scroll, v.at], [before.on, before.scroll, before.at], "a minute later: the same event, the same place, and the keyboard on it"); eq(P.errors, [], "no error"); await P.close();
  },
  async keyboard(open) {
    const P = await page(open, "storm"); let v;
    await P.js("document.querySelector('.ng-track').focus()"); v = await P.key("3", 51, "3"); ok(/Event 3: Severe geomagnetic storm/.test(v.value) && v.title === null, `a number still goes to the event's moment: ${v.value}`); await P.key("Home", 36);
    ok(/Events: 1, Extreme geomagnetic storm \(G5\), Kp 9 \(09 to 12 UTC\);.* Keys 1 to 6 go to their moments\./.test(await P.js("return document.querySelector('.ng-about').textContent")), "the strip in words: every event with its kind and time");
    eq(await P.js("return document.querySelectorAll('.ng-marks button[tabindex=\"0\"]').length"), 1, "the marks are one stop of the Tab key"); await P.js("document.querySelector('.ng-events').focus()"); v = await P.key("Tab", 9); ok(/^Extreme geomagnetic storm \(G5\), Kp 9, 09 to 12 UTC\. What it is$/.test(v.at), `the first is the newest: ${v.at}`); ok(said(v, /^Extreme geomagnetic storm .* · Enter for what it is$/), "its line stands over the strip");
    v = await P.key("ArrowLeft", 37); v = await P.key("ArrowLeft", 37); ok(/^Severe geomagnetic storm/.test(v.at) && /^Now, /.test(v.value), `the arrow keys go from mark to mark and not through the time: ${v.at}`); await P.shot("keyboard-on-a-mark");
    v = await P.key("Enter", 13, "\r"); ok(v.on === "Severe geomagnetic storm (G4), Kp 8" && /^Severe/.test(v.at), `Enter opens it: ${v.on}`); v = await P.key("Escape", 27); ok(v.title === null && /^Severe geomagnetic storm \(G4\).* What it is$/.test(v.at), `Escape closes it and goes back to the mark: ${v.at}`);
    // opened by its line at the left it goes back there
    await P.js("document.querySelector('[data-row=day]').click()"); v = await P.see(); eq([v.on, v.n], [null, 6], "opened by its line: the list alone"); await P.click(".ng-list li:nth-child(2) > button"); await wait(300); v = await P.see(); ok(/^Minor radiation storm/.test(v.on), `an event of the list opens in it: ${v.on}`); await P.click(".ng-list li:nth-child(2) > button"); await wait(300); v = await P.see(); eq(v.on, null, "and closes"); await P.key("Escape", 27); eq(await P.js("return document.activeElement.dataset.row"), "day", "Escape goes back to the line"); eq(P.errors, [], "no error"); await P.close();
  },
  async phone(open) {
    const P = await page(open, "quiet", (p, v) => (/xray-flares-7-day/.test(p) ? [["08:07", "M2.1"], ["08:17", "X1.2"]].map(([t, c]) => { const z = `2026-12-28T${t}:00Z`; return { time_tag: z, begin_time: z, begin_class: "C1.0", max_time: z, max_class: c, end_time: z, end_class: "C1.0", satellite: 18 }; }) : /flares-latest/.test(p) ? null : v), { w: 390, h: 844 });
    const [a, b] = [await P.mark(1), await P.mark(2)]; ok(a[0] - b[0] >= 20, `two flares ten minutes apart stand apart (${(a[0] - b[0]).toFixed(1)} px)`); let v = await P.tap(a[0] + 15, a[1] - 12); eq([v.title, v.on], ["Last 24 hours", "X1.2 flare, strong radio blackout (R3)"], "a finger beside the right one opens that one"); await P.shot("phone-opened");
    await P.click(".ng-list [data-do=moment]"); await wait(500); v = await P.see(); ok(v.title === null && /^Dec 28, 08:17 UTC/.test(v.value), `on a phone its moment is shown with the part out of the way: ${v.value}`); await P.shot("phone-moment"); await P.click(".ng-back"); await wait(300);
    v = await P.tap(b[0] - 15, b[1] + 8); eq(v.on, "M2.1 flare, minor radio blackout (R1)", "and beside the left one that one"); await P.click(".now-panel:not(.ng-det) .np-fold"); await wait(300);
    const size = await P.js("const e = document.querySelector('.ng-events'), r = e.getBoundingClientRect(), q = getComputedStyle(e, '::after'), p = document.querySelector('.ng-play').getBoundingClientRect(); return [parseFloat(q.width), parseFloat(q.height), document.elementFromPoint(p.x + p.width / 2, p.y + p.height / 2).closest('button').className];"); ok(size[0] >= 44 && size[1] >= 40 && /ng-play/.test(size[2]), `the button Events is large enough for a finger, and Play is still Play: ${size}`);
    eq(P.errors, [], "no error"); await P.close();
  },
  async key(open) {
    for (const [w, h] of [[1440, 813], [1000, 540], [844, 390], [768, 1024], [390, 844], [2560, 1300]]) {
      const P = await page(open, "quiet", (p, v) => (/xray-flares-7-day/.test(p) ? [] : /flares-latest/.test(p) ? null : v), { w, h }), what = `${w}×${h}`; let v = await P.see();
      eq(await P.js("return document.querySelectorAll('.ng-marks button').length"), 0, `${what}: a day without events has no mark`); ok(!v.key && await P.click(".ng-events"), `${what}: the button is there`); await wait(300); v = await P.see(); ok(v.key && v.at === "Close", `${what}: it opens the key`);
      const q = await P.js("const e = document.querySelector('.ng-signs'), r = e.getBoundingClientRect(), s = document.querySelector('#stage-body').getBoundingClientRect(); return { n: e.querySelectorAll('li svg').length, in: r.top >= s.top && r.left >= s.left && r.right <= s.right + 1 && r.bottom <= s.bottom + 1, wide: e.scrollWidth <= e.clientWidth, top: document.elementFromPoint(r.x + 60, r.y + 60).closest('.ng-signs') === e };");
      eq(q, { n: 9, in: true, wide: true, top: true }, `${what}: nine signs, whole, over everything`); await P.shot(`key-${w}x${h}`);
      v = await P.key("Escape", 27); ok(!v.key && /what do these marks mean/.test(v.at), `${what}: Escape closes it: ${v.at}`); eq(P.errors, [], `${what}: no error`); await P.close();
    }
  },
};
run(CHECKS, (name, e) => ok(false, `${name}: ${e.message}`), 300e3).then(() => { console.log(`${passes} checks passed, ${fails} failed`); process.exit(fails ? 1 : 0); });

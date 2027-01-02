#!/usr/bin/env node
/* The views of Helios Live's present (app.html?t=now) that have no panel (js/now-globe.js, NO_PANEL), in headless Chrome. Beside them there is no sentence, no line, no part, no tab at the side and no sheet on a phone;
 * their picture has that room, and everything else is as in the other views. What is looked at:
 *   - each layout: a computer, a small one, a low window, an upright tablet, a phone upright and on its side
 *   - the ways there and back: the wheel, the views' buttons, the address
 *   - what the reader left: an open part, the panel put away, a phone's sheet at its height, the keyboard's place
 *   - a screen reader hears nothing of it; the time moved has a way back to now; a data window uses the whole width; nothing is asked for that only a panel needs; a date in the past has none of this
 *
 * NOAA's and NASA's answers are those of tools/conditions_sets.js, every other host is refused. None of the requests leaves this computer.
 * Run: node tools/now_nopanel_check.js [part of a name]      (exit status 1 on any failure; about a minute)      SHOTS=<folder> also writes pictures.
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait, TOP } = require("./page.js"), SETS = require("./conditions_sets.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const eq = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
const NONE = ["mercury", "jupiter", "interstellar"], only = process.argv[2] || "";
const SIZES = { "1440x900": [1440, 900], "1024x768": [1024, 768], "1100x480": [1100, 480], "820x1180": [820, 1180, true], "402x874": [402, 874, true], "874x402": [874, 402, true] };

/** What is on the page, in the figure's own points. bits: the parts of a panel that can be seen. seat: the place of the body in the middle of the view. */
const SEE = `const B = document.querySelector("#stage-body").getBoundingClientRect(), q = (s) => document.querySelector(s), all = (s) => [...document.querySelectorAll(s)], vis = (e) => !!e && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 0, box = (e) => { const r = e.getBoundingClientRect(); return [r.x - B.x, r.y - B.y, r.right - B.x, r.bottom - B.y].map(Math.round); };
  const c = HSO_STAGE.scene.cameraCheck(), k = c.rung, a = document.activeElement, now = [...all(".ht-event"), ...all(".la-now")].filter(vis), row = all(".hso-row.rungs button").filter(vis);
  return { rung: k, w: Math.round(B.width), h: Math.round(B.height), bits: [".ng-col", ".ng-say", ".ng-rows button", ".ng-fold", ".ng-grip", ".ng-head", ".ng-edge", ".now-panel"].filter(s => all(s).some(e => vis(e) && !e.closest(".ng-place"))), text: [".ng-top", ".ng-rows"].map(s => q(s).textContent).join(""), live: q(".ng-top").getAttribute("aria-live"),
    title: vis(q(".hso-title")) ? q(".hso-title").innerText.split("\\n")[0] : "", cards: all(".hso-far, .hso-jupbox > *").filter(vis).map(box), bar: vis(q(".hso-time")) && box(q(".hso-time")), row: row.map(e => e.dataset.rung || "planets"), rowAt: row.length && box(row[0]), on: all(".hso-row.rungs .on, .hso-row.rungs [aria-pressed=true]").map(e => e.dataset.rung || "planets"),
    seat: (c.at[k] || c.at.sun || c.at.earth).map(v => Math.round(v * 10) / 10), scale: c.pxPerMm, now: now.length, skip: q(".ng-skip").textContent, at: a === document.body ? "BODY" : a.dataset.rung || a.dataset.row || a.className || a.id || a.tagName, kept: localStorage.getItem("helios-now-column"), open: all(".now-panel").filter(vis).length, lines: all(".ng-rows button").filter(vis).length,
    wins: all("#stage-wins > :not(.snap-preview, .snap-split)").filter(vis).map(box), moved: Math.abs(HSO_STAGE.scene.time - HSO_STAGE.home_ || 0) };`;
/** In the page: each frame's view, change on its way, seat and whether a panel shows; every text that the polite message had; and a hand on the wheel. */
const HOOK = `window.__polite = []; window.__way = null; addEventListener("DOMContentLoaded", () => {
  const look = () => { const t = document.querySelector(".ng-top"); if (t && !window.__mo) { const say = () => { if (t.getAttribute("aria-live") === "polite" && t.textContent.trim()) window.__polite.push([window.HSO_STAGE ? HSO_STAGE.scene.rung : "", t.textContent.trim()]); }; window.__mo = new MutationObserver(say); window.__mo.observe(t, { childList: true, subtree: true, characterData: true }); }
    const c = window.__way && window.HSO_STAGE && HSO_STAGE.scene.cameraCheck(); if (c) { const e = document.querySelector(".ng-col"), d = document.querySelector(".ng-edge"), on = (x) => !!x && x.checkVisibility({ visibilityProperty: true, opacityProperty: true }); window.__way.push({ t: performance.now(), rung: c.rung, glide: c.glide && [c.glide.from, c.glide.to], seat: c.at[c.rung] || c.at.sun || c.at.earth, scale: c.pxPerMm, panel: on(e) || on(d) }); }
    requestAnimationFrame(look); }; look(); });
window.__wheel = (end, dir, where, most = 20000) => new Promise((done) => { const cv = [...document.querySelectorAll("#stage-body canvas")].sort((a, b) => b.clientWidth - a.clientWidth)[0], r = cv.getBoundingClientRect(), t0 = performance.now(); let rest = 0;
  const step = () => { const S = HSO_STAGE.scene, c = S.cameraCheck(), t = performance.now(); if (c.rung === end || (c.glide && c.glide.to === end)) return done(true); if (t - t0 > most) return done(false); if (c.glide) rest = t + 500;      // (one change for each push: js/zoomthrough.js)
    const p = (where && c.at[where]) || [c.W * 0.55, c.H * 0.5]; if (t > rest) cv.dispatchEvent(new WheelEvent("wheel", { deltaY: dir * 40, clientX: r.x + p[0], clientY: r.y + p[1], bubbles: true, cancelable: true })); requestAnimationFrame(step); }; step(); });`;

async function present(open, size, { hash = "", set = "storm", lens = "", when = "now", keep = null } = {}) {
  const [w, h, touch] = SIZES[size], answer = SETS.open(set), asked = [];
  const T = await open("tools/omni_cases.json", { w, h, hook: HOOK + (keep ? `try { for (const [k, v] of Object.entries(${JSON.stringify(keep)})) localStorage.setItem(k, v); } catch (e) { /* (a page without a store) */ }` : ""), answer: async (url) => { const u = new URL(url); if (!/noaa\.gov$|ccmc\.gsfc\.nasa\.gov$/.test(u.hostname)) return null;
    asked.push(u.hostname === "services.swpc.noaa.gov" ? u.pathname.split("/").pop() : /DONKI/i.test(url) ? "DONKI" : u.hostname); const a = await answer(url); return a === undefined || a === "fail" || a === "stall" ? null : { body: typeof a === "string" ? a : JSON.stringify(a), type: typeof a === "string" ? "text/plain" : "application/json" }; } });     // (a file without a page: the screen is set before the page looks at it)
  await T.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: !!touch, screenWidth: w, screenHeight: h, ...(touch ? { screenOrientation: w > h ? { type: "landscapePrimary", angle: 90 } : { type: "portraitPrimary", angle: 0 } } : {}) }); if (touch) await T.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  T.asked = asked; T.see = () => T.js(SEE);
  T.go = async (address) => { await T.send("Page.navigate", { url: await T.js(`return new URL(${JSON.stringify(address)}, location.origin + "/").href`) }); await wait(200); if (!await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && HSO_STAGE.scene.cameraCheck() && !document.body.classList.contains('ng-wait'))", 60e3)) throw new Error("the view does not open"); };
  T.view = async (k, rest = 900) => { await T.js(`[...document.querySelectorAll(".hso-row.rungs [data-rung=${k}]")].pop().click()`); if (!await T.until(`return HSO_STAGE.scene.rung === "${k}"`, 8e3)) throw new Error(`the view ${k} does not open`); await wait(rest); return T.see(); };
  /** By the wheel to another view, and the frames of the way from the first push to a second after the last one. */
  T.wheel = async (end, dir, where) => { await T.js("window.__way = []"); const came = await T.js(`return window.__wheel(${JSON.stringify(end)}, ${dir}, ${JSON.stringify(where || null)})`); await wait(2600); const way = await T.js("const w = window.__way; window.__way = null; return w"); return { came, way, now: await T.see() }; };
  const CODE = { Tab: 9, Enter: 13, Escape: 27 }; T.key = async (key, rest = 250) => { for (const type of ["keyDown", "keyUp"]) await T.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: CODE[key], ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); await wait(rest); };
  T.shot = async (name) => { if (!process.env.SHOTS) return; fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from((await T.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  await T.go(`app.html?t=${when}${lens}${hash}`); // (the answers are in before anything is measured: a sentence that grows with one of them moves a phone's sheet)
  if (when === "now" && !hash) await T.until("return HSO_NOW.data.flares && HSO_NOW.data.dst.length && HSO_NOW.data.scales && /CME|DONKI/.test(document.querySelector('.ng-rows').innerText)", 30e3); await wait(700);
  return T;
}
const done = async (T, name) => { eq(T.errors, [], `${name}: no error on the page`); await T.close(); };
/** Nothing of a panel is there, and all the rest is. */
const bare = (s, what, titled = false) => { eq([s.bits, s.text, s.live, s.open], [[], "", "off", 0], `${what}: nothing of a panel, and nothing of it to be read aloud`); ok((s.title || !titled) && s.bar && s.cards.length, `${what}: the title, the time bar and the view's card are there: ${JSON.stringify([s.title, s.bar, s.cards])}`); ok(!s.cards.some(c => c[3] > s.bar[1] + 1 && c[0] < s.bar[2]), `${what}: the card ends over the time bar`); };
const sameSeat = (a, b, most = 1) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= most;

const CHECKS = {};
CHECKS["the list"] = async () => {
  const text = fs.readFileSync(path.join(TOP, "js/now-globe.js"), "utf8"); eq(JSON.parse((/const NO_PANEL = (\[[^\]]*\])/.exec(text) || [0, "[]"])[1]), NONE, "js/now-globe.js names these views, and this check looks at them");
  const names = /const NAMES = (\{[^}]*\})/.exec(text)[1]; ok(NONE.every(k => !new RegExp(`\\b${k}:`).test(names)), "none of them has a name for the column");
};
for (const size of Object.keys(SIZES)) CHECKS[`each layout, ${size}`] = async (open) => {
  const T = await present(open, size), [w, h, touch] = SIZES[size], low = h < 560 && !touch; const sun = await T.view("sun"); ok(sun.lines > 0 || sun.bits.length > 2, `${size}: the Sun's view has its panel: ${sun.bits}`);
  for (const k of NONE) {
    const s = await T.view(k); bare(s, `${size}, ${k}`, !!sun.title); await T.shot(`${k}-${size}`);
    eq([s.row, s.rowAt && s.rowAt[1]], [sun.row, sun.rowAt && sun.rowAt[1]], `${size}, ${k}: the views' buttons, where they stand beside the Sun`); eq(s.skip, "Skip to the line of time", `${size}, ${k}: the way past the bar says where it goes`); ok(s.now > 0, `${size}, ${k}: there is a button back to now`);
    // the picture has the whole room: across the figure, and down to the time bar. (what a planet's view shows stands in the middle of it, the far heliosphere's Sun does not: for it the height)
    if (k !== "interstellar") ok(Math.abs(s.seat[0] - (w > h && touch ? (s.bar[0] - 10 + s.w) / 2 : s.w / 2)) < 2, `${size}, ${k}: it is in the middle of the figure's width: ${s.seat[0]} of ${s.w}`);
    ok(touch && w < h ? s.bar[3] > s.h - 26 : s.bar[3] > s.h - 40, `${size}, ${k}: the time bar is at the figure's foot: ${s.bar} of ${s.h}`);
    if (touch && w > h) ok(s.bar[0] < 30, `${size}, ${k}: and begins at its left end: ${s.bar}`);
    const back = await T.view("sun"); eq([back.bits, back.seat, back.scale, back.bar, back.rowAt[1]], [sun.bits, sun.seat, sun.scale, sun.bar, sun.rowAt[1]], `${size}: from ${k} back to the Sun, all is where it was`);
  }
  await done(T, size);
};
for (const size of ["1440x900", "402x874", "874x402"]) CHECKS[`the wheel, ${size}`] = async (open) => {
  const T = await present(open, size); await T.view("sun");
  const still = (r, k, what) => { const last = r.way.filter(f => f.rung === k && !f.glide), a = last[0], b = last[last.length - 1]; ok(r.came && b && r.now.rung === k, `${size}, ${what}: it comes there (${r.now.rung})`); if (!b) return;
    const arrive = r.way.findIndex(f => f.glide && f.glide[1] === k), after = r.way.slice(arrive); ok(arrive >= 0, `${size}, ${what}: with a change that can be seen`);
    ok(last.slice(1).every((f, i) => sameSeat(f.seat, last[i].seat, 3) && Math.abs(f.scale / last[i].scale - 1) < 0.03), `${size}, ${what}: it stands still once it is there, without a jump (${a.seat.map(Math.round)}, then ${b.seat.map(Math.round)})`); ok(sameSeat(b.seat, r.now.seat, 1.5), `${size}, ${what}: also later`);
    return after; };
  const out = await T.wheel("interstellar", 1), a = still(out, "interstellar", "out from the Sun to Interstellar"); if (NONE.includes("interstellar")) { bare(out.now, `${size}, interstellar by the wheel`); ok(a && a.slice(2).every(f => !f.panel), `${size}: the panel goes as the picture begins to go there`); }
  const by = await T.view("interstellar"); ok(sameSeat(by.seat, out.now.seat, 1.5), `${size}: the place is the one that its button leads to: ${out.now.seat}, ${by.seat}`);
  const home = await T.wheel("sun", -1, "sun"), b = still(home, "sun", "in again to the Sun"); ok(b && b.slice(2).every(f => f.panel) && home.now.lines + home.now.bits.length > 1, `${size}: the Sun's panel is back as the picture begins to come: ${home.now.bits}`);
  // on to a planet: the pointer on it in the Sun's view, once that is far enough out for it
  for (const [p, P] of [["jupiter", "Jupiter"], ["mercury", "Mercury"]]) { await T.view("sun"); const seen = await T.js(`const cv = [...document.querySelectorAll("#stage-body canvas")].sort((a, b) => b.clientWidth - a.clientWidth)[0], r = cv.getBoundingClientRect(); for (let i = 0; i < 300; i++) { const c = HSO_STAGE.scene.cameraCheck(), q = c.at.${p}; if (c.rung !== "sun") return false; if (q && q[0] > 20 && q[0] < c.W - 20 && q[1] > 70 && q[1] < c.H - 70) { await new Promise(r => setTimeout(r, 900)); return true; }
    cv.dispatchEvent(new WheelEvent("wheel", { deltaY: 10, clientX: r.x + c.at.sun[0], clientY: r.y + c.at.sun[1], bubbles: true, cancelable: true })); await new Promise(r => requestAnimationFrame(r)); } return false;`);
    if (seen) { const r = await T.wheel(p, -1, p); still(r, p, `in to ${P}`); bare(r.now, `${size}, ${p} by the wheel`); const o = await T.wheel("sun", 1); still(o, "sun", `out of ${P} to the Sun`); } else ok(false, `${size}: ${P} comes on the Sun's figure as it is zoomed out`); }
  await T.view("mars"); const m = await T.wheel("sun", 1); still(m, "sun", "out of Mars"); const mj = await T.view("jupiter"); bare(mj, `${size}, from there to Jupiter`);
  await T.view("mars", 120); const quick = await T.view("jupiter", 60); eq([quick.bits, quick.text, quick.live], [[], "", "off"], `${size}, from Mars to Jupiter by the button: nothing of a panel from the first moment`); await done(T, `${size}, the wheel`);
};
for (const k of NONE) CHECKS[`the address #rung=${k}`] = async (open) => {
  const T = await present(open, "1440x900", { hash: `#rung=${k}` }); await wait(2500); const s = await T.see(); eq(s.rung, k, `#rung=${k} opens that view`); bare(s, `#rung=${k}`);
  const panels = await T.js("return HSO_NOW.READINGS.filter(k => HSO_NOW.state[k] && HSO_NOW.state[k].at)"), files = ["noaa-scales.json", "alerts.json", "xrays-1-day.json", "xray-flares-7-day.json", "solar_regions.json"];
  eq([panels, T.asked.filter(a => a === "DONKI" || files.includes(a))], [[], []], `${k}: nothing is asked for that only a panel needs`);
  eq(await T.js("return window.__polite"), [], `${k}: and a screen reader heard nothing of a panel`);
  await T.view("sun"); await T.until("return document.querySelectorAll('.ng-rows button').length > 4 && /groups/.test(document.querySelector('[data-row=regions]').innerText)", 20e3); const n = await T.see(); ok(n.lines >= 6, `from ${k} to the Sun: its lines are there: ${n.lines}`);
  ok(T.asked.includes("DONKI") && ["noaa-scales.json", "solar_regions.json"].every(f => T.asked.includes(f)), `and what they need is asked for then: ${[...new Set(T.asked)]}`); await done(T, k);
};
CHECKS["what the reader left"] = async (open) => {
  const T = await present(open, "1440x900"); await T.view("sun");
  for (const k of NONE) {
    await T.js("document.querySelector('[data-row=flares]').click()"); await wait(300); let s = await T.see(); eq(s.open, 1, "the Sun's view, a part opened"); s = await T.view(k); bare(s, `${k}, with a part open beside the Sun`);
    s = await T.view("sun"); eq([s.open, s.lines > 4, s.kept], [0, true, null], `back from ${k}: the lines are there, the part is closed`); eq(await T.js("return document.querySelector('.ng-col').classList.contains('open')"), false, "and the column knows it");
    await T.js("document.querySelector('.ng-edge').click()"); await wait(700); s = await T.see(); eq([s.kept, s.lines], ["hidden", 0], "the panel put away beside the Sun"); s = await T.view(k); bare(s, `${k}, the panel put away`); eq(s.kept, "hidden", `${k}: that is kept`);
    s = await T.view("sun"); eq([s.kept, s.lines, s.bits], ["hidden", 0, [".ng-edge"]], `back from ${k}: it is still put away, with its tab`); await T.js("document.querySelector('.ng-edge').click()"); await wait(700); s = await T.see(); eq([s.kept, s.lines > 4], [null, true], "and comes back by it");
  }
  // from one that has the panel put away in this browser, opened straight at a view without one
  await done(T, "what the reader left"); const U = await present(open, "1440x900", { hash: `#rung=${NONE[0]}`, keep: { "helios-now-column": "hidden" } }); bare(await U.see(), `${NONE[0]} opened, the panel put away on an earlier visit`); const s = await U.view("sun"); eq([s.kept, s.lines, s.bits], ["hidden", 0, [".ng-edge"]], "then the Sun: put away, as it was"); await done(U, "an earlier visit");
};
CHECKS["a phone's sheet"] = async (open) => {
  const T = await present(open, "402x874"); await T.view("sun"); const h = () => T.js("return [document.querySelector('#stage-body').style.getPropertyValue('--ng-sheet'), document.querySelector('.ng-head').getAttribute('aria-expanded') || (document.querySelector('.ng-grip') || { getAttribute() {} }).getAttribute('aria-expanded')]");
  const first = await h(); for (const k of NONE) { const s = await T.view(k); bare(s, `a phone, ${k}`); ok(s.cards.every(c => c[2] - c[0] < s.w && c[3] < s.bar[1] + 1), `a phone, ${k}: the card stands over the time bar`); await T.view("sun"); eq(await h(), first, `a phone, back from ${k}: the sheet is at its height`); }
  await done(T, "a phone's sheet");
};
CHECKS["the keyboard"] = async (open) => {
  const T = await present(open, "1440x900");
  for (const [what, from, put] of [["a line", "sun", "document.querySelector('[data-row=flares]').focus()"], ["an open part", "sun", "document.querySelector('[data-row=flares]').click()"], ["the tab at the side", "sun", "document.querySelector('.ng-edge').focus()"], ["the chevron", "sun", "document.querySelector('.ng-fold').focus()"], ["a line beside Mars", "mars", "document.querySelector('.ng-fold').getAttribute('aria-expanded') === 'false' && document.querySelector('.ng-fold').click(); document.querySelector('[data-row=cmes]').focus()"]]) for (const k of NONE) {
    await T.view(from, 500); await T.js(put); await wait(250); ok(await T.js("return !!document.activeElement.closest('.ng-col, .ng-edge, .now-panel')"), `the keyboard is in ${what}`);
    if (k === "interstellar" && from === "sun") await T.js("return window.__wheel('interstellar', 1)"); else await T.js(`HSO_STAGE.scene.setRung ? HSO_STAGE.scene.setRung("${k}") : 0; if (HSO_STAGE.scene.rung !== "${k}") location.hash = "rung=${k}"`);
    await T.until(`return HSO_STAGE.scene.rung === "${k}" && !HSO_STAGE.scene.cameraCheck().glide`, 8e3); await wait(600); const s = await T.see(), want = await T.js(`const e = [...document.querySelectorAll('.hso-row.rungs [data-rung=${k}]')].find(e => e.offsetWidth) || document.querySelector('.hp-pill'); return e.dataset.rung || e.className`); eq([s.rung, s.at], [k, want], `from ${what} to ${k}, not by its button: the keyboard is on the view's button`);
  }
  // it goes on from there, and never into what is gone
  const seen = []; for (let i = 0; i < 14; i++) { await T.key("Tab", 40); seen.push(await T.js("const a = document.activeElement; return [a.className || a.tagName, !!a.closest('.ng-col, .ng-edge, .now-panel')]")); } ok(seen.every(x => !x[1]), `with Tab it goes on, and never into a panel: ${seen.map(x => x[0]).join(", ").slice(0, 300)}`);
  await T.js("document.querySelector('.ng-skip').click()"); ok(await T.js("return document.activeElement.classList.contains('ht-slider')"), "the way past the bar leads to the time bar"); await done(T, "the keyboard");
};
CHECKS["a screen reader"] = async (open) => {
  const T = await present(open, "1440x900"); for (const from of ["sun", "mars"]) for (const k of NONE) {
    await T.view(from); await T.js("window.__polite = []"); const s = await T.view(k, 1600); eq([(await T.js("return window.__polite")).filter(x => x[0] === k), s.live], [[], "off"], `from ${from} to ${k}: nothing is told`);   // (what was told beside the view before may still be in the list)
    await T.js("window.__polite = []"); await T.view(from, 1200); const said = await T.js("return window.__polite"); ok(said.length && said.every(x => x[0] === from), `and back: the sentence of ${from}, and of no other view: ${JSON.stringify(said).slice(0, 200)}`);
  }
  // minutes pass beside a view without a panel: nothing of the Sun's is put there by a new reading
  await T.view(NONE[0]); await T.js("window.__polite = []; window.dispatchEvent(new Event('hso-now')); window.dispatchEvent(new Event('hso-craft'))"); await wait(1200); const s = await T.see(); eq([s.text, s.live, await T.js("return window.__polite")], ["", "off", []], "a reading that comes meanwhile puts nothing there"); await done(T, "a screen reader");
};
for (const size of ["1440x900", "402x874", "874x402"]) CHECKS[`the time moved, ${size}`] = async (open) => {
  const T = await present(open, size), still = () => T.js("return [Math.round(Math.abs(HSO_STAGE.scene.time + Date.UTC(2000, 0, 1) / 1000 - Date.now() / 1000)), document.body.classList.contains('ng-moved')]");
  for (const k of NONE) {
    await T.view(k); const t0 = await T.js("return HSO_STAGE.scene.time"); await T.js("const e = document.querySelector('.hso-time .ht-slider'); e.value = +e.value - 7200; e.dispatchEvent(new Event('input', { bubbles: true }))"); await wait(400);
    const t1 = await T.js("return HSO_STAGE.scene.time"), s = await T.see(); ok(t0 - t1 > 3600, `${size}, ${k}: the time bar moves the time (${Math.round(t0 - t1)} s)`); bare(s, `${size}, ${k}, the time moved`);
    const name = await T.js("const vis = (e) => e && e.checkVisibility() && e.getBoundingClientRect().width > 0, b = [...document.querySelectorAll('.hso-time .ht-event'), ...document.querySelectorAll('.la-now')].find(vis); if (!b) return ''; const r = b.getBoundingClientRect(), on = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); if (!b.contains(on)) return 'covered'; b.click(); return b.textContent.trim()"); await wait(500);
    const t2 = await T.js("return HSO_STAGE.scene.time"); ok(/now/i.test(name) && Math.abs(t2 - t0) < 30, `${size}, ${k}: "${name}" leads back to the present (${Math.round(t2 - t0)} s from it)`);
    const sun = await T.view("sun"); ok(!/^\w{3} \d+, \d\d:\d\d UTC/.test(sun.text), `${size}: and the Sun's sentence is the present's: ${sun.text.slice(0, 60)}`);
  }
  await done(T, `${size}, the time moved`);
};
CHECKS["a data window"] = async (open) => {
  const T = await present(open, "1440x900"); for (const k of NONE) {
    await T.view(k); await T.js("window.dispatchEvent(new CustomEvent('hso-open', { detail: 'corona' }))"); await wait(700); let s = await T.see(); eq(s.wins.length, 1, `${k}: a window opens`); ok(s.wins[0] && s.wins[0][0] < 70, `${k}: at the left end of the figure, where no panel is: ${s.wins[0]}`); await T.shot(`window-${k}`);
    s = await T.view("sun", 1100); const end = await T.js("const B = document.querySelector('#stage-body').getBoundingClientRect(); return Math.round(document.querySelector('.ng-rows').getBoundingClientRect().right - B.x)"); ok(s.wins[0] && s.wins[0][0] >= end, `then the Sun: it stands beside the lines: ${s.wins[0] && s.wins[0][0]}, they end at ${end}`);
    await T.js("document.querySelector('#stage-wins .fw-bar button').click()"); await wait(500); s = await T.see(); eq(s.wins.length, 0, "and is closed");
  }
  await done(T, "a data window");
};
CHECKS["a quiet lens"] = async (open) => {
  const T = await present(open, "1440x900", { lens: "&lens=aurora" }); eq((await T.see()).lines, 0, "the globe under the lens Aurora has no lines"); for (const k of NONE) {
    bare(await T.view(k), `${k} under a quiet lens`); await T.js(`window.__way = []; [...document.querySelectorAll(".hso-row.rungs [data-rung=leo]")].pop().click()`); await wait(1500); const w = await T.js("const w = window.__way; window.__way = null; return w"), s = await T.see(); eq([s.rung, s.lines], ["leo", 0], `${k}, then the globe: no lines`);
    ok(!w.some(f => f.panel), `and none of them in between: ${w.filter(f => f.panel).length} frames of ${w.length}`);
  }
  await done(T, "a quiet lens");
};
CHECKS["a date in the past"] = async (open) => {
  const T = await open("app.html?t=2024-05-11T06:10:00Z#rung=jupiter", { w: 1440, h: 900, answer: () => null }); await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && HSO_STAGE.scene.cameraCheck())", 60e3); await wait(1500);
  eq(await T.js("return [HSO_STAGE.scene.rung, document.body.className.split(' ').filter(c => /^ng/.test(c)), document.querySelectorAll('.ng-col, .ng-edge, .ng-skip').length, !!document.querySelector('.hso-time'), [...document.querySelectorAll('.hso-jupbox > *')].some(e => e.offsetWidth)]"), ["jupiter", [], 0, true, true], "a date in the past: Jupiter's view with its bar and its card, and nothing of the present's"); await done(T, "a date in the past");
};
const list = Object.fromEntries(Object.entries(CHECKS).filter(([k]) => k.includes(only)));
run(list, (name, e) => { fails++; console.log(`  FAIL ${name}: ${e.message}`); }, 280e3).then((looked) => { console.log(`${passes} checks passed, ${fails} failed${looked ? "" : " (no browser)"}`); process.exit(fails ? 1 : 0); });

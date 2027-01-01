/* Helios Live as a reader meets it: the page itself in headless Chrome (tools/page.js), with every archive refusing, or silent, or answered by this check. No
 * request leaves this computer. What two readers of the page found on 2026-12-25, and what is so since:
 *   - A data window lies over the views' cards, and the page's own notes lie over the window.
 *   - An address with an unknown code, or with a window that has no tab of its own, opens the page and says what it could not read.
 *   - Zooming out from the Sun view to the Interstellar view and in again leads back.
 *   - A window that waits lists what it asked for, says which archive has not answered yet, and stops waiting for a silent one.
 *   - A new window leaves the play button and the time slider in reach. A long name gives way to its bar's buttons.
 *   - At the present a small screen has View, a phone the date too, and the larger ones full screen.
 *   - An iPad opens the past and its data windows without a question, held either way. A phone held upright has the past's views, and is asked before a data window opens.
 *   - A finger reads a figure's values with a tap, zooms across it, and opens a subplot's editor by resting on it. A mouse beside it works as on a computer.
 *   - The loading pill in the bar never lies over a field or a button of the bar, whatever it says. Its list opens on the screen.
 *   - On a phone a camera's window with four networks can be closed. The + of a folded card opens that card alone, and the cards cover none of the view
 *     buttons. At the present a phone, and a window as small, has no such cards, so View has a switch for the sky images and one for the magnetometers. The keyboard's ring on that window comes with the keyboard alone. The oval's note stands clear of the
 *     magnetometers' key. At the present, Cameras puts the southern cameras above the key.
 *   - The Sun view's CME card has a row for each front drawn, with the number the front has on the view.
 *
 *   node tools/live_page_check.js        (without Chrome it says so and passes; $CHROME names another one)
 */
"use strict";
const { run, wait } = require("./page.js");
let passes = 0, fails = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
const near = (v, ref, tol, what) => ok(Math.abs(v - ref) <= tol, `${what}: ${v} for ${ref}`);
const eq = (v, ref, what) => ok(JSON.stringify(v) === JSON.stringify(ref), `${what}: ${JSON.stringify(v)} for ${JSON.stringify(ref)}`);

// (five tabs at once)
const OPEN = { n: 0, line: [] }, CHECKS = new Proxy({}, { set(all, name, f) { all[name] = (open) => f(async (address, o) => {
  if (OPEN.n >= 5) await new Promise((r) => OPEN.line.push(r)); else OPEN.n++;
  const P = await open(address, Object.assign({}, o, { hook: SCENE + (o.hook || "") })), close = P.close; P.close = async () => { await close(); const f = OPEN.line.shift(); if (f) f(); else OPEN.n--; }; return P;
}); return true; } });
/** The page's own view: window.__scene. */
const SCENE = `{ let v; Object.defineProperty(window, "HSOView", { configurable: true, get: () => v, set(f) { v = function (o) { return (window.__scene = f(o)); }; Object.assign(v, f); } }); }`;
const AT = "2024-05-11T06:10:00Z", none = () => null, silent = () => new Promise(() => {}), D = { w: 1440, h: 900 }, HAS = "return !!window.__scene";
/** The texts that the page's canvases draw, with their places: window.__texts, the newest last. */
const TEXTS = `(() => { const P = CanvasRenderingContext2D.prototype, was = P.fillText, all = window.__texts = []; P.fillText = function (s, x, y, ...r) { const m = this.getTransform(), q = this.canvas;
  if (all.length > 40000) all.splice(0, 20000); all.push([String(s), (m.a * x + m.e) * (q.clientWidth || q.width) / q.width, (m.d * y + m.f) * (q.clientHeight || q.height) / q.height, performance.now()]); return was.call(this, s, x, y, ...r); }; })();`;
/** js/hso-live.js's source gives a window what this check says: __give(key, data). */
const GIVE = `(() => { let V; const held = new Map(), of = (k) => { k = String(k); if (!held.has(k)) { const h = {}; h.p = new Promise((r) => { h.r = r; }); held.set(k, h); } return held.get(k); };
  Object.defineProperty(window, "HSO_SOURCE", { configurable: true, get: () => V, set(v) { V = v; v.craft = v.mission = (k) => of(k).p; } });
  const N = 241; window.__set = (c = 4) => ({ t: Float64Array.from({ length: N }, (_, i) => 60 * i), b: Float32Array.from({ length: c * N }, (_, i) => Math.sin(i / 20)), spec: new Uint8Array(32 * N).fill(90), etab: Float32Array.from({ length: 32 }, (_, i) => 10 * 1.3 ** i), eidx: new Uint8Array(N), store: [3, 9], cols: { b: c, f: 14, spec: 32, etab: 32, v: 3, p: 3, n: 1, speed: 1, tp: 1, beta: 1, r: 1 }, ...Object.fromEntries(["v", "p"].map(k => [k, new Float32Array(3 * N).fill(2)])), ...Object.fromEntries(["n", "speed", "tp", "beta", "r"].map(k => [k, new Float32Array(N).fill(3)])), f: Float32Array.from({ length: 14 * N }, (_, i) => 10 ** (3 + i % 14 / 4)) });
  window.__give = (k, x = {}) => of(k).r(Object.assign({ sv: { fgm: __set() }, bu: null, kind: String(k), label: "" }, x)); })();`;
/** Where an element is and what lies on its middle: { x, y, r, b, seen }; null where it is not on the screen. */
const SEEN = `const seen = (q) => { const e = [...document.querySelectorAll(q)].find(x => x.offsetWidth); if (!e) return null; const r = e.getBoundingClientRect(), t = document.elementFromPoint((r.x + r.right) / 2, (r.y + r.bottom) / 2); return { x: r.x, y: r.y, r: r.right, b: r.bottom, seen: !!t && (e.contains(t) || t.contains(e) && !t.matches("canvas")) }; };`;

CHECKS["windows, cards and notes"] = async (open) => {
  for (const [rung, card] of [["interstellar", ".hso-far"], ["sun", ".hso-side"]]) {
    const P = await open(`app.html?t=${AT}&open=omni#rung=${rung}`, { answer: none, ...D });
    ok(await P.until(`return !!document.querySelector(".fw") && !!document.querySelector("${card}") && document.querySelector("${card}").offsetWidth > 0`), `${rung}: the window and the card stand`);
    eq(await P.js(`const c = document.querySelector("${card}").getBoundingClientRect(), w = document.querySelector(".fw"), l = document.querySelector("#stage-wins").getBoundingClientRect(); w.style.left = c.x - l.x - 200 + "px"; w.style.top = c.y - l.y - 60 + "px"; await new Promise(r => requestAnimationFrame(r));
      return !!document.elementFromPoint(c.x + 30, c.y + 20).closest(".fw");`), true, `${rung}: a window moved over its card lies on it`);
    await P.close();
  }
  const P = await open("app.html?t=yesterday&open=omni", { answer: none, ...D }); await P.until(`return !document.querySelector(".hso-toast").hidden`);
  const T = await P.js(`const t = document.querySelector(".hso-toast"), z = (e) => +getComputedStyle(e).zIndex; return [t.textContent, z(t) > z(document.querySelector("#stage-wins"))]`);
  eq(T, ["The time in the address could not be read. This is the default moment.", true], "a time that cannot be read is told, over an open window"); await P.close();
};

CHECKS["addresses"] = async (open) => {
  const go = async (q) => { const P = await open(`app.html?t=${AT}&${q}`, { answer: none, ...D }); await P.until(HAS); await P.until(`return document.querySelectorAll("#stage-wins > :not(.snap-preview, .snap-split)").length > 0 || !document.querySelector(".hso-toast").hidden`, 4e3);
    const v = await P.js(`const t = document.querySelector(".hso-toast"), u = new URL(location.href); return { solo: u.searchParams.get("solo"), open: u.searchParams.get("open"), windows: document.querySelectorAll("#stage-wins > :not(.snap-preview, .snap-split)").length, says: t.hidden ? "" : t.textContent, screen: !!window.__scene }`); await P.close(); return v; };
  for (const k of ["sdo", "corona", "perseverance"]) { const v = await go(`solo=${k}`); eq([v.solo, v.open, v.screen], [null, k, true], `?solo=${k}, a window with no tab of its own: the page opens with it`); eq(v.windows, 1, `${k}: it is there`); }
  { const v = await go("solo=nosuch"); eq([v.solo, v.open, v.windows, v.screen], [null, null, 0, true], "?solo= with a name nobody has: the page opens"); }
  eq((await go("magnetometer=zz9")).says, 'There is no magnetometer with the code "ZZ9".', "a magnetometer nobody has is told");
  eq((await go("magnetometer=thisisnotacodeatall")).says, 'There is no magnetometer with the code "THISISNOTACO…".', "a long one is cut");
};

// An address without a time is the present, with any view that it names. One with a window, whose data the present has not, is the moment named on <body> (Burch 2016),
// and so is the present itself where js/hso-now.js did not load. NOAA refuses all here: the view opens and says so.
CHECKS["an address without a time"] = async (open) => {
  const see = async (address, o = {}) => { const P = await open(address, { answer: none, ...D, ...o }); await P.until(`${HAS} && window.HSO_SOURCE && !document.querySelector("#stage-loading:not([hidden])")?.offsetWidth`); if (o.says) await P.until(`return !document.querySelector(".hso-toast").hidden`, 10e3);
    const v = await P.js(`const q = new URL(location.href).searchParams, s = document.querySelector(".hso-toast"); return { t: q.get("t"), now: HSO_SOURCE.now, off: Math.abs(HSO_SOURCE.at - Date.now()) < 300e3, at: new Date(HSO_SOURCE.at).toISOString().slice(0, 16), rung: window.__scene.rung, open: q.get("open"), gate: !document.querySelector("#la-gate").hidden || !!sessionStorage.getItem("helios-live-small"), says: s.hidden ? "" : s.textContent, words: document.body.innerText }`); v.errors = P.errors.slice(); await P.close(); return v; };
  const is = (v, t, now, rung, what) => eq([v.t, v.now, v.off, v.rung, v.errors], [t, now, now, rung, []], what), OLD = "2015-10-16T13:07";
  { const v = await see("app.html?t=now"); is(v, "now", true, "leo", "?t=now: the present, on the globe"); }
  { const v = await see("app.html"); is(v, "now", true, "leo", "app.html: the present, on the globe"); ok(/NOAA (SWPC )?does not answer|not answer/i.test(v.words), "with NOAA refusing all, the page says that it does not answer"); }
  for (const rung of ["interstellar", "mercury", "sun", "mag"]) is(await see(`app.html#rung=${rung}`), "now", true, rung, `#rung=${rung}: that view at the present`);
  { const v = await see("app.html", { w: 390, h: 844, asks: true }); is(v, "now", true, "leo", "on a phone too"); eq(v.gate, false, "where nothing holds it back"); }
  { const v = await see("app.html?t=yesterday", { says: true }); is(v, "now", true, "leo", "a time that cannot be read"); eq(v.says, "The time in the address could not be read. This is the present.", "is told"); }
  { const v = await see("app.html?open=omni"); is(v, null, false, "mag", "a window without a time"); eq([v.at, v.open], [OLD, "omni"], "at the moment named on the page"); }
  { const v = await see("app.html#crescent=mms2"); is(v, null, false, "mag", "#crescent=mms2, which opens MMS2's window"); eq(v.at, OLD, "at the moment of that crescent"); }
  { const v = await see("app.html?t=2024-05-11T06:10:00Z"); eq([v.at, v.now, v.t], ["2024-05-11T06:10", false, "2024-05-11T06:10:00Z"], "an address with a time opens there"); }
  { const v = await see("app.html", { says: true, hook: `Object.defineProperty(window, "HSO_NOW", { get: () => undefined, set() {} });` }); is(v, "2015-10-16T13:07:02Z", false, "mag", "without js/hso-now.js"); ok(/^The present could not be opened/.test(v.says), `and says why: ${v.says}`); }
};
// The other pages' links into Helios Live: those whose words name what is drawn have a time at which it is
{ const fs = require("fs"), path = require("path"), of = (f) => [...fs.readFileSync(path.join(__dirname, "..", f), "utf8").matchAll(/href="(app\.html[^"]*)"/g)].map(m => m[1]);
  const W = of("worlds.html"), mars = W.filter(u => /rung=mars/.test(u)), jup = W.filter(u => /rung=jupiter/.test(u)), at = (u) => Date.parse((/[?&]t=([^&#]+)/.exec(u) || [])[1]);
  ok(mars.length && mars.every(u => at(u) > Date.UTC(2021, 4, 14) && at(u) < Date.UTC(2025, 11, 6)), `Mars with MAVEN, Tianwen-1 and Perseverance: ${mars}`); ok(jup.length && jup.every(u => at(u) > Date.UTC(2016, 6, 5)), `Jupiter with Juno: ${jup}`); }

// The globe of the wait stands where the view draws the Earth, as large: until 2026-12-28 it stood large in the middle and shrank to its place, as if the page had opened on the LEO view.
CHECKS["the globe of the wait"] = async (open) => {
  const hook = `{ let w; Object.defineProperty(window, "StageWait", { configurable: true, get: () => w, set(f) { w = f; let was = f.leave; Object.defineProperty(f, "leave", { set(g) { was = g; }, get: () => (place) => {
    const c = document.getElementById("stage-wait"), b = c.parentElement.getBoundingClientRect(), r = c.getBoundingClientRect(), e = place(); window.__wait = [c.classList.contains("on") ? [r.x + r.width / 2 - b.x, r.y + r.height / 2 - b.y, r.width / 2.4] : null, e && [e.x, e.y, e.r]]; was(place); } }); } }); }`;
  for (const [at, w, h] of ["", "#view=side", "#rung=leo", "#rung=moon", "#view=3d&rung=l1", "#rung=sun"].map(a => [`?t=${AT}${a}`, ...(/side/.test(a) ? [1000, 1240] : [1440, 900])])) {
    const P = await open(`app.html${at}`, { answer: (u) => (/fonts\./.test(u) ? null : silent()), w, h, hook }); await P.until("return !!window.__wait", 10e3); const [globe, earth] = await P.js("return window.__wait");
    if (/sun/.test(at)) eq([globe, earth], [null, null], "the Sun view waits without the Earth");
    else ok(globe && earth && globe.every((v, i) => Math.abs(v - earth[i]) < 1), `app.html${at}, ${w} by ${h}: the globe of the wait [x, y, radius] ${globe} for the view's Earth ${earth}`);
    await P.close();
  }
};

CHECKS["out from the Sun view and in again"] = async (open) => {
  const P = await open(`app.html?t=${AT}#rung=sun`, { answer: none, ...D }); await P.until(HAS); await wait(1500);
  const wheel = async (dy, end) => { for (let n = 0; n < 10; n++) { for (let i = 0; i < 10; i++) { await P.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 650, y: 470, deltaX: 0, deltaY: dy }); await wait(20); } await wait(900); if (await P.js("return window.__scene.rung") === end) return true; } return false; };
  ok(await wheel(120, "interstellar"), "zooming out from the Sun view leads to the Interstellar view"); await wait(1500);
  ok(await wheel(-120, "sun"), "zooming in again, the pointer where it was, leads back to the Sun view"); eq(P.errors, [], "without an error"); await P.close();
};

/** When the window's card came, and when it first named the silent archive (ms of the page's clock; this check meets a silent page only once it has settled). */
const HEARD = `{ const T = window.__card = {}; setInterval(() => { const c = document.querySelector(".fw .ld-card"); if (!c) return; T.came = T.came || performance.now(); if (/CDAWeb has not answered yet/.test(c.innerText)) T.said = T.said || performance.now(); else if (T.said) T.unsaid = T.unsaid || performance.now(); }, 100); }`;
CHECKS["a silent archive"] = async (open) => {
  const P = await open(`app.html?t=${AT}&open=thd`, { answer: silent, ...D, hook: HEARD }), t0 = Date.now(), card = `(document.querySelector(".fw .panel-loading") || {}).innerText || ""`;
  ok(await P.until(`return !!document.querySelector(".fw .ld-card")`), "the window waits, and shows a card");
  const list = await P.until(`const l = [...document.querySelectorAll(".fw .ld-card li span")].map(x => x.textContent); return l.length && l`, 10e3); ok(list && list.some(x => /THEMIS-D/.test(x)) && list.every(x => !/OMNI/.test(x)), `it lists what this window asked for: ${JSON.stringify(list)}`);
  const said = await P.until(`return /CDAWeb has not answered yet\\. The figure will open once/.test(${card})`, 40e3), after = await P.js("return (window.__card.said - window.__card.came) / 1000");   // (its requests stand in line behind the view's own, which are given up after 20 s)
  ok(said && after < 13, `then it says that CDAWeb has not answered yet, ${after} s after it opened: ${await P.js(`return ${card}`)}`);
  const late = await P.js(`return [...document.querySelectorAll(".fw .ld-card li span")].map(x => x.textContent)`); ok(late.length && late.every(x => /^THEMIS-D/.test(x)) && !/sscweb/i.test(await P.js(`return ${card}`)), `and lists nothing that the view asked for: ${late}`);
  ok(await P.until(`return /because CDAWeb did not deliver them/.test(document.querySelector(".fw").innerText)`, 75e3), "and stops waiting: the figure says what CDAWeb did not deliver"); ok(await P.js(`return !!document.querySelector(".fw .fw-ask")`), "and can be asked for again"); const s = (Date.now() - t0) / 1000; ok(s < 70, `within ${s.toFixed(0)} s of the window's opening`); eq(await P.js("return window.__card.unsaid || 0"), 0, "what it said of the archive stood until then"); await P.close();
};

CHECKS["what was refused is asked for again"] = async (open) => {
  let asked = []; const P = await open(`app.html?t=${AT}`, { answer: (u) => { asked.push(u); return null; }, ...D }); await P.until(HAS);
  ok(await P.until(`const b = document.querySelector(".hso-again"); return b && !b.hidden && b.textContent === "Ask again"`, 40e3), `with the wind and the spacecraft's positions missing, the button under the view asks for both: ${await P.js(`return (document.querySelector(".hso-again") || {}).textContent`)}`);
  await P.until(`return !HSO_SOURCE.tasks().some(x => x[1] === "loading")`, 40e3); const mec = await P.js(`return (HSO_SOURCE.tasks().find(x => /MEC/.test(x[0])) || [])[1]`); eq(mec, "error", "the MMS ephemeris that was refused is listed as failed, not as empty");
  ok(await P.js(`return HSO_SOURCE.tasks().some(x => /^MMS positions \\(SSCWeb\\)/.test(x[0]))`), "and the positions that stand in for it have a line of their own");
  asked = []; await P.click(".hso-again"); await wait(6000);
  for (const [name, re] of [["OMNI", /OMNI_HRO/], ["the MMS positions", /MEC_SRVY/], ["SSCWeb's spacecraft", /sscweb/i]]) ok(asked.some(u => re.test(decodeURIComponent(u))), `it asks for ${name} again`);
  await P.close();
};

CHECKS["a small screen's question"] = async (open) => {
  const GATE = `const g = document.querySelector("#la-gate"); return [!g.hidden, document.querySelectorAll(".fw").length, g.hidden ? "" : document.querySelector("#la-gate-h").textContent, [...g.querySelectorAll(".btn")].filter(b => b.offsetWidth).map(b => b.textContent)]`;
  for (const [w, h] of [[744, 1050], [820, 1090], [1133, 660], [700, 540]]) {     // iPads, held either way
    const P = await open(`app.html?t=${AT}&open=idx`, { answer: none, asks: true, w, h }); ok(await P.until(`return document.querySelectorAll(".fw").length === 1`), `${w} × ${h}: a past moment and its data window open without a question`);
    eq((await P.js(GATE))[0], false, `${w} × ${h}: no question lies over them`); const f = await P.js(`const r = document.querySelector(".fw").getBoundingClientRect(); return r.x >= 0 && r.right <= innerWidth && r.y >= 0 && r.bottom <= innerHeight`); ok(f, `${w} × ${h}: the window is whole on the screen`); await P.close();
  }
  const P = await open(`app.html?t=${AT}&open=idx`, { answer: none, asks: true, w: 390, h: 700 }), ASKED = [true, 0, "Data windows are built for a larger screen", ["Stay in the view", "Open it anyway"]]; await P.until(HAS); await P.until(`return !document.querySelector("#la-gate").hidden`);
  eq(await P.js(GATE), ASKED, "a phone held upright has the view of a past moment, and is asked before a data window opens");
  await P.click("#la-gate-stay"); eq((await P.js(GATE)).slice(0, 2), [false, 0], "“Stay in the view” leaves the view without the window"); ok(await P.js(HAS), "and the view stands");
  await P.js(`window.dispatchEvent(new CustomEvent("hso-open", { detail: "corona" }))`); eq(await P.js(GATE), ASKED, "the next window asks again");
  await P.click("#la-gate-go"); eq((await P.js(GATE)).slice(0, 2), [false, 1], "“Open it anyway” opens it"); eq(await P.js(`return [sessionStorage.getItem("helios-live-small"), HSO_ASK(() => {})]`), ["1", false], "and the question is not put again in this visit"); await P.close();
  const L = await open(`app.html?t=${AT}`, { answer: none, asks: true, w: 844, h: 340 }); await L.until(`return !document.querySelector("#la-gate").hidden`);
  eq(await L.js(GATE), [true, 0, "Helios Live is built for a larger screen", ["See the present", "Open it anyway", "Back to the Helios site"]], "a phone on its side is asked before the past opens");
  ok(await L.js(`return [...document.querySelectorAll("#la-gate .btn")].filter(b => b.offsetWidth).every(b => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })`), "and its buttons are on the screen"); await L.close();
};

CHECKS["a finger on a data window"] = async (open) => {
  const P = await open(`app.html?t=${AT}`, { answer: none, hook: GIVE, w: 820, h: 1090 }); await P.until(HAS);
  await P.send("Emulation.setDeviceMetricsOverride", { width: 820, height: 1090, deviceScaleFactor: 1, mobile: true }); await P.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await P.js(`location.search = "?t=${AT}&open=tha"`).catch(() => {}); await wait(1500); await P.until(`return document.querySelectorAll(".fw").length === 1`); await P.js(`__give("tha");`); await wait(1200);
  const touch = (type, x, y) => P.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] }), tap = async (x, y, ms = 60) => { await touch("touchStart", x, y); await wait(ms); await touch("touchEnd"); await wait(250); };
  const read = () => P.js(`const c = document.querySelector(".fw .fw-over"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n`), box = await P.js(`const r = document.querySelector(".fw .fw-over").getBoundingClientRect(); return [r.x, r.y, r.width, r.height]`), range = () => P.js(`return document.querySelector(".fw .fw-rb").textContent`);
  eq(await P.js(`return matchMedia("(pointer: coarse)").matches`), true, "the page is told of a finger"); const clear = await read(), x = box[0] + box[2] / 2, y = box[1] + box[3] / 3;
  await tap(x, y); const held = await read(); ok(held > clear + 100, `a tap on a figure reads its values, and they stay: ${held} points drawn, ${clear} before`); eq(await range(), "±30m", "and the time range stands");
  await P.mouse(x + 30, y); await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 810, y: 1000 }); await wait(250); near(await read(), clear, 40, "a mouse on the same screen takes them along when it leaves, as on a computer");
  await tap(x, y, 750); ok(await P.js(`return !!document.querySelector(".sp-ed")`), "a finger that rests on a subplot opens its editor"); await P.js(`document.querySelector(".sp-x").click()`);
  await touch("touchStart", x - 80, y); for (let i = 1; i <= 8; i++) { await touch("touchMove", x - 80 + 20 * i, y); await wait(20); } await touch("touchEnd"); await wait(400); ok((await range()) !== "±30m", `a finger across the figure zooms: ${await range()}`); eq(await P.js(`return !!document.querySelector(".sp-ed")`), false, "and opens no editor");
  const small = await P.js(`return [...document.querySelectorAll(".fw-bar button")].filter(b => b.offsetWidth).filter(b => { const r = b.getBoundingClientRect(), x = (r.x + r.right) / 2, y = (r.y + r.bottom) / 2, mine = (dx, dy) => { const o = document.elementFromPoint(x + dx, y + dy); return o === b || b.contains(o); }; return ![[-17, 0], [17, 0], [0, -17], [0, 17]].every(([a, c]) => mine(a, c)); }).map(b => b.className)`); eq(small, [], "every button of its bar has a finger's width"); await P.close();
};

CHECKS["a new window and the time bar"] = async (open) => {
  for (const [w, h] of [[1440, 900], [1280, 720], [390, 844]]) {
    const P = await open(`app.html?t=${AT}&open=psp,idx`, { answer: none, hook: GIVE, w, h }); await P.until(`return document.querySelectorAll(".fw").length === 2`); await P.js(`__give("psp"); __give("idx");`); await wait(800);
    const v = await P.js(`${SEEN} const b = [...document.querySelectorAll(".fw")].map(f => { const r = f.getBoundingClientRect(), k = f.querySelector(".fw-range").getBoundingClientRect(), n = f.querySelector(".fw-pb").getBoundingClientRect(); return [Math.round(r.bottom), Math.round(r.height), k.right <= r.right - 4 && n.right <= k.left]; }); return { b, play: seen(".ht-play"), slider: seen(".ht-slider"), bar: document.querySelector(".hso-time").getBoundingClientRect().top }`);
    ok(v.play && v.play.seen && v.slider && v.slider.seen, `${w} × ${h}: with two windows open the play button and the slider can be pressed: ${JSON.stringify([v.play, v.slider])}`);
    ok(v.b.every(([foot, tall]) => foot <= v.bar && tall >= 400), `${w} × ${h}: the windows end above the bar (${v.bar}) and are tall enough: ${JSON.stringify(v.b)}`);
    ok(v.b.every(x => x[2]), `${w} × ${h}: a long name gives way, and the range at the other end of the title bar is whole`); await P.close();
  }
};

CHECKS["the Planets list beside a window"] = async (open) => {
  for (const [w, h] of [[1280, 560], [1440, 900]]) {
    const P = await open(`app.html?t=${AT}&open=psp`, { answer: none, hook: GIVE, w, h }); await P.until(`return !!document.querySelector(".fw")`); await P.js(`__give("psp")`); await wait(600);
    const bar = () => P.js(`const f = document.querySelector(".fw"), r = f.querySelector(".fw-bar").getBoundingClientRect(), n = []; for (let x = r.left + 4; x < r.right - 4; x += 12) for (const y of [r.top + 5, (r.top + r.bottom) / 2, r.bottom - 5]) if (!f.contains(document.elementFromPoint(x, y))) n.push([x, y].map(Math.round)); return n.length`);
    eq(await bar(), 0, `${w} × ${h}: the window's bar is whole`); await P.js(`document.querySelector(".hp-pill").click()`); await wait(200); eq([await bar(), await P.js(`return !document.querySelector(".hp-menu").hidden`)], [0, true], `${w} × ${h}: and with the list of planets open no button of the views lies over it`); await P.close();
  }
};

CHECKS["windows closed by the keyboard"] = async (open) => {
  const P = await open(`app.html?t=${AT}&open=psp,idx`, { answer: none, hook: GIVE, ...D }); await P.until(`return document.querySelectorAll(".fw").length === 2`); await P.js(`__give("psp"); __give("idx");`); await wait(600);
  const at = () => P.js(`const a = document.activeElement, w = a.closest(".fw"); return [a === document.body ? "nowhere" : a.getAttribute("aria-label") || a.textContent.trim(), [...document.querySelectorAll(".fw")].filter(f => !f.hidden).length, !w || !w.hidden]`), enter = async () => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined }); await wait(200); };
  await P.js(`[...document.querySelectorAll(".fw")].pop().querySelector(".tl-m").focus()`); await enter(); const m = await at(); ok(/^Restore the .* window$/.test(m[0]) && m[1] === 1, `minimized, the keyboard stands on its button in the dock: ${m}`); await enter(); eq(await at(), ["Minimize", 2, true], "Enter there brings it back, and the keyboard with it");
  await P.js(`[...document.querySelectorAll(".fw")].pop().querySelector(".tl-c").focus()`); await enter(); eq(await at(), ["Close", 1, true], "one closed: the keyboard goes on to the other"); await enter(); eq(await at(), [await P.js(`return document.querySelector(".hso-row.rungs .on").textContent.trim()`), 0, true], "both closed: on to the button of the view"); await P.close();
};

CHECKS["names beside many lines"] = async (open) => {
  const P = await open(`app.html?t=${AT}&open=sta`, { answer: none, hook: TEXTS + GIVE, ...D }); await P.until(`return !!document.querySelector(".fw")`);
  await P.js(`const N = 14; __give("sta", { sv: Object.fromEntries(["fgm", "dis", "stx", "het", "hfr", "lfr"].map(k => [k, __set()])), relabel: { stHet: { lines: Array.from({ length: N }, (_, j) => ({ ds: "het", name: "f", c: j, color: "#001af2", label: (10 + j) + " MeV" })) } } });`); await P.until(`return __texts.some(t => /MeV/.test(t[0]))`, 8e3); await wait(500);
  const [L, tops] = await P.js(`const last = new Map(), tops = new Map(); for (const [s, x, y] of __texts) if (/^\\d+ MeV$/.test(s)) last.set(s, [x, y]); else if (/^\\([a-j]\\)$/.test(s)) tops.set(s, y - 9); return [[...last], [...tops.values()].sort((p, q) => p - q)]`);
  eq(L.length, 14, "all 14 lines of a row have their names"); const near = L.flatMap(([p, a], i) => L.slice(i + 1).filter(([, b]) => Math.abs(a[0] - b[0]) < 20 && Math.abs(a[1] - b[1]) < 6).map(([q]) => `${p} on ${q}`)); eq(near, [], "and none lies on another");
  const ys = L.map(([, a]) => a[1]), top = Math.max(...tops.filter(y => y <= (Math.min(...ys) + Math.max(...ys)) / 2)), foot = Math.min(...tops.filter(y => y > top)); ok(tops.length > 5 && Math.min(...ys) >= top && Math.max(...ys) <= foot, `nor on the next row: ${[Math.min(...ys), Math.max(...ys)].map(Math.round)} within ${[top, foot].map(Math.round)}`); await P.close();
};

CHECKS["a planet's name at the edge of the Sun view"] = async (open) => {
  const P = await open("app.html?t=2011-11-23T12:00:00Z#rung=sun", { answer: none, hook: TEXTS, ...D }); await P.until(HAS);
  const name = `(() => { const t = __texts.filter(t => /Jupiter/.test(t[0]) && performance.now() - t[3] < 1500).pop(); return t && t.slice(1, 3); })()`, redraw = `for (let i = 0; i < 8; i++) { window.__scene.redraw(); await new Promise(r => setTimeout(r, 150)); }`;
  await P.js(redraw); const at = await P.js(`return ${name}`); ok(at, "Jupiter, outside the view, has its name at the edge"); if (!at) return P.close();
  await P.js(`const o = document.querySelector("#stage-body canvas").getBoundingClientRect(); for (const [t, h] of [[${at[1]} - 204, 200], [${at[1]} + 5, 200]]) { const e = document.createElement("div"); e.className = "stand-in"; e.style.cssText = "position:fixed;z-index:3;right:0;width:" + (innerWidth - o.x - ${at[0]} + 150) + "px;height:" + h + "px;top:" + (o.y + t) + "px"; document.querySelector("#stage-body").append(e); } ${redraw}`);
  const now = await P.js(`return ${name}`), gap = now && Math.abs(now[1] - at[1]) < 6 && now[0] > at[0] - 150; ok(!gap, `with two cards 9 px apart there, it does not stand in the gap between them: ${JSON.stringify([at, now])}`); await P.close();
};

CHECKS["the CMEs on the Sun view and their list"] = async (open) => {
  // three CMEs made up in DONKI's shape, and one that has no direction: it is not drawn
  const cme = (day, h, latitude, longitude, speed) => ({ activityID: `2024-05-${day}T${h}:00:00-CME-001`, startTime: `2024-05-${day}T${h}:00Z`, sourceLocation: "S18W10", instruments: [{ displayName: "SOHO: LASCO/C2" }],
    cmeAnalyses: [{ time21_5: `2024-05-${day}T${+h + 3}:00Z`, latitude, longitude, halfAngle: 40, speed, isMostAccurate: true, submissionTime: `2024-05-${day}T${+h + 5}:00Z` }] });
  const some = [cme("09", 12, -7, 9, 800), cme("10", 10, 12, -60, 900), cme("10", 12, 3, 120, 700), cme("10", 14, null, null, 600)], asked = [];
  const P = await open(`app.html?t=${AT}#rung=sun`, { answer: (url) => { if (!/DONKI\/WS\/get\//.test(url)) return null; asked.push(url); return { body: JSON.stringify(/CME\?startDate=2024-05-01/.test(url) ? some : []) }; }, hook: TEXTS, ...D });
  await P.until(HAS); const drawn = await P.until("const f = __scene.cmeInfo().fronts; return f.length ? f.map(x => [String(x.no), x.id]) : null", 15e3);
  eq(drawn && drawn.map(x => x[1]).sort(), some.slice(0, 3).map(c => c.activityID), `three fronts are drawn: ${asked.join(" ")}`);
  const rows = `return [...document.querySelectorAll(".hso-side .cme-list:not([hidden]) .cme-row")].map(b => [b.querySelector("i").textContent, b.dataset.cme, b.offsetHeight > 0])`;
  eq(await P.until(`const r = (() => { ${rows} })(); return r.length ? r : null`, 3e3), drawn && drawn.map(x => [...x, true]), "the list has a row for each of them, with its number");
  await P.js("for (let i = 0; i < 4; i++) { __scene.redraw(); await new Promise(r => setTimeout(r, 60)); }"); const on = await P.js("return __texts.filter(t => /^\\d$/.test(t[0]) && performance.now() - t[3] < 1000).map(t => t[0])");
  ok(drawn && drawn.every(x => on.includes(x[0])), `the same numbers are on the view: ${[...new Set(on)]}`);
  if (drawn) { await P.js(`document.querySelector('.cme-row[data-cme="${drawn[1][1]}"]')?.click()`); eq(await P.js("return [...document.querySelectorAll('.cme-row[aria-expanded=true]')].map(b => b.dataset.cme)"), [drawn[1][1]], "a click opens that one"); }
  eq(P.errors, [], "no error in the page"); await P.close();
};

CHECKS["the present on small screens"] = async (open) => {
  for (const [w, h, full, phone] of [[390, 844, false, true], [320, 640, false, true], [844, 390, true, false], [820, 1180, true, false], [768, 1024, true, false]]) {
    const P = await open("app.html?t=now", { answer: none, w, h }), at = `${w} × ${h}`; await P.until(`return !!window.__scene && document.body.classList.contains("ng")`); await wait(800);
    const v = await P.js(`${SEEN} return { view: seen(".hv-btn"), full: seen(".stage-fs"), when: seen("#live-when"), load: seen(".la-go"), wide: document.documentElement.scrollWidth }`);
    ok(v.view && v.view.seen && v.view.r <= w, `${at}: the button Lens is there: ${JSON.stringify(v.view)}`); eq(!!(v.full && v.full.seen), full, `${at}: full screen, where it fits`); eq(v.wide, w, `${at}: nothing runs past the screen`);
    await P.click(".hv-btn"); await wait(300); const p = await P.js(`const r = document.querySelector(".hv-panel").getBoundingClientRect(); return [r.width > 200, r.x >= 0, r.right <= innerWidth, r.bottom <= innerHeight, /own panel, Aurora/.test(document.querySelector(".hv-panel").innerText)]`);
    eq(p, [true, true, true, true, false], `${at}: it opens on the screen, and names no card that is not there`); await P.click(".hv-btn");
    if (phone) {
      ok(v.when && v.when.seen && !v.load, `${at}: the date waits behind one button: ${JSON.stringify(v.when)}`); await P.click("#live-when"); await wait(200);
      const u = await P.js(`${SEEN} return ["#live-event", "#live-day", "#live-time", ".la-go", ".la-now", "#la-about-btn"].map(q => { const s = seen(q); return !!s && s.seen && s.x >= 0 && s.r <= innerWidth && s.b <= document.querySelector("#la-bar").getBoundingClientRect().bottom; })`);
      eq(u, u.map(() => true), `${at}: which opens the fields and Load`); eq(await P.js(`return document.querySelector("#live-when").getAttribute("aria-expanded")`), "true", `${at}: and says so`);
      await P.click("#live-when"); await wait(100); eq(await P.js(`${SEEN} return seen(".la-go")`), null, `${at}: pressed again, it closes them`);
    } else ok(!v.when && v.load && v.load.seen, `${at}: the date stands in the bar`);
    eq(P.errors, [], `${at}: no error`); await P.close();
  }
};

CHECKS["the loading pill in the bar"] = async (open) => {
  const some = (n, what) => Array.from({ length: n }, (_, i) => [`Source ${i + 1}`, what]), at = { loading: { tasks: some(14, "loading"), bytes: 0 }, failed: { tasks: some(12, "error"), bytes: 123.4e6 }, "not whole": { tasks: some(3, "ok"), bytes: 123.4e6, short: "NASA's archives sent no positions." }, "all in": { tasks: some(9, "ok"), bytes: 123.4e6 } };
  const P = await open(`app.html?t=${AT}`, { answer: (u) => (/fonts\.g/.test(u) ? null : silent()), w: 390, h: 844 }); await P.until(HAS);
  for (const [w, h, hand] of [[320, 640], [390, 844], [430, 932], [700, 900], [701, 900], [768, 1024], [844, 390], [861, 700], [940, 700], [941, 700], [1000, 700], [1024, 700], [1080, 700], [1081, 700], [1100, 700], [1120, 700], [1140, 700], [1160, 700], [1200, 700], [1440, 900], [1024, 768, 1], [1081, 760, 1], [1100, 760, 1], [1133, 744, 1], [1180, 820, 1], [1241, 900, 1]]) {
    await P.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: !!hand, screenWidth: w, screenHeight: h }); await P.send("Emulation.setTouchEmulationEnabled", { enabled: !!hand, maxTouchPoints: hand ? 5 : 1 }); await wait(150); const at0 = [];
    for (const [k, detail] of Object.entries(at)) {
      const v = await P.js(`window.dispatchEvent(new CustomEvent("hso-live", { detail: ${JSON.stringify(detail)} })); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const bar = document.querySelector("#la-bar"), pill = document.querySelector("#la-status"), p = pill.getBoundingClientRect(), all = [...bar.querySelectorAll("a, select, input:not(#live-date), button")].filter(e => e !== pill && e.offsetWidth);
        const under = (e) => { const r = e.getBoundingClientRect(); return Math.min(r.right, p.right) - Math.max(r.left, p.left) > 0.5 && Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top) > 0.5; };
        const reached = (e) => { const r = e.getBoundingClientRect(), t = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return !!t && (e.contains(t) || t.contains(e) || (e.id === "live-cal" && t.id === "live-date")); }, name = (e) => e.id || e.className;   // (to a finger the calendar's button is the device's own field, which lies over it)
        const out = (e) => { const r = e.getBoundingClientRect(); return r.left < -0.5 || r.right > innerWidth + 0.5; };   // (About the data ended past the window from 1081 px on, 2026-12-31)
        return { n: all.length, under: all.filter(under).map(name), away: all.filter(e => !reached(e)).map(name), out: all.filter(out).map(name), at: [...bar.querySelectorAll("#live-event, .la-go")].map(e => Math.round(e.getBoundingClientRect().left)), cut: pill.scrollWidth > pill.clientWidth + 1, on: reached(pill) && p.left >= 0 && p.right <= innerWidth }`);
      at0.push(v.at.join()); delete v.at; eq(v, { n: v.n, under: [], away: [], out: [], cut: false, on: true }, `${w} px${hand ? ", touch" : ""}, ${k}: the pill covers nothing in the bar, and every control is whole`); ok(v.n >= 7, `${w} px: the bar has its fields: ${v.n}`);
    }
    if (w > 1080) eq(new Set(at0).size, 1, `${w} px${hand ? ", touch" : ""}: the fields stay where they are whatever the pill says: ${at0.join(" | ")}`);
    await P.click("#la-status"); await wait(100); eq(await P.js(`const r = document.querySelector("#la-tasks").getBoundingClientRect(); return [r.width > 200, r.left >= 0, r.right <= innerWidth, r.bottom <= innerHeight, document.querySelector("#la-status").getAttribute("aria-expanded")]`), [true, true, true, true, "true"], `${w} px: a tap opens its list on the screen`);
    await P.click("#la-status");
  }
  eq(P.errors, [], "no error"); await P.close();
};

CHECKS["the sky images and the magnetometers on a phone at the present"] = async (open) => {
  const T = `const g = document.querySelector(".hv-phone"), seen = (e) => !!e && e.getClientRects().length > 0, lit = (k) => [...document.querySelectorAll(".hv-phone [data-" + k + "]")].filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.textContent).join(); return `;
  const now = async (w, h, o = {}) => { const P = await open("app.html?t=now", { answer: none, w, h, ...o }); await P.until(`return !!window.__scene && document.body.classList.contains("ng-leo") && !!document.querySelector(".hv-btn")`); await wait(500); await P.click(".hv-btn"); await wait(200); return P; };
  for (const [w, h] of [[390, 844], [320, 640], [844, 390]]) {
    const P = await now(w, h), at = `${w} × ${h}`;
    eq(await P.js(`${T} [seen(g), [...g.querySelectorAll(".hv-h, button")].filter(seen).map(e => e.textContent), lit("sky"), lit("ground"), __scene.ground.on]`),
      [true, ["Sky images", "All", "White light", "Color", "Red line"], "All", "Off", false], `${at}: the panel Lens has the settings of the aurora, the sky at All and the magnetometers off`);
    const cut = `${T} [...g.querySelectorAll("button, p")].filter(seen).filter(e => { const p = document.querySelector(".hv-panel").getBoundingClientRect(), r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth || r.left < p.left || r.right > p.right; }).map(e => e.textContent)`; eq(await P.js(cut), [], `${at}: every word fits`);
    await P.js(`document.querySelector('.hv-panel [data-layer="weather"]').click()`); await wait(200); eq(await P.js(cut), [], `${at}: and those of the weather's choices, which show with it`); await P.js(`document.querySelector('.hv-also [data-layer="weather"]').click()`);
    await P.js(`document.querySelector('.hv-also [data-layer="magnetometers"]').scrollIntoView({ block: "center" })`); ok(await P.click('.hv-also [data-layer="magnetometers"]') && await P.until(`return __scene.ground.on`, 3e3), `${at}: their button under Also show switches the magnetometers on`);
    ok(await P.until(`return /INTERMAGNET/.test(document.querySelector(".hv-mag-cap").textContent)`, 5e3), `${at}: and names whose data they are`);
    await P.js(`document.querySelector('.hv-phone [data-sky="red"]').scrollIntoView({ block: "center" })`); await P.click('.hv-phone [data-sky="red"]'); eq(await P.js(`${T} [lit("sky"), lit("ground"), JSON.parse(localStorage.getItem("helios-live-view")).sky]`), ["Red line", "On", "red"], `${at}: the red line is picked, and kept for the next visit`);
    await P.js(`document.querySelector('.hv-also [data-layer="magnetometers"]').scrollIntoView({ block: "center" })`); await P.click('.hv-also [data-layer="magnetometers"]'); eq(await P.js(`${T} [lit("ground"), __scene.ground.on, document.querySelector(".hv-mag-cap").textContent]`), ["Off", false, "Magnetometer stations: the change from a quiet day."], `${at}: pressed again, it switches them off`);
    await P.js(`__scene.setRung("mag")`); await wait(300); eq(await P.js(`${T} seen(g)`), false, `${at}: not on another view`); eq(P.errors, [], `${at}: no error`); await P.close();
  }
  // the images switched off on the card of a past moment: no line is lit, and one that is picked brings them back
  { const P = await now(390, 844, { hook: `if (!localStorage.getItem("helios-live-view")) localStorage.setItem("helios-live-view", '{"aurora":"oval","sky":"white","skyLight":true}');` }); eq(await P.js(`${T} lit("sky")`), "", "with the sky images off no line is lit");
    await P.click('.hv-phone [data-sky="all"]'); eq(await P.js(`${T} [lit("sky"), JSON.parse(localStorage.getItem("helios-live-view")).aurora]`), ["All", "both"], "a line that is picked brings the images back beside the oval"); await P.close(); }
  // a low window of a desktop has the layout of a phone on its side: no cards, so the switches
  { const P = await now(1000, 540); eq(await P.js(`${T} [seen(g), seen(document.querySelector(".hs-ground")), seen(document.querySelector(".hs-aurora"))]`), [true, false, false], "1000 × 540: the switches, since the cards are not there"); await P.close(); }
  // nowhere else: a tablet and a wide screen at the present, and a phone at a past moment, which has the cards
  for (const [w, h] of [[820, 1180], [1440, 900]]) { const P = await now(w, h); eq(await P.js(`${T} seen(g)`), w < 900, `${w} × ${h}: ${w < 900 ? "an upright tablet has them too, for want of the cards" : "with the cards beside the globe View has none of them"}`); await P.close(); }
  { const P = await open(`app.html?t=${AT}#rung=leo`, { answer: none, w: 390, h: 844 }); await P.until(HAS); await wait(400); eq(await P.js(`return [document.querySelectorAll(".hv-phone").length, document.querySelectorAll(".hs-ground, .hs-aurora").length]`), [0, 2], "a past moment on a phone: the cards, and View as it was"); await P.close(); }
};

CHECKS["a camera's window on a phone"] = async (open) => {
  for (const [w, h] of [[360, 780], [390, 844], [844, 390]]) {
    const P = await open("app.html?t=2026-02-17T04:10:00Z#rung=leo", { answer: none, w, h }), at = `${w} × ${h}`; await P.until(HAS);
    for (const [code, nets] of [["fsmi", 4], ["gill", 4], ["atha", 3]]) {
      await P.js(`__scene.openStation("${code}")`); await P.until(`return document.querySelectorAll(".kw .kw-chip").length === ${nets}`, 5e3);
      const v = await P.js(`const w = document.querySelector(".kw"), W = w.getBoundingClientRect(), r = (q) => w.querySelector(q).getBoundingClientRect(), x = r(".kw-x"), b = r(".kw-t b"), t = document.elementFromPoint(x.x + x.width / 2, x.y + x.height / 2), on = (e) => { const q = e.getBoundingClientRect(); return b.right > q.left && b.left < q.right && b.bottom > q.top && b.top < q.bottom; };
        return { x: x.left >= W.left && x.right <= W.right && !!t && t.classList.contains("kw-x"), name: ![...w.querySelectorAll(".kw-chip, .kw-night, .kw-re")].some(on), all: [...w.querySelectorAll(".kw-h > *")].every(e => { const q = e.getBoundingClientRect(); return q.left >= W.left && q.right <= W.right; }) }`);
      eq(v, { x: true, name: true, all: true }, `${at}, ${code.toUpperCase()} with ${nets} networks: × can be pressed, no button lies on the station's name, and all of the title bar is in the window`);
      await P.click(".kw .kw-x"); await wait(150); eq(await P.js(`return document.querySelectorAll(".kw").length`), 0, `${at}, ${code.toUpperCase()}: × closes it`); await P.js(`document.querySelectorAll(".kw .kw-x").forEach(x => x.click())`);
    }
    await P.close();
  }
};

CHECKS["the ring on a camera's window"] = async (open) => {
  const ring = `const w = document.querySelector(".kw"); return !!w && w === document.activeElement && getComputedStyle(w).outlineStyle !== "none"`, there = `return !!document.querySelector(".kw")`;
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const P = await open("app.html?t=2026-02-17T04:10:00Z#rung=leo", { answer: none, w, h }), at = `${w} × ${h}`; await P.until(HAS); await P.until(`return !!(__scene.stationMarks || []).length`, 5e3);
    const [x, y] = await P.js(`const c = [...document.querySelectorAll("canvas")].find(c => c.offsetWidth > 300 && c.offsetHeight > 300).getBoundingClientRect(), m = __scene.stationMarks.find(m => m.code === "fsmi"); return [c.left + m.x, c.top + m.y]`);
    await P.mouse(x, y); await P.until(there, 5e3); await wait(150); eq([await P.js(there), await P.js(ring)], [true, false], `${at}: a click on a camera opens its window without the keyboard's ring`);
    eq(await P.js(`return document.querySelector(".kw") === document.activeElement`), true, `${at}: and Escape will close it`); await P.close();
  }
  const P = await open("app.html?t=2026-02-17T04:10:00Z#rung=leo", { answer: none, ...D }); await P.until(HAS); await P.until(`return !!document.querySelector('[data-station="fsmi"]')`, 5e3);
  await P.js(`const b = document.querySelector('[data-station="fsmi"]'); b.closest("details").open = true; b.focus(); b.click()`); await wait(150); eq(await P.js(ring), true, "opened by the keyboard from the list of stations, it has the ring"); await P.close();
};

CHECKS["the folded cards of the LEO view"] = async (open) => {
  const cards = `return Object.fromEntries([...document.querySelectorAll(".hs-card")].filter(c => c.offsetParent).map(c => [c.dataset.key, c.classList.contains("min") ? "folded" : "open"]))`;
  const hidden = `return [...document.querySelectorAll(".hso-row.rungs button")].filter(b => b.offsetParent && b.offsetWidth).filter(b => { const r = b.getBoundingClientRect(); return [0.1, 0.5, 0.9].some(f => { const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height * f); return !t || !b.contains(t); }); }).map(b => b.textContent.trim())`;
  for (const [w, h] of [[390, 844], [360, 780], [820, 1180]]) {
    const P = await open(`app.html?t=${AT}#rung=leo`, { answer: none, w, h }), at = `${w} × ${h}`; await P.until(HAS); await wait(500); const IO = w < 700 ? {} : { iono: "folded" };   // (on a phone the ionosphere is in View)
    // (the sky's and the airports' lines say "loading" for half a second. Then the Aurora card is a line higher, and a click aimed before that misses)
    ok(await P.until(`return !/loading/.test(document.querySelector(".hs-aurora").textContent)`, 15e3), `${at}: the Aurora card has its answers`); await wait(100);
    eq(await P.js(cards), { weather: "folded", ...IO, ground: "folded", aurora: "folded" }, `${at}: the cards start folded`);
    await P.click('[data-min="auroraMin"]'); eq(await P.js(cards), { weather: "folded", ...IO, ground: "folded", aurora: "open" }, `${at}: + on the Aurora card opens that card alone`); eq(await P.js(hidden), [], `${at}: it covers none of the view buttons`);
    await P.click('[data-min="groundMin"]'); eq(await P.js(cards), { weather: "folded", ...IO, ground: "open", aurora: "open" }, `${at}: + on the Ground card opens that one too`); eq(await P.js(hidden), [], `${at}: the two cover none of the view buttons`);
    await P.click('[data-min="auroraMin"]'); eq(await P.js(cards), { weather: "folded", ...IO, ground: "open", aurora: "folded" }, `${at}: − folds the one it stands on`);
    await P.js(`__scene.setRung("mag")`); await wait(400); await P.js(`__scene.setRung("leo")`); await wait(400); eq(await P.js(cards), { weather: "folded", ...IO, ground: "open", aurora: "folded" }, `${at}: after another view they stand as they were left`); await P.close();
  }
  const P = await open(`app.html?t=${AT}#rung=sun`, { answer: none, ...D }); await P.until(HAS); await wait(500); eq(await P.js(cards), { cme: "open", corona: "open" }, "the Sun view's cards on a wide screen are open");
  await P.js(`window.dispatchEvent(new Event("hso-side-tuck"))`); eq(await P.js(cards), { cme: "folded", corona: "folded" }, "a click on the Sun folds them"); await P.click('[data-min="cmeMin"]'); eq(await P.js(cards), { cme: "open", corona: "folded" }, "and + opens the one it stands on"); await P.close();
};

CHECKS["the oval's note and the magnetometers' key"] = async (open) => {
  for (const [w, h, when] of [[390, 844, "2023-03-24T04:05:00Z"], [390, 844, "2026-02-17T04:28:00Z"], [1440, 900, "2023-03-24T04:05:00Z"]]) {
    const P = await open(`app.html?t=${when}#rung=leo`, { answer: none, hook: TEXTS, w, h }), at = `${w} × ${h}, ${when.slice(0, 16)}`; await P.until(HAS); await wait(500);
    if (w < 1000) { await P.click('[data-min="groundMin"]'); await P.js(`const c = document.querySelector(".hs-aurora"); if (!c.classList.contains("min")) c.querySelector(".hs-min").click()`); }
    await P.click('[data-ground="mag"]'); await wait(800);                 // (the Ground card open, the Aurora card folded: the key stands over the cards, where the Sun's mark is)
    const ask = `for (let i = 0; i < 6; i++) { __scene.redraw(); await new Promise(r => setTimeout(r, 120)); } const late = __texts.filter(t => performance.now() - t[3] < 700), of = (re) => (late.filter(t => re.test(t[0])).pop() || [])[2]; return { note: of(/^No Kp or AL|^The Kp and AL/), top: of(/^[\\d,]+ nT$/), foot: of(/^The list of quiet|^No value at|^from the/) }`;
    let v = await P.js(ask); for (let k = 0; k < 20 && !(v.note && v.top && v.foot); k++) v = await P.js(ask);
    ok(v.note && v.top && v.foot && (v.note < v.top - 16 || v.note > v.foot + 14), `${at}: the note stands clear of the key: ${JSON.stringify(v)}`); await P.close();
  }
};

CHECKS["the cameras' side of the present on a phone"] = async (open) => {
  for (const [w, h, clear, sheet] of [[390, 844, true], [360, 780, true], [412, 785, true], [360, 640, true], [320, 568, true], [320, 568, true, "middle"], [1440, 900, true]]) {   // (sheet: where the reader left it, if not low as the first time)
    const P = await open("app.html?t=now", { answer: none, w, h, hook: sheet ? `localStorage.setItem("helios-now-sheet", "${sheet}");` : "" }), at = `${w} × ${h}`; await P.until(`return !!window.__scene && document.body.classList.contains("ng-leo") && !!document.querySelector('[data-hemi="cameras"]')`); await wait(600);
    // (between the row of views at the top and the button Lens: the sentence is in the sheet)
    const words = await P.js(`const foot = Math.max(...[...document.querySelectorAll(".hso-row.rungs")].map(e => e.getBoundingClientRect().bottom)) - document.querySelector("#stage-body").getBoundingClientRect().top; document.querySelector('[data-hemi="cameras"]').click(); return foot`); await wait(1800);
    const v = await P.js(`const d = __scene.earthDisc, c = __scene.leoCam, y = (la) => d.y - d.r * Math.sin((la - c.lat) * Math.PI / 180);
      return { lat: c.lat, iowa: y(41.7), resu: y(74.7), foot: document.querySelector(".hv-btn").getBoundingClientRect().top - document.querySelector("#stage-body").getBoundingClientRect().top }`);
    if (w > 700) { near(v.lat, 57, 0.01, `${at}: the camera stands at 57° N`); await P.close(); continue; }
    ok(v.resu >= words + 8, `${at}: the northernmost camera (RESU) stands under the buttons at the top: ${Math.round(v.resu)} under ${Math.round(words)}`);
    if (clear) ok(v.iowa <= v.foot, `${at}: the southernmost (IOWA) stands above the button Lens: ${Math.round(v.iowa)} above ${Math.round(v.foot)}`); else ok(v.resu <= words + 20, `${at}: too low for both, the globe turns no farther than those buttons ask: ${v.lat.toFixed(1)}° N`);
    await P.close();
  }
};

run(CHECKS, (name, e) => { fails++; console.log(`  FAIL ${name}: ${e.message}`); }, 240e3).then(() => { console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0); });

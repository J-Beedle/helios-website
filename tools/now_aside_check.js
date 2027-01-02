#!/usr/bin/env node
/* The readings at the left of the present (app.html?t=now, js/now-globe.js) put away to the side by their tab, and brought back: the page itself in headless Chrome
 * (tools/page.js), with the answers of tools/mobile_check.js. No request leaves this computer.
 *   - On computers and tablets, in every view that has them (not beside Mercury, Jupiter and Interstellar, NONE): the tab stands at the readings' edge, hides them with their headline, waits at the left edge and brings them back. It lies on nothing and nothing lies on it.
 *   - One setting for all views, kept in this browser: another view and a reload leave it, and the readings do not flash up while the page opens.
 *   - The figure takes the room. A part, a place's card and a window that are opened while the readings are away come, go by their own button, and stand clear of the tab.
 *   - By the mouse, a drag, a finger (44 points) and the keys; its name and aria-expanded; the keyboard's place is never in what is hidden. Without motion where the reader asks for that.
 *   - A phone and an upright tablet of up to 900 points have no tab: their sheet and their bar are as they were. Under a quiet lens there is no tab either.
 *
 *   node tools/now_aside_check.js [a part's name]       (without Chrome it says so and passes; SHOTS=<folder> writes pictures)
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait } = require("./page.js"), { ruler, answers, HOOK } = require("./mobile_check.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } }, eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const NONE = ["mercury", "jupiter", "interstellar"], VIEWS = ["leo", "mag", "moon", "l1", "jupiter", "interstellar", "sun", "mercury", "mars"], only = process.argv[2] || "";

/** Looks at the page each frame from its first on: was any of the readings to be seen? (kept in window.__seen, the steps of the way in window.__way) */
const WATCH = `window.__seen = 0; window.__way = []; (function look() { const e = document.querySelector(".ng-col .ng-say"), b = document.body; if (e && e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().right > 60) window.__seen++; if (b) { const v = b.style.getPropertyValue("--ng-off"); if (v !== window.__way[window.__way.length - 1]) window.__way.push(v); } requestAnimationFrame(look); })();`;
/** What there is of the tab and the readings. Places are in the figure's own points. */
const SEE = `const B = document.querySelector("#stage-body").getBoundingClientRect(), all = (s) => [...document.querySelectorAll(s)], vis = (e) => !!e && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }), box = (e) => { const r = e.getBoundingClientRect(); return [r.x - B.x, r.y - B.y, r.right - B.x, r.bottom - B.y].map(v => Math.round(v * 10) / 10); };
  const t = document.querySelector(".ng-edge"), col = document.querySelector(".ng-col"), say = document.querySelector(".ng-say"), a = document.activeElement, on = vis(t) ? box(t) : null, seat = HSO_STAGE.scene.leoSeat && HSO_STAGE.scene.leoSeat();
  const lines = (e) => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()].map(q => [q.x - B.x, q.y - B.y, q.right - B.x, q.bottom - B.y]); };
  const meets = []; if (on) for (const e of all(".rail, .hso-title > *, .hso-chips button, .hso-zchip, .hv-btn, .hv-panel, .ng-fold, .ng-say, .ng-rows button, .ng-key, .ng-strip, .hso-side, .stage-fs, .hso-time, .now-panel, .ng-place, .craft-card, .hso-far, .hso-jup, .hso-jmoon, .hso-mars, .hso-mercury, #stage-wins > *")) { if (!vis(e)) continue; for (const q of (e.matches(".ng-say, .hso-title > *") ? lines(e) : [box(e)])) if (Math.min(on[2], q[2]) - Math.max(on[0], q[0]) > 0.6 && Math.min(on[3], q[3]) - Math.max(on[1], q[1]) > 0.6) { meets.push(e.className || e.tagName); break; } }
  const top = on && document.elementFromPoint(B.x + (on[0] + on[2]) / 2, B.y + (on[1] + on[3]) / 2), word = t && t.querySelector(".ng-word"), svg = t && t.querySelector("svg");
  return { tab: on, free: !!top && t.contains(top), meets, whole: !!on && on[0] >= 0 && on[1] >= 0 && on[2] <= B.width && on[3] <= B.height, word: vis(word) ? word.textContent : "", sign: !!svg && getComputedStyle(svg).display !== "none" && vis(t), name: t ? t.getAttribute("aria-label") || "" : "", open: t && t.getAttribute("aria-expanded"), of: t && !!document.getElementById(t.getAttribute("aria-controls") || "-"),
    words: [say, document.querySelector(".ng-rows")].filter(vis).filter(e => e.getBoundingClientRect().right > B.x + 2).length, right: Math.round(col.getBoundingClientRect().right - B.x), top: say && Math.round(say.getBoundingClientRect().y - B.y), at: a === t ? "tab" : a === document.body ? "body" : !vis(a) || col.contains(a) && !vis(say) ? "hidden" : a.className || a.id || a.tagName, rung: HSO_STAGE.scene.rung, globe: seat && [Math.round(seat.x), Math.round(seat.y), Math.round(seat.r)], w: B.width, h: B.height,
    part: all(".now-panel").filter(vis).map(box)[0] || null, card: all(".ng-place").filter(vis).map(box)[0] || null, kept: localStorage.getItem("helios-now-column"), head: vis(document.querySelector(".ng-head")), strip: all(".ng-strip").filter(vis).map(box)[0] || null };`;

async function page(open, w, h, { touch = false, inset = [0, 0, 0, 0], reduce = false, at = "app.html?t=now" } = {}) {
  const T = await open("tools/omni_cases.json", { w, h, hook: HOOK + WATCH, answer: answers() });      // (a file without a page: the screen is set before the page looks at it)
  T.size = async (W, H) => { await T.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: touch, screenWidth: W, screenHeight: H, ...(touch ? { screenOrientation: W > H ? { type: "landscapePrimary", angle: 90 } : { type: "portraitPrimary", angle: 0 } } : {}) }); await wait(700); };
  await T.size(w, h); if (touch) await T.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  if (touch) await T.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: inset[0], right: inset[1], bottom: inset[2], left: inset[3] } }).catch(() => {});
  if (reduce) await T.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  T.go = async (address) => {
    await T.send("Page.navigate", { url: await T.js(`return new URL(${JSON.stringify(address)}, location.origin + "/").href`) }); await wait(300);
    if (!await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && document.querySelector('.ng-rows b') && !document.body.classList.contains('ng-wait'))", 60e3)) throw new Error("the view does not open"); await wait(900);
  };
  T.see = () => T.js(SEE); T.mouseAt = (x, y, type = "mouseMoved", held = 0) => T.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !held ? "none" : "left", buttons: held, clickCount: 1 });
  T.finger = async (x, y) => { await T.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await wait(30); await T.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
  T.mid = async () => T.js("const e = document.querySelector('.ng-edge'); if (!e || !e.checkVisibility({ visibilityProperty: true })) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];");
  T.tab = async () => { const m = await T.mid(); if (!m) throw new Error("there is no tab to press"); await (touch ? T.finger(...m) : T.mouse(...m)); await wait(650); return T.see(); };
  T.drag = async (dx) => { const [x, y] = await T.mid(), n = 10; if (touch) { const to = (type, p) => T.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p, y }] : [] }); await to("touchStart", x); for (let i = 1; i <= n; i++) { await to("touchMove", x + dx * i / n); await wait(20); } await to("touchEnd"); }
    else { await T.mouseAt(x, y); await T.mouseAt(x, y, "mousePressed", 1); for (let i = 1; i <= n; i++) { await T.mouseAt(x + dx * i / n, y, "mouseMoved", 1); await wait(20); } await T.mouseAt(x + dx, y, "mouseReleased"); } await wait(650); return T.see(); };
  const CODE = { Tab: 9, Enter: 13, Escape: 27, " ": 32, ArrowLeft: 37, ArrowRight: 39 }, TEXT = { Enter: "\r", " ": " " };
  T.key = async (key, rest = 500, shift = 0) => { for (const type of ["keyDown", "keyUp"]) await T.send("Input.dispatchKeyEvent", { type, key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: CODE[key], modifiers: shift * 8, ...(TEXT[key] && type === "keyDown" ? { text: TEXT[key] } : {}) }); await wait(rest); return T.see(); };
  T.view = async (k) => { await T.js(`[...document.querySelectorAll(".hso-row.rungs [data-rung=${k}]")].pop().click()`); await T.until(`return HSO_STAGE.scene.rung === "${k}"`, 6000); await wait(1100); return T.see(); };
  T.lens = async (k) => { await T.js(`const b = document.querySelector(".hv-btn"), on = () => b.getAttribute("aria-expanded") === "true"; if (!on()) b.click(); document.querySelector(".hv-lenses [data-lens=${k}]").click(); if (on()) b.click();`); await wait(1300); return T.see(); };
  T.shot = async (name) => { if (!process.env.SHOTS) return; fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from((await T.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  /** A press on the first mark of an event on the strip of time. */
  T.mark = async () => { const r = await T.js("const r = document.querySelector('.ng-track canvas').getBoundingClientRect(); return [r.x, r.y, r.width];"); for (let x = r[0] + 40; x < r[0] + r[2] * 0.6; x += 7) { await T.mouseAt(x, r[1] + 32); if (await T.js("return document.querySelector('.ng-track').classList.contains('on-mark');")) { await T.mouse(x + 3, r[1] + 32); await wait(700); return T.see(); } } throw new Error("no mark on the strip"); };
  /** Where the globe is free to be pressed. */
  T.place = async () => { const at = await T.js(`const s = HSO_STAGE.scene.leoSeat(), c = document.querySelector("#stage-body > canvas"), o = c.getBoundingClientRect(); for (const [x, y] of [[-0.3, 0.1], [-0.2, 0.3], [0.1, 0.2], [-0.5, 0], [0.3, -0.1], [0, 0]]) { const X = o.x + s.x + x * s.r, Y = o.y + s.y + y * s.r; if (document.elementFromPoint(X, Y) === c) return [X, Y]; } return null;`); if (!at) throw new Error("no free place on the globe"); await (touch ? T.finger(...at) : T.mouse(...at)); await wait(1200); return T.see(); };
  await T.go(at); return T;
}
const done = async (T, name) => { eq(T.errors, [], `${name}: no error on the page`); await T.close(); };
/** What holds for the tab wherever it stands. */
const stands = (v, what) => { ok(v.tab && v.whole && v.free, `${what}: the tab is there, whole, and under nothing: ${JSON.stringify(v.tab)}`); eq(v.meets, [], `${what}: it lies on nothing`); };
const shown = (v, low, what) => { stands(v, what); eq([v.words > 0, v.open, v.sign, v.of], [true, "true", true, true], `${what}: the readings are there, and the tab says so`); ok(v.tab && Math.abs(v.tab[0] - (v.right - (low ? 0 : 8))) < 1.6 && /^Hide /.test(v.name), `${what}: at the readings' edge (${v.right}): ${v.tab && v.tab[0]}, "${v.name}"`); };
const away = (v, what) => { stands(v, what); eq([v.words, v.open, v.tab && v.tab[0], v.kept], [0, "false", 0, "hidden"], `${what}: neither headline nor lines, the tab at the left edge, and it is kept`); ok(/^Show /.test(v.name), `${what}: its name: "${v.name}"`); };
/** A view without a panel (js/now-globe.js, NO_PANEL): no readings and no tab, whatever the setting is, and the setting stays. */
const bare = (v, kept, what) => eq([v.tab, v.words, v.part, v.head, v.kept], [null, 0, null, false, kept], `${what}: no readings and no tab, and the setting stays`);

const C = {};
// ───────────────────────── every view, in every size ─────────────────────────
for (const [name, w, h, o = {}] of [["1440x900", 1440, 900], ["1280x720", 1280, 720], ["a low window, 1100x480", 1100, 480, { low: true }], ["a narrow window, 760x700", 760, 700], ["a large screen, 2000x1100", 2000, 1100], ["a tablet on its side, 1180x740", 1180, 740, { touch: true, inset: [0, 0, 20, 0] }], ["a large tablet upright, 1024x1280", 1024, 1280, { touch: true, inset: [0, 0, 20, 0] }]]) C[`views ${name}`] = async (open) => {
  const T = await page(open, w, h, o), first = {}, at = {}, drawn = async (what) => {     // (what is drawn on the figure, and what a finger can press: of these nothing shares the tab's ground)
    const m = await T.js(`return (${ruler})(${JSON.stringify(o.inset || [0, 0, 0, 0])});`), own = (L) => L.map(q => q.what).filter(s => /Hide this panel|Show the panel/.test(s)); eq(own(m.clash), [], `${what}: no drawn word runs over it`); if (o.touch) eq(own(m.pairs), [], `${what}: no other button has its ground`);
  };
  for (const k of VIEWS) { const v = first[k] = k === "leo" ? await T.see() : await T.view(k); if (NONE.includes(k)) bare(v, null, `${name}, ${k}`); else shown(v, o.low, `${name}, ${k}`); if (k === "leo" || k === "sun") await drawn(`${name}, ${k}`); }
  await T.view("leo"); await T.shot(`${w}x${h}-open`);
  const a = await T.tab(); away(a, `${name}, leo`); at.y = a.tab && a.tab[1]; await drawn(`${name}, leo, away`); await T.shot(`${w}x${h}-away`);
  ok(a.globe && Math.abs(a.globe[0] - a.w / 2) < 3 && a.globe[2] >= first.leo.globe[2] && Math.abs(first.leo.globe[0] - a.w / 2) > 20, `${name}: the globe has the middle of the whole window, and is no smaller: ${first.leo.globe} to ${a.globe} of ${a.w}`);
  if (o.low) ok(a.strip[0] < 2 && first.leo.strip[0] > 290, `${name}: the strip of time has the room too: from ${first.leo.strip[0]} to ${a.strip[0]}`);
  for (const k of VIEWS.slice(1)) { const v = await T.view(k); if (NONE.includes(k)) bare(v, "hidden", `${name}, ${k}, away`); else away(v, `${name}, ${k}, away`); await drawn(`${name}, ${k}, away`); await T.shot(`${w}x${h}-away-${k}`); }
  if (o.touch) { const r = await T.js("const e = document.querySelector('.ng-edge'), b = e.getBoundingClientRect(), hit = (x, y) => { const q = document.elementFromPoint(x, y); return !!q && e.contains(q); }, X = b.x + b.width / 2, Y = b.y + b.height / 2, go = (dx, dy) => { let n = 0; while (n < 80 && hit(X + dx * (n + 1), Y + dy * (n + 1))) n++; return n; }; return [go(-1, 0) + go(1, 0) + 1, go(0, -1) + go(0, 1) + 1];"); ok(Math.min(...r) >= 43.5, `${name}: a finger has 44 points of it: ${r}`); }
  ok(["leo", "mag", "moon", "l1", "sun"].every(k => first[k].words === 2), `${name}: near the Earth the lines stand open, as ever`);      // (the far views open with them folded)
  const b = await T.tab(); shown(b, o.low, `${name}, mars, back again`); eq(b.kept === "hidden", false, `${name}: and that is kept`);
  const c = await T.view("leo"); shown(c, o.low, `${name}, leo, back again`); eq(c.globe, first.leo.globe, `${name}: the globe is where it was`);
  if (o.touch) { const r = await T.js("const e = document.querySelector('.ng-edge'), b = e.getBoundingClientRect(), f = document.querySelector('.ng-fold').getBoundingClientRect(), hit = (x, y, q) => { const p = document.elementFromPoint(x, y); return !!p && q.contains(p); }; return [hit(b.x + 1, b.y + 24, e), hit(b.x + 43, b.y + 24, e), hit(f.x + 12, f.y + 12, document.querySelector('.ng-fold'))];"); eq(r, [true, true, true], `${name}: 44 points of it beside the readings, and the button that folds the lines has its own`); }
  await done(T, name);
};
// ───────────────────────── the setting ─────────────────────────
C["kept"] = async (open) => {
  const T = await page(open, 1440, 900); const a = await T.tab(); away(a, "1440x900");
  await T.go("app.html?t=now"); const b = await T.see(); away(b, "after a reload"); eq(await T.js("return [window.__seen, window.__way.filter(v => v && v !== '1.0000')];"), [0, []], "after a reload: the readings do not flash up, and nothing moves"); eq(b.globe, a.globe, "after a reload: the globe stands in the middle at once");
  await T.go("app.html?t=now&again#rung=sun"); const c = await T.see(); away(c, "opened with the Sun"); eq(c.rung, "sun", "opened with the Sun: its view"); eq(await T.js("return window.__seen;"), 0, "opened with the Sun: nor there");
  // a part, a card and a window that are opened come over it, and go by their own button
  await T.view("leo"); let v = await T.mark(); ok(v.part && v.part[0] >= 0 && v.part[3] <= v.strip[1], `a mark on the strip opens its event: ${v.part}`); away(v, "with a part open"); await T.shot("part-over");
  await T.click(".now-panel:not([hidden]) .np-fold"); await wait(500); v = await T.see(); ok(!v.part && v.at !== "hidden" && v.at !== "body", `its own button closes it, and the keyboard is on something to be seen: ${v.at}`); away(v, "with the part closed");
  v = await T.place(); ok(v.card && v.card[0] >= 0, `a place's card opens: ${v.card}`); away(v, "with a card open"); await T.shot("card-over");
  await T.click(".ng-place:not([hidden]) .ng-off"); await wait(500); v = await T.see(); ok(!v.card && v.at !== "hidden" && v.at !== "body", `its own button closes it: ${v.at}`); away(v, "with the card closed");
  await T.js("document.querySelector('.ng-events').click()"); await wait(400); v = await T.see(); eq([v.tab, !!v.part], [null, true], "what the marks mean: that panel has the ground of the title and of the tab"); await T.key("Escape"); v = await T.see(); away(v, "with that closed");
  // another tab of the browser, and the other way
  const back = await T.tab(); shown(back, false, "brought back"); await T.go("app.html?t=now"); shown(await T.see(), false, "brought back, after a reload");
  // the chevron still folds the lines, and the headline stays
  await T.click(".ng-fold"); await wait(600); v = await T.see(); eq([v.words, v.head], [1, true], "the chevron folds the lines alone"); stands(v, "with the lines folded"); ok(Math.abs(v.tab[1] - v.top) < 14, `beside the headline: ${v.tab[1]}, ${v.top}`); v = await T.tab(); away(v, "with the lines folded"); v = await T.tab(); eq(v.words, 1, "and they are folded when it comes back"); await T.click(".ng-fold"); await wait(500);
  // a part that is open under the headline goes with the readings
  await T.js("document.querySelector('.ng-rows [data-row=aurora]').click()"); await wait(500); v = await T.see(); ok(v.part, "a line opens its part"); stands(v, "with that part open"); v = await T.tab(); ok(!v.part, "the tab puts that part away too"); away(v, "with that part open"); v = await T.tab(); shown(v, false, "and the lines come back"); await done(T, "kept");
};
// ───────────────────────── a quiet lens: the readings are away by themselves, and there is one way to have them ─────────────────────────
C["quiet lenses"] = async (open) => {
  const T = await page(open, 1440, 900); let v = await T.lens("weather"); eq([v.tab, v.words], [null, 0], "the weather: no readings, and no tab"); v = await T.lens("space"); shown(v, false, "space weather again");
  v = await T.tab(); const g = v.globe; v = await T.lens("radio"); eq([v.tab, v.words], [null, 0], "radio, with the readings away: no tab"); v = await T.view("sun"); away(v, "the Sun, from a quiet lens"); v = await T.view("leo"); eq(v.tab, null, "and back in it"); v = await T.lens("space"); away(v, "space weather again, with the readings away"); eq(v.globe, g, "and the globe in the middle"); await done(T, "quiet lenses");
};
// ───────────────────────── the figures of the other views ─────────────────────────
C["the room"] = async (open) => {
  const T = await page(open, 1440, 900), mms = () => T.js("const c = document.querySelector('#stage-body > canvas'), L = window.__inked.filter(q => q[0] === c && q[1] === 'MMS').pop(); return L && Math.round((L[6][0] * L[5][0] + L[6][4]) * c.getBoundingClientRect().width / c.width);");
  await T.view("l1"); await wait(800); const a = await mms(); await T.tab(); await wait(900); const b = await mms(); ok(a && b && a - b > 40, `L1: the figure moves into the room: MMS from ${a} to ${b}`); await T.tab(); await wait(900); ok(Math.abs(await mms() - a) < 4, "and back");
  // a window of data opens beside the tab, not on it
  await T.tab(); await T.view("sun"); const sun = await T.js("const c = document.querySelector('#stage-body').getBoundingClientRect(); return [c.x + c.width / 2, c.y + 454];"); await T.mouse(...sun); await wait(1500); const wins = await T.js("const B = document.querySelector('#stage-body').getBoundingClientRect(); return [...document.querySelectorAll('#stage-wins > :not(.snap-preview, .snap-split)')].map(e => Math.round(e.getBoundingClientRect().x - B.x));");
  ok(wins.length > 0 && Math.min(...wins) >= 24, `the Sun's windows open beside the tab: ${wins}`); const v = await T.see(); away(v, "with the Sun's windows");
  // … and gives way to the readings when they come back, unless the reader has moved it
  const at = () => T.js("const B = document.querySelector('#stage-body').getBoundingClientRect(); return [...document.querySelectorAll('#stage-wins > :not(.snap-preview, .snap-split)')].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.x - B.x), Math.round(r.y - B.y), Math.round(r.width)]; }).sort((a, b) => a[0] - b[0]);"), one = await at(), back = await T.tab(), two = await at();
  shown(back, false, "back, with the Sun's windows"); ok(two[0][0] >= back.right - 20 && two[0][1] === one[0][1] && two[0][2] === one[0][2], `the window that stood in their place goes beside them: ${one[0]} to ${two[0]}, they end at ${back.right}`); eq(two[1], one[1], "the other one stays");
  await T.tab(); eq(await at(), two, "put away again: the windows stay"); const grip = await T.js(`const r = [...document.querySelectorAll('#stage-wins .fw-bar')].map(e => e.getBoundingClientRect()).sort((a, b) => a.x - b.x)[0]; return [r.x + r.width * 0.75, r.y + 12];`);
  await T.mouseAt(...grip); await T.mouseAt(...grip, "mousePressed", 1); for (let i = 1; i <= 8; i++) { await T.mouseAt(grip[0] - 30 * i, grip[1] + 4 * i, "mouseMoved", 1); await wait(20); } await T.mouseAt(grip[0] - 240, grip[1] + 32, "mouseReleased"); await wait(300); const own = await at(); ok(own[0][0] < two[0][0] - 200, `drawn to the left by its bar: ${own[0]}`); await T.tab(); eq(await at(), own, "a window that the reader has moved stays where it is"); await done(T, "the room");
};
// ───────────────────────── the mouse, the keys, a screen reader ─────────────────────────
C["hands"] = async (open) => {
  const T = await page(open, 1440, 900); let m = await T.mid(); eq((await T.see()).word, "", "no word before the pointer is there"); await T.mouseAt(...m); await wait(200); eq((await T.see()).word, "Hide this panel", "its word at the pointer"); await T.js("window.__way = []"); await T.mouse(...m); await wait(650);
  eq(await T.js("return window.__way.length > 4 && window.__way.every((v, i, L) => !i || +v >= +L[i - 1]);"), true, "it glides, and never back"); m = await T.mid(); await T.mouseAt(...m); await wait(200); eq((await T.see()).word, "Show the panel", "and its word there"); await T.mouse(...m); await wait(650);
  let v = await T.drag(-250); away(v, "drawn to the left with the mouse"); v = await T.drag(60); shown(v, false, "and a short pull brings it back"); v = await T.drag(-40); shown(v, false, "let go too early it stays");
  // the keys
  await T.mouseAt(900, 300); await T.js("document.querySelector('.hv-btn').focus()"); let n = 0; for (; n < 60; n++) { v = await T.key("Tab", 30); if (v.at === "tab") break; } eq([v.at, v.word], ["tab", "Hide this panel"], "Tab comes to it, and its word is there"); v = await T.key("Enter", 700); away(v, "Enter"); eq([v.at, v.word], ["tab", "Show the panel"], "Enter: the keyboard stays on it");
  v = await T.key("Tab", 60); ok(!["tab", "hidden", "body"].includes(v.at), `the next stop is not in what is hidden: ${v.at}`); v = await T.key("Tab", 60, 1); eq(v.at, "tab", "and back to it");
  const stops = []; for (let i = 0; i < 45; i++) { v = await T.key("Tab", 15); stops.push(v.at); } eq(stops.filter(s => s === "hidden" || /ng-(fold|grab|cap)/.test(s)), [], "none of 45 stops is in what is hidden"); await T.js("document.querySelector('.ng-edge').focus()");
  v = await T.key(" ", 700); shown(v, false, "Space"); eq(v.at, "tab", "Space: the keyboard stays on it"); v = await T.key("ArrowLeft", 700); away(v, "the left arrow"); v = await T.key("ArrowLeft", 700); away(v, "the left arrow again"); v = await T.key("ArrowRight", 700); shown(v, false, "the right arrow");
  v = await T.key("Tab", 60); ok(v.at !== "hidden" && await T.js("return document.querySelector('.ng-col').contains(document.activeElement);"), "the next stop is in the readings");
  await T.js("document.querySelector('.ng-rows [data-row=aurora]').focus(); document.querySelector('.ng-edge').click();"); await wait(650); eq((await T.see()).at, "tab", "the keyboard in the readings goes to the tab with them");
  await T.js("document.querySelector('.ng-edge').click();"); await wait(650); await T.js("document.querySelector('.ng-rows [data-row=aurora]').click(); document.querySelector('.now-panel:not([hidden]) .np-fold').focus(); document.querySelector('.ng-edge').click();"); await wait(650); eq((await T.see()).at, "tab", "and in a part of them");
  await T.js("[...document.querySelectorAll('a, button')].find(e => /^Skip/.test(e.textContent.trim())).click();"); await wait(300); eq((await T.see()).at, "tab", "the way past the picture for the keyboard leads to the tab while they are away");
  // the window at full size, at rest: the picture alone
  await T.js("document.body.classList.add('ng-rest')"); await wait(800); eq(await T.js("return getComputedStyle(document.querySelector('.ng-edge')).opacity;"), "0", "a full screen at rest hides it"); await T.js("document.body.classList.remove('ng-rest')"); await done(T, "hands");
  const R = await page(open, 1440, 900, { reduce: true }); await R.js("window.__way = []; document.querySelector('.ng-edge').click();"); await wait(400); eq(await R.js("return [window.__way, getComputedStyle(document.querySelector('.ng-edge')).transitionDuration];"), [["1.0000"], "0s"], "without motion it is away at once"); away(await R.see(), "without motion"); await done(R, "without motion");
};
C["a finger"] = async (open) => {
  const T = await page(open, 1180, 740, { touch: true, inset: [0, 0, 20, 0] }); let v = await T.drag(-260); away(v, "drawn to the left with a finger"); eq(v.word, "", "a finger leaves no word behind"); v = await T.drag(80); shown(v, false, "and pulled back"); v = await T.tab(); eq(v.word, "", "nor does a touch"); await T.tab();
  await T.js("document.querySelector('.ng-rows [data-row=aurora]').focus()"); v = await T.drag(-260); away(v, "drawn away with the keyboard in the readings"); eq(v.at, "tab", "the keyboard goes with them"); await T.tab();
  await T.tab(); v = await T.place(); ok(v.card, "a finger on the globe opens the place's card"); away(v, "with that card"); await done(T, "a finger");
};
// ───────────────────────── two presses in quick succession: the tab has left by the second ─────────────────────────
C["pressed twice"] = async (open) => {
  for (const [w, h, touch] of [[1180, 740, true], [1180, 740, false], [1100, 480, false]]) { const T = await page(open, w, h, touch ? { touch, inset: [0, 0, 20, 0] } : {}), n = `${w}x${h}${touch ? ", a finger" : ""}`, press = async () => { const [x, y] = await T.mid(); for (const k of [1, 2]) { if (touch) await T.finger(x, y); else for (const type of ["mousePressed", "mouseReleased"]) await T.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: k }); await wait(k === 1 ? 110 : 1400); } return T.see(); };
    let v = await press(); away(v, `${n}: pressed twice`); eq([v.card, v.part], [null, null], `${n}: and nothing under it is opened`); v = await press(); shown(v, h < 560, `${n}: and twice again`); eq([v.card, v.part], [null, null], `${n}: nor there`);
    v = await T.place(); ok(v.card, `${n}: a press on the globe a moment later opens its card`); await done(T, `pressed twice, ${n}`); }
};
// ───────────────────────── the full screen: on a large one the headline reaches up over the title ─────────────────────────
C["a full screen"] = async (open) => {
  for (const [w, h] of [[1440, 900], [2200, 1240]]) { const T = await page(open, w, h), n = `a full screen, ${w}x${h}`; await T.js("await document.querySelector('#stage').requestFullscreen();"); await T.until("return !!document.fullscreenElement", 5000); await wait(900);
    for (const k of ["leo", "sun"]) { let v = k === "leo" ? await T.see() : await T.view(k); shown(v, false, `${n}, ${k}`); ok(Math.abs(v.tab[1] - v.top) < 32, `${n}, ${k}: beside the headline: ${v.tab[1]}, ${v.top}`); v = await T.tab(); away(v, `${n}, ${k}`); await T.shot(`full-${w}x${h}-${k}`); await T.tab(); } await done(T, n); }
};
// ───────────────────────── another shape of the window, with the readings away ─────────────────────────
C["turned"] = async (open) => {
  const T = await page(open, 1440, 900); await T.tab(); for (const [w, h] of [[1100, 480], [760, 700], [1440, 900]]) { await T.size(w, h); const v = await T.see(); away(v, `made ${w}x${h}`); ok(Math.abs(v.globe[0] - v.w / 2) < 3, `made ${w}x${h}: the globe is in the middle: ${v.globe} of ${v.w}`); }
  await T.size(640, 800); let v = await T.see(); eq([v.tab, v.head], [null, true], "made as narrow as a phone: no tab, and its sheet with the headline"); await T.size(1440, 900); v = await T.see(); away(v, "and wide again");
  // the low window: a part stands in the readings' place, with the tab at its edge
  await T.size(1100, 480); v = await T.mark(); stands(v, "a part in the low window"); ok(v.part && Math.abs(v.tab[0] - v.part[2]) < 1.6, `a low window: the tab stands at the part's edge: ${v.tab}, ${v.part}`); v = await T.tab(); ok(!v.part, "and puts it away"); away(v, "a low window, the part closed"); await done(T, "turned");
  const P = await page(open, 820, 1090, { touch: true, inset: [0, 0, 20, 0] }); v = await P.see(); eq([v.tab, v.head], [null, true], "a tablet upright: its sheet"); await P.size(1090, 740); v = await P.see(); shown(v, false, "turned on its side"); v = await P.tab(); away(v, "turned on its side"); await P.size(820, 1090); v = await P.see(); eq([v.tab, v.head, v.words], [null, true, 2], "upright again: its sheet, with the readings"); await done(P, "a tablet turned");
};
// ───────────────────────── a phone: as it was ─────────────────────────
C["phones"] = async (open) => {
  const T = await page(open, 402, 714, { touch: true }); for (const k of ["leo", "sun"]) { const v = k === "leo" ? await T.see() : await T.view(k); eq([v.tab, v.head, v.words], [null, true, 2], `a phone upright, ${k}: no tab, its sheet with the readings`); } await done(T, "a phone upright");
  const S = await page(open, 874, 292, { touch: true, inset: [0, 62, 20, 62] }), bar = () => S.js("const e = document.querySelector('.ng-edge'), i = e.querySelector('i').getBoundingClientRect(); return { bar: [i.width, i.height], at: e.getBoundingClientRect().y + 28 > 0 && [e.offsetWidth, e.offsetHeight], ground: getComputedStyle(e).backgroundColor };"), want = { bar: [5, 36], at: [18, 56], ground: "rgba(0, 0, 0, 0)" };
  for (const k of ["leo", "mag"]) { let v = k === "leo" ? await S.see() : await S.view(k); eq(await bar(), want, `a phone on its side, ${k}: its bar`); eq([v.sign, v.word, v.words, /^The readings at the left\. /.test(v.name)], [false, "", 2, true], `a phone on its side, ${k}: no sign, no word, and the bar's own name`); v = await S.tab(); eq([v.words, v.sign, v.word, /hidden/.test(v.name), v.kept], [0, false, "", true, "hidden"], `a phone on its side, ${k}: a touch puts them away`); eq(await bar(), want, `a phone on its side, ${k}, away: its bar`); v = await S.tab(); eq(v.words, 2, `a phone on its side, ${k}: and brings them back`); }
  await done(S, "a phone on its side");
};

const parts = Object.fromEntries(Object.entries(C).filter(([k]) => !only || k.includes(only)));
// (three at once: the pages draw)
let busy = 0; for (const [k, f] of Object.entries(parts)) parts[k] = async (open) => { while (busy >= 3) await wait(100); busy++; try { await f(open); } finally { busy--; } };
run(parts, (name, e) => ok(false, `${name}: ${e.message}`), 900e3).then(() => { console.log(fails ? `now aside: ${fails} of ${passes + fails} failed` : `now aside: ${passes} checks passed`); process.exit(fails ? 1 : 0); });

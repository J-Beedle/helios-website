#!/usr/bin/env node
/* What shares the figure with the readings at the left of the present (app.html?t=now), in windows of several sizes: the page itself in headless Chrome (tools/page.js), with the answers of tools/mobile_check.js. No request leaves this computer.
 *   - The tab beside the readings stands at one place from its first frame on, also while the figure loads.
 *   - Windows of data that open with the page stand beside the tab, and two of them never on one another.
 *   - In smaller windows the lines end above the bar of time, and begin at one height beside every view but the globe.
 *   - The Moon stands beside the lines of its view, and the formation of MMS with the clock angle above an upright tablet's bar of time.
 *   - Where a wheel changes the view under an open part or a chosen line, and where new readings are drawn, the keyboard's place is on a button that is there, and not nowhere.
 *
 *   node tools/now_room_check.js [a part's name]       (without Chrome it says so and passes; about a minute)
 */
"use strict";
const { run, wait } = require("./page.js"), { answers, HOOK } = require("./mobile_check.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } }, only = process.argv[2] || "";
/** Each place of the tab, by frame, and where some drawn words stood last. */
const WATCH = `window.__tab = []; (function look() { const e = document.querySelector(".ng-edge"); if (e && e.checkVisibility({ visibilityProperty: true })) { const r = e.getBoundingClientRect(), v = [r.x, r.y].map(Math.round).join(); if (v !== window.__tab[window.__tab.length - 1]) window.__tab.push(v); } requestAnimationFrame(look); })();
  window.__drawn = {}; { const P = CanvasRenderingContext2D.prototype, was = P.fillText; P.fillText = function (s, x, y, ...a) { if (/^(Moon|Formation)/.test(s)) { const m = this.getTransform(), c = this.canvas, k = c.clientWidth ? c.width / c.clientWidth : 1, o = c.getBoundingClientRect(); window.__drawn[/^\\w+/.exec(s)[0]] = [o.x + (m.a * x + m.c * y + m.e) / k, o.y + (m.b * x + m.d * y + m.f) / k].map(Math.round); } return was.call(this, s, x, y, ...a); }; }`;
const SEE = `const vis = (e) => !!e && e.checkVisibility({ visibilityProperty: true }), box = (s) => { const e = [...document.querySelectorAll(s)].find(vis); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.right, r.bottom].map(Math.round); }, a = document.activeElement;
  return { tab: box(".ng-edge"), places: window.__tab, lines: box(".ng-rows"), first: box(".ng-rows > *"), last: box(".ng-rows .ng-all"), bar: box(".hso-time"), wins: [...document.querySelectorAll("#stage-wins > :not(.snap-preview, .snap-split)")].filter(vis).map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y].map(Math.round); }), drawn: window.__drawn,
    at: !a || a === document.body ? "nowhere" : vis(a) ? (a.className || a.dataset.row || a.tagName) : "hidden", part: box(".now-panel") };`;
async function page(open, w, h, { touch = false, at = "app.html?t=now" } = {}) {
  const T = await open("tools/omni_cases.json", { w, h, hook: HOOK + WATCH, answer: answers() });      // (a file without a page: the screen is set before the page looks at it)
  await T.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: touch, screenWidth: w, screenHeight: h }); if (touch) await T.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  T.go = async (address) => { await T.send("Page.navigate", { url: await T.js(`return new URL(${JSON.stringify(address)}, location.origin + "/").href`) }); await wait(300); if (!await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && document.querySelector('.ng-rows b') && !document.body.classList.contains('ng-wait'))", 60e3)) throw new Error("the view does not open"); await wait(900); };
  T.see = () => T.js(SEE); T.view = async (k) => { await T.js(`[...document.querySelectorAll("[data-rung=${k}]")].pop().click()`); if (!await T.until(`return HSO_STAGE.scene.rung === "${k}"`, 8e3)) throw new Error(`no view ${k}`); await wait(1300); return T.see(); };
  T.key = async (key, rest = 400) => { for (const type of ["keyDown", "keyUp"]) await T.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: { Enter: 13, Escape: 27 }[key], ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); await wait(rest); };
  await T.go(at); return T;
}
const done = async (T, what) => { ok(!T.errors.length, `${what}: no error on the page: ${T.errors}`); await T.close(); };
const C = {
  async loading(open) {
    const T = await page(open, 1440, 900); for (const k of ["mag", "sun"]) { await T.go(`app.html?t=now&x=${k}#rung=${k}`); const v = await T.see(); ok(v.places.length === 1, `${k}: the tab stands at one place while the page loads: ${v.places.join(" | ")}`); } await done(T, "loading");
  },
  async windows(open) {
    const T = await page(open, 1440, 900, { at: "app.html?t=now&open=solar1,imap#rung=mag" }); await T.until("return document.querySelectorAll('#stage-wins > :not(.snap-preview, .snap-split)').length > 1", 8e3); await wait(900); const v = await T.see();
    ok(v.wins.length === 2, `two windows open with the page: ${v.wins.length}`); ok(v.wins.every(w => w[0] >= v.tab[2]), `both stand beside the tab, which ends at ${v.tab[2]}: ${v.wins.join(" | ")}`); ok(new Set(v.wins.map(String)).size === v.wins.length, `and not on one another: ${v.wins.join(" | ")}`); await done(T, "windows");
  },
  async sizes(open) {
    for (const [w, h, touch] of [[1024, 768, false], [1180, 820, true]]) {
      const T = await page(open, w, h, { touch }), tops = {}, name = `${w} × ${h}`;
      for (const k of ["leo", "mag", "moon", "l1", "sun"]) { const v = await T.view(k); if (k === "leo") continue; tops[k] = v.first[1]; ok(v.last[3] <= v.bar[1] - 4, `${name}, ${k}: the lines end above the bar of time (${v.bar[1]}): ${v.last[3]}`); if (k === "moon") ok(v.drawn.Moon && v.drawn.Moon[0] > v.tab[2], `${name}: the Moon stands beside the lines, which end at ${v.tab[2]}: ${v.drawn.Moon}`); }
      ok(new Set(Object.values(tops)).size === 1 || !touch, `${name}: the lines begin at one height beside every view but the globe: ${JSON.stringify(tops)}`); await done(T, name);
    }
  },
  async tablet(open) {
    const T = await page(open, 820, 1180, { touch: true }), v = await T.view("mag"); ok(v.drawn.Formation && v.drawn.Formation[1] < v.bar[1] - 4, `an upright tablet: the formation stands above the bar of time (${v.bar[1]}): ${v.drawn.Formation}`); await done(T, "tablet");
  },
  async keyboard(open) {
    const T = await page(open, 1440, 900);
    for (const [from, part] of [["moon", true], ["l1", true], ["l1", false]]) {
      await T.view(from); await T.js("[...document.querySelectorAll('.ng-rows button[data-part]')].filter(e => e.offsetWidth)[1].focus()"); if (part) await T.key("Enter", 600); const was = await T.see(); if (part) ok(was.part && was.at === "np-fold", `${from}: the line opens its part, with the keyboard on its button: ${was.at}`);
      for (let i = 0; i < 60; i++) { await T.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 760, y: 480, deltaX: 0, deltaY: 160 }); await wait(35); if (await T.js(`return HSO_STAGE.scene.rung !== "${from}"`)) break; }
      await wait(1500); const v = await T.see(); ok(!/^(nowhere|hidden)$/.test(v.at), `${from}, ${part ? "a part is open" : "on a line"}: the wheel goes on to the next view, and the keyboard is on something: ${v.at}`); if (v.part) await T.key("Escape");
    }
    // a part is drawn again with each new reading
    await T.view("mag"); await T.js("document.querySelector('.ng-rows [data-row=wind]').focus()"); await T.key("Enter", 600); await T.js("const p = document.querySelector('.now-panel'); window.__first = p.querySelector('.np-fold'); HSO_NOW.data.kpNow = null; HSO_NOW.rows().slice(-1)[0].bz += 7; HSO_NOW.rows().slice(-40).forEach(r => { r.v += 90; }); HSO_NOW.show(HSO_NOW.shown)"); await wait(200);
    const v = await T.js("return [document.querySelector('.now-panel .np-fold') !== window.__first, document.activeElement.className]"); ok(v[0] && v[1] === "np-fold", `new readings: the part is drawn again (${v[0]}), and the keyboard stays on its button: ${v[1]}`); await done(T, "keyboard");
  },
};
const parts = Object.fromEntries(Object.entries(C).filter(([k]) => !only || k.includes(only)));
let busy = 0; for (const [k, f] of Object.entries(parts)) parts[k] = async (open) => { while (busy >= 3) await wait(100); busy++; try { await f(open); } finally { busy--; } };   // (three at once: the pages draw)
run(parts, (name, e) => ok(false, `${name}: ${e.message}`), 300e3).then(() => { console.log(`${passes} checks passed, ${fails} failed`); process.exit(fails ? 1 : 0); });

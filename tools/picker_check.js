#!/usr/bin/env node
/* The list behind "Helios Live" on the site's pages (js/live-menu.js):
 *   - every address in it opens something: each lens is one of js/lens.js, each view one that js/hso.js reads from an address, each event one that the home page links to and the app lists;
 *   - the places that have it are plain links to app.html, on all four pages, and stay so without the script, without popovers, and for a click that asks for a new tab;
 *   - in Chrome, on each page and at six sizes, from every place: the whole list is in the window, or scrolls inside itself to its last entry. No word is cut, the page keeps its place and its
 *     width, a finger has 44 px;
 *   - the keyboard: Enter, Space, the arrows, Home, End, Tab, Escape, and the focus is back on the button. A click elsewhere closes it. What a screen reader is told;
 *   - a finger beside the sheet closes it and presses nothing under it. With reduced motion nothing moves;
 *   - each address in the app, with every archive refusing: the lens or the view that the entry names.
 *
 *   node tools/picker_check.js [part]     about a minute and a half; needs Chrome for all but the first two (else it says so and passes). No request leaves this computer.
 *   SHOTS=<folder> writes pictures.
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait, TOP } = require("./page.js"), only = process.argv[2];
const { GROUPS } = require("../js/live-menu.js"), Lens = require("../js/lens.js"), read = (f) => fs.readFileSync(path.join(TOP, f), "utf8");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } }, eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const PAGES = ["index.html", "worlds.html", "artemis.html", "models.html"], ALL = GROUPS.flatMap(g => g.items), SIZES = [[320, 568, 1], [402, 714, 1], [874, 292, 1], [820, 1090, 1], [1000, 700], [1440, 900]];

// ───────────────────────── the addresses ─────────────────────────
const RUNGS = /const RUNG = \/rung=\(([^)]+)\)/.exec(read("js/hso.js"))[1].split("|"), home = read("index.html"), known = JSON.parse(read("assets/data/live/events.json"));
const lensOf = (q) => Lens.LENSES.find(l => l.key === q.get("lens"));
for (const [name, says, to] of ALL) {
  const u = new URL(to, "http://x/"), q = u.searchParams, rung = (/rung=([^&]+)/.exec(u.hash) || [])[1];
  ok(name && says && u.pathname === "/app.html" && [...q.keys()].every(k => ["t", "lens", "open"].includes(k)), `${name}: an address of the app, and a few words: ${to}`);
  if (q.get("t") === "now") {
    if (q.has("lens")) ok(lensOf(q) && lensOf(q).name === name, `${name}: the lens ${q.get("lens")} is called ${(lensOf(q) || {}).name}`);
    if (u.hash) ok(RUNGS.includes(rung), `${name}: the app knows the view "${rung}"`);
    if (!q.has("lens") && !u.hash) eq(name, "Space weather", "the address that names nothing");
  } else {
    ok(home.includes(`href="${to.replace("&", "&amp;")}">${name}</a>`), `${name}: the home page links to it by the same name`);
    const e = known.find(e => e.t === q.get("t")), day = new Date(q.get("t")); ok(!!e, `${name}: one of the app's events`);
    ok(says.startsWith(`${day.getUTCDate()} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][day.getUTCMonth()]} ${day.getUTCFullYear()}`), `${name}: its day, ${says}`);
  }
}
eq([new Set(ALL.map(a => a[0])).size, new Set(ALL.map(a => a[2])).size], [ALL.length, ALL.length], "nothing twice");
const far = ALL.map(a => (/rung=(\w+)/.exec(a[2]) || [])[1]).filter(Boolean); eq(RUNGS.filter(r => !far.includes(r)), ["leo"], "every view but the globe's own, which the lenses are");
if (!Lens.LENSES.some(l => l.name === "Space weather")) console.log("  (js/lens.js has no lens Space weather yet: the address without a name opens the one it has as its first)");
// ───────────────────────── the markup ─────────────────────────
for (const p of PAGES) {
  const html = read(p), has = [...html.matchAll(/<(\w+)([^>]*) data-live-menu>/g)];
  eq(has.length, p === "index.html" ? 5 : 2, `${p}: the header, the drawer${p === "index.html" ? " and three launch buttons" : ""}`); ok(has.every(m => m[1] === "a" && / href="app\.html"$/.test(m[2])), `${p}: each a plain link`);
  ok(/<ul class="nav">[\s\S]*?data-live-menu[\s\S]*?<\/ul>/.test(html) && /id="drawer"[\s\S]*?data-live-menu[\s\S]*?<\/aside>/.test(html), `${p}: one in each`);
  ok(html.indexOf("js/live-menu.js") > 0 && html.indexOf("js/live-menu.js") < html.indexOf("js/site.js") && html.indexOf("css/site.css") < html.indexOf("css/live-menu.css"), `${p}: the script before js/site.js, the style after css/site.css`);
  const foot = html.slice(html.indexOf("<footer")); ok(/href="app\.html"/.test(foot) && !/data-live-menu/.test(foot), `${p}: a plain link in the footer`);
  eq([/live-menu\.js\?v=(\d+)/, /live-menu\.css\?v=(\d+)/, /site\.js\?v=(\d+)/].map(r => r.exec(html)[1]), [/live-menu\.js\?v=(\d+)/, /live-menu\.css\?v=(\d+)/, /site\.js\?v=(\d+)/].map(r => r.exec(home)[1]), `${p}: the same versions as on the home page`);
}
ok(!/It opens at the present/.test(home), "the home page does not say that the button opens at the present");

// ───────────────────────── in the browser ─────────────────────────
const KEYS = { Enter: 13, " ": 32, Escape: 27, Tab: 9, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35 };
/** What is seen of the list, and where: of the one beside its button, or of the drawer's. */
const SEE = `const d = document.getElementById("live-menu"), dr = [...document.querySelectorAll("#live-menu-drawer")].find(e => !e.hidden), on = !!d && (d.open || d.matches(":popover-open")), box = on ? d : dr && document.body.classList.contains("menu-open") ? dr : null;
  const t = [...document.querySelectorAll("[data-live-menu]")].filter(e => e.getAttribute("aria-expanded") === "true").length, a = document.activeElement, r = box && box.getBoundingClientRect();
  return { open: !!box, sheet: !!box && box.classList.contains("lm-sheet"), lit: t, focus: a && a.closest(".lm-body") ? a.querySelector("b").textContent : a && a.matches("[data-live-menu]") ? "the button" : a ? a.id || a.tagName : "", box: r && [r.left, r.top, r.right, r.bottom], page: [scrollX, scrollY, document.documentElement.scrollHeight, document.documentElement.clientWidth] };`;
async function page(open, address, w, h, touch, o = {}) {
  const P = await open(address, { w, h, answer: () => null, ...o });
  P.size = async (w, h, touch) => { await P.send("Emulation.setTouchEmulationEnabled", { enabled: !!touch, maxTouchPoints: 5 }); await P.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: touch ? 2 : 1, mobile: !!touch, screenWidth: w, screenHeight: h }); await wait(350); };
  P.key = async (key, more = {}) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: KEYS[key], ...(type === "keyDown" && (key === "Enter" || key === " ") ? { text: key === "Enter" ? "\r" : " " } : {}), ...more }); await wait(120); };
  P.finger = async (x, y) => { await P.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await wait(40); await P.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await wait(450); };
  P.see = () => P.js(SEE);
  P.shot = async (name) => { if (!process.env.SHOTS) return; const r = await P.send("Page.captureScreenshot", { format: "png" }); fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(r.data, "base64")); };
  /** The middle of a button once it stands still at a share of the window's height; null where it is not shown. */
  P.at = (sel, share) => P.js(`const e = document.querySelector(${JSON.stringify(sel)}); if (!e.getClientRects().length || !e.checkVisibility({ visibilityProperty: true })) return null; const S = document.documentElement.style, roll = e.closest("#drawer") || (e.closest("#head") ? null : document.scrollingElement);
    if (roll && ${share !== undefined}) { S.scrollBehavior = "auto"; const r = e.getBoundingClientRect(); roll.scrollTop += r.top + r.height / 2 - innerHeight * ${share || 0}; }
    for (let was = NaN, n = 0; n < 60; n++) { await new Promise(f => setTimeout(f, 50)); const y = e.getBoundingClientRect().top + document.documentElement.scrollHeight; if (y === was && n > 3) break; was = y; }
    const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];`);
  P.press = async (sel, share, touch) => { const at = await P.at(sel, share); if (!at) return false; if (touch) await P.finger(...at); else { await P.mouse(...at); await wait(400); } return true; };
  P.done = async (what) => { eq(P.errors, [], `${what}: no error in the page`); await P.close(); };
  if (w) await P.size(w, h, touch); return P;
}
/** The list that is open, held against the window: whole, each entry reached by scrolling inside it, no word cut, large enough. */
const FITS = `const d = document.getElementById("live-menu"), box = d && (d.open || d.matches(":popover-open")) ? d : [...document.querySelectorAll("#live-menu-drawer")].find(e => !e.hidden); if (!box) return null; const drawer = box.closest("#drawer"), roll = drawer || box.querySelector(".lm-body"), W = document.documentElement.clientWidth, H = innerHeight, out = [];
  await Promise.all(document.getAnimations().filter(a => box.contains(a.effect.target)).map(a => a.finished.catch(() => {})));
  const r = box.getBoundingClientRect(); if (!drawer && (r.left < 0 || r.top < 0 || r.right > W || r.bottom > H)) out.push("the list: " + [r.left, r.top, r.right, r.bottom].map(Math.round)); if (roll.scrollWidth > roll.clientWidth) out.push("wider than its place");
  const was = roll.scrollTop, all = [...box.querySelectorAll("a")], view = drawer ? { top: document.getElementById("head").getBoundingClientRect().bottom, bottom: H } : roll.getBoundingClientRect(); let low = 1e3;
  for (const a of all) { a.scrollIntoView({ block: "nearest", behavior: "instant" }); let q = a.getBoundingClientRect(); if (drawer && q.top < view.top) { roll.scrollBy({ top: q.top - view.top, behavior: "instant" }); q = a.getBoundingClientRect(); } low = Math.min(low, q.height);
    if (q.top < view.top - 1 || q.bottom > view.bottom + 1 || q.left < 0 || q.right > W) out.push(a.textContent + " cannot be reached: " + [q.left, q.top, q.right, q.bottom].map(Math.round)); const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); if (!hit || hit.closest("a") !== a) out.push(a.textContent + " lies under " + (hit && hit.className)); for (const e of [a, ...a.children]) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") out.push(e.textContent + " is cut"); }
  roll.scrollTo({ top: was, behavior: "instant" }); return { out, n: all.length, low, scrolls: roll.scrollHeight > roll.clientHeight + 1, x: box.querySelector(".lm-x") && box.querySelector(".lm-x").getClientRects().length ? Math.min(box.querySelector(".lm-x").offsetWidth, box.querySelector(".lm-x").offsetHeight) : null };`;
const NAV = ".nav [data-live-menu]", DRAWER = "#drawer [data-live-menu]", HERO = ".hero [data-live-menu]", LAUNCH = [HERO, "#observatory [data-live-menu]", ".tile [data-live-menu]"];

const C = {};
/** Every page, size and place. */
for (const p of PAGES) C[`sizes of ${p}`] = async (open) => {
  const P = await page(open, p, 1440, 900); await wait(800);
  for (const [w, h, touch] of SIZES) {
    await P.size(w, h, touch); const name = `${p} at ${w} x ${h}`, small = w <= 700 || h <= 500;
    eq(!!await P.at(NAV), w > 1180, `${name}: the header's list is there where the header has its links`);
    const places = [...(w > 1180 ? [[NAV]] : []), ...(p === "index.html" ? [[HERO, 0.5], ...(small ? [[LAUNCH[1], 0.3]] : [[HERO, 0.16], [HERO, 0.9], [LAUNCH[1], 0.5]]), [LAUNCH[2], 0.5]] : [])];
    for (const [sel, share] of places) {
      const what = `${name}, ${sel.split(" ")[0]}${share ? ` at ${share}` : ""}`; await P.at(sel, share); await wait(150); const a = (await P.see()).page; ok(await P.press(sel, undefined, touch), `${what}: the button is there`); const s = await P.see(); eq([s.open, s.sheet, s.lit], [true, small, 1], `${what}: the list opens, ${small ? "as a sheet" : "beside the button"}`); if (!s.open) continue;
      eq(s.page, a, `${what}: the page keeps its place, its length and its width`); const f = await P.js(FITS); eq([f.out, f.n], [[], ALL.length], `${what}: the whole list`); ok(f.low >= 44, `${what}: each entry is ${f.low} px tall`); if (small) ok(f.x >= 44, `${what}: and the cross ${f.x}`);
      if (w === 402 || w === 874 || !small) ok(!f.scrolls, `${what}: nothing of it needs scrolling`);
      if (!small) { const b = await P.js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.top, r.bottom];`); ok(s.box[1] >= b[1] - 1 || s.box[3] <= b[0] + 1, `${what}: the button is in sight beside it`); }
      if (share === 0.5 || sel === NAV) await P.shot(`${p.replace(".html", "")}-${w}x${h}-${sel.split(" ")[0].slice(1)}`); await P.key("Escape"); await wait(100); const e = await P.see(); eq([e.open, e.lit, e.focus, e.page], [false, 0, "the button", a], `${what}: Escape closes it, and the focus is on the button`);
    }
    // the drawer, which every size has
    await P.js("document.documentElement.style.scrollBehavior = 'auto'; scrollTo(0, 0)"); await wait(450);   // (the header is there at the top)
    ok(await P.press("#menu-btn", undefined, touch), `${name}: the menu opens`); await wait(500); eq((await P.see()).open, false, `${name}: the list stands folded in it`); const y = (await P.see()).page; await P.press(DRAWER, 0.6, touch); await wait(600); const s = await P.see(); eq([s.open, s.lit], [true, 1], `${name}: and unfolds`);
    const at = await P.js(`const r = document.querySelector(${JSON.stringify(DRAWER)}).getBoundingClientRect(), b = document.querySelector("#live-menu-drawer a").getBoundingClientRect(); return [r.top >= document.getElementById("head").getBoundingClientRect().bottom - 1, b.bottom <= innerHeight];`); eq(at, [true, true], `${name}: with its name and its first entry in sight`);
    if (s.open) { const f = await P.js(FITS); eq([f.out, f.n], [[], ALL.length], `${name}: the drawer's list`); ok(f.low >= 44, `${name}: in the drawer each is ${f.low} px tall`); } await P.shot(`${p.replace(".html", "")}-${w}x${h}-drawer`); eq((await P.see()).page, y, `${name}: the page under the drawer keeps its place`);
    await P.js(`document.querySelector("#live-menu-drawer a").focus({ preventScroll: true });`); await P.key("Escape"); let e = await P.see(); eq([e.open, e.focus, await P.js("return document.body.classList.contains('menu-open')")], [false, "the button", true], `${name}: Escape folds it`); await P.key("Escape"); e = await P.see(); eq([await P.js("return document.body.classList.contains('menu-open')"), e.focus], [false, "menu-btn"], `${name}: the next closes the drawer`); await wait(500);
  }
  await P.done(p);
};
C.keyboard = async (open) => {
  const P = await page(open, "models.html", 1440, 900); await wait(500); const focus = async () => (await P.see()).focus, names = ALL.map(a => a[0]), on = () => P.js(`document.querySelector(${JSON.stringify(NAV)}).focus();`);
  await on(); await P.key("Enter"); let s = await P.see(); eq([s.open, s.focus], [true, names[0]], "Enter opens the list at its first entry");
  const went = []; for (let i = 0; i < names.length; i++) { await P.key("ArrowDown"); went.push(await focus()); } eq(went, [...names.slice(1), names[0]], "the down arrow goes through all, and round"); await P.key("ArrowUp"); eq(await focus(), names.at(-1), "up, and round"); await P.key("Home"); eq(await focus(), names[0], "Home"); await P.key("End"); eq(await focus(), names.at(-1), "End");
  await P.key("Home"); await P.key("ArrowDown"); const row = []; for (let i = 0; i < 4; i++) { await P.key("ArrowRight"); row.push(await focus()); } eq(row, ["Moon", "Mars", "Torbert 2018 tail EDR", "Torbert 2018 tail EDR"], "right, to the entry beside, and no farther"); await P.key("ArrowLeft"); eq(await focus(), "Mars", "and left");
  await P.key("Escape"); s = await P.see(); eq([s.open, s.focus], [false, "the button"], "Escape closes, back on the button"); await P.key(" "); s = await P.see(); eq([s.open, s.focus], [true, names[0]], "Space opens it"); ok(await P.js("return scrollY === 0"), "and does not scroll the page"); await P.key("Escape");
  await P.key("ArrowUp"); eq(await focus(), names.at(-1), "the up arrow on the button opens it at the end"); await P.key("Tab"); s = await P.see(); eq(s.open, false, "Tab goes on past the last and closes it"); eq(await P.js("return document.activeElement.textContent"), "Videos", "to the header's next link");
  await P.key("Tab", { modifiers: 8 }); eq(await focus(), "the button", "Shift and Tab: the button again"); await P.key("ArrowDown"); eq(await focus(), names[0], "the down arrow opens it at the first"); await P.key("Tab"); eq(await focus(), names[1], "Tab goes through it too"); await P.key("Tab", { modifiers: 8 }); await P.key("Tab", { modifiers: 8 }); s = await P.see(); eq([s.open, s.focus], [true, "the button"], "back from the first to the button, still open"); await P.key("Enter"); eq((await P.see()).open, false, "Enter closes it");
  // as a sheet: the page behind is out of reach
  await P.size(402, 714, 1); await P.js("location.href = 'index.html'"); await wait(600); await P.until("return document.readyState === 'complete' && !!document.querySelector('.hero [data-live-menu][role=button]')"); await P.js(`document.querySelector(${JSON.stringify(HERO)}).focus();`); await P.key("Enter"); await wait(300); s = await P.see(); eq([s.open, s.sheet, s.focus], [true, true, names[0]], "the sheet opens at its first entry");
  const out = new Set(); for (let i = 0; i < names.length + 6; i++) { await P.key("Tab"); out.add(await P.js("const a = document.activeElement; return a === document.body || !!a.closest('#live-menu')")); } eq([...out], [true], "Tab does not leave the sheet for the page behind it"); await P.key("Escape"); s = await P.see(); eq([s.open, s.focus], [false, "the button"], "Escape");
  await P.done("keyboard");
};
C["mouse and finger"] = async (open) => {
  const P = await page(open, "index.html", 1440, 900); await wait(800);
  await P.press(NAV); eq((await P.see()).open, true, "a click opens it"); await P.press(NAV); eq((await P.see()).open, false, "a second one closes it"); await P.press(NAV); await P.mouse(300, 600); await wait(200); eq((await P.see()).open, false, "a click elsewhere");
  await P.press(HERO); let s = await P.see(); await P.press(NAV); const t = await P.see(); eq([s.open, t.open, t.lit, await P.js(`return document.querySelector(${JSON.stringify(NAV)}).getAttribute("aria-expanded")`)], [true, true, 1, "true"], "from one button to another: one list, at the second"); await P.key("Escape");
  await P.press(NAV); await P.js("document.documentElement.style.scrollBehavior = 'auto'; scrollTo(0, 700)"); await wait(500); eq([(await P.see()).open, await P.js("return document.getElementById('head').classList.contains('hidden')")], [true, false], "the header stays while its list is open"); await P.key("Escape");
  await P.press(HERO, 0.5); await P.js("scrollBy(0, 60)"); await wait(200); const gap = await P.js(`const a = document.querySelector(${JSON.stringify(HERO)}).getBoundingClientRect(), b = document.getElementById("live-menu").getBoundingClientRect(); return [Math.round(Math.min(Math.abs(a.top - b.bottom), Math.abs(b.top - a.bottom)))];`); eq([(await P.see()).open, gap[0]], [true, 10], "a launch button's list goes with the page"); await P.js("scrollTo(0, 4000)"); await wait(300); eq((await P.see()).open, false, "and closes when its button is out of sight"); await P.js("scrollTo(0, 0)"); await wait(300);
  await P.press(NAV); await P.size(1100, 800); eq((await P.see()).open, false, "a window that becomes too narrow for the header's links closes it"); await P.size(1440, 900);
  // a click for a new tab is a link's: nobody takes it
  eq(await P.js(`return [["metaKey"], ["ctrlKey"], ["shiftKey"], []].map(k => { let took = null; const e = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, ...Object.fromEntries(k.map(x => [x, true])) }); const see = (v) => { took = v.defaultPrevented; v.preventDefault(); }; window.addEventListener("click", see, { once: true }); document.querySelector(${JSON.stringify(NAV)}).dispatchEvent(e); return took; });`), [false, false, false, true], "a click with Command, Control or Shift is left to the browser"); await P.key("Escape");
  eq(await P.js(`const a = [...document.querySelectorAll("#live-menu a")]; return [a.length, a.every(x => x.href.includes("/app.html?t=") && !x.target)];`), [ALL.length, true], "the entries are links");
  // what a screen reader is told
  await P.press(NAV); const { nodes } = await P.send("Accessibility.getFullAXTree"), of = (role, name) => nodes.find(n => !n.ignored && n.role.value === role && String((n.name || {}).value).toLowerCase() === name.toLowerCase()), prop = (n, k) => ((n && n.properties || []).find(p => p.name === k) || { value: {} }).value.value, b = of("button", "Helios Live");
  ok(b && prop(b, "expanded") === true && /dialog/.test(String(prop(b, "hasPopup"))), "a button, Helios Live, that is open"); ok(of("dialog", "Open Helios Live at"), "the list has a name"); for (const g of GROUPS) ok(of("list", g.name), `the group ${g.name}`); for (const [name, says] of ALL) ok(of("link", `${name} ${says}`), `the link ${name}`); await P.key("Escape");
  // a phone: beside the sheet lies a link; the finger closes the sheet and does not press it
  await P.size(402, 714, 1); await P.press(HERO, 0.5, true); s = await P.see(); eq([s.open, s.sheet], [true, true], "a finger opens the sheet"); eq(await P.js("return [document.activeElement.id, getComputedStyle(document.activeElement).outlineStyle]"), ["live-menu", "none"], "with no ring on an entry"); await P.js("window.__hit = 0; document.addEventListener('click', (e) => { if (!e.target.closest('#live-menu')) window.__hit++; }, true);");
  ok(s.box[1] > 20, `there is page beside it (${Math.round(s.box[1])} px above)`); await P.finger(200, s.box[1] / 2); s = await P.see(); eq([s.open, await P.js("return window.__hit")], [false, 0], "a finger beside it closes it and presses nothing"); await P.press(HERO, 0.5, true); await P.press(".lm-x", undefined, true); eq((await P.see()).open, false, "the cross closes it");
  // a small screen: the finger scrolls the list, and never the page behind it
  await P.size(320, 568, 1); await P.press(HERO, 0.5, true); s = await P.see(); const last = () => P.js(`const q = [...document.querySelectorAll("#live-menu a")].at(-1).getBoundingClientRect(), b = document.querySelector("#live-menu .lm-body").getBoundingClientRect(); return q.bottom <= b.bottom + 1;`), pull = () => P.send("Input.synthesizeScrollGesture", { x: 160, y: 400, yDistance: -350, gestureSourceType: "touch", speed: 1600 });
  eq(await last(), false, "320 x 568: the list is longer than the sheet"); await pull(); await wait(300); eq(await last(), true, "a finger scrolls it to its last entry"); await pull(); await wait(300); eq((await P.see()).page, s.page, "and the page behind stays"); await P.key("Escape");
  await P.size(402, 714, 1); await P.press(HERO, 0.5, true); s = await P.see(); await pull(); await P.send("Input.synthesizeScrollGesture", { x: 200, y: s.box[1] / 2 + 20, yDistance: -60, gestureSourceType: "touch", speed: 800 }); await wait(300); eq((await P.see()).page, s.page, "402 x 714: nor where the list needs no scrolling, nor beside the sheet"); await P.key("Escape");
  // a low window: neither over nor under the button is there room for all of it
  await P.size(1240, 520); await P.press(NAV); let f = await P.js(FITS); eq([f.out, f.scrolls], [[], false], "1240 x 520: the header's list is whole"); await P.key("Escape"); await P.press(HERO, 0.5); s = await P.see(); f = await P.js(FITS); const btn = await P.js(`const r = document.querySelector(${JSON.stringify(HERO)}).getBoundingClientRect(); return [r.top, r.bottom];`);
  eq([f.out, f.scrolls, s.box[1] >= btn[1] || s.box[3] <= btn[0]], [[], true, true], "1240 x 520: a launch button's list stays in the window, beside its button, and scrolls inside itself"); await P.key("Escape"); await P.size(402, 714, 1);
  // another page and back: the list is shut
  await P.press(HERO, 0.5, true); await P.js("window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))"); eq((await P.see()).open, false, "a page that is left puts it away"); await P.done("mouse");
  // what moves
  const M = await page(open, "index.html", 1440, 900); await wait(500); const moves = () => M.js("return document.getAnimations().filter(a => a.effect.target.closest('#live-menu, [data-live-menu]')).length"); for (const [w, h, t] of [[1440, 900], [402, 714, 1]]) { await M.size(w, h, t); for (const v of ["no-preference", "reduce"]) { await M.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: v }] }); const at = await M.at(HERO, 0.5); await M.js(`document.querySelector(${JSON.stringify(HERO)}).click();`); const n = await moves(); ok(v === "reduce" ? !n : n > 0, `${w} x ${h}, ${v}: ${n} things move`); ok(!!at, "there"); await wait(300); await M.key("Escape"); await wait(200); } } await M.done("motion");
};
C["plain links"] = async (open) => {
  const plain = `return [...document.querySelectorAll("[data-live-menu]")].map(e => e.tagName + e.getAttribute("href") + (e.getAttribute("role") || "") + !!e.querySelector(".lm-v"))`;
  const P = await page(open, "index.html", 1440, 900, 0, { hook: "delete HTMLElement.prototype.showPopover;" }); eq(await P.js(plain), ["Aapp.htmlfalse", "Aapp.htmlbuttontrue", "Aapp.htmlfalse", "Aapp.htmlfalse", "Aapp.htmlfalse"], "a browser without popovers: links, and the drawer has the list"); await P.done("no popovers");
  const Q = await page(open, "index.html", 1440, 900, 0, { hook: "if (location.pathname.endsWith('index.html')) { const was = document.querySelectorAll; document.querySelectorAll = function (q) { return q.includes('data-live-menu') ? [] : was.call(this, q); }; }" }); eq(await Q.js(`return [...document.body.getElementsByTagName("a")].filter(e => e.hasAttribute("data-live-menu")).map(e => e.getAttribute("href") + (e.getAttribute("role") || ""))`), Array(5).fill("app.html"), "without the script's work: links");
  ok(await Q.press(NAV) && await Q.until("return location.pathname.endsWith('/app.html')", 8000), "and the link opens Helios Live"); await Q.close();
};
/** Each address in the app. */
const VIEWS = ALL.filter(a => /t=now/.test(a[2]));
for (let k = 0; k < 3; k++) C[`addresses ${k + 1}`] = async (open) => {
  for (const [name,, to] of VIEWS.filter((v, i) => i % 3 === k)) {
    const P = await open(to, { w: 1280, h: 800, answer: () => null }); ok(await P.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && document.querySelector('.hv-lens b'))", 40e3), `${name}: the view opens`); await wait(900);
    const v = await P.js("const s = HSO_STAGE.scene; return { rung: s.rung, lens: document.querySelector('.hv-lens b').textContent, now: !!window.HSO_NOW_AT }"), rung = (/rung=(\w+)/.exec(to) || [, "leo"])[1]; eq([v.now, v.rung], [true, rung], `${name}: the present, and its view`);
    if (rung === "leo") eq(v.lens, name === "Space weather" && !Lens.LENSES.some(l => l.name === name) ? Lens.LENSES[0].name : name, `${name}: the lens`); eq(P.errors, [], `${name}: no error`); await P.close();
  }
};

const parts = Object.fromEntries(Object.entries(C).filter(([k]) => !only || k.includes(only)));
// (four at once: the pages draw)
let busy = 0; for (const [k, f] of Object.entries(parts)) parts[k] = async (open) => { while (busy >= 4) await wait(100); busy++; try { await f(open); } finally { busy--; } };
run(parts, (name, e) => ok(false, `${name}: ${e.message}`), 400e3).then(() => { console.log(fails ? `picker: ${fails} of ${passes + fails} failed` : `picker: ${passes} checks passed`); process.exit(fails ? 1 : 0); });

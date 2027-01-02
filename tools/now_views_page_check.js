#!/usr/bin/env node
/* The column at the left of Helios Live's present (app.html?t=now) from view to view, in headless Chrome: each view has a sentence and lines of its own, they change in the frame that shows the view,
 * the lines stand still from one view near Earth to the next, and from one far view to the next, which open with their lines folded, a part stays open only where a line of the new view opens it, the keyboard and a screen reader can follow, and the file that the Sun's lines
 * alone are made of is asked for when its view opens, and not before. On the globe nothing has changed.
 *
 * NOAA's and NASA's answers are those of tools/conditions_sets.js, every other host is refused. None of the requests leaves this computer.
 * Run: node tools/now_views_page_check.js      (exit status 1 on any failure; about half a minute)      SHOTS=<folder> also writes pictures.
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait } = require("./page.js"), SETS = require("./conditions_sets.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const eq = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
/** What the column says: its sentence, its lines' names, and where they stand. */
const SEE = `const q = (s) => document.querySelector(s), box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round); };
  return { rung: HSO_STAGE.scene.rung, say: q(".ng-say").textContent.replace(/\\u00a0/g, " "), rows: [...document.querySelectorAll(".ng-rows [data-row]")].map(e => e.dataset.row), at: box(q(".ng-rows")), name: q(".ng-col").getAttribute("aria-label"), live: q(".ng-top").getAttribute("aria-live"),
    open: [...document.querySelectorAll(".now-panel")].filter(e => !e.hidden && e.offsetWidth).map(e => e.querySelector(".np-h b").textContent), text: q(".ng-rows").innerText.replace(/\\u00a0/g, " ") };`;
const ROWS = { leo: ["aurora", "wind", "ahead", "day", "sun", "craft", "all"], sun: ["cmes", "flares", "regions", "radiation", "wind", "ahead", "all"], mag: ["mp", "wind", "ring", "activity", "craft", "ahead", "all"], l1: ["wind", "way", "earth", "cmes", "ahead", "all"], moon: ["place", "tail", "wind", "radiation", "artemis", "all"],
  mars: ["cmes", "data", "bounds", "face", "far", "all"], mercury: ["cmes", "data", "bounds", "face", "far", "all"], jupiter: ["juno", "io", "bounds", "cmes", "far", "all"], interstellar: ["voyager1", "voyager2", "newHorizons", "edge", "data", "all"] };
const FAR = [["mars", "Mars at the present"], ["mercury", "Mercury at the present"], ["jupiter", "Jupiter at the present"], ["interstellar", "The far heliosphere at the present"]];
/** The present with the answers of a set. T.asked: the addresses at NOAA that were asked for. */
async function present(open, { set = "storm", hash = "", w = 1440, h = 900, hook, zone = "America/Anchorage", change = (url, a) => a } = {}) {
  const answer = SETS.open(set), asked = [];
  const T = await open(`app.html?t=now${hash}`, { w, h, zone, hook, answer: async (url) => { const u = new URL(url); if (u.hostname === "services.swpc.noaa.gov") asked.push(u.pathname); if (!/noaa\.gov$|ccmc\.gsfc\.nasa\.gov$/.test(u.hostname)) return null;
    const a = change(url, await answer(url)); return a === undefined || a === "fail" || a === "stall" ? null : { body: typeof a === "string" ? a : JSON.stringify(a), type: typeof a === "string" ? "text/plain" : "application/json" }; } });
  T.asked = asked; T.see = () => T.js(SEE);
  T.shot = async (name) => { if (!process.env.SHOTS) return; const r = await T.send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(r.data, "base64")); };
  T.view = async (k) => { const at = `(document.querySelector(".hso-row.rungs [data-rung=${k}]") || document.querySelector("[data-rung=${k}]"))`;
    if (k === "mars" || k === "mercury") await T.js(`${at}.click()`); else { await T.js(`${at}.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" })`); await T.click(`.hso-row.rungs [data-rung=${k}]`); }
    if (!await T.until(`return HSO_STAGE.scene.rung === "${k}"`, 8e3)) throw new Error(`the view ${k} does not open`); };
  T.key = async (k) => { for (const type of ["keyDown", "keyUp"]) await T.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: { Enter: 13, Escape: 27, Tab: 9 }[k], ...(k === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); };
  await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && document.querySelector('.ng-rows [data-row=all]'))");
  await T.until("return HSO_NOW.data.flares && HSO_NOW.data.dst.length && HSO_NOW.data.scales && HSO_NOW.rows().length && /CME|DONKI/.test(document.querySelector('.ng-rows').innerText)", 30e3);
  return T;
}
const CHECKS = {
  "from view to view": async (open) => {
    const T = await present(open); let s = await T.see(); const globe = s;
    eq([s.rung, s.rows, s.name], ["leo", ROWS.leo, "The present"], "the globe: its six lines and All readings"); ok(/^Extreme geomagnetic storm \(G5\)\. The aurora may be seen as far south as/.test(s.say), `and its sentence: ${s.say}`);
    ok(!T.asked.includes("/json/solar_regions.json"), "the list of active regions is not asked for on the globe");
    const tops = {};
    for (const [k, name, say] of [["sun", "The Sun at the present", /^Minor radiation storm \(S1\)\. (A solar eruption \(CME\)|Two solar eruptions \(CMEs\)) may reach Earth (today|tomorrow|on \w+day)\.$/], ["mag", "The magnetosphere at the present", /^Extreme geomagnetic storm \(G5\)\. In the model, some satellites may be outside Earth's magnetic field\.$/], ["l1", "L1 at the present", /^Fast solar wind at L1, \d+ km\/s\. It reaches Earth in about \d+ minutes\.$/], ["moon", "The Moon at the present", /^Minor radiation storm \(S1\) near Earth\. The Moon has no air/]]) {
      // the lines are looked at in the frame in which the view changes, and nothing in between is seen
      await T.js(`window.__seen = []; const was = ${JSON.stringify("")}; window.addEventListener("hso-rung", (e) => window.__seen.push([e.detail, [...document.querySelectorAll(".ng-rows [data-row]")].map(x => x.dataset.row).join()]), { once: true });`);
      await T.view(k); const first = await T.js("return window.__seen[0]"); s = await T.see(); tops[k] = s.at;
      eq(first, [k, ROWS[k].join()], `${k}: its lines are there when the page hears of the view`); eq([s.rows, s.name, s.live], [ROWS[k], name, "polite"], `${k}: its lines, its name, and a screen reader is told politely`); ok(say.test(s.say), `${k}: its sentence: ${s.say}`);
      ok(!/[Aa]urora/.test(s.say + s.text), `${k}: nothing of the aurora`);
      await wait(700); await T.shot(`${k}-1440`);
    }
    eq([tops.sun, tops.l1, tops.moon], [tops.mag, tops.mag, tops.mag], "the lines stand in the same place beside the Sun, the magnetosphere, L1 and the Moon"); eq([tops.mag[0], tops.mag[2]], [globe.at[0], globe.at[2]], "and in the globe's column");
    ok(T.asked.filter(a => a === "/json/solar_regions.json").length === 1, `the list of active regions was asked for once, for the Sun: ${T.asked.filter(a => /regions/.test(a)).length}`);
    await T.view("sun"); ok(/3 sunspot groups/.test(await T.until("const s = document.querySelector('[data-row=regions]').innerText; return /groups/.test(s) && s", 5e3)), "and its line is there");
    await T.view("leo"); await T.until("return !!HSO_STAGE.scene.leoSeat()", 4e3); s = await T.see(); eq([s.rows, s.say, s.at.join(), s.name], [globe.rows, globe.say, globe.at.join(), "The present"], "back on the globe all is as it was");
    eq(T.errors, [], "no error"); await T.close();
  },
  "the far views": async (open) => {
    const T = await present(open); await T.view("mag"); let s = await T.see(); const near = s; const shown = "const r = document.querySelector('.ng-rows'); return !!r.offsetHeight";
    ok(await T.js(shown), "the magnetosphere: its lines stand open");
    for (const [k, name] of FAR) { await T.view(k); await T.until("return !/^Loading/.test(document.querySelector('.ng-say').textContent)", 5e3); await wait(300); s = await T.see(); eq([s.rows, s.name, s.live], [ROWS[k], name, "polite"], `${k}: its lines, its name, and a screen reader is told politely`); ok(!(await T.js(shown)), `${k}: the lines are folded at first`);
      ok(s.say.length > 40 && /\.$/.test(s.say) && !/[Aa]urora|geomagnetic|Earth's magnetic/.test(s.say + s.text), `${k}: a sentence of its own, and nothing of Earth's aurora: ${s.say}`); await T.shot(`${k}-folded-1440`); }
    // opened once, they stay open from one to the next, in one place
    await T.view("mars"); await T.js("document.querySelector('.ng-fold').click()"); await wait(200); const tops = [];
    for (const [k] of FAR) { await T.view(k); await wait(300); s = await T.see(); ok(await T.js(shown), `${k}: the lines stay open`); tops.push(s.at.join()); await T.shot(`${k}-1440`); } eq(new Set(tops).size, 1, `the lines of the four stand in one place: ${tops.join(" | ")}`);
    eq(await T.js("return [...document.querySelectorAll('.ng-rows [data-row]')].filter(e => /^(…|—)?$/.test((e.children[1] || {}).textContent || '')).map(e => e.dataset.row)"), [], "Interstellar: each line has its value");
    // two lines open one part: the keyboard goes back to the line that was pressed
    await T.js("document.querySelector('[data-row=voyager2]').focus()"); await T.key("Enter"); await wait(150); s = await T.see(); eq(s.open.length, 1, "Voyager 2: its part"); ok(await T.js("return !!document.activeElement.closest('.now-panel')"), "with the keyboard in it");
    await T.key("Escape"); await wait(150); eq(await T.js("return document.activeElement.dataset.row || document.activeElement.className"), "voyager2", "closed, the keyboard is back on Voyager 2, not on Voyager 1");
    await T.view("mag"); await wait(200); s = await T.see(); eq([s.rows, s.at], [near.rows, near.at], "and beside the magnetosphere all stands where it was");
    // the way past the bar goes to the first line that can be pressed: the Moon's first is no button
    await T.view("moon"); eq(await T.js("const e = document.querySelector('.ng-skip'); e.focus(); e.click(); return [document.activeElement.tagName, document.activeElement.dataset.row]"), ["BUTTON", "tail"], "Skip to the present: on the Moon's first line with a part");
    eq(T.errors, [], "no error"); await T.close();
  },
  "a far view whose table comes last": async (open) => {
    // the CMEs reach the planets too: their sentences are short, and the Voyagers' is long and not known before their table is loaded
    const on = (h) => new Date(Date.now() + h * 3600e3).toISOString().slice(0, 16) + "Z", change = (url, a) => { if (!Array.isArray(a) || !a.some(c => c && c.cmeAnalyses)) return a; const q = JSON.parse(JSON.stringify(a)), e = q.flatMap(c => c.cmeAnalyses.flatMap(x => x.enlilList || [])); if (e.length) e[0].impactList = [["Mars", 80], ["BepiColombo", 30], ["Juno", 200]].map(([location, h]) => ({ location, arrivalTime: on(h), isGlancingBlow: false })); return q; };
    const T = await present(open, { change }); await T.view("mars"); await T.js("document.querySelector('.ng-fold').click()"); await wait(300); const tops = [], says = [];
    for (const [k] of FAR) { await T.view(k); await T.until("return !/^Loading/.test(document.querySelector('.ng-say').textContent)", 5e3); await wait(200); const s = await T.see(); tops.push(s.at[1]); says.push(s.say); }
    ok(says.slice(0, 3).every((s, i) => /^(A solar eruption \(CME\)|Two solar eruptions \(CMEs\)) may reach /.test(s) && s.includes(["Mars", "Mercury", "Jupiter"][i]) && s.length < 75), `a CME leads at the three planets: ${says.join(" | ")}`); eq(new Set(tops).size, 1, `the lines of the four stand at one height: ${tops.join()}`); eq(T.errors, [], "no error"); await T.close();
  },
  "a far view's address": async (open) => {
    // each frame from the first on is looked at: its lines, which are folded at first, must not stand open until the view is drawn
    const T = await present(open, { hash: "#rung=jupiter", hook: "window.__open = 0; window.__frames = 0; (function look() { const r = document.querySelector('.ng-rows'); if (r && r.querySelector('[data-row]')) { window.__frames++; if (r.offsetHeight) window.__open++; } requestAnimationFrame(look); })();" });
    await wait(500); const [n, all] = await T.js("return [window.__open, window.__frames]"), s = await T.see(); eq([s.rung, s.rows, s.name], ["jupiter", ROWS.jupiter, "Jupiter at the present"], "an address that names Jupiter opens with its lines"); ok(n === 0 && all > 10, `folded from the first frame on: open in ${n} of ${all}`);
    eq(T.errors, [], "no error"); await T.close();
  },
  "the parts behind the lines": async (open) => {
    const T = await present(open, { hash: "#rung=sun" }); let s = await T.see(); eq([s.rung, s.rows], ["sun", ROWS.sun], "an address that names the Sun opens with its lines");
    await T.until("return /groups/.test(document.querySelector('[data-row=regions]').innerText)", 5e3);
    const part = (k) => T.js(`document.querySelector('.ng-rows [data-row=${k}]').click(); await new Promise(r => setTimeout(r, 120)); const p = [...document.querySelectorAll(".now-panel")].find(e => !e.hidden && e.offsetWidth), o = { title: p && p.querySelector(".np-h b").textContent, text: p ? p.innerText.replace(/\\u00a0/g, " ") : "", on: !!p && p.contains(document.activeElement), sections: p ? [...p.querySelectorAll(".np-sec:not([hidden])")].map(e => e.dataset.k) : [] };
      document.activeElement.click(); await new Promise(r => setTimeout(r, 120)); return [o, document.activeElement.dataset.row, [...document.querySelectorAll(".now-panel")].filter(e => !e.hidden && e.offsetWidth).length];`);
    for (const [k, title, sections, text] of [["cmes", "Solar eruptions (CMEs)", [], /The CME of .* may reach Earth about .*give or take 12 hours/], ["flares", "Flares", ["sun"], /X3\.9, strong radio blackout \(R3\)[\s\S]*Each|X3\.9, strong radio blackout \(R3\)/], ["regions", "Active regions", [], /Region 4705 at N05E69: 17 spots, area 380, magnetic class beta-gamma-delta/],
      ["radiation", "Radiation", ["cond", "sun"], /S1 begins at 10 pfu/], ["wind", "Solar wind", ["wind", "mp"], /Speed/], ["ahead", "Next three days", ["cond", "alerts"], /highest Kp in NOAA's forecast is 9 \(G5\).*UTC/]]) {
      const [o, back, left] = await part(k); eq([o.title, o.sections, o.on, back, left], [title, sections, true, k, 0], `the Sun's ${k}: its part with the keyboard in it, and back on the line`); ok(text.test(o.text), `and what it says: ${o.text.slice(0, 200)}`); }
    await T.view("mag");
    for (const [k, title, sections, text] of [["mp", "Magnetopause and bow shock", ["mp"], /R.?E are \d\d,\d00 km from Earth's center/], ["ring", "Ring current", ["geo"], /Lowest in the last 24 hours: −\d+ nT/], ["activity", "Last 24 hours", ["geo"], /Extreme geomagnetic storm/], ["craft", "Magnetopause and spacecraft", ["mp", "craft"], /./]]) {
      const [o, back, left] = await part(k); eq([o.title, o.sections, o.on, back, left], [title, sections, true, k, 0], `the magnetosphere's ${k}: its part, and back`); ok(text.test(o.text.replace(/\n/g, "")), `and what it says: ${o.text.slice(0, 200)}`); }
    // a part stays where the next view has it too, and goes where it has not
    await T.js("document.querySelector('[data-row=ahead]').click()"); await T.view("sun"); s = await T.see(); eq(s.open, ["Next three days"], "the next three days stay open from the magnetosphere to the Sun");
    await T.key("Escape"); await wait(100); await T.js("document.querySelector('[data-row=regions]').click()"); await T.view("mag"); s = await T.see(); eq([s.open, s.rows], [[], ROWS.mag], "the active regions do not: the lines of the magnetosphere stand there"); eq(await T.js("return document.activeElement.dataset.rung || ''"), "mag", "and the keyboard is on the button of the view");
    await T.view("leo"); await T.js("document.querySelector('[data-row=aurora]').click()"); await T.view("sun"); s = await T.see(); eq(s.open, [], "the Aurora part closes beside the Sun");
    // one part, another planet: its title goes with the view
    await T.view("mars"); await T.js("const f = document.querySelector('.ng-fold'); if (f.getAttribute('aria-expanded') === 'false') f.click(); document.querySelector('[data-row=cmes]').click()"); await wait(150); eq((await T.see()).open, ["Solar eruptions toward Mars"], "the CMEs toward Mars"); await T.view("jupiter"); await wait(150); eq((await T.see()).open, ["Solar eruptions toward Jupiter"], "… and beside Jupiter those toward Jupiter"); ok(/Juno, which orbits Jupiter/.test(await T.js("return [...document.querySelectorAll('.now-panel')].find(e => !e.hidden && e.offsetWidth).innerText")), "… with its words"); await T.key("Escape"); await wait(100);
    // a line without a part is no button
    await T.view("l1"); eq(await T.js("const e = document.querySelector('[data-row=way]'), b = document.querySelector('[data-row=wind]'); e.click(); await new Promise(r => setTimeout(r, 100)); const A = e.getBoundingClientRect(), B = b.getBoundingClientRect(); return [e.tagName, [...document.querySelectorAll('.now-panel')].filter(x => !x.hidden && x.offsetWidth).length, Math.round(A.left) === Math.round(B.left), Math.round(A.width) === Math.round(B.width), getComputedStyle(e, '::after').content]"), ["DIV", 0, true, true, "none"], "what is on its way from L1: a line, not a button, in the same place");
    eq(T.errors, [], "no error"); await T.close();
  },
  "a part beside a quiet lens": async (open) => {
    // the globe under a quiet lens has no lines: what was opened beside another view is closed when it comes back
    const T = await present(open, { hash: "&lens=weather#rung=mag" }); await T.js("document.querySelector('[data-row=wind]').click()"); await wait(200); eq((await T.see()).open, ["Solar wind"], "the wind beside the magnetosphere"); await T.view("leo"); await wait(900); eq([await T.js("return document.body.classList.contains('ng-quiet')"), (await T.see()).open], [true, []], "back on the globe under Weather: no part stands over it");
    await T.view("mag"); await wait(300); eq([(await T.see()).open, (await T.see()).rows], [[], ROWS.mag], "and the magnetosphere has its lines again"); eq(T.errors, [], "no error"); await T.close();
  },
  "a phone": async (open) => {
    const T = await present(open, { w: 402, h: 714 });
    for (const k of ["mag", "sun", "l1", "moon", "mars", "mercury", "jupiter", "interstellar"]) { await T.view(k); await wait(500); const s = await T.see(); eq(s.rows, ROWS[k], `402 × 714, ${k}: its lines`); eq(await T.js("const e = document.querySelector('.ng-say'), c = document.querySelector('.ng-head').getBoundingClientRect(), r = e.getBoundingClientRect(); return [r.left >= 0 && r.right <= innerWidth, r.top >= c.top - 1 && r.bottom <= innerHeight, document.documentElement.scrollWidth <= innerWidth]"), [true, true, true], `402 × 714, ${k}: the sentence is whole on the screen, and nothing goes past its side`); await T.shot(`${k}-402`); }
    // the sheet raised as high as it goes: no line goes past the side, none is cut short, and the view's buttons, its cards and the time bar are clear of one another (with a finger, for which the cards are higher)
    await T.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    for (let i = 0; i < 2; i++) { await T.js("document.querySelector('.ng-col .ng-grab').click()"); await wait(500); }
    for (const k of ["interstellar", "jupiter", "mercury", "mars", "moon", "l1", "sun", "mag"]) { await T.view(k); await wait(400); const r = await T.js("const q = [...document.querySelectorAll('.ng-rows [data-row] *')].filter(e => e.offsetWidth); return [q.length > 10, q.filter(e => { const b = e.getBoundingClientRect(); return b.left < 0 || b.right > innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1 && e.clientWidth; }).map(e => e.textContent), document.documentElement.scrollWidth <= innerWidth]"); eq(r, [true, [], true], `402 × 714, ${k}, the sheet raised: each line within the screen`);
      const o = await T.js("const box = (q) => [...document.querySelectorAll(q)].filter(e => e.offsetWidth).map(e => e.getBoundingClientRect()), foot = Math.max(...box('.hso-chips').map(r => r.bottom)), bar = box('.hso-time')[0], cards = box('.hso-far, .hso-jupbox > *'); return { high: /: high\\./.test(document.querySelector('.ng-col .ng-grab').getAttribute('aria-label')), under: Math.round(Math.min(bar.top, ...cards.map(r => r.top)) - foot), over: Math.round(bar.top - Math.max(0, ...cards.map(r => r.bottom))), n: cards.length }");
      ok(o.high && o.under > 0 && o.over > 0 && (o.n > 0) === FAR.some(q => q[0] === k), `402 × 714, ${k}, the sheet at its highest: the buttons, the cards and the time bar are clear of one another: ${JSON.stringify(o)}`); await T.shot(`${k}-402-up`); }
    eq(T.errors, [], "no error"); await T.close();
  },
  "a phone: where the view stands over the sheet": async (open) => {
    // the strip of time fades for 180 ms when the globe is left, and takes its room in the sheet as long: a view that was fitted then stood high and small, until something else drew it again
    for (const calm of [false, true]) {
      const T = await present(open, { set: "quiet", w: 402, h: 874 }), how = calm ? "without motion" : "as it opens";
      if (calm) await T.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      await T.js("document.querySelector('.ng-col .ng-grab').click()"); await wait(700);
      await T.js("const s = HSO_STAGE.scene, r = s.redraw; window.__fit = []; s.redraw = (...a) => { window.__fit.push([s.rung, document.querySelector('.ng-strip').clientHeight]); return r.apply(s, a); };");
      await T.view("sun"); await wait(1500);
      const fits = await T.js("return window.__fit"); ok(fits.some(([k, h]) => k === "sun" && h === 0), `the Sun on a phone, ${how}: it is drawn again once the strip is gone: ${JSON.stringify(fits)}`);
      const sun = () => T.js("const c = document.querySelector('#stage-body canvas'), g = c.getContext('2d'), z = c.width / c.offsetWidth, x = Math.round(c.width / 2), h = c.height, d = g.getImageData(x, 0, 1, h).data; const ys = []; for (let y = 0; y < h; y++) if (d[4 * y] > 240 && d[4 * y + 1] > 220 && d[4 * y + 2] < 140) ys.push(y / z); return ys.length ? Math.round((ys[0] + ys[ys.length - 1]) / 2) : null;");
      const at = await sun(); await T.js("HSO_STAGE.scene.redraw()"); await wait(400); eq([typeof at, at], ["number", await sun()], `the Sun on a phone, ${how}: it stands where a fresh picture has it`);
      await T.shot(`sun-phone-${calm ? "calm" : "open"}`); eq(T.errors, [], "no error"); await T.close();
    }
  },
  "what the view itself has to say": async (open) => {
    // (here every archive of NASA's refuses: the view says so at its foot, with a link. The lines reach down there in a window of this height)
    const T = await present(open, { w: 1280, h: 800 });
    for (const k of ["mag", "sun", "l1"]) { await T.view(k); const v = await T.until("const e = document.querySelector('.hso-again'); if (!e || e.hidden || !e.offsetWidth) return null; const r = e.getBoundingClientRect(), c = document.querySelector('.ng-rows').getBoundingClientRect(); return { seen: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e, over: r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top, x: Math.round(r.left) };", 15e3);
      ok(v && v.seen && !v.over, `1280 × 800, ${k}: Ask again is there, clear of the lines: ${JSON.stringify(v)}`); await wait(900); await T.shot(`${k}-1280`);
      const gone = await T.js("return [...document.querySelectorAll('.ng-rows small')].filter(e => !e.offsetHeight).length"); ok(gone <= 1, `1280 × 800, ${k}: the second lines, which say whose numbers they are, have their room, in a storm too: ${gone} without`); }   // (one may go: how many words the Kp has changes with the hour)
    // in a lower window the last of them go first, and no more than needed
    await T.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 736, deviceScaleFactor: 1, mobile: false }); await T.view("sun"); await wait(900); const low = await T.js("const l = document.querySelector('.ng-rows'), s = [...l.querySelectorAll('li:not(.ng-all) small')].map(e => !!e.offsetHeight); return { s, over: l.scrollHeight - l.clientHeight }");
    ok(low.s[0] && low.s[1] && low.s[2] && !low.s[5] && low.over <= 1 && low.s.join().replace(/^(true,?)+/, "").indexOf("true") < 0, `1280 × 736, the Sun: the last second lines go, the first stay, and nothing is cut: ${JSON.stringify(low)}`); await T.shot("sun-1280-low");
    // at 720 px and under, as on many laptops, the first three still say whose numbers these are, and the pointer reads the others on their lines. Where that is not enough room, all stand and are scrolled. The globe's go there, as before
    const SMALL = "const l = document.querySelector('.ng-rows'), q = [...l.querySelectorAll('li:not(.ng-all) [data-row]')].map(e => [e, e.querySelector('small')]); return { s: q.map(([, s]) => !!s && !!s.offsetHeight), told: q.every(([e, s]) => !s || !s.textContent || s.offsetHeight || e.title.startsWith(s.textContent)), over: l.scrollHeight - l.clientHeight }";
    for (const [w, h] of [[1280, 720], [1366, 657]]) { await T.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      for (const k of ["mag", "sun", "l1", "moon"]) { await T.view(k); await wait(700); const r = await T.js(SMALL); ok(r.s.slice(0, 3).every(Boolean) && r.told && r.over <= 1, `${w} × ${h}, ${k}: the first three sources stand, and the pointer reads the rest: ${JSON.stringify(r)}`); await T.shot(`${k}-${w}x${h}`); }
      await T.view("leo"); await wait(700); const r = await T.js(SMALL); ok(!r.s.some(Boolean), `${w} × ${h}, the globe: its second lines go, as before: ${JSON.stringify(r)}`); }
    await T.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 600, deviceScaleFactor: 1, mobile: false }); await T.view("mag"); await wait(700); { const r = await T.js(SMALL); ok(r.s.every(Boolean) && r.over > 1, `1280 × 600, the magnetosphere: all sources stand, and the lines are scrolled: ${JSON.stringify(r)}`); await T.shot("mag-1280x600"); }
    await T.close();
  },
  "the time moved": async (open) => {
    const T = await present(open, { set: "quiet" }); await T.view("mag"); await T.js("HSO_STAGE.scene.setTime(3000)"); await T.js("window.dispatchEvent(new CustomEvent('hso-time', { detail: { t: 3000, scrub: true } }))"); await wait(150);
    let s = await T.see(); ok(/^\w{3} \d+, \d\d:\d\d UTC\. .*Kp/.test(s.say) && s.live === "off", `another time of the bar, one that has passed: the sentence is of that time, and not read out at each step: ${s.say}, ${s.live}`); eq(s.rows, ROWS.mag, "with the magnetosphere's lines of the present under it");
    ok(await T.js("return document.querySelector('.ng-at').textContent") === "Below, the present", "which the column says");
    // the same by the bar itself, and on to the far views: their lines stand at one height then too, also where they are opened only now
    await T.js("const e = document.querySelector('.hso-time .ht-slider'); e.value = +e.value - 1800; e.dispatchEvent(new Event('input', { bubbles: true }))"); await T.view("mars"); await T.js("document.querySelector('.ng-fold').click()"); await wait(200); const tops = [];
    for (const [k] of FAR) { await T.view(k); await T.until("return !/UTC\\.$/.test(document.querySelector('.ng-say').textContent)", 5e3); await wait(200); s = await T.see(); tops.push(s.at[1]); ok(/^\w{3} \d+, \d\d:\d\d UTC\. \w/.test(s.say), `${k}: the sentence is of that time: ${s.say}`); } eq(new Set(tops).size, 1, `another time of the bar, the far views: their lines at one height: ${tops.join()}`);
    // the bar's end is still to come: on the reader's own clock, beside every view
    await T.js("const e = document.querySelector('.hso-time .ht-slider'); e.value = e.max; e.dispatchEvent(new Event('input', { bubbles: true }))"); await wait(300);
    for (const [k] of [...FAR, ["mag"]]) { await T.view(k); await T.until("return !/AKST\\.$/.test(document.querySelector('.ng-say').textContent)", 5e3); await wait(200); s = await T.see(); ok(/^(Tonight|Today|Tomorrow) \d?\d:\d\d [AP]M AKST\. \w/.test(s.say), `${k}: a coming time: ${s.say}`); }
    eq(T.errors, [], "no error"); await T.close();
  },
};
run(CHECKS, (name, e) => { fails++; console.log(`  FAIL ${name}: ${e.message}`); }, 120e3).then((looked) => { console.log(`${passes} checks passed, ${fails} failed${looked ? "" : " (no browser)"}`); process.exit(fails ? 1 : 0); });

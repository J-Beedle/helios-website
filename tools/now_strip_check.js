#!/usr/bin/env node
/* The strip of time under the present's globe (app.html?t=now, js/now-strip.js) as a figure: the page itself in headless Chrome (tools/page.js), at a time set here, with
 * the made-up answers of tools/conditions_sets.js. No request leaves this computer: what the sets do not answer is refused.
 *   - Every text on it, in every window from 360 to 2560 px: at least 10 px high, at least 4.5 to 1 against its ground, whole, and on no other.
 *   - The axes: Kp 0 to 9 with NOAA's levels, B_z even about 0 in nT with round numbers that hold the data, the days and hours, the heads of the three parts.
 *   - A quiet day, a storm of Kp 9 and Bz −50 nT, no Kp, no Bz, no forecast, no answer at all, CMEs that may arrive, 15 and 90 minutes from L1, 00:05 and 23:55 UTC.
 *   - The values drawn, read from the pixels against the numbers fed: B_z (GSM, not GSE) at five hours, the bars of Kp and of its forecast by the hours and days printed under them, a CME's line.
 *   - The value at a time by the pointer and by the keys, an event's moment by its number; what a screen reader is told.
 *
 *   node tools/now_strip_check.js [a scene's name]       (without Chrome it says so and passes; $CHROME names another one; SHOTS=<folder> writes pictures)
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait } = require("./page.js"), sets = require("./conditions_sets.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } }, eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const H = 36e5, REAL = Date.now.bind(Date);

// ── what the page draws on the strip: every text of the last drawing with its box [CSS px], its size and its color ──
const HOOK = `(() => { const P = CanvasRenderingContext2D.prototype, fill = P.fillText, clear = P.clearRect, strip = (c) => c.canvas.parentNode && c.canvas.parentNode.className.includes("ng-track");
  window.__texts = []; P.clearRect = function (...a) { if (strip(this)) window.__texts = []; return clear.apply(this, a); };
  P.fillText = function (s, x, y, ...r) { if (strip(this) && s) { const k = this.getTransform().a / Math.min(devicePixelRatio, 3), m = this.measureText(s); window.__texts.push({ s: String(s), l: (x - m.actualBoundingBoxLeft) * k, r: (x + m.actualBoundingBoxRight) * k, t: (y - m.actualBoundingBoxAscent) * k, b: (y + m.actualBoundingBoxDescent) * k, px: parseFloat(/([\\d.]+)px/.exec(this.font)[1]) * k, ink: this.fillStyle }); } return fill.call(this, s, x, y, ...r); }; })();`;
/** The page at `hm` UTC for a reader in `zone` (what is coming stands on his own clock) with a set's answers, each changed by fix(path, answer, now) (null: refused). */
async function page(open, set, hm, fix = null, { w = 1440, h = 813, zone = "America/Anchorage" } = {}) {
  const start = Date.parse(`2026-12-28T${hm}:20Z`), shift = start - REAL();
  Date.now = () => start; const answer = sets.open(set); Date.now = REAL;
  const P = await open("app.html?t=now", { w, h, zone, hook: `(() => { const R = Date, now = () => R.now() + ${shift}; window.Date = class extends R { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } }; })(); ${HOOK}`,
    answer: async (url) => { const u = new URL(url); if (!/noaa\.gov$/.test(u.hostname) && !/DONKI/.test(url)) return null; let v = await answer(url); if (v === undefined || v === "fail" || v === "stall") return null; if (fix) v = fix(u.pathname, v, start); return v === null ? null : { body: typeof v === "string" ? v : JSON.stringify(v), type: "application/json" }; } });
  P.size = async (W, HH, dpr = 1) => { await P.send("Emulation.setDeviceMetricsOverride", { width: W, height: HH, deviceScaleFactor: dpr, mobile: false, screenWidth: W, screenHeight: HH }); await wait(500); };
  P.see = () => P.js("const c = document.querySelector('.ng-track canvas'), t = document.querySelector('.ng-track'), b = document.querySelector('.ng-play').getBoundingClientRect(), o = c.getBoundingClientRect(); return { w: c.clientWidth, h: c.clientHeight, texts: window.__texts, play: [b.right - o.left, b.bottom - o.top], value: t.getAttribute('aria-valuetext'), about: document.getElementById(t.getAttribute('aria-describedby')).textContent, page: document.documentElement.scrollWidth <= innerWidth };");
  P.at = async (fx, y, click) => { const b = await P.js("const r = document.querySelector('.ng-track canvas').getBoundingClientRect(); return [r.x, r.y, r.width];"), x = b[0] + fx * b[2]; if (click) { await P.mouse(x, b[1] + y); await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: 150 }); } else await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: b[1] + y }); await wait(250); return P.see(); };
  P.key = async (key, code = 0, text) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, ...(text && type === "keyDown" ? { text } : {}) }); await wait(250); return P.see(); };
  P.shot = async (name) => { if (!process.env.SHOTS) return; fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  await P.until("return !!(window.HSO_STAGE && window.__texts.length > 10);"); await wait(1200);
  return P;
}
const light = (c) => { const f = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
/** The contrast of an ink with its ground: dark letters stand on the light flag, the others on the strip, at its lightest. */
function contrast(ink) {
  const m = /^#(..)(..)(..)$/.exec(ink), c = m ? m.slice(1).map(x => parseInt(x, 16)).concat(1) : /rgba?\(([^)]+)\)/.exec(ink)[1].split(",").map(Number), a = c[3] ?? 1, dark = light(c) < 0.1, G = dark ? [232, 233, 237] : [36, 36, 40];
  const x = light(c.slice(0, 3).map((v, i) => v * a + G[i] * (1 - a))), y = light(G); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const texts = (v) => v.texts.map(t => t.s.replace(/\u00a0/g, " ")), said = (v, re) => texts(v).some(s => re.test(s));
/** What holds for every drawing of the strip. */
function figure(v, what) {
  const out = v.texts.filter(t => t.l < -0.5 || t.r > v.w + 0.5 || t.t < -0.5 || t.b > v.h + 0.5), small = v.texts.filter(t => t.px < 9.99), pale = v.texts.filter(t => contrast(t.ink) < 4.5), over = [];
  v.texts.forEach((a, i) => v.texts.slice(i + 1).forEach(b => { const x = Math.min(a.r, b.r) - Math.max(a.l, b.l), y = Math.min(a.b, b.b) - Math.max(a.t, b.t); if (x > 0.5 && y > 0.8) over.push(`${a.s} | ${b.s}`); }));
  const play = v.texts.filter(t => t.l < v.play[0] - 0.5 && t.t < v.play[1] - 0.5);
  eq(out.map(t => t.s), [], `${what}: a text goes over the edge`); eq(small.map(t => `${t.s} ${t.px}`), [], `${what}: a text is under 10 px`); eq(pale.map(t => `${t.s} ${t.ink}`), [], `${what}: a text is paler than 4.5 to 1`);
  eq(over, [], `${what}: two texts lie on one another`); eq(play.map(t => t.s), [], `${what}: a text lies under the Play button`); ok(v.page, `${what}: the page is no wider than the window`);
  // the axes
  const t = texts(v), n = v.texts.filter(q => q.b < v.h - 16).map(q => q.s).map(s => (/^−?\d+$/.test(s) ? +s.replace("−", "-") : NaN)).filter(isFinite), bz = [...new Set(n.filter(x => Math.abs(x) >= 10))];
  ok(["Kp", "B", "z", "(nT)", "north", "south", "UTC", "0", "5", "9"].every(s => t.includes(s)), `${what}: the axes have their names, units and numbers: ${t.join(", ")}`); ok(t.includes("G1") && t.includes("G5"), `${what}: NOAA's levels at the right`);
  ok(bz.length >= 2 && bz.every(x => bz.includes(-x)), `${what}: B_z's axis is even about 0: ${bz}`); ok(t.some(s => /^now \d\d:\d\d$/.test(s)), `${what}: the present is marked`);
  return bz;
}
const SIZES = [[1440, 813], [1440, 813, 2], [1100, 700], [1000, 540], [844, 390], [768, 1024], [390, 844, 2], [375, 667], [360, 640], [1920, 1080], [2560, 1300]];
const mag = (f) => (p, v) => (/rtsw_mag/.test(p) ? v.map(f) : /propagated/.test(p) ? v.map((r, i) => (i ? [...r.slice(0, 6), f({ bz_gsm: r[6] }).bz_gsm, ...r.slice(7)] : r)) : v), refuse = (re) => (p, v) => (re.test(p) ? null : v);
/** L1 `far` times as far away, its wind `fast` times as fast. */
const way = (far, fast) => (p, v) => (/ephemerides/.test(p) ? v.map(r => ({ ...r, x_gse: r.x_gse * far })) : /rtsw_wind/.test(p) ? v.map(r => ({ ...r, proton_speed: r.proton_speed * fast, proton_vx_gse: r.proton_vx_gse * fast })) : v);
const cme = (now, hours, speed) => { const iso = (t) => `${new Date(t).toISOString().slice(0, 16)}Z`, t = now - 14 * H; return { activityID: `${iso(t)}-${hours}`, startTime: iso(t), sourceLocation: "", instruments: [], link: "https://ccmc.gsfc.nasa.gov/DONKI/view/CME/1/-1", cmeAnalyses: [{ isMostAccurate: true, time21_5: iso(t + 9.2e9 / speed), latitude: -8, longitude: 8, halfAngle: 45, speed, type: "O", levelOfData: 0, submissionTime: iso(t + H), enlilList: [{ modelCompletionTime: iso(t + 5 * H), au: 2, estimatedShockArrivalTime: iso(now + hours * H), isEarthGB: false, impactList: [] }] }] }; };

/** A scene at every size: { set, at, fix, more(v, what, w): what else holds }. */
const scene = (set, at, fix, more = () => {}, last = null) => async (open, name) => {
  const P = await page(open, set, at, fix);
  for (const [w, h, dpr] of SIZES) { await P.size(w, h, dpr); const v = await P.see(), what = `${name} at ${w}×${h}${dpr ? ` (${dpr}×)` : ""}`; more(v, what, w, figure(v, what)); if (dpr !== 2 || w < 700) await P.shot(`${name}-${w}x${h}`); }
  await P.size(1440, 813); if (last) await last(P, name);
  eq(P.errors, [], `${name}: no error`); await P.close();
};
const wide = (w) => w > 1000;
const SCENES = {
  quiet: scene("quiet", "14:25", null, (v, what, w, bz) => {
    eq(bz.sort((a, b) => a - b), [-10, 10], `${what}: B_z's axis at least ±10 nT`); ok(said(v, wide(w) ? /^Measured, the last 24 hours$/ : /24 hours$/) && said(v, /^(NOAA's forecast, the n|Forecast, n|N)ext three days$/), `${what}: the heads`);
    if (wide(w)) { ok(said(v, /(Measured at L1|from L1).* 6\d min$/), `${what}: the wind on its way, with its minutes`); ok(said(v, /^Dec 28$/) && said(v, /^03:00$/) && said(v, /Dec 30$/), `${what}: days and hours`); ok(said(v, /^forecast$/), `${what}: Kp is a forecast in the next hour`); ok(said(v, /^CMEs due at Earth/) && said(v, /^none$/), `${what}: no CME`); }
    ok(said(v, /^B3\.2 flare$/), `${what}: the mark in words`); }, async (P) => {
    // the time under the pointer, by the keys, and what is said of it
    let v = await P.at(0.3, 110); figure({ ...v, texts: v.texts.filter(t => !/^B3\.2/.test(t.s)) }, "the pointer in the last day"); ok(said(v, /^Dec 28 \d\d:\d\d UTC.* · Kp \d[+−]? · Bz [+−]?\d nT$/), `the time, Kp and Bz with its unit under the pointer: ${texts(v).slice(-1)}`); eq(/^Now, /.test(v.value), true, "it moves nothing");
    v = await P.at(0.58, 110); ok(said(v, /^\d?\d:\d\d AM AKST \(Dec 28, 1[45]:\d\d UTC\) · Kp 1\+ forecast · Bz [+−]?\d nT, on its way$/), "a coming hour is on the reader's own clock and in UTC; in the next hour Kp is a forecast and Bz is on its way"); v = await P.at(0.8, 110); ok(said(v, /^(Tomorrow|Wed) \d?\d:\d\d [AP]M AKST \(Dec (29|30), \d\d:\d\d UTC\) · Kp \d[+−]? forecast$/), "in the three days there is Kp alone");
    await P.js("document.querySelector('.ng-track').focus();"); await P.at(0.8, -200); v = await P.key("ArrowLeft", 37); ok(/^Dec 28, 14:10 UTC\. Kp 1 plus, quiet\. Bz (minus )?\d nanotesla\.$/.test(v.value), `a key: ${v.value}`); ok(said(v, /^Dec 28 14:10 UTC/), "and the flag");
    v = await P.key("1", 49, "1"); ok(/Event 1: B3\.2 flare, the largest of these 24 hours\.$/.test(v.value) && said(v, /^B3\.2 flare · Dec 28 06:25/), `the number of a mark goes to it: ${v.value}`); figure(v, "a mark chosen"); v = await P.key("Home", 36); ok(/^Now, /.test(v.value), "Home: the present");
    ok(/^Kp from 0 to 9, and Bz in nanotesla in GSM coordinates, southward below 0\. Measured, the last 24 hours: Kp at most 1 plus; Bz between (minus )?\d and \d nanotesla\. Measured at L1, reaching Earth in the next 6\d minutes: Bz .*NOAA's forecast for the next three days: Kp at most 2 plus, .*No CME is due at Earth, NASA DONKI\. Events: 1, B3\.2 flare/.test(v.about), `the strip in words: ${v.about}`);
    // with the nights of a place under it
    await P.js("const f = document.querySelector('#ng-place'); f.value = 'Edmonton'; f.form.requestSubmit();"); for (const [w, h] of [[1440, 813], [1100, 700], [844, 390], [390, 844], [2560, 1300]]) { await P.size(w, h); v = await P.see(); figure(v, `with a place at ${w}×${h}`); ok(said(v, /^dark$/), `its nights at ${w}×${h}`); }
  }),
  storm: scene("storm", "14:25", mag(r => ({ ...r, bz_gsm: Math.max(-50, r.bz_gsm * 1.7) })), (v, what, w, bz) => {
    eq(bz.sort((a, b) => a - b), [-50, 50], `${what}: B_z's axis holds −50 nT`); ok(v.texts.filter(t => t.s === "G5").length >= 3, `${what}: the storm's level by name, measured and forecast, beside the axis's own`); if (wide(w)) ok(said(v, /^G4$/) && said(v, w > 1200 ? /^A CME may arrive today \(Dec 29 UTC\)$/ : /^(A CME may arrive|CME,) today \(Dec 29 UTC\)$/) && said(v, /^Estimated arrival of CMEs, NASA DONKI, ± 12 hours$/), `${what}: each level of the last day, and the CME`);
  }, async (P) => {
    ok(/Kp at most 9, extreme storm, G5; Bz between minus 50 and /.test((await P.see()).about), "the storm in words");
    // NOAA's yellow and orange take dark letters: the site's own --ink, near white, once made "S1" unreadable
    const pills = await P.js(`return [...document.querySelectorAll(".ng-rows .np-lv.up")].map(e => ({ s: e.textContent, rgb: getComputedStyle(e).color.match(/\\d+/g).slice(0, 3).map(Number) }))`);
    ok(pills.length >= 2 && pills.every(p => /5$/.test(p.s) ? Math.min(...p.rgb) > 200 : Math.max(...p.rgb) < 60), `the levels of the rows are readable on their colors: ${JSON.stringify(pills)}`);
    // each of the last day's six events has its mark and, where there is room, its name (what a mark opens: tools/now_events_check.js)
    { const v = await P.see(); ok([/^X3\.9 flare$/, /^shock at L1$/, /^G4 storm$/, /^S1$/, /^G5 storm$/].every(re => said(v, re)), `the names beside the marks: ${texts(v).slice(-14)}`); }
    await P.size(390, 844); eq(await P.js("return document.querySelectorAll('.ng-marks button').length"), 6, "six marks on a phone"); await P.js("document.querySelector('.ng-track').focus()"); const v = await P.key("6", 54, "6");
    ok(said(v, /^X3\.9 flare · Dec 27 23:13/), `a mark's number on a phone: the flag says its name and its time: ${texts(v).slice(-12).join(" / ")}`); figure(v, "a mark chosen on a phone"); await P.shot("storm-tapped-390x844");
    // a coming hour has two clocks: on a narrow phone its flag still ends before the way back to now (on the strip with its charts, and on the thin line under a lens)
    for (const [w, h] of [[390, 844], [375, 667], [360, 640], [320, 568]]) { await P.size(w, h); await P.key("Home", 36); for (const n of [1, 2, 10]) { let q; for (let i = 0; i < n; i++) q = await P.key("PageUp", 33); const f = q.texts.find(t => /\d\sUTC\)/.test(t.s)), back = await P.js("const b = document.querySelector('.ng-back').getBoundingClientRect(), c = document.querySelector('.ng-track canvas').getBoundingClientRect(); return b.left - c.left");
      ok(f && /\d [AP]M AKST \(\d\d:\d\d UTC\)/.test(f.s.replace(/\u00a0/g, " ")) && f.l >= 0 && f.r <= back, `${w}×${h}: the flag has both clocks and is clear of the way back: "${f && f.s}", ${f && f.l.toFixed(0)} to ${f && f.r.toFixed(0)}, the button begins at ${Math.round(back)}`); if (n === 2) await P.shot(`storm-coming-${w}x${h}`); } } }),
  "no Kp": scene("quiet", "14:25", refuse(/k-index\.json|k_index_1m/), (v, what) => ok(said(v, /^(NOAA's Kp does not answer|no Kp)$/), `${what}: said where Kp would stand`), async (P) => ok(/Kp is not known; Bz between/.test((await P.see()).about), "no Kp: in words")),
  "no Bz": scene("quiet", "14:25", mag(r => ({ ...r, bz_gsm: null })), (v, what) => ok(said(v, /^Bz is missing/), `${what}: said where B_z would stand`), async (P) => { const v = await P.at(0.3, 110); ok(said(v, / · no Bz$/), "no Bz under the pointer"); ok(/Bz is not known\./.test(v.value), `nor for a screen reader: ${v.value}`); }),
  "no forecast": scene("quiet", "14:25", refuse(/k-index-forecast/), (v, what) => ok(said(v, /forecast does not answer$|^no forecast$/) && !said(v, /^forecast$/), `${what}: said where the forecast would stand`)),
  "no answer": scene("refused", "14:25", null, (v, what) => ok(said(v, /Kp does not answer$|^no Kp$/) && said(v, /^(Next hour)$/), `${what}: nothing is claimed`)),
  "two CMEs": scene("quiet", "14:25", (p, v, now) => (/WS\/get\/CME$/.test(p) ? [cme(now, 30, 900), cme(now, 62, 700)] : v), (v, what) => ok(said(v, /2.CMEs/), `${what}: both are named`)),
  "15 minutes": scene("quiet", "14:25", way(0.65, 2.9), (v, what, w) => { if (wide(w)) ok(said(v, / 1[3-6] min$/) && said(v, /^14:3\d$/), `${what}: the minutes, and the ticks between them`); }),
  "90 minutes": scene("quiet", "14:25", way(1.33, 1), (v, what, w) => { if (wide(w)) ok(said(v, / (8\d|9\d) min$/) && said(v, /^15:\d0$/), `${what}: the minutes, and the ticks between them`); }),
  "after midnight": scene("quiet", "00:05", null, (v, what, w) => ok(said(v, /^Dec 27 \d\d:00$/) && (!wide(w) || said(v, /Dec 29$/)), `${what}: the day of the first hour, and of those to come: ${texts(v).filter(s => /Dec|:/.test(s))}`)),
  "before midnight": scene("quiet", "23:55", null, (v, what, w) => ok(said(v, /^Dec 28 \d\d:00$/) && (!wide(w) || said(v, /Dec 30$/)), `${what}: the day of the first hour, and of those to come: ${texts(v).filter(s => /Dec|:/.test(s))}`)),
  "a gap": scene("quiet", "14:25", mag(r => (/T0[4-6]/.test(r.time_tag || "") ? { ...r, bz_gsm: null } : r)), () => {}, async (P) => { const v = await P.at(0.33, 110); ok(said(v, / · no Bz$/), `a gap in B_z is called one: ${texts(v).slice(-1)}`); }),
};
/** What is drawn against what was fed, by the numbers printed on the axes: a B_z that swings by 8 nT every 7 hours at L1 (its GSE value is the opposite), and bars of known Kp. */
SCENES.values = async (open, name) => {
  const now = Date.parse("2026-12-28T14:25:20Z"), at = (t) => Date.parse(`${t}Z`), bzL1 = (t) => 8 * Math.sin(2 * Math.PI * (t - now) / (7 * H)), run = at("2026-12-28T12:00"), kp = [1, 2, 3, 4, 4.67, 6, 7, 9], fc = [2, 3, 4.67, 5, 5.67, 6.67, 7.67, 9, 8.67, 1], due = at("2026-12-30T06:00"), lag = (1.5e6 - 14 * 6371.2) / 400 * 1000;
  const P = await page(open, "quiet", "14:25", (p, v) => (/rtsw_mag/.test(p) ? v.map(r => { const b = bzL1(at(r.time_tag)); return { ...r, bz_gsm: b, bz_gse: -b }; }) : /rtsw_wind/.test(p) ? v.map(r => ({ ...r, proton_speed: 400, proton_vx_gse: -400 }))
    : /k-index\.json/.test(p) ? v.map((r, i) => ({ ...r, Kp: i < 8 ? 1 : kp[i - 8] })) : /k_index_1m/.test(p) ? v.map(r => ({ ...r, estimated_kp: at(r.time_tag) < run ? 9 : 0.33 })) : /forecast/.test(p) ? v.map((r, i) => (i < 16 ? r : { ...r, kp: fc[(i - 16) % 10] })) : /WS\/get\/CME$/.test(p) ? [cme(now, (due - now) / H, 800)] : v));
  const v = await P.see(), px = await P.js("const c = document.querySelector('.ng-track canvas'), g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; return { w: c.width, d: Array.from(g) };");
  const of = (s, f = () => true) => v.texts.find(t => t.s.replace(/\u00a0/g, " ") === s && f(t)), X = (t) => (t.l + t.r) / 2, Y = (t) => (t.t + t.b) / 2, left = (t) => t.l < 88 && t.t > 34 && t.t < v.h - 20;
  const h18 = X(of("18:00")), h09 = X(of("09:00")), x = (t) => h18 + (t - at("2026-12-27T18:00")) / H * (h09 - h18) / 15, d29 = X(of("Tue Dec 29")), d30 = X(of("Wed Dec 30")), xd = (t) => d29 + (t - at("2026-12-29T00:00")) / (24 * H) * (d30 - d29);
  const y10 = Y(of("10", left)), low = Y(of("−10", left)), zero = (y10 + low) / 2, nT = (low - y10) / 20, y3 = Y(of("3", left)), y7 = Y(of("7", left)), unit = (y3 - y7) / 4, yk = (k) => y3 - (k - 3) * unit, dot = (a, b) => { const i = (b * px.w + a) * 4; return [0, 1, 2].map(k => px.d[i + k] * px.d[i + 3] / 255); };
  for (const s of ["2026-12-27T17:00", "2026-12-27T21:30", "2026-12-28T02:00", "2026-12-28T06:40", "2026-12-28T12:40"]) {
    const b = bzL1(at(s) - lag), col = Math.floor(x(at(s))); let y = 0, most = 0; for (let j = Math.round(zero - 11 * nT); j < zero + 11 * nT; j++) { if (Math.abs(j - zero) < 2.5) continue; const [r, g] = dot(col, j), k = b < 0 ? r : g; if (k > most) { most = k; y = j + 0.5; } }
    ok(most > 90 && Math.abs((zero - y) / nT - b) < 0.9, `${s}: B_z is drawn at ${((zero - y) / nT).toFixed(1)} nT, fed ${b.toFixed(1)}`);
  }
  // a bar's top: the bright line over it, in the middle of its hours
  const top = (col, k) => { const y = yk(k), lit = [-2, -1, 0, 1].map(d => Math.max(...dot(Math.round(col), Math.round(y + d)))), out = Math.max(...dot(Math.round(col), Math.round(y - 5))); return Math.max(...lit) > 100 && (k > 8.5 || out < 100); };
  for (let i = 1; i < 8; i++) { const t = run - (8 - i) * 3 * H; ok(top(x(t + 0.6 * H), kp[i]), `Kp ${kp[i]} of ${new Date(t).toISOString().slice(5, 13)} has its top there`); }
  for (const i of [2, 3, 4, 6, 8, 11, 12, 15, 17]) { const t = run + i * 3 * H; ok(top(xd(t + 0.9 * H), fc[i % 10]), `the forecast ${fc[i % 10]} of ${new Date(t).toISOString().slice(5, 13)}, by the days printed`); }
  { const y = Math.round(zero + 4 * nT), hit = [-1, 0, 1].some(d => { const [r, g, b] = dot(Math.round(xd(due)) + d, y); return r > 180 && g > 130 && b < 130; }); ok(hit, "the CME's line stands at Dec 30, 06:00 UTC"); }
  eq(P.errors, [], `${name}: no error`); await P.shot("values-1440x813"); await P.close();
};
const pick = process.argv[2], names = pick ? [pick] : Object.keys(SCENES);
let busy = 0; const line = [], jobs = {};
for (const n of names) jobs[n] = async (open) => { while (busy >= 4) await new Promise(r => line.push(r)); busy++; try { await SCENES[n](open, n); } finally { busy--; const f = line.shift(); if (f) f(); } };
run(jobs, (name, e) => ok(false, `${name}: ${e.message}`), 400e3).then(() => { console.log(`${passes} checks passed, ${fails} failed`); process.exitCode = fails ? 1 : 0; });

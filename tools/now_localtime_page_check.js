#!/usr/bin/env node
/* The page at the present (app.html?t=now) for readers in several time zones, in a real browser with made-up answers: what is still to come stands on the reader's own clock in the headline, the lines, the key under the
 * globe, the opened parts, a chosen place's card and the panel of readings, with its hour in UTC in the line's title or in the same text; what was measured stays in UTC; the strip's text for a coming hour has both.
 * Where the clock goes by UTC, as in London and Reykjavik in winter, all of it is in UTC.
 * (Word by word and with many more zones, without a browser: tools/now_localtime_check.js.)
 *   node tools/now_localtime_page_check.js [a part's name]   needs Chrome (else it says so and passes; SHOTS=<folder> writes pictures). No request leaves this computer.
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait } = require("./page.js"), sets = require("./conditions_sets.js"), real = Date.now.bind(Date), H = 36e5;
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } }, like = (s, re, what) => ok(re.test(s), `${what}: "${s}", expected ${re}`);
const START = Date.parse("2026-12-28T03:10:20Z");             // Sunday, Dec 27, 6:10 PM in Alaska; Monday, 8:40 AM in India, 04:10 in Berlin
const ahead = (p, v) => (/k-index-forecast/.test(p) ? v.map((r, i) => ({ 23: { ...r, kp: 4.67 }, 24: { ...r, kp: 6 }, 25: { ...r, kp: 5.33 } })[i] || r) : v);
/** The present on a set of answers for a reader in `zone`. */
async function present(open, zone, { set = "storm", w = 1440, h = 813, fix = null, touch = false, start = START } = {}) {
  const shift = start - real(); Date.now = () => start; const a = sets.open(set); Date.now = real;
  const P = await open("app.html?t=now", { w, h, zone, hook: `(() => { const R = Date, r0 = R.now.bind(R); window.Date = class extends R { constructor(...a) { super(...(a.length ? a : [r0() + ${shift}])); } static now() { return r0() + ${shift}; } }; })();`,
    answer: async (url) => { const u = new URL(url); if (!/noaa\.gov$/.test(u.hostname) && !/DONKI/.test(url)) return null; let v = await a(url); if (v === undefined || v === "fail" || v === "stall") return null; if (fix) v = fix(u.pathname, v); return { body: typeof v === "string" ? v : JSON.stringify(v), type: "application/json" }; } });
  if (touch) { await P.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true, screenWidth: w, screenHeight: h }); await P.send("Emulation.setTouchEmulationEnabled", { enabled: true }); await P.js("location.reload()"); await wait(600); }
  await P.until("return !!(window.HSO_STAGE && document.querySelector('.ng-track canvas') && document.querySelector('.ng-rows [data-row=aurora] small') && /Forecast for/.test(document.querySelector('.ng-rows [data-row=aurora] small').textContent))"); await wait(900);
  const T = `const plain = (s) => String(s).replace(/\\u2060/g, '').replace(/\\s+/g, ' '), text = (e) => (e ? plain(e.innerText || e.textContent).trim() : null);`;
  P.see = () => P.js(`${T} const q = (s) => document.querySelector(s), row = (k) => { const b = q('.ng-rows [data-row=' + k + ']'); return b ? { says: [...b.querySelectorAll('b, small')].map(text).join(' | '), title: b.title.replace(/\\s+/g, ' ') } : null; };
    return { say: text(q('.ng-say')), aurora: row('aurora'), wind: row('wind'), ahead: row('ahead'), key: text(q('.ng-key .ng-pc, .ng-pc')), keyTitle: plain((q('.ng-pc') || {}).title || ''), about: plain((document.getElementById(q('.ng-track').getAttribute('aria-describedby')) || {}).textContent), value: plain(q('.ng-track').getAttribute('aria-valuetext')), then: [...document.querySelectorAll('.ng-then')].map(text).find(Boolean) || '', grab: plain((q('.ng-grab') || { getAttribute: () => '' }).getAttribute('aria-label') || '') }`);
  P.part = async (row) => { await P.js(`document.querySelector('.ng-rows [data-row=${row}]').click()`); await wait(700); const s = await P.js(`${T} return [...document.querySelectorAll('.now-panel')].filter(e => e.offsetParent && !e.hidden).map(text).join(' ')`); await P.shot(`part-${row}`); await P.js(`document.querySelector('.ng-rows [data-row=${row}]').click()`); await wait(300); return s; };
  /** The time of the strip moved by a key, n times (PageUp: 2 hours on); then what the page says. */
  P.press = async (key) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: { ArrowDown: 40, PageUp: 33, PageDown: 34, Home: 36 }[key] }); await wait(500); };
  P.key = async (key, n = 1) => { await P.js("document.querySelector('.ng-track').focus()"); for (let i = 0; i < n; i++) await P.press(key); await wait(500); return P.see(); };
  P.shot = async (name) => { if (!process.env.SHOTS) return; fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${zone.replace(/.*\//, "")}-${w}-${set}-${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  return P;
}
/** What each reader sees of one moment: the aurora's hour 03:48, the power's 03:45, the warning's end 12:10, the CME 20:10 UTC on Dec 28, the strip 4 hours and a day on. */
const READERS = {
  Alaska: ["America/Anchorage", { aurora: "6:48 PM AKST", power: "6:45 PM AKST", until: "tomorrow 3:10 AM AKST", cme: "tomorrow about 11:10 AM AKST", day: "tomorrow", strip: "tomorrow (Dec 28 UTC)", storm: "now until 9 PM AKST", four: "Tonight 10:10 PM AKST", later: "Tomorrow" }],
  India: ["Asia/Kolkata", { aurora: "9:18 AM IST", power: "9:15 AM IST", until: "5:40 PM IST", cme: "tomorrow about 1:40 AM IST", day: "tomorrow", strip: "tomorrow (Dec 28 UTC)", storm: "now until 11:30 AM IST", four: "Today 12:40 PM IST", later: "Tomorrow" }],
  Newfoundland: ["America/St_Johns", { aurora: "12:18 AM NST", power: "12:15 AM NST", until: "tomorrow 8:40 AM NST", cme: "tomorrow about 4:40 PM NST", day: "tomorrow", strip: "tomorrow (Dec 28 UTC)", storm: "now until 2:30 AM NST", four: "Tomorrow 3:40 AM NST", later: "Tomorrow" }],
};
const at = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), has = (s, text, what) => ok((s || "").includes(text), `${what}: "${s}" has no "${text}"`), lacks = (s, re, what) => ok(!re.test(s || ""), `${what}: "${s}"`);
const reader = ([zone, x]) => async (open) => {
  const P = await present(open, zone); let v = await P.see(); await P.shot("now");
  has(v.aurora.says, `Forecast for ${x.aurora}`, `${zone}, the aurora's line`); ok(v.aurora.title === "Forecast for 03:48 UTC, from the wind measured at 03:07 UTC", `its title: "${v.aurora.title}"`);
  has(v.wind.says, "measured at L1 at 02:40 UTC", "the wind at Earth is measured: UTC"); has(v.ahead.says, `or more until ${x.until}`, "a warning's end"); has(v.ahead.says, `A CME may arrive ${x.day}`, "a CME's day"); ok(v.ahead.title === "The storm: until 12:10 UTC. The CME: about Dec 28, 20:10 UTC", `their title: "${v.ahead.title}"`);
  ok(v.key === `chance of aurora overhead, forecast for ${x.aurora}` && v.keyTitle === "Forecast for 03:48 UTC", `the key under the globe: "${v.key}", "${v.keyTitle}"`); has(v.about, `G5, ${x.storm} (Mon 03–06 UTC). A CME may arrive ${x.strip}, give or take 12 hours`, "the strip for a screen reader"); ok(/^Now, Dec 28, 03:10 UTC\./.test(v.value), `the strip's present: ${v.value}`);
  let s = await P.part("aurora"); has(s, `into the southern ${/^\d/.test(x.power) ? "at " : ""}${x.power} (03:45 UTC).`, "the aurora's part: its power"); has(s, `made from the wind measured at 03:07 UTC for ${x.aurora} (03:48 UTC).`, "and the green light");
  s = await P.part("ahead"); has(s, `The highest Kp in NOAA's forecast is 9 (G5), ${x.storm} (Mon 03–06 UTC).`, "the next three days: the storm's hours"); has(s, `may reach Earth ${x.cme} (Dec 28, 20:10 UTC), give or take 12 hours`, "the CME's"); has(s, `in effect until ${x.until} (12:10 UTC)`, "NOAA's warning"); has(s, "DONKI, read at 03:10 UTC.", "when it was read: UTC"); has(s, "Predicted G4 on 28 Dec", "a watch's days: NOAA's");
  s = await P.part("all"); ok(new RegExp(`now until ${at(x.storm.replace(/^now until /, "").replace(/^(\d+)( |$)/, "$1:00$2")).replace(/^/, "(tomorrow )?")} \\(06:00 UTC\\)`).test(s), `the panel's forecast peak: ${(/forecast peak.{0,90}/.exec(s) || [])[0]}`); has(s, `south for ${x.power} (03:45 UTC)`, "its aurora power"); ok(/RE by (tomorrow )?\d?\d:\d\d [AP]M [A-Z]+ \(03:39 UTC\)/.test(s), `its magnetopause: ${(/RE by.{0,40}/.exec(s) || [])[0]}`); has(s, "00:00–03:00 UTC", "the Kp of three hours that have passed: UTC");
  v = await P.key("PageUp", 2); await P.shot("moved"); ok(v.say.startsWith(`${x.four}. `), `the headline at another hour: ${v.say}`); ok(v.value.startsWith(`${x.four.replace(/^(Tonight|Today) /, "")} (Dec 28, 07:10 UTC). Kp`), `the strip: ${v.value}`); await P.key("Home");
  v = await P.key("PageDown", 2); ok(/^Dec 27, 23:10 UTC\. /.test(v.say) && /^Dec 27, 23:10 UTC\. /.test(v.value), `and at one that has passed: ${v.say} | ${v.value}`);
  ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
};
/** A clock that goes by UTC, as London's, Dublin's and Reykjavik's do in winter: every hour once, as UTC, and no title. */
const inUTC = (zone) => async (open) => {
    const P = await present(open, zone); let v = await P.see(); await P.shot("now"); const own = /\d (AM|PM)\b|tonight|your time|your clock|GMT/i;
    has(v.aurora.says, "Forecast for 03:48 UTC", "a clock that goes by UTC"); has(v.ahead.says, "or more until 12:10 UTC | Strong storm or stronger, NOAA's warning. A CME may arrive today", "the days ahead"); ok(!v.aurora.title && !v.ahead.title && !v.keyTitle, `no title is added: "${v.aurora.title}", "${v.ahead.title}", "${v.keyTitle}"`); ok(v.key === "chance of aurora overhead, forecast for 03:48 UTC", `the key: ${v.key}`);
    for (const k of ["aurora", "ahead", "all"]) { const s = await P.part(k); lacks(s, own, `${k}: nothing stands on another clock`); if (k === "ahead") has(s, "may reach Earth Dec 28, about 20:10 UTC, give or take 12 hours", "the CME"); if (k === "all") has(s, "now until 06:00 UTC", "the forecast peak as before"); }
    v = await P.key("PageUp", 2); ok(/^Dec 28, 07:10 UTC\. /.test(v.say) && /^Dec 28, 07:10 UTC\. /.test(v.value), `another hour: ${v.say} | ${v.value}`); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  };
/** Around midnight: three hours that began yesterday, a forecast minutes away on the next day, and a CME that was due ten minutes ago. */
async function midnight(open) {
  const P = await present(open, "America/New_York", { start: Date.parse("2026-12-28T04:50:20Z") }), v = await P.see(); ok(/Forecast for 12:\d\d AM EST$/.test(v.aurora.says), `11:50 PM in New York: an hour minutes away without "tomorrow": ${v.aurora.says}`); let s = await P.part("ahead"); has(s, "9 (G5), now until 1 AM EST (Mon 03–06 UTC).", "the three hours that run"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  const late = (p, x) => (/IPS$/.test(p) ? [] : /CME$/.test(p) ? JSON.parse(JSON.stringify(x).replace(/"(\d{4}-\d\d-\d\dT[\d:.]+Z)"/g, (all, t) => `"${new Date(Date.parse(t) - 17 * H - H / 6).toISOString().slice(0, 16)}Z"`)) : x);   // (every time of the CMEs 17 h 10 min back, and no shock at L1 that would be theirs)
  const Q = await present(open, "America/Anchorage", { start: Date.parse("2026-12-29T08:50:20Z"), fix: late }), w = await Q.see(); ok(/A CME was due today/.test(w.ahead.says), `11:50 PM in Alaska, a CME due at 11:40: ${w.ahead.says}`); s = await Q.part("ahead"); has(s, "was due at Earth about 11:40 PM AKST (Dec 29, 08:40 UTC), give or take 12 hours", "in the opened part"); lacks(s, /may reach Earth/, "which does not say that it may still come"); ok(!Q.errors.length, `no error: ${Q.errors}`); await Q.close();
}
/** The card of the CMEs beside the Sun: the reader's hour first, UTC after it; what has passed in UTC. */
async function sunCard(open) {
  const card = (P) => P.js("return [...document.querySelectorAll('.cme-row small')].map(e => e.textContent.replace(/[\\u00a0\\u2011]/g, c => c === '\\u2011' ? '-' : ' '))"), to = async (P) => { await P.js("[...document.querySelectorAll('[data-rung=sun]')].pop().click()"); await P.until("return HSO_STAGE.scene.rung === 'sun' && document.querySelectorAll('.cme-row').length > 0", 8000); await wait(900); };
  const P = await present(open, "America/Anchorage"); await to(P); let c = await card(P); await P.shot("sun"); ok(c.some(s => /1 AU tomorrow 11:10 AM AKST \(12-28 20:10 UTC\) ± 12 h/.test(s)), `in Alaska: ${c.join(" | ")}`); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  const Q = await present(open, "Europe/London"); await to(Q); c = await card(Q); ok(c.some(s => /1 AU 12-28 20:10 UTC ± 12 h/.test(s)) && c.every(s => !/AM|PM|GMT|today|tomorrow/.test(s)), `in London: ${c.join(" | ")}`); ok(!Q.errors.length, `no error: ${Q.errors}`); await Q.close();
}
const PARTS = { Alaska: reader(READERS.Alaska), India: reader(READERS.India), Newfoundland: reader(READERS.Newfoundland),
  UTC: inUTC("UTC"), London: inUTC("Europe/London"), Reykjavik: inUTC("Atlantic/Reykjavik"), midnight, sunCard,
  /** A change on its way from L1, a storm a day ahead, and a place: in Berlin, where a clock has 24 hours (the page's language decides that: here it is set). */
  async Berlin(open) {
    const P = await present(open, "Europe/Berlin", { set: "southturn" }), v = await P.see(); await P.shot("now");
    like(v.say, /reaches Earth about (4:23 AM|04:23) CET and may brighten the aurora\.$/, "a change on its way, in the headline"); like(v.wind.says, /, about (4:23 AM|04:23) CET, an estimate/, "in the wind's line"); ok(v.wind.title === "About 03:23 UTC", `its title: ${v.wind.title}`);
    await P.js("const f = document.querySelector('#ng-place'); f.value = 'Edmonton'; f.form.requestSubmit();"); await P.until("return !document.querySelector('.ng-place').hidden", 8000); await wait(900);
    const c = await P.js("return document.querySelector('.ng-place').textContent.replace(/\\s+/g, ' ')"); like(c, /drawn from the forecast for (4:48 AM|04:48) CET \(03:48 UTC\), not a picture/, "the place's card"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  /** On a phone with the readings away one small line says which time the globe shows; the key's line has the forecast's hour. */
  async phone(open) {
    const P = await present(open, "America/Anchorage", { w: 390, h: 760, touch: true }); let v = await P.js("return [...document.querySelectorAll('.ng-cap')].map(e => e.textContent.replace(/\\s+/g, ' '))"); ok(v.every(s => /hance of aurora, 6:48 PM AKST/.test(s)), `the key's line: ${v}`); await P.shot("now");
    const fit = await P.js("return [...document.querySelectorAll('.ng-cap span')].filter(e => e.offsetWidth && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)"); ok(!fit.length, `it stands in full: ${fit}`);
    v = await P.key("PageUp", 2); await P.shot("moved"); ok(/^10:10 PM AKST \(Dec 28, 07:10 UTC\)\. /.test(v.value), `the strip: ${v.value}`); for (let i = 0; i < 3; i++) { await P.js("document.querySelector('.ng-grab').focus()"); await P.press("ArrowDown"); } v = await P.see(); await P.shot("readings-away"); ok(v.say.startsWith("Tonight 10:10 PM AKST. ") && v.then === "Tonight 10:10 PM AKST", `the time the globe shows: ${v.say} | ${v.then}`); has(v.grab, "The globe shows 10:10 PM AKST (Dec 28, 07:10 UTC).", "and the bar's name for a screen reader"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
};
const pick = process.argv[2], jobs = {}, line = []; let busy = 0;
for (const n of pick ? [pick] : Object.keys(PARTS)) jobs[n] = async (open) => { while (busy >= 3) await new Promise(r => line.push(r)); busy++; try { await PARTS[n](open); } finally { busy--; const f = line.shift(); if (f) f(); } };
run(jobs, (name, e) => ok(false, `${name}: ${e.message}`), 300e3).then(() => { console.log(`${passes} checks passed, ${fails} failed`); process.exitCode = fails ? 1 : 0; });

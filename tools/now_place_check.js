#!/usr/bin/env node
/* The card of a chosen place at the present (app.html?t=now), its cloud forecast and the lines on the globe, in a real browser with made-up answers: the ways to
 * close the card, what is asked of Open-Meteo and when, what a failure leaves, and the dotted line with its switch.
 *   node tools/now_place_check.js [a part's name]          needs Chrome (else it says so and passes). No request leaves this computer.
 */
"use strict";
const { run, wait } = require("./page.js"), sets = require("./conditions_sets.js"), real = Date.now.bind(Date), H = 36e5;
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const ahead = (p, v) => (/k-index-forecast/.test(p) ? v.map((r, i) => ({ 23: { ...r, kp: 4.67 }, 24: { ...r, kp: 6 }, 25: { ...r, kp: 5.33 } })[i] || r) : v);
const cloudy = (now) => { const t0 = Math.floor(now / 864e5) * 864e5 - 864e5, t = Array.from({ length: 120 }, (_, i) => t0 / 1000 + i * 3600), all = (v) => t.map(() => v); return { hourly_units: { time: "unixtime", cloud_cover: "%", cloud_cover_low: "%", cloud_cover_mid: "%", cloud_cover_high: "%" }, hourly: { time: t, cloud_cover: all(97), cloud_cover_low: all(95), cloud_cover_mid: all(30), cloud_cover_high: all(10) } }; };
/** The present on a set of answers. meteo(url) → an answer of Open-Meteo's. → the tab, with asked: what was asked of it. */
async function present(open, { set = "storm", w = 1440, h = 813, fix = null, meteo = null }) {
  const start = Date.parse("2026-12-28T03:10:20Z"), shift = start - real(), asked = []; Date.now = () => start; const a = sets.open(set); Date.now = real;
  const P = await open("app.html?t=now", { w, h, hook: `(() => { const R = Date, r0 = R.now.bind(R); window.Date = class extends R { constructor(...a) { super(...(a.length ? a : [r0() + ${shift}])); } static now() { return r0() + ${shift}; } };
      let L; Object.defineProperty(window, "NowLight", { configurable: true, get: () => L, set(v) { L = { ...v, create: (h) => (window.__light = v.create(h)) }; } }); })();`,
    answer: async (url, type, rq) => { const u = new URL(url); if (u.hostname === "api.open-meteo.com") { asked.push({ url: u, rq }); return meteo ? meteo(u) : { body: JSON.stringify(cloudy(start)), type: "application/json" }; }
      if (/ucalgary|aurorax|gsfc\.nasa\.gov$/.test(u.hostname) && !/DONKI/.test(url)) return null; let v = await a(url); if (v === undefined || v === "fail" || v === "stall") return null; if (fix) v = fix(u.pathname, v); return { body: typeof v === "string" ? v : JSON.stringify(v), type: "application/json" }; } });
  await P.until("return !!(window.HSO_STAGE && window.__light && document.querySelector('.ng-track canvas') && window.__light.lines().length)"); await wait(800);
  P.asked = asked; P.place = async (name) => { await P.js(`const f = document.querySelector('#ng-place'); f.value = ${JSON.stringify(name)}; f.form.requestSubmit();`); await P.until("return !document.querySelector('.ng-place').hidden", 8000); await wait(1800); };
  P.card = () => P.js(`const c = document.querySelector('.ng-place'), x = c.querySelector('.ng-off').getBoundingClientRect(), r = c.getBoundingClientRect(), a = getComputedStyle(c.querySelector('.ng-off'), '::after');
    return { open: !c.hidden, text: c.innerText.replace(/\\s+/g, ' '), name: c.querySelector('.ng-ph b').textContent, x: [x.x, x.y, x.width, x.height], card: [r.x, r.y, r.width, r.height], touch: [parseFloat(a.width), parseFloat(a.height)], hit: !!(document.elementFromPoint(x.x + x.width / 2, x.y + x.height / 2) || document.body).closest('.ng-off') }`);
  /** A point of the figure on the place's mark. */
  P.pin = () => P.js(`const cv = document.querySelector('.stage-hso > canvas'), b = cv.getBoundingClientRect(); for (let y = 90; y < ${h} * 0.7; y += 5) for (let x = 60; x < ${w} - 10; x += 5) { const e = document.elementFromPoint(x, y); if (e !== cv) continue; if (window.__light.layer.onPin(x - b.x, y - b.y)) return [x, y]; } return null;`);
  return P;
}
const PARTS = {
  async closing(open) {
    const P = await present(open, {}); ok(P.asked.length === 0, "nothing is asked of Open-Meteo before a place is chosen");
    await P.place("Winnipeg"); let c = await P.card();
    ok(c.open && c.x[2] >= 30 && c.x[3] >= 30 && c.touch.every(v => v >= 44), `the button is 30 px or more, 44 to a finger: ${c.x.slice(2)}, ${c.touch}`);
    ok(c.card[0] + c.card[2] - c.x[0] - c.x[2] <= 12 && c.x[1] - c.card[1] <= 12 && c.hit, `at the card's top right corner, with nothing over it: ${c.x} in ${c.card}`);
    await P.until("return !document.querySelector('.ng-hrs').hidden", 8000); c = await P.card();
    await P.js("document.querySelector('.ng-in').scrollTop = 9999"); const d = await P.card(), down = await P.js("return document.querySelector('.ng-in').scrollTop"); ok(Math.abs(d.x[1] - d.card[1] - c.x[1] + c.card[1]) < 1 && d.hit && down > 20, `it stays there when the card is scrolled: ${d.x[1] - d.card[1]} of ${c.x[1] - c.card[1]}, ${down} px down`);
    await P.click(".ng-off"); ok(!(await P.card()).open, "a click on it closes the card");
    await P.place("Winnipeg"); await P.js("document.querySelector('.ng-off').focus()"); for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await wait(200); ok(!(await P.card()).open, "so does Esc");
    await P.place("Winnipeg"); const pin = await P.pin(); ok(!!pin, "the place's mark is on the figure"); if (pin) { await P.mouse(...pin); await wait(400); ok(!(await P.card()).open, "so does a click on the place's mark"); }
    await P.place("Winnipeg"); await P.mouse(405, 640 - 60); await wait(400); ok(!(await P.card()).open, "so does a click beside the globe");
    await P.place("Winnipeg"); await P.mouse(800, 500); await wait(900); c = await P.card(); ok(c.open && c.name !== "Winnipeg", `a click on another place moves the card there: ${c.name}`);
    ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async phone(open) {
    const P = await present(open, { w: 390, h: 844 }); await P.place("Winnipeg"); const c = await P.card();
    ok(c.open && c.x[2] >= 30 && c.touch.every(v => v >= 44) && c.card[0] + c.card[2] - c.x[0] - c.x[2] <= 12 && c.x[1] - c.card[1] <= 12 && c.hit, `on a phone the button is at the sheet's top right: ${c.x} in ${c.card}`);
    ok(/forecast cloudy/i.test(c.text), "and the sheet has the cloud forecast"); await P.click(".ng-off"); ok(!(await P.card()).open, "it closes the sheet"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async low(open) {
    for (const [w, h] of [[720, 406], [844, 390], [667, 375], [932, 430]]) for (const name of ["Winnipeg", "Berlin", "Hobart"]) {   // a laptop's page at 200 %, and phones on their side
      const P = await present(open, { w, h }); await P.place(name); const c = await P.card();
      ok(c.open && c.hit, `${w} x ${h}, ${name}: nothing lies over the Close button (${c.x} in ${c.card})`); await P.click(".ng-off"); ok(!(await P.card()).open, `${w} x ${h}, ${name}: and it closes the card`); await P.close();
    }
  },
  async clouds(open) {
    const P = await present(open, {}); await P.place("49.93, -97.06"); let c = await P.card();
    ok(P.asked.length === 1 && P.asked[0].url.searchParams.get("latitude") === "50" && P.asked[0].url.searchParams.get("longitude") === "-97", `one request, for the rounded place: ${P.asked.map(a => a.url.search)}`);
    ok(!/49\.9|97\.06/.test(P.asked[0].url.href) && !Object.entries(P.asked[0].rq.headers).some(([k, v]) => /^cookie$/i.test(k) || (/^referer$/i.test(k) && !/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(v))), "nothing of the exact place, no cookie, no more than the site's own address");
    ok(/but the sky is forecast cloudy\./.test(c.text) && /Forecast cloudy until it gets light\./.test(c.text) && /Open-Meteo\.com, read 03:1\d.UTC/.test(c.text), "the judgment, the sentence, and whose it is and when");
    const s = await P.js("const v = document.querySelector('.ng-hrs svg'); return v && { about: v.getAttribute('aria-label'), role: v.getAttribute('role'), link: document.querySelector('.ng-by a').href }"); ok(s && s.role === "img" && /Cloud by the hour, forecast/.test(s.about) && s.link === "https://open-meteo.com/", "the row has words of its own, and the link stands beside it");
    await P.place("50.02, -96.95"); ok(P.asked.length === 1, "a neighboring place asks nothing more"); await P.place("Edmonton"); ok(P.asked.length === 2, "another place asks once");
    ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async late(open) {
    let n = 0; const P = await present(open, { meteo: async () => { const v = cloudy(Date.parse("2026-12-28T03:10:20Z")); if (++n === 1) { await wait(5000); for (const k of Object.keys(v.hourly)) if (k !== "time") v.hourly[k] = v.hourly[k].map(() => 0); } return { body: JSON.stringify(v), type: "application/json" }; } });
    await P.place("Winnipeg"); await P.place("Edmonton"); let c = await P.card(); ok(c.name === "Edmonton" && !/sky is forecast clear/.test(c.text), "the first place's answer is still on its way when another is chosen"); await wait(6000); c = await P.card();
    ok(c.name === "Edmonton" && /but the sky is forecast cloudy\./.test(c.text) && /Sent to it: 53\.50/.test(c.text), "a late answer is not taken for the other place's"); await P.place("Winnipeg"); c = await P.card(); ok(/and the sky is forecast clear\./.test(c.text) && P.asked.length === 2, "and is kept for its own"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async away(open) {   // a second place waits for the time the server named; the card goes before it
    for (const [how, leave] of [["another view in front", "HSO_STAGE.scene.setRung('mag')"], ["the card closed", "document.querySelector('.ng-off').click()"], ["the card left standing", ""]]) {
      const P = await present(open, { meteo: () => ({ status: 429, body: "{}", type: "application/json", headers: { "retry-after": "9", "access-control-expose-headers": "retry-after" } }) }); await P.place("Winnipeg"); await P.place("Edmonton"); const n = P.asked.length;
      await P.js(leave); await wait(10000); ok(n === 1 && (leave ? P.asked.length === 1 : P.asked.length === 2), `${how}: asked ${n}, then ${P.asked.length}`); await P.close();
    }
  },
  async failure(open) {
    const P = await present(open, { meteo: () => ({ status: 503, body: "{}", type: "application/json" }) }); await P.place("Winnipeg"); await wait(6000); const c = await P.card();
    ok(c.open && /The cloud forecast did not come\./.test(c.text) && /Aurora may be overhead\. /.test(c.text) && await P.js("return document.querySelector('.ng-hrs').hidden && document.querySelector('.ng-by').hidden"), "a failure is one short sentence, and the card stays"); ok(P.asked.length === 1, `and is not asked for again at once: ${P.asked.length}`);
    ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async lines(open) {
    let P = await present(open, {}); let l = await P.js("return { lines: __light.lines(), named: __light.named() }"), at = Object.fromEntries(l.named.map(n => [n.what, n.text.replace(/\u00a0/g, " ")])), top = (await P.js("return document.querySelector('.ng-now, .ng-top, .hso').innerText")).replace(/\s+/g, " ");
    ok(l.lines.join() === "over,sight" && /^aurora may be overhead down to \d\d° N$/.test(at.over), `a storm: the outline and the dashed line: ${l.lines}; ${JSON.stringify(at)}`);
    ok(at.sight === "may be seen from here under a clear sky" && /as far south as \d+/.test(top), `the dashed line has no number, the headline has it: ${at.sight}`);
    const big = await P.js("return __light.towns()"); ok(["New York", "Chicago", "Denver", "Berlin", "Moscow"].filter(t => big.includes(t)).length >= 4, `the best known towns keep their names beside the lines: ${big}`);
    const apart = (N) => N.every((a, i) => N.slice(i + 1).every(({ box: b }) => a.box[0] + a.box[2] <= b[0] || b[0] + b[2] <= a.box[0] || a.box[1] + a.box[3] <= b[1] || b[1] + b[3] <= a.box[1])); ok(apart(l.named), "the names do not lie on each other"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
    P = await present(open, { w: 1100, h: 700 }); await P.js("document.querySelector('.ng-marks button').click()"); await wait(900); l = await P.js("return { named: __light.named() }"); const [u, v] = l.named.map(n => n.box);
    ok(l.named.length === 2 && (Math.abs(u[1] - v[1]) >= 24 || u[0] + u[2] + 30 <= v[0] || v[0] + v[2] + 30 <= u[0]), `with a part open on a small laptop the two names do not run into one sentence: ${JSON.stringify(l.named)}`); await P.close();
    P = await present(open, { set: "quiet", fix: ahead }); const see = () => P.js("return { lines: __light.lines(), named: __light.named(), boxes: [...document.querySelectorAll('[data-ahead]')].map(e => [e.hidden, e.querySelector('input').checked]) }"); l = await see();
    ok(l.lines.includes("ahead") && l.boxes.length === 2 && l.boxes.every(b => !b[0] && b[1]), `a storm forecast: the dotted line, and its two switches: ${JSON.stringify(l.boxes)}`); ok(l.named.some(n => /^G2 storm forecast for Tue 03–06.UTC: may be seen from about here$/.test(n.text)) && apart(l.named), JSON.stringify(l.named.map(n => n.text)));
    await P.js("document.querySelector('[data-ng-ahead]').click()"); await wait(700); l = await see(); ok(!l.lines.includes("ahead") && l.boxes.every(b => !b[0] && !b[1]) && await P.js("return localStorage.getItem('helios-now-ahead')") === "off", "the reader can hide it, and it is remembered");
    await P.js("document.querySelectorAll('[data-ng-ahead]')[1].click()"); await wait(700); ok((await see()).lines.includes("ahead"), "and show it again"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
    P = await present(open, { set: "quiet" }).catch(() => null); if (P) { l = await P.js("return { lines: __light.lines(), hid: [...document.querySelectorAll('[data-ahead]')].every(e => e.hidden) }"); ok(!l.lines.includes("ahead") && !l.lines.includes("x") && l.hid, `a quiet forecast has no dotted line and no switch: ${l.lines}`); await P.close(); }
  },
};
const pick = process.argv[2], jobs = {}, line = []; let busy = 0;
for (const n of pick ? [pick] : Object.keys(PARTS)) jobs[n] = async (open) => { while (busy >= 3) await new Promise(r => line.push(r)); busy++; try { await PARTS[n](open); } finally { busy--; const f = line.shift(); if (f) f(); } };
run(jobs, (name, e) => ok(false, `${name}: ${e.message}`), 400e3).then(() => { console.log(`${passes} checks passed, ${fails} failed`); process.exitCode = fails ? 1 : 0; });

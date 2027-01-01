#!/usr/bin/env node
/* The card of a chosen place at the present (app.html?t=now), its weather forecast and the lines on the globe, in a real browser with made-up answers: the ways to
 * close the card and to move it, the line to its mark, what is asked of Open-Meteo and when, what a failure leaves, and the dotted line with its switch.
 *   node tools/now_place_check.js [a part's name]          needs Chrome (else it says so and passes). No request leaves this computer.
 */
"use strict";
const { run, wait } = require("./page.js"), sets = require("./conditions_sets.js"), real = Date.now.bind(Date), H = 36e5;
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const ahead = (p, v) => (/k-index-forecast/.test(p) ? v.map((r, i) => ({ 23: { ...r, kp: 4.67 }, 24: { ...r, kp: 6 }, 25: { ...r, kp: 5.33 } })[i] || r) : v);
/** An answer of Open-Meteo's: cloudy at all hours, or as f(hours from now) has it: [total, low, mid, high, WMO code, °C, mm]. */
const cloudy = (now, f = () => [97, 95, 30, 10, 3, -7, 0]) => { const t0 = Math.floor(now / 864e5) * 864e5 - 864e5, t = Array.from({ length: 120 }, (_, i) => t0 / 1000 + i * 3600), c = t.map(x => f((x * 1000 - now) / H)), of = (i) => c.map(v => v[i]);
  return { hourly_units: { time: "unixtime", cloud_cover: "%", cloud_cover_low: "%", cloud_cover_mid: "%", cloud_cover_high: "%", weather_code: "wmo code", temperature_2m: "°C", precipitation: "mm" }, hourly: { time: t, cloud_cover: of(0), cloud_cover_low: of(1), cloud_cover_mid: of(2), cloud_cover_high: of(3), weather_code: of(4), temperature_2m: of(5), precipitation: of(6) } }; };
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
  /** Where the card and its line are, in px of the page: at: the card's box; d: the line's two ends (the dots); see: how strongly it is drawn, 0 for not at all; on: whether its end lies on the place's mark. */
  P.seat = () => P.js(`const c = document.querySelector('.ng-place'), r = c.getBoundingClientRect(), b = document.querySelector('#stage-body').getBoundingClientRect(), l = document.querySelector('.ng-link'), n = (e, k) => +e.getAttribute(k), cv = document.querySelector('.stage-hso > canvas').getBoundingClientRect();
    if (!l) return { at: [r.x, r.y, r.width, r.height], d: null, see: 0 }; const [A, B] = l.querySelectorAll('circle'), d = [n(A, 'cx') + b.x, n(A, 'cy') + b.y, n(B, 'cx') + b.x, n(B, 'cy') + b.y];
    return { at: [r.x, r.y, r.width, r.height], d, see: getComputedStyle(l).display === 'none' ? 0 : n(l.firstChild, 'opacity'), on: window.__light.layer.onPin(d[2] - cv.x, d[3] - cv.y), catches: getComputedStyle(l).pointerEvents, moved: c.classList.contains('moved') }`);
  P.drag = async (x0, y0, x1, y1, o = {}) => { const m = (type, x, y) => P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }); await m("mousePressed", x0, y0); for (let i = 1; i <= 10; i++) await m("mouseMoved", x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * i / 10); if (o.held) await o.held(); await m("mouseReleased", x1, y1); await wait(250); };
  P.key = async (key, code = key, k = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, Enter: 13 }[key], o = {}) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: k, ...o }); };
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
    await P.js("document.querySelector('.ng-more-of').open = true; document.querySelector('.ng-in').scrollTop = 9999"); const d = await P.card(), down = await P.js("return document.querySelector('.ng-in').scrollTop"); ok(Math.abs(d.x[1] - d.card[1] - c.x[1] + c.card[1]) < 1 && d.hit && down > 3, `it stays there when the card is scrolled: ${d.x[1] - d.card[1]} of ${c.x[1] - c.card[1]}, ${down} px down`);
    await wait(600); await P.click(".ng-off"); ok(!(await P.card()).open, "a click on it closes the card");
    await P.place("Winnipeg"); await P.js("document.querySelector('.ng-off').focus()"); for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await wait(200); ok(!(await P.card()).open, "so does Esc");
    await P.place("Winnipeg"); const pin = await P.pin(); ok(!!pin, "the place's mark is on the figure"); if (pin) { await P.mouse(...pin); await wait(400); ok(!(await P.card()).open, "so does a click on the place's mark"); }
    await P.place("Winnipeg"); await P.mouse(405, 640 - 60); await wait(400); ok(!(await P.card()).open, "so does a click beside the globe");
    await P.place("Winnipeg"); c = await P.card(); await P.mouse(c.card[0] < 864 ? 960 : 800, 500); await wait(900); c = await P.card();   // (on the side of the mark where the card is not: that depends on how many cards the column at the right has)
    ok(c.open && c.name !== "Winnipeg", `a click on another place moves the card there: ${c.name}`);
    ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async phone(open) {
    const P = await present(open, { w: 390, h: 844 }); await P.place("Winnipeg"); const c = await P.card();
    ok(c.open && c.x[2] >= 30 && c.touch.every(v => v >= 44) && c.card[0] + c.card[2] - c.x[0] - c.x[2] <= 12 && c.x[1] - c.card[1] <= 12 && c.hit, `on a phone the button is at the sheet's top right: ${c.x} in ${c.card}`);
    ok(/Cloudy tonight/.test(c.text) && /likely behind cloud\./.test(c.text), "and the sheet has the weather"); const l = await P.seat(); ok(l.see === 0, "the sheet has no line");
    const y = c.card[1] + 20; await P.drag(200, y, 200, y - 200); const e = await P.seat(); ok(Math.abs(e.at[1] - c.card[1]) < 1 && !e.moved, "nor is it moved"); await P.click(".ng-off"); ok(!(await P.card()).open, "it closes the sheet"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async low(open) {
    for (const [w, h] of [[720, 406], [844, 390], [667, 375], [932, 430]]) for (const name of ["Winnipeg", "Berlin", "Hobart"]) {   // a laptop's page at 200 %, and phones on their side
      const P = await present(open, { w, h }); await P.place(name); const c = await P.card();
      ok(c.open && c.hit, `${w} x ${h}, ${name}: nothing lies over the Close button (${c.x} in ${c.card})`);
      for (const [x, y] of [[w + 300, -300], [w - 60, 60]]) { const at = (await P.card()).card; await P.drag(at[0] + 40, at[1] + 30, x, y); const d = await P.card(); ok(d.hit && d.card[0] >= 0 && d.card[1] >= 0 && d.card[0] + d.card[2] <= w && d.card[1] + d.card[3] <= h + 1, `${w} x ${h}, ${name}: nor when it is dragged to the View button (${d.x} in ${d.card})`); }
      await P.click(".ng-off"); ok(!(await P.card()).open, `${w} x ${h}, ${name}: and it closes the card`); await P.close();
    }
  },
  async clouds(open) {
    const P = await present(open, {}); await P.place("49.93, -97.06"); let c = await P.card();
    ok(P.asked.length === 1 && P.asked[0].url.searchParams.get("latitude") === "50" && P.asked[0].url.searchParams.get("longitude") === "-97", `one request, for the rounded place: ${P.asked.map(a => a.url.search)}`);
    ok(!/49\.9|97\.06/.test(P.asked[0].url.href) && !Object.entries(P.asked[0].rq.headers).some(([k, v]) => /^cookie$/i.test(k) || (/^referer$/i.test(k) && !/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(v))), "nothing of the exact place, no cookie, no more than the site's own address");
    ok(["cloud_cover", "cloud_cover_low", "weather_code", "temperature_2m", "precipitation"].every(k => P.asked[0].url.searchParams.get("hourly").split(",").includes(k)), "with the weather, the temperature and what falls in the same request");
    ok(/Aurora may be overhead, likely behind cloud\./.test(c.text) && /Cloudy tonight/.test(c.text) && /Little chance tonight/.test(c.text) && c.text.length < 330, `the card is short: the weather, the judgment, when to look (${c.text.length} letters)`);
    const more = await P.js("const d = document.querySelector('.ng-more-of'), was = d && d.open; if (d) d.open = true; return { was, text: d && d.innerText.replace(/\\s+/g, ' ') }"); ok(more.was === false && ["OVATION gives", "Forecast cloudy until it gets light", "Dark until", "The Moon is", "by NOAA's Kp alone", "not a picture", "forecast, read 03:1", "Sent to it: 50.00° N, 97.00° W, rounded"].every(t => more.text.includes(t)), `the rest is one click away, all of it: ${more.text}`);
    const s = await P.js("const v = document.querySelector('.ng-hrs'); return v && { about: v.getAttribute('aria-label'), role: v.getAttribute('role'), n: v.querySelectorAll('li svg').length, words: [...v.querySelectorAll('li')].map(e => e.title), link: document.querySelector('.ng-by a').href, seen: document.querySelector('.ng-by').innerText }");
    ok(s && s.role === "img" && /^The weather by the hour, forecast: cloudy from/.test(s.about) && /UTC/.test(s.about) && s.n >= 5 && s.n <= 8 && s.words.every(w => /cloudy/.test(w) && /°C/.test(w)), `five to eight signs, with words of their own: ${s && s.n}, ${s && s.about}`); ok(s && s.link === "https://open-meteo.com/" && /^By Open-Meteo\.com\. Hours (on your clock|in UTC)\.$/.test(s.seen.trim()), `whose forecast it is stands in sight: ${s && s.seen}`);
    await P.place("50.02, -96.95"); ok(P.asked.length === 1, "a neighboring place asks nothing more"); await P.place("Edmonton"); ok(P.asked.length === 2, "another place asks once");
    ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async gaps(open) {   // hours without a number (helios-website issue 37): the card says so, and the row has a sign of their own for them
    const clear = [2, 2, 0, 0, 0, -9, 0], P = await present(open, { meteo: () => ({ body: JSON.stringify(cloudy(Date.parse("2026-12-28T03:10:20Z"), (h) => (h > 0 && h < 7 ? Array(7).fill(null) : clear))), type: "application/json" }) }); await P.place("Winnipeg"); const c = await P.card();
    const s = await P.js(`const v = document.querySelector('.ng-hrs'), box = document.createElement('i'), r = (e) => e.getBoundingClientRect(); box.innerHTML = NowWeather.svg('unknown'); document.querySelector('.ng-more-of').open = true; const w = document.querySelector('.ng-wl'), t = document.querySelector('.ng-wl span');
      return { about: v.getAttribute('aria-label'), cells: [...v.querySelectorAll('li')].map(e => ({ gap: e.querySelector('svg').outerHTML === box.innerHTML, title: e.title, a: r(e.querySelector('span')).left, b: r(e.querySelector('span')).right })), say: document.querySelector('[data-t="sky"]').textContent, more: document.querySelector('.ng-more-of').innerText, seen: r(t).bottom <= r(w).bottom + 1 && r(t).right <= r(w).right + 1 }`), n = s.cells.filter(x => x.gap).length;
    ok(/Clear, part unknown|Most hours unknown/.test(c.text) && s.seen && !/Clear tonight|Clear until dawn|until dawn/.test(c.text), `the short words do not call the night clear: ${c.text}`);
    ok(/^Forecast clear, as far as it has numbers\. The cloud forecast has no numbers from 03:30 to 10:30\sUTC/.test(s.say) && s.more.includes("The cloud forecast has no numbers"), `the sentence has the hours that are missing: ${s.say}`);
    ok(n >= 2 && !s.cells[0].gap && s.cells.every(x => x.gap === /cloud not known/.test(x.title)) && s.cells.length <= 8, `they stand in the row with their own sign and words: ${s.cells.map(x => (x.gap ? "?" : "·")).join("")}, ${s.cells.map(x => x.title)}`); ok(/cloud not known from 03:30\sUTC/.test(s.about), `and in its words for a screen reader: ${s.about}`);
    ok(s.cells.every((x, i) => !i || x.a >= s.cells[i - 1].b + 2), `their times do not lie on each other: ${s.cells.map(x => [Math.round(x.a), Math.round(x.b)].join("–"))}`); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async kp(open) {     // hours without a number in NOAA's Kp forecast (helios-website issue 38): nothing is said of them, and they are named. In a storm at Winnipeg, and on a quiet night
    const gone = { lacks: () => false }, fix = (p, v) => (/k-index-forecast/.test(p) ? (gone.all ? [] : v.map(r => (r.observed !== "observed" && gone.lacks(new Date(`${r.time_tag.replace("Z", "")}Z`).getUTCHours()) ? { ...r, kp: null } : r))) : v);
    const read = (P) => P.js("const c = document.querySelector('.ng-place'), q = (s) => c.querySelector(s); q('.ng-more-of').open = true; const r = (e) => e.getBoundingClientRect(), L = [q('.ng-look'), q('[data-t=\"tonight\"]')], out = { look: L[0].textContent, tonight: L[1].textContent, about: q('.ng-hrs').getAttribute('aria-label') || '', fits: L.every(e => e.scrollWidth <= e.clientWidth + 1 && r(e).right <= r(c).right + 1) }; return JSON.parse(JSON.stringify(out).replace(/\u00a0/g, ' '));"), again = async (P) => { await P.js("return HSO_NOW.refresh('kpFc')"); await wait(1500); };
    for (const [w, h] of [[1440, 813], [360, 740]]) {
      gone.all = false; gone.lacks = (x) => x === 6; const P = await present(open, { set: "quiet", w, h, fix }); await P.place("Winnipeg"); await P.until("return !document.querySelector('.ng-hrs').hidden", 8000); let s = await read(P);
      ok(/^Until it gets light, by NOAA's Kp alone \([^)]+\): (no aurora in sight|at most a faint aurora), as far as it has numbers\. NOAA's Kp forecast has no numbers from 06:00 to 09:00 UTC( \(.* on your clock\))?\.$/.test(s.tonight) && /^(No aurora expected|At most a faint aurora) tonight, as far as NOAA's Kp has numbers\.$/.test(s.look) && s.about.endsWith(s.look), `${w} px: three hours are missing: ${JSON.stringify(s)}`); ok(s.fits, `${w} px: and the words fit the card`);
      gone.lacks = () => false; await again(P); s = await read(P); ok(!/numbers|missing/.test(s.look + s.tonight) && /^Until it gets light, by NOAA's Kp alone \([^)]+\): (no aurora in sight|at most a faint aurora)\.$/.test(s.tonight) && /tonight, by NOAA's Kp\.$/.test(s.look), `${w} px: with the next answer they are there, and the words are as ever: ${JSON.stringify(s)}`); ok(!P.errors.length, `no error: ${P.errors}`); await P.close(); }
    gone.all = true; const P = await present(open, { set: "quiet", fix }); await P.place("Winnipeg"); let s = await read(P); ok(/, as far as it has numbers\. NOAA's Kp forecast is missing\.$/.test(s.tonight) && s.look === "NOAA's Kp forecast is missing.", `the forecast does not come: the present's Kp is not told as the night's: ${JSON.stringify(s)}`);
    gone.all = false; await again(P); s = await read(P); ok(!/numbers|missing/.test(s.look + s.tonight), `it comes: ${JSON.stringify(s)}`); await P.close();
    gone.lacks = (x) => x === 6; const Q = await present(open, { fix, meteo: () => ({ body: JSON.stringify(cloudy(Date.parse("2026-12-28T03:10:20Z"), () => [2, 2, 0, 0, 0, -9, 0])), type: "application/json" }) }); await Q.place("Winnipeg"); await Q.until("return !document.querySelector('.ng-hrs').hidden", 8000); s = await read(Q); ok(/it may (stand overhead|come in sight) .*NOAA's Kp forecast has no numbers from 06:00 to 09:00 UTC/.test(s.tonight) && /^Best time to look: .*\. NOAA's Kp forecast has no numbers for part of the night\.$/.test(s.look), `in a storm: ${JSON.stringify(s)}`); ok(!Q.errors.length, `no error: ${Q.errors}`); await Q.close();
  },
  async moving(open) {
    const P = await present(open, {}), look = (lat, lon) => P.js(`HSO_STAGE.scene.setLeo({ look: { lat: ${lat}, lon: ${lon} }, still: true })`), edge = ({ at: [x, y, w, h], d }) => Math.max(x - d[0], d[0] - x - w, y - d[1], d[1] - y - h), same = (a, b) => Math.abs(a.at[0] - b.at[0]) < 1.5 && Math.abs(a.at[1] - b.at[1]) < 1.5;
    await P.place("Winnipeg"); await wait(700); const a = await P.seat(), X = a.at[0], Y = a.at[1], by = X < a.d[2] ? -170 : 170; ok(a.see === 1 && a.on && !a.moved, `beside its mark, with a short line to it: ${JSON.stringify(a)}`);
    await P.drag(X + 60, Y + 60, X + 60 + by, Y + 40, { held: async () => { const h = await P.seat(); ok(h.see === 1 && h.on && edge(h) > -1 && edge(h) < 5, `the line stretches while the card is held: ${JSON.stringify(h)}`); } });
    let b = await P.seat(); ok(Math.abs(b.at[0] - X - by) < 2 && Math.abs(b.at[1] - Y + 20) < 2 && b.moved, `dragged by its sky it goes with the mouse: ${a.at} to ${b.at}`); ok(b.catches === "none", "the line takes no click");
    let ends = [], still = true, tied = true; for (let i = 1; i <= 6; i++) { await look(57, -102 + 7 * i); await wait(120); const c = await P.seat(); still = still && same(b, c); tied = tied && c.see === 1 && c.on && edge(c) > -1 && edge(c) < 5; ends.push(Math.round(c.d[2])); }
    ok(still, "it stays where it was put while the globe turns"); ok(tied && new Set(ends).size === 6, `and the line holds on to the mark: ${ends}`);
    let fades = []; for (const lon of [130, 115, 95]) { await look(20, lon); await wait(150); const c = await P.seat(); fades.push(c.see); still = still && same(b, c); } ok(fades[0] < 1 && fades[2] < 0.05 && fades[0] >= fades[1] && fades[1] >= fades[2] && still && (await P.card()).open, `behind the Earth the line fades, and the card stays: ${fades}`);
    await P.place("Edmonton"); await wait(900); b = await P.seat(); ok(b.moved && Math.abs(b.at[0] - X - by) < 2 && b.on && b.see === 1, `the next place's card stands where the reader put it: ${b.at}`);
    await P.send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 640, deviceScaleFactor: 1, mobile: false, screenWidth: 1000, screenHeight: 640 }); await wait(700); let c = await P.card(); ok(c.card[0] >= 0 && c.card[0] + c.card[2] <= 1000 && c.card[1] + c.card[3] <= 640 && c.hit, `in a smaller window it is moved in, with its Close button: ${c.card}`);
    await P.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 813, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 813 }); await wait(700); ok(same(b, await P.seat()), "and goes back out with the window");
    for (const [x, y] of [[3000, -2000], [-3000, 3000], [1435, 60]]) { b = await P.seat(); await P.drag(b.at[0] + 60, b.at[1] + 60, x, y); c = await P.card(); ok(c.hit && c.card[0] >= 0 && c.card[1] >= 0 && c.card[0] + c.card[2] <= 1440 && c.card[1] + c.card[3] <= 813, `dragged to ${x}, ${y} it stays in the window, and nothing lies over its Close button: ${c.card}`); }
    b = await P.seat(); for (let i = 0; i < 2; i++) { for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: b.at[0] + 60, y: b.at[1] + 60, button: "left", clickCount: i + 1 }); } await wait(700); c = await P.seat(); ok(!c.moved && c.on && Math.hypot(c.d[0] - c.d[2], c.d[1] - c.d[3]) < 60, `a double-click on its top puts it back beside its mark: ${JSON.stringify(c)}`);
    // never by accident
    const v = await P.js("const r = document.querySelector('.ng-pv').getBoundingClientRect(); return [r.x, r.y + 8, r.width]"); await P.drag(v[0] + 2, v[1], v[0] + 120, v[1]); ok(same(c, await P.seat()) && (await P.js("return String(getSelection())")).length > 5, "text can be marked without moving the card");
    const x = (await P.card()).x; await P.drag(x[0] + 10, x[1] + 10, x[0] - 120, x[1] + 60); ok((await P.card()).open && !(await P.seat()).moved, "a press on Close that is drawn away moves nothing");
    // the keyboard
    c = await P.seat(); await P.js("document.querySelector('.ng-grip').focus()"); for (let i = 0; i < 5; i++) await P.key("ArrowRight"); await P.key("ArrowDown"); await wait(500); b = await P.seat(); ok(b.moved && Math.abs(b.at[0] - c.at[0] - 60) < 2 && Math.abs(b.at[1] - c.at[1] - 12) < 2 && b.on, `the arrow keys move it while its grip has the keyboard: ${c.at} to ${b.at}`);
    await P.key("Home"); await wait(700); b = await P.seat(); ok(!b.moved && same(b, c), "and Home puts it back"); ok(await P.js("const g = document.querySelector('.ng-grip'); return g.tagName === 'BUTTON' && g.getAttribute('aria-label').length > 5 && getComputedStyle(g).outlineStyle !== 'none'"), "the grip is a button with a name, and shows that it has the keyboard");
    // a finger
    await P.send("Emulation.setTouchEmulationEnabled", { enabled: true }); const T = (type, x, y) => P.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] }); await T("touchStart", b.at[0] + 60, b.at[1] + 60); for (let i = 1; i <= 8; i++) await T("touchMove", b.at[0] + 60 + 15 * i, b.at[1] + 60 + 3 * i); await T("touchEnd"); await wait(300); const f = await P.seat(); ok(f.moved && Math.abs(f.at[0] - b.at[0] - 120) < 3 && f.on, `and a finger does: ${b.at} to ${f.at}`); await P.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    // the page opens itself afresh after its two hours
    await P.js("HSO_NOW.leaving(); location.reload()"); await wait(500); await P.until("return !!(window.HSO_STAGE && document.querySelector('.ng-track canvas') && document.querySelector('.ng-place') && !document.querySelector('.ng-place').hidden)", 15000); await wait(900); const again = await P.seat(); ok(again.moved && same(again, f), `a page that opens itself afresh keeps the card where it was put: ${f.at} to ${again.at}`);
    // closed: the next one is beside its mark again
    await P.click(".ng-off"); ok((await P.seat()).see === 0, "no line is left when it is closed"); await P.place("Winnipeg"); await wait(700); b = await P.seat(); ok(!b.moved && Math.hypot(b.d[0] - b.d[2], b.d[1] - b.d[3]) < 60, `after Close the next card is beside its mark: ${JSON.stringify(b)}`);
    ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async broken(open) {   // a drag that ends otherwise than by letting go, and a menu that is opened under the card
    const P = await present(open, {}), m = (type, x, y) => P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }); await P.place("Winnipeg"); await wait(500); let a = (await P.seat()).at;
    await m("mousePressed", a[0] + 60, a[1] + 50); for (let i = 1; i < 8; i++) await m("mouseMoved", a[0] + 60 - 20 * i, a[1] + 50 + 8 * i); await P.key("Escape", "Escape", 27); await wait(100); ok(!(await P.card()).open && await P.js("return !HSO_NOW.busy()"), "Esc in the middle of a drag closes the card, and ends the drag");
    for (let i = 8; i < 12; i++) await m("mouseMoved", a[0] + 60 - 20 * i, a[1] + 50 + 8 * i); await m("mouseReleased", a[0] - 180, a[1] + 140); await P.place("Edmonton"); let b = await P.seat(); ok(!b.moved && b.see === 1 && Math.hypot(b.d[0] - b.d[2], b.d[1] - b.d[3]) < 60, `and the next place's card is beside its mark: ${JSON.stringify(b)}`);
    for (const [btn, menu, x, y] of [[".hv-btn", ".hv-panel", 560, 260], [".hp-pill", ".hp-menu", 960, 150]]) { a = (await P.seat()).at; await P.drag(a[0] + 60, a[1] + 50, x, y); await P.js(`document.querySelector("${btn}").click()`); await wait(200);
      const on = await P.js(`const m = document.querySelector("${menu}").getBoundingClientRect(), c = document.querySelector(".ng-place").getBoundingClientRect(), l = Math.max(m.left, c.left), r = Math.min(m.right, c.right), t = Math.max(m.top, c.top), b = Math.min(m.bottom, c.bottom), e = document.elementFromPoint((l + r) / 2, (t + b) / 2); return [r - l > 20 && b - t > 20, !!e && !!e.closest("${menu}")];`); ok(on[0] && on[1], `a menu that is opened lies over the card: ${btn} ${on}`); await P.js(`document.querySelector("${btn}").click()`); }
    ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async flat(open) {     // a phone on its side, and a laptop at 200 %
    for (const [w, h] of [[844, 390], [720, 406]]) { const P = await present(open, { w, h }); await P.place("Winnipeg"); const c = await P.card(), row = await P.js("const r = document.querySelector('.ng-hrs').getBoundingClientRect(); return [r.top, r.bottom]");
      ok(c.open && c.hit && row[1] - row[0] > 20 && row[0] > c.card[1] && row[1] <= c.card[1] + c.card[3], `${w} × ${h}: the signs of the weather stand in sight in the card: ${row} in ${c.card}`); ok(!P.errors.length, `no error: ${P.errors}`); await P.close(); }
  },
  async calm(open) {   // a card that nobody has moved, while the globe turns: it keeps its side of the mark, and goes no farther at once than the mark does
    const P = await present(open, {}); await P.place("Winnipeg"); await wait(700);
    const r = await P.js(`const c = document.querySelector('.ng-place'), cv = document.querySelector('.stage-hso > canvas'), b = cv.getBoundingClientRect(), out = []; let pin = null;
      const find = () => { const [x0, y0] = pin || [b.width / 2, b.height / 2], R = pin ? 40 : 600; for (let s = 0; s <= R; s += 4) for (let i = -s; i <= s; i += 4) for (const [x, y] of [[x0 + i, y0 - s], [x0 + i, y0 + s], [x0 - s, y0 + i], [x0 + s, y0 + i]]) if (window.__light.layer.onPin(x, y)) return [x, y]; return null; };
      for (let i = 0; i <= 60; i++) { HSO_STAGE.scene.setLeo({ look: { lat: 57, lon: -102 + (i < 30 ? i : 60 - i) * 1.6 }, still: true }); await new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f))); pin = find(); const k = c.getBoundingClientRect(); if (pin) out.push([Math.round(k.x), Math.round(k.y), Math.round(pin[0] + b.x), Math.round(pin[1] + b.y), k.width]); } return out;`);
    let hops = 0, jump = 0; r.forEach((v, i) => { const w = r[i - 1]; if (!w) return; const side = (q) => Math.sign(q[0] + q[4] / 2 - q[2]); if (side(v) !== side(w)) hops++; jump = Math.max(jump, Math.hypot(v[0] - w[0], v[1] - w[1]) - Math.hypot(v[2] - w[2], v[3] - w[3])); });
    ok(r.length > 50 && hops === 0, `it does not hop from side to side: ${hops} times in ${r.length} steps`); ok(jump < 40, `nor jumps: at most ${Math.round(jump)} px more than its mark in one step`); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async late(open) {
    let n = 0; const P = await present(open, { meteo: async () => { const v = cloudy(Date.parse("2026-12-28T03:10:20Z")); if (++n === 1) { await wait(5000); for (const k of Object.keys(v.hourly)) if (k !== "time") v.hourly[k] = v.hourly[k].map(() => 0); } return { body: JSON.stringify(v), type: "application/json" }; } });
    await P.place("Winnipeg"); await P.place("Edmonton"); let c = await P.card(); ok(c.name === "Edmonton" && !/sky should be clear/.test(c.text), "the first place's answer is still on its way when another is chosen"); await wait(6000); c = await P.card();
    ok(c.name === "Edmonton" && /likely behind cloud\./.test(c.text) && /Sent to it: 53\.50/.test(await P.js("return document.querySelector('.ng-place').textContent")), "a late answer is not taken for the other place's"); await P.place("Winnipeg"); c = await P.card(); ok(/and the sky should be clear\./.test(c.text) && P.asked.length === 2, "and is kept for its own"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async away(open) {   // a second place waits for the time the server named; the card goes before it
    for (const [how, leave] of [["another view in front", "HSO_STAGE.scene.setRung('mag')"], ["the card closed", "document.querySelector('.ng-off').click()"], ["the card left standing", ""]]) {
      const P = await present(open, { meteo: () => ({ status: 429, body: "{}", type: "application/json", headers: { "retry-after": "9", "access-control-expose-headers": "retry-after" } }) }); await P.place("Winnipeg"); await P.place("Edmonton"); const n = P.asked.length;
      await P.js(leave); await wait(10000); ok(n === 1 && (leave ? P.asked.length === 1 : P.asked.length === 2), `${how}: asked ${n}, then ${P.asked.length}`); await P.close();
    }
  },
  async failure(open) {
    const P = await present(open, { meteo: () => ({ status: 503, body: "{}", type: "application/json" }) }); await P.place("Winnipeg"); await wait(6000); const c = await P.card();
    ok(c.open && /No cloud forecast/.test(c.text) && /Aurora may be overhead\. /.test(c.text) && /The sky is drawn without cloud\./.test(c.text) && await P.js("return document.querySelector('.ng-hrs').hidden && !document.querySelector('.ng-by a')"), `a failure is said in short, and the card stays: ${c.text}`); ok(P.asked.length === 1, `and is not asked for again at once: ${P.asked.length}`);
    ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async lines(open) {
    let P = await present(open, {}); let l = await P.js("return { lines: __light.lines(), named: __light.named() }"), at = Object.fromEntries(l.named.map(n => [n.what, n.text.replace(/\u00a0/g, " ")])), top = (await P.js("return document.querySelector('.ng-now, .ng-top, .hso').innerText")).replace(/\s+/g, " ");
    ok(l.lines.join() === "over,sight" && /^aurora may reach \d\d° N$/.test(at.over), `a storm: the outline and the dashed line: ${l.lines}; ${JSON.stringify(at)}`);
    ok(at.sight === "may be seen from here" && /as far south as \d+/.test(top), `the dashed line has no number, the headline has it: ${at.sight}`);
    const big = await P.js("return __light.towns()"); ok(["New York", "Chicago", "Denver", "Berlin", "Moscow"].filter(t => big.includes(t)).length >= 4, `the best known towns keep their names beside the lines: ${big}`);
    const apart = (N) => N.every((a, i) => N.slice(i + 1).every(({ box: b }) => a.box[0] + a.box[2] <= b[0] || b[0] + b[2] <= a.box[0] || a.box[1] + a.box[3] <= b[1] || b[1] + b[3] <= a.box[1])); ok(apart(l.named), "the names do not lie on each other"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
    P = await present(open, { w: 1100, h: 700 }); await P.js("document.querySelector('.ng-marks button').click()"); await wait(900); l = await P.js("return { named: __light.named() }"); const [u, v] = l.named.map(n => n.box);
    ok(l.named.length === 2 && (Math.abs(u[1] - v[1]) >= 24 || u[0] + u[2] + 30 <= v[0] || v[0] + v[2] + 30 <= u[0]), `with a part open on a small laptop the two names do not run into one sentence: ${JSON.stringify(l.named)}`); await P.close();
    P = await present(open, { set: "quiet", fix: ahead }); const see = () => P.js("return { lines: __light.lines(), named: __light.named(), boxes: [...document.querySelectorAll('[data-ahead]')].map(e => [e.hidden, e.querySelector('input').checked]) }"); l = await see();
    ok(l.lines.includes("ahead") && l.boxes.length === 2 && l.boxes.every(b => !b[0] && b[1]), `a storm forecast: the dotted line, and its two switches: ${JSON.stringify(l.boxes)}`); ok(l.named.some(n => /^may be seen .+ \d\d?(:\d\d)?( [AP]M)?–\d\d?(:\d\d)?.*$/.test(n.text)) && apart(l.named), JSON.stringify(l.named.map(n => n.text)));
    for (const [zone, said] of [["Europe/Berlin", /^may be seen tomorrow (4–7.AM|04:00–07:00).CET$/], ["America/Anchorage", /^may be seen tomorrow (6–9.PM|18:00–21:00).AKST$/], ["UTC", /^may be seen Tue 03–06.UTC$/]]) {   // the hours on the reader's own clock
      await P.send("Emulation.setTimezoneOverride", { timezoneId: zone }); await P.js("window.__light = null; location.reload()"); await wait(600); await P.until("return !!(window.HSO_STAGE && window.__light && window.__light.lines().includes('ahead'))"); await wait(900); l = await see(); ok(l.named.some(n => said.test(n.text)) && apart(l.named), `${zone}: ${JSON.stringify(l.named.map(n => n.text))}`); }
    await P.js("document.querySelector('[data-ng-ahead]').click()"); await wait(700); l = await see(); ok(!l.lines.includes("ahead") && l.boxes.every(b => !b[0] && !b[1]) && await P.js("return localStorage.getItem('helios-now-ahead')") === "off", "the reader can hide it, and it is remembered");
    await P.js("document.querySelectorAll('[data-ng-ahead]')[1].click()"); await wait(700); ok((await see()).lines.includes("ahead"), "and show it again"); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
    P = await present(open, { set: "quiet" }).catch(() => null); if (P) { l = await P.js("return { lines: __light.lines(), hid: [...document.querySelectorAll('[data-ahead]')].every(e => e.hidden) }"); ok(!l.lines.includes("ahead") && !l.lines.includes("x") && l.hid, `a quiet forecast has no dotted line and no switch: ${l.lines}`); await P.close(); }
  },
};
const pick = process.argv[2], jobs = {}, line = []; let busy = 0;
for (const n of pick ? [pick] : Object.keys(PARTS)) jobs[n] = async (open) => { while (busy >= 3) await new Promise(r => line.push(r)); busy++; try { await PARTS[n](open); } finally { busy--; const f = line.shift(); if (f) f(); } };
run(jobs, (name, e) => ok(false, `${name}: ${e.message}`), 400e3).then(() => { console.log(`${passes} checks passed, ${fails} failed`); process.exitCode = fails ? 1 : 0; });

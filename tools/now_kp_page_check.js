/* The present as its reader sees it (app.html?t=now): the page itself in headless Chrome (tools/page.js), by a clock that this check sets, with made-up answers of
 * NOAA's and made-up orbits. No request leaves this computer. Every place that says or draws a Kp has the same one, with the same source: the sentence, the rows, the
 * panel, the strip, the oval, the field lines, the View panel's line, the Aurora card and the list of sources.
 *   - An hour of a storm: Kp from 1 to 7 and down again, the wind compressing the magnetosphere and letting go. After it the picture is the one a page opened then has.
 *   - Kp that comes after the page has opened, and at a later try. Kp that grows too old. No Kp at all: an assumed 2, called one.
 *   - A page hidden for an hour. A time the reader went to, and back to now. Field lines through T89, IGRF and none.
 *   - The worker's line for an older Kp comes late: it is not drawn.
 *
 *   node tools/now_kp_page_check.js        (without Chrome it says so and passes; $CHROME names another one)
 */
"use strict";
const { run, wait } = require("./page.js"), sets = require("./conditions_sets.js");
let passes = 0, fails = 0;
const ok = (cond, what) => { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }, eq = (v, ref, what) => ok(JSON.stringify(v) === JSON.stringify(ref), `${what}: ${JSON.stringify(v)}, not ${JSON.stringify(ref)}`);
const MIN = 60e3, H = 3600e3, iso = (t) => new Date(t).toISOString().slice(0, 19), START = Date.parse("2026-12-25T13:30:00Z"), NINE = Date.parse("2026-12-25T09:00:00Z"), X = 235 * 6371.2;
const WIND = "rtsw_wind_1m.json", MAG = "rtsw_mag_1m.json", EST = "planetary_k_index_1m.json", LIST = "noaa-planetary-k-index.json", calm = () => ({ v: 450, n: 6, bz: 2 });

/** The present from 13:30 UTC on. est(t): NOAA's estimate for a minute, or null; list(t): its blocks; wind(t): at L1; ask: more of the address; own: { a file's name: (rows(), n: how often it was asked before) → the rows it gives, null: refused, or a promise }.
 *  → { P: the tab, step(ms): the clock goes on, NOAA is asked again, and the 15-second tick runs, says(): every place that says a Kp } */
async function present(open, { est = () => 1.33, list = () => [[NINE, 1.33]], wind = calm, own = {}, hook = "", start = START, ask = "", w = 1440, h = 900 } = {}) {
  let shift = 0; const now = () => start + shift, asked = {}, minutes = (a, b, f) => { const out = []; for (let t = Math.ceil(a / MIN) * MIN; t <= b; t += MIN) out.push(f(t, wind(t))); return out; };
  const files = {
    [WIND]: () => minutes(now() - 6 * H, now() - 2 * MIN, (t, q) => ({ time_tag: iso(t), active: true, overall_quality: 0, source: "SOLAR1", proton_speed: q.v, proton_vx_gse: -q.v, proton_density: q.n, proton_temperature: 1e5 })),
    [MAG]: () => minutes(now() - 6 * H, now() - 2 * MIN, (t, q) => ({ time_tag: iso(t), active: true, overall_quality: 0, source: "SOLAR1", bx_gsm: 0, by_gsm: 0, bz_gsm: q.bz, bt: Math.abs(q.bz) + 2 })),
    "rtsw_ephemerides_1h.json": () => Array.from({ length: 9 }, (_, i) => ({ time_tag: iso(Math.floor(now() / H - i) * H), active: true, x_gse: X, source: "SOLAR1" })),
    [EST]: () => minutes(now() - 4 * H, now() - MIN, (t) => ({ time_tag: iso(t), estimated_kp: est(t) })).filter(r => r.estimated_kp !== null), [LIST]: () => list(now()).map(([t, k]) => ({ time_tag: iso(t), Kp: k, station_count: 8 })),
    "noaa-planetary-k-index-forecast.json": () => Array.from({ length: 16 }, (_, i) => ({ time_tag: iso(Math.floor(now() / (3 * H)) * 3 * H + i * 3 * H), kp: 3.67, observed: i ? "predicted" : "estimated", noaa_scale: null })),
  };
  const answer = async (url) => {
    const u = new URL(url), f = u.pathname.split("/").pop(), n = asked[f] = (asked[f] ?? -1) + 1, give = async (a) => { a = await a; return a ? { body: JSON.stringify(a), type: "application/json" } : null; };
    if (own[f]) return give(own[f](files[f], n)); if (files[f]) return give(files[f]()); return u.hostname.startsWith("sscweb.") ? give(sets.sscweb(u)) : null;
  };
  const P = await open(`app.html?t=now${ask}#rung=mag`, { answer, w, h, zone: "America/Anchorage", hook: `(() => { const real = Date; let shift = 0; const now = () => ${start} + shift; window.Date = class extends real { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } }; window.__shift = (ms) => { shift += ms; };
    const ticks = [], every = window.setInterval; window.setInterval = (f, ms, ...r) => { if (ms === 15000) ticks.push(f); return every(f, ms, ...r); }; window.__tick = () => ticks.forEach(f => f());
    let vis = "visible"; Object.defineProperty(document, "visibilityState", { get: () => vis }); window.__vis = (x) => { vis = x; document.dispatchEvent(new Event("visibilitychange")); };
    let v; Object.defineProperty(window, "HSOView", { configurable: true, get: () => v, set(f) { v = function (o) { return (window.__scene = f(o)); }; Object.assign(v, f); } });
    let F; window.__traced = []; Object.defineProperty(window, "FieldLines", { configurable: true, get: () => F, set(f) { const mk = f.makeField; f.makeField = function (e, g, kp) { window.__traced.push(kp); return mk.apply(this, arguments); }; F = f; } });
    const post = Worker.prototype.postMessage; Worker.prototype.postMessage = function (d, ...r) { for (const j of (d && d.jobs) || []) window.__traced.push(j.kp); return post.call(this, d, ...r); }; ${hook} })();` });
  await P.until("return !!window.__scene && !!window.HSO_STAGE"); const pick = (m) => P.js(`document.querySelector('.hv-panel [data-model="${m}"]').click()`); await pick("t89"); await P.js(`const r = document.querySelector('.hv-panel [data-view="ref"]'); if (!r.checked) r.click();`);
  const step = async (ms) => { shift += ms; await P.js(`window.__shift(${ms}); await Promise.all(["rtsw", "kp", "kpEst"].map(k => window.HSO_NOW.refresh(k))); window.__tick();`); };
  const says = () => P.js(`const q = (s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\\u00a0/g, " ").replace(/\\s+/g, " ").trim() : ""; }, c = window.__scene, S = window.HSO_STAGE.S, o = c.ovalAt(c.time);
    return { drawn: c.kp, oval: o.kp, held: S.kp, src: S.kpSrc, words: c.kpWords, cap: q(".hv-model-cap"), feet: (c.auroraInfo() || {}).feet || "", card: (c.auroraInfo() || {}).oval || "", key: q(".ng-key"), say: q(".ng-say"), day: q('[data-row="day"]'), mp: +c.boundaryAt(c.time).mpR0.toFixed(1), head: q(".np-kph"), panel: q(".now-panel"), task: (window.HSO_SOURCE.tasks().find(t => /^Kp/.test(t[0])) || [])[1], T89: [...new Set(window.__traced.splice(0).map(k => window.FieldLines.kpLevel(k)))] };`);
  return { P, step, says, now, pick, go: (ms) => { shift += ms; return P.js(`window.__shift(${ms})`); } };
}
/** The view's canvas, as a number for each of its pixels. */
const PIXELS = `const c = document.querySelector("#stage canvas"), q = document.createElement("canvas"); q.width = c.width; q.height = c.height; const x = q.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, q.width, q.height); x.drawImage(c, 0, 0); const d = x.getImageData(0, 0, q.width, q.height).data`;

/** No line is dashed: the dashes of an orbit begin at the first position asked for, which two pages opened an hour apart do not share. */
const SOLID = "CanvasRenderingContext2D.prototype.setLineDash = () => {};";

const CHECKS = {};
const RISE = [[0, 1.33], [10, 4], [20, 7], [35, 7], [40, 4.33], [50, 2], [60, 1.33]], rise = (t) => { let k = 1.33; for (const [m, v] of RISE) if (t + MIN >= START + m * MIN) k = v; return k; };
const gust = (t) => (t < START - 25 * MIN ? calm() : t < START - 5 * MIN ? { v: 650, n: 30, bz: -18 } : { v: 450, n: 6, bz: 2 });
CHECKS["an hour of a storm"] = async (open) => {
  const A = await present(open, { est: rise, wind: gust, hook: SOLID }), kps = [], mps = []; await wait(1500);
  for (let m = 0; m <= 70; m += 10) {
    if (m) await A.step(10 * MIN); await wait(900); const s = await A.says(), k = m ? rise(A.now() - MIN) : 1.33, said = k.toFixed(1); kps.push(s.held); mps.push(s.mp);
    eq([s.drawn, s.oval, s.held, s.src, s.words], [k, k, k, "NOAA", `Kp ${said}`], `${m} minutes on: the lines, the oval and what is held`); ok(s.cap.includes(`at Kp ${said}. That is NOAA's `), `${m}: the View panel says it: ${s.cap}`);
    eq(s.T89, [Math.min(5, Math.floor(k + 0.5))], `${m}: every line asked for is of that T89 interval`); ok(k < 5 ? !/storm \(G/.test(s.say) : new RegExp(`storm \\(G${Math.floor(k) - 4}`).test(s.say), `${m}: the sentence: ${s.say}`);
  }
  eq(kps, [1.33, 4, 7, 7, 4.33, 2, 1.33, 1.33], "up and down again"); ok(mps[0] > 9.5 && Math.min(...mps) < 6 && mps[7] > 9.5, `the magnetopause goes in and comes back: ${mps.join(" ")}`);
  const px = (Q) => Q.P.js(`${PIXELS}; let s = ""; for (let i = 0; i < d.length; i += 4) s += String.fromCharCode(33 + ((d[i] + d[i + 1] + d[i + 2]) >> 4)); return s;`), apart = (a, b) => { let n = a.length === b.length ? 0 : 1e9; for (let i = 0; i < a.length; i++) if (Math.abs(a.charCodeAt(i) - b.charCodeAt(i)) > 6) n++; return n; };
  const B = await present(open, { est: rise, wind: gust, start: START + 70 * MIN, hook: SOLID }), C = await present(open, { est: () => 7, wind: gust, start: START + 70 * MIN, hook: SOLID }); await wait(4000); await A.P.js("window.__scene.redraw()"); await wait(1500);
  const [a, b, c] = [await px(A), await px(B), await px(C)], same = apart(a, b), other = apart(c, b);
  ok(same < 300 && other > 10 * same + 1000, `the picture after the storm is that of a page opened then: ${same} pixels differ; with Kp 7 kept ${other} would`); eq([A, B, C].flatMap(Q => Q.P.errors), [], "no error"); for (const Q of [A, B, C]) await Q.P.close();
};
CHECKS["Kp late, lost and found"] = async (open) => {
  { // both files after 12 s: the page opens at 10 s with an assumed 2, and takes Kp up when it comes, where it stands
    const late = (rows) => new Promise(r => setTimeout(() => r(rows()), 12e3)), A = await present(open, { est: () => 6, own: { [EST]: late, [LIST]: late }});
    const s = await A.says(); eq([s.drawn, s.oval, s.src, s.words, s.task], [2, 2, "assumed", "assumed Kp 2.0", "loading"], "nothing of Kp has come"); eq(s.cap, "IGRF-14 with T89 (Tsyganenko 1989) at an assumed Kp 2.0. NOAA's Kp has not come yet.", "the View panel says so");
    await A.P.js("window.__same = window.__scene;"); await A.P.until("return window.HSO_STAGE.S.kpSrc === 'NOAA'", 15e3); await wait(500); const t = await A.says();
    eq([t.drawn, t.oval, t.src, t.words, t.task], [6, 6, "NOAA", "Kp 6.0", "ok"], "it has come"); ok(/^Moderate geomagnetic storm \(G2\)/.test(t.say), `the sentence: ${t.say}`); ok(await A.P.js("return window.__same === window.__scene"), "the page was not opened again"); await A.P.close();
  }
  { // refused, and NOAA's own 2 at the next try; then no answer any more, until it has grown too old; NOAA's aurora forecast is refused throughout
    const A = await present(open, { own: { [EST]: (rows, n) => (n === 1 ? rows() : null), [LIST]: () => null }, est: (t) => (t < NINE + 3 * H ? null : 2) }); await A.P.js(`document.querySelector('#stage [data-rung="leo"]').click(); document.querySelector('.ng-rows [data-row="day"]').click();`); await wait(1500);
    const none = await A.says(); eq([none.drawn, none.oval, none.held, none.src, none.words, none.task], [2, 2, 2, "assumed", "assumed Kp 2.0", "error"], "no Kp"); eq(none.say, "NOAA's Kp does not answer.", "the sentence");
    ok(/typical oval for an assumed Kp 2/.test(none.key), `the key of the oval: ${none.key}`); ok(/^Starkov 1994 · assumed Kp 2\.0/.test(none.card), `the Aurora card: ${none.card}`); ok(/T89, assumed Kp 2\.0\./.test(none.feet), `and the feet: ${none.feet}`); ok(/^— Kp/.test(none.head) && /drawn for an assumed Kp 2\./.test(none.panel), `the panel: ${none.head}`);
    await A.step(5 * MIN); await wait(900); const own = await A.says(); eq([own.drawn, own.oval, own.held, own.src, own.words, own.task], [2, 2, 2, "NOAA", "Kp 2.0", "ok"], "NOAA's own 2"); ok(/^Quiet\./.test(own.say), `the sentence: ${own.say}`);
    ok(/typical oval for Kp 2/.test(own.key) && !/assumed/.test(own.key + own.feet + own.card + own.panel), `nothing is called assumed: ${own.key} / ${own.feet} / ${own.card}`); ok(/NOAA's estimated Kp since 12:00 UTC/.test(own.card) && /^2 Kp/.test(own.head), `its source on the card, its value on the panel: ${own.card} / ${own.head}`);
    await A.step(14 * MIN); await wait(600); eq((await A.says()).src, "NOAA", "13:34's Kp at 13:49"); await A.step(MIN); await A.step(MIN); await wait(900); const old = await A.says(); eq([old.drawn, old.src, old.words], [2, "assumed", "assumed Kp 2.0"], "too old at 13:51"); eq(old.say, "NOAA's newest Kp is from 13:34 UTC.", "the sentence says from when the last one is");
    ok(/^— Kp/.test(old.head) && old.panel.includes("NOAA's newest Kp is from 13:34 UTC.") && /assumed Kp 2/.test(old.key), `and so does the panel: ${old.head} ${old.key}`); eq(A.P.errors, [], "no error"); await A.P.close();
  }
};
CHECKS["away, elsewhere and back"] = async (open) => {
  const A = await present(open, { est: (t) => (t < START + 20 * MIN ? 7 : 3), list: (t) => [[NINE - 3 * H, 4], [NINE, 1.33]] }), time = "return [Math.round(window.__scene.time), window.HSO_STAGE.scrubbed, window.__scene.rung, window.__scene.fieldModel]"; await wait(1200);
  { const n = await A.P.js("window.__vis('hidden'); return window.HSO_NOW.kpNow().kp"); eq(n, 7, "Kp 7, and the page is hidden"); await A.go(H); await A.P.js("window.__vis('visible'); window.__tick();"); await A.P.until("return window.HSO_STAGE.S.kp === 3", 8e3); const s = await A.says(); eq([s.drawn, s.oval, s.src], [3, 3, "NOAA"], "an hour later, looked at again"); }
  { const go = (m) => A.P.js(`const s = document.querySelector(".ht-slider"); s.value = ${m} * 60 + window.HSO_STAGE.S.nowAt; s.dispatchEvent(new Event("input")); await new Promise(r => setTimeout(r, 400));`);
    await A.P.js("window.HSO_STAGE.S.nowAt = window.__scene.time;"); await go(-165); const past = await A.says(), held = await A.P.js(time); eq([past.drawn, past.oval, past.words, past.held], [1.33, 1.33, "Kp 1.3", 3], "a time the reader went to has its own Kp: 11:45"); ok(/That is NOAA's Kp for 09:00–12:00 UTC\.$/.test(past.cap), `and says whose: ${past.cap}`);
    await A.step(5 * MIN); eq(await A.P.js(time), held, "an answer of NOAA's moves neither the time, nor the view, nor the choice of a model"); await go(55); const next = await A.says(); eq([next.drawn, next.oval, next.words], [3.67, 3.67, "forecast Kp 3.7"], "15:25 has NOAA's forecast, and is called one");
    await A.P.js(`document.querySelector(".ht-event").click(); await new Promise(r => setTimeout(r, 400));`); const s = await A.says(); eq([s.drawn, s.oval, s.words], [3, 3, "Kp 3.0"], "back to now"); eq((await A.P.js(time)).slice(1), [false, "mag", "t89"], "which follows the clock again"); }
  { await A.pick("igrf"); await wait(400); await A.says(); eq((await A.says()).cap, "IGRF-14 alone: the internal field, with no open flux. The trace stops at 60 Rₑ. A line that goes past it is dashed.", "IGRF alone names no Kp"); await A.step(5 * MIN); await wait(600); eq((await A.says()).T89.filter(k => k >= 0), [], "and is traced without one");
    await A.pick("off"); await wait(300); eq((await A.says()).cap, "Nothing is traced.", "off"); await A.pick("t89"); await wait(600); const s = await A.says(); ok(/at Kp 3\.0\. That is NOAA's estimated Kp since 12:00 UTC\.$/.test(s.cap), `T89 again: ${s.cap}`); }
  eq(A.P.errors, [], "no error"); await A.P.close();
};
CHECKS["a line that comes late"] = async (open) => {
  // the worker's answer for Kp 7 is held back until the page has long been at Kp 1
  const HOLD = `const W = Worker; window.Worker = class extends W { set onmessage(f) { super.onmessage = (e) => { if (window.__hold && window.__hold(e.data.id)) { (window.__held = window.__held || []).push(() => f(e)); return; } f(e); }; } postMessage(d, ...r) { if (d && d.jobs && d.jobs.some(j => j.kp > 6)) (window.__storm = window.__storm || new Set()).add(d.id); return super.postMessage(d, ...r); } }; window.__hold = (id) => window.__storm && window.__storm.has(id);`;
  const A = await present(open, { est: (t) => (t < START + 4 * MIN ? 7 : 1.33), hook: SOLID + HOLD }); await wait(1500); eq((await A.says()).drawn, 7, "Kp 7");
  await A.step(5 * MIN); await wait(2000); eq((await A.says()).drawn, 1.33, "then 1"); const px = async () => { await A.P.js("window.__scene.redraw(); await new Promise(r => setTimeout(r, 700));"); return A.P.js(`${PIXELS}; let s = ""; for (let i = 0; i < d.length; i += 4) s += String.fromCharCode(33 + ((d[i] + d[i + 1] + d[i + 2]) >> 4)); return s;`); };
  const a = await px(), held = await A.P.js("const h = (window.__held || []).splice(0); window.__hold = null; h.forEach(f => f()); return h.length;"); ok(held > 0, `${held} answers for Kp 7 come now`); const b = await px(); let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a.charCodeAt(i) - b.charCodeAt(i)) > 2) n++;
  ok(n < 200, `they are not drawn: ${n} pixels changed`); eq(A.P.errors, [], "no error"); await A.P.close();
};
CHECKS["what the wind lacks"] = async (open) => {
  const TEXT = "window.__drawn = []; window.__strip = new Set(); const G = CanvasRenderingContext2D.prototype, draw = G.fillText; G.fillText = function (t, ...r) { if (this.canvas.parentNode && this.canvas.parentNode.className === 'ng-track' && /wind|L1|hour/.test(t)) window.__strip.add(String(t)); if (/(^|\\W)Bz 0| 2\\snPa/.test(t)) window.__drawn.push(String(t).replace(/\\s/g, ' ')); return draw.call(this, t, ...r); };", rows = (n) => (all) => all().slice(-n);
  const look = async (o, then) => { const A = await present(open, { ...o, hook: TEXT }); await wait(1200); const v = await A.P.js(`const q = (s) => { const e = document.querySelector(s); return e ? e.innerText.replace(/\\s+/g, " ").trim() : ""; }; window.__drawn.length = 0; window.__scene.redraw(); await new Promise(r => setTimeout(r, 300)); const said = [...new Set(window.__drawn)].join(" "); document.querySelector('.ng-rows [data-row="wind"]').click(); await new Promise(r => setTimeout(r, 700)); window.__drawn.length = 0; window.__scene.redraw(); await new Promise(r => setTimeout(r, 300));
    const c = document.querySelector(".np-fig-wind canvas"), d = c && c.width ? c.getContext("2d").getImageData(0, 0, c.width, c.height).data : []; let ink = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 200 && d[i + 3]) ink++; return { said, open: [...new Set(window.__drawn)].join(" "), panel: q(".np-nowind"), as: q(".np-for"), craft: q('[data-row="craft"]'), edge: q('[data-row="mp"]'), wind: q('[data-row="wind"]'), hour: document.querySelector('[data-row="wind"]').title, task: window.HSO_SOURCE.tasks().find(t => /RTSW/.test(t[0]))[1], ink, mp: +window.__scene.boundaryAt(window.__scene.time).mpR0.toFixed(1), bz: window.__scene.boundaryAt(window.__scene.time).bz };`); if (then) v.then = await then(A); v.strip = await A.P.js(`document.querySelector('#stage [data-rung="leo"]').click(); await new Promise(r => setTimeout(r, 1200)); return [...window.__strip].filter(s => !/^Measured, the|hours$/.test(s));`); eq(A.P.errors, [], "no error"); await A.P.close(); return v; };
  { const v = await look({ own: { [WIND]: rows(12), [MAG]: rows(12) } }), line = "The first wind measured reaches Earth at 5:09 AM AKST (14:09 UTC). The boundaries are drawn for 2 nPa and Bz 0."; eq([v.said, v.panel, v.open, v.as, v.task, v.mp], [line, line, "", "for an assumed 2 nPa and Bz 0", "none", 10.3], "all of it still on its way: the view says so, or the panel where that is open"); eq(v.strip, ["Measured at L1, at Earth within 50 min"], "and the strip of time"); ok(/not known until the wind arrives/.test(v.craft) && /reaches Earth about \S/.test(v.wind) && /^About 14:09\sUTC$/.test(v.hour) && v.ink > 500, `the rows, and the figure of what comes: ${v.craft} / ${v.wind} (${v.hour}) / ${v.ink}`); }
  { const v = await look({ own: { [MAG]: (all) => all().map(r => ({ ...r, bz_gsm: null })) } }), line = "Bz is missing: the boundaries are drawn for Bz 0."; eq([v.said, v.panel, v.open, v.as, v.task], [line, line, "", "for an assumed Bz 0", "ok"], "no Bz"); ok(/Bz is missing: 0 is used/.test(v.edge), `the row: ${v.edge}`); }
  { // no density: the wind is at Earth all the same. And the reader at another time: the panel speaks of the present, and says so
    const dry = (all) => all().map(r => ({ ...r, proton_density: null })), line = "The solar wind's density is missing: the boundaries are drawn for 2 nPa.";
    const v = await look({ wind: () => ({ v: 450, n: 6, bz: -9 }), own: { [WIND]: dry } }, (A) => A.P.js(`window.HSO_NOW.show("all", "All readings"); const s = document.querySelector(".ht-slider"); s.value = +s.value - 5400; s.dispatchEvent(new Event("input")); await new Promise(r => setTimeout(r, 300)); const q = (e) => (e ? e.textContent.replace(/\\s+/g, " ").trim() : "");
      const at = [q(document.querySelector(".np-nowind")), /The( present's)? field lines and the oval use Kp [\\d.]+/i.exec(q(document.querySelector(".now-panel")) || "")?.[0] ?? null]; document.querySelector(".ht-event").click(); await new Promise(r => setTimeout(r, 400)); return [...at, q(document.querySelector(".np-nowind"))];`));
    eq([v.said, v.panel, v.open, v.as, v.task, v.bz, v.strip], [line, line, "", "for an assumed 2 nPa", "short", -9, ["Measured at L1, at Earth within 50 min"]], "no density: named, and B_z counts"); ok(/at Earth now, measured at L1/i.test(v.wind) && /not known without the wind's density/.test(v.craft), `the rows: ${v.wind} / ${v.craft}`);
    eq(v.then, ["The solar wind's density is missing: the present's boundaries are drawn for 2 nPa.", "The present's field lines and the oval use Kp 1.33", line], "the reader an hour and a half back: the panel says at once that it speaks of the present; and back to now"); }
  { const v = await look({ own: { [WIND]: () => [] } }), line = "The solar wind's speed is missing. Without it the wind cannot be timed to Earth. The boundaries are drawn for 2 nPa and Bz 0."; eq([v.said, v.panel, v.as, v.task, v.strip], [line, line, "for an assumed 2 nPa and Bz 0", "none", ["Next hour", "no wind speed from L1"]], "an empty file of the wind: the monitor's position is not blamed"); ok(/— km\/s/.test(v.wind) && /without the wind's speed/.test(v.craft), `the rows: ${v.wind} / ${v.craft}`); }
  { const v = await look({ own: { [MAG]: () => null } }), line = "Bz and the field strength are missing: the boundaries are drawn for Bz 0 and 5 nT."; eq([v.said, v.panel, v.open, v.as, v.task, v.mp], [line, line, "", "for an assumed Bz 0 and 5 nT", "ok", 10], "the day's field file refused: the measured speed and density are drawn"); ok(/450 km\/s, Bz — nT/.test(v.wind), `the row: ${v.wind}`); }
  { const v = await look({ own: { "rtsw_ephemerides_1h.json": () => null } }); eq([v.task, v.panel, v.as], ["none", "NOAA's position of the L1 monitor is missing. Without it the wind cannot be timed to Earth. The boundaries are drawn for 2 nPa and Bz 0.", "for an assumed 2 nPa and Bz 0"], "no position"); ok(/without the wind/.test(v.craft), `the row: ${v.craft}`); }
  { const v = await look({}); eq([v.said, v.panel, v.as, v.task], ["", "", "", "ok"], "nothing is missing"); }
};
CHECKS["the view in a tab of its own"] = async (open) => {
  const TEXT = "window.__drawn = []; const G = CanvasRenderingContext2D.prototype, draw = G.fillText; G.fillText = function (t, ...r) { if (/Kp/.test(t)) window.__drawn.push(String(t)); return draw.call(this, t, ...r); };";
  const A = await present(open, { ask: "&solo=hso", own: { [LIST]: () => null }, est: (t) => (t < START + 3 * MIN ? null : 5), hook: TEXT }); await A.P.js(`document.querySelector('#stage [data-rung="leo"]').click();`); await wait(1500); await A.P.js("window.__drawn.length = 0; window.__scene.redraw(); await new Promise(r => setTimeout(r, 400));");
  const s = await A.says(); eq([s.drawn, s.src, s.card, await A.P.js("return [...new Set(window.__drawn)]")], [2, "assumed", "Starkov 1994 · assumed Kp 2.0", ["NOAA's Kp did not load. The oval is drawn for an assumed Kp of 2."]], "no Kp: the oval's card and the view say so");
  await A.step(5 * MIN); await wait(700); const t = await A.says(); eq([t.drawn, t.src, t.card], [5, "NOAA", "Starkov 1994 · Kp 5.0 (NOAA's estimated Kp since 12:00 UTC)"], "it has come: this view follows, without a panel"); eq(A.P.errors, [], "no error"); await A.P.close();
};
module.exports = { present, CHECKS };
if (require.main === module) run(process.argv[2] ? { [process.argv[2]]: CHECKS[process.argv[2]] } : CHECKS, (name, e) => ok(false, `${name}: ${e.message}`)).then(() => { console.log(`${passes} checks passed, ${fails} failed`); process.exitCode = fails ? 1 : 0; });

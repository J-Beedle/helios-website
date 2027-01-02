#!/usr/bin/env node
/* The present (app.html?t=now) in a real browser, with NOAA's files made up here and on a clock of its own: one Kp for the headline, the oval, the
 * field lines, their legends and the lists; what counts and for how long; files that come late, are refused, or go back in time; wind that is still
 * on its way, without Bz, or without the monitor's position; the tab put away and looked at again; the time moved by the reader.
 * (tools/now_kp_page_check.js looks at the strip, the sentence and the picture.)
 *
 *   node tools/now_page_check.js [a part's name]          about a minute and a half; needs Chrome (else it says so and passes). No request leaves this
 *                                                         computer. SHOTS=<folder> also writes pictures.
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait } = require("./page.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const has = (s, re, what) => ok(re.test(s || ""), `${what}: ${JSON.stringify(s)} lacks ${re}`);

/** Runs in the page before its own scripts: the clock, and the answers of NOAA and of SSCWeb.
 *  The clock starts at START and runs RATE times as fast as this Mac's. It is stopped here and not by the check, which can hear of a thing seconds late when
 *  the Mac is busy: by then it would have run on for minutes (and at 16:15 a page opened at 14:30 opens afresh). HOLD: it stops once the view is open.
 *  `plan`: { wind, mag, eph, hour, est, block: (now, n) → what the file holds at that moment for its n-th asking, or { fail }, { after: ms, of } }. */
function stage(START, RATE, PLAN, HOLD) {
  const Real = Date, set = window.setTimeout.bind(window), every = window.setInterval.bind(window), stop = window.clearInterval.bind(window), C = { base: START, at: Real.now(), rate: RATE, most: Infinity };
  const now = () => Math.min(C.base + (Real.now() - C.at) * C.rate, C.most), due = new Map(); let id = 1e6;
  window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return Math.floor(now()); } };
  window.setTimeout = (f, d = 0, ...a) => { due.set(++id, { at: now() + (+d || 0), f: () => f(...a) }); return id; };
  window.setInterval = (f, d, ...a) => { due.set(++id, { at: now() + (+d || 0), f: () => f(...a), d: Math.max(+d || 0, 20) }); return id; };
  window.clearTimeout = window.clearInterval = (k) => { due.delete(k); };
  every(() => { for (const [k, x] of [...due].sort((a, b) => a[1].at - b[1].at)) if (x.at <= now() && due.has(k)) { if (x.d) x.at = now() + x.d; else due.delete(k); x.f(); } }, 10);
  window.__clock = { now, rate(r, most = Infinity) { C.base = now(); C.at = Real.now(); C.rate = r; C.most = most; }, on(ms) { C.base += ms; },
    /** `r` times as fast until f() is true, for `ms` of this Mac's time at most and never past `most`; then at the ordinary pace. */
    until(f, r, ms, most) { this.rate(r, most); const end = Real.now() + ms; return new Promise(done => { const k = every(() => { const v = f(); if (!v && Real.now() < end) return; stop(k); this.rate(1); done(!!v); }, 10); }); } };
  if (HOLD) { const k = every(() => { if (window.HSO_STAGE && document.querySelector("[data-model=t89]")) { stop(k); window.__clock.rate(0); } }, 10); }
  const frames = performance.now.bind(performance); let ahead = 0; performance.now = () => frames() + ahead; window.__glide = () => { ahead += 1000; };   // (a change of view ends at once)
  let eye = "visible"; Object.defineProperty(document, "visibilityState", { get: () => eye }); Object.defineProperty(document, "hidden", { get: () => eye !== "visible" });
  window.__look = (v) => { eye = v; document.dispatchEvent(new Event("visibilitychange")); };
  const MIN = 60e3, B = 180 * MIN, plan = window.__plan = (0, eval)(`(${PLAN})`)({ MIN, B }), asked = window.__asked = {}, iso = (t) => new Real(t).toISOString().slice(0, 19), later = (ms) => new Promise(r => window.setTimeout(r, ms));
  const FILES = { "rtsw_wind_1m.json": "wind", "rtsw_mag_1m.json": "mag", "rtsw_ephemerides_1h.json": "eph", "propagated-solar-wind-1-hour.json": "hour", "planetary_k_index_1m.json": "est", "noaa-planetary-k-index.json": "block", "noaa-planetary-k-index-forecast.json": "fc" };
  const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
  const write = {                                            // plain values as NOAA writes them
    wind: (q) => q.map(r => ({ time_tag: iso(r.t), active: true, overall_quality: 0, source: "SOLAR1", proton_speed: r.v ?? 450, proton_vx_gse: -(r.v ?? 450), proton_density: r.n ?? 6, proton_temperature: 9e4 })),
    mag: (q) => q.map(r => ({ time_tag: iso(r.t), active: true, overall_quality: 0, source: "SOLAR1", bx_gsm: 1, by_gsm: 2, bz_gsm: r.bz ?? -4, bt: r.bt ?? 6 })),
    eph: (x) => [{ time_tag: iso(Math.floor(now() / 36e5) * 36e5), active: true, source: "SOLAR1", x_gse: x }], est: (q) => q.map(r => ({ time_tag: iso(r.t), estimated_kp: r.k, kp_index: Math.round(r.k), kp: "" })),
    block: (q) => q.map(r => ({ time_tag: iso(r.t), Kp: r.k, a_running: 10, station_count: 8 })), fc: (q) => q.map(r => ({ time_tag: iso(r.t), kp: r.k, observed: "predicted" })),
    hour: (q) => [["time_tag", "speed", "density", "temperature", "bx", "by", "bz", "bt", "vx", "propagated_time_tag"], ...q.map(r => [iso(r.t), r.v ?? 450, r.n ?? 6, 9e4, 1, 2, r.bz ?? -4, r.bt ?? 6, -(r.v ?? 450), iso(r.t + 48 * MIN)])] };
  const real = window.fetch.bind(window);
  window.fetch = async (url, init) => {
    const u = new URL(String(url), location.href), f = FILES[u.pathname.split("/").pop()];
    if (u.hostname === location.hostname) return real(url, init);
    if (/sscweb/.test(u.hostname)) {                       // each craft on a circle of its own
      const m = /locations\/([^/]+)\/(\d+T\d+)Z?,(\d+T\d+)/.exec(u.pathname); if (!m) return json({}, 404);
      const at = (s) => Real.parse(s.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/, "$1-$2-$3T$4:$5:$6Z")), a = at(m[2]), b = at(m[3]), T = []; for (let t = a; t <= b; t += 240e3) T.push(t);
      const R = { mms: 14, themis: 9, goes: 6.62, cluster: 12, artemis: 60, ace: 230, wind: 210, dscovr: 235, moon: 60 };
      const data = m[1].split(",").map((s) => {
        const k = Object.keys(R).find(k => s.startsWith(k)), r = R[k] || 8, L1 = r > 200, seed = [...s.replace(/pred$/, "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) / 997 * 6.283, w = 6.283 / (r === 60 ? 27.3 * 864e5 : r ** 1.5 * 5070e3), at3 = (t) => { const f = seed + w * (t - START); return L1 ? [r, 20, 5] : [r * Math.cos(f), r * Math.sin(f) * 0.97, r * Math.sin(f) * 0.24]; };
        const P3 = T.map(at3), col = (i) => ["l", P3.map(p => p[i] * 6371.2)]; return ["s", { Id: s, Coordinates: ["l", [["c", { X: col(0), Y: col(1), Z: col(2) }]]], Time: ["l", T.map(t => ["d", new Real(t).toISOString()])] }];
      });
      return json(["r", { Result: ["d", { Data: ["l", data] }] }]);
    }
    if (/cdaweb/.test(u.hostname)) {                       // a past moment's archives: OMNI's minutes, OMNI2's Kp 6−, and no data of anything else
      const q = u.searchParams, id = q.get("id"), hour = id === "OMNI2_H0_MRG1HR", a = Real.parse(q.get("time.min")), b = Real.parse(q.get("time.max")), step = hour ? 60 * MIN : MIN, L = [];
      if (!hour && !/^OMNI_HRO/.test(id)) return json({ status: { code: 1201, message: "OK - no data for time range" } });
      const v = { F: 6, BX_GSE: 1, BY_GSM: 2, BZ_GSM: -3, flow_speed: 500, proton_density: 8, Pressure: 4, KP1800: 57, DST1800: -40, AL_INDEX: 99999 };
      for (let t = Math.ceil(a / step) * step; t <= b; t += step) L.push([new Real(t).toISOString(), ...q.get("parameters").split(",").map(k => v[k] ?? 99999)].join());
      return new Response(`${L.join("\n")}\n`);
    }
    if (f) asked[f] = asked[f] || 0;
    if (!f || !plan[f]) return json({ refused: u.pathname }, 503);
    const n = asked[f] = (asked[f] || 0) + 1; let v = plan[f](now(), n);
    if (v && v.after) { await later(v.after); v = v.of(now()); }
    return !v || v.fail ? json({}, 503) : json(v.empty ? [] : write[f](v));
  };
  window.__see = () => {
    const S = window.HSO_STAGE, sc = S.scene, t = (s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, b = sc.boundaryAt(sc.time), p = document.querySelector(".now-panel");
    const task = (k) => { const r = [...document.querySelectorAll("#la-tasks li")].find(l => l.textContent.startsWith(k)); return r ? `${r.className} ${r.querySelector("b").textContent}` : null; }, a = sc.auroraInfo && sc.auroraInfo();
    return { clock: new Date().toISOString().slice(11, 19), view: new Date(START_OF_VIEW() + sc.time * 1000).toISOString().slice(11, 16), kp: S.S.kp, src: S.S.kpSrc, head: [...document.querySelectorAll(".np-kph p")].map(e => e.textContent.trim()).join(" | "), wind: t('.now-panel [data-k="wind"]'), mp: t('.now-panel [data-k="mp"] .np-r0'), warn: [...p.querySelectorAll(".np-warn")].map(e => e.textContent),
      note: (/Field lines and the oval use [^<]+/.exec(p.innerHTML) || [""])[0], cap: t(".hv-model-cap"), oval: a && a.oval, feet: a && a.feet, from: a && a.ovalFrom.replace(/\s/g, " "), dp: b.dpAssumed ? "assumed" : +b.dp.toFixed(2), bz: +b.bz.toFixed(1),
      nose: +b.mpR0.toFixed(1), windTask: task("Real-time solar wind"), kpTask: task("Kp (NOAA"), model: sc.fieldModel, rung: sc.rung, scrubbed: S.scrubbed, asked: Object.assign({}, asked), feed: t(".np-f li") };
  };
  const START_OF_VIEW = () => window.HSO_NOW.at - 7200e3;
}
/** What NOAA has on an ordinary day: the wind's minutes from three hours back to a minute ago, 1.5 million km ahead of the Earth; Kp 1 for the last block. */
const DAY = `
  wind: (now) => Array.from({ length: 180 }, (_, i) => ({ t: Math.floor(now / MIN) * MIN - (180 - i) * MIN })), mag: (now) => Array.from({ length: 180 }, (_, i) => ({ t: Math.floor(now / MIN) * MIN - (180 - i) * MIN })),
  eph: () => 1.5e6, hour: (now) => Array.from({ length: 60 }, (_, i) => ({ t: Math.floor(now / MIN) * MIN - (60 - i) * MIN })),
  block: (now) => { const run = Math.floor(now / B) * B; return [3, 2, 1].map(k => ({ t: run - k * B, k: 1 })); },
  est: (now) => minutes(now, () => 1), fc: (now) => [{ t: Math.floor(now / B) * B + B, k: 3 }],`;
const HELP = "const minutes = (now, k, last = 1) => Array.from({ length: 200 }, (_, i) => Math.floor(now / MIN) * MIN - (200 - i - 1 + last) * MIN).map(t => ({ t, k: k(t) }));";
const plan = (more = "") => `({ MIN, B }) => { ${HELP} return { ${DAY} ${more} }; }`;
const at = (hm) => Date.parse(`2026-12-25T${hm}:00Z`), hook = (start, rate, more, hold = false) => `(${stage})(${at(start)}, ${rate}, ${JSON.stringify(plan(more))}, ${hold});`;
const see = (T) => T.js("return window.__see();"), shot = async (T, name) => { if (!process.env.SHOTS) return; const r = await T.send("Page.captureScreenshot", { format: "png" }); fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(r.data, "base64")); };
/** The present, opened at `start` UTC with this plan, its field lines on (T89, as the View panel sets it). hold: the clock stops once it is open. */
async function now(open, start, more, { rate = 1, hold, w = 1440, h = 900, model = "t89", view = "" } = {}) {
  const T = await open(`app.html?t=now${view || "#rung=mag"}`, { hook: hook(start, rate, more, hold), answer: () => null, w, h, zone: "America/Anchorage" });
  T.ready = async () => { ok(await T.until("return !!(window.HSO_STAGE && window.HSO_STAGE.scene && document.querySelector('[data-model=t89]'));"), "the view opens"); await T.js("window.HSO_NOW.show('all', 'All readings');"); if (model) await T.js(`document.querySelector('[data-model=${model}]').click();`); await T.js("return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));"); };
  /** Lets the page's clock run on at `r` times until this is true. */
  T.run = async (code, r = 60, ms = 30e3, most = Infinity) => { const v = await T.js(`return window.__clock.until(() => { ${code} }, ${r}, ${ms}, ${most});`); await wait(250); await T.js("window.__clock.rate(0);"); return v; };   // (the data list follows within 60 ms)
  /** Lets it run on to `hm` UTC. */
  T.to = (hm, r, ms) => T.run(`return Date.now() >= ${at(hm)};`, r, ms, at(hm));
  return T;
}
/** The picture on the canvas in a view at a time of its own (s on the view's axis), as a number, once it stands still. The change of view is not
 *  played: the star layer is kept for a place rounded to 0.1 px, and would stay where the last step of the change had it. */
async function pic(T, rung, t) {
  await T.js(`const s = window.HSO_STAGE.scene; s.setRung(${JSON.stringify(rung)}); window.__glide(); s.setTime(${t}); window.__clock.rate(1);`); await wait(rung === "leo" ? 3000 : 1200);
  await T.js(`window.__clock.rate(0); window.HSO_STAGE.scene.setTime(${t}); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));`);
  return T.js("const c = document.querySelector('#stage-body canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] * 65536 + d[i + 1] * 256 + d[i + 2]) % 4294967291; return `${c.width}x${c.height} ${h}`;");
}
module.exports = { now, see, shot, pic, hook, plan, stage };
if (require.main !== module) return;

const CAP = (k, said = "NOAA's estimated Kp since 12:00 UTC") => `IGRF-14 with T89 (Tsyganenko 1989) at Kp ${k}. That is ${said}.`, ASSUMED = (why) => `IGRF-14 with T89 (Tsyganenko 1989) at an assumed Kp 2.0. ${why}`, NINE = "NOAA's Kp for 09:00–12:00 UTC", LATE = "NOAA's Kp has not come yet.", GONE = "NOAA's newest Kp is from 14:29 UTC.",
  FEET = (k) => `Spacecraft feet: IGRF-14 + T89, ${k}.`, D = (hm) => `Date.parse('2026-12-25T${hm}:00Z')`;
const PARTS = {
  async late(open) {
    const T = await now(open, "13:30", "est: (now, n) => (n === 1 ? { after: 14e3, of: (t) => minutes(t, () => 7) } : minutes(now, () => 7)), block: () => ({ fail: true }),", { rate: 3, hold: true });
    await T.ready(); await wait(200); let s = await see(T);
    eq([s.kp, s.src, s.cap], [2, "assumed", ASSUMED(LATE)], "at ten seconds, neither Kp file in"); has(s.head, /^— Kp \| NOAA's Kp has not come yet/, "the headline waits"); has(s.note, /use Kp 2\.0, Helios's assumed value\. NOAA's Kp has not come yet\./, "the note"); ok(s.dp !== "assumed", "the wind is there"); await shot(T, "late-1-assumed");
    await T.run("return window.HSO_STAGE.S.kp === 7;", 3); s = await see(T);
    eq([s.kp, s.src, s.cap, s.kpTask], [7, "NOAA", CAP("7.0"), "ok ✓"], "the estimate comes at 14 s: taken up by itself"); has(s.head, /^7 Kp \| G3 geomagnetic storm · estimated, since 12:00 UTC/, "the headline"); await shot(T, "late-2-kp7");
  },
  async one(open) {                                          // one of the two files at ten seconds is enough
    const T = await now(open, "13:30", `est: () => ({ after: 600e3, of: (t) => minutes(t, () => 7) }), block: () => [{ t: ${D("09:00")}, k: 4 }],`, { rate: 3 });
    await T.ready(); const s = await see(T); eq([s.kp, s.src, s.cap, s.kpTask], [4, "NOAA", CAP("4.0", NINE), "ok ✓"], "the list alone, the estimate still to come"); has(s.head, /^4 Kp \| active · 09:00–12:00 UTC/, "its headline");
  },
  async refused(open) {
    const once = (f, good) => `${f}: (now, n) => (n < 2 ? { fail: true } : ${good}),`;
    const day = "Array.from({ length: 180 }, (_, i) => ({ t: Math.floor(now / MIN) * MIN - (180 - i) * MIN }))";
    const T = await now(open, "13:30", once("est", "minutes(now, () => 5.33)") + once("block", `[{ t: ${D("09:00")}, k: 2 }]`) + once("wind", day) + once("mag", day) + once("hour", day));
    await T.ready(); let s = await see(T);
    eq([s.kp, s.src, s.dp, s.windTask, s.kpTask], [2, "assumed", "assumed", "error failed", "error failed"], "NOAA refuses at the start"); has(s.head, /^— Kp \| NOAA's Kp did not load/, "the headline"); has(s.wind, /No real-time solar wind: the boundaries are drawn for Helios's default/, "the wind"); await shot(T, "refused-1");
    // the view's own line stands in for the panel while that is folded, and not beside it
    await T.js("const P = CanvasRenderingContext2D.prototype, f = P.fillText; window.__words = []; P.fillText = function (s) { window.__words.push(String(s)); return f.apply(this, arguments); };");
    const folded = async (keys) => { await T.js(`window.HSO_NOW.show(${keys}, 'All readings'); window.__clock.rate(1);`); await wait(700); await T.js("window.__words = []; window.HSO_STAGE.scene.redraw();"); await wait(300); await T.js("window.__clock.rate(0);"); return T.js("return [window.__words.includes('MMS'), window.__words.filter(x => /drawn for/.test(x)).pop() || ''];"); };
    const fold = async (keys, line) => { let was; for (let i = 0; i < 6; i++) { was = await folded(keys); if (was[0] && !!was[1] === line) break; } return was; };   // (on a busy computer the line comes later)
    eq([await fold("null", true), await fold("'all'", false)], [[true, "No solar wind at Earth for this minute. The boundaries are drawn for an assumed 2 nPa and Bz 0."], [true, ""]], "the readings closed, and opened again");
    await T.run("return window.HSO_STAGE.S.kp === 5.33 && !window.HSO_STAGE.scene.boundaryAt(window.HSO_STAGE.scene.time).dpAssumed;", 120); s = await see(T);
    eq([s.src, s.windTask, s.kpTask, s.cap], ["NOAA", "ok ✓", "ok ✓", CAP("5.3")], "and answers later"); ok(s.clock < "13:30:45", `each file is asked for again after 5 s: in at ${s.clock}`); await shot(T, "refused-2-good");
  },
  async onceMore(open) {                                     // one refused request in a storm: the estimate is asked for again before it has grown old
    const T = await now(open, "14:30", "est: (now, n) => (n === 3 ? { fail: true } : minutes(now, () => 6)),"); await T.ready(); await T.js("window.__kps = [window.HSO_STAGE.S.kp]; window.addEventListener('hso-kp', () => window.__kps.push(window.HSO_STAGE.S.kp));");
    await T.to("14:55", 90); eq([await T.js("return window.__kps;"), (await see(T)).asked.est >= 6], [[6], true], "Kp 6 stands all the time");
  },
  // ── one of the wind's files alone does not come: what the others have is used ──
  async noField(open) {                                      // the field's is refused, the last hour's answers with Bz −7
    const T = await now(open, "13:30", "mag: () => ({ fail: true }), hour: (now) => Array.from({ length: 60 }, (_, i) => ({ t: Math.floor(now / MIN) * MIN - (60 - i) * MIN, bz: -7 })),"); await T.ready(); const s = await see(T);
    eq([s.dp, s.bz, s.windTask], [2.43, -7, "ok ✓"], "the day's plasma, and the field of the last hour's file"); has(s.wind, /^((?!missing|No real-time|The boundaries are drawn for).)*$/, "nothing is missing"); has(s.feed, /newest sample 13:29 \(.*\) · the day's field file failed \(HTTP 503\), retry in \d+ (s|min)$/, "the feed's line says which file failed"); await shot(T, "noField");
  },
  async plasmaOnly(open) {                                   // neither of the two that have the field answers
    const T = await now(open, "13:30", "mag: () => ({ fail: true }), hour: () => ({ fail: true }),"); await T.ready(); const s = await see(T);
    eq([s.dp, s.bz, s.windTask], [2.43, 0, "ok ✓"], "the measured speed and density, and Bz 0"); has(s.wind, /Bz and the field strength are missing: the boundaries are drawn for Bz 0 and 5 nT\./, "and it says so"); eq(s.mp, `${s.nose.toFixed(1)} RE`, "the panel's standoff is the drawn one");
  },
  async fieldOnly(open) {                                    // the day's plasma is refused: the last hour's file has it
    const T = await now(open, "13:30", "wind: () => ({ fail: true }),"); await T.ready(); const s = await see(T); eq([s.dp, s.bz, s.windTask], [2.43, -4, "ok ✓"], "the last hour's plasma, and the day's field"); has(s.feed, /the day's plasma file failed \(HTTP 503\)/, "and which file failed");
  },
  async slowField(open) {                                    // the field's file does not answer at all
    const T = await now(open, "13:30", "mag: () => ({ after: 1e9, of: () => [] }), hour: () => ({ fail: true }),", { rate: 4, hold: true }); await T.ready(); await wait(300); const s = await see(T);
    eq([s.dp, s.bz, s.windTask], [2.43, 0, "ok ✓"], "at ten seconds the plasma that has come is used"); has(s.wind, /Bz and the field strength are missing/, "and the panel says what is missing");
  },
  async fieldStops(open) {                                   // the field's file came at the opening, and is refused from the next refresh on, until 14:00
    const T = await now(open, "13:30", `mag: (now, n) => (n > 1 && now < ${D("14:00")} ? { fail: true } : Array.from({ length: 180 }, (_, i) => ({ t: Math.floor(now / MIN) * MIN - (180 - i) * MIN }))),`); await T.ready();
    await T.to("13:58", 60, 60e3); let s = await see(T); eq([s.warn, s.dp, s.bz], [[], 2.43, -4], "the last hour's file goes on: no wind grows stale"); has(s.feed, /newest sample 13:5[3-7] .* · the day's field file failed/, "its line"); const n = s.asked.mag; ok(n >= 8 && n <= 10, `the refused file is asked for again after 5, 10, 20 s and so on, to 5 minutes: ${n - 2} times by 13:58`);
    await T.to("14:20", 60, 60e3); s = await see(T); eq(s.warn, [], "nor later"); has(s.feed, /newest sample 14:1[5-9] \([^·]*$/, "and the line is clean once it has come");
  },
  async rises(open) {
    // Kp 1 for the block before; the estimate goes from 0.67 to 7 at 13:40; the page has been open since 13:31.
    const T = await now(open, "13:31", `est: (now) => minutes(now, (t) => (t < ${D("13:40")} ? 0.67 : 7)),`); await T.ready(); let s = await see(T);
    eq([s.kp, s.cap], [1, CAP("1.0", NINE)], "0.67 so far, 1 for the last full three hours: 1"); has(s.head, /^1 Kp \| quiet · 09:00–12:00 UTC \| 1− so far since 12:00 UTC/, "both are said"); has(s.note, /Kp 1\.00 \(NOAA's Kp for 09:00–12:00 UTC\)\. Its newest value is of 12:00 UTC, 1 h 3\d min ago\./, "its hours and its age"); await shot(T, "rises-1");
    const before = { mag: await pic(T, "mag", 7100), leo: await pic(T, "leo", 7100) }; s = await see(T); eq([s.oval, s.feet], ["Starkov 1994 · Kp 1.0 (NOAA's Kp for 09:00–12:00 UTC)", FEET("Kp 1.0")], "the oval's card"); await shot(T, "rises-2-leo-kp1");
    await T.run("return window.HSO_STAGE.S.kp === 7;", 120); s = await see(T); eq(s.cap, CAP("7.0"), "the View panel's words"); has(s.note, /Kp 7\.00 \(NOAA's estimated Kp since 12:00 UTC\)\. Its newest value is of 13:4\d UTC, /, "its source"); has(s.head, /^7 Kp \| G3 geomagnetic storm · estimated, since 12:00 UTC/, "the headline");
    for (const rung of ["mag", "leo"]) { ok(await pic(T, rung, 7100) !== before[rung], `Kp 7 draws another picture than Kp 1 (${rung})`); if (rung === "leo") await shot(T, "rises-3-leo-kp7"); }
    s = await see(T); eq([s.oval, s.feet], ["Starkov 1994 · Kp 7.0 (NOAA's estimated Kp since 12:00 UTC)", FEET("Kp 7.0")], "the oval's card");
  },
  async sky(open) {                                          // the view from low orbit, open all the time: the oval of the minute on show, its card and the feet go by the one Kp too
    // neither file at ten seconds (the estimate's second request goes out then); after it the estimate, 7; its last minute is 14:34, so that the block (3) stands from 14:50 on, and nothing from 16:00
    const T = await now(open, "14:30", `est: (now, n) => (n === 1 ? { after: 14e3, of: (t) => minutes(t, () => 7) } : n < 4 ? minutes(now, () => 7) : { fail: true }), block: (now, n) => (n === 2 ? [{ t: ${D("09:00")}, k: 3 }] : { fail: true }),`, { rate: 3, hold: true, view: "#rung=leo" });
    const card = (s) => [s.kp, s.oval, s.feet, s.from], oval = () => T.js("const c = document.querySelector('#stage-body canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] * 65536 + d[i + 1] * 256 + d[i + 2]) % 4294967291; return h;");
    await T.ready(); await T.until("const a = window.HSO_STAGE.scene.auroraInfo(); return !!a;"); await wait(300); let s = await see(T);
    eq([s.rung, ...card(s)], ["leo", 2, "Starkov 1994 · assumed Kp 2.0", FEET("assumed Kp 2.0"), `Kp: assumed. ${LATE}`], "at ten seconds, neither Kp file in"); await shot(T, "sky-1-assumed"); const two = await oval();
    await T.run("return window.HSO_STAGE.S.kp === 7;", 3); s = await see(T);
    eq(card(s), [7, "Starkov 1994 · Kp 7.0 (NOAA's estimated Kp since 12:00 UTC)", FEET("Kp 7.0"), "Kp: NOAA SWPC."], "Kp 7 comes: the oval and the feet are drawn for it"); await shot(T, "sky-2-kp7"); ok(await oval() !== two, "and the picture is another");
    await T.js("const s = document.querySelector('.ht-slider'); s.value = 3600; s.dispatchEvent(new Event('input'));"); await wait(200); s = await see(T);
    eq([s.view, s.scrubbed, s.oval], ["13:30", true, "Starkov 1994 · Kp 7.0 (NOAA's estimated Kp since 12:00 UTC)"], "an hour back on the time bar: the same Kp, with the hours it stands for");
    await T.to("14:51", 120); s = await see(T); eq([s.view, ...card(s)], ["13:30", 3, "Starkov 1994 · Kp 3.0 (NOAA's Kp for 09:00–12:00 UTC)", FEET("Kp 3.0"), "Kp: NOAA SWPC."], "the estimate grows old while the reader is there: the block stands, the time stays");
    ok(await T.click(".ng-back"), "Back to now is there"); await T.to("16:01", 400); s = await see(T);
    eq([s.scrubbed, ...card(s)], [false, 2, "Starkov 1994 · assumed Kp 2.0", FEET("assumed Kp 2.0"), "Kp: assumed. NOAA's newest Kp is from 14:34 UTC."], "past 16:00 none counts"); await shot(T, "sky-3-old");
  },
  async old(open) {
    // the estimate stops at 14:29 and NOAA's list with the block 09 to 12: 15 minutes later the block stands, and four hours after its end nothing does
    const T = await now(open, "14:30", `est: (now, n) => (n < 2 ? minutes(now, () => 6) : { fail: true }), block: (now, n) => (n < 2 ? [{ t: ${D("09:00")}, k: 3 }] : { fail: true }),`);
    await T.ready(); let s = await see(T); eq([s.kp, s.src], [6, "NOAA"], "a storm by the estimate");
    await T.to("14:42", 120); eq((await see(T)).kp, 6, "13 minutes old: it counts"); await T.to("14:46", 60); s = await see(T); eq([s.kp, s.cap], [3, CAP("3.0", NINE)], "past 15 minutes the last full three hours stand, with no file and no wind coming");
    await T.to("16:01", 400); s = await see(T); eq([s.kp, s.src, s.cap, s.kpTask], [2, "assumed", ASSUMED(GONE), "none too old"], "and past 16:00 none does"); has(s.head, /^—\sKp \| NOAA's newest Kp is from 14:29\sUTC\./, "the last one known"); await shot(T, "old-assumed");
  },
  async back(open) {                                         // an answer older than the one held
    const T = await now(open, "13:30", `est: (now, n) => (n === 2 ? minutes(now, () => 2, 25) : minutes(now, () => 6)), block: (now, n) => (n === 2 ? [{ t: ${D("06:00")}, k: 1 }] : [{ t: ${D("09:00")}, k: 4 }]),`);
    await T.ready(); eq((await see(T)).kp, 6, "Kp 6"); await T.run("return window.__asked.est >= 2;", 60); eq((await see(T)).kp, 6, "an estimate file that ends earlier than the last one does not take its place");
  },
  async ahead(open) {
    const T = await now(open, "13:30", `wind: () => [1, 2, 3, 4].map(i => ({ t: ${D("13:20")} + i * MIN, v: 600, n: 12 })), mag: () => [1, 2, 3, 4].map(i => ({ t: ${D("13:20")} + i * MIN, bz: -9, bt: 11 })), hour: () => ({ fail: true }),`);
    await T.ready(); let s = await see(T);
    eq([s.dp, s.bz, s.windTask, s.mp], ["assumed", 0, "none on its way", "10.3 RE"], "all of the wind is still on its way"); has(s.wind, /The first wind measured reaches Earth at 5:00 AM AKST \(14:00 UTC\)\. The boundaries are drawn for 2 nPa and Bz 0\./, "the panel says when it arrives"); await shot(T, "ahead-1");
    await T.to("14:02", 120); s = await see(T); eq([s.dp, s.bz, s.windTask], [8.64, -9, "ok ✓"], "and then it is drawn"); eq(s.mp, `${s.nose.toFixed(1)} RE`, "the panel's standoff is the drawn one"); await shot(T, "ahead-2");
  },
  async noBz(open) {
    const T = await now(open, "13:30", "mag: () => ({ empty: true }), hour: () => ({ fail: true }),"); await T.ready(); const s = await see(T);
    eq([s.dp === "assumed", s.bz], [false, 0], "no field: Bz 0"); has(s.wind, /Bz and the field strength are missing: the boundaries are drawn for Bz 0 and 5 nT\./, "and it says so"); eq(s.mp, `${s.nose.toFixed(1)} RE`, "the panel's standoff is the drawn one"); await shot(T, "noBz");
  },
  async noDensity(open) {                                    // none for the last two hours
    const T = await now(open, "13:30", "wind: (now) => Array.from({ length: 180 }, (_, i) => ({ t: Math.floor(now / MIN) * MIN - (180 - i) * MIN, n: i < 60 ? 6 : -99999 })), hour: () => ({ fail: true }),"); await T.ready(); const s = await see(T);
    eq([s.dp, s.bz], ["assumed", -4], "no density: 2 nPa, and the measured Bz"); has(s.wind, /The solar wind's density is missing: the boundaries are drawn for 2 nPa\./, "and it says so"); eq(s.mp, `${s.nose.toFixed(1)} RE`, "the panel's standoff is the drawn one");
  },
  async asleep(open) {                                       // the computer sleeps: no timer runs, and the first look has to let the old values go
    // the clock is moved and the page looked at in one step, so that no timer of the page's can do it first
    const T = await now(open, "14:30", `est: (now, n) => (n < 2 ? minutes(now, () => 6) : { fail: true }), block: (now, n) => (n < 2 ? [{ t: ${D("09:00")}, k: 3 }] : { fail: true }),`); await T.ready();
    const look = (ev, min) => T.js(`const S = window.HSO_STAGE.S, was = S.kp; window.__clock.on(${min} * 60e3); window.dispatchEvent(new Event("${ev}")); return [was, S.kp, S.kpSrc];`);
    eq(await look("pageshow", 20), [6, 3, "NOAA"], "at once on pageshow: the estimate has grown old"); eq(await look("focus", 75), [3, 2, "assumed"], "at once on focus: past 16:00 the block has too");
  },
  async noPosition(open) {
    const T = await now(open, "13:30", "eph: () => ({ fail: true }), hour: (now, n) => (n < 2 ? { fail: true } : Array.from({ length: 60 }, (_, i) => ({ t: Math.floor(now / MIN) * MIN - (60 - i) * MIN }))),"); await T.ready(); let s = await see(T);
    eq([s.dp, s.windTask], ["assumed", "none position missing"], "the wind without the monitor's position, nor the last hour's file, is not loaded"); has(s.wind, /NOAA's position of the L1 monitor is missing\. Without it the wind cannot be timed to Earth\./, "and it says why"); await shot(T, "noPosition");
    await T.run("return window.__asked.hour >= 1 && !window.HSO_STAGE.scene.boundaryAt(window.HSO_STAGE.scene.time).dpAssumed;", 30); s = await see(T); eq(s.windTask, "ok ✓", "a minute later SWPC's own arrival times place it");
    await T.to("13:40", 90, 20e3); s = await see(T); ok(s.asked.eph >= 3, `and the position is asked for again soon, as the other files are: ${s.asked.eph} times by 13:40`);
  },
  async hidden(open) {
    const T = await now(open, "13:30", `est: (now) => minutes(now, (t) => (t < ${D("13:45")} ? 4 : 6.33)),`); await T.ready(); let s = await see(T); eq(s.kp, 4, "Kp 4");
    const n = s.asked; await T.js("window.__look('hidden');"); await T.to("14:05", 200); s = await see(T); eq(s.asked, n, "nothing is asked for while the tab is hidden"); eq([s.kp, s.src], [1, "NOAA"], "the estimate has grown old meanwhile");
    await T.js("window.__look('visible');"); await T.run("return window.HSO_STAGE.S.kp === 6.33;", 1); s = await see(T); eq([s.kp, s.cap, s.model, s.rung], [6.33, CAP("6.3"), "t89", "mag"], "looked at again, it is taken up at once"); has(s.head, /^6\+ Kp \| G2 geomagnetic storm/, "the headline");
  },
  async scrub(open) {
    const T = await now(open, "13:31", `est: (now) => minutes(now, (t) => (t < ${D("13:40")} ? 1 : 7)),`); await T.ready();
    await T.js("const s = document.querySelector('.ht-slider'); s.value = 3600; s.dispatchEvent(new Event('input'));"); let s = await see(T); eq([s.view, s.scrubbed, s.kp], ["12:31", true, 1], "the reader goes to 12:31"); await shot(T, "scrub-1");
    await T.run("return window.HSO_STAGE.S.kp === 7;", 120); s = await see(T); eq([s.view, s.scrubbed, s.model, s.rung, s.cap], ["12:31", true, "t89", "mag", CAP("7.0")], "Kp 7 comes: the time, the view and the model stay the reader's"); await shot(T, "scrub-2");
    ok(await T.click(".ht-event"), "Back to now is there"); await wait(200); s = await see(T); eq([s.view, s.scrubbed, s.kp], [s.clock.slice(0, 5), false, 7], "and goes back to the present"); await shot(T, "scrub-3-now");
  },
  async sun(open) {                                          // the Sun's picture: NOAA's list of them refuses and names an hour (helios-website issue 36)
    const T = await now(open, "13:31", "", { view: "#rung=leo" }); ok(await T.until("return !!document.querySelector('.ng-rows [data-row=sun]');"), "the globe's lines are there");
    await T.js("const ask = window.fetch, L = window.__suvi = []; window.fetch = (u, o) => (/suvi-primary-195\\.json/.test(String(u)) ? (L.push(Date.now()), Promise.resolve(new Response('no', { status: 503, headers: { 'Retry-After': '3600' } }))) : ask(u, o)); document.querySelector('.ng-rows [data-row=sun]').click();");
    ok(await T.until("return window.__suvi.length === 1;"), "asked for once its part is open"); await T.to("13:40", 60); const few = await T.js("return window.__suvi.length;"); eq(few, 1, "not asked again nine minutes later");
    await T.to("14:28", 240); eq(await T.js("return window.__suvi.length;"), 1, "nor before its hour is over"); await T.to("14:40", 120); const L = await T.js("return window.__suvi.map(t => t - window.__suvi[0]);"); ok(L.length >= 2 && L[1] >= 3600e3, `then asked again: ${L}`);
  },
  async models(open) {
    const plan = `est: (now) => minutes(now, (t) => (t < ${D("13:40")} ? 1 : 7)),`, [T, U] = await Promise.all([now(open, "13:31", plan, { model: "igrf" }), now(open, "13:31", plan, { model: null })]);
    await Promise.all([T.ready(), U.ready()]); const calm = async (P, want) => { let was = null; for (let i = 0; i < 6; i++) { const is = await pic(P, "mag", 7100); if (is === (want || was)) return is; was = is; await wait(400); } return was; };   // (two pictures alike, or the one that is wanted: the maps of the globe may still be coming)
    const a = await calm(T), b = await calm(U); eq((await see(U)).model, "off", "no field lines until they are asked for");
    await T.run("return window.HSO_STAGE.S.kp === 7;", 120); await U.run("return window.HSO_STAGE.S.kp === 7;", 120); await shot(T, "models-igrf");
    eq([await calm(T, a), await calm(U, b)], [a, b], "IGRF alone, and no lines, do not depend on Kp"); const s = await see(T); eq([s.model, s.cap], ["igrf", "IGRF-14 alone: the internal field, with no open flux. The trace stops at 60 Rₑ. A line that goes past it is dashed."], "the model stays IGRF"); eq((await see(U)).cap, "Nothing is traced.", "and off stays off");
    await T.js("document.querySelector('[data-model=t89]').click();"); eq((await see(T)).cap, CAP("7.0"), "T89 then, at the Kp of now");
  },
  async event(open) {                                        // the present opens on the globe by itself: a listed event of MMS does not stay there
    const from = async (view, act) => {
      const T = await open(`app.html?t=now${view}`, { hook: hook("13:30", 1, ""), answer: () => null, w: 1440, h: 900 });
      await T.until("return !!(window.HSO_STAGE && document.querySelector('#live-event').options.length > 3);", 40e3); const was = await T.js("return window.HSO_STAGE.scene.rung;"); await T.js(act);
      await T.until("return /t=2015/.test(location.search) && !!window.HSO_STAGE;", 40e3); return [was, await T.js("return window.HSO_STAGE.scene.rung;"), await T.js("return new URL(location.href).searchParams.get('t').slice(0, 13);")];
    };
    const EVENT = "const p = document.querySelector('#live-event'); p.value = [...p.options].find(o => /^2015-10-16T13/.test(o.value)).value; p.dispatchEvent(new Event('change', { bubbles: true }));";
    const DATE = "const s = (q, v) => { const e = document.querySelector(q); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }; s('#live-year', '2015'); s('#live-month', '9'); s('#live-day', '16'); s('#live-time', '13:07'); document.querySelector('#live-pick').requestSubmit();";
    const [a, b, c] = await Promise.all([from("", EVENT), from("", DATE), from("#rung=moon", EVENT)]);
    eq(a, ["leo", "mag", "2015-10-16T13"], "an event from the list, chosen on the globe, opens where MMS is"); eq(b, ["leo", "leo", "2015-10-16T13"], "a date typed there keeps the globe"); eq(c, ["moon", "moon", "2015-10-16T13"], "a view the reader has chosen stays");
  },
  async past(open) {                                         // a past date goes by its archives and asks NOAA nothing
    const T = await open("app.html?t=2015-10-16T13:00", { hook: hook("13:30", 1, "est: (now) => minutes(now, () => 7),"), answer: () => null, w: 1440, h: 900 });
    ok(await T.until("return document.querySelector('.hv-model-cap') && !document.querySelector('.la-card.on') && [...document.querySelectorAll('#la-tasks li')].some(l => /^OMNI solar wind/.test(l.textContent) && l.className === 'ok') && document.querySelector('.ht-stamp').textContent;"), "the past date opens");
    await T.js("document.querySelector('[data-model=t89]').click(); document.querySelector('[data-rung=leo]').click();"); await wait(2500); await T.until("return [...document.querySelectorAll('#la-tasks li')].some(l => /^Kp \\(OMNI2\\)/.test(l.textContent) && l.className === 'ok') && /for Kp/.test(document.querySelector('.hv-model-cap').textContent);", 15000);
    const s = await T.js("const t = (q) => { const e = document.querySelector(q); return e && e.textContent.replace(/\\s+/g, ' ').trim(); }; return { cap: t('.hv-model-cap'), all: document.querySelector('#stage-body').textContent, tasks: t('#la-tasks'), panel: !!document.querySelector('.now-panel'), asked: Object.assign({}, window.__asked), stamp: t('.ht-stamp') };");
    eq([s.cap, s.panel, s.asked], ["IGRF-14 with T89 (Tsyganenko 1989) for Kp 5.7 at 13:00 UTC.", false, {}], "OMNI2's Kp, no Now panel, and none of NOAA's files asked for"); has(s.tasks, /Kp \(OMNI2\) and AL \(OMNI\)✓/, "the list"); has(s.stamp, /Oct 16, 2015 · 13:00 UTC/, "the time"); await shot(T, "past");
  },
};
(async () => {
  const only = process.argv[2], parts = Object.fromEntries(Object.entries(PARTS).filter(([k]) => !only || k === only));
  await run(parts, (name, e) => ok(false, `${name} broke: ${e && e.stack || e}`), 240e3);
  console.log(`${passes} checks passed, ${fails} failed`); process.exitCode = fails ? 1 : 0;
})();

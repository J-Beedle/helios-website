/* The present's Kp and wind as NOAA's answers come in every order (app.html?t=now): js/hso-now.js itself, by a clock that is set here, with answers that are
 * made up here. No request, no browser. What the audit of 2026-12-24 found and what its rule asks for:
 *   - One Kp for every place that says or draws one: its value, whose it is, the hours it stands for, its age (js/now-rules.js, kpNow).
 *   - An estimate counts for 15 minutes, a block until 4 hours after its end. An answer older than the one held does not replace it. Where nothing counts, 2 is
 *     drawn and called assumed.
 *   - One of NOAA's two Kp files is enough. A file that comes late, or at a later try, is taken up when it comes.
 *   - One of the wind's two files is enough as well: what it has is used, and the other's part is taken from the last hour's file (2026-12-25).
 *   - A minute of the wind counts at Earth once it has arrived there. What is assumed for a gap is said, and what is missing by its own name: the speed, the
 *     density, or the position of the L1 monitor. The rows and the strip of time (js/now-state.js, js/now-words.js) say the same as the panel, the view and the list.
 *   - No request to an address before the time that its refusal names, whoever asks and in whatever order the answers come (#32).
 *   - Plasma and field each keep whose they are, and are carried from there; the same answers give the same wind in every order (#33).
 *   - A minute that an answer holds twice is the same in every order of its rows: an empty row takes nothing away, and of two that contradict each other one rule takes one (#35).
 *   - NOAA's two files of the day are asked for every ten minutes while the page can be seen, and not while it is hidden (2026-12-31; every 30 minutes before).
 *   - A minute that the day's file flags (overall_quality not 0) is a gap. The last hour's file, which has no flag, does not fill it, whichever of the two comes first.
 *
 *   node tools/now_feeds_check.js
 */
"use strict";
process.env.TZ = "America/Los_Angeles";                       // (a reader far from UTC: a time that is read as the reader's own shows)
const fs = require("fs"), path = require("path"), vm = require("vm"), read = (f) => fs.readFileSync(path.join(__dirname, "../js", f), "utf8");
let passes = 0, fails = 0;
const eq = (v, ref, what) => { const a = JSON.stringify(v), b = JSON.stringify(ref); if (a === b) passes++; else { fails++; console.log(`  FAIL ${what}: ${a}, not ${b}`); } }, ok = (c, what) => eq(!!c, true, what);
const MIN = 60e3, H = 3600e3, at = (s) => Date.parse(s), iso = (t) => new Date(t).toISOString().slice(0, 19), hm = (t) => new Date(t).toISOString().slice(11, 16);
const SOURCES = ["now-rules.js", "aurora-now.js", "hso-now.js", "now-state.js", "now-words.js"].map(f => [f, read(f)]);

/** The page's present from `start` on. feeds: { est, block, wind, mag, eph, hour, fc }: each (t, n: how often it was asked before) → the file's rows, null for a refusal, or
 *  { after: ms, is: rows }, or { status, retry: its Retry-After, date, after } for a refusal of the server's. log: every request, [file, s after the start]. store: what the browser keeps. → { N: HSO_NOW, stage, panel(): the panel's html, go(ms): the clock runs on to `ms` after the start, list: the page's list of what was fetched } */
async function page(start, feeds, store = {}) {
  let now = start, seq = 0; const timers = new Map(), heard = {}, real = Date, seen = {}, list = new Map(), asked = {}, log = [];
  class Clock extends real { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const later = (f, ms, every = 0) => { timers.set(++seq, { at: now + Math.max(0, ms || 0), f, every }); return seq; };
  const node = (cls = "") => ({ cls, dataset: {}, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, style: {}, hidden: false, innerHTML: "", appendChild() {}, addEventListener() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [] });
  const host = node(), made = [], doc = { visibilityState: "visible", readyState: "complete", activeElement: null, body: node(), createElement: () => { const n = node(); made.push(n); return n; },
    addEventListener: (k, f) => (heard[`doc ${k}`] = heard[`doc ${k}`] || []).push(f), querySelector: (q) => (q === "#stage-body" ? host : null), querySelectorAll: () => [] };
  const files = { "planetary_k_index_1m.json": "est", "noaa-planetary-k-index.json": "block", "rtsw_wind_1m.json": "wind", "rtsw_mag_1m.json": "mag", "rtsw_ephemerides_1h.json": "eph", "propagated-solar-wind-1-hour.json": "hour", "noaa-planetary-k-index-forecast.json": "fc" };
  const w = { Date: Clock, URLSearchParams, Event: class { constructor(type) { this.type = type; } }, CustomEvent: class { constructor(type) { this.type = type; } }, AbortController, console: { warn() {}, log() {}, error() {} },
    setTimeout: later, clearTimeout: (i) => timers.delete(i), setInterval: (f, ms) => later(f, ms, ms), clearInterval: (i) => timers.delete(i), location: { search: "?t=now", hash: "", reload() { w.reloaded = true; } }, localStorage: { getItem: (k) => store[k] ?? null, setItem(k, v) { store[k] = v; } },
    document: doc, addEventListener: (k, f) => (heard[k] = heard[k] || []).push(f), dispatchEvent: (e) => { for (const f of heard[e.type] || []) f(e); }, HSO_SOURCE: { report: (k, v, note = "") => { if (list.has(k)) list.set(k, note || v); } },
    async fetch(url, { signal } = {}) {
      const key = files[url.split("/").pop()], n = asked[key] = (asked[key] ?? -1) + 1; log.push([key, Math.round((now - start) / 1000)]); let a = key && feeds[key] ? feeds[key](now, n) : null;
      if (a && a.after) { const is = a.status ? { ...a, after: 0 } : a.is; await new Promise((r, no) => { later(r, a.after); if (signal) signal.addEventListener("abort", () => no(signal.reason)); }); a = is; }
      if (!a) throw new Error("refused"); if (a.status) return { ok: false, status: a.status, headers: { get: (k) => ({ "retry-after": a.retry, date: a.date })[k.toLowerCase()] ?? null }, text: async () => "" }; const text = JSON.stringify(a); return { ok: true, status: 200, text: async () => text };
    } };
  w.window = w; vm.createContext(w); for (const [f, code] of SOURCES) vm.runInContext(code, w, { filename: `js/${f}` });
  const settle = async () => { for (let i = 0; i < 40; i++) await null; }, N = w.HSO_NOW, H1 = { N, w, list, asked, clock: () => now, store, times: (key) => log.filter(q => q[0] === key).map(q => q[1]) };
  const track = (k, p) => { list.set(k, "loading"); p.then((v) => list.set(k, v && v.empty ? v.note || "none" : v && v.short ? v.short : "ok"), () => list.set(k, "error")); };
  track("Kp (NOAA SWPC)", N.kp().then(v => { if (!v) throw new Error("none"); H1.first = v; return v; })); track("Real-time solar wind (NOAA SWPC RTSW)", N.wind()); track("Position of the L1 monitor (NOAA SWPC)", N.place());
  H1.go = async (ms) => { await settle(); for (;;) { const due = [...timers].filter(([, t]) => t.at <= start + ms).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]; if (!due) break; const [i, t] = due; now = Math.max(now, t.at); if (t.every) t.at = now + t.every; else timers.delete(i); t.f(); await settle(); } now = start + ms; await settle(); return H1; };
  /** The clock alone runs on: the Mac slept. */
  H1.skip = (ms) => { now += ms; };
  H1.hide = () => { doc.visibilityState = "hidden"; for (const f of heard["doc visibilitychange"] || []) f(); }; H1.show = async () => { doc.visibilityState = "visible"; for (const f of heard["doc visibilitychange"] || []) f(); await settle(); };
  /** The view is up: what js/hso.js and js/hsoview.js give this file. */
  H1.open = () => { H1.draws = 0; const S = H1.S = { kp: 2, kpSrc: "assumed", kpSrcNow: null, nowMissing: [] }; w.HSO_STAGE = { S, scrubbed: false, scene: { redraw() { H1.draws++; }, setWind(o) { H1.wind = o; } } }; w.dispatchEvent({ type: "hso-ready" }); return H1; };
  H1.panel = () => (made.find(n => n.className === "now-panel") || {}).innerHTML || ""; H1.said = (cls) => { const m = new RegExp(`class="[^"]*\\b${cls}\\b[^"]*"[^>]*>(.*?)</p>`).exec(H1.panel()); return m ? m[1].replace(/<[^>]+>/g, "").replace(/\u00a0/g, " ").trim() : null; };
  /** The rows of the wind and of the satellites, and the strip's head and text over the coming hour. */
  H1.rows = () => { const m = w.NowState.read({ N, sun: null, CME: null, t: now, own: { zone: "UTC" } }), L = w.NowWords.lines(m, { south: false, forecast: null, had: false }, ""), say = (k) => { const l = L.find(q => q.key === k); return `${l.value.join(" ")}${l.small ? ` | ${l.small}` : ""}${l.warn ? " (!)" : ""}`.replace(/\u00a0/g, " "); }, s = w.NowWords.strip(m); return [say("wind"), say("craft"), s.next[0], s.wind && s.wind[0]]; };
  /** The panel for the reader at another time, and back. */
  H1.move = (scrub) => { w.HSO_STAGE.scrubbed = scrub; w.dispatchEvent({ type: "hso-time", detail: { t: 0, scrub } }); };
  H1.kp = () => { const k = N.kpNow(); return k ? `${k.kp} ${w.NowRules.kpWhose(k)}` : null; };
  await settle(); return H1;
}
const one = (t, k) => [{ time_tag: iso(t), estimated_kp: k }], block = (t, k) => ({ time_tag: iso(t), Kp: k, station_count: 8 });
/** Wind at L1, `ages` minutes before t, 45 min from Earth at 500 km/s: rows of the three files. */
const X = 6371.2 * 15.02 * 8 ** (-1 / 6.55) + 500 * 45 * 60, wind = (ages, o = {}) => (t) => ages.map(a => ({ time_tag: iso(Math.floor(t / MIN) * MIN - a * MIN), active: true, overall_quality: 0, source: "Test", proton_speed: 500, proton_vx_gse: -500, proton_density: 16, proton_temperature: 1e5, bx_gsm: 0, by_gsm: 0, bz_gsm: -12, bt: 12, ...o })),
  eph = (t) => [{ time_tag: iso(t), active: true, x_gse: X, source: "Test" }], SUN = { wind: wind([45, 1]), mag: wind([45, 1]), eph };
const noon = at("2026-12-25T13:30:00Z"), B0 = at("2026-12-25T09:00:00Z");

(async () => {
  { // one file is enough, and the other one is taken into account when it comes
    const p = await page(noon, { est: (t) => one(t - MIN, 7), block: () => ({ after: 12e3, is: [block(B0, 1)] }) }); p.open(); await p.go(100);
    eq([p.first, p.list.get("Kp (NOAA SWPC)"), p.S.kp, p.S.kpSrc], [{ kp: 7, src: "NOAA's estimated Kp since 12:00 UTC" }, "ok", 7, "NOAA"], "the estimate alone gives a Kp, while the list has not come");
    const q = await page(noon, { est: () => ({ after: 12e3, is: one(noon - MIN, 7) }), block: () => [block(B0, 1)] }); q.open(); await q.go(100);
    eq([q.kp(), q.list.get("Kp (NOAA SWPC)")], ["1 NOAA's Kp for 09:00–12:00 UTC", "ok"], "so does the list alone"); await q.go(12100); eq([q.kp(), q.S.kp], ["7 NOAA's estimated Kp since 12:00 UTC", 7], "and the estimate counts when it comes");
  }
  { // refused, and there at a later try; the wind has nothing to do with it
    const p = await page(noon, { est: (t, n) => (n ? one(t - MIN, 2) : null) }); p.open(); await p.go(200);
    eq([p.list.get("Kp (NOAA SWPC)"), p.S.kp, p.S.kpSrc, p.said("np-kpv"), p.said("np-assumed")], ["error", 2, "assumed", "— Kp", "The field lines and the oval are drawn for an assumed Kp 2."], "no Kp: a dash, and an assumed 2 that is called one");
    ok(p.panel().includes("NOAA's Kp did not load."), "and why"); const n = p.draws; await p.go(121e3);
    eq([p.list.get("Kp (NOAA SWPC)"), p.S.kp, p.S.kpSrc, p.S.kpSrcNow, p.said("np-kpv"), p.said("np-assumed")], ["ok", 2, "NOAA", "NOAA's estimated Kp since 12:00 UTC", "2 Kp", null], "NOAA's own 2 two minutes later: the list, the source and the headline follow");
    ok(p.draws > n, "and the view, whose legends name the source, is drawn again");
    const tries = [], q = await page(noon, { ...SUN, est: (t) => { tries.push(Math.round((t - noon) / MIN)); return null; }, eph: (t, n) => (n ? eph(t) : null) }); q.open(); await q.go(121e3);
    eq([q.list.get("Position of the L1 monitor (NOAA SWPC)"), !!q.N.atNose(q.clock())], ["ok", true], "the monitor's position too is asked for again: without it no wind is timed"); await q.go(92 * MIN); eq(tries, [0, 0, 0, 1, 1, 3, 5, 11, 21, 43, 73], "each failure in a row doubles the wait, from 5 s to 30 minutes");
  }
  { // an older copy of a file
    const p = await page(noon, { est: (t, n) => one(n ? noon - 11 * MIN : t - MIN, n ? 1 : 7), block: (t, n) => (n ? [block(B0 - 3 * H, 3)] : [block(B0 - 3 * H, 3), block(B0, 4)]) }); p.open(); await p.go(301e3);
    eq([p.S.kp, p.N.data.kpMin.length], [7, 1], "an answer older than the one held does not replace it"); await p.go(901e3); eq(p.N.data.kpHist.map(b => b.k), [3, 4], "nor an older list");
    const q = await page(noon, { est: (t, n) => one(noon - MIN, n ? 5.67 : 7) }); q.open(); await q.go(301e3); eq(q.S.kp, 5.67, "the same minute, corrected by NOAA, does");
    const r = await page(noon, { est: (t, n) => (n ? one(t - MIN, 1) : one(noon + 60 * MIN, 7)), block: () => [block(B0, 1.33), block(B0 + 6 * H, 8)] }); r.open(); await r.go(100); eq(r.kp(), "1.33 NOAA's Kp for 09:00–12:00 UTC", "values of hours to come are not taken: neither an estimate an hour ahead nor a block that has not begun");
    await r.go(16 * MIN); eq(r.N.data.kpHist.length, 1, "and do not stand in the way of the next answer"); eq(r.kp(), "1.33 NOAA's Kp for 09:00–12:00 UTC", "a lower estimate of the running hours neither");
  }
  { // it grows too old
    const p = await page(noon, { est: (t, n) => (n ? null : one(noon, 7)) }); p.open(); await p.go(15 * MIN); eq([p.S.kp, p.S.kpSrc], [7, "NOAA"], "an estimate counts at 15 minutes"); await p.go(15 * MIN + 16e3);
    eq([p.S.kp, p.S.kpSrc, p.S.kpSrcNow, p.said("np-kpv"), p.said("np-assumed")], [2, "assumed", null, "— Kp", "The field lines and the oval are drawn for an assumed Kp 2."], "and no longer: the view does not keep it, without any answer having come"); ok(p.panel().includes("NOAA's newest Kp is from 13:30\u00a0UTC."), "the panel says of when the last one is");
    eq(p.N.kpAt(p.clock()), null, "the oval has none either");
    eq(p.list.get("Kp (NOAA SWPC)"), "too old", "the list of sources does not keep it as loaded");
    const o = await page(noon, { est: () => null, block: () => [block(B0 - 6 * H, 4)] }); o.open(); await o.go(300); eq(o.list.get("Kp (NOAA SWPC)"), "too old", "nor call it failed where NOAA has answered with an old one");
    const f = { est: () => null, block: () => [block(B0 - 3 * H, 4)], fc: () => [{ time_tag: iso(B0 + 3 * H), kp: 6, observed: "estimated" }, { time_tag: iso(B0 + 6 * H), kp: 5, observed: "predicted" }] }, q = await page(at("2026-12-25T12:59:00Z"), f); q.open(); await q.go(100);
    eq(q.kp(), "4 NOAA's Kp for 06:00–09:00 UTC", "a block counts until four hours after its end"); await q.go(76e3); eq([q.kp(), q.S.kp, q.S.kpSrc], [null, 2, "assumed"], "and no longer");
    ok(q.panel().includes("NOAA's newest Kp is from 06 to 09\u00a0UTC."), "with its hours"); eq([q.N.kpAt(q.clock()), q.N.kpAt(q.clock() - H)], [null, null], "NOAA's forecast for the running hours is not taken for the present's Kp, nor for what is past");
    { const k = q.N.kpAt(q.clock() + 3 * H); eq([k.kp, k.what, k.src], [5, "forecast", "NOAA's forecast for 15:00–18:00 UTC"], "for the hours to come it is, and is called one"); }
  }
  { // hidden for an hour: nothing is asked for, and what is held has grown old when the page is looked at again
    const p = await page(noon, { est: (t, n) => (n < 1 ? one(t - MIN, 7) : { after: 2000, is: one(t - MIN, 3) }), block: () => [block(B0, 1)] }); p.open(); await p.go(60e3); p.hide(); const n = p.asked.est; await p.go(61 * MIN); eq(p.asked.est, n, "nothing is asked for while the page is hidden");
    await p.show(); eq([p.S.kp, p.S.kpSrcNow], [1, "NOAA's Kp for 09:00–12:00 UTC"], "back: the old estimate does not stand for the present"); await p.go(61 * MIN + 3000); eq(p.S.kp, 3, "and the new one does when it comes");
    // the window behind another one, or a page out of the browser's memory: looked at again, it lets go of what has grown old, at once
    for (const how of ["focus", "pageshow"]) { let gone = false; const q = await page(noon, { est: (t) => (gone ? null : one(noon, 7)), block: () => [block(B0, 1)] }); q.open(); await q.go(100); gone = true; q.skip(20 * MIN); eq(q.S.kp, 7, "not looked at yet"); q.w.dispatchEvent({ type: how }); eq(q.S.kp, 1, `${how}: at once`); }
  }
  { // the course of a storm, past the end of a block and past midnight
    const say = [], t0 = at("2026-12-25T23:50:00Z"), p = await page(t0, { est: (t) => { const m = Math.floor(t / MIN) * MIN - MIN, k = m < at("2026-12-26T00:00Z") ? 7 : (m - at("2026-12-26T00:00Z")) / MIN * 0.33; return [...one(at("2026-12-25T23:58:00Z") <= m ? at("2026-12-25T23:59:00Z") : m, 7), ...(m >= at("2026-12-26T00:00Z") ? one(m, Math.min(5, k)) : [])]; },
      block: (t) => [block(at("2026-12-25T18:00Z"), 5), ...(t > at("2026-12-26T00:11:00Z") ? [block(at("2026-12-25T21:00Z"), 6.67)] : [])] }); p.open();
    for (const m of [0, 6, 11, 16, 31]) { await p.go(m * MIN + 100); say.push(`${hm(p.clock())} ${p.kp()}`); }
    eq(say, ["23:50 7 NOAA's estimated Kp since 21:00 UTC", "23:56 7 NOAA's estimated Kp since 21:00 UTC", "00:01 7 NOAA's estimated Kp for 21:00–00:00 UTC", "00:06 7 NOAA's estimated Kp for 21:00–00:00 UTC", "00:21 6.67 NOAA's Kp for 21:00–00:00 UTC"], "a storm over midnight");
  }
  { // the wind: measured, timed, arrived
    const list = (p) => [p.list.get("Real-time solar wind (NOAA SWPC RTSW)"), p.list.get("Position of the L1 monitor (NOAA SWPC)")];
    const p = await page(noon, { ...SUN }); p.open(); await p.go(100); eq([list(p), p.said("np-nowind")], [["ok", "ok"], null], "wind that has arrived: nothing to say");
    const q = await page(noon, { ...SUN, eph: () => null }); q.open(); await q.go(100); eq([list(q), q.said("np-nowind")], [["position missing", "error"], "NOAA's position of the L1 monitor is missing. Without it the wind cannot be timed to Earth. The boundaries are drawn for 2 nPa and Bz 0."], "wind that no position times to Earth is not called loaded");
    const l = await page(noon, { ...SUN, eph: (t) => ({ after: 12e3, is: eph(t) }) }); l.open(); await l.go(100); eq([list(l), l.said("np-nowind")], [["loading", "loading"], "NOAA's position of the L1 monitor has not come yet. Without it the wind cannot be timed to Earth. The boundaries are drawn for 2 nPa and Bz 0."], "one still to come"); await l.go(12100); eq([list(l), l.said("np-nowind"), l.wind.t.length], [["ok", "ok"], null, 2], "and come");
    const a = await page(noon, { ...SUN, wind: wind([10, 1]), mag: wind([10, 1]) }); a.open(); await a.go(100); eq([a.N.atNose(noon + 100), list(a)[0]], [null, "on its way"], "wind that is all on its way is not the present's");
    ok(/^The first wind measured reaches Earth at 6:0\d AM PST \(14:0\d UTC\)\. The boundaries are drawn for 2 nPa and Bz 0\.$/.test(a.said("np-nowind")), `it is said when it arrives: ${a.said("np-nowind")}`); eq(a.said("np-for"), "for an assumed 2 nPa and Bz 0", "and beside the number for what it is");
    const due = a.N.rows()[0].arr; eq([a.N.atNose(due - 31e3), !!a.N.atNose(due - 30e3)], [null, true], "a minute counts from half a minute before its arrival on");
    const z = await page(noon, { ...SUN, mag: () => [] }); z.open(); await z.go(100); eq([z.said("np-nowind"), z.said("np-for")], ["Bz and the field strength are missing: the boundaries are drawn for Bz 0 and 5 nT.", "for an assumed Bz 0 and 5 nT"], "a field that is missing");
    const b = await page(noon, { ...SUN, mag: wind([45, 1], { bz_gsm: null }) }); b.open(); await b.go(100); eq(b.said("np-nowind"), "Bz is missing: the boundaries are drawn for Bz 0.", "Bz alone"); const t = await page(noon, { ...SUN, mag: wind([45, 1], { bt: null }) }); t.open(); await t.go(100); eq(t.said("np-nowind"), "The field strength is missing: the boundaries are drawn for 5 nT.", "the field strength alone");
    const h = await page(noon, { ...SUN, wind: wind([100]), mag: wind([100]) }); h.open(); await h.go(100); eq((h.panel().match(/class="np-warn"/g) || []).length, 2, "the two warnings stay: the newest sample is old, and the boundaries hold one");
  }
  { // the day's two files of the wind, each used by itself: one that is refused, or late, does not cost the other's values
    const W = "Real-time solar wind (NOAA SWPC RTSW)", feed = (p) => (/<li class="(\w+)"><span>Solar wind at L1<small>[^<]*<\/small><\/span><b>([^<]*)<\/b>/.exec(p.panel()) || []).slice(1).join(" "), now = (p) => { const a = p.N.atNose(p.clock()); return a ? [a.v, a.n, a.bz].map(x => (isFinite(x) ? x : null)) : null; };
    const hour = (o = {}) => (t) => [["time_tag", "speed", "density", "temperature", "bx", "by", "bz", "bt", "vx", "propagated_time_tag"], ...[45, 1].map(m => Math.floor(t / MIN) * MIN - m * MIN).map(q => [iso(q), o.v ?? 520, o.n ?? 14, 9e4, 0, 0, o.bz ?? -7, 12, -(o.v ?? 520), iso(q + 40 * MIN)])];
    const see = async (o, ms = 200) => { const p = await page(noon, { ...SUN, ...o }); p.open(); await p.go(ms); return p; };
    { const p = await see({ mag: () => null, hour: hour() }); eq([now(p), p.list.get(W), p.said("np-nowind")], [[500, 16, -7], "ok", null], "the day's field refused: the last hour's file has it, and the plasma stays the day's"); ok(/^warn .* · the day's field file failed \(refused\), retry in 5 s$/.test(feed(p)), `the feed's line says which file: ${feed(p)}`); }
    { const p = await see({ mag: () => null }); eq([now(p), p.list.get(W), p.said("np-nowind")], [[500, 16, null], "ok", "Bz and the field strength are missing: the boundaries are drawn for Bz 0 and 5 nT."], "nor does the last hour's file answer: the measured speed and density are used, and what is missing is said"); }
    { const p = await see({ wind: () => null, hour: hour() }); eq([now(p), p.list.get(W)], [[520, 14, -12], "ok"], "the day's plasma refused: the last hour's, and the field stays the day's"); ok(/the day's plasma file failed/.test(feed(p)), `and said: ${feed(p)}`); }
    { const p = await see({ wind: () => null, mag: () => null }); eq([now(p), p.list.get(W)], [null, "error"], "none of them answers"); ok(/^bad failed/.test(feed(p)), `the feed failed: ${feed(p)}`); }
    { const p = await see({ mag: (t) => ({ after: 25e3, is: wind([45, 1])(t) }) }); eq([now(p), p.list.get(W), p.wind.t.length, p.said("np-warn"), feed(p).slice(0, 10)], [[500, 16, null], "ok", 2, null, "ok fetched"], "a field that does not answer: the plasma is used as soon as it is in, and is not called stale"); ok(/^500 km\/s/.test(p.rows()[0]), `the row of the wind has it: ${p.rows()[0]}`); await p.go(25100); eq([now(p), p.said("np-nowind")], [[500, 16, -12], null], "and the field when it comes"); }
    { // the pace of the two: an hour of the page in sight, then half an hour hidden
      const p = await see({ hour: hour() }, H - 1), each = [0, 1, 2, 3, 4, 5].map(k => 10 * k), min = (k) => p.times(k).map(s => Math.floor(s / 60)), n = Object.fromEntries(["wind", "mag", "hour"].map(k => [k, p.times(k).length]));
      eq([min("wind"), min("mag")], [each, each], `each of the day's files is asked for every ten minutes: ${JSON.stringify(n)} requests in an hour`); eq(n.hour, 60 - each.length, "and the last hour's file in the minutes between, once each");
      p.hide(); await p.go(90 * MIN); eq([p.times("wind").length, p.times("mag").length], [6, 6], "hidden: nothing"); await p.show(); await p.go(90 * MIN + 1e3); eq([min("wind").slice(6), min("mag").slice(6)], [[90], [90]], "looked at again: what fell due is asked for at once, and once"); }
    { // it came at the opening, is refused from the next refresh on, and comes again
      const tries = [], p = await see({ mag: (t, n) => { tries.push(Math.round((t - noon) / MIN)); return n && t < noon + 30 * MIN ? null : wind([45, 1])(t); }, hour: hour({ v: 500, n: 16, bz: -12 }) }, 28 * MIN);
      eq([p.said("np-warn"), now(p), tries], [null, [500, 16, -12], [0, 10, 10, 10, 11, 11, 13, 15, 21]], "the last hour's file goes on, and the refused one is asked for after 5, 10, 20 s and so on"); ok(/^warn .*field file failed/.test(feed(p)), `its line: ${feed(p)}`);
      await p.go(43 * MIN); ok(/^ok (?!.*failed)/.test(feed(p)), `and it is clean once the file has come: ${feed(p)}`); }
  }
  // ───────────────────────── a refusal is kept to (#32) ─────────────────────────
  { const NEVER = { after: 1e9, is: [] }, no = (retry, o = {}) => ({ status: 429, retry, ...o }), est = (...a) => ({ est: (t, n) => (n < a.length ? a[n] : one(t - MIN, 5)) }), at0 = noon;
    const see = async (feeds, s, store) => { const p = await page(noon, feeds, store); p.open(); await p.go(s * 1e3); return p; };
    { const p = await see(est(NEVER, no("120")), 129); eq([p.times("est"), p.kp()], [[0, 10], null], "no answer, and the second request refused for 120 s: nothing asks at 35 s, nor before 130"); await p.go(131e3); eq([p.times("est"), p.kp()], [[0, 10, 130], "5 NOAA's estimated Kp since 12:00 UTC"], "and at 130 s it is asked"); }
    { const p = await see(est(no("120", { after: 12e3 }), NEVER), 131); eq(p.times("est"), [0, 10], "the other order: the first is refused at 12 s, the second never answers"); await p.go(133e3); eq(p.times("est"), [0, 10, 132], "its refusal holds until 132 s"); }
    { const p = await see(est(no("120", { after: 12e3 }), { after: 5e3, is: one(noon - MIN, 6) }), 16); eq(p.kp(), "6 NOAA's estimated Kp since 12:00 UTC", "the first refused, the second answers: it is used at once"); }
    { const both = { wind: (t, n) => (n ? SUN.wind(t) : no("120")), mag: (t, n) => (n ? SUN.mag(t) : no("120")), eph }, p = await see({ ...both, hour: () => ({ status: 503 }) }, 119);
      eq([p.times("wind"), p.times("mag"), p.times("hour")], [[0], [0], [0, 5, 15, 35, 75]], "both files of the day refused at a cold start: they are left alone, and the last hour's is asked for by itself"); await p.go(121e3); eq([p.times("wind"), p.times("mag"), !!p.N.atNose(p.clock())], [[0, 120], [0, 120], true], "until the time named");
      const hour = (t) => [["time_tag", "speed", "density", "temperature", "bx", "by", "bz", "bt", "vx", "propagated_time_tag"], ...[45, 1].map(m => Math.floor(t / MIN) * MIN - m * MIN).map(q => [iso(q), 520, 14, 9e4, 0, 0, -7, 12, -520, iso(q + 40 * MIN)])], q = await see({ ...both, hour }, 0.2);
      eq([q.N.atNose(q.clock()).v, q.times("wind")], [520, [0]], "where the last hour's file answers it is there at once"); }
    for (const [retry, date, s, what] of [[new Date(noon + 300e3).toUTCString(), undefined, 300, "an HTTP date"], [new Date(noon + 9000e3).toUTCString(), new Date(noon + 8700e3).toUTCString(), 300, "an HTTP date, by the server's own clock"], ["7200", undefined, 7200, "two hours, past the longest pause of its own"], ["5", undefined, 60, "five seconds: not before a minute"], ["soon", undefined, 60, "no time that can be read"], [new Date(noon - 9e6).toUTCString(), undefined, 60, "a date that has passed"],
      ["Fri Dec 25 13:35:00 2026", undefined, 300, "a date without a zone, which is UTC wherever the reader is"], ["Friday, 25-Dec-26 13:35:00 GMT", undefined, 300, "the date's oldest form"], [new Date(noon + 3650 * 24 * H).toUTCString(), undefined, 6 * 3600, "ten years: six hours"]]) {
      const p = await see(est(no(retry, { date })), s - 1); eq(p.times("est"), [0], `Retry-After, ${what}: nothing before`); await p.go((s + 1) * 1e3); eq(p.times("est"), [0, s], `Retry-After, ${what}: and then`); }
    { const store = {}, p = await see(est(no("9999999")), 0.2, store), k = JSON.parse(store["helios-now-held"] || "{}"); eq(Object.values(k).map(h => (h.until - at0) / H), [6], "a time months away is kept to for six hours"); }
    { const p = await see(est(no("120")), 5); p.hide(); await p.go(60e3); await p.show(); await p.go(100e3); eq(p.times("est"), [0], "hidden, and looked at again before the time: nothing"); p.hide(); await p.go(200e3); eq(p.times("est"), [0], "nothing while hidden"); await p.show(); await p.go(201e3); eq(p.times("est"), [0, 200], "looked at after it: at once"); }
    { const p = await see(est(no("600")), 1); p.skip(-48 * H); await p.N.refresh("kpEst"); eq(p.asked.est, 1, "the computer's clock set back by two days: the refusal does not hold for two days"); }
    { const p = await see(est(NEVER), 5); p.hide(); await p.go(20e3); eq(p.times("est"), [0], "no second request while the tab is hidden"); }
    { const store = {}, p = await see(est(no("120")), 1, store); eq(p.times("est"), [0], "refused"); const q = await page(noon + 60e3, est(), store); q.open(); await q.go(59e3); eq(q.times("est"), [], "and the page opens afresh: the refusal still holds"); await q.go(61e3); eq(q.times("est"), [60], "until its time");
      const z = await page(noon, est(), { "helios-now-held": "{\"x\":null,\"https://services.swpc.noaa.gov/json/planetary_k_index_1m.json\":{\"until\":9e15}}" }); z.open(); await z.go(200); eq(z.times("est"), [0], "what is kept is read with care"); }
    { const p = await see(est(no("600")), 1); await p.N.refresh("kpEst"); eq([p.times("est"), p.N.state.kpEst.error, Math.round((p.N.state.kpEst.next - noon) / 1e3)], [[0], "HTTP 429", 600], "whoever asks: it is told of the refusal, and when it ends"); }
  }
  // ───────────────────────── whose values, and carried from where (#33) ─────────────────────────
  { const all = Array.from({ length: 120 }, (_, i) => i), RE = 6371.2, day = (src, f = {}) => (t) => all.map(a => { const q = Math.floor(noon / MIN) * MIN - a * MIN, m = 200 - a; return { time_tag: iso(q), active: true, overall_quality: 0, source: typeof src === "function" ? src(a) : src, proton_speed: 400, proton_vx_gse: -400, proton_density: 8, proton_temperature: 1e5, bx_gsm: 0, by_gsm: 1, bz_gsm: -m / 10, bt: 20, ...f }; });
    const places = (o) => () => Object.entries(o).flatMap(([source, [x, active]]) => [0, 1, 2, 3].map(h => ({ time_tag: iso(Math.floor(noon / H) * H - h * H), active, source, x_gse: x * 1e3 })));
    const HEAD = ["time_tag", "speed", "density", "temperature", "bx", "by", "bz", "bt", "vx", "propagated_time_tag"], hour = (x, v = 400, n = 8, bz = null, late = 0) => () => [HEAD, ...all.slice(0, 58).map(a => { const q = Math.floor(noon / MIN) * MIN - (a - late) * MIN; return [iso(q), v, n, 1e5, 0, 1, bz ?? -(200 - a + late) / 10, 20, -v, iso(q + Math.floor((x * 1e3 - 32 * 6378.137) / v) * 1000)]; })];
    const see = async (feeds, s = 70) => { const p = await page(noon, feeds); p.open(); await p.go(s * 1e3); return p; }, nose = 15.02 * (2e-6 * 8 * 400 * 400) ** (-1 / 6.55), way = (x) => (x * 1e3 / RE - nose) * RE / 400 * 1000, near = (a, b) => Math.abs(a - b) < 1;
    const rows = (p) => JSON.stringify(p.N.rows().map(r => [r.t, r.arr, r.v, r.n, r.bz, r.src, r.srcB, r.tSwpc, r.how]));
    { // one monitor: a plain calculation of its own
      const p = await see({ wind: day("ACE"), mag: day("ACE"), eph: places({ ACE: [1400, true], DSCOVR: [1500, false] }) }, 1), r = p.N.rows(); eq([r.length, r.every(q => near(q.arr - q.t, way(1400)) && q.bz === -(200 - (noon - q.t) / MIN) / 10 && q.v === 400), p.N.source()], [120, true, "ACE"], "one monitor: each minute with its own field, carried from its place"); }
    { // the plasma of one, the field of another
      const p = await see({ wind: day("ACE"), mag: day("DSCOVR"), eph: places({ DSCOVR: [1500, true], ACE: [1400, false] }) }, 1), r = p.N.rows().filter(q => isFinite(q.v)), late = 1e5 / 400;
      ok(r.length === 120 && r.every(q => near(q.arr - q.t, way(1400)) && q.src === "ACE"), "the plasma is carried from its own monitor, though the other is the active one");
      const j = r.filter(q => isFinite(q.bz)); ok(j.length >= 115 && j.every(q => q.srcB === "DSCOVR" && Math.abs(q.tB + way(1500) - q.arr) <= 30e3 && q.bz === -(200 - (noon - q.tB) / MIN) / 10), "each has the field that reaches the nose with it, measured 250 s before");
      ok(r.filter(q => !isFinite(q.bz)).length <= 5, "the few without one, at the end, have none"); eq(new Set(p.N.minutes().filter(q => isFinite(q.bz)).map(q => q.bz)).size, 120, "no field is lost or made up"); eq([p.N.source(), Math.round(late)], ["ACE (plasma) and DSCOVR (field)", 250], "both are named");
      p.N.show("all", "x"); ok(/The magnetic field is DSCOVR's, measured at \d\d:\d\d\u00a0UTC and carried from its own X = 235 R<sub>E<\/sub>: plasma and field are joined by the time they reach the nose\./.test(p.panel()), "and the panel says so"); }
    { const p = await see({ wind: day("ACE"), mag: day("IMAP"), eph: places({ ACE: [1400, true] }) }, 1), r = p.N.rows(); ok(r.length === 120 && r.every(q => !isFinite(q.bz) && near(q.arr - q.t, way(1400))), "a field whose monitor has no position is left out, not carried from the other's"); eq(p.said("np-nowind"), "Bz and the field strength are missing: the boundaries are drawn for Bz 0 and 5 nT.", "and that is said"); }
    { // the monitor changes an hour ago: each side from its own place
      const p = await see({ wind: day((a) => (a > 60 ? "ACE" : "DSCOVR")), mag: day((a) => (a > 60 ? "ACE" : "DSCOVR")), eph: places({ DSCOVR: [1500, true], ACE: [1400, false] }) }, 1), r = p.N.rows(); ok(r.length === 120 && r.every(q => near(q.arr - q.t, way(q.src === "ACE" ? 1400 : 1500)) && q.src === q.srcB && !q.tB), "a change of monitor: each minute from its own"); }
    { // the packets of the issue's comment: the day's 400 km/s, 8 cm⁻³ and the last hour's 800 km/s, 20 cm⁻³ for the same minutes, in every order
      const p20 = (p) => p.N.minutes().find(x => x.t === noon - 20 * MIN), F = { wind: day("DSCOVR", { bz_gsm: -5 }), mag: day("DSCOVR", { bz_gsm: -5, bt: 6 }), eph: places({ DSCOVR: [1500, true], ACE: [1400, false] }), hour: hour(1500, 800, 20, -20, 2) }, got = new Set(); let eg = null;
      for (const order of ["wind mag eph hour", "hour wind mag eph", "hour eph mag wind", "eph hour wind mag", "mag hour eph wind", "wind hour eph mag"]) { const k = order.split(" "); eg = await see(Object.fromEntries(Object.entries(F).map(([n, f]) => [n, (t) => ({ after: 1 + k.indexOf(n) * 4e3, is: f(t) })])), 100); got.add(rows(eg)); }
      eq(got.size, 1, "six orders of arrival, one result"); const r = eg.N.rows(), q = p20(eg), last = r[r.length - 1];
      eq([q.v, q.n, q.bz, q.dp.toFixed(2), q.src, q.how, isFinite(q.tSwpc)], [400, 8, -5, "2.56", "DSCOVR", "eph", false], "the day's values stand, with their own monitor, and without the time that is the other values'"); eq([last.t - noon, last.v, last.src, isFinite(last.tSwpc)], [2 * MIN, 800, "DSCOVR", true], "a minute that only the last hour's file has: its own values, and the monitor its propagated time leads back to"); }
    { // the last hour's file follows another monitor than the day's
      const p = await see({ wind: day("DSCOVR"), mag: day("DSCOVR"), eph: places({ DSCOVR: [1500, true], ACE: [1400, false] }), hour: hour(1400, 400, 8, null, 2) }), r = p.N.rows().filter(q => q.t > noon); ok(r.length === 2 && r.every(q => q.src === "ACE" && near(q.arr - q.t, way(1400))), "its rows are carried from the place their own time tells, not from the day's monitor's");
      const u = await see({ wind: day("DSCOVR"), mag: day("DSCOVR"), eph: places({ DSCOVR: [1500, true] }), hour: hour(1300, 400, 8, null, 2) }), z = u.N.rows().filter(q => q.t > noon); ok(z.length === 2 && z.every(q => q.src === null && q.how === "swpc" && near(q.arr, q.tSwpc + (32 - nose) * RE / 400 * 1000)), "nobody's place: SWPC's own time, and no name"); }
    // ── the comments of December 30: speeds of two monitors, and a time that is another's ──
    const far = (q, x, v) => near(q.arr, q.t + (x * 1e3 / RE - q.rbs) * RE / v * 1000), change = (a, b, k = {}) => (t) => day((n) => (n > 60 ? "ACE" : "DSCOVR"))(t).map(r => ({ ...r, ...(r.source === "ACE" ? { proton_speed: a, proton_vx_gse: -a } : { proton_speed: b, proton_vx_gse: -b }), ...k })), both = places({ DSCOVR: [1500, true], ACE: [1400, false] });
    for (const [a, b] of [[400, 800], [800, 400]]) for (const gone of [[], [62, 63], [59], [58, 59]]) { // the monitor changes an hour ago, and the two measure different speeds; beside the change some minutes are missing
      const less = (f) => (t) => f(t).filter((_, i) => !gone.includes(i)), p = await see({ wind: less(change(a, b)), mag: less(day((n) => (n > 60 ? "ACE" : "DSCOVR"))), eph: both }, 1), r = p.N.minutes(), own = r.filter(q => isFinite(q.arr)), wrong = own.filter(q => !far(q, q.src === "ACE" ? 1400 : 1500, q.v) || q.lent);
      eq([r.length, wrong.length, own.length > 60], [120 - gone.length, 0, true], `from ${a} to ${b} km/s, without the minutes [${gone}]: each travels at the speed its own monitor measured`); }
    { // the plasma changes to the other monitor, the field stays: its own speed as long as there is one, then the other's, and that is said
      const p = await see({ wind: change(800, 400), mag: day("ACE"), eph: both }, 1), r = p.N.rows(), lone = p.N.minutes().filter(q => !isFinite(q.v)), last = p.N.newestRow(), T = noon - 60 * MIN;
      const j = r.filter(q => q.tB); ok(j.length > 40 && j.every(q => q.src === "DSCOVR" && q.srcB === "ACE" && !q.lent && (q.tB <= T + MIN ? !q.lentB : (q.lentB || {}).by === "DSCOVR")), "the field's speed: whose it is"); ok(lone.every(q => !isFinite(q.arr) || far(q, 1400, q.lent ? 400 : 800)), "and it is the one used");
      p.N.show("all", "x"); ok(last.tB && p.panel().includes(" ACE measured no speed in these minutes: DSCOVR's is used."), "the panel says so"); eq((p.panel().match(/measured no speed/g) || []).length, 1, "once"); }
    { const p = await see({ wind: day("ACE"), mag: day("ACE"), eph: both }, 1); p.N.show("all", "x"); ok(p.N.rows().every(q => !q.lent && !q.lentB) && !p.panel().includes("measured no speed"), "one monitor: nothing of it"); }
    // the numbers of the day's row agree with the last hour's, and its time leads back to DSCOVR, 1.5 million km away
    const tag = (d, n, place, x = 1500) => ({ wind: day(d, { proton_temperature: null }), mag: day(d), eph: place && places(place), hour: hour(x, 400, n) }), at20 = (p) => p.N.minutes().find(q => q.t === noon - 20 * MIN), told = (q) => [q.src, q.how, isFinite(q.tSwpc), isFinite(q.temp)], AC = { ACE: [1400, true] }, DS = { DSCOVR: [1500, true] };
    for (const [n, what] of [[8, "the same numbers"], [9, "another density"]]) { const got = new Set(); let q = null;
      for (const order of [0, 1, 2]) { const F = tag("ACE", n, DS), k = [["wind", "mag", "eph", "hour"], ["hour", "eph", "wind", "mag"], ["eph", "wind", "hour", "mag"]][order]; const p = await see(Object.fromEntries(Object.entries(F).map(([e, f]) => [e, (t) => ({ after: 1 + k.indexOf(e) * 4e3, is: f(t) })])), 100); q = at20(p); got.add(rows(p)); }
      eq([...told(q), q.n, got.size], ["DSCOVR", "eph", true, true, n, 1], `ACE has no position, ${what}: the last hour's minute as a whole, DSCOVR's, and never ACE's values at DSCOVR's time`); ok(far(q, 1500, 400), "carried from DSCOVR's place"); }
    eq(told(at20(await see(tag("ACE", 8, { ...AC, ...DS })))), ["ACE", "eph", false, false], "ACE has its position: it is carried from there, and has no time of DSCOVR's");
    eq(told(at20(await see(tag("ACE", 8, AC)))), ["ACE", "eph", false, false], "the time leads back to nobody's place, and not to ACE's: not given to it either");
    eq(told(at20(await see(tag("DSCOVR", 8, DS)))), ["DSCOVR", "eph", true, true], "the same monitor: the time is its own, and so is the temperature"); eq(told(at20(await see(tag("DSCOVR", 8, { DSCOVR: [1500, true], ACE: [1502, false] })))).slice(0, 3), ["DSCOVR", "eph", true], "also with another one beside it");
    eq(told(at20(await see(tag("ACE", 8, { ACE: [1502, false], DSCOVR: [1500, true] })))).slice(0, 3), ["ACE", "eph", true], "two at one place: the time fits either");
    { const q = at20(await see(tag("ACE", 8, null))); eq(told(q), ["ACE", "swpc", true, false], "no positions at all, nothing against it: SWPC's time carries it"); }
    { // the same without a V_x in the last hour's file: its speed tells where the time leads
      const blind = (f) => ({ ...f, hour: () => f.hour().map((r, i) => (i ? r.map((x, k) => (HEAD[k] === "vx" ? null : x)) : r)) });
      eq(told(at20(await see(blind(tag("ACE", 8, DS))))), ["DSCOVR", "eph", true, true], "no V_x, ACE has no position: DSCOVR's minute as a whole"); eq(told(at20(await see(blind(tag("ACE", 8, { ...AC, ...DS }))))), ["ACE", "eph", false, false], "no V_x, ACE has its position: no time of DSCOVR's"); }
    { // only the last hour's file, and no positions: two monitors without a name, and two minutes missing before the change
      const x = (a) => (a > 30 ? 1400 : 1500), v = (a) => (a > 30 ? 800 : 400), two = () => [HEAD, ...all.slice(0, 58).filter(a => a !== 32 && a !== 33).map(a => hour(x(a), v(a))()[a + 1])], p = await see({ wind: () => null, mag: () => null, eph: () => null, hour: two }), r = p.N.minutes().filter(q => isFinite(q.arr));
      eq([r.length, r.filter(q => q.src || q.lent || !near(q.arr, q.tSwpc + (32 - q.rbs) * RE / v((noon - q.t) / MIN) * 1000)).length], [56, 0], "no name: the place tells the two apart, and each travels at its own speed"); }
    // ── one row of times at Earth, whoever measured ── (three monitors in ten minutes, and one that comes back; the wind gets faster or slower with the change)
    const P4 = places({ ACE: [1400, false], DSCOVR: [1500, true], IMAP: [1600, false], SOLAR1: [1370, false] }), X4 = { ACE: 1400, DSCOVR: 1500, IMAP: 1600, SOLAR1: 1370 }, by = (who, v, skip = () => false) => { const f = (t) => day(who)(t).map((r, a) => ({ ...r, proton_speed: v(a), proton_vx_gse: -v(a) })).filter((_, a) => !skip(a)); return { wind: f, mag: f, eph: P4 }; };
    const course = (p) => { const r = p.N.rows(); return [r.every((q, i) => !i || q.t > r[i - 1].t), r.filter((q, i) => i && Math.abs(q.v - r[i - 1].v) > 100).length, p.N.minutes().every(q => !isFinite(q.arr) || (far(q, X4[q.src], q.v) && !q.lent))]; };
    for (const [who, what, cut] of [[(a) => (a > 62 ? "ACE" : a > 58 ? "DSCOVR" : a > 54 ? "IMAP" : "SOLAR1"), "three changes in ten minutes", 58], [(a) => (a <= 60 && a > 52 ? "DSCOVR" : "ACE"), "one that comes back", 52], [(a) => (a > 60 ? "DSCOVR" : "ACE"), "a nearer one", 60], [(a) => (a > 60 ? "ACE" : "DSCOVR"), "a farther one", 60]])
      for (const [a0, b0, w] of [[400, 800, "a shock"], [800, 400, "slower wind"], [450, 450, "steady wind"]]) eq(course(await see(by(who, (a) => (a > cut ? a0 : b0)), 1)), [true, a0 === b0 ? 0 : 1, true], `${what}, ${w}: at Earth in the order of measurement, one step of the speed, each from its own place at its own speed`);
    { const p = await see(by((a) => (a === 60 ? "DSCOVR" : "ACE"), (a) => (a === 60 ? 2400 : 400)), 1); eq(p.N.rows().length, 120, "one stray minute of another monitor takes no measured wind away"); }
    // ── each minute of the field once ──
    { // the case of the comment: plasma of ACE at the nose at 10 and 11 minutes, one field of DSCOVR half a minute after the first
      const t1 = noon - 40 * MIN, lone = (t) => [t1, t1 + MIN].map(q => ({ ...day("ACE")(t)[0], time_tag: iso(q) })), field = (t) => [{ ...day("DSCOVR")(t)[0], time_tag: iso(t1), bz_gsm: -20 }];
      for (const back of [false, true]) { const p = await see({ wind: (t) => (back ? lone(t).reverse() : lone(t)), mag: field, eph: places({ ACE: [1400, false], DSCOVR: [1412, true] }) }, 1), r = p.N.rows(), w = r.filter(q => isFinite(q.v)), f = w.filter(q => isFinite(q.bz));
        eq([w.length, f.length, f[0].t - t1, f[0].tB - t1, Math.round((w[0].arr + way(1412) - way(1400) - f[0].tB - way(1412)) / 1e3)], [2, 1, 0, 0, 0], "two minutes of plasma and one of the field, 30 s from both: one of them has it"); } }
    for (const [gone, what] of [[[70, 71, 72, 90], "four minutes missing"], [all.slice(50, 70), "20 missing"]]) {
      const less = (f) => (t) => f(t).filter((_, a) => !gone.includes(a)), one1 = await see({ wind: day("ACE"), mag: less(day("ACE")), eph: both }, 1), two = await see({ wind: day("ACE"), mag: less(day("DSCOVR")), eph: both }, 1), lack = (p) => p.N.rows().filter(q => isFinite(q.v) && !isFinite(q.bz) && q.t > noon - 110 * MIN && q.t < noon - 10 * MIN).length, used = two.N.rows().filter(q => q.tB).map(q => q.tB);
      eq([lack(one1), lack(two), used.length - new Set(used).size], [gone.length, gone.length, 0], `the field of another monitor with ${what}: as many minutes of plasma are without one as where the two are one monitor's`); }
    { // in uneven wind the minutes reach Earth in bunches: the nearest pair of all could go across another one, and two minutes of the field changed places
      const v = (a) => 480 + 70 * Math.sin(1.7 * a) + 50 * Math.sin(0.63 * a), of = (src, o) => all.map(a => ({ ...day(src)(noon)[a], proton_speed: v(a), proton_vx_gse: -v(a), ...o }));
      let turned = 0, twice = 0, pairs = 0;
      for (const x of [1350, 1375, 1390, 1412, 1450]) { const p = await see({ wind: () => of("ACE"), mag: () => of("DSCOVR"), eph: places({ ACE: [1400, false], DSCOVR: [x, true] }) }, 1), f = p.N.rows().filter(q => isFinite(q.arr) && isFinite(q.bz)).sort((a, b) => a.arr - b.arr).map(q => q.tB || q.t);
        turned += f.filter((t, i) => i && t < f[i - 1]).length; twice += f.length - new Set(f).size; pairs += p.N.rows().filter(q => q.tB).length; }
      eq([turned, twice, pairs > 150], [0, 0, true], `the field of another monitor in uneven wind: at Earth in the order of measurement, each minute once (${pairs} pairs)`); }
    { // the field turns southward, and of the ten minutes after it five are measured, every second one: an event needs six (js/now-rules.js, fronts)
      const T = noon - 30 * MIN, field = (t) => day("DSCOVR")(t).filter(r => { const k = (at(`${r.time_tag}Z`) - T) / MIN; return k < 0 || (k < 10 && k % 2 === 1); }).map(r => ({ ...r, bz_gsm: at(`${r.time_tag}Z`) < T ? 6 : -14 }));
      for (const [who, x] of [["ACE", 1400], ["DSCOVR", 1412]]) { const p = await see({ wind: day("ACE"), mag: (t) => field(t).map(r => ({ ...r, source: who })), eph: places({ ACE: [1400, false], DSCOVR: [1412, true] }) }, 1); eq(p.w.NowRules.fronts(p.N.rows(), noon).filter(f => f.t >= T).length, 0, `five measured minutes are no event, with the field of ${who}`); } }
  }
  // ───────────────────────── one minute twice in an answer (#35) ─────────────────────────
  { const T = Math.floor(noon / MIN) * MIN, of = (t, src, o) => ({ time_tag: iso(t), active: true, overall_quality: 0, source: src, proton_sample_size: 1, sample_size: 60, ...o });
    const W = (v, n, temp, vx = v === null ? null : -v) => ({ proton_speed: v, proton_vx_gse: vx, proton_density: n, proton_temperature: temp }), F = (bx, by, bz, bt) => ({ bx_gsm: bx, by_gsm: by, bz_gsm: bz, bt }), NOT = null;
    const around = (src, o) => [...Array(60)].map((_, a) => a).filter(a => a !== 20).map(a => of(T - a * MIN, src, o)), t20 = T - 20 * MIN, posn = (t) => ["SOLAR1", "ACE", "DSCOVR"].map((source, i) => ({ time_tag: iso(t), active: !i, source, x_gse: [1480, 1400, 1500][i] * 1e3 }));
    const plain = { wind: around("SOLAR1", W(380, 6, 1e5)), mag: around("SOLAR1", F(1, 2, -3, 5)) }, turns = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => turns(l.filter((_, k) => k !== i)).map(r => [x, ...r])));
    /** The minute twice: `list`: its rows in the one file, in every order, at the head, in the middle and at the end of it. → what the page makes of it, each result once. */
    const got = async (k, list, more = {}) => { const all = new Set(); for (const l of turns(list)) for (const cut of [0, 20, 59]) { const rows = [...plain[k].slice(0, cut), ...l.map(o => of(t20, "SOLAR1", o)), ...plain[k].slice(cut)], p = await page(noon, { ...Object.fromEntries(["wind", "mag"].map(n => [n, () => (n === k ? rows : plain[n])])), eph: posn, ...more }); p.open(); await p.go(100);
      const q = p.N.minutes().find(x => x.t === t20) || {}; all.add(JSON.stringify(k === "wind" ? [q.v, q.vx, q.n, q.temp, q.src] : [q.bx, q.by, q.bz, q.bt, q.srcB])); } return [...all].map(x => JSON.parse(x)); };
    const E = W(NOT, NOT, NOT), M = W(381.7, 7.17, 122865, -380.1);
    eq(await got("wind", [E, M]), [[381.7, -380.1, 7.17, 122865, "SOLAR1"]], "NOAA's two rows of 2026-12-29 03:44, one of them empty: the measured one, in either order");
    eq(await got("mag", [F(NOT, NOT, NOT, NOT), F(1, -2, -7, 8)]), [[1, -2, -7, 8, "SOLAR1"]], "the same of the field");
    eq([await got("wind", [M, M]), await got("wind", [E, M, E])], [[[381.7, -380.1, 7.17, 122865, "SOLAR1"]], [[381.7, -380.1, 7.17, 122865, "SOLAR1"]]], "equal ones are one"); eq(await got("wind", [E, E]), [[NOT, NOT, NOT, NOT, NOT]], "two empty ones are none");
    eq(await got("wind", [W(400, NOT, NOT), W(NOT, 8, 9e4), E]), [[400, -400, 8, 90000, "SOLAR1"]], "two that hold different quantities are one row together");
    eq(await got("wind", [W(400, NOT, NOT), W(500, 9, 9e4)]), [[500, -500, 9, 90000, "SOLAR1"]], "two speeds: the fuller row, and nothing of the other");
    eq(await got("wind", [W(500, 9, NOT), W(400, 9, NOT), W(400, NOT, 8e4)]), [[400, -400, 9, 80000, "SOLAR1"]], "two speeds, as full as each other: the lower one, with what agrees with it");
    eq(await got("wind", [{ ...W(400, 9, 9e4), proton_sample_size: 1 }, { ...W(500, 9, 9e4), proton_sample_size: 6 }]), [[500, -500, 9, 90000, "SOLAR1"]], "the one of more samples before that");
    eq(await got("mag", [F(1, 1, 4, 6), F(1, 1, -4, 6)]), [[1, 1, -4, 6, "SOLAR1"]], "two fields: the same rule"); eq(await got("mag", [F(1, 2, 4, 6), F(2, 1, -4, 6)]), [[1, 2, 4, 6, "SOLAR1"]], "from Bx on (the app has the same cases: NOAAIssuesTests)");
    eq(await got("wind", [{ ...W(700, 20, 3e5), source: "ACE" }, W(400, 9, NOT)]), [[400, -400, 9, NOT, "SOLAR1"]], "two monitors called active for one minute: that of the rest of the file, and nothing of the other's is put into it");
    eq(await got("wind", [{ ...W(700, 20, 3e5), source: "ACE" }, W(NOT, 9, NOT)]), [[700, -700, 20, 300000, "ACE"]], "but the one that has a speed, where only one has");
    eq(await got("wind", [{ ...W(700, 20, 3e5), overall_quality: 1 }, { ...W(600, 20, 3e5), active: false }, M]), [[381.7, -380.1, 7.17, 122865, "SOLAR1"]], "a flagged row and one that is not active count for nothing");
    { // the last hour's file
      const HEAD = ["time_tag", "speed", "density", "temperature", "bx", "by", "bz", "bt", "vx", "propagated_time_tag"], row = (t, v, n, bz, x = 1480) => [iso(t), v, n, 1e5, 0, 1, bz, 9, v === null ? null : -v, v === null ? null : iso(t + Math.floor((x * 1e3 - 32 * 6378.137) / v) * 1000)];
      const hourly = async (list) => { const all = new Set(); for (const l of turns(list)) { const p = await page(noon, { wind: () => null, mag: () => null, eph: posn, hour: () => [HEAD, ...l, ...[...Array(58)].map((_, a) => a).filter(a => a !== 20).map(a => row(T - a * MIN, 400, 8, -2))] }); p.open(); await p.go(100); const q = p.N.minutes().find(x => x.t === t20) || {}; all.add(JSON.stringify([q.v, q.n, q.bz, q.src, isFinite(q.tSwpc)])); } return [...all].map(x => JSON.parse(x)); };
      eq(await hourly([row(t20, 410, 9, -6), [iso(t20), ...Array(9).fill(null)]]), [[410, 9, -6, "SOLAR1", true]], "the last hour's file: an empty row takes nothing away"); eq(await hourly([row(t20, null, null, -6), [iso(t20), 410, 9, 1e5, null, null, null, null, -410, row(t20, 410)[9]]]), [[410, 9, -6, "SOLAR1", true]], "one with the field and one with the plasma: both");
      eq(await hourly([row(t20, 410, 9, -6), row(t20, 700, 9, 6, 1400)]), [[410, 9, -6, "SOLAR1", true]], "two that contradict each other: one as a whole, with its own time"); }
    { // a newer answer, within the hour
      const later = async (second) => { const p = await page(noon, { wind: (t, n) => [...(n ? [of(T + 30 * MIN, "SOLAR1", W(380, 6, 1e5)), second].filter(Boolean) : [of(t20, "SOLAR1", M)]), ...plain.wind], mag: () => plain.mag, eph: posn }); p.open(); await p.go(100); await p.go(75 * MIN); const q = p.N.minutes().find(x => x.t === t20) || {}; return [p.times("wind").length > 1, q.v, q.n]; };
      eq(await later(of(t20, "SOLAR1", W(390, 8, 1e5))), [true, 390, 8], "a newer answer replaces an older one"); eq(await later(of(t20, "SOLAR1", E)), [true, NOT, NOT], "also where NOAA has taken the values out"); eq(await later({ ...of(t20, "SOLAR1", M), overall_quality: 1 }), [true, NOT, NOT], "or has flagged them since");
      eq([await later(null), await later({ ...of(t20, "ACE", W(700, 20, 3e5)), overall_quality: 1 })], [[true, 381.7, 7.17], [true, 381.7, 7.17]], "a minute that it does not have, or has flagged for another monitor alone, stays"); }
  }
  // ───────────────────────── a minute that NOAA flags is a gap ─────────────────────────
  { const T = Math.floor(noon / MIN) * MIN, X1 = { SOLAR1: 1480, ACE: 1400 }, HEAD = ["time_tag", "speed", "density", "temperature", "bx", "by", "bz", "bt", "vx", "propagated_time_tag"], NOT = null, last = T + 5 * MIN;
    const base = { overall_quality: 0, active: true, source: "SOLAR1", proton_sample_size: 1, sample_size: 60, proton_speed: 400, proton_vx_gse: -400, proton_density: 6, proton_temperature: 1e5, bx_gsm: 1, by_gsm: 2, bz_gsm: -3, bt: 5 };
    /** The day's file up to `a` minutes before T: more(a, row): its rows for that minute, one where nothing is given. */
    const day = (more = () => NOT, to = 0) => Array.from({ length: 180 }, (_, i) => i + to).flatMap(a => { const q = { ...base, time_tag: iso(T - a * MIN) }; return [].concat(more(a, q) || q); });
    const hour = (more = () => NOT, to = 0) => [HEAD, ...Array.from({ length: 60 }, (_, i) => i + to).map(a => { const o = { v: 400, n: 6, bz: -3, by: 2, x: "SOLAR1", ...more(a) }; return [iso(T - a * MIN), o.v, o.n, 1e5, 1, o.by, o.bz, 5, -o.v, iso(T - a * MIN + Math.floor((X1[o.x] * 1e3 - 32 * 6371.2) / o.v) * 1000)]; })];
    const places = (t) => Object.keys(X1).map((source, i) => ({ time_tag: iso(t), active: !i, source, x_gse: X1[source] * 1e3 }));
    const bad = (from, to, o = {}) => (a, q) => (a >= from && a <= to ? { ...q, overall_quality: 1, ...o } : NOT), wild = (from, to, o) => (a) => (a >= from && a <= to ? o : NOT);
    const see = async (o, ms = 61e3) => { const p = await page(noon, { wind: () => day(), mag: () => day(), eph: places, hour: () => hour(), ...o }); p.open(); await p.go(ms); return p; }, val = (x) => (isFinite(x) && x !== undefined ? x : null);
    const at20 = (p, a = 20) => { const q = p.N.minutes().find(x => x.t === T - a * MIN) || {}; return [q.v, q.n, q.bz].map(val); }, late = (rows) => () => ({ after: 4500, is: rows() });
    const BADP = { v: 900, n: 40 }, BADF = { bz: 20 }, orders = [["the day's file first", (f) => f, 61e3], ["the last hour's first", late, 5e3]];
    for (const [what, when, ms] of orders) {
      { const p = await see({ wind: when(() => day(bad(20, 20, { proton_speed: 900, proton_density: 40 }))), mag: when(() => day()), hour: () => hour(wild(20, 20, BADP)) }, ms); eq([p.times("hour").length > 0, at20(p), at20(p, 19)], [true, [NOT, NOT, -3], [400, 6, -3]], `${what}: the plasma of a flagged minute is left out, its field stays`); }
      { const p = await see({ wind: when(() => day()), mag: when(() => day(bad(20, 20, { bz_gsm: 20, overall_quality: 2 }))), hour: () => hour(wild(20, 20, BADF)) }, ms); eq([p.times("hour").length > 0, at20(p), at20(p, 21)], [true, [400, 6, NOT], [400, 6, -3]], `${what}: and the other way round`); }
      { const flag = when(() => day(bad(20, 20))), p = await see({ wind: flag, mag: flag }, ms); eq([at20(p), p.N.rows().some(r => r.t === T - 20 * MIN)], [[NOT, NOT, NOT], false], `${what}: both flagged: there is no such minute`); }
      { const p = await see({ wind: when(() => day(bad(20, 20))), mag: when(() => day()), eph: () => NOT, hour: () => hour(wild(20, 20, BADP)) }, ms), q = p.N.rows().filter(r => r.t >= T - 23 * MIN && r.t <= T - 17 * MIN).map(r => Math.round((r.arr - r.t) / 6e4));
        eq([at20(p), q.length, new Set(q).size, p.N.rows().find(r => r.t === T - 20 * MIN).tSwpc], [[NOT, NOT, -3], 7, 1, NaN], `${what}: without the monitor's position the field does not go by the time that SWPC worked out from the flagged speed: ${q}`); }
      { const p = await see({ wind: when(() => day(bad(20, 20))), mag: when(() => day(bad(20, 20))), hour: () => hour(wild(20, 20, { v: 500, n: 9, bz: -8, x: "ACE" })) }, ms); eq(at20(p), [500, 9, -8], `${what}: another monitor's values for that minute are not what was flagged`); }
      { const two = (list) => (a, q) => (a === 20 ? list.map(o => ({ ...q, ...o })) : NOT), none = { proton_speed: NOT, proton_vx_gse: NOT, proton_density: NOT, proton_temperature: NOT }, flagged = { overall_quality: 1, proton_speed: 900 }, half = { proton_density: NOT, proton_temperature: NOT };
        for (const list of [[none, flagged], [flagged, none]]) eq(at20(await see({ wind: when(() => day(two(list))), mag: when(() => day()), hour: () => hour(wild(20, 20, BADP)) }, ms)), [NOT, NOT, -3], `${what}: twice in the day's file, flagged and empty: the flagged one's values do not come back by the last hour's`);
        for (const list of [[half, flagged], [flagged, half]]) eq(at20(await see({ wind: when(() => day(two(list))), mag: when(() => day()), hour: () => hour(wild(20, 20, { v: 400, n: 40 })) }, ms)), [400, NOT, -3], `${what}: flagged and measured without a density: none is added`); }
    }
    { // NOAA changes its mind: the day's file is asked for again after half an hour
      const newer = (first, then) => ({ wind: (t, n) => (n ? [{ ...base, time_tag: iso(last) }, ...day(then)] : day(first)), hour: () => hour(wild(20, 20, { v: 410, n: 7 })) });
      const p = await see(newer(bad(20, 20), undefined)); eq(at20(p)[0], NOT, "flagged"); await p.go(32 * MIN); eq([p.times("wind").length > 1, at20(p)], [true, [400, 6, -3]], "and no longer: it is measured again");
      const q = await see(newer(undefined, bad(20, 20))); eq(at20(q)[0], 400, "not flagged yet"); await q.go(32 * MIN); eq(at20(q), [NOT, NOT, -3], "and since: neither file's value stays");
      const o = await see({ wind: (t, n) => (n ? day(undefined, 10) : day(bad(20, 20))), hour: () => hour() }); await o.go(32 * MIN); eq(at20(o)[0], NOT, "an older copy of the file, in which it was not flagged yet, takes the flag away no more than a value");
    }
    { // what is made of the wind: no mean, no event and no arrival has a flagged minute in it; a long stretch is a gap that is said
      const p = await see({ wind: () => day(bad(40, 110, { proton_density: 60 })), mag: () => day(bad(40, 110, { bz_gsm: -30 })), hour: () => hour(wild(40, 59, { n: 60, bz: -30 })) });
      eq([p.w.NowRules.fronts(p.N.rows(), noon).length, p.N.rows().filter(r => r.n > 6 || r.bz < -3).length, p.said("np-warn")], [0, 0, "No measured wind has reached Earth since 12:37 UTC: the boundaries hold that sample."], "seventy flagged minutes of a storm, the last ones in the last hour's file too");
      const s = await see({ wind: () => day(bad(0, 25, { proton_density: 60 })), mag: () => day(bad(0, 25)), hour: () => hour(wild(0, 25, { n: 60 })) });
      eq([s.N.newestRow().t, s.N.minutes().filter(r => r.t > T - 26 * MIN).length], [T - 26 * MIN, 0], "the newest minute is the newest one that counts");
    }
  }
  { // the last day's list and the row of the satellites say the same of a storm with a gap of two hours (#34)
    const day = (skip) => (t) => Array.from({ length: 1440 }, (_, i) => 1440 - i).filter(a => !skip(a)).map(a => { const s = a <= 600 && a > 200; return { time_tag: iso(Math.floor(t / MIN) * MIN - a * MIN), active: true, overall_quality: 0, source: "Test", proton_speed: 700, proton_vx_gse: -700, proton_density: s ? 30 : 4, proton_temperature: 1e5, bx_gsm: 0, by_gsm: 0, bz_gsm: s ? -20 : 2, bt: 20 }; });
    const event = async (skip) => { const p = await page(noon, { wind: day(skip), mag: day(skip), eph: (t) => Array.from({ length: 26 }, (_, h) => eph(t - h * H)[0]) }); p.open(); await p.go(200); const m = p.w.NowState.read({ N: p.N, sun: null, CME: null, t: p.clock() }), e = m.events.find(q => q.kind === "mp"), first = p.N.rows().find(r => r.dp > 20); return [e && e.text, !!e && e.t === first.arr, m.standoff > m.geo]; };
    eq(await event(() => false), ["Magnetopause inside geosynchronous orbit for 6 h 39 min", true, true], "every minute there"); eq(await event((a) => a <= 420 && a > 300), ["Magnetopause inside geosynchronous orbit for at least 2 h 59 min", true, true], "two hours missing: the longer side of the gap, and its own first minute");
    // half an hour missing at L1, and faster wind after it: at Earth the two sides lie closer together than that (#34, the comment of December 30)
    const fast = (skip) => (t) => day(skip)(t).map(r => { const a = (Math.floor(t / MIN) * MIN - at(`${r.time_tag}Z`)) / MIN, v = a <= 400 ? 2400 : 700; return { ...r, proton_speed: v, proton_vx_gse: -v, ...(a <= 200 ? { proton_density: 0.3 } : {}) }; }), storm = async (skip) => { const p = await page(noon, { wind: fast(skip), mag: fast(skip), eph: (t) => Array.from({ length: 26 }, (_, h) => eph(t - h * H)[0]) }); p.open(); await p.go(200); const m = p.w.NowState.read({ N: p.N, sun: null, CME: null, t: p.clock() }), e = m.events.find(q => q.kind === "mp"), r = p.N.rows(), k = r.findIndex(q => q.v > 2000); return [e && e.text, r[k].arr - r[k - 1].arr < 5 * MIN]; };
    eq(await storm(() => false), ["Magnetopause inside geosynchronous orbit for 6 h 16 min", true], "faster wind behind, every minute measured: one event"); eq(await storm((a) => a <= 425 && a > 400), ["Magnetopause inside geosynchronous orbit for at least 3 h 19 min", true], "26 minutes from one to the next, 3 at Earth: the longer side");
    // the monitor changes in the storm, to a nearer one, and the wind gets twice as fast with it
    const X = { DSCOVR: 1.5e6, ACE: 1.4e6 }, change = async (skip) => { const f = (t) => day(skip)(t).map(r => { const near = Math.floor(t / MIN) * MIN - at(`${r.time_tag}Z`) <= 400 * MIN, v = near ? 1000 : 500; return { ...r, source: near ? "ACE" : "DSCOVR", proton_speed: v, proton_vx_gse: -v }; }), p = await page(noon, { wind: f, mag: f, eph: (t) => Object.keys(X).flatMap(source => Array.from({ length: 26 }, (_, h) => ({ time_tag: iso(t - h * H), active: true, x_gse: X[source], source }))) }); p.open(); await p.go(200); const e = p.w.NowState.read({ N: p.N, sun: null, CME: null, t: p.clock() }).events.find(q => q.kind === "mp"); return e && e.text.replace(/.*orbit for /, ""); };
    eq([await change(() => false), await change((a) => a <= 404 && a > 400), await change((a) => a <= 405 && a > 400)], ["6 h 14 min", "6 h 14 min", "at least 3 h 19 min"], "another monitor in the storm: one event, also with four minutes missing; with five the longer side, whole"); }
  { // one estimate refused in a storm, with an older one held: it is asked for again before that one is too old
    let n = 0; const p = await page(noon, { ...SUN, block: () => [block(B0 - 3 * H, 2)], est: (t) => (++n === 3 ? null : one(t - MIN, 6)) }), seen = new Set(); p.open(); for (let s = 20; s <= 2400; s += 20) { await p.go(s * 1e3); seen.add(p.kp()); }
    eq([[...seen], n > 5], [["6 NOAA's estimated Kp since 12:00 UTC"], true], "Kp 6 stands all the time");
  }
  { // what is missing is called by its name, in every place
    const all = Array.from({ length: 360 }, (_, i) => i + 1), W = "Real-time solar wind (NOAA SWPC RTSW)", from10 = (f) => (t) => f(t).map(r => (at(`${r.time_tag}Z`) < at("2026-12-25T10:00:00Z") ? { ...r, ...REAL } : r)), REAL = { proton_speed: 500, proton_vx_gse: -500, proton_density: 16 };
    const V = { proton_speed: null, proton_vx_gse: null }, N0 = { proton_density: null }, full = { wind: wind(all), mag: wind(all), eph };
    const look = async (o) => { const p = await page(noon, { ...full, ...o }); p.open(); await p.go(200); return { p, says: [p.said("np-nowind"), p.said("np-for"), p.list.get(W)], view: (p.N.assumed(p.clock()) || {}).line || null, rows: p.rows(), warn: (p.panel().match(/class="np-warn">[^<]*/g) || []).map(x => x.slice(16)) }; };
    const HERE = "500 km/s, B_z −12 nT | now at Earth, measured at L1 at 12:45 UTC", WAY = "Measured at L1, reaching Earth in the next 44 min";
    { const a = await look({}); eq([a.says, a.view, a.rows, a.warn], [[null, null, "ok"], null, [HERE, "inside the magnetosphere | model magnetopause at 6.9 R_E, these satellites at 6.6", WAY, null], []], "nothing is missing"); }
    const noN = "The solar wind's density is missing: the boundaries are drawn for 2 nPa.";
    for (const [f, what] of [[wind(all, N0), "the density, all day"], [from10(wind(all, N0)), "the density, for the last hours"]]) { const a = await look({ wind: f }); eq([a.says, a.view, a.rows[0], a.rows[1], a.rows[3], a.warn], [[noN, "for an assumed 2 nPa", "density missing"], noN, HERE, "not known without the wind's density", null, []], `${what}: the wind is timed without it, and its B_z counts`); ok(/^Measured at L1, reaching Earth in the next 4[34] min$/.test(a.rows[2]), `the strip: ${a.rows[2]}`); }
    { const a = await look({ wind: wind(all, N0), mag: wind(all, { bz_gsm: null, bt: null }) }); eq([a.says[0], a.view], Array(2).fill("The solar wind's density and Bz are missing: the boundaries are drawn for 2 nPa and Bz 0."), "the density and Bz"); }
    const noV = "The solar wind's speed is missing. Without it the wind cannot be timed to Earth. The boundaries are drawn for 2 nPa and Bz 0.", FIELD = "— km/s, B_z −12 nT | at L1 at 13:29 UTC. Its speed is missing, so when it reaches Earth is not known";
    for (const [f, what] of [[wind(all, V), "the speed"], [wind(all, { ...V, ...N0 }), "speed and density"], [() => [], "an empty file of the wind"]]) { const a = await look({ wind: f }); eq([a.says, a.view, a.rows, a.warn], [[noV, "for an assumed 2 nPa and Bz 0", "speed missing"], noV, [FIELD, "not known without the wind's speed", "Next hour", "no wind speed from L1"], []], `${what}: not the monitor's position, which is there`); eq(a.p.list.get("Position of the L1 monitor (NOAA SWPC)"), "ok", "as the list says"); }
    { const a = await look({ wind: from10(wind(all, V)) }), line = "The solar wind's speed is missing: the boundaries are drawn for 2 nPa."; eq([a.says, a.view, a.rows, a.warn], [[line, "for an assumed 2 nPa", "speed missing"], line, [FIELD, "not known without the wind's speed", "Next hour", "no wind speed from L1"], ["No measured wind has reached Earth since 11:16 UTC."]], "the speed, for the last hours: L1 is not called silent, and no pressure is said to be held"); }
    { const a = await look({ wind: wind(all, N0), eph: () => null }); eq([a.says[2], a.rows[0], a.rows[3]], ["position missing", "500 km/s, B_z −12 nT | at L1 at 13:29 UTC. When it reaches Earth is not known", "wind from L1 not timed"], "the position where it is the position"); }
    // none has arrived, or none since a gap at L1, and what is measured now is on its way
    const ahead = all.filter(a => a <= 10), gap = all.filter(a => a <= 15 || a > 150), stop = all.filter(a => a > 40);
    { const a = await look({ wind: wind(ahead), mag: wind(ahead) }); eq([a.rows, a.says[2]], [["500 km/s, B_z −12 nT | at L1 at 13:29 UTC. The first of it reaches Earth about 14:05 UTC", "not known until the wind arrives", WAY, null], "on its way"], "all of it on its way: the strip does not say that there is none"); }
    { const a = await look({ wind: wind(gap), mag: wind(gap) }); eq([a.rows, a.warn], [["500 km/s, B_z −12 nT | at L1 at 13:29 UTC. The first of it reaches Earth about 14:00 UTC", "not known now | model magnetopause at 6.9 R_E for the last wind measured (!)", WAY, null], ["No measured wind has reached Earth since 11:44 UTC: the boundaries hold that sample."]], "after a gap: a minute-old wind is not called old"); }
    { const a = await look({ wind: wind(stop), mag: wind(stop) }); eq([a.rows[0], a.rows.slice(2)], ["old data | the last minute from L1 is 41 min old (!)", ["Next hour", "no wind since 12:49 UTC"]], "wind that has stopped at L1 is"); }
  }
  { // the reader at another time: the panel speaks of the present, and says so
    const p = await page(noon, { wind: wind([10, 1]), mag: wind([10, 1]), eph, est: (t) => one(t - MIN, 7) }); p.open(); await p.go(100); const note = () => /<p class="np-n">Positions are[^<]*<\/p>/.exec(p.panel())[0].replace(/<[^>]+>/g, "");
    ok(note().includes(" Field lines and the oval use Kp 7.00 (NOAA's estimated Kp since 12:00 UTC)."), `at the present: ${note()}`); p.move(true); ok(note().includes(" The present's field lines and the oval use Kp 7.00 ("), `at another time, at once: ${note()}`);
    ok(/ The present's boundaries are drawn for 2 nPa and Bz 0\.$/.test(p.said("np-nowind")), `the wind's: ${p.said("np-nowind")}`); p.move(false); ok(/ Field lines and the oval use /.test(note()) && / The boundaries are drawn for/.test(p.said("np-nowind")), "and back");
    const q = await page(noon, {}); q.open(); await q.go(200); q.move(true); eq([q.said("np-assumed"), q.said("np-nowind")], ["The present's field lines and the oval are drawn for an assumed Kp 2.", "No real-time solar wind: the present's boundaries are drawn for Helios's default (2 nPa, Bz 0)."], "without Kp and wind too");
    const h = await page(noon, { ...SUN, wind: wind([100]), mag: wind([100]) }); h.open(); await h.go(100); h.move(true); ok(h.panel().includes("UTC: the present's boundaries hold that sample."), "and a sample that is held");
  }
  { // the view reads the wind by the same rule (js/hsoview.js, realTimeWinds)
    const src = read("hsoview.js"), from = src.indexOf("  function realTimeWinds(om) {"), code = src.slice(from, src.indexOf("\n  }\n", from) + 5), winds = new Function(`${code}\nreturn realTimeWinds;`)();
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let n = 0, bad = 0, eg = "";
    for (let k = 0; k < 12; k++) {
      const gaps = wind(Array.from({ length: 220 }, (_, i) => i).filter(() => rnd() > 0.35)), hole = (rows, keys) => rows.map(r => ({ ...r, proton_speed: 350 + 300 * rnd(), ...Object.fromEntries(keys.filter(() => rnd() < 0.3).map(q => [q, null])) }));
      const p = await page(noon, { wind: (t) => hole(gaps(t), ["proton_speed", "proton_density"]), mag: (t) => hole(gaps(t), ["bz_gsm", "bt"]), eph }); p.open(); await p.go(100);
      const v = winds(p.wind), T0 = p.N.rows()[0].arr - p.wind.t[0] * 1000;
      for (let t = noon - 4 * H; t < noon + 2 * H; t += 97e3) { const a = p.N.atNose(t), b = v.at((t - T0) / 1000), is = (o) => ["v", "n", "bz", "bt"].map(q => o[q] ?? NaN), A = is(a || {}), B = is(b); n++; if (A.some((x, i) => (isFinite(x) ? !(Math.abs(x - B[i]) < 0.01) : isFinite(B[i])))) { bad++; eg = eg || `${iso(t)}: ${A} and ${B}`; } }
      ok(p.N.rows().every(r => { const b = v.at((r.arr - T0) / 1000 - 31); return !isFinite(b.t) || b.t - 30 <= (r.arr - T0) / 1000 - 1; }), "none before its arrival");
    }
    ok(n > 2000 && !bad, `the panel and the view take the same minute: ${bad} of ${n} differ ${eg}`);
  }
  console.log(`${passes} checks passed, ${fails} failed`); process.exitCode = fails ? 1 : 0;
})();

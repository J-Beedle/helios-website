#!/usr/bin/env node
/* The LEO view goes by the UTC day and minute on show, not by the moment loaded (js/hso-live.js: S.stationsOn, S.ovalAt;
 * js/hsoview.js: the station marks, the legend, the hover card, the oval):
 *   - a day's stations come from the site table, the cameras in service that day and that day's keogram listings, asked for
 *     through LeoSkyData's gate, once each for a day long over; until a listing is in the sites are not filtered by it;
 *   - a listing that fails is asked for again after 30 s and not before, then 60 s, … at most 5 min, never during a rest
 *     UCalgary asked for, and only while that day is on show; the listings that came are kept; an empty one is an answer;
 *   - a day's keograms are posted while it goes on: until 3 h after its end the cameras that had one the day before stay, and
 *     its listings are asked for again every 21 min, until 36 h after its end. In real time no station goes at 00 UT;
 *   - with sky pictures on, a mark is filled when a picture of a camera there is in the mosaic on show, and the Aurora card's
 *     key says so;
 *   - AL is the mean from 30 minutes before the minute through 29 after, of at least 30 minutes, from HRO2, else from HRO
 *     alone; Kp is that of the three-hour block the minute is in; one UTC minute gives one oval by any route.
 *   - archives that answer nothing, or late, do not keep the view shut: it opens 1.5 s after the page at the latest; a request
 *     CDAWeb sits on is asked again, a slow download is not taken for silence, and what comes late joins the open view.
 * The page's own scripts run here on a clock of their own, with made-up answers from the archives: nothing leaves this
 * machine. Only the sky model and its GPU drawing are stood in for.
 * Run: node tools/stations_check.js      (exit status 1 on any failure; a few seconds)
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const TOP = path.join(__dirname, "..");
let fails = 0, passes = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
function eq(v, ref, what) { ok(v === ref, `${what}: ${JSON.stringify(v)} vs ${JSON.stringify(ref)}`); }
const MIN = 60e3, HOUR = 3600e3, DAY = 864e5;
const dayOf = (ms) => Math.floor(ms / DAY) * DAY;

// ───────────────────────── the page, on a clock of its own ─────────────────────────
const SITES = JSON.parse(fs.readFileSync(path.join(TOP, "assets/data/live/asi-sites.json"), "utf8"));
// (Math as a local: looked up through the context it took nine tenths of the run)
const SCRIPTS = ["stage-wait", "igrf14", "now-rules", "skymosaic", "leo-sky-data", "leo-sky", "keogram", "omni", "scene-paths", "hsoview", "hso-live"]
  .map(n => new vm.Script(`(function (Math) {${fs.readFileSync(path.join(TOP, `js/${n}.js`), "utf8")}\n})(Math);`, { filename: `js/${n}.js` }));
/** Dates, timers and frames for a page. pass(ms) moves the clock from timer to timer and lets the promises settle; asleep(ms): the clock
 *  goes on and the timers stand still, as while the computer sleeps. */
function makeClock(now) {
  let n = 0;
  const due = new Map(), add = (f, ms, every) => { due.set(++n, { at: now + Math.max(0, +ms || 0), f, every }); return n; };
  const settle = async () => { for (let k = 0; k < 12; k++) await new Promise(r => setImmediate(r)); };
  return {
    now: () => now, settle, add, drop: (k) => { due.delete(k); }, asleep(ms) { now += ms; for (const x of due.values()) x.at += ms; },
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } },
    async pass(ms) {
      const end = now + ms;
      await settle();
      for (;;) {
        let next = null;
        for (const [k, x] of due) if (x.at <= end && (!next || x.at < next[1].at)) next = [k, x];
        if (!next) break;
        now = Math.max(now, next[1].at);
        if (next[1].every) next[1].at = now + next[1].every; else due.delete(next[0]);
        next[1].f();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}
const SLOW = { clock: null };                                // the clock of the page opened last, for an answer sent bit by bit
/** A page element that takes what the view does to it, keeps its handlers (fire) and, for a canvas, the lines stroked and
 *  the words written. */
function element() {
  const on = {}, names = new Set(), strokes = [], texts = [];
  let line = [];
  const ctx = new Proxy({ measureText: (s) => ({ width: 5 * String(s).length }), beginPath: () => { line = []; },
    moveTo: (x, y) => { line.push([x, y]); }, lineTo: (x, y) => { line.push([x, y]); }, stroke: () => { strokes.push({ style: ctx.strokeStyle, line }); },
    fillText: (s) => { texts.push(String(s)); },
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }),
    createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  return { style: {}, dataset: {}, hidden: false, innerHTML: "", textContent: "", title: "", width: 0, height: 0, clientWidth: 900, clientHeight: 700, offsetWidth: 200, offsetHeight: 100,
    classList: { add: (c) => names.add(c), remove: (c) => names.delete(c), contains: (c) => names.has(c), toggle: (c, v) => { if (v ?? !names.has(c)) names.add(c); else names.delete(c); } },
    addEventListener: (t, f) => { (on[t] = on[t] || []).push(f); }, fire: (t, e) => { for (const f of on[t] || []) f(e); }, strokes, texts,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 700 }), getContext: () => ctx, querySelector: () => null, querySelectorAll: () => [],
    appendChild() {}, append() {}, after() {}, setAttribute() {}, setPointerCapture() {}, contains: () => false };
}
const NET_OF = { THEMIS_ASI_DAILY_KEOGRAM_JPG: "themis", REGO_DAILY_KEOGRAM_JPG: "rego", TREX_RGB_DAILY_KEOGRAM: "trexRGB", SMILE_ASI_DAILY_KEOGRAM: "smile" };
const file = (day, code, net) => `https://data.phys.ucalgary.ca/x/${day.replace(/-/g, "")}__${code}_${net}-01_keogram.jpg`;
/**
 * The app's page opened on `t`, on 2026-12-21 at 12:00 UT or at `now`. Its archives: `listing(net, "2024-05-11", k, at)` answers
 * UCalgary's daily-keogram listing the k-th time it is asked for (0, 1, …), at the time `at`: the codes of the sites in it, or
 * { status, headers }, in `slow(net)` ms, or "silent" (no answer, until the page gives up); `hapi(id)` answers CDAWeb:
 * [[ms, value], …] or null; `cdaweb(id, k)`, if given, takes its place the k-th time a dataset is asked for: a Response, null for the
 * usual answer, or "silent"; `sscweb(ids)`, if given, answers SSCWeb: { id: [[ms, [x, y, z] km], …] } after `sscAfter` ms. Everything else answers "no data".
 * live: the present: { now: NOAA's Kp that counts, { kp, src } or null; at(ms), if given: that of a minute; why: what the page says where there is none; wait: a promise in place
 *     of its files' answers }.
 * → { win, clock, S (the scene, once it is ready), T0, asks: every keogram listing asked for, most: the most in flight,
 *     cda: the CDAWeb datasets asked for, want: the same with the first parameter of each request, told: how often the page said the stations changed }.
 */
async function open(t, { listing = () => [], slow = () => 200, hapi = () => null, cdaweb = null, sscweb = null, sscAfter = 200, hash = "", live = null, now = Date.UTC(2026, 11, 21, 12) } = {}) {
  const at = Date.parse(t), clock = makeClock(live ? at : now), on = {}, frames = [];
  SLOW.clock = clock;
  const page = { clock, S: null, T0: at - 2 * HOUR, asks: [], most: 0, cda: [], want: [], sets: [], told: 0, frames };
  let flying = 0;
  const answer = async (url) => {
    if (/asi-sites\.json$/.test(url)) return new Response(JSON.stringify(SITES));
    if (/stars\.bin$/.test(url)) return new Response(new Uint8Array(10));
    if (/^assets\//.test(url)) return new Response("{}");
    const u = /name=([A-Z_]+)&start=(\d{4}-\d\d-\d\d)/.exec(url), net = u && NET_OF[u[1]];
    if (u) page.sets.push(u[1]);
    if (/ucalgary/.test(url) && net) {
      const k = page.asks.filter(x => x.net === net && x.day === u[2]).length, a = listing(net, u[2], k, clock.now()), rec = { net, day: u[2], at: clock.now(), end: null };
      page.asks.push(rec); page.most = Math.max(page.most, ++flying);
      await new Promise(r => (a === "silent" ? 0 : clock.add(r, slow(net))));
      flying--; rec.end = clock.now();
      return Array.isArray(a) ? new Response(JSON.stringify({ urls: a.map(c => file(u[2], c, net)) })) : new Response("", a);
    }
    if (/ucalgary.*\/busy/.test(url)) return new Response("", { status: 429, headers: { "Retry-After": "100" } });
    if (/\/hapi\/data/.test(url)) {
      const q = new URL(url).searchParams, id = q.get("id"), rows = hapi(id), a = Date.parse(q.get("time.min")), b = Date.parse(q.get("time.max"));
      const own = cdaweb && cdaweb(id, page.cda.filter(x => x === id).length);
      page.cda.push(id); page.want.push(`${id} ${(q.get("parameters") || "").split(",")[0]}`);
      if (own === "silent") await new Promise(() => {});
      if (own) return own;
      if (rows) return new Response(rows.filter(r => r[0] >= a && r[0] < b).map(r => `${new Date(r[0]).toISOString().replace(".000", "")},${r[1]}\n`).join("") || " ");
    }
    const craft = sscweb && /\/locations\/([^/]+)\//.exec(url);
    if (craft) {
      await new Promise(r => clock.add(r, sscAfter));
      const col = (rows, c) => ["", rows.map(r => r[1][c])], got = sscweb(craft[1].split(","));
      return new Response(JSON.stringify(["", { Result: ["", { Data: ["", Object.entries(got).map(([Id, rows]) => ["", { Id, Time: ["", rows.map(r => ["", new Date(r[0]).toISOString()])], Coordinates: ["", [["", { X: col(rows, 0), Y: col(rows, 1), Z: col(rows, 2) }]]] }])] }] }]));
    }
    return new Response("", { status: 404 });
  };
  const win = {
    location: { search: `?t=${live ? "now" : t}`, hash, href: "" }, document: { body: { dataset: {}, classList: { contains: () => false } }, createElement: element, getElementById: () => null, addEventListener() {}, visibilityState: "visible" },
    addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); }, removeEventListener() {}, dispatchEvent: (e) => { if (e.type === "hso-stations") page.told++; for (const f of on[e.type] || []) f(e); return true; },
    fetch: (url, init) => new Promise((res, rej) => { if (init && init.signal) init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))); answer(String(url)).then(res, rej); }), Date: clock.Date, setTimeout: clock.add, clearTimeout: clock.drop, setInterval: (f, ms) => clock.add(f, ms, ms), clearInterval: clock.drop,
    requestAnimationFrame: (f) => { frames.push(f); }, performance: { now: () => clock.now() }, screen: { width: 1440, height: 900 }, navigator: { deviceMemory: 8 }, devicePixelRatio: 1,
    localStorage: { getItem: () => null, setItem() {} }, Image: class {}, ResizeObserver: class { observe() {} }, console: { log() {}, info() {}, warn() {} },
    ...Object.fromEntries(["Event", "CustomEvent", "URL", "URLSearchParams", "Response", "Blob", "AbortController", "AbortSignal", "DOMException", "TextDecoder", "TextEncoder"].map(k => [k, globalThis[k]])),
    ...(live ? { HSO_NOW: { at, kp: () => live.wait || Promise.resolve({}), kpNow: () => live.now, kpAt: live.at || (() => live.now), kpMissing: () => live.why, wind: async () => ({ t: [], cols: {} }) } } : {}),
  };
  win.window = win.globalThis = win;
  vm.createContext(win);
  for (const s of SCRIPTS) s.runInContext(win);
  page.win = win;
  win.HSO_SOURCE.scene().then(([S]) => { page.S = S; page.ready = clock.now(); }, (e) => { page.failed = e; });
  return page;
}
/** The page `ms` after its address was opened, or once its scene is ready where that takes longer. */
async function opened(t, answers, ms = 5000) {
  const p = await open(t, answers);
  await p.clock.pass(ms);
  for (let k = 0; k < 100 && !p.S && !p.failed; k++) await p.clock.pass(1000);
  if (!p.S) throw new Error(`the scene of ${t} did not open: ${p.failed ? p.failed.stack : "still waiting"}`);
  return p;
}
// (a scene from before these had one day's stations and one oval, the moment loaded's)
const stationsOn = (p, ms) => (p.S.stationsOn ? p.S.stationsOn(dayOf(ms)) : { day: p.S.asiDay, list: p.S.asi, listed: p.S.asiListed, nets: p.S.asiNets, keoLists: p.S.keoLists });
const ovalAt = (p, ms) => (p.S.ovalAt ? p.S.ovalAt(ms) : { al: p.S.al, kp: p.S.kp, from: p.S.al == null ? null : "HRO2", kpFrom: p.S.kpSrc });
/** What the page's loading list says of the listings: "loading", "ok", "none" (no data) or "error". */
const loading = (p) => (p.win.HSO_SOURCE.tasks().find(x => /keograms/.test(x[0])) || [])[1];
const codes = (st) => st.list.map(s => s.code).sort().join();
/** The sites with a camera in service in a month (202312), by the table. */
const inService = (ym) => SITES.filter(s => s.cams.some(c => ym >= c[1] && ym <= c[2])).map(s => s.code).sort().join();
/** One subject's checks; one that throws fails, and the rest are still made. */
async function part(what, f) { if (what) console.log(what); try { await f(); } catch (e) { ok(false, `${what || "…"}: threw ${e && e.message}`); } }
const asksFor = (p, day, net) => p.asks.filter(x => x.day === day && (!net || x.net === net));

/** The key of the marks as js/hso.js writes it into the Aurora card: two dots, each with its words. */
const CARD_KEY = /<p class="ac-marks"><span><i class="ac-mk on"><\/i>([^<]+)<\/span><span><i class="ac-mk off"><\/i>([^<]+)<\/span><\/p>/.exec(fs.readFileSync(path.join(TOP, "js/hso.js"), "utf8"));
/** The LEO view on a page's scene. `pics(u)`: the pictures in the mosaic when the model is updated with u: [[net, site], …];
 *  drawn: false where the GPU cannot draw them.
 *  → { v, cv (the canvas), marks(), filled(), info(): the Aurora card's lines, key(): its key of the marks, card(code): the text on
 *      a station's hover card, at(ms): the time on show moved there and drawn, draw(), updates: what the model was given }. */
function leoView(p, { pics = () => [], sky = true, drawn = true, feet = null } = {}) {
  const w = p.win, updates = [], opened = [], cv = element(), card = element(), key = (CARD_KEY || []).slice(1).map(s => ({ lastChild: { textContent: s } }));
  const root = Object.assign(element(), { querySelector: (s) => ({ canvas: cv, ".hso-card": card, ".hso-toast": element() }[s] || null), querySelectorAll: (s) => (s === ".ac-marks span" ? key : []) });
  w.LeoSky.create = () => ({ note: () => null, conditionOf: () => null, stats: () => ({}), update: (u) => {
    updates.push(u);
    const cams = pics(u).map(([network, site]) => ({ network, site }));
    return { mosaic: { cams, summary: {} }, cams: [], line: u.line, captions: { sky: "" }, tables: null };
  } });
  w.LeoSkyGL = { create: () => ({ draw: () => (drawn ? element() : null) }) };
  const v = w.HSOView({ root, S: p.S, stars: new ArrayBuffer(10), orbit: { t: [], r: [] }, omni: { t: [], v: [], n: [], bz: [], by: [], b: [] }, sun: null, sky, epochMs: (s) => p.T0 + s * 1000,
                        clock: () => "", stamp: () => "", onStation(...a) { opened.push(a); }, ...(feet ? { feet: { epoch: (s) => p.T0 + s * 1000, worker: "" } } : {}) });
  const draw = () => { v.redraw(); for (let k = 0; k < 3 && p.frames.length; k++) for (const f of p.frames.splice(0)) f(p.clock.now()); };
  v.setRung("leo"); v.setView("auroraCard", true);
  const marks = () => v.stationMarks, filled = () => marks().filter(m => m.imaging).map(m => m.code).sort().join();
  const cardOf = (code) => {
    const m = marks().find(x => x.code === code);
    if (!m) return null;
    cv.fire("pointermove", { clientX: m.x, clientY: m.y, pointerType: "mouse" });
    return card.innerHTML.replace(/<\/p>/g, "\n").replace(/<[^>]+>/g, "").trim();
  };
  return { v, marks, filled, draw, updates, opened, cv, card: cardOf, info: () => v.auroraInfo(), key: () => key.map(s => s.lastChild.textContent).join(" | "), at(ms) { v.setTime((ms - p.T0) / 1000); draw(); return this; } };
}

(async () => {
  const D17 = Date.UTC(2023, 11, 17), D18 = D17 + DAY, NIGHT = "2023-12-17T23:00:00Z";
  // December 2023: THEMIS, REGO and TREx RGB run, SMILE does not yet
  const LISTS = { "2023-12-17": { themis: ["atha", "fsmi", "gill", "rank"], rego: ["rank"], trexRGB: ["atha"] }, "2023-12-18": { themis: ["atha", "snkq", "tpas"], rego: ["gill"], trexRGB: ["gill", "luck"] } };
  const listed = (net, day) => (LISTS[day] && LISTS[day][net]) || [];

  await part("the first load: the listings go through the gate, and the page does not wait for them", async () => {
    const p = await opened("2024-05-11T06:00:00Z", { listing: () => ["atha", "fsmi"], slow: () => 700 });
    ok(p.most <= 3, `at most 3 listings in flight (${p.most})`);
    ok(p.asks.every(x => p.asks.filter(y => y.at >= x.at && y.at < x.at + 1000).length <= 3), "at most 3 started in any second");
    const st = stationsOn(p, Date.UTC(2024, 4, 11, 6));
    eq(codes(st), "atha,fsmi", "the day's stations");
    ok(st.nets.join() === "themis,rego,trexRGB" && st.nets.every(n => st.listed[n] && st.keoLists[n].atha), "the networks in service that day, each with its listing");
    eq(p.asks.filter(x => x.net === "themis").length, 1, "each asked for once");
    // js/hso.js reads these for the day loaded (the keogram window)
    ok(p.S.asiDay === Date.UTC(2024, 4, 11) && p.S.keoLists.themis.fsmi === file("2024-05-11", "fsmi", "themis") && p.S.asi.length === 2, "S.asiDay, S.keoLists and S.asi are the day loaded's");
    eq(loading(p), "ok", "the loading list");
    const quiet = await open("2024-05-11T06:00:00Z", { listing: () => "silent" });
    await quiet.clock.pass(15e3);
    ok(quiet.S, "with UCalgary silent the scene opens all the same");
    eq(loading(quiet), "loading", "and the loading list still waits for it");
    const early = await opened("2003-10-30T06:00:00Z"), view = leoView(early);
    view.at(Date.UTC(2003, 9, 30, 6));
    ok(!early.asks.length && loading(early) === "none" && !view.marks().length && /began in Dec 2005/.test(view.info().status), "before the first cameras (December 2005) nothing is asked for, and the legend says why");
  });

  await part("a day change: each UTC day has its own stations", async () => {
    const p = await opened(NIGHT, { listing: listed });
    eq(codes(stationsOn(p, D17)), "atha,fsmi,gill,rank", "17 December");
    eq(asksFor(p, "2023-12-18").length, 0, "the 18th not asked for before it is wanted");
    const before = stationsOn(p, D18);
    eq(before.day, D18, "past 00 UT the day is the 18th");
    eq(codes(before), inService(202312), "until its listings are in, every site in service that day");
    ok(!Object.values(before.listed).some(Boolean) && !Object.keys(before.keoLists).length, "and none of them listed");
    const told = p.told;
    for (let k = 0; k < 30; k++) { await p.clock.pass(100); stationsOn(p, D18); }
    const after = stationsOn(p, D18);
    ok(p.told > told, "the page is told when they come");
    eq(codes(after), "atha,gill,luck,snkq,tpas", "then the sites with a keogram that day");
    eq(after.list.find(s => s.code === "gill").nets.join(), "rego,trexRGB", "GILL: by network (REGO and TREx that day, no THEMIS)");
    eq(after.list.find(s => s.code === "gill").inService.join(), "themis,rego,trexRGB", "GILL: its cameras in service");
    ok(asksFor(p, "2023-12-18", "themis").length === 1 && asksFor(p, "2023-12-18", "rego").length === 1, "each listing asked for once");
    eq(codes(stationsOn(p, D17)), "atha,fsmi,gill,rank", "the 17th is still its own");
    ok(p.S.asiDay === D17 && p.S.asi.length === 4, "S.asi and S.asiDay stay the day loaded's");
    eq(codes(stationsOn(p, D18 + DAY)), inService(202312), "a day the timeline does not reach has the sites in service");
    await p.clock.pass(3000);
    ok(!asksFor(p, "2023-12-19").length && !asksFor(p, "2023-12-16").length, "and is not asked for, nor is the day before");
    // the cameras in service are the day's too: Goose Bay's THEMIS camera ran to the end of 2019
    const y = await opened("2019-12-31T23:30:00Z", { listing: () => ({ status: 404 }) });
    ok(codes(stationsOn(y, Date.UTC(2019, 11, 31))).includes("gbay"), "GBAY in service on 2019-12-31");
    ok(!codes(stationsOn(y, Date.UTC(2020, 0, 1))).includes("gbay"), "and not on 2020-01-01");
  });

  await part("a listing that fails: again after 30 s and not before, the others kept", async () => {
    const bad = { status: 500 };                          // (the gate asks once more after 2 s: two answers a try)
    const p = await opened(NIGHT, { listing: (net, day, k) => (net === "rego" && k < 4 ? bad : listed(net, day)) }, 3000);
    const rego = () => asksFor(p, "2023-12-17", "rego"), look = async (ms, step = 1000) => { for (let k = 0; k < ms / step; k++) { await p.clock.pass(step); stationsOn(p, D17); } };
    let st = stationsOn(p, D17);
    ok(st.listed.themis && st.listed.trexRGB && !st.listed.rego, "THEMIS's and TREx's listings came, REGO's did not");
    ok(st.list.some(s => s.code === "resu" && s.nets.join() === "rego"), "REGO's cameras in service are shown, not taken off as if the day were empty");
    eq(rego().length, 2, "REGO asked (and once more by the gate)");
    const failed = rego()[1].end;
    await look(failed + 29.5e3 - p.clock.now(), 500);
    eq(rego().length, 2, "29.5 s after the failure: not again");
    await look(2000, 250);
    ok(rego().length > 2 && rego()[2].at >= failed + 30e3 && rego()[2].at < failed + 31e3, `asked again after ${rego()[2] ? ((rego()[2].at - failed) / 1000).toFixed(1) : "—"} s`);
    await look(3000, 250);
    const second = rego()[3] ? rego()[3].end : 0;
    await look(second + 59.5e3 - p.clock.now(), 500);
    eq(rego().length, 4, "failed again: not within the next minute");
    await look(3000, 250);
    ok(rego().length === 5 && rego()[4].at >= second + 60e3, "then after a minute");
    st = stationsOn(p, D17);
    ok(st.listed.rego && !st.list.some(s => s.code === "resu"), "it came: REGO's cameras are the day's");
    ok(asksFor(p, "2023-12-17", "themis").length === 1 && asksFor(p, "2023-12-17", "trexRGB").length === 1, "the listings that came were not asked for again");
  });
  await part("the computer asleep: a wait set before it does not swallow those set after", async () => {
    const woke = Date.UTC(2026, 11, 22, 8), D22 = Date.UTC(2026, 11, 22);
    const p = await opened("2026-12-22T05:00:00Z", { now: Date.UTC(2026, 11, 22, 6), listing: (net, day, k, at) => (net === "rego" && at > woke && at < woke + 2 * HOUR ? { status: 500 } : ["atha"]) });
    const rego = () => asksFor(p, "2026-12-22", "rego");
    p.win.addEventListener("hso-stations", () => stationsOn(p, D22)); stationsOn(p, D22); await p.clock.pass(60e3); eq(rego().length, 1, "every listing is in, and due again in 21 minutes");
    p.clock.asleep(3 * HOUR); stationsOn(p, D22); await p.clock.pass(8e3); eq(rego().length, 3, "three hours of sleep later all are asked for; REGO's fails (and once more by the gate)");
    const failed = rego()[2] ? rego()[2].end : 0; await p.clock.pass(failed + 66e3 - p.clock.now());
    ok(rego().length > 3 && rego()[3].at >= failed + 60e3 && rego()[3].at < failed + 64e3, `asked for again after ${rego()[3] ? ((rego()[3].at - failed) / 1000).toFixed(1) + " s" : "nothing yet, at 66 s"}`);
  });
  await part("a listing that could not be had anew: the one in hand stays, and is no new answer", async () => {
    const D22 = Date.UTC(2026, 11, 22), p = await opened("2026-12-22T05:00:00Z", { now: Date.UTC(2026, 11, 22, 6), listing: (net, day, k) => (net === "rego" && (k === 1 || k === 2) ? { status: 500 } : ["atha", "gill"]) });
    const rego = () => asksFor(p, "2026-12-22", "rego"), of = () => stationsOn(p, D22).list.filter(s => s.nets.includes("rego")).map(s => s.code).join();
    p.win.addEventListener("hso-stations", () => stationsOn(p, D22)); stationsOn(p, D22); await p.clock.pass(rego()[0].end + 21 * MIN + 6e3 - p.clock.now());
    eq(`${rego().length}|${of()}`, "3|gill", "21 minutes later it is asked for again (and once more by the gate): no answer, and REGO's cameras stay");
    const failed = rego()[2] ? rego()[2].end : 0; await p.clock.pass(failed + 66e3 - p.clock.now());
    ok(rego().length === 4 && rego()[3].at >= failed + 60e3, `asked for again after ${rego()[3] ? ((rego()[3].at - failed) / 1000).toFixed(1) + " s" : "nothing yet, at 66 s"}`);
    await p.clock.pass(20 * MIN); eq(rego().length, 4, "it came: not again within 20 minutes"); await p.clock.pass(2 * MIN); eq(rego().length, 5, "but after 21");
  });
  await part("", async () => {
    // never answered: 30, 60, 120, 240, 300, 300 s apart, and nothing once the day is not on show
    const p = await opened(NIGHT, { listing: () => ({ status: 404 }) }, 1000), day = "2023-12-17";
    let shown = true;
    p.win.addEventListener("hso-stations", () => { if (shown) stationsOn(p, D17); });      // drawn as it opens, then only when the page says so, as at rest
    stationsOn(p, D17); await p.clock.pass(1300e3);
    const t = asksFor(p, day, "themis"), gaps = t.slice(1).map((x, k) => Math.round((x.at - t[k].end) / 1000));
    eq(gaps.slice(0, 6).join(), "30,60,120,240,300,300", "the waits between the tries of a paused view");
    const n = p.asks.length;
    shown = false;
    await p.clock.pass(30 * MIN);
    eq(p.asks.length, n, "that day no longer on show: nothing more is asked for");
    stationsOn(p, D17); await p.clock.pass(1000);
    ok(p.asks.length > n, "on show again: asked at once, the wait being over");
  });
  await part("", async () => {
    // two listings failing apart: each on its own time
    const p = await opened(NIGHT, { listing: (net, day, k) => (net !== "trexRGB" && k < 1 ? { status: 404 } : listed(net, day)), slow: (net) => (net === "rego" ? 9000 : 100) }, 100);
    for (let k = 0; k < 220; k++) { await p.clock.pass(250); stationsOn(p, D17); }
    const wait = (net) => { const t = asksFor(p, "2023-12-17", net); return t.length === 2 ? (t[1].at - t[0].end) / 1000 : NaN; };
    ok(wait("themis") >= 30 && wait("themis") < 31, `THEMIS's: ${wait("themis")} s after its own failure`);
    ok(wait("rego") >= 30 && wait("rego") < 31, `REGO's, which failed 9 s later: ${wait("rego")} s after its own`);
    ok(stationsOn(p, D17).listed.themis && stationsOn(p, D17).listed.rego, "both came");
  });
  await part("", async () => {
    // an empty listing is an answer
    const p = await opened(NIGHT, { listing: (net, day) => (net === "themis" ? [] : listed(net, day)) });
    for (let k = 0; k < 40; k++) { await p.clock.pass(MIN); stationsOn(p, D17); }
    const st = stationsOn(p, D17);
    ok(st.listed.themis && !st.list.some(s => s.nets.includes("themis")), "an empty THEMIS day: listed, and no THEMIS camera");
    eq(asksFor(p, "2023-12-17", "themis").length, 1, "not asked for again in 40 minutes");
    eq(codes(st), "atha,rank", "the other networks' sites stay");
    const none = await opened(NIGHT, { listing: () => [] }), view = leoView(none);
    view.at(D17 + 23 * HOUR);
    ok(!view.marks().length && view.info().status === "2023-12-17 UT · no camera recorded that day", `every listing empty, the day long over: ${view.info().status}`);
  });
  await part("", async () => {
    // UCalgary's own rest comes first: a 429 naming 200 s
    const p = await opened(NIGHT, { listing: (net, day, k) => (net === "themis" && k < 1 ? { status: 429, headers: { "Retry-After": "200" } } : listed(net, day)) }, 1000);
    const rest = p.clock.now() + p.win.LeoSkyData.resting().ucalgary;
    ok(rest > p.clock.now() + 190e3, "UCalgary asked for 200 s");
    for (let k = 0; k < 230; k++) { await p.clock.pass(1000); stationsOn(p, D17); stationsOn(p, D18); }
    ok(!p.asks.some(x => x.at > asksFor(p, "2023-12-17", "themis")[0].end + 1500 && x.at < rest), "nothing asked for during it, another day's listings neither");
    ok(asksFor(p, "2023-12-17", "themis").length === 2 && stationsOn(p, D17).listed.themis, "asked again once it is over");
  });
  await part("", async () => {
    // a rest that another request ran into, while a listing is due: the wait it adds is no failure of the listing's
    const p = await opened(NIGHT, { listing: (net) => (net === "themis" ? { status: 404 } : []) }, 1000), themis = () => asksFor(p, "2023-12-17", "themis");
    p.win.addEventListener("hso-stations", () => stationsOn(p, D17));
    stationsOn(p, D17); await p.clock.pass(10e3);
    p.win.LeoSkyData._test.gated("https://data.phys.ucalgary.ca/busy").catch(() => {});
    await p.clock.pass(500);
    const over = p.clock.now() + p.win.LeoSkyData.resting().ucalgary;
    await p.clock.pass(300e3);
    ok(over > themis()[0].end + 90e3 && themis()[1].at >= over && themis()[1].at < over + 1000, "a listing due during a rest waits for its end");
    eq(Math.round((themis()[2].at - themis()[1].end) / 1000), 60, "and the wait after its second failure is the second wait");
  });

  await part("the view: the legend, the card, the marks and the sky model go by the day on show", async () => {
    const p = await opened(NIGHT, { listing: listed }), view = leoView(p, { pics: () => [] });
    view.at(D17 + 23.9 * HOUR);
    ok(/^2023-12-17 UT keograms: 4 THEMIS · 1 REGO · 1 TREx$/.test(view.info().status), `the legend on the 17th: ${view.info().status}`);
    view.at(D18 + 5 * MIN);
    ok(/^2023-12-18 UT/.test(view.info().status), `past 00 UT: ${view.info().status}`);
    ok(/asking UCalgary/.test(view.info().status), "while its listings are awaited it says so");
    await p.clock.pass(3000); for (let k = 0; k < 3 && p.frames.length; k++) for (const f of p.frames.splice(0)) f(0);     // (drawn only because the page asked for it)
    eq(view.info().status, "2023-12-18 UT keograms: 3 THEMIS · 1 REGO · 2 TREx", "and is drawn again when they come");
    ok(!view.marks().some(m => m.code === "rank" || m.code === "fsmi"), "RANK and FSMI, which did not record on the 18th, have no mark");
    ok(/^Keogram 2023-12-18 UT: THEMIS$/m.test(view.card("snkq") || ""), `SNKQ's card: ${(view.card("snkq") || "no mark").split("\n").slice(3).join(" | ")}`);
    eq(view.updates[view.updates.length - 1].sites.map(s => s.code).sort().join(), "atha,gill,luck,snkq,tpas", "the sky model is given the 18th's sites");
    view.at(D17 + 23.9 * HOUR);
    eq(view.updates[view.updates.length - 1].sites.map(s => s.code).sort().join(), "atha,fsmi,gill,rank", "and back on the 17th the 17th's");
  });
  await part("", async () => {
    // playing in hour 23: the next day's stations are asked for and given to the model; at rest, or before, they are not
    const p = await opened(NIGHT, { listing: listed }), view = leoView(p), last = () => view.updates[view.updates.length - 1];
    view.at(D17 + 23.5 * HOUR); await p.clock.pass(2000); view.draw();
    ok(!last().nextSites && !asksFor(p, "2023-12-18").length, "at rest at 23:30: nothing of the next day");
    view.v.setPlaying(true, 60); view.at(D17 + 22.9 * HOUR);
    ok(!last().nextSites, "playing at 22:54: not yet");
    view.at(D17 + 23.1 * HOUR); await p.clock.pass(2000); view.draw();
    eq(last().nextSites && last().nextSites.map(s => s.code).sort().join(), "atha,gill,luck,snkq,tpas", "playing at 23:06: the next day's stations go along");
    view.v.setPlaying(false); view.draw();
    ok(!last().nextSites, "paused: no more");
  });
  await part("", async () => {
    // THEMIS's listing in and REGO's awaited, then failed: RESU has a REGO camera alone, GILL a THEMIS keogram, KAPU neither
    const p = await opened(NIGHT, { listing: (net, day) => (net === "rego" ? { status: 404 } : listed(net, day)), slow: (net) => (net === "rego" ? 8000 : 100) }, 2000), view = leoView(p), data = (code) => (view.card(code) || "").split("\n")[4];
    view.at(D17 + 23 * HOUR);
    eq(data("gill"), "Keogram 2023-12-17 UT: THEMIS", "GILL's card: a keogram that is in is named");
    eq(data("resu"), "Checking the day's keograms…", "RESU's, while REGO's listing is awaited");
    await p.clock.pass(9000); view.draw();
    eq(data("resu"), "Keogram listing unavailable (offline?)", "and when it failed: not \"no keogram\"");
    eq(data("gill"), "Keogram 2023-12-17 UT: THEMIS", "GILL's is as it was");
  });
  await part("", async () => {
    // a paused view recovers by itself from a listing that failed
    const p = await opened(NIGHT, { listing: (net, day, k) => (k < 1 ? { status: 404 } : listed(net, day)) }, 1000), view = leoView(p);
    view.at(D17 + 23 * HOUR);
    ok(/UCalgary unreachable/.test(view.info().status) && loading(p) === "error", `no listing came: ${view.info().status}`);
    for (let k = 0; k < 40; k++) { await p.clock.pass(1000); for (const f of p.frames.splice(0)) f(0); }                 // nobody touches the page
    eq(view.info().status, "2023-12-17 UT keograms: 4 THEMIS · 1 REGO · 1 TREx", "40 s later, untouched");
    eq(loading(p), "ok", "and the loading list no longer calls it failed");
    // no answer at all: the page gives up after 20 s, asks once more, and again 30 s later
    const r = await opened(NIGHT, { listing: (net, day, k) => (k < 2 ? "silent" : listed(net, day)) }, 1000), waits = leoView(r);
    waits.at(D17 + 23 * HOUR);
    ok(/asking UCalgary/.test(waits.info().status), `while UCalgary is silent: ${waits.info().status}`);
    for (let k = 0; k < 100; k++) { await r.clock.pass(1000); for (const f of r.frames.splice(0)) f(0); }
    eq(waits.info().status, "2023-12-17 UT keograms: 4 THEMIS · 1 REGO · 1 TREx", "100 s later, untouched");
    // on another view nobody waits for the listings
    const q = await opened(NIGHT, { listing: () => ({ status: 404 }) }, 1000), other = leoView(q), n = q.asks.length;
    other.v.setRung("mag"); other.draw();
    for (let k = 0; k < 120; k++) { await q.clock.pass(1000); for (const f of q.frames.splice(0)) f(0); }
    eq(q.asks.length, n, "with the Magnetosphere view on show they are not asked for again");
  });

  // UCalgary's listings of 2026-12-21, which on the 22nd at 02:42 UT had the same sites for the 22nd so far (read 2026-12-22): 20 of the
  // 24 sites in service. When the 22nd's first ones are posted here [minutes after 00 UT]
  const D21 = Date.UTC(2026, 11, 21), D22 = D21 + DAY, FIRST = { trexRGB: 9, themis: 29, smile: 29, rego: 132 }, NOAA = { kp: 3, src: "NOAA estimated Kp" };
  const RAN = { themis: ["atha", "fsim", "fsmi", "gako", "inuv", "kapu", "pina", "rank", "snkq", "tpas"], rego: ["resu"], trexRGB: ["fsmi", "luck", "pina", "rabb", "yknf"],
                smile: ["fsmi", "iowa", "kapu", "luck", "pfrr", "pina", "rabb", "rank", "resu", "sach", "talo", "tool", "wash"] };
  const TWENTY = [...new Set(Object.values(RAN).flat())].sort().join(), posted = (net, day, k, at) => (day === "2026-12-22" && at < D22 + FIRST[net] * MIN ? [] : RAN[net]);
  const marked = (view) => view.marks().map(m => m.code).sort().join(), hm = (ms) => new Date(ms).toISOString().slice(11, 16);
  /** The view following the clock for `min` minutes, every 15 s as js/hso.js has it in real time; `each` after every step. */
  const follow = async (p, view, min, each = () => {}) => { for (let k = 0; k < 4 * min; k++) { await p.clock.pass(15e3); view.at(p.clock.now()); each(); } };
  await part("the day in progress: its keograms are posted as it goes", async () => {
    // real time, opened at 22:50 UT and left on the screen
    const p = await opened("2026-12-21T22:50:00Z", { live: NOAA, listing: posted }), view = leoView(p), last = () => view.updates[view.updates.length - 1].sites.map(s => s.code).sort().join();
    const colors = () => view.marks().map(m => `${m.code} ${(m.color ?? 0).toString(16)}`).sort().join();
    await follow(p, view, 2);
    eq(marked(view), TWENTY, "22:52 UT: the stations that run");
    const before = colors(), lost = [], said = new Map();
    await follow(p, view, 120, () => { if (colors() !== before || last() !== TWENTY) lost.push(hm(p.clock.now())); said.set(view.info().status, hm(p.clock.now())); });
    eq(lost.join(), "", "through 00 UT to 00:52: every one of them keeps its mark and its color, and goes to the sky model");
    ok(/luck 7cc8ff/.test(before) && /resu ff6e6e/.test(before), "the color is the first camera's that ran: LUCK's TREx, not its REGO, which is in service and did not");
    eq([...said].map(x => x.reverse().join(" ")).join("; "), "23:59 2026-12-21 UT keograms: 10 THEMIS · 1 REGO · 5 TREx · 13 SMILE; 00:00 2026-12-22 UT · asking UCalgary…; "
      + "00:21 2026-12-22 UT · no keogram posted yet; 00:42 2026-12-22 UT keograms: 5 TREx; 00:52 2026-12-22 UT keograms: 10 THEMIS · 5 TREx · 13 SMILE", "the legend, and until when it said so");
    const asked = asksFor(p, "2026-12-22", "themis").map(x => (x.at - D22) / MIN);
    ok(asked.length === 3 && asked[0] < 1 && asked.slice(1).every((x, k) => x - asked[k] >= 21 && x - asked[k] < 21.5), `the new day's listing is asked for at 00 UT and every 21 minutes (${asked.map(x => x.toFixed(1)).join()} min)`);
    ok(asksFor(p, "2026-12-20").length === 4 && asksFor(p, "2026-12-21").every(x => x.at < D22), "the day before's once, and the 21st's no more once the 22nd is on show");
    ok(p.asks.every(x => p.asks.filter(y => y.at >= x.at && y.at < x.at + 1000).length <= 3), "at most 3 started in any second");
    view.at(D21 + 23 * HOUR);
    eq(marked(view), TWENTY, "back on the 21st from 00:52");
    const other = await opened("2026-12-21T22:50:00Z", { live: NOAA, listing: posted });
    await other.clock.pass(HOUR);
    eq(other.asks.map(x => x.day).join(), Array(4).fill("2026-12-21").join(), "with the LEO view not opened: that day's four listings, once");
  });
  await part("", async () => {
    // before the first keogram of the day: what the card and the key say; and one refresh that fails
    const p = await opened("2026-12-22T00:05:00Z", { live: NOAA, listing: (net, day, k, at) => (day === "2026-12-22" && at > D22 + 20 * MIN && at < D22 + 40 * MIN ? { status: 500 } : posted(net, day, k, at)) }), view = leoView(p);
    await follow(p, view, 1);
    eq(marked(view), TWENTY, "opened at 00:05 UT: the stations that ran the day before, not GILL, KIAN, KLUN and KUUJ, which are in service and did not");
    ok(/^No keogram posted yet for 2026-12-22 UT$/m.test(view.card("snkq") || "") && !/No keogram on/.test(view.card("snkq")), `SNKQ's card: ${(view.card("snkq") || "no mark").split("\n")[4]}`);
    eq(loading(p), "none", "the loading list: no data yet");
    view.v.setSkyLine("off"); view.draw();
    eq(view.key(), "dark now, has a keogram | not dark, or no keogram yet", "sky pictures off: an open mark is not said to be a camera that is off");
    const said = new Set();
    await follow(p, view, 35, () => said.add(view.info().status));
    eq([...said].join(), "2026-12-22 UT · no keogram posted yet", "a refresh that fails takes nothing back");
    await follow(p, view, 15);
    eq(view.info().status, "2026-12-22 UT keograms: 10 THEMIS · 5 TREx · 13 SMILE", "and the next one brings the keograms");
    ok(/^Keogram 2026-12-22 UT: THEMIS$/m.test(view.card("snkq") || "") && loading(p) === "ok", "to the card and the loading list too");
  });
  await part("", async () => {
    // the time bar moved past 00 UT ahead of the clock takes an empty answer: it is not kept for the day
    const p = await opened("2026-12-21T22:50:00Z", { live: NOAA, listing: posted }), view = leoView(p);
    view.at(D22 + 20 * MIN); await p.clock.pass(3000); view.draw();
    ok(marked(view) === TWENTY && view.info().status === "2026-12-22 UT · no keogram posted yet", `at 22:50 UT, 00:20 on show: ${view.marks().length} marks, ${view.info().status}`);
    await follow(p, view, 115);
    eq(view.info().status, "2026-12-22 UT keograms: 10 THEMIS · 5 TREx · 13 SMILE", "00:45: the day's keograms are there");
  });
  await part("", async () => {
    // a camera that did not run the day before (KLUN) has its mark once its first keogram is listed
    const p = await opened("2026-12-22T00:05:00Z", { live: NOAA, listing: (net, day, k, at) => posted(net, day, k, at).concat(net === "smile" && day === "2026-12-22" && at > D22 + 60 * MIN ? "klun" : []) }), view = leoView(p), klun = () => view.marks().some(m => m.code === "klun");
    await follow(p, view, 50);
    ok(!klun(), "00:55: KLUN has not run");
    await follow(p, view, 30);
    ok(klun() && view.marks().length === 21, "01:25: it has");
  });
  await part("", async () => {
    // the listings of the day before do not come: no camera in service is left out for that
    const p = await opened("2026-12-22T00:05:00Z", { live: NOAA, listing: (net, day, k, at) => (day === "2026-12-21" && k < 2 ? { status: 500 } : posted(net, day, k, at)) }), view = leoView(p);
    await follow(p, view, 0.5);
    eq(marked(view), inService(202612), "the 21st's not answered: every site in service");
    await follow(p, view, 1);
    eq(marked(view), TWENTY, "asked again after 30 s: the stations that ran");
  });
  await part("", async () => {
    // the 21st, looked at on the 22nd: REGO's keogram of RESU came at 02:15, and a camera that ran on the 20th alone (KLUN) stays until 03 UT
    const files = (net, day, k, at) => (day === "2026-12-20" ? RAN[net].concat(net === "smile" ? "klun" : []) : net === "rego" && at < D22 + 135 * MIN ? [] : RAN[net]);
    const p = await opened("2026-12-21T22:00:00Z", { listing: files, now: D22 + 2 * HOUR }), view = leoView(p), resu = () => (view.card("resu") || "").split("\n")[4];
    const rest = async (min) => { for (let k = 0; k < min; k++) { await p.clock.pass(MIN); for (const f of p.frames.splice(0)) f(0); } };              // nobody touches the page
    view.at(D21 + 22 * HOUR); await rest(1);
    ok(stationsOn(p, D21).list.find(s => s.code === "resu").nets.includes("rego") && resu() === "Keogram 2026-12-21 UT: SMILE", `02:01 UT: RESU's REGO camera may still have run (${resu()})`);
    await rest(30);
    eq(resu(), "Keogram 2026-12-21 UT: REGO · SMILE", "02:31: its keogram came, the page untouched");
    ok(view.marks().some(m => m.code === "klun") && /^No keogram posted yet for 2026-12-21 UT$/m.test(view.card("klun")), "KLUN is still awaited");
    await rest(28); view.draw();
    ok(view.marks().some(m => m.code === "klun"), "at 02:59 too");
    await rest(2); view.draw();
    eq(marked(view), TWENTY, "03:01: the day is over, and KLUN did not record");
    view.v.setSkyLine("off"); view.draw();
    eq(view.key(), "dark now, has a keogram | not dark, or no keogram", "the key of a day that is over");
    p.win.addEventListener("hso-stations", () => stationsOn(p, D21));
    await p.clock.pass(2 * DAY);
    const t = asksFor(p, "2026-12-21", "themis").map(x => x.at), end = D22 + 36 * HOUR, told = p.told;
    await p.clock.pass(DAY);
    eq(p.told, told, "once its listings are final the view is woken no more");
    ok(t.slice(1).every((x, k) => x - t[k] >= 21 * MIN && x - t[k] < 23 * MIN) && t[t.length - 1] >= end && t[t.length - 1] < end + 22 * MIN, `asked for every 21 minutes until 36 h after the day's end, and no more (${t.length} times)`);
  });
  await part("", async () => {
    // a listing asked for again is not a first answer awaited (REGO's fails throughout, so the state is not "ready")
    const p = await opened("2026-12-22T00:05:00Z", { live: NOAA, listing: (net, day) => (net === "rego" ? { status: 404 } : day === "2026-12-22" ? [] : RAN[net]), slow: () => 10e3 }), view = leoView(p), said = new Set();
    await follow(p, view, 3);
    await follow(p, view, 25, () => said.add(view.info().status));
    ok(asksFor(p, "2026-12-22", "themis").length === 2, "THEMIS's asked for again meanwhile");
    eq([...said].join(), "2026-12-22 UT · UCalgary unreachable", "nothing found and one listing missing: said throughout, the refresh in flight or not");
  });

  await part("the marks: filled where a picture is on show", async () => {
    // 2024-05-11 06:00 UT, as UCalgary has it: FSMI recorded that day and has no picture of that minute
    const day = "2024-05-11", at = Date.UTC(2024, 4, 11, 6), dark = ["atha", "fsim", "fsmi", "gill", "kapu", "pina", "rank", "tpas"];
    const p = await opened("2024-05-11T06:00:00Z", { listing: (net) => ({ themis: dark, rego: ["fsmi", "gill", "luck"], trexRGB: ["atha", "gill", "luck"] }[net] || []) });
    const shown = {}, view = leoView(p, { pics: (u) => shown[u.line] || [] });
    view.at(at);
    const inShadow = view.marks().filter(m => m.dark).map(m => m.code), white = dark.filter(c => c !== "fsmi" && inShadow.includes(c)).map(c => ["themis", c]);
    ok(inShadow.includes("fsmi") && white.length > 3, `Fort Smith is dark at 06:00 UT, as are ${white.length} other THEMIS cameras`);
    Object.assign(shown, { white, red: [["rego", "gill"], ["rego", "luck"]], all: white.concat([["trexRGB", "luck"]]) });
    view.v.setSkyLine("white"); view.at(at);
    eq(view.filled(), white.map(x => x[1]).sort().join(), "white light: the marks filled are the pictures on show");
    ok(!view.filled().includes("fsmi"), "Fort Smith's is open");
    const card = view.card("fsmi") || "";
    ok(/^Keogram 2024-05-11 UT: THEMIS · REGO$/m.test(card) && /^No image shown for 06:00 UT\.$/m.test(card), `its card has the day's listing and says no image is shown: ${card.split("\n").slice(3, 5).join(" | ")}`);
    ok(!/No image shown/.test(view.card("gill") || "No image shown"), "Gillam's card does not");
    view.at(at + 7 * MIN);
    ok(/^No image shown for 06:07 UT\.$/m.test(view.card("fsmi") || ""), "the minute is the one on show");
    view.v.setSkyLine("red"); view.at(at);
    eq(view.filled(), "gill,luck", "red line: REGO's pictures alone");
    view.v.setSkyLine("all"); view.draw();
    ok(view.filled().includes("luck") && !view.filled().includes("fsmi"), "every camera: Lucky Lake by its color camera");
    const words = view.info().marks;
    ok(words && /image shown/.test(words[0]) && /no image shown/.test(words[1]), "the key of the marks says what filled means");
    ok(!!CARD_KEY, "js/hso.js's Aurora card has a key of two dots with words, which the view keeps");
    eq(view.key(), "image shown | no image shown", "the card's key says so too");
    view.v.setSkyLine("off"); view.draw();
    ok(view.filled().includes("fsmi") && view.filled() === inShadow.sort().join(), "sky pictures off: dark, and a keogram that day");
    ok(!/No image shown/.test(view.card("fsmi")), "and the card says nothing of images");
    ok(view.info().marks && /^dark now, has a keogram$/.test(view.info().marks[0]), "nor the key");
    eq(view.key(), "dark now, has a keogram | not dark, or no keogram", "nor the card's");
    // every station can be opened from the card's list, by keyboard as well (a mark is reached by the pointer alone)
    const list = view.info().stations, codes = view.marks().map(m => m.code).sort().join();
    eq(list.map(s => s.code).sort().join(), codes, "the card lists every station of the day"); ok(list.every(s => s.name && /^(rgba?\(|#)/.test(s.color)), "each with its name and its mark's color");
    eq(list.filter(s => s.on).map(s => s.code).sort().join(), view.filled(), "and whether its mark is filled");
    view.opened.length = 0; view.v.openStation("fsmi"); view.v.openStation("none");
    eq(view.opened.map(x => x[0].code).join(), "fsmi", "it opens the station's keogram, and nothing for a station the day does not have"); eq(view.opened[0][1], view.v.time, "at the time shown");
    view.v.setSkyLine("red"); view.draw();
    eq(view.key(), "image shown | no image shown", "on again: the key follows");
    view.v.setSkyLine("off"); view.draw();
    // no picture is on the canvas while the GPU has lost its context
    const lost = leoView(p, { pics: (u) => shown[u.line] || [], drawn: false });
    lost.v.setSkyLine("white"); lost.at(at);
    eq(lost.filled(), "", "a mosaic the GPU could not draw fills no mark");
  });
  await part("", async () => {
    // the cameras a footpoint falls near are the day's too
    const p = await opened(NIGHT, { listing: listed });
    p.S.themis.push({ id: "A", pos: [-8, 2, 1], track: [], timeline: { t: [], p: [] } });
    p.win.FieldLines = { makeField: () => ({ model: "T89" }), kpLevel: () => 2, trace: () => ({ topology: "closed", north: { lat: 56.54, lon: -79.23, geo: [0, 0, 1] }, south: null, line: [] }) };   // a foot at SNKQ
    const view = leoView(p, { feet: true });
    view.v.setFieldModel("t89");
    view.at(D18 + 10 * MIN); await p.clock.pass(2000); view.draw();
    ok(/Conjugate: THEMIS-A north foot/.test(view.card("snkq") || ""), "a foot over SNKQ on the 18th, the day it recorded");
    view.at(D17 + 23 * HOUR);
    ok(view.card("snkq") === null, "on the 17th there is no SNKQ to see it");
  });

  await part("the oval's AL: the hour around the minute, 30 minutes at least, HRO2 before HRO", async () => {
    // AL falls by 2 nT a minute from −60 at 02:00; HRO reads 1000 nT lower, so that a mixture shows
    const d = Date.UTC(2024, 4, 11), minutes = (f, skip = () => false) => Array.from({ length: 12 * 60 }, (_, k) => [d + k * MIN, k]).filter(([, k]) => !skip(k)).map(([ms, k]) => [ms, f(k)]);
    const al2 = (k) => -60 - 2 * (k - 120), al1 = (k) => al2(k) - 1000, mean = (f, m) => { let s = 0; for (let k = m - 30; k <= m + 29; k++) s += f(k); return Math.round(s / 60); };
    const kp = Array.from({ length: 24 }, (_, h) => [d + (h + 0.5) * HOUR, [90, 87, 83, 80][Math.floor(h / 3)] ?? 77]);
    const src = (h2, h1 = null) => ({ hapi: (id) => (id === "OMNI2_H0_MRG1HR" ? kp : id === "OMNI_HRO2_1MIN" ? h2 : id === "OMNI_HRO_1MIN" ? h1 : null) });
    const at = (h, m) => d + h * HOUR + m * MIN;
    const p = await opened("2024-05-11T06:00:00Z", src(minutes(al2), minutes(al1)));
    eq(ovalAt(p, at(6, 0)).al, mean(al2, 360), "06:00: the mean of 05:30 … 06:29");
    eq(ovalAt(p, at(6, 0) + 59e3).al, mean(al2, 360), "the same all through the minute");
    eq(ovalAt(p, at(6, 1)).al, mean(al2, 361), "06:01: a minute on");
    eq(ovalAt(p, at(4, 0)).al, mean(al2, 240), "04:00, the timeline's start: its hour is whole");
    eq(ovalAt(p, at(8, 0)).al, mean(al2, 480), "08:00, its end");
    eq(ovalAt(p, at(6, 0)).from, "HRO2", "from HRO2");
    eq([/^OMNI_HRO2_1MIN AL/, /^OMNI2_H0_MRG1HR/].map(what => p.want.filter(x => what.test(x)).length).join(), "1,1", "AL and Kp are asked for once, for the whole timeline");
    // the same minute by any route
    const q = await opened("2024-05-11T05:12:00Z", src(minutes(al2), minutes(al1)));
    eq(JSON.stringify(ovalAt(q, at(6, 0))), JSON.stringify(ovalAt(p, at(6, 0))), "06:00 reached from 05:12 has the oval of 06:00 loaded");
    ok(q.S.al === mean(al2, 312) && p.S.al === mean(al2, 360), "S.al stays the moment loaded's");
    eq((await opened("2024-05-11T06:00:41Z", src(minutes(al2)))).S.al, mean(al2, 360), "loaded at 41 s past, the minute's");
    // 2024-05-11 as CDAWeb's OMNI_HRO2_1MIN has it: −AL [nT], minute by minute from 04:42 through 06:29 UT (read 2026-12-21)
    const STORM = ("786,1052,1078,1077,1331,1493,1440,1377,1437,1409,1361,1431,1446,1431,1288,1133,1103,1176,1275,1259,1296,1304,1449,1684,1716,1643,1587,1451,1400,1273,1182,1075,963,924,737,615,"
      + "827,934,798,541,509,531,541,546,516,491,459,458,465,454,452,480,454,393,379,396,443,492,526,544,563,589,599,609,612,646,650,622,633,623,642,689,729,698,712,736,739,750,798,817,812,775,803,836,827,"
      + "727,662,655,655,661,637,568,607,579,523,460,447,446,440,436,427,389,405,471,476,491,516,462").split(",").map((v, k) => [at(4, 42 + k), -v]);
    const by5 = await opened("2024-05-11T05:12:00Z", src(STORM)), by6 = await opened("2024-05-11T06:00:00Z", src(STORM));
    ok(ovalAt(by5, at(5, 12)).al === -972 && ovalAt(by6, at(5, 12)).al === -972, `the storm at 05:12: AL −972 nT, by either route (${ovalAt(by5, at(5, 12)).al}, ${ovalAt(by6, at(5, 12)).al})`);
    ok(ovalAt(by5, at(6, 0)).al === -585 && ovalAt(by6, at(6, 0)).al === -585, `and at 06:00: −585 nT (${ovalAt(by5, at(6, 0)).al}, ${ovalAt(by6, at(6, 0)).al})`);
    // an exact window: only the 60 minutes named count
    const spike = (k) => (k === 329 || k === 390 ? -1e4 : -300), s = await opened("2024-05-11T06:00:00Z", src(minutes(spike)));
    eq(ovalAt(s, at(6, 0)).al, -300, "05:29 and 06:30 are outside 06:00's hour");
    eq(ovalAt(s, at(5, 59)).al, Math.round((-300 * 59 - 1e4) / 60), "05:29 is inside 05:59's");
    eq(ovalAt(s, at(6, 1)).al, Math.round((-300 * 59 - 1e4) / 60), "and 06:30 inside 06:01's");
    // 30 valid minutes: HRO2 with 30 of 06:00's hour is used, with 29 HRO is, alone; with neither there is no AL
    const upTo = (n) => (k) => k >= 330 + n, thirty = await opened("2024-05-11T06:00:00Z", src(minutes(al2, upTo(30)), minutes(al1)));
    const part = (f, n) => { let t = 0; for (let k = 330; k < 330 + n; k++) t += f(k); return Math.round(t / n); };
    ok(ovalAt(thirty, at(6, 0)).from === "HRO2" && ovalAt(thirty, at(6, 0)).al === part(al2, 30), "30 valid minutes of HRO2: their mean");
    const short = await opened("2024-05-11T06:00:00Z", src(minutes(al2, upTo(29)), minutes(al1)));
    ok(ovalAt(short, at(6, 0)).from === "HRO" && ovalAt(short, at(6, 0)).al === mean(al1, 360), `29: HRO on its own (${ovalAt(short, at(6, 0)).al})`);
    eq(ovalAt(short, at(5, 0)).from, "HRO2", "where HRO2 is whole it is still used");
    const twice = await opened("2024-05-11T06:00:00Z", src(minutes(al2, upTo(29)).flatMap(r => [r, r])));
    eq(ovalAt(twice, at(6, 0)).al, null, "29 minutes sent twice are 29 minutes");
    const none = await opened("2024-05-11T06:00:00Z", src(minutes(() => 99999)));
    ok(ovalAt(none, at(6, 0)).al === null && ovalAt(none, at(6, 0)).from === null, "OMNI's fill (99999) is no value");

    console.log("the oval's Kp: the three-hour block the minute is in");
    eq(ovalAt(p, at(5, 59)).kp, 8.67, "05:59 UT: 03–06's 9− (87)");
    eq(ovalAt(p, at(6, 0)).kp, 8.33, "06:00 UT: 06–09's 8+ (83)");
    eq(ovalAt(p, at(6, 0)).kpFrom, "OMNI2", "from OMNI2");
    ok(ovalAt(q, at(6, 0)).kp === 8.33 && q.S.kp === 8.67, "reached from 05:12 too, while S.kp stays the moment loaded's (T89)");
    const gap = await opened("2024-05-11T06:00:00Z", { hapi: (id) => (id === "OMNI2_H0_MRG1HR" ? kp.map(r => (r[0] === at(6, 30) ? [r[0], 99] : r)) : null) });
    eq(ovalAt(gap, at(6, 10)).kp, 8.33, "with the row of 06 UT missing, the block's own from 07 UT, not the nearer one of 05 UT");
    const noKp = await opened("2024-05-11T06:00:00Z", { hapi: () => null });
    ok(ovalAt(noKp, at(6, 0)).kp === 2 && ovalAt(noKp, at(6, 0)).kpFrom === "assumed" && noKp.S.kpSrc === "assumed", "no index at all: Kp 2, and said to be assumed");
    // MEC's own Kp stands in where OMNI2 has none (its files hold a value every 30 s)
    const mec = Array.from({ length: 87 * 12 }, (_, k) => [d - 38 * HOUR + k * 5 * MIN, `0,${d - 38 * HOUR + k * 5 * MIN < at(6, 0) ? 5 : 6},0,0,0,1,0,0,0,1,40000,0,0,0,0,0,1`]);
    const m = await opened("2024-05-11T05:12:00Z", { hapi: (id) => (id === "MMS1_MEC_SRVY_L2_EPHT89D" ? mec : null) }), m6 = await opened("2024-05-11T06:00:00Z", { hapi: (id) => (id === "MMS1_MEC_SRVY_L2_EPHT89D" ? mec : null) });
    ok(m.S.kp === 5 && m.S.kpSrc === "MEC" && ovalAt(m, at(5, 12)).kp === 5, "without OMNI2, MEC's Kp");
    ok(ovalAt(m, at(6, 0)).kp === 6 && ovalAt(m6, at(6, 0)).kp === 6, "at the minute on show, by either route");

    console.log("the view draws and names the oval of the minute on show");
    const vp = leoView(p), vq = leoView(q), OVAL = "rgba(255,255,255,0.5)";
    const drawnOval = (v) => { v.cv.strokes.length = 0; v.at(at(6, 0)); return v.cv.strokes.filter(x => x.style === OVAL).flatMap(x => x.line); };
    const a = drawnOval(vp), b = drawnOval(vq);
    ok(a.length > 50 && a.length === b.length && a.every((x, k) => Math.hypot(x[0] - b[k][0], x[1] - b[k][1]) < 0.1), "the curves drawn at 06:00 are the same from 05:12 and as loaded");
    ok(new RegExp(`AL −${-mean(al2, 360)} nT`).test(vq.info().oval), `the caption gives the AL: ${vq.info().oval}`);
    ok(/mean/.test(vq.info().oval) && /hour around 06:00 UT/.test(vq.info().oval), "and that it is a mean over the hour around the minute");
    ok(!/limit/.test(vq.info().oval), "within the model's range no more is said");
    vq.v.setView("auroraCard", false); vq.cv.texts.length = 0; vq.draw();
    ok(vq.cv.texts.includes(`oval AL −${-mean(al2, 360)} nT, mean over the hour · drag to turn`) && vq.cv.texts.includes("image shown") && vq.cv.texts.includes("no image shown"), "and so does the legend drawn where there is no Aurora card, with the marks' key");
    vq.v.setView("auroraCard", true); vq.at(at(5, 12));
    ok(/hour around 05:12 UT/.test(vq.info().oval) && !/06:00/.test(vq.info().oval), "it follows the minute on show");
    const big = leoView(await opened("2024-05-11T05:12:00Z", src(minutes(() => -972)))); big.at(at(5, 12));
    ok(/AL −972 nT/.test(big.info().oval) && /780 nT/.test(big.info().oval) && /limit/.test(big.info().oval), `past the model's limit it says what is used: ${big.info().oval}`);
    const calm = leoView(await opened("2024-05-11T05:12:00Z", src(minutes(() => -4)))); calm.at(at(5, 12));
    ok(/AL −4 nT/.test(calm.info().oval) && /\b10 nT/.test(calm.info().oval), `and at its quiet end: ${calm.info().oval}`);
    const byKp = leoView(await opened("2024-05-11T05:12:00Z", src(null))); byKp.at(at(6, 0));
    ok(/Kp 8\.3 \(OMNI2/.test(byKp.info().oval) && /Kp: OMNI2/.test(byKp.info().ovalFrom), `without AL, the Kp of the minute's block: ${byKp.info().oval}`);
  });
  await part("", async () => {
    // the present: NOAA's Kp for every minute, no AL, read as js/hso-now.js knows it (kpNow, kpAt, kpMissing)
    const src = "NOAA's estimated Kp since 12:00 UTC", T = Date.UTC(2026, 11, 21, 13, 30), bar = [T - 2 * HOUR, T, T + HOUR], OVAL = "rgba(255,255,255,0.5)", why = "NOAA's newest Kp is from 07:12 UTC.";
    const all = (p, kp, from) => bar.every(x => { const o = ovalAt(p, x); return o.al === null && o.kp === kp && o.kpFrom === from; }), L = { now: { kp: 3.33, src }, why };
    const now = await opened("2026-12-21T13:30:00Z", { live: L, listing: () => [] }), view = leoView(now), curve = () => { view.cv.strokes.length = 0; view.draw(); return view.cv.strokes.filter(x => x.style === OVAL).flatMap(x => x.line.map(q => q.map(v => v.toFixed(1)).join())).join(" "); };
    ok(all(now, 3.33, "NOAA"), "real time: NOAA's Kp, no AL"); view.at(T);
    eq(view.info().oval, `Starkov 1994 · Kp 3.3 (${src})`, "and the caption names it");
    ok(now.S.kpSrcNow && !now.cda.some(x => /^OMNI/.test(x)), "OMNI is not asked");
    const small = curve(); L.now = { kp: 7, src }; const wide = curve();
    ok(all(now, 7, "NOAA") && small && wide !== small, "Kp 7 comes while the page stands open: the oval is drawn for it, at every minute of the time bar");
    eq([view.info().oval, view.info().ovalFrom].join(" | "), `Starkov 1994 · Kp 7.0 (${src}) | Kp: NOAA SWPC.`, "with its caption and its source");
    view.at(T - HOUR); eq(view.info().oval, `Starkov 1994 · Kp 7.0 (${src})`, "also at a time the reader went to"); view.at(T);
    L.now = null; curve();
    ok(all(now, 2, "assumed"), "NOAA's last one too old: 2"); eq([view.info().oval, view.info().ovalFrom].join(" | "), `Starkov 1994 · assumed Kp 2.0 | Kp: assumed. ${why}`, "and it says that it is assumed, and why");
    view.v.setView("auroraCard", false); view.cv.texts.length = 0; view.draw(); ok(view.cv.texts.includes("assumed Kp 2.0 oval (Starkov 1994) · drag to turn"), `so does the legend drawn where there is no Aurora card: ${view.cv.texts.filter(x => /oval/.test(x)).join(" | ")}`); view.v.setView("auroraCard", true);
    // a measured 2 is told apart from it
    L.now = { kp: 2, src }; curve(); eq(view.info().oval, `Starkov 1994 · Kp 2.0 (${src})`, "a Kp 2 of NOAA's is not called assumed");
    // the time bar over the coming hours: the forecast of the minute on show, in NOAA's words
    const FC = "NOAA's forecast for 15:00–18:00 UTC", ahead = await opened("2026-12-21T13:30:00Z", { live: { now: { kp: 3.33, src }, at: (ms) => (ms < T + 1.5 * HOUR ? { kp: 3.33, src } : { kp: 5.67, what: "forecast", src: FC }) }, listing: () => [] }), av = leoView(ahead);
    av.at(T + 2 * HOUR); eq([av.info().oval, ovalAt(ahead, T).kp, ovalAt(ahead, T + 2 * HOUR).kp].join(" | "), `Starkov 1994 · Kp 5.7 (${FC}) | 3.33 | 5.67`, "two hours ahead: the oval of NOAA's forecast, which is named");
    // neither of NOAA's files in when the view opens; one of the two
    const late = await opened("2026-12-21T13:30:00Z", { live: { now: null, wait: new Promise(() => {}) }, listing: () => [] }), lv = leoView(late); lv.at(T);
    eq([late.S.kp, late.S.kpSrc, late.S.kpSrcNow, lv.info().oval].join(" | "), "2 | assumed |  | Starkov 1994 · assumed Kp 2.0", "no file in: assumed");
    const one = await opened("2026-12-21T13:30:00Z", { live: { now: { kp: 4, src }, wait: new Promise(() => {}) }, listing: () => [] }); eq([one.S.kp, one.S.kpSrc, one.S.kpSrcNow].join(" | "), `4 | NOAA | ${src}`, "with one of the two in, that one");
  });
  await part("an address that opens the LEO view asks for its sky pictures' lists first", async () => {
    const leo = await opened("2024-05-11T06:00:00Z", { listing: () => ["atha"], hash: "#rung=leo" }), mag = await opened("2024-05-11T06:00:00Z", { listing: () => ["atha"] });
    eq(leo.sets.slice(0, 2).sort().join(), "THEMIS_ASI_HOURLY_MONTAGE_JPG,TREX_RGB_HOURLY_MONTAGE", "in May 2024: THEMIS and TREx RGB, before the keograms' lists"); ok(!leo.sets.some(x => /SMILE.*MONTAGE/.test(x)), "SMILE was not in service");
    ok(!mag.sets.some(x => /MONTAGE/.test(x)) && mag.sets.length === 3, "another view asks for none");
  });
  await part("archives that do not answer do not keep the view shut", async () => {
    const T = "2024-05-11T06:00:00Z", at = Date.UTC(2024, 4, 11, 6), NOW = Date.UTC(2026, 11, 21, 12), row = (ms) => `${new Date(ms).toISOString().replace(".000", "")},5,1,2,-3,450,6,,2,,,,,,,\n`;   // HRO's 15 columns (js/omni.js, HRO.params); HRO2 has none here
    const wind = () => new Response(Array.from({ length: 60 }, (_, k) => row(at - 30 * MIN + k * MIN)).join(""));
    // the page over 400 s: when the scene opened, when the wind first joined it (0: there from the start), and the minutes of wind at both times
    const both = async (o) => {
      const p = await open(T, o), minutes = () => Array.from(ctx.omni.v || []).filter(isFinite).length; let ctx = null, first = -1, joined = 0;
      const fleet = [];
      p.win.addEventListener("hso-wind", () => { if (ctx && minutes() && !joined) joined = Math.round((p.clock.now() - NOW) / 1000); });
      p.win.addEventListener("hso-fleet", () => { fleet.push([Math.round((p.clock.now() - NOW) / 1000), p.S.fleet.map(f => f.id).join(), p.S.kp]); });
      p.win.HSO_SOURCE.load().then((r) => { ctx = r.ctx; first = minutes(); });
      await p.clock.pass(400e3);
      return { p, scene: Math.round((p.ready - NOW) / 1000), first, joined, n: minutes(), fleet };
    };
    const dead = await both({ cdaweb: () => "silent" });
    ok(dead.scene >= 1 && dead.scene <= 2, `silent: the scene after ${dead.scene} s`); eq(dead.n, 0, "with no solar wind");
    eq((dead.p.win.HSO_SOURCE.tasks().find(x => x[0] === "OMNI solar wind") || [])[1], "error", "and the loading list says which request failed");
    ok(dead.p.S.frames.t.length > 100 && dead.p.S.mms.none, "the frames are worked out here, and no MMS is drawn");
    ok(!dead.p.S.waits.wind && !dead.p.S.waits.mms && dead.p.S.lacks().mms && dead.p.S.lacks().craft, "after that nothing is waited for, and the positions are missed");
    // one request it sits on, the others answered: asked again after 45 s, and the answer joins the open view
    const sat = await both({ cdaweb: (id, k) => (id !== "OMNI_HRO_1MIN" ? null : k < 2 ? "silent" : wind()) });
    ok(sat.scene <= 2 && sat.first === 0 && sat.n > 30 && sat.joined >= 44 && sat.joined <= 60, `a request it sits on is asked again: open after ${sat.scene} s, ${sat.n} minutes of wind join after ${sat.joined} s`);
    // a slow connection: 200 bytes every 2 s for 80 s
    const slow = await both({ cdaweb: (id, k) => {
      if (id !== "OMNI_HRO_1MIN") return null;
      const all = new TextEncoder().encode(Array.from({ length: 200 }, (_, j) => row(at - 100 * MIN + j * MIN)).join("")), step = Math.ceil(all.length / 40); let o = 0;
      return new Response(new ReadableStream({ async pull(c) { await new Promise(r => SLOW.clock.add(r, 2000)); if (o >= all.length) c.close(); else { c.enqueue(all.slice(o, o + step)); o += step; } } }));
    } });
    ok(slow.scene <= 2 && slow.n > 100 && slow.joined >= 70 && slow.joined <= 100, `a slow download is waited for: ${slow.n} minutes of wind join after ${slow.joined} s`);
    // SSCWeb after 15 s: the craft join; within the 1.5 s they are there from the start, and nothing is drawn twice
    const pos = (ids) => Object.fromEntries(ids.filter(x => ["sdo", "wind", "cluster1"].includes(x)).map(x => [x, Array.from({ length: 800 }, (_, k) => [at - 66 * HOUR + k * 10 * MIN, [40000, 1000 * (k % 20), 500]])]));
    const kp = (id) => (id === "OMNI2_H0_MRG1HR" ? Array.from({ length: 24 }, (_, k) => [at - 12 * HOUR + k * HOUR + 30 * MIN, 80]) : null);
    const late = await both({ sscweb: pos, sscAfter: 15000, hapi: kp }), ALL = "Wind,SDO,Cluster-1", end = late.fleet.find(x => x[1] === ALL) || [];
    ok(late.scene <= 3 && end[0] >= 15 && end[0] <= 40, `SSCWeb after 15 s: open after ${late.scene} s, ${end[1]} after ${end[0]} s`);
    eq(end[2], 8, "with the Kp of the moment kept"); ok(!late.p.S.waits.craft && !late.p.S.lacks().craft && late.p.S.fleet.map(f => f.id).join() === ALL, "then nothing is waited for or missed of them");
    const soon = await both({ sscweb: pos, sscAfter: 200, hapi: kp });
    ok(soon.scene <= 3 && soon.fleet.every(x => x[1] === ALL) && soon.p.S.fleet.map(f => f.id).join() === ALL, `SSCWeb at once: open after ${soon.scene} s with ${soon.p.S.fleet.length} craft, and nothing joins later`);
  });

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL the checks threw:", e); process.exit(1); });

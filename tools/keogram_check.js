#!/usr/bin/env node
/* The keogram window's pure parts (js/keogram.js) against Helios's KeogramPanel, KeogramLayout, MontageLayout,
 * AllSkySites and LEOStationCard, and the daily-keogram listing in js/leo-sky-data.js:
 *   - a column is blank (the camera was off) when ≥ 98 % of it is near-white; it is made transparent;
 *   - Night crops to the hours the camera ran ±20 min, never under 3 h, inside the day;
 *   - Brighten: one gain per day, the brightest 0.5 % of the imaging pixels to white, at most 8×, alpha kept;
 *   - column c is drawn centered at 120c + 30 s, and x ↔ time round-trips; the hour ticks; the shaded outside parts;
 *   - a montage's minute tile; the camera spans; the hover card's and legend's lines; why a day has no keogram;
 *   - the Sun's elevation against astropy 7.2 (get_sun → AltAz, no refraction), within 0.05°;
 *   - the listing: two cameras at a site → the higher-numbered unit; another day's file is not taken; a listing the page
 *     holds is used without asking again;
 * and the window itself, on a page and a clock of its own, when UCalgary does not answer (2026-12-21):
 *   - it asks again by itself 30 s after a failure, then after twice as long each time, 5 min at most, not inside a cooldown,
 *     and says so once, without a counter; a new day, a new camera and "Ask again" ask at once and start the count over;
 *   - it asks only for what is missing; what is loaded stays on show; "no keogram" and HTTP 404 are answers, and so is a
 *     file that came twice and is not a picture;
 *   - each camera's listing counts as it comes in: one that hangs, or a few broken hours, do not hold back the rest, and a camera
 *     that is not known yet is named; a recent day is asked about again when the reader comes back to it;
 *   - on a running night nothing is claimed past the end of the keogram, a montage from before its last addition is asked for again,
 *     and a tile without a picture is not drawn; the window looks again by itself every 5 min, REGO's files once an hour until two days
 *     after their day, and "yet" is said only of what may still come;
 *   - closed, it asks nothing more; an answer to an earlier load neither shows on the new day nor wipes what came since;
 *   - whatever the order of all this, it is up again within 5 min of UCalgary.
 * fetch is stubbed: nothing leaves this machine.
 * Run: node tools/keogram_check.js      (exit status 1 on any failure)
 */
"use strict";
global.window = globalThis;
const K = require("../js/keogram.js"), T = K._test;

let fails = 0, passes = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
function eq(v, ref, what) { ok(v === ref, `${what}: ${JSON.stringify(v)} vs ${JSON.stringify(ref)}`); }
function near(v, ref, tol, what) { ok(Math.abs(v - ref) <= tol, `${what}: ${v} vs ${ref} (±${tol})`); }

// ───────────────────────── a page for the window ─────────────────────────
const fs = require("fs"), path = require("path"), vm = require("vm");
const NIGHT = Date.UTC(2024, 4, 11, 6), D1 = "2024-05-11", D2 = "2024-05-12", DAY = 864e5;
const ATHA = { code: "atha", name: "Athabasca", lat: 54.6, lon: -113.64, cams: [["themis", 200512, 999912], ["trexRGB", 202111, 999912]] };
const ATHA3 = { ...ATHA, cams: [...ATHA.cams, ["smile", 202301, 999912]] };
/** A page with `files` (of js/) on it: elements that keep what is written on them, and a clock moved by hand. t: its time; ms: the
 *  instant the HSO view shows; from, ran, wide: where in the day a keogram starts and ends (0 to 1), and its columns; run(ms, step):
 *  lets it run, a frame a step; left(): the timers and frames still waiting. */
function page(files, globals = {}) {
  const timers = new Map(), frames = new Map();
  let n = 0;
  const P = { t: Date.UTC(2026, 11, 21, 12), ms: NIGHT, from: 0, ran: 2 / 3, wide: 72, writes: 0, left: () => timers.size + frames.size,
              after: (ms, f) => { timers.set(++n, { at: P.t + ms, f }); return n; } };
  // a picture as UCalgary draws one: the camera ran from 00 to 16 UT, or as told (half its pixels white, so nothing is brightened, and half dark)
  const pixels = (w, h) => {
    const d = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) d.fill(i % w >= w * P.from && i % w < w * P.ran && Math.floor(i / w) % 2 ? 40 : 255, 4 * i, 4 * i + 4);
    return d;
  };
  const pen = (cv) => new Proxy({}, { set: () => true, get: (_, k) =>
    k === "drawImage" ? (img) => { cv.src = img.src; } : k === "measureText" ? () => ({ width: 40 })
    : k === "getImageData" ? (x, y, w, h) => ({ width: w, height: h, data: pixels(w, h) }) : () => {} });
  function element() {
    const kids = new Map(), on = {}, cls = new Set(), attr = {};
    let text = "";
    const e = {
      style: { setProperty() {} }, hidden: false, isConnected: true, width: 0, height: 0, clientWidth: 520, offsetWidth: 580, offsetHeight: 500,
      get textContent() { return text; }, set textContent(s) { text = String(s); P.writes++; },
      classList: { toggle: (c, v = !cls.has(c)) => { if (v) cls.add(c); else cls.delete(c); }, contains: (c) => cls.has(c) },
      getAttribute: (k) => attr[k] ?? null, setAttribute: (k, v) => { attr[k] = v; }, setPointerCapture() {},
      addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); }, fire: (k, ev) => { for (const f of on[k] || []) f(ev || {}); },
      querySelector: (s) => { if (!kids.has(s)) kids.set(s, element()); return kids.get(s); },
      appendChild: (c) => c, remove() { e.isConnected = false; }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 520, height: 196 }),
      getContext: () => pen(e),
      focus() { P.focused = e; }, contains: (x) => !!x && (x === e || [...kids.values()].some(k => k.contains(x))),
    };
    return e;
  }
  const ctx = vm.createContext({ console, performance: { now: () => P.t }, document: { createElement: element, get activeElement() { return P.focused || null; } },
    ImageData: class { constructor(w, h) { this.data = new Uint8ClampedArray(w * h * 4); } },
    createImageBitmap: async (b) => { const src = b.src ?? await b.text(); if (src === "broken") throw new DOMException("not a picture", "InvalidStateError"); return { width: P.wide, height: 12, src, close() {} }; },
    setTimeout: (f, ms) => P.after(ms || 0, f), clearTimeout: (id) => { timers.delete(id); },
    requestAnimationFrame: (f) => { frames.set(++n, f); return n; }, cancelAnimationFrame: (id) => { frames.delete(id); },
    localStorage: { getItem: () => null, setItem() {} }, Response, Headers, AbortController, DOMException, TextDecoder, URL, ...globals });
  ctx.window = ctx; ctx.__now = () => P.t;
  vm.runInContext("Date.now = () => __now();", ctx);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), ctx, { filename: f });
  P.ctx = ctx;
  // lets what was answered reach the window: promises alone, or (js/leo-sky-data.js reads real bodies) turns of the event loop
  const settle = files.length > 1 ? async () => { for (let k = 0; k < 8; k++) await new Promise((r) => setImmediate(r)); }
                                  : async () => { for (let k = 0; k < 60; k++) await null; };
  P.run = async (ms, step = 100) => {
    await settle();
    for (const end = P.t + ms; P.t < end;) {
      P.t = Math.min(end, P.t + step);
      for (;;) {                                              // the timers fallen due, soonest first
        const due = [...timers].filter(([, x]) => x.at <= P.t).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]); due[1].f(); await settle();
      }
      const now = [...frames.values()]; frames.clear();
      for (const f of now) f(P.t);
      await settle();
    }
  };
  return P;
}
/** The window opened on the page, as a reader sees it. */
function open(P, site = ATHA, o = {}) {
  const win = P.ctx.Keogram.open(P.ctx.document.createElement(), site, { now: () => P.ms, ...o }), q = (s) => win.el.querySelector(s);
  return { win, q,
    says: () => (q(".kw-empty").hidden ? "" : `${q(".kw-et").textContent} | ${q(".kw-ed").textContent}`),
    picture: () => (q(".kw-k canvas").hidden ? null : q(".kw-k canvas").src),
    frame: () => (!q(".kw-frame canvas").hidden ? "tile" : q(".kw-fm").classList.contains("busy") ? "…" : q(".kw-fm").textContent),
    line: () => (q(".kw-fp").hidden ? "" : q(".kw-fp").querySelector("span").textContent),
    chip: (net) => { const m = new RegExp(`data-net="${net}"[^>]*? title="([^"]*)"><i class="(\\w*)">`).exec(q(".kw-chips").innerHTML || ""); return m ? { tip: m[1], dot: m[2] } : {}; },
    on: () => (/kw-chip on" data-net="(\w+)"/.exec(q(".kw-chips").innerHTML) || [])[1],
    pick: (net) => q(".kw-chips").fire("click", { target: { closest: () => ({ dataset: { net } }) } }),
    again: (button = ".kw-re") => q(button).fire("click") };
}
/** A data layer that is told how UCalgary is. down(what): no answer (404: the file is not there); none(net, day): no keogram that day;
 *  broken(what): the file is not a picture; tiles(what): how many minutes of a montage have one; hold(what): the answer waits in `held`.
 *  A file asked for past the copies kept of it is "<what> anew" in `asked` and has anew = true as the second argument of these.
 *  rest: the end of its cooldown. asked: what was sent ({ at, what }); as in js/leo-sky-data.js an answer is shared and kept, a failure
 *  is not, and nothing is sent inside a cooldown. */
function layer(P, set = {}) {
  const kept = new Map(), miss = new Map(), t0 = P.t, FILE = "https://data.phys.ucalgary.ca/";
  const L = { asked: [], held: [], rest: 0, delay: 200, hours: [4, 5, 6, 7, 8, 9], down: () => false, none: () => false, broken: () => false, tiles: () => 60, hold: () => false, ...set };
  function send(what, value, signal, anew) {
    if (P.t < L.rest) return Promise.reject({ kind: "transient" });
    L.asked.push({ at: P.t, what: what + (anew ? " anew" : "") });
    return new Promise((res, rej) => {
      const end = () => { const d = L.down(what, anew); if (signal && signal.aborted) rej({ kind: "cancelled" }); else if (d) rej({ kind: d === 404 ? "notFound" : "transient" }); else res(value()); };
      if (L.hold(what)) L.held.push({ what, end });
      else { P.after(L.delay, end); if (signal) signal.addEventListener("abort", () => rej({ kind: "cancelled" })); }
    });
  }
  function shared(what, value, signal, url = what) {
    if (!kept.has(url)) kept.set(url, send(what, value, signal, anew(url)).catch((e) => { kept.delete(url); miss.set(url, e.kind); return null; }));
    return kept.get(url);
  }
  const sheet = (n) => { const d = new Uint8ClampedArray(960); for (let i = 0; i < 240; i++) if (Math.floor(i / 40) * 10 + Math.floor((i % 20) / 2) >= n) d.fill(250, 4 * i, 4 * i + 4); return d; };
  const day = (ms) => new Date(ms).toISOString().slice(0, 10), name = (url) => url.slice(FILE.length).replace(/\?.*/, "").replace(/\//g, " "), anew = (url) => /\?\d+$/.test(url);
  L.api = {
    seedKeogramList() {}, resting: () => ({ ucalgary: Math.max(0, L.rest - P.t), aurorax: 0 }), montageMiss: (url) => miss.get(url),
    keogramList: (net, ms) => shared(`list ${net} ${day(ms)}`, () => ({ gill: `${FILE}gill/${net}/${day(ms)}`, ...(L.none(net, day(ms)) ? {} : { atha: `${FILE}keogram/${net}/${day(ms)}` }) })),
    keogramImage: (url, signal) => send(name(url), () => ({ src: L.broken(name(url)) ? "broken" : name(url) }), signal, anew(url)),
    montageList: (net, ms) => shared(`hours ${net} ${day(ms)}`, () => ({ atha: Object.fromEntries(L.hours.map((h) => [h, `${FILE}montage/${net}/${day(ms)}/${h}`])) })),
    montage: (url, signal) => shared(name(url), () => ({ w: 20, h: 12, rgba: sheet(L.tiles(name(url), anew(url))), at: P.t }), signal, url),
  };
  /** When `what` (a name, or the start of one) was asked for [s after the start]. */
  L.times = (what) => L.asked.filter((a) => a.what.startsWith(what)).map((a) => (a.at - t0) / 1000);
  return L;
}
/** The window, on a page whose data layer is told `set`. */
function stage(set, site) { const P = page(["keogram.js"]), L = layer(P, set); P.ctx.LeoSkyData = L.api; return { P, L, W: open(P, site) }; }

(async () => {
  console.log("brightness stretch (KeogramStretch, as MMSTrackerCoreTests.testKeogramStretchGain)");
  {
    const hist = (pairs) => { const h = new Array(256).fill(0); for (const [v, n] of pairs) h[v] += n; return h; };
    near(T.stretchGain(hist([[25, 1000], [51, 10]])), 5, 1e-9, "ATHA-like: the brightest pixels at 51 become white");
    eq(T.stretchGain(hist([[40, 100], [255, 100]])), 1, "a keogram that reaches white is left as published");
    eq(T.stretchGain(hist([[10, 500]])), T.STRETCH.maxGain, "a dark, empty night is brightened at most 8x");
    eq(T.stretchGain(new Array(256).fill(0)), 1, "an empty histogram");
    near(T.stretchGain(hist([[85, 999], [255, 1]])), 3, 1e-9, "one bright speck in 1000 pixels does not set the scale");
    // the histogram counts only the columns the camera ran; brighten keeps alpha, so blank columns stay transparent
    const w = 3, h = 2, rgba = new Uint8ClampedArray(w * h * 4);
    const px = (x, y, r, g, b, a) => { const i = (y * w + x) * 4; rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = a; };
    px(0, 0, 0, 0, 0, 0); px(0, 1, 0, 0, 0, 0);                  // a blank column, already transparent
    px(1, 0, 20, 30, 10, 255); px(1, 1, 51, 40, 45, 255); px(2, 0, 25, 25, 25, 255); px(2, 1, 5, 5, 5, 255);
    const hg = T.brightnessHistogram(rgba, w, h, Uint8Array.from([0, 1, 1]));
    eq(hg.reduce((a, b) => a + b, 0), 4, "histogram over the 4 imaging pixels only");
    eq(hg[30] + hg[51] + hg[25] + hg[5], 4, "a pixel's brightness is its largest channel");
    const out = T.brighten(rgba, 5);
    eq([...out.slice(0, 4)].join(), "0,0,0,0", "a blank column stays transparent");
    eq([...out.slice(4, 8)].join(), "100,150,50,255", "R, G and B scaled alike, alpha kept");
    eq([...out.slice(16, 20)].join(), "255,200,225,255", "a largest channel at the limit reaches white");
    eq([...T.brighten(Uint8ClampedArray.from([20, 60, 30, 255]), 5)].join(), "85,255,128,255", "a pixel the gain would clip keeps its hue (1 : 3 : 1.5)");
    eq([...T.brighten(Uint8ClampedArray.from([10, 40, 20, 255]), 5)].join(), "50,200,100,255", "under the clip: the plain gain");
    eq([...T.brighten(Uint8ClampedArray.from([200, 200, 200, 255]), 5)].join(), "255,255,255,255", "gray past white is white");
    eq(T.brightnessNote(4.94, true, true), "Brightened ×4.9: the day's brightest 0.5 % shown as white", "footer when on");
    eq(T.brightnessNote(4.94, true, false), "As published", "footer when off");
    eq(T.brightnessNote(8, true, true), "Brightened ×8, the most applied: the day is dim, and its brightest 0.5 % stays below white", "footer at the gain's limit");
    eq(T.brightnessNote(1, false, true), "As published: the file already reaches white", "footer when there is nothing to brighten");
    eq(T.brightnessNote(3, false, true), "As published", "footer when a brightened copy could not be made");
    eq(T.brightnessNote(1, false, true, 0.533), "As published: 53 % of the file is at full white", "footer for a saturated file (LUCK REGO, 2024-05-11)");
    eq(T.brightnessNote(1, false, true, 0.04), "As published: the file already reaches white", "a few white pixels are not called saturated");
    near(T.saturatedShare(hist([[40, 100], [250, 60], [255, 40]])), 0.5, 1e-9, "the share at 250 and above");
    eq(T.saturatedShare(new Array(256).fill(0)), 0, "an empty histogram has no saturated share");
    eq(JSON.stringify(T.dataRuns(Uint8Array.from([0, 1, 1, 0, 0, 1]))), "[[1,3],[5,6]]", "runs of the columns the camera ran");
    eq(JSON.stringify(T.dataRuns(new Uint8Array(4))), "[]", "no runs when the camera never ran");
  }

  console.log("blank columns (KeogramImage.process)");
  {
    const w = 8, h = 50, rgba = new Uint8ClampedArray(w * h * 4);
    const paint = (x, y, v) => { const i = (y * w + x) * 4; rgba[i] = rgba[i + 1] = rgba[i + 2] = v; rgba[i + 3] = 255; };
    for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) paint(x, y, 40);
    for (let y = 0; y < h; y++) { paint(0, y, 255); paint(1, y, 240); }          // white, and near-white (≥ 235)
    for (let y = 0; y < 49; y++) paint(2, y, 250);                                // 49 of 50 = 98 %: blank
    for (let y = 0; y < 48; y++) paint(3, y, 250);                                // 48 of 50 = 96 %: data
    for (let y = 0; y < h; y++) paint(4, y, 234);                                 // under the threshold: data
    for (let y = 0; y < h; y++) { const i = (y * w + 5) * 4; rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 200; }   // yellow: data
    const has = T.maskBlank(rgba, w, h);
    eq(Array.from(has).join(""), "00011111", "hasData");
    ok(rgba[3] === 0 && rgba[(10 * w + 2) * 4 + 3] === 0, "a blank column is transparent");
    ok(rgba[(10 * w + 3) * 4 + 3] === 255 && rgba[(10 * w + 3) * 4] === 250, "a data column is untouched");
  }

  console.log("the night window (KeogramStrip.window)");
  {
    const mk = (a, b, n = 720) => { const h = new Uint8Array(n); for (let c = a; c <= b; c++) h[c] = 1; return h; };
    const atha = mk(155, 297);                                         // ATHA THEMIS, 2024-05-11 (measured on UCalgary's file)
    const w = T.nightWindow(atha, true);
    eq(w.t0, 155 * 120 - 1200, "start: the first column −20 min"); eq(w.t1, 298 * 120 + 1200, "end: after the last column +20 min");
    const all = T.nightWindow(atha, false);
    ok(all.t0 === 0 && all.t1 === 86400, "Night off: the whole UT day");
    const short = T.nightWindow(mk(300, 310), true);
    eq(short.t1 - short.t0, 3 * 3600, "a short night is widened to 3 h");
    eq((short.t0 + short.t1) / 2, (300 * 120 - 1200 + 311 * 120 + 1200) / 2, "… about its middle");
    const edge = T.nightWindow(mk(0, 10), true);
    ok(edge.t0 === 0 && edge.t1 === 6060, `clamped to the day: [${edge.t0}, ${edge.t1}]`);
    const none = T.nightWindow(new Uint8Array(720), true);
    ok(none.t0 === 0 && none.t1 === 86400, "no imaging: the whole day");
  }

  console.log("columns and the time axis (KeogramLayout, KeogramStrip)");
  {
    eq(T.column(0, 720), 0, "00:00:00"); eq(T.column(89.9, 720), 0, "00:01:29.9"); eq(T.column(90, 720), 1, "00:01:30");
    eq(T.column(86399, 720), 719, "the last second"); eq(T.column(-500, 720), 0, "before the day, clamped");
    eq(T.column(3600 + 30, 1440), 61, "a 1440-column keogram: ⌊(s + 30)/60⌋");
    const has = new Uint8Array(720); has[100] = 1;
    ok(T.imagingAt(has, 100 * 120) && !T.imagingAt(has, 100 * 120 + 100), "imaging at the cursor from the column");
    const plot = T.plotRect(530, 196);
    ok(plot.x === 22 && plot.y === 6 && plot.w === 500 && plot.h === 170, `plot rect ${JSON.stringify(plot)}`);
    const win = { t0: 17400, t1: 36960 };
    eq(T.xAt(17400, win, plot), 22, "the window's start at the plot's left"); eq(T.xAt(36960, win, plot), 522, "its end at the right");
    eq(T.secAtX(272, win, plot), 27180, "the middle");
    for (const s of [17400, 20000, 33333.5, 36960]) near(T.secAtX(T.xAt(s, win, plot), win, plot), s, 1e-6, `x ↔ time at ${s} s`);
    eq(T.secAtX(0, win, plot), 17400, "left of the plot: clamped"); eq(T.secAtX(999, win, plot), 36960, "right of it: clamped");
    eq(T.secAtX(999, { t0: 0, t1: 86400 }, plot), 86399, "the whole day's right edge stays in the day");
    const r = T.imageRect(win, plot);
    for (const c of [0, 145, 200, 719]) near(r.x + (c + 0.5) * r.w / 720, T.xAt(120 * c + 30, win, plot), 1e-9, `column ${c} centered at 120c + 30 s`);
    const whole = T.imageRect({ t0: 0, t1: 86400 }, plot);
    near(whole.x, 22 - 500 * 30 / 86400, 1e-9, "the whole day starts 30 s before 00:00");
  }

  console.log("hour ticks, shading, montage tiles");
  {
    const day = T.hourTicks({ t0: 0, t1: 86400 }, 500);
    eq(day.map(t => t.label).join(" "), "00 02 04 06 08 10 12 14 16 18 20 22 24", "whole day at 500 px: every 2 h, 24 at the end");
    eq(T.hourTicks({ t0: 0, t1: 86400 }, 300).map(t => t.h).join(), "0,3,6,9,12,15,18,21,24", "at 300 px: every 3 h");
    eq(T.hourTicks({ t0: 17400, t1: 36960 }, 500).map(t => t.label).join(" "), "05 06 07 08 09 10", "a night: every hour");
    const parts = T.outsideParts({ t0: 17400, t1: 36960 }, 20000, 30000);
    eq(JSON.stringify(parts), JSON.stringify([{ a: 17400, b: 20000 }, { a: 30000, b: 36960 }]), "outside the time machine, both sides");
    eq(T.outsideParts({ t0: 17400, t1: 36960 }, 0, 86400).length, 0, "inside it: nothing shaded");
    eq(JSON.stringify(T.tileRect(0, 640, 384)), JSON.stringify({ x: 0, y: 0, w: 64, h: 64 }), "THEMIS minute 0");
    eq(JSON.stringify(T.tileRect(59, 640, 384)), JSON.stringify({ x: 576, y: 320, w: 64, h: 64 }), "THEMIS minute 59");
    eq(JSON.stringify(T.tileRect(13, 830, 432)), JSON.stringify({ x: 249, y: 72, w: 83, h: 72 }), "TREx RGB minute 13");
    eq(T.tileRect(60, 640, 384), null, "minute 60: none");
    if (T.blankTile) {
      const m = { w: 100, h: 60, rgba: new Uint8ClampedArray(24000).fill(250) }, paint = (minute, k, v) => { const r = T.tileRect(minute, 100, 60); for (let j = 0; j < k; j++) m.rgba.fill(v, ((r.y + Math.floor(j / 10)) * 100 + r.x + j % 10) * 4, ((r.y + Math.floor(j / 10)) * 100 + r.x + j % 10) * 4 + 3); };
      paint(12, 100, 60); paint(13, 2, 60); paint(14, 3, 60); paint(15, 100, 240); paint(16, 100, 127); paint(17, 100, 70);
      eq([11, 12, 13, 14, 15, 60].map((k) => T.blankTile(m, k)).join(), "true,false,true,false,true,true", "a tile without a picture: 98 % of it light (THEMIS's were 240), or no such tile");
      eq([16, 17].map((k) => T.blankTile(m, k)).join(), "true,true", "gray 127 and 70, as THEMIS's would be under moonlit cloud (its grays are ranks): no picture either");
    } else ok(false, "blankTile is not there");
  }

  console.log("camera spans, the hover card and the legend (AllSkySites, LEOStationCard, LEOGlobe.statusLine)");
  {
    const atha = { code: "atha", cams: [["themis", 200512, 999912], ["rego", 201407, 201512], ["trexRGB", 202111, 999912], ["smile", 202410, 999912]] };
    eq(K.spans(atha), "THEMIS ASI since 2005 · REGO 2014–2015 · TREx RGB since 2021 · SMILE ASI since 2024", "ATHA's spans");
    eq(K.spans({ cams: [["themis", 200512, 201812]] }), "THEMIS ASI 2005–2018", "a closed site");
    eq(K.spans({ cams: [["rego", 201507, 201511]] }), "REGO 2015", "one year");
    eq(K.inServiceOnDay(atha, Date.UTC(2015, 11, 31, 23)).join(), "themis,rego", "REGO's last day: in service");
    eq(K.inServiceOnDay(atha, Date.UTC(2016, 0, 1, 1)).join(), "themis", "the day after: not");
    eq(K.inServiceOnDay(atha, Date.UTC(2005, 10, 30, 23)).join(), "", "before the first camera: none");
    const lines = K.cardLines({ site: atha, lat: 54.6, lon: -113.64, elev: -48.2, status: "ready", day: "2024-05-11",
                                nets: ["themis", "trexRGB", "smile"], have: ["themis", "trexRGB"], notes: ["Cloudy"], clickable: true });
    eq(lines.map(l => l.k).join(), "spans,coords,sun,data,note,overlay,explore,click", "the card's lines, in order");
    eq(lines[6].text, "To explore this data further, please visit data.phys.ucalgary.ca", "the line that sends people to UCalgary");
    eq(lines[1].text, "54.60°N 113.64°W", "coordinates"); eq(lines[2].text, "Sun -48° · dark", "the Sun"); ok(lines[2].dark, "dark: green");
    eq(lines[3].text, "Keogram 2024-05-11 UT: THEMIS · TREx", "the day's keograms");
    eq(lines[7].text, "Click for the keogram", "the last line");
    const conj = K.cardLines({ site: atha, lat: 54.6, lon: -113.64, elev: -30, status: "ready", day: "2008-02-26", nets: ["themis"], have: ["themis"],
                               notes: [{ text: "Conjugate: THEMIS-E north foot in view", color: "rgba(111,224,255,1)" }], clickable: false });
    eq(conj.filter(l => l.k === "overlay").map(l => `${l.text}|${l.color}`).join(), "Conjugate: THEMIS-E north foot in view|rgba(111,224,255,1)", "a colored overlay note");
    eq(K.sunLine(-11.2), "Sun -11° · twilight, dark enough to record", "−11°"); eq(K.sunLine(-5), "Sun -5° · twilight", "−5°");
    eq(K.sunLine(3.4), "Sun +3° · daylight", "+3°"); eq(K.sunLine(-0.3), "Sun -0° · twilight", "−0.3° (Swift's %+.0f)");
    eq(K.dataLine("ready", "2024-05-11", ["smile"], ["themis"]), "No keogram on 2024-05-11 UT", "no keogram");
    eq(K.dataLine("offline", "2024-05-11", ["themis"], null), "Keogram listing unavailable (offline?)", "offline");
    eq(K.dataLine("loading", "2024-05-11", ["themis"], null), "Checking the day's keograms…", "loading");
    const chbg = K.cardLines({ site: { code: "chbg", cams: [["themis", 200512, 201812]] }, lat: 49.81, lon: -74.42, elev: 2, status: null, nets: ["themis"], have: null, clickable: false });
    eq(chbg.map(l => l.k).join(), "spans,coords,sun,explore", "no listing, no note, not clickable: still the UCalgary line");
    eq(K.NETS.map(n => K.PAGE[n] || "").filter(u => /^https:\/\/data\.phys\.ucalgary\.ca\/data\/datasets\/[a-z_]+\.html$/.test(u)).length, K.NETS.length, "every network has its dataset page"); ok(!chbg[2].dark, "daylight: gold");
    eq(K.legendStatus({ day: "2004-01-01", ms: Date.UTC(2004, 0, 1), nets: [], status: "ready", counts: {} }), "2004-01-01 UT · THEMIS ASI, the first cameras drawn here, began in Dec 2005", "before first light");
    eq(K.legendStatus({ day: "2020-01-01", ms: Date.UTC(2020, 0, 1), nets: [], status: "ready", counts: {} }), "2020-01-01 UT · no camera in service", "none in service");
    eq(K.legendStatus({ day: "2024-05-11", ms: 0, nets: ["themis"], status: "offline", counts: {} }), "2024-05-11 UT · UCalgary unreachable", "offline");
    eq(K.legendStatus({ day: "2024-05-11", ms: 0, nets: ["themis", "trexRGB", "smile"], status: "ready", counts: { themis: 8, trexRGB: 3, smile: 0 } }),
       "2024-05-11 UT keograms: 8 THEMIS · 3 TREx", "the day's count");
    eq(K.legendStatus({ day: "2024-06-21", ms: 0, nets: ["themis"], status: "ready", counts: { themis: 0 } }), "2024-06-21 UT · no camera recorded that day", "none recorded");
  }

  console.log("what the window says (KeogramPanel.missingReason, notImagingText)");
  {
    const summer = T.missingReason({ code: "KAKT", lat: 70.13, lon: -143.62, dayMs: Date.UTC(2024, 5, 21), now: Date.UTC(2026, 0, 1), others: [] });
    ok(summer.startsWith("The Sun never got 10° below the horizon at KAKT that UT day"), `summer: ${summer}`);
    const off = T.missingReason({ code: "ATHA", lat: 54.6, lon: -113.64, dayMs: Date.UTC(2023, 0, 10), now: Date.UTC(2026, 0, 1), others: ["trexRGB", "smile"] });
    eq(off, "The camera did not run that night (maintenance, a weather shutdown, or the station was down). This site's TREx RGB and SMILE ASI has one — pick it above.", "winter, others have one");
    const fresh = T.missingReason({ code: "ATHA", lat: 54.6, lon: -113.64, dayMs: Date.UTC(2023, 0, 10), now: Date.UTC(2023, 0, 11, 6), others: [] });
    eq(fresh, "UCalgary posts each night's summary as the night goes on. This one may not be posted yet.", "within 2 days (2026-12-22, 02:44 UT: the running day's keograms were there)");
    const at = Date.UTC(2024, 4, 11, 12, 34);
    eq(T.notImagingText("ATHA", 5.2, at), "Not imaging at 12:34 UT — daylight at ATHA (Sun +5°)", "daylight");
    eq(T.notImagingText("ATHA", -8, at), "Not imaging at 12:34 UT — twilight at ATHA (Sun -8°)", "twilight");
    eq(T.notImagingText("ATHA", -20, at), "Not imaging at 12:34 UT — dark enough (Sun -20°) but the camera was off", "dark, off");
    eq(T.notImagingText("ATHA", -20, at, Date.UTC(2024, 4, 11, 12)), "No frame for 12:34 UT yet. UCalgary's keogram ended at 12:00 UT when it was loaded. ↻ asks for a newer one.", "dark, past the end of a file that was not finished: not known");
    eq(T.notImagingText("ATHA", -20, at, null), "No frame for 12:34 UT yet. UCalgary's keogram was empty when it was loaded. ↻ asks for a newer one.", "and one with no column yet");
    eq(T.notImagingText("ATHA", 5.2, at, Date.UTC(2024, 4, 11, 12)), "Not imaging at 12:34 UT — daylight at ATHA (Sun +5°)", "daylight says why by itself");
  }

  console.log("the Sun's elevation against astropy 7.2");
  for (const [lat, lon, iso, ref] of [[54.6, -113.64, "2024-05-11T08:41:00Z", -15.829], [70.13, -143.62, "2024-06-21T12:00:00Z", 6.973],
                                       [56.38, -94.64, "2023-03-24T06:00:00Z", -32.074], [0, 0, "2015-10-16T13:07:02Z", 67.866],
                                       [-33.9, 151.2, "2010-01-01T00:00:00Z", 61.907]]) {
    near(K.sunElevationDeg(lat, lon, Date.parse(iso)), ref, 0.05, `${lat}, ${lon} at ${iso}`);
  }

  console.log("the daily-keogram listing (js/leo-sky-data.js)");
  {
    const D = require("../js/leo-sky-data.js");
    eq(JSON.stringify(D._test.keogramName("20240511__atha_themis02_full-keogram.pgm.jpg")), JSON.stringify({ day: "20240511", site: "atha", rank: 2 }), "a THEMIS name");
    eq(D._test.keogramName("20240511_06_atha_themis02_full-montage.pgm.jpg"), null, "a montage is not a keogram");
    const base = "https://data.phys.ucalgary.ca/sort_by_project/THEMIS/asi/stream2/2024/05/11/";
    let asked = 0;
    global.fetch = async (url) => {
      asked++;
      ok(/^https:\/\/api\.phys\.ucalgary\.ca\/api\/v1\/data_distribution\/urls\?name=THEMIS_ASI_DAILY_KEOGRAM_JPG&start=2024-05-11T00:00:00&end=2024-05-11T23:59:59$/.test(url), `the request: ${url}`);
      return new Response(JSON.stringify({ urls: [
        base + "atha_themis02/20240511__atha_themis02_full-keogram.pgm.jpg",
        base + "atha_themis21/20240511__atha_themis21_full-keogram.pgm.jpg",
        base + "gill_themis19/20240511__gill_themis19_full-keogram.pgm.jpg",
        base + "fsmi_themis13/20240510__fsmi_themis13_full-keogram.pgm.jpg",
        "https://elsewhere.example/20240511__snkq_themis20_full-keogram.pgm.jpg",
      ] }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const m = await D.keogramList("themis", Date.UTC(2024, 4, 11, 8, 41));
    eq(Object.keys(m).sort().join(), "atha,gill", "the sites: another day's file and another host left out");
    ok(/atha_themis21_/.test(m.atha), "two cameras at ATHA: the higher-numbered unit");
    await D.keogramList("themis", Date.UTC(2024, 4, 11, 23));
    eq(asked, 1, "the same day is asked once");
    D.seedKeogramList("rego", Date.UTC(2023, 2, 24), { gill: "https://data.phys.ucalgary.ca/x/20230324__gill_rego-652_6300-keogram.png.jpg" });
    const r = await D.keogramList("rego", Date.UTC(2023, 2, 24, 6));
    ok(r && r.gill && asked === 1, "a listing the page holds is used without asking");
    global.fetch = async () => new Response("", { status: 500 });
    const failed = await D.keogramList("smile", Date.UTC(2024, 4, 11));
    eq(failed, null, "UCalgary not answering: null");
  }

  const LIST = `list themis ${D1}`, KEO = `keogram themis ${D1}`, HOURS = `hours themis ${D1}`, MONTAGE = `montage themis ${D1}`;
  const SILENT = (n) => `UCalgary did not answer | Asking again in ${n}.`, PAUSE = (n) => `UCalgary asked for a pause | Asking again in ${n}.`;
  const LINE = (n) => `UCalgary did not answer. Asking again in ${n}.`;

  console.log("asking again: the waits, and how they read");
  if (T.againWait) {
    eq([0, 1, 2, 3, 4, 5, 60].map((n) => T.againWait(n, 0) / 1000).join(), "30,60,120,240,300,300,300", "30 s, twice as long each time, 5 min at most");
    eq([T.againWait(0, 90e3), T.againWait(3, 90e3), T.againWait(0, 5e3), T.againWait(9, 600e3)].join(), "90000,240000,30000,600000", "a cooldown longer than the wait decides");
    eq([30e3, 60e3, 89.99e3, 90e3, 120e3, 240e3, 300e3, 437e3, 600e3, 3599e3, 3600e3, 3630e3, 7500e3, 21600e3].map(T.waitText).join(), "30 s,1 min,90 s,90 s,2 min,4 min,5 min,7 min 17 s,10 min,59 min 59 s,1 h,1 h 1 min,2 h 5 min,6 h", "in words");
  } else ok(false, "the waits (againWait, waitText) are not there");

  console.log("the window when UCalgary does not answer: it says so, asks again by itself, and recovers");
  {
    let out = true;
    const { P, L, W } = stage({ down: () => out });
    await P.run(1000);
    eq(W.says(), SILENT("30 s"), "says it, and when it asks again"); eq(W.q(".kw-again").hidden, false, "with Ask again beside it");
    const before = P.writes;
    await P.run(28000);
    eq(P.writes - before, 0, "nothing is written during the wait (no counter)"); eq(L.asked.length, 2, "nor asked: the two cameras' listings, once each");
    await P.run(1300);
    eq(W.says(), "Loading the THEMIS ASI keogram for 2024-05-11 UT… | ", "30 s on: asking");
    await P.run(400);
    eq(W.says(), SILENT("1 min"), "still no answer: twice the wait");
    await P.run(20 * 60e3 - 30700);
    const at = L.times(LIST), gaps = at.slice(1).map((t, k) => Math.round(t - at[k]));
    eq(gaps.join(), "30,60,120,240,300,300", "the waits over 20 min"); eq(L.asked.length, 2 * at.length, "each listing once a round, and no file is asked for");
    eq(W.says(), SILENT("5 min"), "at most 5 min");
    out = false;
    await P.run(5 * 60e3);
    eq(`${W.says()}|${W.picture()}|${W.frame()}|${W.line()}`, `|${KEO}|tile|`, "UCalgary is back: the keogram and its frames, by themselves");
    eq(W.chip("themis").dot + W.chip("trexRGB").dot, "yy", "and the cameras' dots");
    const n = L.asked.length;
    await P.run(3600e3, 1000);
    eq(L.asked.length, n, "all in hand: an hour on, nothing more was asked"); eq(new Set(L.asked.slice(-8).map((a) => a.what)).size, 8, "nothing asked twice in the last round");
    W.win.close(); eq(P.left(), 0, "closed: no timer and no frame left");
  }
  {
    // the listing answers and the picture does not (another server): only the picture is asked for again
    let out = true;
    const { P, L, W } = stage({ down: (w) => out && w === KEO });
    await P.run(95e3);
    eq(L.times(KEO).map(Math.round).join(), "0,30,91", "the picture: asked again after 30 s, then 1 min"); eq(L.times("list").length, 2, "the listings: not again");
    eq(W.says(), SILENT("2 min"), "and says when");
    out = false; await P.run(121e3);
    eq(W.picture(), KEO, "it came in"); eq(W.says(), "", "and nothing is said");
  }
  {
    // once something is answered the count starts over
    let bad = KEO;
    const { P, W } = stage({ down: (w) => w === bad });
    await P.run(95e3); eq(W.says(), SILENT("2 min"), "two rounds without an answer");
    bad = HOURS; await P.run(121e3);
    eq(`${W.picture()}|${W.line()}`, `${KEO}|${LINE("30 s")}`, "the picture came, its frames' list did not: 30 s again");
  }

  {
    const { P, L, W } = stage({ down: (w) => w === KEO || w === `list trexRGB ${D1}`, hold: (w) => w === KEO });
    await P.run(10e3); L.held[0].end(); L.hold = () => false; await P.run(29.5e3); eq(L.times(KEO).join(), "0.2", "a listing fails at 0.2 s, the picture at 10 s: not asked for again before 40 s");
    await P.run(1e3); eq([KEO, `list trexRGB ${D1}`].map((w) => L.times(w).map(Math.round).join()).join(" "), "0,40 0,40", "then both at once");
  }
  {
    // three rounds without the picture or two of the listings; in the fourth TREx RGB's listing comes and then SMILE's does not
    const { P, L, W } = stage({ down: (w) => w === KEO || /^list (trexRGB|smile)/.test(w) }, ATHA3);
    await P.run(100e3); L.hold = (w) => /^list (trexRGB|smile)/.test(w); await P.run(115e3); eq(W.says(), SILENT("4 min"), "the picture has not come four times");
    const n = L.times(KEO).length; L.down = (w) => w === KEO || /^list smile/.test(w); for (const h of L.held.splice(0).sort((a, b) => (a.what < b.what ? 1 : -1))) h.end();
    await P.run(500); eq(W.says(), SILENT("30 s"), "a listing came meanwhile, so UCalgary answers again: 30 s, not what is left of 4 min"); await P.run(31e3); eq(L.times(KEO).length, n + 1, "and it is asked for then");
  }

  console.log("a cooldown (HTTP 429): not asked inside it");
  {
    const P = page(["keogram.js"]), L = layer(P); L.rest = P.t + 90e3; P.ctx.LeoSkyData = L.api;
    const W = open(P);
    await P.run(1000); eq(W.says(), PAUSE("90 s"), "the window says how long");
    await P.run(88900); eq(L.asked.length, 0, "89.9 s: nothing sent");
    await P.run(1500); eq(W.picture(), KEO, "90 s: asked, and the keogram is in"); eq(Math.min(...L.times("list")), 90, "asked as the cooldown ended");
  }
  {
    let out = true;
    const { P, L, W } = stage({ down: () => out });
    await P.run(10e3); out = false; L.rest = P.t + 60e3;                // another request of the page met a 429
    await P.run(20900); eq(L.times(LIST).join(), "0", "a cooldown that began during the wait: not asked at 30 s"); eq(W.says(), PAUSE("40 s"), "the window says so");
    await P.run(41e3); eq(L.times(LIST).join(), "0,70", "asked as it ended"); eq(W.picture(), KEO, "and answered");
  }

  console.log("closed, moved on, another camera: what waited is dropped");
  {
    const { P, L, W } = stage({ down: () => true });
    await P.run(10e3); W.win.close();
    eq(P.left(), 0, "closed during the wait: no timer and no frame left");
    await P.run(20 * 60e3, 1000); eq(L.asked.length, 2, "and nothing asked in 20 min");
  }
  {
    const { P, L, W } = stage({ hold: (w) => w === LIST, down: (w) => w === LIST });
    await P.run(1000); W.win.close(); const n = L.asked.length;
    for (const h of L.held) h.end();
    await P.run(60e3); eq(L.asked.length, n, "closed while asking: a failure that comes later asks for nothing"); eq(P.left(), 0, "and starts nothing"); eq(W.win._state.again, null, "nor waits to");
  }
  {
    let out = () => true;
    const { P, L, W } = stage({ down: (w) => out(w) });
    await P.run(100e3); eq(W.says(), SILENT("2 min"), "two rounds without an answer");
    P.ms += DAY; await P.run(500);
    eq(L.times(`list themis ${D2}`).map(Math.round).join(), "100", "another day during the wait: asked at once"); eq(W.says(), SILENT("30 s"), "and its count starts over");
    out = (w) => w.includes(D1);
    const n = L.times(LIST).length;
    await P.run(20 * 60e3, 200);
    eq(W.picture(), `keogram themis ${D2}`, "the new day is in"); eq(L.times(LIST).length, n, "the day left behind is not asked for again");
    out = () => false; P.ms -= DAY; await P.run(1000);
    eq(W.picture(), KEO, "back on it: asked at once");
  }
  {
    const { P, L, W } = stage({ down: (w) => w === KEO });
    await P.run(10e3); eq(W.says(), SILENT("30 s"), "THEMIS's picture did not come");
    W.pick("trexRGB"); await P.run(1000);
    eq(W.picture(), `keogram trexRGB ${D1}`, "another camera during the wait: asked at once");
    await P.run(20 * 60e3, 200); eq(L.times(KEO).length, 1, "the one left behind is not asked for again"); eq(W.picture(), `keogram trexRGB ${D1}`, "nor drawn");
    W.pick("themis"); await P.run(500);
    eq(L.times(KEO).length, 2, "back on it: asked at once"); eq(W.says(), SILENT("30 s"), "with its count from the start");
  }
  {
    const { P, L, W } = stage({ down: (w) => w === KEO });
    await P.run(10e3); const B = open(P, { ...ATHA, code: "gill", name: "Gillam" });
    await P.run(20 * 60e3, 200);
    eq(`${W.win._state.closed}|${B.picture()}`, `true|gill themis ${D1}`, "another station during the wait: its window takes the place of the first"); eq(L.times(KEO).length, 1, "whose picture is not asked for again");
    B.win.close(); eq(P.left(), 0, "closed: nothing left of either");
  }

  console.log("late answers");
  {
    const { P, L, W } = stage({ hold: (w) => w === KEO });
    await P.run(1000); P.ms += DAY; await P.run(3000);
    const seen = [W.picture(), W.frame(), W.line()].join("|");
    eq(seen, `keogram themis ${D2}|tile|`, "the next day is in");
    for (const h of L.held) h.end();
    await P.run(1000); eq([W.picture(), W.frame(), W.line()].join("|"), seen, "the answer for the day before changes nothing on it");
    L.hold = () => false; P.ms -= DAY; await P.run(1000); eq(W.picture(), KEO, "and that day loads when it is chosen again");
  }
  {
    // the first load is dropped while the gate holds it (its second try waits 2 s), and ends after the load that replaced it
    let held = false;
    const { P, L, W } = stage({ hold: (w) => w === KEO && !held && (held = true) });
    await P.run(1000); W.again(); await P.run(3000);
    eq(W.picture(), KEO, "asked again by hand: the keogram is in");
    L.held[0].end(); await P.run(1000);
    eq(W.picture(), KEO, "the dropped load ends late: the keogram stays"); eq(W.says(), "", "and nothing is loading");
  }
  {
    // six days are kept; a picture decoded after its day was left would push out the oldest, here the one on show
    const { P, W } = stage(), decode = P.ctx.createImageBitmap;
    let end;
    for (let k = 0; k < 6; k++) { P.ms = NIGHT + k * DAY; await P.run(1000); }
    P.ctx.createImageBitmap = (b) => new Promise((res) => { end = () => res(decode(b)); });
    P.ms = NIGHT + 6 * DAY; await P.run(1000); P.ms = NIGHT; await P.run(1000); eq(W.picture(), KEO, "back on the first of seven days");
    end(); await P.run(1000); eq(`${W.picture()}|${W.says()}`, `${KEO}|`, "the seventh's picture, decoded late, does not push it out");
  }
  {
    // THEMIS did not run on the first day and did on the next: the first day's listings, coming late, do not choose the next day's camera
    const { P, L, W } = stage({ hold: (w) => w.startsWith("list"), none: (net, d) => net === "themis" && d === D1 });
    await P.run(1000); P.ms += DAY; await P.run(1000);
    L.hold = () => false;
    for (const h of L.held.splice(0, 2)) h.end();
    await P.run(1000); for (const h of L.held) h.end();
    await P.run(3000); eq(W.picture(), `keogram themis ${D2}`, "the day before's listings do not choose the camera");
  }

  console.log("answers are not failures");
  {
    const { P, L, W } = stage({ none: () => true });
    await P.run(1000); ok(W.says().startsWith("No THEMIS ASI keogram for ATHA on 2024-05-11 UT | "), `no keogram: ${W.says()}`);
    await P.run(3600e3, 1000); eq(L.asked.length, 2, "“no keogram” is not asked again in an hour"); eq(W.q(".kw-again").hidden, true, "nor offered");
  }
  {
    const { P, L, W } = stage({ down: (w) => w === KEO && 404 });
    await P.run(1000); eq(W.says(), "UCalgary lists a THEMIS ASI keogram for ATHA on 2024-05-11 UT, but the file is not there | Its archive answered “not found” (HTTP 404).", "a listed file that is not there");
    await P.run(3600e3, 1000); P.ms += DAY; await P.run(2000); P.ms -= DAY; await P.run(2000); eq(L.times(KEO).length, 1, "is not asked for again by itself, nor on coming back"); eq(W.q(".kw-again").hidden, false, "Ask again is offered");
  }
  {
    // on show, asked for again by hand, and not there any more; a listing that goes on failing does not ask for it again
    const { P, L, W } = stage({ down: (w) => w === `list trexRGB ${D1}` });
    await P.run(3000); L.down = (w) => (w === KEO ? 404 : w === `list trexRGB ${D1}`); W.again(); await P.run(600e3, 500);
    eq([L.times(KEO).length, W.picture(), W.line()].join("|"), `2|${KEO}|`, "the one on show stays, and the answer is kept"); ok(L.times(`list trexRGB ${D1}`).length > 4, "while the listing is asked for again");
  }

  console.log("a keogram that comes and is not a picture: asked for once more, and the window says so");
  {
    const UNREAD = "UCalgary's THEMIS ASI keogram file for ATHA on 2024-05-11 UT could not be read | It was downloaded twice.";
    const { P, L, W } = stage({ broken: (w) => w === KEO });
    await P.run(1000); eq(W.says(), "UCalgary's keogram file could not be read | Asking again in 30 s.", "UCalgary did answer");
    await P.run(31e3); eq(W.says(), UNREAD, "a second time: that is an answer"); eq(W.q(".kw-again").hidden, false, "Ask again is offered");
    await P.run(3600e3, 1000); P.ms += DAY; await P.run(2000); eq(W.picture(), `keogram themis ${D2}`, "the next day is fine"); P.ms -= DAY; await P.run(2000);
    eq(`${L.times(KEO).length}|${W.says()}`, `2|${UNREAD}`, "downloaded twice in an hour, not 15 times, nor again on coming back");
    W.again(".kw-again"); await P.run(1000); eq(`${L.times(KEO).length}|${W.says()}`, "3|UCalgary's keogram file could not be read | Asking again in 30 s.", "asked for by hand: at once, and the count starts over");
    eq(L.asked.filter((a) => a.what.startsWith(KEO)).map((a) => a.what.slice(KEO.length)).join(), ", anew,", "the second time past the browser's own copy of it");
    L.broken = () => false; await P.run(31e3); eq(`${W.picture()}|${W.frame()}`, `${KEO}|tile`, "a file that was read half written comes whole");
    L.broken = (w) => w === KEO; W.again(); await P.run(1000); eq([W.picture(), W.frame(), W.line()].join("|"), `${KEO}|tile|UCalgary's keogram file could not be read. Asking again in 30 s.`, "one on show stays");
    await P.run(3600e3, 1000); eq([L.times(KEO).length, W.picture(), W.line()].join("|"), `6|${KEO}|`, "and is not asked for a third time");
  }
  {
    // the reason given is the last one: a broken file, then an outage
    const { P, L, W } = stage({ broken: (w) => w === KEO });
    await P.run(1000); L.down = () => true; await P.run(31e3); eq(W.says(), SILENT("1 min"), "broken, then no answer");
    L.down = () => false; L.broken = () => false; await P.run(61e3); eq(W.picture(), KEO, "then whole");
  }
  {
    const { P, L, W } = stage({ down: () => true, broken: (w) => w === KEO });
    await P.run(100e3); L.down = () => false; await P.run(120e3); eq(W.says(), "UCalgary's keogram file could not be read | Asking again in 30 s.", "an outage, then a broken file: UCalgary answers again, so the count starts over");
  }

  console.log("a night that is still running: past the end of UCalgary's file nothing is known yet");
  {
    const P = page(["keogram.js"]), L = layer(P, { hours: [0, 1] }); P.ctx.LeoSkyData = L.api; P.ran = 7 / 72;            // the last column: 02:00 UT
    P.t = P.ms = Date.UTC(2026, 11, 22, 2, 26);
    const W = open(P), YET = "No frame for 03:00 UT yet. UCalgary's keogram ended at 02:00 UT when it was loaded. ↻ asks for a newer one.", OFF = "Not imaging at 03:00 UT — dark enough (Sun -31°) but the camera was off"; await P.run(1000);
    eq(W.frame(), "No frame for 02:26 UT yet. UCalgary's keogram ended at 02:00 UT when it was loaded. ↻ asks for a newer one.", "after the last column (it said the camera was off)");
    P.ms = Date.UTC(2026, 11, 22, 2); await P.run(300); eq(W.frame(), "No summary frame for 02 UT yet", "at the last column the camera ran");
    L.down = () => true; P.t = Date.UTC(2026, 11, 23, 12); P.ms = Date.UTC(2026, 11, 22, 3); await P.run(1000);
    eq(W.frame(), YET, "the next day too, while UCalgary does not answer: the file on show is the one loaded then");
    L.down = () => false; await P.run(31e3); eq(W.frame(), OFF, "it answers: the window has loaded the file again by itself, and the camera was off");
    P.t = Date.UTC(2026, 11, 22, 5, 30); W.again(); await P.run(1000); eq(W.frame(), YET, "two and a half hours after the time on show it may still come");
    P.t = Date.UTC(2026, 11, 22, 12); W.again(); await P.run(1000); eq(W.frame(), OFF, "nine hours after it no more (it was “not … yet” until the day was over)");
    P.t = Date.UTC(2026, 11, 23, 2, 15); P.ran = 0; P.ms -= DAY; await P.run(1000); P.ms += 2 * DAY; await P.run(1000); eq(W.frame(), "No frame for 03:00 UT yet. UCalgary's keogram was empty when it was loaded. ↻ asks for a newer one.", "a running day's file without a column");
    L.hours = [2]; P.from = 6 / 72; P.ran = 9 / 72; P.t = Date.UTC(2026, 11, 24, 2, 50); P.ms = Date.UTC(2026, 11, 24, 1, 30); await P.run(1000);
    eq(W.frame(), "Not imaging at 01:30 UT — dark enough (Sun -18°) but the camera was off", "before the last column the file says so");
  }
  {
    const P = page(["keogram.js"]), L = layer(P, { none: () => true }); P.ctx.LeoSkyData = L.api; P.t = P.ms = Date.UTC(2026, 11, 22, 2, 26);
    const W = open(P); await P.run(1000);
    eq(`${W.says().split(" | ")[1]}|${W.frame()}`, "UCalgary posts each night's summary as the night goes on. This one may not be posted yet.|No frames to show", "no keogram of the running day");
    P.ms -= 3 * DAY; await P.run(1000); eq(W.frame(), "No imaging that UT day", "three days back: the camera did not run");
    const N = open(P, { ...ATHA, code: "kakt", name: "Kaktovik", lat: 70.13, lon: -143.62 }); P.t = P.ms = Date.UTC(2026, 5, 21, 7); await P.run(1000);
    eq(N.frame(), "No imaging that UT day", "at 70°N in June: no night, so nothing to come");
  }
  {
    // 02:45 UT, the keogram holds the night to 02:28; the LEO view asked for the 02 UT montage at 02:10, and the data layer kept it as it came
    const P = page(["keogram.js"]), M = "montage themis 2026-12-22", L = layer(P, { hours: [0, 1, 2], tiles: (w, anew) => (w === `${M} 2` ? (anew ? 30 : 10) : 60) }); P.ctx.LeoSkyData = L.api;
    const asked = (n = 0) => L.asked.slice(n).map((a) => a.what).filter((w) => /^(keogram|montage)/.test(w)).sort().join();
    P.wide = 720; P.ran = 75 / 720; P.t = Date.UTC(2026, 11, 22, 2, 45); P.ms = Date.UTC(2026, 11, 22, 2, 20);
    const W = open(P); await P.run(2000);
    eq(`${W.frame()}|${W.line()}`, "tile|", "a montage from before the keogram's last addition is asked for again: the frame is there (a white square was drawn)");
    eq(asked(), `keogram themis 2026-12-22,${M} 0,${M} 1,${M} 2,${M} 2 anew`, "once, and the hours that are whole are not (LeoSkyData has the browser ask whether its copy of a running day's keogram is the newest)");
    P.ms = Date.UTC(2026, 11, 22, 2, 45); await P.run(300); eq(W.frame(), "No frame for 02:45 UT yet. UCalgary's keogram ended at 02:28 UT when it was loaded. ↻ asks for a newer one.", "past the keogram's end");
    const n = L.asked.length; P.ran = 90 / 720; P.t = Date.UTC(2026, 11, 22, 3, 15); L.tiles = () => 60; W.again(); await P.run(2000);
    eq(`${W.frame()}|${W.line()}`, "tile|", "↻ half an hour later: the keogram is longer, and so is the hour it ended in"); eq(asked(n), `keogram themis 2026-12-22,${M} 2 anew`, "nothing else is asked for");
    P.ran = 105 / 720; P.t = P.ms = Date.UTC(2026, 11, 22, 3, 45); W.again(); await P.run(2000); eq(W.frame(), "No frame for 03:45 UT yet. UCalgary's keogram ended at 03:28 UT when it was loaded. ↻ asks for a newer one.", "to the minute (03:28 is 104/720 of a day)");
  }
  {
    // the newer montage does not come: the older one is used, its blank minutes are not drawn, and only the newer is asked for again
    const P = page(["keogram.js"]), L = layer(P, { hours: [0, 1, 2], tiles: (w) => (/ 2$/.test(w) ? 10 : 60), down: (w, anew) => anew && / 2$/.test(w) }); P.ctx.LeoSkyData = L.api;
    P.wide = 720; P.ran = 75 / 720; P.t = Date.UTC(2026, 11, 22, 2, 45); P.ms = Date.UTC(2026, 11, 22, 2, 5);
    const W = open(P); await P.run(2000); const early = W.frame(), n = L.asked.length; P.ms += 15 * 60e3; await P.run(300);
    eq(`${early}|${W.frame()}|${W.line()}`, `tile|Not loaded|2/3 h of frames. ${LINE("30 s")}`, "a minute it has, and one it has not");
    await P.run(20 * 60e3, 500); eq(L.asked.slice(n).map((a) => a.what).join(), Array(6).fill("montage themis 2026-12-22 2 anew").join(), "after 30 s, then twice as long each time: six times in 20 min");
    L.down = () => false; await P.run(301e3); eq(`${W.frame()}|${W.line()}`, "No summary frame for 02:20 UT yet|", "it came, and has no picture of that minute either: that is an answer");
    const m = L.asked.length, since = (a) => L.asked.slice(a).map((x) => x.what.split(" ").slice(3).join(" ") || "keogram").join(), came = L.asked[m - 1].at; await P.run(came + 295e3 - P.t, 1000); eq(L.asked.length, m, "not asked for again");
    await P.run(310e3, 1000); eq(since(m), "keogram,2 anew,keogram,2 anew", "but looked at again every 5 minutes, with the night's keogram: it may have grown");
    P.t = Date.UTC(2026, 11, 22, 6, 1); await P.run(1000); const k = L.asked.length; await P.run(610e3, 1000); eq(since(k), "keogram,keogram", "until three hours after its hour: then what is in hand of it is whole");
  }
  {
    // the hour's file is newer than the day's (the LEO view asked for it): its picture is shown, past the keogram's end too
    const P = page(["keogram.js"]), L = layer(P, { hours: [0, 1, 2] }); P.ctx.LeoSkyData = L.api; P.wide = 720; P.ran = 75 / 720; P.t = P.ms = Date.UTC(2026, 11, 22, 2, 45);
    const W = open(P); await P.run(2000); eq(W.frame(), "tile", "02:45, of a keogram that ends at 02:28: the hour's montage has it (it was “No frame for 02:45 UT yet”)");
  }
  {
    // hours without frames on a running day: "yet" is said of the newest only
    const P = page(["keogram.js"]), L = layer(P, { hours: [1, 2, 4], tiles: (w) => (/ 4$/.test(w) ? 40 : 60) }); P.ctx.LeoSkyData = L.api; P.wide = 720; P.ran = 165 / 720; P.t = Date.UTC(2026, 11, 22, 5, 40);
    P.ms = Date.UTC(2026, 11, 22, 3, 10); const W = open(P), at = async (h, m) => { P.ms = Date.UTC(2026, 11, 22, h, m); await P.run(300); return W.frame(); }; await P.run(2000);
    eq(W.frame(), "No summary frame for 03 UT", "03 UT, with a later hour posted: not “yet”"); eq(await at(5, 10), "No summary frame for 05 UT yet", "05 UT is still to come"); eq(await at(4, 50), "No summary frame for 04:50 UT yet", "and so is the end of 04 UT");
    P.t = Date.UTC(2026, 11, 22, 12); W.again(); await P.run(2000); eq(`${await at(5, 10)}|${await at(4, 50)}`, "No summary frame for 05 UT|No summary frame for 04:50 UT", "seven hours later neither is");
  }
  {
    // left open on a running night, the time on show at rest: it looks again every 5 minutes, and says nothing of it
    const P = page(["keogram.js"]), M = "montage themis 2026-12-22", L = layer(P, { hours: [0, 1, 2], tiles: (w) => (w === `${M} 2` && P.t < Date.UTC(2026, 11, 22, 2, 52) ? 30 : 60) }); P.ctx.LeoSkyData = L.api;
    P.wide = 720; P.ran = 75 / 720; P.t = Date.UTC(2026, 11, 22, 2, 45); P.ms = Date.UTC(2026, 11, 22, 2, 50); const t0 = P.t;
    const W = open(P); await P.run(2000); const first = W.frame(), seen = new Set(); L.delay = 900;
    for (let k = 0; k < 330; k++) { if (P.t > Date.UTC(2026, 11, 22, 2, 52)) P.ran = 90 / 720; await P.run(2000, 500); seen.add(`${W.picture()}|${W.frame()}|${W.line()}`); }
    eq([...seen].join(" ; "), [`keogram themis 2026-12-22|${first}|`, "keogram themis 2026-12-22|tile|"].join(" ; "), "02:50, posted at 02:52: the window shows it by itself, with nothing gone or said in between"); eq(first, "No frame for 02:50 UT yet. UCalgary's keogram ended at 02:28 UT when it was loaded. ↻ asks for a newer one.", "(before that)");
    const times = L.times("keogram"); eq(times.length, 3, `asked for once every 5 minutes (${times.map((s) => Math.round(s)).join(" ")} s)`); eq(L.asked.filter((a) => a.what.startsWith(M)).map((a) => a.what.slice(M.length + 1)).join(), "2,1,0,2 anew", "and of the frames only the hour that has grown");
    L.down = () => true; await P.run(250e3, 1000); eq(W.line(), LINE("30 s"), "one that is not answered is said, and asked for again as ever"); L.down = () => false; await P.run(31e3); eq(`${W.line()}|${W.frame()}`, "|tile", "until it is");
    P.t = t0 + 30 * 3600e3; await P.run(301e3, 1000); const n = L.asked.length; await P.run(3 * 3600e3, 5000); eq(L.asked.length, n, "the day over for three hours: looked at once more, and then no more");
    W.win.close(); eq(P.left(), 0, "closed, nothing waits");
  }
  {
    // just after 00 UT: the new day has no keogram; when it comes the window shows it by itself
    let posted = false; const P = page(["keogram.js"]), L = layer(P, { hours: [0] }), list = L.api.keogramList; P.ctx.LeoSkyData = L.api; L.api.keogramList = (net, ms) => (posted ? list(net, ms) : Promise.resolve({ gill: "x" }));
    P.t = P.ms = Date.UTC(2026, 11, 22, 0, 20); P.ran = 2 / 72; const W = open(P); await P.run(1000);
    eq(`${W.says()}|${W.frame()}|${W.chip("themis").dot}`, "No THEMIS ASI keogram for ATHA on 2026-12-22 UT | UCalgary posts each night's summary as the night goes on. This one may not be posted yet.|No frames to show|n", "00:20 UT: none yet"); posted = true; await P.run(301e3, 1000);
    eq(`${W.picture()}|${W.chip("themis").dot}`, "keogram themis 2026-12-22|y", "five minutes later it is there");
  }
  for (const [net, days, n, what] of [["rego", 1, 4, "REGO's of the day before, which is written anew up to 36 h later: once an hour"], ["themis", 1, 1, "THEMIS's of the day before: once"], ["rego", 3, 1, "REGO's of three days ago: once"]]) {
    const P = page(["keogram.js"]), L = layer(P); P.ctx.LeoSkyData = L.api; P.t = Date.UTC(2026, 11, 22, 10); P.ms = Date.UTC(2026, 11, 22, 6) - days * DAY;
    open(P, { ...ATHA, cams: [[net, 201411, 999912]] }); await P.run(3 * 3600e3 + 60e3, 5000); eq(L.times(`keogram ${net}`).length, n, `three hours open at 10 UT on ${what}`);
  }
  {
    // a page left open: the LEO view asked for the 23 UT montage at 23:40, and the reader opens the window when the day is over
    const P = page(["keogram.js"]), M = "montage themis 2026-12-22 23", L = layer(P, { hours: [21, 22, 23], tiles: (w, anew) => (w === M && !anew ? 30 : 60) }); P.ctx.LeoSkyData = L.api;
    P.t = Date.UTC(2026, 11, 22, 23, 40); L.api.montage("https://data.phys.ucalgary.ca/montage/themis/2026-12-22/23"); await P.run(1000);
    P.wide = 720; P.ran = 1; P.t = Date.UTC(2026, 11, 23, 4); P.ms = Date.UTC(2026, 11, 22, 23, 44);
    const W = open(P); await P.run(2000); eq(`${W.frame()}|${L.times(M).length}`, "tile|2", "the last hour is asked for again, whole");
  }
  {
    // both montages of 02 UT end early, and 01 UT does not come: the first is settled, and does not start the second's count over
    const P = page(["keogram.js"]), L = layer(P, { hours: [0, 1, 2], tiles: (w) => (/ 2$/.test(w) ? 10 : 60), down: (w) => / 1$/.test(w) }); P.ctx.LeoSkyData = L.api;
    P.wide = 720; P.ran = 75 / 720; P.t = Date.UTC(2026, 11, 22, 2, 45); P.ms = Date.UTC(2026, 11, 22, 2, 5);
    open(P); await P.run(20 * 60e3, 500); eq(["1", "2", "2 anew"].map((h) => L.asked.filter((a) => a.what === `montage themis 2026-12-22 ${h}`).length).join(), "7,1,1", "01 UT is asked for after 30 s, 1, 2, 4 and 5 min");
  }
  {
    // a night long over: a minute without a picture is said, and nothing is asked for again
    const { P, L, W } = stage({ tiles: (w) => (/ 6$/.test(w) ? 30 : 60) });
    await P.run(2000); eq(W.frame(), "tile", "06:00"); P.ms += 40 * 60e3; await P.run(500); eq(`${W.frame()}|${L.asked.filter((a) => / anew$/.test(a.what)).length}`, "No summary frame for 06:40 UT|0", "06:40, which the montage leaves blank");
  }

  console.log("what is loaded stays on show, and only what is missing is asked for");
  {
    let out = true;
    const { P, L, W } = stage({ down: (w) => out && w === HOURS });
    await P.run(1000); eq([W.picture(), W.frame(), W.line()].join("|"), `${KEO}|Not loaded|${LINE("30 s")}`, "the frames' list did not come: the keogram is on show, and the line says it (it was a spinner for good)");
    let kept = true;
    for (let k = 0; k < 300; k++) { await P.run(100); kept = kept && W.picture() === KEO; }
    eq(kept, true, "the keogram never left"); eq(W.line(), LINE("1 min"), "asked again after 30 s");
    out = false; await P.run(61e3);
    eq([W.picture(), W.frame(), W.line()].join("|"), `${KEO}|tile|`, "the frames came"); eq(L.times(KEO).length, 1, "the keogram was asked for once"); eq(L.times(HOURS).length, 3, "the list three times");
  }
  {
    let out = true;
    const { P, L, W } = stage({ down: (w) => out && w === `${MONTAGE} 6` });
    await P.run(3000); eq([W.frame(), W.line()].join("|"), `Not loaded|5/6 h of frames. ${LINE("30 s")}`, "one hour did not come");
    P.ms += 36e5; await P.run(500); eq(W.frame(), "tile", "the hours in hand are shown"); P.ms -= 36e5;
    W.again(); await P.run(100); eq(W.frame(), "…", "asked for by hand: it is loading");
    await P.run(90e3); eq(L.times(`${MONTAGE} 6`).length, 3, "that hour is asked for again"); eq(L.times(MONTAGE).length, 8, "and no other");
    out = false; await P.run(121e3); eq([W.frame(), W.line()].join("|"), "tile|", "until it is in");
  }
  {
    const { P, L, W } = stage({ hours: [...Array(24).keys()], down: (w) => w.startsWith(MONTAGE) });
    await P.run(29e3); eq(L.times(MONTAGE).length, 4, "no frame comes: four are asked for, not the day's 24"); eq(W.line(), `0/24 h of frames. ${LINE("30 s")}`, "and the line says it");
    L.down = (w) => /themis 2024-05-11 (5|6|7|8)$/.test(w); await P.run(10e3);
    eq(W.line(), `20/24 h of frames. ${LINE("30 s")}`, "four broken hours do not hold back the other twenty"); eq(W.q(".kw-fp").querySelector("progress").hidden, true, "no progress is shown while it waits");
    const n = L.asked.length; await P.run(31e3); eq(L.asked.slice(n).map((a) => a.what.split(" ").pop()).sort().join(), "5,6,7,8", "asked again"); eq(W.line(), `20/24 h of frames. ${LINE("1 min")}`, "and after them twice the wait");
  }
  {
    const { P, L, W } = stage({ hours: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], down: (w) => /themis 2024-05-11 (5|6|7)$/.test(w) });
    await P.run(3000); eq(W.line(), `7/10 h of frames. ${LINE("30 s")}`, "the three hours beside the cursor are broken: the other seven come at once");
    eq(L.asked.filter((a) => a.what.startsWith(MONTAGE)).map((a) => a.what.split(" ").pop()).slice(0, 4).join(), "6,5,7,4", "nearest the cursor first");
    const [a, b, c, d] = L.times(MONTAGE); ok(a === b && b === c && d > c, "three at a time");
  }
  {
    const { P, W } = stage({ hours: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], down: (w) => /themis 2024-05-11 (4|5|6|7)$/.test(w) });
    await P.run(3000); eq(W.line(), `0/10 h of frames. ${LINE("30 s")}`, "the four beside it: taken for an outage"); await P.run(30e3); eq(W.line(), `6/10 h of frames. ${LINE("30 s")}`, "30 s on, those not asked for yet go first: the other six come");
  }
  {
    // an answer starts the count of misses over: four broken hours, apart, in a long night
    const { P, W } = stage({ hours: [...Array(24).keys()], down: (w) => /themis 2024-05-11 (3|9|15|21)$/.test(w) });
    await P.run(5000); eq(W.line(), `20/24 h of frames. ${LINE("30 s")}`, "four broken hours apart: the other twenty come at once");
  }
  {
    // the LEO view asked for this hour first and dropped it (the request is shared): asked for again at once
    const P = page(["keogram.js"]), L = layer(P), get = L.api.montage, why = L.api.montageMiss; let first = true; P.ctx.LeoSkyData = L.api;
    L.api.montage = (url, signal) => (first && / 6$/.test(url.replace(/\//g, " ")) ? ((first = false), Promise.resolve(null)) : get(url, signal)); L.api.montageMiss = (url) => why(url) || "cancelled";
    const W = open(P); await P.run(2000); eq([W.frame(), W.line()].join("|"), "tile|", "an hour the LEO view dropped is not a failure");
  }
  {
    const { P, L, W } = stage({ down: (w) => w === `${MONTAGE} 6` && 404 });
    await P.run(3000); eq([W.frame(), W.line()].join("|"), "No summary frame for 06 UT|", "a montage that is not there is an answer");
    await P.run(3600e3, 1000); eq(L.times(`${MONTAGE} 6`).length, 1, "not asked for again");
    L.down = () => false; W.again(); await P.run(1000); eq(W.frame(), "tile", "by hand it is, and it is there now");
  }

  console.log("Ask again: at once, and the count starts over");
  {
    let out = true;
    const { P, L, W } = stage({ down: () => out });
    await P.run(100e3); eq(W.says(), SILENT("2 min"), "two rounds without an answer");
    W.again(".kw-again"); await P.run(100); eq(L.times(LIST).map(Math.round).join(), "0,30,90,100", "asked at once");
    await P.run(400); eq(W.says(), SILENT("30 s"), "the count from the start");
    await P.run(31e3); eq(L.times(LIST).length, 5, "asked again after 30 s"); eq(L.times(LIST).filter((t) => t > 101 && t < 130).length, 0, "and the wait before it is gone");
    out = false; W.again(); await P.run(3000); eq([W.picture(), W.frame()].join("|"), `${KEO}|tile`, "asked by hand once UCalgary is back");
    out = true; W.again(); await P.run(100); eq([W.picture(), W.line()].join("|"), `${KEO}|Asking UCalgary again…`, "asked for again while on show: the keogram stays");
    await P.run(10e3); eq([W.picture(), W.frame(), W.line()].join("|"), `${KEO}|tile|${LINE("30 s")}`, "and stays, with its frames, when no answer comes");
    out = false; const n = L.times(KEO).length; await P.run(31e3); eq([W.picture(), W.line()].join("|"), `${KEO}|`, "until the new one is in"); eq(L.times(KEO).length, n + 1, "asked for once more");
  }

  {
    // the picture asked for again by hand is slow, and a listing goes on failing: its rounds do not ask for the picture too
    const { P, L, W } = stage({ down: (w) => w === `list trexRGB ${D1}` });
    await P.run(3000); L.hold = (w) => w === KEO; const n = L.times(KEO).length; W.again(); await P.run(100e3);
    eq(L.times(KEO).length - n, 1, "on its way: asked for once"); ok(L.times(`list trexRGB ${D1}`).length > 3, "while the listing is asked for again");
    eq([W.picture(), W.line()].join("|"), `${KEO}|Asking UCalgary again…`, "the one on show stays"); L.held[0].end(); await P.run(1000); eq(W.line(), "", "until the new one is in");
  }
  {
    // the dots: what was posted since shows, and in an outage what is known stays
    const P = page(["keogram.js"]), L = layer(P), list = L.api.keogramList; let posted = false, out = false;
    L.api.keogramList = (net, ms) => (out ? Promise.resolve(null) : net === "trexRGB" && !posted ? Promise.resolve({ gill: "x" }) : list(net, ms)); P.ctx.LeoSkyData = L.api;
    const W = open(P), dots = () => W.chip("themis").dot + W.chip("trexRGB").dot;
    await P.run(1000); eq(dots(), "yn", "TREx RGB's keogram is not posted"); posted = true; W.again(); await P.run(1000); eq(dots(), "yy", "asked again by hand: it is there");
    out = true; W.again(); await P.run(1000); eq(dots(), "yy", "asked again in an outage: the dots stay");
  }
  {
    const P = page(["keogram.js"]), L = layer(P, { none: (net, d) => d === D1 }), list = L.api.keogramList; let out = false;
    L.api.keogramList = (net, ms) => (out ? Promise.resolve(null) : list(net, ms)); P.ctx.LeoSkyData = L.api;
    const W = open(P); await P.run(1000); P.ms += DAY; await P.run(1000); out = true; P.ms -= DAY; await P.run(1000);
    ok(/^No THEMIS ASI keogram for ATHA on 2024-05-11 UT/.test(W.says()), `a day known to have none, come back to in an outage: still none (${W.says()})`);
  }

  console.log("a camera whose listing did not come is not one without a keogram");
  {
    let out = true;
    const { P, L, W } = stage({ down: (w) => out && w === `list trexRGB ${D1}` });
    await P.run(3000); eq(W.picture(), KEO, "THEMIS is on show"); eq(W.chip("themis").dot, "y", "with its dot");
    eq(W.chip("trexRGB").dot, "", "TREx has none"); ok(!/No keogram/.test(W.chip("trexRGB").tip) && /UCalgary has not answered for this UT day yet\. The window keeps asking\./.test(W.chip("trexRGB").tip), `its tip says why: ${(W.chip("trexRGB").tip || "").split("\n")[1]}`);
    eq(W.line(), "", "nothing on show is missing");
    const n = L.asked.length; await P.run(28e3); eq(L.asked.slice(n).map((a) => a.what).join(), `list trexRGB ${D1}`, "after 30 s that listing is asked for, alone");
    W.pick("trexRGB"); out = false; await P.run(1000); eq(W.picture(), `keogram trexRGB ${D1}`, "chosen: asked at once"); eq(W.chip("trexRGB").dot, "y", "and its dot is in");
    await P.run(3600e3, 1000); eq(L.times(`list trexRGB ${D1}`).length, 3, "then not asked again");
  }
  {
    // THEMIS has none, TREx RGB has one, and SMILE's listing hangs (the gate gives up after 42 s)
    const { P, L, W } = stage({ none: (net) => net === "themis", hold: (w) => w === `list smile ${D1}` }, ATHA3), dots = () => ["themis", "trexRGB", "smile"].map((n) => W.chip(n).dot || "-").join("");
    await P.run(1000); eq(`${W.picture()}|${dots()}`, `keogram trexRGB ${D1}|ny-`, "a listing that hangs holds back neither the keogram nor the others' dots");
    ok(/keeps asking/.test(W.chip("smile").tip) && !/keeps asking/.test(W.chip("trexRGB").tip + W.chip("themis").tip), "only the camera whose listing is not in says so");
    L.held[0].end(); await P.run(1000); eq(`${W.picture()}|${dots()}`, `keogram trexRGB ${D1}|nyy`, "when it comes, the camera on show stays");
  }
  {
    // the first camera's listing is the slow one: waited for, rather than going to the next camera and back
    const { P, L, W } = stage({ hold: (w) => w === LIST }), on = new Set();
    for (let k = 0; k < 20; k++) { await P.run(100); on.add(W.on()); }
    eq(`${[...on].join()}|${W.says()}|${W.chip("trexRGB").dot}`, "themis|Loading the THEMIS ASI keogram for 2024-05-11 UT… | |y", "THEMIS's listing is on its way: THEMIS stays, and TREx RGB can be chosen");
    L.held[0].end(); for (let k = 0; k < 10; k++) { await P.run(100); on.add(W.on()); }
    eq(`${[...on].join()}|${W.picture()}`, `themis|${KEO}`, "and is shown when it comes");
  }
  {
    // the first camera's listing fails while the last one's hangs: the one between them is shown
    const { P, W } = stage({ down: (w) => w === LIST, hold: (w) => w === `list smile ${D1}` }, ATHA3);
    await P.run(1000); eq(W.picture(), `keogram trexRGB ${D1}`, "a listing that failed is not waited for");
  }
  {
    const OFF = "No THEMIS ASI keogram for ATHA on 2024-05-11 UT | The camera did not run that night (maintenance, a weather shutdown, or the station was down).";
    let out = true;
    const { P, L, W } = stage({ none: (net) => net === "themis", down: (w) => out && /^list (trexRGB|smile)/.test(w) }, ATHA3);
    await P.run(1000); eq(W.says(), `${OFF} Whether TREx RGB or SMILE ASI has one is not known yet. UCalgary did not answer. Asking again in 30 s.`, "THEMIS has none, and the others' listings did not come: it says so, and when it asks again");
    eq(W.q(".kw-again").hidden, false, "with Ask again beside it"); await P.run(29300); eq(W.says(), `${OFF} Whether TREx RGB or SMILE ASI has one is not known yet. Asking UCalgary…`, "asking");
    L.rest = P.t + 90e3; await P.run(500); eq(W.says(), `${OFF} Whether TREx RGB or SMILE ASI has one is not known yet. UCalgary asked for a pause. Asking again in 90 s.`, "a pause");
    out = false; await P.run(91e3); eq(W.picture(), `keogram trexRGB ${D1}`, "TREx RGB has one: shown by itself");
  }
  {
    // the camera chosen by itself is the one with a keogram, after an outage as without one
    let out = true;
    const { P, W } = stage({ down: () => out, none: (net, d) => net === "themis" && d === D1 });
    await P.run(5000); out = false; await P.run(30e3);
    eq(W.picture(), `keogram trexRGB ${D1}`, "THEMIS has none that day: TREx RGB is on show");
    out = true; P.ms += DAY; await P.run(100); out = false; await P.run(40e3); eq(W.picture(), `keogram trexRGB ${D2}`, "and stays chosen on the next day, when THEMIS has one");
  }
  {
    const { P, L, W } = stage({ down: (w) => w === `list smile ${D1}` }, ATHA3);
    await P.run(10e3); W.pick("trexRGB"); await P.run(29e3); eq(L.times("list smile").join(), "0", "SMILE's listing did not come, and another camera is chosen at 10 s");
    await P.run(2e3); eq(L.times("list smile").map(Math.round).join(), "0,40", "it is asked for again 30 s from then"); eq(L.times("keogram").length, 2, "and nothing that is in hand");
  }
  {
    const { P, L, W } = stage({ down: (w) => w === `list trexRGB ${D1}`, hold: (w) => w === KEO });
    await P.run(100e3); eq(L.times(`list trexRGB ${D1}`).length, 3, "one camera's listing is asked for again"); eq(L.times(KEO).length, 1, "while the picture is on its way: that is not asked for twice");
    L.held[0].end(); await P.run(1000); eq(W.picture(), KEO, "and it is shown when it comes");
  }

  console.log("outages, cooldowns, days, cameras, Ask again and late answers in any order: nothing sticks");
  {
    let seed = 11;
    const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, any = (a) => a[Math.floor(R() * a.length)], wrong = new Set();
    const HOW = [() => true, () => false, (w) => /^(list|hours)/.test(w), (w) => /^keogram/.test(w), (w) => /^montage/.test(w), (w) => (/ 5$/.test(w) ? 404 : / 6$/.test(w))], NETS = ["themis", "trexRGB", "smile"];
    for (let run = 0; run < 40; run++) {
      let out = HOW[1], holding = false, bad = false;
      const { P, L, W } = stage({ down: (w) => out(w), hold: () => holding && R() < 0.5, broken: () => bad, none: (net, d) => net === "themis" && d === D2 }, ATHA3);
      const late = () => { while (L.held.length) L.held.splice(Math.floor(R() * L.held.length), 1)[0].end(); };
      const moves = [() => { out = any(HOW); }, () => { L.rest = P.t + 30e3 + 90e3 * R(); }, () => { P.ms = NIGHT + any([-1, 0, 1]) * DAY; },
                     () => W.pick(any(NETS)), () => W.again(), () => { holding = !holding; }, () => { bad = !bad; }, late];
      for (let k = 0; k < 30; k++) {
        any(moves)(); await P.run(100 + 6e4 * R() ** 2, 250);
        const day = new Date(P.ms).toISOString().slice(0, 10), pic = W.picture(), words = `${W.says()} ${W.line()}`;
        if (pic && pic !== `keogram ${W.on()} ${day}`) wrong.add("another day's or camera's picture");
        if (/did not answer|pause/.test(words) && !/Asking again in \d/.test(words)) wrong.add("no answer, and not when it is asked again");
        if (NETS.some((n) => W.chip(n).dot && W.chip(n).dot !== (n === "themis" && day === D2 ? "n" : "y"))) wrong.add("a wrong dot");
      }
      out = HOW[1]; holding = bad = false; L.rest = 0; late();          // UCalgary is back: the longest wait is 5 min
      await P.run(330e3, 500);
      if (/downloaded twice/.test(W.says())) { W.again(".kw-again"); await P.run(5000); }
      if (NETS.some((n) => !W.chip(n).dot)) wrong.add(`a camera is not known (run ${run})`);
      if (!(W.picture() ? W.frame() === "tile" || /^No summary/.test(W.frame()) : /^No /.test(W.says())) || W.line()) wrong.add(`stuck (run ${run}): ${W.says()}|${W.frame()}|${W.line()}`);
      const n = L.asked.length; await P.run(600e3, 2000); if (L.asked.length !== n) wrong.add("asks on with all in hand");
      W.win.close(); if (P.left()) wrong.add("runs on when closed");
    }
    eq([...wrong].join("; "), "", "40 runs of 30 moves");
  }

  console.log("with the page's own data layer (js/leo-sky-data.js): one gate, one request for the chips and the picture");
  {
    // how(what, day): nothing (answered), "drop", { status }, or "none" (a listing without this site)
    const serve = (P, seen, how) => (u, init = {}) => new Promise((res, rej) => {
      const list = /name=(\w+)&start=(\d+)-(\d+)-(\d+)/.exec(u), day = list && list.slice(2).join(""), what = list ? list[1] : u.split("/").pop();
      seen.push({ at: (P.t - T0) / 1000, what, day, cache: init.cache });
      if (init.signal) init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
      const s = how(what, day);
      P.after(150, () => {
        if (s === "drop") return rej(new TypeError("Failed to fetch"));
        if (s && s.status) return res(new Response("", s));
        const at = s === "none" ? "gill" : "atha", d = `https://data.phys.ucalgary.ca/x/${(day || "").replace(/(....)(..)(..)/, "$1/$2/$3")}/${at}_x02/`;
        const files = /KEOGRAM/.test(what) ? [`${day}__${at}_x02_full-keogram.jpg`] : [5, 6, 7].map((h) => `ut0${h}/${day}_0${h}_${at}_x02_full-montage.jpg`);
        res(new Response(list ? JSON.stringify({ urls: files.map((f) => d + f) }) : what, { status: 200 }));
      });
    });
    let T0;
    const real = (how, ms = NIGHT) => { const seen = []; let P; P = page(["now-rules.js", "leo-sky-data.js", "keogram.js"], { fetch: (u, i) => serve(P, seen, how)(u, i) }); T0 = P.t; P.ms = ms; return { P, seen, W: open(P) }; };
    const KEOFILE = "20240511__atha_x02_full-keogram.jpg", THEMIS = "THEMIS_ASI_DAILY_KEOGRAM_JPG";
    {
      let out = true;
      const { P, seen, W } = real(() => out && { status: 503 });
      await P.run(5000, 50); eq(W.says(), SILENT("30 s"), "HTTP 503: no answer");
      eq(seen.filter((x) => x.what === THEMIS).length, 2, "the listing for the chips and the picture is one request, and the gate's second try");
      out = false; await P.run(45e3, 50);
      eq([W.says(), W.picture(), W.frame()].join("|"), `|${KEOFILE}|tile`, "back: loaded by itself");
      const back = seen.filter((x) => x.at > 10); eq(new Set(back.map((x) => x.what)).size, back.length, "each thing asked for once");
      const at = back.length ? back[0].at : NaN; ok(at > 32 && at < 33, `30 s after the gate gave up (${at} s)`);
      ok(seen.every((x, k) => k < 3 || x.at - seen[k - 3].at >= 0.99), "at most three requests a second");
    }
    {
      let first = true;
      const { P, seen, W } = real(() => (first ? ((first = false), { status: 429, headers: { "Retry-After": "90" } }) : null));
      await P.run(80e3, 50); const n = seen.length;
      eq(W.says(), PAUSE("90 s"), "HTTP 429, Retry-After 90: the window says so"); ok(seen.every((x) => x.at < 5), `and nothing was asked since (${n} requests)`);
      await P.run(25e3, 50); eq([W.says(), W.picture(), W.frame()].join("|"), `|${KEOFILE}|tile`, "the cooldown over: loaded by itself");
      const next = seen.slice(n).map((x) => x.at); ok(next[0] >= 90 && next[0] < 91, `asked at ${next[0]} s`);
    }
    { // longer than the ten minutes that were once the most (helios-website issue 36)
      let first = true;
      const { P, seen, W } = real(() => (first ? ((first = false), { status: 429, headers: { "Retry-After": "4500" } }) : null));
      await P.run(4490e3, 1000); eq(`${W.says()}|${seen.filter((x) => x.at > 5).length}`, `${PAUSE("1 h 15 min")}|0`, "HTTP 429, Retry-After 4500: the window says so, and nothing is asked for an hour and a quarter");
      await P.run(30e3, 100); eq([W.says(), W.picture()].join("|"), `|${KEOFILE}`, "then it is loaded by itself");
    }
    {
      let first = true;
      const { P, W } = real((what) => (what === KEOFILE && first ? ((first = false), "drop") : null));
      await P.run(1000, 50); W.again(); await P.run(900, 50); const at = W.picture(); await P.run(6000, 50);
      eq([at, W.picture(), W.says()].join("|"), `${KEOFILE}|${KEOFILE}|`, "the gate's second try of a dropped request ends late: the picture loaded since stays");
    }
    {
      // a running day's keogram: the browser asks whether its copy is the newest, also at ↻ and at the look 5 minutes later; one of 2024 comes as the browser has it
      const keo = (x) => x.filter((y) => /keogram.jpg$/.test(y.what)).map((y) => y.cache || "as kept").join();
      const now = real(() => null, Date.UTC(2026, 11, 21, 6)); await now.P.run(2000, 50); now.W.again(); await now.P.run(2000, 50); await now.P.run(301e3, 1000); const then = real(() => null); await then.P.run(2000, 50); then.W.again(); await then.P.run(2000, 50);
      eq(`${keo(now.seen)}|${keo(then.seen)}`, "no-cache,no-cache,no-cache|as kept,as kept", "how the keogram is asked for");
      ok(/^2026-12-21/.test(new Date(now.P.ms).toISOString()) && now.W.frame() === "tile", "with its frame");
    }
    {
      // 12 h after 2026-12-20 ended, before its keograms are posted: left for the day before, and come back to
      let posted = false, out = false;
      const { P, seen, W } = real((what, day) => (out ? { status: 503 } : /KEOGRAM/.test(what) && day === "20261220" && !posted ? "none" : null), Date.UTC(2026, 11, 20, 6));
      const dots = () => W.chip("themis").dot + W.chip("trexRGB").dot, lists = (day) => seen.filter((x) => /KEOGRAM/.test(x.what) && x.day === day).length;
      await P.run(2000, 50); eq(`${dots()}|${W.picture()}`, "nn|null", "a recent night without keograms yet");
      P.ms -= DAY; await P.run(3000, 50); posted = true; P.ms += DAY; await P.run(3000, 50); eq(`${dots()}|${lists("20261220")}`, "nn|2", "come back to within 21 min: from LeoSkyData's own copy");
      P.ms -= DAY; await P.run(25 * 60e3, 1000); P.ms += DAY; await P.run(3000, 50);
      eq(`${dots()}|${W.picture()}|${W.frame()}`, "yy|20261220__atha_x02_full-keogram.jpg|tile", "come back to after 25 min: what was posted since is on show"); eq(lists("20261220"), 4, "each listing asked for twice in all");
      for (let k = 0; k < 6; k++) { P.ms += k % 2 ? DAY : -DAY; await P.run(1000, 50); }
      eq(`${lists("20261220")}|${lists("20261219")}|${seen.filter((x) => /keogram.jpg/.test(x.what)).length}`, "4|2|2", "back and forth from there: nothing is asked for twice");
      P.ms -= DAY; await P.run(25 * 60e3, 1000); out = true; P.ms += DAY; await P.run(5000, 50); eq(`${dots()}|${W.picture()}|${W.win._state.again}`, "yy|20261220__atha_x02_full-keogram.jpg|null", "in an outage what is known of the day stays, and nothing is missing");
    }
  }

  console.log("The window by keyboard");
  {
    const { P } = stage({}, ATHA), D = P.ctx.document, button = D.createElement(), other = D.createElement();
    button.focus(); let W = open(P); ok(P.focused === W.win.el, "it takes the focus as it opens");
    W.win.el.fire("keydown", { key: "a" }); ok(W.win.el.isConnected, "other keys leave it open");
    W.win.el.fire("keydown", { key: "Escape" }); ok(!W.win.el.isConnected && P.ctx.Keogram.current === null, "Escape closes it"); ok(P.focused === button, "and the focus is back at what opened it");
    W = open(P); W.q(".kw-x").focus(); W.q(".kw-x").fire("click"); ok(P.focused === button, "after its close button too");
    W = open(P); other.focus(); W.win.close(); ok(P.focused === other, "a focus that has moved on stays where it is");
  }

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL the checks threw:", e); process.exit(1); });

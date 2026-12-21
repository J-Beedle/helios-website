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
 *     holds is used without asking again.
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
    eq(T.brightnessNote(1, false, true, 0.533), "As published: 53 % of the file is at full white. The aurora was brighter than the summary file's scale.", "footer for a saturated file (LUCK REGO, 2024-05-11)");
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
    eq(fresh, "UCalgary posts each night's summary after local dawn — this one may not be processed yet.", "within 2 days");
    const at = Date.UTC(2024, 4, 11, 12, 34);
    eq(T.notImagingText("ATHA", 5.2, at), "Not imaging at 12:34 UT — daylight at ATHA (Sun +5°)", "daylight");
    eq(T.notImagingText("ATHA", -8, at), "Not imaging at 12:34 UT — twilight at ATHA (Sun -8°)", "twilight");
    eq(T.notImagingText("ATHA", -20, at), "Not imaging at 12:34 UT — dark enough (Sun -20°) but the camera was off", "dark, off");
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

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL the checks threw:", e); process.exit(1); });

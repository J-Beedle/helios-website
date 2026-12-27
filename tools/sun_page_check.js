/* The pictures of the Sun in Helios Live, as a reader sees them: the page itself in headless Chrome (tools/page.js), with a Helioviewer made up here. It
 * answers as the real one does: a time with its nearest exposure, however far away that is. No request leaves this computer.
 *   - Every picture is its own exposure: on screen, in the words under it and in the file saved (js/hso.js SunWindow, sunDisc; js/hsoview.js sunGlobe).
 *   - 31 cases of the SDO window and the globe, by number (CASES below), and others: a scrub during a lookup, playing across the
 *     strip, a lookup that is never answered, two windows, phones, a pinned window, a track that ends in the future, HMI hours behind, Reload.
 *   (While a link waits for its file, Chrome answers no question about the page: P.js waits with it.)
 *   - Files that begin late and errors in their place, answers that cannot be, and the window's own limits: three requests at a time, what is kept, when
 *     it stops asking. Each of these rules has a check that fails without it.
 * Nothing here waits a fixed time for something to happen: P.rest, P.asks and P.save wait for it. A fixed wait stands only where nothing may happen.
 *
 *   node tools/sun_page_check.js [--each]    (without Chrome it says so and passes; $CHROME names another one; --each lists the 31 cases one by one)
 */
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), { run, wait, TOP } = require("./page.js");
let passes = 0, fails = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } return !!cond; }
const eq = (v, ref, what) => ok(JSON.stringify(v) === JSON.stringify(ref), `${what}: ${JSON.stringify(v)} for ${JSON.stringify(ref)}`);

// ───────────────────────── the cases, by number ─────────────────────────
const CASES = ["pre-AIA display guarded", "pre-AIA export blocked", "pre-AIA attachment replays actual bytes", "globe historical EIT and July switch", "AIA configured display boundary, before", "AIA configured display boundary, from",
  "HMI configured display boundary, before", "HMI configured display boundary, from", "partial Quad display", "partial Quad exports only eligible AIA", "HMI attachment replays actual bytes", "first indexed AIA 193 is eligible", "early indexed HMI is eligible",
  "ordinary display and export query agree", "Quad lists individual observation times", "invalid helper ID rejected", "no export while image pending", "failed pinned load cannot export", "exhausted strip terminates without download",
  "refinement respects start", "day-old gap suppresses normal display and export", "gap attachment replays actual bytes", "pinned same second", "four-hour strip same second", "changed-record attachment replays actual bytes",
  "latest JPEG is not silently substituted", "live archive substitution replays actual bytes", "failed HMI does not silently skew Quad", "busy guard rejects duplicate click", "Quad snapshot survives mode change or cancels", "no runtime errors"];
const seen = new Map();
/** One of them (1 to 31), in as many parts as it takes. "Replays actual bytes": the wrong file that was saved before December 2026 is not made. */
const nth = (n, v, ref, what) => { const good = JSON.stringify(v) === JSON.stringify(ref); seen.set(n, (seen.get(n) ?? true) && good); return eq(v, ref, `case ${n}, ${CASES[n - 1]}: ${what}`); };

// ───────────────────────── a Helioviewer ─────────────────────────
const H = 3600e3, NOW = Math.floor(Date.now() / 1000) * 1000, iso = (ms) => new Date(ms).toISOString().slice(0, 19), z = (ms) => iso(ms) + "Z", say = (ms) => iso(ms).replace("T", " "), P0 = Date.parse;
const FIRST = { 11: "2010-06-02T00:05:32Z", 13: "2010-06-02T00:05:39Z", 10: "2010-06-02T00:05:36Z", 12: "2010-06-02T00:05:38Z", 9: "2010-06-02T00:05:35Z", 8: "2010-06-02T00:05:33Z", 19: "2010-12-06T06:53:41Z", 18: "2010-12-06T06:53:41Z", 1: "1996-01-15T21:39:21Z" };
/** An exposure of each on the days looked at, as Helioviewer gave them on 2026-12-24, and their spacing in s there. */
const ON = { "2024-05-11": { 11: ["06:00:06", 35], 13: ["06:00:17", 36], 10: ["05:59:57", 36], 19: ["06:00:36", 90], 12: ["05:59:58", 36] }, "2010-08-01": { 11: ["11:59:56", 36], 13: ["11:59:50", 36], 10: ["11:59:48", 36] } };
const GAP = { 11: ["2016-08-02T11:30:42Z", "2016-08-10T16:00:06Z"], 13: ["2016-08-02T11:30:42Z", "2016-08-10T16:00:05Z"], 10: ["2016-08-02T11:30:46Z", "2016-08-10T16:00:09Z"], 19: ["2016-08-02T11:20:54Z", "2016-08-10T16:00:24Z"] };
const HMI = (src) => src === 18 || src === 19;
/** The exposure nearest t (the end of the archive: 38 minutes ago, HMI's `behind` hours). */
function nearest(src, t, behind = 3, later = 0) {
  const last = NOW + later - (HMI(src) ? behind * H : 38 * 60e3), g = GAP[src] && GAP[src].map(P0), day = iso(t).slice(0, 10), [clock, step] = (ON[day] && ON[day][src]) || ["00:00:0" + src % 10, HMI(src) ? 45 : src === 1 ? 720 : 36], s = step * 1000, a = P0(`${day}T${clock}Z`);
  let best = null;
  for (const [from, to] of g ? [[P0(FIRST[src]), g[0]], [g[1], last]] : [[P0(FIRST[src]), last]]) for (const c of [from, to, a + Math.floor((t - a) / s) * s, a + Math.ceil((t - a) / s) * s]) if (c >= from && c <= to && (best == null || Math.abs(c - t) < Math.abs(best - t))) best = c;
  return best;
}
const svg = (text) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512"/><circle cx="256" cy="256" r="200" fill="#a83"/><text x="256" y="262" fill="#fff" font-size="28" text-anchor="middle">${text}</text></svg>`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** job: { asked: [{ k: look, picture, shot, peek (the helper looks whether the file is a picture), file or nasa; src, ms, px; no: refused }], now and peak: in flight, and the most of them at once (files apart: their end
 *  is not seen by the page), fail(q) → refused, hold(q) → a promise it waits for, odd(q) → another answer, date(q) → another date in a lookup's answer, bad: no
 *  usable id, behind: HMI's hours, later: ms the archive has grown by }. */
async function answer(job, address, type) {
  const u = new URL(address), q = u.searchParams, what = u.pathname.split("/")[2], date = q.get("date");
  if (u.hostname === "sdo.gsfc.nasa.gov") { const ch = /latest_1024_(\w+)\.jpg/.exec(u.pathname)[1]; job.asked.push({ k: "nasa", ch }); return job.fail && job.fail({ k: "nasa", ch }) ? null : { type: "image/svg+xml", body: svg(`latest ${ch}`), after: 40 }; }
  if (u.hostname !== "api.helioviewer.org") return { status: 404, type: "text/plain", body: "" };   // (NASA's archives have nothing: the view opens without them)
  const src = +(q.get("sourceId") || (/^\[(\d+),1,100\]$/.exec(q.get("layers") || "") || [])[1]), a = { k: { getClosestImage: "look", takeScreenshot: q.get("display") === "true" ? "picture" : "shot", downloadScreenshot: type === "Image" ? "peek" : "file" }[what], src, ms: P0(date), px: +q.get("width") };
  if (!a.k) return { status: 404, type: "text/plain", body: "" };   // (an error that has taken the page's place asks for its icon)
  if (a.k === "file" || a.k === "peek") { const id = +q.get("id"); Object.assign(a, { src: Math.floor(id / 1e10), ms: id % 1e10 * 1000 }); }
  const one = a.k === "file" ? 0 : 1; a.no = !!(job.fail && job.fail(a)); job.asked.push(a); job.now += one; job.peak = Math.max(job.peak, job.now);
  const odd = job.odd && job.odd(a), h = job.hold && job.hold(a); await (h || wait(a.k === "look" ? 15 : 25)); job.now -= one;
  if (a.no) return null;
  if (odd) return odd;
  const e = nearest(src, a.ms, job.behind, job.later), id = src * 1e10 + e / 1000;
  if (a.k === "look") return { type: "application/json", body: `${q.get("callback")}(${JSON.stringify({ id: String(id), date: job.date ? job.date(a) : say(e), dsun: 1.5e11 })})` };
  if (a.k === "picture") return { type: "image/svg+xml", body: svg(say(e)) };
  if (a.k === "shot") return { type: "application/json", body: `${q.get("callback")}({"id":${job.bad ? '"none"' : id}})` };
  return { type: "image/png", body: PNG, headers: { "x-frame-options": "sameorigin", "content-disposition": `attachment; filename="${a.src}_${iso(a.ms).replace(/\D/g, "_")}.png"` } };
}
/** A time when this is let go. */
function gate() { let open; const p = new Promise(r => { open = r; }); return { p, open }; }

// ───────────────────────── the page ─────────────────────────
// in the page, before its scripts: the 3-D view and what it was given; what a window shows (w: the first one; "pin": the pinned one)
// __ahead: ms its clocks are put forward; __settle: ms after which a scrub has settled, in place of the page's 700; __fired: how many did;
// __links: files the page has asked for; __shut: once one is asked for, the page's own small file does not load, as in Safari until the file begins
const HOOK = `(() => { const set = window.setTimeout, clear = window.clearTimeout, due = new Set(), date = Date.now, perf = performance.now.bind(performance); window.__ahead = window.__fired = 0; window.__settle = 700;
  window.setTimeout = (f, ms, ...a) => { const rest = ms === 700, id = set((...b) => { if (due.delete(id)) window.__fired++; f(...b); }, rest ? window.__settle : ms, ...a); if (rest) due.add(id); return id; }; window.clearTimeout = (id) => { due.delete(id); clear(id); };
  const click = HTMLAnchorElement.prototype.click; window.__links = 0; HTMLAnchorElement.prototype.click = function () { if (/downloadScreenshot/.test(this.href)) window.__links++; return click.call(this); };
  const load = window.fetch; window.fetch = (...a) => (window.__shut && window.__links && /hv-frame/.test(a[0]) ? Promise.reject(new TypeError("Load failed")) : load(...a));
  Date.now = () => date() + window.__ahead; performance.now = () => perf() + window.__ahead;
  let V; Object.defineProperty(window, "HSOView", { configurable: true, get: () => V, set(f) { V = function (o) { window.__o = o; return (window.__view = f.call(this, o)); }; } });
  const W = window.__win = (w) => { const all = [...document.querySelectorAll(".sunw")]; return w === "pin" ? all.find(e => e.querySelector(".fw-pin")) : all.find(e => !e.querySelector(".fw-pin")) || all[0]; }, T = (e, s) => (e.querySelector(s) || { textContent: "" }).textContent.trim();
  window.__sun = (w) => { const e = W(w); if (!e) return null; const d = e.querySelector(".sun-dl");
    return { foot: T(e, ".sun-src"), tip: e.querySelector(".sun-src").title, blurb: T(e, ".sun-blurb"), strip: !e.querySelector(".sun-bar").hidden, spin: !!e.querySelector(".sun-spin"), off: d.disabled || d.getAttribute("aria-disabled") === "true", save: d.title, busy: d.classList.contains("busy"), due: due.size > 0,
      cells: [...e.querySelectorAll(".sun-cell")].map(c => { const i = c.querySelector(".sun-img img"); return { ch: c.querySelector(".sun-img").dataset.ch, label: T(c, "b"), says: T(c, ".sun-note"), at: i ? new URL(i.src).searchParams.get("date") || "nasa" : "", px: i ? +new URL(i.src).searchParams.get("width") : 0, alt: i ? i.alt : "" }; }) }; };
  window.__do = (what, x, w) => { const e = W(w); if (what === "scrub") { const s = document.querySelector(".ht-slider"); s.value = x; s.dispatchEvent(new Event("input", { bubbles: true })); } else if (what === "pin") window.__o.onOther("SDO", x);
    else if (what === "quad") { const q = e.querySelector(".sun-quad input"); if (q.checked !== x) q.click(); } else if (what === "ch") e.querySelector('.sun-chips [data-ch="' + x + '"]').click(); else e.querySelector({ save: ".sun-dl", reload: ".sun-re", close: ".tl-c", fill: ".tl-z" }[what]).click(); };
})();`;
const FOLDER = fs.mkdtempSync(path.join(os.tmpdir(), "helios-sun-check-")), errors = [];
let folders = 0;
/** A tab at `t`. o: { w, h, view, mode: "strip" (the window follows the time bar), "pin" (`at`: s from the track's start) or "none", quad, and the job's fields }. */
async function page(open, t, o = {}) {
  const { mode = "strip", at = 7200, quad } = o, job = { asked: [], now: 0, peak: 0, behind: 3, ...o }, saves = path.join(FOLDER, String(++folders)); fs.mkdirSync(saves);
  const P = await open(`app.html?t=${t}${mode === "strip" ? "&open=sdo" : ""}${o.more || ""}${o.view ? `#rung=${o.view}` : ""}`, { w: o.w, h: o.h, hook: HOOK, frames: true, saves, answer: (url, type) => answer(job, url, type) }), close = P.close;
  P.job = job; P.t0 = t === "now" ? NOW - 2 * H : P0(t) - 2 * H;
  P.sun = (w) => P.js(`return __sun(${JSON.stringify(w)})`); P.do = (what, x, w) => P.js(`__do(${JSON.stringify(what)}, ${JSON.stringify(x)}, ${JSON.stringify(w)})`);
  P.saves = saves; P.of = (k) => job.asked.filter(a => a.k === k); P.files = () => fs.readdirSync(saves).filter(f => f.endsWith(".png")).sort();
  /** The window at rest: nothing loading, no scrub still to settle, and the same twice in a row. */
  P.rest = async (w, ms = 45e3) => { let last = ""; for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const S = await P.sun(w), is = S && !S.strip && !S.spin && !S.busy && !S.due && !/sharpening/.test(S.foot) ? JSON.stringify([S, job.asked.length]) : ""; if (is && is === last) return S; last = is; } return null; };
  /** Until n requests of a kind (those with `of`) were made. */
  P.asks = async (k, n, of = () => true) => { for (const end = Date.now() + 30e3; Date.now() < end; await wait(25)) if (P.of(k).filter(of).length >= n) return true; return false; };
  /** The window when its download has ended; that the page is lost, when something has taken its place. */
  P.ended = (w) => P.until(`const s = __sun(${JSON.stringify(w)}); return !s ? { blurb: "the page is lost: " + location.href, cells: [] } : s.busy ? null : s`, 60e3);
  /** A click on the download button: the window when that has ended; every file that was asked for is written by then. */
  P.save = async (w) => { await P.do("save", null, w); const S = await P.ended(w); await P.written(); return S; };
  P.written = async () => { for (const end = Date.now() + 15e3; Date.now() < end; await wait(50)) if (P.files().length >= await P.js("return window.__links")) return; };
  P.close = () => { errors.push(...P.errors); return close(); };
  await P.until("return !!window.__view", 90e3); if (mode === "pin") { await P.do("scrub", Math.round(at)); await P.do("pin", at); }
  if (mode !== "none") { await P.until("return !!__sun()"); if (quad) await P.do("quad", true); }
  return P;
}
const times = (list) => list.map(a => [a.src, z(a.ms)]), ID = { "0193": 11, "0304": 13, "0171": 10, "0211": 12, "0131": 9, "0094": 8, HMIB: 19, HMIIC: 18 };
/** What must always be so: a picture's time is that of an exposure, the one written with it, and within 6 hours of the moment.
 *  `lag`: ms of the moment by which the window may be behind the time bar (while it plays, the bar can be a frame or two ahead of the text). */
function honest(S, t, what, behind, lag = 0) {
  const quad = S.cells.length > 1; let good = true;
  for (const c of S.cells) if (c.at && c.at !== "nasa") {
    const ms = P0(c.at), off = Math.abs(ms - t), written = quad ? c.label : S.foot;
    good = good && nearest(ID[c.ch], ms, behind) === ms && off <= 6 * H && written.includes(iso(ms).slice(11)) && (off <= 90e3 + lag || /[+−][\d.]+ (min|h|s)/.test(written)) && c.alt.includes(say(ms));
  }
  return ok(good, `${what}: every picture is its own exposure and says so: ${JSON.stringify(S)}`);
}
const NONE_AIA = "SDO's AIA images begin on 2 June 2010. Before SDO, the Sun view's globe is built from SOHO EIT.", NONE_HMI = "SDO's HMI images begin on 6 December 2010. Before SDO, the Sun view's globe is built from SOHO EIT.", STORM = "2024-05-11T06:00:00Z";
const EXP = { 11: "2024-05-11T06:00:06Z", 13: "2024-05-11T06:00:17Z", 10: "2024-05-11T05:59:57Z", 19: "2024-05-11T06:00:36Z" }, only = (P, k) => times(P.of(k));

const FOUR = ["10_2024_05_11_05_59_57", "11_2024_05_11_06_00_06", "13_2024_05_11_06_00_17", "19_2024_05_11_06_00_36"];
const CHECKS = {
  async "before SDO, and its first exposures"(open) {
    let P = await page(open, "2001-01-01T00:00:00Z"), S = await P.rest();
    nth(1, [S.cells[0].says, S.foot, P.job.asked.length, S.off, S.save], [NONE_AIA, "", 0, true, "Nothing to save. AIA 193 Å has no image before 2 June 2010."], "said, nothing asked, and the button is off with the reason");
    S = await P.save(); nth(2, [P.job.asked.length, P.files()], [0, []], "a click asks for nothing and saves nothing"); nth(3, [P.files().length, S.blurb], [0, "Nothing to save. AIA 193 Å has no image before 2 June 2010."], "no file is made of the first exposure of June 2010, and that is said");
    await P.close();
    // each channel from the second of its first exposure on
    for (const [n, ids] of [[5, ["0193", "0304", "0171", "0211", "0131", "0094"]], [7, ["HMIB", "HMIIC"]]]) for (const id of ids) {
      const first = P0(FIRST[ID[id]]);
      P = await page(open, z(first), { mode: "pin", at: 7199 }); await P.do("ch", id, "pin"); await P.rest(); S = await P.sun("pin"); const asked = P.job.asked.filter(a => a.src === ID[id]).length;
      nth(n, [S.cells[0].says, asked, S.off], [n === 5 ? NONE_AIA : NONE_HMI, 0, true], `${id} a second before its first exposure`);
      await P.do("close", null, "pin"); await P.do("pin", 7200); await P.do("ch", id, "pin"); S = await P.rest("pin") || await P.sun("pin");
      nth(n + 1, [S.cells[0].at, S.foot], [z(first), `${say(first)} UTC · Helioviewer`], `${id} at its first exposure`);
      if (id === "0193") nth(12, [S.cells[0].at, S.off], [z(first), false], "shown and saved"); await P.close();
    }
    P = await page(open, "2010-12-06T06:55:11Z", { mode: "pin" }); await P.do("ch", "HMIB", "pin"); S = await P.rest("pin") || await P.sun("pin"); nth(13, [S.cells[0].at !== "", nearest(19, P0("2010-12-06T06:55:11Z")) === P0(S.cells[0].at || 0)], [true, true], "HMI B 90 s after its first"); await P.close();
    // a strip that reaches back before the first exposure
    P = await page(open, "2010-06-02T00:00:00Z"); await P.rest(); S = await P.sun(); nth(20, [P.job.asked.length > 0, P.job.asked.filter(a => a.ms < P0(FIRST[11])).map(a => z(a.ms)), S.cells[0].says], [true, [], NONE_AIA], "nothing is asked for before the first exposure");
    await P.do("scrub", 7200 + 340); S = await P.rest(); honest(S, P0("2010-06-02T00:05:40Z"), "eight seconds after it"); nth(20, [S.cells[0].at !== "", S.off], [true, false], "eight seconds after it there is a picture"); await P.close();
  },
  async "1 August 2010 in Quad"(open) {
    const P = await page(open, "2010-08-01T12:00:00Z", { quad: true }); let S = await P.rest();
    nth(9, S.cells.map(c => c.says || c.label), ["193 · 11:59:56", "304 · 11:59:50", "171 · 11:59:48", NONE_HMI], "three pictures with their times, and why there is no fourth");
    eq(S.foot, "2010-08-01 UTC · pictures 8 s apart · Helioviewer", "the foot says how far apart they are"); ok(S.save.endsWith("One file per channel. HMI B has none before 6 December 2010."), `the button says what it leaves out: ${S.save}`);
    S = await P.save(); nth(10, only(P, "shot"), [[11, "2010-08-01T11:59:56Z"], [13, "2010-08-01T11:59:50Z"], [10, "2010-08-01T11:59:48Z"]], "each at its own exposure");
    nth(11, [P.files(), S.blurb], [["10_2010_08_01_11_59_48.png", "11_2010_08_01_11_59_56.png", "13_2010_08_01_11_59_50.png"], "Helioviewer sent 3 of 4 pictures. HMI B has none before 6 December 2010."], "no file of HMI's December, and that is said");
    ok(!P.job.asked.some(a => HMI(a.src)), "nothing was asked of HMI"); await P.close();
  },
  async "11 May 2024: on screen, in the words, in the file"(open) {
    let P = await page(open, STORM), S = await P.rest(), k = P.of("shot").length;
    honest(S, P0(STORM), "the strip at rest"); eq(P.job.asked.slice(0, 1).map(a => [a.k, a.src, z(a.ms)]), [["look", 11, STORM]], "the moment on screen is asked for first"); ok(only(P, "picture").slice(0, 3).some(p => p[1] === EXP[11]), "and its picture is among the first three, whichever lookup is answered first");
    ok(S.tip.startsWith("The time is the start of the exposure"), `what the time is, in a tooltip: ${S.tip}`); ok(P.job.peak <= 3, `three requests at a time (${P.job.peak})`);
    const temp = new Set(), eye = fs.watch(path.join(P.home, "Downloads"), (_, f) => temp.add(f)), looks = P.of("look").length, pics = P.of("picture").length; ok(looks <= 21 && pics <= 21, `a window's requests: ${looks} lookups, ${pics} pictures`); eq(new Set(only(P, "picture").map(String)).size, pics, "no exposure twice");
    S = await P.save(); nth(14, [S.cells[0].at, only(P, "shot").slice(k), P.files(), S.blurb], [EXP[11], [[11, EXP[11]]], ["11_2024_05_11_06_00_06.png"], "Helioviewer sent AIA 193 Å from 2024-05-11 06:00:06 UTC."], "one exposure in all of them");
    for (let i = 0; i < 50 && !temp.size; i++) await wait(100); eye.close(); ok(temp.size, "the browser's temporary file was in the Downloads folder of its own home, not in that of whoever runs this");
    await P.do("quad", true); S = await P.rest(); nth(15, [S.cells.map(c => c.label), S.cells.map(c => c.at), S.foot], [["193 · 06:00:06", "304 · 06:00:17", "171 · 05:59:57", "HMI B · 06:00:36"], [EXP[11], EXP[13], EXP[10], EXP[19]], "2024-05-11 UTC · pictures 39 s apart · Helioviewer"], "each picture's own time"); ok(P.job.peak <= 3, `three at a time in Quad too (${P.job.peak})`);
    ok(await P.js(`return [...document.querySelectorAll(".sun-cell b")].every(b => b.scrollWidth <= b.clientWidth + 1)`), "the times fit in their cells"); await P.close();
    P = await page(open, STORM, { mode: "pin", bad: true }); await P.rest("pin"); S = await P.save("pin"); nth(16, [P.files(), P.of("file").length, S.blurb], [[], 0, "Helioviewer did not answer. Try again in a moment."], "nothing saved, and that is said"); await P.close();
    // the moment in a fraction of a second, pinned and in the strip
    P = await page(open, "2024-05-11T06:00:00Z", { mode: "pin", at: 7223.75 }); S = await P.rest("pin"); await P.save("pin"); nth(23, [S.cells[0].at, only(P, "shot"), P.files()], ["2024-05-11T06:00:41Z", [[11, "2024-05-11T06:00:41Z"]], ["11_2024_05_11_06_00_41.png"]], "06:00:23.75: one exposure on screen and in the file"); eq(S.cells[0].px, 1024, "a pinned window's picture is 1024 px"); await P.close();
    P = await page(open, "2024-05-11T07:47:46Z"); await P.do("scrub", 758); S = await P.rest(); await P.save(); const e = S.cells[0].at; honest(S, P0("2024-05-11T06:00:24Z"), "06:00:24, where the strip has a picture for 06:00:23.895"); nth(24, [only(P, "shot")], [[[11, e]]], "the file is of the exposure on screen"); nth(25, P.files(), [`11_${e.slice(0, 19).replace(/\D/g, "_")}.png`], "and holds it"); await P.close();
  },
  async "nothing on screen, nothing to save"(open) {
    const g = gate(); let P = await page(open, STORM, { mode: "pin", hold: (a) => a.k === "picture" && g.p }), S; await P.asks("picture", 1); S = await P.save("pin");
    nth(17, [S.spin, P.of("shot").length, P.files(), S.off, S.blurb], [true, 0, [], true, "Nothing to save. AIA 193 Å is still loading."], "while the picture is on its way"); g.open(); S = await P.rest("pin"); eq([S.off, S.blurb.startsWith("AIA 193 Å — Fe XII")], [false, true], "once it is here it can be saved, and the note goes"); await P.close();
    P = await page(open, STORM, { mode: "pin", fail: () => true }); S = await P.rest("pin"); S = await P.save("pin"); nth(18, [S.cells[0].says, P.of("shot").length, S.off, S.blurb], ["Helioviewer did not answer.", 0, true, "Nothing to save. AIA 193 Å did not come."], "a refused picture"); ok(P.job.asked.length <= 3, `it is not asked over and over (${P.job.asked.length})`); await P.close();
    P = await page(open, STORM, { fail: (a) => a.k === "picture" }); S = await P.rest() || await P.sun(); await P.save(); nth(19, [S.cells[0].says, S.spin, S.strip, P.of("shot").length, P.files().length], ["Helioviewer did not answer.", false, false, 0, 0], "every picture of the strip refused"); ok(P.of("picture").length <= 8, `the strip is given up after six, and the two on their way with them (${P.of("picture").length})`);
    P.job.fail = null; await P.do("reload"); S = await P.rest(); eq(S.cells[0].at, EXP[11], "Reload asks again"); await P.close();
    // lookups that are never answered: 15 s, then it is said
    P = await page(open, STORM, { hold: (a) => a.k === "look" && gate().p }); await P.asks("look", 1); const t0 = Date.now(); S = await P.rest() || await P.sun(); const s = (Date.now() - t0) / 1000; eq([S.cells[0].says, S.spin, S.strip, S.off], ["Helioviewer did not answer.", false, false, true], "a lookup never answered ends"); ok(s > 12 && s < 25, `after 15 s (${s.toFixed(1)})`); ok(P.of("look").length <= 3, `and few are begun (${P.of("look").length})`); await P.close();
    // lookups that are refused after a while, although the pictures still come
    let n = 0; P = await page(open, STORM, { fail: (a) => a.k === "look" && ++n > 3 }); await P.rest(); ok(P.of("look").length <= 3 + 8, `lookups are given up after six too (${P.of("look").length - 3})`); await P.close();
  },
  async "the gap of August 2016"(open) {
    let P = await page(open, "2016-08-03T12:00:00Z"), S = await P.rest(); const says = "No AIA 193 Å image within 6 hours of this time. The nearest is from 2016-08-02 11:30 UTC.";
    await P.save(); nth(21, [S.cells[0].at, S.cells[0].says, S.off, P.of("picture").length, P.of("shot").length], ["", says, true, 0, 0], "the picture of the day before is neither shown nor saved"); S = await P.sun(); nth(22, [P.files(), S.blurb], [[], "Nothing to save. AIA 193 Å has no image within 6 hours."], "no file of it"); ok(P.of("look").length <= 4, `a gap takes few lookups (${P.of("look").length})`);
    await P.do("quad", true); S = await P.rest(); ok(S.cells.every(c => /within 6 hours of this time\. The nearest is from 2016-08-02 11:[23]\d UTC\./.test(c.says)), `in Quad each says it: ${JSON.stringify(S.cells.map(c => c.says))}`); await P.close();
    // an hour and a half into it: the strip's two ends are asked for first, and answer for most of it (7 and 14 lookups; from the middle on it takes 15 and 26)
    for (const [quad, most] of [[false, 9], [true, 18]]) { P = await page(open, "2016-08-02T13:00:42Z", { quad }); await P.rest(); const n = P.of("look").length; ok(n <= most, `${quad ? "Quad" : "one channel"} an hour and a half into the gap: ${n} lookups`); await P.close(); }
    // four hours after the last exposure: still shown, with its distance; seven after: not
    P = await page(open, "2016-08-02T15:30:42Z", { mode: "pin" }); S = await P.rest("pin"); eq([S.cells[0].at, S.foot], ["2016-08-02T11:30:42Z", "2016-08-02 11:30:42 UTC · −4.0 h · Helioviewer"], "four hours into the gap"); await P.close();
    P = await page(open, "2016-08-02T17:30:42Z", { mode: "pin" }); S = await P.rest("pin"); eq(S.cells[0].at, "2016-08-02T11:30:42Z", "six hours into it, to the second"); await P.do("close", null, "pin"); await P.do("pin", 7201); S = await P.rest("pin"); eq([S.cells[0].at, S.cells[0].says], ["", says], "a second later"); await P.close();
  },
  async "the present"(open) {
    let P = await page(open, "now", { quad: true }); await P.until(`const s = __sun(); return s.cells.every(c => c.at === "nasa")`); let S = await P.sun(); const AIA = NOW - 38 * 60e3, new_ = [11, 13, 10, 19].map(src => nearest(src, NOW));
    eq([S.foot, P.of("look").length, S.tip], ["latest frame · NASA/SDO", 0, ""], "NASA's latest frames; Helioviewer is not asked");
    nth(26, [S.off, S.save], [false, "Download the newest picture in Helioviewer's archive as a 2048-px PNG. It can be older than the one on screen. One file per channel."], "the button says so beforehand");
    S = await P.save(); nth(27, [only(P, "shot"), P.files().length, S.blurb], [[11, 13, 10, 19].map((src, i) => [src, z(new_[i])]), 4, `Helioviewer sent its newest: ${["193", "304", "171", "HMI B"].map((l, i) => `${l} from ${iso(new_[i]).slice(0, 10) === iso(NOW).slice(0, 10) ? iso(new_[i]).slice(11) : say(new_[i])}`).join(", ")} UTC.`], "and which it was afterwards");
    ok(new_[0] <= AIA && NOW - new_[3] >= 3 * H, "HMI is three hours behind here"); await P.do("quad", false); await P.until(`return __sun().cells[0].at === "nasa"`); S = await P.save(); ok(new RegExp(`^Helioviewer sent its newest AIA 193 Å picture, from ${say(new_[0])} UTC\\.$`).test(S.blurb), `one channel: ${S.blurb}`);
    // back in time and to the present again
    await P.do("scrub", 7200 - 5400); await P.do("quad", true); S = await P.rest(); honest(S, NOW - 1.5 * H, "an hour and a half ago", 3); eq(S.cells[3].at, z(new_[3]), "HMI's newest stands in, with its distance"); ok(/ · −1\.[45] h$|−\d+ min$/.test(S.cells[3].label), S.cells[3].label); eq(P.job.asked.filter(a => a.ms > Date.now()).length, 0, "nothing is asked of the future"); await P.close();
    P = await page(open, "now", { quad: true, behind: 7 }); await P.until(`const s = __sun(); return s.cells.every(c => c.at === "nasa")`); S = await P.save(); ok(/ UTC\. HMI B has none within 6 hours\.$/.test(S.blurb) && P.files().length === 3, `HMI seven hours behind: ${S.blurb}`); await P.close();
    P = await page(open, "now", { fail: (a) => a.k === "nasa" }); S = await P.rest(); eq([S.cells[0].says, S.off, S.save], ["No frame from sdo.gsfc.nasa.gov", true, "Nothing to save. AIA 193 Å did not come."], "NASA's frame refused"); await P.close();
    // a track that ends in the future: an hour ago, two hours either side; and eleven minutes later, when the archive has grown
    P = await page(open, z(NOW - H)); S = await P.rest(); honest(S, NOW - H, "an hour ago"); eq(P.job.asked.filter(a => a.ms > Date.now()).length, 0, "nothing is asked of the future"); await P.do("scrub", 7200 + 6600); S = await P.rest(); honest(S, NOW + 50 * 60e3, "fifty minutes from now"); eq(P.job.asked.filter(a => a.ms > Date.now()).map(a => z(a.ms)), [], "nothing is asked of the future there either"); eq(S.cells[0].at, z(nearest(11, NOW)), "the newest there is, with its distance");
    P.job.later = 11 * 60e3; await P.js("window.__ahead = 11 * 60e3"); await P.do("scrub", 7200 + 1980); S = await P.rest(); eq(S.cells[0].at, z(nearest(11, NOW - 27 * 60e3, 3, P.job.later)), "eleven minutes on, what is new in the archive is asked for"); await P.close();
  },
  async "HMI fails at the moment; clicks during a save"(open) {
    const miss = (a) => HMI(a.src) && a.k === "picture" && Math.abs(a.ms - P0(STORM)) < 60e3; let P = await page(open, STORM, { quad: true, fail: miss }), S = await P.rest(); honest(S, P0(STORM), "HMI's picture of the moment refused");
    const h = S.cells[3]; ok(h.at && h.at !== EXP[19], `its neighbor stands in: ${h.label}`); await P.save(); nth(28, [only(P, "shot").filter(q => q[0] === 19), / · [+−]\d+ min$/.test(h.label), /pictures \d+ min apart/.test(S.foot)], [[[19, h.at]], true, true], "the file is of the picture on screen, whose own time and distance are written there"); await P.close();
    // a slow save: a second click, and another channel meanwhile
    const g = gate(); P = await page(open, STORM, { quad: true, hold: (a) => a.k === "shot" && a.src === 11 && g.p }); S = await P.rest(); await P.do("save"); await P.asks("shot", 1); await P.do("save"); await wait(300); S = await P.sun(); nth(29, [P.of("shot").length, S.save], [1, "Asking Helioviewer for the picture…"], "one request, and the button says what it waits for");
    await P.do("ch", "0211"); await P.asks("look", 1, a => a.src === 12); g.open(); S = await P.ended(); await P.written(); nth(30, [only(P, "shot"), P.files().length], [[11, 13, 10, 19].map(src => [src, EXP[src]]), 4], "the four pictures of the click"); eq(S.blurb, "Helioviewer sent 4 pictures.", "and that is said"); await P.close();
  },
  async "scrubs, playing, Reload, two windows"(open) {
    // a scrub while the lookup of the moment is on its way
    let g = gate(), P = await page(open, STORM, { hold: (a) => a.k === "look" && a.ms === P0(STORM) && g.p }), S; await P.asks("picture", 3); await P.do("scrub", 7200 + 2045); S = await P.sun(); honest(S, P0(STORM) + 2045e3, "during the scrub"); g.open(); S = await P.rest(); eq(S.cells[0].at, z(nearest(11, P0(STORM) + 2045e3)), "the picture of where the bar rests"); honest(S, P0(STORM) + 2045e3, "after it");
    // playing across the strip: only what is in hand
    await P.do("scrub", 0); await P.rest(); const n = P.job.asked.length; const rests = await P.js(`document.querySelector(".ht-play").click(); return window.__fired`), at = new Set();
    for (let i = 0; i < 26 || (at.size < 3 && i < 200); i++) { const [q, t] = await P.js("return [__sun(), __view.time]"); if (i % 5 === 0) honest(q, P.t0 + t * 1000, `playing at ${Math.round(t)} s`, undefined, 30e3); at.add(q.cells[0].at); await wait(120); }
    ok(at.size >= 3, `the pictures change (${at.size})`); const more = P.job.asked.length - n; ok(!more || await P.js("return window.__fired") > rests, `nothing is asked for while it plays over a full strip, unless this computer paused it for 0.7 s (${more})`); await P.js(`document.querySelector(".ht-play").click()`); S = await P.rest(); const t = P.t0 + 1000 * await P.js("return __view.time"); honest(S, t, "stopped"); ok(Math.abs(P0(S.cells[0].at) - t) <= 61e3, "and the picture is sharpened to the moment"); await P.close();
    // Reload: answers to what is gone change nothing
    g = gate(); let hold = true; P = await page(open, STORM, { hold: (a) => hold && a.k === "picture" && g.p }); await P.asks("picture", 1); hold = false; await P.do("reload"); S = await P.rest(); g.open(); await wait(300); S = await P.sun(); honest(S, P0(STORM), "after Reload"); ok(P.of("picture").filter(a => a.ms === P0(EXP[11])).length === 2, "Reload asks for everything again"); eq(S.strip, false, "and ends"); await P.close();
    // a pinned window beside the one that follows
    P = await page(open, STORM); await P.do("scrub", 7200 + 2057); await P.do("pin", 7200 + 2057); await P.rest("pin"); await P.rest(); await P.do("scrub", 1000); S = await P.rest(); const Q = await P.sun("pin"); honest(S, P.t0 + 1e6, "the one that follows"); honest(Q, P0(STORM) + 2057e3, "the pinned one"); eq(Q.cells[0].at, z(nearest(11, P0(STORM) + 2057e3)), "a pinned window keeps its picture"); ok(P.job.peak <= 6, `three at a time each (${P.job.peak})`);
    await P.do("quad", true, "pin"); await P.do("close"); S = await P.rest("pin"); eq([S.cells.filter(c => c.at).length, S.cells[0].px], [4, 1024], "it goes on when the other is closed"); await P.save("pin"); eq(P.files().length, 4, "and saves its four"); await P.close();
  },
  // a link clicked before the last file has begun ends that one. [a render's time, the first file's and the others', in ms]
  ...Object.fromEntries([[1000, 1700, 1700], [300, 900, 900], [20, 3000, 20]].map(([shot, first, rest]) => [`renders after ${shot} ms, files after ${first} and ${rest}`, async (open) => {
    const P = await page(open, STORM, { quad: true, hold: (a) => a.k === "shot" ? wait(shot) : (a.k === "peek" || a.k === "file") && wait(a.src === 11 ? first : rest) }); await P.rest(); const S = await P.save(); eq([P.files().map(f => f.slice(0, 22)), S.blurb], [FOUR, "Helioviewer sent 4 pictures."], `renders after ${shot} ms, files after ${first} and ${rest}: all four are saved`); await P.close();
  }])),
  async "errors where the files should be, and saves at the same time"(open) {
    const slow = { shot: 20, peek: 20, file: 20 }, P = await page(open, STORM, { quad: true, hold: (a) => a.k in slow && wait(slow[a.k]) }), home = await P.js("return location.href"), files = () => P.files().map(f => f.slice(0, 22)); let S = await P.rest();
    const clean = () => { for (const f of P.files()) fs.rmSync(path.join(P.saves, f)); P.job.asked = []; return P.js("window.__links = 0"); };
    // an error, a web page or nothing where the file should be: Helios Live stays, and says what did not come
    const is = (a) => a.k === "file" || a.k === "peek", bad = (status) => ({ status, type: "text/html", body: "<title>no</title>" });
    for (const [what, o] of [["an error", { odd: (a) => is(a) && a.src === 13 && bad(500) }], ["a web page", { odd: (a) => is(a) && a.src === 13 && bad(200) }], ["no answer", { fail: (a) => is(a) && a.src === 13 }]]) { await clean(); P.job.odd = o.odd; P.job.fail = o.fail; S = await P.save(); eq([S.blurb, files(), await P.js("return location.href")], ["Helioviewer sent 3 of 4 pictures. It did not answer for 304.", FOUR.filter(n => !n.startsWith("13")), home], `${what} for the second file`); }
    await P.do("quad", false); await P.rest(); await clean(); P.job.fail = null; P.job.odd = (a) => is(a) && bad(500); S = await P.save(); eq([S.blurb, files(), await P.js("return location.href")], ["Helioviewer did not answer. Try again in a moment.", [], home], "an error for the only file"); P.job.odd = null;
    // two saves right after each other, and two windows that save at once
    await clean(); slow.peek = slow.file = 1500; await P.do("save"); await P.asks("file", 1); await P.do("ch", "0211"); await P.rest(); await P.save(); eq(files(), ["11_2024_05_11_06_00_06", "12_2024_05_11_05_59_58"], "a second save before the first one's file has begun"); await P.do("ch", "0193"); await P.do("scrub", 7201); await P.do("pin", 7201); await P.rest("pin"); await P.do("ch", "0304", "pin"); await P.rest("pin"); await P.rest(); await clean();
    await P.do("save"); await P.do("save", null, "pin"); await P.ended(); await P.ended("pin"); await P.written(); eq(files(), ["11_2024_05_11_06_00_06", "13_2024_05_11_06_00_17"], "two windows that save at once");
    // a window that is closed during its save leaves the line to the others
    const g = gate(); await clean(); P.job.hold = (a) => a.k === "shot" && a.src === 13 && g.p; await P.do("save", null, "pin"); await P.asks("shot", 1); await P.do("close", null, "pin"); await P.do("save"); g.open(); S = await P.ended(); await P.written(); eq([files(), S.blurb], [["11_2024_05_11_06_00_06"], "Helioviewer sent AIA 193 Å from 2024-05-11 06:00:06 UTC."], "a window closed during its save, and another that saves"); await P.close();
  },
  async "answers that cannot be"(open) {
    const none = "Helioviewer did not answer.";
    /** A pinned window whose lookup is answered with another date: [its words, the button is off, pictures asked for]. */
    const dated = async (t, at, date) => { const P = await page(open, t, { mode: "pin", at, date }), S = await P.rest("pin") || await P.sun("pin"), v = [S.cells[0].says || S.cells[0].at, S.off, P.of("picture").length]; await P.close(); return v; };
    eq(await dated("2010-06-02T02:00:00Z", 1800, () => "2010-06-01 21:00:00"), [none, true, 0], "three hours before the first exposure"); eq(await dated("2010-06-02T02:00:00Z", 1800, () => "2010-06-02 00:05:31"), [none, true, 0], "a second before it");
    eq(await dated(z(NOW - H), 7200, () => say(Date.now() + 3 * H)), [none, true, 0], "three hours after the present"); eq(await dated(z(NOW - H), 7200, () => say(Date.now() + 15 * 60e3)), [none, true, 0], "a quarter of an hour after it");
    const soon = NOW + 5 * 60e3; eq(await dated(z(NOW - H), 7200, () => say(soon)), [z(soon), false, 1], "five minutes after it, by a clock that is slow"); eq(await dated(STORM, 7200, () => "2024-05-11 06:00"), [none, true, 0], "a time without its seconds");
    let P = await page(open, "now", { date: () => say(Date.now() + 3 * H) }); await P.until(`return __sun().cells[0].at === "nasa"`); let S = await P.save(); eq([S.blurb, P.of("shot").length, P.files()], [`${none} Try again in a moment.`, 0, []], "saving at the present, answered with a time to come"); await P.close();
    P = await page(open, "now", { mode: "none", view: "sun", date: () => say(Date.now() + 3 * H) }); await P.asks("look", 7); await wait(400); eq([P.of("look").length, P.of("picture").length], [7, 0], "the globe takes none of them either"); await P.close();
    // words from elsewhere than the helper's frame: the page's own window stands for another frame here
    const g = gate(), f = gate(); P = await page(open, STORM, { mode: "pin", hold: (a) => (a.k === "look" ? g.p : a.k === "shot" ? f.p : null) }); await P.asks("look", 1); await P.js(`for (let t = 1; t < 50; t++) window.postMessage({ hvAnswer: t, closest: { id: 7, date: "2024-05-11 05:00:00", dsun: 1 } }, "*")`); await wait(400); eq(P.of("picture").length, 0, "a lookup's answer from another frame"); g.open(); S = await P.rest("pin"); eq(S.cells[0].at, EXP[11], "the helper's own answer");
    await P.do("save", null, "pin"); await P.asks("shot", 1); await P.js(`window.postMessage({ hvShot: 130000000001, took: 5 }, "*")`); await wait(400); eq(P.of("file").length, 0, "a render's number from another frame"); f.open(); await P.ended("pin"); await P.written(); eq(P.files(), ["11_2024_05_11_06_00_06.png"], "the helper's own number"); await P.close();
  },
  async "three requests at a time, and what is kept"(open) {
    // a save while the strip loads waits for its turn
    let g = gate(), P = await page(open, STORM, { hold: (a) => a.k === "picture" && a.ms !== P0(EXP[11]) && g.p }), S; await P.asks("picture", 4); await P.do("save"); await wait(500); eq([P.job.now, P.of("shot").length], [3, 0], "a save waits while three are on their way"); g.open(); await P.ended(); await P.written(); eq([P.job.peak, P.files().length], [3, 1], "and then has its turn"); await P.close();
    // closed while it waits, it leaves the line to the other windows (its strip is slow until its own picture, of 512 px, was asked for, and then held; the pinned one's has 1024)
    let own = 0, held = 0; g = gate(); P = await page(open, STORM, { hold: (a) => { if (a.k !== "picture") return; if (a.ms === P0(EXP[11])) own += a.px === 512; else if (own) { held++; return g.p; } else return wait(400); } }); await P.do("scrub", 7201); await P.do("pin", 7201); await P.rest("pin");
    for (const end = Date.now() + 15e3; Date.now() < end && !(held === 3 && (await P.sun()).cells[0].at); await wait(50)); eq(held, 3, "three of the strip's are held"); await P.do("save"); await wait(300); eq([(await P.sun()).busy, P.of("shot").length], [true, 0], "a save that waits"); await P.do("close"); await P.save("pin"); eq(P.files(), ["11_2024_05_11_06_00_06.png"], "the other window saves"); g.open(); await P.close();
    // (Safari ends or refuses the page's own requests between the click on the link and the file's beginning) none is on its way then, and none is begun; afterwards the strip goes on
    const slow = gate(); P = await page(open, STORM, { hold: (a) => (a.k === "picture" && a.ms !== P0(EXP[11]) ? wait(1500) : a.k === "peek" ? wait(400) : a.k === "file" ? slow.p : null) }); let then = null; P.job.odd = (a) => { if (a.k === "file") then = [P.job.now, P.job.asked.length]; return null; }; await P.until("return __sun().cells[0].at"); await P.js("window.__shut = true"); await P.do("save"); await P.asks("file", 1); await wait(1200); eq([then[0], P.job.asked.length - then[1]], [0, 0], "nothing else is on its way when the file is asked for, and nothing is begun until it has"); slow.open(); await wait(700); eq(P.job.asked.length - then[1], 0, "nor while the page cannot load"); await P.js("window.__shut = false"); await P.rest(); ok(P.of("picture").length >= 18, `then the strip goes on (${P.of("picture").length})`); await P.written(); eq(P.files().length, 1, "and the file is saved"); await P.close();
    // Reload and closing end the lookups that are on their way
    const helpers = `document.querySelectorAll('iframe[src^="hv-ask"]').length`; let hold = true; P = await page(open, STORM, { hold: (a) => hold && a.k === "look" && gate().p }); await P.asks("look", 3); eq(await P.js(`const n = ${helpers}; __do("reload"); return [n, ${helpers}]`), [1, 1], "Reload puts the helper away and takes a new one"); await P.asks("look", 6); hold = false; await P.do("reload"); S = await P.rest(); eq(S.cells[0].at, EXP[11], "Reload during lookups that hang"); hold = true;
    await P.do("reload"); const n = P.of("look").length; await P.asks("look", n + 3); const was = P.job.asked.length; eq(await P.js(`__do("close"); return ${helpers}`), 0, "closing the window ends its lookups"); await wait(500); eq(P.job.asked.length, was, "and nothing more is asked"); await P.close();
    // Reload after 13 s of waiting: what was given up is not held against the new requests
    g = gate(); hold = true; P = await page(open, STORM, { hold: (a) => hold && a.k === "picture" && g.p, fail: (a) => !hold && a.k === "picture" && a.ms === P0(EXP[11]) }); await P.asks("picture", 3); await P.js("window.__ahead = 13e3"); hold = false; const old = P.of("picture").length; await P.do("reload"); S = await P.rest() || await P.sun(); ok(S.cells[0].at && P.of("picture").length - old >= 20, `the strip comes, and stands in for the moment's own picture: ${S.cells[0].at}, ${P.of("picture").length - old} pictures`); g.open(); await P.close();
    // the picture nearest the moment is on its way: said at the foot
    const sharp = nearest(11, P0(STORM) + 750e3); g = gate(); P = await page(open, STORM, { hold: (a) => a.k === "picture" && a.ms === sharp && g.p }); await P.rest(); await P.do("scrub", 7200 + 750); await P.asks("picture", 1, a => a.ms === sharp); S = await P.sun(); ok(/ · [+−]\d+ min · sharpening…$/.test(S.foot), `while a nearer picture is on its way: ${S.foot}`); g.open(); S = await P.rest(); eq(S.foot, `${say(sharp)} UTC · Helioviewer`, "and when it is here"); await P.close();
    // pictures off the strip: a dozen are kept, the one farthest from the time bar goes
    P = await page(open, STORM); await P.rest(); await P.js("window.__settle = 50"); const spots = Array.from({ length: 14 }, (_, i) => 379 + 758 * i), seen = []; for (const x of spots) { await P.do("scrub", x); seen.push((await P.rest()).cells[0].at); } eq(new Set(seen).size, 14, "fourteen moments between the strip's");
    await P.js("window.__settle = 600e3"); await P.do("scrub", spots[12]); eq((await P.sun()).cells[0].at, seen[12], "one of the last is still in hand"); await P.do("scrub", spots[0]); S = await P.sun(); honest(S, P.t0 + spots[0] * 1000, "back at the first"); ok(S.cells[0].at !== seen[0], "its picture was let go: the strip's stands in"); await P.close();
  },
  async "phones, and a window of its own"(open) {
    for (const [w, h] of [[390, 844], [844, 390]]) { const P = await page(open, STORM, { w, h, quad: true }); await P.rest(); await P.do("scrub", 7200 + 2400); let S = await P.rest(); honest(S, P0(STORM) + 2400e3, `${w} × ${h}`); S = await P.save();
      const L = await P.js(`const e = __win(), r = e.getBoundingClientRect(), f = e.querySelector(".sun-foot").getBoundingClientRect(), b = e.querySelector(".sun-blurb"), s = e.querySelector(".sun-src"), c = [...e.querySelectorAll(".sun-cell")].map(x => x.getBoundingClientRect().bottom); return { inside: f.bottom <= r.bottom + 1 && r.right <= innerWidth && r.bottom <= innerHeight, whole: b.scrollHeight <= b.clientHeight + 1 && s.scrollWidth <= s.clientWidth + 1, clear: c.every(y => y <= f.top + 1), labels: [...e.querySelectorAll(".sun-cell b")].every(x => x.scrollWidth <= x.clientWidth + 1), wide: document.documentElement.scrollWidth <= innerWidth }`);
      eq(L, { inside: true, whole: true, clear: true, labels: true, wide: true }, `${w} × ${h}: the words fit`); eq(S.blurb, "Helioviewer sent 4 pictures.", `${w} × ${h}: saved`); await P.close(); }
    // the longest words of the foot, while a nearer picture is on its way
    for (const quad of [false, true]) { let g = null; const P = await page(open, STORM, { w: 390, h: 844, quad, hold: (a) => a.k === "picture" && g && g.p }); await P.rest(); g = gate(); await P.do("scrub", 7200 + 750); const foot = await P.until(`const s = __sun().foot; return /sharpening/.test(s) ? s : null`, 15e3);
      ok(foot && await P.js(`const f = __win().querySelector(".sun-foot"), s = f.querySelector(".sun-src").getBoundingClientRect(), r = f.getBoundingClientRect(), c = getComputedStyle(f); return s.left >= r.left + parseFloat(c.paddingLeft) - 1 && s.right <= r.right - parseFloat(c.paddingRight) + 1`), `390 × 844, ${quad ? "Quad" : "one channel"}: "${foot}" fits in the foot`); g.open(); await P.close(); }
    let P = await page(open, STORM); await P.rest(); const n = P.job.asked.length; await P.do("fill"); const S = await P.rest(); honest(S, P0(STORM), "filling the screen"); eq(P.job.asked.length, n, "asks for nothing more"); await P.close();
    P = await page(open, STORM, { mode: "none", more: "&solo=sdo" }); await wait(500); eq(await P.js(`return document.querySelectorAll(".sunw").length`), 1, "?solo=sdo opens the page with the window on it (it has no tab of its own)"); await P.close();
  },
  async "the globe on the Sun view"(open) {
    for (const [t, src, label, n] of [["2010-07-04T23:59:59Z", 1, "SOHO EIT 195 Å", 7], ["2010-07-05T00:00:00Z", 11, "SDO 193 Å", 7], ["2024-05-11T06:00:00Z", 11, "SDO 193 Å", 7], ["2016-08-05T12:00:00Z", 1, "SOHO EIT 195 Å", 7], ["2001-01-01T00:00:00Z", 1, "SOHO EIT 195 Å", 7]]) {
      const P = await page(open, t, { mode: "none", view: "sun" }), at = await P.until(`const c = __view.sunGlobeCheck(64, -Math.PI / 2, Math.PI / 2); return c && c.loaded >= ${n} ? c.frames : null`, 15e3) || [], got = only(P, "picture");
      const good = [at.length, got.map(q => q[0]).every(s => s === src), at.every(x => nearest(src, P0(x)) === P0(x) && got.some(q => q[1] === z(P0(x)))), await P.js("return __o.sunDisc.label")], ref = [n, true, true, label];
      if (t.startsWith("2010")) nth(4, good, ref, `${t}: seven images of one instrument, each under its exposure's own time`); else eq(good, ref, `the globe at ${t}`);
      ok(P.job.peak <= 2, `two at a time (${P.job.peak})`); await P.close();
    }
  },
};

// ───────────────────────── what the window knows of the archive (no browser) ─────────────────────────
{
  const hso = fs.readFileSync(path.join(TOP, "js/hso.js"), "utf8"), from = hso.indexOf("  function sunShelf()"), to = hso.indexOf("\n  }\n", from);
  if (ok(from > 0 && to > from, "the shelf is there")) {
    const shelf = new Function(`${hso.slice(from, to + 4)}; return sunShelf;`)(), s = shelf(), E = (ms) => ({ id: ms, ms });
    s.put(1000, E(1400), 0); eq([s.nearest(1000).ms, s.nearest(1300).ms, s.nearest(1500), s.nearest(900)], [1400, 1400, null, null], "an answer holds up to its exposure and no farther");
    s.put(2000, E(1400), 0); eq([s.nearest(1700).ms, s.nearest(2000).ms, s.nearest(2100)], [1400, 1400, null], "two moments with one exposure answer all between them");
    // against an archive drawn at random: what it says it knows is true
    let seed = 7, wrong = 0, known = 0; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let k = 0; k < 40; k++) { const q = shelf(), ex = Array.from({ length: 30 }, () => Math.round(rnd() * 1e5) * 1000).sort((a, b) => a - b), near = (t) => ex.reduce((b, e) => (Math.abs(e - t) < Math.abs(b - t) ? e : b)); for (let i = 0; i < 25; i++) { const t = Math.round(rnd() * 1e5) * 1000; q.put(t, E(near(t)), 0); } for (let i = 0; i < 200; i++) { const t = Math.round(rnd() * 1e5) * 1000, e = q.nearest(t); if (e) { known++; if (Math.abs(e.ms - t) !== Math.abs(near(t) - t)) wrong++; } } }
    ok(known > 1000 && !wrong, `${known} moments answered without asking, ${wrong} wrongly`);
  }
}

(async () => {
  const some = process.argv.find(a => a.startsWith("--only=")), list = Object.fromEntries(Object.entries(CHECKS).filter(([n]) => !some || n.includes(some.slice(7)))), looked = await run(list, (n, e) => ok(false, `${n}: ${e.message}`), 420e3);
  if (looked && !some) { nth(31, errors, [], "in any of the pages"); eq([...Array(31).keys()].filter(i => !seen.has(i + 1)).map(i => i + 1), [], "all of the cases were looked at"); }
  if (process.argv.includes("--each")) for (const [i, name] of CASES.entries()) console.log(`  ${seen.has(i + 1) ? (seen.get(i + 1) ? "PASS" : "FAIL") : "----"} ${i + 1} ${name}`);
  fs.rmSync(FOLDER, { recursive: true, force: true });
  console.log(`${passes} checks passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();

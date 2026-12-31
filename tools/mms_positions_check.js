#!/usr/bin/env node
/* Where MMS and the frames of a past moment come from (js/hso-live.js: mec(), mecFromSSC(), scene()), and what the view draws of them (js/hsoview.js):
 *   - a MEC row whose position or orientation is a fill is no row, for each of the four craft. MEC goes on for a day behind the end of an orbit with
 *     -1.0E31 for the position (MMS1 from 2026-11-08 00:13:30, as read on 2026-12-26), and one such row left the Magnetosphere view black;
 *   - MMS's positions are MEC's where MMS1's rows hold the whole time bar, else SSCWeb's. SSCWeb without any: what there is of MEC;
 *   - the Earth turns on where MEC has no row: its frames are worked out for that minute;
 *     While SSCWeb is asked, what MEC has of the moment is drawn;
 *   - no formation where one of the four has no position, and no MMS where MMS has none, from the first second of a hole on, before the first row and after the last;
 *   - the data list: refused or short is "error", nothing for the moment is "none";
 *   - the other craft stand where SSCWeb's rows have them, at every row;
 *   - and nowhere before their first row, after their last one, and in a hole between two, nor between two rows too far around the Earth for a curve;
 *   - ARTEMIS's loop about the Moon is drawn in pieces: not across a hole of its rows or of the Moon's, and not at all where the Moon has no position (#12);
 *   - THEMIS and ARTEMIS from the definitive file, or from the predicted one where that does not span the window or has a hole over the moment. The card of a
 *     right click says so;
 *   - MEC refused and SSCWeb without any: that is no word on whether there was an MMS. The view says that its positions are missing.
 * The page's own scripts run here on made-up answers from the archives: nothing leaves this machine. The canvas refuses a gradient at a coordinate that
 * is not a number, as a browser's does.
 * Run: node tools/mms_positions_check.js [another site folder]      (exit status 1 on any failure; a few seconds)
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const TOP = path.resolve((require.main === module && process.argv[2]) || path.join(__dirname, ".."));
let fails = 0, passes = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
function eq(v, ref, what) { const a = JSON.stringify(v), b = JSON.stringify(ref); ok(a === b, `${what}: ${a}, expected ${b}`); }
const MIN = 60e3, HOUR = 3600e3, RE = 6371.2, RAD = Math.PI / 180, iso = (ms) => new Date(ms).toISOString();
// (three requests a second to CDAWeb are lifted: the clock does not keep up with the timers here. tools/requests_check.js looks at those)
const SCRIPTS = ["stage-wait", "igrf14", "now-rules", "fieldlines", "skymosaic", "leo-sky-data", "leo-sky", "keogram", "omni", "scene-paths", "hsoview", "hso-live"]
  .map(n => new vm.Script(`(function (Math) {${fs.readFileSync(path.join(TOP, `js/${n}.js`), "utf8").replace("STARTS = 3,", "STARTS = 1e9,")}\n})(Math);`, { filename: `js/${n}.js` }));

// ───────────────────────── the made-up archives ─────────────────────────
let AT = Date.UTC(2026, 10, 9, 12), T0 = AT - 2 * HOUR;
/** MMS's place (km, GSE) at ms: a circle of 20 R_E, once in 80 h. MMS2–4 stand 10 km off, each along its own axis. SSCWeb's MMS is `far` km further out. */
const place = (sc, ms, far = 0) => { const w = (ms - AT) / (80 * HOUR) * 2 * Math.PI, r = 20 * RE + far, p = [r * Math.cos(w), r * Math.sin(w), 0]; if (sc > 1) p[sc - 2] += 10; return p; };
const FAR = 0.5 * RE, sourceAt = (S, t) => { const i = S.mms.t.findIndex(x => Math.abs(x - t) <= 130); if (i < 0) return null; const r = Math.hypot(...S.mms.p[i]); return Math.abs(r - 20) < 0.01 ? "MEC" : Math.abs(r - 20.5) < 0.01 ? "SSCWeb" : `${r} R_E`; };
/** The Earth's turn (rad) at ms, and MEC's three quaternions of a day: J2000 to GEO (the turn alone), to SM (any will do) and to GSE (the Sun on X). */
const turn = (ms) => 2 * Math.PI * (0.7790572732640 + 1.00273781191135448 * (ms / 864e5 - 10957.5));
const times = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const about = (axis, w) => [axis === 0 ? Math.sin(w / 2) : 0, 0, axis === 2 ? Math.sin(w / 2) : 0, Math.cos(w / 2)];
function quats(ms) {
  const d = ms / 864e5 - 10957.5, g = (357.528 + 0.9856003 * d) * RAD, L = (280.46 + 0.9856474 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const gse = times(about(0, 23.439 * RAD), about(2, L));   // the axes of GSE in J2000: tilted by the obliquity, then turned to the Sun
  return { geo: about(2, turn(ms)), sm: gse, gse };
}
/** MEC's rows every minute over [a, b): `fill(ms)`: the position is -1.0E31 there; `rows(ms)`: whether there is a row; cols: how many columns a row has. */
function mecRows(sc, a, b, { rows = () => true, fill = () => false, cols = 17 } = {}) {
  const out = [];
  for (let t = Math.ceil(a / MIN) * MIN; t < b; t += MIN) {
    if (!rows(t)) continue;
    const r = fill(t) ? ["-1.0E31", "-1.0E31", "-1.0E31"] : place(sc, t).map(x => x.toFixed(3)), q = sc === 1 && quats(t), n = (v) => v.map(x => x.toFixed(9));
    out.push([iso(t), ...(sc === 1 ? [10, 5, ...n(q.geo), ...n(q.sm), ...r, ...n(q.gse)].slice(0, cols) : r.slice(0, cols))].join(","));
  }
  return out.length ? `${out.join("\n")}\n` : '{\n"HAPI": "2.0",\n"status": {"code": 1201, "message": "OK - no data for time range"}\n}\n';
}
/** SSCWeb's answer: `sats(id, ms)`: [x, y, z] in km, or null. */
function sscAnswer(ids, a, b, sats) {
  const data = [];
  for (const id of ids) {
    const T = [], X = [], Y = [], Z = [];
    for (let t = a + 30e3; t <= b; t += MIN) { const p = sats(id, t); if (p) { T.push(["g", iso(t).replace("Z", "+00:00")]); X.push(p[0]); Y.push(p[1]); Z.push(p[2]); } }
    if (T.length) data.push(["s", { Id: id, Coordinates: ["l", [["c", { CoordinateSystem: "GSE", X: ["l", X], Y: ["l", Y], Z: ["l", Z] }]]], Time: ["l", T] }]);
  }
  return JSON.stringify(["r", { Result: ["r", { StatusCode: "SUCCESS", Data: ["l", data] }] }, " ".repeat(400)]);
}
/** An orbit about the Earth in a plane, km, by its lowest and highest distance from the center [km] and a time at the lowest. */
const kepler = (low, high, t0) => (ms) => {
  const a = (low + high) / 2, e = (high - low) / (high + low), M = Math.sqrt(398600.4418 / a ** 3) * (ms - t0) / 1000;
  let E = M; for (let k = 0; k < 60; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  return [a * (Math.cos(E) - e), a * Math.sqrt(1 - e * e) * Math.sin(E), 0];
};
const MMS = (id, ms) => (/^mms/.test(id) ? place(+id[3], ms, FAR) : null);

// ───────────────────────── the page ─────────────────────────
/** A page element. Its canvas keeps the words written, and refuses a gradient that a browser refuses. */
function element() {
  const heard = {}, texts = [], lines = []; let subs = [];   // (lines: each stroke as [its color, its pieces: lists of points])
  const grad = (...v) => { if (!v.every(Number.isFinite)) throw new TypeError("The provided double value is non-finite."); return { addColorStop() {} }; };
  const ctx = new Proxy({ measureText: (s) => ({ width: 5 * String(s).length }), fillText: (s) => { texts.push(String(s)); }, beginPath: () => { subs = []; }, moveTo: (x, y) => { subs.push([[x, y]]); }, lineTo: (x, y) => { if (subs.length) subs[subs.length - 1].push([x, y]); }, stroke() { lines.push([this.strokeStyle, subs]); }, createRadialGradient: grad, createLinearGradient: grad,
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }) }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  return { style: {}, dataset: {}, clientWidth: 900, clientHeight: 700, offsetWidth: 200, offsetHeight: 100, texts, lines, classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, heard, addEventListener: (k, f) => { (heard[k] = heard[k] || []).push(f); }, getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 700 }), querySelector: () => null, querySelectorAll: () => [], appendChild() {}, append() {}, after() {}, setAttribute() {}, setPointerCapture() {}, contains: () => false };
}
/** OMNI's wind as its HRO has it: every minute of the span asked for, |B| 5, Bz −3 nT, 400 km/s, 5 cm⁻³. */
const WIND = (a, b) => { const out = []; for (let t = Math.ceil(a / MIN) * MIN; t < b; t += MIN) out.push(`${iso(t)},5,2,3,-3,400,5,1.6\n`); return out.join(""); };
const NODATA = '{\n"HAPI": "2.0",\n"status": {"code": 1201, "message": "OK - no data for time range"}\n}\n', VIEW = ["F", "BX_GSE", "BY_GSM", "BZ_GSM", "flow_speed", "proton_density", "Pressure"];
/** Rows of WIND's seven cells as an answer to all the parameters asked for: blanks for the others. (Rows of another length, and any other answer, as they are.) */
const whole = (x, params) => (typeof x !== "string" || !/^\d/.test(x) ? x : x.replace(/^([^,\n]+),([^\n]*)$/gm, (l, t, c) => { const v = c.split(","); return v.length === 7 ? `${t},${params.map(p => (VIEW.includes(p) ? v[VIEW.indexOf(p)] : "")).join(",")}` : l; }));
/** Until the view waits for nothing any more (S.waits) and nothing on the data list is loading, but what waits for an answer that never comes (`hung`: those requests' names in both). A view
 *  opens before the last of its answers: how the list stood then went by how busy this computer was. */
const HUNG = { ssc: /^(mms|craft|better)$|SSCWeb/, wind: /^wind$|^OMNI/, kp: /^kp$|^Kp/ };
async function settled(source, S, hung) {
  const never = (x) => hung.some(h => HUNG[h].test(x)), busy = () => Object.entries(S.waits).some(([k, n]) => n && !never(k)) || source.tasks().some(([k, x]) => x === "loading" && !never(k));
  for (let k = 0; k < 12000 && (k < 2 || busy()); k++) await new Promise(r => setTimeout(r, 5));
}
/** The page opened on `at`. mec: what mecRows takes, for each craft (1–4) or `all`; or an HTTP status. ssc: SSCWeb's positions (sscAnswer), a status, or "silent" (for MMS's). piece(k): the options of the k-th piece of MMS1's.
 *  wind(from, to), wind2(from, to): OMNI's HRO and its HRO2 for the boundaries, a row the seven cells of WIND (no HRO2 unless a check has one); index(data set, from, to): for Kp and AL: a text, an HTTP status or [status, text].
 *  noaa(): NOAA's own list of Kp, which a moment of the last days asks for, the same way. */
async function open({ mec = {}, ssc = MMS, piece = null, wind = WIND, wind2 = () => NODATA, index = () => 404, noaa = () => 404, at = Date.UTC(2026, 10, 9, 12) } = {}) {
  AT = at; T0 = AT - 2 * HOUR;
  const asks = [], frames = [], errors = [], made = [], hung = [];
  let pieces = 0, opens = 0;                                // (the page's waits are over at once here, but for the first of 1.5 s: the view's own, for the archives. With a silent one a second is 50 ms. The minute
                                                            // after which the page asks again for what failed does not pass)
  const answer = (url) => {
    if (/asi-sites\.json$/.test(url)) return "[]";
    if (/stars\.bin$/.test(url)) return "0123456789";
    if (/^assets\//.test(url)) return "{}";
    const m = /MMS(\d)_MEC_SRVY/.exec(url), s = /locations\/([^/]+)\/([^,]+),([^/]+)\//.exec(url), when = (x) => Date.parse(x.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, "$1-$2-$3T$4:$5:$6Z"));
    if (/noaa-planetary-k-index\.json$/.test(url)) { asks.push("noaa"); return noaa(); }
    if (m) {
      const q = new URL(url).searchParams, o = m[1] === "1" && piece ? piece(pieces++) : mec[m[1]] ?? mec.all ?? {};
      asks.push(`mec${m[1]}`);
      return typeof o === "number" ? o : mecRows(+m[1], Date.parse(q.get("time.min")), Date.parse(q.get("time.max")), o);
    }
    if (s) { asks.push(`ssc:${s[1].split(",")[0]}`); if (ssc === "silent") return /^mms/.test(s[1]) ? null : sscAnswer([], 0, 0); return typeof ssc === "number" ? ssc : ssc === "empty" ? sscAnswer([], 0, 0) : sscAnswer(s[1].split(","), when(s[2]), when(s[3]), ssc); }
    if (/id=OMNI/.test(url)) { const q = new URL(url).searchParams, span = [Date.parse(q.get("time.min")), Date.parse(q.get("time.max"))]; if (/parameters=F,/.test(url)) { asks.push(q.get("id")); return whole(q.get("id") === "OMNI_HRO2_1MIN" ? wind2(...span) : wind(...span), q.get("parameters").split(",")); } return index(q.get("id"), ...span); }
    return 404;
  };
  const win = {
    location: { search: `?t=${iso(AT)}`, hash: "", href: "" }, document: { body: { dataset: {}, classList: { contains: () => false } }, createElement: () => { const e = element(); e.querySelector = () => element(); made.push(e); return e; }, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, visibilityState: "visible" },
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true, requestAnimationFrame: (f) => { frames.push(f); }, performance: { now: () => 0 }, screen: { width: 1440, height: 900 }, navigator: { deviceMemory: 8 }, devicePixelRatio: 1,
    fetch: async (url, init) => { const a = answer(String(url)); if (a === null) hung.push(/sscweb/.test(url) ? "ssc" : /parameters=F,/.test(url) ? "wind" : "kp"); if (a === null) return new Promise((res, rej) => init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))); return typeof a === "number" ? new Response(a === 204 ? null : "", { status: a }) : Array.isArray(a) ? new Response(a[1], { status: a[0] }) : new Response(a); },
    setTimeout: (f, ms) => (ms === 60e3 ? 0 : setTimeout(f, ms === 1500 && !opens ? (opens = 1500) : ssc === "silent" ? (ms || 0) / 20 : Math.min(ms || 0, 1))), clearTimeout, setInterval: () => 0, clearInterval() {},
    localStorage: { getItem: () => null, setItem() {} }, Image: class {}, ResizeObserver: class { observe() {} }, console: { log() {}, info() {}, warn() {} }, Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(Date.UTC(2026, 11, 26, 12)); } static now() { return Date.UTC(2026, 11, 26, 12); } },
    ...Object.fromEntries(["Event", "CustomEvent", "URL", "URLSearchParams", "Response", "Blob", "AbortController", "AbortSignal", "DOMException", "TextDecoder", "TextEncoder"].map(k => [k, globalThis[k]])),
  };
  win.window = win.globalThis = win;
  vm.createContext(win);
  for (const s of SCRIPTS) s.runInContext(win);
  const D = await win.HSO_SOURCE.load(), [S, stars] = await win.HSO_SOURCE.scene();
  win.LeoSky.create = () => ({ note: () => null, conditionOf: () => null, stats: () => ({}), update: (u) => ({ mosaic: { cams: [], summary: {} }, cams: [], line: u.line, captions: { sky: "" }, tables: null }) });
  win.LeoSkyGL = { create: () => ({ draw: () => null }) };
  let v = null; const cv = element(), card = element(), root = Object.assign(element(), { querySelector: (s) => (s === "canvas" ? cv : s === ".hso-card" ? card : /hso-toast/.test(s) ? element() : null) });
  const more = win.FieldLines ? { feet: { epoch: (s) => T0 + s * 1000 } } : {};   // (field lines, for a page of this check that loads them)
  /** The words on the view `rung` at t (s after the start of the time bar), or the error it stops with. */
  const words = (t = 7200, rung = "mag") => {
    try {
      v = v || win.HSOView({ root, S, stars, orbit: D.ctx.orbit, omni: D.ctx.omni, sun: null, epochMs: (s) => T0 + s * 1000, clock: () => "", stamp: () => "", onStation() {}, ...more });
      if (rung !== v.rung) v.setRung(rung);
      cv.texts.length = cv.lines.length = 0; v.setTime(t); v.redraw();
      for (let k = 0; k < 3 && frames.length; k++) for (const f of frames.splice(0)) f(0);
      return cv.texts.slice();
    } catch (e) { errors.push(String(e.message)); return [`error: ${e.message}`]; }
  };
  await settled(win.HSO_SOURCE, S, hung);
  const list = Object.fromEntries(win.HSO_SOURCE.tasks().map(x => [x[0], x[1]]));
  /** A card's words, in lines: the one over MMS's orbit ("pointermove") or a spacecraft's ("contextmenu"), found by going over the picture. */
  const cardOf = (kind, has = /./) => {
    const box = () => (kind === "pointermove" ? card : made.find(e => e.className === "craft-card"));
    for (let y = 4; y < 700; y += 6) for (let x = 4; x < 900; x += 6) { const c = box(); if (c) c.innerHTML = ""; for (const f of cv.heard[kind] || []) f({ clientX: x, clientY: y, pointerType: "mouse", preventDefault() {} }); const h = box() && box().innerHTML; if (h && has.test(h)) return h.replace(/<\/p>/g, "\n").replace(/<[^>]+>/g, "").split("\n").map(l => l.trim()).filter(Boolean); }
    return null;
  };
  return { S, D, source: win.HSO_SOURCE, words, cardOf, lines: () => cv.lines, get view() { return v; }, errors, list, asks, mec1: list["MMS ephemeris (MEC)"], rest: list["MMS2–4 positions (MEC)"], ssc: list["MMS positions (SSCWeb) and computed frames"] };
}
/** The frames there are (121: every five minutes), and how far (deg) the nearest one's Earth is from the Earth's own turn, at its worst. */
function earth(S) {
  let worst = 0;
  for (let t = -10800; S.frames.t.length && t <= 25200; t += 300) {
    const M = S.frames.geo[S.frames.t.reduce((b, x, i, a) => (Math.abs(x - t) < Math.abs(a[b] - t) ? i : b), 0)], q = quats(T0 + t * 1000).gse, w = turn(T0 + t * 1000), X = [Math.cos(w), Math.sin(w), 0], u = [-q[0], -q[1], -q[2], q[3]], g = times(times(u, [...X, 0]), q);   // GEO X in GSE, two ways
    worst = Math.max(worst, Math.acos(Math.min(1, g[0] * M[0] + g[1] * M[3] + g[2] * M[6])) / RAD);
  }
  return [S.frames.t.length, worst < 0.5 ? "right" : `${worst.toFixed(1)}° off`];
}
const drawn = (w) => ({ sky: w.some(x => /BOW SHOCK/.test(x)), mms: w.includes("MMS"), formation: w.some(x => /km sep/.test(x)), dial: w.some(x => /^θc/.test(x)), error: w.find(x => /^error/.test(x)) || null });
const ALL = { sky: true, mms: true, formation: true, dial: true, error: null }, NONE = { ...ALL, mms: false, formation: false }, ALONE = { ...ALL, formation: false };
module.exports = { open, mecRows, WIND, NODATA, AT, T0, MIN, HOUR, iso };
if (require.main !== module) return;
async function part(what, f) { console.log(what); try { await f(); } catch (e) { ok(false, `${what}: threw ${e && e.message}`); } }

(async () => {
  await part("MEC holds it all", async () => {
    const p = await open();
    eq([drawn(p.words()), sourceAt(p.S, 7200), earth(p.S), p.S.mms.formation.t.length], [ALL, "MEC", [121, "right"], 150], "drawn, MEC's, with the formation");
    eq([p.mec1, p.rest, p.ssc, p.asks.includes("ssc:mms1")], ["ok", "ok", undefined, false], "the data list, and SSCWeb not asked for MMS");
    const at = Date.UTC(2026, 10, 9, 12, 0, 20), off = await open({ at }), own = (await open({ at, mec: { all: 503 }, ssc: "empty" })).S.frames, k = own.t.indexOf(7200);
    eq([sourceAt(off.S, 7200), off.S.frames.t[k], off.S.frames.geo[k]], ["MEC", 7200, own.geo[k]], "at 12:00:20 the Earth's turn is that of the second, not of MEC's row 20 s before");
  });
  await part("MEC's positions end after the time bar (the orientation goes on)", async () => {
    const p = await open({ mec: { all: { fill: (t) => t >= AT + 20 * HOUR } } });
    eq([drawn(p.words()), drawn(p.words(14000)), sourceAt(p.S, 7200), earth(p.S)], [ALL, ALL, "MEC", [121, "right"]], "MMS and the formation are MEC's");
    ok(p.S.mms.p.every(q => q.every(Number.isFinite)) && sourceAt(p.S, 7200 + 19 * 3600) === "MEC" && sourceAt(p.S, 7200 + 21 * 3600) === null, "the orbit's line ends where the positions do");
    eq([p.mec1, p.rest, p.asks.includes("ssc:mms1")], ["ok", "ok", false], "the data list, and SSCWeb not asked for MMS");
  });
  await part("MEC's positions end before the moment", async () => {
    const p = await open({ mec: { all: { fill: (t) => t >= AT - 36 * HOUR, rows: (t) => t < AT - 12 * HOUR } } });
    eq([drawn(p.words()), sourceAt(p.S, 7200), earth(p.S)], [ALL, "SSCWeb", [121, "right"]], "MMS is SSCWeb's");
    eq([p.mec1, p.rest, p.ssc], ["none", "none", "ok"], "the data list");
    const own = (await open({ mec: { all: 503 }, ssc: "empty" })).S.frames;
    eq([p.S.frames.geo[60], p.S.frames.t[60]], [own.geo[own.t.indexOf(7200)], 7200], "the Earth's turn is that of the minute, not of SSCWeb's row 30 s beside it");
    for (const r of ["leo", "l1", "moon"]) eq(p.words(7200, r).filter(x => /^error/.test(x)), [], `the ${r} view draws`);
    const q = await open({ mec: { all: { fill: (t) => t >= AT - 36 * HOUR, rows: (t) => t < AT - 12 * HOUR } }, ssc: "empty" });
    eq([drawn(q.words()), q.S.mms.none, earth(q.S), q.ssc], [NONE, true, [121, "right"], "none"], "SSCWeb has none either: the view without MMS");
  });
  await part("MEC's positions end within the time bar", async () => {
    const all = { fill: (t) => t >= AT + 10 * MIN }, p = await open({ mec: { all } });
    eq([drawn(p.words()), drawn(p.words(14000)), sourceAt(p.S, 7200)], [ALL, ALL, "SSCWeb"], "MMS is SSCWeb's");
    eq([p.S.ovalAt(AT).kpFrom, p.S.ovalAt(AT + 2 * HOUR).kpFrom], ["MEC", "assumed"], "Kp is MEC's still, for 90 minutes");
    const q = await open({ mec: { all: { rows: (t) => t < AT + 10 * MIN } }, ssc: 503 });
    eq([sourceAt(q.S, 7200), drawn(q.words()), drawn(q.words(14000)), earth(q.S), q.ssc], ["MEC", ALL, NONE, [121, "right"], "error"], "SSCWeb refuses: MEC's to its end and no MMS after it, and the Earth turns on");
    eq([q.S.ovalAt(AT).kpFrom, q.S.ovalAt(AT + 2 * HOUR).kpFrom], ["MEC", "assumed"], "and there too");
  });
  await part("MEC lacks hours about the start of the time bar", async () => {
    const all = { rows: (t) => t < AT - 5 * HOUR || t > AT - 1.5 * HOUR }, p = await open({ mec: { all } }), q = await open({ mec: { all }, ssc: 503 });
    eq([earth(p.S), sourceAt(p.S, 0), drawn(p.words(0))], [[121, "right"], "SSCWeb", ALL], "MMS is SSCWeb's");
    eq([earth(q.S), drawn(q.words(0)), drawn(q.words())], [[121, "right"], NONE, ALL], "SSCWeb refuses: no MMS in those hours, and the Earth turns");
  });
  await part("a hole in MEC, and SSCWeb refuses", async () => {   // (issue 12: MMS went on into it for 150 s, and the formation for 300)
    const gap = (from, to) => ({ mec: { all: { rows: (t) => t <= AT + from * MIN || t >= AT + to * MIN } }, ssc: 503 }), p = await open(gap(30, 150)), at = (q, min) => { const d = drawn(q.words(7200 + min * 60)); return [d.mms, d.formation].map(Number).join(""); };
    eq([0, 28, 30, 30.2, 32, 34, 90, 146, 149.8, 150, 155].map(m => at(p, m)), ["11", "11", "10", "00", "00", "00", "00", "00", "00", "11", "11"], "a hole of two hours: MMS to the row before it and from the row after it on, the formation to the last of its rows, one in four minutes");
    ok(p.view.regionsAt(7200 + 31 * 60).every(k => !/MMS/.test(k.name)) && p.view.regionsAt(7200 + 29.5 * 60).some(k => /MMS/.test(k.name)), "and no region is told for it there");
    const q = await open(gap(30, 34)); eq([30, 31, 32, 33, 34].map(m => at(q, m)[0]), ["1", "1", "1", "1", "1"], "three rows missing: MMS goes on");
    const r = await open(gap(30, 37)); eq([30, 31, 33, 36, 37].map(m => at(r, m)), ["11", "00", "00", "00", "11"], "six rows missing: no MMS, and no formation without it");
  });
  await part("before the first of MMS's positions and after the last", async () => {   // (issue 12: MMS was held there for 150 s, and the formation for 300)
    const p = await open({ mec: { all: { rows: (t) => t >= AT - 40 * MIN && t <= AT + 62 * MIN } }, ssc: 503 }), at = (min) => { const d = drawn(p.words(7200 + min * 60)); return [d.mms, d.formation].map(Number).join(""); };
    eq([-43, -42.4, -41, -40.02, -40, -39, 0, 56, 60, 61, 62, 62.02, 63, 64.4, 65].map(at), ["00", "00", "00", "00", "11", "11", "11", "11", "11", "10", "10", "00", "00", "00", "00"], "MMS from its first row to its last, the formation from the first to the last of its own, one in four minutes");
    const told = (min) => p.view.regionsAt(7200 + min * 60).some(k => /MMS/.test(k.name));
    eq([-42, -40.02, -40, 62, 62.02, 64].map(told), [false, false, true, true, false, false], "its region is told at the rows, and not beyond them");
    // the card of a right click, with its places and its footpoints: over MMS it is there at the last row, and gone a minute on
    const card = (min) => { p.words(7200 + min * 60); const c = p.cardOf("contextmenu", /MMS/); return c ? c.filter(l => /^GSE|^r/.test(l)).length > 0 : null; };
    eq([card(62), card(63), card(-41), card(-40)], [true, null, null, true], "nor its place, in the card of a right click");
    eq([at(62), at(63), at(62)], ["10", "00", "10"], "and going back it is there again");
  });
  await part("one of MMS2–4 is missing", async () => {
    for (const [what, m3] of [["refused", 503], ["without a row", { rows: () => false }], ["all fills", { fill: () => true }]]) {
      const p = await open({ mec: { 3: m3 } });
      eq([drawn(p.words()), sourceAt(p.S, 7200), p.S.mms.formation.t.length, p.mec1, p.rest], [ALONE, "MEC", 0, "ok", m3 === 503 ? "error" : "none"], `MMS3 ${what}: MMS and the IMF dial, no formation`);
      ok(!p.asks.includes("ssc:mms1"), `MMS3 ${what}: SSCWeb is not asked for it`);
    }
    const p = await open({ mec: { 3: { rows: (t) => t < AT + 30 * MIN } } });
    eq([drawn(p.words()), drawn(p.words(14000))], [ALL, ALONE], "MMS3 ends within the time bar: the formation ends there");
    const q = await open({ mec: { 3: { rows: (t) => t < AT + 31.5 * MIN } } }), F = q.S.mms.formation;
    ok(F.t.length > 50 && F.rel[3].every(r => Math.hypot(r[0], r[1] - 10, r[2]) < 0.1), `every formation is of one time, the last before MMS3's end too: ${JSON.stringify(F.rel[3][F.t.length - 1])} km`);
    for (const [what, rows, w] of [["begins a minute after the moment", (t) => t >= AT + MIN, null], ["has no row from 37 minutes before the moment to 41 after it", (t) => t <= AT - 37 * MIN || t >= AT + 41 * MIN, null], ["has a row every other minute", (t) => t % (2 * MIN) === 0, "12 km sep"]]) {
      const x = await open({ mec: { 3: { rows } } }), G = x.S.mms.formation, off = G.t.map((t, i) => [t, Math.hypot(G.rel[3][i][0], G.rel[3][i][1] - 10, G.rel[3][i][2])]).filter(y => y[1] > 0.1);
      eq([x.words().find(k => /km sep/.test(k)) || null, off.map(y => `${y[0]} s: ${y[1].toFixed(1)} km off`), G.t.length > 40], [w, [], true], `MMS3 ${what}: every formation is of one time`);
    }
  });
  await part("MEC refused, short, or one old row", async () => {
    const no = await open({ mec: { 1: 503 } }), short = await open({ mec: { 1: { cols: 16 } } }), old = await open({ mec: { 1: { rows: (t) => t === AT - 40 * HOUR } } });
    for (const [what, p, says] of [["refused", no, "error"], ["a column short", short, "error"], ["one row 40 h before", old, "none"]]) eq([drawn(p.words()), sourceAt(p.S, 7200), earth(p.S), p.mec1, p.ssc], [ALL, "SSCWeb", [121, "right"], says, "ok"], what);
    const one = await open({ piece: (k) => (k === 0 ? { cols: 5 } : {}) });
    eq([drawn(one.words()), sourceAt(one.S, 7200), sourceAt(one.S, 7200 - 42 * 3600)], [ALL, "MEC", null], "one of its four pieces short, far from the moment: that part of the line is missing");
    const alone = await open({ mec: { 1: { rows: (t) => t === AT } }, ssc: 503 });
    eq([drawn(alone.words()), earth(alone.S)], [NONE, [121, "right"]], "one row, at the moment, and SSCWeb refused");
  });
  await part("MEC refused, and SSCWeb has no MMS", async () => {
    const says = (p) => p.words().find(x => /positions/.test(x)) || null, th = (id) => (id === "themisa" ? [60000, 0, 0] : null);
    const p = await open({ mec: { all: 503 }, ssc: th });
    eq([drawn(p.words()), says(p), p.D.m.event.noMMS || false, p.S.lacks().mms, p.mec1, p.ssc], [NONE, "MMS's positions are missing: NASA's archives did not send them.", false, true, "error", "none"], "the view says so, and MMS's windows stay open to a click");
    const q = await open({ mec: { all: { rows: () => false } }, ssc: th });
    eq([drawn(q.words()), says(q), q.D.m.event.noMMS || false, q.S.lacks().mms, q.mec1, q.ssc], [NONE, null, true, false, "none", "none"], "neither has any: there was none, and nothing is missing");
  });
  await part("SSCWeb does not answer for MMS", async () => {
    const p = await open({ mec: { all: { rows: (t) => t < AT + 10 * MIN } }, ssc: "silent" });
    eq([drawn(p.words()), sourceAt(p.S, 7200), p.ssc, p.asks.filter(x => x === "ssc:mms1").length], [ALL, "MEC", "loading", 1], "MEC has the moment: the view opens with its positions, while SSCWeb is waited for");
    const q = await open({ mec: { all: { rows: () => false } }, ssc: "silent" });
    eq([drawn(q.words()), q.ssc, q.asks.filter(x => x === "ssc:mms1").length], [NONE, "loading", 1], "MEC has not: the view opens without MMS");
  });
  await part("the launch day of MMS", async () => {        // (MEC's rows of 2015-03-13 begin at 00:00, and have no position until 04:30:30)
    const day = Date.UTC(2015, 2, 13), up = day + 4.51 * HOUR, all = { rows: (t) => t >= day, fill: (t) => t < up }, ssc = (id, t) => (t < up ? null : MMS(id, t));
    const rest = (p) => { for (const r of ["leo", "l1", "moon"]) eq(p.words(7200, r).filter(x => /^error/.test(x)), [], `the ${r} view draws`); };
    const p = await open({ at: day + 6 * HOUR, mec: { all }, ssc });
    eq([drawn(p.words()), drawn(p.words(600)), earth(p.S)], [ALL, NONE, [121, "right"]], "at 06:00 MMS is drawn, at 04:10 it is not"); rest(p);
    const m = await open({ at: day + 6 * HOUR, mec: { all }, ssc: "empty" }), own = (await open({ at: day + 6 * HOUR, mec: { all: 503 }, ssc: "empty" })).S.frames, F = m.S.frames, i = F.t.indexOf(1800);
    eq([sourceAt(m.S, 7200), F.t[i], F.geo[i], F.sm[i]], ["MEC", 1800, own.geo[own.t.indexOf(1800)], own.sm[own.t.indexOf(1800)]], "at 04:30 the Earth's turn is that of the minute, not of MEC's first row a minute later");
    const q = await open({ at: day + 3 * HOUR, mec: { all }, ssc });
    eq([drawn(q.words()), earth(q.S)], [NONE, [121, "right"]], "at 03:00 the view draws without MMS"); rest(q);
  });
  await part("SSCWeb's own holes", async () => {
    const mec = { all: 503 }, bad = [[-1e31, -1e31, -1e31], [1e5, null, 0], [1e5, 0, 9e9]];
    const p = await open({ mec, ssc: (id, t) => { const k = Math.round((t - AT) / MIN); return k % 5 === 0 ? bad[Math.abs(k / 5) % 3] : MMS(id, t); } });
    eq([drawn(p.words()), sourceAt(p.S, 7200)], [ALL, "SSCWeb"], "a row without three coordinates is no row");
    ok(p.S.mms.p.every(q => q.every(Number.isFinite) && Math.abs(Math.hypot(...q) - 20.5) < 0.01), "every point of the orbit is MMS's");
    const late = await open({ mec, ssc: (id, t) => (t > AT + 19 * HOUR && t < AT + 29 * HOUR ? MMS(id, t) : null) });
    eq([drawn(late.words()), late.S.mms.none, earth(late.S), late.ssc], [NONE, true, [121, "right"], "none"], "positions that do not hold the moment are none");
    const th = await open({ ssc: (id, t) => (id === "themisa" ? (t < AT - HOUR ? [60000, 0, 0] : null) : id === "themisd" ? [60000, 10000, 0] : null) });
    eq(th.S.themis.map(x => x.id), ["D"], "THEMIS-A's end an hour before: only THEMIS-D stands on the view");
  });
  await part("the other craft stand where SSCWeb has them", async () => {
    const at = Date.UTC(2019, 4, 11, 12), start = at - 2 * HOUR, orb = kepler(RE + 230, 5.8 * RE, at - 80 * MIN), low = kepler(RE + 590, RE + 590, at);   // (a perigee at 230 km, 80 minutes before the moment)
    const p = await open({ at, mec: { all: { rows: () => false } }, ssc: (id, t) => (id === "rbspa" ? orb(t) : id === "rbspb" ? low(t) : null) });
    p.words();
    for (const [name, f] of [["RBSP-A", orb], ["RBSP-B", low]]) {
      const x = p.S.fleet.find(k => k.id === name).timeline, r = (s) => p.view.regionsAt(s).find(k => k.name === name).r * RE, far = (v, q) => Math.hypot(...[0, 1, 2].map(k => v[k] * RE - q[k]));
      const rows = []; for (let s = 14370; s >= 0; s -= 60) rows.push(s);   // (played backwards)
      ok(rows.every(s => { const i = x.t.indexOf(s); return i >= 0 && far(x.p[i], f(start + s * 1000)) < 0.001; }), `${name}: every row of the time bar is held, within a meter`);
      ok(rows.every(s => Math.abs(r(s) - Math.hypot(...f(start + s * 1000))) < 0.001), `${name}: at each it is drawn there`);
      ok(rows.every(s => Math.abs(r(s - 30) - Math.hypot(...f(start + (s - 30) * 1000))) < 6), `${name}: and within 6 km halfway between two`);
    }
  });
  await part("the other craft where SSCWeb has no position", async () => {
    const at0 = Date.UTC(2019, 4, 11, 12), mec = { all: { rows: () => false } }, slow = (t) => { const w = (t - AT) / (24 * HOUR) * 2 * Math.PI; return [10 * RE * Math.cos(w), 10 * RE * Math.sin(w), 0]; };
    // A: none from 20 to 140 minutes after the moment; D: none after the 60th; E: two rows running missing; Cluster-1: a row every 12 minutes, one missing; Cluster-2: from an hour before the moment on
    const m = (t) => (t - AT) / MIN, sats = { themisa: (t) => m(t) < 20 || m(t) > 140, themisd: (t) => m(t) <= 60, themise: (t) => m(t) < 30 || m(t) > 32, cluster1: (t) => { const k = Math.floor(m(t)); return k % 12 === 0 && k !== 36; }, cluster2: (t) => m(t) >= -60 };
    const p = await open({ at: at0, mec, ssc: (id, t) => (sats[id] && sats[id](t) ? slow(t) : null) });
    p.words();
    const at = (min) => p.view.regionsAt(7200 + min * 60).filter(k => /THEMIS|Cluster/.test(k.name)).map(k => (Math.abs(k.r - 10) < 0.02 ? "" : "off ") + k.name.replace(/THEMIS-|luster-/, "")).join(" "), all = "A D E C1 C2";
    eq([at(0), at(19.5), at(20), at(80), at(140), at(140.5)], [all, all, "D E C1 C2", "E C1 C2", "E C1 C2", "A E C1 C2"], "in a hole of two hours a craft is not drawn, at the rows on either side it is");
    eq([at(59.5), at(60), at(80), at(59.5)], ["D E C1 C2", "E C1 C2", "E C1 C2", "D E C1 C2"], "nor after its last row, and going back it is there again");
    eq([at(-59.5), at(-60), at(-80)], [all, "A D E C1", "A D E C1"], "nor before its first one");
    eq([at(31.5), at(36.5)], ["D E C1 C2", "D E C1 C2"], "two rows missing of one a minute, or one of one every 12 minutes, is no hole");
    const none = await open({ at: at0, mec, ssc: (id, t) => (id === "themisa" ? (Math.abs(m(t)) > 60 ? slow(t) : null) : id === "themisd" ? slow(t) : id === "ace" ? (Math.abs(m(t) - 0.5) === 60 ? slow(t) : null) : null) });
    eq([none.S.themis.map(x => x.id), none.S.fleet.map(x => x.id)], [["D"], []], "a hole over the moment: that craft is not on the view, also with only two rows two hours apart");
  });
  await part("THEMIS and ARTEMIS: the definitive file or the predicted one", async () => {
    // the predicted orbit is 11 R_E out, the definitive one 10
    const at = Date.UTC(2019, 4, 11, 12), gone = { themisa: () => false, themisd: (h) => Math.abs(h) < 1, themise: (h) => h > 1 && h < 2, artemisp1: (h) => h > 1.5, artemisp2: (h) => Math.abs(h) < 1 };
    const p = await open({ at, mec: { all: { rows: () => false } }, ssc: (id, t) => (/pred$/.test(id) ? (id === "artemisp2pred" ? null : [11 * RE, 0, 0]) : gone[id] && !gone[id]((t - at) / HOUR) ? [10 * RE, 0, 0] : null) });
    p.words();
    const from = (h) => p.view.regionsAt(7200 + h * 3600).filter(k => /THEMIS|ARTEMIS/.test(k.name)).map(k => `${k.name.slice(-2).replace("-", "")} ${k.r === 11 ? "predicted" : k.r === 10 ? "definitive" : k.r}`);
    eq(from(0), ["A definitive", "D predicted", "E definitive", "P1 predicted"], "whole: definitive; a hole over the moment, or an end before the time bar's: predicted; a hole and no prediction: not drawn");
    eq([from(-1.9), from(1.9)], [["A definitive", "D predicted", "E definitive", "P1 predicted"], ["A definitive", "D predicted", "P1 predicted"]], "one file for the whole time bar, and in a hole away from the moment the craft is not drawn");
    // (all four at one place each: a card at a time, by its name)
    const says = async (id, name) => { const one = await open({ at, mec: { all: { rows: () => false } }, ssc: (k, t) => (k.replace("pred", "") === id && (/pred$/.test(k) || gone[id]((t - at) / HOUR) || id === "themisa") ? [(/pred$/.test(k) ? 11 : 10) * RE, 0, 0] : null) }); one.words(); return (one.cardOf("contextmenu", new RegExp(name)) || ["no card"]).filter(l => /redicted|no card/.test(l)); };
    eq([await says("themisa", "THEMIS-A"), await says("themisd", "THEMIS-D"), await says("artemisp1", "ARTEMIS-P1")], [[], ["Predicted orbit (SSCWeb)."], ["Predicted orbit (SSCWeb)."]], "a right click says it where the orbit is the predicted one, and only there");
    const q = await open({ at, mec: { all: { rows: () => false } }, ssc: (id, t) => { const h = (t - at) / HOUR; return id === "themisa" && h < 1.5 ? [10 * RE, 0, 0] : id === "themisapred" && Math.abs(h) > 1 ? [11 * RE, 0, 0] : null; } });
    eq(q.S.themis.map(x => [x.id, x.pos[0]]), [["A", 10]], "a definitive file that ends before the time bar does, and a hole in the prediction over the moment: definitive");
    // The time bar goes two hours either side of the moment. A definitive file that holds it is taken, though it ends within the hours asked for beyond it.
    const held = { themisa: (h) => h < 2.05, themisd: (h) => h < 1.95, themise: (h) => h > -2.05, artemisp1: (h) => h < 3, artemisp2: (h) => h > -1.95 };
    const e = await open({ at, mec: { all: { rows: () => false } }, ssc: (id, t) => (/^themis.pred|^artemis..pred/.test(id) ? [11 * RE, 0, 0] : held[id] && held[id]((t - at) / HOUR) ? [10 * RE, 0, 0] : null) });
    const craft = [...e.S.themis, ...e.S.fleet.filter(f => f.cat === "artemis")], ends = (x) => [x.timeline.t[0], x.timeline.t.at(-1)].map(t => +((t - 7200) / 3600).toFixed(1));
    eq(craft.map(x => [x.id, x.pos[0], x.predicted, ...ends(x)]), [["A", 10, false, -5.2, 2], ["D", 11, true, -5.2, 5.2], ["E", 10, false, -2, 5.2], ["ARTEMIS-P1", 10, false, -5.2, 3], ["ARTEMIS-P2", 11, true, -5.2, 5.2]], "to the end of the time bar or past it: definitive, and to its own end alone; short of the bar at either end: predicted");
    eq([...e.S.themis.map(x => new Set(x.track.map(p => p[0])).size), e.S.themis[0].track.length < e.S.themis[1].track.length], [1, 1, 1, true], "the dashed orbit is of one file, and ends where that ends");
    e.words(); eq([-2, 0, 2].map(h => e.view.regionsAt(7200 + h * 3600).filter(k => /THEMIS|ARTEMIS/.test(k.name)).length), [5, 5, 5], "none of them is gone anywhere on the bar");
    // ARTEMIS's loop, 30 h about the Moon, slides back where the file ends: it stands about the Moon all the same
    const moonAt = (h) => [60 * RE * Math.cos(h * 0.0096), 60 * RE * Math.sin(h * 0.0096), 0], round = (h) => [2 * RE * Math.cos(h * 0.22), 2 * RE * Math.sin(h * 0.22), 0];
    const l = await open({ at, mec: { all: { rows: () => false } }, ssc: (id, t) => { const h = (t - at) / HOUR, m = moonAt(h); return id === "moon" ? m : id === "artemisp1" && h <= 12 ? m.map((x, k) => x + round(h)[k]) : null; } });
    const P1 = l.S.fleet.find(f => f.id === "ARTEMIS-P1"), T = l.S.fleet.find(f => f.cat === "moon").timeline, i = T.t.findIndex(t => t >= P1.anchor), m0 = i > 0 && T.p[i];   // (a row is a minute at most from it: 0.01 R_E)
    ok(P1.orbit.length > 100 && m0 && P1.orbit.every(p => Math.abs(Math.hypot(...p.map((x, k) => x - m0[k])) - 2) < 0.04), `ARTEMIS's loop is about the Moon where its file ends 12 h on: ${P1.orbit.length} points, anchor ${P1.anchor}`);
    // the loop as it is drawn (#12): `gone(id, h)`: no row at h hours from the moment
    const loops = async (gone) => { const p = await open({ at, mec: { all: { rows: () => false } }, ssc: (id, t) => { const h = (t - at) / HOUR, m = moonAt(h); return gone(id, h) ? null : id === "moon" ? m : id === "artemisp1" ? m.map((x, k) => x + round(h)[k]) : null; } }); return p; };
    const line = (p, h) => { const w = p.words(7200 + h * 3600, "moon"), s = p.lines().filter(([c]) => c === "rgba(197,156,255,0.45)").flatMap(x => x[1]).filter(q => q.length > 1); return [s.length, p.view.regionsAt(7200 + h * 3600).some(k => k.name === "ARTEMIS-P1"), w.some(x => /^error/.test(x)), s.flatMap(q => q.slice(1).map((b, i) => Math.hypot(b[0] - q[i][0], b[1] - q[i][1])))]; };
    const whole1 = await loops(() => false), base = line(whole1, 0), step = Math.max(...base[3]), at3 = (p, h) => { const [n, mark, error, d] = line(p, h); return [n, mark, error, Math.max(0, ...d) < 1.5 * step]; };
    eq([base.slice(0, 3), base[3].length > 400], [[1, true, false], true], "whole: one line");
    const own = await loops((id, h) => id === "artemisp1" && h > 6 && h < 9), moons = await loops((id, h) => id === "moon" && h > 6 && h < 9);
    eq([at3(own, 0), at3(moons, 0), at3(moons, 1.9)], [[2, true, false, true], [2, true, false, true], [2, true, false, true]], "a hole of three hours in its rows, or in the Moon's: two pieces, and no straight line between them");
    const none = await loops((id, h) => id === "moon" && h > 1 && h < 1.7), F = none.S.fleet.find(f => f.cat === "artemis").loop;
    eq([at3(none, 0)[0], at3(none, 0.99)[0], line(none, 1.4).slice(0, 3), at3(none, 1.8)[0]], [2, 2, [0, true, false], 2], "at a moment in the Moon's hole: the mark of ARTEMIS, and no loop about a Moon that is nowhere");
    ok(!F.t.some(t => t > 7200 + 1.01 * 3600 && t < 7200 + 1.69 * 3600) && F.p.every(q => Math.abs(Math.hypot(...q) - 2) < 1e-3), "the way about the Moon has rows only where the Moon has a position");
    const two = await loops((id, h) => id === "artemisp1" && ((h > 6 && h < 9 && Math.abs(h - 7.508) > 0.008) || (h > 14 && h < 18))), L2 = two.S.fleet.find(f => f.cat === "artemis").loop;
    eq([at3(two, 0), L2.t.filter(t => t > 7200 + 6.01 * 3600 && t < 7200 + 8.99 * 3600).length], [[4, true, false, true], 1], "two holes, and a single row within one of them: four pieces, of which one is that row");
    for (const [gone, what] of [[(h) => true, "no row of the Moon"], [(h) => Math.abs(h) < 0.5, "a hole of the Moon's over the moment loaded"]]) {
      const p = await loops((id, h) => (id === "moon" && gone(h)) || (id === "artemisp1" && h > 6 && h < 9)), [n, mark, error, d] = line(p, 0);
      eq([n, mark, error, d.length > 300, Math.max(...d) < 0.5], [2, true, false, true, true], `${what}: ARTEMIS's way about the Earth, not across a hole of its rows (the longest step ${Math.max(...d).toFixed(2)} px)`);
    }
    // a low craft with a few rows, too far around the Earth for a curve: no mark between them (js/scene-paths.js, wide)
    const day = Date.UTC(2026, 10, 9, 12), pass = kepler(6671, 6671, day), few = async (d) => { const p = await open({ at: day, mec: { all: { rows: () => false } }, ssc: (id, t) => (id === "tracers1" && Math.abs(Math.abs(t - day) - d * MIN) < MIN / 2 ? pass(t) : null) }); return p.S.fleet.map(f => f.id); };
    eq([await few(3.5), await few(5.5)], [["TRACERS-1"], []], "two rows 300 km up: seven minutes apart it stands between them, eleven minutes apart it does not");
  });
  console.log(`${passes} checks passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

#!/usr/bin/env node
/* An archive's answer that broke off (js/hso-live.js: toEnd, kept, shortNote), with made-up archives that cut theirs at every kind of place.
 *  - A cut answer is told from a whole one, what is missing is asked for, and the records drawn are the whole answer's, each once.
 *  - A gap in the data, and the end of a data set, are not called broken, and cost one request more in a visit at most. A steady data set costs none.
 *  - An archive's "no data" is not called broken, in whatever way it says it (NOAA/NCEI: without a byte).
 *  - What stays short is not kept, in memory or in the browser. The window, the view and a saved file say so, and nothing else says it.
 *  - A copy that a browser kept from before is looked at: a short one is made whole or thrown away.
 *  - THEMIS's flag of the energy sweep is not drawn: where it breaks off, its second copy is asked for, and the note speaks of the flag alone.
 *  - A data set that is refused outright is said like one that broke off, and marked in the data list. Nothing else is said of it.
 *  - Asked again, an answer goes on from where it broke off: a refusal takes nothing away that was there. The window's note has the button for it.
 *  - A file that comes takes the word of what its text answer lacks with it, also where pieces of that were refused while others were still on their way.
 *  - MMS's files of an old moment are asked for as files also where MEC did not answer or has nothing: a moment MEC has not reached is a recent one.
 *  - What came whole is there for the rest of the visit also where the browser's store never says that it has been written.
 *  - What was drawn in place of a refused data set stays until that one comes whole, or goes further.
 * No requests. Run: node tools/cut_answers_check.js [folder of another copy of the site] (its last part looks at the page of this folder, in headless Chrome)
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), zlib = require("zlib");
// (the timers run a hundred times as fast here and the clock does not, so the three requests a second to CDAWeb are lifted: tools/requests_check.js looks at those)
const root = path.resolve(process.argv[2] || path.join(__dirname, "..")), read = (n) => fs.readFileSync(path.join(root, `js/${n}.js`), "utf8"), scripts = (f) => ["omni", "igrf14", "hso-live"].map(n => new vm.Script(f(read(n)).replace("STARTS = 3,", "STARTS = 1e9,"), { filename: `${n}.js` })), src = scripts(t => t);
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const same = (got, want, what) => { const g = JSON.stringify(got), w = JSON.stringify(want); ok(g === w, `${what}: ${g.slice(0, 300)}, not ${w.slice(0, 300)}`); };
const HOUR = 3600e3, enc = new TextEncoder(), iso = (ms) => new Date(ms).toISOString();

// ───────────────────────── the archives ─────────────────────────
/** Data sets: a record every `step` s, `cols` values a record (`int`: the last one a 4-byte integer in the binary form; `dead`: no number in those from … to …; `one`, `zero`: that one's value), without the spans of `gaps`; `ends`: the archive's last moment. */
const SETS = {
  "WI_H0_MFI@0": { step: 60, cols: 3 }, WI_H1_SWE: { step: 100, cols: 8 },
  "RBSP-A_MAGNETOMETER_4SEC-GSE_EMFISIS-L3": { step: 4, cols: 5, int: true },
  "MMS1_FGM_SRVY_L2@0": { step: 0.5, cols: 5, zero: 4 }, "MMS2_FGM_SRVY_L2@0": { step: 0.5, cols: 5, zero: 4 },
  MMS1_MEC_SRVY_L2_EPHT89D: { step: 30, cols: 17 }, MMS2_MEC_SRVY_L2_EPHT89D: { step: 30, cols: 3 }, MMS3_MEC_SRVY_L2_EPHT89D: { step: 30, cols: 3 }, MMS4_MEC_SRVY_L2_EPHT89D: { step: 30, cols: 3 },
  OMNI_HRO_1MIN: { step: 60, cols: 7 }, m1m_dscovr: { step: 60, cols: 4, zero: 3 }, "mes-mag-orb01": { step: 1, cols: 3 }, noaa_goes16_magn_1m: { step: 60, cols: 7 },
  "MMS1_FPI_BRST_L2_DES-DIST": { step: 0.03, cols: 16448 }, "MMS1_FPI_BRST_L2_DES-MOMS": { step: 0.03, cols: 3 }, "MMS1_FGM_BRST_L2@0": { step: 0.0078125, cols: 4 },
  "THA_L2_MOM@0": { step: 60, cols: 5 }, "THA_L2_MOM@1": { step: 60, cols: 5 },
};
const value = (S, ms, c) => (S.dead && c >= S.dead[0] && c < S.dead[1] ? NaN : S.one === c ? 1 : S.zero === c || (S.int && c === S.cols - 1) ? 0 : +(12 + (Math.round(ms / 250) * 7 + c * 31) % 997 / 100).toFixed(2));
/** The times (ms) a data set has in [a, b), or, for an empty interval, CDAWeb's nearest record. */
function timesOf(id, a, b, nearest) {
  const S = SETS[id], w = S.step * 1000, out = [], has = (t) => (S.ends === undefined || t < S.ends) && (S.from === undefined || t >= S.from) && !(S.gaps || []).some(([p, q]) => t >= p && t < q);
  for (let k = Math.ceil(a / w - 1e-9); k * w < b - 1e-9; k++) if (has(k * w)) out.push(k * w);
  if (!out.length && nearest) for (let k = Math.ceil(a / w) - 1, n = 0; n < 1e5; k--, n++) if (has(k * w)) return [k * w];
  return out;
}
const NONE = '{"HAPI":"2.0","status":{"code":1201,"message":"OK - no data for time range"}}';
/** The whole answer to one address, as bytes, or null where there is no such archive. (Each is made once for the data set as it is.) */
const made = new Map();
function answerOf(url) {
  const k = `${url} ${JSON.stringify(SETS)}`;
  if (!made.has(k)) made.set(k, make(url));
  return made.get(k);
}
function make(url) {
  const u = new URL(url), latis = /\/latis\/dap\/(\w+)\.csv/.exec(u.pathname), id = latis ? latis[1] : u.searchParams.get("id");
  if (!SETS[id]) return null;
  const arg = (k) => Date.parse(/Z$/.test(u.searchParams.get(k)) ? u.searchParams.get(k) : `${u.searchParams.get(k)}Z`), a = arg(latis ? "time>" : "time.min"), b = arg(latis ? "time<" : "time.max");
  const S = SETS[id], cda = /cdaweb/.test(u.host), t = timesOf(id, a, b, S.nearest);
  if (!t.length) return enc.encode(S.blank ?? NONE);
  if (u.searchParams.get("format") === "binary") {
    const tl = 24, size = S.cols * 8 - (S.int ? 4 : 0), out = Buffer.alloc(t.length * (tl + size));
    t.forEach((ms, i) => {
      const o = i * (tl + size); out.write(iso(ms), o, "latin1");
      for (let c = 0; c < S.cols; c++) if (S.int && c === S.cols - 1) out.writeInt32LE(0, o + tl + c * 8); else out.writeDoubleLE(value(S, ms, c), o + tl + c * 8);
    });
    return new Uint8Array(out);
  }
  const end = cda ? "\r\n" : "\n", head = latis ? "time (yyyy-MM-dd'T'HH:mm:ss'Z'),a,b\n" : "";
  return enc.encode(head + t.map(ms => iso(ms) + "," + Array.from({ length: S.cols }, (_, c) => value(S, ms, c)).join(",")).join(end) + end);
}
/** SSCWeb's answer for some observatories. */
const sscOf = (url) => {
  const [, ids, a, b] = /locations\/([^/]+)\/([^,]+),([^/]+)\/gse/.exec(url), at = (s) => Date.parse(s.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, "$1-$2-$3T$4:$5:$6Z")), t = [];
  for (let ms = at(a); ms <= at(b); ms += 60e3) t.push(ms);
  const X = (k) => ["d", t.map((ms, i) => 50000 + k * 10 + i)], one = (id, k) => ["s", { Id: id, Coordinates: ["l", [["c", { X: X(k), Y: X(k + 1), Z: X(k + 2) }]]], Time: ["l", t.map(ms => ["g", iso(ms)])] }];
  return enc.encode(JSON.stringify(["r", { Result: ["x", { Data: ["l", ids.split(",").map(one)] }] }]));
};

/** A CDF of MMS1's field at these times: B (its first component `more` nT over the archive's text), |B| and the flag, uncompressed. */
function field4(t, more) {
  const n = t.length, S = SETS["MMS1_FGM_SRVY_L2@0"], vars = [["Epoch", 33, 1, (dv, o, i) => dv.setBigInt64(o, BigInt(t[i] - Date.UTC(2000, 0, 1, 12) + 69184) * 1000000n, true)],
    ["mms1_fgm_b_gse_srvy_l2", 45, 4, (dv, o, i, c) => dv.setFloat64(o, value(S, t[i], c) + (c ? 0 : more), true)], ["mms1_fgm_flag_srvy_l2", 45, 1, (dv, o) => dv.setFloat64(o, 0, true)]];
  const size = 200 + vars.reduce((s, v) => s + 400 + 60 + 12 + n * 8 * v[2], 0), dv = new DataView(new ArrayBuffer(size)), u64 = (o, x) => dv.setBigUint64(o, BigInt(x));
  dv.setUint32(0, 0xcdf30001); dv.setUint32(4, 0xffff); u64(20, 100); dv.setInt32(36, 6); dv.setInt32(40, 1); u64(136, size);   // little-endian, row-major; the global record at 100
  let o = 200, link = 120;
  for (const [name, type, elems, put] of vars) {
    const vxr = o + 400, vvr = vxr + 60; u64(link, o); link = o + 12;
    dv.setInt32(o + 20, type); dv.setInt32(o + 24, n - 1); u64(o + 28, vxr); dv.setInt32(o + 340, elems > 1 ? 1 : 0); dv.setInt32(o + 344, elems);
    for (let i = 0; i < name.length; i++) dv.setUint8(o + 84 + i, name.charCodeAt(i));
    dv.setInt32(vxr + 20, 1); dv.setInt32(vxr + 24, 1); dv.setInt32(vxr + 28, 0); dv.setInt32(vxr + 32, n - 1); u64(vxr + 36, vvr); dv.setInt32(vvr + 8, 7);
    for (let i = 0; i < n; i++) for (let c = 0; c < elems; c++) put(dv, vvr + 12 + (i * elems + c) * 8, i, c);
    o = vvr + 12 + n * 8 * elems;
  }
  return new Uint8Array(dv.buffer);
}

// ───────────────────────── the page ─────────────────────────
/** The page's own reader at `at`. cut(ask) says what is wrong with an answer, for ask = { id, url, n (this data set's how many-th request), body, tail (asked from a time other than
 *  the window's) }: a number of bytes that come, "refused", "silent", a Response, or nothing for a whole one. `kept`: what the browser holds, url → { body, at, whole }; undefined: no Cache Storage; `full`: it takes nothing more ("hangs": and never says so).
 *  feed(url, n): the answer of any other server. also(url): one that is asked before all of these. `run`: the page's scripts, where they are not as they stand. */
async function page(at, { cut = () => undefined, kept, full = false, now = false, cdas = null, clock = null, feed = null, also = null, run = src } = {}) {
  const log = [], count = {}, box = kept && new Map(Object.entries(kept)); let timer = 0;   // (the timer set last: how long the page waits for the request that follows)
  const fetch_ = async (url, init) => {
    const id = (/[?&]id=([^&]+)/.exec(url) || /\/dap\/(\w+)\.csv/.exec(url) || /(sscweb)/.exec(url) || /datasets\/([^/]+)\/data/.exec(url) || /(tmp\/[^/]+)/.exec(url) || [0, ""])[1], name = decodeURIComponent(id);
    const more = also && also(url); if (more) return more;
    if (feed && /services\.swpc|mars\.nasa|\/pub\/data\/mms/.test(url)) { const n = count[url] = (count[url] || 0) + 1; log.push({ id: "feed", url }); return feed(url, n); }
    if (!/hapi\/data|\/dap\/|sscweb|\/data\/|\/tmp\//.test(url)) return new Response("", { status: 404 });
    const n = count[name] = (count[name] || 0) + 1;
    if (/WS\/cdasr/.test(url) || /\/tmp\//.test(url)) { log.push({ id: name, url }); return cdas ? cdas(url, n) : new Response("", { status: 500 }); }
    const body = /sscweb/.test(url) ? sscOf(url) : answerOf(url);
    log.push({ id: name, url, wait: timer });
    if (!body) return new Response("", { status: 404 });
    const w = cut({ id: name, url, n, body, text: () => new TextDecoder().decode(body) });
    if (w === "refused") return new Response("Forbidden", { status: 403 });
    if (w === "silent") return new Promise((res, rej) => init && init.signal && init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))));
    if (w instanceof Response) return w;
    return new Response(w === undefined ? body : body.subarray(0, w));
  };
  const env = { document: { body: null }, location: { search: now ? "?t=now" : `?t=${at}`, hash: "" }, console: { warn() {}, log() {}, info() {} }, setTimeout: (f, ms, ...x) => { timer = ms; return setTimeout(f, (ms || 0) / 100, ...x); }, clearTimeout, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, requestIdleCallback: (f) => setTimeout(f, 0), performance, fetch: (u, i) => fetch_(String(u), i), addEventListener() {}, dispatchEvent: () => true, DecompressionStream,
    ...Object.fromEntries(["Event", "CustomEvent", "URL", "URLSearchParams", "Response", "Blob", "AbortController", "AbortSignal", "DOMException", "TextDecoder", "TextEncoder"].map(k => [k, globalThis[k]])) };
  if (clock) env.Date = class extends Date { constructor(...x) { if (x.length) super(...x); else super(clock.ms); } static now() { return clock.ms; } };
  if (box) env.caches = { open: async () => ({
    match: async (k) => { const v = box.get(String(k.url || k)); return v && new Response(v.body, { headers: { "x-kept": String(v.at), "x-len": String(v.body.length), ...(v.whole ? { "x-whole": "1" } : {}) } }); },
    put: async (k, r) => { if (full === "hangs") return new Promise(() => {}); if (full) throw new DOMException("full", "QuotaExceededError"); box.set(String(k), { at: +r.headers.get("x-kept"), whole: r.headers.get("x-whole") === "1", body: new Uint8Array(await r.arrayBuffer()) }); },
    delete: async (k) => box.delete(String(k.url || k)), keys: async () => [...box.keys()].map(url => ({ url })) }) };
  if (now) env.HSO_NOW = { at: clock.ms, wind: async () => ({ t: new Float32Array(0), cols: {} }), kp: async () => null, kpNow: () => null };
  env.window = env; vm.createContext(env); for (const s of run) s.runInContext(env);
  const S = env.HSO_SOURCE, asks = (id) => log.filter(l => l.id === id).map(l => l.url), waits = (id) => log.filter(l => l.id === id).map(l => l.wait);
  return { S, log, asks, waits, box, settle: () => new Promise(r => setTimeout(r, 30)) };
}
/** A window's B: its times, as "HH:MM:SS.mmm", and first component. */
const field = (r, T0) => (r.sv.fgm ? Array.from(r.sv.fgm.t, (s, i) => [iso(Math.round(T0 + s * 1000)).slice(11, 23), +r.sv.fgm.b[i * (r.sv.fgm.cols.b || 4)].toFixed(2)]) : []);
const rowsOf = (id, a, b) => timesOf(id, a, b).map(ms => [iso(ms).slice(11, 23), value(SETS[id], ms, 0)]);
const cdaURL = (id, params, a, b, more = "") => `https://cdaweb.gsfc.nasa.gov/hapi/data?id=${encodeURIComponent(id)}&parameters=${params}&time.min=${iso(a).replace(".000", "")}&time.max=${iso(b).replace(".000", "")}${more}`;

(async () => {
  const WAT = "2018-08-26T06:00:00Z", WT0 = Date.parse(WAT) - 2 * HOUR, WA = WT0 - 60e3, WB = WT0 + 4 * HOUR + 60e3, W = "WI_H0_MFI@0", WALL = rowsOf(W, WA, WB);   // the window: ±2 h and a minute
  /** Wind's window with one data set's answers cut. */
  const wind = async (cut, o = {}) => { const p = await page(WAT, { cut: (q) => (q.id === W ? cut(q) : undefined), ...o }), r = await p.S.mission("wind"); return { ...p, r, rows: field(r, WT0), said: p.S.short("wind"), n: p.asks(W).length }; };
  const nth = (n, f) => (q) => (q.n === n ? f(q) : undefined), lineEnd = (q, k) => { let e = 0; for (let i = 0; i < k; i++) e = q.body.indexOf(10, e) + 1; return e; };

  // ── a whole answer ──
  let w = await wind(() => undefined);
  same([w.rows, w.n, w.said], [WALL, 1, ""], "a whole answer: its rows, one request, nothing said");
  ok(w.S.tasks().every(([, s]) => s !== "short"), "…nor marked in the data list");

  // ── one cut, at every kind of place, then whole answers: every row, once, for one request more ──
  const PLACES = { "in the middle of a number": (q) => lineEnd(q, 100) + 27, "before a number's last digit": (q) => lineEnd(q, 101) - 3, "in a row's time": (q) => lineEnd(q, 100) + 9, "at a line's end": (q) => lineEnd(q, 100),
    "between the two characters of a line end": (q) => lineEnd(q, 100) - 1, "after the first row": (q) => lineEnd(q, 1), "in the second row": (q) => lineEnd(q, 1) + 30, "in the first row": () => 30, "before the first byte": () => 0,
    "in the last row": (q) => q.body.length - 5, "at the last row's start": (q) => lineEnd(q, 241) };
  for (const [name, at] of Object.entries(PLACES)) {
    w = await wind(nth(1, at));
    same([w.rows.length, JSON.stringify(w.rows) === JSON.stringify(WALL), w.n, w.said], [WALL.length, true, 2, ""], `cut ${name}`);
  }
  w = await wind(nth(1, PLACES["at a line's end"]));
  ok(/time\.min=2018-08-26T05:38:00\.000Z&time\.max=2018-08-26T08:01:00Z/.test(w.asks(W)[1]), `only what follows the last record is asked for: ${w.asks(W)[1]}`);
  // the status itself can be cut: it is not an error of the archive's
  const wasW = SETS[W]; SETS[W] = { ...wasW, ends: 0 };
  for (const at_ of [30, 60]) { w = await wind(nth(1, () => at_)); same([w.rows, w.n, w.said], [[], 2, ""], `cut inside the archive's "no data", before or after its code (${at_})`); }
  SETS[W] = wasW;

  // ── cut twice ──
  w = await wind((q) => (q.n === 1 ? lineEnd(q, 60) + 20 : q.n === 2 ? lineEnd(q, 50) : undefined));
  same([w.rows, w.n, w.said], [WALL, 3, ""], "cut twice, at different places");
  w = await wind((q) => (q.n < 4 ? lineEnd(q, 2) + 31 : undefined)); same([w.rows, w.n], [WALL, 4], "cut three times, each a row further");
  w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) : q.n === 2 ? lineEnd(q, 1) + 20 : undefined)); same([w.rows, w.n, w.said], [WALL, 3, ""], "cut at a line's end, and then in the next row");
  for (const [name, at_] of [["in its first row", 31], ["in its first row's time", 9], ["before its first byte", 0]]) {
    w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) : q.n === 2 ? at_ : undefined), { kept: {} }); await w.settle();
    same([w.rows.length, JSON.stringify(w.rows) === JSON.stringify(WALL), w.n, w.said, [...w.box].filter(([k]) => k.includes("WI_H0_MFI")).map(([, v]) => v.body.length)], [WALL.length, true, 3, "", [answerOf(cdaURL(W, "BGSE", WA, WB)).length]], `cut at a line's end, and the second answer ${name}`);
  }
  w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) : 31)); same([w.rows.length, w.n, w.said], [100, 5, "CDAWeb did not say whether WI_H0_MFI has data from 05:38 to 08:01 UT."], "…and every later one: it is not known whether there is more, and that is said");
  w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) : q.n === 2 ? lineEnd(q, 1) + 31 : q.n === 3 ? lineEnd(q, 1) : undefined)); same([w.rows, w.n, w.said], [WALL, 4, ""], "half a row after the last one says that there is more, whatever comes next");
  w = await wind((q) => { const i = q.text().indexOf("2018-08-26T05:38"); return i < 0 ? undefined : i + 31; });   // whoever asks for this row gets half of it
  same([w.rows, w.n], [WALL.filter(([t]) => t < "05:38"), 5], "cut each time in the same row: no half row is drawn, and it is not asked for forever");
  same(w.said, "WI_H0_MFI data from 05:37 to 08:01 UT did not load: CDAWeb's answer broke off.", "…and the window says so");
  w = await wind((q) => { const i = q.text().indexOf("2018-08-26T05:38"); return i < 0 ? undefined : i; });
  same([w.rows.length, w.n, w.said], [WALL.filter(([t]) => t < "05:38").length, 2, ""], "two answers that end alike, at a line's end: the data's end");

  // ── a cut one, and then none ──
  for (const [how, sure] of [["refused", false], ["silent", false]]) {
    w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) : how));
    same([w.rows.length, w.said], [100, "CDAWeb did not say whether WI_H0_MFI has data from 05:38 to 08:01 UT."], `cut at a line's end, then ${how}`);
    w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) + 27 : how));
    same([w.rows.length, w.said], [100, "WI_H0_MFI data from 05:38 to 08:01 UT did not load: CDAWeb's answer broke off."], `cut in a number, then ${how}`);
    ok(w.S.tasks().some(([k, s]) => /^Wind/.test(k) && s === "short"), "…and the data list marks it");
  }
  w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) : Response.json({ HAPI: "2.0", status: { code: 1500, message: "Internal server error" } })));
  same([w.rows.length, w.said], [100, "CDAWeb did not say whether WI_H0_MFI has data from 05:38 to 08:01 UT."], "cut, then the archive's own error");

  // ── gaps and the end of a data set ──
  const day = (hm) => Date.parse(`2018-08-26T${hm}:00Z`);
  for (const [name, S, n] of [["a gap in the middle", { gaps: [[day("05:00"), day("06:00")]] }, 1], ["a gap at the end", { gaps: [[day("06:30"), day("09:00")]] }, 2], ["the end of the data set", { ends: day("05:10") }, 2],
    ["one record in the window", { from: day("05:00"), ends: day("05:01") }, 2], ["nothing", { ends: 0 }, 1], ["nothing, and the nearest record from before", { ends: day("03:00"), nearest: true }, 1], ["nothing, said with a blank", { ends: 0, blank: "\n" }, 1]]) {
    SETS[W] = { ...wasW, ...S }; w = await wind(() => undefined);
    same([w.rows, w.n, w.said], [rowsOf(W, WA, WB), n, ""], `${name}: as it is`);
  }
  // …and a gap whose second answer broke off is a gap still
  SETS[W] = { ...wasW, gaps: [[day("06:30"), day("09:00")]] };
  for (const [name, at_] of [["nothing", 0], ["half a row", 31]]) { w = await wind(nth(2, () => at_)); same([w.rows, w.n, w.said], [rowsOf(W, WA, WB), 3, ""], `a gap at the end, and ${name} came of the second answer: as it is`); }
  // …once in a visit: the window dropped and asked for again
  SETS[W] = { ...wasW, ends: day("05:10") }; w = await wind(() => undefined);
  w.S.forget("wind"); let again = await w.S.mission("wind"); same([field(again, WT0).length, w.asks(W).length], [rowsOf(W, WA, WB).length, 2], "what came whole is not asked for again in a visit, nor is the end of a data set");
  SETS[W] = wasW;
  // the present: its data end a while ago, and further on each time
  const NOW0 = Date.parse("2026-11-20T12:00:30Z"), clock = { ms: NOW0 }; SETS[W] = { ...wasW, ends: NOW0 - 25 * 60e3 };
  let p = await page("", { now: true, clock }); await p.S.mission("wind"); const n1 = p.asks(W).length;
  clock.ms += 120e3; SETS[W].ends += 120e3; p.S.forget("wind"); await p.S.mission("wind"); same([n1, p.asks(W).length, p.S.short("wind")], [2, 3, ""], "the present: asked once for what follows, not again every time");
  // …and cut at a row's end, past where the data ended when that was asked: they go on there by now
  { let cutNow = false; const from = clock.ms - 2 * HOUR; p = await page("", { now: true, clock, cut: (q) => (cutNow && q.id === W ? (cutNow = false, lineEnd(q, 100)) : undefined) }); const r1 = field(await p.S.mission("wind"), from).length;
    clock.ms += 600e3; SETS[W].ends += 600e3; cutNow = true; p.S.forget("wind"); const r2 = await p.S.mission("wind"), all = rowsOf(W, from - 60e3, clock.ms); same([r1, all.length, field(r2, from), p.S.short("wind")], [96, 106, all, ""], "…and an answer cut past the end that was found then: what follows is asked for again"); }
  SETS[W] = wasW;
  // …and DSCOVR, whose data at NOAA/NCEI ended long before
  const wasM = SETS.m1m_dscovr; SETS.m1m_dscovr = { ...wasM, ends: 0, blank: "" }; p = await page("", { now: true, clock });
  await p.S.mission("dscovr"); p.S.forget("dscovr"); await p.S.mission("dscovr"); same([p.asks("m1m_dscovr").length, p.S.short()], [2, ""], "the present, and NOAA/NCEI has nothing: one request each time, and nothing is called broken"); SETS.m1m_dscovr = wasM;

  // ── the browser's copies ──
  const url = cdaURL(W, "BGSE", WA, WB); let whole = answerOf(url);
  ok((await wind(() => undefined)).asks(W)[0] === url, "the address of these tests is the page's");
  const at = Date.now() - 864e5, cutAt = (k) => { let e = 0; for (let i = 0; i < k; i++) e = whole.indexOf(10, e) + 1; return e; };
  w = await wind(nth(1, (q) => lineEnd(q, 100) + 20), { kept: {} }); await w.settle();
  same([w.box.get(url).body.length, w.box.get(url).whole], [whole.length, true], "a mended answer is kept whole");
  w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) + 20 : "refused"), { kept: {} }); await w.settle(); ok(!w.box.has(url), "a short answer is not kept in the browser");
  w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) : "refused"), { kept: {} }); await w.settle(); ok(!w.box.has(url), "…nor one that nothing is known of");
  w = await wind(() => undefined, { kept: { [url]: { body: whole.subarray(0, cutAt(100)), at } } }); await w.settle();
  same([w.rows.length, w.n, w.box.get(url).body.length, w.box.get(url).whole, w.box.get(url).at], [WALL.length, 1, whole.length, true, at], "a short copy from before: made whole for one request, and kept until its own week is over");
  w = await wind(() => "refused", { kept: { [url]: { body: whole.subarray(0, cutAt(100) + 9), at } } }); await w.settle(); same([w.rows.length, w.box.has(url), !!w.said], [100, false, true], "…that cannot be made whole: thrown away, and said");
  w = await wind(() => undefined, { kept: { [url]: { body: whole, at } } }); await w.settle(); same([w.rows.length, w.n, w.box.get(url).whole], [WALL.length, 0, true], "a whole copy from before: no request");
  w = await wind(() => undefined, { kept: { [url]: { body: whole.subarray(0, cutAt(100)), at, whole: true } } }); same([w.rows.length, w.n], [100, 0], "a copy looked at before is not looked at again");
  // memory: opened again, a short window's data are asked for again
  w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) + 20 : q.n === 2 ? "refused" : undefined)); ok(w.said, "short at first"); w.S.forget("wind"); again = await w.S.mission("wind");
  same([field(again, WT0).length, w.S.short("wind")], [WALL.length, ""], "asked for again, and whole: nothing is said any more");
  // …from where they broke off: a refusal takes away neither what was there nor the word of what is missing
  w = await wind((q) => (q.n === 1 ? 0 : "refused")); w.S.forget("wind"); await w.S.mission("wind"); same([!!w.said, w.S.short("wind")], [true, w.said], "nothing had come at all, asked for again and refused: said as before");
  { let well = false; w = await page(WAT, { cut: (q) => (q.id !== "m1m_dscovr" || well ? undefined : q.n === 1 ? 20 : "refused") }); await w.S.mission("dscovr"); const said = w.S.short("dscovr");
    well = true; w.S.forget("dscovr"); again = await w.S.mission("dscovr"); same([!!said, field(again, WT0).length > 200, w.S.short("dscovr")], [true, true, ""], "NOAA/NCEI's answer cut in its first row, asked for again: its data, and not the blank that says it has none"); }
  for (const [name, more] of [["in a number", 20], ["at a line's end", 0]]) {
    let well = false; w = await wind((q) => (well ? undefined : q.n === 1 ? lineEnd(q, 100) + more : "refused")); w.S.forget("wind"); again = await w.S.mission("wind");
    same([field(again, WT0).length, w.S.short("wind"), w.asks(W).slice(1).every(u => /time\.min=2018-08-26T05:38:00/.test(u))], [100, w.said, true], `cut ${name}, asked for again and refused: as before`);
    well = true; const back = w.S.forget("wind"), none = w.S.short("wind"); if (back) back(); same([none, w.S.short("wind")], ["", w.said], "…the word of it can be put back");
    w.S.forget("wind"); again = await w.S.mission("wind"); same([JSON.stringify(field(again, WT0)) === JSON.stringify(WALL), w.S.short("wind")], [true, ""], "…and then answered: every row, once");
  }

  // ── what is said, and where ──
  w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) + 20 : "refused"));
  same([w.S.short("ace"), w.S.short("view"), w.S.short()], ["", "", w.said], "said of Wind's window, not of another's or the view's");
  same([w.S.short("wind", day("04:00"), day("05:30")), !!w.S.short("wind", day("05:30"), day("06:00"))], ["", true], "a file saved from before the cut lacks nothing");

  w = await page(WAT, { cut: (q) => (/^THA_L2_MOM/.test(q.id) ? (q.n === 1 ? lineEnd(q, q.id.endsWith("0") ? 100 : 110) + 20 : "refused") : undefined) }); await w.S.mission("tha");
  same(w.S.short("tha"), "THA_L2_MOM data from 05:38 to 08:01 UT did not load: CDAWeb's answer broke off.", "two parts of one data set, short over the same hours: one span");

  // ── THEMIS's flag of the energy sweep, which is not drawn, and MOM's data quality ──
  Object.assign(SETS, { "THA_L2_FGM@0": { step: 3, cols: 4 }, "THA_L2_ESA@3": { step: 3, cols: 40 }, "THA_L2_ESA@6": { step: 3, cols: 1, zero: 0 }, "THA_L2_MOM@3": { step: 3, cols: 1, zero: 0 }, "THA_L2_MOM@0": { step: 3, cols: 8, zero: 0 }, "THA_L2_MOM@1": { step: 3, cols: 8, zero: 0 } });
  /** A window with what follows it, as hso.js joins it on. NONE: CDAWeb has no L2 file with ESA's energies here (tools/centertags_check.js has those with one). */
  const joined = async (r) => { r = { ...r, sv: { ...r.sv } }; for (let p = r.later; p;) { const { later, says, ...sets } = (await p) || {}; Object.assign(r, says); Object.assign(r.sv, sets); p = later; } return r; }, NONE = () => new Response("", { status: 404 });
  const tha = async (cuts_) => { const q = await page(WAT, { cdas: NONE, cut: (x) => cuts_[x.id] && cuts_[x.id](x) }), r = await joined(await q.S.mission("tha")); return { ...q, r, got: [r.sv.esp ? r.sv.esp.tabled.reduce((s, x) => s + x, 0) : 0, r.banner, r.again, q.S.short("tha")] }; };
  const FLAG = "THA_L2_ESA@6", COPY = "THA_L2_MOM@3", half = (q) => (q.n === 1 ? lineEnd(q, 2400) + 9 : "refused"), ALL = 4840;
  same((await tha({})).got, [ALL, null, false, ""], "THEMIS-A, every answer whole");
  same((await tha({ [FLAG]: nth(1, (q) => lineEnd(q, 2400) + 9) })).got, [ALL, null, false, ""], "the flag cut once: mended");
  for (const [name, f] of [["stays short", half], ["comes without a byte each time", () => 0]]) { w = await tha({ [FLAG]: f }); same([w.got, w.asks(COPY).length], [[ALL, null, false, ""], 1], `the flag ${name}: its second copy is asked for, and nothing is said`); }
  w = await tha({ [FLAG]: half, [COPY]: half });
  same(w.got, [0, "CDAWeb's answer with the flag of ESA's energy sweep broke off. The electron spectrogram is left out. The energies of these samples are not known.", true, ""], "both copies stay short: the note says so, and not that ESA's data did not load");
  w = await tha({ [FLAG]: half, [COPY]: () => "refused" }); ok(/^CDAWeb's answer with the flag/.test(w.r.banner) && w.r.again, `the flag stays short, and its copy is refused: ${w.r.banner}`);
  w = await tha({ [FLAG]: () => "refused", [COPY]: () => "refused" }); ok(/^CDAWeb did not answer the request for the flag/.test(w.r.banner) && w.r.again, `both refused: ${w.r.banner}`);
  w = await tha({ "THA_L2_MOM@1": half });
  same(w.got, [ALL, `MOM's data quality did not come for 2322 of 4801 electron samples. The quality marks ESA's low-energy sweep. These samples are drawn as if that sweep was not used.`, false, "THA_L2_MOM data from 05:58 to 08:01 UT did not load: CDAWeb's answer broke off."], "the electron moments stay short: it is not the archive that does not say");

  // …the same for the ions. In the solar wind's sweep they have 16 channels, which that sweep alone has: they need the flag, as every electron sample does
  const ION = "THA_L2_ESA@2", ions = async (cuts_) => { const x = await tha(cuts_); return [x.r.sv.isp ? x.r.sv.isp.tabled.reduce((n, v) => n + v, 0) : 0, x.got[0], ...x.got.slice(1)]; };
  SETS[ION] = { step: 3, cols: 40 }; same(await ions({}), [ALL, ALL, null, false, ""], "THEMIS-A's ions, every answer whole");
  same(await ions({ "THA_L2_MOM@0": half }), [ALL, ALL, `MOM's data quality did not come for 2322 of 4801 ion samples. The quality marks ESA's low-energy sweep. These samples are drawn as if that sweep was not used.`, false, "THA_L2_MOM data from 05:58 to 08:01 UT did not load: CDAWeb's answer broke off."], "the ion moments stay short");
  { const was_ = [FLAG, COPY].map(id => SETS[id]); SETS[ION] = { step: 3, cols: 40, dead: [18, 34] }; for (const id of [FLAG, COPY]) SETS[id] = { step: 3, cols: 1, one: 0 };
    same((await ions({}))[0], ALL, "in the solar wind's sweep, every answer whole");
    for (const [name, f, why] of [["stay short", half, "CDAWeb's answer with the flag of ESA's energy sweep broke off."], ["are refused", () => "refused", "CDAWeb did not answer the request for the flag of ESA's energy sweep."]])
      same(await ions({ [FLAG]: f, [COPY]: f }), [0, 0, `${why} The ion and electron spectrograms are left out. The energies of these samples are not known.`, true, ""], `…both copies of the flag ${name}`);
    [FLAG, COPY].forEach((id, i) => { SETS[id] = was_[i]; }); delete SETS[ION]; }

  // …and its plasma, where every answer broke off before its first record: that is not the archive's word that it has none
  const PLASMA = ["THA_L2_ESA@2", "THA_L2_ESA@3", "THA_L2_MOM@0", "THA_L2_MOM@1"], CAME = "No THEMIS-A plasma data came for this window.", HAS = /^CDAWeb has no THEMIS-A plasma data in this window \(no MOM, ESA or GMOM records\)\./;
  Object.assign(SETS, { "THA_L2_ESA@2": { step: 3, cols: 40 }, "THA_L2_FIT@1": { step: 3, cols: 3 } });
  const none_ = (ids, how) => Object.fromEntries(ids.map(id => [id, (q) => (q.n === 1 ? how : "refused")])), void_ = (ids) => ids.forEach(id => { SETS[id] = { ...SETS[id], ends: 0 }; }), was = PLASMA.map(id => SETS[id]);
  for (const [name, how] of [["without a byte", 0], ["in the first record", 40]]) { w = await tha(none_(PLASMA, how)); same([w.got[1], w.got[3], w.r.sv.fgm.t.length > 4000], [CAME, "Some data did not load because CDAWeb's answers broke off: THA_L2_ESA from 03:59 to 08:01 UT, THA_L2_MOM from 03:59 to 08:01 UT.", true], `all of the plasma breaks off ${name}`); }
  w = await tha(none_(["THA_L2_MOM@0"], 0)); ok(/CDAWeb did not send MOM's ion moments; they are ESA reduced-mode moments here\./.test(w.r.notes) && w.r.sv.dis.t.length > 4000 && /^MOM's data quality did not come for the ion samples\./.test(w.r.banner), `MOM's ion moments break off: ${w.r.notes.slice(330)}`);
  void_(PLASMA); w = await tha({}); ok(HAS.test(w.r.banner) && !w.got[3], `where the archive says that it has none: ${w.r.banner}`);
  SETS["THA_L2_MOM@1"] = was[3]; w = await tha(none_(["THA_L2_MOM@1"], 0)); same(w.got.slice(1), [CAME, false, "THA_L2_MOM data from 03:59 to 08:01 UT did not load: CDAWeb's answer broke off."], "one set breaks off, and the archive has none of the others");
  for (const id of ["THA_L2_ESA@0", "THA_L2_GMOM@3"]) { SETS[id] = { step: 3, cols: 6 }; void_(["THA_L2_MOM@1"]); w = await tha({ [id]: () => 0 }); same([w.got[1], w.got[2], /^THA_L2_\w+ data from \d\d:\d\d to 08:0\d UT did not load: CDAWeb's answer broke off\.$/.test(w.got[3])], [CAME, false, true], `…and so for ${id}, asked for in place of them`); delete SETS[id]; }
  PLASMA.forEach((id, i) => { SETS[id] = was[i]; });

  // ── MMS's positions: what of them came short stands in the data list ──
  { const row = (q, re) => (q.S.tasks().find(([k]) => re.test(k)) || [])[1], M1 = "MMS1_MEC_SRVY_L2_EPHT89D";
    for (const [name, re, f, want] of [["MMS1's without a byte", /^MMS ephemeris/, (x) => (x.id === M1 ? 0 : undefined), [M1, true]], ["MMS3's cut inside", /^MMS2–4 positions/, (x) => (x.id === "MMS3_MEC_SRVY_L2_EPHT89D" ? (x.n === 1 ? 9000 : "refused") : undefined), ["MMS3_MEC_SRVY_L2_EPHT89D", true]]]) {
      const q = await page("2019-01-10T12:00:00Z", { cut: f }), P = await q.S.positions(); same([row(q, re), q.S.short("view"), P[1].computed], ["short", `The positions of MMS are SSCWeb's, because CDAWeb's answer for ${want[0]} broke off.`, want[1]], `positions, ${name}`); } }

  // ── asked again where the browser keeps nothing: what was drawn stays, whatever is refused ──
  /** Every array of a window's record sets, as text, and what is said. */
  const drawn = async (S, k) => { const r = await (/^\d$/.test(k) ? S.craft(+k) : S.mission(k)), bu = r.burst ? await r.burst : null, out = {};
    for (const [w0, L] of [["sv", r.sv], ["bu", bu]]) for (const [ds, s] of Object.entries(L || {})) for (const [c, a] of Object.entries(s)) if (ArrayBuffer.isView(a)) out[`${w0}.${ds}.${c}`] = Array.from(a).join();
    return { sets: out, note: [r.banner, S.short(k)].filter(Boolean).join(" "), n: Object.values(out).join().length }; };
  const differ = (p, q) => [...new Set([...Object.keys(p.sets), ...Object.keys(q.sets)])].filter(k => p.sets[k] !== q.sets[k]);
  const MATS = "2019-01-10T12:00:00Z";
  for (const [k, t, id, o] of [["wind", WAT, W, {}], ["tha", WAT, "THA_L2_ESA@2", {}], ["1", MATS, "MMS1_FGM_SRVY_L2@0", {}], ["wind", WAT, W, { kept: {}, full: true }], ["wind", WAT, W, { kept: {}, full: "hangs" }]]) {
    let state = "cut"; const named = `${k}${o.full ? ", with the browser's store full" : ""}`;
    const q = await page(t, { ...o, cut: (x) => (state === "refused" ? "refused" : state === "well" ? undefined : x.id === id && x.n > (k === "1" ? 7 : 0) ? (/time\.min=[^&]*\.\d{3}Z/.test(x.url) ? "refused" : 3000) : undefined) });
    const first = await drawn(q.S, k); await q.settle(); ok(/ did not load: CDAWeb's answer broke off\.$/.test(first.note) && Object.keys(first.sets).length > 5, `(${named}: one data set stays short: ${first.note})`);
    state = "refused"; q.S.forget(k); let next = await drawn(q.S, k); same([differ(first, next), next.note], [[], first.note], `${named}, asked again and all refused: every record stays, and the note`);
    state = "well"; const before = q.log.length; q.S.forget(k); next = await drawn(q.S, k); const asked = q.log.slice(before).filter(l => /hapi/.test(l.url) && SETS[l.id]).map(l => l.id);   // (this archive has no file service, and not every data set)
    ok(next.n > first.n && !next.note && asked.length && asked.every(x => x === id), `…and then answered: whole, and nothing else is asked for (${asked})`);
  }
  { const q = await page(WAT, {}); await q.S.mission("wind"); q.S.forget("wind"); await q.S.mission("wind"); same(q.log.length, 2, "whole answers, asked for again: no request"); }
  { let state = "cut"; const q = await page(WAT, { run: scripts(t => t.replace("HELD_MAX = 200e6", "HELD_MAX = 30e3")), cut: (x) => (state === "refused" ? "refused" : undefined) });   // (the window's two answers are 11 and 12 kB)
    await q.S.mission("wind"); const n = q.log.length; await q.S.mission("tha"); q.S.forget("wind"); await q.S.mission("wind"); ok(q.log.length > n && q.log.slice(-2).every(l => /^WI_/.test(l.id)), "past what is held, the oldest go first: asked for again"); }
  { const MARS = "https://mars.nasa.gov/rss/api/?feed=weather", q = await page(iso(Date.now() - 864e5), { feed: (u, n) => Response.json({ n }) }); same([(await q.S.json(MARS, "x")).n, (await q.S.json(MARS, "x")).n], [1, 2], "a feed whose reader looks after its age is not held"); }

  // ── the present, asked again every two minutes: a refusal, or an answer that stops earlier, takes nothing away. What comes whole replaces what was there ──
  { const at0 = NOW0, upTo = () => rowsOf(W, at0 - 2 * HOUR - 60e3, at0 + 2 * HOUR + 60e3), c1 = { ms: at0 }; let how = null; SETS[W] = { ...wasW, ends: at0 - 25 * 60e3 };
    const q = await page("", { now: true, clock: c1, cut: (x) => (x.id === W && how ? how(x) : undefined) }), T1 = at0 - 2 * HOUR, look = async () => { q.S.forget("wind"); const r = await q.S.mission("wind"); return [field(r, T1), q.S.short("wind")]; };
    const [r0, s0] = await look(), last = r0.length; same([r0, s0], [upTo(), ""], "the present: whole");
    const on = (min) => { c1.ms += min * 60e3; SETS[W].ends += min * 60e3; };
    on(2); how = () => "refused"; same(await look(), [r0, "WI_H0_MFI data from 11:35 to 12:02 UT did not load: CDAWeb did not deliver them."], "…refused: as it came last, and the note says since when");
    on(2); how = (x) => (/T09:59:30Z/.test(x.url) ? lineEnd(x, 50) + 20 : "refused"); same(await look(), [r0, "WI_H0_MFI data from 11:35 to 12:04 UT did not load: CDAWeb's answer broke off."], "…an answer that breaks off earlier than the last one went: as it came last");
    how = (x) => (/T09:59:30Z/.test(x.url) ? lineEnd(x, last + 2) + 20 : "refused"); same(await look(), [upTo().slice(0, last + 2), "WI_H0_MFI data from 11:37 to 12:04 UT did not load: CDAWeb's answer broke off."], "…one that goes further, and breaks off: its rows");
    on(2); how = () => "refused"; same(await look(), [upTo().slice(0, last + 2), "WI_H0_MFI data from 11:37 to 12:06 UT did not load: CDAWeb's answer broke off."], "…and refused again: the same rows, and the note goes on with the clock");
    on(2); how = null; same(await look(), [upTo(), ""], "…whole again: every row, and no note");
    SETS[W] = { ...wasW, ends: at0 - 90 * 60e3 }; same(await look(), [upTo(), ""], "…a whole answer with fewer rows is what there is now");
    SETS[W] = { ...wasW, ends: 0 }; same(await look(), [[], ""], "…and so is an empty one"); how = () => "refused"; same((await look())[0], [], "…after which a refusal brings nothing back");
    SETS[W] = wasW; }
  { const c1 = { ms: NOW0 }, T1 = NOW0 - 2 * HOUR; let bad = false; const recs = (m) => Array.from({ length: 24 }, (_, i) => ({ time_tag: iso(Math.floor(c1.ms / 300e3) * 300e3 - (24 - i) * 300e3).replace(".000Z", "Z"), flux: m + i, energy: "80-115 keV", satellite: 19 }));
    const q = await page("", { now: true, clock: c1, cut: (x) => (bad && x.id === "noaa_goes16_magn_1m" ? "refused" : undefined), feed: (u) => (bad ? new Response("", { status: 403 }) : /differential-protons/.test(u) ? Response.json(recs(1)) : Response.json([])) });
    SETS.noaa_goes16_magn_1m = { step: 60, cols: 7, ends: NOW0 - 9 * 60e3 }; const g16 = async () => { q.S.forget("g16"); const r = await q.S.mission("g16"); return [r.sv.fgm ? r.sv.fgm.t.length : 0, /noaa_goes16_magn_1m data from 11:51 to 12:02 UT did not load: LASP did not deliver them|^$/.test(q.S.short("g16")) || q.S.short("g16")]; }, g0 = await g16();
    const look = async () => { q.S.forget("g19"); const r = await q.S.mission("g19"); return [r.sv.gdpro ? r.sv.gdpro.t.length : 0, q.S.short("g19"), (q.S.tasks().find(([k]) => /differential protons/.test(k)) || [])[1]]; };
    const first = await look(); same(first, [24, "", "ok"], "SWPC's protons at the present"); c1.ms += 120e3; bad = true;
    same((await look()).map((x, i) => (i === 1 ? /^Some data did not load because NOAA SWPC did not deliver them: .*GOES primary differential-protons from 11:55:00 to 12:02:30 UT\.$/.test(x) || x : x)), [24, true, "short"], "…refused: as they came last, said and marked");
    ok(g0[0] > 100, "(LASP's field at the present)"); same(await g16(), g0, "…and LASP's field, refused"); SETS.noaa_goes16_magn_1m = { step: 60, cols: 7 }; }

  // ── a data set that is refused outright: said in the window and marked in the list, as one that broke off; what came is drawn ──
  { const NO = "did not load: CDAWeb did not deliver them.", mark = (q) => q.S.tasks().filter(([, s]) => s !== "ok" && s !== "loading").map(([k, s]) => `${k}: ${s}`);
    const look = async (k, t, cut, more = {}) => { const q = await page(t, { cut: (x) => cut(x), ...more }), r = await (/^\d$/.test(k) ? q.S.craft(+k) : q.S.mission(k)).catch((e) => ({ e: String(e.message), sv: {} })); return { ...q, r, said: q.S.short(k), marks: mark(q), n: (d) => (r.sv[d] ? r.sv[d].t.length : 0) }; };
    const no = (...ids) => (x) => (ids.includes(x.id) ? "refused" : undefined), put = (o) => { const was_ = Object.keys(o).map(id => [id, SETS[id]]); Object.assign(SETS, o); return () => was_.forEach(([id, v]) => { if (v) SETS[id] = v; else delete SETS[id]; }); };
    // Wind: two data sets in one row of the list, and the key parameters in place of one
    let q = await look("wind", WAT, no(W)); same([q.said, q.marks, q.n("fgm"), q.n("dis")], [`WI_H0_MFI data from 03:59 to 08:01 UT ${NO}`, ["Wind (L1): short"], 0, rowsOf("WI_H1_SWE", WA - 46e3, WB - 46e3).length], "Wind's field refused");
    q.S.forget("wind"); let back = put({ "WI_K0_MFI": { step: 60, cols: 3 } });
    q = await look("wind", WAT, no(W)); same([q.said, q.n("fgm")], [`WI_H0_MFI data from 03:59 to 08:01 UT ${NO} WI_K0_MFI is drawn in place of WI_H0_MFI.`, 242], "…with the key parameters in its place"); back();
    q = await look("wind", WAT, no(W, "WI_H1_SWE")); const NOTHING = (name) => [undefined, `No ${name} data came for this window.`, true];
    same([q.r.e, q.r.banner, q.r.empty, /^Some data did not load because CDAWeb did not deliver them: /.test(q.said) && ["WI_H0_MFI from 03:59 to 08:01 UT", "WI_H1_SWE from 03:58 to 08:00 UT"].every(x => q.said.includes(x)), q.marks], [...NOTHING("Wind"), true, ["Wind (L1): error"]], "both refused: the window opens without data, its note says why, and the list that it failed");
    back = put({ AC_H0_MFI: { step: 16, cols: 3, ends: 0 }, AC_H0_SWE: { step: 64, cols: 6, ends: 0 } }); q = await look("ace", WAT, () => "refused"); same([q.r.e, q.r.banner, q.r.empty, !!q.said], [...NOTHING("ACE"), true], "…and ACE's"); q = await look("ace", WAT, () => undefined); back(); same([q.r.e, q.r.banner, q.said], [undefined, "No ACE data for this window on CDAWeb.", ""], "…where the archive has none: that is said");
    { let shut = true; q = await page(WAT, { cut: (x) => (shut && x.id === W ? "refused" : undefined) }); await q.S.mission("wind"); shut = false; q.S.forget("wind"); const r = await q.S.mission("wind"); same([r.sv.fgm.t.length, q.S.short("wind"), q.asks(W).length, q.asks("WI_H1_SWE").length, mark(q)], [242, "", 2, 1, []], "asked again, and answered: whole, nothing said, and one request"); }
    // an error in place of the records, with the status of an answer; and an archive that turns the request down: that is its answer
    for (const [name, body] of [["a web page", "<!DOCTYPE html><html><body>Service interruption</body></html>"], ["HAPI's word that it failed", '{"HAPI":"2.0","status":{"code":1500,"message":"Internal server error"}}']]) {
      q = await look("wind", WAT, (x) => (x.id === W ? new Response(body) : undefined), { kept: {} }); same([q.said, [...q.box.keys()].filter(u => /MFI/.test(u)).length], [`WI_H0_MFI data from 03:59 to 08:01 UT ${NO}`, 0], `${name} in place of the field: refused, and not kept`); }
    back = put({ "mes-orb-orb": { step: 60, cols: 3 } }); q = await look("messenger", "2013-05-01T12:00:00Z", (x) => (x.id === "mes-mag-orb01" ? new Response("HAPI 1405: time outside valid range", { status: 400 }) : undefined));
    same([q.said, q.r.banner], ["", "No MAG data in this window: the PDS record has gaps where MAG was off."], "a time outside the data set: nothing is missing");
    q = await look("messenger", "2013-05-01T12:00:00Z", no("mes-mag-orb01")); same([q.said, q.r.banner, q.marks], ["mes-mag-orb01 data from 09:59 to 14:01 UT did not load: CDPP/AMDA did not deliver them.", null, ["MESSENGER MAG (MSO, 1 s): error"]], "refused: said, and not that there are none"); back();
    // THEMIS
    q = await look("tha", WAT, no("THA_L2_FGM@0")); same([q.said, q.marks, q.r.banner], [`THA_L2_FGM data from 03:59 to 08:01 UT ${NO}`, ["THEMIS-A FGM: short"], null], "THEMIS's field refused"); ok(q.S.tasks().length > 4 && q.r.sv.des.t.length > 4000, "…the others drawn");
    q = await look("tha", WAT, no("THA_L2_FIT@1")); same(q.said, `THA_L2_FIT data from 03:59 to 08:01 UT ${NO}`, "…its electric field");
    q = await look("tha", WAT, no(...PLASMA)); same([q.r.banner, q.said, q.r.again], [CAME, `Some data did not load because CDAWeb did not deliver them: THA_L2_ESA from 03:59 to 08:01 UT, THA_L2_MOM from 03:59 to 08:01 UT.`, true], "…all of its plasma: the reason stands once");
    q = await look("tha", WAT, no("THA_L2_MOM@1")); ok(/^THA_L2_MOM data .* did not deliver them\. The electron moments are from ESA's reduced mode, in place of MOM's\.$/.test(q.said) && q.n("des") > 4000, `…its electron moments: ${q.said}`);
    // OMNI's pair, over hours and over days; Van Allen Probes, whose window says why there can be no moments
    back = put({ OMNI_HRO2_1MIN: { step: 60, cols: 14 }, OMNI_HRO_1MIN: { step: 60, cols: 15 } });
    q = await look("omni", MATS, no("OMNI_HRO_1MIN")); same([q.said, q.n("omni") > 200], [`OMNI_HRO_1MIN data from 08:59 to 15:01 UT ${NO}`, true], "OMNI's HRO refused: HRO2's minutes are drawn");
    q = await look("omni", MATS, no("OMNI_HRO2_1MIN")); same([q.said, q.marks], [`OMNI_HRO2_1MIN data from 08:59 to 15:01 UT ${NO} OMNI_HRO_1MIN is drawn in place of OMNI_HRO2_1MIN.`, ["OMNI window: short"]], "HRO2 refused");
    q = await look("omni", MATS, no("OMNI_HRO2_1MIN", "OMNI_HRO_1MIN")); same([q.r.e, q.r.banner, q.r.empty, !!q.said, q.marks], [...NOTHING("OMNI"), true, ["OMNI window: error"]], "…both: the window opens without data, and says so");
    q = await look("idx", MATS, no("OMNI_HRO2_1MIN")); same([/^OMNI_HRO2_1MIN data .* did not deliver them\. OMNI_HRO_1MIN is drawn in place of OMNI_HRO2_1MIN\.$/.test(q.said) || q.said, q.marks], [true, ["Geomagnetic indices (OMNI): short"]], "the indices, HRO2 refused"); back();
    // a row of the indices for which OMNI has nothing is named; one that did not come is not said to be missing in OMNI
    back = put({ OMNI2_H0_MRG1HR: { step: 3600, cols: 2 }, OMNI_HRO2_1MIN: { step: 60, cols: 14, ends: 0 }, OMNI_HRO_1MIN: { step: 60, cols: 15, ends: 0 } }); q = await look("idx", MATS, () => undefined); same([q.said, q.r.banner], ["", "OMNI has no AE, AL, AU, SYM-H or Mach numbers here."], "OMNI has no minutes: the window says which indices are left out");
    q = await look("idx", MATS, no("OMNI_HRO2_1MIN", "OMNI_HRO_1MIN")); same([!!q.said, q.r.banner], [true, null], "OMNI's minutes refused: not that OMNI has none"); back();
    back = put({ OMNI_HRO2_1MIN: { step: 60, cols: 4 } }); q = await look("idx", MATS, () => undefined); same([q.said, / OMNI has no Dst or Kp here\.$/.test(q.r.banner) || q.r.banner], ["", true], "and OMNI2 without its hours"); back();
    const HOPE = "RBSPA_REL04_ECT-HOPE-MOM-L3@"; back = put({ [`${HOPE}0`]: { step: 23, cols: 6 }, [`${HOPE}1`]: { step: 23, cols: 6 } });
    q = await look("rbspa", WAT, no(`${HOPE}0`, `${HOPE}1`)); same([q.r.banner, q.said], [null, `RBSPA_REL04_ECT-HOPE-MOM-L3 data from 03:59 to 08:01 UT ${NO}`], "HOPE refused: not that the archive leaves its moments out");
    q = await look("rbspa", WAT, () => "refused"); same([q.r.banner, q.marks.length], ["No RBSP-A data came for this window.", 3], "every data set refused: not that CDAWeb has none"); back();
    q = await look("rbspa", WAT, no(`${HOPE}0`)); same([q.said, q.r.banner !== null], ["", true], "HOPE without data: the archive's word stands");
    // Geotail's window says two of its data sets in words of its own; Cluster's rows
    back = put({ GE_K0_MGF: { step: 64, cols: 3 }, GE_K0_CPI: { step: 48, cols: 9 }, GE_H0_CPI: { step: 48, cols: 5 }, C3_CP_FGM_SPIN: { step: 4, cols: 4 }, C3_PP_CIS: { step: 4, cols: 15 } });
    q = await look("geotail", "2008-02-14T06:00:00Z", no("GE_K0_CPI")); same([/^CDAWeb did not send CPI's key parameters/.test(q.r.banner), q.said, q.r.again, q.marks], [true, "", true, ["Geotail CPI plasma: error"]], "Geotail's key parameters refused: said once, with the button");
    q = await look("geotail", "2008-02-14T06:00:00Z", no("GE_K0_CPI", "GE_H0_CPI", "GE_K0_MGF")); same([q.r.banner, /GE_H0_CPI.*GE_K0_CPI|GE_K0_CPI.*GE_H0_CPI/.test(q.said) && /GE_K0_MGF/.test(q.said)], ["No Geotail data came for this window.", true], "…and nothing at all came");
    q = await look("c3", "2004-03-11T12:00:00Z", no("C3_CP_FGM_SPIN")); same([/C3_CP_FGM_SPIN data from 09:59 to 14:01 UT did not load: CDAWeb did not deliver them\./.test(q.said), q.marks.includes("Cluster-3 FGM: error"), q.n("dis") > 0], [true, true, true], "Cluster's field refused"); back();
    // TRACERS-2's current needs its position, which another archive has
    back = put({ "TS2_L2_MAG_BDC-16SPS@0": { step: 0.5, cols: 6 } });
    q = await look("ts2", "2025-10-15T12:00:00Z", (x) => (x.id === "sscweb" ? "refused" : undefined)); same([q.said, q.n("tsb") > 28000, q.n("jpar")], ["SSCWeb did not send TRACERS-2's position. The current j∥ is not drawn without it.", true, 0], "TRACERS-2's position refused: why its current is not drawn");
    q = await look("ts2", "2025-10-15T12:00:00Z", () => undefined); same([q.said, q.n("jpar") > 1000], ["", true], "…and answered"); back();
    // LASP's copy of GOES's own field ends in April 2025. Its error for a later time takes nothing away; before, it does
    back = put({ goesp_mag_p1m: { step: 60, cols: 4 }, goesp_part_flux_P5M: { step: 300, cols: 9 }, noaa_goes16_xrs_1m: { step: 60, cols: 6 } });
    const lasp = (x) => (x.id === "noaa_goes16_magn_1m" ? new Response("LaTiS Error: {\n  IOException: \"Server does not support Content-Length\"\n}\n", { status: 500 }) : undefined);
    q = await look("g16", "2026-02-11T06:00:00Z", lasp); same([q.said, q.marks, q.n("fgm") > 200], ["", ["GOES-16 magnetometer (NOAA L2): none"], true], "GOES in 2026, LASP's error in place of its own field: the feed, and nothing missing");
    q = await look("g16", WAT, lasp); same([q.said, q.marks, q.n("fgm") > 200], ["noaa_goes16_magn_1m data from 03:59 to 08:01 UT did not load: LASP did not deliver them. goesp_mag_p1m is drawn in place of noaa_goes16_magn_1m.", ["GOES-16 magnetometer (NOAA L2): error"], true], "…in 2018: said"); back();
    // MMS: a set, a piece of one, all of them; the tools' requests, which say it themselves
    const FG = "MMS1_FGM_SRVY_L2@0", DI = "MMS1_FPI_FAST_L2_DIS-MOMS", DE = "MMS1_FPI_FAST_L2_DES-MOMS"; back = put({ [DI]: { step: 4.5, cols: 38 }, [DE]: { step: 4.5, cols: 41 } });
    q = await look("1", MATS, no(DI)); same([q.r.e, q.said, q.marks, q.n("des") > 3000, q.n("fgm") > 28000], [undefined, `MMS1_FPI_FAST_L2_DIS-MOMS data from 09:59 to 14:01 UT ${NO}`, ["MMS1 FPI ions: error"], true, true], "MMS's ions refused: its field and electrons are drawn");
    { let shut = 503; q = await look("1", MATS, no(), { feed: () => new Response("", { status: shut }) }); const said = "The energy table of MMS1's FPI ions did not load. Their energies are those assumed for this date. The energy table of MMS1's FPI electrons did not load. Their energies are those assumed for this date.";
      same([[...q.said.matchAll(/The energy .*?date\./g)].map(String).sort().reverse().join(" "), q.n("dis") > 3000], [said, true], "the files with FPI's energy tables refused: which energies are drawn"); shut = 404; q.S.forget(1); await q.S.craft(1); same(q.S.short(1), "", "…asked again, and the archive has no such files: nothing is missing"); }
    q = await look("1", MATS, (x) => (x.id === FG && x.n <= 8 && /T11:\d\d:\d\dZ&time\.max/.test(x.url) ? "refused" : undefined)); ok(/^MMS1_FGM_SRVY_L2 data from 11:\d\d to 12:\d\d UT did not load: CDAWeb did not deliver them\.$/.test(q.said) && q.n("fgm") > 18000 && q.marks.includes("MMS1 FGM: short"), `two of the field's eight pieces: ${q.said} ${q.n("fgm")} ${q.marks}`);
    { let shut = true; q = await page(MATS, { cut: (x) => (shut && [FG, DI, DE].includes(x.id) ? "refused" : undefined) }); const r = await q.S.craft(1).catch((e) => ({ e })); shut = false;
      same([r.e, r.empty, [DI, DE, FG.slice(0, -2)].every(id => q.S.short(1).includes(`${id} from 09:59 to 14:01 UT`)), mark(q).length], [undefined, true, true, 3], "all refused: the window opens without data, and says what is missing");
      q.S.forget(1); same([(await q.S.craft(1)).sv.dis.t.length > 3000, q.S.short(1)], [true, ""], "…asked again, and answered"); }
    { const z = await page(MATS, { cdas: () => new Response("", { status: 503 }) }); await z.S.craft(1); await z.S.lazy(1, "edp"); await z.S.lazy(1, "hpO"); const said = z.S.short(1);
      same([["MMS1_EDP_FAST_L2_DCE", "MMS1_EDP_FAST_L2_SCPOT", "MMS1_HPCA_SRVY_L2_ION"].every(id => said.includes(`${id} from `)) || said, mark(z)], [true, ["MMS1 EDP electric field: short", "MMS1 HPCA O⁺ spectra (±1 h): short"]], "the electric field and the oxygen spectra refused: not that there are none"); }
    same([await q.S.hapi("MMS2_FGM_SRVY_L2@0", ["x"], Date.parse(MATS), Date.parse(MATS) + 60e3, "LMN").then(r => r.n), q.S.short()], [120, ""], "(a tool's request)"); q = await page(MATS, { cut: no("MMS2_FGM_SRVY_L2@0") });
    same([await q.S.hapi("MMS2_FGM_SRVY_L2@0", ["x"], Date.parse(MATS), Date.parse(MATS) + 60e3, "LMN").catch(() => "refused"), q.S.short(), mark(q)], ["refused", "", ["LMN: error"]], "a tool's request refused: an error to it, and no word in a window"); back(); }

  // ── another data set in place of one that was refused: it stays where that one breaks off on the next asking, and goes where it comes whole ──
  { const put = (o) => { const was_ = Object.keys(o).map(id => [id, SETS[id]]); Object.assign(SETS, o); return () => was_.forEach(([id, v]) => { if (v) SETS[id] = v; else delete SETS[id]; }); };
    const PA = "TS2_L3_ACE_PITCH-ANGLE-DIST", L2 = "TS2_L2_ACE_DEF", MA = "2017-06-22T12:00:00Z", S1 = "2026-05-01T12:00:00Z", TS = "2025-10-15T12:00:00Z";
    let back = put({ WI_K0_MFI: { step: 90, cols: 3 }, WI_K0_SWE: { step: 90, cols: 5 }, AC_H0_MFI: { step: 16, cols: 3 }, AC_K0_MFI: { step: 300, cols: 3 }, AC_H0_SWE: { step: 64, cols: 6 }, AC_K0_SWE: { step: 300, cols: 3 },
      DSCOVR_H0_MAG: { step: 10, cols: 3 }, DSCOVR_H1_FC: { step: 60, cols: 6 }, f1m_dscovr: { step: 60, cols: 7, zero: 0 }, "THA_L2_ESA@2": { step: 3, cols: 40 }, "THA_L2_ESA@3": { step: 3, cols: 40 }, "THA_L2_GMOM@2": { step: 3, cols: 48 }, "THA_L2_GMOM@3": { step: 3, cols: 46 },
      "MVN_INSITU_KP-4SEC": { step: 8, cols: 24 }, "MVN_MAG_L2-SUNSTATE-1SEC": { step: 1, cols: 6 }, OMNI_HRO2_1MIN: { step: 60, cols: 4 }, OMNI_HRO_1MIN: { step: 120, cols: 4 }, "sci_mag-l3_solar1": { step: 60, cols: 3 }, "mag-l3_solar1": { step: 90, cols: 3 },
      "IMAP_MAG_L2_NORM-GSE": { step: 4, cols: 4, zero: 3 }, "IMAP_IALIRT_L1_REALTIME@2": { step: 60, cols: 3 }, "IMAP_SWAPI_L3A_PROTON-SW": { step: 60, cols: 7, zero: 6 }, "IMAP_IALIRT_L1_REALTIME@3": { step: 60, cols: 3 }, goesp_mag_p1m: { step: 60, cols: 4 },
      [PA]: { step: 20, cols: 882 }, [L2]: { step: 20, cols: 1029 } });
    const CASES = [["wind", WAT, W, "WI_K0_MFI is drawn"], ["wind", WAT, "WI_H1_SWE", "WI_K0_SWE is drawn"], ["ace", WAT, "AC_H0_MFI", "AC_K0_MFI is drawn"], ["ace", WAT, "AC_H0_SWE", "AC_K0_SWE is drawn"], ["dscovr", WAT, "DSCOVR_H0_MAG", "m1m_dscovr is drawn"], ["dscovr", WAT, "DSCOVR_H1_FC", "f1m_dscovr is drawn"],
      ["tha", WAT, "THA_L2_MOM@0", "The ion moments are from ESA's reduced mode"], ["tha", WAT, "THA_L2_MOM@1", "The electron moments are from ESA's reduced mode"], ["tha", WAT, "THA_L2_ESA@2", "The ion spectrogram is from GMOM"], ["tha", WAT, "THA_L2_ESA@3", "The electron spectrogram is from GMOM"],
      ["maven", MA, "MVN_INSITU_KP-4SEC", ""], ["idx", WAT, "OMNI_HRO2_1MIN", "OMNI_HRO_1MIN is drawn"], ["solar1", S1, "sci_mag-l3_solar1", "mag-l3_solar1 is drawn"], ["imap", S1, "IMAP_MAG_L2_NORM-GSE", "The I-ALiRT field is drawn"], ["imap", S1, "IMAP_SWAPI_L3A_PROTON-SW", "I-ALiRT's SWAPI values are drawn"],
      ["g16", WAT, "noaa_goes16_magn_1m", "goesp_mag_p1m is drawn"], ["ts2", TS, PA, `${L2} is drawn`]];
    /** The window asked for once for each of `states`, with this data set refused, cut after a third of it, or well. */
    const asked = async (k, t, id, states, third = 1 / 3) => { const first = new Set(), out = []; let state; const q = await page(t, { cut: (x) => { if (x.id !== id || state === "well") return undefined; if (state === "refused" && !out.length) first.add(x.url); return state === "cut" && first.has(x.url) ? Math.floor(x.body.length * third) : "refused"; } });
      for (state of states) { q.S.forget(k); out.push(await drawn(q.S, k)); } return out; };
    const other = (p, q) => differ(p, q).filter(n => !/unsure|^sv\.(lpw|kp)/.test(n));   // (not what came of the data set itself: MOM's quality marks, MAVEN's other key parameters)
    for (const [k, t, id, said] of CASES) { const [r0, r1, r2, r3] = await asked(k, t, id, ["refused", "cut", "refused", "well"]), [w0] = await asked(k, t, id, ["well"]), drew = other(r0, w0).length;
      same([drew > 0, r0.note.includes(said), other(r0, r1), r1.note.includes(said) && /broke off/.test(r1.note), other(r0, r2), differ(r3, w0), r3.note], [true, true, [], true, [], [], w0.note], `${id} refused, then cut, refused and well: what stood in for it stays until it comes whole`); }
    // …and where it breaks off later than the other's data end, it is drawn; so it is where it had been drawn before
    SETS.WI_K0_MFI = { step: 90, cols: 3, ends: day("05:00") }; { const [r0, r1] = await asked("wind", WAT, W, ["refused", "cut"], 2 / 3), n = (r) => r.sets["sv.fgm.t"].split(",").length; same([n(r0) < 65, n(r1) > 150, /WI_K0_MFI/.test(r1.note)], [true, true, false], "a data set that breaks off, and goes further than what stood in for it: drawn"); }
    { const q = await page(WAT, { cut: (x) => (x.id === W ? (x.n === 1 ? 3000 : "refused") : undefined) }), a_ = await drawn(q.S, "wind"); q.S.forget("wind"); const b_ = await drawn(q.S, "wind"); same([differ(a_, b_), /WI_K0/.test(b_.note), q.asks("WI_K0_MFI").length], [[], false, 0], "one that broke off at first: as far as it goes, and no other is asked for"); }

    // ── whole answers, refused on the next asking: TRACERS's electrons, and those that the browser's store does not take for their size ──
    { let shut = false; const q = await page(TS, { cut: () => (shut ? "refused" : undefined) }), a_ = await drawn(q.S, "ts2"); shut = true; q.S.forget("ts2"); const b_ = await drawn(q.S, "ts2"); same([a_.n > 1e4 && !!a_.sets["sv.esp.spec"], differ(a_, b_), b_.note], [true, [], a_.note], "TRACERS's electrons, asked again and refused: they stay"); }
    { let shut = false; const q = await page(WAT, { kept: {}, run: scripts(t => t.replace("KEEP_ITEM = 60e6", "KEEP_ITEM = 5e3")), cut: () => (shut ? "refused" : undefined) }), a_ = await drawn(q.S, "wind"); await q.settle(); shut = true; q.S.forget("wind"); const b_ = await drawn(q.S, "wind").catch(() => ({ sets: {}, note: "no window" })); same([q.box.size, differ(a_, b_), b_.note], [0, [], ""], "answers too large for the browser's store: the page holds them"); }
    back();

    // ── the flag of ESA's energy sweep: what is known of a past moment stays known, and at the present it is known as far as it went ──
    { let how = "refused"; const q = await page(WAT, { cut: (x) => (x.id === FLAG ? how : undefined) }), a_ = await drawn(q.S, "tha"); how = "silent"; q.S.forget("tha"); const b_ = await drawn(q.S, "tha"); same([!!a_.sets["sv.esp.spec"], differ(a_, b_), b_.note, q.asks(FLAG).length], [true, [], "", 1], "the flag refused and its copy drawn by, then no answer: the spectrogram stays"); }
    { const c1 = { ms: NOW0 }, on = ["THA_L2_FGM@0", "THA_L2_FIT@1", "THA_L2_ESA@2", "THA_L2_ESA@3", FLAG, COPY, "THA_L2_MOM@0", "THA_L2_MOM@1"]; let how; const to = (ms) => on.forEach(id => { SETS[id] = { ...SETS[id], ends: ms }; }); to(NOW0 - 300e3);
      const q = await page("", { now: true, clock: c1, cdas: NONE, cut: (x) => ([FLAG, COPY].includes(x.id) ? how : undefined) }), drew = async () => { q.S.forget("tha"); const r = await joined(await q.S.mission("tha")); return [r.sv.esp ? r.sv.esp.tabled.reduce((n, x) => n + x, 0) : 0, r.banner, r.again]; }, a_ = await drew();
      c1.ms += 1200e3; to(NOW0 + 900e3); for (how of ["refused", "silent"]) { const b_ = await drew(); same([a_[0] > 2000, a_[1], b_[0] - a_[0], /did not answer the request for the flag of ESA's energy sweep\. 301 of \d+ electron samples are not drawn\./.test(b_[1]) || b_[1], b_[2]], [true, null, 99, true, true], `the present, and the flag ${how}: the samples it had are drawn, and the note says it of the others`); }
      on.forEach(id => { delete SETS[id].ends; }); }

    // ── a data set's description: an error with an answer's status is none ──
    back = put({ C3_CP_FGM_SPIN: { step: 4, cols: 4 }, C3_PP_CIS: { step: 4, cols: 15 }, "C3_CP_CIS-HIA_HS_1D_PEF": { step: 12, cols: 4 } });
    { let ill = true; const bins = { HAPI: "2.0", status: { code: 1200, message: "OK" }, parameters: [{ name: "Time" }, { name: "flux__C3_CP_CIS_HIA_HS_1D_PEF", bins: [{ centers: [40, 30, 20, 10] }] }] }, HIA = "C3_CP_CIS-HIA_HS_1D_PEF";
      const also = (url) => (/hapi\/info/.test(url) && url.includes(HIA) ? Response.json(ill ? { HAPI: "2.0", status: { code: 1500, message: "Internal server error" } } : bins) : undefined), CT = "2004-03-11T12:00:00Z";
      for (const kept of [undefined, {}]) { ill = true; const q = await page(CT, { also, kept }), a_ = await q.S.mission("c3"), said = q.S.short("c3"); await q.settle(); const n = kept ? [...q.box.keys()].filter(u => /info/.test(u)).length : 0; ill = false; q.S.forget("c3"); const b_ = await q.S.mission("c3");
        same([!!a_.sv.isp, said.includes(`${HIA} data from 09:59 to 14:01 UT did not load`), n, !!b_.sv.isp, q.S.short("c3")], [false, true, 0, true, ""], `Cluster's energies, an error in their place${kept ? ", with the browser's store" : ""}: said and not kept, and there on the next asking`); }
      // (at the present, what is missing ends with the present)
      ill = true; const q = await page("", { now: true, clock: { ms: NOW0 }, also }); await q.S.mission("c3"); ok(q.S.short("c3").includes(`${HIA} data from 09:59 to 12:00 UT did not load`), `…at the present: ${q.S.short("c3")}`); }
    back();

    // ── an archive's word that it has none is not said of what was refused, or broke off ──
    const cov = (url) => (/datasets\?/.test(url) ? Response.json({ DatasetDescription: [PA, L2, "TS2_L2_ACI_IPD", "TS2_L2_MAG_BDC-16SPS"].map(Id => ({ Id, TimeInterval: { Start: "2025-08-01T00:00:00Z", End: "2026-02-01T00:00:00Z" } })) }) : undefined);
    back = put({ [PA]: { step: 20, cols: 882, ends: 0 }, [L2]: { step: 20, cols: 1029, ends: 0 } });
    for (const [how, want] of [["refused", "No TRACERS-2 data came for this window."], [undefined, "TRACERS-2 recorded nothing in these four hours. Away from its regions of interest it often stops sampling."]]) { const q = await page(TS, { also: cov, cut: () => how }), r = await q.S.mission("ts2"); same([r.banner, !!q.S.short("ts2")], [want, !!how], `TRACERS-2, ${how ? "every request refused" : "and the archive has none"}`); } back();
    back = put({ GE_K0_MGF: { step: 64, cols: 3 }, GE_K0_CPI: { step: 48, cols: 9 }, GE_H0_CPI: { step: 48, cols: 5 } });
    for (const [name, at_] of [["before its first record", () => 0], ["halfway", (x) => (x.n === 1 ? lineEnd(x, 150) + 40 : "refused")]]) { const q = await page("2008-02-14T06:00:00Z", { cut: (x) => (x.id === "GE_H0_CPI" ? at_(x) : undefined) }), r = await q.S.mission("geotail");
      ok(/from the key parameters/.test(r.banner) && !/has (nothing|gaps|no velocity)/.test(r.banner + r.notes) && /^GE_H0_CPI data from .* broke off\.$/.test(q.S.short("geotail")), `Geotail's definitive file breaks off ${name}: ${r.banner} ${q.S.short("geotail")}`); } back();
    { back = put(Object.fromEntries(["C3_CP_FGM_SPIN", "C3_PP_CIS", "IMAP_MAG_L2_NORM-GSE", "IMAP_SWAPI_L3A_PROTON-SW", "sci_mag-l3_solar1", "mag-l3_solar1"].map(id => [id, { step: 60, cols: 7, ends: 0 }]))); const note = async (k, t, how) => { const q = await page(t, { cut: () => how }); return (await q.S.mission(k)).notes; }, off = async (k, t, re) => { const [a_, b_] = [await note(k, t, "refused"), await note(k, t)]; same([re.test(a_), re.test(b_)], [false, true], `${k}'s notes: that the archive has none, only where it says so`); };
      await off("imap", S1, /No IMAP data for this interval: CDAWeb's/); await off("solar1", S1, /No SOLAR-1 data for this interval: NOAA/); await off("c3", "2004-03-11T12:00:00Z", /from no CIS sensor/); back();
      const q = await page(WAT, { cut: (x) => (/^DSCOVR/.test(x.id) ? "refused" : undefined) }); back = put({ DSCOVR_H0_MAG: { step: 10, cols: 3 } }); const r = await q.S.mission("dscovr"); back(); ok(/Partly from NOAA/.test(r.notes) && !/where CDAWeb has none/.test(r.notes) && /where CDAWeb has none/.test(await note("dscovr", WAT)), `…DSCOVR's: ${r.notes}`); } }

  // ── the pieces of a long request, MMS's field by HAPI ──
  const F = "MMS1_FGM_SRVY_L2@0", MAT = "2019-01-10T12:00:00Z", MT0 = Date.parse(MAT) - 2 * HOUR, MALL = rowsOf(F, MT0 - 60e3, MT0 + 4 * HOUR + 60e3), MU = "MMS1_MEC_SRVY_L2_EPHT89D";
  const mms = async (cut) => { const q = await page(MAT, { cut }), r = await q.S.craft(1); return { ...q, r, rows: field(r, MT0) }; };
  let m = await mms(() => undefined); same([m.rows.length, m.asks(F).length], [MALL.length, 8], "MMS's field in eight pieces");
  let hit = null;
  m = await mms((q) => { if (q.id === F && q.n === 3) { hit = q.url; return 20000; } }); same([JSON.stringify(m.rows) === JSON.stringify(MALL), m.asks(F).length, m.S.short(1)], [true, 9, ""], "one piece cut");
  const T3 = /time\.min=([^&]+)&time\.max=([^&]+)/.exec(hit);
  m = await mms((q) => (q.id !== F || Date.parse(/time\.max=([^&]+)/.exec(q.url)[1]) !== Date.parse(T3[2]) ? undefined : q.n <= 8 ? 20000 : "refused"));
  ok(/^MMS1_FGM_SRVY_L2 data from 1\d:\d\d to 1\d:\d\d UT did not load: CDAWeb's answer broke off\.$/.test(m.S.short(1)) && !m.S.short(2) && !m.S.short("view"), `one piece short: ${m.S.short(1)}`);

  // ── MMS's positions: the view's ──
  m = await page(MAT, {}); let P = await m.S.positions(); const N = P[1].t.length;
  same([m.asks(MU).length, P[1].computed, N], [4, false, 86 * 120], "MEC in four pieces");
  m = await page(MAT, { cut: (q) => (q.id === MU && q.n === 3 ? 62000 : undefined) }); P = await m.S.positions();
  same([P[1].t.length, new Set(P[1].t).size, m.asks(MU).length, m.S.short()], [N, N, 5, ""], "one piece cut: every position, once");
  m = await page(MAT, { cut: (q) => (q.id === MU && q.n >= 3 ? 62000 - (q.n > 4 ? 61990 : 0) : undefined) }); P = await m.S.positions();
  same([P[1].computed, P[1].t[P[1].t.length - 1] >= 43 * 3600, m.S.short("view"), m.S.short(1)], [true, true, "The positions of MMS are SSCWeb's, because CDAWeb's answer for MMS1_MEC_SRVY_L2_EPHT89D broke off.", ""], "MEC that stays short: SSCWeb's positions, to the end, and the view says so");
  m = await page(MAT, { cut: (q) => (q.id === MU && q.n >= 3 ? 62000 - (q.n > 4 ? 61990 : 0) : q.id === "sscweb" ? "refused" : undefined) }); P = await m.S.positions();
  ok(!P[1].computed && P[1].t.length < N && /^Some data did not load| did not load: /.test(m.S.short("view")), `…and with SSCWeb refusing, what there is of MEC: ${m.S.short("view").slice(0, 120)}`);

  m = await page(MAT, { cut: (q) => (q.id === MU ? (q.n === 3 ? 62000 : q.n > 4 ? "silent" : undefined) : undefined) }); P = await m.S.positions();
  same([P[1].computed, m.waits(MU).slice(4)], [true, [10000]], "one piece cut, and then silence: the view asks once, for 10 s");
  w = await wind((q) => (q.n === 1 ? lineEnd(q, 100) : "silent")); same(w.waits(W).slice(1), [10000], "…and so does a window");

  // ── OMNI: the view's, and its window's ──
  Object.assign(SETS, { OMNI_HRO2_1MIN: { step: 60, cols: 14 } }); SETS.OMNI_HRO_1MIN.cols = 15;
  m = await page(MAT, { cut: (q) => (/^OMNI_HRO/.test(q.id) && q.n === 1 ? 3000 : undefined) }); let c = await m.S.load(); same([c.ctx.omni.t.length, m.S.short()], [362, ""], "the view's solar wind, cut");
  m = await page(MAT, { cut: (q) => (q.id === "OMNI_HRO_1MIN" ? (q.n === 1 ? 3000 : "refused") : undefined) }); c = await m.S.load();
  ok(/^OMNI_HRO_1MIN data from \d\d:\d\d to 15:01 UT did not load: CDAWeb's answer broke off\.$/.test(m.S.short("view")) && !m.S.short("omni"), `…that stays short: the view says it, the OMNI window does not (${m.S.short("view")})`);
  const omni = async (cut) => { const q = await page(MAT, { cut: (x) => (x.id === "OMNI_HRO2_1MIN" ? cut(x) : undefined) }), r = await q.S.mission("omni"); return { n: Object.values(r.sv)[0].t.length, said: q.S.short("omni") }; };
  const o0 = await omni(() => undefined), o1 = await omni(nth(1, () => 9000)), o2 = await omni((q) => (q.n === 1 ? 9000 : "refused"));
  same([o0.n > 300, o0.said, o1.n, o1.said, o2.n], [true, "", o0.n, "", o0.n], "OMNI's window, HRO2 cut: the same minutes");
  ok(/^OMNI_HRO2_1MIN data from \d\d:\d\d to 15:0\d UT did not load: CDAWeb's answer broke off\. OMNI_HRO_1MIN is drawn in place of OMNI_HRO2_1MIN\.$/.test(o2.said), `…and where it stays short, that HRO is drawn in its place (${o2.said})`);
  delete SETS.OMNI_HRO2_1MIN; SETS.OMNI_HRO_1MIN.cols = 7;

  // ── binary answers ──
  const R = "RBSP-A_MAGNETOMETER_4SEC-GSE_EMFISIS-L3", BALL = rowsOf(R, WA, WB + 1), REC = 24 + 36;
  const rbsp = async (cut) => { const q = await page(WAT, { cut: (x) => (x.id === R ? cut(x) : undefined) }), r = await q.S.mission("rbspa"); return { ...q, rows: field(r, WT0), n: q.asks(R).length }; };
  let b = await rbsp(() => undefined); same([JSON.stringify(b.rows) === JSON.stringify(BALL), b.n], [true, 1], "a whole binary answer");
  for (const [name, at_] of [["in a record", 1000 * REC + 40], ["in a record's time", 1000 * REC + 7], ["between two records", 1000 * REC], ["in the first record", 31], ["before the first byte", 0]]) {
    b = await rbsp(nth(1, () => at_)); same([JSON.stringify(b.rows) === JSON.stringify(BALL), b.n, b.S.short("rbspa")], [true, 2, ""], `binary, cut ${name}`);
  }
  b = await rbsp((q) => (q.n === 1 ? 1000 * REC : q.n === 2 ? 31 : undefined)); same([JSON.stringify(b.rows) === JSON.stringify(BALL), b.n, b.S.short("rbspa")], [true, 3, ""], "binary, cut between two records, and the second answer in its first");
  b = await rbsp((q) => (q.n === 1 ? 1000 * REC + 40 : "refused")); same([b.rows.length <= 1000, /^RBSP-A_MAGNETOMETER_4SEC-GSE_EMFISIS-L3 data from .* did not load: CDAWeb's answer broke off\.$/.test(b.S.short("rbspa"))], [true, true], "binary, cut in a record, then refused");
  SETS[R].gaps = [[day("05:00"), day("09:00")]]; b = await rbsp(() => undefined); same([b.rows.length, b.n, b.S.short("rbspa")], [rowsOf(R, WA, WB).length, 2, ""], "binary, a gap at the end"); delete SETS[R].gaps;
  // the electron distributions: a record cut in half is not drawn as one, and the next ask gets it
  const D = "MMS1_FPI_BRST_L2_DES-DIST", dist = await page(MAT, { cut: (q) => (q.id === D && q.n < 6 ? 131608 * (q.n === 1 ? 10 : 0) + 70000 : undefined) }), V = dist.S.vdf(1, "des");
  const first = await V.ensure(7200).then(() => "drawn", (e) => e.message); same([first, V.t.length, dist.S.short(1)], ["CDAWeb's answer for MMS1_FPI_BRST_L2_DES-DIST broke off", 0, ""], "distributions that stay short: an error, nothing drawn");
  await V.ensure(7200); same([V.t.length, new Set(V.t).size], [67, 67], "…and at the next ask they come");

  // ── the other archives that answer with rows ──
  for (const [key, id, host, atT, params] of [["dscovr", "m1m_dscovr", "NOAA/NCEI", WAT], ["messenger", "mes-mag-orb01", "CDPP/AMDA", "2013-05-01T12:00:00Z"], ["g16", "noaa_goes16_magn_1m", "LASP", WAT]]) {
    const T = Date.parse(atT) - 2 * HOUR, run = async (cut) => { const q = await page(atT, { cut: (x) => (x.id === id ? cut(x) : undefined) }), r = await q.S.mission(key); return { ...q, rows: field(r, T), n: q.asks(id).length, said: q.S.short(key) }; };
    const all = await run(() => undefined); ok(all.rows.length > 200 && all.n === 1 && !all.said, `${host}: a whole answer (${all.rows.length} rows, ${all.n} requests)`);
    for (const [name, at_] of [["in a number", (q) => lineEnd(q, 90) + 26], ["at a line's end", (q) => lineEnd(q, 90)]]) { const g = await run(nth(1, at_)); same([JSON.stringify(g.rows) === JSON.stringify(all.rows), g.n, g.said], [true, 2, ""], `${host}, cut ${name}`); }
    const g = await run((q) => (q.n === 1 ? lineEnd(q, 90) + 26 : "refused")); ok(g.rows.length < 95 && g.rows.length > 80 && g.said.startsWith(`${id} data from `) && g.said.endsWith(`did not load: ${host}'s answer broke off.`), `${host}, cut and then refused: ${g.said}`);
  }

  // "No data", as they say it: NOAA/NCEI without a byte, LASP with a heading and a blank line. A heading alone is a cut answer
  const other = async (key, id, S, cut) => { const was = SETS[id]; SETS[id] = { ...was, ...S }; const q = await page(WAT, { cut: (x) => (x.id === id && cut ? cut(x) : undefined) }), r = await q.S.mission(key), T = Date.parse(WAT) - 2 * HOUR; SETS[id] = was; return [field(r, T).length, q.asks(id).length, q.S.short(), q.S.tasks().filter(([, s]) => s === "short").length]; };
  same(await other("dscovr", "m1m_dscovr", { ends: 0, blank: "" }), [0, 1, "", 0], "NOAA/NCEI has nothing, and says it without a byte: one request, and nothing is called broken");
  const ended = await other("dscovr", "m1m_dscovr", { ends: day("05:10") }); same([ended[0] > 60, ...ended.slice(1)], [true, 2, "", 0], "…its data end in the window");
  same(await other("dscovr", "m1m_dscovr", { ends: day("05:10") }, nth(2, () => 0)), ended, "…and nothing follows, said without a byte");
  const g16 = await other("g16", "noaa_goes16_magn_1m", {});
  same(await other("g16", "noaa_goes16_magn_1m", {}, nth(1, (q) => lineEnd(q, 1))), [g16[0], 2, "", 0], "LASP, cut after its heading: every row, for one request more");
  same(await other("g16", "noaa_goes16_magn_1m", { ends: 0, blank: "time (seconds since 2000-01-01 12:00:00),a,b\n\n" }), [0, 1, "", 0], "LASP has nothing: one request");

  // ── answers that say themselves whether they are whole ──
  const RECENT = MAT; SETS[MU].ends = 0;                     // no MEC: the positions are SSCWeb's
  m = await page(RECENT, { cut: (q) => (q.id === "sscweb" && q.n === 1 ? 5000 : undefined), kept: {} }); P = await m.S.positions(); await m.settle();
  same([!!P[1] && P[1].t.length > 5000, m.asks("sscweb").length, [...m.box.keys()].filter(k => /sscweb/.test(k)).length], [true, 2, 1], "SSCWeb's JSON, cut: asked for once more, and kept");
  const sk = [...m.box.keys()].find(k => /sscweb/.test(k)), sb = m.box.get(sk).body;
  m = await page(RECENT, { cut: (q) => (q.id === "sscweb" ? 5000 : undefined), kept: {} }); P = await m.S.positions(); await m.settle();
  same([P[1] === null || P[1].t.length === 0 || !P[1].r.some(x => isFinite(x[0])), m.asks("sscweb").length, m.box.has(sk), m.S.tasks().some(([k, s]) => /SSCWeb/.test(k) && s === "error")], [true, 2, false, true], "…cut twice: failed, and not kept");
  m = await page(RECENT, { kept: { [sk]: { body: sb.subarray(0, 5000), at } } }); P = await m.S.positions(); await m.settle(); same([P[1].t.length > 5000, m.asks("sscweb").length, m.box.get(sk).body.length], [true, 1, sb.length], "a cut copy of it from before is thrown away and replaced");
  m = await page(RECENT, { kept: { [sk]: { body: sb, at } } }); P = await m.S.positions(); same([P[1].t.length > 5000, m.asks("sscweb").length], [true, 0], "a whole one is used");
  delete SETS[MU].ends;
  // a CDF: the service gives its length, and its own header does. Cut twice, HAPI's rows are drawn in its place
  const cdf = (n, squeezed) => { const u = Buffer.alloc(400); u.writeUInt32BE(0xcdf30001, 0); u.writeUInt32BE(squeezed ? 0xcccc0001 : 0xffff, 4); u.writeBigUInt64BE(60n, 20); u.writeBigUInt64BE(400n, 60 + 36); return new Uint8Array(u).subarray(0, n); };
  for (const [name, squeezed, says] of [["shorter than the service says", true, { Length: 400 }], ["shorter than its header says", false, {}]]) {
    const q = await page(MAT, { cdas: (u) => (/\/tmp\//.test(u) ? new Response(cdf(200, squeezed)) : /MMS1_FGM_SRVY_L2/.test(u) ? Response.json({ FileDescription: [{ Name: "https://cdaweb.gsfc.nasa.gov/tmp/fgm/a.cdf", ...says }] }) : new Response("", { status: 404 })) });
    const r = await q.S.craft(1); same([q.asks("tmp/fgm").length, field(r, MT0).length], [2, MALL.length], `a CDF ${name}`);
  }

  // HAPI's answer stays short while the service is still cutting the file: the file is waited for, and HAPI's short rows are used only without it
  const B4 = answerOf(cdaURL(F, "b", MT0 - 60e3, MT0 + 4 * HOUR + 60e3)), T4 = timesOf(F, MT0 - 60e3, MT0 + 4 * HOUR + 60e3), late = (ms) => async (u) => {
    if (/\/tmp\//.test(u)) return new Response(field4(T4, 100));
    if (!/MMS1_FGM_SRVY_L2/.test(u)) return new Response("", { status: 404 });
    await new Promise(r => setTimeout(r, ms)); return Response.json({ FileDescription: [{ Name: "https://cdaweb.gsfc.nasa.gov/tmp/fgm/b.cdf" }] });
  };
  for (const [name, ms, want] of [["comes", 150, [T4.length, 112, ""]], ["does not come in time", 6000, [null, null, "said"]]]) {
    const q = await page(MAT, { cdas: late(ms), cut: (x) => (x.id === F ? (x.n <= 8 ? (/T13:\d\d:\d\dZ&time\.max/.test(x.url) ? 20000 : undefined) : "refused") : undefined) }), r = await q.S.craft(1), rows = field(r, MT0), said = q.S.short(1);
    if (want[0]) same([rows.length, Math.floor(rows[0][1] / 100) * 100 + 12, said], want, `HAPI short, and a file that ${name}: the file's rows`);
    else ok(rows.length > 1000 && rows.length < T4.length && rows[0][1] < 100 && /^MMS1_FGM_SRVY_L2 data from 13:\d\d to 13:\d\d and from 13:\d\d to 14:\d\d UT did not load: CDAWeb's answer broke off\.$/.test(said), `HAPI short, and a file that ${name}: HAPI's rows, and said (${rows.length}, ${said})`);
  }
  ok(B4.length > 1e5, "(the made-up field)");
  // one of the eight pieces of the text answer is refused while others are still on their way, and then the file comes; or the file first, and then the refusal
  for (const [name, ms, when] of [["before the file", 150, 0], ["after it", 60, 200]]) {
    const q = await page(MAT, { cdas: late(ms), cut: (x) => (x.id !== F ? undefined : /time\.min=2019-01-10T11:\d\d/.test(x.url) ? new Promise(r => setTimeout(r, when)).then(() => new Response("Forbidden", { status: 403 })) : "silent") }), r = await q.S.craft(1), rows = field(r, MT0);
    await new Promise(r_ => setTimeout(r_, 350)); same([rows.length, rows[0][1] > 100, q.S.short(1), q.S.tasks().find(([k]) => k === "MMS1 FGM")[1], q.asks(F).length > 6], [T4.length, true, "", "ok", true], `a piece of HAPI's refused ${name}: the file's rows, and nothing is said to be missing`);
  }
  // MEC has nothing or is refused, and HAPI refuses the field: an old moment's comes as a file. A moment MEC has not reached is HAPI's alone
  for (const [name, mec, days, want] of [["MEC refused", "refused", 700, [T4.length, true]], ["MEC has nothing, two years on", "none", 700, [T4.length, true]], ["MEC refused, a month on", "refused", 30, [T4.length, true]], ["MEC has nothing yet, a month on", "none", 30, [0, false]]]) {
    if (mec === "none") SETS[MU].ends = 0;
    const q = await page(MAT, { cdas: late(1), clock: { ms: Date.parse(MAT) + days * 864e5 }, cut: (x) => (x.id === F || (mec === "refused" && /_MEC_/.test(x.id)) ? "refused" : undefined) }), r = await q.S.craft(1).catch(() => ({ sv: {} }));
    same([field(r, MT0).length, q.log.some(l => /cdasr.*MMS1_FGM_SRVY_L2/.test(l.url))], want, `HAPI refuses MMS1's field; ${name}`); delete SETS[MU].ends;
  }

  // ── the solar wind at Jupiter (jupiter.js asks CDPP/AMDA itself) ──
  for (const [name, cuts_, want] of [["whole", {}, [25, 1]], ["cut in the last number", { 1: (t) => t.slice(0, -4) }, [25, 2]], ["cut at a row's end", { 1: (t) => t.slice(0, t.indexOf("\n", 1000) + 1) }, [25, 2]], ["cut twice", { 1: (t) => t.slice(0, 700), 2: (t) => t.slice(0, 1200) }, [null, 2]]]) {
    let n = 0; const env = { console, Date, Math, JSON, Promise, isFinite, fetch: async (u) => {
      if (/info\?/.test(u)) return Response.json({ startDate: "2016-01-01T00:00:00Z", stopDate: "2020-01-01T00:00:00Z" });
      n++; const at_ = (k) => Date.parse(new URL(u).searchParams.get(k)), rows = [];
      for (let t = at_("time.min"); t <= at_("time.max"); t += HOUR) rows.push(`${iso(t)},0.1,400,1,2,0.0${10 + rows.length},0.5,0.1,-12.34`);
      return new Response((cuts_[n] || ((t) => t))(rows.join("\n") + "\n"));
    } }; env.window = env; vm.createContext(env); vm.runInContext(fs.readFileSync(path.join(root, "js/jupiter.js"), "utf8"), env);
    await new Promise((r) => env.Jupiter.loadWind(Date.parse("2018-08-26T06:00:00Z"), r)); const S = env.Jupiter.wind.samples;
    ok((want[0] === null ? S.length > 5 && S.length < 25 : S.length === want[0]) && n === want[1] && S.every(s => s.separation === -12.34), `Jupiter's solar wind, ${name}: ${S.length} hours, ${n} requests`);
  }

  // ── the tools that need all they ask for ──
  m = await page(MAT, { cut: (q) => (q.id === "MMS2_FGM_SRVY_L2@0" ? (q.n === 1 ? 2000 : q.n < 6 ? "refused" : undefined) : undefined) });
  const ask = () => m.S.hapi("MMS2_FGM_SRVY_L2@0", ["mms2_fgm_b_gse_srvy_l2"], MT0, MT0 + 60e3, "MMS2 FGM (LMN)").then(r => r.n, e => e.message);
  same([await ask(), m.S.short()], ["CDAWeb's answer for MMS2_FGM_SRVY_L2 broke off", ""], "LMN's other probe: an error to it, and nothing drawn that lacks anything"); ok(m.S.tasks().some(([k, s]) => k === "MMS2 FGM (LMN)" && s === "error"), "…and the data list says it failed");

  // ── the page: the note's button on MMS's window, and the view's message beside it (without Chrome, this part says so and passes) ──
  await require("./page.js").run({ "MMS's window and the view": async (open) => {
    let well = false; const count = {}, part = (url) => /time\.max=2019-01-10T12:00:00Z/.test(url);   // the field's fourth piece, and the view's second
    const P = await open("app.html?t=2019-01-10T12:00:00Z&open=1", { w: 1400, h: 880, hook: "window.saved = []; const make = URL.createObjectURL; URL.createObjectURL = (b) => { window.saved.push(b); return make.call(URL, b); }; window.said = []; const T = CanvasRenderingContext2D.prototype, text = T.fillText; T.fillText = function (s, ...x) { window.said.push(s); return text.call(this, s, ...x); };", answer: (url) => {
      if (/sscweb/.test(url)) return { body: sscOf(url), type: "application/json" };
      const body = /hapi\/data/.test(url) ? answerOf(url) : null, id = body && new URL(url).searchParams.get("id"), n = count[url] = (count[url] || 0) + 1;
      if (!body) return { status: /cdasr/.test(url) ? 403 : 404, body: "" };
      return !((id === F && !well) || id === MU) || !part(url) ? { body } : n > 1 || /time\.min=[^&]*\.\d{3}Z/.test(url) ? { status: 403, body: "" } : { body: body.subarray(0, 20000) };
    } });
    const bar = 'const b = document.querySelector("[role=dialog] .fw-banner"), k = b.querySelector(".fw-ask"), S = window.HSO_SOURCE;', now = `${bar} return k.disabled ? null : [b.hidden ? "" : b.querySelector(".fw-bt").textContent, k.hidden, (await S.craft(1)).sv.fgm.t.length, [...document.querySelectorAll(".panel-loading")].some(x => !x.hidden)];`;
    await P.until(`${bar} return !b.hidden`); const first = await P.until(now);
    ok(/^MMS1_FGM_SRVY_L2 data from 11:\d\d to 12:00 UT did not load: CDAWeb's answer broke off\.$/.test(first[0]) && first[1] === false && first[2] > MALL.length * 0.8 && first[2] < MALL.length, `the note and its button: ${first}`);
    same(await P.until('const t = document.querySelector(".hso-toast"), r = t.getBoundingClientRect(), w = document.querySelector("[role=dialog]").getBoundingClientRect(); if (t.hidden || !w.width) return null; t.style.pointerEvents = "auto"; const e = document.elementFromPoint(r.left + 8, r.top + 8); t.style.pointerEvents = ""; return [/because CDAWeb.s answer for MMS1_MEC/.test(t.textContent), r.left + 8 > w.left && r.left + 8 < w.right && r.top + 8 > w.top, e === t]'), [true, true, true], "the view's message stands over the window");
    const apart = 'const t = document.querySelector(".hso-toast"), n = document.querySelector("[role=dialog] .fw-banner"), [r, q] = [t, n].map(e => e.getBoundingClientRect()); if (t.hidden || n.hidden || !q.width) return null; ';
    same(await P.until(`${apart} return r.left < q.right && r.right > q.left && (r.top >= q.bottom || r.bottom <= q.top) ? [Math.round(r.top - q.bottom)] : null`, 5e3), [8], "…and under the window's own note, not over it");
    if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, "mms_two_notes.png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    // while the button asks for one spacecraft's data, another's button is its own
    const pick = async (k) => { await P.click("[role=dialog] .fw-pb"); await P.click(`[role=dialog] .fw-pick [data-n="${k}"]`); await P.until(`return document.querySelector("[role=dialog]").getAttribute("aria-label") === "MMS${k} data"`); };
    const button = 'const k = document.querySelector("[role=dialog] .fw-ask"); return [k.textContent, k.disabled]';
    await P.js("const S = window.HSO_SOURCE, f = S.craft; S.craft = (k) => (k === 1 && !window.go ? new Promise((r) => { window.go = () => { S.craft = f; r(f(1)); }; }) : f(k));");
    await P.click("[role=dialog] .fw-ask"); same(await P.js(button), ["Asking…", true], "MMS1's button, while it asks"); await pick(2); same(await P.js(button), ["Ask again", false], "…MMS2's, meanwhile");
    await P.js("window.go()"); await new Promise(r => setTimeout(r, 500)); same(await P.js(button), ["Ask again", false], "…and after MMS1's data have come"); await pick(1); same((await P.until(now)).slice(0, 3), first.slice(0, 3), "…MMS1 again: its note and its button");
    const ask = async () => { await P.click("[role=dialog] .fw-ask"); return P.until(now); }, again_ = async () => { await P.click("[role=dialog] .fw-pb"); await P.click('[role=dialog] .fw-pick [data-n="1"]'); await P.until('return [...document.querySelectorAll(".panel-loading")].every(x => x.hidden)'); return P.until(now); };
    same(await ask(), first, "asked again in vain: the data, the note and the button stay");
    const broken = "const S = window.HSO_SOURCE, f = S.craft; S.craft = () => { S.craft = f; return Promise.reject(new Error('made up')); };", said = `${bar} return k.disabled ? null : [b.hidden ? "" : b.querySelector(".fw-bt").textContent, k.hidden, [...document.querySelectorAll(".panel-loading")].some(x => !x.hidden)]`;
    await P.js(broken); await P.click("[role=dialog] .fw-ask"); same(await P.until(said), [first[0], false, false], "asked again, and the loading fails: the note and the button stay");
    await P.js(broken); await P.click("[role=dialog] .fw-pb"); await P.click('[role=dialog] .fw-pick [data-n="1"]'); await new Promise(r => setTimeout(r, 300)); same(await P.until(said), [first[0], false, false], "…and so do they where the spacecraft is picked again");
    await P.click("[role=dialog] .fw-bx"); same((await again_()).slice(0, 2), first.slice(0, 2), "dismissed and picked again: asked again, and said again");
    // with two rows on demand, one of them fetched (the potential) and one on its way (DSP): both are fetched anew, and what comes late of the first asking is not drawn
    await P.js('window.late = {}; window.HSO_SOURCE.lazy = (n, g) => new Promise(r => (late[g] = late[g] || []).push(r)); document.querySelector("[role=dialog] .fw-sb").click();');
    await P.js("let f; while (f = document.querySelector('[role=dialog] .tk-dh[aria-expanded=false][data-key^=\"g:\"]')) f.click();");   // the groups of rows, unfolded
    for (const k of ["pot", "epsd"]) await P.js(`document.querySelector('[role=dialog] [data-kind="${k}"]').click()`);
    await P.until("return !!(late.edp && late.dsp)"); await P.js("late.edp[0]({ sets: {} })"); well = true;
    await P.js('document.querySelector("[role=dialog] .fw-ask").click(); window.dispatchEvent(new CustomEvent("hso-burst", { detail: 1 }));');   // (burst data can come while it asks)
    same(await P.until(now), ["", true, MALL.length, false], "asked again, and answered: every record, no note");
    await P.until("return late.edp.length + late.dsp.length === 4"); same(await P.js("window.said.length = 0; await new Promise(r => setTimeout(r, 500)); return [late.edp.length, late.dsp.length, new Set(window.said.filter(s => /^fetching/.test(s))).size]"), [2, 2, 2], "…the rows on demand are fetched again, and say so");
    await P.js("late.dsp[0]({ sets: {} })"); same(await P.until('window.saved.length = 0; document.querySelector("[role=dialog] .fw-csv").click(); await new Promise(r => setTimeout(r, 200)); const b = window.saved[0]; return b && [(await b.text()).includes("2019-01-10T11:40:00.000Z,")]'), [true], "…and the figure's records are the new ones"); same(P.errors, [], "no errors");
    if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, "mms_asked_again.png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    await P.close();
  }, "a window with every request refused at first": async (open) => {
    let shut = true; const P = await open(`app.html?t=${WAT}&open=wind`, { w: 1400, h: 880, answer: (url) => { const body = /hapi\/data/.test(url) && answerOf(url), id = body && new URL(url).searchParams.get("id"); return !body || (shut && /^WI_/.test(id)) ? { status: body ? 403 : 404, body: "" } : { body }; } });
    const look = 'const w = document.querySelector("[role=dialog]"), b = w && w.querySelector(".fw-banner"); if (!b || b.querySelector(".fw-ask").disabled || [...w.querySelectorAll(".panel-loading")].some(x => !x.hidden)) return null; return [w.getAttribute("aria-label"), b.hidden ? "" : b.querySelector(".fw-bt").textContent, b.querySelector(".fw-ask").hidden, (await window.HSO_SOURCE.mission("wind")).sv.fgm ? 1 : 0];';
    const first = await P.until(look); same([first && first[0], first && /^No Wind data came for this window\. Some data did not load because CDAWeb did not deliver them: /.test(first[1]), ...(first || []).slice(2)], ["Wind data", true, false, 0], "Wind's window opens without data: its note says why, and has the button");
    shut = false; await P.click("[role=dialog] .fw-ask"); await new Promise(r => setTimeout(r, 300)); same(await P.until(`const r = await (async () => { ${look} })(); return r && r[3] ? r : null`), ["Wind data", "", true, 1], "…asked again: its data, and no note"); same(P.errors, [], "no errors");
    await P.close();
  } }, (name, e) => ok(false, `${name}: ${String(e.message || e).slice(0, 300)}`));

  console.log(`${passes} checks passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log(`  FAIL ${e.stack}`); process.exit(1); });

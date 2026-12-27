/* OMNI's two versions, HRO2 and HRO: read, checked, joined and drawn from (js/omni.js), and what the page does with their answers (js/hso-live.js,
 * js/hsoview.js). No network: every answer is made up here, but for the storm of 20 January 2026 (tools/omni_storm.json, NASA's own numbers).
 *
 *   node tools/omni_check.js
 *
 * The cases named C…, F… and R… are those of the audit of 2026-12-24 of the page's OMNI data,
 * written again on this file's page. Where Helios's rule is not the audit's expectation the rule is tested, and the line says so.
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const TOP = path.join(__dirname, ".."), Omni = require(path.join(TOP, "js/omni.js"));
let passes = 0, fails = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
const show = (v) => JSON.stringify(v, (_, x) => (typeof x === "number" && !Number.isFinite(x) ? String(x) : ArrayBuffer.isView(x) ? [...x].map(y => (Number.isFinite(y) ? y : String(y))) : x));
function eq(v, ref, what) { ok(show(v) === show(ref), `${what}: ${show(v)} for ${show(ref)}`); }
function near(v, ref, what, tol = 2e-6) { ok(Number.isFinite(v) && Math.abs(v - ref) <= tol, `${what}: ${v} for ${ref}`); }
const gone = (v, what) => ok(Number.isNaN(v), `${what}: ${v}, where nothing is known`);
const MIN = 60e3, HOUR = 3600e3;

// ───────────────────────── made-up rows ─────────────────────────
const AT = Date.parse("2024-05-11T06:00:00Z"), KEYS = ["bt", "bx", "by", "bz", "v", "np", "tp", "pdyn", "ey", "beta", "ma", "mms", "ae", "symh", "pcn"];
const FILLS = [9999.99, 9999.99, 9999.99, 9999.99, 99999.9, 999.99, 9999999, 99.99, 999.99, 999.99, 999.9, 99.9, 99999, 99999, 999.99], NORMAL = [8, 1, -2, -5, 400, 5, 80000, 1.6, 2, 0.8, 6, 4, 140, -41, 1.25];
const isoAt = (s) => new Date(AT + s * 1000).toISOString();
/** A record s seconds after 06:00 UT, the values above but for `over`. */
const rec = (s = 0, over = {}) => ({ time: isoAt(s), ...Object.fromEntries(KEYS.map((k, i) => [k, NORMAL[i]])), ...over });
const noPlasma = { v: 99999.9, np: 999.99, tp: 9999999, pdyn: 99.99, ey: 999.99, beta: 999.99, ma: 999.9, mms: 99.9 }, noField = { bt: 9999.99, bx: 9999.99, by: 9999.99, bz: 9999.99 };
const csv = (rows, params) => rows.map(r => [r.time, ...params.map(p => r[KEYS[Omni.HRO.params.indexOf(p)]])].join(",") + "\r\n").join("");   // (CDAWeb ends its lines with CR LF)
const NODATA = JSON.stringify({ HAPI: "2.0", status: { code: 1201, message: "OK - no data for time range" } }), BAD = JSON.stringify({ HAPI: "2.0", status: { code: 1407, message: "Bad request - unknown dataset parameter" } });
const SPAN = [AT - 3 * HOUR, AT + 3 * HOUR];
const read2 = (rows) => Omni.read(typeof rows === "string" ? rows : csv(rows, Omni.HRO2.params), Omni.HRO2.params, ...SPAN), read1 = (rows) => Omni.read(typeof rows === "string" ? rows : csv(rows, Omni.HRO.params), Omni.HRO.params, ...SPAN);
const joined = (two, one) => Omni.join(two && read2(two), one && read1(one)), at = (j, s) => j.ms.indexOf(AT + s * 1000);

// ───────────────────────── the page ─────────────────────────
const SRC = ["omni", "now-rules", "igrf14", "hso-live"].map(n => new vm.Script(fs.readFileSync(path.join(TOP, `js/${n}.js`), "utf8"), { filename: `js/${n}.js` }));
const view = { window: {} };
SRC[0].runInNewContext(view);
new vm.Script(fs.readFileSync(path.join(TOP, "js/hsoview.js"), "utf8").replace(/\}\)\(\);\s*$/, "window.inner = { Winds, boundary, region }; })();"), { filename: "js/hsoview.js" }).runInContext(vm.isContext(view) ? view : vm.createContext(view));
/** The archive's part of the page at the moment 06:00 UT + `offset` s, on a clock of its own. two, one: HRO2's and HRO's answer to each request, or a function
 *  (k: the how-many-th to that version) → it: rows, text, a status, an Error (the connection fails), "silent" (never answered), { status, body },
 *  or { after: ms, give };
 *  dead: no archive answers anything. A request that begins later than the first one of its set asks for the rest (Omni.whole): it is given the same answer from
 *  there on, so that a set ends with its last row, or what rest(V, from, what the first was given) says; those are in P.rest, not in P.calls. cache: a store of
 *  answers, as a browser's between visits (stored()). q: more of the page's address. noaa: NOAA's list of Kp, else NOAA answers nothing.
 *  present: the page at the present, and what NASA's servers do: (url) → "silent", an Error, a status, or null for what they have.
 *  feeds: NOAA's wind and Kp at the present, in place of two that never answer. */
function page(two = [rec()], one = [rec()], { offset = 0, hapi = () => null, other = () => 404, dead = false, rest = (V, a, x) => x, cache = null, q: address = "", noaa = null, present = null, feeds = {} } = {}) {
  let now = Date.UTC(2026, 11, 24, 12), n = 0;
  const due = new Map(), add = (f, ms) => { due.set(++n, { at: now + Math.max(0, +ms || 0), f }); return n; }, settle = async () => { for (let k = 0; k < 8; k++) await new Promise(r => setImmediate(r)); };
  const on = {}, calls = [], later = [], begins = {}, heard = [], sent = [];
  const since = (text, a) => text.split(/(?<=\n)/).filter(l => !(Omni.timeOf(l.split(",")[0].trim()) < a)).join("");
  const answer = async (url) => {
    if (/^assets\//.test(url)) return Response.json({});
    sent.push(url);
    if (present) {
      const x = present(url); if (x === "silent") return new Promise(() => {}); if (x instanceof Error) throw x; if (typeof x === "number") return new Response("", { status: x }); if (x instanceof Response) return x;
      const m = /locations\/([^/]+)\/(\d{8}T\d{6})Z?,/.exec(url); if (!m) return new Response("{}", { status: 404 });
      const t0 = Date.parse(m[2].replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/, "$1-$2-$3T$4:$5:$6Z")), T = Array.from({ length: 1100 }, (_, k) => ["d", new Date(t0 + k * 480e3).toISOString()]), col = (f) => ["l", T.map((_, k) => 6371.2 * f(k))];
      return Response.json(["r", { Result: ["d", { Data: ["l", m[1].split(",").map((id, i) => ["s", { Id: id, Coordinates: ["l", [["c", { X: col(k => 10 + i + Math.cos(k / 9)), Y: col(k => 3 * Math.sin(k / 9)), Z: col(() => 1) }]]], Time: ["l", T] }])] }] }]);
    }
    if (noaa && /services\.swpc\.noaa\.gov/.test(url)) return Response.json(noaa);
    if (dead) { if (/OMNI_HRO2?_1MIN&parameters=F,/.test(url)) calls.push({ V: /HRO2/.test(url) ? "HRO2" : "HRO" }); return new Promise(() => {}); }
    const q = new URL(url).searchParams, id = q.get("id"), params = (q.get("parameters") || "").split(",");
    const V = id === Omni.HRO2.id ? "HRO2" : id === Omni.HRO.id ? "HRO" : null, a = Date.parse(q.get("time.min")), set = `${id} ${params[0]}`, first = (begins[set] = begins[set] || a) === a, own = await hapi(id, params, first);
    if (own !== null) return typeof own === "number" ? new Response("", { status: own }) : new Response(first ? own : since(own, a));
    if (/^MMS1_MEC/.test(id)) return new Response(`${isoAt(offset)},0,2,0,0,0,1,0,0,0,1,63712,0,0,0,0,0,1\n`);   // MMS1 at 10 R_E: the view needs a position to open on
    if (!V || params.length < 14) return ((s) => new Response(s === 204 ? null : "", { status: s }))(other(id));
    const call = { V, params, a, b: Date.parse(q.get("time.max")), at: now };
    (first ? calls : later).push(call);
    if (V === "HRO2" && params.includes("PC_N_INDEX")) return new Response(BAD, { status: 404 });
    let x = V === "HRO2" ? two : one;
    if (typeof x === "function") x = x(calls.filter(c => c.V === V).length - 1, params);
    if (!first) { if (x && x.after !== undefined) x = x.give; x = rest(V, a, x, params); }
    if (x && x.after !== undefined) { const { after, give } = x; await new Promise(r => add(r, after)); x = give; }
    if (x === "silent") return new Promise(() => {});
    if (x instanceof Error) throw x;
    if (x && x.status) return new Response(x.body, { status: x.status });
    if (typeof x === "number") return x === 204 ? new Response(null, { status: 204 }) : new Response(x === 404 ? BAD : "offline", { status: x });
    const body = typeof x === "string" ? x : csv(x, params);
    return new Response(first ? body : since(body, a));
  };
  const env = { document: { body: null }, location: { search: `?t=${present ? "now" : isoAt(offset)}${address}`, hash: "" }, ...(present ? { HSO_NOW: { at: now, wind: () => new Promise(() => {}), kp: () => new Promise(() => {}), kpAt: () => null, ...feeds } } : {}), ...(cache ? { caches: { open: async () => cache } } : {}), console: { warn() {}, log() {} }, setTimeout: add, clearTimeout: (k) => due.delete(k), setInterval: () => 0, clearInterval() {},
    fetch: (url, init) => new Promise((res, rej) => { if (init && init.signal) init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))); answer(String(url)).then(res, rej); }),
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } },
    addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); }, dispatchEvent: (e) => { heard.push([e.type, now]); for (const f of on[e.type] || []) f(e); return true; },
    ...Object.fromEntries(["Event", "CustomEvent", "URL", "URLSearchParams", "Response", "Blob", "AbortController", "AbortSignal", "DOMException", "TextDecoder", "TextEncoder"].map(k => [k, globalThis[k]])) };
  env.window = env;
  vm.createContext(env);
  for (const s of SRC) s.runInContext(env);
  const P = { api: env.HSO_SOURCE, calls, rest: later, sent, heard, env, start: now, get now() { return now; }, for: (V) => calls.filter(c => c.V === V),
    async pass(ms) {
      const end = now + ms;
      await settle();
      for (;;) {
        let next = null;
        for (const [k, x] of due) if (x.at <= end && (!next || x.at < next[1].at)) next = [k, x];
        if (!next) break;
        now = Math.max(now, next[1].at); due.delete(next[0]); next[1].f();
        await settle();
      }
      now = end;
    },
    /** A promise of the page's, with the clock run until it settles: { value } or { error }, and after how many seconds. */
    async run(p) { let out = null; const t0 = now; Promise.resolve(p).then((value) => { out = { value, s: (now - t0) / 1000 }; }, (error) => { out = { error, s: (now - t0) / 1000 }; }); for (let k = 0; k < 2000 && !out; k++) await P.pass(k ? 250 : 0); return out || { hangs: true }; },
    window: () => P.run(P.api.mission("omni")), open: () => P.run(P.api.load()), task: (label) => (P.api.tasks().find(t => t[0] === label) || [])[1] };
  return P;
}
/** A store as the browser's Cache Storage: key → { bytes, at, len }. */
function stored() {
  const m = new Map(), key = (k) => (typeof k === "string" ? k : k.url), as = (e) => new Response(e.b, { headers: e.h });
  return { m, async match(k) { const e = m.get(key(k)); return e && as(e); }, async put(k, r) { m.set(key(k), { b: new Uint8Array(await r.arrayBuffer()), h: Object.fromEntries(r.headers) }); }, async delete(k) { return m.delete(key(k)); }, async keys() { return [...m.keys()].map(url => ({ url })); } };
}
/** The OMNI window's columns, with the checks every one of them has to pass. said: what did not come of its data, as the window's note has it. */
async function panel(two, one, o) {
  const p = page(two, one, o), r = await p.window();
  if (r.error || r.hangs) return Object.assign({ page: p }, r);
  await p.pass(30e3);
  const S = r.value.sv.omni;
  ok([...KEYS, "r0"].every(k => S[k] && S[k].length === S.t.length) && r.value.empty === !S.t.length, `the columns are of one length (${S.t.length})`);
  return { page: p, w: r.value, said: p.api.short("omni"), ...S };
}
const secs = (o) => [...o.t], MID = 7230;                    // the middle of 06:00 UT, in s after the page's start (two hours before its moment)

(async () => {
  console.log("a version's answer: usable, empty or failed");
  eq([1405, 1200, 1400, 1409].map(code => read2(JSON.stringify({ status: { code, message: "" } })).state), ["empty", "failed", "failed", "failed"], "1405, a time outside the set, is no data: asking again cannot change it");
  eq([NODATA, BAD, JSON.stringify({ status: { code: 1406, message: "unknown dataset id" } }), JSON.stringify({ status: { code: 1500 } }), "{ broken", '{"error":"x"}'].map(t => read2(t).state), ["empty", "failed", "failed", "failed", "failed", "failed"], "HAPI's code decides: 1201 is no data, 1406, 1407 and the rest are not");
  eq(["", " \r\n", "<html><body>502 Bad Gateway</body></html>", "Service unavailable"].map(t => read2(t).state), ["empty", "empty", "failed", "failed"], "nothing at all is no data; a server's apology is not");
  ok(/1407.*unknown dataset parameter/.test(read2(BAD).why), "and the code is kept for whoever has to know");
  eq([read2([rec()]).state, read2([rec(0, Object.fromEntries(KEYS.map((k, i) => [k, FILLS[i]])))]).state, read2([rec(-20000)]).state], ["usable", "empty", "empty"], "rows; rows of fills alone; the nearest record of another day");
  eq(["usable", "empty", "failed"].flatMap(a => ["usable", "empty", "failed"].map(b => Omni.verdict({ state: a }, { state: b }).status)), ["ok", "ok", "ok", "ok", "none", "error", "ok", "error", "error"], "the nine pairs: drawn, no data here, or not known");
  eq([["usable", "failed"], ["failed", "usable"], ["empty", "empty"], ["failed", "empty"], ["empty", "failed"], ["failed", "failed"], ["usable", "empty"]].map(([a, b]) => Omni.verdict({ state: a }, { state: b }).say),
    ["HRO did not answer: no PC index, and nothing fills HRO2's gaps.", "HRO2 did not answer.", "OMNI has no data here.", "OMNI's HRO2 did not answer, and HRO has no data here.", "OMNI's HRO did not answer, and HRO2 has no data here.", "OMNI did not answer.", ""], "each in one line");

  console.log("its rows: the minute, the span, the width, the fills");
  eq(["2024-05-11T06:00:00.000Z", "2024-05-11T06:00:00Z", "2024-05-11T06:00Z", "2024-02-30T06:00:00Z", "2024-05-11T24:00:00Z", "2024-13-01T00:00:00Z", "bad-time", "", "2024-05-11"].map(Omni.timeOf), [AT, AT, AT, NaN, NaN, NaN, NaN, NaN, NaN], "times read, and those there are not");
  { const r = read2([rec(120), rec(0), rec(60.5), rec(59.8), rec(0, { bt: 99 }), rec(-3 * 3600), rec(-3 * 3600 - 60), rec(3 * 3600), rec(0, { time: "bad-time" })]);
    eq(r.rows.map(x => [(x[0] - AT) / 1000, x[1]]), [[-10800, 8], [0, 8], [120, 8]], "sorted, each minute once and the first of it, on the whole minute, from the start and before the end"); }
  { const cut = (s) => csv([rec(s)], Omni.HRO2.params).trim().split(",").slice(0, -1).join(","), more = `${csv([rec(60)], Omni.HRO2.params).trim()},7`;
    eq(read2([cut(0), more, csv([rec(120)], Omni.HRO2.params)].join("\n")).rows.map(x => (x[0] - AT) / 1000), [120], "a row with a cell less or more is not used");
    eq([cut(0), more].map(t => read2(t).state), ["failed", "failed"], "and an answer of nothing else could not be read"); }
  eq([99.95, 99.99, "99.990", Math.fround(99.99), 99.989998, "", " ", -1e31, 1e31, "nan", "1.6"].map(x => Omni.value(String(x), 99.99)), [99.95, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, 1.6], "the exact fill, also in single precision; 99.95 nPa is a pressure");

  console.log("the two joined: the minute's field and its plasma");
  { // HRO2 without plasma for n minutes: HRO stands in more than two minutes from HRO2's own
    const gap = (n) => joined(Array.from({ length: n + 2 }, (_, k) => rec(60 * k, k && k <= n ? noPlasma : { v: 500 })), Array.from({ length: n + 2 }, (_, k) => rec(60 * k))), who = (n) => [...gap(n).plasma].slice(1, -1).join("");
    eq([1, 2, 3, 4, 5, 6, 8].map(who), ["0", "00", "000", "0000", "00100", "001100", "00111100"], "a gap of up to four minutes is within two of HRO2's own and stays; in a longer one HRO stands in, but for the two minutes at each end");
    const j = gap(8), i = 4;
    eq([j.v[i], j.np[i], j.ma[i], j.beta[i], j.field[i], j.bz[i]], [400, 5, 6, 0.8, 2, -5], "a filled minute has HRO's whole row, and keeps HRO2's field");
    eq([Omni.versionOf(j, "v", i), Omni.versionOf(j, "r0", i), Omni.versionOf(j, "bz", i), Omni.versionOf(j, "symh", i), Omni.versionOf(j, "pcn", i)], [1, 1, 2, 2, 1], "and each value knows whose it is"); }
  { const j = joined([rec(0, { v: 520, np: 999.99, pdyn: 99.99 })], [rec(0, { v: 99999.9 })]);
    eq([j.plasma[0], j.v[0], j.np[0], j.pdyn[0], j.r0[0]], [2, 520, NaN, NaN, NaN], "HRO2's V alone and HRO's n alone make no plasma and no pressure"); }
  { const j = joined([rec(0, { ...noPlasma, bz: 4 })], [rec(0, { bz: -10, v: 500, np: 4 })]);
    eq([j.bz[0], j.plasma[0]], [4, 1], "the field is HRO2's, the plasma HRO's"); near(j.r0[0], 8.818460743, "and the distance is worked out from the pressure and the Bz of one row, HRO's");
    const k = joined([rec(0, { ...noPlasma, bz: 4 })], [rec(0, { ...noField, v: 500, np: 4 })]); near(k.r0[0], Omni.shue(2, 4), "with the minute's Bz where that row has none", 1e-12); }
  { const j = joined([rec(0, { bz: 9999.99 }), rec(60, noField), rec(120, { ...noField, bt: 7 })], [rec(0, { bz: -3, by: 9 }), rec(60, { bz: -4 }), rec(120, noField)]);
    eq([[...j.field], [...j.bz], [...j.by], [...j.bt]], [[1, 1, 2], [-3, -4, NaN], [9, -2, NaN], [8, 8, 7]], "|B| and its three parts are one version's: the whole vector before a part of one"); }
  { const j = joined([rec(0, { ae: 99999, symh: -10 }), rec(60, { ae: 7 })], [rec(0, { ae: 300, symh: -99, pcn: 3 }), rec(120)]);
    eq([[...j.ae], [...j.symh], [...j.pcn], [...j.from.ae]], [[300, 7, 140], [-10, -41, -41], [3, NaN, 1.25], [1, 2, 1]], "an index is HRO2's, else HRO's; the PC index stays on its own minute"); }
  eq([[0, -5], [-1, -5], [2, NaN], [NaN, -5]].map(([p, b]) => Omni.shue(p, b)), [NaN, NaN, NaN, NaN], "no distance without a pressure above 0 and a Bz");
  { const j = joined([rec(0, { ey: 999.99, v: 500, bz: -4 }), rec(60, { ...noPlasma, bz: 3 }), rec(120, { v: 500, bz: 9999.99, bx: 9999.99, by: 9999.99, bt: 9999.99, ey: 999.99 })], [rec(0), rec(60, { ...noPlasma, ey: 2 }), rec(120, { bz: -6 })]); eq([...j.ey].map(x => (isFinite(x) ? +x.toFixed(6) : null)), [2, null, 3], "Ey where the archive has none: −V Bz, with the Bz of the plasma's row, or the minute's"); }
  eq([[0, 5], [400, 0], [-1, 5], [400, -2], [NaN, 5]].map(([v, n]) => Omni.pressure(v, n)), [NaN, NaN, NaN, NaN, NaN], "and no pressure without a speed and a density above 0");

  console.log("the wind at a time: a pair from one minute, half an hour at most");
  const wind = (two, one, s) => Omni.winds(Omni.forView(joined(two, one), AT)).at(s);
  { const w = wind([rec(0, { v: 500 }), rec(60, { ...noPlasma, bz: -8 })], null, 90);
    eq([w.v, w.n, w.bz, w.plasma, w.field], [500, 5, -8, { t: 30, age: 60, from: "HRO2" }, { t: 90, age: 0, from: "HRO2" }], "each part with its own time, age and version");
    eq([w.t, wind([rec()], null, 119.9).t, wind([rec()], null, 7205).t], [90, 90, 7230], "the time drawn for is the middle of the minute asked for"); }
  { const r = [rec()];
    eq([1829, 1830, 1831, -1770, -1771].map(s => { const w = wind(r, null, s); return [w.v, w.bz, w.plasma && w.plasma.age]; }), [[400, -5, 1799], [400, -5, 1800], [NaN, NaN, null], [400, -5, -1800], [NaN, NaN, null]], "30 minutes before and after, counted from the time asked for");
    eq(wind([rec(0, { v: 400 }), rec(120, { v: 600 })], null, 90).v, 400, "of two as near, the earlier (as the app)");
    // a whole minute lies between two middles: it is of the minute that begins then, as under the figure's cursor
    const two = [rec(0, { v: 400, bz: -1 }), rec(60, { v: 600, bz: -2 })]; eq([59.9, 60, 60.1, 119.9, 120, 121].map(s => { const w = wind(two, null, s); return [w.v, w.bz, +w.plasma.age.toFixed(3)]; }), [[400, -1, 29.9], [600, -2, -30], [600, -2, -29.9], [600, -2, 29.9], [600, -2, 30], [600, -2, 31]], "at a whole minute, the minute that begins then");
    eq(wind([rec(0, { v: 400 }), rec(60, { ...noPlasma, bz: -2 })], null, 60).v, 400, "where that one has no plasma, the nearest that has"); }
  { // the field is HRO2's, the plasma of the same minute HRO's: the boundary is drawn with that row's Bz, as R0 is, and the wind's Bz stays the field's
    const two = [rec(0, { ...noPlasma, bz: -8 }), rec(60, { ...noPlasma, bz: -8 }), rec(120, { ...noPlasma, bz: -8 })], one = [rec(0, { bz: -12, v: 500, np: 8 }), rec(60, noPlasma), rec(120, noPlasma)], w = wind(two, one, 30), far = wind(two, one, 90), B = view.window.inner.boundary(w, 0);
    eq([w.bz, w.mpBz, far.bz, far.mpBz], [-8, -12, -8, -8], "the Bz of the plasma's row where both are of one minute, else the field's");
    near(B.mpR0, joined(two, one).r0[0], "so the view's distance is the figure's", 1e-9); eq([B.bz, B.south], [-12, true], "and what is said to be southward is the wind's Bz");
    eq([view.window.inner.boundary(wind([rec(0, { ...noPlasma, bz: 3 })], [rec(0, { bz: -4 })], 30), 0).south, wind([rec(0, { ...noPlasma, bz: 3 })], [rec(0, { ...noField, v: 500, np: 8 })], 30).mpBz], [false, 3], "northward in HRO2 is not drawn as southward; a row without a Bz takes the minute's"); }
  { const w = wind([rec(-60, { np: 999.99 }), rec(60, { v: 99999.9 })], null, 30); eq([w.v, w.n, w.plasma, w.bz], [NaN, NaN, null, -5], "V of one minute and n of another are no wind"); }
  { const none = Omni.winds(Omni.forView(joined(null, null), AT)).at(100); eq([none.v, none.n, none.bz, none.by, none.bt, none.plasma, none.field, none.t], [NaN, NaN, NaN, NaN, NaN, null, null, 90], "with no rows nothing is known"); }

  console.log("what is said of it");
  { const w = (p, f) => ({ plasma: p && { t: -p[0], age: p[0], from: p[1] || "HRO2" }, field: f && { t: -f[0], age: f[0], from: f[1] || "HRO2" } }), said = (x, v) => { const s = Omni.words(x, v); return [s.line, s.short, s.again]; }, V = (a, b) => Omni.verdict({ state: a }, { state: b });
    eq(said(w([299], [30]), V("usable", "usable")), ["", [], false], "nothing while the wind is fresh");
    eq(said(w([1080], [1080]), V("usable", "empty")), ["Solar wind measured 18 min earlier (OMNI HRO2).", ["solar wind of 18 min earlier"], false], "18 minutes old");
    eq(said(w([-720, "HRO"], [0])), ["Solar wind plasma measured 12 min later (OMNI HRO).", ["solar wind plasma of 12 min later"], false], "the plasma alone, from a later minute, HRO's");
    eq(said(w([1200], [600])), ["Solar wind plasma measured 20 min earlier (OMNI HRO2). IMF measured 10 min earlier (OMNI HRO2).", ["solar wind plasma of 20 min earlier", "IMF of 10 min earlier"], false], "each its own age");
    eq(said(w(null, null), V("usable", "usable")), ["No solar wind within 30 minutes. The boundaries are drawn for an assumed 2 nPa and Bz 0.", ["for an assumed 2 nPa and Bz 0"], false], "nothing within half an hour");
    eq(said(w(null, [0])), ["No solar wind plasma within 30 minutes. The boundaries are drawn for an assumed 2 nPa.", ["for an assumed 2 nPa"], false], "only the pressure is assumed");
    eq(said(w([0], null)), ["No IMF within 30 minutes. The boundaries are drawn for an assumed Bz of 0.", ["for an assumed Bz of 0"], false], "only Bz is");
    eq(said(w(null, null), V("empty", "empty")), ["OMNI has no data here. The boundaries are drawn for an assumed 2 nPa and Bz 0.", ["for an assumed 2 nPa and Bz 0"], false], "no data here");
    eq(said(w(null, null), V("failed", "failed")), ["OMNI did not answer. The boundaries are drawn for an assumed 2 nPa and Bz 0.", ["for an assumed 2 nPa and Bz 0"], true], "no answer: ask again");
    eq(said(w(null, null), V("failed", "empty"))[0], "OMNI's HRO2 did not answer, and HRO has no data here. The boundaries are drawn for an assumed 2 nPa and Bz 0.", "not known");
    eq(said(w([30, "HRO"], [30, "HRO"]), V("failed", "usable")), ["OMNI's HRO2 did not answer: the boundaries are drawn from its HRO.", [], true], "HRO, named, and what failed");
    eq(said(w([30], [30]), V("usable", "failed")), ["", [], false], "HRO is not missed while HRO2's wind is there");
    eq(said(w([900], [0]), V("usable", "failed")), ["Solar wind plasma measured 15 min earlier (OMNI HRO2). OMNI's HRO did not answer.", ["solar wind plasma of 15 min earlier"], true], "it is where it could have filled the gap");
    // not in yet: never "no data", never "did not answer"
    const Y = (a, b) => Omni.verdict(a && { state: a }, b && { state: b }), DRAWN = " The boundaries are drawn for an assumed 2 nPa and Bz 0.";
    eq([said(w(null, null), Y(null, null))[0], said(w(null, null), Y("usable", null))[0], said(w(null, null), Y(null, "empty"))[0], said(w(null, null), Y("failed", null))], [`The solar wind has not come yet.${DRAWN}`, `OMNI's HRO has not come yet.${DRAWN}`, `OMNI's HRO2 has not come yet.${DRAWN}`, [`OMNI's HRO2 did not answer, and HRO has not come yet.${DRAWN}`, ["for an assumed 2 nPa and Bz 0"], true]], "nothing known yet: what is awaited is named, and only what failed can be asked again");
    eq([said(w(null, [0]), Y("usable", null)), said(w([1080], [1080]), Y("usable", null))[0], said(w([30], [30]), Y("usable", null)), said(w([30, "HRO"], [30, "HRO"]), Y(null, "usable"))[0]], [["OMNI's HRO has not come yet. The boundaries are drawn for an assumed 2 nPa.", ["for an assumed 2 nPa"], false], "Solar wind measured 18 min earlier (OMNI HRO2). OMNI's HRO has not come yet.", ["", [], false], ""], "a part, an old wind; nothing while the wind is there and fresh");
    eq([Y(null, null), Y("usable", null), Y("failed", null), Y(null, "failed")].map(v => [v.status, v.say]), [["wait", ""], ["ok", ""], ["wait", ""], ["wait", ""]], "and the sources' own line says nothing of them");
    // stopped: its rows are drawn, and after their end it is missed
    const at_ = (min) => AT + min * MIN, cutTwo = { state: "usable", stopped: at_(20) }, cutV = (o = { state: "usable" }) => Omni.verdict(cutTwo, o), on = (p, f, min) => Object.assign(w(p, f), { ms: at_(min) });
    eq([cutV().say, cutV().lacks, cutV({ state: "usable", stopped: at_(40) }).say, Omni.verdict({ state: "usable" }, cutTwo).say], ["HRO2's answer stops at 06:20.", true, "HRO2's answer stops at 06:20. HRO's answer stops at 06:40.", "HRO's answer stops at 06:20."], "said, with the minute");
    eq([said(on([0], [0], 10), cutV()), said(on([0, "HRO"], [0, "HRO"], 30), cutV()), said(on([600], [600], 31), cutV({ state: "empty" })), said(on(null, null, 90), cutV({ state: "empty" }))], [["", [], false], ["OMNI's HRO2 answer stops at 06:20: the boundaries are drawn from its HRO.", [], true], ["Solar wind measured 10 min earlier (OMNI HRO2). OMNI's HRO2 answer stops at 06:20.", ["solar wind of 10 min earlier"], true], [`No solar wind within 30 minutes.${DRAWN} OMNI's HRO2 answer stops at 06:20.`, ["for an assumed 2 nPa and Bz 0"], true]], "before its end nothing is missed; after it, it is");
    { const v = Omni.verdict({ state: "usable", more: at_(20) }, { state: "empty" }); eq([v.say, v.lacks, said(on(null, null, 90), v), said(on([0], [0], 10), v)[0]], ["", false, [`The rest of OMNI's HRO2 has not come yet.${DRAWN}`, ["for an assumed 2 nPa and Bz 0"], false], ""], "while the rest is on its way, that is said"); }
    eq([w(null, null), w(null, [0]), w([0], null), w([1080], [1080]), w([0], [600]), w([0], [0])].map(x => Omni.words(x, V("usable", "usable")).brief).concat(Omni.words(w([30, "HRO"], [30, "HRO"]), V("failed", "usable")).brief), ["Assumed 2 nPa and Bz 0.", "Assumed 2 nPa.", "Assumed Bz of 0.", "Wind of 18 min earlier.", "IMF of 10 min earlier.", "", "Drawn from OMNI's HRO."], "in a few words, for a phone on its side");
    eq([Omni.words(w(null, null), Y(null, null)).none, Omni.words(w(null, null), V("failed", "failed")).none, Omni.words(w(null, null), V("failed", "empty")).none, Omni.words(w(null, [0]), V("failed", "failed")).none], ["wait", "error", "", ""], "why nothing at all is known");
    const N = (two, one, v, pcn = false) => Omni.note({ two, one, pcn }, v);
    eq([N(false, true, V("usable", "usable")), N(false, true, Y(null, "usable")), N(false, false, Y("usable", null)), N(false, false, Y(null, "empty")), N(false, false, V("failed", "usable")), N(false, false, V("usable", "usable"), true), N(true, false, Omni.verdict({ state: "usable", more: at_(20) }, { state: "usable" }))],
      ["OMNI HRO, 1-minute. HRO2 has no value in these rows.", "OMNI HRO, 1-minute. HRO2 has not come yet.", "OMNI HRO2, 1-minute: nothing in this range. HRO has not come yet.", "OMNI HRO, 1-minute: nothing in this range. HRO2 has not come yet.", "OMNI HRO, 1-minute: nothing in this range.", "OMNI HRO, 1-minute. The PC index is in HRO alone.", "OMNI HRO2, 1-minute. The rest of HRO2 has not come yet."], "the note tells no data from no value here, and both from not yet");
    eq([N(true, true, V("usable", "usable")), N(true, false, V("usable", "usable")), N(false, true, V("empty", "usable")), N(false, true, V("failed", "usable")), N(true, false, Omni.verdict({ state: "usable" }, null)), N(true, false, V("usable", "usable"), true)],
      ["OMNI HRO2, 1-minute. In gray, HRO: where HRO2 has no value, or no plasma within 2 minutes.", "OMNI HRO2, 1-minute.", "OMNI HRO, 1-minute. HRO2 has no data here.", "OMNI HRO, 1-minute.", "OMNI HRO2, 1-minute. HRO has not come yet.", "OMNI HRO2, 1-minute. The PC index is in HRO alone."], "the figure's note");
    eq(N(false, false, V("usable", "usable")), "OMNI, 1-minute: nothing in this range.", "and of a range without a value");
    eq([[true, true], [true, false], [false, true], [false, false]].map(([two, one]) => Omni.title({ two, one, pcn: false })), ["OMNI HRO2, HRO in gray", "OMNI HRO2", "OMNI HRO", "OMNI"], "the name over a saved figure"); }

  // ───────────────────────── the audit's scenarios, on the page ─────────────────────────
  console.log("the cases both programs are tested with (tools/omni_cases.json)");
  { const F = JSON.parse(fs.readFileSync(path.join(__dirname, "omni_cases.json"), "utf8")), base = Date.parse(F.base), PARAM = { bt: "F", bx: "BX_GSE", by: "BY_GSM", bz: "BZ_GSM", v: "flow_speed", n: "proton_density", T: "T", p: "Pressure", beta: "Beta", ma: "Mach_num", mms: "Mgs_mach_num", ae: "AE_INDEX", al: "AL_INDEX", au: "AU_INDEX", symh: "SYM_H", pcn: "PC_N_INDEX" };
    const HERE = { n: "np", T: "tp", p: "pdyn" }, col = (k) => HERE[k] || k, keys = Object.keys(PARAM), as = (v, x) => (x === null ? !Number.isFinite(v) : typeof x === "number" ? Math.abs(v - x) <= 1e-6 * Math.max(1, Math.abs(x)) : v === x);
    const rows = (list) => ({ state: list.length ? "usable" : "empty", params: keys.map(k => PARAM[k]), rows: list.map(m => [base + m.m * MIN, ...keys.map(k => (m[k] === undefined || m[k] === null ? NaN : m[k]))]), tail: "" }), who = (n) => Omni.NAME[n] || null;
    const same = (id, got, want) => { const off = Object.keys(want).filter(k => !as(got[k], want[k])); ok(!off.length, `${id}: ${off.map(k => `${k} ${got[k]} for ${want[k]}`).join(", ")}`); };
    for (const c of F.join) { const j = Omni.join(rows(c.hro2), rows(c.hro)); for (const m of c.minutes) { const i = j.ms.indexOf(base + m.m * MIN); same(`join ${c.id}, minute ${m.m}`, i < 0 ? {} : { m: m.m, field: who(j.field[i]), plasma: who(j.plasma[i]), ...Object.fromEntries([...keys, "pdyn", "r0", "ey"].map(k => [k, j[col(k)][i]])) }, Object.fromEntries(Object.entries(m).filter(([k]) => k !== "p"))); } }   // (p, the archive's own pressure: the page keeps the one it draws)
    for (const c of F.wind) { const w = Omni.winds(Omni.forView(Omni.join(rows(c.hro2), rows(c.hro)), base)); for (const a of c.at) { const x = w.at(a.s), part = (g, name) => { const p = x[name], q = a[name]; if (q !== undefined) ok(q === null ? p === null : !!p && p.t === 60 * q.m + 30 && p.from === q.version && Math.abs(p.age - q.age_s) < 1e-6, `wind ${c.id} at ${a.s} s, the ${name}: ${show(p)} for ${show(q)}`); };
      part(a, "field"); part(a, "plasma"); same(`wind ${c.id} at ${a.s} s`, { s: a.s, v: x.v, n: x.n, bz: x.bz, mp_bz: x.mpBz, pdyn: Omni.pressure(x.v, x.n), field: a.field, plasma: a.plasma }, { ...a }); } }
    // an answer's state is the page's: its request, status and body, through the loader
    const St = F.states, stop = base + St.span_minutes * MIN;
    for (const a of St.answers) { const got = await Omni.whole(async () => { if (a.status === null) throw new Error("no answer"); if (a.status === 204) return ""; const said = Omni.status(a.body); if (a.status !== 200 && said.state !== "empty") throw new Error(`HTTP ${a.status}`); return a.body; }, St.columns, base, stop);
      eq([got.state, a.rows === undefined ? undefined : got.rows.length], [a.state, a.rows], `states ${a.id} (${a.title})`); }
    const shows = { joined: ["ok", "OMNI HRO2, HRO in gray"], HRO2: ["ok"], HRO: ["ok"], "no data": ["none"], unknown: ["error"], "no answer": ["error"] };
    for (const t of St.table) { const v = Omni.verdict({ state: t.hro2 }, { state: t.hro }); eq([v.status, !v.lacks, t.shows === "no answer" ? v.say : 0], [shows[t.shows][0], t.complete, t.shows === "no answer" ? "OMNI did not answer." : 0], `states: HRO2 ${t.hro2}, HRO ${t.hro}`); }
    for (const c of F.csv.cases) { const got = Omni.read(c.body, c.columns, base, base + F.csv.span_minutes * MIN); eq(got.rows.map(x => (x[0] - base) / MIN), c.minutes.map(m => m.m), `csv ${c.id} (${c.title}): the minutes`);
      c.minutes.forEach((m, i) => { const at_ = {}; got.params.forEach((p, k) => { for (const q of keys) if (PARAM[q] === p) at_[q] = (got.rows[i] || [])[k + 1]; }); same(`csv ${c.id}, minute ${m.m}`, { m: m.m, ...at_ }, m); }); } }

  console.log("an answer in parts: whole, stopped, or the set's end");
  { const P3 = ["F", "BZ_GSM", "flow_speed"], line = (m, v = 400) => `${new Date(AT + m * MIN).toISOString()},8,-5,${v}\r\n`, text = (a, b) => Array.from({ length: b - a }, (_, k) => line(a + k)).join(""), N = 60;
    /** whole() over the hour from 06:00 against answers given one after the other (a string, or an Error); → the version, and the minutes it was asked from. */
    const run = async (list, had = null) => { const from = [], r = await Omni.whole(async (ms) => { from.push((ms - AT) / MIN); const x = list[Math.min(from.length, list.length) - 1]; if (x instanceof Error) throw x; return typeof x === "function" ? x((ms - AT) / MIN) : x; }, P3, AT, AT + N * MIN, { had }); return { r, from, last: r.rows.length ? (r.rows[r.rows.length - 1][0] - AT) / MIN : null }; };
    const say = ({ r, from, last }) => [r.state, last, r.stopped === undefined ? null : (r.stopped - AT) / MIN, from];
    eq(say(await run([text(0, N)])), ["usable", 59, null, [0]], "an answer to the end of the span: asked for once");
    eq(say(await run([text(0, 21), text(20, N)])), ["usable", 59, null, [0, 20]], "one that stops at 06:20: the rest is asked for, from there on");
    eq(say(await run([text(0, 21), line(20)])), ["usable", 20, null, [0, 20]], "nothing but that row comes back: the set ends there");
    eq(say(await run([text(0, 21), NODATA])), ["usable", 20, null, [0, 20]], "or it has nothing more");
    eq(say(await run([text(0, 21), new Error("HTTP 503")])), ["usable", 20, 20, [0, 20]], "the rest does not come: stopped at 06:20");
    eq(say(await run([text(0, 21), "<html>busy</html>\n"])), ["usable", 20, 20, [0, 20]], "or cannot be read");
    // cut inside a row: 06:21's speed was 480
    const cut = `${text(0, 21)}${line(21, 480).slice(0, -3)}`; ok(/,48$/.test(cut), "(cut after two of three figures)");
    { const x = await run([cut, `${line(20)}${line(21, 480)}${text(22, N)}`]); eq([...say(x), x.r.rows[21][3]], ["usable", 59, null, [0, 20], 480], "a row without its line end is not used: 48 km/s never is, and the row comes with the rest"); }
    eq(say(await run([cut, new Error("network")])), ["usable", 20, 20, [0, 20]], "nor where the rest does not come");
    eq(say(await run([line(0, 480).slice(0, -3), new Error("network")])), ["failed", null, null, [0, 0]], "an answer of half a row alone is none");
    eq(say(await run([text(0, N).trimEnd(), (m) => line(58) + line(59).trimEnd()])), ["usable", 59, null, [0, 58]], "a server that ends without a line end, twice the same: its last row is used");
    eq(say(await run([text(0, 11), text(10, 21), text(20, 31), text(30, N)])), ["usable", 59, null, [0, 10, 20, 30]], "cut again and again: asked for as long as more comes");
    eq((await run([(m) => text(m, m + 5)])).from.length, 5, "five times at most");
    { const x = await run([text(0, 21), new Error("HTTP 503")]), y = await run([text(20, N)], Omni.goingOn(x.r)); eq(say(y), ["usable", 59, null, [20]], "asked again: only the rest"); const z = await run([new Error("HTTP 503")], Omni.goingOn(x.r)); eq(say(z), ["usable", 20, 20, [20]], "and what came stays, if it fails again"); }
    { const whole = (await run([text(0, 21), line(20)])).r, part = (await run([text(0, 21), new Error("x")])).r; eq([Omni.lacks(whole), Omni.lacks(part), Omni.lacks(Omni.goingOn(part)), Omni.lacks(Omni.empty())], [false, true, false, false], "what has to be asked again");
      const kept = Omni.csv(whole), back = Omni.read(kept, P3, AT, AT + N * MIN); eq([back.rows, Omni.settled(kept, P3, AT, AT + N * MIN)], [whole.rows, true], "kept as text it reads as it was, and says that no more is to come");
      eq([text(0, 21), text(0, N), cut, `${text(0, N)}${line(0).slice(0, 9)}`, NODATA, BAD, ""].map(t => Omni.settled(t, P3, AT, AT + N * MIN)), [false, true, false, false, true, false, true], "a text that stops early, or in a row, is not a whole answer"); } }

  console.log("the audit's scenarios: the OMNI window");
  { const o = await panel([rec(0, { bt: 25 })], [rec()]);    // C01
    eq([o.page.for("HRO2")[0].params, o.page.for("HRO")[0].params], [Omni.HRO.params.slice(0, 14), Omni.HRO.params], "C01 HRO2 is asked without the PC index, HRO with it");
    KEYS.forEach((k, i) => near(o[k][0], i ? NORMAL[i] : 25, `C01 ${k}`)); }
  { const o = await panel([rec(120, { bt: 22 }), rec(0, { bt: 21 }), rec(180, { bt: 23 })], [-60, 0, 60, 120, 240].map((s, i) => rec(s, { pcn: i - 2 })));
    eq([secs(o), [...o.bt], [...o.pcn]], [[7170, 7230, 7290, 7350, 7410, 7470], [8, 21, 8, 22, 23, 8], [-2, -1, 0, 1, NaN, 2]], "C02 every minute of either, at its middle, the PC index on its own"); }
  { const T = Date.parse("2024-05-11T00:00:17.250Z"), r = [rec((Date.parse("2024-05-10T23:59:00Z") - AT) / 1000), rec((Date.parse("2024-05-11T00:00:00Z") - AT) / 1000)], o = await panel(r, r, { offset: (T - AT) / 1000 });
    eq(secs(o).map(t => new Date(o.page.api.t0 + 1000 * t).toISOString()), ["2024-05-10T23:59:30.000Z", "2024-05-11T00:00:30.000Z"], "C03 a moment between two seconds, across midnight"); }
  for (const h of [NODATA, [rec(-20000)]]) { const o = await panel([rec()], h); near(o.bz[0], -5, "C04 HRO without data here: HRO2 is drawn"); gone(o.pcn[0], "C04 the PC index"); eq(o.said, "", "C04 and nothing failed"); }
  for (const d of [NODATA, 503, BAD, new Error("network")]) { const o = await panel(d, [rec()]); near(o.bz[0], -5, "C05 HRO2 empty or failed: HRO is drawn"); near(o.pcn[0], 1.25, "C05 its PC index"); eq(o.said, d === NODATA ? "" : "OMNI_HRO2_1MIN data from 02:59 to 09:01 UT did not load: CDAWeb did not deliver them. OMNI_HRO_1MIN is drawn in place of OMNI_HRO2_1MIN.", "C05 and it is known which"); }
  { const o = await panel(NODATA, NODATA); eq([o.t.length, o.w.ended, o.page.task("OMNI window")], [0, "OMNI has no data here.", "none"], "C06, F08 both empty: said, and listed as no data"); }
  { let down = true; const p = page(() => (down ? 503 : [rec()]), () => (down ? 503 : [rec()])), a = await p.window();
    ok(a.value && a.value.empty && a.value.banner === "No OMNI data came for this window." && /did not deliver them: OMNI_HRO2_1MIN .*, OMNI_HRO_1MIN /.test(p.api.short("omni")) && p.task("OMNI window") === "error", `C07 both fail: said, and listed as failed (${a.value ? p.api.short("omni") : a.error})`);
    down = false; p.api.forget("omni"); const b = await p.window(); near(b.value && b.value.sv.omni.pcn[0], 1.25, "C07 asked again, both are asked again"); eq([p.task("OMNI window"), p.api.short("omni")], ["ok", ""], "C07 and the list follows"); }
  for (const v of [FILLS, FILLS.map(Math.fround), KEYS.map(() => -1e31), KEYS.map(() => 1e31), KEYS.map(() => "")]) for (const d of [true, false]) {
    const r = [rec(0, Object.fromEntries(KEYS.map((k, i) => [k, v[i]])))], o = await panel(d ? r : NODATA, r);
    ok(o.t.length === 1 && [...KEYS, "r0"].every(k => Number.isNaN(o[k][0])) && o.w.ended === "OMNI has no data here.", `C08 fills and blanks are nothing (${v[0]}), and rows of nothing else are no data`); }
  { const over = { bx: 0, bz: -50, ey: -12, beta: 998, pcn: -2, symh: -412, ae: 0 }, o = await panel([rec(0, over)], [rec(0, over)]); for (const k of Object.keys(over)) near(o[k][0], over[k], `C09 ${k} is a value`); }
  { const T = [[5, 400, 0, 1.6, 10.604411003], [4, 500, -10, 2, 8.818460743], [4, 500, 10, 2, 10.359577859], [16, 500, -10, 8, 7.147786553], [5, 1000, -20, 10, 6.322802086], [2, 500, -8.14, 1, 10.22]];   // the audit's, from Python's math
    const r = T.map(([np, v, bz], i) => rec(i * 60, { np, v, bz, pdyn: 99.99 }));
    for (const d of [r, []]) { const o = await panel(d, r); T.forEach((x, i) => { near(o.pdyn[i], x[3], "C10 the pressure from n and V"); near(o.r0[i], x[4], "C10 Shue's distance"); }); } }
  { // C11, F06, C14: the brief says of a row without both V and n "no pressure is formed". None is; the archive's own pressure of that row is still a value of it, and is used, as the audit has it.
    const o = await panel([rec(0, { np: 999.99, pdyn: 3 }), rec(60, { v: 99999.9, pdyn: 3 }), rec(120, { bz: 9999.99 }), rec(180, { v: 0, pdyn: 99.99 })], []);
    for (const i of [0, 1]) { near(o.pdyn[i], 3, "C11 the archive's own pressure"); near(o.r0[i], 9.221932629, "C11 and its distance"); }
    gone(o.r0[2], "C11 no Bz, no distance"); gone(o.r0[3], "C11 V 0"); gone(o.pdyn[3], "C11 V 0, no pressure");
    for (const over of [{ np: 999.99, pdyn: 0 }, { v: 0, pdyn: -1 }, { v: 0, pdyn: 3 }, { np: 0, pdyn: 3 }, { np: -1, pdyn: 3 }]) { const q = await panel([rec(0, over)], [rec(0, over)]); gone(q.pdyn[0], "F06, C14 a pressure of 0 or below"); gone(q.r0[0], "F06, C14 and its distance"); } }
  { const o = await panel([rec(), rec(60)], [rec(-60), rec(0, { pcn: 999.99 }), rec(120)]); eq([...o.pcn], [1.25, NaN, NaN, 1.25], "C13 a missing PC index is not borrowed from the next minute"); }
  for (const [d, h, id] of [[{ after: 900, give: [rec()] }, NODATA, "C15 HRO2 after HRO's no data"], [{ after: 900, give: [rec()] }, 400, "F12 HRO2 after HRO's refusal"]]) { const o = await panel(d, h); near(o.bz[0], -5, id); gone(o.pcn[0], id); }
  { const o = await panel([rec(0, { np: 999.99, pdyn: 99.99 })], [rec(0, { v: 99999.9, pdyn: 99.99 })]); gone(o.pdyn[0], "C16 no pressure from two versions"); gone(o.r0[0], "C16 no distance"); }
  { const o = await panel([rec(0, { bz: "" })], [rec(0, { bz: "" })]); gone(o.bz[0], "C17 a blank cell"); near(o.v[0], 400, "C17 its neighbors stay in place"); near(o.pcn[0], 1.25, "C17"); gone(o.r0[0], "C17 no distance"); }
  for (const [id, h, n] of [["F01", 503, 4], ["F02", new Error("network"), 4], ["F03", BAD, 1]]) {
    const o = await panel([rec(0, { bt: 25 })], h); near(o.bt[0], 25, `${id} HRO2 is drawn`); gone(o.pcn[0], `${id} no PC index`); near(o.r0[0], 10.143451903, `${id} its distance`);
    eq([o.page.for("HRO").length, o.said], [n, "OMNI_HRO_1MIN data from 02:59 to 09:01 UT did not load: CDAWeb did not deliver them."], `${id} HRO asked ${n} times, and said`); }
  { // a range that begins inside a minute still shows that minute; one that begins with the next does not
    const j = joined([rec(60)], [rec(0), rec(60)]); eq([30e3, 60e3].map(ms => Omni.drawn(j, ["bz"], AT + ms, AT + 120e3)), [{ two: true, one: true, pcn: false }, { two: true, one: false, pcn: false }], "whose values a range holds, its first minute with it"); }
  { // under the pointer the figure takes the minute that holds the time, as the view does: at 06:01:00 the one from 06:01
    const src = fs.readFileSync(path.join(TOP, "js/hso.js"), "utf8"), f = (name) => { const m = new RegExp(`\\n  function ${name}\\([\\s\\S]*?\\n  \\}\\n`).exec(src); if (!m) throw new Error(`js/hso.js has no ${name}`); return m[0]; };
    const recordAt = vm.runInNewContext(`(() => { ${f("lower")}${f("recordAt")} return recordAt; })()`), D = { segs: {}, sv: { omni: { dt: 60, t: [30, 90, 150] } } }; eq([0, 59, 60, 61, 119, 120].map(t => recordAt(D, "omni", t)[1]), [0, 0, 1, 1, 1, 2], "the minute under the pointer"); }
  { const o = await panel({ status: 404, body: NODATA }, [rec()]); eq([o.said, o.from("v", 0)], ["", "HRO"], "a 404 with HAPI's 1201 is an empty span, as the archive says it, and no failure"); }
  { // HRO without the PC index, where the archive no longer knows it. HAPI's 1407 comes with a status of 404
    for (const status of [404, 400]) { const p = page([rec()], (k, params) => (params.includes("PC_N_INDEX") ? { status, body: BAD } : [rec(0, { bt: 9 })])), w = (await p.window()).value; eq([p.for("HRO").map(c => c.params.length), w.sv.omni.bt[0], w.sv.omni.pcn[0], w.banner], [[15, 14], 8, NaN, null], `F07 refused with 1407 (status ${status}): HRO is asked once more, without it`); }
    for (const h of [503, NODATA]) { const q = page([rec()], h); await q.window(); ok(q.for("HRO").every(c => c.params.length === 15), "for nothing else is it"); } }
  { const p = page(503, NODATA), a = await p.window(); eq([a.value && a.value.banner, /OMNI_HRO2_1MIN data .* did not deliver them/.test(p.api.short("omni")), p.task("OMNI window")], ["No OMNI data came for this window.", true, "error"], "F09 one failed, one empty: not known"); }
  { const o = await panel([rec(0, Object.fromEntries(KEYS.map((k, i) => [k, FILLS[i]])))], [rec()]); eq([o.v[0], o.np[0], o.bz[0], o.pcn[0], o.from("v", 0), o.from("bz", 0)], [400, 5, -5, 1.25, "HRO", "HRO"], "F13 a row of fills from HRO2 takes nothing from HRO's"); }
  const short = [isoAt(0), ...NORMAL.slice(0, -1)].join(",");
  { const o = await panel([rec()], short); near(o.bz[0], -5, "R01 an HRO row without its PC index"); gone(o.pcn[0], "R01"); }
  { const o = await panel(`${isoAt(0)}\n`, [rec()]); near(o.bz[0], -5, "R02 an HRO2 row of a time alone"); near(o.pcn[0], 1.25, "R02"); }
  for (const [d, h, t, id] of [[[rec(0, { time: "bad-time" })], [rec()], [MID], "R03 a time that cannot be read"], [[rec(), rec()], [rec()], [MID], "R04 a minute sent twice"], [[rec(), rec(10860)], [], [MID], "R06 the end of the span is not in it"], [[], [rec(60), rec()], [MID, MID + 60], "R10 sorted"]]) eq(secs(await panel(d, h)), t, id);
  { const o = await panel([rec(-0.2, { bt: 99 })], [rec()]); eq([...o.bt], [8], "R05 a row off the whole minute is not moved into one"); }
  { const r = [rec(0, { np: 999.99, pdyn: 99.95 })], o = await panel(r, r); near(o.pdyn[0], 99.95, "R07 99.95 nPa", 1e-5); }
  { const o = await panel(NODATA, `${short}\n`); near(o.bz[0], -5, "R08 HRO alone, without its PC index"); gone(o.pcn[0], "R08"); }
  { const lost = NORMAL.slice(); lost.splice(3, 1);          // R09 beside whole rows, a cell short may be any cell: the brief lets a missing last cell pass, and here it cannot be told from one lost inside
    const o = await panel([], [[isoAt(0), ...NORMAL].join(","), [isoAt(60), ...lost].join(",")].join("\n")); eq([secs(o), [...o.bz]], [[MID], [-5]], "R09 a row that lost a cell does not put the speed into Bz"); }


  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log(`  FAIL the checks threw: ${e.stack}`); process.exit(1); });

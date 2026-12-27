/* An answer that lacks a day's file and says nothing of it: what js/hso-live.js makes of it. No network: every answer is made up here.
 *
 *   node tools/short_answers_check.js
 *
 * CDAWeb cuts an answer over two days out of two files. On 2026-12-26 at 05:40 UTC it sent MMS1's orbit for 11 May 2024 without the file of 13 May, with
 * status 200, and a minute later with it. What follows the last record is asked for once more. Something there: the two are joined. Nothing there: the data end
 * there. No answer: what came is drawn, the window says what is missing, and it is not kept.
 * (tools/cut_answers_check.js has the answers that break off, at every place. An answer without its first day looks like a gap in the data. MMS's positions are
 * SSCWeb's then: tools/mms_positions_check.js.)
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const SRC = ["omni", "now-rules", "igrf14", "hso-live"].map(n => new vm.Script(fs.readFileSync(path.join(__dirname, `../js/${n}.js`), "utf8"), { filename: `js/${n}.js` }));
let passes = 0, fails = 0;
const ok = (cond, what) => { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const eq = (v, ref, what) => ok(JSON.stringify(v) === JSON.stringify(ref), `${what}: ${JSON.stringify(v)}, not ${JSON.stringify(ref)}`);
const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, ms = (s) => Date.parse(`${s}Z`), day = (t) => new Date(t).toISOString().slice(0, 10);
const NONE = JSON.stringify({ HAPI: "2.0", status: { code: 1201, message: "OK - no data for time range" } });

/** A visit at `at`. sets: a set's step in seconds and its values at a time; bad(id, text, n): what becomes of the nth answer of that set, from 0
 *  (a text, or a status in place of it). kept: this browser's store, for a second visit to find. */
function visit(at, sets, bad = () => null, kept = new Map()) {
  const asked = [], from = [], others = [], nth = new Map(), text = (r) => (r === undefined ? NONE : r);
  const answer = async (url) => {
    const u = /\/hapi\/data\?/.test(url) && new URL(url), id = u && u.searchParams.get("id"), set = u && sets[id];
    if (u && !set) others.push(id);
    if (!set) return u ? new Response(NONE) : new Response("", { status: 404 });
    const [a, b] = ["time.min", "time.max"].map(k => Date.parse(u.searchParams.get(k))), step = set[0] * 1000, n = nth.get(id) || 0; let s = "";
    nth.set(id, n + 1); asked.push(id); from.push(a);
    for (let t = Math.ceil(a / step) * step; t < b; t += step) s += `${new Date(t).toISOString()},${set[1](t).join()}\n`;
    const x = bad(id, s || undefined, n, u); return typeof x === "number" ? new Response("", { status: x }) : new Response(x === null ? text(s || undefined) : text(x));
  };
  const store = { match: async (k) => (kept.has(k.url || k) ? kept.get(k.url || k).clone() : undefined), put: async (k, r) => { kept.set(k, r); }, delete: async (k) => kept.delete(k.url || k), keys: async () => [...kept.keys()].map(url => ({ url })) };
  const env = { document: { body: null }, location: { search: `?t=${at}`, hash: "" }, console: { warn() {}, log() {}, info() {} }, setTimeout: (f, t, ...x) => setTimeout(f, t >= 1e4 ? t : 0, ...x), clearTimeout, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
    performance, caches: { open: async () => store }, fetch: (u) => (/^assets\//.test(u) ? Promise.resolve(Response.json({})) : answer(String(u))), addEventListener() {}, dispatchEvent: () => true, DecompressionStream,
    ...Object.fromEntries(["Event", "CustomEvent", "URL", "URLSearchParams", "Response", "Blob", "AbortController", "AbortSignal", "DOMException", "TextDecoder", "TextEncoder"].map(k => [k, globalThis[k]])) };
  env.window = env; vm.createContext(env); for (const s of SRC) s.runInContext(env);
  return { api: env.HSO_SOURCE, asked, from, others, kept, word: (k) => (env.HSO_SOURCE.tasks().find(x => x[0] === k) || [])[1] };
}
/** A text without the rows of one day, as CDAWeb leaves a day's file out. */
const without = (s, d) => (s || "").split("\n").filter(l => !l.startsWith(d)).join("\n") || undefined;
const T0 = (at) => ms(at.replace("Z", "")) - 2 * HOUR, times = (S, at) => Array.from(S.t, x => Math.round(T0(at) + x * 1000));
/** How many of a set's answers this browser has kept. */
const stored = (V, id) => [...V.kept.keys()].filter(k => k.includes(`id=${id}`)).length;
const even = (t, step) => t.every((x, i) => !i || x - t[i - 1] === step);

(async () => {
  // ── MMS's ephemeris, a record every 30 s: MMS1's orbit in its four parts is asked for this way ──
  const AT = "2024-05-11T14:41:00Z", MEC = "MMS1_MEC_SRVY_L2_EPHT89D", zero = ms("2024-05-11T00:00:00"), sets = { [MEC]: [30, (t) => [(t - zero) / 1000]] }, A = ms("2024-05-11T14:41:00"), B = ms("2024-05-12T12:11:00"), LAST = ms("2024-05-11T23:59:30");
  const orbit = (V) => V.api.hapi(MEC, ["mms1_mec_r_gse"], A, B, "orbit"), day2 = (s) => without(s, "2024-05-12");
  let V = visit(AT, sets); await orbit(V); eq(V.asked.length, 1, "a whole orbit is asked for once");
  V = visit(AT, sets, (id, s, n) => (n ? null : day2(s))); let r = await orbit(V), t = times(r, AT);
  eq([t.length, t[0], even(t, 30e3), V.asked.length, V.from[1], V.word("orbit")], [2580, A, true, 2, LAST, "ok"], "the orbit without its second day: what follows the last record is asked for, and it is whole and in order");
  ok(Array.from(r.cols[0]).every((x, i) => x === (t[i] - zero) / 1000), "each value stands at its own time");
  let W = visit(AT, sets, undefined, V.kept); eq([(await orbit(W)).n, W.asked.length], [2580, 0], "what was put together is kept, and the next visit asks nothing");
  V = visit(AT, sets, (id, s, n) => (n ? 500 : day2(s))); r = await orbit(V).catch(e => e); eq([r.message, V.word("orbit"), stored(V, MEC)], ["CDAWeb's answer for MMS1_MEC_SRVY_L2_EPHT89D broke off", "error", 0], "no second answer: a tool that needs all of it is told, so is the list, and nothing is kept");
  W = visit(AT, sets, undefined, V.kept); eq([(await orbit(W)).n, W.asked.length], [2580, 1], "…and the next visit has it whole");
  // the last weeks, which the files do not reach yet
  const late = new Date(Date.now() - 20 * DAY).toISOString().slice(0, 10), b = ms(`${late}T12:00:00`); V = visit(`${late}T06:00:00Z`, sets, (id, s) => (s || "").split("\n").filter(l => l && l < `${late}T03`).map(l => `${l}\n`).join("") || undefined);
  r = await V.api.hapi(MEC, ["mms1_mec_r_gse"], b - 12 * HOUR, b, "orbit"); eq([r.n, V.word("orbit"), V.api.short()], [360, "ok", ""], "where the ephemeris ends, nothing is missing");

  // ── a window across midnight, ACE's: the field every 16 s and the plasma every 64 s ──
  const at = "2024-05-11T00:30:00Z", ace = { AC_H0_MFI: [16, () => [1.5, -2.5, 3.5]], AC_H0_SWE: [64, () => [5, 450, 1e5, -450, 10, 5]] }, B_ = "AC_H0_MFI", day1 = (s) => without(s, "2024-05-11");
  const look = async (V) => { const v = await V.api.mission("ace"), t = v.sv.fgm ? times(v.sv.fgm, at) : []; return Object.assign(V, { v, t, days: [...new Set(t.map(day))], n: V.asked.filter(x => x === B_).length, said: V.api.short("ace") }); };
  const open = (bad, kept) => look(visit(at, ace, bad, kept)), LACKS = /^CDAWeb did not say whether AC_H0_MFI has data from .* UT\.$/;
  let w = await open(); eq([w.days, even(w.t, 16e3), w.n, w.said], [["2024-05-10", "2024-05-11"], true, 1, ""], "a whole answer across midnight is asked for once"); const all = w.t.length;
  w = await open((id, s, n) => (id === B_ && !n ? day1(s) : null)); eq([w.t.length, even(w.t, 16e3), w.n, w.said], [all, true, 2, ""], "the field without its second day: asked for once more, whole, and nothing is said");
  w = await open((id, s) => (id === B_ ? day1(s) : null)); eq([w.days, w.n, w.said, stored(w, B_)], [["2024-05-10"], 2, "", 1], "the archive has no field on that day: asked twice, drawn, nothing said, and kept");
  const x = await open((id, s) => (id === B_ ? day1(s) : null), w.kept); eq([x.days, x.n], [["2024-05-10"], 0], "…and the next visit does not ask again");
  w = await open((id, s, n) => (id !== B_ ? null : n === 1 ? 500 : n ? null : day1(s))); ok(LACKS.test(w.said), `no second answer: the window says what is missing: ${w.said}`); eq([w.days, w.n, stored(w, B_)], [["2024-05-10"], 2, 0], "…what came is drawn, and it is not kept");
  const before = w.asked.length; w.api.forget("ace"); await look(w); eq([w.t.length, w.said, w.asked.slice(before)], [all, "", [B_]], "asked again it comes, and nothing else is asked for");
  w = await open((id, s, n) => (id !== B_ ? null : n ? "{\"status\":{\"code\":1500,\"message\":\"Internal server error\"}}" : day1(s))); ok(LACKS.test(w.said) && !stored(w, B_), `an error in place of the second answer is no word that the first was whole: ${w.said}`);
  w = await open((id, s, n) => (!/_H0_/.test(id) ? null : n ? 500 : day1(s))); ok(/AC_H0_MFI/.test(w.said) && /AC_H0_SWE/.test(w.said) && w.v.sv.fgm.t.length && w.v.sv.dis.t.length, `field and plasma, both short: both are drawn, and both are named: ${w.said}`);
  w = await open((id, s, n) => (id !== B_ ? null : n ? 500 : s.slice(0, 30))); eq([w.others.includes("AC_K0_MFI"), !!w.v.sv.dis.t.length, /AC_H0_MFI/.test(w.said)], [true, true, true], "the field broke off in its first line: the field of the other file is asked for, the plasma is drawn, and the field is missed");
  // ── a window within one day ──
  V = visit("2024-05-11T12:00:00Z", ace); await V.api.mission("ace"); eq(V.asked.filter(q => q === B_).length, 1, "a window within one day is asked for once");

  console.log(`${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

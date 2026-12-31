#!/usr/bin/env node
/* How the page's requests wait and end (js/hso-live.js: get(), slot(), opening(), hapiChunked(), ssc()):
 *   - a slow line is not a silent archive: the wait of a request begins again with each piece of the answer, for CDAWeb and for SSCWeb;
 *   - an answer that stops after some pieces is given up 45 s after the last one, and asked for again;
 *   - an archive that says nothing to anyone is asked twice, for 45 s and for 20 s. Then the others that wait for it end too, what is asked after that has
 *     10 s, and the next is not sent for 30 s. A word from it, or "Ask again", ends all that. One that answers others is asked four times;
 *   - a refusal that names its own time is not asked again before it, and not at all by the same request where that is more than half a minute away;
 *   - a page that is left ends its requests at once, also in the pause before another try, and asks for nothing more. Brought back by the browser it loads
 *     again if something was unfinished;
 *   - a piece of a long request that fails for good ends the other pieces of the view's, and a window draws the others;
 *   - an answer without one record is not asked for again at once by the view, and once by a window;
 *   - the view leaves one of the six slots to a window that the address opens;
 *   - CDAWeb is sent three requests in any second and no more, those asked again and the files of its subset service too. Other archives do not wait for that.
 *     The view's first requests take turns with a window's, and its later ones follow. Nothing is left in the line: not with a silent archive, a cancel, a
 *     page that is left, or a clock that is set back.
 * js/hso-live.js runs here on a made-up clock and made-up archives: nothing leaves this machine, and no time is spent waiting.
 * Run: node tools/requests_check.js [another site folder]      (exit status 1 on any failure; under a second)
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const TOP = path.resolve(process.argv[2] || path.join(__dirname, ".."));
let fails = 0, passes = 0;
const ok = (cond, what) => { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } };

/** Time that passes only when nothing else is left to do. */
function clock(start) {
  let now = start, n = 0;
  const line = new Map(), turn = () => new Promise(r => setImmediate(r)), settle = async () => { for (let i = 0; i < 6; i++) await turn(); };
  return {
    get at() { return (now - start) / 1000; },
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } },
    set: (f, ms = 0, ...x) => { line.set(++n, { at: now + Math.max(0, +ms || 0), f: () => f(...x) }); return n; }, clear: (id) => { line.delete(id); },
    /** Lets `s` seconds pass, or less when done() says so. */
    jump(ms) { now += ms; for (const t of line.values()) t.at += ms; },   // (the computer's clock is set; timers do not care)
    async pass(s, done = () => false) {
      const end = now + s * 1000;
      for (await settle(); !done(); await settle()) {
        let k = null; for (const [id, t] of line) if (t.at <= end && (k === null || t.at < line.get(k).at)) k = id;
        if (k === null) { now = end; break; }
        const t = line.get(k); line.delete(k); now = Math.max(now, t.at); t.f();
      }
    },
  };
}
const RULES = fs.readFileSync(path.join(TOP, "js/now-rules.js"), "utf8"), CODE = fs.readFileSync(path.join(TOP, "js/hso-live.js"), "utf8"), TAP = "window.HSO_SOURCE = {";
/** js/hso-live.js at a past moment. `answer(url, n)`: { ms: until the first word, status, headers, body, piece: bytes at once, gap: ms between two, stop: how many
 *  pieces come before it falls silent }, or null for a silent archive. */
async function page(answer, search = "") {
  const C = clock(Date.UTC(2026, 11, 26, 9)), asked = [], on = {};
  const fetch_ = (url, init = {}) => new Promise((res, rej) => {
    if (!/^https/.test(url)) { rej(new TypeError("no such file here")); return; }
    const me = { url, at: C.at, ended: null }, n = asked.filter(x => x.url === url).length + 1, a = answer(url, n), sig = init.signal; asked.push(me);
    let ctl = null;
    const end = () => { me.ended = me.ended ?? C.at; const e = new DOMException("aborted", "AbortError"); rej(e); if (ctl) try { ctl.error(e); } catch (x) { /* it had ended */ } };
    if (sig) { if (sig.aborted) { end(); return; } sig.addEventListener("abort", end); }
    if (!a) return;
    C.set(() => {
      if (me.ended !== null) return;
      const body = Buffer.from(a.body || ""), piece = a.piece || body.length || 1; let o = 0, k = 0;
      const stream = new ReadableStream({ start(c) { ctl = c; } }), next = () => {
        if (me.ended !== null || k === a.stop) return;
        if (o >= body.length) { me.ended = C.at; ctl.close(); return; }
        ctl.enqueue(new Uint8Array(body.subarray(o, o + piece))); o += piece; k++; C.set(next, a.gap || 0);
      };
      res(new Response(stream, { status: a.status || 200, headers: a.headers || {} })); next();
    }, a.ms || 0);
  });
  const env = { document: { body: null, hidden: false, addEventListener() {} }, location: { search: `?t=2015-10-16T13:07:00Z${search}`, hash: "", reload() { env.reloaded = true; } }, console: { warn() {}, log() {}, info() {}, error() {} },
    setTimeout: C.set, clearTimeout: C.clear, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, requestIdleCallback: () => 0, performance, fetch: (u, i) => fetch_(String(u), i),
    addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); }, dispatchEvent: (e) => { (on[e.type] || []).forEach(f => f(e)); return true; }, DecompressionStream, Date: C.Date,
    ...Object.fromEntries(["Event", "CustomEvent", "URL", "URLSearchParams", "Response", "ReadableStream", "Blob", "AbortController", "AbortSignal", "DOMException", "TextDecoder", "TextEncoder"].map(k => [k, globalThis[k]])) };
  env.window = env;
  if (!CODE.includes(TAP)) throw new Error(`js/hso-live.js has no "${TAP}"`);
  vm.createContext(env); vm.runInContext(RULES, env);
  vm.runInContext(CODE.replace(TAP, `window.TAP = { get, opening, ssc, hapi, hapiChunked, slot, turn: typeof turn === "function" ? turn : null, kept, state: () => ({ active, queue: queue.length, ...(typeof line === "object" ? { line: line.length } : {}) }) }; ${TAP}`), env, { filename: "js/hso-live.js" });
  await C.pass(0);
  return { C, asked, T: env.TAP, env };
}
/** What becomes of a promise: { v } or { e }, and the second it came to it. */
const gone0 = (p) => p.env.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
const watch = (C, p) => { const w = {}; p.then(v => { w.v = v; }, e => { w.e = e; }).finally(() => { w.at = C.at; }); return w; };
const CDA = "https://cdaweb.gsfc.nasa.gov/hapi/data?id=TEST", KB = 1024;
const csv = (n) => Array.from({ length: n }, (_, i) => `${new Date(Date.UTC(2015, 9, 16, 12) + i * 1000).toISOString()},${i}.000000`).join("\n") + "\n";
const places = (ids, n) => JSON.stringify(["r", { Result: ["r", { StatusCode: "SUCCESS", Data: ["l", ids.map(id => ["s", { Id: id,
  Coordinates: ["l", [["c", { CoordinateSystem: "GSE", X: ["l", Array(n).fill(63712.123456)], Y: ["l", Array(n).fill(0)], Z: ["l", Array(n).fill(0)] }]]],
  Time: ["l", Array.from({ length: n }, (_, i) => ["g", new Date(Date.UTC(2015, 9, 16, 12) + i * 6e4).toISOString()])] }])] }] }]);

(async () => {
  // ── a line of 25 kB/s ──
  const slow = { ms: 500, piece: 16 * KB, gap: 640 }, long = csv(60000);
  let p = await page(() => ({ ...slow, body: long })), w = watch(p.C, p.T.get(CDA));
  await p.C.pass(600, () => w.at !== undefined);
  ok(w.v && (await w.v.text()).length === long.length && p.asked.length === 1, `CDAWeb at 25 kB/s, ${Math.round(long.length / KB)} kB: ${w.v ? "whole" : w.e} at ${w.at} s after ${p.asked.length} request(s)`);
  ok(w.at > 60, `(that download takes longer than any one wait: ${w.at} s)`);
  const ids = ["mms1", "geotail"], far = places(ids, 12000);
  p = await page(() => ({ ...slow, body: far })); let bytes = 0; w = watch(p.C, p.T.ssc(ids, Date.UTC(2015, 9, 16, 12), Date.UTC(2015, 9, 16, 15), { add: (n) => { bytes += n; } }));
  await p.C.pass(600, () => w.at !== undefined);
  ok(w.v && ids.every(id => w.v[id] && w.v[id].t.length === 12000) && p.asked.length === 1, `SSCWeb at 25 kB/s, ${Math.round(far.length / KB)} kB: ${w.v ? "whole" : w.e} at ${w.at} s after ${p.asked.length} request(s)`);
  ok(bytes === far.length, `SSCWeb says how much has come: ${bytes} of ${far.length}`);
  // ── the archive that is slow is not called silent ──
  p = await page(() => ({ ...slow, body: long })); w = watch(p.C, p.T.opening((o) => p.T.get(CDA, { signal: o.signal }, 45000)));
  await p.C.pass(600, () => w.at !== undefined);
  ok(w.v, `opening() waits while pieces come, also where nobody counts them: ${w.v ? "whole" : w.e} at ${w.at} s`);
  // ── a stream that stops ──
  p = await page((u, n) => (n === 1 ? { ...slow, body: long, stop: 1 } : { ms: 100, body: long })); w = watch(p.C, p.T.get(CDA));
  await p.C.pass(600, () => w.at !== undefined);
  ok(p.asked.length === 2 && Math.abs(p.asked[0].ended - 45.5) < 0.1 && Math.abs(p.asked[1].at - 47) < 0.1, `a stream that stops after its first piece at 0.5 s is given up at 45.5 s and asked for again at 47 s: ${p.asked.map(x => `${x.at}–${x.ended}`).join(", ")}`);
  ok(w.v && (await w.v.text()).length === long.length, "and the second answer is whole");
  // ── an archive that says nothing to anyone ──
  const ESA = "https://csa.esac.esa.int/csa-sl-tap/data?", first = (p, u, o) => watch(p.C, p.T.get(u, o));
  p = await page(() => null); w = first(p, `${CDA}1`); await p.C.pass(20); let late = first(p, `${CDA}2`), asks = first(p, `${ESA}1`, undefined); await p.C.pass(600, () => w.at !== undefined && late.at !== undefined);
  ok(w.e && p.asked.filter(x => x.url === `${CDA}1`).length === 2 && Math.abs(w.at - 66.5) < 0.2, `asked twice, for 45 s and for 20 s: given up at ${w.at} s`); ok(late.e && Math.abs(late.at - w.at) < 0.2, `and the one that has waited for it since 20 s ends with it: ${late.at} s`);
  w = first(p, `${CDA}3`); const t3 = p.C.at; await p.C.pass(60, () => w.at !== undefined); ok(w.e && p.asked.filter(x => x.url === `${CDA}3`).length === 1 && Math.abs(w.at - t3 - 10) < 0.1, `what is asked after that has 10 s: ${w.at - t3} s`);
  w = first(p, `${CDA}4`); await p.C.pass(5, () => w.at !== undefined); ok(w.e && !p.asked.some(x => x.url === `${CDA}4`) && /CDAWeb does not answer/.test(w.e.message), `and the next is not sent: ${w.e}`);
  await p.C.pass(31); w = first(p, `${CDA}5`); await p.C.pass(60, () => w.at !== undefined); ok(p.asked.filter(x => x.url === `${CDA}5`).length === 1, "half a minute later one is sent again");
  p.env.HSO_SOURCE.forget("thd"); w = first(p, `${CDA}6`); await p.C.pass(600, () => w.at !== undefined); ok(p.asked.filter(x => x.url === `${CDA}6`).length === 2, "after a click on Ask again it has all its time");
  await p.C.pass(600, () => asks.at !== undefined); ok(asks.e && p.asked.filter(x => /esac/.test(x.url)).map(x => x.ended - x.at).join() === "45,45", `ESA's archive, which packs a file for each question, has 45 s twice: ${p.asked.filter(x => /esac/.test(x.url)).map(x => x.ended - x.at)}`);
  let up = false; p = await page((u) => (up ? { ms: 100, body: csv(5) } : null)); w = first(p, `${CDA}1`); await p.C.pass(600, () => w.at !== undefined); up = true; w = first(p, `${CDA}2`); await p.C.pass(5); const w3 = first(p, `${CDA}3`); await p.C.pass(5); ok(w.v && w3.v, "once it says something again, all is as before");
  // (one request that it sits on, while it answers others)
  p = await page((u) => (/STUCK/.test(u) ? null : { ms: 100, body: csv(5) })); w = first(p, `${CDA}STUCK`); for (let i = 0; i < 40 && w.at === undefined; i++) { first(p, `${CDA}${i}`); await p.C.pass(5, () => w.at !== undefined); } await p.C.pass(600, () => w.at !== undefined);
  ok(w.e && p.asked.filter(x => /STUCK/.test(x.url)).length === 4 && Math.abs(w.at - 190.5) < 0.2, `one that answers others and sits on this is asked four times, 45 s each: given up at ${w.at} s`);

  // ── a refusal that names its own time (Retry-After; helios-website issue 36) ──
  for (const status of [429, 503]) for (const [retry, at, what] of [["20", [0, 20], "seconds, later than its own 1.5 s"], ["DATE", [0, 25], "a date"], ["1", [0, 1.5], "earlier than its own"], [null, [0, 1.5], "none"], ["soon", [0, 1.5], "a word"]]) {
    let P = null; P = p = await page((u, n) => (n > 1 ? { body: csv(5) } : { status, headers: retry ? { "Retry-After": retry === "DATE" ? new Date(Date.UTC(2026, 11, 26, 9) + 25e3).toUTCString() : retry } : {} })); w = watch(p.C, p.T.get(CDA)); await p.C.pass(100, () => w.at !== undefined);
    ok(w.v && w.v.status === 200 && p.asked.length === 2 && at.every((s, i) => Math.abs(p.asked[i].at - s) < 0.1), `HTTP ${status}, ${what}: asked at ${p.asked.map(x => x.at).join(" and ")} s, not ${at.join(" and ")}`); }
  p = await page(() => ({ status: 503, headers: { "Retry-After": "3600" } })); w = watch(p.C, p.T.get(CDA)); await p.C.pass(100, () => w.at !== undefined); ok(w.v && w.v.status === 503 && p.asked.length === 1 && w.at < 0.1, `an hour: given up at once, after ${p.asked.length} request(s), at ${w.at} s`);
  p = await page((u) => (/esac/.test(u) ? { body: csv(5) } : { status: 429, headers: { "Retry-After": "20" } })); w = watch(p.C, p.T.get(CDA)); await p.C.pass(3); const free = watch(p.C, p.T.get(`${ESA}9`)); await p.C.pass(1); ok(free.v && free.at < 3.2, `another archive answers meanwhile: at ${free.at} s`); gone0(p); await p.C.pass(100); ok(w.e && w.at === 4 && p.asked.filter(x => x.url === CDA).length === 1, `leaving in that pause ends it at once: ${w.at} s`);

  // ── the page is left ──
  const gone = (p, type, o = {}) => p.env.dispatchEvent(Object.assign(new Event(type), o)), six = (p, n = 9) => Array.from({ length: n }, (_, i) => watch(p.C, p.T.slot(() => p.T.get(`${CDA}${i}`))));
  p = await page(() => null); let all = six(p); await p.C.pass(3);
  ok(p.asked.length === 6 && p.T.state().queue === 3, `(six requests on their way, three in line: ${p.asked.length}, ${p.T.state().queue})`);
  gone(p, "pagehide", { persisted: true }); await p.C.pass(600);
  ok(p.asked.length === 6 && p.asked.every(x => x.ended === 3), `leaving at 3 s ends all six at 3 s, and none follows: ${p.asked.length} requests, ended at ${p.asked.map(x => x.ended).join(", ")}`);
  ok(all.every(x => x.e && x.at === 3) && p.T.state().active === 0 && p.T.state().queue === 0, `nothing of them is left: ${JSON.stringify(p.T.state())}`);
  gone(p, "pageshow", { persisted: true });
  ok(p.env.reloaded, "brought back by the browser with something unfinished, the page loads again");
  p = await page(() => ({ status: 503 })); w = watch(p.C, p.T.get(CDA)); await p.C.pass(1); gone(p, "pagehide", { persisted: true }); await p.C.pass(600);
  ok(p.asked.length === 1 && w.e && w.at === 1, `leaving in the first pause between two tries: ${p.asked.length} request(s), ended at ${w.at} s`);
  p = await page(() => ({ ms: 100, body: csv(5) })); w = watch(p.C, p.T.get(CDA)); await p.C.pass(5); gone(p, "pagehide", { persisted: true }); gone(p, "pageshow", { persisted: true });
  const w2 = watch(p.C, p.T.get(CDA)); await p.C.pass(5);
  ok(w.v && !p.env.reloaded && w2.v, "with nothing unfinished it is as it was, and can ask again");
  // ── the caller's own cancel, in a pause ──
  p = await page(() => ({ status: 503 })); const ac = new AbortController(); w = watch(p.C, p.T.get(CDA, { signal: ac.signal })); await p.C.pass(1); ac.abort(); await p.C.pass(600);
  ok(p.asked.length === 1 && w.e && w.at === 1, `a cancel in the first pause: ${p.asked.length} request(s), ended at ${w.at} s`);
  // ── one piece of three fails for good: the view does without all three, a window draws the others and names what is missing ──
  p = await page((u) => (/time.min=2015-10-16T08/.test(u) ? { ms: 100, status: 503 } : null)); w = watch(p.C, p.T.hapiChunked("TEST", ["x"], Date.UTC(2015, 9, 16), Date.UTC(2015, 9, 17), 3, false, { view: true })); await p.C.pass(600, () => w.at !== undefined);
  const at = w.at; await p.C.pass(600); const others = p.asked.filter(x => !/time.min=2015-10-16T08/.test(x.url));
  ok(w.e && Math.abs(at - 10.9) < 0.1, `(its four tries end at ${at} s)`);
  ok(others.length === 2 && others.every(x => x.ended === at) && p.T.state().active === 0, `the two other pieces end with it: ${others.map(x => `${x.at}–${x.ended}`).join(", ")}, ${p.asked.length} requests in all`);
  const day = (h) => Array.from({ length: 480 }, (_, i) => `${new Date(Date.UTC(2015, 9, 16, h, i)).toISOString()},1\n`).join("");
  p = await page((u) => { const h = +/time.min=2015-10-16T(\d\d)/.exec(u)[1]; return h === 8 ? { ms: 100, status: 503 } : { ms: 12000, body: day(h) }; }); w = watch(p.C, p.T.hapiChunked("TEST", ["x"], Date.UTC(2015, 9, 16), Date.UTC(2015, 9, 17), 3)); await p.C.pass(600, () => w.at !== undefined);
  ok(w.v && w.v.n === 960 && w.v.short.length === 1 && w.v.short[0].from === Date.UTC(2015, 9, 16, 8), `a window has the two other pieces, and the third is named: ${w.v ? `${w.v.n} rows, ${(w.v.short || []).length} missing` : w.e}`);

  // ── not one record in the answer ──
  const A = Date.UTC(2015, 9, 16), B = A + 36e5, hour = (p, P) => p.T.hapi("TEST", ["x"], A, B, undefined, undefined, P), HTML = `<!doctype html><html><body>Down for maintenance. ${"x".repeat(600)}</body></html>`;
  for (const [what, body, most] of [["nothing", "", 2], ["half a record", "2015-10-16T00:0", 2], ["a web page", HTML, 1]]) for (const view of [true, false]) {
    p = await page(() => ({ ms: 100, body })); w = watch(p.C, view ? p.T.opening((P) => hour(p, P)) : hour(p)); await p.C.pass(50, () => w.at !== undefined);
    ok(p.asked.length === (view ? 1 : most) && (w.e || w.v && !w.v.n && w.v.short), `${what} in place of the records, for ${view ? "the view" : "a window"}: ${p.asked.length} request(s), and it is missing (${w.e || JSON.stringify(w.v)})`);
    const n = p.asked.length; w = watch(p.C, view ? p.T.opening((P) => hour(p, P)) : hour(p)); await p.C.pass(50, () => w.at !== undefined); ok(p.asked.length > n, `…and it is asked for again in the next round (${p.asked.length - n})`);
  }
  for (const [what, body] of [["nothing", ""], ["a web page", HTML]]) { p = await page(() => ({ ms: 100, body })); w = watch(p.C, p.T.ssc(["themisa"], A, B)); await p.C.pass(50, () => w.at !== undefined); ok(w.e && p.asked.length === 1, `${what} from SSCWeb: ${p.asked.length} request(s), ${w.e || "no error"}`); }

  // ── a place for the window ──
  for (const [search, of] of [["&solo=thd", 5], ["&open=thd,omni", 5], ["", 6]]) {
    p = await page((u) => (/WINDOW/.test(u) ? { ms: 300, body: csv(5) } : null), search); for (let i = 0; i < 8; i++) watch(p.C, p.T.opening((P) => hour(p, P))); await p.C.pass(1);
    const n = p.asked.length; w = watch(p.C, p.T.hapi("WINDOW", ["x"], A, B)); await p.C.pass(5, () => w.at !== undefined);
    ok(n === of && !!w.v === (of < 6), `with "${search}" and a silent archive the view holds ${n} of the six slots, and a window's request ${w.v ? `has its answer after ${w.at - 1} s` : "waits"}`);
  }
  // (the second round, a minute on: the view is up)
  p = await page((u) => (/WINDOW/.test(u) ? { ms: 300, body: csv(5) } : null)); await p.C.pass(5); for (let i = 0; i < 8; i++) watch(p.C, p.T.opening((P) => hour(p, P))); await p.C.pass(1);
  w = watch(p.C, p.T.hapi("WINDOW", ["x"], A, B)); await p.C.pass(5, () => w.at !== undefined); ok(w.v && p.asked.length === 6 && w.at < 7, `once the view is up, any window has its place: ${w.v ? `an answer after ${(w.at - 6).toFixed(1)} s` : "it waits"}`);

  // ── three requests a second to CDAWeb ──
  const perSecond = (xs) => Math.max(0, ...xs.map(x => xs.filter(y => y.at >= x.at && y.at < x.at + 0.999).length)), cdaOf = (p) => p.asked.filter(x => /cdaweb/.test(x.url)), slots = (p, n, o = {}) => Array.from({ length: n }, (_, i) => { const u = `${o.at || CDA}${o.name || "Q"}${i}`; return watch(p.C, p.T.slot(() => p.T.get(u), o.first, o.view, u)); });
  p = await page(() => ({ ms: 100, body: csv(5) })); all = slots(p, 12); await p.C.pass(60, () => all.every(x => x.at !== undefined));
  ok(all.every(x => x.v) && perSecond(cdaOf(p)) === 3 && Math.abs(p.C.at - 3.1) < 0.1, `twelve at once: at most ${perSecond(cdaOf(p))} in a second, all in at ${p.C.at} s`);
  ok(cdaOf(p).slice(0, 3).every(x => x.at === 0), "the first three leave at once");
  p = await page((u, n) => (n < 3 ? { ms: 50, status: 503 } : { ms: 50, body: csv(5) })); all = slots(p, 9); await p.C.pass(120, () => all.every(x => x.at !== undefined));
  ok(all.every(x => x.v && x.v.ok) && cdaOf(p).length === 27 && perSecond(cdaOf(p)) === 3, `those asked again count: ${cdaOf(p).length} requests, at most ${perSecond(cdaOf(p))} in a second, all in at ${p.C.at} s`);
  p = await page(() => ({ ms: 100, body: csv(5) })); all = Array.from({ length: 10 }, (_, i) => watch(p.C, p.T.get(`${CDA}D${i}`))); await p.C.pass(60, () => all.every(x => x.at !== undefined)); ok(all.every(x => x.v) && perSecond(cdaOf(p)) === 3, `and those that ask without the queue: ${perSecond(cdaOf(p))} in a second`);
  p = await page(() => ({ ms: 100, body: csv(5) })); all = slots(p, 9); const else_ = slots(p, 3, { at: "https://sscweb.gsfc.nasa.gov/WS/sscr/2/" }); await p.C.pass(1, () => else_.every(x => x.at !== undefined));
  ok(else_.every(x => x.v) && p.C.at < 0.3, `other archives do not wait for that: SSCWeb's three are in at ${p.C.at} s, with ${p.T.state().queue} for CDAWeb in the queue`);
  // (what this browser holds is not asked for: no turn)
  p = await page(() => ({ ms: 10, body: csv(5) })); const keep = () => p.T.kept(`${CDA}K`, () => p.T.slot(async () => new Uint8Array(await (await p.T.get(`${CDA}K`)).arrayBuffer()), true, false, `${CDA}K`)); w = watch(p.C, keep()); await p.C.pass(5); const from = p.C.at; all = slots(p, 3); const held = watch(p.C, keep()); await p.C.pass(0.5); ok(w.v && held.v && held.at === from && p.asked.length === 4, `a kept answer takes no turn: at ${held.at - from} s, ${p.asked.length} requests`);
  // (whose come first)
  const order = (p) => { const out = []; for (const x of cdaOf(p)) (out[Math.round(x.at)] = out[Math.round(x.at)] || []).push(x.url.slice(CDA.length)); return out.map(g => g.sort().join("")).join(" "); };   // (second by second)
  p = await page(() => ({ ms: 100, body: csv(5) }), "&open=1"); all = [...slots(p, 3, { view: "later", name: "L" }), ...slots(p, 4, { name: "R" }), ...slots(p, 4, { view: true, name: "V" }), ...slots(p, 4, { first: true, name: "W" })]; await p.C.pass(60, () => all.every(x => x.at !== undefined));
  ok(all.every(x => x.v) && order(p) === "L0L1V0 V1W0W1 V2V3W2 L2R0W3 R1R2R3", `the view's first requests take turns with the window's, and the rest follows: ${order(p)}`);
  p = await page(() => ({ ms: 100, body: csv(5) })); all = slots(p, 9, { first: true, name: "A" }); await p.C.pass(0.5); all.push(...slots(p, 3, { first: true, name: "B" })); await p.C.pass(60, () => all.every(x => x.at !== undefined));
  ok(order(p) === "A0A1A2 B0B1B2 A3A4A5 A6A7A8", `what was asked for last goes first, in its own order: ${order(p)}`);
  // (the magnetometers')
  p = await page(() => ({ ms: 100, body: csv(5) })); all = slots(p, 12); await p.C.pass(0.1); const back = watch(p.C, p.T.turn(null, { low: true })), lone = await page(() => null), idle = watch(lone.C, lone.T.turn(null, { low: true })); await lone.C.pass(0.1); await p.C.pass(60, () => back.at !== undefined);
  ok(idle.at === 0 && back.at >= 1.9 && back.at < 3.1, `one in the background leaves at once where nothing waits (${idle.at} s), and after 2 s or so where much does (${back.at} s)`);
  // (nothing stays)
  p = await page(() => null); all = slots(p, 20); await p.C.pass(3600, () => all.every(x => x.at !== undefined)); ok(all.every(x => x.e) && Object.values(p.T.state()).every(n => n === 0), `with CDAWeb silent all twenty end, the last at ${Math.round(p.C.at)} s, and none is left: ${JSON.stringify(p.T.state())}`);
  p = await page(() => ({ ms: 100, body: csv(5) })); const acs = Array.from({ length: 12 }, () => new AbortController()); all = acs.map((c, i) => watch(p.C, p.T.get(`${CDA}C${i}`, { signal: c.signal }))); await p.C.pass(0.5); acs.slice(3, 9).forEach(c => c.abort()); await p.C.pass(60, () => all.every(x => x.at !== undefined));
  ok(all.slice(3, 9).every(x => x.e && x.at === 0.5) && all.slice(9).every(x => x.v && x.at < 1.2) && p.asked.length === 6, `six that are given up in the line end at once and send nothing, and those behind them take their places: ${p.asked.length} requests, ${JSON.stringify(p.T.state())}`);
  p = await page(() => null); all = [...slots(p, 12), ...Array.from({ length: 5 }, (_, i) => watch(p.C, p.T.get(`${CDA}G${i}`)))]; await p.C.pass(0.5); gone(p, "pagehide", { persisted: true }); await p.C.pass(600);
  ok(all.every(x => x.e && x.at === 0.5) && p.asked.length === 3 && Object.values(p.T.state()).every(n => n === 0), `a page that is left while they wait: all end at once, ${p.asked.length} had left, ${JSON.stringify(p.T.state())}`);
  for (const [what, ms] of [["an hour back", -36e5], ["an hour on", 36e5]]) { p = await page(() => ({ ms: 100, body: csv(5) })); all = slots(p, 9); await p.C.pass(0.5); p.C.jump(ms); const n = p.asked.length; await p.C.pass(30, () => all.every(x => x.at !== undefined)); ok(n === 3 && all.every(x => x.v), `the clock is set ${what}: ${all.filter(x => x.v).length} of 9 come`); }

  console.log(fails ? `requests_check: ${passes} checks passed, ${fails} FAILED` : `requests_check: all ${passes} checks passed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

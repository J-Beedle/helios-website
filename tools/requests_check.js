#!/usr/bin/env node
/* How the page's requests wait and end (js/hso-live.js: get(), slot(), opening(), hapiChunked(), ssc()):
 *   - a slow line is not a silent archive: the wait of a request begins again with each piece of the answer, for CDAWeb and for SSCWeb;
 *   - an answer that stops after some pieces is given up 45 s after the last one, and asked for again;
 *   - a page that is left ends its requests at once, also in the pause before another try, and asks for nothing more. Brought back by the browser it loads
 *     again if something was unfinished;
 *   - a piece of a long request that fails for good ends the other pieces of the view's, and a window draws the others;
 *   - an answer without one record is not asked for again at once by the view, and once by a window;
 *   - the view leaves one of the six slots to a window that the address opens.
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
const CODE = fs.readFileSync(path.join(TOP, "js/hso-live.js"), "utf8"), TAP = "window.HSO_SOURCE = {";
/** js/hso-live.js at a past moment. `answer(url, n)`: { ms: until the first word, status, body, piece: bytes at once, gap: ms between two, stop: how many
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
      res(new Response(stream, { status: a.status || 200 })); next();
    }, a.ms || 0);
  });
  const env = { document: { body: null, hidden: false, addEventListener() {} }, location: { search: `?t=2015-10-16T13:07:00Z${search}`, hash: "", reload() { env.reloaded = true; } }, console: { warn() {}, log() {}, info() {}, error() {} },
    setTimeout: C.set, clearTimeout: C.clear, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, requestIdleCallback: () => 0, performance, fetch: (u, i) => fetch_(String(u), i),
    addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); }, dispatchEvent: (e) => { (on[e.type] || []).forEach(f => f(e)); return true; }, DecompressionStream, Date: C.Date,
    ...Object.fromEntries(["Event", "CustomEvent", "URL", "URLSearchParams", "Response", "ReadableStream", "Blob", "AbortController", "AbortSignal", "DOMException", "TextDecoder", "TextEncoder"].map(k => [k, globalThis[k]])) };
  env.window = env;
  if (!CODE.includes(TAP)) throw new Error(`js/hso-live.js has no "${TAP}"`);
  vm.runInNewContext(CODE.replace(TAP, `window.TAP = { get, opening, ssc, hapi, hapiChunked, slot, state: () => ({ active, queue: queue.length }) }; ${TAP}`), env, { filename: "js/hso-live.js" });
  await C.pass(0);
  return { C, asked, T: env.TAP, env };
}
/** What becomes of a promise: { v } or { e }, and the second it came to it. */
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
  p = await page(() => null); w = watch(p.C, p.T.get(CDA)); await p.C.pass(600, () => w.at !== undefined);
  ok(w.e && p.asked.length === 4 && Math.abs(w.at - 190.5) < 0.2, `a silent archive is asked four times, 45 s each: ${p.asked.length} times, given up at ${w.at} s`);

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

  console.log(fails ? `requests_check: ${passes} checks passed, ${fails} FAILED` : `requests_check: all ${passes} checks passed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

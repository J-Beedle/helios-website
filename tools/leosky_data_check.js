#!/usr/bin/env node
/* The LEO view's data layer (js/leo-sky-data.js) and GPU slots (js/leo-sky-gl.js) against the rules the Mac app keeps
 * (UCalgaryGate, AuroraOverlayModel) and the findings of the web ASI review of 2026-12-16:
 *   - the request gate: a rest that began while a request waited refuses it unsent; Retry-After is kept to, 30 s at least
 *     and a rest is never shortened; a request holds its place until its body is read; a timeout or a 5xx is asked once
 *     more after 2 s (not a 404, a 429, a request no longer wanted, or a POST); a 200 to a ranged request reads only
 *     the range;
 *   - a montage dropped while its body downloads answers null and is asked again (it used to stay a rejected promise);
 *   - the montage cache holds at most 64 MB;
 *   - a lookup's id names its network, so THEMIS ATHA and TREx RGB ATHA (one skymap file name) take different GPU slots;
 *   - the site's own files: a failure to read one is asked again, a 404 is kept.
 * fetch is stubbed: nothing leaves this machine. The skymaps are the site's own (assets/data/live/skymaps2).
 * Run: node tools/leosky_data_check.js      (exit status 1 on any failure; ~15 s, the gate's pace)
 */
"use strict";
const fs = require("fs"), path = require("path");
global.window = globalThis;
const SM = require("../js/skymosaic.js");
globalThis.SkyMosaic = SM;
const TOP = path.join(__dirname, "..");

let fails = 0, passes = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
function eq(v, ref, what) { ok(v === ref, `${what}: ${v} vs ${ref}`); }
const near = (v, ref, tol, what) => ok(v != null && Math.abs(v - ref) <= tol, `${what}: ${v} vs ${ref} (±${tol})`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** f(pass) with the clocks in hand, so that nothing in it goes by how busy this computer is: setTimeout and Date stand still but for pass(ms), and the clock by which the page parts its work
 *  over its frames (performance.now: 7 ms a frame) goes on by 2 ms each time that the page looks at it. */
async function byHand(now, f) {
  const { mock } = require("node:test"), real = performance.now; let work = 0;
  mock.timers.enable({ apis: ["setTimeout", "Date"], now }); performance.now = () => Date.now() - now + (work += 2);
  try { return await f(async (ms) => { mock.timers.tick(ms); for (let q = 0; q < 12; q++) await new Promise((r) => setImmediate(r)); }); } finally { mock.timers.reset(); performance.now = real; }
}
/** A new copy of the data layer (its gate, rests and caches start empty). */
function fresh() { const p = require.resolve("../js/leo-sky-data.js"); delete require.cache[p]; return require(p); }
const settle = (p) => p.then((v) => ["ok", v], (e) => ["err", e]);
/** A body that sends `chunk` bytes now and closes after `ms` (or errors when `signal` aborts). */
function slowBody(ms, signal, chunk = 1000) {
  let ctl, timer;
  const s = new ReadableStream({ start(c) { ctl = c; c.enqueue(new Uint8Array(chunk)); timer = setTimeout(() => c.close(), ms); } });
  if (signal) signal.addEventListener("abort", () => { clearTimeout(timer); try { ctl.error(new DOMException("aborted", "AbortError")); } catch (e) { /* closed */ } });
  return s;
}
/** Serves the site's own files from this checkout; everything else goes to `other`. */
function serve(other) {
  return (url, init = {}) => {
    if (/^assets\//.test(url)) {
      const p = path.join(TOP, url);
      return Promise.resolve(fs.existsSync(p) ? new Response(fs.readFileSync(p), { status: 200 }) : new Response("no", { status: 404 }));
    }
    return other(url, init);
  };
}
const U = (k) => `https://data.phys.ucalgary.ca/test/${k}`;

// The checks wait on real clocks, so without an argument three processes share them; "1", "2" and "3" run a share each.
const SHARE = +process.argv[2] || 0;
if (!SHARE) {
  const run = (k) => new Promise((done) => { const c = require("node:child_process").spawn(process.execPath, [__filename, String(k)]); let out = ""; c.stdout.on("data", d => { out += d; }); c.stderr.on("data", d => { out += d; }); c.on("close", (code) => done({ out, code })); });
  Promise.all([1, 2, 3].map(run)).then((all) => {
    let p = 0, f = 0;
    for (const { out, code } of all) { const m = /(\d+) passed, (\d+) failed\s*$/.exec(out); if (m) { p += +m[1]; f += +m[2]; } else f++; process.stdout.write(out.replace(/\n?\d+ passed, \d+ failed\s*$/, "\n")); if (code && !(m && +m[2])) f++; }
    console.log(`\n${p} passed, ${f} failed`); process.exit(f ? 1 : 0);
  });
}
let block = 0;
/** Whether this process runs the next block: the gate's go to the first (they mind the clock), the model's to all in turn. */
const mine = (of) => (of === 1 ? SHARE === 1 : block++ % 3 === SHARE - 1);

if (SHARE) (async () => {
  console.log("The gate: a rest that began while a request waited refuses it unsent; Retry-After, 30 s at least");
  if (mine(1)) {
    const D = fresh(), G = D._test.gated;
    let sent = 0;
    globalThis.fetch = (url) => { sent++; return Promise.resolve(/first/.test(url) ? new Response("", { status: 429, headers: { "Retry-After": "5" } }) : new Response("x", { status: 200 })); };
    const all = ["first", "b", "c", "d", "e"].map((k) => settle(G(U(k))));
    const r = await Promise.all(all);
    eq(sent, 3, "requests sent (the two that waited for the next second were refused)");
    ok(r[0][0] === "err" && r[0][1].kind === "transient" && !r[0][1].retry, "the 429: transient, not asked again");
    ok(r[3][0] === "err" && /resting/.test(r[3][1].message) && r[4][0] === "err" && /resting/.test(r[4][1].message), "d and e refused: resting");
    const rest = D.resting().ucalgary;
    ok(rest > 29e3 && rest <= 30e3, `Retry-After 5 s rests 30 s (${(rest / 1000).toFixed(1)} s)`);
    ok(D.resting().aurorax === 0, "AuroraX not resting");
    eq((await settle(G(U("f"))))[1].message, "ucalgary resting", "asked during the rest: refused at once");
    eq(sent, 3, "and not sent");
    // (helios-website issue 36: no longer ten minutes at most; the clock set back; a later answer lengthens a rest and never shortens it)
    for (const [says, s, what] of [[["120"], 120, "seconds"], [[new Date(Date.now() + 90e3).toUTCString()], 90, "an HTTP date"], [[new Date(Date.now() + 9e6).toUTCString()], 9000, "two and a half hours"], [["soon"], 30, "a word"], [[null], 30, "a hidden header"], [["900", "7200", "60"], 7200, "three on their way: the latest time"]]) {
      const D = fresh(), G = D._test.gated, line = []; globalThis.fetch = () => new Promise((res) => line.push(res)); const all = says.map((_, i) => settle(G(U(`r${i}`)))); while (line.length < says.length) await new Promise((r) => setTimeout(r, 5));
      for (const [i, retry] of says.entries()) { line[i](new Response("", { status: 429, headers: retry ? { "Retry-After": retry } : {} })); await all[i]; } const is = D.resting().ucalgary / 1000; ok(Math.abs(is - s) < 2, `Retry-After, ${what}: a rest of ${s} s (${is.toFixed(0)} s)`);
      const real = Date.now; Date.now = () => real() - 2 * 864e5; eq(D.resting().ucalgary, 0, "the computer's clock set back by two days: no rest"); Date.now = real; }
  }
  if (mine(1)) {
    const D = fresh(), G = D._test.gated;
    globalThis.fetch = (url) => Promise.resolve(new Response("", { status: 429, headers: { "Retry-After": /long/.test(url) ? "86400" : "1" } }));
    await settle(G(U("long")));
    const r1 = D.resting().ucalgary;
    ok(r1 > 21590e3 && r1 <= 21600e3, `Retry-After a day rests six hours (${(r1 / 1000).toFixed(0)} s)`);
    const A = "https://api.aurorax.space/api/v1/ephemeris/x";
    globalThis.fetch = () => Promise.resolve(new Response("", { status: 503, headers: { "Retry-After": "1" } }));
    await settle(G(A));
    const ra = D.resting().aurorax;
    ok(ra > 29e3 && ra <= 30e3, `AuroraX 503 + Retry-After 1 rests AuroraX alone, 30 s (${(ra / 1000).toFixed(1)} s)`);
    ok(D.resting().ucalgary >= r1 - 1000, "and leaves UCalgary's rest as it was");
  }

  console.log("The gate's lanes: every other turn, last when nothing else waits, and first again when wanted now");
  if (mine(1)) {
    const D = fresh(), G = D._test.gated, sent = [];
    globalThis.fetch = (url) => { sent.push(url.slice(url.lastIndexOf("/") + 1)); return Promise.resolve(new Response("x", { status: 200 })); };
    const at = (k, lane) => G(U(k), { lane });
    const all = [at("a1", 1), at("a2", 1), at("a3", 1), at("late1", 3), at("late2", 3), at("turn1", 2), at("turn2", 2), at("n1", 1), at("n2", 1)];
    await sleep(20);
    eq(sent.join(" "), "a1 a2 a3", "three a second");
    D.hurry(U("late2"));
    await Promise.all(all);
    const rest = sent.slice(3);
    eq(rest[rest.length - 1], "late1", `what is asked ahead goes last (${rest.join(" ")})`);
    ok(rest.indexOf("turn1") < 2 && rest.indexOf("turn2") < 4 && rest.indexOf("n1") < 2, "the second lane takes every other turn"); ok(rest.indexOf("late2") < 5, "and what was hurried goes with the first");
  }

  console.log("The gate: a request holds its place until its body is read");
  if (mine(1)) {
    const D = fresh(), G = D._test.gated;
    let sent = 0;
    globalThis.fetch = (url, init) => { sent++; return new Promise((res) => setTimeout(() => res(new Response(slowBody(1500, init.signal), { status: 200 })), 10)); };
    const t0 = Date.now(), all = [1, 2, 3, 4].map((k) => G(U(`slow${k}`)).then((r) => r.arrayBuffer()).then((b) => [Date.now() - t0, b.byteLength]));
    await sleep(1200);
    eq(sent, 3, "after 1.2 s, three bodies still downloading: the fourth not sent");
    const done = await Promise.all(all);
    ok(done[3][0] > 2500, `the fourth finished after the first body was read (${done[3][0]} ms)`);
    ok(done.every((d) => d[1] === 1000), "each body read whole");
  }
  if (mine(1)) {
    const D = fresh(), G = D._test.gated;
    globalThis.fetch = () => Promise.resolve(new Response(new Uint8Array(500000), { status: 200 }));   // ignores Range
    const b = await (await G(U("range"), { headers: { Range: "bytes=0-9999" } })).arrayBuffer();
    eq(b.byteLength, 10000, "a 200 to a ranged request: only the range read");
  }

  console.log("The gate: one more try after 2 s for a timeout or a 5xx only");
  if (mine(1)) {
    const D = fresh(), G = D._test.gated;
    const seen = {};
    globalThis.fetch = (url, init) => {
      const k = url.split("/").pop(); seen[k] = (seen[k] || 0) + 1;
      if (k === "e500") return Promise.resolve(new Response("", { status: seen[k] === 1 ? 500 : 200 }));
      if (k === "e404") return Promise.resolve(new Response("", { status: 404 }));
      if (k === "e502post") return Promise.resolve(new Response("", { status: 502 }));
      if (k === "hang") return seen[k] === 1 ? new Promise((res, rej) => init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))) : Promise.resolve(new Response("ok", { status: 200 }));
      if (k === "net") return Promise.reject(new TypeError("Failed to fetch"));
      if (k === "drop") return Promise.resolve(new Response(slowBody(5000, init.signal), { status: 200 }));
      return Promise.resolve(new Response("", { status: 200 }));
    };
    let t = Date.now(), r = await settle(G(U("e500")));
    ok(r[0] === "ok" && seen.e500 === 2 && Date.now() - t >= 1990, `a 500, then a 200 after ${Date.now() - t} ms: answered`);
    r = await settle(G(U("e404")));
    ok(r[0] === "err" && r[1].kind === "notFound" && seen.e404 === 1, "a 404: notFound, asked once");
    r = await settle(G(U("e502post"), { method: "POST", body: "{}" }));
    ok(r[0] === "err" && seen.e502post === 1, "a POST that met a 502: not asked again");
    t = Date.now(); r = await settle(G(U("hang"), {}, 150));
    ok(r[0] === "ok" && seen.hang === 2 && Date.now() - t >= 2100, "a timeout (0.15 s), asked again after 2 s: answered");
    r = await settle(G(U("net")));
    ok(r[0] === "err" && r[1].kind === "transient" && seen.net === 2, "a network failure: asked twice, then transient");
    const ac = new AbortController(), p = settle(G(U("drop"), { signal: ac.signal }));
    await sleep(100); ac.abort();
    r = await p;
    ok(r[0] === "err" && r[1].kind === "cancelled" && seen.drop === 1, "dropped while its body downloads: cancelled, not asked again");
    eq(D.stats().retried, 3, "retries counted");
  }

  console.log("Montages: dropped mid-body → null and asked again; at most 64 MB kept");
  if (mine(1)) {
    const D = fresh();
    let sent = 0;
    globalThis.fetch = (url, init) => { sent++; return new Promise((res) => setTimeout(() => res(new Response(slowBody(60000, init.signal), { status: 200 })), 20)); };
    const url = U("20230324_06_atha_themis02_full-montage.pgm.jpg");
    const ac = new AbortController(), p1 = D.montage(url, ac.signal);
    await sleep(150); ac.abort();
    const r1 = await settle(p1);
    ok(r1[0] === "ok" && r1[1] === null, "the first call answers null (it used to reject)");
    eq(D.montageMiss(url), "cancelled", "montageMiss");
    const ac2 = new AbortController(), p2 = D.montage(url, ac2.signal);
    ok(p2 !== p1, "asked again: a new request, not the old promise");
    await sleep(50);
    eq(sent, 2, "requests sent");
    ac2.abort(); await settle(p2);
  }
  if (mine(1)) {
    const D = fresh();
    globalThis.createImageBitmap = async () => ({ width: 1024, height: 1024, close() {} });            // 4 MB of RGBA each
    globalThis.OffscreenCanvas = class { constructor(w, h) { this.w = w; this.h = h; }
      getContext() { const { w, h } = this; return { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4 * w * h) }) }; } };
    globalThis.fetch = () => Promise.resolve(new Response(new Uint8Array(100), { status: 200 }));
    const got = await Promise.all(Array.from({ length: 18 }, (_, k) => D.montage(U(`m${k}_montage.jpg`))));
    ok(got.every((m) => m && m.rgba.length === 4 << 20), "18 montages decoded");
    const s = D._test.sizes();
    ok(s.montageBytes <= 64 << 20 && s.montages === 16, `kept ${s.montages}, ${(s.montageBytes / 1048576).toFixed(0)} MB (64 MB at most)`);
    ok(D._test.sizes().montages === 16 && (await D.montage(U("m17_montage.jpg"))) === got[17], "the newest kept");
    delete globalThis.createImageBitmap; delete globalThis.OffscreenCanvas;
  }
  if (mine(1)) {
    // an hour still being written is asked for anew, past the browser's own copy (it had minutes 0–9 of ten cameras posted to 29)
    const D = fresh(), seen = [], now = Date.now(), at = (ago) => { const t = new Date(now - ago * 36e5).toISOString(), d = t.slice(0, 10), h = t.slice(11, 13); return `https://data.phys.ucalgary.ca/sort_by_project/THEMIS/asi/stream2/${d.replace(/-/g, "/")}/kapu_themis21/ut${h}/${d.replace(/-/g, "")}_${h}_kapu_themis21_full-montage.pgm.jpg`; };
    globalThis.fetch = (url, init) => { seen.push(init.cache || "as kept"); return Promise.resolve(new Response("", { status: 404 })); };
    for (const ago of [0, 2, 30, 24 * 900]) await D.montage(at(ago));
    eq(seen.join(), "no-cache,no-cache,as kept,as kept", "the running hour, two hours ago, yesterday, years ago");
  }
  /** The clock at `t`, running on; the function that sets it right again. */
  const clockAt = (t) => { const real = Date.now, by = t - real(); Date.now = () => real.call(Date) + by; return () => { Date.now = real; }; };
  if (mine(1)) {
    // REGO's files are written anew up to 36 hours after their hour (RESU, 2026-12-20 to 22); the day's keogram of every camera while the day goes on
    const now = Date.UTC(2026, 11, 22, 7, 5), day = (ago) => { const t = new Date(Date.UTC(2026, 11, 22) - ago * 864e5).toISOString().slice(0, 10); return [t.replace(/-/g, "/"), t.replace(/-/g, "")]; };
    const rego = (ago, h) => { const [a, b] = day(ago); return `https://data.phys.ucalgary.ca/sort_by_project/GO-Canada/REGO/stream2/${a}/resu_rego-082/ut${h}/${b}_${h}_resu_rego-082_6300-montage.png.jpg`; };
    const keo = (ago, cam, what) => { const [a, b] = day(ago); return `https://data.phys.ucalgary.ca/sort_by_project/${cam}/${a}/${what.split("_").slice(0, 2).join("_")}/${b}__${what}-keogram.jpg`; }, R = "resu_rego-082_6300", T = "kapu_themis21_full";
    const asked = async (urls, get) => { const D = fresh(), seen = []; globalThis.fetch = (url, init) => { seen.push(init.cache || "as kept"); return Promise.resolve(new Response("", { status: 404 })); }; const back = clockAt(now); try { for (const u of urls) await settle(get(D)(u)); } finally { back(); } return seen.join(); };
    eq(await asked([rego(1, "21"), rego(1, "03"), rego(3, "03")], (D) => D.montage), "no-cache,no-cache,as kept", "a REGO hour 9 and 27 hours ago: the browser asks whether its copy is the newest; three days ago: not");
    eq(await asked([keo(0, "THEMIS", T), keo(1, "THEMIS", T), keo(1, "REGO", R), keo(3, "REGO", R)], (D) => D.keogramImage), "no-cache,as kept,no-cache,as kept", "the keogram of the running day, THEMIS's of the day before, REGO's of the day before, REGO's of three days ago");
  }
  if (mine(1)) {
    // a listing near the present: every 5 minutes while an hour's files appear, REGO's always, and one that could not be had is due again after a minute
    const at = (h, m) => Date.UTC(2026, 11, 22, h, m), D = fresh(); let n = 0, down = false;
    globalThis.fetch = () => { n++; return Promise.resolve(down ? new Response("", { status: 404 }) : new Response(JSON.stringify({ urls: [] }), { status: 200 })); };
    const list = async (net, t, day = t) => { const back = clockAt(t), had = n; try { await D.montageList(net, day); return [n - had, D.listingDue ? Math.round(D.listingDue(net, day) / 60e3) : null].join("/"); } finally { back(); } };
    eq([await list("themis", at(5, 2)), await list("themis", at(5, 6)), await list("themis", at(5, 8))].join(" "), "1/5 0/1 1/5", "THEMIS at 05:02, 05:06 and 05:08: asked, not, asked (requests/due in minutes)");
    // (it stood from 05:41 to the full hour, and an evening's first picture, on the web at 01:40, was found at 01:57)
    eq([await list("themis", at(5, 41)), await list("themis", at(5, 45)), await list("themis", at(5, 50)), await list("themis", at(6, 3))].join(" "), "1/5 0/1 1/5 1/5", "at 05:41, 05:45, 05:50 and 06:03: asked, not, asked, asked");
    { const back = clockAt(at(6, 4)), told = async (t) => { const had = n; await D.montageList("themis", at(6, 4), t); return n - had; }; try { eq([await told(at(6, 2)), await told(at(6, 3) + 30e3), await told(at(6, 3) + 30e3)].join(" "), "0 1 0", "at 06:04, another network's file told of a new hour at 06:02: not again. At 06:03:30: asked, once"); } finally { back(); } }
    eq([await list("rego", at(5, 41)), await list("rego", at(5, 47))].join(" "), "1/5 1/5", "REGO's at 05:41 and 05:47: both");
    down = true; const t = at(6, 10); eq(await list("themis", t), "1/1", "not to be had: the one in hand, and due again in a minute"); eq(await list("themis", t + 20e3), "0/1", "20 s later it is not asked for"); down = false; eq(await list("themis", t + 61e3), "1/5", "a minute later it is");
    eq(await list("themis", at(6, 12), at(6, 0) - 5 * 864e5), "1/Infinity", "a day long over: never again");
    // (a camera that starts in the day's last ten minutes is posted at 00 UT: it was looked for at 00:18)
    eq([await list("themis", at(23, 57)), await list("themis", at(24, 5), at(6, 0)), await list("themis", at(25, 5), at(6, 0))].join(" "), "1/5 1/5 1/21", "the day's at 23:57, and at 00:05 and 01:05 of the next one: asked each time, 8 minutes apart at 00 UT");
  }

  console.log("Lookups: the id names the network; GPU slots apart for THEMIS and TREx RGB ATHA");
  if (mine(1)) {
    const D = fresh();
    globalThis.fetch = serve(() => Promise.reject(new TypeError("offline")));
    const at = Date.UTC(2023, 2, 24, 12);
    const a = await D.lookupFor("themis", "atha", at), b = await D.lookupFor("trexRGB", "atha", at);
    ok(!!a && !!b, "both built");
    eq(a.file, b.file, "one skymap file name");
    ok(a.id !== b.id && a.id.startsWith("themis/") && b.id.startsWith("trexRGB/"), `ids apart: ${a.id} / ${b.id}`);
    // leo-sky-gl.js on a stand-in WebGL2: White light, then Color — TREx RGB's lookup is sent, not THEMIS's reused
    const uploads = [];
    const gl = new Proxy({}, { get(t, k) {
      if (k in t) return t[k];
      if (typeof k === "string" && /^[A-Z_0-9]+$/.test(k)) return k;
      if (k === "getShaderParameter" || k === "getProgramParameter") return () => true;
      if (k === "isContextLost") return () => false;
      if (k === "texSubImage3D") return (...x) => uploads.push({ slot: x[4], fmt: x[8], data: x[10] });
      if (/^create/.test(k)) return () => ({});
      return () => 0;
    } });
    const listeners = {};
    global.document = { createElement: () => ({ width: 0, height: 0, getContext: () => gl, addEventListener: (n, f) => { listeners[n] = f; } }) };
    const GL = require("../js/leo-sky-gl.js");
    let restored = 0;
    const R = GL.create({ onRestored: () => restored++ });
    const img = (w, h) => SM.makeImage(w, h, new Float32Array(4 * w * h));
    const cam = (l, image) => ({ image, lookup: l, k: [[0, 0, 1, 0], [1, 0, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 5], ...Array.from({ length: 11 }, () => [0, 0, 0, 0]), [1, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] });
    const draw = (cams) => { uploads.length = 0; const c = R.draw({ W: 10, H: 10, cx: 5, cy: 5, r: 4, right: [1, 0, 0], down: [0, 1, 0], toward: [0, 0, 1], blend: true, correct: false, tables: new Float32Array(276), cams }); return { c, luts: uploads.filter((u) => u.fmt === "RG_INTEGER").length }; };
    eq(draw([cam(a, img(256, 256))]).luts, 1, "White light: THEMIS ATHA's lookup sent");
    eq(draw([cam(b, img(553, 480))]).luts, 1, "Color: TREx RGB ATHA's lookup sent (it used to reuse THEMIS's slot)");
    eq(draw([cam(b, img(553, 480))]).luts, 0, "Color again: kept");
    // the cap on light without a verdict: in the shader, on every camera's light before anything is blended; where a color has aurora's, the alpha says so
    { const raw = fs.readFileSync(path.join(__dirname, "../js/leo-sky-gl.js"), "utf8"), FREE = +(/const FREE = (\d+);/.exec(raw) || [0, 1])[1], src = raw.replace(/\/\/[^\n]*/g, "").replace(/\$\{FREE\}/g, FREE), body = src.slice(src.indexOf("void main() {", src.indexOf("vec4 lay("))), all = (body.match(/skyColor\(/g) || []).length, held = (body.match(/judged\((?:gain\.x \* )?skyColor\(/g) || []).length;
      ok(all === 4 && held === 4, `each of the ${all} places that take a camera's light puts it under the cap (${held})`); ok(/float cap = K\(i, 16\)\.w;/.test(src) && src.includes("c / (1.0 + max(c.r, max(c.g, c.b)) * (1.0 / cap - 1.0)), c, clamp((alpha - 1.0) * " + FREE + ".0, 0.0, 1.0)"), "by SkyMosaic.underCap, for the brightest channel");
      // the shader's own lines, run here on gray light
      const lines = src.slice(src.indexOf("{", src.indexOf("vec3 judged(")) + 1, src.indexOf("}", src.indexOf("vec3 judged("))).replace(/\bfloat /g, "const ").replace(/\bc\.[rgb]\b/g, "c"), run = new Function("c", "i", "alpha", "K", "max", "mix", "clamp", lines);
      const held1 = (c, cap, alpha = 1) => run(c, 0, alpha, () => ({ w: cap }), Math.max, (x, y, z) => x * (1 - z) + y * z, (x, lo, hi) => Math.min(hi, Math.max(lo, x))), grays = [0, 0.05, 0.2, 0.5, 0.8, 1];
      ok(grays.every(c => Math.abs(held1(c, 0.3) - SM.underCap(c, 0.3)) < 1e-9 && held1(c, 0.3) <= 0.3 + 1e-9) && grays.every(c => held1(c, 0) === c && held1(c, 0.3, 2) === c), "run on gray light, it gives underCap's values: white at the cap, and nothing changed without one or where the color is aurora's");
      // REGO's one brightness is under the cap before its palette: with only the light the palette comes last of all, and in the whole pictures right after the cap
      const own = src.slice(src.indexOf("vec3 skyColor("), src.indexOf("vec3 judged(")); ok(!/heat\(/.test(own.replace(/vec3 heat\(float x\)[^}]*\}/, "")) && (body.match(/= tint\(judged\(skyColor\(/g) || []).length === 2 && /vec3 tint\(vec3 c, int i\) \{ float w = K\(i, 3\)\.w; return w > 0\.5 && w < 1\.5 \? heat\(c\.r\) : c; \}/.test(src), "REGO's palette comes after the cap, in both kinds of seams");
      const two = SM.makeImage(2, 1, Float32Array.from([10, 40, 20, 1, 10, 40, 20, 1])); two.free = Float32Array.from([1, 0]); draw([cam(b, two)]); const sent = uploads.filter(u => u.fmt !== "RG_INTEGER").map(u => u.data).find(x => x && x.length === 24); eq(sent && [...sent.slice(0, 8)].join(), [...[10, 40, 20, 1].map(x => x * (1 + 1 / FREE)), 10, 40, 20, 1].join(), "aurora's color goes with an alpha a little over 1, the rest with 1");
      // halfway between a pixel of aurora's color and one without, the GPU mixes both by halves (until 2026-12-26 by two thirds and one)
      const pair = SM.makeImage(2, 1, Float32Array.from([90, 90, 90, 1, 0, 0, 0, 1])); pair.free = Float32Array.from([1, 0]); draw([cam(b, pair)]); const p = uploads.filter(u => u.fmt !== "RG_INTEGER").map(u => u.data).find(x => x && x.length === 24), mid = [0, 3].map(q => (p[q] + p[q + 4]) / 2), share = mid[0] / mid[1] / 90;
      ok(Math.abs(share - 0.5) < 0.02, `halfway between two pixels their colors count alike (${share.toFixed(3)}; 0.667 while the alpha went to 2)`); ok(Math.abs((held1(0.9, 0.3, mid[1]) - held1(0.9, 0.3)) / (0.9 - held1(0.9, 0.3)) - 0.5) < 1e-6, "and the light there is half under the cap");
      // where a picture ends: the shader's own `drawnAlpha`, run here on a row of pixels free of the cap and then none
      const from = src.indexOf("float drawnAlpha("), whole = from < 0 ? "" : src.slice(src.indexOf("{", from) + 1, src.indexOf("\n  }", from));
      const row = [1, 1, 1, 0, 0].map(x => x && 1 + 1 / FREE), sampled = (x) => { const f = x - 0.5, k = Math.floor(f), t = f - k, at = (q) => row[Math.min(4, Math.max(0, q))]; return at(k) * (1 - t) + at(k + 1) * t; };
      const js = whole.replace(/ivec2 size = [^;]*;/, "const size = 5;").replace(/vec2 f = [^;]*;/, "const f = x - 0.5;").replace(/ivec2 i0 = [^;]*;/, "const i0 = Math.floor(f);")
        .replace(/vec2 w = [^;]*;/, "const w = { x: f - i0, y: 0 }, sum = { x: 0, y: 0 };").replace(/int (d[xy]) = 0/g, "let $1 = 0").replace(/float t = [^;]*;/, "const t = row[clamp(i0 + dx, 0, size - 1)];")
        .replace(/sum \+= (.*) \* vec2\(t, 1\.0\);/, "{ const ww = $1; sum.x += ww * t; sum.y += ww; }");
      const drawn = whole ? new Function("i", "x", "a", "K", "row", "max", "clamp", js) : (i, x, a) => a, capped = () => ({ w: 0.3 });
      const ends = [1.5, 2.2, 2.5, 2.52, 2.6, 2.75, 2.9, 2.99].map(x => ({ x, bare: held1(0.9, 0.3, sampled(x)), now: held1(0.9, 0.3, drawn(0, x, sampled(x), capped, row, Math.max, (v, lo, hi) => Math.min(hi, Math.max(lo, v)))) }));
      ok(ends.every(e => Math.abs(e.now - 0.9) < 1e-6) && ends.some(e => e.bare < 0.35), `light free of the cap stays so up to the end of its picture (${ends.map(e => e.now.toFixed(2)).join(" ")}; without the count ${ends.map(e => e.bare.toFixed(2)).join(" ")})`);
      eq((body.match(/float alpha = drawnAlpha\(i, vec3\(fuv, misc\.x\), v\.a\);/g) || []).length + ":" + (body.match(/, i, alpha\)/g) || []).length + ":" + (body.match(/, i, v\.a\)/g) || []).length, "2:4:0", "and all four places use it"); }
    // a lost context draws nothing; restored, every slot is sent again
    let prevented = false;
    listeners.webglcontextlost({ preventDefault: () => { prevented = true; } });
    ok(prevented, "context lost: preventDefault (so it may be restored)");
    eq(draw([cam(b, img(553, 480))]).c, null, "while lost: nothing drawn");
    listeners.webglcontextrestored({});
    eq(restored, 1, "restored: a frame asked for");
    eq(draw([cam(b, img(553, 480))]).luts, 1, "restored: the lookup sent again");
  }

  console.log("What comes in holds up no frame: a camera's lookup is made by a worker, and montages take turns");
  if (mine(1)) {
    const at = Date.UTC(2023, 2, 24, 12), T = require("node:worker_threads"), lookup = SM.lookup, had = {}, put = (o) => { for (const k of Object.keys(o)) { if (!(k in had)) had[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: o[k], configurable: true, writable: true }); } };
    globalThis.fetch = serve(() => Promise.reject(new TypeError("offline")));
    const cams = [["themis", "atha"], ["trexRGB", "atha"], ["rego", "gill"]], plain = fresh(), here = []; for (const [n, c] of cams) here.push(await plain.lookupFor(n, c, at));
    /** A browser's Worker on a thread of Node's. `breaks`: it stops with an error at its first job, as where the script did not load. */
    const worker = (made, breaks) => class {
      constructor(url) {
        made.push(url); this.t = new T.Worker(`const { parentPort: P } = require("node:worker_threads"); globalThis.importScripts = () => {}; globalThis.postMessage = (m, t) => P.postMessage(m, t); (0, eval)(require("node:fs").readFileSync(${JSON.stringify(path.join(TOP, "js/skymosaic.js"))}, "utf8")); P.on("message", (data) => { ${breaks ? "throw new Error('stopped')" : "globalThis.onmessage({ data })"}; });`, { eval: true });
        this.t.on("message", (data) => this.onmessage({ data })); this.t.on("error", (e) => this.onerror(e)); this.t.unref();
      }
      postMessage(m) { this.t.ref(); this.t.postMessage(m); }
    };
    const same = (a, b) => JSON.stringify({ ...a, uv: 0, frameElevation: 0 }) === JSON.stringify({ ...b, uv: 0, frameElevation: 0 }) && Buffer.compare(Buffer.from(a.uv.buffer), Buffer.from(b.uv.buffer)) === 0 && Buffer.compare(Buffer.from(a.frameElevation), Buffer.from(b.frameElevation)) === 0;
    let onThis = 0; SM.lookup = (...x) => { onThis++; return lookup(...x); };
    for (const breaks of [false, true]) {
      const made = []; onThis = 0; put({ Worker: worker(made, breaks), document: { querySelector: (q) => (/skymosaic/.test(q) ? { src: "http://x/js/skymosaic.js?v=1" } : null) } });
      const D = fresh(), got = await Promise.all(cams.map(([n, c]) => D.lookupFor(n, c, at)));
      eq([made.join(), onThis].join(" "), `http://x/js/skymosaic.js?v=1 ${breaks ? 3 : 0}`, breaks ? "a worker that stops: this thread makes them" : "one worker, at the page's own address of the script; none made on this thread");
      ok(got.every((l, k) => l && same(l, here[k])), `${breaks ? "and" : "the worker's"} lookups are this thread's to the byte`);
    }
    SM.lookup = lookup;
    // montages that arrive together: each is decoded in a frame of its own, two apart, and handed over in the next
    let frame = 0, wants = [], still = false; const beat = setInterval(() => { if (still) return; frame++; const w = wants; wants = []; for (const f of w) f(); }, 6), read = [], given = [];
    put({ Worker: undefined, requestAnimationFrame: (f) => wants.push(f), createImageBitmap: async () => ({ width: 640, height: 384, close() {} }), OffscreenCanvas: class { getContext() { return { drawImage() {}, getImageData: (x, y, w, h) => { read.push(frame); return { data: new Uint8ClampedArray(4 * w * h) }; } }; } } });
    globalThis.fetch = serve(() => Promise.resolve(new Response(new Uint8Array(100), { status: 200 })));
    const D = fresh(); await Promise.all([1, 2, 3].map((k) => D.montage(U(`turn${k}.jpg`)).then(() => given.push(frame))));
    ok(read.length === 3 && read[1] - read[0] >= 2 && read[2] - read[1] >= 2, `three at once are decoded two frames apart or more: ${read.map(f => f - read[0])}`);
    ok(given.length === 3 && given.every((f, k) => f > read[k] && (k === 2 || f < read[k + 1])), `each is handed over in a frame between them: ${given.map(f => f - read[0])}`);
    still = true; const t = Date.now(); ok(await D.montage(U("hidden.jpg")) && Date.now() - t < 2500, "a page that draws no frames, in the background, gets its montage too"); clearInterval(beat);
    for (const k of Object.keys(had)) if (had[k]) Object.defineProperty(globalThis, k, had[k]); else delete globalThis[k];
  }

  console.log("The site's own files: a failure is asked again, a 404 kept");
  if (mine(1)) {
    const D = fresh();
    let index = 0, file = 0, failIndex = true;
    globalThis.fetch = serve(() => Promise.reject(new TypeError("offline")));
    const base = globalThis.fetch;
    globalThis.fetch = (url, init) => {
      if (/themis\.json$/.test(url)) { index++; if (failIndex) return Promise.reject(new TypeError("Failed to fetch")); }
      if (/themis\/gill_/.test(url)) { file++; return Promise.resolve(new Response("no", { status: 404 })); }
      return base(url, init);
    };
    const at = Date.UTC(2023, 2, 24, 12);
    let r = await settle(D.lookupFor("themis", "atha", at));
    ok(r[0] === "err" && r[1].kind === "transient", "the index unreadable: a transient failure (it used to be no camera for the session)");
    failIndex = false;
    r = await settle(D.lookupFor("themis", "atha", at));
    ok(r[0] === "ok" && r[1] && index === 2, "asked again: the lookup");
    r = await settle(D.lookupFor("themis", "gill", at));
    ok(r[0] === "ok" && r[1] === null, "a skymap file that is not there: null");
    await D.lookupFor("themis", "gill", at);
    eq(file, 1, "and kept (asked once)");
    eq(index, 2, "the index kept once read");
    let cal = 0;
    globalThis.fetch = (url, init) => { if (/rego-cal\//.test(url)) { cal++; if (cal === 1) return Promise.resolve(new Response("", { status: 503 })); } return base(url, init); };
    r = await settle(D.regoCal(15649, Date.UTC(2023, 2, 24)));
    ok(r[0] === "err" && r[1].kind === "transient", "a flat field unreadable (503): a transient failure");
    r = await settle(D.regoCal(15649, Date.UTC(2023, 2, 24)));
    ok(r[0] === "ok" && r[1] && r[1].flat && r[1].flat.length === 512 * 512 && cal === 2, "asked again: the calibration");
    r = await settle(D.regoCal(99999, Date.UTC(2023, 2, 24)));
    ok(r[0] === "ok" && r[1] === null, "a serial with no calibration: null");
  }

  console.log("The model (js/leo-sky.js): 00 UT while playing; a montage that comes in after the frame");
  {
    // the cameras' lookups as the page builds them; the rest of the data layer stood in for
    const real = fresh();
    globalThis.fetch = serve(() => Promise.reject(new TypeError("offline")));
    const DAY = 864e5, HOUR = 3600e3, d0 = Date.UTC(2023, 2, 24), d1 = d0 + DAY;
    const lk = { trexRGB: await real.lookupFor("trexRGB", "atha", d0 + 12 * HOUR), themis: await real.lookupFor("themis", "atha", d0 + 12 * HOUR) };
    ok(!!lk.trexRGB && !!lk.themis, "lookups built");
    let unhandled = 0;
    process.on("unhandledRejection", () => { unhandled++; });
    /** A montage of 10 × 6 tiles of 64² px, a speckled sky. */
    const px = () => { const w = 640, h = 384, rgba = new Uint8ClampedArray(4 * w * h); let x = 7;
      for (let i = 0; i < w * h; i++) { x = (x * 1103515245 + 12345) >>> 0; const g = 30 + (x >>> 24) % 60; rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = g; rgba[4 * i + 3] = 255; }
      return { w, h, rgba, tileW: 64, tileH: 64 }; };
    const MONTAGE = px();
    function stub(o = {}) {
      const log = { clouds: [], lists: [], montages: [], again: [], lanes: [], frameLanes: [], hurried: [], lookups: [], rawLists: [], order: [], frames: 0 };
      const D = {
        montageList(net, ms) {
          const day = Math.floor(ms / DAY) * DAY; log.lists.push(day);
          if (o.empty && o.empty(net)) return Promise.resolve({});
          const by = {};
          for (const code of o.codes || ["atha"]) { by[code] = {}; for (let h = 0; h < 24; h++) if (!o.hours || o.hours(code, h, net)) by[code][h] = U(`${net}_${day}_${h}_${code}_montage.jpg`.replace("_atha_", "_")); }
          return o.listDelay && o.listDelay(day) ? sleep(o.listDelay(day)).then(() => by) : Promise.resolve(by);
        },
        rawListing(net, ms) { log.rawLists.push(`${net}|${Math.floor(ms / HOUR) * HOUR}`); return Promise.resolve(o.noList ? null : { urls: [] }); },
        hurry(url) { log.hurried.push(url); },
        montage(url, signal, lane = 1) { log.montages.push(url); log.lanes.push(lane); log.order.push("montage"); return o.montage ? o.montage(url, signal) : Promise.resolve(MONTAGE); },
        montageMiss: (url) => (o.miss ? o.miss(url) : undefined),
        montageAgain(url, signal) { log.again.push(url); return Promise.resolve(o.again ? o.again(url, signal) : null); },
        lookupFor(net, site, ms) { log.lookups.push(Math.floor(ms / DAY) * DAY); return Promise.resolve(o.lookup ? o.lookup(site, ms, lk[net]) : lk[net]); },
        frame: (net, site, ms, opts = {}) => { log.frames++; log.frameLanes.push(opts.lane || 1); log.order.push("frame"); return o.frame ? o.frame(net, site, ms) : Promise.resolve(null); },
        frameMiss: () => "notFound", regoCal: () => Promise.resolve(null), cloudHour: (ms) => { log.clouds.push(Math.floor(ms / HOUR) * HOUR); return Promise.resolve(o.verdicts ? o.verdicts(ms) : null); },
        stats: () => ({}), ...(o.listDue ? { listingDue: o.listDue } : {}),
      };
      globalThis.LeoSkyData = D;
      const p = require.resolve("../js/leo-sky.js"); delete require.cache[p];
      return { model: require(p).create({ request: o.request || (() => {}) }), log };
    }
    const sitesFor = (net) => [{ code: "atha", nets: [net], lat: 54.6026, lon: -113.6443 }];
    const run = async (m, line, from, to, step, playing) => {
      let last = null;
      for (let t = from; t <= to; t += step) { last = m.update({ ms: t, playing, line, sites: sitesFor(line === "color" ? "trexRGB" : "themis"), inView: () => true }); await sleep(40); }
      return last;
    };
    if (mine(3)) {
      // the next day's listing and hour-0 montage are asked in 23 UT; the new day draws at once
      const { model, log } = stub();
      await run(model, "color", d1 - 12 * 60e3, d1 - 30e3, 30e3, true);
      ok(log.lists.includes(d1), "playing in 23 UT: the next day's listing asked");
      ok(log.montages.includes(U(`trexRGB_${d1}_0_montage.jpg`)), "and its hour-0 montage");
      ok(log.lookups.includes(d1), "and its lookups");
      const before = model.update({ ms: d1 - 30e3, playing: true, line: "color", sites: sitesFor("trexRGB"), inView: () => true });
      ok(before.mosaic && before.mosaic.cams.length === 1, "23:59:30 drawn");
      const after = await run(model, "color", d1 + 30e3, d1 + 30e3, 30e3, true);
      ok(after.mosaic && after.mosaic.cams.length === 1 && Math.floor(after.mosaic.summary.time / DAY) * DAY === d1, "00:00:30 drawn from the new day at once");
    }
    if (mine(3)) {
      // the new day's listing late: the last picture stays up, then the new day's
      const { model } = stub({ listDelay: (day) => (day === d1 ? 600 : 0) });
      let drawn = null;                                                                         // at rest: 23:59 drawn
      for (let k = 0; k < 40 && !(drawn && drawn.mosaic && drawn.mosaic.cams.length); k++) { drawn = model.update({ ms: d1 - 60e3, playing: false, line: "color", sites: sitesFor("trexRGB"), inView: () => true }); await sleep(50); }
      ok(drawn.mosaic && drawn.mosaic.cams.length === 1, "23:59 drawn at rest");
      const held = model.update({ ms: d1 + 30e3, playing: true, line: "color", sites: sitesFor("trexRGB"), inView: () => true });
      ok(held.mosaic && held.mosaic.cams.length === 1 && Math.floor(held.mosaic.summary.time / DAY) * DAY === d0, "00:00:30, the day not listed yet: the last picture kept");
      const late = await run(model, "color", d1 + 60e3, d1 + 60e3 + 30 * 30e3, 30e3, true);
      ok(late.mosaic && late.mosaic.cams.length === 1 && Math.floor(late.mosaic.summary.time / DAY) * DAY === d1, "then the new day's picture");
      const rest = stub({ listDelay: (day) => (day === d1 ? 5000 : 0) });
      let r1 = null;
      for (let k = 0; k < 40 && !(r1 && r1.mosaic && r1.mosaic.cams.length); k++) { r1 = rest.model.update({ ms: d1 - 60e3, playing: false, line: "color", sites: sitesFor("trexRGB"), inView: () => true }); await sleep(50); }
      const r2 = rest.model.update({ ms: d1 + 30e3, playing: false, line: "color", sites: sitesFor("trexRGB"), inView: () => true });
      ok(r1.mosaic && r1.mosaic.cams.length === 1 && (!r2.mosaic || !r2.mosaic.cams.length), "at rest past 00 UT: not kept (a seek shows the day it is)");
    }
    if (mine(3)) {
      // while playing, as many cameras as the speed can keep supplied; the legend says when that is not all (2026-12-18)
      const LS = require("../js/leo-sky.js");
      eq(LS.playLimit(600), 16, "600×: 16 cameras"); eq(LS.playLimit(60), 24, "60×: 24"); eq(LS.playLimit(10), 24, "10×: 24"); eq(LS.playLimit(0), 16, "speed unknown: 16");
      const codes = Array.from({ length: 20 }, (_, k) => `s${String(k).padStart(2, "0")}`);
      const sites = codes.map((code, k) => ({ code, nets: ["themis"], lat: 70 - k, lon: -100 }));
      const t = d0 + 6 * HOUR + 30e3, at = (m, playing, rate) => m.update({ ms: t, playing, rate, line: "white", sites, inView: () => true });
      const fast = stub({ codes });
      at(fast.model, true, 600); await sleep(60);
      const f = at(fast.model, true, 600);
      eq(f.cams.length, 16, "20 cameras imaging, playing at 600×: the 16 farthest north");
      ok(f.cams.every((c, k) => c.site === codes[k]), "in order of latitude");
      const slow = stub({ codes });
      at(slow.model, true, 60); await sleep(60);
      eq(at(slow.model, true, 60).cams.length, 20, "playing at 60×: all 20");
      // a camera past the limit whose hour's montage is in hand is drawn too: at rest all 20 are fetched, then play
      const held = stub({ codes });
      for (let k = 0; k < 30; k++) { at(held.model, false, 600); await sleep(50); }
      const h = at(held.model, true, 600);
      eq(h.cams.length, 20, "the montages in hand from rest: all 20 drawn at 600×");
      ok(/at most 16 at 600×, all at 60×/.test(h.captions.sky || ""), `the legend says the limit (${h.captions.sky})`);
    }
    if (mine(3)) {
      // the line chosen has no camera recording that day (Color in 2015): white light in its place, and said
      const { model, log } = stub({ empty: (net) => net !== "themis" });
      const sites = [{ code: "atha", nets: ["themis", "trexRGB"], lat: 54.6026, lon: -113.6443 }];
      let r = null;
      for (let k = 0; k < 12; k++) { r = model.update({ ms: d0 + 6 * HOUR + 30e3, playing: true, line: "color", sites, inView: () => true }); await sleep(40); }
      eq(r.line, "white", "Color on a day with no color camera: white light drawn");
      ok(log.montages.some((u) => u.includes("themis_")), "the THEMIS montage asked");
      ok(/^No TREx or SMILE camera recorded this day\. White light is drawn\./.test(r.captions.sky), `and the legend says so (${r.captions.sky})`);
      const none = stub({ empty: () => true });
      for (let k = 0; k < 6; k++) { r = none.model.update({ ms: d0 + 6 * HOUR + 30e3, playing: false, line: "color", sites, inView: () => true }); await sleep(40); }
      ok(/no THEMIS, TREx or SMILE camera recording this day/.test(r.captions.sky), `no camera of any line: said once (${r.captions.sky})`);
      const has = stub();
      for (let k = 0; k < 6; k++) { r = has.model.update({ ms: d0 + 6 * HOUR + 30e3, playing: true, line: "color", sites, inView: () => true }); await sleep(40); }
      eq(r.line, "color", "a day with a color camera: Color stays");
    }
    if (mine(3)) {
      // a montage dropped for an earlier caller is asked again at once; a rejected one leaves nothing hanging
      let n = 0;
      const { model, log } = stub({ montage: () => (++n === 1 ? Promise.resolve(null) : Promise.reject(new Error("boom"))), miss: () => "cancelled" });
      await run(model, "color", d0 + 6 * HOUR, d0 + 6 * HOUR + 4 * 30e3, 30e3, true);
      const asked = log.montages.filter((u) => u === U(`trexRGB_${d0}_6_montage.jpg`)).length;
      ok(asked === 2, `a "cancelled" null asked again at once, then the rejection held (${asked} asks)`);
      await sleep(50);
      eq(unhandled, 0, "no unhandled rejection");
    }
    if (mine(3)) {
      // at rest every camera's full frame is asked for before any montage; the hour's list of frames beside the day's list
      const codes = ["atha", "gill", "rank", "tpas"], sites = codes.map((code, k) => ({ code, nets: ["themis"], lat: 66 - 3 * k, lon: -110 + 8 * k })), w = 256, counts = new Uint16Array(w * w).fill(3000);
      const f = (net, site, ms) => sleep(60).then(() => ({ width: w, height: w, counts, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms }));
      const { model, log } = stub({ codes, frame: f });
      const at = (ms, playing) => model.update({ ms, playing, rate: 60, line: "white", sites, inView: () => true });
      const t = d0 + 6 * HOUR + 30e3;
      let r = null;
      for (let k = 0; k < 60; k++) { r = at(t, false); await sleep(40); }
      eq(log.order.slice(0, 4).join(), "frame,frame,frame,frame", "at rest: the four frames first");
      eq(log.order.filter(x => x === "montage").length, 4, "then the hour's montages, for a scrub or the play button");
      ok(log.rawLists.includes(`themis|${d0 + 6 * HOUR}`), "the hour's list of frames asked for by the page itself");
      eq(r.mosaic.cams.length, 4, "all four drawn");
      // play pressed before any montage is in: the resting picture stays up, then the tiles take over
      const slow = stub({ codes, frame: f, montage: () => sleep(1200).then(() => MONTAGE) });
      const on = (ms, playing) => slow.model.update({ ms, playing, rate: 60, line: "white", sites, inView: () => true });
      let still = null;
      for (let k = 0; k < 40 && !(still && still.mosaic && still.mosaic.cams.length === 4); k++) { still = on(t, false); await sleep(40); }
      const played = on(t + 60e3, true);
      ok(played.mosaic && played.mosaic.cams.length === 4 && played.mosaic.summary.raw === 4, "play pressed at once: the picture at rest held");
      let later = null;
      for (let k = 0; k < 60 && !(later && later.mosaic && later.mosaic.summary.montage === 4); k++) { later = on(t + 60e3 + k * 2e3, true); await sleep(40); }
      ok(later.mosaic.summary.montage === 4 && later.mosaic.summary.time > t, "then the hour's tiles");
      ok(on(t + 3 * HOUR, true).mosaic !== still.mosaic, "hours on, the picture at rest is not held");
    }
    if (mine(3)) {
      // only the light, a frame alone (its montage could not be had): with no Moon or twilight, and a verdict of clear, no more than a dark sky's level
      // is taken; under cloud, all of a bright sky's own; and before the verdict is in there is no reason to draw it bright
      const w = 256, counts = new Uint16Array(w * w).fill(12000), t = d0 + 6 * HOUR + 30e3;
      for (const [y0, x0] of [[0, 0], [0, w - 16], [w - 16, 0], [w - 16, w - 16]]) for (let y = y0; y < y0 + 16; y++) for (let x = x0; x < x0 + 16; x++) counts[y * w + x] = 3000;
      const frame = (net, site, ms) => Promise.resolve({ width: w, height: w, counts, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms }), none = () => Promise.resolve(null);
      const session = (cloudy) => { const { model } = stub({ frame, montage: none });
        globalThis.LeoSkyData.cloudHour = (ms) => sleep(700).then(() => ({ start: Math.floor(ms / HOUR) * HOUR, verdicts: { "themis:atha": Array.from({ length: 60 }, () => ({ cloudy, confidence: 90 })) } }));
        return async (n) => { let r = null; for (let k = 0; k < n; k++) { r = model.update({ ms: t, playing: false, line: "white", light: true, sites: sitesFor("themis"), inView: () => true }); await sleep(40); } return r; }; };
      const floorOf = (r) => { const c = r.mosaic.cams[0]; return c.k[7][0] * c.fullScale; };
      const at = session(true), early = await at(20), late = await at(30), e1 = floorOf(late), clear = await session(false)(50);
      near(floorOf(clear), 800, 20, "no Moon, called clear: a dark sky's level at most [counts]");
      ok(e1 > 8000, `the verdict in, cloudy: its own level is taken out (${e1.toFixed(0)} counts)`);
      near(late.mosaic.cams[0].k[16][0], 0.4, 1e-6, "and what is left is drawn at 0.4"); near(clear.mosaic.cams[0].k[16][0], 1, 1e-6, "a clear night's camera is drawn whole"); near(early.mosaic.cams[0].k[16][0], 0.4, 1e-6, "and one of which nothing is known yet is dim");
      ok(/above the dark sky/.test(late.captions.scale), `the legend says so (${late.captions.scale})`);
    }
    if (mine(3)) {
      // the hour's montage in: the tiles' own dark level comes out of the frame and of the tiles
      const w = 256, l = lk.themis, counts = new Uint16Array(w * w).fill(3000), t = d0 + 6 * HOUR + 30e3;
      for (let i = 0; i < w * w; i++) if (l.frameElevation[i] !== 255) counts[i] = 3600 + (i % w);          // a sky a little brighter to one side
      const lamp = (y, x) => y >= 120 && y < 136 && x >= 60 && x < 76;
      for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if (lamp(y, x)) counts[y * w + x] = 9000;
      const rgba = new Uint8ClampedArray(4 * 640 * 384).fill(255);
      for (let m = 0; m < 60; m++) for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) {
        const at = 4 * ((Math.trunc(m / 10) * 64 + r) * 640 + (m % 10) * 64 + c), sky = l.frameElevation[(4 * r + 2) * w + 4 * c + 2] !== 255;
        rgba[at] = rgba[at + 1] = rgba[at + 2] = !sky ? 0 : lamp(4 * r + 2, 4 * c + 2) ? 250 : 40 + 3 * c;      // the grays are ranks: the brighter side has more
      }
      const data = { frame: (net, site, ms) => Promise.resolve({ width: w, height: w, counts, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms }), montage: () => Promise.resolve({ w: 640, h: 384, rgba, tileW: 64, tileH: 64 }) };
      const { model } = stub(data);
      let r = null; for (let k = 0; k < 45; k++) { r = model.update({ ms: t, playing: false, line: "white", light: true, sites: sitesFor("themis"), inView: () => true }); await sleep(40); }
      const v = (im, y, x) => im.rgba[4 * (y * im.width + x)], a = r.mosaic.cams[0].image;
      eq(r.mosaic.summary.raw, 1, "the frame drawn"); near(v(a, 128, 68), 0, 200, "a lamp of 6,000 counts is gone from the frame"); near(v(a, 90, 150), 0, 30, "and the sky's own 750"); near(v(a, 90, 90), 0, 30, "on both sides");
      let edge = 0; for (let y = 116; y < 140; y++) for (let x = 56; x < 80; x++) edge = Math.max(edge, v(a, y, x));
      ok(edge < 200, `with no fringe about it (${edge.toFixed(0)} counts)`);
      for (let k = 0; k < 10; k++) { r = model.update({ ms: t + 60e3, playing: true, rate: 60, line: "white", light: true, sites: sitesFor("themis"), inView: () => true }); await sleep(20); }
      const b = r.mosaic.cams[0].image; eq(b.width, 64, "playing: the tile"); near(v(b, 32, 17), 0, 200, "the lamp gone from it too"); near(v(b, 22, 40), 0, 30, "and the sky, in counts by the scale the frame measured");
      // off, the whole picture again, at the stretch it has when the light alone was never drawn
      const off = (m) => m.update({ ms: t + 60e3, playing: true, rate: 60, line: "white", light: false, sites: sitesFor("themis"), inView: () => true });
      const o1 = off(model), other = stub(data);
      let o2 = null; for (let k = 0; k < 45; k++) { other.model.update({ ms: t, playing: false, line: "white", light: false, sites: sitesFor("themis"), inView: () => true }); await sleep(40); }
      for (let k = 0; k < 10; k++) { o2 = off(other.model); await sleep(20); }
      eq(o1.mosaic.summary.themisHigh, o2.mosaic.summary.themisHigh, "switched off, the stretch is the one it has from the start");
      ok(/above dark/.test(o1.captions.scale) && !/dark sky/.test(o1.captions.scale), "and the legend no longer speaks of a dark sky taken out");
    }
    if (mine(3)) {
      // REGO's tiles while playing: a sky at white for the whole hour is aurora, not a dark sky
      const l = lk.rego = await real.lookupFor("rego", "gill", d0 + 12 * HOUR), W = l.frameWidth, rgba = new Uint8ClampedArray(4 * 640 * 384).fill(255);
      for (let m = 0; m < 60; m++) for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) {
        const at = 4 * ((Math.trunc(m / 10) * 64 + r) * 640 + (m % 10) * 64 + c), sky = l.frameElevation[Math.trunc((r + 0.5) * W / 64) * W + Math.trunc((c + 0.5) * W / 64)] !== 255;
        rgba[at] = rgba[at + 1] = rgba[at + 2] = sky ? 255 : 0;
      }
      const { model } = stub({ montage: () => Promise.resolve({ w: 640, h: 384, rgba, tileW: 64, tileH: 64 }) }), t = d0 + 6 * HOUR + 30e3;
      let r = null; for (let k = 0; k < 15; k++) { r = model.update({ ms: t, playing: true, rate: 60, line: "red", light: true, sites: [{ code: "atha", nets: ["rego"], lat: 54.6026, lon: -113.6443 }], inView: () => true }); await sleep(40); }
      const c = r.mosaic.cams[0], mid = c.image.rgba[4 * (32 * 64 + 32)] - c.k[7][0] * c.fullScale;
      near(mid, 230, 2, "REGO tiles at white: 255 less a dark sky's 25 is drawn"); ok(/^Montage tiles: full brightness is 255 above the dark sky/.test(r.captions.scale), `and the legend says so (${r.captions.scale})`);
    }
    if (mine(3)) {
      // the timeline starts while the hour's tiles come in: the picture at rest is held until they can draw it, and only then;
      // zoomed in while playing, the cameras in view are drawn at once
      const codes = Array.from({ length: 10 }, (_, k) => `c${k}`), w = 256, counts = new Uint16Array(w * w).fill(4000), t = d0 + 6 * HOUR + 30e3;
      const sites = codes.map((code, k) => ({ code, nets: ["themis"], lat: 54.6 + k / 10, lon: -113.6 }));
      let slow = 0;
      const { model } = stub({ codes, frame: (net, site, ms) => Promise.resolve({ width: w, height: w, counts, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms }), montage: () => { const n = slow++; return sleep(n < 10 ? 900 + 60 * n : 0).then(() => MONTAGE); } });
      const at = (ms, playing, few) => model.update({ ms, playing, rate: 60, line: "white", light: false, sites, inView: (la) => !few || la < 54.85 });
      let r = null; for (let k = 0; k < 22; k++) { r = at(t, false); await sleep(40); }
      eq(r.mosaic.cams.length, 10, "ten cameras at rest"); eq(r.mosaic.summary.raw, 10, "their full frames");
      r = at(t + 1e3, true); eq(r.mosaic.summary.raw, 10, "play pressed: the picture at rest stays while no tile is in hand");
      for (let k = 0; k < 40; k++) { await sleep(50); r = at(t + 2e3 + 50 * k, true); }
      ok(r.mosaic.summary.raw === 0 && r.mosaic.cams.length === 10, `then the tiles (${r.mosaic.cams.length} cameras)`);
      r = at(t + 65e3, true, true); eq(r.mosaic.cams.length, 3, "zoomed in to three: those three, at the minute on screen"); eq(r.mosaic.summary.time, d0 + 6 * HOUR + 60e3, "not the picture before the zoom");
    }
    if (mine(3)) {
      // at rest, a step of a minute keeps the hour's montages coming; a list of frames that cannot be had is asked for once a minute
      const w = 256, counts = new Uint16Array(w * w).fill(4000), codes = ["a1", "a2", "a3"], t = d0 + 6 * HOUR + 30e3;
      let aborted = 0;
      const { model, log } = stub({ codes, noList: true, frame: (net, site, ms) => Promise.resolve({ width: w, height: w, counts, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms }),
        montage: (url, signal) => new Promise((ok2) => { signal.addEventListener("abort", () => { aborted++; ok2(null); }); setTimeout(() => ok2(MONTAGE), 1500); }) });
      const sites = codes.map((code, k) => ({ code, nets: ["themis"], lat: 54.6 + k / 10, lon: -113.6 }));
      for (let step = 0; step < 3; step++) for (let k = 0; k < 32; k++) { model.update({ ms: t + step * 60e3, playing: false, line: "white", light: true, sites, inView: () => true }); await sleep(40); }
      eq(aborted, 0, "no montage of the hour dropped by a step of a minute"); eq(log.montages.length, 3, "each asked for once");
      eq(log.rawLists.length, 1, "a failing list of frames asked for once, not at every redraw");
    }
    if (mine(3)) await byHand(Date.now(), async (pass) => {
      // one full frame that never answers holds back its own camera's montage, for 2.5 s; a list of frames that cannot be had, none
      const w = 256, counts = new Uint16Array(w * w).fill(4000), codes = ["b1", "b2", "b3"], t = d0 + 6 * HOUR + 30e3, sites = codes.map((code, k) => ({ code, nets: ["themis"], lat: 54.6 + k / 10, lon: -113.6 }));
      const good = (net, site, ms) => ({ width: w, height: w, counts, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms });
      const hung = stub({ codes, frame: (net, site, ms) => (site === "b2" ? new Promise(() => {}) : Promise.resolve(good(net, site, ms))) }), from = Date.now(), first = {};
      let r = null;
      for (let k = 0; k < 95; k++) { r = hung.model.update({ ms: t, playing: false, line: "white", light: false, sites, inView: () => true }); for (const u of hung.log.montages) first[u] ??= Date.now() - from; await pass(40); }
      const when = (c) => first[Object.keys(first).find(u => u.includes(`_${c}_`))];
      ok(when("b1") < 1500 && when("b3") < 1500, `the others' montages come with their frames (${when("b1")}, ${when("b3")} ms)`); ok(when("b2") > 2500 && when("b2") < 4200, `the one's after its wait (${when("b2")} ms)`);
      eq(r.mosaic.cams.length, 3, "so all three are drawn"); eq(r.mosaic.summary.raw, 2, "two by their frames");
      const none = stub({ codes, noList: true, frame: () => new Promise(() => {}) }), f2 = Date.now(); let asked = null;
      for (let k = 0; k < 40 && asked == null; k++) { none.model.update({ ms: t, playing: false, line: "white", light: false, sites, inView: () => true }); if (none.log.montages.length === 3) asked = Date.now() - f2; await pass(40); }
      ok(asked != null && asked < 1200, `no list of frames: the montages at once (${asked} ms)`);
      // only the light: the montages first, the frames in the last lane, and no frame drawn before its dark level
      const lit = stub({ codes, frame: (net, site, ms) => Promise.resolve(good(net, site, ms)), montage: (url) => (url.includes("_b2_") ? sleep(1500).then(() => MONTAGE) : url.includes("_b3_") ? new Promise(() => {}) : Promise.resolve(MONTAGE)) }), begun = Date.now(), seen = {};
      for (let k = 0; k < 95; k++) { const q = lit.model.update({ ms: t, playing: false, line: "white", light: true, sites, inView: () => true }); for (const c of q.mosaic ? q.mosaic.cams : []) seen[c.site] ??= [Date.now() - begun, c.image.width]; await pass(40); }
      eq(lit.log.order.slice(0, 3).join(), "montage,montage,montage", "only the light: the montages first"); ok(lit.log.frameLanes.every(l => l === 3), "and the frames after everything else");
      ok(seen.b1 && seen.b1[0] < 1200, "a camera is drawn once its montage is in"); ok(seen.b2 && seen.b2[0] > 1500, `not before, its frame in hand (${seen.b2 && seen.b2[0]} ms)`); ok(seen.b3 && seen.b3[0] > 2500 && seen.b3[1] === w, `one whose montage never comes by its frame alone, after its wait (${seen.b3 && seen.b3[0]} ms)`);
    });
    if (mine(3)) {
      // the legend: a held picture is described as what it is, and cameras in twilight are named
      const w = 256, counts = new Uint16Array(w * w).fill(4000), codes = ["d1", "d2"], sites = codes.map((code, k) => ({ code, nets: ["themis"], lat: 54.6 + k / 10, lon: -113.6 }));
      const { model } = stub({ codes, frame: (net, site, ms) => Promise.resolve({ width: w, height: w, counts, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms }), montage: () => Promise.resolve(null) });
      const t = d0 + 6 * HOUR + 30e3, at = (ms, playing) => model.update({ ms, playing, rate: 60, line: "white", light: true, sites, inView: () => true });
      let r = null; for (let k = 0; k < 20; k++) { r = at(t, false); await sleep(40); }
      ok(!/Twilight/.test(r.captions.condition), "deep night: no camera in twilight");
      r = at(t + 120e3, true); ok(/06:00 UT, held while the tiles come in · 2 of 2 cameras/.test(r.captions.sky), `held as play starts, and said so (${r.captions.sky})`);
      // the Sun 12° below the horizon at ATHA on 2023-03-24: 03:13 UT
      const dusk = stub({ codes, frame: (net, site, ms) => Promise.resolve({ width: w, height: w, counts, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms }) }), t2 = d0 + 3 * HOUR + 13 * 60e3;
      for (let k = 0; k < 20; k++) { r = dusk.model.update({ ms: t2, playing: false, line: "white", light: true, sites, inView: () => true }); await sleep(40); }
      ok(!/Twilight/.test(r.captions.condition), "at dusk a sky with nothing in it is not named");
      // the same dusk with light in it that twilight could be
      const faint = Uint16Array.from({ length: w * w }, (_, i) => 3000 + (i >> 8 > 150 && i >> 8 < 175 ? 1100 : 0)), dim = stub({ codes, frame: (net, site, ms) => Promise.resolve({ width: w, height: w, counts: faint, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms }), montage: () => Promise.resolve(null) });
      for (let k = 0; k < 20; k++) { r = dim.model.update({ ms: t2, playing: false, line: "white", light: true, sites, inView: () => true }); await sleep(40); }
      ok(/Twilight, light left out: D1, D2/.test(r.captions.condition), `at dusk they are named (${r.captions.condition}; Sun ${SM.sunElevationDeg(54.6, -113.6, t2).toFixed(1)}°)`);
    }
    if (mine(3)) {
      // "All": one camera per site, the color one, but THEMIS's while the color tile has no picture (white, before it starts)
      const blank = { w: 830, h: 432, rgba: new Uint8ClampedArray(4 * 830 * 432).fill(255), tileW: 83, tileH: 72 };
      const day = stub({ montage: (url) => Promise.resolve(url.includes("trexRGB") ? blank : MONTAGE) }), lit = stub();
      const sites = [{ code: "atha", nets: ["themis", "trexRGB"], lat: 54.6026, lon: -113.6443 }], t = d0 + 6 * HOUR + 30e3;
      let a = null, b = null;
      for (let k = 0; k < 20; k++) { a = day.model.update({ ms: t, playing: true, rate: 60, line: "all", light: true, sites, inView: () => true }); await sleep(30); }
      for (let k = 0; k < 20; k++) { b = lit.model.update({ ms: t, playing: true, rate: 60, line: "all", light: true, sites, inView: () => true }); await sleep(30); }
      eq(a.cams.map(c => c.net).join(), "themis", "All: a blank color tile gives its site to THEMIS");
      eq(b.cams.map(c => c.net).join(), "trexRGB", "All: else the site's color camera");
      eq(b.mosaic.cams[0].k.length, 19, "nineteen vec4 a camera, as the shader reads them");
    }
    if (mine(3)) {
      // at rest: the THEMIS frame first, its montage 1 s later → the mosaic is built again (the scale measured)
      const w = 256, counts = new Uint16Array(w * w); let x = 3;
      for (let i = 0; i < counts.length; i++) { x = (x * 1103515245 + 12345) >>> 0; counts[i] = 3000 + (x >>> 22) % 800; }
      const frame = { width: w, height: w, counts, exposureMs: 2000, serial: null, start: d0 + 6 * HOUR, net: "themis", site: "atha", minute: d0 + 6 * HOUR };
      const { model } = stub({ frame: () => Promise.resolve(frame), montage: () => sleep(1500).then(() => MONTAGE) });
      const t = d0 + 6 * HOUR + 30e3;
      await run(model, "white", t, t, 1, false);
      let m1 = null;
      for (let k = 0; k < 30 && !(m1 && m1.mosaic && m1.mosaic.summary.raw); k++) { await sleep(50); m1 = model.update({ ms: t, playing: false, line: "white", sites: sitesFor("themis"), inView: () => true }); }
      ok(m1 && m1.mosaic && m1.mosaic.summary.raw === 1, "the frame drawn before its montage came");
      let m2 = null;                                      // the montage is asked for 0.5 s after the frame, as the page draws on
      for (let k = 0; k < 60 && !(m2 && m2.mosaic && m2.mosaic !== m1.mosaic); k++) { await sleep(50); m2 = model.update({ ms: t, playing: false, line: "white", sites: sitesFor("themis"), inView: () => true }); }
      ok(m2.mosaic && m2.mosaic !== m1.mosaic, "the montage in: the mosaic built again (its scale measured)");
      const m3 = model.update({ ms: t, playing: false, line: "white", sites: sitesFor("themis"), inView: () => true });
      const m4 = model.update({ ms: t, playing: false, line: "white", sites: sitesFor("themis"), inView: () => true });
      ok(m4.mosaic === m3.mosaic, "then left alone");
    }
    if (mine(3)) {
      // the next hour is asked for 10 s before playback reaches it, at the speed chosen, and in the last lane
      const at = (o, from, rate) => { const x = stub(o); return { ...x, step: (dt) => x.model.update({ ms: from + dt, playing: true, rate, line: "white", light: true, sites: sitesFor("themis"), inView: () => true }) }; };
      const hour7 = U(`themis_${d0}_7_montage.jpg`), h6 = d0 + 6 * HOUR;
      const early = at({}, h6 + 49 * 60e3, 60); for (let k = 0; k < 4; k++) { early.step(k * 1000); await sleep(20); }
      ok(!early.log.montages.includes(hour7), "60×, 06:49: the next hour is not asked for yet");
      const soon = at({}, h6 + 50 * 60e3 + 30e3, 60); for (let k = 0; k < 4; k++) { soon.step(k * 1000); await sleep(20); }
      ok(soon.log.montages.includes(hour7), "06:50:30: it is"); eq(soon.log.lanes[soon.log.montages.indexOf(hour7)], 3, "in the lane that waits for the others");
      const fast = at({}, h6 + 60e3, 600); for (let k = 0; k < 4; k++) { fast.step(k * 1000); await sleep(20); }
      ok(fast.log.montages.includes(hour7), "600×: from the hour's start");
      // the hour comes while its montage still waits: it is hurried
      const slow = at({ montage: (url) => (url === hour7 ? new Promise(() => {}) : Promise.resolve(MONTAGE)) }, h6 + 59 * 60e3, 60); for (let k = 0; k < 4; k++) { slow.step(k * 1000); await sleep(20); }
      slow.step(61e3); ok(slow.log.hurried.includes(hour7), "when the hour comes, a montage still waiting goes to the front");
      // no speed given: measured, at 60 frames a second too
      const shown = at({}, h6 + 57 * 60e3, undefined), t0 = Date.now(); while (Date.now() - t0 < 420) { shown.step((Date.now() - t0) * 60); await sleep(8); }
      ok(shown.log.montages.includes(hour7), "with no speed given it is measured, however fast the frames come");
    }
    if (mine(3)) {
      // what the tiles' grays stand for: while playing, one full frame per THEMIS camera-hour, of its brightest minute and behind everything else
      const w = 256, l = lk.themis, sky = (y, x, m) => 800 + 6 * x + 2 * y + (m === 41 && y > 90 && y < 130 ? 6000 : 0);
      const counts = (m) => { const c = new Uint16Array(w * w).fill(3000); for (let i = 0; i < w * w; i++) if (l.frameElevation[i] !== 255) c[i] = 3000 + sky(i >> 8, i & 255, m); return c; };
      const strip = (gray) => { const rgba = new Uint8ClampedArray(4 * 640 * 384).fill(255); for (let m = 0; m < 60; m++) for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) { const at = 4 * ((Math.trunc(m / 10) * 64 + r) * 640 + (m % 10) * 64 + c), on = l.frameElevation[(4 * r + 2) * w + 4 * c + 2] !== 255; rgba[at] = rgba[at + 1] = rgba[at + 2] = on ? gray(sky(4 * r + 2, 4 * c + 2, m)) : 0; } return { w: 640, h: 384, rgba, tileW: 64, tileH: 64 }; };
      const g6 = (v) => (v < 3000 ? 30 + 170 * (v - 800) / 2050 : 205 + 45 * Math.min(1, (v - 3000) / 6000)), g7 = (v) => (v < 3000 ? 70 + 100 * Math.sqrt((v - 800) / 2050) : 180 + 70 * Math.min(1, (v - 3000) / 6000));
      const asked = [], give = (net, site, ms) => { asked.push(new Date(ms).toISOString().slice(11, 16)); return Promise.resolve({ width: w, height: w, counts: counts(new Date(ms).getUTCMinutes()), exposureMs: 2000, serial: null, start: ms, net, site, minute: ms }); };
      const at = (o, from, rate) => { const x = stub({ frame: give, montage: (url) => Promise.resolve(strip(url.includes("_7_") ? g7 : g6)), ...o }); return { ...x, step: (dt) => x.model.update({ ms: from + dt, playing: true, rate, line: "white", light: false, sites: sitesFor("themis"), inView: () => true }) }; };
      const px = (r, y = 22, x = 40) => r.mosaic.cams[0].image.rgba[4 * (y * 64 + x)], truth = sky(4 * 22 + 2, 4 * 40 + 2, 0);
      const p = at({}, d0 + 6 * HOUR + 10 * 60e3, 60); let r = null; for (let k = 0; k < 12; k++) { r = p.step(k * 1000); await sleep(25); }
      eq(asked.join(), "06:41", "60×: one frame of the hour, its brightest minute"); eq(p.log.frameLanes[0], 3, "in the lane that waits for the others"); near(px(r) / truth, 1, 0.04, "the tiles stand for the counts it holds");
      ok(!/approximate/.test(r.captions.scale) || /montage tiles, approximate/.test(r.captions.scale), "the legend unchanged");
      // the next hour's scale comes from this one until its own frame is in
      asked.length = 0; const q = at({ frame: (net, site, ms) => (new Date(ms).getUTCHours() === 7 ? new Promise(() => {}) : give(net, site, ms)) }, d0 + 6 * HOUR + 55 * 60e3, 60);
      for (let k = 0; k < 10; k++) { r = q.step(k * 1000); await sleep(25); } for (let k = 0; k < 6; k++) { r = q.step(301e3 + k * 1000); await sleep(25); }
      eq(new Date(r.mosaic.summary.time).getUTCHours(), 7, "past the hour"); near(px(r) / truth, 1, 0.06, "the next hour's tiles, on another curve, stand for the same counts: no step at the hour");
      // no room for it at 600×
      const many = Array.from({ length: 16 }, (_, k) => `f${k}`), f = stub({ codes: many, frame: give, montage: () => Promise.resolve(strip(g6)) }), run16 = async (rate) => { asked.length = 0; let q = null; for (let k = 0; k < 20; k++) { q = f.model.update({ ms: d0 + 6 * HOUR + 10 * 60e3 + k * 1000, playing: true, rate, line: "white", light: false, sites: many.map((code, k) => ({ code, nets: ["themis"], lat: 54.6 + k / 10, lon: -113.6 })), inView: () => true }); await sleep(25); } return q; };
      r = await run16(600); eq(r.mosaic.cams.length, 16, "sixteen cameras at 600×"); eq(asked.length, 0, "no turn at the gate is left for a frame"); ok(px(r) > 0.3 * truth && px(r) < 3 * truth, `and a level assumed (${(px(r) / truth).toFixed(2)} of the true one)`);
      // the brightest minute cannot be had: the next brightest, three at most
      r = await run16(60); eq(asked.length, 16, "at 60× there is one for each");
      asked.length = 0; const n = at({ frame: (net, site, ms) => { asked.push(new Date(ms).getUTCMinutes()); return Promise.resolve(null); } }, d0 + 6 * HOUR + 10 * 60e3, 60); for (let k = 0; k < 14; k++) { n.step(k * 1000); await sleep(25); }
      eq(asked.length, 3, "a frame that cannot be had: the next brightest minute, three in all"); eq(asked[0], 41, "from the brightest on"); eq(new Set(asked).size, 3, "each once");
      // one odd full frame, with five times the counts, does not set the hour (it did, for good, when it was the first one looked at): of three minutes the middle one
      const times = (k, only = () => true) => (net, site, ms) => give(net, site, ms).then(f => (only(new Date(ms)) ? { ...f, counts: f.counts.map(v => 3000 + Math.round(k * (v - 3000))) } : f)), odd = at({ frame: times(5, (d) => d.getUTCMinutes() === 10) }, d0 + 6 * HOUR + 13 * 60e3, 60);
      for (const m of [10, 11, 12]) for (let k = 0; k < 22; k++) { odd.model.update({ ms: d0 + 6 * HOUR + m * 60e3 + 30e3, playing: false, line: "white", light: false, sites: sitesFor("themis"), inView: () => true }); await sleep(40); }
      for (let k = 0; k < 6; k++) { r = odd.step(k * 1000); await sleep(25); } near(px(r) / truth, 1, 0.06, "an odd frame looked at first, then two others: the tiles stand for what those hold");
      const last = at({ frame: times(5, (d) => d.getUTCMinutes() === 12) }, d0 + 6 * HOUR + 13 * 60e3, 60);
      for (const m of [10, 11, 12]) for (let k = 0; k < 22; k++) { last.model.update({ ms: d0 + 6 * HOUR + m * 60e3 + 30e3, playing: false, line: "white", light: true, sites: sitesFor("themis"), inView: () => true }); await sleep(40); }
      for (let k = 0; k < 6; k++) { r = last.step(k * 1000); await sleep(25); } near(px(r) / truth, 1, 0.06, "and one looked at last does not either (with only the light, where every frame is measured)");
      // the darkest skies are not made brighter in the hour beside theirs (a sky of 150 counts was given 225)
      const faint = at({ frame: (net, site, ms) => (new Date(ms).getUTCHours() === 7 ? new Promise(() => {}) : times(1 / 12)(net, site, ms)) }, d0 + 6 * HOUR + 55 * 60e3, 60);
      for (let k = 0; k < 10; k++) { r = faint.step(k * 1000); await sleep(25); } for (let k = 0; k < 6; k++) { r = faint.step(301e3 + k * 1000); await sleep(25); }
      eq(new Date(r.mosaic.summary.time).getUTCHours(), 7, "a sky of 150 counts, past the hour"); near(px(r) / (truth / 12), 1, 0.08, "it keeps its counts");
      // no full frame looked at: the level assumed is carried on, over the hour's edge and over 00 UT
      for (const [edge, what] of [[d0 + 7 * HOUR, "07"], [d1, "00"]]) {
        const s = stub({ codes: many, frame: give, montage: (url) => Promise.resolve(strip(url.includes(`_${Math.floor(edge / DAY) * DAY}_${(edge % DAY) / HOUR}_`) ? g7 : g6)) }), there = Object.assign({}, l, { siteLonDeg: l.siteLonDeg - (edge === d1 ? 105 : 0) }), got = [];
        globalThis.LeoSkyData.lookupFor = () => Promise.resolve(there); asked.length = 0;
        for (let k = -16; k <= 8; k++) { r = s.model.update({ ms: edge + k * 10e3, playing: true, rate: 600, line: "white", light: false, sites: many.map((code, j) => ({ code, nets: ["themis"], lat: 54.6 + j / 10, lon: -113.6 })), inView: () => true }); await sleep(25); if (r.mosaic && r.mosaic.cams.length) got.push([r.mosaic.summary.time, px(r)]); }
        const before = got.filter(x => x[0] === edge - 60e3).pop(), after = got.filter(x => x[0] === edge).pop();
        ok(asked.length === 0 && before && after, `600× over ${what} UT, no full frame asked for (${asked.length})`); near(after && before ? after[1] / before[1] : null, 1, 0.06, "the same sky keeps its brightness");
      }
      // played past a very bright minute, the top comes down by a tenth a minute (it was held, or let go in one step: 12,000 counts for 4,000)
      const p2 = at({}, d0 + 6 * HOUR + 40 * 60e3, 60), tops = {}, want = {}; for (let k = 0; k < 60; k++) { r = p2.step(Math.floor(k / 3) * 60e3); await sleep(k < 9 ? 40 : 12); tops[40 + Math.floor(k / 3)] = r.mosaic.summary.themisHigh; }
      const lone = at({}, d0 + 6 * HOUR + 42 * 60e3, 60); for (let k = 0; k < 9; k++) { r = lone.step(k * 1000); await sleep(40); } want.low = r.mosaic.summary.themisHigh;
      const steps = Object.entries(tops).filter(([m]) => m >= 41).map(([, v]) => v), least = Math.min(...steps.slice(1).map((v, k) => v / steps[k]));
      ok(steps[0] > 1.8 * want.low && least > 0.88, `06:41 is drawn to ${steps[0]} counts, 06:42 on its own to ${want.low}: lowered step by step (${steps.join(" ")})`); eq(steps[steps.length - 1], want.low, "down to its own top");
      ok(steps.slice(1).every((v, k) => v < steps[k] || v === want.low), "without a stop on the way");
      const M41 = { ...MONTAGE, rgba: MONTAGE.rgba.slice(), tag: "41" }; for (let y = 24; y < 34; y++) for (let x = 12; x < 52; x++) M41.rgba.set([60, 235, 90], 4 * ((4 * 64 + y) * 640 + 64 + x));
      const said = (h) => ({ start: Math.floor(h / HOUR) * HOUR, verdicts: { "trexRGB:atha": Array.from({ length: 60 }, () => ({ cloudy: false, confidence: 95 })) } });
      const color = stub({ montage: () => Promise.resolve(M41), verdicts: said }), topAt = async (s, m, n) => { let q = null; for (let k = 0; k < n; k++) { q = s.model.update({ ms: d0 + 6 * HOUR + m * 60e3 + 5e3, playing: true, rate: 60, line: "color", light: true, sites: sitesFor("trexRGB"), inView: () => true }); await sleep(20); } return q.mosaic.summary.colorTop; };
      const ct = []; for (let m = 40; m < 60; m++) ct.push(await topAt(color, m, m === 40 ? 12 : 4)); const self = await topAt(stub({ montage: () => Promise.resolve(M41), verdicts: said }), 59, 12);
      ok(ct[1] === 255 && ct.slice(2).every((v, k) => v >= 0.88 * ct[k + 1]) && ct[2] < 255, `in color, with only the light, too (${ct.map(Math.round).join(" ")})`); eq(ct[ct.length - 1], self, "down to its own");
      // white in the picture tells how a bright arc is colored only in a sky that every verdict near the minute calls clear: it is the color of moonlit cloud too
      const real = SM.withRoom, given = {}; let way = null;
      SM.withRoom = (l, d, p = null) => { (given[way] = given[way] || new Set()).add(p !== null); return real(l, d, p); };
      try {
        const told = (cloudy) => (h) => ({ start: Math.floor(h / HOUR) * HOUR, verdicts: { "trexRGB:atha": Array.from({ length: 60 }, (_, m) => ({ cloudy: cloudy(m), confidence: 95 })) } });
        for (const [name, verdicts] of [["clear", told(() => false)], ["cloudy", told(() => true)], ["both", told((m) => m === 43)], ["none", (h) => ({ start: Math.floor(h / HOUR) * HOUR, verdicts: {} })]]) { way = name; await topAt(stub({ montage: () => Promise.resolve(M41), verdicts }), 42, 12); }
      } finally { SM.withRoom = real; }
      eq(["clear", "cloudy", "both", "none"].map(k => [...(given[k] || [])].join("/")).join(" "), "true false false false", "the picture's own white counts under clear verdicts only");
    }
    if (mine(3)) {
      // "All": a color camera whose montage failed gives its site to THEMIS until the montage is in hand, and is still asked for
      let fail = true;
      const { model, log } = stub({ montage: (url) => Promise.resolve(url.includes("trexRGB") && fail ? null : MONTAGE), miss: () => "transient" }), sites = [{ code: "atha", nets: ["themis", "trexRGB"], lat: 54.6026, lon: -113.6443 }], t = d0 + 6 * HOUR + 30e3;
      const up = () => model.update({ ms: t, playing: true, rate: 60, line: "all", light: true, sites, inView: () => true }); let r = null;
      for (let k = 0; k < 15; k++) { r = up(); await sleep(30); }
      eq(r.cams.map(c => c.net).join(), "themis", "All: the color montage failed, THEMIS's is drawn"); const n = log.montages.filter(u => u.includes("trexRGB")).length; ok(n >= 1, "the color one was asked for");
      const { mock } = require("node:test"); mock.timers.enable({ apis: ["Date"], now: Date.now() + 61e3 });
      try { fail = false; for (let k = 0; k < 6; k++) { r = up(); for (let j = 0; j < 30; j++) await Promise.resolve(); } } finally { mock.timers.reset(); }
      ok(log.montages.filter(u => u.includes("trexRGB")).length > n, "it is asked for again later"); for (let k = 0; k < 6; k++) { r = up(); await sleep(20); } eq(r.cams.map(c => c.net).join(), "trexRGB", "and drawn once it is in");
      // "Color": a site whose TREx picture is not in yet is drawn by its SMILE camera, once (LUCK, PINA, RABB and FSMI, 2026-12-22 06:28 UT:
      // TREx had the hour's minutes 0–8, SMILE 0–28)
      const upTo = (m1) => { const m = px(); for (let k = m1; k < 60; k++) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const i = 4 * ((Math.floor(k / 10) * 64 + y) * 640 + (k % 10) * 64 + x); m.rgba[i] = m.rgba[i + 1] = m.rgba[i + 2] = 255; } return m; };
      const two = async (minute, trex, smile) => { const s = stub({ codes: ["luck"], montage: (url) => Promise.resolve(url.includes("trexRGB") ? trex : smile) }); globalThis.LeoSkyData.lookupFor = () => Promise.resolve(lk.trexRGB); let r = null; for (let k = 0; k < 40; k++) { r = s.model.update({ ms: d0 + 6 * HOUR + minute * 60e3, playing: false, line: "color", light: true, sites: [{ code: "luck", nets: ["trexRGB", "smile"], lat: 51.15, lon: -107.26 }], inView: () => true }); await sleep(25); } return r.cams.map(c => c.net).join() + "|" + r.captions.sky; };
      const late = await two(20, upTo(9), upTo(29)), early = await two(5, upTo(9), upTo(29)), gone = await two(20, null, upTo(29));
      ok(/^smile\|.*1 of 1 camera \(SMILE 1\)/.test(late), `Color: TREx has no picture of the minute, SMILE's is drawn (${late})`); ok(/^trexRGB\|.*1 of 1 camera \(TREx 1\)/.test(early), `with both, TREx's (${early})`); ok(/^smile\|/.test(gone), `TREx's montage failed: SMILE's (${gone})`);
      // no skymap covers a camera: its montage is not asked for, and a skymap that could not be read is asked for again
      const bare = stub(); globalThis.LeoSkyData.lookupFor = () => Promise.resolve(null); let c = null;
      for (let k = 0; k < 8; k++) { c = bare.model.update({ ms: t, playing: true, rate: 60, line: "white", light: true, sites: sitesFor("themis"), inView: () => true }); await sleep(20); }
      ok(bare.log.montages.length <= 1, `no skymap: no more montages asked for (${bare.log.montages.length})`); ok(/no skymap/.test(c.captions.sky), `and the legend says so (${c.captions.sky})`);
      let woken = 0, tries = 0; const shaky = stub({ request: () => { woken++; } }); globalThis.LeoSkyData.lookupFor = () => { tries++; return tries < 2 ? Promise.reject(new Error("offline")) : Promise.resolve(lk.themis); };
      for (let k = 0; k < 8; k++) { c = shaky.model.update({ ms: t, playing: false, line: "white", light: false, sites: sitesFor("themis"), inView: () => true }); await sleep(20); }
      ok(!/no skymap/.test(c.captions.sky), `a skymap that could not be read is not one that is missing (${c.captions.sky})`);
    }
    if (mine(3)) {
      // cloud verdicts count by the minutes around: a lone one does not switch a camera off, and near a change it comes in by degrees
      const w = 256, t = d0 + 6 * HOUR + 30 * 60e3 + 30e3, counts = Uint16Array.from({ length: w * w }, (_, i) => 3000 + (lk.themis.frameElevation[i] === 255 ? 0 : 700 + ((i >> 8) > 100 && (i >> 8) < 130 ? 5000 : 0)));
      const frame = (net, site, ms) => Promise.resolve({ width: w, height: w, counts, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms });
      const gainWith = async (cloudy, conf = 95) => { const { model } = stub({ frame, montage: () => Promise.resolve(null) }); globalThis.LeoSkyData.cloudHour = (ms) => Promise.resolve({ start: Math.floor(ms / HOUR) * HOUR, verdicts: { "themis:atha": Array.from({ length: 60 }, (_, m) => ({ cloudy: cloudy(m), confidence: conf })) } }); let r = null; for (let k = 0; k < 90 && !(r && r.mosaic && r.mosaic.cams.length && r.mosaic.summary.classified); k++) { r = model.update({ ms: t, playing: false, line: "white", light: true, sites: sitesFor("themis"), inView: () => true }); await sleep(40); } return [r.mosaic.cams[0].k[16][0], r]; };
      const lone = await gainWith(m => m === 30), edge = await gainWith(m => m > 30), all = await gainWith(() => true), none = await gainWith(() => false);
      near(none[0], 1, 1e-6, "clear: drawn whole"); near(all[0], 0.4, 1e-6, "cloudy for the quarter hour: at 0.4"); near(lone[0], 1 - 0.6 * 7 / 49, 1e-3, "one cloudy minute among clear ones: hardly dimmer"); near(edge[0], 1 - 0.6 * 21 / 49, 1e-3, "where cloud comes in: about halfway");
      ok(/Cloudy \(UCalgary's classifier\): ATHA/.test(lone[1].captions.condition), "the legend gives the minute's own verdict");
      // past the hour's edge the next hour's verdicts count, once they are in (GILL, 2022-12-23: at 0.4 at 06:59 and whole at 07:00)
      const { model } = stub({ montage: () => Promise.resolve(MONTAGE) }), hr = d0 + 6 * HOUR; globalThis.LeoSkyData.cloudHour = (ms) => Promise.resolve({ start: Math.floor(ms / HOUR) * HOUR, verdicts: { "themis:atha": Array.from({ length: 60 }, () => ({ cloudy: ms < hr + HOUR, confidence: 99 })) } });
      const at = async (ms) => { let r = null; for (let k = 0; k < 12; k++) { r = model.update({ ms, playing: true, rate: 60, line: "white", light: true, sites: sitesFor("themis"), inView: () => true }); await sleep(25); } return r.mosaic.cams[0].k[16][0]; };
      await at(hr + 58 * 60e3); await at(hr + 58 * 60e3); near(await at(hr + 59 * 60e3), 1 - 0.6 * 28 / 49, 1e-3, "06:59, cloudy to the hour's end: already brighter"); near(await at(hr + 60 * 60e3), 1 - 0.6 * 21 / 49, 1e-3, "07:00: a step of a tenth, not of six");
    }
    if (mine(3)) {
      // 600×: a minute's light takes longer than the clock leaves it. The minute begun is finished, so the picture goes on
      const codes = Array.from({ length: 14 }, (_, k) => `e${k}`), sites = codes.map((code, k) => ({ code, nets: ["themis"], lat: 54.6 + k / 10, lon: -113.6 })), { model } = stub({ codes });
      const at = (ms, playing) => model.update({ ms, playing, rate: 600, line: "white", light: true, sites, inView: () => true }), t = d0 + 6 * HOUR; let r = null;
      for (let k = 0; k < 12; k++) { r = at(t, false); await sleep(30); }
      const from = Date.now(), seen = new Set(), lags = []; while (Date.now() - from < 1800 || (seen.size < 5 && Date.now() - from < 20e3)) { const ms = t + 600 * (Date.now() - from); r = at(ms, true); if (r.mosaic && r.mosaic.cams.length) { seen.add(r.mosaic.summary.time); lags.push((ms - r.mosaic.summary.time) / 60e3); } await sleep(14); }
      ok(seen.size >= 5, `600×: ${seen.size} minutes drawn in ${((Date.now() - from) / 1000).toFixed(1)} s (1.8 on a computer with nothing else to do)`); ok(Math.max(...lags.slice(20)) < 7, `never more than ${Math.max(...lags.slice(20)).toFixed(1)} minutes behind`);
    }
    if (mine(3)) {
      // the next hour's own cameras: one that begins in it is fetched ahead, one that ends is not
      const codes = ["atha", "b1", "b2"], sites = codes.map((code, k) => ({ code, nets: ["themis"], lat: 54.6 + k / 10, lon: -113.6 })), { model, log } = stub({ codes, hours: (code, h) => (code === "b1" ? h >= 7 : code === "b2" ? h <= 6 : true) });
      let r = null; for (let k = 0; k < 5; k++) { r = model.update({ ms: d0 + 6 * HOUR + 52 * 60e3 + k * 1000, playing: true, rate: 60, line: "white", light: true, sites, inView: () => true }); await sleep(20); }
      const ahead = log.montages.filter(u => u.includes("_7_"));
      ok(ahead.some(u => u.includes("_b1_")) && !ahead.some(u => u.includes("_b2_")), `asked ahead for 07 UT: the camera that begins then, not the one that ends (${ahead.length})`);
      eq(r.cams.length, 2, "while the hour on show keeps its own two");
      // a camera whose sky gets dark later in the hour on show: fetched ahead, and not drawn before
      const east = -113.6 + 60, west = { code: "b1", nets: ["themis"], lat: 54.6, lon: -113.6 }, h2 = d0 + 2 * HOUR, el = (m) => SM.sunElevationDeg(west.lat, west.lon, h2 + m * 60e3);
      ok(el(2) > -10 && el(59) < -10, `(the Sun there: ${el(2).toFixed(1)}° at 02:02, ${el(59).toFixed(1)}° at 02:59)`);
      const dusk = stub({ codes: ["atha", "b1"] }), flat = (la, lo) => [lo + 400, 300 - la]; let q = null;
      for (let k = 0; k < 6; k++) { const now = h2 + 2 * 60e3 + k * 1000; q = dusk.model.update({ ms: now, playing: true, rate: 60, line: "white", light: true, sites: [{ code: "atha", nets: ["themis"], lat: 54.6, lon: east }, west], inView: () => true, dark: (la, lo) => SM.sunElevationDeg(la, lo, now) <= -10, project: flat, width: 800, height: 600 }); await sleep(20); }
      const at = dusk.log.montages.findIndex(u => u.includes("_2_b1_")); ok(at >= 0 && dusk.log.lanes[at] === 3, "a camera whose sky gets dark later in the hour is fetched ahead"); eq(q.cams.map(c => c.site).join(), "atha", "and not drawn before");
      // through 00 UT the next day's own stations
      const day = stub({ codes: ["atha", "b1"] }), of = (c) => [{ code: c, nets: ["themis"], lat: 54.6, lon: -113.6 }];
      for (let k = 0; k < 6; k++) { day.model.update({ ms: d1 - 8 * 60e3 + k * 1000, playing: true, rate: 60, line: "white", light: true, sites: of("atha"), nextSites: of("b1"), inView: () => true }); await sleep(20); }
      ok(day.log.montages.some(u => u.includes(`${d1}_0_b1_`)) && !day.log.montages.some(u => u === U(`themis_${d1}_0_montage.jpg`)), "at 23:52 the next day's stations are asked for by the next day's list");
    }
    if (mine(3)) {
      // a minute is drawn to the same top by any route: a brighter minute before it leaves nothing behind
      const w = 256, bright = (ms) => (new Date(ms).getUTCHours() === 5 ? 9000 : 6200), frame = (net, site, ms) => { const counts = new Uint16Array(w * w); for (let i = 0; i < w * w; i++) counts[i] = 1000 + ((i >> 8) % 40 < 6 ? bright(ms) : 0); return Promise.resolve({ width: w, height: w, counts, exposureMs: 2000, serial: null, start: ms, net, site, minute: ms }); };
      const top = async (light, route) => { const { model } = stub({ frame, montage: () => Promise.resolve(null) }); let r = null; for (const t of route) for (let k = 0; k < 18; k++) { r = model.update({ ms: t, playing: false, line: "white", light, sites: sitesFor("themis"), inView: () => true }); await sleep(35); } return `${r.mosaic.summary.themisHigh}/${r.mosaic.cams[0].softening}`; };
      const a = d0 + 5 * HOUR + 12 * 60e3, b = d0 + 6 * HOUR, tops = await Promise.resolve([]);
      for (const light of [false, true]) { const direct = await top(light, [b]), seek = await top(light, [a, b]); tops.push(`${direct} = ${seek}`); eq(seek, direct, `${light ? "only the light" : "the whole pictures"}: 06:00 by a seek from 05:12 as loaded there (top/softening)`); }
    }
    if (mine(3)) {
      // paused, a listing that failed is asked again by itself: after a minute, then two
      const { mock } = require("node:test");
      let answers = 0, woken = 0;
      const { model, log } = stub({ request: () => { woken++; } }), up = () => model.update({ ms: d0 + 6 * HOUR, playing: false, line: "white", light: true, sites: sitesFor("themis"), inView: () => true });
      const D = globalThis.LeoSkyData, list = D.montageList; D.montageList = (net, ms) => (++answers <= 2 ? Promise.resolve(null) : list(net, ms)); D.resting = () => ({ ucalgary: 0 });
      const tick = async (ms) => { mock.timers.tick(ms); for (let k = 0; k < 20; k++) await Promise.resolve(); };
      mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
      try {
        up(); await tick(0); const w0 = woken;
        eq(answers, 1, "asked once"); await tick(50e3); up(); await tick(0); eq(answers, 1, "50 s later not again");
        await tick(11e3); ok(woken > w0, "a minute after the failure the view is woken"); up(); await tick(0); eq(answers, 2, "and asks again");
        const w1 = woken; await tick(70e3); up(); await tick(0); eq(answers, 2, "the second failure waits longer"); await tick(55e3); ok(woken > w1, "two minutes, then the view is woken"); up(); await tick(0); eq(answers, 3, "and it recovers");
      } finally { mock.timers.reset(); }
      ok(log.lists.length === 1, "with the listing in hand");
    }
    if (mine(3)) {
      // "All": a color camera at white for most of the hour under the Moon gives its place to the site's THEMIS camera, once that is in
      /** A montage at white inside the lens's circle, but for `dim` of its minutes. */
      const white = (dim = 0) => { const m = px(); for (let k = 0; k < 60; k++) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const i = 4 * ((Math.floor(k / 10) * 64 + y) * 640 + (k % 10) * 64 + x), v = Math.hypot(x - 31.5, y - 31.5) > 31 ? 0 : k < dim ? 60 : 253; m.rgba[i] = m.rgba[i + 1] = m.rgba[i + 2] = v; } return m; };
      const both = [{ code: "atha", nets: ["trexRGB", "themis"], lat: 54.6026, lon: -113.6443 }], moonlit = Date.UTC(2024, 2, 24, 6, 10), dark = d0 + 6 * HOUR + 10 * 60e3;
      const drawn = async (ms, color, o = {}) => { const { model, log } = stub({ montage: (u) => (u.includes("trexRGB") ? Promise.resolve(typeof color === "function" ? color(u) : color) : (o.themis || Promise.resolve(MONTAGE))) }); let r = null; for (let k = 0, since = 0; k < 120 && since < 12; k++) { r = model.update({ ms, playing: false, line: "all", light: o.light !== false, sites: both, inView: () => true }); since = r.mosaic && r.mosaic.cams.length ? since + 1 : 0; await sleep(40); } return { nets: (/1 of 1 camera \((\w+) 1\)/.exec(r.captions.sky) || [0, r.captions.sky])[1], log, r }; };
      const a = await drawn(moonlit, white()); eq(a.nets, "THEMIS", "a full Moon, the color camera at white: THEMIS drawn");
      eq((await drawn(moonlit, white(), { light: false })).nets, "THEMIS", "the whole pictures too");
      eq((await drawn(moonlit, white(), { themis: new Promise(() => {}) })).nets, "TREx", "until THEMIS is in, the color camera");
      eq((await drawn(moonlit, white(40))).nets, "TREx", "at white in a third of the hour only: the color camera");
      eq((await drawn(dark, white())).nets, "TREx", "no Moon: at white by aurora, the color camera stays");
      // with no verdict, a moonlit sky much grayer than a clear one is cloud, haze or snow on the dome, and without a Moon light that is not aurora's color is
      // cloud's too. Drawn dim and named, not as light
      const tinted = (rgb) => { const m = px(); for (let k = 0; k < 60; k++) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const i = 4 * ((Math.floor(k / 10) * 64 + y) * 640 + (k % 10) * 64 + x), on = Math.hypot(x - 31.5, y - 31.5) <= 31 ? 1 + 0.2 * Math.sin(x + 2 * y + k / 9) : 0; for (let c = 0; c < 3; c++) m.rgba[i + c] = rgb[c] * on; } return m; };
      const told = async (ms, rgb) => { const { r } = await drawn(ms, tinted(rgb)), text = r.captions.condition || ""; return { dim: /Cloud, haze or snow, drawn dim: ATHA/.test(text), either: /Cloud or aurora, not told apart, drawn dim: ATHA/.test(text), maybe: /May be cloud, drawn less bright: ATHA/.test(text), town: /Town light, drawn dim: ATHA/.test(text), hued: /Light of aurora's color, no cloud verdict: ATHA/.test(text), gain: +r.mosaic.cams[0].k[16][0].toFixed(2), note: r.mosaic.summary.notes.atha || "",
        cap: r.mosaic.cams[0].k[16][3], top: +(255 * SM.brightestDrawn(r.mosaic.cams[0].image, r.mosaic.cams[0].lookup, r.mosaic.cams[0].drawn).wide).toFixed(0), free: r.mosaic.cams[0].image.free ? +(r.mosaic.cams[0].image.free.reduce((a, v, p) => a + (v > 0.5 && r.mosaic.cams[0].image.rgba[4 * p + 3] > 0), 0) / r.mosaic.cams[0].image.rgba.reduce((a, v, p) => a + (p % 4 === 3 && v > 0), 0)).toFixed(2) : null }; };
      const gray = await told(moonlit, [82, 99, 116]), blue = await told(moonlit, [48, 88, 140]), salmon = await told(dark, [116, 82, 74]), pale = await told(dark, [116, 110, 102]), leafy = await told(dark, [40, 116, 60]), violet = await told(dark, [84, 50, 110]), plain3 = await told(dark, [90, 90, 90]), crimson = await told(dark, [120, 40, 26]), amber = await told(dark, [130, 64, 20]);
      ok(gray.dim && gray.gain < 0.5, `gray under a full Moon: dim, and named (${JSON.stringify(gray)})`); ok(!blue.dim && blue.gain === 1, `blue, as a clear sky: as it is (${JSON.stringify(blue)})`); 
      ok([salmon, pale].every(x => x.dim && x.gain < 0.5 && !x.free), `salmon and white over the whole sky with no Moon: dim, and named (${JSON.stringify([salmon, pale])})`); ok([leafy, violet].every(x => !x.dim && !x.either && x.gain === 1), `green and violet there: as they are (${JSON.stringify([leafy, violet])})`); ok(leafy.hued && violet.hued && ![gray, blue, salmon, pale, plain3, amber].some(x => x.hued), `and named as aurora by its color, without a verdict (${[leafy, violet, gray, blue, salmon, pale, plain3, amber].map(x => x.hued)})`);
      // without a verdict a color camera's light stays under the cap, but for what has aurora's color, for each pixel
      ok([gray, blue, salmon, pale, leafy, violet, plain3, crimson, amber].every(x => x.cap === SM.UNJUDGED_TOP) && [leafy, violet].every(x => x.free > 0.9) && [gray, salmon, pale, plain3, amber].every(x => !(x.free > 0.05)), `under the cap, all but green and violet (free: ${[gray, salmon, pale, plain3, amber, leafy, violet].map(x => x.free ?? 0).join(", ")})`);
      ok(!crimson.town && !crimson.dim && !crimson.either && crimson.gain === 1 && crimson.free > 0.9, `the red line over the whole sky with no Moon: as it is (${JSON.stringify(crimson)})`); ok(amber.town && amber.gain < 0.5, `amber there: town light, dim, and named (${JSON.stringify(amber)})`);
      ok(plain3.either && plain3.gain < 0.5, `a color camera's picture without any color: not told apart (${JSON.stringify(plain3)})`);
      { const two = tinted([40, 116, 60]); for (let k = 0; k < 60; k++) for (let y = 8; y < 26; y++) for (let x = 22; x < 42; x++) { const i = 4 * ((Math.floor(k / 10) * 64 + y) * 640 + (k % 10) * 64 + x), on = 1 + 0.2 * Math.sin(x + 2 * y + k / 9); [120, 118, 112].forEach((v, c) => { two.rgba[i + c] = v * on; }); }
        const { r } = await drawn(dark, two), c = r.mosaic.cams[0], at = (x, y) => c.image.free[y * c.image.width + x]; ok(c.k[16][0] === 1 && at(32, 16) < 0.05 && at(32, 45) > 0.95 && /May be cloud, drawn less bright: ATHA/.test(r.captions.condition) && /^(.*\. )?Some of its light at 06:10 UT does not have aurora's color and may be cloud\. That part is drawn less bright\.$/.test(r.mosaic.summary.notes.atha), `a white patch in a green sky: the patch alone is under the cap, and named (${JSON.stringify([at(32, 16), at(32, 45), r.mosaic.summary.notes.atha, r.captions.condition])})`); }
      // the whole pictures of a color camera without a verdict: past the cap only where its light alone of the same minute is, and named (PFRR, 2026-12-25 07:40 to
      // 07:56 UT, the Moon 98 % lit: a moonlit sky, green enough by its own color, was drawn at 183 to 246 of 255 and not named)
      { const strip = (sky, add = () => null, on = () => true) => { const m = px(); for (let k = 0; k < 60; k++) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const i = 4 * ((Math.floor(k / 10) * 64 + y) * 640 + (k % 10) * 64 + x), g = !on(k) ? null : (Math.hypot(x - 31.5, y - 31.5) <= 31 ? 1 + 2.6 * (Math.hypot(x - 31.5, y - 31.5) / 31) ** 6 : 0) * (1 + 0.04 * Math.sin(x + 2 * y + k / 9)), more = add(x, y, k) || [0, 0, 0]; for (let c = 0; c < 3; c++) m.rgba[i + c] = g === null ? 255 : Math.min(250, g * sky[c] + (g ? more[c] : 0)); } return m; };
        const seen = async (ms, m, light = false) => { const { r } = await drawn(ms, m, { light }), c = r.mosaic.cams[0], at = SM.drawnAt(c.image, c.lookup, c.drawn), v = (y, x = 32) => Math.round(255 * at(y * c.image.width + x)), all = Array.from({ length: c.image.width * c.image.height }, (_, i) => at(i)).filter(x => x === x); return { v, top: Math.round(255 * Math.max(...all)), cap: c.k[16][3], named: /May be cloud, drawn less bright: ATHA/.test(r.captions.condition || ""), said: (r.captions.condition || "").slice(0, 200), note: r.mosaic.summary.notes.atha || "" }; };
        const moonsky = [30, 60, 46], band = (rgb) => (x, y, k) => (k >= 8 && k < 13 && y >= 30 && y < 38 && x > 8 && x < 56 ? rgb : null);
        const calm = await seen(moonlit, strip(moonsky)), arc = await seen(moonlit, strip(moonsky, band([18, 150, 32]))), gone = await seen(moonlit, strip(moonsky, band([80, 80, 80]))), alone = await seen(moonlit, strip(moonsky, band([18, 150, 32])), true);
        ok(calm.cap === SM.UNJUDGED_TOP && calm.top <= 77 && calm.named && /Some of its light at 06:10 UT does not have aurora's color and may be cloud\. That part is drawn less bright\.$/.test(calm.note), `a greenish moonlit sky: under the cap, and named (${JSON.stringify(calm)})`);
        ok(alone.v(33) > 100 && arc.v(33) > 0.95 * alone.v(33) && arc.v(15) <= 77 && arc.v(50) <= 77 && arc.named, `a green arc over it: the arc in full, the sky about it under the cap (${[alone.v(33), arc.v(33), arc.v(15), arc.v(50)].join(", ")})`); ok(gone.top <= 77 && gone.named, `gray light over it: all under the cap (${gone.top})`);
        // greenish haze nearly as bright as the lowest top, beside an arc at four times that: the arc passes, the haze does not (GILL, 2024-02-27 03:33 UT)
        const hazy = await seen(moonlit, strip(moonsky, (x, y, k) => (k >= 8 && k < 13 && x > 8 && x < 56 ? (y >= 30 && y < 38 ? [24, 200, 40] : y >= 42 && y < 52 ? [14, 100, 30] : null) : null)));
        ok(hazy.v(33) > 170 && hazy.v(44) <= 77 && hazy.v(48) <= 77, `haze beside a bright arc: under the cap (${hazy.v(33)}, ${hazy.v(44)}, ${hazy.v(48)})`);
        // with the light alone, a bright spot in a dark sky that has not aurora's color is not named for it, and a green one is
        const spots = []; for (const rgb of [[110, 110, 110], [10, 120, 20]]) { const { r } = await drawn(dark, strip([6, 8, 10], (x, y, k) => (k >= 8 && k < 13 && x === 32 && y === 40 ? rgb : null))); spots.push((r.captions.condition.match(/(May be cloud, drawn less bright|Light of aurora's color, no cloud verdict): ATHA/) || [0, "not named"])[1]); }
        eq(spots.join(" | "), "May be cloud, drawn less bright | Light of aurora's color, no cloud verdict", "a gray spot and a green one, a pixel or two wide");
        // two cameras: light passes where it is bright at the top that both cameras' light alone is drawn at, whether or not the brighter one has a verdict (PFRR beside TOOL, 2025-10-05 06:05 UT)
        const pair = async (storm, verdicts) => { const { model } = stub({ codes: ["atha", "gill"], verdicts, montage: (u) => Promise.resolve(u.includes("gill") && storm ? strip([4, 6, 8], band([60, 245, 90])) : strip(moonsky, band([16, 110, 28]))) }), sites = ["atha", "gill"].map((code, k) => ({ code, nets: ["trexRGB"], lat: 54.6 + k, lon: -113.6 })), look = async (light) => { let r = null; for (let k = 0, since = 0; k < 120 && since < 12; k++) { r = model.update({ ms: moonlit, playing: false, line: "color", light, sites, inView: () => true }); since = r.mosaic && r.mosaic.cams.length === 2 ? since + 1 : 0; await sleep(25); } const c = r.mosaic.cams.find(x => x.site === "atha"); return Math.round(255 * SM.drawnAt(c.image, c.lookup, c.drawn)(33 * c.image.width + 32)); }; return [await look(true), await look(false)]; };
        const calmPair = await pair(false), stormy = await pair(true), known = await pair(true, (h) => ({ start: Math.floor(h / HOUR) * HOUR, verdicts: { "trexRGB:gill": Array.from({ length: 60 }, () => ({ cloudy: false, confidence: 95 })) } }));
        ok(calmPair[0] > 100 && calmPair[1] > 100 && stormy[0] < 77 && stormy[1] <= 77 && known[0] < 77 && known[1] <= 77, `an arc passes where the light alone, at the brightest camera's top, is bright: [light alone, whole] ${JSON.stringify([calmPair, stormy, known])}`);
        const night = [12, 14, 16], green = await seen(dark, strip(night, band([20, 190, 40]))), lone = await seen(dark, strip(night, band([20, 190, 40]), (k) => k > 7 && k < 13)); ok(green.v(33) > 190, `in a dark sky the arc is as bright as in the picture (${green.v(33)})`); ok(lone.top <= 77 && lone.named, `with too few tiles for a dark level nothing says what its light is: all under the cap, and named (${JSON.stringify([lone.top, lone.said])})`);
        const early = strip(night, band([20, 190, 40]), (k) => k > 7 && k < 13), before = strip(night), beside = await seen(dark, (u) => (u.includes("_6_") ? early : before)); ok(beside.v(33) > 190, `with the hour beside it for a dark level: in full (${beside.v(33)})`); }
      // THEMIS's pictures are gray: with no verdict its light is bright only where its tiles look and move as aurora does (S.hourSigns)
      const wave = (x, y, t) => Math.sin(x / 7 + t) * Math.cos(y / 9 - t / 2) + 0.6 * Math.sin((x + y) / 5 - t), jump = (m) => 0.35 * Math.sin(m * 0.9) + 0.15 * Math.sin(m * 2.3);
      const drift = (e, o, m) => 175 + 45 * wave(32 * e, 32 * o, m / 12) + 30 * e, arc = (e, o, m) => 70 + 40 * e + (90 + 70 * Math.sin(m * 1.7)) * Math.exp(-(((o - jump(m)) / 0.09) ** 2));
      const domes = (gray, on = () => true) => { const m = px(); for (let k = 0; k < 60; k++) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const i = 4 * ((Math.floor(k / 10) * 64 + y) * 640 + (k % 10) * 64 + x), e = (x - 31.5) / 31.5, o = (31.5 - y) / 31.5, v = !on(k) ? 255 : Math.hypot(e, o) > 1 ? 0 : Math.max(1, Math.min(254, gray(e, o, k))); m.rgba[i] = m.rgba[i + 1] = m.rgba[i + 2] = v; } return m; };
      const theta = async (ms, m, o = {}) => { const { model } = stub({ montage: () => Promise.resolve(m), hours: o.hours, verdicts: o.verdicts }); let r = null; for (let k = 0, since = 0; k < 90 && since < 12; k++) { r = model.update({ ms, playing: false, line: "white", light: o.light !== false, sites: sitesFor("themis"), inView: () => true }); since = r.mosaic && (o.light !== false || r.mosaic.cams.length) && !(o.verdicts && /loading/.test(r.captions.condition || "loading")) ? since + 1 : 0; await sleep(40); }
        const c = r.mosaic.cams[0]; return { gain: c ? +c.k[16][0].toFixed(2) : null, cap: c ? c.k[16][3] : null, top: c ? +(255 * SM.brightestDrawn(c.image, c.lookup, c.drawn).wide).toFixed(0) : null, most: c ? +(255 * SM.brightestDrawn(c.image, c.lookup, c.drawn).most).toFixed(0) : null, text: r.captions.condition || "", scale: r.captions.scale, sky: r.captions.sky, note: r.mosaic.summary.notes.atha || "" }; };
      const cloudy = await theta(moonlit, domes(drift)), lively = await theta(moonlit, domes(arc)), moonless = await theta(dark, domes(drift)), night = await theta(dark, domes(arc));
      // (2026-11-28 03:20 UT: the Moon, four fifths lit, stands 1° to 7° over ATHA's horizon and comes up; the second check's bright patches)
      const rises = Date.UTC(2026, 10, 28, 3, 30), rising = await theta(rises, domes((e, o, m) => 80 + (0.4 + m / 40) * (40 * wave(32 * e, 32 * o, m / 12) + 60 * Math.max(0, e))));
      ok(cloudy.gain === 0.4 && /Cloud[^·]*, drawn dim: ATHA/.test(cloudy.text), `cloud that drifts under a full Moon: dim, and named (${JSON.stringify(cloudy)})`);
      // (the most a white-light camera's light reaches without a verdict is 77 of 255, whatever its signs)
      const either = /Cloud or aurora, not told apart, drawn dim: ATHA/, under = (x) => x.cap === SM.UNJUDGED_TOP && x.top > 20 && x.top <= 77;
      ok(lively.gain === 1 && under(lively) && either.test(lively.text) && /It is drawn dim\.$/.test(lively.note), `an arc that jumps and flickers: whole, under the cap, and named (${JSON.stringify(lively)})`);
      ok(/without a cloud verdict, light stays under 30 % of white/.test(lively.scale), `and the scale says so (${lively.scale})`);
      ok(moonless.gain === 0.4 && /Cloud[^·]*, drawn dim: ATHA/.test(moonless.text), `cloud that drifts on a night without a Moon: dim, and named (${JSON.stringify(moonless)})`);
      ok(night.gain === 1 && under(night) && either.test(night.text), `an arc on such a night: the same (${JSON.stringify(night)})`);
      const whole = await theta(moonlit, domes(drift), { light: false }); ok(under(whole) && either.test(whole.text), `the whole pictures: under the cap too, and named (${JSON.stringify(whole)})`);
      // one or two pixels that come out brighter than dim are named too, and a quiet sky is not (MCGR, 2017-11-07 08:48 UT: a spot 8 pixels wide on the screen)
      { const quiet = (e, o, m) => 60 + 25 * e + 6 * Math.sin(9 * e + 7 * o + m / 11), speck = await theta(dark, domes((e, o, m) => quiet(e, o, m) + (m > 7 && m < 13 && Math.abs(e - 0.206) < 0.02 && Math.abs(o - 0.206) < 0.02 ? 150 : 0))), none = await theta(dark, domes(quiet));
        ok(speck.cap && speck.most > 31 && speck.most <= 77 && speck.top < 31 && /drawn dim: ATHA/.test(speck.text) && none.most < 31 && !/ATHA/.test(none.text), `a speck of light in a quiet sky: named, and without it not (${JSON.stringify([speck.most, speck.top, speck.text, none.most, none.text])})`); }
      // a sky that is bright, even and without stars at the minute drawn is cloud, whatever the half hour before did
      const closes = await theta(moonlit + 37 * 60e3, domes((e, o, m) => (m < 40 ? arc(e, o, m) : 205 + 12 * e + 3 * wave(32 * e, 32 * o, m / 12)))); ok(closes.gain < 0.5 && /Cloud, haze or snow, drawn dim: ATHA/.test(closes.text), `cloud closes over that arc: dim, and named as cloud (${JSON.stringify(closes)})`);
      ok(rising.gain === 0.4 && /Cloud[^·]*, drawn dim: ATHA/.test(rising.text), `cloud the rising Moon lights up: dim, and named (${JSON.stringify(rising)})`);
      // signs between cloud's and aurora's: drawn in part, and the legend says so
      { const at = SM.signsAt; SM.signsAt = () => 1.7; try { const part = await theta(moonlit, domes(arc)); ok(part.gain > 0.7 && part.gain < 0.95 && under(part) && either.test(part.text), `signs halfway: drawn less bright, and named (${JSON.stringify(part)})`); }
        finally { SM.signsAt = at; } }
      const verdict = (cloudy) => (h) => ({ start: Math.floor(h / HOUR) * HOUR, verdicts: { "themis:atha": Array.from({ length: 60 }, () => ({ cloudy, confidence: 95 })) } });
      const said = await theta(moonlit, domes(drift), { verdicts: verdict(false) }), called = await theta(moonlit, domes(arc), { verdicts: verdict(true) });
      ok(said.gain === 1 && !said.cap && said.top > 120 && !/drawn dim/.test(said.text) && !/without a cloud verdict/.test(said.scale), `a sky the classifier calls clear is drawn as it is, with no cap (${JSON.stringify(said)})`); ok(called.gain === 0.4 && /Cloudy \(UCalgary's classifier\): ATHA/.test(called.text), `and one it calls cloudy dim, by its word (${JSON.stringify(called)})`);
      // the Red line: one red filter does not tell aurora from moonlit cloud, or from the Moon in the lens (RESU, 2026-12-24 07:30 UT: the Moon's star was drawn at 255
      // of 255, and no camera was named). Without a verdict all of it is under the cap, as THEMIS's is, and named; with a clear one it has its full light
      { lk.rego = lk.rego || await real.lookupFor("rego", "gill", d0 + 12 * HOUR);
        const N = lk.rego.frameWidth, star = (e, o, m) => Math.min(254, 24 + 8 * e + 3 * Math.sin(5 * o + m) + (Math.abs(m - 10) < 4 && (Math.abs(e + 0.2) < 0.1 || Math.abs(o - 0.1) < 0.1) && Math.hypot(e + 0.2, o - 0.1) < 0.5 ? 235 : 0)), quiet = (e, o, m) => 24 + 8 * e + Math.sin(5 * o + m);
        const full = (net, site, ms) => { const counts = new Uint16Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) counts[y * N + x] = 400 + 60 * star((x + 0.5) / N * 2 - 1, 1 - (y + 0.5) / N * 2, 10); return Promise.resolve({ width: N, height: N, counts, exposureMs: 2000, serial: 15652, start: ms, net, site, minute: ms }); };
        const look = async (ms, m, o = {}) => { const { model } = stub({ montage: () => Promise.resolve(m), verdicts: o.verdicts, frame: o.frame }); if (o.cal) globalThis.LeoSkyData.regoCal = () => Promise.resolve({ flat: new Float32Array(N * N).fill(1), rayleighsPerDNPerSecond: 1.5, file: "x", from: "20210908", early: false }); let r = null; const first = [];
          for (let k = 0, since = 0; k < 90 && since < 14; k++) { r = model.update({ ms, playing: !!o.playing, rate: 60, line: "red", light: o.light !== false, sites: sitesFor("rego"), inView: () => true }); if (r.mosaic && r.mosaic.cams.length && !first.length) first.push(r.mosaic.cams[0].k[16][3], r.captions.condition); since = r.mosaic && r.mosaic.cams.length && !(o.verdicts && /loading/.test(r.captions.condition || "loading")) && !(o.frame && !r.mosaic.summary.raw) && !(o.cal && !r.mosaic.summary.regoRayleighs) ? since + 1 : 0; await sleep(30); }
          const c = r.mosaic.cams[0], at = SM.drawnAt(c.image, c.lookup, c.drawn); let most = 0; for (let i = 0; i < c.image.width * c.image.height; i++) most = Math.max(most, at(i) || 0);
          return { cap: +c.k[16][3].toFixed(3), most: Math.round(255 * most), free: !!c.image.free, text: r.captions.condition || "", scale: r.captions.scale, note: r.mosaic.summary.notes.atha || "", first, raw: r.mosaic.summary.raw }; };
        const NAMED = / · Without a cloud verdict, drawn dim: ATHA( |$)/, NOTE = /The page has no cloud verdict near 06:10 UT\. The red line alone does not tell aurora from cloud, moonlight or twilight\. Its light is drawn dim\.$/, SCALE = /; without a cloud verdict, light stays under 30 % of full red$/;
        const held = (x) => x.cap === 0.2 && !x.free && x.most > 31 && x.most <= 77 && NAMED.test(x.text) && NOTE.test(x.note) && SCALE.test(x.scale), open = (x) => x.cap === 0 && x.most > 200 && !NAMED.test(x.text) && !/cloud verdict/.test(x.note + x.scale);
        for (const [name, o] of [["tiles", {}], ["tiles, playing", { playing: true }], ["a full frame", { frame: full }], ["a calibrated frame", { frame: full, cal: true }]]) for (const light of [true, false]) {
          const what = `the Red line, ${name}, ${light ? "only the light" : "the whole picture"}`, m = domes(star), none = await look(moonlit, m, { ...o, light }), clear = await look(moonlit, m, { ...o, light, verdicts: verdict(false) });
          ok(held(none), `${what}, no verdict: under the cap, named, and the scale and the note say so (${JSON.stringify(none)})`); ok(open(clear), `${what}, a clear verdict: its full light (${JSON.stringify(clear)})`);
        }
        const moonlessRed = await look(dark, domes(star)); ok(held(moonlessRed), `on a night without a Moon the same (${JSON.stringify(moonlessRed)})`);
        const calm = await look(moonlit, domes(quiet)); ok(calm.cap === 0.2 && calm.most <= 20 && !NAMED.test(calm.text) && !NOTE.test(calm.note), `a quiet sky with nothing in it is not named (${JSON.stringify(calm)})`);
        // named by the red it is drawn in, which is half as bright again as its brightness: a small patch at 24 of 255 is named, though its brightness is 16
        const faint = await look(moonlit, domes((e, o, m) => 24 + (Math.abs(m - 10) < 3 && Math.hypot(e + 0.2, o - 0.1) < 0.09 ? 5 : 0))); ok(faint.most > 20 && faint.most < 30 && faint.most / 1.5 < 20 && NAMED.test(faint.text) && NOTE.test(faint.note), `a faint small patch is named by the red it is drawn in (${JSON.stringify(faint)})`);
        const cloudyRed = await look(moonlit, domes(star), { verdicts: verdict(true) }); ok(cloudyRed.cap === 0 && /Cloudy \(UCalgary's classifier\): ATHA/.test(cloudyRed.text) && !NAMED.test(cloudyRed.text), `a cloudy verdict decides as before (${JSON.stringify(cloudyRed)})`);
        for (const light of [true, false]) { let give = null; const slow = new Promise(r => { give = r; }), wait = setTimeout(() => give(), 900), late = await look(moonlit, domes(star), { light, verdicts: (h) => slow.then(() => verdict(false)(h)) }); clearTimeout(wait);
          ok(late.first[0] === SM.UNJUDGED_RED && NAMED.test(late.first[1]) && open(late), `${light ? "only the light" : "the whole picture"}, the verdict comes late: under the cap and named until then, its full light after (${JSON.stringify(late)})`); }
      }
      const five = await theta(moonlit - 7 * 60e3, domes(arc, (k) => k < 5), { hours: (code, h) => h === 6 }), black = await theta(moonlit, domes((e) => 12 + 6 * e));
      ok(five.gain === null && /too few or too dark pictures at 06:03 UT, light left out: ATHA/.test(five.sky), `five tiles and no hour beside: no light, and named (${JSON.stringify(five)})`);
      ok(black.gain === null && /too few or too dark pictures at 06:10 UT, light left out: ATHA/.test(black.sky), `a sky at the bottom of the grays: none either (${JSON.stringify(black)})`);
      // what a montage will be asked for is worked out as it comes in, and not in the next mosaic for all cameras at once (355 ms at the present: a function of the same name hid the one that does it, until 2026-12-25)
      // (the montage before the camera's skymap, and after it)
      for (const first of ["skymap", "montage"]) { let came; const asked = new Promise((r) => { came = r; }), own = { montageDark: SM.montageDark, hourSigns: SM.hourSigns }, when = []; let drawing = false; for (const k of Object.keys(own)) SM[k] = (...a) => { when.push(k + (drawing ? " in the mosaic" : "")); return own[k](...a); };
        try { const { model } = stub({ montage: () => { came(); return Promise.resolve(domes(arc)); }, ...(first === "montage" ? { lookup: (site, ms, l) => asked.then(() => sleep(50)).then(() => l) } : {}) }); for (let k = 0; k < 40; k++) { drawing = true; try { model.update({ ms: moonlit, playing: false, line: "white", light: true, sites: sitesFor("themis"), inView: () => true }); } finally { drawing = false; } await sleep(40); } } finally { Object.assign(SM, own); }
        eq([...new Set(when)].sort().join(", "), "hourSigns, montageDark", `a montage's dark level and signs are worked out as it comes in, not in the next mosaic (the ${first} first)`); }
      // a color camera under the Moon, its sky as blue as a clear one: a gold patch beside a mast is gray and dim, a green arc bright
      const patch = (rgb, w) => { const m = tinted([48, 88, 140]); for (let k = 8; k < 13; k++) for (let y = 30; y < 30 + w; y++) for (let x = 14; x < 50; x++) { const i = 4 * ((Math.floor(k / 10) * 64 + y) * 640 + (k % 10) * 64 + x); for (let c = 0; c < 3; c++) m.rgba[i + c] = Math.min(250, m.rgba[i + c] + rgb[c]); } return m; };
      const lit = async (rgb, w) => { const { r } = await drawn(moonlit, patch(rgb, w)), c = r.mosaic.cams[0], im = c.image; let top = 0, at = null; for (let y = 30; y < 30 + w; y++) for (let x = 20; x < 44; x++) { const i = 4 * (y * im.width + x), v = [0, 1, 2].map(q => im.rgba[i + q] - c.k[7 + 3 * q][0] * c.fullScale); if (Math.max(...v) > top) { top = Math.max(...v); at = v; } } return { gain: +c.k[16][0].toFixed(2), at: at && at.map(Math.round), text: r.captions.condition || "" }; };
      const gold = await lit([80, 45, 5], 3), red = await lit([70, 12, 10], 8), green = await lit([25, 90, 30], 8), plain = (x) => x.gain < 0.5 && x.at && Math.max(...x.at) - Math.min(...x.at) < 12;
      ok(green.gain === 1 && green.at[1] > 1.5 * green.at[0], `green light in a moonlit sky: as it is (${JSON.stringify(green)})`); ok(plain(gold) && plain(red), `gold and red patches: gray and dim (${JSON.stringify([gold, red])})`);
    }
    if (mine(3)) {
      // near the present: the newest minute posted, with its age, and an hour still being written asked for again (2026-12-21: the
      // real-time view said "none posted yet" all night, as the minute on the clock never is)
      const { mock } = require("node:test"), at = (h, m) => d0 + h * HOUR + m * 60e3;
      /** A montage holding the hour's minutes before `upTo`; the rest flat, of the gray `empty`. */
      const until = (upTo, empty = 255) => { const m = px(); m.tag = `v${upTo}`; for (let k = upTo; k < 60; k++) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const i = 4 * ((Math.floor(k / 10) * 64 + y) * 640 + (k % 10) * 64 + x); m.rgba[i] = m.rgba[i + 1] = m.rgba[i + 2] = empty; } return m; };
      const live = (now, o, tell) => byHand(now, async (tick) => {
          let frame = false; const { model, log } = stub({ request: () => { frame = true; }, ...o }), line = o.line || "color", sites = o.sites || sitesFor(line === "color" ? "trexRGB" : "themis");
          // (in the whole pictures too a color camera's light alone is worked out over some frames of the page: those are drawn before the clock goes on)
          const look = async (n = 6, playing = false, step = 1000) => { let r = null; for (let k = 0; k < n; k++) { const draw = () => { frame = false; r = model.update({ ms: o.ms ? o.ms() : Date.now() - (o.behind || 0), playing, rate: "rate" in o ? o.rate : 1, line, light: !!o.light, sites, inView: () => true, ...(o.view ? o.view() : {}) }); }; draw(); for (let q = 0; !o.light && frame && q < 90; q++) draw(); await tick(step); } return r; };
          await tell(look, log, (ms) => mock.timers.tick(ms), (ms) => { const now = Date.now; Date.now = () => now.call(Date) + ms; });      // (the last: the clock alone goes on, as while the computer sleeps)
      });
      const shown = (r) => (r.mosaic && r.mosaic.cams.length ? new Date(r.mosaic.summary.time).toISOString().slice(11, 16) : "none");
      let hold = 10;
      await live(at(8, 33), { hours: (c, h) => h <= 8, montage: (u) => Promise.resolve(u.includes(`_${d0}_8_`) ? until(hold) : until(60)), again: () => until(hold) }, async (look, log, pass) => {
        const r = await look();
        eq(shown(r), "08:09", "color at 08:33, the hour written to 08:09: 08:09 drawn");
        ok(/ 08:09 UT, 24 min before the time shown · 1 of 1 camera \(TREx 1\)$/.test(r.captions.sky), `the legend: ${r.captions.sky}`);
        eq(log.again.length, 0, "not asked again at once");
        hold = 30; pass(5 * 60e3 + 1000);
        const n = log.montages.length, r2 = await look();
        ok(log.again.length === 1 && log.montages.length === n, "five minutes later the hour is asked for again, once");
        eq(shown(r2), "08:29", "and its new minutes are drawn");
        pass(5 * 60e3 + 1000);
        const r3 = await look();
        ok(log.again.length === 2 && shown(r3) === "08:29", "the same file again: the picture stays");
      });
      await live(at(8, 20), { hours: (c, h) => h <= 8, montage: (u) => Promise.resolve(u.includes(`_${d0}_8_`) ? until(0) : until(60)) }, async (look) => eq(shown(await look()), "07:59", "an hour posted without a picture: the hour before"));
      await live(at(8, 5), { line: "white", hours: (c, h) => h <= 6 }, async (look, log) => {
        const r = await look();
        eq(shown(r), "06:59", "THEMIS, posted to 06 UT: 06:59 at 08:05"); ok(/66 min before the time shown/.test(r.captions.sky), "with its age");
        eq(log.again.length, 0, "a whole hour is not asked for again");
      });
      await live(at(8, 10), { line: "white", hours: (c, h) => h <= 7, montage: (u) => Promise.resolve(u.includes(`_${d0}_7_`) ? until(49, 240) : until(60)) }, async (look) => eq(shown(await look()), "07:48", "THEMIS marks its empty minutes light gray, 240 of 255: not pictures"));
      await live(at(8, 5), { line: "white", hours: (c, h) => h <= 2 }, async (look) => { const r = await look(); eq(shown(r), "none", "nothing posted for five hours: no picture"); ok(/none posted yet/.test(r.captions.sky), `the legend: ${r.captions.sky}`); });
      await live(at(8, 5), { line: "white", hours: (c, h) => h <= 3, behind: 4 * HOUR }, async (look) => eq(shown(await look()), "none", "a time four hours ago without pictures stays without: only near the present is an earlier minute drawn"));
      const two = ["atha", "b"].map((code, k) => ({ code, nets: ["trexRGB"], lat: 54.6026 - k, lon: -113.6443 }));
      await live(at(8, 33), { codes: ["atha", "b"], sites: two, hours: (c, h) => h <= (c === "b" ? 7 : 8), montage: (u) => Promise.resolve(u.includes(`_${d0}_8_`) ? until(10) : until(60)) }, async (look) => { const r = await look(10); eq(shown(r), "07:59", "two cameras, one an hour behind: 07:59, which both have"); eq(r.mosaic.cams.length, 2, "both drawn"); });
      await live(at(8, 33), { codes: ["atha", "b"], sites: two, hours: (c, h) => h <= (c === "b" ? 5 : 8), montage: (u) => Promise.resolve(u.includes(`_${d0}_8_`) ? until(30) : until(60)) }, async (look) => { const r = await look(10); eq(shown(r), "08:29", "one three hours behind: 08:29 without it"); eq(r.mosaic.cams.length, 1, "one time for the whole picture"); });
      // files that end a minute or two apart, and a site with a slower second network: the minute all of them have, from the first look on
      const mixed = [{ code: "atha", nets: ["trexRGB", "themis"], lat: 54.6026, lon: -113.6443 }, ...["b", "c"].map((code, k) => ({ code, nets: ["themis"], lat: 53.6 - k, lon: -113.6443 }))], ends = { atha: 29, b: 30, c: 28 }, seen = [];
      await live(at(8, 45), { line: "all", codes: ["atha", "b", "c"], sites: mixed, hours: (c, h) => h <= 8, montage: (u) => { const code = (/_8_(\w+)_montage/.exec(u) || [0, "atha"])[1]; return u.includes(`_${d0}_8_`) ? new Promise((res) => setTimeout(() => res(until(u.includes("trexRGB") ? 9 : ends[code] + 1)), u.includes("trexRGB") ? 0 : code === "b" ? 3000 : 6000)) : Promise.resolve(until(60)); } }, async (look) => { for (let k = 0; k < 12; k++) seen.push(shown(await look(1))); const r = await look(9); seen.push(shown(r)); eq(seen[seen.length - 1], "08:28", "files that end at 08:28, 08:29 and 08:30: 08:28, all three"); eq(r.mosaic.cams.length, 3, "every camera drawn"); });
      // the next hour's files come: the picture in hand stays until they are in, then theirs
      const late9 = { on: false };
      await live(at(8, 55), { hours: (c, h) => h <= (late9.on ? 9 : 8), montage: (u) => (u.includes(`_${d0}_9_`) ? new Promise((res) => setTimeout(() => res(until(9)), 4000)) : Promise.resolve(u.includes(`_${d0}_8_`) ? until(50) : until(60))), again: (u) => (u.includes(`_${d0}_8_`) ? until(60) : null) }, async (look, log, pass) => {
        eq(shown(await look()), "08:49", "08:49 at 08:55"); late9.on = true; pass(16 * 60e3);
        const seen = []; for (let k = 0; k < 14; k++) seen.push(shown(await look(1)));
        ok(!seen.includes("none"), `at 09:11 the hour 9 file is on its way: never without a picture (${[...new Set(seen)].join(", ")})`); eq(seen[seen.length - 1], "09:08", "then 09:08");
      });
      // ten cameras whose networks end eleven minutes apart, one file after another: the first files asked for are two of each network, and the
      // first picture is already of the minute that all of them have
      const slow = (ms, v) => new Promise((res) => setTimeout(() => res(v), ms));
      {
        const codes = ["luck", "resu", "talo", "sach", "wash", "e0", "e1", "e2", "e3", "e4"], ten = codes.map((code, k) => ({ code, nets: [k < 5 ? "trexRGB" : "themis"], lat: 54.6 + k / 5, lon: -113.6 - k }));
        let n = 0;
        await live(at(8, 10), { line: "all", codes, sites: ten, hours: (c, h) => h <= 7, montage: (u) => slow(400 * ++n, until(u.includes("trexRGB") ? 49 : 60)) }, async (look, log) => {
          const seen = [], count = []; for (let k = 0; k < 9; k++) { const r = await look(1); seen.push(shown(r)); count.push(r.mosaic ? r.mosaic.cams.length : 0); }
          const first = log.montages.slice(0, 4).map(u => (u.includes("trexRGB") ? "s" : "t")).sort().join("");
          eq(first, "sstt", "the first four files asked for: two of each network"); eq([...new Set(seen)].join(" "), "none 07:48", `one minute from the first picture on (cameras: ${count.join(" ")})`); eq(count[count.length - 1], 10, `all ten in the end (${count.join(" ")}; ${(await look(1)).captions.sky})`);
        });
      }
      // the same five cameras go on to new minutes, in the hour's newer files and in the next hour's: all at once, none lost on the way
      {
        const codes = ["e0", "e1", "e2", "e3", "e4"], five = codes.map((code, k) => ({ code, nets: ["themis"], lat: 54.6 + k / 5, lon: -113.6 - k })), up = { now: 30, nine: false };
        let n = 0;
        await live(at(8, 33), { line: "white", codes, sites: five, hours: (c, h) => h <= (up.nine ? 9 : 8), montage: (u) => (u.includes(`_${d0}_9_`) ? slow(700 * ++n, until(29)) : Promise.resolve(u.includes(`_${d0}_8_`) ? until(up.now) : until(60))), again: () => slow(700 * ++n, until(up.now)) }, async (look, log, pass) => {
          const go = async (secs) => { const seen = [], count = []; for (let k = 0; k < secs; k++) { const r = await look(1); seen.push(shown(r)); count.push(r.mosaic ? r.mosaic.cams.length : 0); } return { seen: [...new Set(seen)].join(" "), least: Math.min(...count) }; };
          eq(shown(await look()), "08:29", "five cameras at 08:29"); up.now = 50; n = 0; pass(5 * 60e3 + 1000);
          const a = await go(10); eq(a.seen, "08:29 08:38", "newer files of the hour: 08:29, then the minute on the clock"); eq(a.least, 5, "with all five throughout");
          up.now = 60; up.nine = true; n = 0; pass(56 * 60e3);
          const b = await go(16); eq(b.seen.split(" ").pop(), "09:28", "at 09:35 the next hour's files, posted to 09:28"); eq(b.least, 5, `with all five throughout (${b.seen})`);
        });
      }
      // while another camera holds the picture back in the hour before, the running hour's file in hand is asked for again too (it was not, and the
      // picture stood up to 50 min behind)
      {
        const up = { b: 7, to: 10 }, sites2 = ["atha", "b", "c"].map((code, k) => ({ code, nets: ["trexRGB"], lat: 54.6026 - k, lon: -113.6443 }));
        await live(at(8, 33), { codes: ["atha", "b", "c"], sites: sites2, hours: (c, h) => h <= (c === "atha" ? 8 : up.b), montage: (u) => Promise.resolve(u.includes(`_${d0}_8_`) ? until(up.to) : until(60)), again: () => until(up.to) }, async (look, log, pass) => {
          eq(shown(await look(12)), "07:59", "one camera in hour 8, two in hour 7: 07:59"); up.to = 30; pass(5 * 60e3 + 1000); await look(8);
          ok(log.again.some(u => u.includes(`_${d0}_8_`)), "five minutes later its file of hour 8 is asked for again, though 07:59 is drawn"); up.b = 8; pass(16 * 60e3);
          eq(shown(await look(14)), "08:29", "the others' hour 8 posted: 08:29 at once, not the minute of the first copy");
        });
      }
      // the computer slept: a copy that was half written is not taken for whole when its hour is long over
      {
        const o = { hours: (c, h) => h <= 14, montage: (u) => Promise.resolve(u.includes(`_${d0}_8_`) ? until(10) : until(60)), again: () => until(60) };
        await live(at(8, 33), o, async (look, log, pass) => {
          eq(shown(await look()), "08:09", "08:09 at 08:33"); pass(5 * HOUR); o.behind = 5 * HOUR;
          eq(shown(await look(8)), "08:33", "five hours of sleep later, 08:33 is drawn from the whole file"); eq(log.again.length, 1, "asked for once");
        });
      }
      // "All": the color camera is behind, THEMIS stands in, and the color camera's file is still asked for again
      {
        const up = { trex: 10 };
        await live(at(8, 45), { line: "all", sites: [{ code: "atha", nets: ["trexRGB", "themis"], lat: 54.6026, lon: -113.6443 }, ...["b", "c", "e"].map((code, k) => ({ code, nets: ["themis"], lat: 53.6 - k, lon: -113.6443 }))], codes: ["atha", "b", "c", "e"], hours: (c, h) => h <= 8,
          montage: (u) => Promise.resolve(u.includes(`_${d0}_8_`) ? until(u.includes("trexRGB") ? up.trex : 40) : until(60)), again: (u) => until(u.includes("trexRGB") ? up.trex : 45) }, async (look, log, pass) => {
          const net = (r) => (r.mosaic.cams.find(c => c.site === "atha") || {}).network, r = await look(12);
          eq(`${shown(r)} ${net(r)}`, "08:39 themis", "color written to 08:09, white light to 08:39: ATHA by THEMIS"); up.trex = 45; pass(5 * 60e3 + 1000);
          const r2 = await look(12); ok(log.again.some(u => u.includes("trexRGB")), "the color file is asked for again"); eq(`${shown(r2)} ${net(r2)}`, "08:44 trexRGB", "and ATHA is in color again");
        });
      }
      // real time through 00 UT, with the light worked out in slices: never without a picture
      await live(d1 - 2 * 60e3, { light: true, sites: [{ code: "atha", nets: ["trexRGB"], lat: 62, lon: 10 }], hours: (c, h) => h === 23, montage: () => Promise.resolve(until(60)) }, async (look) => {
        const seen = [shown(await look(12))]; for (let k = 0; k < 200; k++) seen.push(shown(await look(1))); ok(!seen.includes("none"), `23:58 to 00:02 in real time: a picture throughout (${[...new Set(seen)].join(", ")})`);
      });
      // at rest: one picture for the whole minute, and the verdicts of the hour beside it near the hour's edge
      {
        const night = d0 + 8 * HOUR, rest = async (ms) => { const { model, log } = stub({ verdicts: (h) => ({ start: Math.floor(h / HOUR) * HOUR, verdicts: {} }) }); let r = null; for (let k = 0, since = 0; k < 400 && since < 8; k++) { r = model.update({ ms, playing: false, line: "color", light: true, sites: sitesFor("trexRGB"), inView: () => true }); if (r.mosaic && r.mosaic.cams.length) since++; await sleep(since ? 150 : 20); } return { r, log }; };
        const one = await rest(night + 10 * 60e3 + 2000), two2 = await rest(night + 10 * 60e3 + 57000), k = (x) => JSON.stringify(x.r.mosaic.cams[0].k.map(a => [...a].map(v => +v.toFixed(5))));
        ok(k(one) === k(two2), "08:10:02 and 08:10:57 are drawn alike"); eq(one.log.clouds.filter((h, i, a) => a.indexOf(h) === i).length, 1, "at :10 one hour's verdicts are asked for");
        const edge = await rest(night + 3 * 60e3), hours = [...new Set(edge.log.clouds)].sort(); eq(hours.join(), [night - HOUR, night].join(), "at :03 those of the hour before as well");
      }
      // past 00 UT: the last pictures of the day before, then the new day's
      const east = [{ code: "atha", nets: ["trexRGB"], lat: 62, lon: 10 }];                      // (dark at 00 UT)
      await live(d1 + 5 * 60e3, { sites: east, hours: (c, h) => h === 23, montage: () => Promise.resolve(until(60)) }, async (look) => {
        const r = await look(); eq(shown(r), "23:59", "at 00:05, nothing of the new day posted: 23:59"); ok(/ 23:59 UT, 6 min before/.test(r.captions.sky), `with its age: ${r.captions.sky}`);
      });
      await live(d1 + 14 * 60e3, { sites: east, hours: (c, h) => h === 23 || h === 0, montage: (u) => Promise.resolve(u.includes(`_${d1}_0_`) ? until(9) : until(60)) }, async (look) => eq(shown(await look()), "00:08", "at 00:14, the new day's first hour written to 00:08"));
      const three = ["atha", "b", "c"].map((code, k) => ({ code, nets: ["trexRGB"], lat: 54.6026 - k, lon: -113.6443 }));
      await live(at(8, 33), { codes: ["atha", "b", "c"], sites: three, hours: (c, h) => h <= (c === "atha" ? 8 : 7), montage: (u) => Promise.resolve(u.includes(`_${d0}_8_`) ? until(10) : until(60)) }, async (look) => { const r = await look(12); eq(shown(r), "07:59", "three cameras, two an hour behind: 07:59, which all have"); eq(r.mosaic.cams.length, 3, "all three drawn"); });

      // Helios's own review of 2026-12-22, for this page.
      const white = (codes, lon = () => -113.6) => codes.map((code, k) => ({ code, nets: ["themis"], lat: 54.6 + k / 10, lon: lon(k) })), of8 = (a, b = until(60)) => (u) => Promise.resolve(u.includes(`_${d0}_8_`) ? a : b);
      // at dawn the cameras the Sun has stopped do not hold the picture back (four had it an hour behind the one that goes on), and are not asked for again
      {
        const codes = ["w", "e1", "e2", "e3", "e4"];
        await live(at(12, 33), { line: "white", codes, sites: white(codes, (k) => (k ? -102 : -150)), hours: (c, h) => h <= (c === "w" ? 12 : 11), montage: (u) => Promise.resolve(u.includes(`_${d0}_12_`) || u.includes("_11_e") ? until(30) : until(60)), again: () => until(30) }, async (look, log, pass) => {
          const r = await look(10); eq(shown(r), "12:29", "dawn: four cameras stopped at 11:29, one goes on: its last minute"); eq(r.mosaic.cams.length, 1, "by itself");
          pass(5 * 60e3 + 1000); await look(4); ok(log.again.length === 1 && log.again[0].includes("_12_w_"), `only its file is asked for again (${log.again.length})`);
        });
        await live(at(11, 58), { line: "white", codes, sites: white(codes, (k) => (k ? -102 : -150)), hours: (c, h) => h <= 11, montage: (u) => Promise.resolve(u.includes(`_${d0}_11_`) ? until(30) : until(60)), again: () => until(30) }, async (look, log, pass) => {
          const r = await look(10); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "11:29 5", "at 11:58, the hour posted to 11:29"); pass(5 * 60e3 + 1000); await look(4); const two = log.again.map(u => /_11_(\w+)_montage/.exec(u)[1]); ok(two.length === 2 && two.includes("w"), `of its files two are asked for again: that of the camera still in the dark, and one that can still get its last minutes (${two.join()})`);
        });
        // read before the dawn was well over, a file may lack its last minutes: it is asked for again (one that ended within 20 minutes of it was not)
        await live(at(11, 40), { line: "white", codes: codes.slice(1), sites: white(codes.slice(1), () => -102), hours: (c, h) => h <= 11, montage: (u) => Promise.resolve(u.includes(`_${d0}_11_`) ? until(21) : until(60)), again: () => until(35) }, async (look, log, pass) => {
          const r = await look(10); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "11:20 4", "the Sun up from 11:36, posted to 11:20 at 11:40"); pass(5 * 60e3 + 1000); const r2 = await look(8); eq(`${shown(r2)} ${r2.mosaic ? r2.mosaic.cams.length : 0}`, "11:34 4", "5 minutes later: to 11:34, all four");
          for (let k = 0; k < 5; k++) { pass(10 * 60e3); await look(4); } const n = log.again.length; for (let k = 0; k < 3; k++) { pass(10 * 60e3); await look(4); } eq(log.again.length, n, "and from 12:36 on they are not asked for any more");
        });
        // (and the two asked for again are first those still in the dark: with two that had stopped, the one that went on waited until noon for its 11:49)
        {
          let to = 35;
          await live(at(11, 38), { line: "white", codes: codes.slice(0, 4), sites: white(codes.slice(0, 4), (k) => (k ? -102 : -150)), hours: (c, h) => h <= 11, montage: (u) => Promise.resolve(u.includes(`_${d0}_11_`) ? until(35) : until(60)), again: (u) => until(u.includes("_11_w_") ? to : 36) }, async (look, log, pass) => {
            const r = await look(10); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "11:34 4", "at 11:38: posted to 11:34, the Sun up at three of four from 11:36"); pass(5 * 60e3 + 1000); await look(4); to = 50; pass(7 * 60e3); eq(shown(await look(40)), "11:49", "at 11:51, the fourth posted to 11:49");
          });
        }
        // (the next hour of the one that goes on is listed: its picture stays while that file comes, and if it hangs. It went back to the minute of the four)
        for (const late of [3000, Infinity]) {
          let to = 12; const seen = [];
          await live(at(13, 2), { line: "white", codes, sites: white(codes, (k) => (k ? -102 : -150)), hours: (c, h) => h <= (c === "w" ? to : 11), montage: (u) => (u.includes(`_${d0}_13_`) ? (late < Infinity ? slow(late, until(30)) : new Promise(() => {})) : Promise.resolve(u.includes("_11_e") ? until(30) : until(60))) }, async (look, log, pass) => {
            const r = await look(10); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "12:59 1", "at 13:02: the one that goes on, to 12:59"); pass(30 * 60e3); to = 13; for (let k = 0; k < 25; k++) seen.push(shown(await look(1)));
            eq([...new Set(seen)].join(" "), late < Infinity ? "12:59 13:29" : "12:59", late < Infinity ? "its next hour is listed, and takes 3 s" : "or hangs");
          });
        }
        // a camera that went on a little after its Sun is no reason for a later minute (it cannot be drawn then)
        await live(at(12, 10), { line: "white", codes: ["w", "e"], sites: white(["w", "e"], (k) => (k ? -102 : -113.6)), hours: (c, h) => h <= 11, montage: (u) => Promise.resolve(u.includes("_11_w_") ? until(16) : until(60)) }, async (look) => { const r = await look(10); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "11:15 2", "one posted to 11:15, one to 11:59 with the Sun up from 11:36: 11:15, both"); });
      }
      // only the cameras on the screen decide for the minute; while the globe is turned it does not change
      // (and not one whose sky ends just past the corner of it: the quick test takes that for on the screen, and the sky was empty for minutes)
      {
        const v = { project: (la, lo) => [400 + 30 * (lo + 113.6), 300 - 30 * (la - 54.6)], width: 800, height: 600, dark: () => true }, past = [39.1, -94.6], sky = { latDeg: past[0], lonDeg: past[1], altitudeKm: 110, minElevationDeg: SM.minElevationDeg("themis"), condition: 0 };
        const codes = ["b", "p1", "p2"], sites = codes.map((code, k) => ({ code, nets: ["themis"], lat: k ? past[0] : 54.6, lon: k ? past[1] : -113.6 }));
        await live(at(8, 55), { line: "white", codes, sites, hours: (c, h) => h <= 8, montage: (u) => Promise.resolve(!u.includes(`_${d0}_8_`) ? until(60) : u.includes("_8_b_") ? until(10) : until(50)), view: () => v }, async (look) => { const r = await look(40); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.map(c => c.site).join() : ""}`, "08:09 b", "two there posted to 08:49: the picture is that of the one on the screen"); });
        ok(!!SM.mayBeOnScreen && SM.mayBeOnScreen(sky, v) && !SM.coveragePlan([sky], { ...v, blend: true }).order.length, "(the quick test says yes there, and the plan no)");
      }
      const over = (la0, lo0, k = 30) => ({ project: (la, lo) => [400 + k * (lo - lo0), 300 - k * (la - la0)], width: 800, height: 600, dark: () => true });
      {
        const codes = ["b", "a1", "a2", "a3", "a4"], view = { now: over(54.6, -113.6) };
        await live(at(8, 55), { line: "white", codes, sites: white(codes, (k) => (k ? -75 : -113.6)), hours: (c, h) => h <= 8, montage: (u) => Promise.resolve(!u.includes(`_${d0}_8_`) ? until(60) : u.includes("_8_b_") ? until(10) : until(50)), view: () => view.now }, async (look) => {
          const r = await look(10); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.map(c => c.site).join() : ""}`, "08:09 b", "one camera on the screen, 40 minutes behind those off it: its own last picture");
          view.now = over(54.6, -75); eq(shown(await look(10)), "08:49", "the others on the screen: theirs"); view.now = over(54.6, -94, 12); eq(shown(await look(10)), "08:49", "all of them: the one most have");
          const seen = []; for (let k = 0; k <= 30; k++) { view.now = over(54.6, -94 - 19.6 * k / 30, 12 + 18 * k / 30); seen.push(new Date((await look(1, false, 100)).mosaic.summary.time).toISOString().slice(11, 16)); }
          eq([...new Set(seen)].join(" "), "08:49", "the globe turned to the one that is behind, for three seconds: one minute throughout"); eq(shown(await look(3)), "08:09", "once it stands still, that camera's own");
        });
      }
      // files that tell of a later minute are on their way: the picture on show stays until they are in. (Turned from three color cameras at 08:59 to all
      // ten, seven of them THEMIS's in hand to 08:49, it went to 08:49 and back within 3 s.) They come back unchanged: it goes to 08:49 at once.
      // Turned to the seven alone, where nothing is drawn of 08:59, it does not wait for them
      for (const how of ["grown", "same", "apart"]) {
        const codes = Array.from({ length: 10 }, (_, k) => `g${k}`), sites = white(codes, (k) => (k < 3 ? -113.6 : -85)).map((s, k) => (k < 3 ? { ...s, nets: ["trexRGB"] } : s)), all = over(54.6, -99.3, 14), few = over(54.6, -113.6), view = { now: all }, up = { to: 50, themis: 50 }; let woken = 0;
        await live(at(8, 55), { line: "all", codes, sites, request: () => { woken++; }, hours: (c, h) => h <= 8, montage: of8(until(50)), again: (u) => slow(how === "apart" ? 4000 : 1500, until(u.includes("themis_") ? up.themis : up.to)), view: () => view.now }, async (look, log, pass) => {
          const say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`; let r = await look(10); eq(say(r), "08:49 10", "ten cameras at 08:55, to 08:49"); view.now = few; await look(3); up.to = 60; pass(5 * 60e3 + 1000); r = await look(10); eq(say(r), "08:59 3", "turned to three of them, and those read again: 08:59");
          pass(4 * 60e3); if (how === "grown") up.themis = 60; view.now = how === "apart" ? over(54.6, -85) : all; const seen = []; for (let k = 0; k < 12; k++) seen.push(say(await look(1, false, 100))); const n = woken; for (let k = 0; k < 4; k++) await look(0), pass(100), await new Promise((res) => setImmediate(res)); const w = woken - n; for (let k = 0; k < 40; k++) seen.push(say(await look(1, false, 100)));
          if (how === "grown") ok(seen.every(x => x.startsWith("08:59")) && seen.slice(-1)[0] === "08:59 10", `turned back to all ten, the files of the other seven take 1.5 s: 08:59 throughout (${[...new Set(seen)].join(", ")})`);
          else if (how === "apart") { eq([...new Set(seen)].join(", "), "none 0, 08:49 7", "turned to the seven alone"); ok(seen.indexOf("08:49 7") <= 8, `theirs as soon as it stands still, though their files take 4 s (${seen.indexOf("08:49 7") / 10} s)`); }
          else { eq([...new Set(seen)].join(", "), "08:59 3, 08:49 10", "they come back as they were: 08:49, all ten"); ok(seen.indexOf("08:49 10") <= 14, `as soon as they have (${seen.indexOf("08:49 10")})`); ok(w > 0, `and the view is woken for that (${w})`); }
        });
      }
      // an old minute that one camera alone had at the edge of a view goes as soon as others come into sight, not when the globe stands still (it was drawn for all)
      {
        const codes = ["w", "g0", "g1", "g2", "g3", "g4", "g5"], sites = white(codes, (k) => (k ? -140 : -102)), all = over(54.6, -121, 12), view = { now: all };
        await live(at(11, 58), { line: "white", codes, sites, hours: (c, h) => h <= (c === "w" ? 11 : Date.now() < at(12, 10) ? 11 : 12), montage: (u) => Promise.resolve(u.includes(`_${d0}_12_`) ? until(30) : u.includes("_11_w_") ? until(35) : until(60)), view: () => view.now }, async (look, log, pass) => {
          const say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`; await look(10); pass(35 * 60e3); eq(say(await look(10)), "12:29 6", "at 12:33: six cameras to 12:29, one stopped by the Sun at 11:34"); view.now = over(54.6, -102); eq(say(await look(4)), "11:34 1", "that one alone on the screen: its last minute");
          const seen = []; for (let k = 0; k <= 30; k++) { view.now = over(54.6, -102 - 38 * k / 30); seen.push(say(await look(1, false, 100))); }
          const first = seen.findIndex(x => x.startsWith("12:29")); ok(first >= 12 && first <= 16 && seen.slice(first).every(x => x === "12:29 6"), `turned to the six in 31 steps: theirs from step ${first} on, when a tenth of their sky is on the screen (${[...new Set(seen)].join(", ")})`);
        });
      }
      // a camera with less than a tenth of its sky on the screen does not decide there (the picture was of its minute, and the one in the middle of the screen was left out)
      {
        const codes = ["b", "p1", "p2", "p3", "p4"], sites = codes.map((code, k) => ({ code, nets: ["themis"], lat: 54.6 + k / 50, lon: k ? -91.1 : -113.6 })), v = over(54.6, -113.6);
        ok(SM.coveragePlan([{ latDeg: 54.6, lonDeg: -91.1, altitudeKm: 110, minElevationDeg: SM.minElevationDeg("themis"), condition: 0 }], { ...v, blend: true }).order.length === 1, "(the plan would draw it there)");
        await live(at(8, 55), { line: "white", codes, sites, hours: (c, h) => h <= 8, montage: (u) => Promise.resolve(!u.includes(`_${d0}_8_`) ? until(60) : u.includes("_8_b_") ? until(30) : until(50)), again: (u) => until(u.includes("_8_b_") ? 30 : 50), view: () => v }, async (look) => { const r = await look(12); eq(`${shown(r)} ${r.mosaic && r.mosaic.cams.some(c => c.site === "b") ? "b" : ""}`, "08:29 b", "four at the edge posted to 08:49, one in the middle to 08:29: its own"); });
        // (but not when its own is more than three hours old)
        await live(at(8, 50), { line: "white", codes: codes.slice(0, 2), sites: sites.slice(0, 2), hours: (c, h) => h <= (c === "b" ? 5 : 6), montage: (u) => Promise.resolve(until(u.includes("_5_b_") ? 46 : u.includes("_6_") ? 30 : 60)), again: (u) => until(u.includes("_b_") ? 46 : 30), view: () => v }, async (look) => eq(shown(await look(12)), "06:29", "the one in the middle stopped at 05:45, seen at 08:50: that of the one at the edge"));
      }
      // a camera's file behind the newest writing is asked for at once, though it was read two minutes ago (the minute could not be told for 8 s)
      {
        const codes = ["a", "b"], sites = white(codes, (k) => (k ? -85 : -113.6)).map((s) => ({ ...s, nets: ["trexRGB"] })), all = over(54.6, -99.3, 14), view = { now: all }; let to = 10;
        await live(at(8, 33), { codes, sites, hours: (c, h) => h <= 8, montage: (u) => of8(until(to))(u), again: () => until(to), view: () => view.now }, async (look, log, pass) => {
          const say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`; eq(say(await look(10)), "08:09 2", "two cameras to 08:09"); view.now = over(54.6, -85); to = 30; for (let k = 0; k < 3; k++) { pass(5 * 60e3 + 1000); await look(3); } eq(say(await look(1)), "08:29 1", "one alone on the screen, read three times in a quarter of an hour: 08:29");
          to = 50; pass(60e3); view.now = all; const seen = []; for (let k = 0; k < 12; k++) seen.push(say(await look(1))); ok(seen.indexOf("08:49 2") >= 0 && seen.indexOf("08:49 2") <= 4, `both on the screen, the other's file to 08:49: both drawn there after ${seen.indexOf("08:49 2")} s (${[...new Set(seen)].join(", ")})`);
        });
      }
      // nor does one that was read a moment before it was written anew wait out its 5 minutes: it is asked for again as soon as a third one has come
      {
        const codes = ["a", "b", "c"], sites = white(codes, () => -113.6); let to = 30, late = false;
        await live(at(8, 46), { line: "white", codes, sites, hours: (c, h) => h <= 8, montage: (u) => Promise.resolve(until(u.includes(`_${d0}_8_`) ? 30 : 60)), again: (u) => { const old = u.includes("_c_") && to > 30 && !late; late = late || old; return slow(u.includes("_c_") ? 300 : u.includes("_b_") ? 700 : 0, until(old ? 30 : to)); } }, async (look, log, pass) => {
          const say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`; eq(say(await look(10)), "08:29 3", "three cameras to 08:29"); to = 50; pass(290e3); const seen = []; for (let k = 0; k < 200; k++) seen.push(say(await look(1, false, 100))); const k = seen.indexOf("08:49 3");
          ok(k >= 0 && k <= 60, `one's file is written a moment after it was read: all three at 08:49 after ${k / 10} s (${[...new Set(seen)].join(", ")})`);
        });
      }
      // THEMIS's and SMILE's files are written at the same minutes: a later picture in one's has the other's asked for at once, and one of a new hour its list. (Each
      // waited out its own 5 minutes.) TREx's are written 20 minutes later: not asked for then
      const both = (net) => ["a1", "a2", "a3", "luck", "pina", "rabb"].map((code, k) => ({ code, nets: [k < 3 ? "themis" : net], lat: 54.6 + k / 5, lon: k < 3 ? -113.6 : -85 }));
      for (const [net, want, asks] of [["smile", "08:49 6", 3], ["trexRGB", "08:29 6", 0]]) {
        const sites = both(net), view = { now: over(54.6, -113.6) }; let to = 30;
        await live(at(8, 46), { line: "all", codes: sites.map(s => s.code), sites, lookup: (c, ms, own) => own || lk.trexRGB, hours: (c, h) => h <= 8, montage: (u) => of8(until(to))(u), again: () => until(to), view: () => view.now }, async (look, log, pass) => {
          const say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`; eq(say(await look(10)), "08:29 3", "THEMIS's three at 08:46"); pass(140e3); view.now = over(54.6, -99.3, 14); eq(say(await look(8)), "08:29 6", `and three of ${net}'s, read two minutes later`);
          to = 50; pass(150e3); const n = log.again.length, r = await look(5); eq(`${say(r)} ${log.again.slice(n).filter(u => u.includes(`${net}_`)).length}`, `${want} ${asks}`, `THEMIS's told of 08:49: ${net}'s asked for with them, five seconds later`);
        });
      }
      {
        const sites = both("smile"); let told = 0;
        await live(at(9, 11), { line: "all", codes: sites.map(s => s.code), sites, lookup: (c, ms, own) => own || lk.trexRGB, hours: (c, h, net) => h <= 8 || (h === 9 && (net === "themis" || told > 0)), montage: (u) => Promise.resolve(until(u.includes(`_${d0}_9_`) ? 10 : 60)) }, async (look) => {
          const D = globalThis.LeoSkyData, list = D.montageList; D.montageList = (net, ms, t) => { if (net === "smile" && t) told++; return list(net, ms); };
          const r = await look(12); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0} ${told > 0}`, "09:09 6 true", "THEMIS's file of 09 UT is in: SMILE's list is asked for anew, and its files are drawn with it");
        });
        // (a file of the new hour that does not come tells nothing: what is in hand is not asked for again and again)
        await live(at(9, 11), { line: "white", codes: ["a1", "a2"], sites: sites.slice(0, 2), hours: (c, h) => h <= (c === "a1" ? 9 : 8), montage: (u) => (u.includes(`_${d0}_9_`) ? new Promise(() => {}) : Promise.resolve(until(50))), again: () => until(50) }, async (look, log) => { await look(30); ok(log.again.length <= 3, `asked for again ${log.again.length} times in 30 s`); });
      }
      // a camera just listed, whose file is not in yet, does not take the picture back (it was taken to end where the others of its network do: 08:49, 08:29, 08:49)
      {
        const smile = ["luck", "pina", "rabb", "kapu", "iowa"], codes = [...smile, "t1", "t2", "t3"], sites = codes.map((code, k) => ({ code, nets: [k < 5 ? "smile" : "themis"], lat: 54.6 + k / 5, lon: k < 5 ? -113.6 : -110 })); let there = false;
        await live(at(8, 55), { line: "all", codes, sites, lookup: (c, ms, own) => own || lk.trexRGB, hours: (c, h) => h <= 8 && (c !== "t3" || there), montage: (u) => slow(u.includes("_t3_") ? 1500 : 0, u.includes(`_${d0}_8_`) ? until(there || u.includes("smile_") ? 50 : 30) : until(60)), again: (u) => until(there || u.includes("smile_") ? 50 : 30) }, async (look, log, pass) => {
          const say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`; eq(say(await look(10)), "08:49 5", "five of SMILE's to 08:49, two of THEMIS's to 08:29"); pass(20e3); there = true; const seen = []; for (let k = 0; k < 150; k++) seen.push(say(await look(1, false, 100)));
          ok(seen.every(x => x.startsWith("08:49")) && seen[149] === "08:49 8", `a third of THEMIS's is listed, and its file has 08:49: never back (${[...new Set(seen)].join(", ")})`);
        });
        // (one that the Sun stopped at 08:16 is not waited for: its file is not asked for)
        const some = sites.slice(0, 7).map((s, k) => ({ ...s, nets: [k < 4 ? "smile" : "trexRGB"], lon: k < 6 ? -113.6 : -52.5 })); let to = 30;
        await live(at(9, 5), { codes: some.map(s => s.code), sites: some, view: () => ({ inView: (la, lo) => lo < -100 }), lookup: (c, ms, own) => own || lk.trexRGB, hours: (c, h) => h <= 8, montage: (u) => Promise.resolve(until(u.includes(`_${d0}_8_`) && !u.includes("smile_") ? to : 60)), again: () => until(to) }, async (look, log, pass) => {
          const say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`; eq(say(await look(10)), "08:59 4", "four of SMILE's to 08:59, two of TREx's to 08:29"); to = 50; pass(295e3); const had = log.again.length; let first = null, back = null;
          for (let k = 0; k < 200 && back == null; k++) { const x = say(await look(1, false, 100)); if (first == null && log.again.length > had) first = k; if (x === "08:49 6") back = k; } ok(back != null && back - first <= 20, `TREx's have 08:49: the step back is made at once (${(back - first) / 10} s)`);
        });
      }
      // a step back in time is made for a picture worth a tenth more, not for less
      for (const [n, want] of [[8, "08:49 8"], [6, "08:39 10"]]) {
        const codes = Array.from({ length: 10 }, (_, k) => `g${k}`), all = white(codes).map((s, k) => (k < n ? s : { ...s, nets: ["trexRGB"] })), sites = all.slice(0, n), ends = (u) => until(u.includes("trexRGB_") ? 40 : 50);
        await live(at(8, 55), { line: "all", codes, sites, hours: (c, h) => h <= 8, montage: (u) => of8(ends(u))(u), again: ends }, async (look) => {
          await look(10); sites.push(...all.slice(n)); const r = await look(45); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, want, `${n} cameras at 08:49, and ${10 - n} more come in that end at 08:39: worth ${n / 10} against 0.84`);
        });
      }
      // the files of one writing end a minute or two apart: the picture does not change for that at once, nor when a camera is lost by it. (A site's SMILE file
      // ended a minute early, its THEMIS file was thought not to, and it did: 02:47, 02:48 without that site, 02:47, within 4 s of a turn over Alaska)
      {
        const codes = ["talo", "g1", "g2", "g3", "g4", "early"], sites = white(codes, (k) => (k < 5 ? -113.6 : -85)).map((s, k) => (k ? s : { ...s, nets: ["smile", "themis"] })), all = over(54.6, -99.3, 14), few = over(54.6, -113.6), say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`;
        for (const own of [29, 30]) {
          const view = { now: all }, ends = (u) => until(u.includes("smile_") ? own : u.includes("_talo_") || u.includes("_early_") ? 29 : 30);
          await live(at(8, 35), { line: "all", codes, sites, lookup: (c, ms, x) => x || lk.trexRGB, hours: (c, h) => h <= 8, montage: (u) => slow(u.includes("themis_") && u.includes("_talo_") ? 1500 : 0, u.includes(`_${d0}_8_`) ? ends(u) : until(60)), again: ends, view: () => view.now }, async (look) => {
            eq(say(await look(10)), "08:28 6", "six cameras, two of them a minute behind: 08:28"); view.now = few; const seen = []; for (let k = 0; k < 450; k++) seen.push(say(await look(1, false, 100))); const first = seen.findIndex(x => x.startsWith("08:29"));
            if (own === 29) eq([...new Set(seen)].join(", "), "08:28 5", "turned to five of them, one a minute behind: 08:28 stays"); else ok(first >= 290 && first <= 315 && seen.slice(first).every(x => x === "08:29 5"), `turned to five that have 08:29: drawn after half a minute (${first / 10} s; ${[...new Set(seen)].join(", ")})`);
          });
        }
      }
      // (a step of the clock over posted minutes is followed at once, while files are on their way too)
      {
        const codes = ["a", "b", "c"]; let ms = at(8, 20);
        await live(at(8, 55), { ms: () => ms, line: "white", codes, sites: white(codes), hours: (c, h) => h <= 8, montage: of8(until(50)), again: () => until(50) }, async (look) => { const seen = [shown(await look(8))]; for (let k = 0; k < 4; k++) { ms += 60e3; seen.push(shown(await look(2, false, 100))); } ms -= 120e3; seen.push(shown(await look(2, false, 100))); eq(seen.join(" "), "08:20 08:21 08:22 08:23 08:24 08:22", "the time set to 08:20 at 08:55, four minutes on and two back: each drawn at once"); });
        ms = at(8, 20); await live(at(8, 55), { ms: () => ms, line: "white", codes, sites: white(codes), hours: (c, h) => h <= 8, montage: of8(until(50)), again: () => slow(4000, until(50)) }, async (look, log, pass) => { await look(8); pass(5 * 60e3); await look(2, false, 100); const seen = [log.again.length > 0]; for (const by of [1, 1, 10, -5]) { ms += by * 60e3; seen.push(shown(await look(2, false, 100))); } eq(seen.join(" "), "true 08:21 08:22 08:32 08:27", "and while two files are asked for again"); });
        ms = at(8, 31); await live(at(8, 55), { ms: () => ms, line: "white", codes, sites: white(codes), hours: (c, h) => h <= 8, montage: of8(until(34)), again: () => until(34) }, async (look) => { const seen = [shown(await look(8))]; ms += 5 * 60e3; seen.push(shown(await look(2, false, 100))); eq(seen.join(" "), "08:31 08:33", "posted to 08:33, the time set from 08:31 to 08:36: 08:33 at once"); });
        await live(at(9, 35), { behind: 40 * 60e3, line: "white", codes, sites: white(codes), hours: (c, h) => h <= 8, montage: () => Promise.resolve(until(60)) }, async (look) => { await look(8); let late = 0; for (let k = 0; k < 200; k++) { const want = new Date(Date.now() - 40 * 60e3).toISOString().slice(11, 16); if (shown(await look(1)) !== want) late++; } eq(late, 0, "the time shown goes on, 40 minutes behind: each minute as it comes"); });
      }
      // each wait begins anew with a turn of the view: the other minute's files are asked for once it stands still. (Two hours asleep, then turned for 33 s: the
      // picture gave way to an empty screen before they were asked for, and came back 3 s later)
      {
        const codes = ["a1", "a2", "a3", "a4"], view = { now: over(54.6, -113.6) }, ends = (u) => until(u.includes(`_${d0}_10_`) ? 10 : u.includes(`_${d0}_8_`) && Date.now() < at(9, 0) ? 50 : 60), say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`;
        await live(at(8, 55), { line: "white", codes, sites: white(codes), hours: (c, h) => h <= (Date.now() < at(9, 0) ? 8 : 10), montage: (u) => slow(1500, ends(u)), again: ends, view: () => view.now }, async (look, log, pass, sleep) => {
          eq(say(await look(10)), "08:49 4", "08:49 at 08:55"); sleep(85 * 60e3); const seen = [say(await look(1))]; for (let k = 0; k < 66; k++) { view.now = over(54.6, k % 2 ? -113.6 : -111.6); seen.push(say(await look(1, false, 500))); }
          for (let k = 0; k < 80; k++) seen.push(say(await look(1, false, 100))); eq([...new Set(seen)].join(", "), "08:49 4, 10:09 4", "85 minutes asleep, turned for 33 s: 08:49 until the files of 10:09 are in");
        });
      }
      // a step back is not made in the seconds before the file that decides it is asked for again. (THEMIS's two, read in the same minute, one written anew on the
      // web and the other not yet: 11:29, 11:09, 11:29 within 7 s of a turn over Resolute Bay)
      {
        const codes = ["g", "k"], both = over(54.6, -99.3, 14), one = over(54.6, -113.6), view = { now: both }, say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`;
        await live(at(8, 43), { line: "white", codes, sites: white(codes, (k) => (k ? -85 : -113.6)), hours: (c, h) => h <= 8, montage: (u) => Promise.resolve(until(u.includes(`_${d0}_8_`) ? (u.includes("_g_") ? 30 : 10) : 60)), again: () => until(30), view: () => view.now }, async (look, log, pass) => {
          eq(say(await look(4, false, 500)), "08:09 2", "two read together, one to 08:29, one to 08:09"); view.now = one; eq(say(await look(4, false, 500)), "08:29 1", "turned to the first"); pass(291e3); view.now = both; const n = log.again.length, seen = []; for (let k = 0; k < 120; k++) seen.push(say(await look(1, false, 100)));
          ok(log.again.length > n && seen.every(x => x.startsWith("08:29")) && seen[119] === "08:29 2", `turned back to both 5 s before they are asked for again: 08:29 throughout (${[...new Set(seen)].join(", ")})`);
        });
      }
      // a server that does not answer once an hour is over: what is in hand is drawn. (The hour counted as posted to its end until a file read since said
      // otherwise: with no answers from 07 to 08 UT, a view turned to stayed empty for 11 minutes, THEMIS's files to 06:29 in hand)
      {
        const codes = ["a", "b", "c"], on = over(54.6, -113.6), view = { now: on }, say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`; let down = false;
        await live(at(8, 55), { line: "white", codes, sites: white(codes), hours: (c, h) => h <= 8, montage: of8(until(50)), again: () => (down ? null : until(60)), view: () => view.now }, async (look, log, pass) => {
          eq(say(await look(10)), "08:49 3", "08:49 at 08:55"); down = true; pass(20 * 60e3); eq(say(await look(40)), "08:49 3", "no answer since: 08:49 stays"); view.now = { ...on, project: () => null }; await look(3); pass(4 * 60e3); eq(say(await look(3)), "none 0", "the other side of the globe"); view.now = on;
          const seen = []; for (let k = 0; k < 60; k++) seen.push(say(await look(1))); ok(seen.slice(2).every(x => x === "08:49 3"), `turned back: 08:49, all three, for as long as there is no answer (${[...new Set(seen)].join(", ")})`); down = false; pass(61e3); eq(say(await look(8)), "08:59 3", "it answers again: 08:59");
        });
      }
      // the next minute's files do not come: the picture stays (after 30 s it gave way to an empty sky)
      {
        const up = { to: 8, late: false };
        await live(at(8, 55), { line: "white", hours: (c, h) => h <= up.to, montage: (u) => (u.includes(`_${d0}_9_`) ? new Promise(() => {}) : of8(until(50))(u)), again: () => until(60) }, async (look) => {
          eq(shown(await look()), "08:49", "08:49 at 08:55"); eq(shown(await look(42, false, 120e3)), "08:59", "08:59 at 10:19, the next hour not posted"); up.to = 9;
          const seen = []; for (let k = 0; k < 80; k++) seen.push(shown(await look(1))); eq([...new Set(seen)].join(" "), "08:59", "it is posted, and its file hangs: 08:59 stays for as long as that takes");
        });
      }
      // a slow start: TREx's file, posted to 08:09, comes first, and THEMIS's, posted to 08:29, after the patience with them is over: 08:29 is drawn as soon
      // as it shows as many cameras (the first minute stayed for 30 s)
      {
        const codes = ["t", "a", "b", "c", "e"], sites = white(codes).map((s, k) => (k ? s : { ...s, nets: ["trexRGB"] })), seen = [];
        await live(at(8, 44), { line: "all", codes, sites, hours: (c, h) => h <= 8, montage: (u) => (u.includes("trexRGB_") ? Promise.resolve(until(10)) : /_[ab]_montage/.test(u) ? slow(9500, until(30)) : new Promise(() => {})) }, async (look) => {
          for (let k = 0; k < 20; k++) { const r = await look(1); seen.push(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`); }
          eq([...new Set(seen)].join(", "), "none 0, 08:09 1, 08:29 2", "a slow start"); ok(seen.lastIndexOf("08:09 1") <= 11, `the older minute goes when two of the newer one's cameras are in (${seen.lastIndexOf("08:09 1") + 1} s)`);
        });
      }
      // 08:09 on show with all ten cameras, three of them TREx's, which end there, and one more of THEMIS's makes 08:29 the better one: it is drawn once
      // that one's file is in (TREx's, just read, cannot have it, and were waited for: 30 s)
      {
        const codes = Array.from({ length: 11 }, (_, k) => `g${k}`), all = white(codes).map((s, k) => (k < 3 ? { ...s, nets: ["trexRGB"] } : s)), sites = all.slice(0, 10), seen = [];
        await live(at(8, 44), { line: "all", codes, sites, hours: (c, h) => h <= 8, montage: (u) => Promise.resolve(until(u.includes("trexRGB_") ? 10 : 30)) }, async (look) => {
          let r = await look(12); eq(`${shown(r)} ${r.mosaic.cams.length}`, "08:09 10", "seven of ten have 08:29, 20 minutes later than 08:09: worth 0.70 against 0.71"); sites.push(all[10]);
          for (let k = 0; k < 40 && seen.slice(-1)[0] !== "08:29 8"; k++) { r = await look(1); seen.push(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`); }
          ok(seen.slice(-1)[0] === "08:29 8" && seen.length <= 4, `eight of eleven: 0.73 against 0.71; 08:29 after ${seen.length} s (${[...new Set(seen)].join(", ")})`);
        });
      }
      // asleep over the hour's edge: the hour begun since is asked for at once, and drawn when all its files are in
      {
        const codes = Array.from({ length: 10 }, (_, k) => `g${k}`), up = { to: 8 };
        await live(at(8, 44), { line: "white", codes, sites: white(codes), hours: (c, h) => h <= up.to, montage: (u) => (u.includes(`_${d0}_9_`) ? slow(300, until(10)) : of8(until(30))(u)), again: () => slow(300, until(60)) }, async (look, log, pass, asleep) => {
          eq(shown(await look()), "08:29", "ten cameras to 08:29"); up.to = 9; asleep(30 * 60e3); const n = log.montages.length, seen = [];
          for (let k = 0; k < 14; k++) { const r = await look(1); seen.push(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`); }
          eq([...new Set(seen)].slice(-1)[0], "09:09 10", `asleep to 09:14: ${[...new Set(seen)].join(", ")}`); ok(seen.every(x => / 10$/.test(x)), "with all ten throughout"); eq(log.montages.length - n, 10, "the new hour's ten files");
        });
      }
      // the next hour is listed while the light of a minute just chosen is worked out: the picture on show stays (the sky was empty for 4 s)
      {
        const codes = Array.from({ length: 10 }, (_, k) => `g${k}`), listed = [];
        await live(at(8, 57), { line: "white", light: true, codes, sites: white(codes), hours: (c, h) => h <= 8, montage: (u) => (u.includes(`_${d0}_9_`) ? new Promise(() => {}) : of8(until(50))(u)), again: () => slow(300, until(60)) }, async (look, log, pass) => {
          const D = globalThis.LeoSkyData, was = D.montageList; D.montageList = (net, ms) => was(net, ms).then((by) => { listed.push(by); return by; });
          let r = null; for (let k = 0; k < 40 && shown(r || {}) !== "08:49"; k++) r = await look(1); eq(`${shown(r)}`, "08:49", "08:49 at 08:57"); await look(12);
          pass(5 * 60e3 + 1000); for (let k = 0; k < 20 && log.again.length < 10; k++) r = await look(1, false, 400);
          r = await look(1, false, 50); const before = shown(r); for (const by of listed) for (const c of codes) by[c][9] = U(`themis_${d0}_9_${c}_montage.jpg`);
          const seen = []; for (let k = 0; k < 40; k++) seen.push(shown(await look(1, false, 50))); ok(before === "08:49" && /^(08:49 )?08:59$/.test([...new Set(seen)].join(" ")), `08:59 chosen (${before} still on show), and then hour 9 listed: ${[...new Set(seen)].join(" ")}`);
        });
      }
      // ten cameras of a network: two files are asked for again every 5 minutes, and the others' once those two have grown
      for (const [line, net] of [["white", "themis"], ["color", "trexRGB"]]) {
        const codes = Array.from({ length: 10 }, (_, k) => `g${k}`), up = { now: 30 }, ten = white(codes).map((s) => ({ ...s, nets: [net] })), apart = (u) => until(up.now - +/_g(\d)_/.exec(u)[1] % 3);
        await live(at(8, 33), { line, codes, sites: ten, hours: (c, h) => h <= 8, montage: of8(until(30)), again: () => slow(300, until(60)) }, async (look, log, pass, asleep) => {
          const nap = net === "themis" ? 50 : 70;             // (TREx's last file comes 20 minutes after the others')
          await look(); asleep(nap * 60e3); await look(1); eq(log.again.length, 10, `${line}: ${nap} minutes later the hour is over: all ten are asked for again at once`); eq(shown(await look(3)), "08:59", "and drawn to its end");
        });
        await live(at(8, 33), { line, codes, sites: ten, hours: (c, h) => h <= 8, montage: (u) => of8(apart(u))(u), again: (u) => slow(300, apart(u)) }, async (look, log, pass) => {
          eq(shown(await look()), "08:27", "ten cameras, posted to 08:27, :28 and :29"); pass(5 * 60e3 + 1000); await look(6); eq(log.again.length, 2, "5 minutes later two files are asked for again, not ten"); up.now = 50; pass(5 * 60e3);
          const count = []; let r = null; for (let k = 0; k < 8; k++) { r = await look(1); count.push(r.mosaic.cams.length); }
          eq(log.again.length - 2, 10, "they have grown: the other eight"); eq(new Set(log.again.slice(2)).size, 10, "each once"); eq(`${shown(r)} ${Math.min(...count)}`, "08:43 10", "and the picture goes on with all ten at once");
        });
      }
      // one of ten stopped at 08:09, in the dark: its file is asked for once more, and then not again until the others have got farther (it was, every 5 minutes)
      {
        const codes = Array.from({ length: 10 }, (_, k) => `g${k}`), of = (u) => (u.includes("_8_g7_") ? until(10) : until(30));
        await live(at(8, 31), { line: "white", codes, sites: white(codes), hours: (c, h) => h <= 8, montage: (u) => of8(of(u))(u), again: of }, async (look, log, pass) => {
          eq(shown(await look()), "08:29", "ten cameras, one of them stopped at 08:09"); for (let k = 0; k < 4; k++) { pass(5 * 60e3 + 1000); await look(4); }
          eq(`${log.again.filter(u => u.includes("_g7_")).length} ${log.again.length}`, "1 9", "in 20 minutes that file is asked for once, and two others four times");
        });
      }
      // THEMIS's hour 8 was read a minute before UCalgary wrote its end, with the first of hour 9: that tells of it, and it is asked for at once. (It waited out its
      // 5 minutes, and after half a minute the picture was that of the three color cameras alone)
      {
        const codes = ["g0", "g1", "g2", "g3", "g4"], sites = white(codes).map((s, k) => (k < 2 ? s : { ...s, nets: ["trexRGB"] })), seen = []; let to = 8;
        await live(at(9, 4), { line: "all", codes, sites, hours: (c, h, net) => h <= (net === "themis" ? to : 8), montage: (u) => Promise.resolve(u.includes("_9_") ? until(20) : u.includes("themis_") && u.includes("_8_") ? until(46) : until(60)), again: () => slow(300, until(60)) }, async (look) => {
          let r = await look(10); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "08:45 5", "at 09:04: THEMIS's two to 08:45, three color cameras to 08:59");
          to = 9; for (let k = 0; k < 60; k++) { r = await look(1); seen.push(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`); } eq([...new Set(seen)].join(", "), "08:45 5, 08:59 5", "hour 9 of THEMIS is posted: 08:59, with all five");
        });
      }
      // a repeat that does not come is made again after a minute, as a first request is, and one dropped on the way when it is wanted again (both waited 5)
      {
        let down = true;
        await live(at(8, 33), { hours: (c, h) => h <= 8, montage: of8(until(10)), again: () => (down ? null : until(30)) }, async (look, log, pass) => {
          eq(shown(await look()), "08:09", "08:09 at 08:33"); pass(5 * 60e3 + 1000); await look(2); const n = log.again.length; down = false; pass(61e3); const r = await look(); eq(`${n} ${log.again.length} ${shown(r)}`, "1 2 08:29", "the repeat failed: made again after a minute");
        });
        let ms = null; down = true;
        await live(at(8, 33), { ms: () => ms ?? Date.now(), hours: (c, h) => h <= 8, montage: of8(until(10)), again: (u, signal) => (down ? new Promise((res) => signal.addEventListener("abort", () => res(null))) : until(30)) }, async (look, log, pass) => {
          await look(); pass(5 * 60e3 + 1000); await look(2); const n = log.again.length; ms = at(3, 0); await look(3); ms = null; down = false; const r = await look(12); eq(`${n} ${log.again.length} ${shown(r)}`, "1 2 08:29", "dropped, the time being moved away: made again once it is back");
        });
      }
      // a site with a THEMIS and a color camera: THEMIS's picture stays until the color camera's new hour is in (it went dark once an hour, for as long as that took)
      {
        const codes = ["g0", "g1", "g2"], sites = white(codes).map((s) => ({ ...s, nets: ["themis", "trexRGB"] })), seen = []; let to = 7;
        await live(at(8, 40), { line: "all", codes, sites, hours: (c, h, net) => h <= (net === "themis" ? 8 : to), montage: (u) => (!u.includes(`_${d0}_8_`) ? Promise.resolve(until(60)) : u.includes("trexRGB_") ? slow(5000, until(33)) : Promise.resolve(until(30))) }, async (look) => {
          const nets = (r) => `${shown(r)} ${(r.mosaic ? r.mosaic.cams : []).map(c => (c.network === "themis" ? "T" : "C")).join("")}`; let r = await look(10); eq(nets(r), "08:29 TTT", "at 08:40: THEMIS's to 08:29, the color cameras' hour not posted yet");
          to = 8; for (let k = 0; k < 45; k++) { r = await look(1); seen.push(nets(r)); } ok(seen.every(x => /^08:\d\d [TC]{3}$/.test(x)) && seen.slice(-1)[0] === "08:32 CCC", `it is posted, and its files take 5 s: ${[...new Set(seen)].join(", ")}`);
        });
      }
      // a file begun before its first picture: its camera's hour before counts, and it is asked for again (none was: that camera stayed there until the next hour)
      {
        let to = 0;
        await live(at(8, 5), { hours: (c, h) => h <= 8, montage: (u) => of8(until(to))(u), again: () => until(to) }, async (look, log, pass) => { eq(shown(await look()), "07:59", "08 UT begun without a picture: 07:59"); to = 5; pass(5 * 60e3 + 1000); eq(shown(await look()), "08:04", "5 minutes later it has some"); });
        to = 0; await live(at(8, 5), { hours: (c, h) => h === 8, montage: (u) => of8(until(to))(u), again: () => until(to) }, async (look, log, pass) => { eq(shown(await look()), "none", "the first hour of its night, begun without a picture: none"); to = 5; pass(5 * 60e3 + 1000); eq(shown(await look()), "08:04", "and 5 minutes later that one too"); });
      }
      // one of two files hangs: after 8 seconds the other tells, and that stays so (the view was woken every 8 seconds to find out again)
      {
        let woken = 0;
        await live(at(8, 33), { line: "white", request: () => { woken++; }, codes: ["a", "b"], sites: white(["a", "b"]), hours: (c, h) => h <= 8, montage: (u) => (u.includes("_8_b_") ? new Promise(() => {}) : of8(until(10))(u)) }, async (look) => {
          const D = globalThis.LeoSkyData, was = D.montageList, kept = new Map(); D.montageList = (net, ms) => { const k = `${net}${Math.floor(ms / DAY)}`; if (!kept.has(k)) kept.set(k, was(net, ms)); return kept.get(k); };      // (one listing: each new one wakes the view)
          await look(60); const n = woken; await look(120); ok(woken - n <= 6, `woken ${woken - n} times in the two minutes after`);
        });
      }
      // past 00 UT the new day's skymaps are waited for as its files are
      {
        const codes = ["b", "c", "d"], sites = codes.map((code, k) => ({ code, nets: ["trexRGB"], lat: 62 + k, lon: 10 })), seen = []; let to = -1;
        await live(d1 + 10 * 60e3, { codes, sites, hours: (c, h) => h === 23 || h <= to, montage: (u) => Promise.resolve(u.includes(`_${d1}_0_`) ? until(9) : until(60)), lookup: (site, ms, l) => (ms >= d1 ? slow(4000, l) : l) }, async (look) => {
          let r = await look(10); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "23:59 3", "00:10, the day before to its end"); to = 0; for (let k = 0; k < 40; k++) { r = await look(1); seen.push(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`); }
          eq([...new Set(seen)].join(", "), "23:59 3, 00:08 3", "the new day's first hour is posted, its skymaps take 4 s");
        });
      }
      // a camera without a skymap cannot be drawn, and does not decide for the minute
      await live(at(8, 55), { line: "white", codes: ["a", "b"], sites: white(["a", "b"]), hours: (c, h) => h <= (c === "a" ? 7 : 8), montage: (u) => Promise.resolve(u.includes(`_${d0}_8_`) ? until(50) : until(60)), lookup: (site, ms, l) => (site === "b" ? null : l) }, async (look) => {
        await look(10); const r = await look(40); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.map(c => c.site).join() : ""}`, "07:59 a", "one posted to 08:49 has no skymap: 07:59 of the other");
      });
      // the time moved by hand to where the files hang: the picture from before is no answer to that, and goes after half a minute
      {
        let ms = at(8, 55);
        await live(at(10, 19), { line: "white", ms: () => ms, hours: (c, h) => h <= 9, montage: (u) => (u.includes(`_${d0}_9_`) ? new Promise(() => {}) : Promise.resolve(until(60))) }, async (look) => {
          eq(shown(await look()), "08:55", "08:55, seen at 10:19"); ms = at(10, 0); const seen = []; for (let k = 0; k < 40; k++) seen.push(shown(await look(1)));
          eq([...new Set(seen)].join(" "), "08:55 none", "moved on to 10:00, where the last file hangs"); ok(seen.indexOf("none") >= 28 && seen.indexOf("none") <= 32, `after ${seen.indexOf("none")} s`);
        });
      }
      // played near the present and stopped, with one camera's file still on its way: the picture on show stays (it went back to the minute drawn before the play)
      {
        let ms = at(7, 20);
        await live(at(8, 40), { line: "white", codes: ["a", "b"], sites: white(["a", "b"]), ms: () => ms, rate: 600, hours: (c, h) => h <= 8, montage: (u) => (u.includes("_8_b_") ? new Promise(() => {}) : of8(until(10))(u)) }, async (look) => {
          eq(shown(await look()), "07:20", "07:20 at rest"); let r = null; for (; ms < at(8, 5); ms += 60e3) r = await look(1, true, 100); r = await look(2, true, 100); eq(shown(r), "08:05", "played to 08:05");
          const seen = []; for (let k = 0; k < 15; k++) seen.push(shown(await look(1))); eq([...new Set(seen)].join(" "), "08:05", "stopped there");
        });
      }
      // REGO: a file that came 1 h 40 min after its hour, written to :29, is asked for again, and a minute it does not hold once an hour, for two days
      lk.rego = lk.rego || await real.lookupFor("rego", "gill", d0 + 12 * HOUR);
      const red = (lat = 54.6026, lon = -113.6443) => [{ code: "atha", nets: ["rego"], lat, lon }], holed = (k0) => { const m = until(60); m.tag = `h${k0}`; for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const i = 4 * ((Math.floor(k0 / 10) * 64 + y) * 640 + (k0 % 10) * 64 + x); m.rgba[i] = m.rgba[i + 1] = m.rgba[i + 2] = 255; } return m; };
      await live(at(9, 40), { line: "red", sites: red(), hours: (c, h) => h <= 7, montage: (u) => Promise.resolve(u.includes(`_${d0}_7_`) ? until(30) : until(60)), again: () => until(60) }, async (look, log, pass) => {
        eq(shown(await look()), "07:29", "the red line at 09:40, posted to 07:29"); pass(5 * 60e3 + 1000); const r = await look(); eq(`${log.again.length} ${shown(r)}`, "1 07:59", "five minutes later the file is asked for again, and has the rest");
      });
      for (const [line, n] of [["red", "1 07:10"], ["white", "0 none"]]) await live(at(18, 0), { line, sites: line === "red" ? red() : undefined, ms: () => at(7, 10) + 30e3, montage: () => Promise.resolve(holed(10)), again: () => until(60) }, async (look, log, pass) => {
        eq(shown(await look()), "none", `${line}, ten hours later: no picture of 07:10`); pass(10 * 60e3); await look(); eq(log.again.length, 0, "ten minutes on, it is not asked for again"); pass(50 * 60e3); const r = await look(); eq(`${log.again.length} ${shown(r)}`, n, line === "red" ? "an hour on REGO's file is asked for again (it is written anew up to 36 hours after its hour)" : "THEMIS's is not: it was written for the last time as the hour ended");
      });
      // two cameras of an hour long over, taken for whole until its files tell: the one in hand is drawn at once, not after half a minute without a picture
      for (const [m, secs] of [[50, 6], [40, 12]]) await live(at(9, m), { line: "red", codes: ["a", "b"], sites: ["a", "b"].map((code, k) => ({ code, nets: ["rego"], lat: 54.6 + k, lon: -113.6443 })), hours: (c, h) => h <= 7, montage: (u) => (u.includes("_7_b_") ? new Promise(() => {}) : Promise.resolve(u.includes(`_${d0}_7_`) ? until(30) : until(60))) }, async (look) => { let r = null, k = 0; for (; k < 30 && shown(r || {}) === "none"; k++) r = await look(1); ok(shown(r) === "07:29" && r.mosaic.cams.length === 1 && k <= secs, `07 UT of two REGO cameras at 09:${m}, one file of them in: drawn after ${k} s`); });
      // a camera's last picture before dawn is on the web up to 41 minutes later (it counted as complete after 20: the view stayed at 11:29)
      {
        let to = 30; const codes = ["a", "b"], sites = codes.map((code) => ({ code, nets: ["themis"], lat: 54.6, lon: -102 }));
        await live(at(11, 57), { line: "white", codes, sites, hours: (c, h) => h <= 11, montage: (u) => Promise.resolve(u.includes(`_${d0}_11_`) ? until(to) : until(60)), again: () => until(to) }, async (look, log, pass) => {
          eq(shown(await look(10)), "11:29", "THEMIS's at 11:57, the Sun up from 11:36: posted to 11:29"); to = 35; pass(15 * 60e3); const r = await look(6); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "11:34 2", "at 12:12 posted to 11:34: drawn");
          pass(15 * 60e3); await look(4); const n = log.again.length; for (let k = 0; k < 4; k++) { pass(10 * 60e3); await look(3); } eq(log.again.length, n, "read at 12:27: complete, and not asked for again");
        });
      }
      // REGO's files come 90 minutes late: its hour may grow until then. (It counted as whole 15 minutes after its end: once two of five files had its last
      // minutes, the other three were not asked for again, and the picture stayed 10 minutes behind)
      {
        const codes = ["a", "b", "c", "d", "e"], sites = codes.map((code, k) => ({ code, nets: ["rego"], lat: 54.6 + k / 5, lon: -113.6443 })); let to = 50;
        await live(at(9, 25), { line: "red", codes, sites, hours: (c, h) => h <= 7, montage: (u) => Promise.resolve(u.includes(`_${d0}_7_`) ? until(to) : until(60)), again: () => until(to) }, async (look, log, pass) => {
          let r = await look(10); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "07:49 5", "REGO's 07 UT at 09:25, five cameras to 07:49"); to = 60; pass(5 * 60e3 + 1000);
          r = await look(6); eq(`${log.again.length} ${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "5 07:59 5", "its last writing at 09:30: two files tell of it, the other three are asked for too");
        });
        // Three read since then, but before the last writing was on the web, are asked for again too, and one that is there seven minutes later once more. (An
        // hour with one file to :59 counted as complete, and those read since its end as known: 07:49 stayed until the next hour's files came)
        for (const e of [0, 7]) {
          to = 50; let from = Infinity; const ends = (u) => until(u.includes("_e_") && Date.now() < from + e * 60e3 ? 50 : to);
          await live(at(9, 32), { line: "red", codes, sites, hours: (c, h) => h <= 7, montage: (u) => Promise.resolve(u.includes(`_${d0}_7_`) ? until(50) : until(60)), again: ends }, async (look, log, pass) => {
            for (let k = 0; k < 3; k++) { await look(10); pass(5 * 60e3 - 9e3); } eq(shown(await look(3)), "07:49", `REGO's 07 UT at 09:47, read since 09:32, to 07:49${e ? ", and one file seven minutes late" : ""}`); to = 60; from = Date.now(); pass(5 * 60e3 - 3e3);
            let r = await look(8); if (e) { eq(shown(r), "07:49", "four of the five have it: worth less than 07:49 with all"); pass(5 * 60e3 - 7e3); r = await look(8); } eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "07:59 5", `its last writing on the web at 09:47: all five at 07:59${e ? ", with the late one" : " at once"}`);
          });
        }
        // and at dawn (the files read 20 minutes after it counted as complete: those come 90 minutes later)
        to = 20; await live(at(12, 52), { line: "red", codes: codes.slice(0, 2), sites: sites.slice(0, 2).map(x => ({ ...x, lat: 54.6, lon: -102 })), hours: (c, h) => h <= 11, montage: (u) => Promise.resolve(u.includes(`_${d0}_11_`) ? until(to) : until(60)), again: () => until(to) }, async (look, log, pass) => {
          eq(shown(await look(10)), "11:19", "the Sun up from 11:36, REGO's posted to 11:19 at 12:52"); to = 35; pass(21 * 60e3); const r = await look(6); eq(`${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, "11:34 2", "at 13:13 posted to 11:34: drawn"); pass(45 * 60e3); await look(4); const n = log.again.length; for (let k = 0; k < 3; k++) { pass(10 * 60e3); await look(4); } eq(`${n} ${log.again.length}`, "4 4", "read once more at 13:58, and not asked for from then on");
        });
      }
      // REGO's last files of an hour are written 90 minutes after it: 15 minutes later a camera that lacks the minute is asked for once more
      {
        const codes = ["r1", "r2", "r3", "r4", "r5", "r6", "r7"], sites = codes.map((code, k) => ({ code, nets: ["rego"], lat: 54.6 + k / 10, lon: -113.6 })), say = (r) => `${shown(r)} ${r.mosaic ? r.mosaic.cams.length : 0}`, ends = (u) => until(u.includes("_r7_") && u.includes(`_${d0}_8_`) && Date.now() < at(10, 40) ? 50 : 60);
        await live(at(10, 32), { line: "red", codes, sites, hours: (c, h) => h <= 8, montage: (u) => Promise.resolve(ends(u)), again: ends }, async (look, log, pass) => {
          eq(say(await look(10)), "08:59 6", "REGO at 10:32, six of seven to 08:59"); pass(5 * 60e3); eq(say(await look(5)), "08:59 6", "the seventh asked for again, not written anew yet"); pass(8.5 * 60e3); eq(say(await look(10)), "08:59 7", "and once more at 10:46: all seven");
        });
      }
      // an hour taken for whole of which no file has come, and then a newer one is listed: the legend says that this one is loading
      {
        const up = { to: 7 };
        await live(at(9, 8), { line: "red", codes: ["a", "b"], sites: ["a", "b"].map((code, k) => ({ code, nets: ["rego"], lat: 54.6 + k, lon: -113.6443 })), hours: (c, h) => h <= up.to, montage: () => new Promise(() => {}) }, async (look, log, pass) => {
          await look(3); up.to = 8; pass(5 * 60e3 + 1000); const r = await look(3); ok(/^Sky images · the newest posted are of 08 UT · 2 cameras · loading…$/.test(r.captions.sky), `REGO's hour 7 on its way, and hour 8 listed: ${r.captions.sky}`);
        });
      }
      // nothing older than three hours stands for the present, and the legend does not speak of one
      await live(at(8, 33), { line: "red", sites: red(), hours: (c, h) => h <= 5, montage: () => Promise.resolve(until(6)), again: () => until(60) }, async (look, log, pass) => {
        const r = await look(); eq(shown(r), "none", "the red line posted to 05:05, at 08:33: no picture"); ok(/none posted yet/.test(r.captions.sky), `the legend: ${r.captions.sky}`); pass(5 * 60e3 + 1000); eq(shown(await look()), "05:59", "5 minutes later that file has the rest");
      });
      await live(at(8, 33), { line: "red", sites: red(), behind: 110 * 60e3, hours: (c, h) => h <= 2 }, async (look) => { const r = await look(); ok(/none posted yet for this hour/.test(r.captions.sky), `06:43 seen at 08:33, REGO's files 1 to 2 hours late: ${r.captions.sky}`); });
      await live(d1 + 5 * 60e3, { line: "red", sites: red(62, 10), hours: (c, h) => h === 22, montage: () => Promise.resolve(until(30)) }, async (look) => eq(shown(await look()), "22:29", "the red line at 00:05, posted to 22:29 of the day before: that picture"));
      // the computer slept with a wait set: the waits after it count (they were refused until the old one had run out, minutes later)
      {
        let woken = 0;
        await live(at(8, 33), { request: () => { woken++; }, hours: (c, h) => h <= 11, montage: of8(until(10)) }, async (look, log, pass, asleep) => {
          await look(); asleep(3 * HOUR); await look(1, false, 0); await look(1, false, 0); const n = woken; pass(600); ok(woken > n, "after three hours of sleep the view is woken half a second later, as asked");
        });
        const ears = {}; globalThis.addEventListener = (what, f) => { ears[what] = f; }; try { await live(at(8, 33), { request: () => { woken++; } }, async () => { const n = woken; if (ears.online) ears.online(); eq(woken - n, 1, "and at once when the line is back"); }); } finally { delete globalThis.addEventListener; }
      }
      // paused near the present, the view is woken when the listing is due again, and for a file of the next hour that failed
      {
        let woken = 0; const still = { request: () => { woken++; }, ms: () => at(8, 33), hours: (c, h) => h <= 8 };
        await live(at(8, 33), { ...still, listDue: () => 45e3, montage: of8(until(10)) }, async (look, log, pass) => { await look(); const n = woken; pass(46e3); ok(woken > n, "the listing is due in 45 s: woken then"); });
        await live(at(8, 33), { ...still, miss: () => "transient", montage: of8(null) }, async (look, log, pass) => { eq(shown(await look()), "07:59", "the file of 08 UT failed: 07:59"); const n = woken; pass(61e3); ok(woken > n, "a minute later the view is woken for it"); await look(2); eq(log.montages.filter(u => u.includes(`_${d0}_8_`)).length, 2, "and it is asked for again"); });
      }
      // only the light: a camera with five minutes in the hour takes its dark level from the hour before, whose file failed: the view is woken for it too
      {
        let woken = 0; await live(at(18, 0), { light: true, request: () => { woken++; }, ms: () => at(6, 3), hours: (c, h) => h <= 6, miss: () => "transient", verdicts: (h) => ({ start: Math.floor(h / HOUR) * HOUR, verdicts: {} }), montage: (u) => Promise.resolve(u.includes(`_${d0}_6_`) ? until(5) : null) }, async (look, log, pass) => {
          await look(12); const of5 = () => log.montages.filter(u => u.includes(`_${d0}_5_`)).length, n = woken; eq(of5(), 1, "the hour before is asked for"); pass(61e3); ok(woken > n, "it failed: the view is woken a minute later"); await look(2); eq(of5(), 2, "and asks again");
        });
      }
      // played past the last minute posted: that picture stays, with its age, and nothing is asked for to learn of a newer one
      {
        let ms = at(8, 4);
        await live(at(8, 40), { ms: () => ms, rate: 60, hours: (c, h) => h <= 8, montage: of8(until(10)) }, async (look, log) => {
          const seen = []; let r = null; for (let k = 0; k < 12; k++, ms += 60e3) { r = await look(k ? 1 : 4, true); seen.push(shown(r)); }
          eq([...new Set(seen)].join(" "), "08:04 08:05 08:06 08:07 08:08 08:09", "played from 08:04 to 08:15 at 08:40, posted to 08:09: that one stays"); ok(/ 08:09 UT, 6 min before the time shown · 1 of 1 camera/.test(r.captions.sky), `the legend: ${r.captions.sky}`); eq(log.again.length, 0, "nothing asked for again");
        });
        // played on past the present itself, and stopped there: the same (the sky went blank, until 2026-12-24)
        ms = at(8, 30);
        await live(at(8, 40), { ms: () => ms, rate: 60, hours: (c, h) => h <= 8, montage: of8(until(10)) }, async (look) => {
          const seen = []; let r = null; for (let k = 0; k < 70; k++, ms += 60e3) { r = await look(k ? 1 : 4, true); seen.push(shown(r)); }
          eq([...new Set(seen)].join(" "), "08:09", "played from 08:30 to 09:39 at 08:40, posted to 08:09: that one stays"); ok(/ 08:09 UT, 90 min before the time shown · 1 of 1 camera/.test(r.captions.sky), `the legend: ${r.captions.sky}`);
          ms -= 60e3; const still = []; for (let k = 0; k < 12; k++) still.push(shown(await look(1))); eq([...new Set(still)].join(" "), "08:09", "and stopped at 09:39");
          ms = at(11, 30); for (let k = 0; k < 4; k++) r = await look(1, true); eq(shown(r), "none", "three hours after it, no longer");
        });
        // where half of the cameras have the minute, it is drawn; and the speed is the clock's, though the picture stands still
        const codes = Array.from({ length: 20 }, (_, k) => `p${String(k).padStart(2, "0")}`); ms = at(8, 4);
        await live(at(8, 40), { ms: () => ms, rate: undefined, line: "white", codes, sites: white(codes), hours: (c, h) => h <= 8, montage: (u) => (/_8_p(0|10)/.test(u) ? of8(until(10))(u) : of8(until(20))(u)) }, async (look) => {
          await look(12); const seen = []; let r = null; for (let k = 0; k < 24; k++, ms += 60e3) { r = await look(1, true, 100); seen.push(shown(r)); }
          eq(seen[seen.length - 1], "08:09", "eleven of twenty posted to 08:09, nine to 08:19: 45 % have 08:19, and most of the best is not reached there"); ok(/at most 16 at 600×/.test(r.captions.sky), `its speed: ${r.captions.sky}`);
        });
      }
    }
  }

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL the checks threw:", e); process.exit(1); });

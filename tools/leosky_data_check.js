#!/usr/bin/env node
/* The LEO view's data layer (js/leo-sky-data.js) and GPU slots (js/leo-sky-gl.js) against the rules the Mac app keeps
 * (UCalgaryGate, AuroraOverlayModel) and the findings of the web ASI review of 2026-12-16:
 *   - the request gate: a rest that began while a request waited refuses it unsent; Retry-After is held to 30 s … 10 min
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

(async () => {
  console.log("The gate: a rest that began while a request waited refuses it unsent; Retry-After 30 s … 10 min");
  {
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
    eq(D._test.retryAfterS("120"), 120, "Retry-After seconds");
    const date = new Date(Date.now() + 90e3).toUTCString();
    ok(Math.abs(D._test.retryAfterS(date) - 90) < 2, "Retry-After as an HTTP date");
    eq(D._test.retryAfterS("soon"), null, "Retry-After unreadable → null");
  }
  {
    const D = fresh(), G = D._test.gated;
    globalThis.fetch = (url) => Promise.resolve(new Response("", { status: 429, headers: { "Retry-After": /long/.test(url) ? "86400" : "1" } }));
    await settle(G(U("long")));
    const r1 = D.resting().ucalgary;
    ok(r1 > 599e3 && r1 <= 600e3, `Retry-After a day rests 10 min (${(r1 / 1000).toFixed(0)} s)`);
    const A = "https://api.aurorax.space/api/v1/ephemeris/x";
    globalThis.fetch = () => Promise.resolve(new Response("", { status: 503, headers: { "Retry-After": "1" } }));
    await settle(G(A));
    const ra = D.resting().aurorax;
    ok(ra > 29e3 && ra <= 30e3, `AuroraX 503 + Retry-After 1 rests AuroraX alone, 30 s (${(ra / 1000).toFixed(1)} s)`);
    ok(D.resting().ucalgary >= r1 - 1000, "and leaves UCalgary's rest as it was");
  }

  console.log("The gate: a request holds its place until its body is read");
  {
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
  {
    const D = fresh(), G = D._test.gated;
    globalThis.fetch = () => Promise.resolve(new Response(new Uint8Array(500000), { status: 200 }));   // ignores Range
    const b = await (await G(U("range"), { headers: { Range: "bytes=0-9999" } })).arrayBuffer();
    eq(b.byteLength, 10000, "a 200 to a ranged request: only the range read");
  }

  console.log("The gate: one more try after 2 s for a timeout or a 5xx only");
  {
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
  {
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
  {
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

  console.log("Lookups: the id names the network; GPU slots apart for THEMIS and TREx RGB ATHA");
  {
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
      if (k === "texSubImage3D") return (...x) => uploads.push({ slot: x[4], fmt: x[8] });
      if (/^create/.test(k)) return () => ({});
      return () => 0;
    } });
    const listeners = {};
    global.document = { createElement: () => ({ width: 0, height: 0, getContext: () => gl, addEventListener: (n, f) => { listeners[n] = f; } }) };
    const GL = require("../js/leo-sky-gl.js");
    let restored = 0;
    const R = GL.create({ onRestored: () => restored++ });
    const img = (w, h) => SM.makeImage(w, h, new Float32Array(4 * w * h));
    const cam = (l, image) => ({ image, lookup: l, k: [[0, 0, 1, 0], [1, 0, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 5], [0, 0, 0, 0]] });
    const draw = (cams) => { uploads.length = 0; const c = R.draw({ W: 10, H: 10, cx: 5, cy: 5, r: 4, right: [1, 0, 0], down: [0, 1, 0], toward: [0, 0, 1], blend: true, correct: false, tables: new Float32Array(276), cams }); return { c, luts: uploads.filter((u) => u.fmt === "RG_INTEGER").length }; };
    eq(draw([cam(a, img(256, 256))]).luts, 1, "White light: THEMIS ATHA's lookup sent");
    eq(draw([cam(b, img(553, 480))]).luts, 1, "Color: TREx RGB ATHA's lookup sent (it used to reuse THEMIS's slot)");
    eq(draw([cam(b, img(553, 480))]).luts, 0, "Color again: kept");
    // a lost context draws nothing; restored, every slot is sent again
    let prevented = false;
    listeners.webglcontextlost({ preventDefault: () => { prevented = true; } });
    ok(prevented, "context lost: preventDefault (so it may be restored)");
    eq(draw([cam(b, img(553, 480))]).c, null, "while lost: nothing drawn");
    listeners.webglcontextrestored({});
    eq(restored, 1, "restored: a frame asked for");
    eq(draw([cam(b, img(553, 480))]).luts, 1, "restored: the lookup sent again");
  }

  console.log("The site's own files: a failure is asked again, a 404 kept");
  {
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
      const log = { lists: [], montages: [], lookups: [], frames: 0 };
      const D = {
        montageList(net, ms) {
          const day = Math.floor(ms / DAY) * DAY; log.lists.push(day);
          if (o.empty && o.empty(net)) return Promise.resolve({});
          const by = {};
          for (const code of o.codes || ["atha"]) { by[code] = {}; for (let h = 0; h < 24; h++) by[code][h] = U(`${net}_${day}_${h}_${code}_montage.jpg`.replace("_atha_", "_")); }
          return o.listDelay && o.listDelay(day) ? sleep(o.listDelay(day)).then(() => by) : Promise.resolve(by);
        },
        montage(url) { log.montages.push(url); return o.montage ? o.montage(url) : Promise.resolve(MONTAGE); },
        montageMiss: (url) => (o.miss ? o.miss(url) : undefined),
        lookupFor(net, site, ms) { log.lookups.push(Math.floor(ms / DAY) * DAY); return Promise.resolve(lk[net]); },
        frame: (net, site, ms) => { log.frames++; return o.frame ? o.frame(net, site, ms) : Promise.resolve(null); },
        frameMiss: () => "notFound", regoCal: () => Promise.resolve(null), cloudHour: () => Promise.resolve(null),
        stats: () => ({}),
      };
      globalThis.LeoSkyData = D;
      const p = require.resolve("../js/leo-sky.js"); delete require.cache[p];
      return { model: require(p).create({ request() {} }), log };
    }
    const sitesFor = (net) => [{ code: "atha", nets: [net], lat: 54.6026, lon: -113.6443 }];
    const run = async (m, line, from, to, step, playing) => {
      let last = null;
      for (let t = from; t <= to; t += step) { last = m.update({ ms: t, playing, line, sites: sitesFor(line === "color" ? "trexRGB" : "themis"), inView: () => true }); await sleep(40); }
      return last;
    };
    {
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
    {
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
    {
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
    {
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
    {
      // a montage dropped for an earlier caller is asked again at once; a rejected one leaves nothing hanging
      let n = 0;
      const { model, log } = stub({ montage: () => (++n === 1 ? Promise.resolve(null) : Promise.reject(new Error("boom"))), miss: () => "cancelled" });
      await run(model, "color", d0 + 6 * HOUR, d0 + 6 * HOUR + 4 * 30e3, 30e3, true);
      const asked = log.montages.filter((u) => u === U(`trexRGB_${d0}_6_montage.jpg`)).length;
      ok(asked === 2, `a "cancelled" null asked again at once, then the rejection held (${asked} asks)`);
      await sleep(50);
      eq(unhandled, 0, "no unhandled rejection");
    }
    {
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
      await sleep(1800);
      const m2 = model.update({ ms: t, playing: false, line: "white", sites: sitesFor("themis"), inView: () => true });
      ok(m2.mosaic && m2.mosaic !== m1.mosaic, "the montage in: the mosaic built again (its scale measured)");
      const m3 = model.update({ ms: t, playing: false, line: "white", sites: sitesFor("themis"), inView: () => true });
      const m4 = model.update({ ms: t, playing: false, line: "white", sites: sitesFor("themis"), inView: () => true });
      ok(m4.mosaic === m3.mosaic, "then left alone");
    }
  }

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL the checks threw:", e); process.exit(1); });

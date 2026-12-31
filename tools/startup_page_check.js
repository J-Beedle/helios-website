#!/usr/bin/env node
/* How a moment opens in a real browser (js/hso-live.js: scene(), js/hsoview.js, js/hso.js: start()), with NASA's archives made up here:
 *   - the page's own files (config.json, asi-sites.json, stars.bin) and the browser's own store are helpers: with one of them silent, missing or
 *     something else the view opens and NASA's data come. Late stars join. Without the list of sky cameras the LEO view says so;
 *   - the archives silent, refusing, or with one request stuck: the view stands within 3 s, with what has come, and says what has not;
 *   - what comes later is drawn into it with everything that is made from it: the solar wind, Kp and AL, MMS. The time stays, and so does the camera of a
 *     visitor who has zoomed. An answer that breaks off is drawn as far as it goes while the rest is asked for;
 *   - one of MMS's four requests silent: MMS1 is drawn 5 s after they left, without a formation. Where MMS1 is the silent one SSCWeb is asked after 20 s, once,
 *     and its positions stand in until all of MEC's have come. The view and the data list say what is still awaited;
 *   - archives that answer well: the first picture has the wind, MMS and the other craft of the Earth's surroundings, whose requests to CDAWeb are the first to
 *     leave (three a second). Kp, AL and the craft near the Sun join within 3 s more, and nothing moves. The list of sources is shown on a slow page alone;
 *   - a card that is open when the wind comes gets the region that this wind gives. The LEO view and the Aurora card say what the footprints rest on while
 *     the wind is an assumed one, the Sun's view that a craft's position is missing, the Now panel what the boundaries are drawn for;
 *   - what failed is asked for once more by itself, a minute later, and whenever "Ask again" is clicked. What came, and what an archive has no data of, is not.
 *     An HTTP 404 for one of MMS counts as failed. SSCWeb's for one GOES is its word that it does not know the craft, and the data list says so.
 *
 *   node tools/startup_page_check.js [a part's name]      needs Chrome (else it says so and passes). No request leaves this computer.
 */
"use strict";
const { run, wait } = require("./page.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const has = (s, re, what) => ok(re.test(s || ""), `${what}: ${JSON.stringify(s)} lacks ${re}`), lacks = (s, re, what) => ok(!re.test(s || ""), `${what}: ${JSON.stringify(s)} has ${re}`);

// ───────────────────────── the archives, made up: a storm at 2015-10-16 13:07 (40 nPa, Bz −20 nT, Kp 6−) ─────────────────────────
const AT = Date.UTC(2015, 9, 16, 13, 7), T0 = AT - 2 * 36e5, ADDRESS = "app.html?t=2015-10-16T13:07:00Z", MIN = 60e3, HOUR = 36e5, RE = 6371.2, RAD = Math.PI / 180, iso = (ms) => new Date(ms).toISOString();
const NONE = JSON.stringify({ HAPI: "2.0", status: { code: 1201, message: "OK - no data for time range" } });
/** Where a craft stands (km, GSE): a circle each; MMS goes out to 23 R_E on the other side. */
const RAD_OF = { mms: 11, themis: 9, goes: 6.62, cluster: 15, moon: 60, artemis: 60, sdo: 6.6, rbsp: 5, arase: 5, geotail: 30, ace: 230, dscovr: 235, wind: 210 };
function place(id, ms) {
  const k = Object.keys(RAD_OF).find(x => id.startsWith(x)), r = (RAD_OF[k] || 12) * RE, seed = k === "mms" ? 0.6 : [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) / 997 * 6.283, w = 6.283 / (r > 3e5 && r < 5e5 ? 27.3 * 864e5 : (r / RE) ** 1.5 * 5070e3), f = seed + w * (ms - AT);
  if (r > 1e6) return [r, 20 * RE, 5 * RE];
  const R = k === "mms" ? r * (1 + 0.55 * (1 - Math.cos(f - seed))) : r, p = [R * Math.cos(f), R * Math.sin(f) * 0.97, R * Math.sin(f) * 0.24];
  if (k === "mms" && +id[3] > 1) p[+id[3] - 2] += 10;
  return p;
}
const about = (axis, w) => [axis === 0 ? Math.sin(w / 2) : 0, 0, axis === 2 ? Math.sin(w / 2) : 0, Math.cos(w / 2)];
const times = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
function quats(ms) {                                         // MEC's three: J2000 to GEO (the Earth's turn), to SM (any will do), to GSE (the Sun on X)
  const d = ms / 864e5 - 10957.5, g = (357.528 + 0.9856003 * d) * RAD, L = (280.46 + 0.9856474 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, gse = times(about(0, 23.439 * RAD), about(2, L));
  return [...about(2, 2 * Math.PI * (0.7790572732640 + 1.00273781191135448 * d)), ...gse, null, ...gse];
}
const OMNI = { F: "22.00", BX_GSE: "5.00", BY_GSM: "8.00", BZ_GSM: "-20.00", flow_speed: "700.0", proton_density: "40.00", T: "200000.", Pressure: "40.00", E: "14.00", Beta: "0.50", Mach_num: "7.0", Mgs_mach_num: "5.0", AE_INDEX: "900", AL_INDEX: "-600", AU_INDEX: "300", SYM_H: "-120", PC_N_INDEX: "5.00" };
const HELIO = { STA: [0.96, 0.1, 190], SOLO: [0.9, 3, 60], PSP: [0.4, 2, 80] };
/** What a request asks for: WIND, AL, KP, MEC1–4, PSP …, SSC:<its craft>, or the host. */
function kindOf(url) {
  const u = new URL(url), id = u.searchParams.get("id") || "", par = u.searchParams.get("parameters") || "";
  if (/sscweb/.test(u.hostname)) return `SSC:${(/locations\/([^/]+)/.exec(u.pathname) || [])[1]}`;
  if (!/cdaweb/.test(u.hostname)) return u.hostname;
  return /^OMNI_HRO/.test(id) ? (par === "AL_INDEX" ? "AL" : "WIND") : /^OMNI2/.test(id) ? "KP" : /^MMS(\d)_MEC/.test(id) ? `MEC${id[3]}` : (/^(STA|STB|SOLO|PSP)_HELIO/.exec(id) || [, id || u.pathname])[1];
}
/** A whole answer. */
function answer(url) {
  const u = new URL(url), kind = kindOf(url), q = u.searchParams, a = Date.parse(q.get("time.min")), b = Date.parse(q.get("time.max")), rows = (step, off, f) => { const L = []; for (let t = Math.ceil((a - off) / step) * step + off; t < b; t += step) L.push(`${iso(t)},${f(t)}`); return { body: L.length ? `${L.join("\n")}\n` : NONE }; };
  if (kind.startsWith("SSC:")) {
    const at = (s) => Date.parse(s.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z?/, "$1-$2-$3T$4:$5:$6Z")), [, ids, from, to] = /locations\/([^/]+)\/([^,]+),([^/]+)/.exec(u.pathname), T = []; for (let t = at(from); t <= at(to); t += 4 * MIN) T.push(t);
    const data = ids.split(",").filter(id => !/pred$|^goes1[789]|^arase/.test(id)).map((id) => { const P = T.map(t => place(id, t)), col = (i) => ["l", P.map(p => p[i])]; return ["s", { Id: id, Coordinates: ["l", [["c", { CoordinateSystem: "GSE", X: col(0), Y: col(1), Z: col(2) }]]], Time: ["l", T.map(t => ["g", iso(t)])] }]; });
    return { type: "application/json", body: JSON.stringify(["r", { Result: ["r", { StatusCode: "SUCCESS", Data: ["l", data] }] }]) };
  }
  if (kind === "WIND" || kind === "AL") return rows(MIN, 0, () => q.get("parameters").split(",").map(p => OMNI[p] ?? "999.99").join(","));
  if (kind === "KP") return rows(HOUR, 30 * MIN, () => "57");
  if (/^MEC1/.test(kind)) return rows(MIN, 0, (t) => { const Q = quats(t), n = (v) => v.map(x => x.toFixed(9)); return ["12.0", "5.7", ...n(Q.slice(0, 4)), ...n(Q.slice(4, 8)), ...place("mms1", t).map(x => x.toFixed(3)), ...n(Q.slice(9, 13))].join(","); });
  if (/^MEC/.test(kind)) return rows(MIN, 0, (t) => place(`mms${kind[3]}`, t).map(x => x.toFixed(3)).join(","));
  if (HELIO[kind]) return rows(HOUR, 0, (t) => { const h = HELIO[kind]; return [h[0], h[1], h[2] + (t - AT) / 864e5 * (kind === "PSP" ? 3 : 1)].join(","); });
  if (/fonts\./.test(kind)) return { type: "text/css", body: "" };
  return /cdaweb/.test(u.hostname) ? { body: NONE } : null;
}
/** Runs in the page before its own scripts. `OWN`: what becomes of the page's own files, name → "silent" | a status | "html" | ms late; "store": the
 *  browser's store never answers. `__at`: when what happened, in seconds from the moment js/hso-live.js began. FAST: the page's clock and its waits run that
 *  many times as fast; `__clock()`: its seconds since then. `__see("hidden")`: the page is not looked at. */
function stage(OWN, FAST) {
  if (FAST) {
    const Real = Date, set = window.setTimeout.bind(window), t0 = Real.now(), clock = () => t0 + (Real.now() - t0) * FAST;
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(clock()); } static now() { return Math.floor(clock()); } };
    window.setTimeout = (f, ms = 0, ...a) => set(f, ms / FAST, ...a); window.__clock = () => (clock() - t0) / 1000;
    let eye = "visible"; Object.defineProperty(document, "visibilityState", { get: () => eye }); Object.defineProperty(document, "hidden", { get: () => eye !== "visible" });
    window.__see = (v) => { eye = v; document.dispatchEvent(new Event("visibilitychange")); };
  }
  try { sessionStorage.setItem("helios-live-small", "1"); } catch (e) { /* not kept */ }
  const real = window.fetch.bind(window), at = window.__at = {}, now = () => performance.now() / 1000; let from = NaN;
  window.__now = () => now() - from;
  window.fetch = (url, init) => {
    const u = String(url), name = u.split("/").pop().split("?")[0], how = OWN[name];
    if (name === "config.json" && isNaN(from)) from = now();
    if (how === undefined || /^https/.test(u)) return real(url, init);
    if (how === "silent") return new Promise((r, no) => { if (init && init.signal) init.signal.addEventListener("abort", () => no(new DOMException("aborted", "AbortError"))); });
    if (how === "html") return Promise.resolve(new Response("<!DOCTYPE html><html><body>Down for maintenance.</body></html>", { headers: { "content-type": "text/html" } }));
    return how > 999 ? new Promise(r => setTimeout(r, how)).then(() => real(url, init)) : Promise.resolve(new Response("", { status: how }));
  };
  window.__own = (o) => { OWN = o; };
  if (OWN.store) CacheStorage.prototype.open = () => new Promise(() => {});
  let make; Object.defineProperty(window, "HSOView", { configurable: true, get: () => make, set(f) { make = function (o) { window.__O = o; return (window.__SC = f.apply(this, arguments)); }; } });
  for (const k of ["hso-ready", "hso-failed", "hso-wind", "hso-fleet", "hso-stations"]) window.addEventListener(k, () => { (at[k] = at[k] || []).push(+window.__now().toFixed(2)); });
  const put = CanvasRenderingContext2D.prototype.fillText; window.__words = [];   // the words of the last picture
  window.__places = {};                                      // and where each stands
  CanvasRenderingContext2D.prototype.fillText = function (s, x, y) { if (this.canvas.closest && this.canvas.closest("#stage-body")) { window.__words.push(String(s)); window.__places[s] = [x, y]; if (window.__words.length > 900) window.__words.splice(0, 300); } return put.apply(this, arguments); };
}
/** A tab at ADDRESS. `rule(kind, url, n)`: "silent", "refuse", a status, { cut: where in its text it breaks off }, { empty: true } for "no data", a promise of when it is let go (with a
 *  status, or whole), or nothing for a whole answer. */
async function look(open, { rule = () => null, own = {}, hash = "#rung=mag", address = ADDRESS, w = 1280, h = 800, fast = 0, more = "" } = {}) {
  const asked = [], count = {}, from = Date.now();
  const P = await open(address + hash, { w, h, hook: `(${stage})(${JSON.stringify(own)}, ${fast}); ${more}`, async answer(url) {
    const kind = kindOf(url), n = count[url] = (count[url] || 0) + 1, r = rule(kind, url, n); asked.push({ kind, url, n, at: (Date.now() - from) / 1000 });
    if (r === "silent") return new Promise(() => {});
    if (r === "refuse") return null;
    if (typeof r === "number") return { status: r, body: "busy" };
    if (r && r.empty) return { body: NONE };
    if (r && r.cut) { const a = answer(url); return { ...a, body: a.body.slice(0, a.body.indexOf(r.cut) + 30) }; }   // it breaks off inside that row
    const then = r && await r;
    return typeof then === "number" ? { status: then, body: "busy" } : answer(url);
  } });
  P.asked = asked;
  P.ready = (ms = 30e3) => P.until(`return window.__at && __at["hso-ready"] && __at["hso-ready"][0]`, ms);
  P.list = () => P.js(`return Object.fromEntries(HSO_SOURCE.tasks().map(x => [x[0], x[1]]));`);
  /** The words drawn in the view, in a picture made now. */
  P.words = () => P.js(`window.__words.length = 0; window.dispatchEvent(new Event("resize")); __SC.redraw && __SC.redraw(); await new Promise(r => setTimeout(r, 400)); return window.__words.join(" | ");`);
  P.facts = () => P.js(`const S = __O.S, b = __SC.boundaryAt(__SC.time); return { dp: b.dp, bz: b.bz, assumed: !!b.dpAssumed, mms: __O.orbit.t.length > 200 ? S.mms.t.length : 0, form: S.mms.formation.t.length, themis: S.themis.length, fleet: S.fleet.length, sun: S.solar.fleet.map(f => f.name), kp: S.kp, kpSrc: S.kpSrc, al: S.al, time: __SC.time, epoch: S.epoch };`);
  /** The link behind the view's line: its words and where it stands beside them (null: not there). */
  P.link = () => P.js(`const e = document.querySelector(".hso-again"); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(), c = document.querySelector("#stage-body canvas").getBoundingClientRect(); return { say: e.textContent, x: r.x - c.x, y: r.y + r.height / 2 - c.y, w: r.width, h: r.height, right: c.right - r.right, seen: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e };`);
  P.till = (s) => P.until(`return __clock() >= ${s};`, 60e3);
  P.quiet = () => P.until(`return !Object.values(__O.S.waits).some(Boolean);`, 30e3);   // nothing is waited for any more: all has come or failed
  P.whole = (ms) => P.until(`const S = __O.S; return S.mms.t.length > 500 && __O.orbit.t.length > 200 && S.mms.formation.t.length > 20 && S.fleet.length > 5 && S.themis.length > 1 && !__SC.boundaryAt(__SC.time).dpAssumed && S.kpSrc === "OMNI2" && S.al === -600 && S.solar.fleet.length > 1 && (window.__clock ? +__clock().toFixed(1) : true);`, ms);
  /** Where two points of the figure are on the screen (18 R_E down the tail, and the Earth): the camera. */
  P.camera = () => P.js(`__SC.redraw(); await new Promise(r => setTimeout(r, 700)); const a = __places["magnetotail"], b = __places["0 R\u2091"]; return [a[0], a[1], b ? b[0] : null].map(v => v === null ? null : Math.round(v * 10) / 10);`);
  return P;
}

const checks = {};
// ───────────────────────── the page's own files ─────────────────────────
for (const [name, own] of Object.entries({ "stars.bin silent": { "stars.bin": "silent" }, "stars.bin missing": { "stars.bin": 404 }, "stars.bin a page": { "stars.bin": "html" }, "asi-sites.json silent": { "asi-sites.json": "silent" }, "asi-sites.json missing": { "asi-sites.json": 404 },
  "asi-sites.json a page": { "asi-sites.json": "html" }, "config.json silent": { "config.json": "silent" }, "config.json a page": { "config.json": "html" }, "the browser's store silent": { store: true } })) {
  checks[`own: ${name}`] = async (open) => {
    const P = await look(open, { own, hash: /asi/.test(name) ? "#rung=leo" : "#rung=mag" }), at = await P.ready();
    ok(at < 8, `${name}: the view opens (${at} s)`);
    const f = await P.until(`const S = __O.S; return S.mms.t.length > 500 && S.fleet.length > 5 && !__SC.boundaryAt(__SC.time).dpAssumed && { mms: S.mms.t.length };`, 20e3);
    ok(f, `${name}: MMS, the other craft and the wind are drawn`);
    if (/asi-sites.json (missing|a page)/.test(name)) {
      const L = await P.list(); ok(L["Sky cameras (list)"] === "error" && !("All-sky imager keograms (UCalgary)" in L), `${name}: the data list names it: ${JSON.stringify(L)}`);
      has(await P.words(), /The list of sky cameras did not load\./, `${name}: the LEO view says so`);
      const card = await P.js(`return document.querySelector("#stage").innerText.replace(/\\s+/g, " ");`);
      has(card, /UT · no list of cameras/, `${name}: and so does the Aurora card`); lacks(card, /no camera in service|not dark at any camera|loading the day/, `${name}: nothing is said of cameras nobody knows of`);
    } else lacks(await P.words(), /sky cameras did not load/, `${name}: nothing is said of the sky cameras`);
    ok(!P.errors.length, `${name}: no script error: ${P.errors[0]}`);
    await P.close();
  };
}
checks["own: late files join"] = async (open) => {
  const sky = `const c = document.querySelector("#stage-body canvas"), d = c.getContext("2d").getImageData(Math.round(c.width * 0.05), Math.round(c.height * 0.55), 300, 200).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 200) n++; return n;`;
  const P = await look(open, { own: { "stars.bin": 6000, "asi-sites.json": 6000 }, hash: "#rung=sun" }), at = await P.ready();
  ok(at < 5, `stars.bin and asi-sites.json 6 s late: the view opens before (${at} s)`);
  await wait(300); const before = await P.js(sky); ok(await P.js("return __O.S.stationsOn(Date.UTC(2015, 9, 16, 13, 7)).list.length") === 0, "without stations at first");
  await P.until("return __now() > 6", 12e3); let after = 0; for (let i = 0; i < 25 && !(after > before + 5); i++) { await wait(200); after = await P.js(sky); }
  ok(after > before + 5, `the stars join the sky: ${before}, then ${after} bright pixels`);
  ok(await P.js("return __O.S.stationsOn(Date.UTC(2015, 9, 16, 13, 7)).list.length") > 5, "and so do the stations");
  ok(!P.errors.length, `late files: no script error: ${P.errors[0]}`);
  await P.close();
};

// ───────────────────────── the view stands, whatever the archives do ─────────────────────────
const cda = (kind, url) => /cdaweb/.test(url), ssc = (kind, url) => /sscweb/.test(url), nasa = (k, u) => cda(k, u) || ssc(k, u), kinds = (...ks) => (k) => ks.includes(k);
const when = (is, how) => (kind, url) => (is(kind, url) ? how : null), BOTH = /The solar wind and some spacecraft positions have not come yet\. \| The boundaries are drawn for an assumed 2 nPa and Bz 0\.|The solar wind and some spacecraft positions have not come yet\. The boundaries are drawn for an assumed 2 nPa and Bz 0\./, SOME = /Some spacecraft positions have not come yet\./, WIND = /The solar wind has not come yet\. (\| )?The boundaries are drawn for an assumed 2 nPa and Bz 0\./;
const STANDS = {
  "CDAWeb silent": { rule: when(cda, "silent"), craft: 1, say: BOTH }, "SSCWeb silent": { rule: when(ssc, "silent"), mms: 1, wind: 1, say: SOME }, "both silent": { rule: when(nasa, "silent"), say: BOTH }, "both refusing": { rule: when(nasa, "refuse"), say: BOTH },
  "both answering 503": { rule: when(nasa, 503), say: BOTH }, "the solar wind stuck": { rule: when(kinds("WIND"), "silent"), craft: 1, mms: 1, say: WIND, not: /positions have not/ }, "AL stuck": { rule: when(kinds("AL"), "silent"), craft: 1, mms: 1, wind: 1, not: /not come yet|assumed/, kp: [5.67, "OMNI2"] },
  "Kp and AL stuck": { rule: when(kinds("KP", "AL"), "silent"), craft: 1, mms: 1, wind: 1, not: /not come yet|assumed/, kp: [5.7, "MEC"] }, "MMS4 stuck": { rule: when(kinds("MEC4"), "silent"), craft: 1, wind: 1, say: SOME, not: /solar wind/ },
  "Parker stuck": { rule: when(kinds("PSP"), "silent"), address: "app.html?t=2020-01-29T06:00:00Z", craft: 1, mms: 1, wind: 1, sun: "STEREO-A", not: /not come yet|assumed/ },
  "GOES-16 stuck": { rule: when(kinds("SSC:goes16"), "silent"), address: "app.html?t=2018-09-09T06:00:00Z", craft: 1, mms: 1, wind: 1, say: SOME, not: /solar wind/ }, "the present, SSCWeb silent": { rule: when(ssc, "silent"), address: "app.html?t=now", say: SOME },
};
for (const [name, c] of Object.entries(STANDS)) checks[`stands: ${name}`] = async (open) => {
  const P = await look(open, c), at = await P.ready();
  ok(at < 3, `${name}: the view stands within 3 s (${at} s)`);
  await P.until(`return __now() > ${c.kp || c.sun ? 5 : 2.5}`, 8e3); const f = await P.facts(), w = await P.words();
  ok(!!f.assumed === !c.wind, `${name}: the wind ${c.wind ? "is measured" : "is an assumed one"}: ${f.dp} nPa`); ok(!!c.mms === f.mms > 500, `${name}: ${c.mms ? "MMS is there" : "no MMS yet"} (${f.mms})`);
  ok(!!c.craft === f.fleet > 5 && !!c.craft === f.themis > 1, `${name}: the other craft are ${c.craft ? "there" : "not there yet"} (${f.fleet}, ${f.themis})`); ok(f.time === f.epoch || c.address === "app.html?t=now", `${name}: at its moment`);
  if (c.say) has(w, c.say, `${name}: the view says what has not come`); if (c.not) lacks(w, c.not, `${name}: and nothing else`);
  if (c.kp) ok(f.kp === c.kp[0] && f.kpSrc === c.kp[1], `${name}: Kp ${f.kp} from ${f.kpSrc}`); if (c.sun) ok(f.sun.includes(c.sun) && !f.sun.includes("Parker SP"), `${name}: the others near the Sun are there: ${f.sun}`);
  ok(!P.errors.length, `${name}: no script error: ${P.errors[0]}`); await P.close();
};
// ───────────────────────── what comes later is drawn in ─────────────────────────
const gate = () => { let go; const p = new Promise(r => { go = r; }); return { p, go }; };
const zoom = (P) => P.js(`const c = document.querySelector("#stage-body canvas"), r = c.getBoundingClientRect(); for (let i = 0; i < 4; i++) c.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, clientX: r.x + r.width * 0.6, clientY: r.y + r.height * 0.4, bubbles: true, cancelable: true })); return document.querySelector(".hso-zoom") ? 1 : 0;`);
checks["late: the solar wind"] = async (open) => {
  const g = gate(), P = await look(open, { rule: when(kinds("WIND"), g.p) }); await P.ready(); await wait(600);
  await zoom(P); const cam = await P.camera(), a = await P.facts(), region = () => P.js(`return Object.fromEntries(__SC.regionsAt(__SC.time).map(x => [x.name, x.region]));`), r0 = await region(); g.go();
  ok(await P.until("return !__SC.boundaryAt(__SC.time).dpAssumed", 1200), "the late wind is drawn within a second"); await wait(700);
  const b = await P.facts(), r1 = await region(), cam2 = await P.camera(), w = await P.words();
  ok(Math.abs(a.dp - 2) < 1e-9 && Math.abs(b.dp - 39.2) < 0.1 && b.bz === -20, `the boundaries go from 2 nPa to the storm's: ${a.dp}, ${b.dp} nPa, Bz ${b.bz}`); ok(a.time === b.time, "the time stays");
  ok(JSON.stringify(cam) === JSON.stringify(cam2), `and the camera: ${cam}, ${cam2}`); lacks(w, /not come yet|assumed/, "nothing is said any more"); ok(r0["MMS1–4"] !== r1["MMS1–4"], `MMS's region is the new boundaries': ${r0["MMS1–4"]}, ${r1["MMS1–4"]}`);
  ok(!P.errors.length, `the late wind: no script error: ${P.errors[0]}`); await P.close();
};
checks["late: the solar wind, with a card open"] = async (open) => {
  // (each of the three stands elsewhere by this wind than by the assumed one)
  for (const [name, label, kind] of [["MMS1–4", "MMS", "contextmenu"], ["MMS1–4", "MMS", "pointermove"], ["THEMIS-A", "THEMIS", "contextmenu"]]) {
    const what = `${name}, ${kind === "pointermove" ? "the card at its orbit" : "its card"}`, g = gate(), P = await look(open, { rule: when(kinds("WIND"), g.p) }); await P.ready(); await wait(600); await P.words();
    const card = `const c = document.querySelector("${kind === "pointermove" ? ".hso-card" : ".craft-card"}"); return c && !c.hidden ? c.innerText.replace(/\\n+/g, " / ") : "";`, region = (s) => (/(Dayside magnetosphere|Magnetosphere|Magnetosheath|Magnetopause|Solar wind|Bow shock|Magnetotail|Plasma sheet|Tail lobes?)/.exec(s) || [])[1];
    const open_ = await P.js(`const at = __places[${JSON.stringify(label)}], c = document.querySelector("#stage-body canvas"), r = c.getBoundingClientRect(), read = () => { ${card} };
      for (let d = 0; d < 40; d += 4) for (let k = 0; k < 12; k++) { const x = r.x + at[0] + d * Math.cos(k * Math.PI / 6), y = r.y + at[1] + d * Math.sin(k * Math.PI / 6); c.dispatchEvent(new PointerEvent("${kind}", { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerType: "mouse" })); const t = read(); if (t && (${kind === "pointermove"} || t.includes(${JSON.stringify(name)}))) return t; } return "";`);
    has(open_, /for an assumed 2 nPa and Bz 0/, `${what} is open, with the assumed wind named`);
    await P.js(`window.__said = []; const read = () => { ${card} }; window.addEventListener("hso-wind", () => { const from = performance.now(), f = () => { const t = read(); if (__said[__said.length - 1] !== t) __said.push(t); if (performance.now() - from < 1500) requestAnimationFrame(f); }; f(); }, { once: true });`);
    g.go(); await P.until("return !__SC.boundaryAt(__SC.time).dpAssumed", 3e3); await wait(1600);
    const said = await P.js("return __said;"), now = region(await P.js(card)), truth = (await P.js(`return Object.fromEntries(__SC.regionsAt(__SC.time).map(x => [x.name, x.region]));`))[name];
    ok(region(open_) !== truth, `${what}: the assumed wind had it elsewhere: ${region(open_)}, ${truth}`);
    // (the card over the orbit is of a point of the orbit beside the marker: it changes, and to what a card opened now says)
    const again = kind === "pointermove" ? region(await P.js(`const c = document.querySelector("#stage-body canvas"), r = c.getBoundingClientRect(), at = __places[${JSON.stringify(label)}], read = () => { ${card} }; c.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false })); for (let d = 0; d < 40; d += 4) for (let k = 0; k < 12; k++) { c.dispatchEvent(new PointerEvent("pointermove", { clientX: r.x + at[0] + d * Math.cos(k * Math.PI / 6), clientY: r.y + at[1] + d * Math.sin(k * Math.PI / 6), bubbles: true, pointerType: "mouse" })); const t = read(); if (t) return t; } return "";`)) : truth;
    ok(now === again, `${what}: a second after the wind it has the region of this wind, ${again}: ${now}`);
    const named = said.filter(t => t && !/assumed/.test(t)).map(region); ok(named.length && named.every(r => r === again), `${what}: and at no moment another without a word: ${JSON.stringify(said.map(t => [region(t), /assumed/.test(t)]))}`);
    ok(!P.errors.length, `${what}: no script error: ${P.errors[0]}`); await P.close();
  }
};
checks["late: the footprints' wind"] = async (open) => {
  const g = gate(), P = await look(open, { rule: when(kinds("WIND"), g.p), hash: "#rung=leo" }); await P.ready(); const feet = () => P.js("return (__SC.auroraInfo() || {}).feet;");
  await P.js(`document.querySelector("[data-model=t89]").click();`); await wait(700);
  const RESTS = "Footprints are drawn for spacecraft inside the magnetopause for an assumed 2 nPa and Bz 0."; const w = await P.words();
  has(w.replace(/ \| /g, " "), new RegExp(`The solar wind has not come yet\\. ${RESTS.replace(/\./g, "\\.")}`), "the LEO view says which wind the footprints are drawn for"); lacks(w, /The boundaries are drawn/, "and nothing of boundaries it does not draw");
  ok((await feet()).endsWith(` ${RESTS}`), `and so does the Aurora card: ${await feet()}`); g.go(); await P.until("return !__SC.boundaryAt(__SC.time).dpAssumed", 3e3); await wait(700);
  lacks(await P.words(), /Footprints|assumed/, "with the wind there it goes"); lacks(await feet(), /Footprints/, "from the card too"); ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
  // refused: the reason and the link. Without field lines there are no footprints, and nothing is said
  const Q = await look(open, { rule: when(kinds("WIND"), 404), hash: "#rung=leo", w: 390, h: 844 }); await Q.ready(); await Q.until("return !__O.S.waits.wind", 20e3); await Q.js(`document.querySelector("[data-model=off]").click();`); await wait(400);
  lacks(await Q.words(), /Footprints|solar wind/i, "field lines off: nothing is said"); await Q.js(`document.querySelector("[data-model=igrf]").click();`); await wait(700);
  has((await Q.words()).replace(/ \| /g, " "), /OMNI did not answer\. Footprints are drawn for spacecraft inside the magnetopause for an assumed 2 nPa and Bz 0\./, "refused: the reason, and what they are drawn for"); const l = await Q.link(); ok(l && l.right >= 0 && l.seen, `with the link, on a narrow screen too: ${JSON.stringify(l)}`);
  // the field lines themselves, in the Magnetosphere view: its line on the boundaries says it; with both of them off, a line of their own
  await Q.js(`document.querySelector("[data-rung=mag]").click();`); await wait(700); has((await Q.words()).replace(/ \| /g, " "), /OMNI did not answer\. The boundaries are drawn for an assumed 2 nPa and Bz 0\./, "the boundaries' line"); lacks(await Q.words(), /ield lines are drawn/, "and none of the field lines beside it");
  await Q.js(`for (const k of ["mp", "bs"]) document.querySelector("[data-view=" + k + "]").click();`); await wait(400); const m = (await Q.words()).replace(/ \| /g, " "), l2 = await Q.link();
  has(m, /OMNI did not answer\. Field lines are drawn for spacecraft inside the magnetopause for an assumed 2 nPa and Bz 0\./, "both boundaries off: what the field lines are drawn for"); lacks(m, /boundaries are drawn/, "and nothing of boundaries"); ok(l2 && l2.seen, `with the link: ${JSON.stringify(l2)}`);
  await Q.js(`document.querySelector("[data-model=off]").click();`); await wait(400); lacks(await Q.words(), /drawn for|OMNI did not/, "without them nothing is said"); ok(!Q.errors.length, `no script error: ${Q.errors[0]}`); await Q.close();
};
checks["late: a craft near the Sun"] = async (open) => {
  const S_ = await look(open, { rule: when(kinds("PSP"), "silent"), address: "app.html?t=2020-01-29T06:00:00Z", hash: "#rung=sun" }); await S_.ready(); await wait(600); has(await S_.words(), SOME, "Parker awaited: the Sun's view says so"); await S_.close();
  let well = false;
  const R = await look(open, { rule: (k) => (!well && /^(PSP|SOLO)$/.test(k) ? 503 : null), address: "app.html?t=2020-01-29T06:00:00Z", hash: "#rung=sun" }); await R.ready(); await R.until("return !__O.S.waits.sun", 20e3); await wait(300);
  has(await R.words(), /Some spacecraft positions are missing: CDAWeb did not send them\./, "Parker refused: the Sun's view says so"); const l = await R.link(); ok(l && l.seen, `with the link: ${JSON.stringify(l)}`); lacks((await R.facts()).sun.join(), /Parker/, "and Parker is not drawn");
  well = true; await R.click(".hso-again"); ok(await R.until(`return __O.S.solar.fleet.some(f => f.name === "Parker SP");`, 8e3), "asked again, it is there"); await wait(300); lacks(await R.words(), /missing|not come/, "and the line goes"); ok(await R.link() === null, "with the link"); ok(!R.errors.length, `no script error: ${R.errors[0]}`); await R.close();
  for (const [w, h] of [[390, 844], [760, 800]]) {          // (the cards are as wide as a phone)
    const Q = await look(open, { rule: when(kinds("PSP", "SOLO"), 503), address: "app.html?t=2020-01-29T06:00:00Z", hash: "#rung=sun", w, h }); await Q.ready(); await Q.until("return !__O.S.waits.sun", 20e3); await wait(300); await Q.js("window.__places = {};"); await Q.words(); const at = await Q.link();
    const free = await Q.js(`const c = document.querySelector("#stage-body canvas").getBoundingClientRect(), rows = Object.entries(__places).filter(([s, p]) => p[0] === 56 && s.length > 4).map(([s, p]) => [s, p[1] + c.y]); return [rows.map(r => r[0]).join(" "), rows.every(([s, y]) => [70, 200].every(x => !document.elementFromPoint(c.x + x, y).closest(".hs-card, .hso-head button")))];`);
    ok(at && at.seen && at.right >= 0 && /^CMEs: DONKI unreachable Some spacecraft positions are missing: CDAWeb did not send them\.$/.test(free[0]) && free[1], `${w} px wide: nothing lies over the two lines and the link: ${JSON.stringify([at, free])}`); await Q.close();
  }
  const N = await look(open, { rule: (k) => (/^(PSP|SOLO|STA)$/.test(k) ? { empty: true } : null), address: "app.html?t=2020-01-29T06:00:00Z", hash: "#rung=sun" }); await N.ready(); await N.until("return !__O.S.waits.sun", 20e3); await wait(300); lacks(await N.words(), /missing|not come yet/, "an archive without positions: nothing is missing"); await N.close();
};
checks["late: NOAA's wind of the present"] = async (open) => {
  const g = gate(), P = await look(open, { address: "app.html?t=now", hash: "#rung=mag", rule: (k, u) => (/swpc|noaa/.test(u) ? "silent" : null) }); await P.ready(); await wait(500);
  has(await P.words(), /NOAA's solar wind has not come yet\. The boundaries are drawn for 2 nPa and Bz 0\./, "NOAA silent: the view says what the boundaries are drawn for"); ok(!P.errors.length, `no script error: ${P.errors[0]}`); g.go(); await P.close();
};
checks["late: Kp and AL"] = async (open) => {
  const g = gate(), P = await look(open, { rule: (k) => (["KP", "AL"].includes(k) ? g.p : k === "MEC1" ? "silent" : null), hash: "#rung=leo" }); await P.ready(); await P.js(`document.querySelector("[data-model=t89]").click();`); await wait(900);
  has(await P.words(), /The Kp and AL of this time have not come yet\. (\| )?The oval is drawn for an assumed Kp of 2\./, "the LEO view says what the oval is drawn for");
  const see = () => P.js(`const a = __SC.auroraInfo(); return { oval: a.oval, feet: a.feet, cap: document.querySelector(".hv-model-cap").textContent, kp: __SC.kp };`), a = await see(); g.go(); await wait(1200); const b = await see();
  has(a.oval, /assumed Kp 2\.0/, "the oval's caption before"); has(a.feet, /T89, assumed Kp 2\.0/, "the feet's"); has(a.cap, /at an assumed Kp of 2\.0\. The Kp of this time has not come yet\.$/, "the View panel's"); has(b.cap, /for Kp 5\.7 at 13:07 UTC\.$/, "the View panel's after"); has(b.oval, /AL −600 nT/, "the oval's after"); has(b.feet, /T89, Kp 5\.7 at 13:07 UTC/, "the feet's"); ok(b.kp === 5.67, `one Kp for all: ${b.kp}`);
  lacks(await P.words(), /oval is drawn for/, "the line goes"); ok(!P.errors.length, `late Kp: no script error: ${P.errors[0]}`); await P.close();
};
for (const touched of [false, true]) checks[`late: MMS${touched ? ", after a zoom" : ""}`] = async (open) => {
  const g = gate(), P = await look(open, { rule: (k) => (/^MEC/.test(k) ? g.p : null) }); await P.ready(); await wait(600); if (touched) await zoom(P);
  const cam = await P.camera(), a = await P.facts(), geo = await P.js("return __O.S.frames.geo[60];"); lacks(await P.words(), /MMS1–4|\bMMS\b/, "no MMS is drawn before");
  await P.js(`window.__scales = []; const f = () => { const p = __places["magnetotail"]; if (p) __scales.push(Math.round(p[0])); if (__scales.length < 90) requestAnimationFrame(f); }; f();`); g.go();
  ok(await P.until("return __O.S.mms.t.length > 500", 3e3), "MMS's orbit comes"); const cam2 = await P.camera(), b = await P.facts(), steps = await P.js("return [...new Set(__scales)].length;");
  ok(b.form > 20, `and its formation (${b.form})`); if (!touched) has(await P.words(), /MMS/, "MMS is drawn"); ok(a.time === b.time, "the time stays"); ok(await P.js("return __O.orbit.t.length > 200;"), "the marker has its orbit");
  const g2 = await P.js("return __O.S.frames.geo[60];"), d = Math.max(...geo.map((v, i) => Math.abs(v - g2[i]))); ok(d > 0 && d < 0.02, `MEC's frames take the place of the computed ones, ${d} apart`);
  if (touched) ok(JSON.stringify(cam) === JSON.stringify(cam2), `a visitor's own framing stays: ${cam}, ${cam2}`);
  else { ok(cam[2] !== null && Math.abs(cam2[0] - cam[0]) > 2 || Math.abs(cam2[1] - cam[1]) > 2, `the view widens to it: ${cam}, ${cam2}`); ok(steps > 5, `eased, not in one step (${steps})`); }
  ok(!P.errors.length, `late MMS: no script error: ${P.errors[0]}`); await P.close();
};
// One of MMS's four requests is silent while CDAWeb answers the others: it is given up after 190 s, and MMS is not kept off the view for that long (issue 26)
const COUNT = (P, is) => P.asked.filter(x => is.test(x.kind)).length, SSC1 = /^SSC:mms1/, MMS_LIST = ["MMS ephemeris (MEC)", "MMS2–4 positions (MEC)", "MMS positions (SSCWeb) and computed frames"];
const DRAWN = "const S = __O.S; return S.mms.t.length > 500 && __O.orbit.t.length > 200 && +__clock().toFixed(1);", WHOLE = "return __O.S.mms.formation.t.length > 20 && +__clock().toFixed(1);", listed = async (P) => { const L = await P.list(); return MMS_LIST.map(k => L[k]); };
checks["one silent: MMS4"] = async (open) => {
  const g = gate(), P = await look(open, { rule: when(kinds("MEC4"), g.p), fast: 5 }); await P.ready(); const at = await P.until(DRAWN, 6e3); await wait(200); const f = await P.facts();
  ok(at >= 5 && at < 9, `MMS1 is drawn 5 s after the request (${at} s)`); ok(f.form === 0, `without a formation (${f.form})`); has(await P.words(), SOME, "the view says that some are awaited"); same(await listed(P), ["ok", "loading", undefined], "and so does the data list");
  await P.till(28); same([COUNT(P, SSC1), await listed(P)], [0, ["ok", "loading", undefined]], "SSCWeb is not asked for MMS"); const n = COUNT(P, /^MEC[123]/); g.go(); ok(await P.until(WHOLE, 5e3), "MMS4 comes: the formation is drawn"); await wait(300);
  lacks(await P.words(), /not come|missing/, "nothing is said any more"); same([await listed(P), COUNT(P, /^MEC[123]/) - n], [["ok", "ok", undefined], 0], "the data list, and nothing asked for twice"); ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};
checks["one silent: MMS1"] = async (open) => {
  const g = gate(), P = await look(open, { rule: when(kinds("MEC1"), g.p), fast: 5 }); await P.ready(); await P.till(17); same([COUNT(P, SSC1), await P.js("return __O.S.mms.t.length;")], [0, 0], "SSCWeb is not asked at once"); has(await P.words(), SOME, "MMS is awaited");
  const at = await P.until("return __O.S.mms.t.length > 300 && +__clock().toFixed(1);", 6e3); await wait(200); ok(at >= 20 && at < 26, `after 20 s it is, and MMS is drawn (${at} s)`); ok((await P.facts()).form > 20, "with its formation");
  lacks(await P.words(), /not come|missing/, "no position is missing on the view"); same(await listed(P), ["loading", "ok", "ok"], "MEC is still loading in the data list"); same(await P.js("return [__O.S.waits.mms, __O.S.waits.better];"), [0, 1], "and awaited");
  const n = COUNT(P, /^MEC/), geo = () => P.js("return __O.S.frames.geo[60];"), a = await geo(); g.go(); ok(await P.until(DRAWN, 5e3), "MEC's positions take their place"); await wait(300); const b = await geo();
  ok(a.some((v, i) => v !== b[i]), "with MEC's frames"); ok((await P.facts()).form > 20, "and the formation"); same([await listed(P), await P.js("return [__O.S.waits.mms, __O.S.waits.better];")], [["ok", "ok", "ok"], [0, 0]], "nothing is awaited any more");
  await P.till(110); same([COUNT(P, SSC1), COUNT(P, /^MEC[234]/), COUNT(P, /^MEC1/)], [1, 3, 4], "each was asked for once"); ok(n <= 7 && !P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};
checks["one silent: MMS1, and SSCWeb refuses"] = async (open) => {
  const g = gate(), P = await look(open, { rule: (k) => (k === "MEC1" ? g.p : SSC1.test(k) ? 403 : null), fast: 5 }); await P.ready(); await P.till(26);
  has(await P.words(), SOME, "MMS is still awaited"); same([(await listed(P))[2], COUNT(P, SSC1)], ["error", 1], "SSCWeb's refusal is in the data list"); g.go(); ok(await P.until(WHOLE, 5e3), "MEC comes: MMS is drawn"); await wait(300);
  same([await listed(P), COUNT(P, SSC1)], [["ok", "ok", undefined], 1], "SSCWeb is needed no more, and its line goes"); lacks(await P.words(), /not come|missing/, "nor is anything said"); ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};
checks["one silent: MMS1, and MMS4 for longer"] = async (open) => {
  // (the formation is there by then: a part of MEC's would take it away again)
  const g = gate(), h = gate(), P = await look(open, { rule: (k) => (k === "MEC1" ? g.p : k === "MEC4" ? h.p : null), fast: 5 }), of = async () => [await listed(P), await P.js("return [__O.S.mms.t.length > 300, __O.S.mms.formation.t.length > 20, __O.S.waits.mms, __O.S.waits.better];"), COUNT(P, SSC1)];
  await P.ready(); await P.till(25); same(await of(), [["loading", "loading", "ok"], [true, true, 0, 1], 1], "SSCWeb's positions are drawn"); g.go(); await P.till(32);
  same(await of(), [["ok", "loading", "ok"], [true, true, 0, 1], 1], "MMS1 comes: they stay, with the formation"); lacks(await P.words(), /not come|missing/, "and nothing is said to be missing"); h.go(); ok(await P.until(DRAWN, 5e3), "MMS4 comes: MEC's are drawn"); await wait(300);
  same(await of(), [["ok", "ok", "ok"], [true, true, 0, 0], 1], "whole, and nothing is awaited any more"); ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};
checks["one silent: MMS4, and MMS1 broke off"] = async (open) => {
  const P = await look(open, { rule: (k) => (k === "MEC1" ? { cut: "2015-10-16T14:00" } : k === "MEC4" ? "silent" : null), fast: 5 }), n = () => P.js("return [__O.S.mms.t.length, __O.S.mms.formation.t.length];");
  await P.ready(); await P.till(12); const a = await n(); ok(a[0] > 0 && a[0] < 100 && !a[1], `MMS1 is drawn as far as it goes (${a})`); has(await P.words(), SOME, "the view says that some are awaited");
  await P.till(26); const b = await n(); ok(b[0] > 300 && b[1] > 20, `after 20 s SSCWeb's positions are, over the whole time bar (${b})`); same([COUNT(P, SSC1), (await listed(P)).slice(1)], [1, ["loading", "ok"]], "asked for once"); lacks(await P.words(), /not come|missing/, "nothing is missing on the view");
  ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};
checks["one silent: MMS1 to the end"] = async (open) => {
  // (given up at some 190 s. SSCWeb's positions stay, and it is not asked for them a second time; MEC's have their second round a minute later)
  const P = await look(open, { rule: when(kinds("MEC1"), "silent"), fast: 20 }); await P.ready(); await P.till(24); ok(await P.js("return __O.S.mms.t.length > 300;"), "SSCWeb's positions are drawn"); await P.till(210);
  const f = await P.facts(), S = await P.js("return [__O.S.mms.t.length > 300, __O.S.waits.mms];"); same([S, f.form > 20, COUNT(P, SSC1)], [[true, 0], true, 1], "they stay, asked for once"); lacks(await P.words(), /MMS's positions are missing/, "and nothing is said to be missing");
  ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};
checks["late: the rest of a wind that broke off"] = async (open) => {
  // (the first answer stops at 14:00, inside a row; the request for what follows is held for a while)
  const g = gate(), P = await look(open, { rule: (k, url) => (k !== "WIND" ? null : /time\.min=2015-10-16T10:06:00Z/.test(url) ? { cut: "2015-10-16T14:00" } : g.p) }), at = await P.ready(); ok(at < 3, `a wind that broke off: the view stands (${at} s)`);
  ok(await P.until("return !__SC.boundaryAt(__SC.time).dpAssumed", 3e3), "what came of it is drawn while the rest is asked for"); await P.js(`__SC.setTime(__SC.time + 95 * 60);`);
  has(await P.words(), /The rest of OMNI's HRO2 has not come yet\./, "at 14:42 the view says that more is to come"); g.go(); await wait(1200);
  ok(!(await P.facts()).assumed, "and it is mended when it has"); lacks(await P.words(), /OMNI/, "with nothing left to say"); await P.close();
};
checks["late: OMNI's HRO before its HRO2"] = async (open) => {
  const from = async (hro, hro2) => { const P = await look(open, { rule: (k, u) => (k !== "WIND" ? null : wait(/HRO2/.test(u) ? hro2 : hro)), more: `window.__from = []; window.addEventListener("hso-wind", () => { const w = window.__O && __O.omni; if (w && w.plasma) __from.push(w.plasma.length ? w.plasma[0] : 0); });` }); await P.ready(); await wait(3600); const r = await P.js("return __from.filter((x, i, a) => x && x !== a[i - 1]);"); await P.close(); return r; };
  same([await from(2200, 2450), await from(2000, 3200), await from(2450, 2200)], [[2], [1, 2], [2]], "a little before: drawn once, from HRO2. Longer: from HRO, and then from HRO2. After it: from HRO2 at once");
};
checks["well: the first picture has all that is near the Earth"] = async (open) => {
  const P = await look(open, {}), at = await P.ready(); ok(at < 2.5, `archives that answer well: the view stands at ${at} s`); await wait(200);
  const f = await P.facts(), cam = await P.camera(); ok(f.mms > 500 && f.fleet > 5 && f.themis > 1 && !f.assumed && f.kpSrc === "MEC", `with all that is near the Earth: ${JSON.stringify(f)}`);
  await P.until("return __now() > 5.2", 8e3); const g = await P.facts(); ok(g.kpSrc === "OMNI2" && g.al === -600 && g.sun.length >= 2 && g.mms === f.mms && g.fleet === f.fleet && g.dp === f.dp, `the rest after it: ${JSON.stringify(g)}`);
  const late = await P.js(`const r = __at["hso-ready"][0]; return ["hso-fleet", "hso-wind"].flatMap(k => (__at[k] || []).filter(t => t > r + 3));`); ok(!late.length, `within three seconds: ${late}`);
  await wait(300); ok(JSON.stringify(await P.camera()) === JSON.stringify(cam), "and nothing moves"); lacks(await P.words(), /not come yet|did not|assumed/, "nothing is said to be missing"); await P.close();
};checks["well: MMS a moment after the rest"] = async (open) => {
  // (its orbit frames the Magnetosphere view: the view waits up to half a second for it where the archives answer, and does not open to widen at once)
  const g = gate(), P = await look(open, { rule: (k) => (/^MEC/.test(k) ? g.p : null) }); await P.until("return __now() > 1.62", 5e3); g.go(); const at = await P.ready();
  ok(at > 1.6 && at < 2.3 && await P.js("return __O.S.mms.t.length > 500;"), `MMS at 1.7 s: the first picture, at ${at} s, has it`); await wait(300); ok(await P.js("return __O.orbit.t.length > 200;"), "with its marker's orbit"); has(await P.words(), /(^|\| )MMS1? \|.*km sep/, "it and its formation are drawn"); const cam = await P.camera(); await wait(800); ok(JSON.stringify(await P.camera()) === JSON.stringify(cam), "and nothing moves"); await P.close();
};
const CARDS = `window.__cards = []; new MutationObserver(() => { const c = document.querySelector(".ld-card"), s = c && c.textContent.replace(/\\s+/g, " "); if (s && __cards[__cards.length - 1] !== s) __cards.push(s); }).observe(document, { childList: true, subtree: true });`;
checks["well: the list of sources only on a slow page"] = async (open) => {
  const quick = await look(open, { more: CARDS }), stuck = await look(open, { more: CARDS, rule: when(nasa, "silent") }), slow = await look(open, { more: `${CARDS} { const p = performance.now.bind(performance); performance.now = () => p() + 2500; }`, rule: when(ssc, "silent") });
  for (const [P, what] of [[quick, "archives that answer well"], [stuck, "silent ones"]]) { await P.ready(); await wait(400); ok(!(await P.js("return __cards.length;")), `${what}: the list of sources is not shown for a moment and gone`); await P.close(); }
  await slow.ready(); const said = await slow.js("return __cards;"); ok(said.length > 0, "a page that began 2.5 s late shows it"); has(said[said.length - 1], /^Fetching ?Requesting data from the following sources: \d+ of 1\d finished.*The view opens in a moment\. What comes later is added\.$/, "with what became of each"); ok(await slow.js("return !document.querySelector('.ld-card') || !document.querySelector('.ld-card').offsetParent;"), "until the view stands"); await slow.close();
};

// ───────────────────────── asked again ─────────────────────────
const NOTHING = /No solar wind and no spacecraft positions: NASA's archives did not send them\. (\| )?The boundaries are drawn for an assumed 2 nPa and Bz 0\./, FAILED = (L) => Object.entries(L).filter(([k, x]) => !/UCalgary/.test(k) && (x === "error" || x === "short")).length;   // (UCalgary's hosts are refused here)
checks["again: by itself, a minute after"] = async (open) => {
  let well = false; const P = await look(open, { rule: (k, u) => (nasa(k, u) && !well ? "silent" : null), fast: 10 }); await P.ready(); await P.till(40); await P.quiet();
  has(await P.words(), NOTHING, "both archives silent for 45 s: the view says so"); const l = await P.link(); ok(l && l.say === "Ask again" && l.seen && l.h >= 24, `with a link: ${JSON.stringify(l)}`); ok(FAILED(await P.list()) > 8, "and the data list");
  well = true; const n = P.asked.length, at = await P.whole(30e3); ok(at >= 80 && at < 100, `well again at 45 s: the view is whole at ${at} s, without a click`); await wait(300);
  lacks(await P.words(), /did not|not come|assumed/, "its line goes"); ok(await P.link() === null, "with the link"); ok(FAILED(await P.list()) === 0, `and "failed" in the data list: ${JSON.stringify(await P.list())}`);
  const m = P.asked.filter(x => nasa(x.kind, x.url)).length; await P.till(190); ok(m > n && P.asked.filter(x => nasa(x.kind, x.url)).length === m, "after that nothing more is asked"); ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};
checks["again: with a click"] = async (open) => {
  let well = false; const P = await look(open, { rule: (k, u) => (nasa(k, u) && !well ? "refuse" : null), fast: 10, w: 390, h: 844 }); await P.ready(); await P.till(80); await P.until(`const e = document.querySelector(".hso-again"); return e && !e.hidden && !Object.values(__O.S.waits).some(Boolean);`, 10e3);   // (the page's own second round, from 71 s on, hides the link while it asks; a click before its end leaves what is still asked for)
  const l = await P.link(); ok(l && l.right >= 0 && l.seen, `on a narrow screen the link has its place: ${JSON.stringify(l)}`);
  well = true; await P.click(".hso-again"); const from = Date.now(), at = await P.whole(5e3); ok(at, `after a click the view is whole within 5 s (${(Date.now() - from) / 1000} s)`); await wait(300); ok(await P.link() === null, "and the link goes");
  const n = P.asked.filter(x => nasa(x.kind, x.url)).length; await P.till(210); ok(P.asked.filter(x => nasa(x.kind, x.url)).length === n, "the page does not ask by itself after that"); await P.close();
};
checks["again: one more round, and only while the page is looked at"] = async (open) => {
  const P = await look(open, { rule: when(nasa, "silent"), fast: 40 }), n = () => P.asked.filter(x => nasa(x.kind, x.url)).length, wind = () => P.asked.filter(x => x.kind === "WIND").length; await P.ready(); await P.till(40); await P.quiet(); await P.js(`__see("hidden");`); const a = n(), w = wind();
  await P.till(160); ok(n() === a, `a hidden page asks for nothing more (${n() - a})`); await P.js(`__see("visible");`); await P.until("return __O.S.waits.wind > 0", 2e3); await wait(300); ok(n() > a && wind() === w + 2, "looked at again, it asks once for each of the two");
  await P.till(420); const b = n(); has(await P.words(), NOTHING, "that failed too: the line stays"); ok(await P.link() !== null, "with its link"); await P.till(700); ok(n() === b, `and the page does not ask a third time (${n() - b})`); await P.close();
};
checks["again: not for what an archive has no data of"] = async (open) => {
  const none = { WIND: 1, KP: 1, AL: 1 }, P = await look(open, { rule: (k) => (none[k] ? { empty: true } : null), fast: 20 }); await P.ready(); await P.till(6); const w = await P.words(), n = P.asked.length;
  has(w, /OMNI has no data here\. (\| )?The boundaries are drawn for an assumed 2 nPa and Bz 0\./, "OMNI has no data: the view says so"); ok(await P.link() === null, "without a link"); await P.till(150); ok(P.asked.filter(x => none[x.kind]).length === P.asked.slice(0, n).filter(x => none[x.kind]).length, "and it is not asked again"); await P.close();
};
checks["again: what is missing, and no more"] = async (open) => {
  // MMS3 and THEMIS's list refused, the wind cut at 14:00 with its rest refused; then well
  let well = false; const bad = (k, u) => k === "MEC3" || /^SSC:themisa/.test(k) ? "refuse" : k !== "WIND" ? null : /time\.min=2015-10-16T10:06:00Z/.test(u) ? { cut: "2015-10-16T14:00" } : "refuse";
  const P = await look(open, { rule: (k, u) => (well ? null : bad(k, u)), fast: 10 }); await P.ready(); await P.till(35); ok(await P.js("return __O.S.mms.t.length > 500 && !__SC.boundaryAt(__SC.time).dpAssumed;"), "what came is drawn"); has(await P.words(), /Some spacecraft positions are missing: NASA's SSCWeb did not send them\./, "the view names what did not");
  await P.js("__SC.setTime(__SC.time + 95 * 60);"); has(await P.words(), /OMNI's HRO2 answer stops at 13:59\./, "at 14:42 also where the wind stops"); well = true; const n = P.asked.length; await P.click(".hso-again"); ok(await P.whole(5e3), "asked again, all of it is there"); await wait(300);
  const again = P.asked.slice(n).filter(x => nasa(x.kind, x.url)).map(x => `${x.kind}${x.kind === "WIND" ? ` ${/time\.min=([^&]+)/.exec(x.url)[1]}` : ""}`); ok(again.length === 4 && again.includes("MEC3") && again.some(x => /^SSC:themisa/.test(x)) && again.filter(x => /^WIND 2015-10-16T(13:59|14:00)/.test(x)).length === 2, `only these were asked for: ${again}`);
  lacks(await P.words(), /stops|missing|not/, "nothing is said to be missing"); ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};
checks["again: on the LEO view"] = async (open) => {
  let well = false; const own = { "asi-sites.json": 404 }, P = await look(open, { own, rule: (k) => (!well && /^(KP|AL|MEC1)$/.test(k) ? 503 : null), hash: "#rung=leo", fast: 10 }); await P.ready(); await P.until("return HSO_SOURCE.tasks().some(x => /^Kp/.test(x[0]) && x[1] === 'error')", 20e3);
  has(await P.words(), /No Kp or AL: OMNI did not send them\. (\| )?The oval is drawn for an assumed Kp of 2\./, "the LEO view says that OMNI did not send them"); await P.js(`document.querySelector("[data-model=t89]").click();`); has(await P.js(`return document.querySelector(".hv-model-cap").textContent;`), /at an assumed Kp of 2\.0\. OMNI did not send it\.$/, "and so does the View panel"); const l = await P.link(); ok(l && l.seen, `with the link: ${JSON.stringify(l)}`); well = true; await P.js("window.__own({});"); await P.click(".hso-again");
  ok(await P.until(`return __O.S.kp === 5.67 && __O.S.al === -600 && __O.S.lacks().cameras === "";`, 8e3), "asked again: Kp, AL and the list of cameras are there"); await wait(300); lacks(await P.words(), /did not/, "and both lines go"); ok(await P.link() === null, "with the link"); await P.close();
};
checks["again: a click drops what hangs"] = async (open) => {
  // (MEC has nothing, so SSCWeb is asked for MMS, and sits on it. The wind and the other craft are refused)
  let well = false; const P = await look(open, { rule: (k) => (/^MEC/.test(k) ? { empty: true } : well ? null : /^SSC:mms1/.test(k) ? "silent" : /^SSC:|^WIND/.test(k) ? 403 : null), fast: 10 }); await P.ready(); await P.till(12); const n = P.asked.length; ok(await P.js("return __O.S.waits.mms === 1;"), "MMS is awaited"); ok(await P.link() !== null, "and the others can be asked for again");
  well = true; await P.click(".hso-again"); const at = await P.until("return __O.S.mms.t.length > 300 && __O.S.fleet.length > 5 && +__clock().toFixed(1);", 6e3); ok(at && at < 30, `asked again, all of it is there, MMS too (${at} s)`); ok(P.asked.slice(n).filter(x => /^SSC:mms1/.test(x.kind)).length === 1, "with one more request for MMS"); ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};
checks["again: a click while MEC is asked for the second time"] = async (open) => {
  // MEC refused at first, so SSCWeb's positions of MMS stand in. The second round's request is under way when "Ask again" is clicked, and fails after it
  let round = 1, fail; const held = new Promise(r => { fail = () => { round = 3; r(403); }; });
  const P = await look(open, { rule: (k) => (k === "WIND" ? 403 : k !== "MEC1" || round === 3 ? null : round === 1 ? 403 : held), fast: 10 }), mec = () => Math.max(0, ...P.asked.filter(x => x.kind === "MEC1").map(x => x.n)); await P.ready(); await P.till(20);
  // (rounds are counted by the address asked for most often: the last part of the orbit is not asked for once the first was refused in time)
  const once = mec(); round = 2; for (let i = 0; i < 1200 && mec() < 2 * once; i++) await wait(10); ok(mec() === 2 * once && await P.js("return __O.S.waits.better === 1;"), "the second round is under way, with SSCWeb's positions on the view"); await P.words(); ok(await P.link() !== null, "and the link is there, for the wind");
  await P.click(".hso-again"); await wait(200); ok(mec() === 2 * once, "a click does not ask twice at the same time"); fail(); ok(await P.until(`return HSO_SOURCE.tasks().some(x => x[0] === "MMS ephemeris (MEC)" && x[1] === "ok");`, 4e3), "once that request has failed MEC is asked again, and is there");
  await wait(1500); ok(mec() === 3 * once, `with one more round of requests (${mec()} rounds)`); ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};
checks["HTTP 404 for one of MMS and for one GOES"] = async (open) => {
  // The page that the server sends is no word of HAPI's: MMS3's positions are missing, and asked for once more. SSCWeb's says that it does not know the craft
  const look2 = (rule) => look(open, { rule, address: "app.html?t=2019-10-16T13:07:00Z", fast: 20 }), n = (P, k) => P.asked.filter(x => x.kind === k).length, GOES = "GOES-17 position (SSCWeb)";
  const P = await look2((k) => (k === "MEC3" || k === "SSC:goes17" ? 404 : null)); await P.ready(); await P.till(20); has(await P.words(), /Some of MMS's positions are missing: CDAWeb did not send all of them\./, "MMS3: the view says so"); ok(await P.link() !== null, "with the link");
  let L = await P.list(); same([L["MMS2–4 positions (MEC)"], L[GOES], L["Fleet: GOES-16 to 19"]], ["error", "none", "ok"], "the data list"); await P.till(110); same([n(P, "MEC3"), n(P, "SSC:goes17")], [2, 1], "a minute later MMS3 is asked for once more, GOES-17 is not"); ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
  const Q = await look2((k) => (k === "MEC3" ? { empty: true } : null)); await Q.ready(); await Q.till(20); lacks(await Q.words(), /missing/, "where CDAWeb says that it has no data of MMS3, nothing is said to be missing"); L = await Q.list(); same([L["MMS2–4 positions (MEC)"], L[GOES]], ["none", undefined], "and the list says so"); await Q.close();
};
checks["a window of the address, the view's positions silent"] = async (open) => {
  const P = await look(open, { rule: (k) => (/^MEC|^(STA|SOLO|PSP)$|^SSC:/.test(k) ? "silent" : null), address: `${ADDRESS}&solo=omni`, hash: "" }); await P.until("return window.__at && window.__now && __now() > 2.5", 20e3);
  const l = await P.list(); same([l["OMNI window"], P.asked.filter(x => x.kind === "WIND").length], ["ok", 2], "the OMNI window has its data, from the view's two requests"); await P.close();
};
checks["on a phone the CMEs card leaves the L1 view's lines free"] = async (open) => {
  const P = await look(open, { rule: when(nasa, "silent"), hash: "#rung=l1", w: 390, h: 844 }); await P.ready(); await wait(600); await P.words();
  const d = await P.js(`const c = document.querySelector("#stage-body canvas").getBoundingClientRect(), k = [...document.querySelectorAll(".hs-card")].find(e => e.offsetParent).getBoundingClientRect(), y = Object.entries(__places).filter(([s, p]) => p[0] === 56 && s.length > 12).map(([, p]) => p[1] + c.y); return { rows: y.length, top: Math.min(...y), card: k.bottom };`);
  ok(d.rows > 1 && d.top - 5 >= d.card, `${d.rows} rows from ${d.top}, the card down to ${d.card}`); await P.close();
};
checks["again: an archive that takes 25 s for each answer"] = async (open) => {
  const P = await look(open, { rule: (k, u) => (ssc(k, u) ? wait(2500) : null), fast: 10 }); await P.ready(); await P.till(30); has(await P.words(), /No spacecraft positions|Some spacecraft positions are missing/, "taken for silent at first"); const at = await P.whole(20e3); ok(at > 80, `its answers are used in the second round (${at} s)`); await P.close();
};
checks["again: the present"] = async (open) => {
  let well = false; const P = await look(open, { rule: (k, u) => (ssc(k, u) && !well ? "silent" : null), address: "app.html?t=now", fast: 10 }); await P.ready(); await P.till(45); ok(await P.link() !== null, "SSCWeb silent at the present: the link is there"); well = true;
  ok(await P.until("return __O.S.fleet.length > 5 && __O.S.mms.t.length > 0;", 20e3), "and the craft come by themselves"); ok(!P.errors.length, `no script error: ${P.errors[0]}`); await P.close();
};

const only = process.argv[2], names = Object.keys(checks).filter(n => !only || n.includes(only));
(async () => {
  const began = Date.now(), line = names.slice(), parts = {};   // five tabs side by side
  for (let i = 0; i < Math.min(5, names.length); i++) parts[i] = async (open) => { for (let n; (n = line.shift());) await checks[n](open).catch((e) => ok(false, `${n}: ${String(e && e.stack || e).slice(0, 300)}`)); };
  await run(parts, (n, e) => ok(false, `${n}: ${e.message}`), 240e3);
  console.log(`${passes} checks passed, ${fails} failed (${Math.round((Date.now() - began) / 1000)} s)`);
  process.exit(fails ? 1 : 0);
})();

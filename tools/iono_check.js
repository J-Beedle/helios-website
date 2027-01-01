/* The ionosphere on the LEO view (js/iono-data.js, js/iono-gl.js, js/iono-layer.js, js/iono-card.js): its numbers without a browser, then the page itself with the files that NOAA sent on
 * 2026-12-31 (tools/iono_fixture.js) on a clock of its own.
 *
 *   node tools/iono_check.js [a part's name | numbers]        about a minute; needs Chrome for the page (else it says so and passes that half). No request leaves this computer.
 *                                                             SHOTS=<folder> also writes pictures.
 *   IONO_FILE=<a whole GloTEC map as NOAA sent it>            also compares the reader with every cell of that file.
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait, TOP } = require("./page.js"), { stage, plan } = require("./now_page_check.js"), F = require("./iono_fixture.js");
const D = require("../js/iono-data.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const near = (a, b, e, what) => ok(Math.abs(a - b) <= e, `${what}: ${a}, expected ${b} ± ${e}`);
const has = (s, re, what) => ok(re.test(s || ""), `${what}: ${JSON.stringify(s)} lacks ${re}`);
const read = (f) => fs.readFileSync(path.join(TOP, f), "utf8"), MIN = 60e3, NEWEST = Date.UTC(2026, 11, 31, 7, 55), START = Date.UTC(2026, 11, 31, 8, 20);

/** Ten places in NOAA's file of 07:55 UTC, taken from it with Python, not with the page's reader: [latitude, longitude, TEC, anomaly, hmF2, NmF2, flag]. */
const TEN = [[-88.75, -177.5, 8.74717901046961, -0.22816398730279097, 306.2775312601777, 269979858615.42627, 0], [-41.25, 2.5, 20.527584385775704, -1.6121602902549341, 316.2959605533659, 624073610425.5659, 0],
  [1.25, -77.5, 11.858038249474046, 3.231982714525415, 396.97924937026, 225992125673.28516, 3], [13.75, 142.5, 38.731716932502536, 4.621739837290633, 317.389424397798, 1198213664533.0127, 3],
  [26.25, -92.5, 10.224874697250312, -1.0865591774169747, 327.59581339629773, 213624352899.02295, 0], [38.75, -122.5, 5.973459654611293, -3.2569660366580084, 344.2851489148744, 120382763145.09448, 5],
  [48.75, 12.5, 8.873197333354375, -1.9362148413163478, 276.33638083610015, 357615595556.31934, 5], [61.25, -147.5, 1.628137853055754, -0.7287390083787926, 314.8627174639218, 45267213102.58826, 5],
  [66.25, 17.5, 4.795532808678498, -0.23039106213018457, 295.23271500630756, 176643925495.4856, 2], [88.75, 177.5, 4.716571761772528, -0.4142206227605012, 272.9611559512794, 167806989008.77222, 0]];

// ───────────────────────── 1  without a browser ─────────────────────────
global.IonoData = D;
for (const f of ["js/globe-light.js", "js/weather-gl.js", "js/weather-layer.js", "js/weather-card.js", "js/iono-gl.js", "js/iono-layer.js", "js/iono-card.js"]) (0, eval)(read(f));
const { IonoLayer: L, IonoCard: K } = global;
async function numbers() {
  { // GloTEC: the ten places, all quantities; every cell; the time
    const g = D.readGloTEC(JSON.parse(F.glotec(NEWEST))); eq([g.nx, g.ny, g.time], [72, 72, NEWEST], "GloTEC: 72 by 72 cells, and the time in the file");
    for (const [la, lo, tec, anomaly, h, n, q] of TEN) for (const [k, v, e] of [["tec", tec, 0.006], ["anomaly", anomaly, 0.006], ["height", h, 0.06], ["density", n, 6e7]]) { near(D.at(g, k, la, lo), v, e, `${k} at ${la}°, ${lo}°`); eq(D.flagAt(g, la, lo), q, `the flag at ${la}°, ${lo}°`); }
    let worst = 0; for (const [lo, la, tec, , h] of F.REC.cells) worst = Math.max(worst, Math.abs(D.at(g, "tec", la, lo) - tec), Math.abs(D.at(g, "height", la, lo) - h)); ok(worst < 1e-3, `every one of ${F.REC.cells.length} cells is in its place, off by ${worst} at most`);
    const m = (a, b) => (D.at(g, "tec", 1.25, a) + D.at(g, "tec", 1.25, b)) / 2, x = D.at(g, "tec", 1.25, 180); near(x, m(177.5, -177.5), 1.5, "across the date line it goes on"); near(D.at(g, "tec", 1.25, -180), x, 1e-9, "from both sides alike"); ok(Number.isFinite(D.at(g, "tec", 90, 0)) && Number.isFinite(D.at(g, "tec", -90, 77)), "the poles have values");
    if (process.env.IONO_FILE) { const raw = JSON.parse(fs.readFileSync(process.env.IONO_FILE, "utf8")), r = D.readGloTEC(raw); let w = [0, 0, 0, 0], q = 0; for (const f of raw.features) { const [lo, la] = f.geometry.coordinates, p = f.properties; [["tec", p.tec], ["anomaly", p.anomaly], ["height", p.hmF2], ["density", p.NmF2]].forEach(([k, v], i) => { w[i] = Math.max(w[i], Math.abs(D.at(r, k, la, lo) - v) / Math.max(1, Math.abs(v))); }); if (D.flagAt(r, la, lo) !== p.quality_flag) q++; } console.log(`  NOAA's whole file: ${raw.features.length} cells, the largest difference in parts of the value ${w.map(v => v.toExponential(1)).join(", ")}; ${q} flags differ`); ok(Math.max(...w) < 1e-6 && !q, "NOAA's whole file, every cell"); }
    for (const [name, bad] of [["cells missing", { ...JSON.parse(F.glotec(NEWEST)), features: JSON.parse(F.glotec(NEWEST)).features.slice(0, 900) }], ["another file", { type: "FeatureCollection" }], ["no time", { ...JSON.parse(F.glotec(NEWEST)), time_tag: "soon" }]]) { let threw = false; try { D.readGloTEC(bad); } catch (e) { threw = true; } ok(threw, `GloTEC, ${name}: refused`); }
  }
  { // D-RAP: ten places counted out of the text by its own lines and columns
    const g = D.readDRAP(F.DRAP), lines = F.DRAP.split("\n"), head = lines.find(l => /^\s+-?178/.test(l)).trim().split(/\s+/).map(Number), rows = new Map(lines.filter(l => /^\s*-?\d+ \|/.test(l)).map(l => { const [a, b] = l.split("|"); return [+a, b.trim().split(/\s+/).map(Number)]; }));
    eq([g.nx, g.ny, head.length, rows.size, g.time], [90, 90, 90, 90, Date.UTC(2026, 11, 31, 8, 19)], "D-RAP: 90 by 90 cells and its time");
    for (const [la, lo] of [[89, -178], [61, -150], [45, 10], [33, 102], [11, 78], [1, 58], [-1, 98], [-23, 62], [-55, 118], [-89, 178]]) near(D.at(g, "radio", la, lo), rows.get(la)[head.indexOf(lo)], 1e-5, `D-RAP at ${la}°, ${lo}°`);
    near(g.most, Math.max(...[...rows.values()].flat()), 1e-5, "the highest value"); eq([g.none, D.readDRAP(F.drap(START, true)).none, D.readDRAP(F.drap(START, true)).most], [false, true, 0], "a table of zeros is known as such");
    for (const bad of ["", "<html>", F.DRAP.split("\n").slice(0, 40).join("\n")]) { let threw = false; try { D.readDRAP(bad); } catch (e) { threw = true; } ok(threw, `another table is refused (${bad.length} letters)`); }
  }
  { // which map: the nearest, the newest at the present, and why there is none
    const N = F.swpc({ newest: NEWEST }), d = D.create({ fetch: N.fetch, gap: 0, now: () => START }), all = await d.list(START), t = (ms) => D.pick(all, ms, START).t, why = (ms, l = all) => { try { D.pick(l, ms, START); return "none"; } catch (e) { return [e.why, e.edge]; } };
    eq(all.length, 4465, "31 days of maps"); eq([t(START), t(Date.UTC(2026, 11, 20, 12, 1)), t(Date.UTC(2026, 11, 20, 12, 9)), t(all[0].t)], [NEWEST, Date.UTC(2026, 11, 20, 12, 5), Date.UTC(2026, 11, 20, 12, 5), all[0].t], "the nearest map");
    eq(why(Date.UTC(2026, 10, 1)), ["before", all[0].t], "before the first"); eq(why(START, all.filter(e => e.t < START - 5 * 3600e3))[0], "gap", "none for five hours"); eq(why(Date.UTC(2026, 11, 20, 12), all.filter(e => Math.abs(e.t - Date.UTC(2026, 11, 20, 12)) > 40 * MIN))[0], "gap", "a hole in the list");
    const g = await d.map(D.pick(all, START, START)), n = N.asked.length; await d.map(D.pick(all, START, START)); await d.list(START); eq([g.time, N.asked.length], [NEWEST, n], "a map and the list are asked for once");
    N.lost.add("20261220T1205"); let e = null; await d.map(D.pick(all, Date.UTC(2026, 11, 20, 12, 1), START)).catch(x => { e = x; }); eq(e && e.why, "none", "a map that is not there");
  }
  { // NOAA refuses, and names a time or not (Retry-After; helios-website issue 36)
    const MIN = 60e3, make = (say) => { const X = { t: START, n: 0, say }; X.d = D.create({ gap: 0, now: () => X.t, fetch: async () => { X.n++; return new Response("", { status: X.say.status, headers: Object.fromEntries(Object.entries({ "retry-after": X.say.retry, date: X.say.date }).filter(([, v]) => v !== undefined)) }); } }); X.why = (k = "list") => X.d[k](k === "radio" ? undefined : X.t).then(() => "came", (e) => [e.why, e.until ? Math.round((e.until - X.t) / MIN) : 0]); return X; };
    for (const status of [429, 503]) for (const [retry, date, min, what] of [["3600", undefined, 60, "seconds"], [new Date(START + 45 * MIN).toUTCString(), undefined, 45, "a date"], [new Date(START + 105 * MIN).toUTCString(), new Date(START + 60 * MIN).toUTCString(), 45, "a date, by the server's own clock"], ["99999999", undefined, 360, "years"]]) {
      const X = make({ status, retry, date }); eq([await X.why(), await X.why("radio"), X.n], [["refused", min], ["rest", min], 1], `HTTP ${status}, ${what}: nothing more is asked of NOAA, for the other map either`); X.t += min * MIN - 1; await X.why(); eq(X.n, 1, "nor just before that time"); X.t += 1; await X.why(); eq(X.n, 2, "then it is asked"); }
    for (const [retry, what] of [[undefined, "a hidden header"], ["soon", "a word"], ["0", "none"]]) { const X = make({ status: 429, retry }); eq([await X.why(), await X.why("radio"), X.n], [["refused", 0], ["refused", 0], 2], `${what}: as before, each map's own pause`); }
    { const X = make({ status: 429, retry: "3600" }); await X.why(); X.t -= 2 * 864e5; await X.why(); eq(X.n, 2, "the computer's clock set back by two days: the refusal does not hold for two days"); }
    { const X = make({ status: 429, retry: "3600" }), all = await Promise.all([X.why(), X.why("radio"), X.why("radio")]); eq([X.n, all.map(a => a[0])], [1, ["refused", "rest", "rest"]], "those that stood in line are not sent after the refusal"); }
  }
  { // the scales are the Mac app's (ITMGrid.swift): ends, colors at places, how dense, the numbers' words
    eq(Object.fromEntries(Object.entries(L.Q).map(([k, q]) => [k, [...q.usual, q.unit]])), { tec: [0, 100, "TECU"], anomaly: [-30, 30, "TECU"], height: [200, 500, "km"], density: [3e10, 3e12, "m⁻³"], radio: [0, 35, "MHz"] }, "the ends and units");
    const px = (k, t) => [...L.scale(k).table.slice(4 * Math.round(255 * t), 4 * Math.round(255 * t) + 4)];
    eq([px("tec", 0).slice(0, 3), px("tec", 1).slice(0, 3), px("radio", 0).slice(0, 3), px("radio", 1).slice(0, 3), px("anomaly", 0).slice(0, 3), px("anomaly", 1).slice(0, 3)], [[0x46, 0x0d, 0x95], [0xde, 0xd9, 0xfe], [0x79, 0x38, 0], [0xff, 0xd4, 0xbb], [0x6a, 0xa2, 0xe1], [0xe4, 0x7b, 0x74]], "the ends' colors");
    eq([px("tec", 0)[3], px("tec", 1)[3], px("height", 0)[3], px("height", 1)[3], px("anomaly", 1)[3], px("radio", 0)[3], px("radio", 1)[3]], [0.08, 0.8, 0.7, 0.7, 0.88, 0.45, 0.9].map(a => Math.round(255 * a)), "how dense the ends are"); ok(px("anomaly", 0.5)[3] < 12, "no anomaly, no color");
    eq([L.format("tec", 29.84), L.format("anomaly", 3.23), L.format("anomaly", -1.61), L.format("anomaly", 0.02), L.format("height", 306.3), L.format("density", 1.198e12), L.format("density", 9.98e11), L.format("radio", 2.4), L.format("radio", 0)], ["29.8 TECU", "+3.2 TECU", "−1.6 TECU", "0.0 TECU", "306 km", "1.2×10¹² m⁻³", "1.0×10¹² m⁻³", "2.4 MHz", "none"], "the values' words");
    for (const k of [...L.ELECTRONS, "radio"]) { const S = L.scale(k); ok(S.name && S.unit && S.ticks.length >= 4 && S.ticks.every(([x], i, a) => x >= 0 && x <= 1 && (!i || x > a[i - 1][0])), `${k}: name, unit and marks in order`); }
  }
  { // a reader's own ends
    eq([L.setRange("tec", [0, 40]), L.rangeOf("tec"), L.scale("tec").ticks.map(t => t[1])], [true, [0, 40], ["0", "20", "40"]], "TEC to 40"); eq([L.setRange("anomaly", [0, 10]), L.rangeOf("anomaly")], [true, [-10, 10]], "the anomaly has one number for both arms"); eq([L.setRange("density", [1e11, 1e12]), L.rangeOf("density")], [true, [1e11, 1e12]], "the density");
    for (const [k, r] of [["tec", [50, 50]], ["tec", [60, 20]], ["tec", [NaN, 20]], ["height", [300, 301]], ["density", [1e12, 1e11]], ["no", [0, 1]]]) eq(L.setRange(k, r), false, `${k} ${r} is no range`); eq(L.rangeOf("tec"), [0, 40], "and the range before it stays");
    const kept = JSON.parse(JSON.stringify(L.own)); for (const k in L.Q) L.setRange(k, null); eq([L.own.ranges, L.rangeOf("tec")], [{}, [0, 100]], "the usual ones again"); L.setOwn(kept); eq(L.rangeOf("anomaly"), [-10, 10], "kept and taken back"); L.setOwn({ ranges: { tec: "x", radio: [5, 1], __proto__: [1, 2] } }); eq(L.own.ranges, {}, "what is no range is left out");
  }
  { // the address
    const link = (iono, from = "http://x/app.html?t=now&open=1#rung=leo") => K.toLink(new URL(from), { iono });
    for (const k of [...L.ELECTRONS, "radio"]) { eq(link(k).search, `?t=now&open=1&ionosphere=${k}`, `${k} in the address`); eq(K.fromLink(link(k).search), k === "radio" ? { iono: k } : { iono: k, ionoPick: k }, "and back"); }
    eq([link("off", link("tec").href).href, K.fromLink(""), K.fromLink("?ionosphere=off"), K.fromLink("?ionosphere=__proto__")], ["http://x/app.html?t=now&open=1#rung=leo", null, null, null], "off and nonsense"); for (const a of ["http://x/app.html?t=2018-06-01T12:00:00Z&open", "http://x/app.html"]) eq(link("off", a).href, a, "off: an address stays as it was written");
    eq(link("tec", "http://x/app.html?t=2026-12-20T12:00:00Z").search, "?t=2026-12-20T12:00:00Z&ionosphere=tec", "the time in it stays readable");
    const st = { ...K.START }; K.restore({ iono: "tec", ionoPick: "height", ionoDim: true, ionoMin: "x", ionoOwn: { ranges: { tec: [0, 60] } } }, st); eq(st, { iono: "off", ionoPick: "height", ionoDim: true, ionoMin: false, ionoOwn: { ranges: { tec: [0, 60] } } }, "what is kept comes back, but the layer opens off"); L.setRange("tec", null);
  }
  { // the page's words and its policy
    const html = read("app.html"), csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1], about = html.slice(html.indexOf("About the data")); ok(/connect-src ([^;]+)/.exec(csp)[1].includes(new URL(D.HOST).origin), "NOAA SWPC may be asked");
    for (const w of ["GloTEC", "takes in GPS data", "D-RAP", "driven by the X-rays and protons", "31 days", "2.5 MB", "Neither map is a picture of measurements", "NOAA does not endorse"]) ok(about.includes(w), `"About the data" says ${w}`);
    const tag = /<script src="js\/iono-layer\.js\?v=\d+" data-with="([^"]+)"/.exec(html), stamp = (h) => (/js\/weather-gl\.js\?v=(\d+)/.exec(h) || [])[1]; ok(tag && tag[1].split(" ").length === 3, "the parts that are loaded later are named"); ok(!/<script src="js\/iono-(data|gl)/.test(html), "and are not loaded with the page"); eq(stamp(tag[1]), stamp(/<script src="js\/weather-layer[^>]+>/.exec(html)[0]), "both layers name the same js/weather-gl.js");
    const own = ["gl", "layer", "card", "data"].map(f => read(`js/iono-${f}.js`)).join("\n"); ok(!/innerHTML\s*=\s*[^;]*search/.test(own) && !/eval\(|new Function/.test(own), "nothing of the address is written into the page as it is");
  }
}

// ───────────────────────── 2  the page ─────────────────────────
const HOOK = (start) => `window.__real = window.fetch.bind(window); window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => __csp.push(e.blockedURI + " " + e.violatedDirective));
  (${stage})(${start}, 1, ${JSON.stringify(plan())}, false);
  { const f = window.fetch; window.fetch = (u, i) => (/glotec|drap_global/.test(String(u)) ? __real(u, i) : f(u, i)); }`;
async function page(open, address, { w = 1440, h = 813, before, start = START, N = F.swpc({ newest: NEWEST }), more = "" } = {}) {
  let from = 0; if (before) before(N);
  const T = await open(`app.html?${address}`, { w, h, hook: HOOK(start) + more, answer: (url) => N.answer(url) });
  T.N = N; T.asked = () => { const l = N.asked.slice(from); from = N.asked.length; return l; };
  ok(await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && document.querySelector('.hs-iono'))"), `${address}: the view opens`);
  T.there = async (ms = 15e3) => { await wait(200); const v = await T.until("const i = HSO_STAGE.scene.ionoInfo(); return i && !i.loading && (i.ok || i.bad || i.say) ? 1 : 0", ms); await wait(500); return v; };
  T.press = async (sel) => { await T.js(`document.querySelector(${JSON.stringify(sel)}).click()`); await wait(80); };
  T.text = (sel) => T.js(`const e = document.querySelector(${JSON.stringify(sel)}); return e && !e.hidden ? e.textContent.replace(/\\s+/g, ' ').trim() : ''`);
  T.key = () => T.js("return document.querySelector('.ng-key .io-key') ? document.querySelector('.ng-key .io-key').innerText.replace(/\\s+/g, ' ').trim() : ''");
  T.shot = async (name) => { if (!process.env.SHOTS) return; const r = await T.send("Page.captureScreenshot", { format: "png" }); fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(r.data, "base64")); };
  T.done = async (what) => { eq(T.errors, [], `${what}: no error in the page`); eq(await T.js("return __csp.filter(s => /swpc/.test(s))"), [], `${what}: nothing of it is held back by the page's policy`); };
  return T;
}
const maps = (l) => l.filter(a => /glotec_icao/.test(a)).map(a => /T(\d{4})/.exec(a)[1]);
const PARTS = {
  async off(open) {
    const T = await page(open, "t=now"); await wait(2500);
    eq(T.asked(), [], "off: NOAA is asked for no map"); eq(await T.js("return [performance.getEntriesByType('resource').filter(e => /iono-(data|gl)|weather-gl|coastline/.test(e.name)).length, typeof IonoData, HSO_STAGE.scene.ionoInfo(), location.search, document.querySelector('.io-key')]"), [0, "undefined", null, "?t=now", null], "nothing is loaded either");
    has(await T.js("const c = document.querySelector('.hs-iono'), was = c.hidden; c.hidden = false; const s = c.innerText.replace(/\\s+/g, ' '); c.hidden = was; return s"), /^IONOSPHERE Off Electrons Radio/i, "the card's title line"); eq(await T.js("return [...document.querySelectorAll('.hs-card')].filter(c => c.offsetParent).map(c => c.dataset.key)"), ["ground", "aurora"], "it is not in the column until it is picked");
    await T.press(".hs-iono [data-iokind=electrons]"); ok(await T.there(), "Electrons: it comes"); eq(T.asked(), ["geojson_2d_urt.json", "glotec_icao_20261231T075500Z.geojson"], "the list and one map are all that is asked for"); eq(await T.js("return location.search"), "?t=now&ionosphere=tec", "the address");
    eq(await T.text(".hs-iono .io-time"), "NOAA's GloTEC, a model with GPS data taken in. Map of 07:55 UTC.", "what it is and the map's own time"); has(await T.key(), /^TEC 0 50 100 TECU NOAA's GloTEC model, map of 07:55 UTC$/, "the key"); await T.shot("iono-tec");
    // the other quantities are in the same file
    for (const [k, name, re] of [["anomaly", "TEC anomaly", /−30 0 \+30 TECU/], ["height", "Peak height, hmF2", /200 .*500 km/], ["density", "Peak density, NmF2", /3×10¹⁰ .*3×10¹² m⁻³/]]) { await T.press(`.hs-iono [data-ioq=${k}]`); await wait(200); const s = await T.key(); ok(s.startsWith(name) && re.test(s), `${k}: the key: ${s}`); eq(await T.js("return location.search"), `?t=now&ionosphere=${k}`, `${k}: the address`); } eq(T.asked(), [], "and nothing more is asked for");
    // the weather and it: one at a time
    await T.press("[data-weather=wind]"); await wait(200); eq(await T.js("return [HSO_STAGE.scene.iono.on, HSO_STAGE.scene.weather.on, location.search]"), [false, true, "?t=now&weather=wind"], "the weather turns it off"); await T.press(".hs-iono [data-iokind=electrons]"); await wait(200); eq(await T.js("return [HSO_STAGE.scene.iono.on, HSO_STAGE.scene.weather.on, location.search]"), [true, false, "?t=now&ionosphere=density"], "and it the weather, with the quantity chosen last");
    await T.press(".hs-iono [data-iokind=off]"); await wait(300); eq([await T.js("return [location.search, document.querySelector('.io-key'), HSO_STAGE.scene.iono.colored]"), T.asked()], [["?t=now", null, false], []], "off again"); await T.done("off");
  },
  async drawn(open) {                                          // the colors that lie on the globe, read back, against the model's numbers at the same points
    const T = await page(open, "t=now&ionosphere=tec"); await T.there();
    for (const k of ["tec", "anomaly", "height", "density", "radio"]) {
      await T.press(`.hs-iono [data-${k === "radio" ? "iokind" : "ioq"}=${k}]`); await T.there(); await T.js("HSO_STAGE.scene.setLeo({ look: { lat: 10, lon: 80 }, still: true })"); await wait(250);
      const c = await T.js(`const S = HSO_STAGE.scene, X = S.iono.inside, map = X.has[${k === "radio" ? '"radio"' : '"glotec"'}].map, sc = IonoLayer.scale("${k}"), full = { ...sc, table: sc.table.map((x, i) => (i % 4 === 3 ? 255 : x)) }, a = 10 * Math.PI / 180, b = 80 * Math.PI / 180, V = { toward: [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)], right: [-Math.sin(b), Math.cos(b), 0], down: [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), -Math.cos(a)], sun: [1, 0, 0] }, r = 420, N = 860;
        const cv = X.G.draw({ w: N, h: N, x: 430, y: 430, r, px: 1, V, map, was: null, part: 1, quantity: "${k}", scale: full, strength: 1, own: 1, dim: 0, shore: null }), c2 = document.createElement("canvas"); c2.width = c2.height = N; const g = c2.getContext("2d", { willReadFrequently: true }); g.drawImage(cv, 0, 0, N, N, 0, 0, N, N); const d = g.getImageData(0, 0, N, N).data, out = [];
        for (let y = 40; y < N - 40; y += 7) for (let x = 40; x < N - 40; x += 7) { const u = (x + 0.5 - 430) / r, v = (y + 0.5 - 430) / r, q = 1 - u * u - v * v; if (q < 0.3) continue; const w = Math.sqrt(q), m = [0, 1, 2].map(j => u * V.right[j] + v * V.down[j] + w * V.toward[j]), la = Math.asin(m[2]) * 180 / Math.PI, lo = Math.atan2(m[1], m[0]) * 180 / Math.PI, val = IonoData.at(map, "${k}", la, lo), o = 4 * (y * N + x); if (sc.clear !== undefined && (val < 0.4 || !d[o + 3])) continue;
          let best = 1e9, i0 = 0; for (let i = 0; i < 256; i++) { const t = Math.hypot(...[0, 1, 2].map(j => sc.table[4 * i + j] - d[o + j])); if (t < best) { best = t; i0 = i; } } const t = sc.log ? Math.log(val / sc.lo) / Math.log(sc.hi / sc.lo) : (val - sc.lo) / (sc.hi - sc.lo); out.push(Math.abs(i0 / 255 - Math.min(1, Math.max(0, t)))); }
        return out.sort((p, q) => p - q);`);
      ok(c.length > 1500 && c[Math.floor(0.98 * c.length)] < 0.02, `${k}: the color is the model's number: 98 of 100 of ${c.length} points within ${(100 * c[Math.floor(0.98 * c.length)]).toFixed(2)} % of the scale`);
    }
    // dimmed where no GNSS data went in; the graphics card takes its memory back
    await T.press(".hs-iono [data-ioq], .hs-iono [data-iokind=electrons]"); await T.there(); await T.js("document.querySelector('.hs-iono [data-iodim]').click()"); await wait(200); eq(await T.js("return HSO_STAGE.scene.iono.state.dim"), true, "the cells without data are dimmed when asked for");
    ok(await T.js("const S = HSO_STAGE.scene, c = S.iono.inside.G.canvas, e = c.getContext('webgl2').getExtension('WEBGL_lose_context'); e.loseContext(); S.redraw(); await new Promise(r => setTimeout(r, 300)); e.restoreContext(); await new Promise(r => setTimeout(r, 700)); return !S.iono.inside.G.dead && !c.getContext('webgl2').isContextLost() && S.iono.colored"), "after the graphics card was reset it is drawn again"); await T.done("drawn");
  },
  async radio(open) {
    const T = await page(open, "t=now&ionosphere=radio"); await T.there(); eq(T.asked(), ["drap_global_frequencies.txt"], "one small request"); eq(await T.text(".hs-iono .io-time"), "NOAA's D-RAP, a model driven by X-rays and protons. Map of 08:19 UTC, 2.4 MHz at most.", "what it is, its time and its highest value"); has(await T.key(), /^HF absorption 0 10 20 30 MHz NOAA's D-RAP model, map of 08:19 UTC$/, "the key"); eq(await T.js("return document.querySelector('.hs-iono [data-iodim]').closest('label').hidden"), true, "no choice that is GloTEC's alone"); await T.shot("iono-radio");
    // a moment of the past has none, and none is asked for
    await T.js("HSO_STAGE.setTime(HSO_STAGE.scene.time - 6 * 3600)"); await T.there(); eq(await T.text(".hs-iono .io-say"), "D-RAP is a live product. Its past maps are not kept.", "six hours ago"); eq(T.asked(), [], "and nothing was asked for"); eq(await T.key(), "D-RAP is a live product. Its past maps are not kept.", "the key says it too"); await T.done("radio");
    const Q = await page(open, "t=now&ionosphere=radio", { before: (N) => { N.quiet = true; } }); await Q.there(); eq(await Q.text(".hs-iono .io-say"), "No absorption now.", "a map of zeros has words"); has(await Q.key(), /map of 08:19 UTC: no absorption now$/, "in the key too"); eq(await Q.js("return HSO_STAGE.scene.iono.colored"), false, "and no color"); await Q.shot("iono-none"); await Q.done("quiet");
  },
  async time(open) {
    const T = await page(open, "t=now&ionosphere=tec"); await T.there(); T.asked(); const go = async (h) => { await T.js(`HSO_STAGE.setTime(HSO_STAGE.scene.time + ${h} * 3600)`); await T.there(); };
    await go(-5); eq(maps(T.asked()), ["0325"], "five hours ago: the nearest map, one request"); has(await T.text(".hs-iono .io-time"), /Map of 03:25 UTC\.$/, "with its own time");
    await go(5 + 30); eq([await T.text(".hs-iono .io-say"), T.asked()], ["No maps of the future.", []], "tomorrow"); eq(await T.js("return HSO_STAGE.scene.iono.colored"), false, "and the last map does not stay on the globe"); await T.done("time");
    const Q = await page(open, "t=2026-12-20T12:00:00Z&ionosphere=height"); await Q.there(); eq(maps(Q.asked()), ["1155"], "a past moment's address"); has(await Q.text(".hs-iono .io-time"), /Map of Dec 20, 11:55 UTC\.|Map of 11:55 UTC\./, "its map"); eq(await Q.js("return HSO_STAGE.scene.rung"), "leo", "opens on the globe"); await Q.done("past");
    const O = await page(open, "t=2024-05-11T06:00:00Z&ionosphere=tec"); await O.there(); has(await O.text(".hs-iono .io-say"), /^NOAA keeps these maps for 31 days\. The first is of Nov 30, 07:55 UTC\.$/, "before the list"); eq(maps(O.asked()), [], "no map is asked for"); await O.done("long ago");
  },
  async trouble(open) {
    const T = await page(open, "t=now&ionosphere=tec", { before: (N) => N.refuse.add("glotec") }); await T.there(); eq(await T.text(".hs-iono .io-say"), "NOAA SWPC refused the request.", "refused"); eq(await T.key(), "NOAA SWPC refused the request.", "the key"); const n = T.asked().length; await wait(2500); eq(T.asked(), [], `after ${n} request${n > 1 ? "s" : ""} it leaves the server alone`); await T.done("refused");
    // it names a time (Retry-After): the other map is not asked for either, and what is said is the refusal
    const R = await page(open, "t=now&ionosphere=tec", { before: (N) => { N.refuse.add("glotec"); N.retry = "3600"; } }); await R.there(); R.asked(); await R.press(".hs-iono [data-iokind=radio]"); await R.there(); eq([R.asked(), await R.text(".hs-iono .io-say")], [[], "NOAA SWPC refused the request."], "refused for an hour: nothing is asked for the other map, and it says why"); await R.done("refused for an hour");
    const Q = await page(open, "t=now&ionosphere=tec", { before: (N) => { N.newest -= 9 * 3600e3; } }); await Q.there(); has(await Q.text(".hs-iono .io-say"), /^NOAA has no newer map than that of Dec 30, 22:55 UTC\.$/, "NOAA's own delay"); await Q.done("late");
    const G = await page(open, "t=now&ionosphere=tec", { more: `{ const f = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k) { return k === "webgl2" ? null : f.apply(this, arguments); }; }` }); ok(await G.until("return /needs WebGL 2/.test(document.querySelector('.hs-iono .io-say').textContent)"), "without WebGL 2 it says what is missing"); await G.done("no WebGL 2");
  },
  async card(open) {
    const T = await page(open, "t=now&ionosphere=tec"); await T.there(); await T.js("if (document.querySelector('.hs-iono .hs-body').offsetParent === null) document.querySelector('.hs-iono .hs-min').click()"); await wait(200);
    const set = (n, v) => T.js(`const e = document.querySelector('.hs-iono [data-ioend="${n}"]'); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event('change', { bubbles: true })); return [IonoLayer.rangeOf(HSO_STAGE.scene.iono.state.mode), e.getAttribute('aria-invalid')]`);
    eq(await set(1, 50), [[0, 50], null], "the scale to 50"); has(await T.key(), /^TEC 0 25 50 TECU/, "the key follows"); eq(await set(1, -3), [[0, 50], "true"], "below its lower end: marked, and the range stays"); eq(await T.text(".hs-iono .wx-no"), "The upper end has to be at least 2 TECU above the lower one. The scale stays as it was.", "and why"); eq((await set(1, 50))[1], null, "a right number clears the mark"); eq(await T.text(".hs-iono .wx-no"), "", "and the words"); eq((await set(1, 9000))[0], [0, 400], "beyond what is possible"); eq([await T.text(".hs-iono .wx-no"), await T.js("return document.querySelector('.hs-iono [data-ioend=\"1\"]').value")], ["The scale can go from 0 to 400 TECU.", "400"], "the end that was taken, said and shown"); await set(1, 50);
    await T.press(".hs-iono [data-ioq=density]"); eq((await set(1, 20))[0], [3e10, 2e12], "the density is given in 10¹¹ m⁻³"); await T.press(".hs-iono [data-ioq=anomaly]"); eq([await T.js("return document.querySelector('.hs-iono [data-ioend=\"0\"]').hidden"), (await set(1, 15))[0]], [true, [-15, 15]], "the anomaly has one field"); await T.press(".hs-iono [data-iousual]"); eq(await T.js("return [IonoLayer.rangeOf('anomaly'), document.querySelector('.hs-iono [data-iousual]').disabled]"), [[-30, 30], true], "Reset");
    // the line at the pointer: off at first, one switch for the weather and this
    await T.press(".hs-iono [data-ioq=tec]"); await T.js("HSO_STAGE.scene.setLeo({ look: { lat: 13.75, lon: 142.5 }, still: true })"); await wait(500); const c = await T.js("const s = HSO_STAGE.scene.leoSeat(), r = document.querySelector('#stage-body canvas').getBoundingClientRect(); return [r.x + s.x, r.y + s.y]"), over = async (dx = 0) => { await T.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: c[0] + dx, y: c[1] }); await wait(250); return T.js("const t = document.querySelector('.io-tip'); return t && !t.hidden ? t.textContent : ''"); };
    eq(await over(), "", "at first no line follows the pointer"); await T.js("document.querySelector('.hs-iono [data-iotip]').click()"); const line = await over(1); near(+(/^TEC ([\d.]+) TECU$/.exec(line) || [])[1], 38.73, 0.3, `switched on it says NOAA's number there (38.73 in the file): ${line}`); eq(await T.js("return [WeatherLayer.own.tip, document.querySelector('.hs-weather [data-wxtip]').checked]"), [true, true], "and the weather's switch is the same"); await T.shot("iono-tip");
    // kept for the next visit, but the layer opens off
    await wait(400); await T.js("history.replaceState(null, '', '?t=now')"); const kept = await T.js("return Object.values(localStorage).filter(v => /ionoPick/.test(v)).map(v => { const o = JSON.parse(v); return [o.ionoPick, o.ionoOwn] })"); eq(kept, [["tec", { ranges: { tec: [0, 50], density: [3e10, 2e12] } }]], "the choices are kept in the browser");
    await T.js("HSO_STAGE.scene.setRung('mag')"); await wait(1500); eq(await T.js("return [HSO_STAGE.scene.iono.state.paused, document.querySelector('.io-tip').hidden, !document.querySelector('.io-key') || document.querySelector('.io-key').offsetParent === null || getComputedStyle(document.querySelector('.ng-key')).visibility === 'hidden', document.querySelector('.hs-iono').offsetParent === null]"), [true, true, true, true], "on another view it rests, with its card, key and line gone"); await T.done("card");
  },
  async phone(open) {
    const T = await page(open, "t=now", { w: 390, h: 844 }); await T.press(".hv-btn"); const rows = "return [[...document.querySelectorAll('.io-phone button')].some(e => e.offsetParent), document.querySelector('.io-phone').hidden]"; eq(await T.js(rows), [false, true], "on a phone its rows in the panel Lens wait"); await T.press(".hv-panel [data-layer=ionosphere]"); eq(await T.js(rows), [true, false], "until it is on");
    await T.press(".hv-panel [data-iokind=electrons]"); await T.there(); const s = await T.js("const q = document.querySelector('.hv-panel').getBoundingClientRect(), all = [...document.querySelectorAll('.io-phone *')].filter(e => e.offsetParent && e.getBoundingClientRect().width); return [document.querySelector('.io-phone').hidden, Math.max(...all.map(e => e.getBoundingClientRect().right - q.right)), document.querySelector('.io-phone .io-time').textContent]"); eq(s[0], false, "the options show"); ok(s[1] < 0, `the rows fit the panel (${s[1].toFixed(0)} px)`); has(s[2], /Map of 07:55 UTC/, "with the map's time");
    { const Q = await page(open, "t=2026-12-20T12:00:00Z", { w: 390, h: 844 }); await Q.until("return HSO_STAGE.scene.rung === 'leo' || (HSO_STAGE.scene.setRung('leo'), 0)"); await wait(600); await Q.press(".hv-btn"); eq(await Q.js("return [document.querySelector('.io-rows [data-iokind=electrons]').offsetParent !== null, document.querySelector('.hs-iono').offsetParent === null]"), [true, true], "at a past moment too: the rows are in View and the card is not in the column"); await Q.press(".io-rows [data-iokind=electrons]"); await Q.there(); has(await Q.text(".io-rows .io-time"), /11:55 UTC/, "and they switch it on"); await Q.done("a past moment on a phone"); await Q.close(); }
    await T.js("document.querySelector('.io-phone').scrollIntoView({ block: 'center' })"); await wait(300); await T.shot("iono-phone-view"); await T.press(".hv-btn"); await wait(300); await T.shot("iono-phone");
    const k = await T.js("const a = document.querySelector('.io-key').getBoundingClientRect(), b = document.querySelector('.hv-btn').getBoundingClientRect(); return [a.left >= 0 && a.right <= innerWidth, a.bottom <= b.top || a.left >= b.right || a.top >= b.bottom]"); eq(k, [true, true], "the key is on the screen and clear of the buttons");
    await T.js("WeatherLayer.setOwn({ tip: true })"); await T.send("Emulation.setTouchEmulationEnabled", { enabled: true }); const mid = await T.js("const c = document.querySelector('#stage-body canvas').getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height * 0.36]"); await T.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: mid[0], y: mid[1] }] }); await T.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    ok(await T.until("const t = document.querySelector('.io-tip'); return t && !t.hidden && /TEC .* TECU/.test(t.textContent)", 4e3), "a finger's touch shows the value there"); await wait(6500); ok(await T.js("return document.querySelector('.io-tip').hidden"), "and it goes away by itself"); await T.send("Emulation.setTouchEmulationEnabled", { enabled: false }); await T.done("phone");
  },
};
(async () => {
  const only = process.argv[2]; if (!only || only === "numbers") await numbers();
  if (only !== "numbers") { const list = Object.fromEntries(Object.entries(PARTS).filter(([k]) => !only || only.split(",").includes(k))); if (!Object.keys(list).length) { console.log(`no such part: ${only}. There are: numbers, ${Object.keys(PARTS).join(", ")}`); process.exit(2); } await run(list, (n, e) => { fails++; console.log(`  FAIL ${n}: ${e && e.message || e}`); }, 90e3); }
  console.log(`iono_check: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();

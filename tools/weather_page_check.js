/* The weather on the LEO view (js/weather-layer.js, js/weather-gl.js, js/weather-card.js): its numbers without a browser, then the page itself with NOAA's stored files
 * (tools/weather_fixture.js) on a clock of its own. tools/weather_data_check.js checks the data.
 *
 *   node tools/weather_page_check.js [a part's name]          about a minute; needs Chrome for the page (else it says so and passes that half). No request leaves this computer.
 *                                                             SHOTS=<folder> also writes pictures.
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait, TOP } = require("./page.js"), { stage, plan } = require("./now_page_check.js"), { bucket } = require("./weather_fixture.js");
const D = require("../js/weather-data.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const near = (a, b, e, what) => ok(Math.abs(a - b) <= e, `${what}: ${a}, expected ${b} ± ${e}`);
const has = (s, re, what) => ok(re.test(s || ""), `${what}: ${JSON.stringify(s)} lacks ${re}`);
const DEG = Math.PI / 180, read = (f) => fs.readFileSync(path.join(TOP, f), "utf8");

// ───────────────────────── 1  without a browser ─────────────────────────
global.WeatherData = D;
for (const f of ["js/globe-light.js", "js/weather-gl.js", "js/weather-layer.js", "js/weather-card.js"]) (0, eval)(read(f));
const { WeatherGL: GL, WeatherLayer: L, WeatherCard: K } = global;
{ // the scales: even steps, darker to lighter, never the aurora's green
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lab = (r, g, b) => { [r, g, b] = [r, g, b].map(lin); const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s]; };
  for (const color of L.COLORS) {
    const S = L.scale(color, "surface"), T = S.table, all = Array.from({ length: 256 }, (_, i) => lab(T[4 * i], T[4 * i + 1], T[4 * i + 2])), part = [];
    for (let i = 0; i + 16 < 256; i += 16) part.push(Math.hypot(...all[i + 16].map((v, c) => v - all[i][c])));
    ok(Math.max(...part) / Math.min(...part) < 1.7, `${color}: equal steps look about equal: ${part.map(v => v.toFixed(3)).join(" ")}`);
    ok(all.every(([l], i) => !i || l > all[i - 1][0] - 0.004), `${color}: it only gets lighter`); ok(all[255][0] - all[0][0] > 0.3, `${color}: from dark to light`);
    ok(all.every(([, a, b]) => Math.hypot(a, b) < 0.045 || !(Math.atan2(b, a) / DEG > 100 && Math.atan2(b, a) / DEG < 175)), `${color}: no green`);
    ok(S.unit && S.name && S.ticks.length >= 3 && S.ticks[0][0] === 0, `${color}: its name, unit and marks`);
  }
  eq(L.LEVELS.map(l => l.key), ["surface", "850", "500", "250"], "the heights"); ok(L.LEVELS.every(l => D.LEVELS.some(x => x.key === l.key)) && L.LEVELS.slice(1).every(l => /km/.test(l.say) && /hPa/.test(l.say)), "each height is the model's, and said in kilometers and hPa");
}
{ // near the poles: the wind of one direction in space stays that wind, and its mean stays
  const nx = 360, ny = 181, u = new Float32Array(nx * ny), v = new Float32Array(nx * ny), c = new Float32Array(nx * ny).fill(40), spike = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const la = (90 - j) * DEG, lo = i * DEG; u[j * nx + i] = -10 * Math.sin(lo); v[j * nx + i] = -10 * Math.sin(la) * Math.cos(lo); spike[j * nx + i] = i % 10 ? 0 : 100; }   // 10 m/s along +X
  const [a, b] = GL.evenly([u, v], nx, ny), [d] = GL.evenly([c], nx, ny), [e] = GL.evenly([spike], nx, ny); let worst = 0;
  for (const j of [1, 2, 5, 12, 25, 90, 155, 170, 179]) for (let i = 0; i < nx; i += 17) worst = Math.max(worst, Math.hypot(a[j * nx + i] - u[j * nx + i], b[j * nx + i] - v[j * nx + i]));
  ok(worst < 0.25, `a wind across the pole is kept: off by ${worst.toFixed(3)} m/s at most`); ok(d.every(x => Math.abs(x - 40) < 1e-3), "an even field stays even");
  near(e.slice(2 * nx, 3 * nx).reduce((s, x) => s + x, 0) / nx, 10, 1e-3, "the mean of a row stays"); ok(Math.max(...e.slice(2 * nx, 3 * nx)) < 14, "a spike at 88° is gone"); eq([...e.slice(60 * nx, 60 * nx + 12)], [...spike.slice(60 * nx, 60 * nx + 12)], "at 30° nothing is changed");
}
{ // no step where that averaging begins, and no storm lowered there; the drawn curve goes through every number of the model
  const nx = 360, ny = 181, f = new Float32Array(nx * ny), rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })(); for (let i = 0; i < f.length; i++) f[i] = 30 * rnd();
  const [g] = GL.evenly([f], nx, ny), off = (j) => { let m = 0; for (let i = 0; i < nx; i++) m = Math.max(m, Math.abs(g[j * nx + i] - f[j * nx + i])); return m; };
  eq([30, 31, 45, 90, 150].map(off), [0, 0, 0, 0, 0], "as far as 60° nothing is averaged"); 
  const storm = Float32Array.from(f, (_, k) => 30 * Math.exp(-(((k % nx) - 100) ** 2) / 8 - ((Math.floor(k / nx) - 29) ** 2) / 4)), [h] = GL.evenly([storm], nx, ny); ok(h[29 * nx + 100] > 29, `a storm at 61° keeps its strength: ${h[29 * nx + 100].toFixed(1)} of 30`);
  const c = GL.through(f, nx, ny), at = (i, j) => c[Math.max(0, Math.min(ny - 1, j)) * nx + (i + nx) % nx], W3 = [1 / 6, 4 / 6, 1 / 6]; let worst = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let v = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) v += W3[a + 1] * W3[b + 1] * at(i + a, j + b); worst = Math.max(worst, Math.abs(v - f[j * nx + i])); }
  ok(worst < 1e-3, `the curve meets the model's value at every point, off by ${worst.toExponential(1)} of 30 at most`);
}
{ // the coastline
  const b = fs.readFileSync(path.join(TOP, "assets/data/coastline.bin")), c = GL.coastOf(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), n = c.length / 6; ok(n > 15000 && n < 40000, `${n} pieces`);
  let long = 0, unit = 0; for (let i = 0; i < n; i++) { const p = c.subarray(6 * i, 6 * i + 3), q = c.subarray(6 * i + 3, 6 * i + 6); unit = Math.max(unit, Math.abs(Math.hypot(...p) - 1)); long = Math.max(long, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); } ok(unit < 1e-5 && long < 0.2, `directions of length one, no piece across the globe (${(long * 6371).toFixed(0)} km)`);
  const off = (la, lo) => { const p = [Math.cos(la * DEG) * Math.cos(lo * DEG), Math.cos(la * DEG) * Math.sin(lo * DEG), Math.sin(la * DEG)]; let m = 9; for (let i = 0; i < c.length; i += 3) m = Math.min(m, Math.hypot(c[i] - p[0], c[i + 1] - p[1], c[i + 2] - p[2])); return m * 6371; };
  for (const [name, la, lo] of [["Cape Finisterre", 42.88, -9.27], ["Cape Agulhas", -34.83, 20.0], ["North Cape", 71.17, 25.78], ["Land's End", 50.07, -5.72], ["Cape York", -10.69, 142.53]]) ok(off(la, lo) < 25, `${name} is on it, ${off(la, lo).toFixed(0)} km away`);
  for (const [name, la, lo] of [["the Sahara", 23, 5], ["the Pacific", -5, -130]]) ok(off(la, lo) > 500, `${name} is not`);
  let threw = false; try { GL.coastOf(new Uint8Array(20).buffer); } catch (e) { threw = true; } ok(threw, "another file is refused");
}
{ // the address
  const all = { weather: "both", wxLevel: "250", wxColor: "temperature", wxClouds: "satellite", wxPressure: true }, link = (st, from = "http://x/app.html?t=now&open=1#rung=leo") => K.toLink(new URL(from), st);
  eq(link(all).search, "?t=now&open=1&weather=both&level=250&color=temperature&clouds=satellite&pressure=1", "every choice"); eq(K.fromLink(link(all).search), all, "and back"); eq(link(all).hash, "#rung=leo", "the view stays");
  eq(link({ ...all, weather: "off" }, link(all).href).search, "?t=now&open=1", "off: nothing of it stays"); eq(link({ weather: "wind", wxLevel: "surface", wxColor: "wind", wxClouds: "satellite", wxPressure: false }).search, "?t=now&open=1&weather=wind", "the usual choices are not named, nor the clouds' where none are drawn");
  for (const a of ["http://x/app.html?t=2018-06-01T12:00:00Z&open", "http://x/app.html?q=a+b&t=2018-06-01T12:00#rung=leo", "http://x/app.html"]) eq(K.toLink(new URL(a), { ...all, weather: "off" }).href, a, "off: an address stays as it was written");
  eq(link(all, "http://x/app.html?t=2018-06-01T12:00:00Z").search, "?t=2018-06-01T12:00:00Z&weather=both&level=250&color=temperature&clouds=satellite&pressure=1", "the time in it stays readable");
  eq([link({ ...all, wxColor: "none" }).search.includes("color"), link({ ...all, weather: "wind", wxColor: "none" }).search.includes("color=none")], [false, true], "with clouds the ground has no color in any case, and the address does not say it");
  eq([K.fromLink(""), K.fromLink("?weather=off"), K.fromLink("?weather=<b>&level=250")], [null, null, null], "no weather"); eq(K.fromLink("?weather=wind&level=700&color=__proto__&clouds=1&pressure=yes"), { weather: "wind", wxLevel: "surface", wxColor: "wind", wxClouds: "model", wxPressure: false }, "what it does not know is left out");
}
{ // the page's words and its policy
  const html = read("app.html"), csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1], connect = /connect-src ([^;]+)/.exec(csp)[1], about = html.slice(html.indexOf("About the data")), own = ["weather-gl", "weather-layer", "weather-card"].map(f => read(`js/${f}.js`)).join("\n"), data = read("js/weather-data.js");
  for (const u of [D.BUCKET, D.NOWCOAST]) ok(connect.includes(new URL(u).origin), `${new URL(u).host} may be asked`); ok(!/nullschool/.test(csp) && !/fetch\([^)]*nullschool/.test(own + data), "earth.nullschool.net is asked for nothing");
  for (const w of ["Global Forecast System", "National Centers for Environmental Prediction", "not a measurement", "noaa-gfs-bdp-pds", "GMGSI", "nowCOAST", "Natural Earth", "does not endorse", "Cameron Beccario", "kept for three days"]) ok(about.includes(w), `"About the data" says ${w}`);
  const tag = /<script src="js\/weather-layer\.js\?v=\d+" data-with="([^"]+)"/.exec(html); ok(tag && tag[1].split(" ").every(f => /^js\/weather-(data|gl)\.js\?v=\d+$/.test(f)) && tag[1].split(" ").length === 2, "the parts that are loaded later are named with their stamps"); ok(!/<script src="js\/weather-(data|gl)/.test(html), "and are not loaded with the page");
  ok(!/innerHTML\s*=\s*[^;]*search|location\.search[^;]*innerHTML/.test(own) && !/eval\(|new Function/.test(own), "nothing of the address is written into the page as it is");
}

// ───────────────────────── 2  the page ─────────────────────────
const START = Date.UTC(2026, 11, 31, 0, 20), NEWEST = Date.UTC(2026, 11, 30, 18), H = 3600e3;
const HOOK = `window.__real = window.fetch.bind(window); window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => __csp.push(e.blockedURI + " " + e.violatedDirective));
  (${stage})(${START}, 1, ${JSON.stringify(plan())}, false);
  { const f = window.fetch; window.fetch = (u, i) => (/noaa-gfs-bdp-pds|nowcoast/.test(String(u)) ? __real(u, i) : f(u, i)); }`;
/** A tab with the bucket behind it. T.asked(): the requests since the last call. */
async function page(open, address, { more = "", reduced, touch, w = 1440, h = 900, before, B = bucket({ newest: NEWEST }) } = {}) {
  let from = 0; if (before) before(B);
  const T = await open(`app.html?${address}`, { w, h, hook: HOOK + more + (reduced ? `{ const m = window.matchMedia.bind(window); window.matchMedia = (q) => (/prefers-reduced-motion/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : m(q)); }` : ""), answer: (url, type, request) => B.answer(url, request.headers) });
  T.B = B; T.asked = () => { const l = B.asked.slice(from); from = B.asked.length; return l; };
  ok(await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && document.querySelector('.hs-weather')) && (!window.NOW_GLOBE || HSO_STAGE.scene.rung === 'leo')"), `${address}: the view opens`);
  T.there = async (ms = 15e3) => { await wait(250); const v = await T.until("const i = HSO_STAGE.scene.weatherInfo(); return i && !i.loading && (i.run || i.bad || i.seen) ? 1 : 0", ms); await wait(250); return v; };
  T.press = async (sel) => { await T.js(`document.querySelector(${JSON.stringify(sel)}).click()`); };
  T.shot = async (name) => { if (!process.env.SHOTS) return; const r = await T.send("Page.captureScreenshot", { format: "png" }); fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(r.data, "base64")); };
  T.key = () => T.js("return document.querySelector('.ng-key .wx-key') ? document.querySelector('.ng-key .wx-key').innerText.replace(/\\s+/g, ' ') : ''");
  // (the key once took the size of the small weather signs of a place's card: both had the same class)
  T.keyFits = async (what) => { const k = await T.js("const k = document.querySelector('.ng-key .wx-key'); if (!k) return null; const r = k.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), k.scrollWidth <= k.clientWidth + 1, r.bottom <= document.querySelector('.ng-strip').getBoundingClientRect().top + 1]"); ok(k && k[0] > 300 && k[1] < 30 && k[2] && k[3], `${what}: the key is one line over the strip: ${JSON.stringify(k)}`); };
  T.done = async (what) => { eq(T.errors, [], `${what}: no error in the page`); eq(await T.js("return __csp.filter(s => /amazonaws|nowcoast/.test(s))"), [], `${what}: nothing of it is held back by the page's policy`); };
  return T;
}
const WIND = "const S = HSO_STAGE.scene, X = S.weather.inside, W = X.W;";
const files = (l) => l.filter(a => !/idx|list-type/.test(a)).map(a => /(gfs\.\d+\/\d\d).*f(\d+)/.exec(a)).filter(Boolean).map(m => `${m[1]}+${+m[2]}`);
const PARTS = {
  async off(open) {
    const T = await page(open, "t=now"); await wait(2500);
    eq(T.asked(), [], "off: NOAA's servers are asked for nothing"); eq(await T.js("return [performance.getEntriesByType('resource').filter(e => /weather-(data|gl)|coastline/.test(e.name)).length, typeof WeatherData, document.querySelectorAll('#stage-body > canvas').length, HSO_STAGE.scene.weatherInfo(), location.search, document.querySelector('.wx-key')]"), [0, "undefined", 1, null, "?t=now", null], "nothing is loaded, no canvas is made, no key, no word in the address");
    has(await T.js("const c = document.querySelector('.hs-weather'), was = c.hidden; c.hidden = false; const s = c.innerText.replace(/\\s+/g, ' '); c.hidden = was; return s"), /^WEATHER Off Wind Clouds Both/i, "the card's title line"); eq(await T.js("return [...document.querySelectorAll('.hs-card')].filter(c => c.offsetParent).map(c => c.dataset.key)"), ["ground", "aurora"], "it is not in the column until it is picked"); eq(await T.js("return [...document.querySelectorAll('.hs-weather [data-weather]')].map(b => b.getAttribute('aria-pressed') + ' ' + b.closest('[role=group]').getAttribute('aria-label'))"), ["true", "false", "false", "false"].map(v => `${v} What is drawn of the weather`), "its buttons say their state and what they are for");
    await T.press("[data-weather=wind]"); ok(await T.there(), "Wind: it comes"); const a = T.asked(); ok(files(a).length > 0 && files(a).every(f => /gfs\.20261230\/18\+(6|9)$/.test(f)), `the wind of the two hours around 00:20 UTC: ${files(a)}`); eq(await T.js("return location.search"), "?t=now&weather=wind", "the address");
    await T.press("[data-weather=off]"); await wait(300); const n = await T.js(`${WIND} return [W.stats.frames, getComputedStyle(X.windCv).display, getComputedStyle(X.topCv).display]`); await wait(700); eq([n[1], n[2], await T.js(`${WIND} return W.stats.frames`)], ["none", "none", n[0]], "off again: the canvases go and nothing moves"); eq([T.asked(), await T.js("return location.search")], [[], "?t=now"], "and nothing is asked for");
    await T.done("off");
  },
  async wind(open) {
    const T = await page(open, "t=now&weather=wind"); ok(await T.there(), "the wind of an address comes"); await wait(2500); await T.shot("check-wind");
    has(await T.key(), /^Wind at the ground 0 15 30 m\/s NOAA's GFS model of Dec 30, 18:00, for Dec 31, 00:2\d UTC$/, "the key: quantity, unit, the model's start and the time"); await T.keyFits("wind");
    // each particle moves the way the wind blows at its place, by the pace for its speed
    const m = await T.js(`${WIND} const V = S.weather.inside, P = W.places, t = performance.now(), was = P.X.slice(0, 3 * P.n), age = P.AGE.slice(0, P.n); await new Promise(r => setTimeout(r, 160)); const Q = W.places, r = S.cameraCheck().discPx, out = [];
      const dt = Q.AGE[0] - age[0]; for (let i = 0; i < Q.n; i += 7) { if (Q.AGE[i] < age[i]) continue; const a = [0, 1, 2].map(k => was[3 * i + k]), b = [0, 1, 2].map(k => Q.X[3 * i + k]), la = Math.asin(a[2]) * 180 / Math.PI, lo = Math.atan2(a[1], a[0]) * 180 / Math.PI, w = S.weather.point(la, lo), go = [0, 1, 2].map(k => (b[k] - a[k]) * r / (Q.AGE[i] - age[i])), e = [-Math.sin(lo * Math.PI / 180), Math.cos(lo * Math.PI / 180), 0], n = [-Math.sin(la * Math.PI / 180) * e[1], Math.sin(la * Math.PI / 180) * e[0], Math.cos(la * Math.PI / 180)];
        if (w.speed > 3) out.push([Math.atan2(go[0] * e[0] + go[1] * e[1], go[0] * n[0] + go[1] * n[1] + go[2] * n[2]) * 180 / Math.PI, (w.from + 180) % 360, Math.hypot(...go) / w.speed, la]); } return { out, pace: WeatherGL.paceAt(r), n: Q.n };`);
    const turn = m.out.map(([a, b]) => Math.abs(((a - b) % 360 + 540) % 360 - 180)).sort((a, b) => a - b), pace = m.out.map(o => o[2] / m.pace).sort((a, b) => a - b); ok(m.out.length > 150, `${m.out.length} particles looked at`); ok(turn[Math.floor(0.95 * turn.length)] < 8, `they go where the wind goes: 95 % within ${turn[Math.floor(0.95 * turn.length)].toFixed(1)}°`); near(pace[pace.length >> 1], 1, 0.06, "at the pace for the wind's speed");
    // in front only, and spread evenly over the disc
    const e = await T.js(`${WIND} const c = S.cameraCheck(), P = W.places, right = S.weather.inside.view.right, down = S.weather.inside.view.down, to = S.weather.inside.view.toward, V = S.weather.inside.view, box = Array(16).fill(0); let back = 0; for (let i = 0; i < P.n; i++) { const p = [0, 1, 2].map(k => P.X[3 * i + k]), d = (a) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2], x = d(right), y = d(down); if (d(to) < 0) back++; const q = Math.hypot(x, y); if (q < 0.7) box[Math.floor((x + 0.7) / 0.35) * 4 + Math.floor((y + 0.7) / 0.35)]++; } return { back, box, n: P.n };`);
    ok(e.back <= 1, `none is behind the globe (${e.back} of ${e.n})`); const mid = [5, 6, 9, 10].map(k => e.box[k]); ok(Math.max(...mid) / Math.min(...mid) < 2.2, `about as many in one quarter of the middle as in another: ${mid}`);
    // over the pole and the date line
    await T.js("HSO_STAGE.scene.setLeo({ look: { lat: 84, lon: 180 }, still: true })"); await wait(1800);
    const p = await T.js(`${WIND} const P = W.places, was = P.X.slice(0, 3 * P.n), age = P.AGE.slice(0, P.n); await new Promise(r => setTimeout(r, 100)); let far = 0, high = 0, line = 0; for (let i = 0; i < P.n; i++) { if (P.AGE[i] < age[i]) continue; const d = Math.hypot(...[0, 1, 2].map(k => P.X[3 * i + k] - was[3 * i + k])); far = Math.max(far, d); if (was[3 * i + 2] > Math.sin(86 * Math.PI / 180)) high++; if (was[3 * i + 1] * P.X[3 * i + 1] < 0 && was[3 * i] < 0) line++; } return { far: far * 6371, high, line };`);
    ok(p.high > 10, `there is wind at the pole: ${p.high} particles north of 86°`); ok(p.line > 0, `${p.line} crossed 180°`); ok(p.far < 700, `none jumped: ${p.far.toFixed(0)} km at most in a tenth of a second`); await T.shot("check-pole");
    // the page put away, and another view
    await T.js("__look('hidden')"); await wait(200); const h0 = await T.js(`${WIND} return W.stats.frames`); await wait(500); eq(await T.js(`${WIND} return W.stats.frames`), h0, "while the page is not seen nothing moves"); await T.js("__look('visible')"); await wait(400); ok(await T.js(`${WIND} return W.stats.frames`) > h0, "seen again it goes on"); T.asked();
    await T.js("HSO_STAGE.scene.setRung('mag'); __glide()"); await wait(1500); const o = await T.js(`${WIND} return [getComputedStyle(X.windCv).display, W.stats.frames]`); await wait(500); eq([o[0], await T.js(`${WIND} return W.stats.frames`), T.asked()], ["none", o[1], []], "on another view it is gone, stands still and asks for nothing"); await T.js("HSO_STAGE.scene.setRung('leo'); __glide()"); await wait(1500); eq(await T.js(`${WIND} return getComputedStyle(X.windCv).display`), "block", "back on the globe it is there");
    // the graphics card takes its memory back (a laptop's sleep, a driver's restart): it starts again by itself
    const back = await T.js(`${WIND} const out = []; for (const c of [X.windCv, X.G.canvas]) { const e = c.getContext("webgl2").getExtension("WEBGL_lose_context"); e.loseContext(); S.redraw(); await new Promise(r => setTimeout(r, 300)); const f = W.stats.frames; e.restoreContext(); await new Promise(r => setTimeout(r, 900)); out.push(W.stats.frames > f + 5 && !W.dead && !X.G.dead && !c.getContext("webgl2").isContextLost()); } return out;`); eq(back, [true, true], "a lost drawing context comes back");
    // the color of the ground, read back from the drawing, against the model's number at the same point; and the coastline is one even line
    const c = await T.js(`${WIND} const V = X.view, e = X.held.get("wind@surface").slice(-1)[0], sc = WeatherLayer.scale("wind", "surface"), r = 420, N = 860, U = { ...V }; const read = (o) => { const cv = X.G.draw({ w: N, h: N, x: 430, y: 430, r, px: 1, V: U, nx: e.nx, ny: e.ny, dim: 0, ...o });
        const c = document.createElement("canvas"); c.width = c.height = N; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(cv, 0, 0, N, N, 0, 0, N, N); return g.getImageData(0, 0, N, N).data; };
      const full = { ...sc, table: sc.table.map((x, i) => (i % 4 === 3 ? 255 : x)) }, d = read({ color: { pairs: e.pairs, part: 0.4, scale: full, strength: 1 } }), out = [];
      for (let y = 40; y < N - 40; y += 7) for (let x = 40; x < N - 40; x += 7) { const u = (x + 0.5 - 430) / r, v = (y + 0.5 - 430) / r, q = 1 - u * u - v * v; if (q < 0.3) continue; const w = Math.sqrt(q), m = [0, 1, 2].map(k => u * U.right[k] + v * U.down[k] + w * U.toward[k]), la = Math.asin(m[2]) * 180 / Math.PI, lo = Math.atan2(m[1], m[0]) * 180 / Math.PI;
        const o = 4 * (y * N + x), val = Math.hypot(...e.pairs.map(([a, b]) => { const p = WeatherData.at(a, e.nx, e.ny, la, lo); return p + (WeatherData.at(b, e.nx, e.ny, la, lo) - p) * 0.4; })); let best = 1e9, k = 0; for (let i = 0; i < 256; i++) { const t = Math.hypot(...[0, 1, 2].map(j => sc.table[4 * i + j] - d[o + j])); if (t < best) { best = t; k = i; } } out.push([val, sc.hi * k / 255 - val]); }
      const line = read({ shore: { data: WeatherGL.coastOf(await __real("assets/data/coastline.bin").then(r => r.arrayBuffer())), strength: 0.3 } }), a = []; for (let i = 3; i < line.length; i += 4) if (line[i]) a.push(line[i]); return { out, top: Math.max(...a), n: a.length };`);
    const by = c.out.slice().sort((a, b) => b[0] - a[0]).slice(0, 40), all = c.out.map(o => Math.abs(o[1])).sort((a, b) => a - b), high = by.map(o => o[1]).sort((a, b) => a - b)[20];
    ok(c.out.length > 3000 && all[Math.floor(0.98 * all.length)] < 1.5, `the ground's color is the model's speed: 98 of 100 of ${c.out.length} points within ${all[Math.floor(0.98 * all.length)].toFixed(2)} m/s`); ok(Math.abs(high) < 0.5, `where it blows hardest (${by[0][0].toFixed(1)} m/s) too: ${high.toFixed(2)} m/s`);
    ok(c.n > 3000 && c.top <= 78, `the coast is nowhere brighter than its line: ${c.top} of 255 for 0.3 (${c.n} pixels)`);
    // a screen reader hears that something is loading or missing, not each new minute
    eq(await T.js("const q = document.querySelector('.hs-weather'), t = q.querySelector('.wx-time'); return [q.querySelector('.wx-say').getAttribute('role'), q.querySelector('.wx-say').textContent, !!t.closest('[aria-live], [role=status], [role=alert]'), /^NOAA's GFS model, started Dec 30, 18:00 UTC\\. For Dec 31, 00:2\\d UTC\\.$/.test(t.textContent)]"), ["status", "", false, true], "the time is not in the part that is read out");
    await T.done("wind");
  },
  async time(open) {
    const T = await page(open, "t=now&weather=wind"); await T.there(); T.asked();
    const at = (ms) => T.js(`const s = HSO_STAGE.scene; s.setTime(s.time + (${ms} - (${START} + 0)) / 1000 + (${START} - (HSO_NOW.at - 7200e3 + s.time * 1000)) / 1000); for (let k = 0; k < 40 && Math.abs(s.weather.state.ms - ${ms}) > 1500; k++) await new Promise(r => setTimeout(r, 50)); return s.weather.state.ms;`);
    const one = async (ms, level = "surface") => { const w = D.create({ fetch: bucket({ newest: NEWEST }).fetch, store: null, worker: null, gap: 0, now: () => START }), m = await w.load(ms, [`wind@${level}`, `temp@${level}`, "cloud"]); return (la, lo) => { const q = m.at(la, lo); return [q[`wind@${level}`].speed, q[`wind@${level}`].from, q[`temp@${level}`] - 273.15, q.cloud]; }; };
    await T.js("WeatherLayer.setOwn({ tip: true }); HSO_STAGE.scene.weather.show({ lat: 10, lon: 10 }, 300, 300)");
    for (const [h, name] of [[0.7, "between two hours"], [30.4, "tomorrow"], [-20, "yesterday"]]) {
      const ms = Math.round((START + h * H) / 1000) * 1000; await at(ms); await T.until("const s = HSO_STAGE.scene, p = s.weather.point(10, 10); return p.cloud !== undefined && p.temp !== undefined && p.speed !== undefined", 15e3); const v = await one(ms);
      for (const [la, lo] of [[60.2, -30.7], [-45.5, 179.6], [0.3, 0.2], [89.7, 40]]) { const p = await T.js(`const p = HSO_STAGE.scene.weather.point(${la}, ${lo}); return [p.speed, p.from, p.temp, p.cloud]`), q = v(la, lo); ok(Math.abs(p[0] - q[0]) < 0.08 && Math.abs(((p[1] - q[1]) + 540) % 360 - 180) < 2 && Math.abs(p[2] - q[2]) < 0.05 && Math.abs(p[3] - q[3]) < 0.5, `${name}, ${la}° ${lo}°: ${p.map(x => x.toFixed(1))} is what the data say: ${q.map(x => x.toFixed(1))}`); }
      has(await T.js("return HSO_STAGE.scene.weatherInfo().time"), new RegExp(`For ${L.day(ms)}, ${L.hm(ms)} UTC`), `${name}: the time it says`);
    }
    await at(START + 3.2 * H); await T.there(); T.asked(); await at(START + 3.4 * H); await wait(500); eq(T.asked(), [], "within the same two hours nothing is asked for again");
    await T.done("time");
  },
  async play(open, again = 2) {                                // the strip plays a day in eleven seconds; an answer takes a seventh of a second. A busy computer gets two more tries, each on a page of its own (without the steps the share is a fiftieth, however often)
    const T = await page(open, "t=now&weather=both", { before: (B) => { const f = B.answer; B.answer = async (...a) => { await wait(140); return f(...a); }; } }); await T.there(); const first = T.asked(); eq(first.filter(a => /f0\d\d \d/.test(a)).length, 4, `wind and clouds of two hours are four requests: ${first.length} in all`);
    const l = await T.js(`document.querySelector('.ng-play').click(); const w = HSO_STAGE.scene.weather, out = []; for (let k = 0; k < 95; k++) { await new Promise(r => setTimeout(r, 80)); const i = w.inside, m = w.state.ms, got = (n) => (i.held.get(n) || []).some(e => m >= e.a && m <= e.b); out.push([got("wind@surface") && got("cloud-high") ? 1 : 0, i.view ? i.view.strength : 0]); } document.querySelector('.ng-play').click(); return out;`);
    const share = l.filter(o => o[0]).length / l.length; if (share <= 0.5 && again) { await T.close(); return PARTS.play(open, again - 1); } const jump = Math.max(...l.slice(1).map((o, i) => Math.abs(o[1] - l[i][1]))); ok(share > 0.5, `the weather keeps up with the playing strip: of the moment ${(100 * share).toFixed(0)} % of the time`); ok(jump < 0.6, `its strength does not jump: ${jump.toFixed(2)} in 80 ms at most`); ok(Math.min(...l.slice(15).map(o => o[1])) > 0.4, "and it never goes out");
    ok(T.B.asked.length < 60, `${T.asked().length} requests in eight seconds`); await T.done("play");
  },
  async beyond(open) {
    const T = await page(open, "t=2018-06-01T12:00:00Z&weather=wind"); await T.until("return HSO_STAGE.scene.rung === 'leo'"); await T.there(); await wait(300);
    has(await T.js("return document.querySelector('.hs-weather .wx-say').innerText"), /^The model's hours begin on Jan 1, 2021\.$/, "before the model's first day the card says so, in one sentence"); eq([await T.js("return HSO_STAGE.scene.weather.inside.windCv"), T.asked().length], [null, 0], "nothing is drawn and no server is asked"); await T.done("beyond");
    const C = await page(open, "t=2021-02-01T04:00:00Z&weather=clouds"); await C.until("return HSO_STAGE.scene.rung === 'leo'"); await C.there(); await wait(900); has(await C.js("return document.querySelector('.hs-weather .wx-say').innerText"), /^The model's clouds begin on Mar 22, 2021\.$/, "the wind is older than the clouds: the sentence is of the clouds only"); await C.done("before the clouds");
    const Q = await page(open, "t=2024-05-11T06:00:00Z&weather=both"); await Q.there(); await wait(900); ok(files(Q.asked()).every(f => /gfs\.20240511\/06\+[03]$/.test(f)), "a past moment opens on the globe, from the last start before it"); has(await Q.js("return document.querySelector('.hs-weather .wx-time').innerText"), /^NOAA's GFS model, started May 11, 06:00 UTC\. For May 11, 06:00 UTC\.$/, "its card");
    const O = await page(open, "t=2024-05-11T05:00:00Z&weather=wind"); await O.there(); await wait(500); has(await O.js("return document.querySelector('.hs-weather .wx-time').innerText"), /^NOAA's GFS model, started May 11, 00:00 and 06:00 UTC\. For May 11, 05:00 UTC\.$/, "between the hours of two starts both are named"); await O.close();
    await Q.shot("check-past"); await Q.done("a past moment");
  },
  async refused(open) {
    const T = await page(open, "t=now&weather=wind", { before: (B) => B.refuse.add("f006") }); await T.there(); await wait(300);
    has(await T.key(), /^NOAA's archive refused the request\.$/, "refused: the key says so and shows no scale"); eq(await T.js("return HSO_STAGE.scene.weather.inside.windCv"), null, "no trails"); const n = T.asked().length; await wait(1500); eq(T.asked(), [], `after ${n} requests it leaves the server alone`);
    await T.js("HSO_STAGE.setTime(HSO_STAGE.scene.time + 6 * 3600)"); await wait(400); await T.there(); eq(T.asked(), [], "nor for another hour, while the server is left alone"); has(await T.key(), /^NOAA's archive refused the request\.$/, "and it still says that it was refused, not that the archive is silent"); await T.done("refused");
    const Q = await page(open, "t=now&weather=wind", { before: (B) => { B.answer = () => null; } }); await Q.there(); has(await Q.key(), /^NOAA's archive does not answer\.$/, "no answer at all"); await Q.done("no answer");
  },
  async clouds(open) {
    const T = await page(open, "t=now&weather=clouds"); await T.there(); await wait(900); has(await T.key(), /^Clouds NOAA's GFS model of Dec 30, 18:00, for Dec 31, 00:2\d UTC$/, "the model's clouds in the key"); await T.shot("check-clouds"); eq(await T.js("return HSO_STAGE.scene.weather.inside.windCv"), null, "clouds alone need no canvas of their own");
    // the aurora is added up with a dark ground, and covers a colored one
    const ink = () => T.js("const f = CanvasRenderingContext2D.prototype.drawImage, S = HSO_STAGE.scene, ops = new Set(); CanvasRenderingContext2D.prototype.drawImage = function (q) { if (this.canvas === document.querySelector('#stage-body canvas') && q !== S.weather.inside.G.canvas && this.globalAlpha > 0 && q !== S.weather.inside.windCv) ops.add(this.globalCompositeOperation); return f.apply(this, arguments); }; S.redraw(); await new Promise(r => setTimeout(r, 400)); CanvasRenderingContext2D.prototype.drawImage = f; return [S.weather.colored, ops.has('screen')];");
    const inks = []; for (const [m, c] of [["clouds", "wind"], ["wind", "wind"], ["both", "wind"], ["both", "temperature"], ["wind", "none"]]) { await T.js(`document.querySelector('.hs-weather [data-weather=${m}]').click(); const b = document.querySelector('.hs-weather [data-wxcolor=${c}]'); b.hidden = false; b.click()`); await T.there(); inks.push(await ink()); }
    eq(inks, [[false, true], [true, false], [false, true], [true, false], [false, true]], "the aurora over clouds, wind, both, temperature and trails alone");
    await T.press(".hs-weather [data-wxcolor=wind]"); await T.press(".hs-weather [data-weather=clouds]"); await T.there();
    await T.press("[data-wxclouds=satellite]"); ok(await T.until("return HSO_STAGE.scene.weatherInfo().seen"), "the satellites' picture comes"); await wait(600); has(await T.key(), /^Clouds in the satellites' infrared picture of Dec 30, 23:00 UTC$/, "with its own time"); has(await T.js("return document.querySelector('.hs-weather .wx-clouds').textContent"), /satellite picture of Dec 30, 23:00 UTC\. It shows high clouds best\. The model's temperature tells them from cold ground\./, "and the card says what it is"); await T.shot("check-satellite");
    await T.js(`HSO_STAGE.setTime(HSO_STAGE.scene.time + 86400)`); await T.there(); await wait(500); has(await T.js("return document.querySelector('.hs-weather .wx-say').textContent"), /The satellite picture shows no coming hour\. The model's clouds stand in\./, "tomorrow has no picture: the model's clouds, and it says so");
    await T.done("clouds");
  },
  async still(open) {
    const T = await page(open, "t=now&weather=wind", { reduced: true }); await T.there(); await wait(1200); const lie = () => T.js(`${WIND} const c = document.createElement("canvas"); c.width = X.windCv.width; c.height = X.windCv.height; const g = c.getContext("2d"); S.redraw(); await new Promise(r => requestAnimationFrame(r)); g.drawImage(X.windCv, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let h = 0, ink = 0; for (let i = 3; i < d.length; i += 4) { h = (h * 31 + d[i]) % 4294967291; ink += d[i] > 40; } return [W.stats.lines, h, ink]`); const a = await lie(); await wait(900); const b = await lie();
    ok(a[0] > 400, `less motion asked for: ${a[0]} lines along the wind`); ok(a[2] > 5000 && b[1] === a[1], `they stand still (${a[2]} pixels, ${b[1] === a[1] ? "the same" : "others"} a second later)`); await T.shot("check-still"); await T.js("HSO_STAGE.scene.setLeo({ look: { lat: -60, lon: 20 }, still: true })"); await wait(600); ok(await T.js(`${WIND} return W.stats.lines`) > 400, "and are drawn anew for another view"); await T.done("still");
  },
  async nocard(open) {                                         // a browser without WebGL 2
    const T = await page(open, "t=now&weather=both", { more: `{ const f = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k) { return k === "webgl2" ? null : f.apply(this, arguments); }; }` });
    ok(await T.until("return /needs WebGL 2/.test(document.querySelector('.hs-weather .wx-say').textContent)"), "without WebGL 2 the card says what is missing"); eq(await T.js("return getComputedStyle(HSO_STAGE.scene.weather.inside.topCv || document.createElement('i')).display !== 'block'"), true, "and no empty canvas lies over the globe"); await T.done("without WebGL 2");
  },
  async phone(open) {
    const T = await page(open, "t=now", { w: 390, h: 844 }); await T.press(".hv-btn"); const rows = "const b = document.querySelector('.hv-panel [data-weather=both]'); return [b.offsetParent !== null, document.querySelector('.wx-phone').hidden]"; eq(await T.js(rows), [false, true], "on a phone its rows in View wait"); await T.press(".hv-panel [data-layer=weather]"); eq(await T.js(rows), [true, false], "until it is on");
    await T.press(".hv-panel [data-weather=both]"); await T.there(); await wait(1500); const s = await T.js(`${WIND} const q = document.querySelector('.hv-panel').getBoundingClientRect(), wide = [...document.querySelectorAll('.wx-phone .hv-seg')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect().right - q.right); return [W.stats.n, Math.max(...wide), document.querySelector('.wx-phone').hidden]`);
    ok(s[0] > 300 && s[0] < 2600, `fewer particles: ${s[0]}`); ok(s[1] < -6, `the rows fit the panel (${s[1].toFixed(0)} px)`); eq(s[2], false, "the options show"); await T.press(".hv-btn"); await wait(300); await T.shot("check-phone");
    await T.js("WeatherLayer.setOwn({ tip: true })"); await T.send("Emulation.setTouchEmulationEnabled", { enabled: true }); const mid = await T.js("const c = document.querySelector('#stage-body canvas').getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height * 0.36]"); await T.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: mid[0], y: mid[1] }] }); await T.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    ok(await T.until("const t = document.querySelector('.wx-tip'); return t && !t.hidden && / m\\/s|Calm/.test(t.textContent)", 4e3), "a finger's touch shows the weather there"); await wait(6500); ok(await T.js("return document.querySelector('.wx-tip').hidden"), "and it goes away by itself"); await T.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    const k = await T.js("const a = document.querySelector('.wx-key').getBoundingClientRect(), b = document.querySelector('.ng-hemi').getBoundingClientRect(); return [a.left >= 0 && a.right <= innerWidth, a.bottom <= b.top || a.left >= b.right]"); eq(k, [true, true], "the key is on the screen and clear of the buttons"); await T.done("phone");
  },
  async pointer(open) {
    const T = await page(open, "t=now&weather=both&level=250&color=temperature&pressure=1"); await T.there(); await wait(600);
    eq(await T.js("return [...document.querySelectorAll('.hs-weather [aria-pressed=true]')].map(b => b.textContent).concat(document.querySelector('.hs-weather [data-wx]').checked)"), ["Both", "10 km", "Temperature", "°F", "Model", true], "the address sets the card, and the degrees are the reader's region's"); has(await T.key(), /^Temperature at 10 km −94 −58 −22 °F/, "the key");
    const own = (sel, v) => T.js(`const e = document.querySelector('.hs-weather ${sel}'); ${v === undefined ? "e.click()" : `e.value = "${v}"; e.dispatchEvent(new Event("change", { bubbles: true }))`}; return [...document.querySelectorAll('.hs-weather [data-wxend]')].map(x => x.value).concat(document.querySelector('.hs-weather .wx-usual').disabled, e.getAttribute('aria-invalid'))`);
    eq(await own('[data-wxdeg="C"]'), ["-70", "-30", true, null], "in °C at a click, with the scale's ends in their fields"); await wait(300); has(await T.key(), /^Temperature at 10 km −70 −50 −30 °C/, "and in the key");
    const drawn = () => T.js("const s = HSO_STAGE.scene.weatherInfo().scale; return [Math.round(s.lo * 100) / 100, Math.round(s.hi * 100) / 100]");
    eq(await own('[data-wxend="0"]', "-60"), ["-60", "-30", false, null], "a typed end is taken"); await wait(300); eq(await drawn(), [213.15, 243.15], "and the ground is drawn with it"); has(await T.key(), /^Temperature at 10 km −60 −45 −30 °C/, "the key too");
    eq((await own('[data-wxend="1"]', "-80"))[3], "true", "an upper end below the lower one is not taken, and marked"); eq(await drawn(), [213.15, 243.15], "the scale stays"); eq(await own("[data-wxdeg=\"F\"]"), ["-76", "-22", false, null], "the same range in °F");
    // what became of an entry is said, and a field shows what the scale has
    await own('[data-wxdeg="C"]'); const no = () => T.js("return document.querySelector('.hs-weather .wx-no').textContent"); eq(await no(), "", "with another unit nothing is said of the entry before"); await own('[data-wxend="1"]', "-80"); eq(await no(), "The upper end has to be at least 1 °C above the lower one. The scale stays as it was.", "a refused end: why");
    eq((await own('[data-wxend="0"]', "-90")).slice(0, 2), ["-90", "-80"], "and with the lower end after it the range is taken"); eq([await no(), await T.js("return document.querySelectorAll('.hs-weather [aria-invalid]').length"), await drawn()], ["", 0, [183.15, 193.15]], "without a word or a mark"); eq([(await own('[data-wxend="1"]', "4000")).slice(0, 2), await no()], [["-90", "60"], "The scale can go from −100 to 60 °C."], "an end beyond what is possible: the field shows the end that was taken, and the words say so");
    eq([await T.js("document.querySelector('.hs-weather [data-wxlevel=surface]').click(); return document.querySelector('.hs-weather .wx-level').textContent"), await no()], ["The temperature 2 m above the ground, the wind 10 m above it.", ""], "at the ground the two are not of one height"); await T.js("document.querySelector('.hs-weather [data-wxlevel=\"250\"]').click()");
    await own('[data-wxdeg="C"]'); eq((await own("[data-wxusual]")).slice(0, 3), ["-70", "-30", true], "Reset brings the usual one back");
    eq(await T.js("return JSON.stringify(WeatherLayer.own.ranges)"), "{}", "and keeps nothing of it");
    // zoomed all the way out the whole globe is on the screen, clear of the strip of time and the cards, and it is still this view
    const mid0 = await T.js("const c = document.querySelector('#stage-body canvas').getBoundingClientRect(); return [c.x + c.width * 0.55, c.y + c.height * 0.4, c.height]");
    for (let i = 0; i < 6; i++) { await T.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: mid0[0], y: mid0[1], deltaX: 0, deltaY: 60 }); await wait(90); } await wait(900);
    const G = await T.js("const s = HSO_STAGE.scene.leoSeat(); const strip = document.querySelector('.ng-track').getBoundingClientRect(), c = document.querySelector('#stage-body canvas').getBoundingClientRect(), card = document.querySelector('.hs-weather').getBoundingClientRect(); return { zoom: s.zoom, top: s.y - s.r, bottom: s.y + s.r - (strip.top - c.top), right: s.x + s.r - (card.left - c.left) }");
    ok(G.zoom < 0.95 && G.top > 0 && G.bottom < 0 && G.right < 6, `the whole globe is seen at the end of its zoom: ${JSON.stringify(G)}`); await T.shot("check-whole"); await T.js("HSO_STAGE.home()"); await wait(900);
    const spot = await T.js("const c = document.querySelector('#stage-body canvas').getBoundingClientRect(); return [c.x + c.width * 0.6, c.y + c.height * 0.52]"); const move = (x, y) => T.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); await move(...spot);
    await wait(700); ok(await T.js("const t = document.querySelector('.wx-tip'); return !t || t.hidden"), "nothing follows the pointer until it is asked for"); await own("[data-wxtip]"); await move(spot[0] - 1, spot[1]);
    ok(await T.until("const t = document.querySelector('.wx-tip'); return t && !t.hidden && /cloud/.test(t.textContent)"), "switched on, the pointer finds the weather"); await move(spot[0] + 1, spot[1]); has(await T.js("return document.querySelector('.wx-tip').textContent"), /^\d+ m\/s \(\d+ km\/h\) from the [a-z-]+ · −?\d+ °C · \d+ % cloud · [\d,]+ hPa$/, "in one line: speed, direction, temperature, cloud, and the pressure with its lines on");
    const box = await T.js("const t = document.querySelector('.wx-tip').getBoundingClientRect(); return [t.height, t.left >= 0 && t.right <= innerWidth]"); ok(box[0] < 26 && box[1], "small and on the screen");
    await T.shot("check-pointer");
    await T.mouse(...spot); await wait(500); ok(await T.js("const p = document.querySelector('.ng-place'); return p && !p.hidden"), "a clicked place has its card as before"); eq(await T.js("return document.querySelector('.wx-tip').hidden"), true, "and the line at the pointer makes room for it"); await move(spot[0], 20); await wait(100); eq(await T.js("return document.querySelector('.wx-tip').hidden"), true, "off the globe the line goes");
    has(await T.js("return document.querySelector('#stage-body canvas').getAttribute('aria-label')"), /the wind at 10 km and the clouds of a forecast model$/, "the picture's words for a screen reader"); eq(await T.js("return [...document.querySelectorAll('#stage-body > canvas')].slice(1).map(c => c.getAttribute('aria-hidden') + getComputedStyle(c).pointerEvents)"), ["truenone", "truenone"], "the canvases over it are no part of the page for it, nor for the pointer");
    await T.js("document.querySelector('.hs-weather [data-weather=clouds]').focus()"); for (const type of ["keyDown", "keyUp"]) await T.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) }); await wait(400); eq(await T.js("return location.search"), "?t=now&weather=clouds&pressure=1", "a key does what a click does, and the address follows"); await T.done("pointer");
    // where the globe goes on under the card, the line at the pointer keeps off it
    const L = await page(open, "t=now&lens=weather&color=temperature"); await L.there(); await wait(600); eq(await L.js("const g = document.querySelector('.hs-weather .wx-deg').getBoundingClientRect(), b = [...document.querySelectorAll('.hs-weather .wx-deg button')].pop().getBoundingClientRect(); return [g.width > 40, g.right - b.right < 4]"), [true, true], "°C and °F fill their switch"); await L.js("document.querySelector('.hs-weather [data-wxtip]').click()"); const c = await L.js("const r = document.querySelector('.hs-weather').getBoundingClientRect(); return [r.left, r.top + 120]"), to = (x, y) => L.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    for (const dx of [190, 60, 12]) { await to(c[0] - dx, c[1]); await wait(550); await to(c[0] - dx - 1, c[1]); await wait(80); eq(await L.js("const t = document.querySelector('.wx-tip'), r = t.getBoundingClientRect(), c = document.querySelector('.hs-weather').getBoundingClientRect(); return [t.hidden, r.right <= c.left]"), [false, true], `${dx} px beside the card: the line keeps off it`); } await L.done("pointer at the card");
  },
};
(async () => {
  const only = process.argv[2], list = Object.fromEntries(Object.entries(PARTS).filter(([k]) => !only || k === only));
  const alone = list.play; if (!only) delete list.play;       // (it measures time, so it runs by itself)
  const broke = (name, e) => { fails++; console.log(`  FAIL ${name} broke: ${e.stack || e}`); };
  await run(list, broke, 300e3); if (!only) await run({ play: alone }, broke, 300e3);
  console.log(`${passes} checks passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

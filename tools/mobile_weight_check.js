#!/usr/bin/env node
/* What the present (app.html?t=now) costs a phone, an iPad and a computer, in a real browser with every answer made up. No request leaves this computer. What it holds to (js/device.js):
 *   - A phone asks for the small maps of the Earth, an iPad and a computer for the fine ones; a phone too, once its globe is zoomed in. A reader who saves data is not sent them.
 *   - What the page holds in memory: arrays, canvases and what is on the graphics card, each under a limit a little above what was measured on 2026-12-31.
 *   - No canvas has more than two pixels a point. Nothing of a layer is loaded before it is asked for.
 *   - The wind's trails: thirty pictures a second under a finger, none while the page is hidden or something lies over the globe. Its canvases go once it was left.
 *   - The graphics card's memory taken away, and given back: the globe is drawn by it again at once.
 *   - A computer has what it always had: sixty pictures a second, every map.
 *
 *   node tools/mobile_weight_check.js [a part's name]          under a minute; needs Chrome (else it says so and passes)      NUMBERS=1 prints what was measured
 */
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib"), { run, wait, TOP } = require("./page.js"), { stage, plan } = require("./now_page_check.js"), { bucket } = require("./weather_fixture.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const under = (v, most, what) => { if (process.env.NUMBERS) console.log(`  ${what}: ${v} (at most ${most})`); ok(v <= most, `${what}: ${v}, at most ${most}`); };
const START = Date.UTC(2026, 11, 31, 0, 20), NEWEST = Date.UTC(2026, 11, 30, 18), SAFARI = "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0";
const HOLDS = {
  phone: { w: 393, h: 660, sw: 393, sh: 852, dpr: 3, hand: true, ua: `Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) ${SAFARI} Mobile/15E148 Safari/604.1` },
  large: { w: 440, h: 760, sw: 440, sh: 956, dpr: 3, hand: true, ua: `Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) ${SAFARI} Mobile/15E148 Safari/604.1` },
  ipad: { w: 820, h: 1090, sw: 820, sh: 1180, dpr: 2, hand: true, ua: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI} Safari/605.1.15` },
  computer: { w: 1440, h: 813, sw: 1440, sh: 900, dpr: 2, hand: false, ua: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI} Safari/605.1.15` },
};
/** Counts what is on the graphics card (js/globe-gl.js and the others keep their canvases to themselves), and what the browser says of itself. */
function counts(more) {
  for (const k of ["deviceMemory", "connection"]) Object.defineProperty(Navigator.prototype, k, { get: () => (k === "connection" ? more.connection : undefined), configurable: true });   // (Safari has neither)
  const G = window.__cards = [], C = window.__canvases = [], make = document.createElement.bind(document), get = HTMLCanvasElement.prototype.getContext, PX = { 0x8058: 4, 0x8229: 1, 0x881a: 8, 0x8814: 16, 0x8238: 4, 0x822e: 4, 0x8230: 8, 0x8235: 2, 0x8c43: 4 };
  document.createElement = (t, o) => { const e = make(t, o); if (/^canvas$/i.test(t)) C.push(new WeakRef(e)); return e; };
  HTMLCanvasElement.prototype.getContext = function (k, o) {
    const had = this.__kind, g = get.call(this, k, o); if (!g || had) return g; this.__kind = k; if (!/webgl/.test(k)) return g;
    const r = { cv: new WeakRef(this), g: new WeakRef(g), tex: new Map(), draws: 0, sent: 0 }, on = {}; let unit = 0; G.push(r);
    const over = (n, f) => { const was = g[n].bind(g); g[n] = (...a) => { f(...a); return was(...a); }; }, at = (t) => on[`${unit}|${t}`];
    over("activeTexture", (u) => { unit = u; }); over("bindTexture", (t, x) => { on[`${unit}|${t}`] = x; }); over("deleteTexture", (x) => r.tex.delete(x));
    over("texImage2D", (t, l, f, w, h) => { if (!l && at(t)) { r.tex.set(at(t), w * h * (PX[f] || 4)); r.sent += w * h; } }); over("texStorage3D", (t, l, f, w, h, d) => r.tex.set(at(t), w * h * d * (PX[f] || 4))); over("generateMipmap", (t) => r.tex.set(at(t), r.tex.get(at(t)) * 4 / 3));
    for (const n of ["drawArrays", "drawArraysInstanced"]) over(n, () => { r.draws++; });
    this.addEventListener("webglcontextlost", () => r.tex.clear()); return g;
  };
}
/** The page on one of them. more: { connection }, query, hook: a script besides. */
async function page(open, on, { query = "t=now", connection, hook = "" } = {}) {
  const S = HOLDS[on], B = bucket({ newest: NEWEST });
  const T = await open("js/device.js", { w: S.w, h: S.h, answer: (url, type, request) => B.answer(url, request.headers), hook: `if (/app\\.html/.test(location.href)) { (${counts})(${JSON.stringify({ connection })}); window.__real = window.fetch.bind(window);
    (${stage})(${START}, 1, ${JSON.stringify(plan())}, false); { const f = window.fetch; window.fetch = (u, i) => (/noaa-gfs-bdp-pds|nowcoast/.test(String(u)) ? __real(u, i) : f(u, i)); } ${hook} }` });
  await T.send("Emulation.setDeviceMetricsOverride", { width: S.w, height: S.h, deviceScaleFactor: S.dpr, mobile: S.hand, screenWidth: S.sw, screenHeight: S.sh });
  await T.send("Emulation.setTouchEmulationEnabled", { enabled: S.hand, maxTouchPoints: 5 }); await T.send("Emulation.setUserAgentOverride", { userAgent: S.ua, platform: S.hand && S.w < 600 ? "iPhone" : "MacIntel" });
  await T.send("Page.navigate", { url: (await T.js("return location.origin")) + `/app.html?${query}` });
  ok(await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && HSO_STAGE.scene.rung === 'leo' && HSO_STAGE.scene.maps.card && HSO_STAGE.scene.maps.card.ready)"), `${on}: the globe stands, drawn by the graphics card`);
  T.files = () => T.js("return performance.getEntriesByType('resource').map(e => e.name).filter(n => n.startsWith(location.origin)).map(n => new URL(n).pathname.slice(1))");
  /** What is held, in MB. */
  T.held = async () => {
    await T.send("HeapProfiler.enable"); await T.send("HeapProfiler.collectGarbage"); await wait(250); await T.send("HeapProfiler.collectGarbage");
    const h = await T.send("Runtime.getHeapUsage"), mb = (b) => Math.round(b / 1048576 * 10) / 10, c = await T.js("return [__canvases.map(r => r.deref()).filter(c => c && c.__kind).reduce((a, c) => a + c.width * c.height * 4 * (/webgl/.test(c.__kind) ? 2 : 1), 0), __cards.filter(r => r.g.deref()).reduce((a, r) => a + [...r.tex.values()].reduce((x, y) => x + y, 0), 0)]");
    return { arrays: mb(h.backingStorageSize), canvases: mb(c[0]), card: mb(c[1]) };
  };
  T.fine = () => T.js("const S = HSO_STAGE.scene; S.redraw(); const f = S.maps.fine; return f ? (S.maps.card.has(f) ? (f.d ? 'card and page' : 'card') : 'page') : 'none'");
  T.done = () => { eq(T.errors, [], `${on}: no error in the page`); return T.close(); };
  return T;
}
const WIND = "const W = HSO_STAGE.scene.weather.inside;", LAYERS = /^js\/(weather-(data|gl)|iono-(data|gl)|satellites-data|sgp4)\.js|coastline|earth-tiles/, FINE = ["assets/img/earth-equirect-4k.jpg", "assets/img/earth-lights.jpg"], maps = (l) => FINE.map(f => l.includes(f));
/** Frames of the wind a second. */
const pace = async (T) => { const n = () => T.js(`${WIND} return [W.W ? W.W.stats.frames : 0, performance.now()]`), a = await n(); await wait(1500); const b = await n(); return Math.round((b[0] - a[0]) / (b[1] - a[1]) * 1000); };
/** Zooms in about the middle of the globe, as two fingers on a trackpad do, to `z` times its opening size. */
const zoomed = (z) => `const S = HSO_STAGE.scene, cv = [...document.querySelectorAll("#stage-body canvas")][0], r = cv.getBoundingClientRect(); for (let k = 0; k < 90; k++) { const c = S.cameraCheck(), l = Math.log(${z} / c.zoom); if (Math.abs(l) < 0.02) break;
  cv.dispatchEvent(new WheelEvent("wheel", { deltaY: -Math.max(-0.2, Math.min(0.2, l)) / 0.002, clientX: r.x + c.at.earth[0], clientY: r.y + c.at.earth[1], bubbles: true, cancelable: true })); await new Promise(f => setTimeout(f, 40)); } return S.cameraCheck().zoom;`;

const PARTS = {
  async phone(open) {
    const T = await page(open, "phone"); await wait(3500);
    const f = await T.files(); eq([maps(f), f.includes("assets/img/earth-equirect.jpg"), f.includes("assets/img/earth-lights-2k.jpg")], [[false, false], true, true], "a phone's globe has the small maps"); eq(f.filter(x => LAYERS.test(x)), [], "nothing of a layer is loaded that nobody asked for");
    under(Math.round([...new Set(f)].reduce((n, x) => { const p = path.join(TOP, x); if (!fs.existsSync(p)) return n; const b = fs.readFileSync(p); return n + (/\.(js|css|html|json|bin)$/.test(x) ? zlib.gzipSync(b, { level: 6 }).length : b.length); }, 0) / 1024), 1760, "a phone: the page's own files, KB as they are sent");
    const h = await T.held(); under(h.arrays, 24, "a phone: arrays, MB"); under(h.canvases, 12, "a phone: canvases, MB"); under(h.card, 17, "a phone: textures, MB");
    eq(await T.js("return [...document.querySelectorAll('canvas')].filter(c => c.clientWidth && c.width > 2.02 * c.clientWidth).map(c => [c.className || c.parentElement.className, c.width, c.clientWidth])"), [], "no canvas has more than two pixels a point");
    eq(await T.js("return getComputedStyle(document.querySelector('.la-now i')).animationIterationCount"), "3", "the dot of the Now button comes to rest");
    // the card's memory goes, and comes back: the globe does not wait for the next minute's drawing
    const back = await T.js(`const S = HSO_STAGE.scene, c = S.maps.card, r = __cards.find(r => r.cv.deref() === c.canvas), e = c.canvas.getContext("webgl2").getExtension("WEBGL_lose_context"); e.loseContext(); await new Promise(f => setTimeout(f, 60)); S.redraw(); await new Promise(f => setTimeout(f, 200));
      const off = c.ready, n = r.draws; e.restoreContext(); await new Promise(f => setTimeout(f, 1500)); return [off, c.ready, r.draws > n, S.maps.card.has(null)]`); eq(back, [false, true, true, true], "a lost context: gone, and the globe is drawn by the card again by itself");
    // zoomed in, the finer maps come, and stay on the card alone
    const z = await T.js(zoomed(2)); ok(z > 1.8 && z < 2.3, `zoomed in ${z}×`); ok(await T.until("const S = HSO_STAGE.scene; S.redraw(); return S.maps.fine && S.maps.card.has(S.maps.fine) && !S.maps.fine.d", 12e3), `zoomed in: the fine map is on the card alone: ${await T.fine()}`); await wait(1800); eq(maps(await T.files()), [true, true], "a zoomed globe has the fine maps");
    under((await T.held()).arrays, 36, "a phone, zoomed in: arrays, MB");
    // nearer still, the tiles; let go once the globe is whole again
    await T.js(zoomed(5)); ok(await T.until("return HSO_STAGE.scene.maps.tiles > 3", 12e3), "nearer still, the tiles"); await wait(1500); under(await T.js("return HSO_STAGE.scene.maps.tiles"), 24, "a phone: tiles kept");
    await T.js(zoomed(1)); await wait(600); await T.js("__clock.on(31e3)"); await wait(400); eq(await T.js("return HSO_STAGE.scene.maps.tiles"), 0, "half a minute after the globe is whole again they are let go"); await T.done();
  },
  async wind(open) {
    const T = await page(open, "phone", { query: "t=now&weather=wind" }); ok(await T.until(`${WIND} return !!(W.W && W.W.stats.n)`), "the wind comes"); await wait(1200);
    const p = await pace(T); ok(p >= 22 && p <= 33, `about thirty pictures a second on a phone: ${p}`);
    await T.js("const e = document.createElement('div'); e.id = 'sheet'; e.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#111'; document.body.append(e)"); await wait(700); eq(await pace(T), 0, "something lies over all of the globe: none"); await T.js("document.getElementById('sheet').style.top = '60%'"); await wait(700); ok(await pace(T) >= 22, "it covers the lower part: the trails move"); await T.js("document.getElementById('sheet').remove()");
    await T.js("__look('hidden')"); await wait(100); eq(await pace(T), 0, "the page is hidden: none"); await T.js("__look('visible')"); await wait(400); ok(await pace(T) >= 22, "it is seen again: they move");
    const h = await T.held(); under(h.arrays, 27, "a phone with the wind: arrays, MB"); under(h.canvases, 30, "a phone with the wind: canvases, MB");
    await T.js("document.querySelector('[data-weather=off]').click(); await new Promise(f => setTimeout(f, 200)); __clock.on(21e3)"); await wait(400); eq(await T.js(`${WIND} return [!!W.windCv, !!W.topCv, !!W.G, Math.max(0, ...[...W.held.values()].map(l => l.length))]`), [false, false, false, 1], "left for a while: its canvases and the card's memory are given back");
    await T.js("document.querySelector('[data-weather=wind]').click()"); ok(await T.until(`${WIND} return !!(W.W && W.W.stats.n)`), "and it comes again"); await T.done();
  },
  async large(open) {                                        // a phone of 956 points is no small screen by its height: it had an iPad's maps
    const T = await page(open, "large"); await wait(3000); eq(maps(await T.files()), [false, false], "a large phone too has the small maps"); const h = await T.held(); under(h.arrays, 24, "a large phone: arrays, MB"); under(h.card, 17, "a large phone: textures, MB"); await T.done();
  },
  async ipad(open) {
    const T = await page(open, "ipad"); ok(await T.until("const S = HSO_STAGE.scene; S.redraw(); return S.maps.fine && S.maps.card.has(S.maps.fine) && !S.maps.fine.d", 15e3), `an iPad has the fine map, on the card alone: ${await T.fine()}`); await wait(1500);
    eq(maps(await T.files()), [true, true], "both fine maps"); const h = await T.held(); under(h.arrays, 34, "an iPad: arrays, MB");
    const back = await T.js(`const S = HSO_STAGE.scene, e = S.maps.card.canvas.getContext("webgl2").getExtension("WEBGL_lose_context"); e.loseContext(); await new Promise(f => setTimeout(f, 60)); const off = [S.maps.card.ready, S.maps.fine]; e.restoreContext(); return off`); eq(back, [false, null], "a lost context takes the fine map with it"); ok(await T.until("const S = HSO_STAGE.scene; return S.maps.card.ready && S.maps.fine && S.maps.card.has(S.maps.fine)", 12e3), "and it is asked for again");
    await T.done();
  },
  async saving(open) {
    const T = await page(open, "ipad", { connection: { saveData: true } }); await wait(3000); const z = await T.js(zoomed(5)); ok(z > 4, `zoomed in ${z}×`); await wait(1200); const f = await T.files(); eq([f.includes(FINE[0]), f.some(x => /earth-tiles/.test(x))], [false, false], "a reader who saves data is not sent the fine map or its tiles"); await T.done();
  },
  async computer(open) {
    const T = await page(open, "computer", { query: "t=now&weather=wind" }); ok(await T.until(`${WIND} return !!(W.W && W.W.stats.n)`), "a computer: the wind comes"); await wait(1500); eq(maps(await T.files()), [true, true], "a computer has the fine maps from the start"); const p = await pace(T); ok(p > 45, `sixty pictures a second: ${p}`);
    await T.js("document.querySelector('[data-weather=off]').click(); await new Promise(f => setTimeout(f, 200)); __clock.on(21e3)"); await wait(300); eq(await T.js(`${WIND} return [!!W.windCv, HsoDevice.hand, getComputedStyle(document.querySelector('.la-now i')).animationIterationCount, (await StageWait.pixels('assets/img/earth-equirect-4k.jpg')).d.length]`), [true, false, "infinite", 4 * 4096 * 2048], "what it held it holds");
    await T.done();
  },
};
(async () => {
  const only = process.argv[2]; if (only && !PARTS[only]) { console.log(`no part ${only}: ${Object.keys(PARTS).join(", ")}`); process.exit(1); }
  // two at a time at most: they count pictures a second
  const turns = only ? [[only]] : [["phone", "large"], ["wind", "saving"], ["ipad"], ["computer"]];
  const seen = await run({ all: async (open) => { for (const names of turns) await Promise.all(names.map(n => PARTS[n](open).catch((e) => { fails++; console.log(`  FAIL ${n}: ${e && e.stack || e}`); }))); } }, (n, e) => { fails++; console.log(`  FAIL ${n}: ${e && e.stack || e}`); });
  if (seen !== false) console.log(`${passes} checks passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

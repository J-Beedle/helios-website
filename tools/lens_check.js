/* The lenses of the present's globe (js/lens.js, joined in js/hso.js and js/now-globe.js): which one fits which layers and what an address says, without a browser; then the page itself with
 * the recorded answers of the layers' own checks (tools/weather, iono, nature, satellites), on a clock of its own.
 *
 *   node tools/lens_check.js [a part's name | rules]     about a minute; needs Chrome for the page (else it says so and passes that half). No request leaves this computer.
 *                                                        SHOTS=<folder> also writes pictures.
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait, TOP } = require("./page.js"), { stage, plan } = require("./now_page_check.js"), { bucket } = require("./weather_fixture.js"), F = require("./iono_fixture.js"), L = require("../js/lens.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const has = (s, re, what) => ok(re.test(s || ""), `${what}: ${JSON.stringify(s)} lacks ${re}`);
const KEYS = ["aurora", "weather", "radio", "ionosphere", "events", "satellites"], NAMES = ["Aurora", "Weather", "Radio", "Ionosphere", "Earth events", "Satellites"];

// ───────────────────────── 1  without a browser ─────────────────────────
function rules() {
  const st = { aurora: "both", ground: "off", weather: "off", iono: "off", nature: "off", natKinds: "quakes.ice", satellites: "off", lensed: false, auroraPick: "both", groundPick: "off", wxPick: "both", satPick: "named", ionoPick: "tec" };
  eq(L.LENSES.map(l => l.name), NAMES, "the six, in their order"); eq(L.of(st), "aurora", "as the page opens");
  for (const k of KEYS) {
    const s = { ...st, weather: "wind", iono: "height", satellites: "both", ground: "mag", ...L.set(k, st) }, on = L.layers(s);
    eq(L.of(s), k, `${k}: it fits itself`); eq(Object.values(on).filter(Boolean).length, 1, `${k}: one layer, whatever was on`); eq(s.lensed, k !== "aurora", `${k}: whether the aurora waits behind it`); ok(L.CARDS[k].length, `${k}: a card belongs to it`);
  }
  eq(L.of({ ...st, weather: "wind" }), null, "two layers: none"); eq(L.of({ ...st, ...L.set("none", st) }), null, "nothing drawn: none"); eq(L.of({ ...st, ground: "mag" }), "aurora", "the aurora with the magnetometers"); eq(L.of({ ...st, ...L.set("weather", st), ground: "mag" }), null, "the weather with them");
  eq(L.of({ ...st, aurora: "off", nature: "on", natKinds: "" }), null, "events without a kind draw nothing");
  { const s = { ...st }; Object.assign(s, L.set("weather", s), { weather: "wind" }); L.keep(s); Object.assign(s, L.set("satellites", s), { satellites: "starlink" }); L.keep(s); Object.assign(s, L.set("weather", s)); eq(s.weather, "wind", "what was picked within a lens is there again"); Object.assign(s, L.set("satellites", s)); eq(s.satellites, "starlink", "in each of them"); eq(L.set("aurora", s).aurora, "both", "and the aurora is as it was"); }
  { const s = { ...st, ...L.flip("weather", st) }; eq([L.layers(s).aurora, s.weather, L.of(s)], [true, "both", null], "a layer more"); Object.assign(s, L.flip("radio", s)); eq([s.weather, s.iono], ["off", "radio"], "the weather and the ionosphere take turns"); Object.assign(s, L.flip("ionosphere", s)); eq(s.iono, "tec", "and so do the two maps"); Object.assign(s, L.flip("aurora", s)); eq([L.of(s), s.lensed], ["ionosphere", true], "one less"); Object.assign(s, L.flip("ionosphere", s)); eq(L.of(s), null, "and none"); }
  // the address
  const go = (s) => L.search(s), to = (a, s) => L.toLink(new URL(`https://x/app.html${a}`), s).search;
  eq([go("?t=now&lens=weather"), go("?lens=weather&weather=wind"), go("?lens=radio"), go("?lens=ionosphere&ionosphere=height"), go("?lens=events"), go("?lens=satellites"), go("?lens=aurora"), go("?lens=nonsense"), go("?t=now")],
    ["?t=now&lens=weather&weather=both", "?lens=weather&weather=wind", "?lens=radio&ionosphere=radio", "?lens=ionosphere&ionosphere=height", "?lens=events&nature=all", "?lens=satellites&satellites=named", "?lens=aurora", "?lens=nonsense", "?t=now"], "a lens in the address as its layer's word");
  eq(["?lens=weather", "?lens=none", "?lens=nonsense", "?t=now", "?lens="].map(L.fromLink), ["weather", "none", null, null, null], "which it names");
  const W = { ...st, ...L.set("weather", st) };
  eq([to("?t=now&weather=both", W), to("?t=now&weather=wind&level=850", { ...W, weather: "wind" }), to("?t=now&lens=weather", st), to("?t=now", { ...st, ...L.set("none", st) }), to("?t=now&lens=weather&weather=both", { ...W, aurora: "both" })],
    ["?t=now&lens=weather", "?t=now&weather=wind&level=850&lens=weather", "?t=now", "?t=now&lens=none", "?t=now&weather=both"], "and what is written there");
  // from the present to another moment: the lens stays behind. Its layer goes along where it has something of that moment, and nothing does to an event
  const NOW = Date.UTC(2026, 11, 31, 8), D = 864e5, off = (a, days, o) => { const u = L.leave(new URL(`https://x/app.html${a}`), NOW - days * D, { now: NOW, ...o }); return u.search + u.hash; };
  eq([off("?t=now&lens=weather", 1), off("?t=now&lens=weather&weather=wind&level=850", 1), off("?t=now&lens=weather&weather=wind&level=850", 9000), off("?t=now", 1), off("?t=now&lens=none#rung=sun", 1)], ["?t=now&weather=both", "?t=now&weather=wind&level=850", "?t=now", "?t=now", "?t=now#rung=sun"], "another date, from the weather");
  eq([off("?t=now&lens=satellites", 1), off("?t=now&lens=satellites", 8), off("?t=now&lens=events", 1), off("?t=now&lens=events", 2), off("?t=now&lens=ionosphere", 30), off("?t=now&lens=ionosphere", 40), off("?t=now&lens=radio", 0.01), off("?t=now&lens=radio", 1)], ["?t=now&satellites=named", "?t=now", "?t=now&nature=all", "?t=now", "?t=now&ionosphere=tec", "?t=now", "?t=now&ionosphere=radio", "?t=now"], "from the others: only what has something of that time");
  for (const k of KEYS) eq(off(`?t=now&lens=${k}&weather=wind&color=rain&satellites=both&nature=ice&ionosphere=height`, 0.1, { bare: true }), "?t=now", `${k}: an event takes nothing along`);
  eq([L.beside("weather", st), L.beside("aurora", st), L.beside("none", st)], [{ weather: "both", lensed: false }, {}, {}], "at a moment of the past a lens is its layer, beside the aurora");
}

// ───────────────────────── 2  the page ─────────────────────────
const START = Date.UTC(2026, 11, 31, 8, 20), table = (g) => fs.readFileSync(path.join(__dirname, "satellites", `${g}.csv`)), events = require("./nature/events-dec31.json"), quakes = JSON.stringify(require("./nature/quakes-dec31.json"));
const HOOK = `window.__real = window.fetch.bind(window); window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => __csp.push(e.blockedURI + " " + e.violatedDirective));
  (${stage})(${START}, 1, ${JSON.stringify(plan())}, false);
  { const f = window.fetch; window.fetch = (u, i) => (/glotec|drap_global|noaa-gfs|usgs|eonet|celestrak/.test(String(u)) ? __real(u, i) : f(u, i)); }`;
async function page(open, address = "", { w = 1440, h = 813, more = "" } = {}) {
  const N = F.swpc({ newest: Date.UTC(2026, 11, 31, 7, 55) }), B = bucket({ newest: Date.UTC(2026, 11, 31, 0) }), asked = [];
  const T = await open(`app.html${address}`, { w, h, hook: HOOK + more, answer: (url, type, request) => {
    const u = new URL(url), json = (body) => ({ status: 200, body, type: "application/json" }); if (!/google|gstatic/.test(u.host)) asked.push(u.host);
    if (/noaa-gfs-bdp-pds/.test(url)) return B.answer(url, request.headers);
    if (u.host === "earthquake.usgs.gov") return json(quakes);
    if (u.host === "eonet.gsfc.nasa.gov") { const c = (u.searchParams.get("category") || "").split(","); return json(JSON.stringify({ ...events, events: events.events.filter(e => c.includes(e.categories[0].id)) })); }
    if (u.host === "celestrak.org") return { status: 200, body: table(u.searchParams.get("GROUP")), type: "text/plain" };
    return N.answer(url);
  } });
  ok(await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && document.querySelector('.ng-lens button'))"), `${address}: the view opens, with its row`);
  let from = 0; T.asked = () => { const l = [...new Set(asked.slice(from))].filter(h => !/ucalgary|rtsw/.test(h)); from = asked.length; return l; };
  T.see = () => T.js(`const vis = (e) => !!e && e.offsetParent !== null && getComputedStyle(e).visibility === "visible", s = HSO_STAGE.scene, q = new URL(location.href).searchParams;
    return { lit: [...document.querySelectorAll(".ng-lens [aria-pressed=true]")].map(b => b.dataset.lens).join(), cards: [...document.querySelectorAll(".hs-card")].filter(vis).map(c => c.dataset.key), open: [...document.querySelectorAll(".hs-card")].filter(c => vis(c) && c.querySelector(".hs-body:not([hidden])") && c.querySelector(".hs-min")?.getAttribute("aria-expanded") !== "false").map(c => c.dataset.key),
      chips: [...document.querySelectorAll(".hv-panel [data-layer][aria-pressed=true]")].map(b => b.dataset.layer), oval: s.views.oval, sky: s.auroraInfo ? !!s.auroraInfo() : null, cams: s.stationMarks.length > 0, weather: s.weather.on, iono: s.iono.on, nature: s.nature.on, sats: s.satellites.on, link: location.search, key: document.querySelector(".ng-key").innerText.replace(/\\s+/g, " ").trim() };`);
  T.lens = async (k, ms = 1500) => { await T.js(`const b = document.querySelector(".ng-lens [data-lens=${k}]"); if (b) b.scrollIntoView({ inline: "nearest", block: "nearest" })`); ok(await T.click(`.ng-lens [data-lens=${k}]`), `${k}: its button can be clicked`); await wait(ms); };
  T.shot = async (name) => { if (!process.env.SHOTS) return; const r = await T.send("Page.captureScreenshot", { format: "png" }); fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(r.data, "base64")); };
  T.done = async (what) => { eq(T.errors, [], `${what}: no error in the page`); eq(await T.js("return __csp"), [], `${what}: nothing is held back by the page's policy`); };
  return T;
}
const FITS = `const o = document.querySelector("#stage-body").getBoundingClientRect(), box = (s) => { const e = [...document.querySelectorAll(s)].find(e => e.offsetParent && getComputedStyle(e).visibility === "visible"); return e ? e.getBoundingClientRect() : null; };
  const L = box(".ng-lens"), R = box(".hso-row.rungs"), H = box(".ng-hemi"), T = box(".hso-title"), S = box(".ng-say"), V = box(".hso-view"), over = (a, b) => !!a && !!b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  return { there: !!L, rungs: over(box(".ng-lens button"), box(".hso-row.rungs button")), hemi: over(L, H), title: over(L, T), say: over(L, S), view: over(L, V), out: !L || L.left < o.left - 1 || L.right > o.right + 1, cut: [...document.querySelectorAll(".ng-lens button")].filter(b => b.getBoundingClientRect().right > o.right).length, page: document.documentElement.scrollWidth > innerWidth };`;
const PARTS = {
  async lenses(open) {
    const T = await page(open); await wait(2500);
    let v = await T.see(); eq([v.link, v.lit, v.cards, v.chips, v.oval, v.cams, v.weather, v.iono, v.nature, v.sats], ["?t=now", "aurora", ["ground", "aurora"], ["aurora"], true, true, false, false, false, false], "it opens on the aurora, with its two cards"); eq(T.asked(), [], "and asks for nothing of the others");
    eq(await T.js("return [...document.querySelectorAll('.ng-lens button')].map(b => b.textContent)"), NAMES, "the row"); eq(await T.js("return [document.querySelector('.ng-lens').getAttribute('role'), !!document.querySelector('.ng-lens').getAttribute('aria-label')]"), ["group", true], "named for a screen reader");
    const WANT = { weather: [["weather"], /Wind at the ground.*GFS model/, ["noaa-gfs-bdp-pds.s3.amazonaws.com"]], radio: [["iono"], /^HF absorption.*D-RAP model/, ["services.swpc.noaa.gov"]], ionosphere: [["iono"], /^TEC .*GloTEC model/, ["services.swpc.noaa.gov"]], events: [["nature"], /earthquakes/, ["earthquake.usgs.gov", "eonet.gsfc.nasa.gov"]], satellites: [["satellites"], /space station.*approximate places$/, ["celestrak.org"]] };
    const LAYER = { weather: "weather", radio: "iono", ionosphere: "iono", events: "nature", satellites: "sats" };
    for (const [k, [cards, key, hosts]] of Object.entries(WANT)) {
      await T.lens(k, 3200); v = await T.see(); eq([v.lit, v.cards, v.open, v.chips, v.oval, v.cams], [k, cards, cards, [k], false, false], `${k}: lit, its card alone and open, no aurora and no cameras`);
      eq(["weather", "iono", "nature", "sats"].filter(x => v[x]), [LAYER[k]], `${k}: its layer alone`); eq(v.link, `?t=now&lens=${k}`, `${k}: the address`); has(v.key, key, `${k}: the key`); ok(!/oval|aurora|THEMIS|cameras/.test(v.key), `${k}: the key names nothing of the aurora: ${v.key}`);
      const a = T.asked(); ok(hosts.every(h => a.includes(h)) && a.length === hosts.length, `${k}: only its own servers are asked: ${a}`); await T.shot(`lens-${k}`);
    }
    await T.lens("aurora"); v = await T.see(); eq([v.link, v.lit, v.cards, v.oval, v.cams, v.weather, v.iono, v.nature, v.sats], ["?t=now", "aurora", ["ground", "aurora"], true, true, false, false, false, false], "back to the aurora"); has(v.key, /oval for Kp 1.*THEMIS/, "with its key"); ok(!/earthquakes|approximate|GFS|TEC/.test(v.key), "and nothing else in it");
    await T.done("lenses");
  },
  async turn(open) {                                           // where the globe looks
    const T = await page(open), cam = () => T.js("return HSO_STAGE.scene.leoCam"), noon = await T.js("return HSO_STAGE.scene.noon"), held = () => T.js("return [...document.querySelectorAll('.ng-hemi [aria-pressed=true]')].map(b => b.dataset.hemi).join()"), off = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
    ok(Math.abs(noon.lat + 23.1) < 0.2 && off(noon.lon, -(8 + 20 / 60 - 12) * 15 + 0.7) < 1.2, `the Sun is overhead at ${noon.lat.toFixed(1)}°, ${noon.lon.toFixed(1)}°`);
    const a = await cam(); await T.lens("weather"); let c = await cam(); eq([c.lat, await held()], [a.lat, "north"], "the weather: the side stays"); await T.lens("ionosphere"); c = await cam(); ok(Math.abs(c.lat) <= 12 && off(c.lon, noon.lon) < 1, `the ionosphere: the day side (${c.lat}, ${c.lon})`); eq(await held(), "", "and no side is lit"); await T.lens("satellites"); eq([(await cam()).lat, await held()], [52, "north"], "the satellites: the side it had is back");
    await T.lens("events", 5000); c = await cam(); const seen = await T.js("return HSO_STAGE.scene.nature.marks.length"); ok(seen >= 4, `the Earth's events: ${seen} are in sight from ${c.lat}, ${c.lon}`); await T.lens("aurora"); eq((await cam()).lat, 52, "and the aurora's side again");
    // the reader's own turn is left alone
    const p = await T.js("const r = document.querySelector('#stage-body canvas').getBoundingClientRect(); return [r.x + r.width * 0.52, r.y + r.height * 0.45]"); for (const [type, dx] of [["mouseMoved", 0], ["mousePressed", 0], ["mouseMoved", 40], ["mouseMoved", 90], ["mouseReleased", 90]]) await T.send("Input.dispatchMouseEvent", { type, x: p[0] + dx, y: p[1], button: type === "mouseMoved" && !dx ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    await wait(400); const own = await cam(); await T.lens("ionosphere"); c = await cam(); eq([c.lat, c.lon], [own.lat, own.lon], "a globe that the reader has turned stays so"); await T.click(".ng-hemi [data-hemi=north]"); await wait(1300); eq((await cam()).lat, 52, "North turns it"); await T.done("turn");
  },
  async hand(open) {                                           // layers changed by hand
    const T = await page(open, "?t=now&lens=weather"); await wait(3000); let v = await T.see(); eq([v.lit, v.cards, v.oval, v.link], ["weather", ["weather"], false, "?t=now&lens=weather"], "the address names the lens");
    await T.js("document.querySelector('.hs-weather [data-weather=wind]').click()"); await wait(300); v = await T.see(); eq([v.lit, v.link], ["weather", "?t=now&lens=weather&weather=wind"], "the wind alone is the weather too"); await T.js("document.querySelector('.hs-weather [data-weather=off]').click()"); await wait(300); v = await T.see(); eq([v.lit, v.cards, v.link], ["", ["weather"], "?t=now&lens=none"], "switched off in its card: no lens is lit, and the card stays under the pointer");
    await T.lens("weather"); v = await T.see(); eq([v.lit, v.link], ["weather", "?t=now&lens=weather&weather=wind"], "what was picked in it is there again");
    ok(await T.click(".hv-btn"), "View opens"); await wait(200); ok(await T.click(".hv-panel [data-layer=events]"), "Layers: one more"); await wait(1500); v = await T.see(); eq([v.lit, v.cards, v.chips, v.link], ["", ["nature", "weather"], ["weather", "events"], "?t=now&lens=none&weather=wind&nature=all"], "two layers: no lens is lit, and both cards are there"); has(v.key, /earthquakes/, "both are in the key"); has(v.key, /Wind/, "both are in the key");
    await T.click(".hv-panel [data-layer=aurora]"); await wait(400); v = await T.see(); eq([v.lit, v.cards, v.oval, v.cams, v.link], ["", ["nature", "weather", "aurora"], true, true, "?t=now&weather=wind&nature=all"], "the aurora with them"); await T.click(".hv-panel [data-layer=ionosphere]"); await wait(1500); v = await T.see(); eq([v.weather, v.iono, v.chips], [false, true, ["aurora", "ionosphere", "events"]], "the ionosphere takes the weather's place"); await T.shot("lens-several");
    for (const k of ["ionosphere", "events"]) await T.click(`.hv-panel [data-layer=${k}]`); await wait(300); v = await T.see(); eq([v.lit, v.link, v.chips], ["aurora", "?t=now", ["aurora"]], "one again: its lens is lit"); ok(!v.cards.includes("nature") && !v.cards.includes("iono"), "and the others' cards are gone");
    // the next opening
    await T.lens("satellites"); const kept = await T.js("return localStorage.getItem('helios-live-view')"); await T.done("hand");
    const Q = await page(open, "?t=now", { more: `localStorage.setItem("helios-live-view", ${JSON.stringify(kept)});` }); await wait(1500); v = await Q.see(); eq([v.lit, v.oval, v.cards], ["aurora", true, ["ground", "aurora"]], "the next opening is on the aurora, whatever lens was last"); await Q.done("next");
  },
  async links(open) {                                          // what an address can say
    { const T = await page(open, "?lens=satellites", { w: 390, h: 844 }); await wait(600); ok(await T.js("const r = document.querySelector('.ng-lens [data-lens=satellites]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && !scrollX && !scrollY"), "on a phone the button that is lit is in sight"); await T.done("phone"); }
    for (const [a, lit, link] of [["?lens=radio", "radio", "?lens=radio&t=now"], ["?lens=nonsense", "aurora", null], ["?weather=wind", "", "?weather=wind&t=now"], ["?lens=none", "", "?lens=none&t=now"]]) { const T = await page(open, a); await wait(2000); const v = await T.see(); eq(v.lit, lit, `${a}: lit`); if (link) eq(v.link, link, `${a}: the address`); eq(await T.js("return [HSO_SOURCE.now, HSO_STAGE.scene.rung]"), [true, "leo"], `${a}: the present, on the globe`); await T.done(a); }
  },
  async past(open) {                                            // the present's lens, and other moments
    { const T = await page(open, "?t=now&lens=satellites"); await wait(2500); const said = () => T.js("return [document.querySelector('.hso-title span').textContent, document.querySelector('#stage-body canvas').getAttribute('aria-label')]"); let s = await said(); eq(s[0], "Click a place or a satellite", "what can be clicked, as the lens has it"); ok(!/oval|cameras/.test(s[1]) && /satellites in low orbit/.test(s[1]), `and what a screen reader is told of the globe: ${s[1]}`);
      await T.lens("aurora", 600); s = await said(); eq(s[0], "Click a place or a camera", "the aurora's"); ok(/the model aurora oval, the light in the ground cameras' pictures/.test(s[1]), "its words"); await T.lens("satellites", 600);
      // the strip of time moved: the bar's Now brings the present back
      const moved = () => T.js("return document.querySelector('.ng-strip').classList.contains('off-now')"); await T.js("HSO_STAGE.setTime((Date.now() - HSO_STAGE.epoch) / 1000 - 6 * 3600)"); await wait(500); eq(await moved(), true, "the time is moved"); await T.click(".la-now"); await wait(500); eq([await moved(), await T.js("return location.search")], [false, "?t=now&lens=satellites"], "Now: the present is back, with its lens");
      // an event of the list
      ok(await T.until("return document.querySelectorAll('#live-event option').length > 5"), "the events are listed"); await T.js("const s = document.querySelector('#live-event'); s.value = [...s.options].find(o => /Burch/.test(o.textContent)).value; s.dispatchEvent(new Event('change', { bubbles: true }))"); await wait(1500);
      ok(await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene)"), "an event opens"); await wait(1200); eq(await T.js("return [HSO_STAGE.scene.rung, HSO_STAGE.scene.views.oval, location.search]"), ["mag", true, "?t=2015-10-16T13:07:02Z"], "on the magnetosphere with its spacecraft, whatever lens was lit"); await T.done("an event"); await T.close(); }
    for (const [a, rung, link] of [["?t=2026-12-30T12:00:00Z&lens=weather", "leo", "?t=2026-12-30T12:00:00Z&weather=both"], ["?t=2025-01-01T00:00:00Z&lens=radio", "leo", "?t=2025-01-01T00:00:00Z&ionosphere=radio"], ["?t=2024-05-11T14:41:00Z&lens=aurora", "leo", "?t=2024-05-11T14:41:00Z"], ["?t=2024-05-11T14:41:00Z&lens=none", "mag", "?t=2024-05-11T14:41:00Z"]]) {
      const T = await open(`app.html${a}`, { w: 1440, h: 813, hook: HOOK, answer: () => null }); ok(await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && document.querySelector('.hs-card'))"), `${a}: the view opens`); await wait(1500);
      eq(await T.js("return [HSO_STAGE.scene.rung, HSO_STAGE.scene.views.oval, HSO_STAGE.scene.views.cams !== false, location.search, !!document.querySelector('.ng-lens')]"), [rung, true, true, link, false], `${a}: beside the aurora, for there is no row to bring it back`);
      if (/lens=aurora/.test(a)) { // a column of every layer: what is off is folded to its title, and its + opens it
        const col = () => T.js("return Object.fromEntries([...document.querySelectorAll('.hso-side .hs-card')].filter(c => c.offsetParent).map(c => [c.dataset.for, c.classList.contains('min') ? 'title' : 'open']))"); eq(await col(), { weather: "title", iono: "title", ground: "title", aurora: "open" }, "the column of a past moment"); const top = await T.js("return document.querySelector('.hs-aurora').getBoundingClientRect().top - document.querySelector('.hso-side').getBoundingClientRect().top"); ok(top < 210, `the Aurora card is near its top (${Math.round(top)} px)`);
        await T.click(".hs-ground .hs-min"); await wait(150); eq((await col()).ground, "open", "its +"); await T.click(".hs-ground .hs-min"); await wait(150); eq((await col()).ground, "title", "and its −"); await T.click(".hs-weather [data-weather=wind]"); await wait(300); eq((await col()).weather, "open", "switched on it opens"); await T.click(".hs-weather [data-weather=off]"); await wait(300); eq((await col()).weather, "title", "off again: its title"); }
      eq(T.errors, [], `${a}: no error in the page`); await T.close();
    }
  },
  async places(open) {                                         // the row has its place on every screen
    for (const [w, h] of [[1440, 813], [1920, 1080], [1100, 720], [1000, 700], [900, 640], [768, 1024], [390, 844], [320, 640], [844, 390]]) {
      const T = await page(open, "", { w, h }); await wait(1200); const f = await T.js(FITS), scrolls = w < 700 || h < 560; eq([f.there, f.rungs, f.hemi, f.title, f.say, f.page], [true, false, false, false, false, false], `${w} x ${h}: over nothing else`); if (!scrolls) eq([f.out, f.cut, f.view], [false, 0, false], `${w} x ${h}: whole, and clear of View`);
      await T.js("document.querySelector('.ng-lens [data-lens=satellites]').scrollIntoView({ inline: 'nearest', block: 'nearest' })"); await wait(150); ok(await T.js("const b = document.querySelector('.ng-lens [data-lens=satellites]').getBoundingClientRect(), e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!e && !!e.closest('[data-lens=satellites]')"), `${w} x ${h}: the last one can be reached`); await T.lens("weather", 1200); await T.shot(`lens-${w}`);
      if (w === 1440) { await T.js("HSO_STAGE.scene.setRung('mag')"); await wait(1500); eq((await T.js(FITS)).there, false, "another view has no row"); eq(await T.js("return [...document.querySelectorAll('.hs-card')].filter(c => c.offsetParent).length"), 0, "and no card of the globe's"); await T.js("HSO_STAGE.scene.setRung('leo')"); await wait(1500); const v = await T.see(); eq([v.lit, v.cards], ["weather", ["weather"]], "back on the globe: as it was"); }
      if (w === 390) { ok(await T.click(".hv-btn"), "View on a phone"); await wait(300); const rows = await T.js("return [...document.querySelectorAll('.hv-panel .hv-part')].filter(e => e.offsetParent).map(e => e.dataset.part)"); eq(rows, ["weather"], "the rows of the lens's layer, and no others"); ok(await T.js("const p = document.querySelector('.hv-panel').getBoundingClientRect(), r = document.querySelector('.hv-panel [data-part=weather]').getBoundingClientRect(); return r.top - p.top < 75"), "and first in the panel, under its title"); eq(await T.js("return document.querySelector('.hv-model-cap').textContent"), "Nothing is traced.", "the words of the field lines stand with the field lines"); await T.shot("lens-phone-view"); }
      if (w === 844) ok(await T.js("const a = document.querySelector('.ng-line').getBoundingClientRect(), b = document.querySelector('.hso-view').getBoundingClientRect(); return a.right <= b.left && getComputedStyle(document.querySelector('.ng-line')).maskImage !== 'none'"), "a phone on its side: the row ends before View, and fades where it goes on");
      if (w < 800 && h > 600) for (const k of ["weather", "radio", "ionosphere", "events", "satellites", "aurora"]) { await T.lens(k, 1800); eq(await T.js(`const b = [...document.querySelectorAll(".ng-hemi button, .ng-lens button, .ng-say, .ng-play")].map(e => e.getBoundingClientRect()), o = innerWidth; return [...document.querySelectorAll(".ng-key > span")].filter(e => e.offsetParent).map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.left < -1 || r.right > o + 1 || b.some(q => q.left < r.right - 1 && r.left < q.right - 1 && q.top < r.bottom - 1 && r.top < q.bottom - 1)).map(([e]) => e.textContent)`), [], `${w} x ${h}, ${k}: the key is whole and clear of the buttons`); }
      await T.done(`${w} x ${h}`); await T.close();
    }
  },
};
(async () => {
  const only = process.argv[2]; if (!only || only === "rules") rules();
  if (only !== "rules") { const list = Object.fromEntries(Object.entries(PARTS).filter(([k]) => !only || only.split(",").includes(k))); if (!Object.keys(list).length) { console.log(`no such part: ${only}. There are: rules, ${Object.keys(PARTS).join(", ")}`); process.exit(2); } await run(list, (name, e) => { fails++; console.log(`  FAIL ${name} broke: ${e.message}`); }, 175e3); }
  console.log(`lens_check: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();

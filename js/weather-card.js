/* The words of the weather on the LEO view (2026-12-30): its card beside Aurora and Ground, its rows in the View panel of a phone, its part of the present's key, and its state in the
 * page's address. js/weather-layer.js draws and knows; js/hso.js places the card, keeps the choices and calls render.
 *
 * In the address: ?weather=wind | clouds | both, and where they are not the usual ones level=850 | 500 | 250, color=temperature | rain | none, pressure=1, clouds=satellite.
 */
(function (root) {
  "use strict";
  const { LEVELS, COLORS, MODES, scale, when, day, hm } = root.WeatherLayer;
  const MODE = { off: ["Off", "Nothing is read or drawn."], wind: ["Wind", "The wind at one height, as moving trails"], clouds: ["Clouds", "The cloud cover"], both: ["Both", "The wind and the clouds"] };
  const COLOR = { wind: ["Wind", "The wind's speed"], temperature: ["Temperature", "The temperature of the air at that height"], rain: ["Rain", "How much rain and snow falls"], none: ["None", "The ground keeps its own look. The trails have the color of their speed."] };
  const SOURCE = { model: ["Model", "The model's clouds, for every hour it has. Low clouds are drawn the densest, high clouds the thinnest."], satellite: ["Satellite", "The infrared picture of five weather satellites, one an hour, of the last five hours"] };
  const seg = (name, of, words, label, more = "") => `<span class="hv-seg hs-four${more}" role="group" aria-label="${label}">${of.map(k => `<button type="button" data-${name}="${k}" title="${words[k][1]}">${words[k][0]}</button>`).join("")}</span>`;
  const HEIGHT = Object.fromEntries(LEVELS.map(l => [l.key, [l.name, l.say]]));
  const OFF = "Wind, clouds, temperature and rain, from a forecast model.";
  const CREDIT_SEEN = "Satellite picture: NOAA/NESDIS GMGSI, by nowCOAST.";

  const body = `<div class="wx-if" data-if="wind"><div class="ac-skyrow"><span class="ac-lbl">Height</span>${seg("wxlevel", LEVELS.map(l => l.key), HEIGHT, "The height of the wind")}</div>
    <p class="ac-cap wx-level"></p>
    <div class="ac-skyrow"><span class="ac-lbl">Color</span>${seg("wxcolor", COLORS, COLOR, "What the color shows")}</div>
    <div class="wx-scale" role="img"><canvas width="256" height="1"></canvas><p></p></div>
    <div class="wx-range"><span class="ac-lbl">Range</span><input type="number" step="any" data-wxend="0" aria-label="The scale's lower end"><span>to</span><input type="number" step="any" data-wxend="1" aria-label="The scale's upper end"><span class="wx-unit"></span><span class="hv-seg wx-deg" role="group" aria-label="The unit of temperature"><button type="button" data-wxdeg="C">°C</button><button type="button" data-wxdeg="F">°F</button></span><button type="button" class="wx-usual" data-wxusual>Reset</button></div><p class="ac-cap wx-no" role="status"></p></div>
    <div class="wx-if" data-if="clouds"><div class="ac-skyrow"><span class="ac-lbl">Clouds</span>${seg("wxclouds", ["model", "satellite"], SOURCE, "Where the clouds come from")}</div>
    <p class="ac-cap wx-clouds"></p></div>
    <label class="hv-row"><input type="checkbox" data-wx="pressure"><span>Lines of equal air pressure, at sea level</span></label>
    <label class="hv-row"><input type="checkbox" data-wxtip><span>Values at the pointer</span></label>`;

  /** The card. */
  const html = `<section class="hs-card hs-weather" data-for="weather" data-key="weather" aria-label="Weather: wind and clouds">
    <p class="hs-h"><b>Weather</b>${seg("weather", MODES, MODE, "What is drawn of the weather")}<button class="hs-min" type="button" data-min="weatherMin"></button></p>
    <p class="hs-off">${OFF}</p>
    <div class="hs-body">${body}
    <p class="ac-cap wx-say" role="status"></p>
    <p class="ac-cap wx-time"></p>
    <p class="ac-credit gc-credit wx-credit"></p>
    </div></section>`;
  /** The same in the View panel, where the cards are left out for lack of room. */
  const phone = `<p class="hv-h">Weather</p><div class="hv-seg four" role="group" aria-label="What is drawn of the weather">${MODES.map(k => `<button type="button" data-weather="${k}">${MODE[k][0]}</button>`).join("")}</div><div class="wx-phone">${body}<p class="hv-cap wx-say" role="status"></p><p class="hv-cap wx-credit"></p></div>`;

  const put = (el, s) => { if (!el) return; if (el.textContent !== (s || "")) el.textContent = s || ""; if (el.hidden !== !s) el.hidden = !s; };
  /** The scale as it looks over the darkened ground. */
  function paint(cv, S) {
    if (cv.dataset.of === S.name + S.unit && cv.wx === S.table) return;
    cv.wx = S.table; cv.dataset.of = S.name + S.unit;
    const g = cv.getContext("2d"), img = g.createImageData(256, 1), base = [13, 17, 25];
    for (let i = 0; i < 256; i++) { const a = S.table[4 * i + 3] / 255; for (let c = 0; c < 3; c++) img.data[4 * i + c] = S.table[4 * i + c] * a + base[c] * (1 - a); img.data[4 * i + 3] = 255; }
    g.putImageData(img, 0, 0);
  }
  /** The two fields of a scale's ends, and the words under them. which: the scale they are of: with another one, nothing that was typed before counts any more. value(field): the end as it
   *  is now. A field that is being typed in, and one whose entry was refused, keep what was typed: the two ends of a new range come one after the other. */
  const ends = (row) => [...row.querySelectorAll("input[type=number]")];
  function fields(row, which, value) {
    if (row.dataset.which !== which) { row.dataset.which = which; took(row, null, true, ""); }
    for (const el of ends(row)) { const v = value(el); if (el !== document.activeElement && !el.hasAttribute("aria-invalid") && el.value !== v) el.value = v; }
  }
  /** What became of an entry in the field at: taken, and then the fields show the ends as they are; or refused. said: why, or what was taken instead. */
  function took(row, at, ok, said, value) {
    if (ok) for (const el of ends(row)) { el.removeAttribute("aria-invalid"); if (value) el.value = value(el); } else at.setAttribute("aria-invalid", "true");
    const p = row.nextElementSibling; if (p.textContent !== said) p.textContent = said;
  }
  /** An end of a scale as its field shows it. */
  const endOf = (color, level, k) => { const W = root.WeatherLayer, v = W.rangeOf(color, level)[k]; return String(Math.round(10 * (color === "temperature" ? W.toDeg(v) : v)) / 10); };
  const ticksOf = (S) => S.ticks.map(([x, s], i) => `<span style="left:${(100 * x).toFixed(1)}%"${x === 0 ? ` class="a"` : x === 1 ? ` class="z"` : ""}>${s}${i === S.ticks.length - 1 ? ` ${S.unit}` : ""}</span>`).join("");
  /** g: the card or the panel's rows; i: the layer's info(), null while it is off; st: the choices. */
  function render(g, i, st) {
    if (!g) return;
    const wind = st.weather === "wind" || st.weather === "both", clouds = st.weather === "clouds" || st.weather === "both", L = LEVELS.find(l => l.key === st.wxLevel);
    for (const el of g.querySelectorAll(".wx-if")) el.hidden = !(el.dataset.if === "wind" ? wind : clouds);
    put(g.querySelector(".wx-level"), wind ? (st.wxColor === "temperature" && L.tempSay) || L.say : "");
    const bare = g.querySelector("[data-wxcolor=none]"), inked = clouds && ["wind", "none"].includes(st.wxColor);   // (with clouds the wind's color is the trails', and None would be the same)
    if (bare.hidden !== clouds) bare.hidden = clouds;
    if (wind) {
      const S = scale(inked ? "none" : st.wxColor, st.wxLevel), box = g.querySelector(".wx-scale"), p = box.querySelector("p"), words = `${S.name}: ${S.ticks[0][1]} to ${S.ticks[S.ticks.length - 1][1]} ${S.unit}, from dark to light`;
      paint(box.querySelector("canvas"), S);
      const t = ticksOf(S); if (p.dataset.t !== t) { p.dataset.t = t; p.innerHTML = t; }
      if (box.getAttribute("aria-label") !== words) box.setAttribute("aria-label", words);
    }
    const own = root.WeatherLayer.own, box = g.querySelector(".wx-range"), color = inked ? "wind" : st.wxColor, T = color === "temperature";
    box.hidden = !wind || color === "rain";
    if (!box.hidden) {
      const r = root.WeatherLayer.rangeOf(color, st.wxLevel), u = root.WeatherLayer.usualRange(color, st.wxLevel);
      fields(box, `${color} ${st.wxLevel} ${T ? own.deg : ""}`, (el) => endOf(color, st.wxLevel, +el.dataset.wxend));
      box.querySelector(".wx-unit").hidden = T; box.querySelector(".wx-unit").textContent = "m/s";
      box.querySelector(".wx-deg").hidden = !T; for (const b of box.querySelectorAll("[data-wxdeg]")) b.setAttribute("aria-pressed", String(b.dataset.wxdeg === own.deg));
      box.querySelector(".wx-usual").disabled = r[0] === u[0] && r[1] === u[1];
    }
    const tip = g.querySelector("[data-wxtip]"); if (tip.checked !== own.tip) tip.checked = own.tip;
    put(g.querySelector(".wx-clouds"), clouds && st.wxClouds === "satellite" && i && i.seen ? `${i.picture} It shows high clouds best. The model's temperature tells them from cold ground.` : "");
    const say = g.querySelector(".wx-say"), said = i ? [i.say, i.loading ? "Loading." : ""].filter(Boolean).join(" ") : "";      // (read out by a screen reader when it changes, and so never hidden; the time is not, which changes every minute)
    if (say.textContent !== said) say.textContent = said;
    put(g.querySelector(".wx-time"), i ? [i.model, i.time].filter(Boolean).join(" ") : "");
    put(g.querySelector(".wx-credit"), clouds && st.wxClouds === "satellite" ? CREDIT_SEEN : "");
  }
  /** The weather's part of the present's key: the scale with its quantity and unit, the model's start and the time it is for. "" while it is off. width: of the window [px]; a phone gets fewer words. */
  function keyHtml(i, width = 1440) {
    if (!i) return "";
    const short = width < 700;
    const S = i.scale, about = i.bad || (i.say && !i.run) ? i.say : i.loading && !i.run ? "weather: loading" : `${i.seen && !i.wind ? "" : `${short ? "" : "NOAA's "}GFS model of ${i.run ? `${i.from}, for ${when(i.ms, i.run)}` : ""} UTC`}${i.seen ? `${i.wind ? "; clouds" : "Clouds"} in the satellites' infrared picture of ${when(i.seen, i.run || i.ms)} UTC` : i.wind && i.cloudy && width >= 1280 ? "; white: its clouds" : ""}${i.loading ? " (loading)" : ""}`;
    return `<span class="wx-key">${S && !i.bad ? `<span>${S.name}</span><span class="wx-scale key"><canvas width="256" height="1"></canvas><span>${ticksOf(S)}</span></span>` : !i.wind && !i.bad && !i.seen ? "<span>Clouds</span>" : ""}<span>${about}</span></span>`;
  }
  const keyPaint = (el, i) => { const cv = el.querySelector(".wx-key canvas"); if (cv && i && i.scale) paint(cv, i.scale); };
  /** The key in one line, for a phone (js/now-globe.js): what is drawn, and for when. */
  const soon = (ms) => when(ms, Date.now()).replace(/, \d{4}(?=,)/, "");   // (the day only where it is not today's, and no year: one line)
  const caption = (i) => (i.bad || (i.say && !i.run && !i.seen) ? i.say : i.loading && !i.run && !i.seen ? "Weather: loading" : i.seen && !i.wind ? `Clouds seen by satellites, ${soon(i.seen)} UTC` : `${i.scale ? i.scale.name : "Clouds"}${i.run ? `, for ${soon(i.ms)} UTC` : ""}`);

  // ── the address ──
  /** The choices an address names, or null where it names no weather. Anything it does not know is left out. */
  function fromLink(search) {
    const q = new URLSearchParams(search), mode = q.get("weather");
    if (!MODES.includes(mode) || mode === "off") return null;
    const pick = (k, list, usual) => (list.includes(q.get(k)) ? q.get(k) : usual);
    return { weather: mode, wxLevel: pick("level", LEVELS.map(l => l.key), "surface"), wxColor: pick("color", COLORS, "wind"), wxClouds: pick("clouds", ["model", "satellite"], "model"), wxPressure: q.get("pressure") === "1" };
  }
  /** Writes the choices into an address (a URL); while the weather is off none of them is there. */
  function toLink(url, st) {
    const q = url.searchParams, on = st.weather !== "off", wind = st.weather === "wind" || st.weather === "both", both = st.weather === "both", put = (k, v, usual) => { if (on && v !== usual) { if (q.get(k) !== v) q.set(k, v); } else if (q.has(k)) q.delete(k); };   // (an address without weather in it is left as it was written: a change of any part writes all of it anew)
    put("weather", st.weather, "off"); put("level", wind ? st.wxLevel : "surface", "surface"); put("color", wind && !(both && st.wxColor === "none") ? st.wxColor : "wind", "wind");
    put("clouds", st.weather === "wind" ? "model" : st.wxClouds, "model"); put("pressure", st.wxPressure ? "1" : "", "");
    if (url.search.includes("%3A")) url.search = url.search.replaceAll("%3A", ":");
    return url;
  }

  /** A change made in the card's row for the scale: the two ends as typed, the unit, Reset, the line at the pointer. Whether it was one of these. */
  function change(e, st) {
    const W = root.WeatherLayer, at = (q) => e.target.closest(q), color = ["wind", "none"].includes(st.wxColor) ? "wind" : st.wxColor;
    if (e.type === "click") {
      const deg = at("[data-wxdeg]"); if (deg) { W.setOwn({ deg: deg.dataset.wxdeg }); return true; }
      if (at("[data-wxusual]")) { W.setRange(color, st.wxLevel, null); took(at(".wx-range"), null, true, "", (el) => endOf(color, st.wxLevel, +el.dataset.wxend)); return true; }
      return false;
    }
    if (at("[data-wxtip]")) { W.setOwn({ tip: e.target.checked }); return true; }
    if (!at("[data-wxend]")) return false;
    const row = at(".wx-range"), T = color === "temperature", v = ends(row).map(x => (x.value.trim() === "" ? NaN : +x.value)).map(x => (T ? W.fromDeg(x) : x)), ok = W.setRange(color, st.wxLevel, v);
    const [least, most, width] = W.LIMIT[T ? "temperature" : "wind"], unit = T ? ` °${W.own.deg}` : " m/s", num = (x) => String(Math.round(10 * x) / 10).replace("-", "−"), deg = (x) => num(T ? W.toDeg(x) : x);
    const said = !ok ? `The upper end has to be at least ${num(T && W.own.deg === "F" ? width * 9 / 5 : width)}${unit} above the lower one. The scale stays as it was.` : v.some(x => x < least - 1e-6 || x > most + 1e-6) ? `The scale can go from ${deg(least)} to ${deg(most)}${unit}.` : "";
    took(row, e.target, ok, said, (el) => endOf(color, st.wxLevel, +el.dataset.wxend));
    return true;
  }

  root.WeatherCard = { paint, ticksOf, fields, took, change, html, phone, render, keyHtml, keyPaint, caption, fromLink, toLink };
})(typeof window === "undefined" ? globalThis : window);

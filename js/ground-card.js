/* The words of the ground data on the LEO view's two cards (2026-12-22): the Ground card (magnetometers, js/ground.js), and in the Aurora card the switch, the key and
 * the state of the airport reports (js/airsky.js). js/hso.js places the parts, keeps the choices and calls the two renders.
 */
(function (root) {
  "use strict";
  const ARROWS = ["field", "current"];
  const ARROW_TIP = { field: "The way the horizontal field changed.", current: "The change turned 90° clockwise, seen from above. An overhead current in that direction would cause it." };
  const ARROW_CAP = { field: "An arrow is the change in the horizontal field, drawn along the ground.",
                      current: "An arrow is the change turned 90° clockwise. An overhead current that way would cause it. It is not a measured current." };
  const EDGE_TIP = "All arrows have one scale. Near the edge of the globe the ground is seen at a slant, so an arrow looks shorter there.";
  const SKY_TIP = "The last report of an airport within 35 km, 70 minutes old at most. It does not dim or skip a camera.";

  /** The Ground card. */
  const html = `<section class="hs-card hs-ground" data-for="ground" data-key="ground" aria-label="Ground: magnetometers">
    <p class="hs-h"><b>Ground</b><span class="hv-seg hs-four" role="group" aria-label="What is drawn of the ground measurements"><button data-ground="off" title="Nothing is read or drawn.">Off</button><button data-ground="mag" title="Stations that measure the magnetic field on the ground">Magnetometers</button></span><button class="hs-min" type="button" data-min="groundMin"></button></p>
    <p class="hs-off">Magnetometer stations: the change from a quiet day.</p>
    <div class="hs-body">
    <div class="ac-skyrow"><span class="ac-lbl">Arrows</span><span class="hv-seg hs-four" role="group" aria-label="What the arrows show">${ARROWS.map(k => `<button data-arrows="${k}" title="${ARROW_TIP[k]}">${{ field: "Field change", current: "Rotated 90°" }[k]}</button>`).join("")}</span></div>
    <p class="ac-cap gc-what" title="${EDGE_TIP}"></p>
    <p class="gc-marks"><span><i class="gc-mk on"></i><em class="gc-have"></em></span><span><i class="gc-mk off"></i><em class="gc-none"></em></span></p>
    <p class="ac-cap gc-count"></p>
    <details class="hv-more ac-list gc-list" hidden><summary></summary><div role="group" aria-label="Magnetometer stations: each opens its record"></div></details>
    <p class="ac-hint gc-hint"></p>
    <p class="ac-credit gc-credit"></p>
    </div></section>`;
  /** The part of the Aurora card under the cameras' networks. */
  const skyHtml = () => `<div class="ac-air">
    <label class="hv-row" title="${SKY_TIP}"><input type="checkbox" data-view="skyReports"><span>Sky at each camera, from airport reports</span></label>
    <p class="ac-airkey">${root.AirSky.KEY.map(([k, word]) => `<span data-sky-key="${k}">${root.AirSky.svg(k)}${word}</span>`).join("")}</p>
    <p class="ac-cap ac-air-t"></p></div>`;

  /** The Ground card's lines. g: its element; info: scene.groundInfo(); st: { on, arrows }. */
  function render(g, info, st) {
    const put = (sel, s) => { const el = g.querySelector(sel); if (el.textContent !== (s || "")) el.textContent = s || ""; if (el.hidden !== !s) el.hidden = !s; };
    put(".gc-what", st.on ? `${ARROW_CAP[st.arrows]} ${info.base}` : "");
    put(".gc-count", info.count);
    put(".gc-have", `${info.have} with a value`); put(".gc-none", `${info.none} without`);
    for (const [sel, n] of [[".gc-have", info.have], [".gc-none", info.none]]) g.querySelector(sel).parentElement.hidden = !n;
    g.querySelector(".gc-marks").hidden = !info.stations.length;
    put(".gc-hint", st.on ? `${matchMedia("(pointer: coarse)").matches ? "Tap" : "Click"} a station for its record.${info.cda ? " Where one stands at a camera, the camera's window shows it." : ""}` : "");
    const all = g.querySelector(".gc-list"), key = info.stations.map(s => `${s.code}${s.on ? 1 : 0}`).join(",");
    all.hidden = !info.stations.length;
    if (all.dataset.k !== key) {
      const had = all.contains(document.activeElement) ? document.activeElement.dataset.magnet : null;
      all.dataset.k = key;
      all.querySelector("summary").textContent = `${info.stations.length} station${info.stations.length === 1 ? "" : "s"} in view`;
      all.querySelector("div").replaceChildren(...info.stations.map(s => {
        const b = document.createElement("button"), i = document.createElement("i"), says = `${s.name}, ${s.code}: ${s.on ? "with a value" : "without a value"}. Opens its record.`;
        b.type = "button"; b.dataset.magnet = s.code; b.className = s.on ? "on" : ""; b.title = `${s.name}. Opens its record.`; b.setAttribute("aria-label", says); i.className = `gc-mk ${s.on ? "on" : "off"}`; b.append(i, s.code); return b;
      }));
      if (had) { const b = all.querySelector(`[data-magnet="${had}"]`); if (b) b.focus(); }
    }
    put(".gc-credit", st.on ? `Magnetometers: INTERMAGNET and the national institutes (CC BY-NC 4.0 unless noted), through BGS${info.usgs ? ", and USGS" : ""}.${info.cda ? " CARISMA, THEMIS and GIMA, through NASA CDAWeb." : ""} Quiet days: GFZ (CC BY 4.0)${info.recent ? ", NOAA SWPC" : ""}. Each institute is named in its station's window.` : "");
  }
  /** The Aurora card's lines on the airport reports. g: the card; info: the layer's info(), or null before the first frame; cameras: any that day. */
  function renderSky(g, info, cameras) {
    const box = g.querySelector(".ac-air"); if (!box) return;
    box.hidden = !cameras;
    const on = !!(info && info.on), says = box.querySelector(".ac-air-t"), words = on ? `Airports within 35 km, through the Iowa Environmental Mesonet.${info.says ? ` ${info.says}` : ""}` : "";
    box.querySelector(".ac-airkey").hidden = !on;
    box.querySelector('[data-sky-key="low"]').hidden = !(on && info.low);   // (named only when it is on the globe)
    if (says.textContent !== words) says.textContent = words;
    says.hidden = !words;
  }

  root.GroundCard = { ARROWS, html, skyHtml, render, renderSky };
  if (typeof module !== "undefined" && module.exports) module.exports = root.GroundCard;
})(typeof window !== "undefined" ? window : globalThis);

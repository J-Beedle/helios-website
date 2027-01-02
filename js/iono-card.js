/* The words of the ionosphere on the LEO view (2026-12-31): its card beside Weather, Ground and Aurora, its rows in the View panel of a phone, its part of the present's key, and its state
 * in the page's address. js/iono-layer.js draws and knows; js/hso.js places the card, keeps the choices and calls render. It is made like js/weather-card.js and has its styles.
 *
 * In the address: ?ionosphere=tec | anomaly | height | density | radio.
 */
(function (root) {
  "use strict";
  const { Q, MODES, ELECTRONS, scale, own, setOwn, setRange, rangeOf } = root.IonoLayer, { paint, ticksOf, fields, took } = root.WeatherCard;
  const KIND = { off: ["Off", "Nothing is read or drawn."], electrons: ["Electrons", "The electrons of the ionosphere, from NOAA's GloTEC. A map is 2.5 MB."], radio: ["Radio", "Which radio waves the lower ionosphere absorbs, from NOAA's D-RAP"] };
  const kindOf = (mode) => (mode === "off" || mode === "radio" ? mode : "electrons");
  const seg = (name, of, words, label) => `<span class="hv-seg hs-four" role="group" aria-label="${label}">${of.map(k => `<button type="button" data-${name}="${k}" title="${words[k][1]}">${words[k][0]}</button>`).join("")}</span>`;
  const QUANTITY = Object.fromEntries(ELECTRONS.map(k => [k, [Q[k].label, { tec: "Total electron content", anomaly: "TEC against its median of 30 days", height: "Height of the peak, hmF2", density: "Density at the peak, NmF2" }[k]]]));
  const OFF = "The electrons high above, and the radio waves they absorb. Two NOAA models.";
  const body = `<div class="ac-skyrow io-if"><span class="ac-lbl">Map</span>${seg("ioq", ELECTRONS, QUANTITY, "Which quantity of the ionosphere")}</div>
    <p class="ac-cap io-what"></p>
    <div class="wx-scale" role="img"><canvas width="256" height="1"></canvas><p></p></div>
    <div class="wx-range"><span class="ac-lbl">Range</span><span class="io-pm">±</span><input type="number" step="any" data-ioend="0" aria-label="The scale's lower end"><span class="io-to">to</span><input type="number" step="any" data-ioend="1" aria-label="The scale's upper end"><span class="wx-unit"></span><button type="button" class="wx-usual" data-iousual>Reset</button></div><p class="ac-cap wx-no" role="status"></p>
    <label class="hv-row io-if"><input type="checkbox" data-iodim><span>Dim cells without GNSS data</span></label>
    <label class="hv-row"><input type="checkbox" data-iotip><span>Values at the pointer</span></label>`;

  /** The card. */
  const html = `<section class="hs-card hs-iono" data-for="iono" data-key="iono" aria-label="Ionosphere: electrons and radio absorption">
    <p class="hs-h"><b>Ionosphere</b>${seg("iokind", ["off", "electrons", "radio"], KIND, "What is drawn of the ionosphere")}<button class="hs-min" type="button" data-min="ionoMin"></button></p>
    <p class="hs-off">${OFF}</p>
    <div class="hs-body">${body}
    <p class="ac-cap io-say" role="status"></p>
    <p class="ac-cap io-time"></p>
    </div></section>`;
  /** The same in the View panel of a narrow page, of the present or the past, where the card is left out for lack of room (css/iono.css): one more card there took the room of the
   *  magnetometers' key. */
  const phone = `<div class="hv-grp io-rows" data-for="leo"><p class="hv-h">Ionosphere</p><div class="hv-seg" role="group" aria-label="What is drawn of the ionosphere">${["off", "electrons", "radio"].map(k => `<button type="button" data-iokind="${k}">${KIND[k][0]}</button>`).join("")}</div><div class="io-phone">${body}<p class="hv-cap io-say" role="status"></p><p class="hv-cap io-time"></p></div></div>`;

  /** An end of a quantity's scale as its field shows it. */
  const endOf = (k) => (el) => String(+(rangeOf(k)[+el.dataset.ioend] / (Q[k].per || 1)).toPrecision(4));
  const put = (el, s) => { if (!el) return; if (el.textContent !== (s || "")) el.textContent = s || ""; if (el.hidden !== !s) el.hidden = !s; };
  /** g: the card or the panel's rows; i: the layer's info(), null while it is off; st: the choices { iono, ionoDim }. */
  function render(g, i, st) {
    if (!g) return;
    const k = st.iono, some = k !== "off", electrons = some && k !== "radio", q = some ? Q[k] : null;
    for (const el of g.querySelectorAll(".io-if")) el.hidden = !electrons;
    put(g.querySelector(".io-what"), q ? (i && i.what) || q.say : "");
    const box = g.querySelector(".wx-scale"), row = g.querySelector(".wx-range"); box.hidden = row.hidden = !some;
    put(g.querySelector(".hs-h b"), k === "radio" ? "Radio" : "Ionosphere");   // (as the lens that shows it)
    if (some) {
      const S = scale(k), p = box.querySelector("p"), words = `${S.name}: ${S.ticks[0][1]} to ${S.ticks[S.ticks.length - 1][1]} ${S.unit}, ${q.both ? "from blue to red" : "from dark to light"}`, t = ticksOf(S), r = rangeOf(k);
      paint(box.querySelector("canvas"), S); if (p.dataset.t !== t) { p.dataset.t = t; p.innerHTML = t; } if (box.getAttribute("aria-label") !== words) box.setAttribute("aria-label", words);
      fields(row, k, endOf(k));
      row.querySelector("[data-ioend='0']").hidden = row.querySelector(".io-to").hidden = !!q.both; row.querySelector(".io-pm").hidden = !q.both;
      put(row.querySelector(".wx-unit"), q.field || q.unit);
      row.querySelector(".wx-usual").disabled = r[0] === q.usual[0] && r[1] === q.usual[1];
    }
    const dim = g.querySelector("[data-iodim]"), tip = g.querySelector("[data-iotip]"), on = root.WeatherLayer.own.tip; if (dim.checked !== !!st.ionoDim) dim.checked = !!st.ionoDim; if (tip.checked !== on) tip.checked = on;
    const say = g.querySelector(".io-say"), said = i ? [i.say, i.loading ? "Loading." : ""].filter(Boolean).join(" ") : ""; if (say.textContent !== said) say.textContent = said;   // (read out by a screen reader when it changes, and so never hidden)
    put(g.querySelector(".io-time"), i ? [i.model, i.time].filter(Boolean).join(" ") : "");
  }
  /** What stands after the time of a map with cells that have no value, or of D-RAP's without absorption; "" for any other. short: in a phone's one line. */
  const tail = (i, short) => { const no = short ? "none" : "no absorption"; return i.none ? `: ${no} now` : i.lacks === "all" ? ": no values" : i.lacks ? `${i.zero ? `: ${no}` : ""}, part unknown` : ""; };
  /** The ionosphere's part of the present's key: the scale with its quantity and unit, the model and the time of its map. "" while it is off. width: of the window [px]. */
  function keyHtml(i, width = 1440) {
    if (!i) return "";
    const name = i.radio ? "D-RAP" : "GloTEC", about = i.bad ? i.say : i.map ? `${width < 700 ? "" : "NOAA's "}${name} model, map of ${i.at} UTC${i.ok ? tail(i) : i.loading ? " (loading)" : " (the time moves)"}` : i.say || "ionosphere: loading";
    return `<span class="wx-key io-key">${i.scale ? `<span>${i.scale.name}</span><span class="wx-scale key"><canvas width="256" height="1"></canvas><span>${ticksOf({ ticks: i.scale.short, unit: i.scale.unit })}</span></span>` : ""}<span>${about}</span></span>`;
  }
  const keyPaint = (el, i) => { const cv = el.querySelector(".io-key canvas"); if (cv && i && i.scale) paint(cv, i.scale); };
  /** The key in one line, for a phone (js/now-globe.js): what is drawn, and the time of its map. */
  const caption = (i) => (i.bad || !i.map ? i.say || "Ionosphere: loading" : `${i.scale ? i.scale.name.replace(/^TEC$/, "Total electron content") : "Ionosphere"}, map of ${i.at} UTC${tail(i, true)}`);

  // ── the address ──
  /** The choice an address names, or null. */
  const fromLink = (search) => { const k = new URLSearchParams(search).get("ionosphere"); return MODES.includes(k) && k !== "off" ? { iono: k, ...(k === "radio" ? {} : { ionoPick: k }) } : null; };
  /** Writes the choice into an address (a URL); while the layer is off it is not there. */
  function toLink(url, st) {
    const q = url.searchParams; if (st.iono !== "off") { if (q.get("ionosphere") !== st.iono) q.set("ionosphere", st.iono); } else if (q.has("ionosphere")) q.delete("ionosphere"); else return url;
    if (url.search.includes("%3A")) url.search = url.search.replaceAll("%3A", ":");
    return url;
  }

  /** A click or a change in the card or the rows: takes it into the choices { iono, ionoPick, ionoDim, ionoOwn }. Whether it was one of theirs. */
  function change(e, st) {
    const at = (s) => e.target.closest(s);
    if (e.type === "click") {
      const kind = at("[data-iokind]"), q = at("[data-ioq]");
      if (kind) st.iono = kind.dataset.iokind === "electrons" ? st.ionoPick : kind.dataset.iokind;
      else if (q) st.iono = st.ionoPick = q.dataset.ioq;
      else if (at("[data-iousual]")) { setRange(st.iono, null); took(at(".wx-range"), null, true, "", endOf(st.iono)); }
      else return false;
    } else if (at("[data-iodim]")) st.ionoDim = e.target.checked;
    else if (at("[data-iotip]")) root.WeatherLayer.setOwn({ tip: e.target.checked });
    else if (at("[data-ioend]")) {
      const row = at(".wx-range"), q = Q[st.iono], per = q.per || 1, v = [...row.querySelectorAll("[data-ioend]")].map(x => (x.hidden ? 0 : x.value.trim() === "" ? NaN : +x.value * per)), ok = setRange(st.iono, v);
      const [least, most, width] = q.limit, unit = ` ${q.field || q.unit}`, num = (x) => String(+(x / per).toPrecision(4)), used = q.both ? [v[1]] : v;
      const said = !ok ? `${q.both ? `The end has to be ${num(width / 2)}${unit} or more.` : `The upper end has to be at least ${q.log ? `${width} times the lower one` : `${num(width)}${unit} above the lower one`}.`} The scale stays as it was.` : used.some(x => x < least * (1 - 1e-9) || x > most * (1 + 1e-9)) ? `The scale can go ${q.both ? "" : `from ${num(least)} `}to ${num(most)}${unit}.` : "";
      took(row, e.target, ok, said, endOf(st.iono));
    } else return false;
    st.ionoOwn = { ranges: own.ranges };
    return true;
  }
  /** The choices as they were kept, taken into st; what is not one is left out. The layer itself is off at every opening of the page, but for an address that names it. */
  function restore(saved, st) {
    if (ELECTRONS.includes(saved.ionoPick)) st.ionoPick = saved.ionoPick;
    for (const k of ["ionoDim", "ionoMin"]) if (typeof saved[k] === "boolean") st[k] = saved[k];
    if (saved.ionoOwn && typeof saved.ionoOwn === "object") { setOwn(saved.ionoOwn); st.ionoOwn = { ranges: own.ranges }; }
  }
  /** Which buttons are pressed. each(selector, f) goes over the card's and the panel's. */
  function press(each, st) {
    each("[data-iokind]", b => b.setAttribute("aria-pressed", String(b.dataset.iokind === kindOf(st.iono)))); each("[data-ioq]", b => b.setAttribute("aria-pressed", String(b.dataset.ioq === st.iono)));
    each(".io-phone", el => { el.hidden = st.iono === "off"; });
  }

  root.IonoCard = { html, phone, render, press, keyHtml, keyPaint, caption, fromLink, toLink, change, restore, START: { iono: "off", ionoPick: "tec", ionoDim: false, ionoMin: false } };
})(typeof window === "undefined" ? globalThis : window);

/* The lenses of the present's globe (2026-12-31): one row of buttons, each of which shows one thing on the globe in one click. Aurora is the view as it opens. A lens sets the layers
 * of js/hso.js (viewOptions, `st`) and nothing else: the layers' own files ask, draw and explain. js/hso.js places the row and the cards that belong to a lens.
 *
 * Which lens is lit is read from what is drawn, and never remembered: where one thing is drawn it is that one's, and where two are, or none, no button is lit.
 * What was last picked within a lens (the wind alone, another map of the ionosphere) is there again when the reader comes back to it.
 *
 *   Lens.of(st)            the lens that fits what is drawn, or null
 *   Lens.set(key, st)      the changes of `st` that show it; "none" puts all away
 *   Lens.keep(st)          remembers what is picked in each layer that is on
 *   Lens.layers(st)        which layers are on; Lens.flip(key, st): the changes that switch one on or off beside the others
 *   Lens.CARDS[key]        the cards in the column that belong to it
 *   Lens.html, Lens.chips  the row, and the View panel's buttons for several layers at a time
 *   Lens.search(search)    an address's search part with the lens it names written out as its layer; Lens.fromLink(search), Lens.toLink(url, st)
 *
 * In the address: ?lens=weather | radio | ionosphere | events | satellites (aurora is the one without a name there; "none" is a globe without any), beside the layers' own words where
 * they are not the lens's usual ones: ?t=now&lens=weather&weather=wind&level=850.
 *
 * st.lensed: the aurora was put away by a lens and not by its own switch. Then the cameras' marks go too (but while the button Cameras is pressed), and the aurora is back at the next
 * opening of the page. st.auroraPick, st.groundPick, st.wxPick, st.satPick: what was last on.
 */
(function (root) {
  "use strict";
  const LENSES = [
    { key: "aurora", name: "Aurora", tip: "NOAA's aurora forecast, and the cameras on the ground", cards: ["aurora", "ground"], set: (st) => ({ aurora: st.auroraPick || "both", ground: st.groundPick || "off", lensed: false }) },
    { key: "weather", name: "Weather", tip: "The wind and the clouds of a forecast model", cards: ["weather"], word: ["weather", "both"], set: (st) => ({ weather: st.wxPick || "both" }) },
    { key: "radio", name: "Radio", tip: "Which radio waves the lower ionosphere absorbs, from NOAA's model D-RAP", cards: ["iono"], word: ["ionosphere", "radio"], set: () => ({ iono: "radio" }) },
    { key: "ionosphere", name: "Ionosphere", tip: "The electrons of the ionosphere, from NOAA's model GloTEC", cards: ["iono"], word: ["ionosphere", "tec"], set: (st) => ({ iono: st.ionoPick || "tec" }) },
    { key: "events", name: "Earth events", tip: "Recent earthquakes, volcanoes, severe storms, large wildfires and icebergs", cards: ["nature"], word: ["nature", "all"], set: (st) => ({ nature: "on", ...(st.natKinds ? {} : { natKinds: root.NatureLayer ? root.NatureLayer.ALL.join(".") : "" }) }) },
    { key: "satellites", name: "Satellites", tip: "Space stations, weather and science satellites, at approximate places", cards: ["satellites"], word: ["satellites", "named"], set: (st) => ({ satellites: st.satPick || "named" }) },
  ];
  const BY = Object.fromEntries(LENSES.map(l => [l.key, l])), CARDS = Object.fromEntries(LENSES.map(l => [l.key, l.cards]));
  const AWAY = { aurora: "off", ground: "off", weather: "off", iono: "off", nature: "off", satellites: "off", lensed: true };

  const layers = (st) => ({
    aurora: st.aurora !== "off", weather: st.weather !== "off", radio: st.iono === "radio", ionosphere: st.iono !== "off" && st.iono !== "radio", events: st.nature === "on" && !!st.natKinds,
    satellites: st.satellites !== "off", magnetometers: st.ground === "mag",
  });
  function of(st) {
    const on = layers(st), of1 = LENSES.map(l => l.key).filter(k => on[k]);
    return of1.length === 1 && (!on.magnetometers || of1[0] === "aurora") ? of1[0] : null;   // (the magnetometers are the aurora's second reading)
  }
  const set = (key, st) => ({ ...AWAY, ...(BY[key] ? BY[key].set(st) : {}) });
  /** One of them more or less. The weather and the ionosphere each color the whole globe: one of the two puts the other away. */
  function flip(key, st) {
    const on = layers(st)[key];
    if (key === "magnetometers") return { ground: on ? "off" : "mag" };
    if (key === "aurora") return on ? { aurora: "off", lensed: true } : { aurora: st.auroraPick || "both", lensed: false };
    if (on) return { weather: { weather: "off" }, radio: { iono: "off" }, ionosphere: { iono: "off" }, events: { nature: "off" }, satellites: { satellites: "off" } }[key];
    return { ...BY[key].set(st), ...(key === "weather" ? { iono: "off" } : key === "radio" || key === "ionosphere" ? { weather: "off" } : {}) };
  }
  function keep(st) {
    if (st.aurora !== "off") { st.auroraPick = st.aurora; st.groundPick = st.ground; st.lensed = false; }
    if (st.weather !== "off") st.wxPick = st.weather;
    if (st.satellites !== "off") st.satPick = st.satellites;
  }

  const html = LENSES.map(l => `<button type="button" data-lens="${l.key}" aria-pressed="false" title="${l.tip}">${l.name}</button>`).join("");
  const chip = (k, name, tip) => `<button type="button" data-layer="${k}" aria-pressed="false" title="${tip}">${name}</button>`;
  const chips = `<p class="hv-h">Layers</p><div class="hs-chips" role="group" aria-label="The layers on the globe, several at a time">${chip("aurora", "Aurora", BY.aurora.tip)}${chip("magnetometers", "Magnetometers", "Stations that measure the magnetic field on the ground")}${LENSES.slice(1).map(l => chip(l.key, l.name, l.tip)).join("")}</div><p class="hv-cap">A lens shows one of these. Here you can have several together.</p>`;

  // ── the address ──
  const fromLink = (search) => { const k = new URLSearchParams(search).get("lens"); return BY[k] || k === "none" ? k : null; };
  function written(search) {
    const q = new URLSearchParams(search), l = BY[q.get("lens")]; if (!l || !l.word || q.has(l.word[0])) return search;
    q.set(...l.word); return `?${q}`;
  }
  /** Writes the lens into an address (a URL) that has the layers' own words already, and leaves out the word that says no more than the lens. */
  function toLink(url, st) {
    const q = url.searchParams, k = of(st), on = layers(st), v = k ? (k === "aurora" ? null : k) : on.aurora ? null : "none";
    if (v === null) { if (!q.has("lens")) return url; q.delete("lens"); }
    else { if (q.get("lens") !== v) q.set("lens", v); const w = BY[v] && BY[v].word; if (w && q.get(w[0]) === w[1]) q.delete(w[0]); }
    if (url.search.includes("%3A")) url.search = url.search.replaceAll("%3A", ":");
    return url;
  }

  const Lens = { LENSES, CARDS, of, set, keep, layers, flip, html, chips, fromLink, search: written, toLink };
  if (typeof module !== "undefined" && module.exports) module.exports = Lens;
  root.Lens = Lens;
})(typeof window === "undefined" ? globalThis : window);

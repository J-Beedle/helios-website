/* The lenses of the present's globe (2026-12-31): each shows one thing in one click, from the panel of one button, "Lens". Space weather is the view as it opens: the aurora on the globe, and the
 * readings with their charts beside and under it. Under every other lens these are away, and the globe has their room, with one thin line of time at its foot (js/now-globe.js, "a quiet lens"). Aurora is
 * the same globe without the readings. A lens sets the layers of js/hso.js (viewOptions, `st`) and whether the readings stand, and nothing else: the layers' own files ask, draw and explain. js/hso.js has
 * the button, its panel and the cards that belong to a lens.
 *
 * Which lens is on is read from what is shown: where one layer is drawn it is that one's, and the aurora's is Space weather where the readings stand. Where more are drawn, the button says how many, and the one
 * picked last leads. The readings are Space weather's: they stay with every layer that is put beside it ("Also show", an address from before the lenses such as ?t=now&weather=both), and go when another
 * lens is picked. What was last picked within a lens (the wind alone, another map of the ionosphere) is there again when the reader comes back to it.
 *
 *   Lens.of(st)            the lens that fits what is shown, or null
 *   Lens.quiet(search)     whether the page opens without the readings at this address (js/now-globe.js and js/hso-now.js ask it before the view is there: this file loads before them)
 *   Lens.set(key, st)      the changes of `st` that show it; "none" puts all away
 *   Lens.keep(st)          remembers what is picked in each layer that is on
 *   Lens.layers(st)        which layers are on; Lens.flip(key, st): the changes that switch one on or off beside the others
 *   Lens.CARDS[key]        the cards in the column that belong to it
 *   Lens.html              the panel's seven buttons
 *   Lens.says(st)          what the button names: "Space weather", "2 layers", "None"
 *   Lens.also, Lens.besides(key)  the panel's buttons for more layers, and those of them that can lie beside a lens
 *   Lens.search(search)    an address's search part with the lens it names written out as its layer; Lens.fromLink(search), Lens.toLink(url, st)
 *   Lens.beside(key, st)   the changes for a moment of the past, which has no lenses: the lens's layer beside the aurora, for there only the Aurora card could bring the aurora back
 *   Lens.leave(url, ms)    the address of another moment, from the present's: the layers go along that have something of that moment; none of them with { bare: true }
 *   Lens.left(from, t, to) notes, for this tab alone, which lens the present had when the reader went from it (from: its search part, t: "now") to another moment (to: its ?t=); Lens.back(t) is that lens, for the
 *                          button Now of a moment reached in that way, or null. Somebody who looks at the weather of yesterday comes back to the weather and not to the readings
 *
 * In the address: ?lens=aurora | weather | radio | ionosphere | events | satellites (Space weather is the one without a name there, and lens=space opens it too; "none" is a globe without any), beside the
 * layers' own words where they are not the lens's usual ones: ?t=now&lens=weather&weather=wind&level=850.
 *
 * st.readings: the readings and their charts stand. Space weather sets it, every other lens takes it away, and no layer's switch changes it.
 * st.lensed: the aurora was put away by a lens and not by its own switch. Then the cameras' marks go too (but while the button Cameras is pressed), and the aurora is back at the next
 * opening of the page. st.auroraPick, st.groundPick, st.wxPick, st.satPick: what was last on.
 */
(function (root) {
  "use strict";
  const light = (st) => ({ aurora: st.auroraPick || "both", ground: st.groundPick || "off", lensed: false });
  const LENSES = [
    { key: "space", name: "Space weather", tip: "The state of the day in readings and charts, with NOAA's aurora forecast and the cameras on the ground", cards: ["aurora", "ground"], set: (st) => ({ ...light(st), readings: true }) },
    { key: "aurora", name: "Aurora", tip: "NOAA's aurora forecast, and the cameras on the ground", cards: ["aurora", "ground"], set: light },
    { key: "weather", name: "Weather", tip: "The wind and the clouds of a forecast model", cards: ["weather"], word: ["weather", "both"], set: (st) => ({ weather: st.wxPick || "both" }) },
    { key: "radio", name: "Radio", tip: "Which radio waves the lower ionosphere absorbs, from NOAA's model D-RAP", cards: ["iono"], word: ["ionosphere", "radio"], set: () => ({ iono: "radio" }) },
    { key: "ionosphere", name: "Ionosphere", tip: "The electrons of the ionosphere, from NOAA's model GloTEC", cards: ["iono"], word: ["ionosphere", "tec"], set: (st) => ({ iono: st.ionoPick || "tec" }) },
    { key: "events", name: "Earth events", tip: "Recent earthquakes, volcanoes, severe storms, large wildfires and icebergs, and the tectonic plates", cards: ["nature"], word: ["nature", "all"], set: (st) => ({ nature: "on", ...(st.natKinds ? {} : { natKinds: root.NatureLayer ? root.NatureLayer.ALL.join(".") : "" }) }) },
    { key: "satellites", name: "Satellites", tip: "Space stations, weather and science satellites, at approximate places", cards: ["satellites"], word: ["satellites", "named"], set: (st) => ({ satellites: st.satPick || "named" }) },
  ];
  const BY = Object.fromEntries(LENSES.map(l => [l.key, l])), CARDS = Object.fromEntries(LENSES.map(l => [l.key, l.cards]));
  const LAYERS = LENSES.filter(l => l.key !== "space");         // (Space weather is the aurora's layer with the readings, no layer of its own)
  const AWAY = { aurora: "off", ground: "off", weather: "off", iono: "off", nature: "off", satellites: "off", lensed: true, readings: false };

  const layers = (st) => ({
    aurora: st.aurora !== "off", weather: st.weather !== "off", radio: st.iono === "radio", ionosphere: st.iono !== "off" && st.iono !== "radio", events: st.nature === "on" && !!st.natKinds,
    satellites: st.satellites !== "off", magnetometers: st.ground === "mag",
  });
  function of(st) {
    const on = layers(st), of1 = LAYERS.map(l => l.key).filter(k => on[k]);
    if (st.readings && (on.aurora ? of1.length === 1 : !of1.length && !st.lensed)) return "space";   // (also with the aurora put away by its card's own switch: the readings are what the lens shows)
    return of1.length === 1 && (!on.magnetometers || of1[0] === "aurora") ? of1[0] : null;   // (the magnetometers are the aurora's second reading)
  }
  function says(st) {
    const k = of(st), n = Object.values(layers(st)).filter(Boolean).length;
    return k ? BY[k].name : !n ? "None" : n === 1 ? "Magnetometers" : `${n} layers`;
  }
  /** The layers that can lie beside a lens: the weather, the radio waves and the ionosphere each color the whole globe, so none of these three beside another of them. */
  const FULL = ["weather", "radio", "ionosphere"];
  const besides = (key) => ["aurora", "magnetometers", ...LAYERS.slice(1).map(l => l.key)].filter(k => k !== (key === "space" ? "aurora" : key) && !(FULL.includes(key) && FULL.includes(k)));
  const set = (key, st) => ({ ...AWAY, ...(BY[key] ? BY[key].set(st) : {}) });
  const beside = (key, st) => (key !== "space" && key !== "aurora" && BY[key] ? { ...BY[key].set(st), lensed: false } : {});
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
  const also = `<p class="hv-h">Also show</p><div class="hs-chips" role="group" aria-label="More layers beside this lens">${chip("aurora", "Aurora", BY.aurora.tip)}${chip("magnetometers", "Magnetometers", "Stations that measure the magnetic field on the ground")}${LAYERS.slice(1).map(l => chip(l.key, l.name, l.tip)).join("")}</div>`;

  // ── the address ──
  const fromLink = (search) => { const k = new URLSearchParams(search).get("lens"); return BY[k] || k === "none" ? k : null; };
  const quiet = (search) => { const k = fromLink(search); return k !== null && k !== "space"; };
  function written(search) {
    const q = new URLSearchParams(search), l = BY[q.get("lens")]; if (!l || !l.word || q.has(l.word[0])) return search;
    q.set(...l.word); return `?${q}`;
  }
  /** Writes the lens into an address (a URL) that has the layers' own words already, and leaves out the word that says no more than the lens. */
  function toLink(url, st) {
    const q = url.searchParams, v = st.readings ? null : of(st) || (layers(st).aurora ? "aurora" : "none");   // (with the readings it is Space weather, whatever lies beside it)
    if (v === null) { if (!q.has("lens")) return url; q.delete("lens"); }
    else { if (q.get("lens") !== v) q.set("lens", v); const w = BY[v] && BY[v].word; if (w && q.get(w[0]) === w[1]) q.delete(w[0]); }
    if (url.search.includes("%3A")) url.search = url.search.replaceAll("%3A", ":");
    return url;
  }

  /** The words of each layer in an address, and the first moment [ms] that it has something of: GFS's hours in NOAA's archive, GloTEC's list of 31 days, D-RAP's newest map alone, the
   *  events of now, orbits seven days old. */
  const HOUR = 3600e3, DAY = 24 * HOUR, WORDS = { weather: ["weather", "level", "color", "clouds", "pressure"], ionosphere: ["ionosphere"], nature: ["nature"], satellites: ["satellites"] };
  const SINCE = { weather: () => Date.UTC(2021, 0, 1), ionosphere: (now, v) => now - (v === "radio" ? HOUR / 2 : 31 * DAY), nature: (now) => now - 36 * HOUR, satellites: (now) => now - 7 * DAY };
  function leave(url, ms, { bare = false, now = Date.now() } = {}) {
    const to = new URL(written(url.search) || "?", url), q = to.searchParams; to.hash = url.hash; q.delete("lens");
    for (const [k, words] of Object.entries(WORDS)) if (q.has(k) && (bare || !(ms >= SINCE[k](now, q.get(k))))) for (const w of words) q.delete(w);
    return to;
  }

  // (by the moments' own words in the address: one reached in another way, from the site's list of events, has nothing to go back to)
  const LEFT = "helios-live-left", noted = () => { try { const o = JSON.parse(root.sessionStorage.getItem(LEFT)); return o && Array.isArray(o.at) ? o : null; } catch (e) { return null; } };
  function left(from, t, to) {
    const o = t === "now" ? { lens: fromLink(from), at: [] } : noted();
    if (!o || (t !== "now" && !o.at.includes(t))) return;
    o.at = [...o.at, to].slice(-40);
    try { root.sessionStorage.setItem(LEFT, JSON.stringify(o)); } catch (e) { /* the browser keeps nothing: Now opens with Space weather */ }
  }
  const back = (t) => { const o = noted(); return o && o.at.includes(t) && fromLink(`?lens=${o.lens}`) || null; };

  const Lens = { LENSES, CARDS, says, also, besides, of, quiet, set, beside, keep, layers, flip, html, fromLink, search: written, toLink, leave, left, back };
  if (typeof module !== "undefined" && module.exports) module.exports = Lens;
  root.Lens = Lens;
})(typeof window === "undefined" ? globalThis : window);

/* The words of the natural events on the LEO view (2026-12-31): their card beside Aurora, Ground and Weather, their rows in the View panel of a phone, their part of the present's key, and
 * their state in the page's address. js/nature-layer.js asks, draws and knows; js/hso.js places the card, keeps the choices and calls render.
 *
 * In the address: ?nature=all, or the kinds with a dot between them: ?nature=quakes.volcanoes.storms.fires.ice.plates
 */
(function (root) {
  "use strict";
  const { KINDS, EVENTS, ALL, PLATES, LARGEST, svg } = root.NatureLayer, KIND = Object.fromEntries([...KINDS, PLATES].map(k => [k.key, k]));
  const TIP = {
    quakes: "Magnitude 4.5 and up, of the past day. The mark grows with the magnitude. USGS renews its list every minute; this page asks for it every 15 minutes.",
    volcanoes: "Volcanoes with activity in a report of the last 60 days",
    storms: "Tropical cyclones and other severe storms at their last known position, with the way they came. Filled: a sustained wind of 64 kt or more.",
    fires: `The ${LARGEST} largest open wildfires by area, reported in the last 14 days. Prescribed fires are left out.`,
    ice: "Large icebergs at their last known position, 30 days old at most",
    plates: "The boundaries of the Earth's plates. Teeth mark a subduction zone. They stand on the plate that stays above.",
  };
  const OFF = "Earthquakes, volcanoes, severe storms, large wildfires and icebergs of the last days, and the tectonic plates.", CREDIT = "Earthquakes: USGS. The other events: NASA's EONET", PLATED = "Plates: Bird (2003), through Ahlenius, Nordpil (ODC-By 1.0).";
  const seg = (more = "") => `<span class="hv-seg two${more}" role="group" aria-label="Earth events"><button type="button" data-nature="off" title="Nothing is read or drawn.">Off</button><button type="button" data-nature="on" title="Marks at recent events">On</button></span>`;
  const rows = [...KINDS, PLATES].map(k => `<label class="hv-row nat-row" title="${TIP[k.key]}"><input type="checkbox" data-natkind="${k.key}">${svg(k.key)}<span>${k.name}<small data-natsay="${k.key}"></small></span></label>`).join("");
  const list = `<details class="hv-more ac-list nat-list" hidden><summary></summary><div role="group" aria-label="The events drawn: each opens its card"></div></details>`;

  /** The card. */
  const html = `<section class="hs-card hs-nature" data-for="nature" data-key="nature" aria-label="Earth events">
    <p class="hs-h"><b>Earth events</b>${seg(" hs-onoff")}<button class="hs-min" type="button" data-min="natureMin"></button></p>
    <p class="hs-off">${OFF}</p>
    <div class="hs-body">${rows}
    <p class="ac-cap nat-say" role="status"></p>
    ${list}
    <p class="ac-credit gc-credit nat-credit"></p>
    </div></section>`;
  /** The same in the View panel, where the cards are left out for lack of room. */
  const phone = `<p class="hv-h">Earth events</p>${seg()}<div class="nat-phone">${rows}<p class="hv-cap nat-say" role="status"></p><p class="hv-cap nat-credit"></p></div>`;

  const put = (el, s) => { if (!el) return; if (el.textContent !== (s || "")) el.textContent = s || ""; };
  const listed = (st) => String(st.natKinds || "").split(".").filter(k => ALL.includes(k));
  /** g: the card or the panel's rows; i: the layer's info(), null while it is off; st: the choices. */
  function render(g, i, st) {
    if (!g) return;                                          // (no card at a moment from the past)
    const on = listed(st);
    for (const k of ALL) {
      const box = g.querySelector(`[data-natkind="${k}"]`), say = g.querySelector(`[data-natsay="${k}"]`);
      if (box.checked !== on.includes(k)) box.checked = on.includes(k);
      put(say, i ? i.kinds[k].say : ""); say.hidden = !say.textContent;
    }
    put(g.querySelector(".nat-say"), i ? i.say : "");
    const c = g.querySelector(".nat-credit"), more = i && i.sources.length ? `, from ${i.sources.join(", ")}` : "", full = i ? [EVENTS.some(k => i.kinds[k].on) && `${CREDIT}${more}.`, i.kinds.plates.on && PLATED].filter(Boolean).join(" ") : "";
    put(c, full); if (c.title !== full) c.title = full;
    // every event drawn as a button: the marks on the globe can be reached with a pointer only. The names are from outside: they are set as text
    const all = g.querySelector(".nat-list"); if (!all) return;
    const L = i ? i.list : [], key = JSON.stringify([L, i && i.picked]);
    all.hidden = !L.length;
    if (all.dataset.k === key) return;
    const inside = all.contains(document.activeElement) ? document.activeElement.dataset.natgo : null;
    all.dataset.k = key;
    all.querySelector("summary").textContent = L.length === 1 ? "The event" : `The ${L.length} events`;
    all.querySelector("div").replaceChildren(...L.map((x) => {
      const b = document.createElement("button"), s = document.createElement("i"), t = document.createElement("span");
      b.type = "button"; b.dataset.natgo = x.id; b.setAttribute("aria-label", `${KIND[x.kind].one}: ${x.text}. Shows it on the globe.`); b.setAttribute("aria-pressed", String(i.picked === x.id));
      s.innerHTML = svg(x.kind); t.textContent = x.text; b.append(s, t); return b;
    }));
    if (inside) { const b = [...all.querySelectorAll("[data-natgo]")].find(b => b.dataset.natgo === inside); if (b) b.focus({ preventScroll: true }); }
  }
  /** Their part of the present's key: the sign and the name of each kind that is on the globe now. "" where there is none. */
  const keyHtml = (i) => (i && i.seen.length ? `<span class="nat-key">${EVENTS.filter(k => i.seen.includes(k)).map(k => `<span>${svg(k)}${KIND[k].name.toLowerCase()}</span>`).join("")}${i.seen.includes("plates") ? `<span>${svg("edge")}plate boundary</span><span>${svg("plates")}subduction zone</span>` : ""}</span>` : "");
  /** The same in the one line over the sentence on a phone. */
  const caption = (i) => (i.seen.some(k => k !== "plates") || !i.seen.length ? "Marks: recent events on Earth" : "Tectonic plates, a model of 2003");
  /** For the words of the picture. */
  const spoken = (i) => { const l = i ? EVENTS.filter(k => i.kinds[k].n).map(k => `${i.kinds[k].n} ${(i.kinds[k].n === 1 ? KIND[k].one : KIND[k].name).toLowerCase()}`) : []; return `${l.length ? `. Marks on it: ${l.join(", ")}` : ""}${i && i.seen.includes("plates") ? ". Lines on it: the boundaries of the tectonic plates" : ""}`; };

  /** What is kept of an earlier visit. A choice from before the plates were one of the kinds (its `natPlates` is missing) says nothing about them: they are on. */
  const kept = (saved) => { const l = listed(saved); return (saved.natPlates ? l : l.length ? [...l, "plates"] : ALL).join("."); };

  // ── the address ──
  /** The choices an address names, or null where it names none. What it does not know is left out. */
  function fromLink(search) {
    const q = new URLSearchParams(search).get("nature"); if (!q) return null;
    const kinds = q === "all" ? ALL : ALL.filter(k => q.split(/[.,]/).includes(k));
    return kinds.length ? { nature: "on", natKinds: kinds.join(".") } : null;
  }
  /** Writes the choices into an address (a URL); while they are off nothing of them is there. */
  function toLink(url, st) {
    const on = listed(st), v = st.nature !== "on" || !on.length ? null : on.length === ALL.length ? "all" : on.join("."), q = url.searchParams;
    if (v === null) { if (q.has("nature")) q.delete("nature"); } else if (q.get("nature") !== v) q.set("nature", v);
    if (url.search.includes("%3A")) url.search = url.search.replaceAll("%3A", ":");
    return url;
  }
  /** A click or a change in the card or the panel. Whether it was one of these. */
  function change(e, st, scene) {
    const at = (q) => e.target.closest(q);
    if (e.type === "click") {
      const b = at("[data-nature]"); if (b) { st.nature = b.dataset.nature; return true; }
      const go = at("[data-natgo]"); if (go) { if (go.getAttribute("aria-pressed") === "true") scene.nature.close(); else scene.nature.open(go.dataset.natgo, true); return true; }
      return false;
    }
    const c = at("[data-natkind]"); if (!c) return false;
    const on = new Set(listed(st)); if (c.checked) on.add(c.dataset.natkind); else on.delete(c.dataset.natkind);
    st.natKinds = ALL.filter(k => on.has(k)).join(".");
    return true;
  }

  root.NatureCard = { html, phone, render, keyHtml, caption, spoken, kept, fromLink, toLink, change, listed };
})(typeof window === "undefined" ? globalThis : window);

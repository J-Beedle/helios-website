/* The words of the satellites on the LEO view (2026-12-31): their card beside Weather, Ground and Aurora, their rows in the View panel of a phone, their part of the present's key, and
 * their state in the page's address (?satellites=named | starlink | both). js/satellites-layer.js draws and knows; js/hso.js places the card, keeps the choices and calls render.
 */
(function (root) {
  "use strict";
  const { MODES, WORD, svg } = root.SatellitesLayer;
  const MODE = { off: ["Off", "Nothing is read or drawn."], named: ["Named", "Space stations, weather and science satellites, with their names"], starlink: ["Starlink", "SpaceX's Starlink satellites, as dots"], both: ["Both", "The named satellites and Starlink"] };
  const OFF = "Space stations, weather and science satellites, and Starlink.";
  const seg = (cls) => `<span class="${cls}" role="group" aria-label="Which satellites are drawn">${MODES.map(k => `<button type="button" data-satellites="${k}" title="${MODE[k][1]}">${MODE[k][0]}</button>`).join("")}</span>`;
  const KIND = { station: "space station", weather: "weather", science: "science", starlink: "Starlink" };

  const body = `<p class="sl-key"></p>
    <label class="hv-row sl-names"><input type="checkbox" data-slnames><span>Names</span></label>
    <details class="hv-more ac-list sl-list" hidden><summary></summary><div role="group" aria-label="Satellites: each turns the globe to it"></div></details>`;
  /** The card. */
  const html = `<section class="hs-card hs-satellites" data-for="satellites" data-key="satellites" aria-label="Satellites in low orbit">
    <p class="hs-h"><b>Satellites</b>${seg("hv-seg hs-four")}<button class="hs-min" type="button" data-min="satellitesMin"></button></p>
    <p class="hs-off">${OFF}</p>
    <div class="hs-body">${body}
    <p class="ac-cap sl-say" role="status"></p>
    <p class="ac-cap sl-about"></p>
    </div></section>`;
  /** The same in the View panel, where the cards are left out for lack of room. */
  const phone = `<p class="hv-h">Satellites</p>${seg("hv-seg four").replace("<span", "<div").replace(/<\/span>$/, "</div>")}<div class="sl-phone">${body}<p class="hv-cap sl-say" role="status"></p><p class="hv-cap sl-about"></p></div>`;

  const put = (el, s) => { if (!el) return; if (el.textContent !== (s || "")) el.textContent = s || ""; if (el.hidden !== !s) el.hidden = !s; };
  const many = (n) => n.toLocaleString("en-US");
  const marks = (i) => [...i.kinds, ...(i.mode !== "named" ? ["starlink"] : [])];
  /** g: the card or the panel's rows; i: the layer's info(), null while it is off; st: the choices. */
  function render(g, i, st) {
    if (!g || !i) return;
    const key = g.querySelector(".sl-key"), k = i.far ? "" : marks(i).map(k => `<span>${svg(k)}${KIND[k]}${k === "starlink" && i.starlink ? `, ${many(i.starlink)}` : ""}</span>`).join("");
    if (key.dataset.k !== k) { key.dataset.k = k; key.innerHTML = k; key.hidden = !k; }
    g.querySelector(".sl-names").hidden = i.mode === "starlink" || i.far; const n = g.querySelector("[data-slnames]"); if (n.checked !== st.satNames) n.checked = st.satNames;
    const all = g.querySelector(".sl-list"), ids = i.list.map(s => s.id).join(",");
    all.hidden = !i.list.length;
    if (all.dataset.k !== ids) {
      all.dataset.k = ids; all.querySelector("summary").textContent = `The ${i.list.length} satellites with a name`;
      all.querySelector("div").replaceChildren(...i.list.map(s => { const b = document.createElement("button"); b.type = "button"; b.dataset.satellite = s.id; b.title = `${s.full}. Turns the globe to it.`; b.setAttribute("aria-label", `${s.full}, ${WORD[s.kind]}. Turns the globe to it.`); b.textContent = s.name; return b; }));
    }
    for (const b of all.querySelectorAll("button")) b.classList.toggle("on", +b.dataset.satellite === i.picked);
    const say = g.querySelector(".sl-say"), said = [i.say, i.loading ? "Loading." : ""].filter(Boolean).join(" "); if (say.textContent !== said) say.textContent = said;
    put(g.querySelector(".sl-about"), i.from ? `Approximate places, computed from ${i.from}${i.older ? ` ${i.older} more ${i.older === 1 ? "has an orbit" : "have orbits"} more than seven days from this moment and ${i.older === 1 ? "is" : "are"} not drawn.` : ""}${i.named ? " Click a satellite for its height and track." : ""}` : "");
  }
  /** The satellites' part of the present's key: their marks. "" while they are off. width: of the window [px]; a phone gets fewer words. */
  function keyHtml(i, width = 1440) {
    if (!i || i.far) return "";
    const short = width < 700;
    if (i.bad) return `<span class="sl-row">satellites: ${{ refused: "refused by CelesTrak", busy: "CelesTrak is overloaded", silent: "CelesTrak does not answer", offline: "no connection" }[i.bad] || "not readable"}</span>`;
    if (!i.named && !i.starlink) return `<span class="sl-row">satellites: loading</span>`;
    return `<span class="sl-row">${marks(i).map(k => `<span>${svg(k)}${KIND[k]}</span>`).join("")}<span>${width < 380 ? "approximate" : "approximate places"}</span></span>`;
  }

  // ── the address ──
  const fromLink = (search) => { const m = new URLSearchParams(search).get("satellites"); return MODES.includes(m) && m !== "off" ? { satellites: m } : null; };
  /** Writes the choice into an address (a URL); while they are off it is not there. */
  function toLink(url, st) {
    const q = url.searchParams; if (st.satellites !== "off") { if (q.get("satellites") !== st.satellites) q.set("satellites", st.satellites); } else if (q.has("satellites")) q.delete("satellites"); else return url;
    if (url.search.includes("%3A")) url.search = url.search.replaceAll("%3A", ":");
    return url;
  }
  /** A click or a change made in the card or the panel's rows. scene: the drawn view. Whether it was one of these. */
  function change(e, st, scene) {
    if (e.type === "change") { if (!e.target.closest("[data-slnames]")) return false; st.satNames = e.target.checked; return true; }
    const m = e.target.closest("[data-satellites]"); if (m) { st.satellites = m.dataset.satellites; return true; }
    const s = e.target.closest("[data-satellite]"); if (s) { scene.findSatellite(+s.dataset.satellite); return true; }
    return false;
  }

  root.SatellitesCard = { html, phone, render, keyHtml, fromLink, toLink, change };
})(typeof window === "undefined" ? globalThis : window);

/* The list behind "Helios Live" on the site's own pages (2026-12-31): a reader picks what to look at, and the page opens there. One list for every place that has it: the header, the
 * drawer, and the launch buttons. In the markup each is a plain link to app.html with the word data-live-menu, and stays one without this file, in a browser without popovers (the drawer
 * has the list there too), and for a click that asks for a new tab.
 *
 *   GROUPS   what the list holds: [name, a few words, address]. tools/picker_check.js holds the lenses and the views in them against js/lens.js and js/hso.js.
 *
 * A wide window has the list beside the button (a popover, which no section cuts off), a phone as a sheet over the page (the same element as a modal dialog). In the drawer it unfolds in
 * its place. Enter and Space open it at its first entry, the arrows go through it, Escape closes it and leads back to the button.
 */
(function (root) {
  "use strict";
  const NOW = "app.html?t=now", far = (k) => `${NOW}#rung=${k}`, lens = (k) => `${NOW}&lens=${k}`, event = (t) => `app.html?t=${t}&open=1`;
  const GROUPS = [
    { name: "Now, on the globe", items: [
      ["Space weather", "Kp, solar wind, forecasts", NOW], ["Aurora", "Forecast and sky cameras", lens("aurora")], ["Weather", "Modeled wind and clouds", lens("weather")],
      ["Earth events", "Earthquakes, tectonic plates", lens("events")], ["Satellites", "Approximate positions", lens("satellites")]] },
    { name: "Now, farther out", two: true, items: [
      ["Magnetosphere", "Orbits, model boundaries", far("mag")], ["Moon", "Orbit and magnetotail", far("moon")], ["L1", "Solar wind monitors", far("l1")], ["Sun", "CMEs and the planets", far("sun")],
      ["Mercury", "Modeled magnetosphere", far("mercury")], ["Mars", "Orbiters and rovers", far("mars")], ["Jupiter", "Large moons and Juno", far("jupiter")], ["Interstellar", "Voyagers, New Horizons", far("interstellar")]] },
    { name: "Published events", items: [
      ["Burch 2016 EDR", "16 October 2015, dayside", event("2015-10-16T13:07:02Z")], ["Torbert 2018 tail EDR", "11 July 2017, nightside", event("2017-07-11T22:34:03Z")],
      ["Gannon storm", "11 May 2024, level G5", event("2024-05-11T14:41:00Z")], ["Earth's Alfvén wings", "24 April 2023, in a CME", event("2023-04-24T14:08:30Z")]] },
  ];
  if (typeof module !== "undefined" && module.exports) { module.exports = { GROUPS }; return; }

  const doc = root.document, page = doc.documentElement, calm = root.matchMedia("(prefers-reduced-motion: reduce)"), small = root.matchMedia("(max-width: 700px), (max-height: 500px)");
  const safe = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;"), plain = (e) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button > 0);
  const list = (id) => `<div class="lm-body">${GROUPS.map((g, i) => `<div class="lm-g${g.two ? " two" : ""}"><div class="lm-h" id="${id}-${i}">${g.name}</div><ul role="list" aria-labelledby="${id}-${i}">${
    g.items.map(([name, says, to]) => `<li><a href="${safe(to)}"><b>${name}</b> <span>${says}</span></a></li>`).join("")}</ul></div>`).join("")}</div>`;

  /** The arrows: up and down through the list, left and right to the entry beside. */
  function arrows(e) {
    const all = [...e.currentTarget.querySelectorAll(".lm-body a")], i = all.indexOf(doc.activeElement); let to = null;
    if (!all.length || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowDown") to = all[(i + 1) % all.length];
    else if (e.key === "ArrowUp") to = all[i < 0 ? all.length - 1 : (i - 1 + all.length) % all.length];
    else if (e.key === "Home") to = all[0];
    else if (e.key === "End") to = all[all.length - 1];
    else if (i >= 0 && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      const d = e.key === "ArrowRight" ? 1 : -1, r = all[i].getBoundingClientRect();
      const beside = all.map(a => ({ a, r: a.getBoundingClientRect() })).filter(q => d * (q.r.left - r.left) > 20).sort((p, q) => d * (p.r.left - q.r.left) || Math.abs(p.r.top - r.top) - Math.abs(q.r.top - r.top));
      to = beside.length ? beside[0].a : all[i];
    }
    if (to) { e.preventDefault(); to.focus(); }
  }
  /** A link that opens the list: a button for whoever listens, and still a link for a new tab. */
  function button(t, act) {
    t.setAttribute("role", "button"); t.setAttribute("aria-expanded", "false");
    t.addEventListener("click", (e) => { if (plain(e)) { e.preventDefault(); act(e.detail === 0); } });
    t.addEventListener("keydown", (e) => { if (e.key === " " && plain(e)) { e.preventDefault(); if (!e.repeat) act(true); } });
  }

  // ───────────────────────── beside a button, or as a sheet ─────────────────────────
  let box = null, at = null;                                 // the one list of the page, and the button it is open at
  const sheet = () => !!box && box.classList.contains("lm-sheet");
  function make() {
    box = doc.createElement("dialog"); box.id = "live-menu"; box.className = "lm"; box.setAttribute("popover", "manual"); box.setAttribute("aria-label", "Open Helios Live at"); box.tabIndex = -1;
    box.innerHTML = `<div class="lm-head"><span>Helios Live</span><button type="button" class="lm-x" aria-label="Close the list"></button></div>${list("live-menu")}`;
    box.addEventListener("keydown", arrows);
    box.addEventListener("close", () => { if (at) shut(true); });                                 // (Escape closes a modal dialog by itself)
    box.addEventListener("click", (e) => { if (e.target.closest(".lm-x") || (e.target === box && sheet())) shut(true); });   // (outside a modal dialog the dialog itself is hit)
  }
  function open(t, keys) {
    if (at) shut(false);
    if (!box) make();
    at = t; t.after(box); t.setAttribute("aria-expanded", "true"); t.setAttribute("aria-controls", box.id);
    box.removeAttribute("style"); box.classList.toggle("lm-sheet", small.matches);
    if (sheet()) { if (root.innerWidth === page.clientWidth) page.classList.add("lm-still"); box.showModal(); }   // (the page behind a sheet keeps still; not where its scroll bar would go and move it)
    else { box.showPopover(); place(); }
    box.querySelector(".lm-body").scrollTop = 0;
    if (keys) box.querySelector(".lm-body a").focus({ preventScroll: true }); else if (sheet()) box.focus({ preventScroll: true });   // (a finger's sheet has the focus itself, and no entry a ring)
  }
  function shut(back) {
    const t = at; if (!t) return;
    at = null; t.setAttribute("aria-expanded", "false"); page.classList.remove("lm-still");
    if (box.open) box.close(); else box.hidePopover();
    if (back) t.focus({ preventScroll: true });
  }
  /** Under the button where the whole list has room there, else over it, else on the side with more room, where it scrolls inside itself. The header's list goes with the header, a button's with the page. */
  function place() {
    const r = at.getBoundingClientRect(), head = doc.getElementById("head"), inHead = head && head.contains(at), W = page.clientWidth, H = root.innerHeight, GAP = 10, EDGE = 12;
    box.style.maxHeight = "none"; const w = box.offsetWidth, h = box.offsetHeight, edge = Math.max(EDGE, Math.min(parseFloat(getComputedStyle(head || box).paddingLeft) || 0, (W - w) / 2));
    const top = head && !inHead && !head.classList.contains("hidden") ? head.getBoundingClientRect().bottom : EDGE, under = H - EDGE - r.bottom - GAP, over = r.top - GAP - top;
    const below = inHead || h <= under || (h > over && under >= over), room = Math.max(120, below ? under : h <= over ? over : r.top - GAP - EDGE), tall = Math.min(h, room);
    box.style.maxHeight = `${Math.floor(room)}px`;
    box.classList.toggle("over", !below);
    box.style.position = inHead ? "fixed" : "absolute";
    box.style.left = `${Math.round(Math.max(edge, Math.min(r.left - (inHead ? 22 : 0), W - edge - w)))}px`;
    box.style.top = `${Math.round((below ? r.bottom + GAP : r.top - GAP - tall) + (inHead ? 0 : root.scrollY))}px`;
  }
  const gone = () => { const r = at.getBoundingClientRect(); return !r.width || r.bottom < 0 || r.top > root.innerHeight; };
  doc.addEventListener("pointerup", (e) => { if (at && !sheet() && !box.contains(e.target) && !at.contains(e.target)) shut(false); }, true);   // (a finger that scrolls the page gives no pointerup)
  doc.addEventListener("focusin", (e) => { if (at && !sheet() && !box.contains(e.target) && e.target !== at) shut(false); });
  doc.addEventListener("keydown", (e) => { if (at && !sheet() && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(true); } }, true);
  root.addEventListener("resize", () => { if (!at) return; if (small.matches !== sheet() || (!sheet() && gone())) shut(false); else if (!sheet()) place(); });
  root.addEventListener("scroll", () => { if (at && !sheet() && gone()) shut(false); }, { passive: true });
  root.addEventListener("pagehide", () => shut(false));      // (a page the browser keeps comes back without it)

  // ───────────────────────── in the drawer ─────────────────────────
  const drawer = doc.getElementById("drawer"), folded = [];
  function inDrawer(t) {
    let part = null; const li = t.parentElement;
    const fold = (open) => {
      if (open && !part) { part = doc.createElement("div"); part.className = "lm-in"; part.id = "live-menu-drawer"; part.innerHTML = list(part.id); part.addEventListener("keydown", arrows); li.append(part); t.setAttribute("aria-controls", part.id); }
      if (part) part.hidden = !open; t.setAttribute("aria-expanded", String(open));
    };
    const isOpen = () => t.getAttribute("aria-expanded") === "true";
    button(t, (keys) => {
      fold(!isOpen()); if (!isOpen()) return;
      const r = li.getBoundingClientRect(), head = doc.getElementById("head").getBoundingClientRect().bottom;
      if (r.bottom > root.innerHeight - 12) drawer.scrollBy({ top: Math.min(r.top - head - 4, r.bottom - root.innerHeight + 24), behavior: calm.matches ? "auto" : "smooth" });   // (what unfolded below the window comes up)
      if (keys) part.querySelector("a").focus({ preventScroll: true });
    });
    li.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen()) { e.stopPropagation(); fold(false); t.focus(); }
      else if (e.target === t && e.key === "ArrowDown" && plain(e)) { e.preventDefault(); fold(true); part.querySelector("a").focus(); }
    });
    folded.push(() => fold(false));
  }

  // ───────────────────────── every place that has it ─────────────────────────
  const DOWN = "M2 3.5l3 3 3-3", popovers = typeof root.HTMLElement.prototype.showPopover === "function" && typeof root.HTMLDialogElement === "function";
  for (const t of doc.querySelectorAll("a[data-live-menu]")) {
    const inside = drawer && drawer.contains(t); if (!inside && !popovers) continue;
    const sign = t.querySelector("svg");                     // the arrow to another page becomes the sign of a list
    if (sign) sign.outerHTML = `<svg class="lm-v" viewBox="0 0 10 10" aria-hidden="true"><path d="${DOWN}" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>`;
    else t.insertAdjacentHTML("beforeend", `<svg class="lm-v" viewBox="0 0 10 10" aria-hidden="true"><path d="${DOWN}" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>`);
    if (inside) { inDrawer(t); continue; }
    t.setAttribute("aria-haspopup", "dialog");
    button(t, (keys) => (at === t ? shut(true) : open(t, keys)));
    t.addEventListener("keydown", (e) => {
      if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || !plain(e)) return;
      e.preventDefault(); if (at !== t) open(t, true); const all = box.querySelectorAll(".lm-body a"); all[e.key === "ArrowUp" ? all.length - 1 : 0].focus();
    });
  }
  root.LiveMenu = { fold: () => folded.forEach(f => f()) };   // (the drawer opens with it folded: js/site.js)
})(typeof window === "undefined" ? globalThis : window);

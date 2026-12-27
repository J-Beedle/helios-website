/* compare.html: pick a figure; the two frames show its page with the first set of figures and with the second.
 * A frame's ?gfx= is for that frame only (see js/gfx/switch.js: ?gfx=…&keep=0 does not remember the choice). */
(function () {
  "use strict";
  const FIGURES = [
    ["Hero", "index.html", "top", "The same conditions and boundaries. New: the solar wind takes the Rankine–Hugoniot jump at the shock, its field (gold) rides with it and drapes over the nose, and every field line is a contour of one flux function, moving with the flow and reconnecting at the nose. The boundaries move in and out as the wind's density varies, and the spacecraft fly their orbits."],
    ["Pull-back", "index.html", "observatory", "Was a 13 s movie joined from five of Helios's views. Now drawn live at one scale at a time, so nothing dissolves: the camera turns from the view over Canada to the one from the north and moves back to the Sun. The orbits are those of December 2026."],
    ["Fleet", "index.html", "fleet", "Was a still picture of 11 July 2017. Now the spacecraft fly their orbits of that day, from 22:34 UT, when MMS crossed the electron diffusion region in the magnetotail."],
    ["Reconnection", "index.html", "reconnection", "Was an 18 s video. Now drawn live from the same model as the hero, driven by the open flux in the polar cap: growth, onset, a plasmoid, expansion and recovery. On a wide window a second view shows the polar cap and the oval from above."],
    ["The magnetospheres compared", "worlds.html", "scale", "Was four schematic outlines. Now each boundary is its published fit (Venus's bow shock nose is 1.42 Venus radii in Martinecz et al.'s fit; the first figure had 1.32), with the flow around each obstacle and the solar wind's field draped over it."],
    ["Boundaries", "models.html", "top", "The same two models and sliders. New: the solar wind flows through the figure and its field drapes over the nose, both answering the sliders. Inside, the dipole's field lines are closed in by the magnetopause."],
    ["Field lines", "models.html", "field-lines", "The same lines traced by Helios. New: each line moves to its new shape when Kp changes, beside the dipole's line from the same footpoint. A gold mark shows how far the 67° line reaches down the tail."],
    ["Radiation belts", "models.html", "belts", "The same AE-8/AP-8 cuts. New: the orbits that cross them, to scale, and trapped particles bouncing between their mirror points."],
    ["Auroral oval", "models.html", "aurora", "The same model. New: the oval lies on the turning Earth, seen from above the geomagnetic pole, with city lights on the night side. Places are ringed while they are under it."],
    ["Artemis II", "artemis.html", "top", "The same flight from JPL Horizons. New: the view stands above the ecliptic, so the depth of the path can be seen, and a circle magnifies the flyby. The Moon's positions are now Horizons's too. The first figure's were about 330 km off on average."],
  ];
  const pick = document.getElementById("cmp-pick"), oldF = document.getElementById("cmp-old"), newF = document.getElementById("cmp-new"), note = document.getElementById("cmp-note");
  function show(i) {
    const [, page, anchor, text] = FIGURES[i];
    oldF.src = `${page}?gfx=classic&keep=0#${anchor}`;
    newF.src = `${page}?gfx=new&keep=0#${anchor}`;
    note.textContent = text;
    pick.querySelectorAll("button").forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
    history.replaceState(null, "", "#" + anchor + "@" + page.replace(".html", ""));
  }
  FIGURES.forEach(([name], i) => { const b = document.createElement("button"); b.textContent = name; b.addEventListener("click", () => show(i)); pick.appendChild(b); });
  const want = location.hash.slice(1), at = FIGURES.findIndex(f => f[2] + "@" + f[1].replace(".html", "") === want);
  show(at >= 0 ? at : 0);
})();

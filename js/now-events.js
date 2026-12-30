/* The events of the last day (app.html?t=now): the sign of each kind, and what an event is in plain words. js/now-strip.js draws the signs on the strip of
 * time, js/now-globe.js sets them in the list of the part "Last 24 hours" and in the key of the marks. One drawing and one text for all three places.
 *
 * An event e is one of js/now-rules.js's happened(): { t, time, text, src, kind, level, look, link }.
 *
 *   sign(e)      which of SIGNS it has            level(e)   its level on NOAA's scales, 0 without one
 *   tag(e)       its shortest true name, or ""    again(list, e)  the same event in a list that was made anew, or null
 *   explain(e)   { says: [sentences: what it is, what it can do and how soon, what its number means], links: [{ text, url }] }
 *   svg(sign, level, color) and draw(c, sign, level, x, y, r, color): the sign as markup, and on a canvas. color(level): NOAA's color (js/hso-now.js)
 *   KEY          the lines of the key             ROWS       what the strip's own rows and names mean
 *
 * An event with a level on NOAA's scales is a disc filled in that level's color, as the levels are everywhere on this page. All others are open rings.
 *
 * What NOAA's levels do is told after its own table (NOAA Space Weather Scales, read 2026-12-30), and so are the travel times (SWPC's pages of
 * the phenomena, linked below). No text says that one event caused another: nobody who is quoted here has said so of this day's events.
 */
(function (root) {
  "use strict";
  const NOAA = "https://www.spaceweather.gov", WHITE = "#e8e9ed", DARK = "#111114";
  const PAGE = {
    scales: { text: "NOAA's scales", url: `${NOAA}/noaa-scales-explanation` }, flare: { text: "NOAA on flares", url: `${NOAA}/phenomena/solar-flares-radio-blackouts` }, protons: { text: "NOAA on radiation storms", url: `${NOAA}/phenomena/solar-radiation-storm` },
    cme: { text: "NOAA on CMEs", url: `${NOAA}/phenomena/coronal-mass-ejections` }, storm: { text: "NOAA on geomagnetic storms", url: `${NOAA}/phenomena/geomagnetic-storms` }, wind: { text: "NOAA on the solar wind", url: `${NOAA}/phenomena/solar-wind` },
    sphere: { text: "NOAA on the magnetosphere", url: `${NOAA}/phenomena/earths-magnetosphere` }, kp: { text: "NOAA on Kp", url: `${NOAA}/products/planetary-k-index` }, watch: { text: "NOAA's watches", url: `${NOAA}/products/alerts-watches-and-warnings` },
    donki: { text: "NASA DONKI", url: "https://ccmc.gsfc.nasa.gov/tools/DONKI/" },
  };

  // ───────────────────────── the signs ─────────────────────────
  /** Each in a box of 20 × 20 whose disc has its middle at 10, 10: line, what is stroked; full, what is filled; ink: the ring and the lines where the event has no
   *  level, in the color this page gives the kind (CMEs, and B_z where it is southward: js/now-strip.js), else white. */
  const dot = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
  const SIGNS = {
    flare: { full: dot(10, 10, 2.3), line: "M10 3.9v1.9M10 14.2v1.9M3.9 10h1.9M14.2 10h1.9M5.7 5.7l1.3 1.3M13 13l1.3 1.3M14.3 5.7L13 7M7 13l-1.3 1.3" },            // the Sun, bright
    protons: { full: dot(13.6, 6.6, 1.5) + dot(15, 10.2, 1.5) + dot(12.2, 13.8, 1.5), line: "M7 6.6h4.4M4.8 10.2h8M6.2 13.8h3.8" },                                  // fast particles
    cme: { full: dot(5.6, 10, 1.9), line: "M7.9 8C10 5.2 15.9 5 15.9 10S10 14.8 7.9 12", ink: "#ffc44d" },                                                          // a cloud that leaves the Sun
    shock: { full: "", line: "M4.4 13.4h5.3V6.4h5.9" },                                                                                                             // a step in the curves
    faster: { full: "", line: "M5.8 6.2L9.6 10l-3.8 3.8M10.7 6.2l3.8 3.8-3.8 3.8" },
    south: { full: "", line: "M10 4.9v9.8M6.3 11.2l3.7 3.7 3.7-3.7", ink: "#ff7466" },
    storm: { full: dot(10, 10, 2.9), line: "M8.3 6.9C6.4 4.3 3.7 5.7 3.7 10s2.7 5.7 4.6 3.1M11.7 6.9c1.9-2.6 4.6-1.2 4.6 3.1s-2.7 5.7-4.6 3.1" },                                                  // Earth and its field lines
    pause: { full: dot(14, 10, 1.9), line: "M3.9 10h3.4M5.7 8.2L7.5 10l-1.8 1.8M13.6 3.9C8.6 7 8.6 13 13.6 16.1" },                                                                     // the wind pushes the boundary toward Earth
    watch: { full: "", line: "M5.8 13h8.4c-1.2-1.1-1.4-2.1-1.4-4a2.8 2.8 0 0 0-5.6 0c0 1.9-.2 2.9-1.4 4zM9 15.2h2" },                                                  // a bell: NOAA gives notice
  };
  const sign = (e) => (e.kind === "storm" ? (/radiation/.test(e.text) ? "protons" : "storm") : e.kind === "wind" ? (/^Bz/.test(e.text) ? "south" : "faster") : e.kind === "mp" ? "pause" : SIGNS[e.kind] ? e.kind : "faster");
  const level = (e) => (e.kind === "watch" ? +(/\(G(\d)\)/.exec(e.text) || [])[1] || 0 : e.level || 0);
  /** Its colors: { disc, ring, ink }. */
  const colors = (s, lv, color) => (lv > 0 ? { disc: color(lv), ring: color(lv), ink: lv >= 5 ? "#fff" : DARK } : { disc: "#0b0b0e", ring: SIGNS[s].ink || WHITE, ink: SIGNS[s].ink || WHITE });
  function svg(s, lv, color) {
    const q = SIGNS[s], c = colors(s, lv, color);
    return `<svg class="ng-sign" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9.2" fill="${c.disc}" stroke="${c.ring}" stroke-width="1.2"/><path d="${q.line}" fill="none" stroke="${c.ink}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>${q.full ? `<path d="${q.full}" fill="${c.ink}"/>` : ""}</svg>`;
  }
  const paths = {};
  function draw(c, s, lv, x, y, r, color) {
    const q = SIGNS[s], k = colors(s, lv, color), P = paths[s] || (paths[s] = { line: new root.Path2D(q.line), full: new root.Path2D(q.full) });
    c.save(); c.translate(x, y); c.scale(r / 9.2, r / 9.2);
    c.beginPath(); c.arc(0, 0, 9.2, 0, 2 * Math.PI); c.fillStyle = k.disc; c.fill(); c.strokeStyle = k.ring; c.lineWidth = 1.2; c.setLineDash([]); c.stroke();
    c.translate(-10, -10); c.lineWidth = 1.5; c.lineCap = "round"; c.lineJoin = "round"; c.strokeStyle = c.fillStyle = k.ink; c.stroke(P.line); c.fill(P.full);
    c.restore();
  }

  // ───────────────────────── names ─────────────────────────
  /** The shortest name that is still true, for a mark without room for more: "G4", "X3.9". */
  function tag(e) {
    const s = sign(e), lv = level(e);
    if (s === "storm") return `G${lv}`;
    if (s === "protons") return `S${lv}`;
    if (s === "flare") return (/^[ABCMX][\d.]+(?= flare)/.exec(e.text) || /^\d+ more flares/.exec(e.text) || [""])[0];
    return { cme: /^\d/.test(e.text) ? /^\d+ CMEs/.exec(e.text)[0] : "CME", shock: "shock", south: "Bz south", faster: "faster", watch: `G${lv} watch` }[s] || "";
  }
  /** The same event in a list that was made anew: a storm is known by its level, for its minute can still change while its three hours run; the others by their time, a
   *  flare that is still on or a turn that is looked at again within 20 minutes of it. */
  function again(list, e) {
    if (!e) return null;
    const same = (list || []).filter(q => sign(q) === sign(e)), by = (q) => Math.abs(q.t - e.t);
    if (/^(storm|protons)$/.test(sign(e))) return same.find(q => level(q) === level(e)) || null;
    const near = same.sort((a, b) => by(a) - by(b))[0];
    return near && by(near) < 20 * 60e3 ? near : null;
  }

  // ───────────────────────── what an event is ─────────────────────────
  const R_DOES = ["", "Shortwave radio can fade on the day side for a short time.", "Shortwave radio can fail in parts of the day side for tens of minutes.", "Shortwave radio can fail over a wide part of the day side for about an hour.",
    "Shortwave radio can fail on most of the day side for one to two hours.", "Shortwave radio can fail on the whole day side for hours."];
  const S_DOES = ["", "At this level they slightly disturb shortwave radio near the poles.", "At this level they can now and then upset a satellite, and they add to the radiation on flights near the poles.", "At this level they can upset satellites and degrade shortwave radio near the poles, and astronauts avoid work outside.",
    "At this level they can black out shortwave radio near the poles and cause faults in satellites.", "At this level they can disable satellites and black out shortwave radio near the poles."];
  const G_DOES = ["", "Power grids can fluctuate weakly, and aurora is common at high latitudes.", "Power grids at high latitudes can be disturbed, and aurora has been seen as far south as New York and Idaho.", "Power grids and satellite navigation can be disturbed, and aurora has been seen as far south as Illinois and Oregon.",
    "Power grids can be widely disturbed, satellite navigation can suffer for hours, and aurora has been seen as far south as Alabama and northern California.", "Some power grids can fail, satellite navigation can suffer for days, and aurora has been seen as far south as Florida and southern Texas."];
  const G_KP = ["", "Kp 5", "Kp 6", "Kp 7", "Kp 8 and 9−", "Kp 9"], SCALE = "on NOAA's scale from 1 (minor) to 5 (extreme)";
  const EXPLAIN = {
    flare(e, lv) {
      const [, more, letter, size] = /^(?:(\d+) more flares, up to )?([ABCMX])([\d.]+)/.exec(e.text) || [], n = letter && `${letter}${size}`;
      return { says: ["A flare is a burst of X-rays and light from the Sun.",
        lv ? `It acts at once: its X-rays arrive with its light, eight minutes after they leave the Sun. ${R_DOES[lv]}` : "Its X-rays arrive with its light, eight minutes after they leave the Sun. This one is too weak for a radio blackout on NOAA's scale.",
        n ? `The letters A, B, C, M and X each stand for ten times the one before, so ${n} is ${size} times ${letter}1.${lv ? ` R${lv} is the level of its radio blackout ${SCALE}.` : ""}${more ? " The mark stands at the strongest of these flares." : ""}` : ""], links: [PAGE.flare, PAGE.scales] };
    },
    protons: (e, lv) => ({ says: ["A radiation storm is a stream of fast protons from the Sun, measured by NOAA's GOES satellites.", `The first can arrive tens of minutes after an eruption on the Sun, others hours later. It can last from hours to days. ${S_DOES[lv]}`,
      `S${lv} is its level ${SCALE}. S1 begins at 10 pfu, a measure of the stream of protons above 10 MeV, and each level is ten times the one before.${/protons up to/.test(e.text) ? " The storm was on before NOAA's six hours of data begin, so the mark stands at their highest value." : ""}`], links: [PAGE.protons, PAGE.scales] }),
    storm: (e, lv) => ({ says: ["A geomagnetic storm is a strong disturbance of Earth's magnetic field by the solar wind.", `It acts while it lasts, often for hours and sometimes for days. ${G_DOES[lv]}`,
      `Kp says how disturbed the field was in three hours, from 0 to 9. G${lv} (${G_KP[lv]}) is the storm's level ${SCALE}.${e.utc ? " The mark stands within those three hours, for the minute is not known." : ""}`], links: [PAGE.storm, PAGE.scales, PAGE.kp] }),
    cme: (e) => ({ says: ["A CME, a coronal mass ejection, is a cloud of plasma and magnetic field that the Sun throws out.",
      "Most take one to three days to Earth, the fastest less than one, slow ones longer. If it arrives with a southward magnetic field, it can bring a geomagnetic storm. Many never arrive.",
      `The speed is the one measured near the Sun. The day of arrival is an estimate. The mark stands at the time the ${/^\d/.test(e.text) ? "fastest" : "CME"} left the Sun.`], links: [PAGE.cme, e.link ? { text: "This CME at NASA DONKI", url: e.link } : PAGE.donki] }),
    shock: () => ({ says: ["A shock is a sudden jump of the solar wind's speed, density and magnetic field. NASA's DONKI lists this one from spacecraft at L1, 1.5 million km from Earth toward the Sun.",
      "From there it takes some 30 to 60 minutes to Earth, where it compresses the magnetic field. Whether a storm follows depends most of all on the direction of the magnetic field behind it.", "The mark stands at the time at L1. Bz under it stands at the time it reaches Earth."], links: [PAGE.cme, PAGE.donki] }),
    faster: (e) => ({ says: ["The solar wind became faster and denser, and its magnetic field stronger, within some minutes. A shock does this. This page does not say whether it was one.",
      `It was measured at L1, 1.5 million km from Earth toward the Sun. The mark stands at the estimated time it reached Earth, where it compresses the magnetic field.${/Bz −/.test(e.text) ? " Its magnetic field points south, and that lets energy into Earth's field." : ""}`, "The number is the speed after the jump. Quiet wind has some 300 to 400 km/s."], links: [PAGE.wind] }),
    south: () => ({ says: ["Bz is the north–south part of the magnetic field that the solar wind carries. Below 0 it points south, against Earth's own field on the day side.",
      "The two fields then connect, and energy enters Earth's magnetic field. The stronger the field and the longer it stays south, the more likely are a geomagnetic storm and aurora.", "The number is the mean of ten minutes in nanotesla (nT). It was measured at L1, and the mark stands at the estimated time it reached Earth."], links: [PAGE.storm, PAGE.wind] }),
    pause: () => ({ says: ["The magnetopause is the outer edge of Earth's magnetic field, toward the Sun usually about 10 Earth radii from Earth's center. Strong solar wind pushes it inward.",
      "Many satellites circle Earth at 6.6 Earth radii, the geosynchronous orbit. While the edge lies inside it, those on the day side can be outside Earth's magnetic field.", "This comes from a model (Shue et al. 1998) with the wind measured at L1. It is not a measurement at the satellites."], links: [PAGE.sphere] }),
    watch: (e, lv) => ({ says: ["With a watch NOAA says that a geomagnetic storm is possible in the coming days. It is a forecast, and the storm may stay away.", `${lv ? `${G_DOES[lv]} ` : ""}The day that NOAA names is in the line above.`,
      `${lv ? `G${lv} (${G_KP[lv]}) is the level NOAA expects, ${SCALE}. ` : ""}The mark stands at the time NOAA issued the watch.`], links: [PAGE.watch, PAGE.scales] }),
  };
  const explain = (e) => { const q = EXPLAIN[sign(e)](e, level(e)); return { says: q.says.filter(Boolean), links: q.links }; };

  // ───────────────────────── the key ─────────────────────────
  const KEY = [
    ["flare", "Flare", "X-rays and light from the Sun"], ["protons", "Radiation storm", "fast protons from the Sun"], ["cme", "CME", "a cloud of plasma left the Sun"], ["shock", "Shock at L1", "the solar wind jumps"],
    ["faster", "Faster wind", "reached Earth, denser too"], ["south", "Bz turned south", "in the solar wind at Earth"], ["storm", "Geomagnetic storm", "Earth's field is disturbed"],
    ["pause", "Magnetopause close in", "strong wind, by a model"], ["watch", "NOAA's watch", "a storm is possible"],
  ].map(([s, name, what]) => ({ sign: s, name, what, level: { protons: 1, storm: 1, watch: 1 }[s] || 0 }));
  const ROWS = [["Kp", "how disturbed Earth's magnetic field is, from 0 (quiet) to 9. A storm begins at 5."],
    ["Bz", "the north–south part of the solar wind's magnetic field. South (red) lets energy into Earth's field."],
    ["L1", "a point 1.5 million km from Earth toward the Sun. Spacecraft there measure the wind first."]];

  const api = { SIGNS, PAGE, KEY, ROWS, sign, level, tag, again, explain, svg, draw };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NowEvents = api;
})(typeof window !== "undefined" ? window : globalThis);

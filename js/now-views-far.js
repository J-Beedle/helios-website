/* The words of the present (app.html?t=now) beside the views away from Earth: the Moon, Mars, Mercury, Jupiter and the edge of
 * the heliosphere. Each view has a headline and its own lines, of the form that js/now-words.js gives the globe's.
 *
 *   NowViews.moon(m, d), .mars(m, d), .mercury(m, d), .jupiter(m, d), .interstellar(m, d)
 *        → { say, lines: [{ key, name, value: [parts], small, warn, wait, opens, title }] }
 *     m      js/now-state.js's state of the present
 *     d      what the view adds (below)
 *     opens  the part behind the line: a key of NowViews.farParts, of PARTS in js/now-globe.js, or null (the line is no button)
 *     title  what the pointer reads on it, where there is one: the hour in UTC
 *   NowViews.farData(rung, m, { sun, stage, own }) → d, from the page's own tables and models
 *     sun    js/cme.js's model of DONKI's CMEs; stage: window.HSO_STAGE; own: { zone, h12 }, the reader's clock (left out: the browser's)
 *   NowViews.farParts[key] = { title(m, d), html(m, d), rungs }: what a line opens, and in which views
 *   NowViews.farAt(rung, ms, m, { sun, stage, own }) → the headline while the time bar stands at ms
 *
 * What is known of these places. No spacecraft there sends the page live data. So their lines say what is computed (positions, from
 * JPL's tables and elements), what is a model (boundaries, a CME's arrival) and when something was measured there last. Earth's
 * Kp, its aurora and its radio blackouts are not theirs and are not said here. The Moon is near enough for the wind and the
 * radiation that are measured at Earth, and they are said to be measured there.
 *
 * A line goes on from the headline and does not say it again. What the near views say too (CMEs, the wind, the radiation) is said by their own functions in
 * js/now-views.js, and every time to come is on the reader's clock of js/now-words.js, so that one thing has one wording in all views.
 *
 * No drawing and no request. tools/now_views_far_check.js runs it in node against the page's tables and JPL Horizons' numbers.
 */
(function (root) {
  "use strict";
  const R = root.NowRules || require("./now-rules.js"), W = root.NowWords || require("./now-words.js"), NEAR = (root.NowViews || require("./now-views.js")).words;
  const { day, upper, thousands, WORD } = R, { utc, inUTC, ownTime, ownDate, bothTimes } = W, { said, told, may, cmesSay, noneSay, listOld, readAt } = NEAR;
  const MIN = 60e3, H = 3600e3, DAY = 24 * H, DEG = Math.PI / 180, NB = "\u00a0", WAIT = "–";
  const AU_KM = 149597870.7, LIGHT_S = AU_KM / 299792.458;   // one AU, and the seconds light takes for it
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), len = (p) => Math.hypot(p[0], p[1], p[2]);
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const line = (key, name, value, small = "", x = {}) => ({ key, name, value: [].concat(value), small, warn: !!x.warn, wait: !!x.wait, opens: x.opens || null });

  /** "Jan 20 to 24", "Jan 30 to Feb 3", "Jan 20": days of the reader's own calendar. */
  function ownDates(a, b, own) {
    const p = ownDate(a, own), q = ownDate(b, own);
    return p === q ? p : `${p} to ${p.slice(0, 3) === q.slice(0, 3) ? q.slice(4) : q}`;
  }

  // ───────────────────────── distances ─────────────────────────
  /** "1.65", "67.4": in AU. */
  const fig = (v) => (v >= 10 ? v.toFixed(1) : v.toFixed(2));
  /** How long light takes: "7.5 minutes", "24 h 3 min"; `long`: "24 hours and 3 minutes". */
  function lightTime(s, long = false) {
    if (s < 3600) { const m = s / 60; return `${m < 10 ? m.toFixed(1) : Math.round(m)} minutes`; }
    const q = Math.round(s / 60), h = Math.floor(q / 60), m = q % 60;
    return long ? `${h} hours${m ? ` and ${m} minute${m === 1 ? "" : "s"}` : ""}` : `${h}${NB}h${NB}${m}${NB}min`;
  }
  /** "136 million km", "26.0 billion km". */
  const inKm = (au) => { const k = au * AU_KM; return k >= 1e9 ? `${(k / 1e9).toFixed(1)}${NB}billion${NB}km` : `${Math.round(k / 1e6)}${NB}million${NB}km`; };
  /** The distance of a planet from Earth and from the Sun, by JPL's orbital elements as the view has them. light: with the light time, where the headline does not have it. */
  const farLine = (d, light = !!d.cme.list.length) => line("far", "Distance", `${inKm(d.earthAU)} from Earth`,
    `${light ? `light takes ${lightTime(d.earthAU * LIGHT_S)}. ` : ""}${fig(d.earthAU)}${NB}AU, and ${fig(d.sunAU)}${NB}AU from the Sun, computed. Sunlight there is ${sunlight(1 / d.sunAU ** 2)} as at Earth`);
  const sunlight = (x) => (x >= 1 ? `${x.toFixed(1)} times as strong` : `${x >= 0.1 ? Math.round(x * 100) : (x * 100).toFixed(1)}${NB}% as strong`);
  /** "Light from Mars takes 7.5 minutes to reach Earth.": how far it is, for a headline. */
  const lightSays = (d) => `Light from ${d.name} takes ${lightTime(d.earthAU * LIGHT_S)} to reach Earth.`;
  /** How much of the Sun's face as Earth sees it a planet sees too: both see half the Sun, `angle` apart round it. What a GOES satellite measures of a flare reaches the planet too where its side is the same. */
  function faceLine(d) {
    const a = d.angle, name = "The Sun's face", at = `${d.name} is ${Math.round(a)}° from Earth around the Sun`;
    return a < 60 ? line("face", name, "mostly the side Earth sees", `${at}, so most flares seen from Earth shine on it too`)
      : a <= 120 ? line("face", name, "partly the side Earth sees", `${at}, so many flares that shine on it are out of Earth's sight`)
      : line("face", name, "mostly the side Earth does not see", `${at}, so most flares that shine on it are out of Earth's sight`);
  }

  // ───────────────────────── CMEs on their way to another place ─────────────────────────
  /** Whose arrival DONKI's runs list for the view: its names of places (js/cme.js, enlilElsewhere). Mercury itself is none of them; BepiColombo orbits it since November 2026. */
  const AIM = { mars: { place: "Mars", name: "Mars" }, mercury: { place: "BepiColombo", name: "Mercury", from: Date.UTC(2026, 10, 21, 18, 24) }, jupiter: { place: "Juno", name: "Jupiter" } };
  /** { state: "asking" | "ready" | "unreachable", list: [{ cme, arrival, earliest, latest, runs, glancing }] by arrival, since, read, n, run, short }: those due, and those of the last day. run: how many of the n CMEs listed (with those of which DONKI
   *  gives no direction, undrawable: js/cme.js. They have no run) have a model run that reaches the planet's distance from the Sun, au. Nothing is known of where the others go. short: how many of all runs end before it. Most of DONKI's end at 2 AU, and Jupiter is at 5. */
  function toward(rung, t, sun, au = 0) {
    const aim = AIM[rung], CME = root.CME, cmes = (sun && sun.cmes) || [], out = [];
    if (CME) for (const c of cmes) for (const e of CME.enlilElsewhere(c)) if (e.location === aim.place && e.arrival > t - DAY && !(e.arrival < aim.from)) out.push({ cme: c, ...e });
    const read = sun && isFinite(sun.read) ? sun.read : NaN, state = !sun || sun.status === "idle" || (sun.status === "loading" && !isFinite(read)) ? "asking" : sun.status === "unreachable" ? "unreachable" : "ready";
    const far = (r) => (r.au ?? 2) >= au, runs = cmes.flatMap(c => c.runs);
    return { place: aim.place, name: aim.name, n: cmes.length + ((sun && sun.undrawable) || 0), run: cmes.filter(c => c.runs.some(far)).length, runs: runs.length, short: runs.filter(r => !far(r)).length, state, list: out.sort((a, b) => a.arrival - b.arrival), since: CME ? CME.monthsFor(t)[0] : NaN, read };
  }
  /** One whose time has passed: "may have reached Mars". Nobody there says whether it did. */
  const past = (c, name) => `may have ${c.glancing ? "grazed" : "reached"} ${name}`;
  /** DONKI's list for js/now-views.js: whether it answers, and when it was read. */
  const asList = (q, t) => ({ donki: q.state, donkiRead: q.read, t });
  /** The headline of a planet: the CMEs on their way there, else the last of the past day, else how far the planet is and that no run brings one. (Not that none is known: many CMEs have no run.) */
  function planetSays(d, own) {
    const q = d.cme, due = q.list.filter(x => x.arrival > d.t), c = q.list[q.list.length - 1];
    if (due.length) return cmesSay(due, d.t, own, q.name);
    if (c) return `A solar eruption (CME) ${past(c, q.name)} ${W.ownDay(c.arrival, d.t, own, true)}.`;
    return `${lightSays(d)} ${noneSay(asList(q, d.t), "No model run brings a solar eruption there.")}`;
  }
  /** Their line: the hour of the first, or in what none is listed. The headline has how many they are. */
  function cmeLine(q, t, own) {
    const due = q.list.filter(x => x.arrival > t), n = due.length, c = due[0] || q.list[q.list.length - 1], g = due.filter(x => x.glancing).length, row = (value, small, x = {}) => ({ ...line("cmes", "Solar eruptions", value, small, { opens: "cmeThere", ...x }), ...(c ? { title: `${n > 1 ? "The first " : ""}${inUTC(c.arrival)}` } : {}) });
    const old = listOld(asList(q, t)) ? `List of ${readAt(q.read, t)}` : "", warn = !!old;
    if (c && !n) return row(`due ${ownTime(c.arrival, t, own, true)}`, said("whether it came is not known here", "Give or take many hours", "A model's estimate, NASA DONKI", old), { warn });
    if (c) return row(`${n > 1 ? "the first " : ""}${ownTime(c.arrival, t, own, true)}`, said("give or take many hours", g && g < n ? `${n - g} may reach, ${g} may graze ${q.name}` : "", "A model's estimate, NASA DONKI", old), { warn });
    if (q.state === "asking") return row(WAIT, "", { wait: true });
    if (q.state !== "ready") return row("not known", "DONKI, which lists CMEs, is asked again", { wait: true });
    if (old) return row("not known now", `NASA's DONKI was last read at ${readAt(q.read, t)}`, { warn });
    const jup = q.place === "Juno", read = isFinite(q.read) ? `, read at ${readAt(q.read, t)}` : "";
    if (!q.n) return row("none listed", `no CME since ${day(q.since)}. NASA DONKI${read}`);
    if (!q.run && !jup) return row("no model run", `for the ${q.n === 1 ? "one CME" : `${q.n} CMEs`} since ${day(q.since)}. NASA DONKI${read}`);
    return row(q.run ? "none in the model runs" : "not known", jup ? said(`${q.run || "none"} of the ${q.n} CMEs since ${day(q.since)} ${q.run > 1 ? "were" : "was"} run as far as Jupiter, by NASA's DONKI`, "One takes two to three weeks there")
      : `made for ${q.run === q.n ? (q.n === 1 ? "the one CME" : `all ${q.n} CMEs`) : `${q.run} of the ${q.n} CMEs`} since ${day(q.since)}. NASA DONKI${read}`);
  }
  /** What the line opens: each CME with its arrival on both clocks, its runs and its page at DONKI. */
  function cmePart(m, d) {
    const q = d.cme, LINK = 'target="_blank" rel="noopener noreferrer"';
    const rows = q.list.slice(0, 6).map(x => `<li><span>${esc(`The CME of ${day(x.cme.start)}, ${thousands(x.cme.analysis.speed)}${NB}km/s, ${x.arrival > d.t ? `${may([x], q.name)} about` : past(x, q.name)} ${bothTimes(x.arrival, d.t, d.own)}`)}</span><em>${x.runs > 1 ? `${x.runs} WSA–Enlil runs${x.latest - x.earliest >= H ? `, ${Math.round((x.latest - x.earliest) / H)}${NB}hours apart` : ""}` : "a WSA–Enlil run"}, ${x.cme.link ? `<a href="${esc(x.cme.link)}" ${LINK}>NASA DONKI</a>` : "NASA DONKI"}</em></li>`).join("");
    const note = [];
    if (q.state === "asking") note.push("Asking NASA's DONKI for CMEs.");
    else if (q.state === "unreachable") note.push(q.list.length ? "NASA's DONKI did not send its whole list, so more may be on their way." : "NASA's DONKI does not answer, so CMEs on their way are not known here.");
    else if (!q.list.length) note.push(`DONKI lists ${q.n ? `${q.n} CME${q.n > 1 ? "s" : ""}` : "no CME"} since ${day(q.since)}.${q.n ? ` No model run brings one to ${q.name} from today on.` : ""}`);
    if (q.n && q.state !== "asking") note.push(`${q.run} of ${q.n} ${q.n > 1 ? "have" : "has"} a run that reaches the distance of ${q.name}.${q.run < q.n ? " Where the rest go is not known here." : ""}${q.short ? ` ${q.short} of all ${q.runs} runs end closer to the Sun.` : ""}`);
    if (listOld(asList(q, m.t))) note.push("NASA's DONKI has not sent a new list since then. Newer CMEs are missing here.");
    if (d.rung === "mercury") note.push("The runs give the arrival at BepiColombo, which orbits Mercury. A fast CME can be there within a day, before a run is made.");
    if (d.rung === "jupiter") note.push("The runs give the arrival at Juno, which orbits Jupiter. A CME takes about two to three weeks to get there, so one that left the Sun earlier can be missing here.");
    if (q.list.length) note.push(`These hours are a model's. At Earth, two in three of the CMEs that came did so within 12 hours of them. This page has no such count for ${q.name}. Many never arrive.`);
    if (q.state !== "asking") note.push(`A CME is listed once a run has been made for it.${isFinite(q.read) ? ` DONKI, read at ${R.when(q.read, m.t)}${NB}UTC.` : ""}`);
    return `${rows ? `<ul class="ng-ev">${rows}</ul>` : ""}${note.map(s => `<p class="np-n">${esc(s)}</p>`).join("")}`;
  }

  // ───────────────────────── the Moon ─────────────────────────
  const sind = (x) => Math.sin(x * DEG), cosd = (x) => Math.cos(x * DEG), RE_KM = 6371.2;
  /** The Moon about the Earth, GSE [R_E], and how far it is from the Sun round the sky [°, 180 at full Moon]: the Astronomical Almanac's low-precision formulas, as js/aurora-now.js has them,
   *  with their parallax for the distance. Within 0.2 R_E of JPL Horizons over the nine days of assets/data/artemis2.json. */
  function moonAt(ms) {
    const n = (ms - Date.UTC(2000, 0, 1, 12)) / DAY, T = n / 36525;
    const lon = 218.32 + 481267.881 * T + 6.29 * sind(135.0 + 477198.87 * T) - 1.27 * sind(259.3 - 413335.36 * T) + 0.66 * sind(235.7 + 890534.22 * T) + 0.21 * sind(269.9 + 954397.74 * T) - 0.19 * sind(357.5 + 35999.05 * T) - 0.11 * sind(186.5 + 966404.03 * T);
    const lat = 5.13 * sind(93.3 + 483202.02 * T) + 0.28 * sind(228.2 + 960400.89 * T) - 0.28 * sind(318.3 + 6003.15 * T) - 0.17 * sind(217.6 - 407332.21 * T);
    const par = 0.9508 + 0.0518 * cosd(135.0 + 477198.87 * T) + 0.0095 * cosd(259.3 - 413335.36 * T) + 0.0078 * cosd(235.7 + 890534.22 * T) + 0.0028 * cosd(269.9 + 954397.74 * T);
    const g = 357.528 + 0.9856003 * n, sun = 280.460 + 0.9856474 * n + 1.915 * sind(g) + 0.020 * sind(2 * g), e = lon - sun, r = 6378.137 / sind(par) / RE_KM;
    return { p: [r * cosd(lat) * cosd(e), r * cosd(lat) * sind(e), r * sind(lat)], r, age: ((e % 360) + 360) % 360 };
  }
  /** The names of js/hsoview.js's regions, as far as they matter at the Moon's distance. */
  const PLACE = { "Solar wind": "wind", "Bow shock": "shock", Magnetosheath: "sheath", Magnetopause: "edge" }, placeOf = (name) => PLACE[name] || "tail";
  const NOWIND = { n: NaN, v: NaN, bz: NaN, bt: NaN };        // (the boundaries' own defaults then: 2 nPa, B_z 0, 400 km/s)
  /** Where a place of the Moon's lies against the view's boundaries (Shue et al. 1998, Jelínek et al. 2012), for a wind; null before js/hsoview.js is there. */
  const against = (p, wind) => { const M = root.HSOView; return M && M.region ? placeOf(M.region(p, M.boundary(wind || NOWIND, 0, 0))[0]) : null; };
  /** The Moon's crossings in the days about t, by the hour and for a typical wind: [{ t, to }], the first being where it is at the start. */
  const roads = new Map();
  function crossings(t) {
    const h0 = Math.floor(t / H);
    if (!root.HSOView || !root.HSOView.region) return null;
    if (!roads.has(h0)) {
      roads.clear();
      const out = [], from = h0 - 8 * 24, to = h0 + 36 * 24, B = root.HSOView.boundary(NOWIND, 0, 0);
      let was = null;
      for (let h = from; h <= to; h++) { const k = placeOf(root.HSOView.region(moonAt(h * H).p, B)[0]); if (k !== was) out.push({ t: h * H, to: k }); was = k; }
      roads.set(h0, out);
    }
    return roads.get(h0);
  }
  /** Its stay in the tail that runs at t or comes next: { in, out, full } [ms], the magnetopause counted with the tail. null: not known. */
  function tailStay(t, here) {
    const c = crossings(t), inside = (k) => k === "tail" || k === "edge";
    if (!c) return null;
    for (let i = 1; i < c.length; i++) {
      if (!inside(c[i].to) || inside(c[i - 1].to)) continue;
      const out = c.slice(i + 1).find(x => !inside(x.to));
      if (!out) return null;
      if (out.t <= t) continue;
      if (inside(here) && c[i].t > t + 3 * DAY) return null;      // (by this wind it is in the tail that it is leaving, or at its edge: when it is out is not known, and the next stay is next month's)
      let full = c[i].t; while (full < out.t && moonAt(full).age < 180) full += H;
      return { in: c[i].t, out: out.t, full: full < out.t ? full : NaN };
    }
    return null;
  }
  const MOON_IS = { wind: "in the solar wind", shock: "near Earth's bow shock", sheath: "in the magnetosheath", edge: "at the edge of Earth's magnetic tail", tail: "in Earth's magnetic tail" };
  const MOON_SAYS = { wind: "The Moon is in the solar wind.", shock: "The Moon is near Earth's bow shock, where the solar wind slows down.",
    sheath: "The Moon is in the magnetosheath, where the solar wind flows around Earth's magnetic field.", edge: "The Moon is at the edge of Earth's magnetic tail.", tail: "The Moon is in Earth's magnetic tail, out of the solar wind." };
  /** Its headline is where it is and when it crosses the tail, or a radiation storm. The first two lines have the rest of the same: the distance and how long, or in a storm where and when. */
  function moon(m, d) {
    const t = d.t, own = d.own, s = d.tail, here = d.place, in_ = here === "tail" || here === "edge", storm = m.S >= 1 && m.protons ? `${upper(WORD[m.S])} radiation storm (S${m.S}) near Earth. The Moon has no air and no global magnetic field to stop it.` : "";
    const then = !s || (!in_ && s.in <= t) ? "" : in_ ? `It leaves the tail about ${ownDate(s.out, own)}.` : `It crosses Earth's magnetic tail about ${ownDates(s.in, s.out, own)}.`;
    const say = storm || (here ? `${MOON_SAYS[here]}${then ? ` ${then}` : ""}` : "Where the Moon is against Earth's magnetosphere is not known yet.");
    const lines = [], far = `${thousands(Math.round(d.km / 1000) * 1000)}${NB}km from Earth`, by = `by the view's model boundaries for ${d.typical ? "a typical wind: today's is not known" : "the wind now"}`;
    lines.push(!here ? line("place", "The Moon", WAIT, "", { wait: true }) : storm ? line("place", "The Moon", MOON_IS[here], `${by}. ${far}, computed`) : line("place", "The Moon", far, `computed. Where it stands is ${by}`));
    const tail = (value, small, x = {}) => ({ ...line("tail", "Magnetic tail", value, small, { opens: "moonTail", ...x }), ...(s ? { title: s.in > t ? `${inUTC(s.in)}, to ${inUTC(s.out)}` : `Until ${inUTC(s.out)}` } : {}) });
    const full = s && isFinite(s.full) ? (s.full > t ? `around the full Moon of ${ownDate(s.full, own)}` : `the Moon was full ${ownDate(s.full, own)}`) : "", whose = "An estimate, for a typical wind", days = s ? `about ${Math.round((s.out - s.in) / DAY)}${NB}days` : "";
    lines.push(!here ? tail(WAIT, "", { wait: true }) : !s ? tail(in_ && storm ? `the Moon is ${here === "tail" ? "in it" : "at its edge"}` : "not known", in_ ? "when the Moon leaves it is not known for the wind now" : "")
      : in_ && s.in > t ? tail(storm ? `the Moon is in it until about ${ownDate(s.out, own)}` : "reached already", said(`in a typical wind about ${ownDate(s.in, own)}`, "An estimate"))   // (today's wind has it there some hours before a typical one)
      : in_ ? tail(storm ? `the Moon is in it until about ${ownDate(s.out, own)}` : `in it since about ${ownDate(s.in, own)}`, said(full, whose)) : s.in > t ? tail(storm ? `the Moon crosses it about ${ownDates(s.in, s.out, own)}` : `next crossing: ${days}`, said(full, whose))
      : tail(`near the Moon until about ${ownDate(s.out, own)}`, "in a typical wind the Moon is in it now, in today's it is not. An estimate"));
    lines.push(NEAR.windAtEarth(m, { own }), NEAR.radiationLine(m, { own }, " near Earth", true));
    const a = d.artemis, n = a.list.length;
    lines.push(n ? line("artemis", "ARTEMIS", n > 1 ? "two NASA spacecraft" : "a NASA spacecraft", `in orbit there, ${new Set(a.list.map(x => x.place)).size === 1 ? `${n > 1 ? "both" : a.list[0].name} ${MOON_IS[a.list[0].place]}` : a.list.map(x => `${x.name.replace("ARTEMIS-", "")} ${MOON_IS[x.place]}`).join(", ")}. By SSCWeb's positions and the same model`, { opens: "craft" })
      : a.wait ? line("artemis", "ARTEMIS", WAIT, "", { wait: true }) : line("artemis", "ARTEMIS", "positions not known", "NASA's SSCWeb has sent none for now"));
    return told(say, lines);
  }
  /** What the line of the tail opens: the crossings to come, on both clocks. */
  const CROSSED = { wind: "back in the solar wind", shock: "reaches the bow shock", sheath: "enters the magnetosheath", edge: "reaches the magnetopause, the tail's edge", tail: "enters the magnetic tail" };
  function tailPart(m, d) {
    const c = (crossings(d.t) || []).slice(1).filter(x => x.t > d.t), end = c.findIndex(x => x.to === "wind"), rows = (end < 0 ? c : c.slice(0, end + 1)).filter(x => x.to !== "shock");
    const leaving = (i) => rows[i].to === "sheath" && (i ? rows[i - 1].to === "edge" || rows[i - 1].to === "tail" : d.place === "edge" || d.place === "tail");
    return `${rows.length ? `<ul class="ng-ev">${rows.filter(x => x.to !== "edge" || rows.length < 3).map(x => `<li><span>${esc(bothTimes(x.t, d.t, d.own))}</span><em>${esc(leaving(rows.indexOf(x)) ? "out of the tail, in the magnetosheath" : CROSSED[x.to])}</em></li>`).join("")}</ul>` : ""}`
      + ["Estimates from the Moon's computed path and the view's model boundaries (Shue et al. 1998, Jelínek et al. 2012) for a typical wind: 2 nPa, no northward or southward field.",
        "The wind on the day moves these boundaries, and the tail swings with it. The times can be off by many hours.", "The Moon is in the tail on four to five days of each month (Nykyri et al. 2024)."].map(s => `<p class="np-n">${esc(s)}</p>`).join("");
  }

  // ───────────────────────── Mars, Mercury, Jupiter ─────────────────────────
  function mars(m, d) {
    const last = d.tianwen;
    return told(planetSays(d, d.own), [cmeLine(d.cme, d.t, d.own),
      line("data", "Measurements", "nothing live", `${last ? `the last field and plasma here: Tianwen-1's field of ${last}, and MAVEN's data of ${dated(d.mavenLost)}` : `MAVEN's data end on ${dated(d.mavenLost)}`}. The rovers' pictures and weather are newer`, { wait: d.asked }),
      line("bounds", "Bow shock", `${d.bs.toFixed(1)} Mars radii out`, `toward the Sun from its center, by an average model (${d.model}). Mars has no global magnetic field to hold the wind off`),
      faceLine(d), farLine(d)]);
  }
  const dated = (ms) => `${day(ms).replace(" ", NB)}, ${new Date(ms).getUTCFullYear()}`;
  function mercury(m, d) {
    return told(planetSays(d, d.own), [cmeLine(d.cme, d.t, d.own),
      line("data", "Measurements", "nothing live", `BepiColombo has been in orbit since ${dated(AIM.mercury.from)}, and its data from there are not public yet. MESSENGER measured there until ${dated(d.messengerEnd)}`),
      line("bounds", "Magnetopause", `${d.mp.toFixed(1)} Mercury radii out`, `toward the Sun from its center, by a model (${d.model}) for its distance from the Sun now. The wind there is not measured`),
      faceLine(d), farLine(d)]);
  }
  const SIDE = (lt) => (lt >= 3 && lt < 9 ? "over the morning side" : lt >= 9 && lt < 15 ? "over the day side" : lt >= 15 && lt < 21 ? "over the evening side" : "over the night side");
  function jupiter(m, d) {
    const j = d.juno, q = d.cme, quiet = !q.list.length;       // (the headline does not wait for Juno's table, so that it does not change under the reader's eyes)
    const lines = [];
    lines.push(j ? line("juno", "Juno", `${Math.round(j.r)} Jupiter radii out`, `the only spacecraft in orbit there, ${j.inside === null ? "its distance from Jupiter's center" : `${j.inside ? "inside" : "outside"} the model magnetosphere`}. ${said(isFinite(j.next) ? `Next close to the planet about ${ownDate(j.next, d.own)}` : "", j.predicted ? "By JPL's predicted path" : "By JPL's path", quiet ? "" : "Its data are not live")}`)
      : line("juno", "Juno", d.wait ? WAIT : "position not known", d.wait ? "" : "JPL's table does not reach this time", { wait: d.wait }));
    lines.push(d.io ? line("io", "Io", SIDE(d.io.lt), `${d.io.r.toFixed(1)} Jupiter radii from its center, computed. Gas from the volcanoes of Io feeds a ring of plasma along its orbit`) : line("io", "Io", d.wait ? WAIT : "position not known", "", { wait: d.wait }));
    lines.push(line("bounds", "Magnetopause", `about ${Math.round(d.mp)} Jupiter radii out`, `toward the Sun from its center, by a model (Joy et al. 2002) ${d.modeled ? `for the wind that ${d.modeled} gives now` : "for a typical wind"}. The wind there is not measured`));
    lines.push(cmeLine(q, d.t, d.own), farLine(d));
    // (where none is listed the headline does not say that none is known: a CME is on its way there for two to three weeks, and the list can be shorter)
    return told(quiet ? `${lightSays(d)} Nothing measured there is live.` : planetSays(d, d.own), lines);
  }

  // ───────────────────────── the edge of the heliosphere ─────────────────────────
  const voyagers = (hours) => `Both Voyagers are in interstellar space. A signal from Voyager 1 takes about ${hours} hours to reach Earth.`;
  function interstellar(m, d) {
    const data = line("data", "Measurements", "nothing live", "both Voyagers still send data, which reach the public archives later"), by = (k) => d.craft.find(c => c.key === k), v1 = by("voyager1"), v2 = by("voyager2"), nh = by("newHorizons");
    if (!v1 || !v2) {
      const says = d.wait ? "Loading the positions of the Voyagers." : "The positions of the Voyagers are not known for this time.";
      return told(says, [["voyager1", "Voyager 1"], ["voyager2", "Voyager 2"], ["newHorizons", "New Horizons"], ["edge", "Heliopause"]].map(([k, n]) => line(k, n, d.wait ? WAIT : "not known", "", { wait: d.wait })).concat(data), d.wait ? voyagers(24) : "");
    }
    const far = (c) => `${inKm(c.earth)} from Earth`, by_ = (c, light = true) => `${fig(c.earth)}${NB}AU, by JPL Horizons${light ? `. Light takes ${lightTime(c.light)}` : ""}`, out = (k) => `Crossed the heliopause ${dated(d.out[k].t)}`;
    // (Voyager 1's light time is in the headline)
    return told(voyagers(Math.round(v1.light / 3600)), [
      line("voyager1", "Voyager 1", far(v1), said(by_(v1, false), out("voyager1")), { opens: "edge" }),
      line("voyager2", "Voyager 2", far(v2), said(by_(v2), out("voyager2")), { opens: "edge" }),
      ...(nh ? [line("newHorizons", "New Horizons", far(nh), said(by_(nh), "Still inside the heliosphere, in the solar wind"))] : []),
      line("edge", "Heliopause", "about 120 AU from the Sun", `the edge of the heliosphere. The Voyagers crossed it at ${d.out.voyager1.au.toFixed(1)} and ${d.out.voyager2.au.toFixed(1)}${NB}AU. The surface drawn is a model`, { opens: "edge" }),
      data]);
  }
  /** What the line of the edge opens: what the Voyagers crossed and when, and whose the distances are. */
  function edgePart(m, d) {
    const H_ = root.Heliosphere, name = { voyager1: "Voyager 1", voyager2: "Voyager 2" }, ev = H_ ? H_.EVENTS.filter(e => e.kind !== "lightDay" && e.t <= d.t).sort((a, b) => a.t - b.t) : [];
    const day1 = H_ && H_.EVENTS.find(e => e.kind === "lightDay" && e.craft === "voyager1");
    return `<ul class="ng-ev">${ev.map(e => `<li><span>${esc(`${name[e.craft]} crossed the ${e.kind === "shock" ? "termination shock" : "heliopause"}, ${e.au.toFixed(1)}${NB}AU from the Sun`)}</span><em>${esc(dated(e.t))}, measured</em></li>`).join("")}</ul>`
      + ["At the termination shock the solar wind slows down. At the heliopause it ends, and the gas between the stars begins.", "Both boundaries move with the solar wind. The surfaces in the view are simple models through these crossings.",
        ...(day1 && day1.t <= d.t ? [`Voyager 1 has been more than one light-day from Earth since ${dated(day1.t)}, by JPL Horizons.`] : []),
        "Distances: JPL Horizons. It extends the Voyagers' paths from tracking that ends in 1992."].map(s => `<p class="np-n">${esc(s)}</p>`).join("");
  }

  // ───────────────────────── what the views add: d ─────────────────────────
  /** The angle at the Sun between Earth and the planet [°]. */
  const apart = (a, b) => Math.acos(clamp((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b)), -1, 1)) / DEG;
  const planetData = (P, key, t) => { const s = P.planet(key, t), e = P.planet("earth", t); return { sunAU: len(s), earthAU: Math.hypot(...s.map((v, i) => v - e[i])), angle: apart(s, e) }; };
  /** Juno's next closest approach to Jupiter [ms], from the orbit its state at t is on. Within an hour of the table's own through 2027, but for the day before a maneuver, when it can be a day off. */
  function perijove(J, s, t) {
    const r = len(s.r), a = 1 / (2 / r - (s.v[0] ** 2 + s.v[1] ** 2 + s.v[2] ** 2) / J.MU), es = (s.r[0] * s.v[0] + s.r[1] * s.v[1] + s.r[2] * s.v[2]) / Math.sqrt(J.MU * a), M = Math.atan2(es, 1 - r / a) - es, TURN = 2 * Math.PI;
    return a > 0 ? t + 1000 * (TURN - ((M % TURN) + TURN) % TURN) * Math.sqrt(a ** 3 / J.MU) : NaN;
  }
  /** Juno and Io by ten minutes of the clock. js/jupiter.js flies them through the days about one moment at a time, so the present and the moment of the time bar are both kept. */
  const jovian = new Map();
  function jovianAt(J, t) {
    if (!J.ready) return {};
    const k = Math.round(t / (10 * MIN));
    if (!jovian.has(k)) {
      if (jovian.size > 24) jovian.delete(jovian.keys().next().value);
      const s = J.juno(t), io = J.moon("io", t), F = J.jso(t);   // (the boundaries' frame has the spin axis for its z: Joy et al. 2002)
      jovian.set(k, { next: s ? perijove(J, s, t) : NaN, at: s && J.components(J.jss(t), s.r).map(v => v / J.RJ), io: io && J.components(F, io.r).map(v => v / J.RJ) });
    }
    return jovian.get(k);
  }
  const BUILD = {
    moon(t, m, { stage, bare }) {                              // (bare: for the headline of a moved time, which says nothing of the tail's days. They are two thousand steps of the model)
      const at = moonAt(t), w = m.wind && m.windOK && m.wind.n > 0 && m.wind.v > 0 ? m.wind : null;   // (without its density or speed the boundaries are for a typical one)
      const place = against(at.p, w), S = stage && stage.S, scene = stage && stage.scene, waits = (S && S.waits) || {};
      const list = scene && scene.regionsAt ? scene.regionsAt((t - stage.epoch) / 1000).filter(x => /^ARTEMIS/.test(x.name)).map(x => ({ name: x.name, place: placeOf(x.region), r: x.r })) : [];
      return { km: at.r * RE_KM, age: at.age, place, typical: !w, tail: place && !bare ? tailStay(t, place) : null, artemis: { list, wait: !list.length && (!scene || !!waits.craft) } };
    },
    mars(t, m, { sun }) {
      const M = root.Mars, model = M.modelOf(), last = M.tianwenIndex && M.tianwenIndex.lastDay;
      const at = planetData(M, "mars", t);
      return { name: "Mars", ...at, cme: toward("mars", t, sun, at.sunAU), bs: M.standoff(model.bs), model: model.bsCite, mavenLost: M.MAVEN_LOST, tianwen: last ? dated(Date.parse(`${last}T00:00:00Z`)) : "", asked: !last && /^Loading/.test(M.tianwenAbsence(t) || "") };
    },
    mercury(t, m, { sun }) {
      const M = root.Mercury, model = M.modelOf();
      const at = planetData(M, "mercury", t);
      return { name: "Mercury", ...at, cme: toward("mercury", t, sun, at.sunAU), mp: M.rssOf(model, t), model: "Korth et al. 2015", messengerEnd: M.MES_IMPACT };
    },
    jupiter(t, m, { sun }) {
      const J = root.Jupiter, w = J.windAt(t), p = J.clampP(w ? w.pdyn : J.PRESSURE.typical), { at, next, io } = jovianAt(J, t);
      let juno = null; const from = planetData(J, "jupiter", t);
      if (at) { const r = len(at), edge = J.joyRadius("mp", p, Math.acos(clamp(at[0] / r, -1, 1)), Math.atan2(-at[1], at[2])); juno = { r, inside: edge === null ? null : r < edge, next, predicted: t > Date.UTC(2026, 8, 26) }; }
      return { name: "Jupiter", ...from, cme: toward("jupiter", t, sun, from.sunAU), juno, io: io ? { r: len(io), lt: (((12 + Math.atan2(io[1], io[0]) / DEG / 15) % 24) + 24) % 24 } : null, mp: J.standoff("mp", p), modeled: w ? "the Tao model" : "", wait: !J.ready };
    },
    interstellar(t) {
      const X = root.Heliosphere, out = Object.fromEntries(X.EVENTS.filter(e => e.kind === "heliopause").map(e => [e.craft, e]));
      return { craft: X.ready ? X.craftAt(t) : [], out, wait: !X.ready };
    },
  };
  const HERE = { moon: () => true, mars: () => root.Mars, mercury: () => root.Mercury, jupiter: () => root.Jupiter, interstellar: () => root.Heliosphere };
  /** d for a view at the present (m.t), or at another time t. null where the view has no words here, or its file is not there. */
  function farData(rung, m, o = {}, t = m.t) { return BUILD[rung] && HERE[rung]() ? { rung, t, own: o.own || {}, ...BUILD[rung](t, m, o) } : null; }

  // ───────────────────────── another time than the present ─────────────────────────
  /** The headline while the view's time bar stands at ms: the time, and what is known of it. The Moon's boundaries are for a typical wind then, and a CME is named where a run brings one within half a day. */
  function farAt(rung, ms, m, o = {}) {
    const at = `${upper(W.shownTime(ms, m.t, o.own))}.`, d = farData(rung, { ...m, wind: null, windOK: false }, { ...o, bare: true }, ms);
    if (!d) return at;
    if (rung === "moon") return d.place ? `${at} ${MOON_SAYS[d.place].replace(/^The Moon is ([^,.]*).*$/, "The Moon is $1, for a typical wind.")}` : at;
    if (rung === "interstellar") { const [a, b] = ["voyager1", "voyager2"].map(k => d.craft.find(c => c.key === k)); return a && b ? `${at} Voyager 1 is ${fig(a.earth)} AU from Earth, Voyager 2 ${fig(b.earth)} AU.` : at; }
    const c = d.cme.list.find(x => Math.abs(x.arrival - ms) <= 12 * H);
    if (c) return `${at} A solar eruption (CME) may be ${c.glancing ? "grazing" : "reaching"} ${d.name} about then, by NASA's model runs.`;
    if (rung === "jupiter" && d.juno) return `${at} Juno is ${Math.round(d.juno.r)} Jupiter radii from Jupiter, and Io is ${SIDE(d.io.lt)}.`;
    return `${at} ${d.name} is ${fig(d.earthAU)} AU from Earth, and light takes ${lightTime(d.earthAU * LIGHT_S)}.`;
  }

  /** A part, and the views it belongs to: in another one it has nothing to say. */
  const part = (rungs, title, html) => ({ rungs, title: (m, d) => (d && rungs.includes(d.rung) ? title(m, d) : ""), html: (m, d) => (d && rungs.includes(d.rung) ? html(m, d) : "") });
  const api = { moon, mars, mercury, jupiter, interstellar, farData, farAt: (...a) => NEAR.fit(farAt(...a)),
    farParts: { cmeThere: part(["mars", "mercury", "jupiter"], (m, d) => `Solar eruptions toward ${d.name}`, cmePart), moonTail: part(["moon"], () => "The Moon and Earth's magnetic tail", tailPart), edge: part(["interstellar"], () => "The edge of the heliosphere", edgePart) },
    farTools: { moonAt, tailStay, crossings, toward, ownDates, lightTime, perijove } };
  Object.assign(root.NowViews = root.NowViews || {}, api);
  if (typeof module !== "undefined" && module.exports) module.exports = root.NowViews;
})(typeof window !== "undefined" ? window : globalThis);

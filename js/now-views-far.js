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
 * No drawing and no request. tools/now_views_far_check.js runs it in node against the page's tables and JPL Horizons' numbers.
 */
(function (root) {
  "use strict";
  const R = root.NowRules || require("./now-rules.js"), W = root.NowWords || require("./now-words.js");
  const { day, upper, thousands, WORD } = R, { utc, ago } = W;
  const MIN = 60e3, H = 3600e3, DAY = 24 * H, DEG = Math.PI / 180, NB = "\u00a0", WAIT = "–";
  const AU_KM = 149597870.7, LIGHT_S = AU_KM / 299792.458;   // one AU, and the seconds light takes for it
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), len = (p) => Math.hypot(p[0], p[1], p[2]);
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], two = (n) => String(n).padStart(2, "0");
  const line = (key, name, value, small = "", x = {}) => ({ key, name, value: [].concat(value), small, warn: !!x.warn, wait: !!x.wait, opens: x.opens || null });

  // ───────────────────────── the reader's clock ─────────────────────────
  /** A time on the reader's own clock, as NowWords.ownHours has the hours of a storm: { mon, d, hour: "3 PM AKST" } to the nearest hour; in UTC where the clock goes by it or the browser
   *  does not tell its zone. A zone has its letters only in the English of its own part of the world (CET is GMT+1 in en-US). */
  const ZONES = ["en-US", "en-CA", "en-GB", "en-AU", "en-NZ", "en-IN", "en-ZA"], clocks = new Map();
  const inUTC = (ms) => { const a = new Date(ms), b = new Date(ms + 30 * MIN); return { mon: a.getUTCMonth(), d: a.getUTCDate(), y: a.getUTCFullYear(), hour: `${two(b.getUTCHours())}:00${NB}UTC`, on: `${MONTH[b.getUTCMonth()]}${NB}${b.getUTCDate()}`, utc: true }; };
  function ownClock(ms, own = {}) {
    try {
      const zone = own.zone || Intl.DateTimeFormat().resolvedOptions().timeZone, h12 = own.h12 ?? !!new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12;
      if (!zone || /^(Etc\/)?(UTC|GMT|UCT|Zulu|Universal)$/.test(zone)) return inUTC(ms);
      if (!clocks.has(zone)) clocks.set(zone, { f: new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }), z: ZONES.map(l => new Intl.DateTimeFormat(l, { timeZone: zone, timeZoneName: "short" })) });
      const { f, z } = clocks.get(zone), at = (t) => Object.fromEntries(f.formatToParts(t).map(x => [x.type, +x.value]));
      const a = at(ms), b = at(ms + 30 * MIN), h = b.hour % 24, names = z.map(x => x.formatToParts(ms).find(y => y.type === "timeZoneName").value);
      return { mon: a.month - 1, d: a.day, y: a.year, hour: `${h12 ? `${h % 12 || 12}${NB}${h < 12 ? "AM" : "PM"}` : `${two(h)}:00`}${NB}${names.find(n => !/^(GMT|UTC)[+\-\u2212]/.test(n)) || names[0]}`, on: `${MONTH[b.month - 1]}${NB}${b.day}`, utc: false };
    } catch (e) { return inUTC(ms); }
  }
  /** "Jan 4": the reader's own date. */
  const ownDay = (ms, own) => { const c = ownClock(ms, own); return `${MONTH[c.mon]}${NB}${c.d}`; };
  /** "Jan 20 to 24", "Jan 30 to Feb 3", "Jan 20". */
  function ownDays(a, b, own) {
    const p = ownClock(a, own), q = ownClock(b, own), from = `${MONTH[p.mon]}${NB}${p.d}`;
    return p.mon === q.mon && p.d === q.d ? from : `${from} to ${p.mon === q.mon ? q.d : `${MONTH[q.mon]}${NB}${q.d}`}`;
  }
  /** "Jan 4 about 3 PM AKST". */
  const ownHour = (ms, own) => { const c = ownClock(ms, own); return `${c.on} about ${c.hour}`; };
  /** "Jan 5, 00:00 UTC", for the pointer. */
  const inWords = (ms) => { const u = inUTC(ms); return `${u.on}, ${u.hour}`; };
  /** "Jan 4 about 3 PM AKST (Jan 5, 00:00 UTC)", for an opened part. */
  const bothClocks = (ms, own) => { const c = ownClock(ms, own), u = inUTC(ms); return c.utc ? `${u.on} about ${u.hour}` : `${c.on} about ${c.hour} (${c.on === u.on ? "" : `${u.on}, `}${u.hour})`; };

  // ───────────────────────── distances ─────────────────────────
  /** "1.65", "67.4": in AU. */
  const fig = (v) => (v >= 10 ? v.toFixed(1) : v.toFixed(2));
  /** How long light takes: "7.5 minutes", "24 h 3 min"; `long`: "24 hours and 3 minutes". */
  function lightTime(s, long = false) {
    if (s < 3600) { const m = s / 60; return `${m < 10 ? m.toFixed(1) : Math.round(m)} minutes`; }
    const q = Math.round(s / 60), h = Math.floor(q / 60), m = q % 60;
    return long ? `${h} hours${m ? ` and ${m} minute${m === 1 ? "" : "s"}` : ""}` : `${h}${NB}h ${m}${NB}min`;
  }
  /** The distance of a planet: from Earth in light time, and from the Sun, by JPL's orbital elements as the view has them. */
  const farLine = (d) => line("far", "Distance", `${lightTime(d.earthAU * LIGHT_S).replace(" ", " light-")} from Earth`,
    `${fig(d.earthAU)}${NB}AU from Earth, ${fig(d.sunAU)}${NB}AU from the Sun, computed. Sunlight there is ${sunlight(1 / d.sunAU ** 2)} as at Earth`);
  const sunlight = (x) => (x >= 1 ? `${x.toFixed(1)} times as strong` : x >= 0.1 ? `${Math.round(x * 100)}% as strong` : `${(x * 100).toFixed(1)}% as strong`);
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
  /** { state: "asking" | "ready" | "unreachable", list: [{ cme, arrival, earliest, latest, runs, glancing }] by arrival, since, read }: those due, and those of the last day. */
  function toward(rung, t, sun) {
    const aim = AIM[rung], CME = root.CME, cmes = (sun && sun.cmes) || [], out = [];
    if (CME) for (const c of cmes) for (const e of CME.enlilElsewhere(c)) if (e.location === aim.place && e.arrival > t - DAY && !(e.arrival < aim.from)) out.push({ cme: c, ...e });
    const read = sun && isFinite(sun.read) ? sun.read : NaN, state = !sun || sun.status === "idle" || (sun.status === "loading" && !isFinite(read)) ? "asking" : sun.status === "unreachable" ? "unreachable" : "ready";
    return { place: aim.place, name: aim.name, state, list: out.sort((a, b) => a.arrival - b.arrival), since: CME ? CME.monthsFor(t)[0] : NaN, read, n: cmes.length };
  }
  const may = (c, t, name) => (c.arrival <= t ? (c.glancing ? `may have grazed ${name}` : `may have reached ${name}`) : c.glancing ? `may graze ${name}` : `may reach ${name}`);
  const COUNT = ["No", "One", "Two", "Three", "Four", "Five"];
  /** Its sentence: those still to come, else the last of the past day, else that none is known. Jupiter's view has other words where none is listed: a CME is on its way there for two to
   *  three weeks, and the list can be shorter. */
  function cmeSays(q, t, own) {
    const due = q.list.filter(x => x.arrival > t), n = due.length, c = due[0] || q.list[q.list.length - 1];
    if (n > 1) return `${COUNT[n] || n} solar eruptions (CMEs) ${due.every(x => x.glancing) ? "may graze" : "may reach"} ${q.name}${ownDay(c.arrival, own) === ownDay(due[n - 1].arrival, own) ? "" : ", the first"} about ${ownDay(c.arrival, own)}.`;
    if (c) return `A solar eruption (CME) ${may(c, t, q.name)} about ${ownDay(c.arrival, own)}.`;
    return q.state === "ready" ? `No known eruption is headed for ${q.name}.` : q.state === "asking" ? "Asking NASA for solar eruptions." : "NASA's list of solar eruptions does not answer.";
  }
  function cmeLine(q, t, own) {
    const due = q.list.filter(x => x.arrival > t), n = due.length, c = due[0] || q.list[q.list.length - 1], row = (value, small, x = {}) => ({ ...line("cme", "Solar eruptions", value, small, { opens: "cmeThere", ...x }), ...(c ? { title: inWords(c.arrival) } : {}) });
    if (c) return row(n > 1 ? `${n}${NB}CMEs ${due.every(x => x.glancing) ? "may graze" : "may reach"} ${q.name}` : `a CME ${may(c, t, q.name)}`,
      `${n > 1 ? "the first " : ""}${ownHour(c.arrival, own)}, many hours either way. A model's estimate, NASA DONKI`);
    if (q.state === "asking") return row(WAIT, "asking NASA's DONKI for CMEs", { wait: true });
    if (q.state !== "ready") return row("not known", "NASA's DONKI, which lists CMEs, does not answer");
    return row("none known on the way", `in the model runs that NASA's DONKI lists for the CMEs since ${day(q.since)}${isFinite(q.read) ? `. Read at ${utc(q.read)}` : ""}`);
  }
  /** What the line opens: each CME with its arrival on both clocks, its runs and its page at DONKI. */
  function cmePart(m, d) {
    const q = d.cme, LINK = 'target="_blank" rel="noopener noreferrer"';
    const rows = q.list.slice(0, 6).map(x => `<li><span>${esc(`The CME of ${day(x.cme.start)}, ${thousands(x.cme.analysis.speed)}${NB}km/s, ${may(x, d.t, q.name)} ${bothClocks(x.arrival, d.own)}`)}</span><em>${x.runs > 1 ? `${x.runs} WSA–Enlil runs${x.latest - x.earliest >= H ? `, ${Math.round((x.latest - x.earliest) / H)}${NB}hours apart` : ""}` : "a WSA–Enlil run"}, ${x.cme.link ? `<a href="${esc(x.cme.link)}" ${LINK}>NASA DONKI</a>` : "NASA DONKI"}</em></li>`).join("");
    const note = [];
    if (q.state === "asking") note.push("Asking NASA's DONKI for CMEs.");
    else if (q.state === "unreachable") note.push(q.list.length ? "NASA's DONKI did not send its whole list, so more may be on their way." : "NASA's DONKI does not answer, so CMEs on their way are not known here.");
    else if (!q.list.length) note.push(`DONKI lists ${q.n ? `${q.n} CME${q.n > 1 ? "s" : ""}` : "no CME"} since ${day(q.since)}. No model run brings one to ${q.name} from today on.`);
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
      if (here === "tail" && c[i].t > t + 3 * DAY) return null;   // (by this wind it is in the tail it is leaving: when it is out is not known)
      let full = c[i].t; while (full < out.t && moonAt(full).age < 180) full += H;
      return { in: c[i].t, out: out.t, full: full < out.t ? full : NaN };
    }
    return null;
  }
  const MOON_IS = { wind: "in the solar wind", shock: "near Earth's bow shock", sheath: "in the magnetosheath", edge: "at the edge of Earth's magnetic tail", tail: "in Earth's magnetic tail" };
  const MOON_SAYS = { wind: "The Moon is in the solar wind.", shock: "The Moon is near Earth's bow shock, where the solar wind slows down.",
    sheath: "The Moon is in the magnetosheath, where the solar wind flows around Earth's magnetic field.", edge: "The Moon is at the edge of Earth's magnetic tail.", tail: "The Moon is in Earth's magnetic tail, out of the solar wind." };
  function moon(m, d) {
    const t = d.t, own = d.own, s = d.tail, here = d.place, in_ = here === "tail" || here === "edge", then = !s || (!in_ && s.in <= t) ? "" : in_ ? `It leaves the tail about ${ownDay(s.out, own)}.` : `It crosses Earth's magnetic tail about ${ownDays(s.in, s.out, own)}.`;
    const storm = m.S >= 1 && m.protons ? `${upper(WORD[m.S])} radiation storm (S${m.S}) near Earth. The Moon has no air and no global magnetic field to stop it.` : "";
    const say = storm || (here ? `${MOON_SAYS[here]}${then ? ` ${then}` : ""}` : "Where the Moon is against Earth's magnetosphere is not known yet.");
    const lines = [], p = m.protons, w = m.protonWarning;
    lines.push(here ? line("place", "The Moon", MOON_IS[here], `${thousands(Math.round(d.km / 1000) * 1000)}${NB}km from Earth, computed. By the view's model boundaries for ${d.typical ? "a typical wind: today's is not known" : "the wind now"}`)
      : line("place", "The Moon", WAIT, "", { wait: true }));
    const full = s && isFinite(s.full) ? (s.full > t ? `around the full Moon of ${ownDay(s.full, own)}. ` : `the Moon was full ${ownDay(s.full, own)}. `) : "", tail = (value, small, x = {}) => ({ ...line("tail", "Magnetic tail", value, small, { opens: "moonTail", ...x }), ...(s ? { title: s.in > t ? `${inWords(s.in)}, to ${inWords(s.out)}` : `Until ${inWords(s.out)}` } : {}) });
    lines.push(!here ? tail(WAIT, "", { wait: true }) : !s ? tail(here === "tail" ? "the Moon is in it" : "not known", here === "tail" ? "when it leaves is not known for the wind now" : "")
      : in_ ? tail(`the Moon is in it until about ${ownDay(s.out, own)}`, `${full}An estimate, for a typical wind`) : s.in > t ? tail(`the Moon crosses it about ${ownDays(s.in, s.out, own)}`, `${full}An estimate, for a typical wind`)
      : tail(`near the Moon until about ${ownDay(s.out, own)}`, `in a typical wind the Moon is in it now, in today's it is not. An estimate`));
    if (d.wind) lines.push({ ...d.wind, key: "wind", name: "Solar wind", opens: "wind" });
    lines.push(p ? line("sun", "Radiation", m.S ? [{ scale: "S", level: m.S }, `${WORD[m.S]} radiation storm`] : "no radiation storm",
      `${w ? `NOAA expects one (S${w.s} or more) until ${R.when(w.until, m.t)}${NB}UTC. ` : ""}Protons ${p.v < 10 ? p.v.toFixed(1) : thousands(Math.round(p.v))}${NB}pfu, measured by GOES near Earth${isFinite(p.t) ? ` at ${utc(p.t)}` : ""}`, { opens: "sun" })
      : m.asked("prot") ? line("sun", "Radiation", WAIT, "", { wait: true, opens: "sun" }) : line("sun", "Radiation", "not known", "NOAA's protons from GOES did not come", { opens: "sun" }));
    const a = d.artemis;
    lines.push(a.list.length ? line("artemis", "ARTEMIS", new Set(a.list.map(x => x.place)).size === 1 ? `${a.list.length > 1 ? "both" : a.list[0].name} ${MOON_IS[a.list[0].place]}` : a.list.map(x => `${x.name.replace("ARTEMIS-", "")} ${MOON_IS[x.place]}`).join(", "),
      `${a.list.length > 1 ? "two NASA spacecraft" : "a NASA spacecraft"} in orbit there. By SSCWeb's positions and the same model`, { opens: "craft" })
      : a.wait ? line("artemis", "ARTEMIS", WAIT, "", { wait: true }) : line("artemis", "ARTEMIS", "positions not known", "NASA's SSCWeb has sent none for now"));
    return { say, lines };
  }
  /** What the line of the tail opens: the crossings to come, on both clocks. */
  const CROSSED = { wind: "back in the solar wind", shock: "reaches the bow shock", sheath: "enters the magnetosheath", edge: "reaches the magnetopause, the tail's edge", tail: "enters the magnetic tail" };
  function tailPart(m, d) {
    const c = (crossings(d.t) || []).slice(1).filter(x => x.t > d.t), end = c.findIndex(x => x.to === "wind"), rows = (end < 0 ? c : c.slice(0, end + 1)).filter(x => x.to !== "shock");
    const leaving = (i) => rows[i].to === "sheath" && (i ? rows[i - 1].to === "edge" || rows[i - 1].to === "tail" : d.place === "edge" || d.place === "tail");
    return `${rows.length ? `<ul class="ng-ev">${rows.filter(x => x.to !== "edge" || rows.length < 3).map(x => `<li><span>${esc(upper(bothClocks(x.t, d.own)))}</span><em>${esc(leaving(rows.indexOf(x)) ? "out of the tail, in the magnetosheath" : CROSSED[x.to])}</em></li>`).join("")}</ul>` : ""}`
      + ["Estimates from the Moon's computed path and the view's model boundaries (Shue et al. 1998, Jelínek et al. 2012) for a typical wind: 2 nPa, no northward or southward field.",
        "The wind on the day moves these boundaries, and the tail swings with it. The times can be off by many hours.", "The Moon is in the tail on four to five days of each month (Nykyri et al. 2024)."].map(s => `<p class="np-n">${esc(s)}</p>`).join("");
  }

  // ───────────────────────── Mars, Mercury, Jupiter ─────────────────────────
  const NOT_LIVE = "No live data come from there.";
  function mars(m, d) {
    const say = `${cmeSays(d.cme, d.t, d.own)} ${NOT_LIVE}`, last = d.tianwen;
    return { say, lines: [cmeLine(d.cme, d.t, d.own),
      line("data", "Measurements", "nothing live", `${last ? `Last here: Tianwen-1's magnetic field of ${last}, and MAVEN's data of ` : "MAVEN's data end on "}${dated(d.mavenLost)}`),
      line("bounds", "Bow shock", `${d.bs.toFixed(1)} Mars radii toward the Sun`, `from its center, an average model (${d.model}). Mars has no global magnetic field to hold the wind off`),
      faceLine(d), farLine(d)] };
  }
  const dated = (ms) => `${day(ms).replace(" ", NB)}, ${new Date(ms).getUTCFullYear()}`;
  function mercury(m, d) {
    return { say: `${cmeSays(d.cme, d.t, d.own)} ${NOT_LIVE}`, lines: [cmeLine(d.cme, d.t, d.own),
      line("data", "Measurements", "nothing live", `BepiColombo has been in orbit since ${dated(AIM.mercury.from)}, and its data from there are not public yet. MESSENGER measured there until ${dated(d.messengerEnd)}`),
      line("bounds", "Magnetosphere", `reaches ${d.mp.toFixed(1)} Mercury radii toward the Sun`, `from its center, a model (${d.model}) for its distance from the Sun now. The wind there is not measured`),
      faceLine(d), farLine(d)] };
  }
  const SIDE = (lt) => (lt >= 3 && lt < 9 ? "over the morning side" : lt >= 9 && lt < 15 ? "over the day side" : lt >= 15 && lt < 21 ? "over the evening side" : "over the night side");
  function jupiter(m, d) {
    const j = d.juno, q = d.cme, t = d.t, c = q.list.find(x => x.arrival > t) || q.list[q.list.length - 1], near = j && isFinite(j.next) ? `Juno, the only spacecraft in orbit around Jupiter, passes close over the planet about ${ownDay(j.next, d.own)}. Its data are not live.` : "";
    const say = c ? `${cmeSays(q, t, d.own)} ${NOT_LIVE}` : near || "No live data come from Jupiter. Its moons are computed and its boundaries are models.";
    const lines = [];
    lines.push(j ? line("juno", "Juno", `${Math.round(j.r)} Jupiter radii from Jupiter`, `${j.inside === null ? "" : j.inside ? "inside the model magnetosphere. " : "outside the model magnetosphere. "}${upper(j.predicted ? "by JPL's predicted path" : "by JPL's path")}`)
      : line("juno", "Juno", d.wait ? WAIT : "position not known", d.wait ? "" : "JPL's table does not reach this time", { wait: d.wait }));
    lines.push(d.io ? line("io", "Io", SIDE(d.io.lt), `${d.io.r.toFixed(1)} Jupiter radii from its center, computed. Gas from the volcanoes of Io feeds a ring of plasma along its orbit`) : line("io", "Io", d.wait ? WAIT : "position not known", "", { wait: d.wait }));
    lines.push(line("bounds", "Magnetosphere", `reaches about ${Math.round(d.mp)} Jupiter radii toward the Sun`, `from its center, a model (Joy et al. 2002) ${d.modeled ? `for the wind that ${d.modeled} gives now` : "for a typical wind"}. The wind there is not measured`));
    const cme = cmeLine(q, t, d.own);
    lines.push(!q.list.length && q.state === "ready" ? { ...cme, value: ["none known"], small: `in the model runs that NASA's DONKI lists for the CMEs since ${day(q.since)}. One takes two to three weeks to Jupiter` } : cme);
    lines.push(farLine(d));
    return { say, lines };
  }

  // ───────────────────────── the edge of the heliosphere ─────────────────────────
  function interstellar(m, d) {
    const data = line("data", "Measurements", "nothing live", "Both Voyagers still send data, which reach the public archives later"), by = (k) => d.craft.find(c => c.key === k), v1 = by("voyager1"), v2 = by("voyager2"), nh = by("newHorizons");
    if (!v1 || !v2) {
      const says = d.wait ? "Loading the positions of the Voyagers." : "The positions of the Voyagers are not known for this time.";
      return { say: says, lines: [["voyager1", "Voyager 1"], ["voyager2", "Voyager 2"], ["newHorizons", "New Horizons"], ["edge", "Heliopause"]].map(([k, n]) => line(k, n, d.wait ? WAIT : "not known", "", { wait: d.wait })).concat(data) };
    }
    const at = (c) => `${lightTime(c.light)} at light speed`, far = (c) => `${fig(c.earth)}${NB}AU from Earth, by JPL Horizons`;
    return { say: `Both Voyagers are in interstellar space. A signal from Voyager 1 takes ${lightTime(v1.light, true)} to reach Earth.`, lines: [
      line("voyager1", "Voyager 1", at(v1), `${far(v1)}. In interstellar space since ${dated(d.out.voyager1.t)}`, { opens: "edge" }),
      line("voyager2", "Voyager 2", at(v2), `${far(v2)}. In interstellar space since ${dated(d.out.voyager2.t)}`, { opens: "edge" }),
      ...(nh ? [line("newHorizons", "New Horizons", at(nh), `${far(nh)}. Still inside the heliosphere, in the solar wind`)] : []),
      line("edge", "Heliopause", "about 120 AU from the Sun", `the edge of the heliosphere, where the Voyagers crossed it at ${d.out.voyager1.au.toFixed(1)} and ${d.out.voyager2.au.toFixed(1)}${NB}AU. The surface drawn is a model`, { opens: "edge" }),
      data] };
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
    moon(t, m, { stage }) {
      const at = moonAt(t), w = m.wind && m.windOK ? m.wind : null, place = against(at.p, w), S = stage && stage.S, scene = stage && stage.scene, waits = (S && S.waits) || {};
      const list = scene && scene.regionsAt ? scene.regionsAt((t - stage.epoch) / 1000).filter(x => /^ARTEMIS/.test(x.name)).map(x => ({ name: x.name, place: placeOf(x.region), r: x.r })) : [];
      const wind = W.lines(m, { away: true, far: false, south: false, forecast: null, had: false }, "", NaN).find(l => l.key === "wind") || null;
      return { km: at.r * RE_KM, age: at.age, place, typical: !w, tail: place ? tailStay(t, place) : null, wind, artemis: { list, wait: !list.length && (!scene || !!waits.craft) } };
    },
    mars(t, m, { sun }) {
      const M = root.Mars, model = M.modelOf(), last = M.tianwenIndex && M.tianwenIndex.lastDay;
      return { name: "Mars", ...planetData(M, "mars", t), cme: toward("mars", t, sun), bs: M.standoff(model.bs), model: model.bsCite, mavenLost: M.MAVEN_LOST, tianwen: last ? dated(Date.parse(`${last}T00:00:00Z`)) : "" };
    },
    mercury(t, m, { sun }) {
      const M = root.Mercury, model = M.modelOf();
      return { name: "Mercury", ...planetData(M, "mercury", t), cme: toward("mercury", t, sun), mp: M.rssOf(model, t), model: "Korth et al. 2015", messengerEnd: M.MES_IMPACT };
    },
    jupiter(t, m, { sun }) {
      const J = root.Jupiter, w = J.windAt(t), p = J.clampP(w ? w.pdyn : J.PRESSURE.typical), { at, next, io } = jovianAt(J, t);
      let juno = null;
      if (at) { const r = len(at), edge = J.joyRadius("mp", p, Math.acos(clamp(at[0] / r, -1, 1)), Math.atan2(-at[1], at[2])); juno = { r, inside: edge === null ? null : r < edge, next, predicted: t > Date.UTC(2026, 8, 26) }; }
      return { name: "Jupiter", ...planetData(J, "jupiter", t), cme: toward("jupiter", t, sun), juno, io: io ? { r: len(io), lt: (((12 + Math.atan2(io[1], io[0]) / DEG / 15) % 24) + 24) % 24 } : null, mp: J.standoff("mp", p), modeled: w ? "the Tao model" : "", wait: !J.ready };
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
    const at = `${day(ms)}, ${utc(ms)}.`, d = farData(rung, { ...m, wind: null, windOK: false }, o, ms);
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
  const api = { moon, mars, mercury, jupiter, interstellar, farData, farAt,
    farParts: { cmeThere: part(["mars", "mercury", "jupiter"], (m, d) => `Solar eruptions toward ${d.name}`, cmePart), moonTail: part(["moon"], () => "The Moon and Earth's magnetic tail", tailPart), edge: part(["interstellar"], () => "The edge of the heliosphere", edgePart) },
    farTools: { moonAt, tailStay, crossings, toward, ownClock, ownDay, ownDays, ownHour, bothClocks, lightTime, perijove } };
  Object.assign(root.NowViews = root.NowViews || {}, api);
  if (typeof module !== "undefined" && module.exports) module.exports = root.NowViews;
})(typeof window !== "undefined" ? window : globalThis);

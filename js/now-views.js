/* What the present says beside a view (app.html?t=now): each view but the globe has a headline and lines of its own, those of the Sun on the Sun's view and those of the magnetosphere
 * beside it. The globe's are js/now-words.js's. Numbers in, plain text out: no drawing, no markup, no request, no clock of its own. tools/now_views_check.js holds every text against the
 * numbers it stands for.
 *
 *   NowViews.sun(m, d), .mag(m, d), .l1(m, d) → { say: the headline, lines: [{ key, name, value: [parts], small, warn, wait, opens, title }] }
 *     m      js/now-state.js's state of the present
 *     d      what a view adds: { own: the reader's clock where it is given ({ zone, h12 }, else the browser's), waited: ms since the page was opened }
 *     value  parts as in js/now-words.js: a text, or a level of NOAA's scales { scale: "G", level: 3 }
 *     opens  the part behind the line (js/now-globe.js, PARTS), or null: then it is no button
 *     title  what the pointer reads on the line, where there is more to say: the hour in UTC
 *   A view that is not here has the globe's words (js/now-globe.js). The planets', the Moon's and the far heliosphere's are js/now-views-far.js's, which adds them to the same object.
 *
 * Kept to throughout, beside what js/now-words.js keeps to:
 *   - The headline is what a general reader should know first there: how it stands now, then what is on its way. The first sentence that fits is used.
 *   - A line goes on from the headline and does not say it again. Where the headline has a storm, a flare or the CMEs, their line has the number, the hour and the source.
 *   - When something may happen stands on the reader's own clock with its zone's letters. Its hour in UTC is in the title and in the opened part. When something was measured stays in UTC.
 *   - The second line says whose number it is and from when. A model's is called a model's, and a forecast a forecast.
 */
(function (root) {
  "use strict";
  const R = root.NowRules || require("./now-rules.js"), W = root.NowWords || require("./now-words.js");
  const MIN = 60e3, H = 3600e3, DAY = 24 * H;
  const { kpLabel, kpG, kpWord, WORD, upper, minus, day, when } = R, { utc, awaited, ownTime, ownDay, ownHours, bothTimes, inUTC, threeHours } = W;
  const whole = (x) => (isFinite(x) ? String(Math.round(x)) : "—"), one = (x) => x.toFixed(1), flux = (v) => (v < 10 ? one(v) : R.thousands(v));
  /** Sentences joined; what is empty is left out. */
  const said = (...a) => a.filter(Boolean).join(". "), plural = (n, s) => `${n} ${s}${n === 1 ? "" : "s"}`;
  /** A view's texts with no line break between a number and its unit, nor within "12–3 PM", "X-rays", "Jan 19" and "Voyager 1". */
  const fit = (s) => s.replace(/(\d) (?=(?:nPa|nT|MeV|km\/s|R_E|hours|minutes|particles|Earth radii)(?![a-z]))/g, "$1\u00a0").replace(/(\d)–(?=\d)/g, "$1–\u2060").replace(/X-(?=rays)/g, "X-\u2060").replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Voyager|Kp) (?=\d)/g, "$1\u00a0");
  const told = (say, lines, room = "") => ({ say: fit(say), lines: lines.map(l => ({ ...l, value: l.value.map(p => (typeof p === "string" ? fit(p) : p)), small: fit(l.small) })), ...(room ? { room: fit(room) } : {}) });   // (room: the sentence that will stand there, whose room is kept)
  const COUNT = ["No", "One", "Two", "Three", "Four", "Five"], count = (n) => COUNT[n] || String(n);

  // ───────────────────────── solar eruptions on their way ─────────────────────────
  /** "may graze Earth", "may reach Earth", or both where some of them only graze it. L: js/cme.js's toEarth, or those on their way to another place (js/now-views-far.js). */
  const may = (L, place = "Earth") => { const g = L.filter(x => x.glancing).length; return `may ${g === L.length ? "graze" : g ? "reach or graze" : "reach"} ${place}`; };
  /** Those whose time has passed and with a jump in the page's own wind within their hours (js/now-state.js, jump): they may be here. And the rest. */
  const came = (L, t) => L.filter(x => x.arrival <= t && x.jump), still = (L, t) => L.filter(x => !(x.arrival <= t && x.jump));
  const haveCome = (L, place = "Earth") => `may have ${L.every(x => x.glancing) ? "grazed" : "reached"} ${place}`;
  /** The CMEs on their way in one sentence, "" where there is none: "A solar eruption (CME) may graze Earth tomorrow." L: by arrival. The day is that of the hour which their line gives. */
  function cmesSay(L, t, own, place) {
    const n = L.length, here = came(L, t), rest = still(L, t), who = (k) => (k === 1 ? "A solar eruption (CME)" : `${count(k)} solar eruptions (CMEs)`);
    if (!n) return "";
    const due = rest.filter(x => x.arrival > t), days = [...new Set(due.map(x => ownDay(x.arrival, t, own, true)))];
    const then = due.length < rest.length ? (rest.length === 1 ? " now" : ", the first now") : days.length === 1 ? ` ${days[0]}` : `, the first ${days[0]}`;   // (now: its time has passed, its hours have not, and nothing says that it is here)
    if (here.length) return `${who(here.length)} ${haveCome(here, place)}.${rest.length ? ` ${rest.length === 1 ? "Another" : `${count(rest.length)} more`} ${may(rest, place)}${then}.` : ""}`;
    return `${who(n)} ${may(L, place)}${then}.`;
  }
  /** DONKI's list is asked for once an hour. One that was read longer ago than this says nothing of the present: a CME can leave the Sun and arrive within two days. */
  const LIST_OLD = 6 * H, listOld = (m) => m.donki === "ready" && m.t - m.donkiRead > LIST_OLD, readAt = (ms, t) => `${when(ms, t)}\u00a0UTC`;
  /** What is known where none is on its way: that, or how old the last list is, or that nobody has answered. none: what the list says then. */
  const noneSay = (m, none = "No known eruption is headed for Earth.") => (listOld(m) ? `No new list of solar eruptions from NASA since ${readAt(m.donkiRead, m.t)}.` : m.donki === "ready" ? none : m.donki === "unreachable" ? "NASA's list of solar eruptions does not answer." : "Asking NASA for solar eruptions.");
  /** The CMEs in the small print of another line: "2 CMEs may graze Earth, the first tomorrow". */
  function cmesShort(m, own) {
    const L = m.cmes, n = L.length, here = came(L, m.t), rest = still(L, m.t), due = rest.filter(x => x.arrival > m.t), who = (k) => (k === 1 ? "A CME" : `${k}\u00a0CMEs`);
    if (!n) return "";
    const then = due.length < rest.length ? " now" : due.length ? `${rest.length === 1 ? "" : ", the first"} ${ownDay(due[0].arrival, m.t, own, true)}` : "";
    const old = listOld(m) ? `, by NASA's list of ${readAt(m.donkiRead, m.t)}` : "";
    return `${here.length ? `${who(here.length)} ${haveCome(here)}${rest.length ? `, and ${rest.length === 1 ? "another" : `${rest.length} more`} ${may(rest)}${then}` : ""}` : `${who(n)} ${may(L)}${then}`}${old}`;
  }
  /** What is known of one whose time has passed. */
  const passed = (x, t, it = "it") => (x.jump ? `The wind at L1 jumped at ${readAt(x.jump.t, t)}, so ${it} may be here` : "DONKI lists no shock at L1 yet");
  /** said: the headline names them, or says that none is known (the Sun's view). Then the line has the hour. */
  function cmeLine(m, d, said_ = false) {
    const L = m.cmes, n = L.length, line = { key: "cmes", name: "Solar eruptions", opens: "cmes" }, old = listOld(m), read = isFinite(m.donkiRead) ? `Read at ${readAt(m.donkiRead, m.t)}` : "";
    if (!n && old) return { ...line, value: ["not known now"], small: `none was due by NASA's DONKI, last read at ${readAt(m.donkiRead, m.t)}`, warn: true };
    if (!n && m.donki === "ready") return { ...line, value: ["none known on the way"], small: said("NASA's DONKI lists no CME due at Earth in five days", read) };
    if (!n && said_) return { ...line, value: [m.donki === "unreachable" ? "not known" : "–"], small: m.donki === "unreachable" ? "DONKI, which lists CMEs, is asked again" : "", wait: true };
    if (!n) return { ...line, value: [m.donki === "unreachable" ? "no answer" : "–"], small: m.donki === "unreachable" ? "NASA's DONKI, which lists CMEs, does not answer" : "asking NASA's DONKI for CMEs", wait: true };
    // (the first that is still awaited, and where all may be here the last of them)
    const here = came(L, m.t), rest = still(L, m.t), x = rest[0] || here[here.length - 1], g = L.filter(q => q.glancing).length, which = n === 1 ? "" : !here.length ? "the first " : rest.length ? "the next " : "the last ";
    const give = `±\u00a0${x.band_h}\u00a0hours`, whose = x.runs ? "A model's estimate, NASA DONKI" : "By its speed and drag, no model run yet, NASA DONKI", own = ownTime(x.arrival, m.t, d.own, true), past = x.arrival <= m.t;
    const known = past ? passed(x, m.t) : here.length ? passed(here[here.length - 1], m.t, here.length === 1 ? "the first" : "the others") : "", kinds = !here.length && g && g < n ? `${n - g} may reach, ${g} may graze Earth` : "", last = old ? `List of ${readAt(m.donkiRead, m.t)}` : "";
    const more = { title: `${upper(which)}${inUTC(x.arrival)}`, ...(old ? { warn: true } : {}) };
    if (said_) return { ...line, value: [`${which}${past ? "due " : ""}${own}`], small: said(give, known, kinds, whose, last), ...more };
    return { ...line, value: [here.length === n ? `${n}\u00a0CME${n > 1 ? "s" : ""} ${haveCome(L)}` : here.length ? `${n}\u00a0CMEs: ${here.length} may be here, ${rest.length} ${may(rest)}` : kinds ? `${n}\u00a0CMEs: ${kinds}` : `${n}\u00a0CME${n > 1 ? "s" : ""} ${may(L)}`], small: said(`${which}${past ? "due" : "about"} ${own}, ${give}`, known, whose, last), ...more };
  }
  /** What stands behind that line: each with its hour on the reader's clock and in UTC, in the shape of js/now-words.js's cmePart. */
  function cmesPart(m, d = {}) {
    const P = W.cmePart(m), old = listOld(m) ? `NASA's DONKI has not sent a new list since ${readAt(m.donkiRead, m.t)}. Newer CMEs are missing here.` : "";
    return { note: [old, P.note, !m.cmes.length && m.donki === "ready" ? "A fast one that leaves the Sun later can arrive within two days." : ""].filter(Boolean).join(" "), list: P.list.map((q, i) => {
      const x = m.cmes[i], past = x.arrival <= m.t;
      return { ...q, text: `The CME of ${day(x.cme.start)}, ${R.thousands(x.cme.analysis.speed)} km/s, ${past ? "was due at" : x.glancing ? "may graze" : "may reach"} Earth about ${bothTimes(x.arrival, m.t, d.own)}, give or take ${x.band_h} hours${past ? `. ${passed(x, m.t)}` : ""}` };
    }) };
  }

  // ───────────────────────── the Sun ─────────────────────────
  const SIZE = { X: "strong", M: "medium", C: "small", B: "very small", A: "very small" };
  /** The Sun: NOAA's levels of radio blackout and radiation storm where there is one; else the flares of the last day where no CME is on its way; and the CMEs. */
  function sunSay(m, d) {
    if (m.asking && m.donki !== "ready") return W.sentence(m, { away: true }, d.waited);
    const st = R.state({ kp: 0, G: 0, S: m.S, R: m.R, answered: true }), lead = st.level ? `${[st.head, ...st.same].join(" and ")}.` : "", come = cmesSay(m.cmes, m.t, d.own);
    if (come) return [lead, come].filter(Boolean).join(" ");
    // (quiet: only by X-rays of now and a list of the day's flares that is not old. Where X-rays came once and do not any more, or were refused, that is said)
    const k = m.flare ? m.flare.max[0] : "", f = lead || (m.silent ? (m.asking ? "" : "NOAA does not answer.") : k === "X" || k === "M" ? `A ${SIZE[k]} flare (${m.flare.max}) in the last 24 hours.`
      : !m.xray ? (m.xrayOld || !m.asked("xray") ? "The Sun's X-rays are not known now." : "") : !m.flaresKnown || m.flaresOld ? "" : k === "C" ? "The Sun is quiet, with small flares only." : "The Sun is quiet.");
    return [f, noneSay(m)].filter(Boolean).join(" ");
  }
  /** Whether the headline has the day's largest flare: where nothing else leads. */
  const flareSaid = (m) => !!m.flare && /^[XM]/.test(m.flare.max) && !m.S && !m.R && !m.cmes.length;
  function flareLine(m) {
    const list = m.flaresOld ? `NOAA's list of flares is of ${readAt(m.flaresRead, m.t)}` : "", line = { key: "flares", name: "Flares", opens: "flares", ...(list ? { warn: true } : {}) }, x = m.xray, f = m.flare;
    if (!x && !f && (m.flaresOld || (m.xrayOld && !m.flaresKnown))) return { ...line, value: ["old data"], small: said("X-rays not known now", list), warn: true };
    if (!x && !m.flaresKnown) return { ...line, ...awaited(m, "xray") };
    const now = x ? `X-rays now ${R.flareClass(x.v)}${m.R || f ? "" : ", no radio blackout"}. NOAA, GOES, ${utc(x.t)}` : "X-rays not known now";
    const peak = f ? `${f.on ? "so far, " : ""}peak ${when(f.maxT, m.t)}\u00a0UTC` : "";
    if (m.R && m.R < m.S) return { ...line, value: [{ scale: "R", level: m.R }, `${WORD[m.R]} radio blackout`], small: said(f ? `largest flare ${f.max}, ${peak}` : "", now, list) };
    if (m.R) return { ...line, value: [{ scale: "R", level: m.R }, x ? `X-rays now ${R.flareClass(x.v)}` : "X-rays not known now"], small: said(f ? `largest flare in 24 hours: ${f.max}, ${peak}` : "", x ? `NOAA, GOES, ${utc(x.t)}` : "", list) };
    if (flareSaid(m)) return { ...line, value: [`peak ${when(f.maxT, m.t)}\u00a0UTC${f.on ? " so far" : ""}`], small: said(now, list) };
    if (f) return { ...line, value: [`largest ${f.max}`], small: said(`in 24 hours, ${peak}`, now, list) };
    return m.flaresKnown && !list ? { ...line, value: ["none listed in 24 hours"], small: now }
      : { ...line, value: [`X-rays ${R.flareClass(x.v)}`], small: said("no radio blackout", `NOAA, GOES, ${utc(x.t)}`, list || (m.asked("flares") ? "" : "The day's flares are not known")) };
  }
  const flaresOfDay = (q) => [q.x && `${q.x} of class X`, q.m && `${q.m} of class M`, q.c && `${q.c} of class C`].filter(Boolean);
  /** The regions with sunspots, that which flared most first: by its largest class, then by how many. */
  const spotted = (r) => r.list.filter(q => q.spots > 0), busiest = (L) => L.slice().sort((a, b) => b.x - a.x || b.m - a.m || b.c - a.c || b.area - a.area)[0];
  /** " so far" where the list is of the UTC day that runs: its flares are still counted. And NOAA counts those alone that it has assigned to a region. */
  const soFar = (r, t) => (Math.floor(r.t / DAY) === Math.floor(t / DAY) ? " so far" : "");
  function regionsLine(m) {
    const line = { key: "regions", name: "Active regions", opens: "regions" }, r = m.regions;
    if (!r) return { ...line, ...awaited(m, "regions") };
    const L = spotted(r), b = busiest(L), F = b ? flaresOfDay(b) : [], far = soFar(r, m.t);
    return { ...line, value: [L.length ? plural(L.length, "sunspot group") : "no sunspots"], warn: m.regionsOld,
      small: said("on the side that faces Earth", !b ? "" : F.length ? `Region ${b.no} flared most, ${F[0]}${far}` : `No flare listed for them${far}`, `${m.regionsOld ? "NOAA's last list, of" : "NOAA,"} ${day(r.t)}`) };
  }
  /** What stands behind it: one line for each region, and what the words mean. */
  function regionsPart(m) {
    const r = m.regions;
    if (!r) return { list: [], note: [m.asked("regions") ? "Asking NOAA for the active regions." : "NOAA's list of active regions did not come."] };
    const L = spotted(r).sort((a, b) => b.area - a.area), pc = (v) => (isFinite(v) ? `${Math.round(v)}\u00a0%` : "–");
    return { list: L.map(q => { const F = flaresOfDay(q); return {
      text: `Region ${q.no}${q.at ? ` at ${q.at}` : ""}: ${plural(q.spots, "spot")}, area ${q.area}${q.mag ? `, magnetic class ${q.mag.split("").map(k => ({ A: "alpha", B: "beta", G: "gamma", D: "delta" }[k])).join("-")}` : ""}`,
      more: said(F.length ? `Flares that day${soFar(r, m.t)}: ${F.join(", ")}` : `No flare listed for it that day${soFar(r, m.t)}`, `Chance of an M flare ${pc(q.chance.m)}, of an X flare ${pc(q.chance.x)}`) }; }),
      link: { url: "https://www.spaceweather.gov/products/solar-region-summary", text: "NOAA's summary of the regions" }, note: [`NOAA SWPC's list of ${day(r.t)}. The largest region stands first. Area is in millionths of the Sun's visible half.`, "N and S are degrees from the Sun's equator, E and W from the middle of its disk. With north up, east is at the left.", "Regions of the class beta-gamma-delta flare most.", "A flare that NOAA has not assigned to a region is not counted here.", "The chances are NOAA's, for one day."] };
  }
  /** In a storm the headline has its level in words, where no stronger blackout leads (said_): the line has the protons then. near: said of GOES, for a reader elsewhere. */
  function radiationLine(m, d, near = "", said_ = m.S >= m.R) {
    const line = { key: "radiation", name: "Radiation", opens: "radiation" }, p = m.protons, w = m.protonWarning;
    if (!p) return { ...line, ...awaited(m, "prot") };
    return { ...line, value: m.S ? [{ scale: "S", level: m.S }, said_ ? `protons ${flux(p.v)}\u00a0pfu` : `${WORD[m.S]} radiation storm`] : ["no radiation storm"], title: w ? `NOAA's warning runs until ${when(w.until, m.t)}\u00a0UTC` : undefined,
      small: said(`${m.S && said_ ? "a storm begins at 10\u00a0pfu" : `protons ${flux(p.v)}\u00a0pfu${m.S ? "" : ", a storm begins at 10"}`}. NOAA, GOES${near}, ${utc(p.t)}`, w ? `NOAA warns of S${w.s} or more until ${ownTime(w.until, m.t, d.own)}` : "") };
  }
  const pace = (v) => (v >= 600 ? "fast" : v >= 450 ? "moderate" : "slow");   // (the words of the panel's figure: js/hso-now.js)
  /** The change on its way from L1, for a line: "Faster wind, 496 km/s, reaches Earth about 7:53 PM AKST, an estimate". far: beside the speed at L1 it is told from the wind at Earth, without a second speed. */
  function frontText(m, own, said_ = false, far = false) {      // (said_: the headline has what comes and its hour)
    const f = m.front;
    return !f ? "" : far && f.kind !== "turn" ? `Faster wind ${m.wind && f.v > m.wind.v ? "than at Earth now reaches it" : "reaches Earth"} about ${ownTime(f.arr, m.t, own)}, an estimate` : said_ ? `On its way: ${f.kind === "turn" ? `B_z ${minus(f.bz)} nT` : `${whole(f.v)} km/s`}, the hour an estimate` : `${f.kind === "turn" ? `A turn south, to ${minus(f.bz)} nT,` : `Faster wind, ${whole(f.v)} km/s,`} reaches Earth about ${ownTime(f.arr, m.t, own)}, an estimate`;
  }
  /** The wind at L1 itself: the newest minute there. */
  function windAtL1(m, d) {
    const line = { key: "wind", name: "Solar wind", opens: "wind" }, q = m.l1;
    if (!q) return { ...line, ...awaited(m, "rtsw") };
    if (!m.fresh("rtsw")) return { ...line, value: ["old data"], small: `the last minute from L1 is ${W.ago(m.t - q.t)} old`, warn: true };
    return { ...line, value: [isFinite(q.v) ? `${whole(q.v)} km/s, ${pace(q.v)}` : "speed missing"], small: m.front ? said(`at L1 at ${utc(q.t)}`, frontText(m, d.own, false, true)) : `measured at L1, 1.5 million km from Earth, ${utc(q.t)}`, title: m.front ? `About ${utc(m.front.arr)}` : undefined };
  }
  /** NOAA's chances for the next three days, and the strongest geomagnetic storm in its forecast of Kp. */
  function outlookLine(m, d) {
    const line = { key: "ahead", name: "Next three days", opens: "ahead" }, o = m.outlook, p = m.kpNext, g = p ? kpG(p.k) : 0;
    const storm = !p ? "" : g ? `Geomagnetic storm (G${g}): ${ownHours(p.t, m.t, d.own)}${m.kpNextOld ? `, forecast of ${readAt(m.kpNextRead, m.t)}` : ""}` : "", title = g ? `Kp ${kpLabel(p.k)}, ${threeHours(p.t)}` : undefined;
    if (!o) return { ...line, ...awaited(m, "scales", storm), title };
    const pc = (v) => (v === null ? "not known" : `${v}\u00a0%`);
    return { ...line, value: [`radio blackout: ${pc(o.blackout)}`], small: said(`the highest chance for one day, NOAA's ${m.outlookOld ? `old forecast, of ${readAt(m.outlookRead, m.t)}` : "forecast"}`, `Radiation storm: ${pc(o.radiation)}`, storm), title, ...(m.outlookOld || (storm && m.kpNextOld) ? { warn: true } : {}) };
  }
  const sun = (m, d = {}) => told(sunSay(m, d), [cmeLine(m, d, true), flareLine(m), regionsLine(m), radiationLine(m, d), windAtL1(m, d), outlookLine(m, d)]);

  // ───────────────────────── the magnetosphere ─────────────────────────
  /** From this difference on the model's magnetopause is said to stand closer or farther out than usual [R_E]. This page's own limit. Usual: the same model's in a wind of 2 nPa with B_z 0. */
  const OTHER = 0.5;
  /** The field of the last quarter of an hour that is called southward [nT]. */
  const SOUTH = -5;
  /** NOAA's Kp in words, or why there is none. calm: no storm. Then the field is what the sentence is of, and the next one can say "it". */
  const calm = (m) => isFinite(m.kp) && !Math.max(m.G || 0, kpG(m.kp));
  const kpSay = (m) => (calm(m) ? `Earth's magnetic field is ${kpWord(m.kp)}.` : isFinite(m.kp) ? `${R.state({ kp: m.kp, G: m.G || null, S: 0, R: 0, answered: true }).head}.` : m.kpLast ? R.kpOld(m.kpLast, m.t) : m.kpWait ? "Asking NOAA for Kp." : "NOAA's Kp does not answer.");
  /** What leads its second sentence: "outside" (the satellites), "fed", "front" (a change on its way), "" the rest. */
  const magLead = (m) => (m.asking || m.silent || !m.windOK || !isFinite(m.standoff) ? "" : m.standoff < m.geo ? "outside" : Math.max(m.G || 0, isFinite(m.kp) ? kpG(m.kp) : 0) > 0 ? (m.south <= SOUTH ? "fed" : "") : m.front ? "front" : "");
  function magSay(m, d) {
    if (m.asking || m.silent) return W.sentence(m, { away: true }, d.waited);
    const word = kpSay(m), lead = magLead(m), f = m.front, field = calm(m) ? "it" : isFinite(m.kp) ? "Earth's magnetic field" : "Earth's field", off = m.standoff - m.usual;
    const then = !m.windOK || !isFinite(m.standoff) ? `How the solar wind presses on ${field} is not known now.`
      : lead === "outside" ? "In the model, some satellites may be outside Earth's magnetic field."
      : lead === "fed" ? "The solar wind's southward field keeps feeding it."
      : lead === "front" ? `${f.kind === "turn" ? (W.again(m) ? "The solar wind's field turns south again" : "A southward magnetic field arrives") : f.bz <= SOUTH ? "Faster wind with a southward field arrives" : "Faster solar wind arrives"} about ${ownTime(f.arr, m.t, d.own)}.`
      : m.south <= SOUTH ? "The solar wind's field points south, which feeds energy into Earth's."
      : off <= -OTHER ? `By a model, the solar wind presses ${field} in closer than usual.`
      : `By a model, ${field} reaches ${off >= OTHER ? "farther toward the Sun than usual" : "about as far toward the Sun as usual"}.`;
    return `${word} ${then}`;
  }
  /** Why the model's magnetopause is not known, as a line: js/now-words.js's words for the satellites. */
  const unknown = (m) => { const q = W.craftLine(m); return { value: q.value, small: q.small, warn: q.warn, wait: q.wait }; };
  const noBz = (m) => (m.wind && !isFinite(m.wind.bz) ? "B_z is missing: 0 is used" : "");
  function magnetopauseLine(m) {
    const line = { key: "mp", name: "Magnetopause", opens: "mp" };
    if (!isFinite(m.standoff) || !m.windOK) return { ...line, ...unknown(m) };
    return { ...line, value: [`${one(m.standoff)} Earth radii out`], warn: m.standoff < m.geo, small: said("toward the Sun from Earth's center, by a model", `Usually about ${one(m.usual)}`, noBz(m)) };
  }
  /** The wind at Earth, as on the globe, with its pressure. */
  function windAtEarth(m, d, said_ = false) {
    const q = W.windLine(m), ok = m.wind && m.windOK, p = ok && isFinite(m.pressure) ? `pressure ${one(m.pressure)} nPa` : "";
    return { key: "wind", name: "Solar wind", opens: "wind", ...q, ...(ok ? { small: said(p, m.front ? frontText(m, d.own, said_) : `${p ? "At" : "at"} Earth now${isFinite(m.wind.t) ? `, measured at L1 at ${utc(m.wind.t)}` : ""}`), title: m.front ? `About ${utc(m.front.arr)}` : undefined }
      : m.comes ? { small: `at L1 at ${utc(m.l1.t)}. The first of it reaches Earth about ${ownTime(m.comes.arr, m.t, d.own)}`, title: `About ${utc(m.comes.arr)}` } : {}) };
  }
  /** The ring current in a word, by the limits of Dst that the panel's words for a storm have (js/hso-now.js, geoLine). Not those words: NOAA's Kp, in the next line, may not know a storm when Dst is at −40 nT. */
  const RING = [[-30, "weak"], [-50, "slightly raised"], [-100, "strong"], [-250, "very strong"], [-Infinity, "extremely strong"]], ringWord = (v) => RING.find(q => v > q[0])[1];
  function ringLine(m) {
    const line = { key: "ring", name: "Ring current", opens: "ring" }, q = m.dst;
    if (!q) return { ...line, ...awaited(m, "dst") };
    if (m.dstOld) return { ...line, value: ["old data"], small: `Kyoto's last quick-look Dst is ${minus(q.v)} nT, ${when(q.t, m.t)}\u00a0UTC`, warn: true };
    return { ...line, value: [ringWord(q.v)], small: `Dst ${minus(q.v)} nT, which falls as the current grows. Kyoto's quick-look value, ${when(q.t, m.t)}\u00a0UTC` };
  }
  /** The headline has NOAA's word for it: the line has the number and its hours. */
  function activityLine(m) {
    const line = { key: "activity", name: "Activity", opens: "day" }, k = m.kpMax, g = kpG(m.kp);
    const most = k ? `Highest in ${k.whole ? "24 hours" : "the hours known"}: ${kpLabel(k.k)}` : "";
    if (!isFinite(m.kp)) return m.kpLast ? { ...line, value: ["old data"], small: said(`Kp ${kpLabel(m.kpLast.k)} then, by NOAA`, most), warn: true } : { ...line, ...awaited(m, "kp", most) };
    return { ...line, value: [...(g ? [{ scale: "G", level: g }] : []), `Kp ${kpLabel(m.kp)}`], small: said(`by NOAA, ${W.kpHours(m.kpHours, m.kpRun).replace(/^Kp \S+ /, "")}`, most) };
  }
  /** NOAA alerts from here on [pfu, ≥ 2 MeV]. */
  const ELECTRONS = 1000;
  function orbitLine(m) {
    const line = { key: "craft", name: "Geosynchronous", opens: "craft" }, e = m.electrons, q = W.craftLine(m), known = isFinite(m.standoff) && m.windOK, inside = known && m.standoff >= m.geo;
    const many = e && e.v >= ELECTRONS, rate = e ? `Electrons of 2 MeV or more: ${R.thousands(e.v)}\u00a0pfu, GOES, ${utc(e.t)}` : m.asked("elec") && !m.electronsOld ? "" : "Electrons from GOES: not known now";
    if (!known) return { ...line, ...q, small: said(q.small, rate), ...(many ? { warn: true } : {}) };
    if (!inside) return { ...line, value: [`at ${m.geo} Earth radii`], warn: true, small: said(`${one(m.geo - m.standoff)} outside the model magnetopause on the day side`, rate) };   // (the headline has it in words)
    return { ...line, value: [many ? "many fast electrons" : q.value[0]], warn: many, small: many ? `${R.thousands(e.v)}\u00a0pfu of 2 MeV or more, above NOAA's alert level of 1,000. GOES, ${utc(e.t)}` : said(`at ${m.geo} Earth radii, by that model`, rate) };
  }
  /** What NOAA warns of or forecasts for the magnetosphere, and the CMEs on their way. The hours are the reader's; the day of a watch is NOAA's, in UTC. */
  function aheadLine(m, d, cmes = cmesShort(m, d.own)) {
    const c = R.chip({ now: m.t, watches: m.watches, warnings: m.warnings }), p = m.kpNext, g = p ? kpG(p.k) : 0, lacks = p && m.kpLacks ? `The forecast has no value for ${m.kpLacks} hours` : "";
    const line = { key: "ahead", name: "Next three days", opens: "ahead" }, hours = p ? threeHours(p.t) : "";
    if (c) return { ...line, value: [{ scale: "G", level: c.level }, c.day ? `possible ${day(c.day)}` : `${c.more ? "or more" : "expected"} until ${ownTime(c.until, m.t, d.own)}`], small: said(`${upper(WORD[c.level])} storm, NOAA's ${c.by.toLowerCase()}`, g && c.day ? `Highest Kp ${kpLabel(p.k)}, ${ownHours(p.t, m.t, d.own)}` : "", cmes), title: [c.day ? "" : `Until ${when(c.until, m.t)}\u00a0UTC`, g ? `Kp ${kpLabel(p.k)}: ${hours}` : ""].filter(Boolean).join(". ") || undefined };
    if (!p) return { ...line, ...awaited(m, "kpFc", cmes) };
    const old = m.kpNextOld ? { warn: true } : {}, by = m.kpNextOld ? `NOAA's old forecast, of ${readAt(m.kpNextRead, m.t)}` : "NOAA's forecast";
    if (g) return { ...line, value: [{ scale: "G", level: g }, `forecast ${ownHours(p.t, m.t, d.own)}`], small: said(`${upper(WORD[g])} storm, Kp ${kpLabel(p.k)}, ${by}`, lacks, cmes), title: hours, ...old };
    return { ...line, value: [`no geomagnetic storm${lacks ? " in the known hours" : ""}`], small: said(`in ${by}, Kp at most ${kpLabel(p.k)}`, lacks, cmes), ...old };
  }
  const mag = (m, d = {}) => told(magSay(m, d), [magnetopauseLine(m), windAtEarth(m, d, magLead(m) === "front"), ringLine(m), activityLine(m), orbitLine(m), aheadLine(m, d)]);

  // ───────────────────────── L1 ─────────────────────────
  function l1Say(m, d) {
    const q = m.l1, f = m.front, live = q && m.fresh("rtsw");
    if (!q) return m.asked("rtsw") ? "Asking NOAA for the solar wind at L1." : "NOAA's solar wind from L1 does not answer.";
    if (!live) return `No new solar wind from L1. The last minute is ${W.ago(m.t - q.t)} old.`;
    const now = isFinite(q.v) ? `${upper(pace(q.v))} solar wind at L1, ${whole(q.v)}\u00a0km/s.` : "The solar wind's speed at L1 is missing.";
    if (f) return `${f.kind === "turn" ? "A southward magnetic field" : f.bz <= SOUTH ? "Faster wind with a southward field" : "Faster solar wind"} has passed L1. It reaches Earth about ${ownTime(f.arr, m.t, d.own)}.`;
    return `${now}${isFinite(m.lag) ? ` It reaches Earth in about ${whole(m.lag)}\u00a0minutes.` : ""}`;
  }
  function wayLine(m, d) {
    const line = { key: "way", name: "On its way", opens: null }, f = m.front, q = m.l1;
    if (!q || !m.fresh("rtsw")) return { ...line, value: [q || !m.asked("rtsw") ? "not known now" : "–"], small: "", wait: !q };
    const last = isFinite(q.arr) ? `the newest minute is at Earth about ${ownTime(q.arr, m.t, d.own)}, an estimate` : "when the wind at L1 reaches Earth is not known";   // (a change on its way has its hour in the headline)
    return { ...line, value: [f ? (f.kind === "turn" ? `a turn south, to ${minus(f.bz)} nT` : `faster wind, ${whole(f.v)} km/s`) : m.windOK ? "no marked change" : m.comes ? "the first measured wind" : "not known now"], small: last, title: isFinite(q.arr) ? `${f ? `About ${utc(f.arr)}. ` : ""}The newest minute: ${utc(q.arr)}` : undefined };
  }
  function l1(m, d = {}) {
    const q = m.l1, live = q && m.fresh("rtsw"), P = q && isFinite(q.n) && isFinite(q.v) ? R.pressure(q.n, q.v) : NaN;
    const speed = live && isFinite(q.v) && !m.front, bz = live && isFinite(q.bz) ? `B_z ${R.signed(q.bz)} nT` : "B_z missing";    // (speed: the headline has it)
    const at = live ? { key: "wind", name: "At L1 now", opens: "wind", value: [speed ? bz : `${isFinite(q.v) ? `${whole(q.v)} km/s` : "speed missing"}, ${bz}`], small: said(isFinite(P) ? `pressure ${one(P)} nPa, ${one(q.n)} particles in a cm³` : "", `NOAA, ${utc(q.t)}`) } : { ...windAtL1(m, d), name: "At L1 now", ...(q ? { small: `${isFinite(q.v) ? `${whole(q.v)} km/s` : "its speed is missing"} at ${when(q.t, m.t)}\u00a0UTC, by NOAA` } : {}) };
    // (after a gap, and where nothing times the wind's way, what is measured at L1 is not the wind at Earth: it is in the lines above)
    const no = m.windOK ? null : m.comes ? { value: ["not known yet"], small: `the first measured wind arrives about ${ownTime(m.comes.arr, m.t, d.own)}, an estimate`, title: `About ${utc(m.comes.arr)}` } : m.untimed && m.untimed !== "asked" ? { value: ["not known"], small: m.untimed === "speed" ? "the wind's speed at L1 is missing, so when it arrives is not known" : "when the wind at L1 arrives is not known" } : null;
    const e = windAtEarth(m, d), earth = { ...e, key: "earth", name: "At Earth now", opens: "mp", ...no, ...(m.windOK && isFinite(m.standoff) ? { small: said(isFinite(m.wind.t) ? `measured at L1 at ${utc(m.wind.t)}` : "", `The model magnetopause is ${one(m.standoff)} Earth radii out`), title: undefined } : {}) };
    return told(l1Say(m, d), [at, wayLine(m, d), earth, cmeLine(m, d), aheadLine(m, d, "")]);    // (the CMEs have a line of their own)
  }

  // ───────────────────────── what stands behind the lines ─────────────────────────
  // { list: [{ text, more }], note: [sentences], link }: js/now-globe.js makes the markup of it, and puts it over the figures of js/hso-now.js that belong to the same line
  /** The flares of the last day, the newest first, and what a class is. */
  function flaresPart(m) {
    const L = m.flares || [], most = 8;
    const list = L.slice(0, most).map(f => { const r = R.xrayR(R.classFlux(f.max)); return { text: `${f.max}${r ? `, ${WORD[r]} radio blackout (R${r})` : ""}`, more: `${f.on ? "So far, peak" : "Peak"} ${when(f.maxT, m.t)}\u00a0UTC${f.sat ? `, GOES-${f.sat}` : ""}` }; });
    return { list, note: [m.flaresOld ? `NOAA has not sent a new list since ${readAt(m.flaresRead, m.t)}. ${L.length ? "Later flares are missing here." : "It had no flare in the last 24 hours."}` : !m.flaresKnown ? (m.asked("flares") ? "Asking NOAA for its list of flares." : "NOAA's list of flares did not come.") : !L.length ? "NOAA lists no flare in the last 24 hours." : L.length > most ? `The newest ${most} of ${L.length} flares in the last 24 hours.` : "The flares of the last 24 hours, the newest first.",
      "A flare's class is the height of its X-rays at Earth: B, C, M and X, each ten times the one before. From M1 on a flare can disturb shortwave radio on Earth's day side."] };
  }
  /** What a radiation storm is, and NOAA's chance of one. */
  const radiationPart = (m) => ({ note: ["A radiation storm is counted in protons of 10 MeV or more at geosynchronous orbit. S1 begins at 10 pfu, and each next level at ten times that.", "It concerns satellites, astronauts and flights near the poles. People on the ground are shielded by the air.",
    m.outlook && m.outlook.radiation !== null ? `NOAA's highest chance of S1 or more in one of the next three days: ${m.outlook.radiation}\u00a0%${m.outlookOld ? `, in its old forecast of ${readAt(m.outlookRead, m.t)}` : ""}.` : ""].filter(Boolean) });
  /** What the two numbers of the line are, in kilometers too. */
  const magnetopausePart = (m) => ({ note: ["The magnetopause is the edge of Earth's magnetic field toward the solar wind. Stronger wind presses it closer. A southward field brings it closer too.",
    isFinite(m.standoff) && m.windOK ? `${one(m.standoff)} R_E are ${R.thousands(Math.round(m.standoff * R.RE_KM / 1000) * 1000)} km from Earth's center.` : "", `For a wind of 2 nPa with B_z 0 the same model gives ${one(m.usual)} R_E. That is called usual here.`,
    isFinite(m.bow) ? `The bow shock, where the wind slows down before it, is at ${one(m.bow)} R_E in Jelínek et al. 2012's model.` : "", "Both are models driven by the measured wind. No spacecraft stands there all the time."].filter(Boolean) });
  /** What Dst is, and its lowest of the last day. */
  const ringPart = (m) => ({ note: ["The ring current flows around Earth within several Earth radii. It grows in a storm and weakens the magnetic field at the ground.", "Dst is how far the field near the equator lies from its quiet value. Below −50 nT is a moderate storm, below −100 nT an intense one. The line calls the ring current strong from −50 nT on, and very strong from −100 nT on.",
    m.dstLow ? `Lowest in the last 24 hours: ${minus(m.dstLow.v)} nT, ${when(m.dstLow.t, m.t)}\u00a0UTC. These are WDC Kyoto's quick-look values, passed on by NOAA. They can still be corrected.` : ""].filter(Boolean) });
  /** NOAA's chances, and the hours of the highest Kp in its forecast on both clocks: what the line says in the reader's alone. d.sun: the Sun's first. */
  const hoursPart = (m, d = {}) => {
    const p = m.kpNext, g = p ? kpG(p.k) : 0, o = m.outlook, pc = (v) => (v === null ? "not known" : `${v}\u00a0%`);
    const chances = o ? `NOAA's highest chance for one of these days: ${pc(o.blackout)} for a radio blackout R1 or R2, ${pc(o.strong)} for R3 or more, ${pc(o.radiation)} for a radiation storm.${m.outlookOld ? ` This is its old forecast, of ${readAt(m.outlookRead, m.t)}.` : ""}` : "", kp = p ? `The highest Kp in NOAA's forecast is ${kpLabel(p.k)}${g ? ` (G${g})` : ""}, ${W.bothHours(p.t, m.t, d.own)}.${m.kpNextOld ? ` This is its old forecast, of ${readAt(m.kpNextRead, m.t)}.` : ""}` : "";
    return { note: (d.sun ? [chances, kp] : [kp, chances]).filter(Boolean) };
  };

  const api = Object.assign(root.NowViews || {}, { sun, mag, l1, cmesPart, regionsPart, flaresPart, radiationPart, magnetopausePart, ringPart, hoursPart, ringWord,
    words: { said, plural, fit, told, may, cmesSay, noneSay, listOld, readAt, radiationLine, windAtEarth } });      // (words: for js/now-views-far.js, so that one thing has one wording in every view)
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NowViews = api;
})(typeof window !== "undefined" ? window : globalThis);
